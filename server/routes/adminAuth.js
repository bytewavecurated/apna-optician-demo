import express from 'express';
import { stampOtp, matchOtp } from '../services/otpCode.js';
import { OTP_TTL_SECONDS, canResend, cooldownLeft } from '../services/otpPolicy.js';
import { authLimiter, otpLimiter } from '../middleware/rateLimiter.js';
import { verifyToken } from '../middleware/auth.js';
import { signSession, logoutHandler } from '../services/session.js';
import jwt from 'jsonwebtoken';
import otpGenerator from 'otp-generator';
import User from '../models/User.js';
import { describeOtpDelivery, sendOTP, sendOtpBounded } from '../services/email.js';
import { otpBypassAllowed } from '../config/authMode.js';
import { consoleSecondFactor } from '../services/consoleGuard.js';
import { LOGIN_LOCK_ATTEMPTS, LOGIN_LOCK_MINUTES } from '../config/authPolicy.js';
import { demoConsoleBlocked } from '../config/authMode.js';

const router = express.Router();

/*
 * Ends this session server-side. Without it, signing out only discarded the
 * token in one browser, and any other copy of that string kept working until it
 * expired on its own. See services/session.js.
 */
router.post('/logout', verifyToken, logoutHandler('admin'));

const generateAdminToken = (userId) => {
  return signSession({ id: userId, userId, role: 'admin' }, { expiresIn: '7d' });
};

// Admin login with OTP and 2 attempt limit, 5 min lockout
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

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const admin = await User.findOne({
      $or: [
        { email, role: 'admin' },
        { email: String(email || '').toLowerCase(), role: 'admin' },
      ],
    });
    if (!admin) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!admin.isActive) {
      return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
    }

    // Check if account is locked (5 minutes for admin)
    if (admin.lockUntil && admin.lockUntil > new Date()) {
      const remainingTime = Math.ceil((admin.lockUntil - new Date()) / 1000 / 60);
      return res.status(423).json({
        success: false,
        message: `Account is locked. Please try again in ${remainingTime} minutes.`,
        locked: true,
        lockUntil: admin.lockUntil,
      });
    }

    const isMatch = await admin.comparePassword(password);
    if (!isMatch) {
      // Increment failed login attempts
      admin.failedLoginAttempts = (admin.failedLoginAttempts || 0) + 1;

      /*
       * The threshold is the CONFIGURED one, not a private 2.
       *
       * An admin console that locks after two attempts while every other
       * console uses LOGIN_LOCK_ATTEMPTS (5 by default here) is a rule nobody
       * can predict from the env file - and the message then claimed "5
       * minutes" for a lock that ran for LOGIN_LOCK_MINUTES (15). Both halves
       * were wrong in the same block.
       */
      if (admin.failedLoginAttempts >= LOGIN_LOCK_ATTEMPTS) {
        admin.lockUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000);
        admin.failedLoginAttempts = 0; // Reset after locking
        await admin.save();

        return res.status(423).json({
          success: false,
          message:
            `Too many failed attempts. Account locked for ${LOGIN_LOCK_MINUTES} ` +
            `minute${LOGIN_LOCK_MINUTES === 1 ? '' : 's'}.`,
          locked: true,
          lockUntil: admin.lockUntil,
        });
      }

      await admin.save();
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    // Reset failed attempts on successful password check
    admin.failedLoginAttempts = 0;
    admin.lockUntil = null;

    // Check if this is a test credential - bypass OTP for testing
    const testAdminEmails = ['samedayopticians@gmail.com'];
    // Second-factor OTP may only be skipped outside production, and only
    // for the well-known seededdemo accounts whose password is also public.
    const isTestCredential = otpBypassAllowed(testAdminEmails, email);

    if (isTestCredential) {
      // Direct login for test credentials - AFTER the step-up policy has had
      // its say (owner rule: even comfortable doors re-verify occasionally).
      const factor = await consoleSecondFactor('admin', admin);
      if (!factor.allow) {
        return res.json({ success: true, ...factor.challenge });
      }
      const token = generateAdminToken(admin._id);
      admin.loginTokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
      admin.lastLoginAt = new Date();
      await admin.save();

      res.json({
        success: true,
        message: 'Login successful.',
        token,
        admin: admin.toJSON(),
      });
    } else {
      /* Enrolled authenticators come first: an account that set up TOTP chose
         the stronger second factor, and email OTP answering instead would be
         a downgrade dressed as a convenience. */
      const { getMfaState } = await import('../services/mfa.js');
      const st0 = await getMfaState('admin', admin._id);
      if (st0.totpSecretEnc) {
        const { createChallenge } = await import('./mfa.js');
        return res.json({ success: true, ...(await createChallenge('admin', admin, 'totp')) });
      }
      // Generate OTP for login verification (production flow)
      const otp = otpGenerator.generate(6, {
        upperCaseAlphabets: false,
        specialChars: false,
        lowerCaseAlphabets: false,
        length: 6,
      });

      stampOtp(admin, 'loginOtp', otp);
      admin.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
      admin.loginOtpSentAt = new Date();
      await admin.save();

      // Send OTP to email
      const delivery = describeOtpDelivery(await sendOtpBounded(admin.email, otp, 'login'), {
        purpose: 'admin sign-in',
      });
      if (!delivery.ok) {
        /*
         * A mailer that cannot deliver, on a platform-provisioned account.
         *
         * This used to fire only for `smtp-unconfigured` on the ADMIN_EMAIL
         * address. Both halves were too narrow: a transport that is CONFIGURED
         * and failing (wrong credentials, blocked port, dead relay) strands the
         * owner just as completely, and the first administrator the app creates
         * from BOOTSTRAP_ADMIN_EMAIL is equally the platform's own account.
         * Same door consoleGuard uses for step-up, same audit trail.
         */
        const owners = [
          String(process.env.ADMIN_EMAIL || 'admin@apnaoptician.in'),
          String(process.env.BOOTSTRAP_ADMIN_EMAIL || ''),
        ]
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean);
        const { stepUpBreakGlassAllowed } = await import('../config/authMode.js');
        if (stepUpBreakGlassAllowed() && owners.includes(String(admin.email || '').toLowerCase())) {
          const factor = await consoleSecondFactor('admin', admin);
          if (!factor.allow) return res.json({ success: true, ...factor.challenge });
          const token = generateAdminToken(admin._id);
          admin.loginTokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
          admin.lastLoginAt = new Date();
          await admin.save();
          return res.json({
            success: true,
            message:
              'Signed in with the break-glass: this server could not deliver the sign-in code. ' +
              `Fix the mail transport (${delivery.error || delivery.reason}) or enroll TOTP.`,
            token,
            admin: admin.toJSON(),
            breakGlass: true,
          });
        }
        return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
      }

      res.json({
        success: true,
        message: delivery.message,
        devCode: delivery.devCode,
        requiresOTP: true,
        email: admin.email,
      });
    }
  } catch (error) {
    /* `String(error)` and the stack, because a non-Error throw has no .message
       and the response then carried no diagnosis at all. */
    console.error('Admin login error:', error?.stack || error);
    res
      .status(500)
      .json({ success: false, message: 'Server error during login.', error: String(error?.message || error) });
  }
});

// Verify admin login OTP
/**
 * @route   POST /api/admin/resend-login-otp
 * @desc    Send a fresh admin sign-in code. Refused for 60 seconds after the last
 *          one, and the previous code stops working the moment a new one is issued.
 * @access  Public (the admin is mid-sign-in and has no session yet)
 */
router.post('/resend-login-otp', otpLimiter, async (req, res) => {
  try {
    const email = String(req.body?.email || '')
      .toLowerCase()
      .trim();
    const admin = await User.findOne({ email, role: 'admin' });
    /* One answer for "no such admin" and "too soon", so this cannot be used to
       find out which addresses are administrators. */
    if (!admin) {
      return res.status(400).json({ success: false, message: 'Request a new code from the sign-in screen.' });
    }

    const gate = canResend({ lastSentAt: admin.loginOtpSentAt });
    if (!gate.ok) {
      return res.status(429).json({ success: false, message: gate.message, retryAfterSeconds: gate.retryAfterSeconds });
    }

    const otp = otpGenerator.generate(6, { upperCaseAlphabets: false, specialChars: false, lowerCaseAlphabets: false });
    stampOtp(admin, 'loginOtp', otp);
    admin.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    admin.loginOtpSentAt = new Date();
    await admin.save();

    const delivery = describeOtpDelivery(await sendOtpBounded(email, otp, 'login'), { purpose: 'admin sign-in' });
    if (!delivery.ok) {
      return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
    }

    res.json({
      success: true,
      message: delivery.message,
      devCode: delivery.devCode,
      retryAfterSeconds: cooldownLeft(admin.loginOtpSentAt),
    });
  } catch (error) {
    console.error('Admin resend OTP error:', error.message);
    res.status(500).json({ success: false, message: 'Could not send a new code.' });
  }
});

router.post('/verify-otp', otpLimiter, async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({ success: false, message: 'Email and OTP are required.' });
    }

    const admin = await User.findOne({
      $or: [
        { email, role: 'admin' },
        { email: String(email || '').toLowerCase(), role: 'admin' },
      ],
    });
    /*
     * NOT FOUND, WRONG CODE and EXPIRED now answer one identical sentence. The old
     * 404 "X not found" was a free oracle for enumerating console identities -
     * and the digest lookup returns false for all three cases anyway, so the
     * separate guards carried disclosure for zero diagnostic value.
     */
    if (!matchOtp(admin, 'loginOtp', otp) || !(admin && admin.loginOtpExpiry && new Date() <= admin.loginOtpExpiry)) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    // Clear OTP and generate token
    admin.loginOtp = undefined;
    admin.loginOtpExpiry = undefined;
    admin.loginTokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
    admin.lastLoginAt = new Date();
    await admin.save();

    const token = generateAdminToken(admin._id);

    res.json({
      success: true,
      message: 'Login successful.',
      token,
      admin: admin.toJSON(),
    });
  } catch (error) {
    console.error('Admin verify OTP error:', error);
    res.status(500).json({ success: false, message: 'Server error verifying OTP.', error: error.message });
  }
});

export default router;
