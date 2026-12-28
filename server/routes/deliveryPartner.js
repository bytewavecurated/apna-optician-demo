import { isQrConfigured, isCod, confirmQrPayment } from '../services/codQr.js';
import { otpBypassAllowed } from '../config/authMode.js';
import { stampOtp, matchOtp } from '../services/otpCode.js';
import { OTP_TTL_SECONDS, canResend, cooldownLeft } from '../services/otpPolicy.js';
import { signSession, logoutHandler } from '../services/session.js';
import express from 'express';
import { authLimiter, otpLimiter } from '../middleware/rateLimiter.js';
import jwt from 'jsonwebtoken';
import otpGenerator from 'otp-generator';
import DeliveryPartner from '../models/DeliveryPartner.js';
import Order from '../models/Order.js';
import { consoleSecondFactor } from '../services/consoleGuard.js';
import { LOGIN_LOCK_ATTEMPTS, LOGIN_LOCK_MINUTES } from '../config/authPolicy.js';
import { verifyToken, verifyAdmin, verifyDeliveryPartner } from '../middleware/auth.js';
import { describeOtpDelivery, sendOTP, sendOtpBounded } from '../services/email.js';
import {
  findNearbyDeliveryPartners,
  assignDeliveryPartner,
  processWithdrawal,
  updatePartnerLocation,
  completeDelivery,
  getPartnerDashboard,
  getAllDeliveryPartners,
} from '../services/deliveryPartner.js';
import { demoConsoleBlocked } from '../config/authMode.js';

const router = express.Router();

/*
 * Ends this session server-side. Without it, signing out only discarded the
 * token in one browser, and any other copy of that string kept working until it
 * expired on its own. See services/session.js.
 */
router.post('/logout', verifyDeliveryPartner, logoutHandler('deliveryPartner'));

const generateDeliveryPartnerToken = (partnerId) => {
  return signSession({ id: partnerId, partnerId, role: 'deliveryPartner' }, { expiresIn: '24h' });
};

/**
 * POST /api/delivery-partner/register
 * Register new delivery partner (admin only)
 */
router.post('/register', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      phone,
      vehicleType,
      vehicleNumber,
      licenseNumber,
      aadharNumber,
      panNumber,
      bankDetails,
    } = req.body;

    const existingPartner = await DeliveryPartner.findOne({ email });
    if (existingPartner) {
      return res.status(400).json({
        success: false,
        message: 'Email already registered',
      });
    }
    // like the staff form: if the admin left the password blank the server
    // mints one and the credentials email carries it — 'undefined' is not a
    // password, and a partner who cannot ever sign in is worse than a 400.
    let issuedPassword = password;
    if (!issuedPassword) issuedPassword = `Partner${Date.now()}@`;

    const partner = new DeliveryPartner({
      name,
      email,
      password: issuedPassword,
      phone,
      vehicleType,
      vehicleNumber,
      licenseNumber,
      aadharNumber,
      panNumber,
      bankDetails,
    });

    await partner.save();

    // Send credentials email
    await sendOTP(email, issuedPassword, 'credentials');

    res.status(201).json({
      success: true,
      message: 'Delivery partner registered successfully',
      partner: partner.toJSON(),
    });
  } catch (error) {
    console.error('Error registering delivery partner:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * POST /api/delivery-partner/login
 * Delivery partner login
 */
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

    const partner = await DeliveryPartner.findOne({ email });
    if (!partner) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
      });
    }

    if (!partner.isActive) {
      return res.status(403).json({
        success: false,
        message: 'Account has been deactivated',
      });
    }

    if (partner.isBanned) {
      return res.status(403).json({
        success: false,
        message: 'Account has been banned',
      });
    }

    // Check if account is locked
    if (partner.lockUntil && partner.lockUntil > new Date()) {
      const remainingTime = Math.ceil((partner.lockUntil - new Date()) / 1000 / 60);
      return res.status(423).json({
        success: false,
        message: `Account is locked. Please try again in ${remainingTime} minutes.`,
        locked: true,
        lockUntil: partner.lockUntil,
      });
    }

    const isMatch = await partner.comparePassword(password);
    if (!isMatch) {
      partner.failedLoginAttempts = (partner.failedLoginAttempts || 0) + 1;

      if (partner.failedLoginAttempts >= LOGIN_LOCK_ATTEMPTS) {
        partner.lockUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000);
        partner.failedLoginAttempts = 0;
        await partner.save();

        return res.status(423).json({
          success: false,
          message:
            `Too many failed attempts. Account locked for ${LOGIN_LOCK_MINUTES} ` +
            `minute${LOGIN_LOCK_MINUTES === 1 ? '' : 's'}.`,
          locked: true,
          lockUntil: partner.lockUntil,
        });
      }

      await partner.save();
      const remainingAttempts = 3 - partner.failedLoginAttempts;
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    partner.failedLoginAttempts = 0;
    partner.lockUntil = null;

    // Check if this is a test credential - bypass OTP for testing
    // Must match the accounts created by seed.js, so the logins printed at boot
    // and listed in SYSTEM.md 'Demo logins' actually work - a seeded partner
    // missing from that list is told its password is an OTP that never arrives.
    const testPartnerEmails = [
      'suresh.partner@apnaoptician.in',
      'anjali.partner@apnaoptician.in',
      'settlements.partner@apnaoptician.in',
      'ramesh.partner@apnaoptician.in',
    ];
    // Second-factor OTP may only be skipped outside production, and only
    // for the well-known seededdemo accounts whose password is also public.
    const isTestCredential = otpBypassAllowed(testPartnerEmails, email);

    if (isTestCredential) {
      // Direct login for test credentials
      const factor = await consoleSecondFactor('deliveryPartner', partner);
      if (!factor.allow) {
        return res.json({ success: true, ...factor.challenge });
      }
      const token = generateDeliveryPartnerToken(partner._id);
      partner.loginTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);
      partner.lastLoginAt = new Date();
      await partner.save();

      res.json({
        success: true,
        message: 'Login successful.',
        token,
        partner: partner.toJSON(),
      });
    } else {
      const loginOtp = otpGenerator.generate(6, {
        upperCaseAlphabets: false,
        specialChars: false,
        lowerCaseAlphabets: false,
      });

      stampOtp(partner, 'loginOtp', loginOtp);
      partner.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
      partner.loginOtpSentAt = new Date();
      await partner.save();

      const delivery = describeOtpDelivery(await sendOtpBounded(email, loginOtp, 'login'), {
        purpose: 'partner sign-in',
      });
      if (!delivery.ok) {
        return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
      }

      res.json({
        success: true,
        requiresOTP: true,
        message: delivery.message,
        devCode: delivery.devCode,
        partnerId: partner._id,
      });
    }
  } catch (error) {
    console.error('Delivery partner login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during login.',
      error: error.message,
    });
  }
});

/**
 * POST /api/delivery-partner/verify-login-otp
 * Verify delivery partner login OTP
 */
/**
 * @route   POST /resend-login-otp
 * @desc    Send a fresh partner sign-in code. Refused for 60 seconds after the
 *          last one, and the previous code stops working the moment a new one is
 *          issued - which is the point of a resend, not a side effect.
 * @access  Public (the user is mid-sign-in and has no session yet)
 */
router.post('/resend-login-otp', otpLimiter, async (req, res) => {
  try {
    const partner = await DeliveryPartner.findById(req.body?.partnerId);
    /* One answer for "no such record" and "too soon", so this cannot be used to
       find out which ids exist. */
    if (!partner) {
      return res.status(400).json({ success: false, message: 'Request a new code from the sign-in screen.' });
    }

    const gate = canResend({ lastSentAt: partner.loginOtpSentAt });
    if (!gate.ok) {
      return res.status(429).json({ success: false, message: gate.message, retryAfterSeconds: gate.retryAfterSeconds });
    }

    const loginOtp = otpGenerator.generate(6, {
      upperCaseAlphabets: false,
      specialChars: false,
      lowerCaseAlphabets: false,
    });

    stampOtp(partner, 'loginOtp', loginOtp);
    partner.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    partner.loginOtpSentAt = new Date();
    await partner.save();

    const delivery = describeOtpDelivery(await sendOtpBounded(partner.email, loginOtp, 'login'), {
      purpose: 'partner sign-in',
    });
    if (!delivery.ok) {
      return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
    }

    res.json({
      success: true,
      message: delivery.message,
      devCode: delivery.devCode,
      retryAfterSeconds: cooldownLeft(partner.loginOtpSentAt),
    });
  } catch (error) {
    console.error('partner resend OTP error:', error.message);
    res.status(500).json({ success: false, message: 'Could not send a new code.' });
  }
});

router.post('/verify-login-otp', otpLimiter, async (req, res) => {
  try {
    const { partnerId, otp } = req.body;

    if (!partnerId || !otp) {
      return res.status(400).json({
        success: false,
        message: 'Partner ID and OTP are required',
      });
    }

    const partner = await DeliveryPartner.findById(partnerId);
    /*
     * The three separate answers (not found / invalid / expired) were an
     * enumeration oracle for delivery-partner ids. One sentence now.
     */
    if (
      !matchOtp(partner, 'loginOtp', otp) ||
      !(partner && partner.loginOtpExpiry && new Date() <= partner.loginOtpExpiry)
    ) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    partner.loginOtp = undefined;
    partner.loginOtpExpiry = undefined;
    partner.lastLoginAt = new Date();
    await partner.save();

    const token = generateDeliveryPartnerToken(partner._id);

    res.json({
      success: true,
      message: 'Login successful.',
      token,
      partner: partner.toJSON(),
    });
  } catch (error) {
    console.error('Verify delivery partner login OTP error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error.',
      error: error.message,
    });
  }
});

/**
 * GET /api/delivery-partner/me
 * Get delivery partner profile
 */
router.get('/me', verifyDeliveryPartner, async (req, res) => {
  try {
    const partnerId = req.partner._id;

    const result = await getPartnerDashboard(partnerId);

    if (result.success) {
      res.json({
        success: true,
        data: result,
      });
    } else {
      res.status(400).json({
        success: false,
        message: result.error,
      });
    }
  } catch (error) {
    console.error('Error getting partner profile:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * POST /api/delivery-partner/location
 * Update partner location
 */
router.post('/location', verifyDeliveryPartner, async (req, res) => {
  try {
    const partnerId = req.partner._id;
    const { latitude, longitude } = req.body;

    if (!latitude || !longitude) {
      return res.status(400).json({
        success: false,
        message: 'Latitude and longitude are required',
      });
    }

    const result = await updatePartnerLocation(partnerId, latitude, longitude);

    if (result.success) {
      res.json({
        success: true,
        message: 'Location updated',
      });
    } else {
      res.status(400).json({
        success: false,
        message: result.error,
      });
    }
  } catch (error) {
    console.error('Error updating location:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * POST /api/delivery-partner/complete/:orderId
 * Complete delivery
 */
router.post('/complete/:orderId', verifyDeliveryPartner, async (req, res) => {
  try {
    const { orderId } = req.params;

    const run = await Order.findOne({ _id: orderId, assignedDeliveryPartner: req.partner._id });
    /* A run the seller already marked delivered is closed once, to free the partner. */
    const holding = String(req.partner.currentOrder || '') === String(orderId);
    if (!run || run.orderStatus === 'cancelled' || (run.orderStatus === 'delivered' && !holding)) {
      return res.status(404).json({ success: false, message: 'This is not an open run of yours.' });
    }
    if (isCod(run) && isQrConfigured() && !(await confirmQrPayment(run))) {
      return res.status(402).json({ success: false, message: 'Payment not received yet. Show the customer the QR.' });
    }

    const result = await completeDelivery(orderId);

    if (result.success) {
      res.json({
        success: true,
        message: 'Delivery completed',
        data: {
          earnings: result.earnings,
        },
      });
    } else {
      res.status(400).json({
        success: false,
        message: result.error,
      });
    }
  } catch (error) {
    console.error('Error completing delivery:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * POST /api/delivery-partner/withdraw
 * Process withdrawal
 */
router.post('/withdraw', verifyDeliveryPartner, async (req, res) => {
  try {
    const partnerId = req.partner._id;
    const { amount } = req.body;

    if (!amount) {
      return res.status(400).json({
        success: false,
        message: 'Amount is required',
      });
    }

    const result = await processPaymentWithdrawal(partnerId, amount);

    if (result.success) {
      /*
       * The service answers under `data`, and everything the partner needs to
       * know - whether money actually moved, what it was called, what is left
       * available - lives there. This used to reach for `result.amount`,
       * `result.fee` and `result.transactionId`, which the service never
       * returns, so the response carried three undefined fields and a flat
       * "Withdrawal processed" whether the payout happened, queued, or failed.
       */
      res.json({
        success: true,
        message: result.data.message,
        data: result.data,
      });
    } else {
      res.status(400).json({
        success: false,
        message: result.error,
      });
    }
  } catch (error) {
    console.error('Error processing withdrawal:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * GET /api/delivery-partner
 * Get all delivery partners (admin)
 */
router.get('/', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { buildListQuery } = await import('../services/adminQuery.js');
    const { isActive, isAvailable, isBanned } = req.query;
    const base = {};
    if (isActive !== undefined) base.isActive = isActive === 'true';
    if (isAvailable !== undefined) base.isAvailable = isAvailable === 'true';
    if (isBanned !== undefined) base.isBanned = isBanned === 'true';

    const { query, sort, skip, limit, meta } = buildListQuery(req.query, {
      base,
      fields: ['name', 'email', 'phone', 'deliveryPartnerId', 'vehicleNumber'],
      statuses: {
        active: { isActive: true, isBanned: { $ne: true } },
        inactive: { isActive: false },
        banned: { isBanned: true },
        available: { isAvailable: true },
        busy: { isAvailable: false, isActive: true },
      },
      statusField: '_mapped',
      sortable: {
        createdAt: { createdAt: -1 },
        name: { name: 1 },
        rating: { rating: -1 },
        deliveries: { totalDeliveries: -1 },
        earnings: { totalEarnings: -1 },
      },
    });

    // filtering (and $and clauses) go through the service unchanged; sorting
    // by a non-default key and paging happen route-side in one pass on the
    // already-secured select list (credentials never leave the service).
    const scoped = query;
    const result = await getAllDeliveryPartners(scoped);
    if (!result.success) {
      res.status(400).json({ success: false, message: result.error });
      return;
    }
    const all = result.partners;
    const sortKey = Object.keys(sort)[0];
    const dir = sort[sortKey];
    const ordered =
      dir === -1 && sortKey === 'createdAt'
        ? all
        : all.slice().sort((a, b) => {
            const av = a[sortKey] ?? 0;
            const bv = b[sortKey] ?? 0;
            if (typeof av === 'string' || typeof bv === 'string')
              return dir * String(av ?? '').localeCompare(String(bv ?? ''));
            return dir * ((Number(av) || 0) - (Number(bv) || 0));
          });
    const paged = ordered.slice(skip, skip + limit);
    res.json({
      success: true,
      data: paged,
      total: ordered.length,
      page: meta.page,
      limit: meta.limit,
      totalPages: Math.max(1, Math.ceil(ordered.length / meta.limit)),
      filters: meta.filters,
      badFilterParams: meta.problems.length ? meta.problems : undefined,
    });
  } catch (error) {
    console.error('Error getting all delivery partners:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});

router.delete('/:id', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { deleteAccount } = await import('../services/accountDelete.js');
    const force = /^(1|true|yes)$/iu.test(String(req.query.force ?? ''));
    const Order = (await import('../models/Order.js')).default;
    // active jobs outrank the button: a partner mid-delivery is not deletable data
    const active = await Order.countDocuments({
      assignedPartner: req.params.id,
      orderStatus: { $in: ['picked_up', 'out_for_delivery'] },
    }).catch(async () => 0);
    if (active && !force) {
      return res.status(409).json({
        success: false,
        activeDeliveries: active,
        message: `This partner has ${active} delivery in progress. Complete or reassign it first.`,
      });
    }
    const out = await deleteAccount('partner', req.params.id, { reqUser: req.user });
    if (out.notFound) return res.status(404).json({ success: false, message: 'Delivery partner not found.' });
    res.json({ success: true, ...out });
  } catch (error) {
    console.error('Delete partner error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/:id/ban', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { isBanned, banReason } = req.body;

    const partner = await DeliveryPartner.findByIdAndUpdate(
      id,
      {
        isBanned: isBanned !== undefined ? isBanned : undefined,
        banReason: banReason || '',
        bannedBy: req.user.id,
        bannedAt: isBanned ? new Date() : null,
      },
      { new: true }
    ).select('-password');

    if (!partner) {
      return res.status(404).json({
        success: false,
        message: 'Partner not found',
      });
    }

    res.json({
      success: true,
      message: 'Partner ban status updated',
      partner,
    });
  } catch (error) {
    console.error('Error banning partner:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * GET /api/delivery-partner/working
 * Partners with live assignments: what each is carrying, from which seller,
 * to which customer, and what they will earn. Supports search and status filters
 * so the admin can find a specific delivery immediately.
 */
/*
 * Availability is what puts a partner into the ranking pool at all. Without this
 * endpoint the cascade could only ever use people an admin had flipped by hand,
 * while the dashboard switch only repainted itself.
 */
router.put('/availability', verifyDeliveryPartner, async (req, res) => {
  try {
    const isAvailable = !!req.body.isAvailable;
    /*
     * Availability is what puts a partner into the ranking pool at all, and it is a
     * single stored flag. The dashboard's `isOnline` used to be computed from a
     * schema path that does not exist (see services/deliveryPartner.js), so a
     * partner who tapped the switch, read "You are now online for deliveries", was
     * still reported offline by anything trusting that field - and the route's own
     * old comment admitted the switch "only repainted itself". Dispatch selects on
     * isAvailable, so runs still flowed: the money path was right and the
     * human-facing summary was wrong, which is why this sat unnoticed.
     *
     * A barred account cannot go online by toggling, so that is refused rather than
     * stored and contradicted downstream.
     */
    const banned = Boolean(req.partner.isBanned);
    if (banned && isAvailable) {
      return res.status(409).json({
        success: false,
        message: 'This account is barred from deliveries, so it cannot go online. Contact the operations desk.',
      });
    }
    /*
     * `isAvailable` is the only stored availability flag on this schema. A draft of
     * this handler also wrote a `status` string, but DeliveryPartner has no such
     * path, so mongoose discarded it silently and the write was decoration - the
     * same shape of mistake as the dashboard's `partner.status === 'online'`, which
     * is why that line could sit there reading false forever.
     *
     * One field is written; the derived `isOnline` the client renders is computed
     * from real paths in services/deliveryPartner.js, and returned here so the
     * switch and the summary cannot disagree within one response.
     */
    const updated = await DeliveryPartner.findOneAndUpdate(
      { _id: req.partner._id },
      { isAvailable },
      { new: true }
    ).select('isAvailable isActive isBanned');
    if (!updated) {
      return res
        .status(409)
        .json({ success: false, message: 'The account changed under this request; nothing was set.' });
    }

    res.json({
      success: true,
      isAvailable: updated.isAvailable,
      // the same derivation the dashboard uses, so this response agrees with /me
      isOnline: Boolean(updated.isAvailable && updated.isActive !== false && !updated.isBanned),
      message: isAvailable ? 'You are now online for deliveries.' : 'You are offline.',
    });
  } catch (error) {
    console.error('Partner availability error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/* Admin: who would be recommended for this order, and why. */
router.get('/recommendations/:orderId', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { recommendPartners } = await import('../services/partnerDispatch.js');
    const result = await recommendPartners(req.params.orderId, {
      radiusKm: Number(req.query.radiusKm) || 12,
    });
    res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    console.error('Recommendation lookup error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/* Admin: start or restart the offer cascade for an order. */
router.post('/queue/offer/:orderId', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { offerQueue } = await import('../services/partnerDispatch.js');
    const result = await offerQueue(req.params.orderId, req.app.get('io'));
    res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    console.error('Partner queue error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/*
 * The partner's own inbox: runs currently offered to them, with the distance,
 * what the leg pays and how long they have to answer.
 */
router.get('/offers', verifyDeliveryPartner, async (req, res) => {
  try {
    const mine = await Order.find({
      'partnerQueue.partner': req.partner._id,
      partnerDecision: 'offering',
      assignedDeliveryPartner: null,
    })
      .sort({ partnerQueueDeadline: 1 })
      .limit(20)
      .populate('seller', 'storeName phone address city location')
      .lean();
    const now = Date.now();
    const offers = mine
      .map((o) => {
        const entry = (o.partnerQueue || []).find((q) => String(q.partner) === String(req.partner._id));
        if (!entry || entry.response !== 'pending') return null;
        // A window that has closed is no longer the partner's to take: listing it
        // would let someone accept a delivery the admin already moved on from.
        if (o.partnerQueueDeadline && new Date(o.partnerQueueDeadline).getTime() < now) return null;
        return {
          orderId: String(o._id),
          paymentMethod: o.paymentMethod,
          orderNumber: o.orderNumber,
          pickup: o.pickupLocation?.address || o.seller?.address?.street || o.seller?.storeName || '',
          drop: [o.shippingAddress?.street, o.shippingAddress?.city, o.shippingAddress?.pincode]
            .filter(Boolean)
            .join(', '),
          distanceKm: entry.distanceKm,
          earning: o.deliveryFee || 0,
          deadline: o.partnerQueueDeadline,
          offeredAt: entry.offeredAt,
        };
      })
      .filter(Boolean);
    res.json({ success: true, offers });
  } catch (error) {
    console.error('Partner offers lookup error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/* Partner answers an offer. Declining passes it to the next partner immediately. */
router.post('/offers/:orderId/respond', verifyDeliveryPartner, async (req, res) => {
  try {
    const decision = req.body.decision === 'decline' ? 'decline' : 'accept';
    const { acceptOffer, advanceQueue } = await import('../services/partnerDispatch.js');

    if (decision === 'accept') {
      const result = await acceptOffer(req.params.orderId, req.partner._id, req.app.get('io'));
      if (!result.success) {
        return res.status(400).json({ success: false, message: result.error, expired: !!result.expired });
      }
      return res.json({ success: true, message: 'Run accepted. Pickup details are on your dashboard.', ...result });
    }

    const order = await Order.findById(req.params.orderId).populate('seller', 'storeName address location');
    const entry = (order?.partnerQueue || []).find((q) => String(q.partner) === String(req.partner._id));
    if (!order || !entry) return res.status(404).json({ success: false, message: 'No such offer.' });
    entry.response = 'rejected';
    entry.respondedAt = new Date();
    await order.save();
    const next = await advanceQueue(order, req.app.get('io'));
    res.json({ success: true, message: 'Declined.', next: next.offeredName || null, escalated: !!next.escalated });
  } catch (error) {
    console.error('Partner respond error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/*
 * Runs that have left the seller's hands with nobody assigned, with the ranking
 * we would have used. This is the queue the escalation email points at: once the
 * partners have declined, the run has to land somewhere an admin can act on.
 */
/*
 * A partner reporting something they cannot fix themselves: nobody answers the
 * door, the address is wrong, the parcel was refused or damaged. The note goes
 * both into the delivery timeline the operations desk already reads and into a
 * flagged field, so the run stops looking merely "in progress".
 */
const ISSUE_TYPES = ['customer_unreachable', 'wrong_address', 'refused', 'damaged', 'other'];
const ISSUE_LABELS = {
  customer_unreachable: 'customer not reachable',
  wrong_address: 'address did not match',
  refused: 'parcel refused at the door',
  damaged: 'parcel damaged',
  other: 'issue reported',
};

router.post('/report/:orderId', verifyDeliveryPartner, async (req, res) => {
  try {
    const type = String(req.body?.type || '');
    const note = String(req.body?.note || '')
      .trim()
      .slice(0, 400);
    if (!ISSUE_TYPES.includes(type)) {
      return res.status(400).json({ success: false, message: 'Pick one of: ' + ISSUE_TYPES.join(', ') });
    }
    if (type === 'other' && !note) {
      return res.status(400).json({ success: false, message: 'Describe the problem so the desk can act on it.' });
    }

    const order = await Order.findById(req.params.orderId);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });
    if (String(order.assignedDeliveryPartner || '') !== String(req.partner._id)) {
      return res.status(403).json({ success: false, message: 'That run is not assigned to you.' });
    }
    if (order.orderStatus === 'delivered' || order.orderStatus === 'returned') {
      return res.status(400).json({ success: false, message: 'This run is already closed.' });
    }

    order.deliveryIssue = {
      type,
      note,
      reportedAt: new Date(),
      reportedBy: req.partner._id,
      resolvedAt: null,
      resolvedBy: null,
    };
    order.deliveryJourney = order.deliveryJourney || [];
    order.deliveryJourney.push({
      status: order.orderStatus,
      note: `Partner reported: ${ISSUE_LABELS[type]}${note ? ' - ' + note : ''}`,
      at: new Date(),
    });
    await order.save();

    res.json({ success: true, message: 'Reported. The operations desk can see it on this order.' });
  } catch (error) {
    console.error('Partner issue report error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/unassigned', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { recommendPartners } = await import('../services/partnerDispatch.js');
    const orders = await Order.find({
      orderStatus: { $in: ['confirmed', 'packed', 'picked_up', 'in_transit'] },
      assignedDeliveryPartner: null,
    })
      .sort({ updatedAt: -1 })
      .limit(40)
      .populate('user', 'name phone')
      .populate('seller', 'storeName phone address city location')
      .lean();

    const rows = [];
    for (const o of orders) {
      const rec = await recommendPartners(o._id).catch(() => ({ recommendations: [] }));
      rows.push({
        orderId: String(o._id),
        paymentMethod: o.paymentMethod,
        orderNumber: o.orderNumber,
        status: o.orderStatus,
        partnerDecision: o.partnerDecision || '',
        queueLength: (o.partnerQueue || []).length,
        storeUnknown: !!rec.storeLocationUnknown,
        leadKm: rec.leadKm,
        customer: o.user?.name || 'Customer',
        drop: [o.shippingAddress?.street, o.shippingAddress?.city, o.shippingAddress?.pincode]
          .filter(Boolean)
          .join(', '),
        candidates: (rec.recommendations || []).map((r) => ({
          partnerId: String(r.partnerId),
          name: r.name,
          phone: r.phone,
          distanceKm: r.distance,
          earning: r.earning,
        })),
      });
    }
    res.json({ success: true, orders: rows, count: rows.length });
  } catch (error) {
    console.error('Unassigned orders lookup error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/*
 * Manual assignment. assignedBy records that a person chose this partner rather
 * than the ranking, which is how we can tell later whether recommendations work.
 */
router.post('/assign', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { orderId, partnerId } = req.body || {};
    if (!orderId || !partnerId) {
      return res.status(400).json({ success: false, message: 'Both an order and a partner are required.' });
    }
    // A run longer than a local delivery is not a bicycle job at any price: at
    // the ₹10/km partner rate a Mumbai-to-Kolkata parcel would pay ₹16,548, so
    // the cap is enforced here as well as in the cascade. Send it by courier.
    const { leadKm, PARTNER_MAX_LEAD_KM, MAX_DELIVERY_LEG_KM } = await import('../services/partnerDispatch.js');
    const preview = await Order.findById(orderId).populate('seller', 'storeName address location');
    const distance = preview ? await leadKm(preview) : null;
    /*
     * A leg nobody can measure is not a leg that can be handed to a cyclist.
     *
     * `leadKm` returns null when either end lacks a usable position. Silently
     * carrying on with "unknown" was worse than an over-long run: a partner in
     * the wrong city could be given pickups hundreds of kilometres away and the
     * system would never say so, because a missing number read as permission.
     * The desk can still route it by courier, or fix the store position - the
     * reason is named either way.
     */
    if (distance === null) {
      return res.status(400).json({
        success: false,
        distanceUnknown: true,
        maxKm: MAX_DELIVERY_LEG_KM,
        message: `The delivery distance for this order cannot be measured (no usable store or drop position), so it cannot be handed to a delivery partner within the ${MAX_DELIVERY_LEG_KM} km limit. Set the store location, or send it by courier.`,
      });
    }
    if (distance > PARTNER_MAX_LEAD_KM) {
      return res.status(400).json({
        success: false,
        tooFar: true,
        distanceKm: Math.round(distance * 100) / 100,
        maxKm: PARTNER_MAX_LEAD_KM,
        message: `${Math.round(distance)} km is beyond a partner delivery (${PARTNER_MAX_LEAD_KM} km). Send this one by courier instead.`,
      });
    }

    const result = await assignDeliveryPartner(orderId, partnerId, 'admin');
    if (!result.success) return res.status(400).json({ success: false, message: result.error });

    // The order now has a partner, so the offer queue on it is settled - leaving
    // it "offering" would keep it in the other partners' inboxes as an
    // assignable run.
    const order = await Order.findById(orderId);
    if (order && !order.assignedDeliveryPartner)
      return res.status(404).json({ success: false, message: 'Order not found.' });
    if (order) {
      order.partnerDecision = 'accepted';
      order.partnerQueueDeadline = null;
      (order.partnerQueue || []).forEach((q) => {
        if ((q.response || 'pending') === 'pending') {
          q.response = String(q.partner) === String(partnerId) ? 'accepted' : 'expired';
          q.respondedAt = new Date();
        }
      });
      await order.save();
    }
    /*
     * An assignment the partner is never told about is an assignment that looks
     * ignored. The offers page already notifies on the cascade path; the desk's
     * manual assignment did not, so the one run an operations person chose by hand
     * was the quietest kind.
     */
    try {
      const { notifyPartner } = await import('../services/notifications.js');
      await notifyPartner({
        partnerId,
        title: 'A run was assigned to you',
        message: `Order ${order.orderNumber || 'assigned to you'} is yours${order.shippingAddress?.city ? ` - delivery to ${order.shippingAddress.city}` : ''}.`,
        type: 'delivery',
        data: { orderId: String(orderId), orderNumber: order.orderNumber },
        io: req.app.get('io'),
      });
    } catch (assignNoteErr) {
      console.error(
        JSON.stringify({ event: 'assign_notify_failed', message: String(assignNoteErr.message).slice(0, 140) })
      );
    }

    res.json({ success: true, message: 'Partner assigned.' });
  } catch (error) {
    console.error('Manual partner assignment error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/working', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { search, status, partnerId } = req.query;

    const orderFilter = {
      assignedDeliveryPartner: { $ne: null },
      orderStatus: { $in: ['picked_up', 'in_transit', 'confirmed', 'packed'] },
    };
    if (partnerId) orderFilter.assignedDeliveryPartner = partnerId;

    const orders = await Order.find(orderFilter)
      .sort({ updatedAt: -1 })
      .limit(200)
      .populate('assignedDeliveryPartner', 'name phone email vehicleType vehicleNumber status isAvailable rating')
      .populate('seller', 'storeName phone city')
      .populate('user', 'name phone email')
      .lean();

    let rows = orders.map((o) => ({
      orderId: o._id,
      paymentMethod: o.paymentMethod,
      orderNumber: o.orderNumber || o.orderId,
      orderStatus: o.orderStatus,
      partner: o.assignedDeliveryPartner,
      seller: o.seller
        ? {
            _id: o.seller._id,
            storeName: o.seller.storeName,
            phone: o.seller.phone,
            city: o.seller.city,
          }
        : null,
      customer: o.user
        ? {
            _id: o.user._id,
            name: o.user.name,
            phone: o.user.phone,
            email: o.user.email,
          }
        : null,
      destination: [o.shippingAddress?.street, o.shippingAddress?.city, o.shippingAddress?.pincode]
        .filter(Boolean)
        .join(', '),
      pickupLocation: o.pickupLocation || null,
      deliveryLocation: o.deliveryLocation || null,
      distanceKm: o.deliveryDistanceKm || 0,
      earnings: o.deliveryFee || 0,
      assignmentMode: o.deliveryAssignmentMode || 'none',
      updatedAt: o.updatedAt,
    }));

    if (status) rows = rows.filter((r) => r.orderStatus === status);
    if (search) {
      const q = String(search).toLowerCase();
      rows = rows.filter((r) =>
        [
          r.orderNumber,
          r.partner?.name,
          r.partner?.phone,
          r.seller?.storeName,
          r.customer?.name,
          r.customer?.phone,
          r.destination,
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))
      );
    }

    const byPartner = {};
    rows.forEach((r) => {
      const key = r.partner?._id || 'unassigned';
      if (!byPartner[key]) {
        byPartner[key] = { partner: r.partner, activeDeliveries: 0, expectedEarnings: 0 };
      }
      byPartner[key].activeDeliveries += 1;
      byPartner[key].expectedEarnings += r.earnings || 0;
    });

    res.json({
      success: true,
      deliveries: rows,
      partners: Object.values(byPartner).map((p) => ({
        ...p,
        expectedEarnings: Math.round(p.expectedEarnings * 100) / 100,
      })),
    });
  } catch (error) {
    console.error('Working partners error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

export default router;

// Payment endpoints
import {
  calculateDeliveryFee,
  getDeliveryPartnerEarnings,
  processWithdrawal as processPaymentWithdrawal,
  pendingPartnerWithdrawals,
  settlePartnerWithdrawal,
} from '../services/deliveryPartnerPayment.js';

router.get('/payment/calculate', verifyDeliveryPartner, async (req, res) => {
  try {
    const { distance } = req.query;
    if (!distance) {
      return res.status(400).json({ success: false, error: 'Distance is required' });
    }
    const fee = calculateDeliveryFee(parseFloat(distance));
    res.json({ success: true, fee });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/payment/earnings', verifyDeliveryPartner, async (req, res) => {
  try {
    const { period } = req.query;
    const partnerId = req.partner._id;
    const result = await getDeliveryPartnerEarnings(partnerId, period);
    if (result.success) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/payment/withdraw', verifyDeliveryPartner, async (req, res) => {
  try {
    const { amount } = req.body;
    const partnerId = req.partner._id;
    const result = await processPaymentWithdrawal(partnerId, amount);
    if (result.success) {
      res.json(result);
    } else {
      res.status(400).json(result);
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

/* ---------------------------------------------------------------------------
 * Partner payout settlement queue (admin).
 *
 * A withdrawal that could not be paid by RazorpayX stays in the ledger as
 * `awaiting_settlement` with the balance reserved. These two endpoints are the
 * only way it leaves that state by hand: the admin pays the partner through the
 * bank and records the transfer reference here, so every ₹ that shows as paid
 * has something traceable behind it.
 * ------------------------------------------------------------------------ */

router.get('/payouts/pending', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const result = await pendingPartnerWithdrawals();
    res.json(result);
  } catch (error) {
    console.error('Pending partner payouts error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.post('/payouts/:withdrawalId/settle', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { partnerId, reference, note } = req.body || {};
    if (!partnerId) {
      return res.status(400).json({ success: false, message: 'partnerId is required.' });
    }
    const result = await settlePartnerWithdrawal({
      partnerId,
      withdrawalId: req.params.withdrawalId,
      reference,
      note,
      actor: req.user.name || req.user.email || 'admin',
    });
    res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    console.error('Settle partner payout error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});
