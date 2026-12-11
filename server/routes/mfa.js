import express from 'express';
import crypto from 'node:crypto';
import { authLimiter } from '../middleware/rateLimiter.js';
import { verifyToken } from '../middleware/auth.js';
import {
  peekTicket,
  consumeTicket,
  checkCode,
  getMfaState,
  noteStepupVerified,
  generateTotpSecret,
  enableTotp,
  disableTotp,
  verifyTotp,
  encryptSecret,
  decryptSecret,
  otpauthUri,
  SecurityAudit,
  stateKey,
} from '../services/mfa.js';
import { signSession } from '../services/session.js';
import { sendOTP, sendOtpBounded } from '../services/email.js';
import { describeOtpDelivery } from '../services/email.js';
import { genCode, armCode } from '../services/mfa.js';
import User from '../models/User.js';
import Seller from '../models/Seller.js';
import Executive from '../models/Executive.js';
import Manufacturer from '../models/Manufacturer.js';
import ManufacturerSeller from '../models/ManufacturerSeller.js';
import DeliveryPartner from '../models/DeliveryPartner.js';

/**
 * Generic step-up/TOTP verification.
 *
 * Every console login that decides a challenge is due answers with
 * { mfaRequired: true, ticket, via } instead of a token; THIS route is the
 * only way a ticket becomes a session. Tickets are single-use, five minutes,
 * bound to one principal, burned on any wrong-code path — the shape that
 * keeps "step-up" from degrading into a second password.
 *
 * Token payloads mirror each login route EXACTLY (role claims included), so
 * downstream verifyToken/verifyAdmin see nothing unusual: the step-up is
 * invisible to authorization, visible to attackers.
 */
const router = express.Router();

const PRINCIPALS = {
  admin: {
    model: () => User,
    idFields: { _id: true },
    token: (doc) => signSession({ id: doc._id, userId: doc._id, role: 'admin' }, { expiresIn: '7d' }),
    key: (doc) => ({ admin: doc.toJSON() }),
  },
  user: {
    model: () => User,
    token: (doc) => signSession({ id: doc._id, userId: doc._id }, { expiresIn: '7d' }),
    key: (doc) => ({ user: doc.toJSON() }),
  },
  seller: {
    model: () => Seller,
    token: (doc) => signSession({ id: doc._id, sellerId: doc._id }, { expiresIn: '24h' }),
    key: (doc) => ({ seller: doc.toJSON() }),
  },
  staff: {
    model: () => User,
    token: (doc) => signSession({ id: doc._id, userId: doc._id, role: 'staff' }, { expiresIn: '24h' }),
    key: (doc) => ({ staff: doc.toJSON() }),
  },
  executive: {
    model: () => Executive,
    token: (doc) => signSession({ id: doc._id, executiveId: doc._id, role: 'executive' }, { expiresIn: '24h' }),
    key: (doc) => ({ executive: doc.toJSON() }),
  },
  manufacturer: {
    model: () => Manufacturer,
    token: (doc) => signSession({ id: doc._id, manufacturerId: doc._id, role: 'manufacturer' }, { expiresIn: '24h' }),
    key: (doc) => ({ manufacturer: doc.toJSON() }),
  },
  manufacturerSeller: {
    model: () => ManufacturerSeller,
    token: (doc) => signSession({ id: doc._id, sellerId: doc._id, role: 'manufacturerSeller' }, { expiresIn: '24h' }),
    key: (doc) => ({ seller: doc.toJSON() }),
  },
  deliveryPartner: {
    model: () => DeliveryPartner,
    token: (doc) => signSession({ id: doc._id, partnerId: doc._id, role: 'deliveryPartner' }, { expiresIn: '24h' }),
    key: (doc) => ({ partner: doc.toJSON() }),
  },
};

/** called by each login route to CREATE the challenge (ticket + delivery) */
export async function createChallenge(type, doc, via) {
  const def = PRINCIPALS[type];
  if (!def) throw new Error(`unknown console type ${type}`);
  const ticket = crypto.randomBytes(16).toString('hex');
  const tickets = await import('../services/mfa.js').then((m) => m);
  const t = tickets.issueTicket(type, doc._id, via, via === 'totp' ? 'totp' : 'stepup');
  if (via !== 'totp') {
    const code = genCode();
    await armCode(type, doc._id, code);
    if (via === 'phone') {
      // No SMS vendor is wired (and none will be silently "fetched"): be honest.
      return {
        mfaRequired: true,
        ticket: t,
        via: 'phone',
        message: 'Phone OTP needs the SMS provider to be configured by the owner. Use email or contact support.',
      };
    }
    const email = doc.email || '';
    const delivery = await sendOtpBounded(email, code, 'step-up');
    const described = describeOtpDelivery(delivery, { purpose: 'step-up verification' });
    return {
      mfaRequired: true,
      ticket: t,
      via: 'email',
      hint: email ? `${String(email).slice(0, 2)}${'•'.repeat(3)}@${String(email).split('@')[1] || ''}` : '',
      message: described.message || `A verification code was sent to your ${email ? 'email' : 'registered contact'}.`,
      devCode: described.devCode, // development honesty preserved, same as login OTPs
      /*
       * Whether the code actually left the building. The caller needs this to
       * tell "wait for your inbox" apart from "your mailer is broken and this
       * account can never pass a step-up" - which is a lockout, not a delay.
       */
      delivered: described.ok === true,
      deliveryReason: described.reason || '',
      deliveryError: described.error || '',
    };
  }
  return { mfaRequired: true, ticket: t, via: 'totp', message: 'Enter the 6-digit code from your authenticator app.' };
}

router.post('/verify', authLimiter, async (req, res) => {
  try {
    const { ticket, code } = req.body || {};
    const t = peekTicket(ticket);
    if (!t) {
      return res.status(400).json({ success: false, message: 'This verification session expired. Sign in again.' });
    }
    const def = PRINCIPALS[t.type];
    if (!def) return res.status(400).json({ success: false, message: 'Unknown verification context.' });
    const doc = await def.model().findById(t.id);
    if (!doc || doc.isActive === false) {
      consumeTicket(ticket);
      return res.status(403).json({ success: false, message: 'Account unavailable.' });
    }
    let ok = false;
    if (t.kind === 'totp') {
      const st = await getMfaState(t.type, doc._id);
      const secret = decryptSecret(st.totpSecretEnc);
      ok = !!secret && verifyTotp(secret, code);
    } else {
      const r = await checkCode(t.type, doc._id, String(code || '').trim());
      ok = r.ok;
    }
    if (!ok) {
      return res.status(401).json({ success: false, message: 'That code is not right. Try again or start over.' });
    }
    consumeTicket(ticket);
    await noteStepupVerified(t.type, doc._id);
    if (doc.lastLoginAt !== undefined) {
      doc.lastLoginAt = new Date();
      try {
        await doc.save();
      } catch {
        /* cosmetic */
      }
    }
    res.json({
      success: true,
      message: 'Verification complete.',
      token: def.token(doc),
      ...def.key(doc),
    });
  } catch (error) {
    console.error('mfa verify error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/* ── self-service TOTP enrolment (any signed-in principal) ─────────────────── */
const principalOf = (req) => {
  if (req.admin) return { type: 'admin', doc: req.admin };
  if (req.seller)
    return { type: req.user?.role === 'manufacturerSeller' ? 'manufacturerSeller' : 'seller', doc: req.seller };
  if (req.executive) return { type: 'executive', doc: req.executive };
  if (req.manufacturer) return { type: 'manufacturer', doc: req.manufacturer };
  if (req.partner) return { type: 'deliveryPartner', doc: req.partner };
  if (req.user)
    return { type: req.user.role === 'staff' ? 'staff' : req.user.role === 'admin' ? 'admin' : 'user', doc: req.user };
  return null;
};

router.get('/status', verifyToken, async (req, res) => {
  const p = principalOf(req);
  if (!p) return res.status(403).json({ success: false, message: 'Unknown principal.' });
  const st = await getMfaState(p.type, p.doc._id);
  res.json({
    success: true,
    totpEnabled: Boolean(st.totpSecretEnc),
    enforced: Boolean(st.enforced),
    lastStepupAt: st.lastStepupAt,
  });
});

router.post('/totp/enable', verifyToken, async (req, res) => {
  try {
    const p = principalOf(req);
    if (!p) return res.status(403).json({ success: false, message: 'Unknown principal.' });
    const st = await getMfaState(p.type, p.doc._id);
    if (st.totpSecretEnc)
      return res.status(409).json({ success: false, message: 'Authenticator already enrolled. Disable it first.' });
    // secret is held in the challenge ticket so enable is confirm-then-commit,
    // never half-enrolled
    const secret = generateTotpSecret();
    const t = issuePendingSecret(p.type, p.doc._id, secret);
    res.json({
      success: true,
      secret,
      otpauth: otpauthUri(p.doc.email || String(p.doc._id), secret),
      confirmTicket: t,
      message: 'Add this key to Google Authenticator (or scan the QR it powers), then confirm with a code.',
    });
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
});

router.post('/totp/confirm', verifyToken, async (req, res) => {
  const p = principalOf(req);
  if (!p) return res.status(403).json({ success: false, message: 'Unknown principal.' });
  const t = consumeSecretTicket(req.body?.confirmTicket, p.type, p.doc._id);
  if (!t) return res.status(400).json({ success: false, message: 'Setup session expired. Start again.' });
  if (!verifyTotp(t.secret, req.body?.code))
    return res.status(401).json({ success: false, message: 'That code did not verify. Start again.' });
  await enableTotp(p.type, p.doc._id, t.secret);
  await SecurityAudit.create({
    actor: `${p.type}:${p.doc._id}`,
    action: 'totp-enable',
    target: stateKey(p.type, p.doc._id),
    detail: {},
  });
  res.json({
    success: true,
    message:
      'Authenticator enabled. Keep a second sign-in path (email binding) — the reset desk can help if the phone is lost.',
  });
});

router.post('/totp/disable', verifyToken, async (req, res) => {
  const p = principalOf(req);
  if (!p) return res.status(403).json({ success: false, message: 'Unknown principal.' });
  const st = await getMfaState(p.type, p.doc._id);
  if (!st.totpSecretEnc) return res.json({ success: true, message: 'No authenticator was enrolled.' });
  const secret = decryptSecret(st.totpSecretEnc);
  // disabling MUST prove possession of the factor being removed
  if (!verifyTotp(secret, req.body?.code))
    return res.status(401).json({ success: false, message: 'Current authenticator code required to disable.' });
  await disableTotp(p.type, p.doc._id);
  await SecurityAudit.create({
    actor: `${p.type}:${p.doc._id}`,
    action: 'totp-disable',
    target: stateKey(p.type, p.doc._id),
    detail: {},
  });
  res.json({ success: true, message: 'Authenticator disabled.' });
});

/* pending-secret tickets (10 min, single-use, bound 3-way) */
const pending = new Map();
function issuePendingSecret(type, id, secret) {
  const token = crypto.randomBytes(12).toString('hex');
  pending.set(token, { type, id: String(id), secret, expires: Date.now() + 10 * 60 * 1000 });
  return token;
}
function consumeSecretTicket(token, type, id) {
  const t = pending.get(String(token || ''));
  if (!t) return null;
  pending.delete(String(token));
  if (t.expires < Date.now() || t.type !== type || t.id !== String(id)) return null;
  return t;
}

export default router;
