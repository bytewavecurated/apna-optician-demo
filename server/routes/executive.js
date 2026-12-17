import express from 'express';
import { stampOtp, matchOtp } from '../services/otpCode.js';
import { OTP_TTL_SECONDS, canResend, cooldownLeft } from '../services/otpPolicy.js';
import { authLimiter, otpLimiter } from '../middleware/rateLimiter.js';
import { signSession, logoutHandler } from '../services/session.js';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import otpGenerator from 'otp-generator';
import Executive from '../models/Executive.js';
import StaffRole from '../models/StaffRole.js';
import User from '../models/User.js';
import Seller from '../models/Seller.js';
import Order from '../models/Order.js';
import { consoleSecondFactor } from '../services/consoleGuard.js';
import { LOGIN_LOCK_ATTEMPTS, LOGIN_LOCK_MINUTES } from '../config/authPolicy.js';
import { verifyToken, verifyAdmin, verifyExecutive } from '../middleware/auth.js';
import { describeOtpDelivery, sendOTP, sendOrderStatusNotification, sendOtpBounded } from '../services/email.js';
import { settleDeliveredOrder } from '../services/commissionTracking.js';
import { otpBypassAllowed } from '../config/authMode.js';
import { demoConsoleBlocked } from '../config/authMode.js';

const router = express.Router();

/*
 * Ends this session server-side. Without it, signing out only discarded the
 * token in one browser, and any other copy of that string kept working until it
 * expired on its own. See services/session.js.
 */
router.post('/logout', verifyExecutive, logoutHandler('executive'));

const generateExecutiveToken = (executiveId) => {
  return signSession({ id: executiveId, executiveId, role: 'executive' }, { expiresIn: '24h' });
};

// Executive Login
router.post('/login', authLimiter, async (req, res) => {
  /* production refuses public demo identities outright (env list in authMode) */
  if (demoConsoleBlocked(req.body?.email || ''))
    return res.status(403).json({
      success: false,
      message:
        'Demo console accounts are refused on production deployments. Use the real operator account, or set ALLOW_DEMO_SEED=true on staging.',
    });
  try {
    const { email, password } = req.body;

    const executive = await Executive.findOne({ email });
    if (!executive) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!executive.isActive) {
      return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
    }

    if (executive.isBanned) {
      return res.status(403).json({ success: false, message: 'Account has been banned.' });
    }

    // Check if account is locked
    if (executive.lockUntil && executive.lockUntil > new Date()) {
      const remainingTime = Math.ceil((executive.lockUntil - new Date()) / 1000 / 60);
      return res.status(423).json({
        success: false,
        message: `Account is locked. Please try again in ${remainingTime} minutes.`,
        locked: true,
        lockUntil: executive.lockUntil,
      });
    }

    const isMatch = await executive.comparePassword(password);
    if (!isMatch) {
      executive.failedLoginAttempts = (executive.failedLoginAttempts || 0) + 1;

      if (executive.failedLoginAttempts >= LOGIN_LOCK_ATTEMPTS) {
        executive.lockUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000);
        executive.failedLoginAttempts = 0;
        await executive.save();

        return res.status(423).json({
          success: false,
          message:
            `Too many failed attempts. Account locked for ${LOGIN_LOCK_MINUTES} ` +
            `minute${LOGIN_LOCK_MINUTES === 1 ? '' : 's'}.`,
          locked: true,
          lockUntil: executive.lockUntil,
        });
      }

      await executive.save();
      const remainingAttempts = 3 - executive.failedLoginAttempts;
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    executive.failedLoginAttempts = 0;
    executive.lockUntil = null;

    // Check if this is a test credential - bypass OTP for testing
    const testExecutiveEmails = ['executive.delivery@apnaoptician.in'];
    // Second-factor OTP may only be skipped outside production, and only
    // for the well-known seededdemo accounts whose password is also public.
    const isTestCredential = otpBypassAllowed(testExecutiveEmails, email);

    if (isTestCredential) {
      // Direct login for test credentials
      const factor = await consoleSecondFactor('executive', executive);
      if (!factor.allow) {
        return res.json({ success: true, ...factor.challenge });
      }
      const token = generateExecutiveToken(executive._id);
      executive.loginTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
      executive.lastLoginAt = new Date();
      await executive.save();

      res.json({
        success: true,
        message: 'Login successful.',
        token,
        executive: executive.toJSON(),
      });
    } else {
      // Generate OTP
      const loginOtp = otpGenerator.generate(6, {
        upperCaseAlphabets: false,
        specialChars: false,
        lowerCaseAlphabets: false,
      });

      stampOtp(executive, 'loginOtp', loginOtp);
      executive.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
      executive.loginOtpSentAt = new Date();
      await executive.save();

      const delivery = describeOtpDelivery(await sendOtpBounded(email, loginOtp, 'login'), {
        purpose: 'executive sign-in',
      });
      if (!delivery.ok) {
        return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
      }

      res.json({
        success: true,
        requiresOTP: true,
        message: delivery.message,
        devCode: delivery.devCode,
        executiveId: executive._id,
      });
    }
  } catch (error) {
    console.error('Executive login error:', error);
    res.status(500).json({ success: false, message: 'Server error during login.', error: error.message });
  }
});

// Verify Executive Login OTP
/**
 * @route   POST /resend-login-otp
 * @desc    Send a fresh executive sign-in code. Refused for 60 seconds after the
 *          last one, and the previous code stops working the moment a new one is
 *          issued - which is the point of a resend, not a side effect.
 * @access  Public (the user is mid-sign-in and has no session yet)
 */
router.post('/resend-login-otp', otpLimiter, async (req, res) => {
  try {
    const executive = await Executive.findById(req.body?.executiveId);
    /* One answer for "no such record" and "too soon", so this cannot be used to
       find out which ids exist. */
    if (!executive) {
      return res.status(400).json({ success: false, message: 'Request a new code from the sign-in screen.' });
    }

    const gate = canResend({ lastSentAt: executive.loginOtpSentAt });
    if (!gate.ok) {
      return res.status(429).json({ success: false, message: gate.message, retryAfterSeconds: gate.retryAfterSeconds });
    }

    const loginOtp = otpGenerator.generate(6, {
      upperCaseAlphabets: false,
      specialChars: false,
      lowerCaseAlphabets: false,
    });

    stampOtp(executive, 'loginOtp', loginOtp);
    executive.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    executive.loginOtpSentAt = new Date();
    await executive.save();

    const delivery = describeOtpDelivery(await sendOtpBounded(executive.email, loginOtp, 'login'), {
      purpose: 'executive sign-in',
    });
    if (!delivery.ok) {
      return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
    }

    res.json({
      success: true,
      message: delivery.message,
      devCode: delivery.devCode,
      retryAfterSeconds: cooldownLeft(executive.loginOtpSentAt),
    });
  } catch (error) {
    console.error('executive resend OTP error:', error.message);
    res.status(500).json({ success: false, message: 'Could not send a new code.' });
  }
});

router.post('/verify-login-otp', otpLimiter, async (req, res) => {
  try {
    const { executiveId, otp } = req.body;

    if (!executiveId || !otp) {
      return res.status(400).json({ success: false, message: 'Executive ID and OTP are required.' });
    }

    const executive = await Executive.findById(executiveId);
    if (
      !matchOtp(executive, 'loginOtp', otp) ||
      !(executive && executive.loginOtpExpiry && new Date() <= executive.loginOtpExpiry)
    ) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    executive.loginOtp = undefined;
    executive.loginOtpExpiry = undefined;
    executive.lastLoginAt = new Date();
    await executive.save();

    const token = generateExecutiveToken(executive._id);

    res.json({
      success: true,
      message: 'Login successful.',
      token,
      executive: executive.toJSON(),
    });
  } catch (error) {
    console.error('Verify executive login OTP error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Get Executive Profile
router.get('/me', verifyExecutive, async (req, res) => {
  try {
    const executive = await Executive.findById(req.executive._id);

    if (!executive) {
      return res.status(404).json({ success: false, message: 'Executive not found.' });
    }

    res.json({
      success: true,
      executive: executive.toJSON(),
    });
  } catch (error) {
    console.error('Get executive profile error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Get Executive Dashboard Stats
router.get('/dashboard', verifyExecutive, async (req, res) => {
  try {
    const executive = await Executive.findById(req.executive._id);

    if (!executive) {
      return res.status(404).json({ success: false, message: 'Executive not found.' });
    }

    let stats = {};

    switch (executive.department) {
      case 'users':
        stats.totalUsers = await User.countDocuments();
        stats.activeUsers = await User.countDocuments({ isActive: true });
        break;
      case 'sellers':
        stats.totalSellers = await Seller.countDocuments();
        stats.pendingSellers = await Seller.countDocuments({ isVerified: false });
        break;
      case 'orders':
        stats.totalOrders = await Order.countDocuments();
        stats.pendingOrders = await Order.countDocuments({ orderStatus: 'pending' });
        break;
      case 'delivery':
        stats.totalDeliveries = await Order.countDocuments();
        stats.deliveredOrders = await Order.countDocuments({ orderStatus: 'delivered' });
        break;
      default:
        stats = {};
    }

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error('Get dashboard stats error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/*
 * Desk team.
 *
 * These endpoints used to read and write a private `ExecutiveStaff` collection:
 * records with a password field, and no login route anywhere that accepts it. So
 * every person "added" from the desk was an account nobody could sign in to, while
 * the staff workspace was fed by entirely separate accounts only an administrator
 * could create. Both desks now manage the same User + StaffRole pair, and an
 * executive's view is limited to their own department.
 */
const STAFF_ROLES = [
  'blog_manager',
  'doc_verifier',
  'user_manager',
  'seller_manager',
  'finance_manager',
  'delivery_manager',
  'pickup_manager',
];

/** Only this department's records, unless a hire predates the department field. */
const inOwnDepartment = (executive, staff) =>
  !executive?.department || !staff.department || staff.department === executive.department;

router.get('/staff', verifyExecutive, async (req, res) => {
  try {
    const executive = await Executive.findById(req.executive._id);
    if (!executive) return res.status(404).json({ success: false, message: 'Executive not found.' });

    const query = executive.department ? { department: executive.department } : {};
    const staff = await StaffRole.find(query).populate('admin', 'name email').sort({ createdAt: -1 }).limit(200).lean();

    const rows = [];
    for (const s of staff) {
      const account = await User.findOne({ email: s.email }).select('isActive lastLoginAt').lean();
      rows.push({ ...s, hasLogin: !!account, accountActive: !!account?.isActive });
    }
    res.json({ success: true, data: rows, staff: rows });
  } catch (error) {
    console.error('Get team error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.post('/staff', verifyExecutive, async (req, res) => {
  try {
    const executive = await Executive.findById(req.executive._id);
    if (!executive) return res.status(404).json({ success: false, message: 'Executive not found.' });

    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();
    const role = String(req.body.role || '').trim();
    const password = String(req.body.password || '');
    const permissions = Array.isArray(req.body.permissions) ? req.body.permissions.map(String) : [];

    if (!name || !email) return res.status(400).json({ success: false, message: 'Name and email are required.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      return res.status(400).json({ success: false, message: 'A valid email address is required.' });
    if (!STAFF_ROLES.includes(role)) {
      return res.status(400).json({ success: false, message: `Role must be one of: ${STAFF_ROLES.join(', ')}` });
    }
    if (password && (password.length < 8 || !/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(password))) {
      return res
        .status(400)
        .json({ success: false, message: 'Password needs 8+ characters with upper, lower and a number.' });
    }
    if (await StaffRole.findOne({ email })) {
      return res.status(400).json({ success: false, message: 'A staff record for this email already exists.' });
    }

    // A generated password is returned once. A desk that cannot hand over the
    // credentials it just created has produced an unusable account, which is
    // precisely what this endpoint used to do.
    const generated = !password;
    const tempPassword = generated ? `Staff${Date.now()}@` : password;

    let account = await User.findOne({ email });
    if (!account) {
      account = await User.create({
        name,
        email,
        password: tempPassword,
        phone: String(req.body.phone || ''),
        role: 'staff',
      });
    } else if (!account.isActive) {
      account.isActive = true;
      await account.save();
    }

    const staff = await StaffRole.create({
      admin: executive.createdBy || null,
      createdByExecutive: executive._id,
      email,
      name,
      role,
      permissions,
      department: executive.department || '',
    });

    res.status(201).json({
      success: true,
      message: 'Team member added.',
      tempPassword: generated ? tempPassword : undefined,
      loginCreated: !password && !!account,
      data: staff,
    });
  } catch (error) {
    console.error('Add team member error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/staff/:id', verifyExecutive, async (req, res) => {
  try {
    const executive = await Executive.findById(req.executive._id);
    const staff = await StaffRole.findById(req.params.id);
    if (!staff) return res.status(404).json({ success: false, message: 'Staff record not found.' });
    if (!inOwnDepartment(executive, staff)) {
      return res.status(403).json({ success: false, message: 'That person is not part of your department.' });
    }

    const role = String(req.body.role || '').trim();
    if (role) {
      if (!STAFF_ROLES.includes(role)) {
        return res.status(400).json({ success: false, message: `Role must be one of: ${STAFF_ROLES.join(', ')}` });
      }
      staff.role = role;
    }
    if (Array.isArray(req.body.permissions)) staff.permissions = req.body.permissions.map(String);
    if (req.body.isActive !== undefined) staff.isActive = !!req.body.isActive;
    await staff.save();

    // The workspace trusts the account, so both halves change together: leaving
    // an "off" staff record attached to a live login keeps a disabled person
    // signing in.
    await User.updateOne({ email: staff.email, role: 'staff' }, { $set: { isActive: !!staff.isActive } });
    res.json({ success: true, message: 'Team member updated.', data: staff });
  } catch (error) {
    console.error('Update team member error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.delete('/staff/:id', verifyExecutive, async (req, res) => {
  try {
    const executive = await Executive.findById(req.executive._id);
    const staff = await StaffRole.findById(req.params.id);
    if (!staff) return res.status(404).json({ success: false, message: 'Staff record not found.' });
    if (!inOwnDepartment(executive, staff)) {
      return res.status(403).json({ success: false, message: 'That person is not part of your department.' });
    }

    // Deactivate rather than delete: this record may have verified prescriptions
    // or handled orders under its own id, and erasing it removes the audit trail
    // those decisions rely on.
    staff.isActive = false;
    await staff.save();
    await User.updateOne({ email: staff.email, role: 'staff' }, { $set: { isActive: false } });
    res.json({ success: true, message: 'Team member deactivated; their history is kept.' });
  } catch (error) {
    console.error('Deactivate team member error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Get Department Data
router.get('/department-data', verifyExecutive, async (req, res) => {
  try {
    const executive = await Executive.findById(req.executive._id);

    if (!executive) {
      return res.status(404).json({ success: false, message: 'Executive not found.' });
    }

    const { department } = req.query;
    let data = [];

    switch (department) {
      case 'users':
        data = await User.find().select('-password').limit(100);
        break;
      case 'sellers':
        data = await Seller.find().select('-password').limit(100);
        break;
      case 'orders':
        data = await Order.find().populate('user', 'name email').populate('seller', 'storeName').limit(100);
        break;
      case 'delivery':
        data = await Order.find().populate('user', 'name email').populate('seller', 'storeName').limit(100);
        break;
      default:
        data = [];
    }

    res.json({
      success: true,
      data,
    });
  } catch (error) {
    console.error('Get department data error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Executive dashboard endpoints
router.get('/dashboard/stats', verifyExecutive, async (req, res) => {
  try {
    const executiveId = req.executive._id;
    const scoped = { assignedExecutive: executiveId };

    const [totalOrders, delivered, inProgress, pending] = await Promise.all([
      Order.countDocuments(scoped),
      Order.countDocuments({ ...scoped, orderStatus: 'delivered' }),
      Order.countDocuments({ ...scoped, orderStatus: { $in: ['packed', 'picked_up', 'in_transit'] } }),
      Order.countDocuments({ ...scoped, orderStatus: { $in: ['pending', 'confirmed'] } }),
    ]);

    // Executives that are not yet attached to orders still get a meaningful
    // view of the queue they are responsible for.
    let queue = 0;
    if (totalOrders === 0) {
      queue = await Order.countDocuments({
        orderStatus: { $in: ['pending', 'confirmed', 'packed'] },
        assignmentStatus: { $in: ['pending', 'pending_acceptance', 'assigned', 'admin_required'] },
      });
    }

    res.json({
      success: true,
      data: {
        totalOrders: totalOrders || queue,
        completedOrders: delivered,
        inProgressOrders: inProgress,
        pendingOrders: pending || queue,
        department: req.executive.department || 'delivery',
      },
    });
  } catch (error) {
    console.error('Executive stats error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/deliveries/assigned', verifyExecutive, async (req, res) => {
  try {
    const executiveId = req.executive._id;

    let orders = await Order.find({ assignedExecutive: executiveId })
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('user', 'name email phone')
      .populate('seller', 'storeName phone email address city')
      .populate('assignedDeliveryPartner', 'name phone email vehicleType status')
      .populate('items.product', 'title images brand')
      .lean();

    // Nothing assigned yet: show the active delivery queue instead.
    if (orders.length === 0) {
      orders = await Order.find({ orderStatus: { $in: ['confirmed', 'packed', 'picked_up', 'in_transit'] } })
        .sort({ createdAt: -1 })
        .limit(100)
        .populate('user', 'name email phone')
        .populate('seller', 'storeName phone email address city')
        .populate('assignedDeliveryPartner', 'name phone email vehicleType status')
        .populate('items.product', 'title images brand')
        .lean();
    }

    const deliveries = orders.map((o) => ({
      _id: o._id,
      // `orderId` was never a field on an order, so the desk queue identified
      // every run as undefined and fell back to rendering the raw hex id.
      orderId: o.orderNumber || String(o._id),
      orderNumber: o.orderNumber,
      orderStatus: o.orderStatus,
      assignmentStatus: o.assignmentStatus,
      paymentStatus: o.paymentStatus,
      totalAmount: o.totalAmount,
      deliveryCharge: o.deliveryCharge,
      deliveryFee: o.deliveryFee || 0,
      deliveryDistanceKm: o.deliveryDistanceKm || 0,
      deliveryAssignmentMode: o.deliveryAssignmentMode || 'none',
      // A run the partner flagged from the door; the desk triages these first.
      deliveryIssue: o.deliveryIssue?.type
        ? {
            type: o.deliveryIssue.type,
            note: o.deliveryIssue.note || '',
            reportedAt: o.deliveryIssue.reportedAt,
            resolved: Boolean(o.deliveryIssue.resolvedAt),
          }
        : null,
      trackingId: o.shiprocketTrackingId || '',
      trackingUrl: o.shiprocketTrackingUrl || '',
      createdAt: o.createdAt,
      deliveredAt: o.deliveredAt || null,
      customer: o.user ? { name: o.user.name, email: o.user.email, phone: o.user.phone } : null,
      seller: o.seller
        ? {
            storeName: o.seller.storeName,
            phone: o.seller.phone,
            email: o.seller.email,
            city: o.seller.address?.city || '',
            address: [o.seller.address?.street, o.seller.address?.city, o.seller.address?.pincode]
              .filter(Boolean)
              .join(', '),
          }
        : null,
      deliveryPartner: o.assignedDeliveryPartner
        ? {
            name: o.assignedDeliveryPartner.name,
            phone: o.assignedDeliveryPartner.phone,
            email: o.assignedDeliveryPartner.email,
            vehicleType: o.assignedDeliveryPartner.vehicleType,
            status: o.assignedDeliveryPartner.status,
          }
        : null,
      shippingAddress: o.shippingAddress,
      pickupLocation: o.pickupLocation || null,
      deliveryLocation: o.deliveryLocation || null,
      deliveryJourney: o.deliveryJourney || [],
      items: (o.items || []).map((it) => ({
        name: it.name || it.product?.title || it.product?.name || 'Item',
        quantity: it.quantity,
        price: it.price,
        image: it.product?.images?.[0] || '',
        brand: it.product?.brand || '',
        variant: it.variant || {},
        lensConfig: it.lensConfig || null,
      })),
    }));

    res.json({ success: true, data: deliveries });
  } catch (error) {
    console.error('Executive deliveries error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/deliveries/:id', verifyExecutive, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('user', 'name email phone')
      .populate('seller', 'storeName phone email address')
      .populate('assignedDeliveryPartner', 'name phone email vehicleType status currentLocation')
      .populate('items.product', 'title images brand')
      .lean();

    if (!order) return res.json({ success: true, data: null });

    res.json({
      success: true,
      data: {
        _id: order._id,
        orderId: order.orderNumber || String(order._id),
        orderNumber: order.orderNumber,
        orderStatus: order.orderStatus,
        paymentStatus: order.paymentStatus,
        totalAmount: order.totalAmount,
        customer: order.user ? { name: order.user.name, email: order.user.email, phone: order.user.phone } : null,
        seller: order.seller ? { storeName: order.seller.storeName, phone: order.seller.phone } : null,
        deliveryPartner: order.assignedDeliveryPartner
          ? { name: order.assignedDeliveryPartner.name, phone: order.assignedDeliveryPartner.phone }
          : null,
        shippingAddress: order.shippingAddress,
        pickupLocation: order.pickupLocation || null,
        deliveryLocation: order.deliveryLocation || null,
        deliveryJourney: order.deliveryJourney || [],
        trackingId: order.shiprocketTrackingId || '',
        trackingUrl: order.shiprocketTrackingUrl || '',
        items: (order.items || []).map((it) => ({
          name: it.name || it.product?.title || it.product?.name || 'Item',
          quantity: it.quantity,
          price: it.price,
          image: it.product?.images?.[0] || '',
          lensConfig: it.lensConfig || null,
        })),
      },
    });
  } catch (error) {
    console.error('Executive delivery detail error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.put('/deliveries/:id/status', verifyExecutive, async (req, res) => {
  try {
    const { status, note } = req.body;
    const allowed = ['pending', 'confirmed', 'packed', 'picked_up', 'in_transit', 'delivered', 'cancelled'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid delivery status.' });
    }

    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });

    order.orderStatus = status;
    order.deliveryJourney.push({ status, note: note || 'Updated by executive', at: new Date() });
    if (status === 'delivered') {
      order.deliveredAt = new Date();
      order.deliveryDate = new Date();
    }
    await order.save();

    await settleDeliveredOrder(order);

    try {
      const withBuyer = await Order.findById(order._id).populate('user', 'email name');
      if (withBuyer?.user?.email) {
        await sendOrderStatusNotification(withBuyer.user.email, withBuyer, status);
      }
    } catch (mailErr) {
      console.error('Order status email skipped:', mailErr.message);
    }

    res.json({ success: true, message: 'Delivery status updated.', order });
  } catch (error) {
    console.error('Executive delivery status error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Customers served by this executive (distinct buyers on their orders).
/*
 * Clearing a partner's report once the desk have resolved it (re-dispatched, refund
 * agreed, address corrected). Without this the flag sits on the order forever and
 * the queue fills with runs nobody can un-stick.
 */
router.put('/deliveries/:id/issue/resolve', verifyExecutive, async (req, res) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });
    if (!order.deliveryIssue?.type)
      return res.status(400).json({ success: false, message: 'No open report on this run.' });
    // Clearing is a one-way action: without this a second click appends another
    // "resolved" entry to the timeline as if something had been done.
    if (order.deliveryIssue.resolvedAt) {
      return res.status(400).json({ success: false, message: 'That report was already marked resolved.' });
    }
    order.deliveryIssue.resolvedAt = new Date();
    order.deliveryIssue.resolvedBy = req.executive?._id || null;
    order.deliveryJourney = order.deliveryJourney || [];
    order.deliveryJourney.push({ status: order.orderStatus, note: 'Reported issue marked resolved', at: new Date() });
    await order.save();
    res.json({ success: true, message: 'Marked resolved.' });
  } catch (error) {
    console.error('Resolve delivery issue error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/customers', verifyExecutive, async (req, res) => {
  try {
    const orders = await Order.find({ assignedExecutive: req.executive._id })
      .limit(300)
      .select('user totalAmount orderStatus createdAt')
      .populate('user', 'name email phone')
      .lean();

    const byUser = {};
    orders.forEach((o) => {
      const uid = o.user?._id?.toString();
      if (!uid) return;
      if (!byUser[uid]) {
        byUser[uid] = {
          _id: uid,
          name: o.user.name,
          email: o.user.email,
          phone: o.user.phone,
          orders: 0,
          spent: 0,
          lastOrderAt: o.createdAt,
        };
      }
      byUser[uid].orders += 1;
      byUser[uid].spent += o.totalAmount || 0;
      if (o.createdAt && new Date(o.createdAt) > new Date(byUser[uid].lastOrderAt)) {
        byUser[uid].lastOrderAt = o.createdAt;
      }
    });

    res.json({ success: true, data: Object.values(byUser) });
  } catch (error) {
    console.error('Executive customers error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Reports for this executive: status split, revenue handled and daily volume.
router.get('/reports', verifyExecutive, async (req, res) => {
  try {
    const executiveId = req.executive._id;

    const [statusSplit, revenueAgg, dailyAgg] = await Promise.all([
      Order.aggregate([
        { $match: { assignedExecutive: new mongoose.Types.ObjectId(executiveId) } },
        { $group: { _id: '$orderStatus', count: { $sum: 1 }, amount: { $sum: '$totalAmount' } } },
      ]),
      Order.aggregate([
        { $match: { assignedExecutive: new mongoose.Types.ObjectId(executiveId) } },
        {
          $group: {
            _id: null,
            total: { $sum: '$totalAmount' },
            count: { $sum: 1 },
            deliveryFees: { $sum: '$deliveryFee' },
            distances: { $sum: '$deliveryDistanceKm' },
          },
        },
      ]),
      Order.aggregate([
        { $match: { assignedExecutive: new mongoose.Types.ObjectId(executiveId) } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            count: { $sum: 1 },
            amount: { $sum: '$totalAmount' },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 30 },
      ]),
    ]);

    const totals = revenueAgg[0] || { total: 0, count: 0, deliveryFees: 0, distances: 0 };

    res.json({
      success: true,
      data: {
        byStatus: statusSplit.map((s) => ({ status: s._id, count: s.count, amount: s.amount })),
        totals: {
          orders: totals.count,
          revenue: totals.total,
          deliveryFees: totals.deliveryFees,
          distanceKm: Math.round((totals.distances || 0) * 100) / 100,
        },
        daily: dailyAgg.map((d) => ({ date: d._id, count: d.count, amount: d.amount })),
      },
    });
  } catch (error) {
    console.error('Executive reports error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
