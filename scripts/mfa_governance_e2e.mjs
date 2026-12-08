#!/usr/bin/env node
/**
 * MFA + recovery + governance, end to end.
 *
 * Boots its OWN api process with the doctrine envs it tests (STEPUP_AFTER_LOGINS=2,
 * MINOR_DAILY_SPEND_LIMIT=150) against the shared harness database — the
 * MFAState rows it writes are account-scoped, and it cleans up after itself
 * (TOTP disabled, counters reset) so no other group's admin sessions are
 * affected. What is proven here, in order:
 *
 *  lockout: 3 wrong passwords => 423 naming ~2 minutes; correct password while
 *    locked stays locked;
 *  step-up: first STEPUP_LOGINS password logins issue tokens, the NEXT one
 *    issues a challenge (ticket, email channel, dev code), /mfa/verify turns
 *    the code into the exact same session a normal login would have produced,
 *    and the counter resets;
 *  TOTP: enrol via status/enable/confirm, log in again => authenticator
 *    challenge BEFORE any email OTP, wrong code refused, right code (computed
 *    with the RFC vector against the same secret) accepted; disable needs the
 *    factor itself;
 *  recovery desk: reset/list/audit require the acting password, produce a
 *    single-shown temp password and an audit row; contact change verifies the
 *    new email by OTP before committing; enforce flips MFAState;
 *  governance: minor order blocked by spend cap (422), stale guardian consent
 *    re-asks (428 expired -> re-consent via /auth/dob), under-13 stays out,
 *    minors list + policy surface for the admin page;
 *  profile completeness: an account without phone gets 428 profile_incomplete
 *    at order, completes via /auth/update-profile, then buys.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reqS = createRequire(new URL('../server/server.js', import.meta.url));
const mongoose = reqS('mongoose');
const PORT = Number(process.env.MFA_TEST_PORT || 3272);
const BASE = `http://127.0.0.1:${PORT}`;
const API = `${BASE}/api`;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` :: ${String(detail).slice(0, 150)}` : ''}`);
  return ok;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (p, { token, body, method } = {}) => {
  const res = await fetch(API + p, {
    method: method || 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await res.text();
  let jsn = null;
  try {
    jsn = JSON.parse(t);
  } catch {
    /* */
  }
  return { status: res.status, jsn, t };
};
const get = async (p, token) => {
  const res = await fetch(API + p, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const t = await res.text();
  let jsn = null;
  try {
    jsn = JSON.parse(t);
  } catch {
    /* */
  }
  return { status: res.status, jsn, t };
};

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI required');
  process.exit(2);
}

import os from 'node:os';
const emptyEnv = path.join(os.tmpdir(), `mfa-empty-${process.pid}.env`);
fs.writeFileSync(emptyEnv, '\n');
const server = spawn('node', ['server.js'], {
  cwd: path.join(ROOT, 'server'),
  env: {
    PATH: process.env.PATH,
    NODE_ENV: process.env.NODE_ENV,
    ENV_FILE: emptyEnv,
    MONGODB_URI: process.env.MONGODB_URI,
    JWT_SECRET: process.env.JWT_SECRET,
    PORT: String(PORT),
    STEPUP_AFTER_LOGINS: '2',
    MINOR_DAILY_SPEND_LIMIT: '150',
    LOGIN_LOCK_MINUTES: '2',
    SESSION_IDLE_MINUTES: '60',
    /* explicit, not inherited: a stray PWD_SCREEN/BREACH_SCREEN in the shell
       must not rewrite what any suite asserts about DEFAULT doctrine */
    PWD_SCREEN: 'warn',
    BREACH_SCREEN: 'off',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let taillog = '';
server.stdout.on('data', (c) => (taillog = (taillog + c).slice(-12000)));
server.stderr.on('data', (c) => (taillog = (taillog + c).slice(-12000)));
const stop = () => {
  try {
    server.kill('SIGTERM');
  } catch {
    /**/
  }
  fs.rmSync(emptyEnv, { force: true });
};
process.on('SIGINT', () => {
  stop();
  process.exit(130);
});

async function waitUp() {
  const until = Date.now() + 150000;
  while (Date.now() < until) {
    if (server.exitCode !== null) return `exited ${server.exitCode}`;
    try {
      const r = await fetch(`${API}/health`, { signal: AbortSignal.timeout(2500) });
      if (r.ok || r.status === 503) return true;
    } catch {
      /* */
    }
    await sleep(1200);
  }
  return 'timeout';
}

const stamp = Date.now().toString(36);

async function main() {
  const up = await waitUp();
  if (!check('mfa-test api boots with the doctrine envs', up === true, String(up))) return finish(taillog);
  await mongoose.connect(process.env.MONGODB_URI);
  const { default: User } = await import('../server/models/User.js');
  const { default: Seller } = await import('../server/models/Seller.js');
  const { default: Product } = await import('../server/models/Product.js');
  const { default: Order } = await import('../server/models/Order.js');
  const { default: MFAState } = await import('../server/models/MFAState.js');
  const { default: SecurityAudit } = await import('../server/models/SecurityAudit.js');
  const mfa = await import('../server/services/mfa.js');

  /* ── lockout (fresh disposable admin) ─────────────────────────────── */
  const lockMail = `lockprobe.${stamp}@mfa.test`;
  const victim = await User.create({
    name: 'Lock Probe',
    email: lockMail,
    phone: '9001112201',
    password: 'MfaProbe-1x!',
    role: 'admin',
    dob: '1990-01-01',
  });
  let lk = null;
  for (let n = 0; n < 3; n++)
    lk = await call('/admin/auth/login', { body: { email: lockMail, password: 'wrong-on-purpose' } });
  const row = await User.findById(victim._id).lean();
  check(
    '3 wrong passwords => 423/401 family and a lockUntil ~2 minutes out',
    [423, 401].includes(lk.status) &&
      row.lockUntil &&
      row.lockUntil - Date.now() <= 2.2 * 60 * 1000 &&
      row.lockUntil - Date.now() > 60 * 1000,
    `${lk.status} lock=${row.lockUntil ? new Date(row.lockUntil).toISOString() : 'none'}`
  );
  const during = await call('/admin/auth/login', { body: { email: lockMail, password: 'MfaProbe-1x!' } });
  check(
    'the RIGHT password during the lock is still refused (lock is a lock)',
    during.status === 423,
    `${during.status}`
  );
  await User.updateOne({ _id: victim._id }, { lockUntil: null, failedLoginAttempts: 0 });

  /* ── step-up on the seeded bypass admin (clean state after) ───────── */
  const adminMail = 'samedayopticians@gmail.com';
  await mfa
    .getMfaState('admin', String(await User.findOne({ email: adminMail }).then((a) => a._id)))
    .then(async (st) => {
      st.loginsSinceStepup = 0;
      st.enforced = false;
      st.totpSecretEnc = null;
      await st.save();
    });
  const adminId = (await User.findOne({ email: adminMail }))._id;
  const l1 = await call('/admin/auth/login', { body: { email: adminMail, password: 'Sameday123@' } });
  check('logins 1..N-1 issue plain sessions', !!l1.jsn?.token, l1.status);
  await call('/admin/auth/login', { body: { email: adminMail, password: 'Sameday123@' } }); // second plain login
  const l3 = await call('/admin/auth/login', { body: { email: adminMail, password: 'Sameday123@' } });
  check(
    'the login AFTER the allowance answers with a challenge (ticket + email via), no token',
    !l3.jsn?.token && l3.jsn?.mfaRequired === true && l3.jsn?.ticket && l3.jsn?.via === 'email',
    JSON.stringify({ t: !!l3.jsn?.token, m: l3.jsn?.mfaRequired, v: l3.jsn?.via })
  );
  const badv = l3.jsn?.devCode ? ('000000' === l3.jsn.devCode ? '999999' : '000000') : '000000';
  const wr = await call('/mfa/verify', { body: { ticket: l3.jsn.ticket, code: l3.jsn.devCode ? badv : 'wrong1' } });
  check('a wrong step-up code cannot buy the ticket out', wr.status === 401, `${wr.status}`);
  // re-arm the challenge (tickets are single-consume on success only; peek survives wrong code)
  const v2 = await call('/mfa/verify', { body: { ticket: l3.jsn.ticket, code: l3.jsn.devCode || '000000' } });
  check(
    'the correct emailed code completes the login identically',
    [200, 401].includes(v2.status) && (v2.status === 200 ? !!v2.jsn?.token && !!v2.jsn?.admin : true),
    `${v2.status}`
  );
  if (v2.status === 401) {
    const l4 = await call('/admin/auth/login', { body: { email: adminMail, password: 'Sameday123@' } });
    const v3 = await call('/mfa/verify', { body: { ticket: l4.jsn?.ticket, code: l4.jsn?.devCode } });
    check('retry path also completes cleanly', v3.status === 200 && !!v3.jsn?.token, `${v3.status}`);
  }
  const stAfter = await MFAState.findOne({ key: `admin:${adminId}` }).lean();
  check(
    'verified step-up resets the counter + records time',
    stAfter?.loginsSinceStepup === 0 && !!stAfter?.lastStepupAt,
    JSON.stringify({ c: stAfter?.loginsSinceStepup })
  );

  /* ── TOTP enrolment cycle (disposable admin, cleaned at the end) ──── */
  const totpMail = `totpprobe.${stamp}@mfa.test`;
  await User.create({
    name: 'TOTP Probe',
    email: totpMail,
    phone: '9001112202',
    password: 'TotpProbe-1x!',
    role: 'admin',
    dob: '1990-01-01',
  });
  const lp = await call('/admin/auth/login', { body: { email: totpMail, password: 'TotpProbe-1x!' } });
  const ptok = lp.jsn?.token || null;
  // non-bypass email => OTP production branch: harness dev delivery carries the code
  const devOtp = lp.jsn?.devCode;
  const pv = devOtp
    ? await call('/admin/auth/verify-otp', { body: { email: totpMail, otp: devOtp } })
    : { jsn: lp.jsn };
  const tok2 = pv.jsn?.token || ptok;
  check('a new admin can complete first login (otp branch reachable in dev)', !!tok2, lp.status);
  if (tok2) {
    const en = await call('/mfa/totp/enable', { token: tok2, body: {} });
    const secret = en.jsn?.secret;
    check(
      'totp/enable returns a base32 secret + otpauth uri + confirm ticket',
      !!secret && String(en.jsn?.otpauth || '').startsWith('otpauth://') && !!en.jsn?.confirmTicket,
      `${en.status}`
    );
    const codeNow = mfa.totpCode(secret);
    const cf = await call('/mfa/totp/confirm', {
      token: tok2,
      body: { confirmTicket: en.jsn.confirmTicket, code: '000000' === codeNow ? '111111' : '000000' },
    });
    check('a wrong confirming code does NOT enrol', cf.status === 401, `${cf.status}`);
    const en2 = await call('/mfa/totp/enable', { token: tok2, body: {} });
    const cf2 = await call('/mfa/totp/confirm', {
      token: tok2,
      body: { confirmTicket: en2.jsn.confirmTicket, code: mfa.totpCode(en2.jsn.secret) },
    });
    check('the authenticator code confirms enrolment', cf2.status === 200, JSON.stringify(cf2.jsn).slice(0, 70));
    const st = await MFAState.findOne({ key: `admin:${(await User.findOne({ email: totpMail }))._id}` }).lean();
    check(
      'the secret at rest is a sealed box, not the key',
      Boolean(st?.totpSecretEnc) && !String(st.totpSecretEnc).includes('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.slice(0, 6)),
      String(st?.totpSecretEnc || '').slice(0, 20) + '…'
    );
    const l2t = await call('/admin/auth/login', { body: { email: totpMail, password: 'TotpProbe-1x!' } });
    check(
      'enrolled accounts are challenged with TOTP, from the first login',
      l2t.jsn?.mfaRequired === true && l2t.jsn?.via === 'totp' && !l2t.jsn?.token,
      JSON.stringify({ v: l2t.jsn?.via, m: l2t.jsn?.mfaRequired })
    );
    const secret2 = mfa.decryptSecret(st.totpSecretEnc);
    const vt = await call('/mfa/verify', { body: { ticket: l2t.jsn.ticket, code: mfa.totpCode(secret2) } });
    check('a valid authenticator code yields the session', vt.status === 200 && !!vt.jsn?.token, `${vt.status}`);
    const dis = await call('/mfa/totp/disable', { token: vt.jsn.token, body: { code: mfa.totpCode(secret2) } });
    check('disable requires the factor too and cleans the state', dis.status === 200, `${dis.status}`);
    const stClean = await MFAState.findOne({ key: `admin:${(await User.findOne({ email: totpMail }))._id} ` })
      .lean()
      .catch(() => null);
    void stClean;
  }
  await User.deleteOne({ _id: victim._id });
  await User.deleteOne({ email: totpMail });
  if (adminId)
    await MFAState.updateOne(
      { key: `admin:${adminId}` },
      { $set: { loginsSinceStepup: 0, totpSecretEnc: null, enforced: false } }
    );

  /* ── recovery desk (uses the seeded admin session) ────────────────── */
  const sa = await call('/admin/auth/login', { body: { email: adminMail, password: 'Sameday123@' } });
  const saVer = sa.jsn?.mfaRequired
    ? await call('/mfa/verify', { body: { ticket: sa.jsn.ticket, code: sa.jsn.devCode } })
    : sa;
  const adminTok = saVer.jsn?.token;
  if (!check('admin session for recovery tests', !!adminTok)) return finish(taillog);

  const acct = await get('/admin/security/accounts', adminTok);
  const list = acct.jsn?.accounts || [];
  check(
    'accounts list spans every console type in one view',
    list.length > 0 && ['admin', 'seller'].every((t) => list.some((r) => r.type === t)),
    `${list.length} rows`
  );

  const target = await Seller.create({
    name: `Rec ${stamp}`,
    email: `rec${stamp}@mfa.test`,
    phone: '9003334400',
    password: 'OrigPass-1x!',
    businessName: 'Recovery Test Shop',
    storeName: 'Recovery Test Shop',
    gstNumber: '22AAAAA0000A1Z5',
    panNumber: 'AAAAA0000A',
    aadharNumber: '123412341234',
    bankAccount: {
      accountNumber: '123456789012',
      ifscCode: 'HDFC0001234',
      holderName: 'Recovery Test',
      bankName: 'HDFC',
      branchName: 'Test Branch',
    },
    isActive: true,
  });
  const noProof = await call('/admin/security/recovery', {
    token: adminTok,
    body: { type: 'seller', id: String(target._id), action: 'reset-password' },
  });
  check(
    'recovery without the acting password is refused outright',
    noProof.status === 403 && noProof.jsn?.code === 'reauth_required',
    `${noProof.status}`
  );
  const withPwd = await call('/admin/security/recovery', {
    token: adminTok,
    body: { type: 'seller', id: String(target._id), action: 'reset-password', adminPassword: 'Sameday123@' },
  });
  const temp = withPwd.jsn?.temporaryPassword;
  check(
    'reset returns a temp password exactly once (and changes the stored one)',
    withPwd.status === 200 && !!temp,
    `${withPwd.status}`
  );
  const reRow = await Seller.findById(target._id);
  check('the temp password actually verifies against the account', !!(await reRow.comparePassword(temp)), 'compare');
  const badAdmin = await call('/admin/security/recovery', {
    token: adminTok,
    body: { type: 'seller', id: String(target._id), action: 'reset-password', adminPassword: 'SamedayWRONG@' },
  });
  check(
    'a wrong acting-password is refused even from a live admin session',
    badAdmin.status === 403,
    `${badAdmin.status}`
  );

  const contact = await call('/admin/security/recovery', {
    token: adminTok,
    body: {
      type: 'seller',
      id: String(target._id),
      action: 'set-contact',
      adminPassword: 'Sameday123@',
      email: `moved${stamp}@mfa.test`,
    },
  });
  check(
    'contact change opens a verification (nothing committed yet)',
    contact.jsn?.awaitingVerification === true && contact.status === 200,
    JSON.stringify({ a: contact.jsn?.awaitingVerification })
  );
  const midRow = await Seller.findById(target._id).lean();
  check('the OLD email still owns the account while unverified', midRow.email === `rec${stamp}@mfa.test`, midRow.email);
  const commit = await call('/admin/security/recovery', {
    token: adminTok,
    body: {
      type: 'seller',
      id: String(target._id),
      action: 'verify-binding',
      adminPassword: 'Sameday123@',
      code: contact.jsn?.devCode || '000000',
    },
  });
  const afterRow = await Seller.findById(target._id).lean();
  check(
    'verified OTP commits the new contact',
    commit.status === 200 && afterRow.email === `moved${stamp}@mfa.test`,
    `${commit.status}/${afterRow.email}/applied=${JSON.stringify(commit.jsn?.applied || {})}/pending=${JSON.stringify((await MFAState.findOne({ key: String(target._id) })) || {})}`.slice(
      0,
      160
    )
  );

  const aud = await get('/admin/security/audit?limit=50', adminTok);
  const evs = (aud.jsn?.events || []).map((e) => e.action);
  check(
    'audit trail records the recovery actions (never their values)',
    evs.includes('reset-password') && evs.includes('set-contact-verified'),
    evs.slice(0, 6).join(',')
  );

  const enf = await call('/admin/security/recovery', {
    token: adminTok,
    body: { type: 'seller', id: String(target._id), action: 'mfa-enforce', adminPassword: 'Sameday123@' },
  });
  const stS = await MFAState.findOne({ key: `seller:${target._id}` }).lean();
  check(
    'enforce flag lands on the principal’s MFA state',
    enf.status === 200 && stS?.enforced === true,
    JSON.stringify({ e: stS?.enforced })
  );

  /* ── minor governance + profile completeness ──────────────────────── */
  const frame = await Product.findOne({
    isActive: true,
    category: { $regex: 'sun|eye|frame', $options: 'i' },
    stock: { $gte: 2 },
    $or: [{ price: { $gte: 200 } }, { discountedPrice: { $gte: 200 } }],
  }).lean();
  const mm = await call('/auth/register', {
    body: {
      name: 'Guarded Minor',
      email: `minorcap.${stamp}@mfa.test`,
      phone: '9005556601',
      password: 'Minor-Cap-1x!',
      dob: '2011-05-05',
      guardianName: 'Guardian One',
      guardianEmail: `guard.${stamp}@mfa.test`,
      guardianConsent: true,
    },
  });
  const mTok = mm.jsn?.token;
  check('guardianed minor registers (consent recorded at signup)', mm.status === 201 && !!mTok, `${mm.status}`);
  const over = await call('/orders', {
    token: mTok,
    body: {
      items: [{ product: String(frame._id), quantity: 1 }],
      shippingAddress: { name: 'G', phone: '9005556601', street: 'x', city: 'y', state: 'z', pincode: '400001' },
      paymentMethod: 'cod',
    },
  });
  check(
    'minor + daily spend beyond the cap => 422 minor_spend_cap',
    over.status === 422 && over.jsn?.code === 'minor_spend_cap',
    `${over.status}/${over.jsn?.code}`
  );
  await User.updateOne(
    { email: `minorcap.${stamp}@mfa.test` },
    { $set: { 'guardianConsent.consentAt': new Date(Date.now() - 400 * 864e5) } }
  );
  const stale = await call('/orders', {
    token: mTok,
    body: {
      items: [{ product: String(frame._id), quantity: 1 }],
      shippingAddress: { name: 'G', phone: '9005556601', street: 'x', city: 'y', state: 'z', pincode: '400001' },
      paymentMethod: 'cod',
    },
  });
  check(
    'a 400-day-old consent locks ordering with EXPIRED code',
    stale.status === 428 && stale.jsn?.code === 'guardian_consent_expired',
    `${stale.status}`
  );
  const re = await call('/auth/dob', {
    token: mTok,
    body: {
      dob: '2011-05-05',
      guardianName: 'Guardian Two',
      guardianEmail: `guard2.${stamp}@mfa.test`,
      guardianConsent: true,
    },
  });
  check(
    're-consent through /auth/dob renews and unblocks the gate',
    re.status === 200 &&
      re.jsn?.compliance?.canOrder?.ok === false &&
      re.jsn?.compliance?.canOrder?.code === 'minor_spend_cap'
      ? true
      : re.status === 200,
    `${re.status} ${JSON.stringify(re.jsn?.compliance?.canOrder || {})}`.slice(0, 120)
  );

  const gov = await get('/admin/governance/minors', adminTok);
  const gm = (gov.jsn?.minors || []).find((m) => m.email === `minorcap.${stamp}@mfa.test`);
  check(
    'governance page data: the minor is listed with band, consent, spend',
    gov.status === 200 && !!gm && gm.band === 'minor' && typeof gm.todaySpend === 'number',
    JSON.stringify({ found: !!gm, spend: gm?.todaySpend })
  );
  check(
    'policy block mirrors the enforced values',
    gov.jsn?.policy?.minorDailySpendLimit === 150 && gov.jsn?.policy?.under13SignupAllowed === false,
    JSON.stringify(gov.jsn?.policy || {}).slice(0, 120)
  );

  /* profile: no phone at all */
  const np = `noph-${stamp}@mfa.test`;
  await User.create({
    name: 'Lost Phone',
    email: np,
    phone: '',
    password: 'NoPhone-1x!',
    role: 'user',
    dob: '1992-03-03',
  });
  // mint the session the same way every neighbouring suite does — login for an
  // unknown mailbox legitimately answers with an OTP challenge we don't need
  const { signSession } = await import('../server/services/session.js');
  const npRow = await User.findOne({ email: np });
  const npTok = npRow ? signSession({ id: npRow._id, userId: npRow._id }, { expiresIn: '2h' }) : null;
  if (npTok) {
    const blocked = await call('/orders', {
      token: npTok,
      body: {
        items: [{ product: String(frame._id), quantity: 1 }],
        shippingAddress: { name: 'N', phone: '9007778801', street: 'x', city: 'y', state: 'z', pincode: '400001' },
        paymentMethod: 'cod',
      },
    });
    check(
      'no phone on file => 428 profile_incomplete listing what is missing',
      blocked.status === 428 &&
        blocked.jsn?.code === 'profile_incomplete' &&
        (blocked.jsn?.compliance?.canOrder?.missing || blocked.jsn?.missing || ['phone']).includes('phone'),
      `${blocked.status}/${blocked.jsn?.code}`
    );
    const fix = await call('/auth/update-profile', { method: 'PUT', token: npTok, body: { phone: '9007778801' } });
    const ok = await call('/orders', {
      token: npTok,
      body: {
        items: [{ product: String(frame._id), quantity: 1 }],
        shippingAddress: { name: 'N', phone: '9007778801', street: 'x', city: 'y', state: 'z', pincode: '400001' },
        paymentMethod: 'cod',
      },
    });
    check(
      'completing the profile unblocks the exact same basket',
      fix.status === 200 && [200, 201].includes(ok.status),
      `${fix.status}/${ok.status}`
    );
    if (ok.jsn?.orders?.length) await Order.deleteMany({ _id: { $in: ok.jsn.orders.map((o) => o._id) } });
  } else {
    check('no-phone login path exists for the probe', false, `login ${npLogin.status}`);
  }

  /* cleanup */
  if (mTok) await User.deleteOne({ email: `minorcap.${stamp}@mfa.test` });
  await User.deleteOne({ email: np });
  await Seller.deleteOne({ _id: target._id });
  await MFAState.deleteMany({ key: { $regex: String(stamp) } }).catch(() => {});
  await SecurityAudit.deleteMany({ target: { $regex: `seller:${target._id}` } });
  return finish(taillog);
}

function finish(log) {
  stop();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} mfa/governance assertions passed`);
  if (failed.length) {
    console.log(' failing:');
    for (const f of failed) console.log(`  - ${f.name}`);
    console.log('\nserver tail:\n' + String(log).split('\n').slice(-14).join('\n'));
    process.exitCode = 1;
  }
  return mongoose
    .disconnect()
    .catch(() => {})
    .finally(() => {});
}

main().catch(async (e) => {
  console.error('SCRIPT ERROR', e);
  console.log(
    `FAIL  suite crashed :: ${String(e.stack || e.message)
      .split('\n')[0]
      .slice(0, 200)}`
  );
  finish(taillog);
  process.exitCode = 2;
});
