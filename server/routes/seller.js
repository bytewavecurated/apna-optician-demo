import { otpBypassAllowed } from '../config/authMode.js';
import mongoose from 'mongoose';
import { stampOtp, matchOtp } from '../services/otpCode.js';
import { signSession, revokeAuthorization } from '../services/session.js';
import express from 'express';
import jwt from 'jsonwebtoken';
import otpGenerator from 'otp-generator';
import Seller from '../models/Seller.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import { consoleSecondFactor } from '../services/consoleGuard.js';
import { LOGIN_LOCK_ATTEMPTS, LOGIN_LOCK_MINUTES } from '../config/authPolicy.js';
import { sellerRegisterValidation, loginValidation } from '../middleware/validate.js';
import { authLimiter, otpLimiter } from '../middleware/rateLimiter.js';
import { verifySeller } from '../middleware/auth.js';
import { describeOtpDelivery, sendOTP, sendOrderStatusNotification, sendOtpBounded } from '../services/email.js';
import { OTP_TTL_SECONDS, canResend, cooldownLeft } from '../services/otpPolicy.js';
import { settleDeliveredOrder } from '../services/commissionTracking.js';
import { buildLocation, resolvePincode } from '../services/geo.js';
import { createOrder as createRazorpayOrder } from '../services/razorpay.js';
import { demoConsoleBlocked } from '../config/authMode.js';

const router = express.Router();

const generateSellerToken = (sellerId) => {
  return signSession({ id: sellerId, sellerId }, { expiresIn: '24h' });
};

router.post('/register', authLimiter, sellerRegisterValidation, async (req, res) => {
  try {
    const {
      name,
      email,
      phone,
      password,
      gstNumber,
      aadharNumber,
      panNumber,
      bankAccount,
      storeName,
      storeDescription,
      storeAddress,
      businessAddress,
    } = req.body;

    const existingSeller = await Seller.findOne({
      $or: [{ email }, { phone }],
    });

    if (existingSeller) {
      if (existingSeller.email === email) {
        return res.status(400).json({ success: false, message: 'Email already registered.' });
      }
      if (existingSeller.phone === phone) {
        return res.status(400).json({ success: false, message: 'Phone number already registered.' });
      }
    }

    const phoneOtp = otpGenerator.generate(6, {
      upperCaseAlphabets: false,
      specialChars: false,
      lowerCaseAlphabets: false,
    });

    // Store position is what proximity routing measures against, so it is
    // derived here from the PIN code (or explicit browser coordinates) rather
    // than left empty.
    const addr = storeAddress || businessAddress || {};
    const location = buildLocation({
      lat: addr.lat ?? addr.latitude,
      lng: addr.lng ?? addr.longitude,
      pincode: addr.pincode,
    });
    const resolved = resolvePincode(addr.pincode);

    const seller = new Seller({
      name,
      email,
      phone,
      password,
      ...(await (async () => {
        const { parseDob } = await import('../services/ageGate.js');
        if (!req.body.dob) return {};
        const d = parseDob(req.body.dob);
        if (!d) throw Object.assign(new Error('OWNER_DOB_INVALID'), { status: 400 });
        return { dob: d };
      })()),
      gstNumber,
      aadharNumber,
      panNumber,
      bankAccount,
      storeName,
      storeDescription,
      address: {
        street: addr.street || '',
        city: addr.city || resolved?.city || '',
        state: addr.state || '',
        pincode: addr.pincode || '',
        country: addr.country || 'India',
      },
      pincode: addr.pincode || '',
      /*
       * Only when it actually resolved. `buildLocation` returns null when the
       * PIN code is unknown and no browser coordinates were sent - that is its
       * documented contract - and assigning null to `location` made Mongoose
       * validate `location.type` against the 'Point' enum, which rejected the
       * document and answered the shop with HTTP 500 "Server error during
       * registration". Reproduced exactly: an unregistrable shop was created by
       * any signup whose PIN our table does not know, i.e. most of India.
       *
       * The field is left absent instead. `locationResolved` stays false,
       * delivery quoting already treats an unset store position as "measure it
       * later" (and refuses to hand a run to a partner when there is no usable
       * position), and the shop can fix it in their profile rather than having
       * been told their credentials were wrong.
       */
      ...(location ? { location } : {}),
      phoneOtp,
      phoneOtpExpiry: new Date(Date.now() + 10 * 60 * 1000),
    });

    await seller.save();

    /*
     * Unlike the sign-in routes, this one must NOT fail when the code could not
     * be mailed: the shop record has been created, a 503 here would leave the
     * person believing registration failed and send them to register again
     * against a now-taken email. What it must not do is claim a code was sent -
     * the client follows this response straight into POST /seller/verify-phone, so
     * a false promise here becomes a verification step with no code to enter.
     *
     * So the answer stays 201 and states the delivery outcome, with the code
     * surfaced as `devCode` only in the unconfigured-mailer, non-production case
     * that describeOtpDelivery already governs.
     */
    const phoneDelivery = describeOtpDelivery(await sendOtpBounded(email, phoneOtp, 'phone'), {
      purpose: 'phone verification',
    });

    res.status(201).json({
      success: true,
      message: phoneDelivery.ok
        ? 'Registration successful. Please verify your phone with the code we sent.'
        : 'Shop created, but we could not send the phone-verification code (email is not working on this server). ' +
          'Your account is active; phone verification can be completed once the code can be delivered.',
      phoneVerification: {
        required: true,
        delivered: Boolean(phoneDelivery.ok && phoneDelivery.status === 200 && !phoneDelivery.devCode),
        devCode: phoneDelivery.devCode || null,
        reason: phoneDelivery.ok ? null : phoneDelivery.reason,
      },
      /*
       * `sellerId` has always been the Mongo _id in this API's responses, and a
       * lot of screens depend on that. The readable shop code is the document
       * field of the same name, which is genuinely confusing - so the code is
       * added here under its own honest key rather than redefining an existing
       * one and quietly breaking every caller that reads sellerId as an id.
       *
       * Renaming the collision properly (document field -> `storeCode`) is a
       * separate, deliberate change across screens and is not smuggled into a
       * registration response.
       */
      sellerCode: seller.sellerId,
      sellerId: seller._id,
    });
  } catch (error) {
    console.error('Seller register error:', error);
    res.status(500).json({ success: false, message: 'Server error during registration.', error: error.message });
  }
});

router.post('/verify-phone', async (req, res) => {
  try {
    const { sellerId, otp } = req.body;

    if (!sellerId || !otp) {
      return res.status(400).json({ success: false, message: 'Seller ID and OTP are required.' });
    }

    const seller = await Seller.findById(sellerId);
    if (!seller) {
      return res.status(404).json({ success: false, message: 'Seller not found.' });
    }

    if (seller.phoneOtp !== otp) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    if (new Date() > seller.phoneOtpExpiry) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    seller.phoneOtp = undefined;
    seller.phoneOtpExpiry = undefined;
    await seller.save();

    res.json({
      success: true,
      message: 'Phone verified successfully. You can now login.',
    });
  } catch (error) {
    console.error('Verify phone error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.post('/login', authLimiter, loginValidation, async (req, res) => {
  /* production refuses public demo identities outright (env list in authMode) */
  if (demoConsoleBlocked(req.body?.email || ''))
    return res.status(403).json({
      success: false,
      message:
        'Demo console accounts are refused on production deployments. Use the real operator account, or set ALLOW_DEMO_SEED=true on staging.',
    });
  try {
    const { email, password } = req.body;

    const seller = await Seller.findOne({ email });
    if (!seller) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!seller.isActive) {
      return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
    }

    // Check if account is locked
    if (seller.lockUntil && seller.lockUntil > new Date()) {
      const remainingTime = Math.ceil((seller.lockUntil - new Date()) / 1000 / 60);
      return res.status(423).json({
        success: false,
        message: `Account is locked. Please try again in ${remainingTime} minutes.`,
        locked: true,
        lockUntil: seller.lockUntil,
      });
    }

    const isMatch = await seller.comparePassword(password);
    if (!isMatch) {
      // Increment failed login attempts
      seller.failedLoginAttempts = (seller.failedLoginAttempts || 0) + 1;

      // Lock account after 3 failed attempts for 3 minutes
      if (seller.failedLoginAttempts >= LOGIN_LOCK_ATTEMPTS) {
        seller.lockUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000);
        seller.failedLoginAttempts = 0; // Reset after locking
        await seller.save();

        return res.status(423).json({
          success: false,
          message:
            `Too many failed attempts. Account locked for ${LOGIN_LOCK_MINUTES} ` +
            `minute${LOGIN_LOCK_MINUTES === 1 ? '' : 's'}.`,
          locked: true,
          lockUntil: seller.lockUntil,
        });
      }

      await seller.save();
      const remainingAttempts = 3 - seller.failedLoginAttempts;
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    // Reset failed attempts on successful login
    seller.failedLoginAttempts = 0;
    seller.lockUntil = null;

    // Check if this is a test credential - bypass OTP for testing
    const testSellerEmails = [
      'opticalworld@gmail.com',
      'visioncare@gmail.com',
      'lensstudio@gmail.com',
      'eyefashion@gmail.com',
    ];
    const isTestCredential = otpBypassAllowed(testSellerEmails, email);

    if (isTestCredential) {
      // Direct login for test credentials
      const factor = await consoleSecondFactor('seller', seller);
      if (!factor.allow) {
        return res.json({ success: true, ...factor.challenge });
      }
      const token = generateSellerToken(seller._id);
      seller.loginTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours for sellers
      seller.lastLoginAt = new Date();
      seller.isOnline = true;
      await seller.save();

      res.json({
        success: true,
        message: 'Login successful.',
        token,
        seller: seller.toJSON(),
      });
    } else {
      const { getMfaState } = await import('../services/mfa.js');
      const st0 = await getMfaState('seller', seller._id);
      if (st0.totpSecretEnc) {
        const { createChallenge } = await import('./mfa.js');
        return res.json({ success: true, ...(await createChallenge('seller', seller, 'totp')) });
      }
      // Generate OTP for login verification (production flow)
      const loginOtp = otpGenerator.generate(6, {
        upperCaseAlphabets: false,
        specialChars: false,
        lowerCaseAlphabets: false,
      });

      stampOtp(seller, 'loginOtp', loginOtp);
      /* One policy for every console: five minutes, and a stamp of when it went
         out so a resend can be rate-limited for this seller alone. */
      seller.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
      seller.loginOtpSentAt = new Date();
      await seller.save();

      const delivery = describeOtpDelivery(await sendOtpBounded(email, loginOtp, 'login'), { purpose: 'shop sign-in' });
      if (!delivery.ok) {
        return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
      }

      res.json({
        success: true,
        message: delivery.message,
        devCode: delivery.devCode,
        requiresOTP: true,
        sellerId: seller._id,
      });
    }
  } catch (error) {
    console.error('Seller login error:', error);
    res.status(500).json({ success: false, message: 'Server error during login.', error: error.message });
  }
});

/**
 * @route   POST /api/seller/resend-login-otp
 * @desc    Send a fresh code. Refused for 60 seconds after the last one, and the
 *          previous code stops working the moment a new one is issued - which is
 *          the point of a resend, not a side effect.
 * @access  Public (the seller is mid-sign-in and has no session yet)
 */
router.post('/resend-login-otp', otpLimiter, async (req, res) => {
  try {
    const { sellerId } = req.body;
    const seller = sellerId ? await Seller.findById(sellerId) : null;
    /* One answer for "no such seller" and "too soon", so this cannot be used to
       find out which ids exist. */
    if (!seller) {
      return res.status(400).json({ success: false, message: 'Request a new code from the sign-in screen.' });
    }

    const gate = canResend({ lastSentAt: seller.loginOtpSentAt });
    if (!gate.ok) {
      return res.status(429).json({ success: false, message: gate.message, retryAfterSeconds: gate.retryAfterSeconds });
    }

    const loginOtp = otpGenerator.generate(6, {
      upperCaseAlphabets: false,
      specialChars: false,
      lowerCaseAlphabets: false,
    });

    stampOtp(seller, 'loginOtp', loginOtp);
    seller.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    seller.loginOtpSentAt = new Date();
    await seller.save();

    const delivery = describeOtpDelivery(await sendOtpBounded(seller.email, loginOtp, 'login'), {
      purpose: 'shop sign-in',
    });
    if (!delivery.ok) {
      return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
    }

    res.json({
      success: true,
      message: delivery.message,
      devCode: delivery.devCode,
      retryAfterSeconds: cooldownLeft(seller.loginOtpSentAt),
    });
  } catch (error) {
    console.error('Seller resend OTP error:', error.message);
    res.status(500).json({ success: false, message: 'Could not send a new code.' });
  }
});

router.post('/verify-login-otp', otpLimiter, async (req, res) => {
  try {
    const { sellerId, otp } = req.body;

    if (!sellerId || !otp) {
      return res.status(400).json({ success: false, message: 'Seller ID and OTP are required.' });
    }

    const seller = await Seller.findById(sellerId);
    /*
     * NOT FOUND, WRONG CODE and EXPIRED now answer one identical sentence. The old
     * 404 "X not found" was a free oracle for enumerating console identities -
     * and the digest lookup returns false for all three cases anyway, so the
     * separate guards carried disclosure for zero diagnostic value.
     */
    if (
      !matchOtp(seller, 'loginOtp', otp) ||
      !(seller && seller.loginOtpExpiry && new Date() <= seller.loginOtpExpiry)
    ) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    seller.loginOtp = undefined;
    seller.loginOtpExpiry = undefined;
    seller.lastLoginAt = new Date();
    seller.isOnline = true;
    await seller.save();

    const token = generateSellerToken(seller._id);

    res.json({
      success: true,
      message: 'Login successful.',
      token,
      seller: seller.toJSON(),
    });
  } catch (error) {
    console.error('Verify login OTP error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.post('/logout', verifySeller, async (req, res) => {
  try {
    req.seller.isOnline = false;
    await req.seller.save();
    // Dropping the browser copy was never enough: anything signed in with this
    // token - a second tab, a borrowed laptop - kept working for 24 hours.
    await revokeAuthorization(req.headers.authorization, 'seller');

    res.json({ success: true, message: 'Logged out successfully.' });
  } catch (error) {
    console.error('Seller logout error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.get('/me', verifySeller, async (req, res) => {
  try {
    res.json({
      success: true,
      seller: req.seller.toJSON(),
    });
  } catch (error) {
    console.error('Get seller profile error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/update-profile', verifySeller, async (req, res) => {
  /* owner doctrine: portal bindings are pre-set and VIEW-ONLY from the panel;
       changes go through the admin recovery desk (which verifies the target
       contact by OTP before committing). Any attempt here is refused loudly. */
  if (req.body && (req.body.email || req.body.phone)) {
    return res.status(403).json({
      success: false,
      code: 'bindings_admin_managed',
      message:
        'Your sign-in email and phone cannot be changed from the seller panel. Write to support@apnaoptician.in — we verify and update them for you.',
    });
  }
  try {
    const { storeName, storeDescription, storeLogo, storeBanner } = req.body;

    const updateData = {};
    if (storeName) updateData.storeName = storeName;
    if (storeDescription !== undefined) updateData.storeDescription = storeDescription;
    if (storeLogo) updateData.storeLogo = storeLogo;
    if (storeBanner) updateData.storeBanner = storeBanner;

    const seller = await Seller.findByIdAndUpdate(req.seller._id, updateData, { new: true, runValidators: true });

    res.json({
      success: true,
      message: 'Profile updated successfully.',
      seller: seller.toJSON(),
    });
  } catch (error) {
    console.error('Update seller profile error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.get('/orders', verifySeller, async (req, res) => {
  try {
    const sellerId = req.seller._id;
    const { status, page = 1, limit = 10, q } = req.query;

    const query = { seller: sellerId };
    if (status) query.orderStatus = status;
    /*
     * A shop with a few hundred orders cannot work from a page of ten sorted by
     * date, so the panel searches by order number, buyer phone or name. The
     * pattern is escaped because it comes from a query string.
     */
    if (q && String(q).trim()) {
      const needle = String(q)
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(needle, 'i');
      query.$or = [
        { orderNumber: rx },
        { 'shippingAddress.phone': rx },
        { 'shippingAddress.name': rx },
        { 'shippingAddress.pincode': rx },
      ];
    }

    const orders = await Order.find(query)
      .populate('items.product', 'title images price')
      // Lines carry their own sold price; the seller list must show what was
      // charged, not what the item costs today.
      .select(
        'orderNumber orderStatus createdAt deliveredAt totalAmount subtotal paymentMethod paymentStatus shippingAddress items user deliveryAssignmentMode assignedDeliveryPartner'
      )
      .populate('user', 'name email phone')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);

    const total = await Order.countDocuments(query);

    res.json({
      success: true,
      orders,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Get seller orders error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/orders/:id/status', verifySeller, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const sellerId = req.seller._id;

    const validTransitions = {
      pending: ['confirmed', 'cancelled'],
      confirmed: ['packed', 'cancelled'],
      packed: ['picked_up'],
      picked_up: ['in_transit'],
      in_transit: ['delivered'],
    };

    const order = await Order.findOne({ _id: id, seller: sellerId });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (!validTransitions[order.orderStatus] || !validTransitions[order.orderStatus].includes(status)) {
      return res
        .status(400)
        .json({ success: false, message: `Cannot transition from ${order.orderStatus} to ${status}.` });
    }

    order.orderStatus = status;
    order.deliveryJourney = order.deliveryJourney || [];
    order.deliveryJourney.push({
      status,
      note: `${status.replace(/_/g, ' ')} by seller`,
      at: new Date(),
    });
    if (status === 'delivered') {
      order.deliveryDate = new Date();
      order.deliveredAt = new Date();
      // Cash-on-delivery money is collected at the doorstep; without this the
      // order stays `pending` forever and never qualifies for a payout.
      if (order.paymentMethod === 'cod') {
        order.paymentStatus = 'completed';
        // Recorded here too: cash reaches the platform through the seller
        // hand-off as often as through a partner, and a reconciliation that
        // covers only one of the two paths is worse than none, because the
        // number looks plausible right up to the shift it is wrong about.
        order.cashCollected = Math.round((Number(order.totalAmount) || 0) * 100) / 100;
        order.cashCollectedAt = new Date();
        order.cashCollectedBy = `seller:${String(order.seller?._id || order.seller || '')}`;
      }
    }
    await order.save();

    /*
     * Telling the buyer what just happened to their order.
     *
     * This used to be an email only, so a customer watching the app saw nothing
     * change until an inbox arrived (or never, when SMTP is not configured - which
     * is the development and CI state), and the seller's own status update looked
     * like it had no effect at all. The row goes to the person who owns the order;
     * the assigned partner is told because they are now expected to be somewhere.
     */
    try {
      const { notifyAccount, notifyPartner } = await import('../services/notifications.js');
      const statusLines = {
        confirmed: ['Order confirmed', 'The shop confirmed your order and is preparing it.'],
        packed: ['Order packed', 'Your order is packed and waiting to be picked up.'],
        shipped: ['Order shipped', 'Your order is on its way.'],
        out_for_delivery: ['Out for delivery', 'A delivery partner is bringing your order today.'],
        delivered: ['Delivered', 'Your order has been delivered.'],
        cancelled: [
          'Order cancelled',
          'The shop cancelled this order. Any payment is refunded to the original method.',
        ],
      };
      const line = statusLines[status] || [`Order ${status}`, `Your order status is now ${status}.`];
      await notifyAccount({
        user: order.user,
        title: line[0],
        message: `${order.orderNumber}: ${line[1]}`,
        type: 'order',
        data: { orderId: String(order._id), orderNumber: order.orderNumber, status: status },
        io: req.app.get('io'),
      });
      if (['packed', 'picked_up', 'in_transit'].includes(status) && order.assignedDeliveryPartner) {
        await notifyPartner({
          partnerId: order.assignedDeliveryPartner,
          title: orderStatus === 'packed' ? 'A run is ready for pickup' : 'Your run is live',
          message: `${order.orderNumber} is ${status.replace(/_/g, ' ')}${order.pickupLocation?.address ? ` - pickup at ${order.pickupLocation.address}` : ''}.`,
          type: 'delivery',
          data: { orderId: String(order._id), orderNumber: order.orderNumber },
          io: req.app.get('io'),
        });
      }
    } catch (noteErr) {
      // The status change already succeeded; a missed notification is reported, never allowed to fail the seller's action.
      console.error(
        JSON.stringify({
          event: 'order_status_notify_failed',
          order: order.orderNumber,
          message: String(noteErr.message).slice(0, 140),
        })
      );
    }

    // Tell the customer what changed. Populated lazily so the mail carries the
    // buyer address; a failure here must never break the seller's action.
    // Delivery completed -> book the platform commission automatically.
    await settleDeliveredOrder(order);

    try {
      const withBuyer = await Order.findById(order._id).populate('user', 'email name');
      if (withBuyer?.user?.email) {
        await sendOrderStatusNotification(withBuyer.user.email, withBuyer, status);
      }
    } catch (mailErr) {
      console.error('Order status email skipped:', mailErr.message);
    }

    /*
     * A packed parcel is ready to move, so this is where the run goes out to
     * nearby partners. It fires after the reply is sent and only ever logs its
     * failures: a seller must never see their status update fail because the
     * dispatch system had a problem.
     */
    if (status === 'packed' && order.deliveryAssignmentMode !== 'self') {
      const { offerQueue } = await import('../services/partnerDispatch.js');
      setTimeout(() => {
        offerQueue(order._id, req.app.get('io'))
          .then((r) => {
            if (!r.success && r.error) console.error('Partner cascade for', order.orderNumber, ':', r.error);
          })
          .catch((e) => console.error('Partner cascade threw for', order.orderNumber, ':', e.message));
      }, 0);
    }

    res.json({
      success: true,
      message: `Order status updated to ${status}.`,
      order,
    });
  } catch (error) {
    console.error('Update order status error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/orders/:id/pack', verifySeller, async (req, res) => {
  try {
    const { id } = req.params;
    const sellerId = req.seller._id;

    const order = await Order.findOne({ _id: id, seller: sellerId });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    if (order.orderStatus !== 'confirmed') {
      return res.status(400).json({ success: false, message: 'Order must be confirmed before packing.' });
    }

    order.orderStatus = 'packed';
    await order.save();

    res.json({
      success: true,
      message: 'Order marked as packed.',
      order,
    });
  } catch (error) {
    console.error('Pack order error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.get('/analytics', verifySeller, async (req, res) => {
  try {
    const sellerId = req.seller._id;

    const totalOrders = await Order.countDocuments({ seller: sellerId });
    const pendingOrders = await Order.countDocuments({ seller: sellerId, orderStatus: 'pending' });
    const confirmedOrders = await Order.countDocuments({ seller: sellerId, orderStatus: 'confirmed' });
    const deliveredOrders = await Order.countDocuments({ seller: sellerId, orderStatus: 'delivered' });
    const cancelledOrders = await Order.countDocuments({ seller: sellerId, orderStatus: 'cancelled' });

    const revenueResult = await Order.aggregate([
      { $match: { seller: sellerId, paymentStatus: 'completed', orderStatus: { $ne: 'cancelled' } } },
      { $group: { _id: null, totalRevenue: { $sum: '$totalAmount' }, avgOrderValue: { $avg: '$totalAmount' } } },
    ]);

    const totalRevenue = revenueResult[0]?.totalRevenue || 0;
    const avgOrderValue = revenueResult[0]?.avgOrderValue || 0;

    const totalProducts = await Product.countDocuments({ seller: sellerId });
    const activeProducts = await Product.countDocuments({ seller: sellerId, isActive: true });

    const last7Days = new Date();
    last7Days.setDate(last7Days.getDate() - 7);

    const recentOrders = await Order.find({
      seller: sellerId,
      createdAt: { $gte: last7Days },
    }).sort({ createdAt: -1 });

    res.json({
      success: true,
      analytics: {
        totalOrders,
        pendingOrders,
        confirmedOrders,
        deliveredOrders,
        cancelledOrders,
        totalRevenue,
        avgOrderValue: Math.round(avgOrderValue),
        totalProducts,
        activeProducts,
        recentOrders: recentOrders.length,
      },
    });
  } catch (error) {
    console.error('Get analytics error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.get('/pickups', verifySeller, async (req, res) => {
  try {
    const sellerId = req.seller._id;

    const orders = await Order.find({
      seller: sellerId,
      orderStatus: { $in: ['packed', 'picked_up'] },
      pickupDate: { $exists: true, $ne: null },
    })
      .sort({ pickupDate: 1 })
      .limit(20);

    res.json({
      success: true,
      pickups: orders.map((order) => ({
        orderId: order._id,
        orderNumber: order.orderNumber,
        pickupDate: order.pickupDate,
        status: order.orderStatus,
        trackingId: order.shiprocketTrackingId,
        trackingUrl: order.shiprocketTrackingUrl,
      })),
    });
  } catch (error) {
    console.error('Get pickups error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/products/:id/offer', verifySeller, async (req, res) => {
  try {
    const { type, value, startFrom, endAt } = req.body;

    const product = await Product.findOne({ _id: req.params.id, seller: req.seller._id });
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found or not owned by you.' });
    }

    if (product.isUnderSaleEvent) {
      return res
        .status(400)
        .json({ success: false, message: 'Cannot modify offers while product is under a platform sale event.' });
    }

    product.sellerOffer = {
      type: type || 'none',
      value: value || 0,
      isActive: type && type !== 'none' && value > 0,
      startFrom: startFrom ? new Date(startFrom) : undefined,
      endAt: endAt ? new Date(endAt) : undefined,
    };

    if (product.sellerOffer.isActive && product.sellerOffer.type === 'percentage') {
      product.discountedPrice = Math.round(product.price * (1 - product.sellerOffer.value / 100));
      product.effectivePrice = product.discountedPrice;
    } else {
      product.discountedPrice = product.price;
      product.effectivePrice = product.price;
    }

    await product.save();

    res.json({ success: true, message: 'Offer updated successfully.', product });
  } catch (error) {
    console.error('Update offer error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.delete('/products/:id/offer', verifySeller, async (req, res) => {
  try {
    const product = await Product.findOne({ _id: req.params.id, seller: req.seller._id });
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found or not owned by you.' });
    }

    if (product.isUnderSaleEvent) {
      return res
        .status(400)
        .json({ success: false, message: 'Cannot remove offer while product is under a platform sale event.' });
    }

    product.sellerOffer = { type: 'none', value: 0, isActive: false };
    product.discountedPrice = product.price;
    product.effectivePrice = product.price;
    await product.save();

    res.json({ success: true, message: 'Offer removed successfully.', product });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Inventory Alerts
import {
  getSellerAlerts,
  markAlertAsRead,
  markAllAlertsAsRead,
  getUnreadAlertCount,
  checkInventoryLevels,
} from '../services/inventoryAlert.js';

router.get('/inventory-alerts', verifySeller, async (req, res) => {
  try {
    const alerts = await getSellerAlerts(req.seller._id, 50);
    res.json({ success: true, alerts });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.get('/inventory-alerts/unread-count', verifySeller, async (req, res) => {
  try {
    const count = await getUnreadAlertCount(req.seller._id);
    res.json({ success: true, count });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/inventory-alerts/:id/read', verifySeller, async (req, res) => {
  try {
    const alert = await markAlertAsRead(req.params.id);
    if (!alert) {
      return res.status(404).json({ success: false, message: 'Alert not found.' });
    }
    res.json({ success: true, alert });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/inventory-alerts/read-all', verifySeller, async (req, res) => {
  try {
    await markAllAlertsAsRead(req.seller._id);
    res.json({ success: true, message: 'All alerts marked as read.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.post('/inventory-alerts/check', verifySeller, async (req, res) => {
  try {
    const alerts = await checkInventoryLevels(req.seller._id);
    res.json({ success: true, alerts, count: alerts.length });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Seller Payouts
import { getSellerPayoutLedger } from '../services/sellerPayout.js';

router.get('/payouts/history', verifySeller, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 20;
    const ledger = await getSellerPayoutLedger(req.seller._id, limit);
    res.json({
      success: true,
      data: ledger.payouts,
      payouts: ledger.payouts,
      summary: {
        earnings: ledger.earnings,
        grossSales: ledger.grossSales,
        commission: ledger.commission,
        paid: ledger.paid,
        promised: ledger.promised,
        failed: ledger.failed,
        failedCount: ledger.failedCount,
        outstanding: ledger.outstanding,
        deliveredOrders: ledger.deliveredOrders,
        codUncollected: ledger.codUncollected,
        lastPayoutAt: ledger.lastPayoutAt,
        latestDeliveredAt: ledger.latestDeliveredAt,
      },
      recentDeliveries: ledger.recentDeliveries,
      // bankAccount is a subdocument, not a string, so pulling the whole thing
      // onto the screen would have rendered [object Object] as the account number.
      bank: {
        accountNumber: req.seller.bankAccount?.accountNumber || '',
        ifscCode: req.seller.bankAccount?.ifscCode || '',
        bankName: req.seller.bankAccount?.bankName || '',
        accountHolderName: req.seller.bankAccount?.accountHolderName || req.seller.storeName || '',
      },
    });
  } catch (error) {
    console.error('Seller payout ledger error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// ===========================================
// VARIANT-LEVEL INVENTORY MANAGEMENT
// ===========================================

/**
 * GET /api/seller/inventory
 * Get all products with variant-level stock details
 */
router.get('/inventory', verifySeller, async (req, res) => {
  try {
    const sellerId = req.seller._id;
    const { category, stockFilter, search } = req.query;

    const query = { seller: sellerId };
    if (category) query.category = category;
    if (search) {
      query.$or = [{ title: { $regex: search, $options: 'i' } }, { brand: { $regex: search, $options: 'i' } }];
    }

    let products = await Product.find(query).sort({ createdAt: -1 });

    // Apply stock filters
    if (stockFilter === 'in') {
      products = products.filter((p) => p.stock > 10);
    } else if (stockFilter === 'low') {
      products = products.filter((p) => p.stock > 0 && p.stock <= 10);
    } else if (stockFilter === 'out') {
      products = products.filter((p) => !p.stock || p.stock === 0);
    }

    // Calculate variant-level totals
    const inventoryData = products.map((product) => {
      const variantStock = (product.variants || []).reduce((sum, v) => sum + (v.stock || 0), 0);
      const totalVariants = (product.variants || []).length;
      const activeVariants = (product.variants || []).filter((v) => v.isActive).length;
      const lowStockVariants = (product.variants || []).filter((v) => v.stock > 0 && v.stock <= 5).length;
      const outOfStockVariants = (product.variants || []).filter((v) => !v.stock || v.stock === 0).length;

      return {
        ...product.toObject(),
        variantStock,
        // The client reads `totalStock`; keep both names so the inventory
        // summary cannot disagree with the variant rows it renders.
        totalStock: product.variants && product.variants.length ? variantStock : product.stock || 0,
        totalVariants,
        activeVariants,
        lowStockVariants,
        outOfStockVariants,
      };
    });

    res.json({
      success: true,
      data: inventoryData,
      summary: {
        totalProducts: inventoryData.length,
        totalStock: inventoryData.reduce((sum, p) => sum + (p.stock || 0), 0),
        lowStockProducts: inventoryData.filter((p) => p.stock > 0 && p.stock <= 10).length,
        outOfStockProducts: inventoryData.filter((p) => !p.stock || p.stock === 0).length,
      },
    });
  } catch (error) {
    console.error('Get seller inventory error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * POST /api/seller/inventory/:productId/variants
 * Add a new variant to a product
 */
router.post('/inventory/:productId/variants', verifySeller, async (req, res) => {
  try {
    const { productId } = req.params;
    const sellerId = req.seller._id;
    const { color, size, gender, price, originalPrice, stock, sku, images } = req.body;

    const product = await Product.findOne({ _id: productId, seller: sellerId });
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found or not owned by you.' });
    }

    // Check for duplicate variant
    const existingVariant = product.variants.find((v) => v.color === color && v.size === size && v.gender === gender);
    if (existingVariant) {
      return res
        .status(400)
        .json({ success: false, message: 'Variant with same color, size, and gender already exists.' });
    }

    const newVariant = {
      color: color || '',
      size: size || '',
      gender: gender || 'unisex',
      price: price || product.price,
      originalPrice: originalPrice || price || product.price,
      stock: stock || 0,
      sku: sku || `${product.modelNumber || product._id}-${color || 'X'}-${size || 'X'}-${gender || 'U'}`,
      images: images || [],
      isActive: true,
    };

    product.variants.push(newVariant);

    // Recalculate total stock from variants
    const totalVariantStock = product.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
    if (totalVariantStock > 0) {
      product.stock = totalVariantStock;
    }

    await product.save();

    res.json({
      success: true,
      message: 'Variant added successfully',
      data: product,
    });
  } catch (error) {
    console.error('Add variant error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * PUT /api/seller/inventory/:productId/variants/:variantId
 * Update a specific variant
 */
router.put('/inventory/:productId/variants/:variantId', verifySeller, async (req, res) => {
  try {
    const { productId, variantId } = req.params;
    const sellerId = req.seller._id;
    const updateData = req.body;

    const product = await Product.findOne({ _id: productId, seller: sellerId });
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found or not owned by you.' });
    }

    const variantIndex = product.variants.findIndex((v) => v._id.toString() === variantId);
    if (variantIndex === -1) {
      return res.status(404).json({ success: false, message: 'Variant not found.' });
    }

    // Update variant fields
    const allowedFields = ['color', 'size', 'gender', 'price', 'originalPrice', 'stock', 'sku', 'images', 'isActive'];
    for (const field of allowedFields) {
      if (updateData[field] !== undefined) {
        product.variants[variantIndex][field] = updateData[field];
      }
    }

    // Recalculate total stock from variants
    const totalVariantStock = product.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
    product.stock = totalVariantStock;

    await product.save();

    res.json({
      success: true,
      message: 'Variant updated successfully',
      data: product,
    });
  } catch (error) {
    console.error('Update variant error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * DELETE /api/seller/inventory/:productId/variants/:variantId
 * Remove a variant from a product
 */
router.delete('/inventory/:productId/variants/:variantId', verifySeller, async (req, res) => {
  try {
    const { productId, variantId } = req.params;
    const sellerId = req.seller._id;

    const product = await Product.findOne({ _id: productId, seller: sellerId });
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found or not owned by you.' });
    }

    const variantIndex = product.variants.findIndex((v) => v._id.toString() === variantId);
    if (variantIndex === -1) {
      return res.status(404).json({ success: false, message: 'Variant not found.' });
    }

    product.variants.splice(variantIndex, 1);

    // Recalculate total stock
    const totalVariantStock = product.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
    product.stock = totalVariantStock;

    await product.save();

    res.json({
      success: true,
      message: 'Variant removed successfully',
      data: product,
    });
  } catch (error) {
    console.error('Delete variant error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * POST /api/seller/inventory/bulk-variants
 * Bulk update variant stock levels
 */
router.post('/inventory/bulk-variants', verifySeller, async (req, res) => {
  try {
    const sellerId = req.seller._id;
    const { updates } = req.body;

    if (!updates || !Array.isArray(updates)) {
      return res.status(400).json({ success: false, message: 'Updates array is required.' });
    }

    const results = [];
    for (const update of updates) {
      const { productId, variantId, stock, price } = update;

      const product = await Product.findOne({ _id: productId, seller: sellerId });
      if (!product) {
        results.push({ productId, variantId, success: false, message: 'Product not found' });
        continue;
      }

      const variantIndex = product.variants.findIndex((v) => v._id.toString() === variantId);
      if (variantIndex === -1) {
        results.push({ productId, variantId, success: false, message: 'Variant not found' });
        continue;
      }

      if (stock !== undefined) product.variants[variantIndex].stock = stock;
      if (price !== undefined) product.variants[variantIndex].price = price;

      // Recalculate total stock
      const totalVariantStock = product.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
      product.stock = totalVariantStock;

      await product.save();
      results.push({ productId, variantId, success: true, newStock: product.variants[variantIndex].stock });
    }

    res.json({
      success: true,
      message: 'Bulk update completed',
      data: results,
    });
  } catch (error) {
    console.error('Bulk variant update error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * GET /api/seller/returns
 * Get seller's return requests
 */
router.get('/returns', verifySeller, async (req, res) => {
  try {
    const { getSellerReturns } = await import('../services/returns.js');
    const result = await getSellerReturns(req.seller._id);
    if (result.success) {
      res.json({ success: true, data: result.returns });
    } else {
      res.status(400).json({ success: false, message: result.error });
    }
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * POST /api/seller/returns/:id/approve
 * Seller approves a return
 */
router.post('/returns/:id/approve', verifySeller, async (req, res) => {
  try {
    const { approveReturnRequest } = await import('../services/returns.js');
    const result = await approveReturnRequest(req.params.id, req.body.adminNotes || '');
    if (result.success) {
      res.json({ success: true, message: 'Return approved', data: result.returnRequest });
    } else {
      res.status(400).json({ success: false, message: result.error });
    }
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * POST /api/seller/returns/:id/reject
 * Seller rejects a return
 */
router.post('/returns/:id/reject', verifySeller, async (req, res) => {
  try {
    const { rejectReturnRequest } = await import('../services/returns.js');
    const result = await rejectReturnRequest(req.params.id, req.body.reason || '');
    if (result.success) {
      res.json({ success: true, message: 'Return rejected', data: result.returnRequest });
    } else {
      res.status(400).json({ success: false, message: result.error });
    }
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

export default router;
