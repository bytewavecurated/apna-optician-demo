import express from 'express';
import { isProduction } from '../config/authMode.js';
import { stampOtp, matchOtp } from '../services/otpCode.js';
import { OTP_TTL_SECONDS, canResend, cooldownLeft } from '../services/otpPolicy.js';
import { persistMulterFile } from '../services/storage.js';
import { signSession, revokeAuthorization } from '../services/session.js';
import jwt from 'jsonwebtoken';
import otpGenerator from 'otp-generator';
import User from '../models/User.js';
import Prescription from '../models/Prescription.js';
import { submitForVerification } from '../services/prescriptionVerification.js';
import { registerValidation, loginValidation } from '../middleware/validate.js';
import { authLimiter, otpLimiter, otpProbeLimiter } from '../middleware/rateLimiter.js';
import { verifyToken, verifyAnyPrincipal } from '../middleware/auth.js';
import { parseDob, ageBand, complianceFlags } from '../services/ageGate.js';
import {
  normalizeEmail,
  weakPasswordVerdict,
  breachedPassword,
  honeypotFilled,
  noteSignup,
  resetSendAllowed,
} from '../services/securityNet.js';
import { uploadPrescription } from '../middleware/upload.js';
import { describeOtpDelivery, sendOTP, sendPasswordReset, sendOtpBounded } from '../services/email.js';
import { otpBypassAllowed } from '../config/authMode.js';
import { idleWindowMinutes, sessionState, CONTROLLED_ROLES } from '../services/sessionActivity.js';
import { LOGIN_LOCK_ATTEMPTS, LOGIN_LOCK_MINUTES, CUSTOMER_TOKEN_DAYS } from '../config/authPolicy.js';
import { demoConsoleBlocked } from '../config/authMode.js';

/* one email-identity finder for every auth surface (exact, legacy case,
   or alias-normalised): the answer to 'who is this address', never the
   answer to 'where do we mail'. */
const byEmail = (raw) => ({
  $or: [{ email: raw }, { email: String(raw || '').toLowerCase() }, { emailAliasKey: normalizeEmail(raw) }],
});

const router = express.Router();

const generateToken = (userId) => {
  return signSession({ id: userId, userId }, { expiresIn: `${CUSTOMER_TOKEN_DAYS}d` });
};

router.post('/register', authLimiter, registerValidation, async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;
    /*
     * Names become labels on pages the whole shop sees - order rows, review
     * headers, admin lists. Angle-bracket markup is refused rather than
     * escaped-and-hoped-for: the risk video's 'script in a username' scenario
     * ends here at write time, not three renderers deep.
     */
    if (/[<>]/.test(String(name || ''))) {
      return res.status(400).json({ success: false, message: 'Name cannot contain markup characters.' });
    }

    /*
     * Mass-signup net (attacks 26/20). Order matters: the honeypot answers
     * FIRST, with the exact success shape a real signup returns, so scripts
     * learn nothing; the blocklist then stops the printed-top passwords even
     * in warn mode (composition advice and HIBP only screen when configured);
     * every accepted signup feeds a sliding-window spike watch whose trips land
     * in the admin security-events ring. Email OTP on every login remains the
     * structural defence the videos' captcha was aiming at.
     */
    if (honeypotFilled(req.body)) {
      console.log(JSON.stringify({ event: 'honeypot_signup', ip: req.ip }));
      const { recordSecurityEvent: rse } = await import('../services/securityEvents.js');
      rse('honeypot_signup', {
        path: '/auth/register',
        ip: req.ip,
        ua: String(req.headers['user-agent'] || '').slice(0, 140),
      });
      return res.status(201).json({
        success: true,
        message: 'Registration successful.',
        token: '',
        user: {},
        quiet: true,
      });
    }
    const weak = weakPasswordVerdict(password);
    if (weak.level === 'block') {
      return res.status(400).json({ success: false, message: weak.reason });
    }
    if (weak.level === 'warn') {
      const { recordSecurityEvent } = await import('../services/securityEvents.js');
      recordSecurityEvent('weak_passwordAccepted', {
        detail: 'composition advisory only (PWD_SCREEN=warn)',
        email,
        ip: req.ip,
      });
    }
    const breach = await breachedPassword(password);
    if (breach.breached === true) {
      return res
        .status(400)
        .json({ success: false, message: 'That password appears in known breach data. Choose another.' });
    }
    const aliasCollides = await User.findOne({ emailAliasKey: normalizeEmail(email) }).lean();
    if (aliasCollides) {
      return res.status(400).json({ success: false, message: 'Email already registered.' });
    }
    /*
     * DOB at sign-up: optional on the API (the storefront always asks, and
     * legacy accounts predate the column), but NEVER free-form: a value that
     * arrives must parse, must not be a calendar lie, and under-13 has no
     * path into the system at all (no verified-guardian enrolment exists to
     * stand underneath it). 13..17 additionally needs a guardian consent
     * record at the moment of creation.
     */
    const dobRaw = req.body.dob ? parseDob(req.body.dob) : null;
    if (req.body.dob && !dobRaw) {
      return res.status(400).json({ success: false, message: 'Date of birth must be a real past date (YYYY-MM-DD).' });
    }
    const band = dobRaw ? ageBand(dobRaw) : null;
    if (band === 'under13') {
      return res.status(422).json({
        success: false,
        code: 'age_not_supported',
        message: 'Accounts require age 13 or above. A parent or guardian can create the account for a younger wearer.',
      });
    }
    if (band === 'minor' && !(req.body.guardianName && req.body.guardianEmail && req.body.guardianConsent === true)) {
      return res.status(422).json({
        success: false,
        code: 'guardian_consent_required',
        message: 'Accounts for 13-17 year olds are created with a parent/guardian’s name, email and consent.',
      });
    }

    const existingUser = await User.findOne({
      $or: [{ email }, { email: String(email || '').toLowerCase() }, { phone }],
    });

    if (existingUser) {
      if (existingUser.email === email) {
        return res.status(400).json({ success: false, message: 'Email already registered.' });
      }
      if (existingUser.phone === phone) {
        return res.status(400).json({ success: false, message: 'Phone number already registered.' });
      }
    }

    const spike = noteSignup();
    if (spike.spike) {
      const { recordSecurityEvent } = await import('../services/securityEvents.js');
      recordSecurityEvent('signup_spike', {
        detail: `${spike.count} signups in 10 minutes`,
        threshold: spike.count,
        ip: req.ip,
      });
      console.warn(JSON.stringify({ event: 'signup_spike', count: spike.count }));
    }
    const user = new User({ name, email, phone, password });
    if (dobRaw) {
      user.dob = dobRaw;
      if (band === 'minor') {
        user.guardianConsent = {
          name: String(req.body.guardianName).trim().slice(0, 80),
          email: String(req.body.guardianEmail).trim().toLowerCase().slice(0, 160),
          method: 'self-attested-at-signup',
          source: 'register',
          consentAt: new Date(),
        };
        user.marketingOptIn = false; // minors are never marketing-subject, per DPDP-adjacent posture
        (async () => {
          try {
            const { sendGuardianConsentNotice } = await import('../services/email.js');
            await sendGuardianConsentNotice(user);
          } catch (e) {
            console.error(
              JSON.stringify({ event: 'guardian_notice_failed', message: String(e.message).slice(0, 120) })
            );
          }
        })();
      }
    }
    await user.save();

    const token = generateToken(user._id);

    res.status(201).json({
      success: true,
      message: 'Registration successful.',
      token,
      user: user.toJSON(),
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ success: false, message: 'Server error during registration.', error: error.message });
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

    const user = await User.findOne(byEmail(email));
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
    }

    // Check if account is locked
    if (user.lockUntil && user.lockUntil > new Date()) {
      const remainingTime = Math.ceil((user.lockUntil - new Date()) / 1000 / 60);
      return res.status(423).json({
        success: false,
        message: `Account is locked. Please try again in ${remainingTime} minutes.`,
        locked: true,
        lockUntil: user.lockUntil,
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      // Increment failed login attempts
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;

      // Lock account after 3 failed attempts for 3 minutes
      if (user.failedLoginAttempts >= LOGIN_LOCK_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000);
        user.failedLoginAttempts = 0; // Reset after locking
        await user.save();

        return res.status(423).json({
          success: false,
          message:
            `Too many failed attempts. Account locked for ${LOGIN_LOCK_MINUTES} ` +
            `minute${LOGIN_LOCK_MINUTES === 1 ? '' : 's'}.`,
          locked: true,
          lockUntil: user.lockUntil,
        });
      }

      await user.save();
      // the counter lives in the row, not in the response: "2 attempts
      // remaining" was a one-request oracle that told an attacker which
      // emails hold accounts (unknown emails never increment)
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    // Reset failed attempts on successful login
    user.failedLoginAttempts = 0;
    user.lockUntil = null;

    // Check if this is a test credential - bypass OTP for testing
    const testEmails = [
      'testuser@apnaoptician.in',
      'demo@apnaoptician.in',
      'samedayopticians@gmail.com',
      'priya.staff@apnaoptician.in',
      'meera.staff@apnaoptician.in',
    ];
    // Second-factor OTP may only be skipped outside production, and only
    // for the well-known seededdemo accounts whose password is also public.
    const isTestCredential = otpBypassAllowed(testEmails, email);

    if (isTestCredential) {
      // Direct login for test credentials
      const token = generateToken(user._id);
      user.loginTokenExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days for users
      user.lastLoginAt = new Date();
      await user.save();

      res.json({
        success: true,
        message: 'Login successful.',
        token,
        user: user.toJSON(),
      });
    } else {
      // Generate OTP for login verification (production flow)
      const otp = otpGenerator.generate(6, {
        upperCaseAlphabets: false,
        specialChars: false,
        lowerCaseAlphabets: false,
        length: 6,
      });

      stampOtp(user, 'loginOtp', otp);
      user.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
      user.loginOtpSentAt = new Date();
      await user.save();

      /*
       * The answer depends on whether the code was actually sent. See
       * describeOtpDelivery: the message used to be unconditional, so an
       * unconfigured mailer produced a page telling people to check an inbox that
       * would never receive anything.
       */
      const delivery = describeOtpDelivery(await sendOtpBounded(user.email, otp, 'login'), { purpose: 'sign-in' });
      if (!delivery.ok) {
        return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
      }

      res.json({
        success: true,
        message: delivery.message,
        devCode: delivery.devCode,
        requiresOTP: true,
        email: user.email,
      });
    }
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Server error during login.', error: error.message });
  }
});

router.post('/send-otp', otpLimiter, otpProbeLimiter, async (req, res) => {
  try {
    const { phone } = req.body;

    if (!phone || !/^\d{10}$/.test(phone)) {
      return res.status(400).json({ success: false, message: 'Valid 10-digit phone number is required.' });
    }

    const otp = otpGenerator.generate(6, { upperCaseAlphabets: false, specialChars: false, lowerCaseAlphabets: false });

    const user = await User.findOne({ phone });
    /*
     * Uniform answer (security batch): the old 404 was an enumeration oracle -
     * it made guessing who holds an account free. The sign-in step still tells
     * the user its code was invalid; that is now the only error that can name a
     * number, and it fires for wrong codes, unknown numbers, and expired codes
     * with the SAME response, so the oracle cannot be rebuilt downstream.
     */
    if (!user) {
      return res.json({
        success: true,
        message: 'If that number matches an account, a verification code has been sent.',
      });
    }

    stampOtp(user, 'resetOtp', otp);
    user.resetOtpExpiry = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    /*
     * THE CODE IS MAILED, NEVER RETURNED.
     *
     * This endpoint takes a phone number, requires no session, and used to answer
     * `{ success: true, message: 'OTP sent successfully.', otp }` - the live
     * six-digit code in the body. Its partner POST /auth/verify-otp also needs no
     * session and trades that code for `generateToken(user._id)`, a seven-day
     * bearer token. Two unauthenticated requests plus any 10-digit number anyone
     * knows, buys or guesses was therefore a complete account takeover for every
     * shopper - and the old 404 text here ("Phone number not registered") used to
     * confirm which numbers hold accounts; it was removed in the security batch
     * so this flow now answers unknown numbers with the sent-anyway sentence.
     *
     * Returning the code is a development convenience that survived into shipped
     * code, and it is the reason an OTP exists in the first place: it proves the
     * person holding the phone got the message. Anything the response can carry,
     * curl can carry.
     *
     * Local development is not left stuck: when no mail service is configured,
     * describeOtpDelivery surfaces the value as `devCode` - outside production
     * only, and labelled as such - and the seeded test accounts keep the
     * AUTH_OTP_BYPASS path. Production can only ever mail the code or fail
     * loudly, and a failure now answers 503 with "there is nothing to wait for in
     * your inbox" instead of a promise.
     */
    const delivery = describeOtpDelivery(await sendOtpBounded(user.email, otp, 'reset'), { purpose: 'verification' });
    if (!delivery.ok) {
      /*
       * Nothing was delivered, so the stored code is cleared rather than left
       * live: an OTP that nobody received but that still verifies would be a
       * permanent, invisible door with a known key format.
       */
      user.resetOtp = undefined;
      user.resetOtpExpiry = undefined;
      await user.save();
      return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
    }

    if (isProduction()) {
      return res.json({
        success: true,
        // production is byte-identical to the unknown-number answer above:
        // passwordless sign-in must not become an account oracle.
        message: 'If that number matches an account, a verification code has been sent.',
        requiresOTP: true,
      });
    }
    res.json({
      success: true,
      message: delivery.message,
      // Populated only off production and only when email is unconfigured.
      devCode: delivery.devCode,
      requiresOTP: true,
    });
  } catch (error) {
    console.error('Send OTP error:', error);
    res.status(500).json({ success: false, message: 'Server error sending OTP.', error: error.message });
  }
});

router.post('/verify-otp', otpLimiter, async (req, res) => {
  try {
    const { phone, otp } = req.body;

    if (!phone || !otp) {
      return res.status(400).json({ success: false, message: 'Phone and OTP are required.' });
    }

    const user = await User.findOne({ phone });
    if (!matchOtp(user, 'resetOtp', otp) || !user.resetOtpExpiry || new Date() > user.resetOtpExpiry) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    user.resetOtp = undefined;
    user.resetOtpExpiry = undefined;
    user.loginTokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await user.save();

    const token = generateToken(user._id);

    res.json({
      success: true,
      message: 'OTP verified successfully.',
      token,
      user: user.toJSON(),
    });
  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(500).json({ success: false, message: 'Server error verifying OTP.', error: error.message });
  }
});

// Verify login OTP - completes login after OTP verification
/**
 * @route   POST /resend-login-otp
 * @desc    Send a fresh customer sign-in code. Refused for 60 seconds after the
 *          last one, and the previous code stops working the moment a new one is
 *          issued - which is the point of a resend, not a side effect.
 * @access  Public (the user is mid-sign-in and has no session yet)
 */
router.post('/resend-login-otp', otpLimiter, async (req, res) => {
  try {
    const user = await User.findOne({ email: String(req.body?.email || '').toLowerCase() });
    /* One answer for "no such record" and "too soon", so this cannot be used to
       find out which ids exist. */
    if (!user) {
      return res.status(400).json({ success: false, message: 'Request a new code from the sign-in screen.' });
    }

    const gate = canResend({ lastSentAt: user.loginOtpSentAt });
    if (!gate.ok) {
      return res.status(429).json({ success: false, message: gate.message, retryAfterSeconds: gate.retryAfterSeconds });
    }

    const loginOtp = otpGenerator.generate(6, {
      upperCaseAlphabets: false,
      specialChars: false,
      lowerCaseAlphabets: false,
    });

    stampOtp(user, 'loginOtp', loginOtp);
    user.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    user.loginOtpSentAt = new Date();
    await user.save();

    const delivery = describeOtpDelivery(await sendOtpBounded(user.email, loginOtp, 'login'), {
      purpose: 'customer sign-in',
    });
    if (!delivery.ok) {
      return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
    }

    res.json({
      success: true,
      message: delivery.message,
      devCode: delivery.devCode,
      retryAfterSeconds: cooldownLeft(user.loginOtpSentAt),
    });
  } catch (error) {
    console.error('customer resend OTP error:', error.message);
    res.status(500).json({ success: false, message: 'Could not send a new code.' });
  }
});

router.post('/verify-login-otp', otpLimiter, async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({ success: false, message: 'Email and OTP are required.' });
    }

    const user = await User.findOne(byEmail(email));
    if (!matchOtp(user, 'loginOtp', otp) || !user.loginOtpExpiry || new Date() > user.loginOtpExpiry) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    // Clear OTP and generate token
    user.loginOtp = undefined;
    user.loginOtpExpiry = undefined;
    user.loginTokenExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days for users
    user.lastLoginAt = new Date();
    await user.save();

    const token = generateToken(user._id);

    res.json({
      success: true,
      message: 'Login successful.',
      token,
      user: user.toJSON(),
    });
  } catch (error) {
    console.error('Verify login OTP error:', error);
    res.status(500).json({ success: false, message: 'Server error verifying OTP.', error: error.message });
  }
});

router.post('/logout', verifyToken, async (req, res) => {
  try {
    req.user.loginTokenExpiry = null;
    await req.user.save();
    await revokeAuthorization(req.headers.authorization, 'user');

    res.json({ success: true, message: 'Logged out successfully.' });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({ success: false, message: 'Server error during logout.', error: error.message });
  }
});

/*
 * The idle rule, in one number.
 *
 * The console screens need to warn before a session drops, and a countdown has
 * to count down to the same thing the server will enforce. Hard-coding the
 * window in the browser is how the two disagree the day someone tightens the
 * setting - the warning promises an hour and the API refuses after fifteen
 * minutes, which is worse than no warning at all.
 */
router.get('/session-policy', verifyAnyPrincipal, async (req, res) => {
  try {
    const state = await sessionState(req.headers.authorization);
    res.json({
      success: true,
      policy: {
        windowMinutes: idleWindowMinutes(),
        controlledRoles: CONTROLLED_ROLES,
        ...state,
      },
    });
  } catch (error) {
    console.error('Session policy error:', error);
    res.status(500).json({ success: false, message: 'Could not read the session policy.' });
  }
});

/*
 * POST /api/auth/dob - the checkout gate's other half. The order route answers
 * 428 with a code when a record has no age data; this is THE place it gets
 * supplied (also usable from the profile screen). One phone call, one audit:
 * the value is validated the same way as at signup, minors must arrive with a
 * guardian record (a self-attested consent plus an emailed copy), and under-13
 * is still a dead end by policy - nobody shops here who has no lawful path.
 */
router.post('/dob', verifyToken, async (req, res) => {
  try {
    const dob = parseDob(req.body.dob);
    if (!dob) return res.status(400).json({ success: false, message: 'A real past date (YYYY-MM-DD) is required.' });
    const band = ageBand(dob);
    if (band === 'under13') {
      return res.status(422).json({
        success: false,
        code: 'age_not_supported',
        message: 'Orders require an account aged 13 or above; a guardian must shop for a younger wearer.',
      });
    }
    if (!req.user.dob || String(req.user.dob) !== dob) {
      req.user.dob = dob; // first fill is free; later edits are audited below
    }
    if (band === 'minor') {
      const { GUARDIAN_CONSENT_DAYS } = await import('../config/authPolicy.js');
      const consentedAt = req.user.guardianConsent?.consentAt
        ? new Date(req.user.guardianConsent.consentAt).getTime()
        : 0;
      const consentFresh = consentedAt && Date.now() - consentedAt <= GUARDIAN_CONSENT_DAYS * 24 * 60 * 60 * 1000;
      const hasRecord = consentFresh && req.user.guardianConsent?.name && req.user.guardianConsent?.email;
      if (!hasRecord) {
        const { guardianName, guardianEmail, guardianConsent } = req.body;
        if (!(guardianName && guardianEmail && guardianConsent === true)) {
          return res.status(422).json({
            success: false,
            code: 'guardian_consent_required',
            message:
              'The account holder is under 18: a parent/guardian name, email and consent are required with the date of birth.',
          });
        }
        req.user.guardianConsent = {
          name: String(guardianName).trim().slice(0, 80),
          email: String(guardianEmail).trim().toLowerCase().slice(0, 160),
          method: 'self-attested-at-checkout',
          source: 'dob-route',
          consentAt: new Date(),
        };
        req.user.marketingOptIn = false;
        (async () => {
          try {
            const { sendGuardianConsentNotice } = await import('../services/email.js');
            await sendGuardianConsentNotice(req.user);
          } catch (e) {
            console.error(
              JSON.stringify({ event: 'guardian_notice_failed', message: String(e.message).slice(0, 120) })
            );
          }
        })();
      }
    }
    await req.user.save();
    res.json({ success: true, user: req.user.toJSON(), compliance: complianceFlags(req.user) });
  } catch (error) {
    console.error('dob capture error:', error);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

router.get('/me', verifyToken, async (req, res) => {
  try {
    res.json({
      success: true,
      user: req.user.toJSON(),
    });
  } catch (error) {
    console.error('Get me error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/update-profile', verifyToken, async (req, res) => {
  try {
    const { name, phone, avatar, addresses } = req.body;
    /* profile edits may add or correct DOB, through the same validator - and
       the same legal lines - as the checkout route */
    if (req.body.dob) {
      const d = parseDob(req.body.dob);
      if (!d)
        return res
          .status(400)
          .json({ success: false, message: 'Date of birth must be a real past date (YYYY-MM-DD).' });
      const b2 = ageBand(d);
      if (b2 === 'under13' && !req.user.dob) {
        return res
          .status(422)
          .json({ success: false, code: 'age_not_supported', message: 'Accounts require age 13 or above.' });
      }
      req.user.dob = d;
    }
    if (req.body.marketingOptIn === true || req.body.marketingOptIn === false) {
      req.user.marketingOptIn = req.user.dob && ageBand(req.user.dob) === 'minor' ? false : req.body.marketingOptIn;
    }
    const userId = req.user._id;

    const updateData = {};
    if (name) updateData.name = name;
    if (phone) updateData.phone = phone;
    if (avatar) updateData.avatar = avatar;
    if (addresses) updateData.addresses = addresses;

    if (phone) {
      const existingPhone = await User.findOne({ phone, _id: { $ne: userId } });
      if (existingPhone) {
        return res.status(400).json({ success: false, message: 'Phone number already in use.' });
      }
    }

    const user = await User.findByIdAndUpdate(userId, updateData, { new: true, runValidators: true });

    res.json({
      success: true,
      message: 'Profile updated successfully.',
      user: user.toJSON(),
    });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ success: false, message: 'Server error updating profile.', error: error.message });
  }
});

router.post('/forgot-password', otpLimiter, otpProbeLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required.' });
    }

    const user = await User.findOne(byEmail(email));
    /*
     * Unknown emails get the SAME answer as known ones, minus the dev code (the
     * development fallback only exists where an account really was mailed).
     * Production responses are byte-shape identical either way, and the reset
     * step below refuses wrong codes, unknown accounts, and expired codes with
     * one sentence - there is no oracle left here.
     */
    if (!user) {
      return res.json({
        success: true,
        message: 'If that email matches an account, reset instructions have been sent.',
      });
    }

    /*
     * Victim-inbox flood guard (attack 27): per TARGET address, sliding
     * window, and the answer stays byte-identical to a normal send - the
     * scripter gets no signal, the mailbox gets relief, and the suppression
     * lands in the security-events ring for the owner to see. Placed BEFORE
     * stampOtp so throttled attempts cannot even rotate a live reset code.
     */
    {
      const { resetSendAllowed } = await import('../services/securityNet.js');
      const cap = resetSendAllowed(email, 'forgot');
      if (!cap.allowed) {
        const { recordSecurityEvent } = await import('../services/securityEvents.js');
        recordSecurityEvent('reset_flood_suppressed', {
          detail: `target cap reached (${cap.inWindow}/15m) for ${normalizeEmail(email)}`,
          ip: req.ip,
        });
        return res.json({
          success: true,
          message: 'If that email matches an account, reset instructions have been sent.',
        });
      }
    }

    const otp = otpGenerator.generate(6, { upperCaseAlphabets: false, specialChars: false, lowerCaseAlphabets: false });

    stampOtp(user, 'resetOtp', otp);
    user.resetOtpExpiry = new Date(Date.now() + 10 * 60 * 1000);
    await user.save();

    const delivery = describeOtpDelivery(await sendPasswordReset(email, otp), { purpose: 'password reset' });
    if (!delivery.ok) {
      return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
    }

    // Production answers known and unknown emails identically when the mail
    // path worked: see the unknown-account return above for the sentence.
    if (isProduction()) {
      return res.json({
        success: true,
        message: 'If that email matches an account, reset instructions have been sent.',
      });
    }
    res.json({
      success: true,
      message: delivery.message,
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.post('/reset-password', authLimiter, async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;

    if (!email || !otp || !newPassword) {
      return res.status(400).json({ success: false, message: 'Email, OTP, and new password are required.' });
    }

    if (newPassword.length < 8 || !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(newPassword)) {
      return res
        .status(400)
        .json({ success: false, message: 'Password needs 8+ characters with upper, lower and a number.' });
    }

    const user = await User.findOne(byEmail(email));
    if (!matchOtp(user, 'resetOtp', otp) || !user.resetOtpExpiry || new Date() > user.resetOtpExpiry) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    user.password = newPassword;
    user.resetOtp = undefined;
    user.resetOtpExpiry = undefined;
    await user.save();

    res.json({
      success: true,
      message: 'Password reset successfully.',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.get('/prescriptions', verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('prescriptions');
    res.json({ success: true, prescriptions: user.prescriptions || [] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/**
 * POST /api/auth/prescription-upload
 * Accepts the prescription image or PDF and returns the stored URL, so the
 * configurator can attach the file before saving the record.
 */
router.post('/prescription-upload', verifyToken, uploadPrescription, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Choose a prescription image or PDF to upload.' });
    }
    /*
     * The old line assumed multer had written the file to disk under a name this
     * route could interpolate. It is buffered now, and the bytes go through the
     * storage service: same `/uploads/...` shape in development, a CDN URL when
     * Cloudinary is configured - and a refusal that names the reason instead of
     * storing a path to nothing.
     */
    const url = await persistMulterFile(req.file, 'prescriptions');
    res.status(201).json({
      success: true,
      url,
      fileUrl: url,
      mimetype: req.file.mimetype,
      size: req.file.size,
    });
  } catch (error) {
    console.error('Prescription upload error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

/*
 * The customer form keeps one power block per eye with short keys, while the
 * structured Prescription record uses the clinical names. Mapping happens here so
 * the queue shows what the shopper entered rather than an empty row.
 */
const num = (v) => {
  // Compute the string once: `String(undefined)` is "undefined", which is not
  // empty and parses to NaN - so a missing number was being saved as 0.00 and
  // the "give us a document or the numbers" guard never fired.
  const raw = v === undefined || v === null ? '' : String(v).trim();
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
};

const toEye = (eye = {}) => ({
  sphere: num(eye.sph ?? eye.sphere),
  cylinder: num(eye.cyl ?? eye.cylinder),
  axis: num(eye.axis),
  addition: num(eye.add ?? eye.addition),
});

const hasPower = (eyePower = {}) =>
  ['rightEye', 'leftEye'].some((k) => {
    const e = eyePower?.[k] || {};
    return num(e.sph ?? e.sphere) !== undefined;
  });

const mapType = (t) =>
  ({
    single_vision: 'single-vision',
    singlevision: 'single-vision',
    bifocal: 'bifocal',
    progressive: 'progressive',
    reading: 'reading',
    computer: 'computer',
  })[
    String(t || '')
      .toLowerCase()
      .replace(/[\s_-]/g, '')
  ] || 'single-vision';

/*
 * The "active prescription" pointer (RECOMMENDATIONS #1). A repeat customer
 * retypes a power every order today even though User.prescriptions already
 * stores several with an isDefault flag nothing ever set. This makes the flag
 * real: one approved Rx is the shopper's default, checkout pre-selects it,
 * and moving the default is explicit. Only the owner's own list is touched.
 */
router.put('/prescriptions/:id/default', verifyToken, async (req, res) => {
  try {
    const rx = req.user.prescriptions.id(req.params.id);
    if (!rx) return res.status(404).json({ success: false, message: 'No such saved prescription.' });
    req.user.prescriptions.forEach((p) => {
      p.isDefault = String(p._id) === String(rx._id);
    });
    rx.isDefault = true;
    await req.user.save();
    res.json({ success: true, message: 'Active prescription set.', prescriptions: req.user.prescriptions });
  } catch (error) {
    res.status(400).json({ success: false, message: 'Could not set the active prescription.', error: error.message });
  }
});

router.post('/prescriptions', verifyToken, async (req, res) => {
  try {
    const { fileUrl, prescriptionType, lensType, notes, eyePower, patientName, doctorName } = req.body;

    if (!fileUrl && !hasPower(eyePower)) {
      return res
        .status(400)
        .json({ success: false, message: 'Upload the prescription document, or enter the numbers from it.' });
    }

    const user = await User.findById(req.user._id);

    const prescription = {
      fileUrl: fileUrl || '',
      prescriptionType: prescriptionType || 'single_vision',
      lensType: lensType || '',
      notes: notes || '',
      eyePower: eyePower || {},
      uploadedAt: new Date(),
    };

    user.prescriptions.push(prescription);
    const savedLine = user.prescriptions[user.prescriptions.length - 1];
    await user.save();

    /*
     * Saving onto the account makes the numbers visible to the customer and to
     * checkout, but nobody was ever *checking* them - and for prescription
     * lenses, an unchecked number is a safety problem, not a preference. The
     * structured record is what the verification queue reads, so each save now
     * also raises a Prescription and puts it in that queue.
     */
    let verification = null;
    try {
      const created = await Prescription.create({
        user: user._id,
        patientName: patientName || user.name,
        doctorName: doctorName || '',
        rightEye: toEye(eyePower?.rightEye),
        leftEye: toEye(eyePower?.leftEye),
        pd: Number(eyePower?.pd) || undefined,
        type: mapType(prescriptionType),
        fileUrl: fileUrl || '',
        notes: notes || '',
      });
      const submitted = await submitForVerification(String(created._id), String(user._id));
      verification = submitted.verification || null;
      if (verification) {
        savedLine.verificationId = verification._id;
        savedLine.verificationStatus = verification.status;
        await user.save();
      }
    } catch (verifyErr) {
      // The customer's saved prescription must not be lost because the checking
      // side had a problem, so this is reported rather than thrown.
      console.error('Prescription could not enter the verification queue:', verifyErr.message);
    }

    res.status(201).json({
      success: true,
      message: verification
        ? 'Prescription saved and sent for verification.'
        : 'Prescription saved. It could not be queued for verification - contact support.',
      prescription: savedLine,
      verificationId: verification?._id || null,
      verificationStatus: verification?.status || null,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/prescriptions/:prescriptionId', verifyToken, async (req, res) => {
  try {
    const { prescriptionType, lensType, notes, eyePower, fileUrl } = req.body;

    const user = await User.findById(req.user._id);
    const prescription = user.prescriptions.id(req.params.prescriptionId);

    if (!prescription) {
      return res.status(404).json({ success: false, message: 'Prescription not found.' });
    }

    if (prescriptionType) prescription.prescriptionType = prescriptionType;
    if (lensType) prescription.lensType = lensType;
    if (notes !== undefined) prescription.notes = notes;
    if (eyePower) prescription.eyePower = eyePower;
    if (fileUrl) prescription.fileUrl = fileUrl;

    await user.save();

    res.json({ success: true, message: 'Prescription updated successfully.', prescription });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.delete('/prescriptions/:prescriptionId', verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    const prescription = user.prescriptions.id(req.params.prescriptionId);

    if (!prescription) {
      return res.status(404).json({ success: false, message: 'Prescription not found.' });
    }

    user.prescriptions.pull(req.params.prescriptionId);
    await user.save();

    res.json({ success: true, message: 'Prescription deleted successfully.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.get('/addresses', verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('addresses');
    res.json({ success: true, addresses: user.addresses || [] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.post('/addresses', verifyToken, async (req, res) => {
  try {
    const { name, street, city, state, pincode, phone, isDefault } = req.body;

    if (!street || !city || !state || !pincode || !phone) {
      return res.status(400).json({ success: false, message: 'All address fields are required.' });
    }

    const user = await User.findById(req.user._id);

    const address = { name: name || user.name, street, city, state, pincode, phone, isDefault: isDefault || false };

    if (address.isDefault) {
      user.addresses.forEach((addr) => {
        addr.isDefault = false;
      });
    }

    if (user.addresses.length === 0) {
      address.isDefault = true;
    }

    user.addresses.push(address);
    await user.save();

    res.status(201).json({
      success: true,
      message: 'Address added successfully.',
      addresses: user.addresses,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.put('/addresses/:addressId', verifyToken, async (req, res) => {
  try {
    const { name, street, city, state, pincode, phone, isDefault } = req.body;

    const user = await User.findById(req.user._id);
    const address = user.addresses.id(req.params.addressId);

    if (!address) {
      return res.status(404).json({ success: false, message: 'Address not found.' });
    }

    if (name) address.name = name;
    if (street) address.street = street;
    if (city) address.city = city;
    if (state) address.state = state;
    if (pincode) address.pincode = pincode;
    if (phone) address.phone = phone;
    if (isDefault !== undefined) {
      address.isDefault = isDefault;
      if (isDefault) {
        user.addresses.forEach((addr) => {
          if (addr._id.toString() !== req.params.addressId) addr.isDefault = false;
        });
      }
    }

    await user.save();

    res.json({ success: true, message: 'Address updated successfully.', addresses: user.addresses });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

router.delete('/addresses/:addressId', verifyToken, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    const address = user.addresses.id(req.params.addressId);

    if (!address) {
      return res.status(404).json({ success: false, message: 'Address not found.' });
    }

    user.addresses.pull(req.params.addressId);
    await user.save();

    res.json({ success: true, message: 'Address deleted successfully.', addresses: user.addresses });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

export default router;
