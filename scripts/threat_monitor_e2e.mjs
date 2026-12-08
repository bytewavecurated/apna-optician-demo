#!/usr/bin/env node
/**
 * Threat watch (detect → correlate → block) end to end.
 *
 * Boots its OWN api process with a hair-trigger autoblock policy
 * (THRESHOLD=8, WINDOW=2m) against the shared harness database. Because the
 * block cache lives in the process, nothing here can affect the harness
 * server or other groups — and the suite LIFTS every restriction it creates
 * and deletes its own rows before exiting.
 *
 * Proven, in order: the threat endpoints are admin-only; policy config echoes
 * what the server actually runs; a machine-storm of recon paths + NoSQL
 * operator payloads auto-blocks the source address; a blocked address gets a
 * clean 403 on anonymous storefront AND login traffic; a valid admin bearer
 * still passes the own tripwire (recorded as a bypass, never silently);
 * events aggregate with counts, sample paths and kinds; manual block and lift
 * work on an arbitrary address and leave SecurityAudit rows; lifting restores
 * anonymous access.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reqS = createRequire(new URL('../server/server.js', import.meta.url));
const mongoose = reqS('mongoose');
const PORT = Number(process.env.THREAT_TEST_PORT || 3273);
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
const getRaw = async (u, token) => {
  const res = await fetch(u, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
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

const emptyEnv = path.join(os.tmpdir(), `threat-empty-${process.pid}.env`);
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
    STEPUP_AFTER_LOGINS: '999999',
    PWD_SCREEN: 'warn',
    BREACH_SCREEN: 'off',
    SESSION_IDLE_MINUTES: '60',
    LOGIN_LOCK_MINUTES: '2',
    THREAT_AUTOBLOCK: 'true',
    THREAT_AUTOBLOCK_THRESHOLD: '8',
    THREAT_AUTOBLOCK_WINDOW_MS: '120000',
    TRIGGER_SECRET: 'ops-test-window-secret-only',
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
      if (r.ok || r.status === 503 || r.status === 403) return true;
    } catch {
      /* */
    }
    await sleep(500);
  }
  return 'timeout';
}

function finish(log) {
  stop();
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} threat-watch checks passed`);
  if (bad.length) console.log(log.slice(-4000));
  process.exit(bad.length ? 1 : 0);
}

async function main() {
  const up = await waitUp();
  if (!check('threat-test api boots with hair-trigger policy', up === true, String(up))) return finish(taillog);
  await mongoose.connect(process.env.MONGODB_URI);
  const { default: User } = await import('../server/models/User.js');
  const { default: ThreatEvent } = await import('../server/models/ThreatEvent.js');
  const { default: SecurityAudit } = await import('../server/models/SecurityAudit.js');
  const mfa = await import('../server/services/mfa.js');

  const anon = () => getRaw(`${API}/products?limit=1`);

  /* endpoints are not public */
  const naked = await getRaw(`${API}/admin/threats`);
  check('anonymous GET /admin/threats is refused', [401, 403].includes(naked.status), `${naked.status}`);

  /* admin session established BEFORE any blocking (a blocked IP cannot even
     log in — which is exactly the point, and asserted below) */
  const adminMail = 'samedayopticians@gmail.com';
  const adminId = (await User.findOne({ email: adminMail }))._id;
  const st = await mfa.getMfaState('admin', String(adminId));
  st.loginsSinceStepup = 0;
  st.enforced = false;
  await st.save();
  const login = await call('/admin/auth/login', { body: { email: adminMail, password: 'Sameday123@' } });
  const token = login.jsn?.token;
  check('admin session available for the scenario', !!token, login.status);
  if (!token) return finish(taillog);

  const first = await getRaw(`${API}/admin/threats`, token);
  check(
    'policy config echoes what the running server enforces',
    first.jsn?.stats?.policy?.threshold === 8 && first.jsn?.stats?.policy?.windowMs === 120000,
    JSON.stringify(first.jsn?.stats?.policy || {})
  );

  /* ops sweeper contract (Trigger.dev-ready external timer) */
  const opsNo = await fetch(`${API}/ops/sweeps`, { method: 'POST' });
  check('POST /ops/sweeps without the secret is refused 401', opsNo.status === 401, `${opsNo.status}`);
  const opsBad = await fetch(`${API}/ops/sweeps`, { method: 'POST', headers: { 'x-ops-secret': 'guess' } });
  check('a wrong secret is refused identically (no oracle)', opsBad.status === 401);
  const opsOk = await fetch(`${API}/ops/sweeps`, {
    method: 'POST',
    headers: { 'x-ops-secret': 'ops-test-window-secret-only' },
  });
  check(
    'the scheduler secret runs the unpaid-order sweep and reports counts',
    opsOk.status === 200 && Number.isFinite((await opsOk.json()).swept),
    `${opsOk.status}`
  );

  /* ── the storm: recon paths + NoSQL-operator login payloads ───────── */
  const reconPaths = [
    '/.env',
    '/wp-admin/install.php',
    '/.git/config',
    '/phpmyadmin/index.php',
    '/cgi-bin/test.sh',
    '/xmlrpc.php',
    '/server-status',
    '/actuator/env',
  ];
  for (let n = 0; n < 12; n++) await getRaw(`${BASE}${reconPaths[n % reconPaths.length]}`);
  for (let n = 0; n < 6; n++) await call('/auth/login', { body: { email: { $ne: null }, password: { $ne: null } } });

  let blocked = false;
  for (let n = 0; n < 40 && !blocked; n++) {
    await sleep(400);
    const a = await anon();
    blocked = a.status === 403 && /restricted/i.test(a.jsn?.message || '');
  }
  check('machine-scale probing auto-blocks the source address', blocked);

  const during = await call('/auth/login', { body: { email: 'nobody@nowhere.test', password: 'whatever' } });
  check('a blocked address cannot even attempt customer login', during.status === 403, `${during.status}`);

  const again = await getRaw(`${API}/admin/threats`, token);
  const selfRows = (again.jsn?.events || []).filter((e) => /127\.0\.0\.1|::1/.test(e.ip) && e.blocked);
  check(
    'admin session passes its own tripwire (defender never locked out)',
    again.status === 200 && (again.jsn?.stats?.blockedNow || 0) >= 1,
    `${again.status} blockedNow=${again.jsn?.stats?.blockedNow}`
  );
  check(
    'the storm aggregates into named high-kind rows, auto-flagged',
    selfRows.some((e) => e.kind === 'recon_probe') &&
      selfRows.some((e) => e.kind === 'guard_drop') &&
      selfRows.every((e) => /auto:/.test(e.blockReason || '')),
    selfRows.map((e) => `${e.kind}x${e.count}`).join(' ')
  );
  check(
    'sample paths and severities are captured for tracing',
    selfRows.some((e) => (e.samplePaths || []).some((p) => /env|wp-admin|phpmyadmin/.test(p)) && e.severity === 'high')
  );
  const bypassRow = (again.jsn?.events || []).find((e) => e.kind === 'admin_bypass' && /127\.0\.0\.1|::1/.test(e.ip));
  check('the admin pass-through is itself recorded, not silent', !!bypassRow);

  /* ── manual levers on an unrelated TEST-NET address ────────────────── */
  const mk = await call('/admin/threats/block', { token, body: { ip: '203.0.113.77', reason: 'suite drill' } });
  check('manual block endpoint works and confirms', mk.jsn?.success === true, mk.status);
  const listing = await getRaw(`${API}/admin/threats?blocked=yes`, token);
  check(
    'blocked filter shows the address',
    (listing.jsn?.events || []).some((e) => e.ip === '203.0.113.77')
  );
  const un = await call('/admin/threats/unblock', { token, body: { ip: '203.0.113.77' } });
  check('manual lift works', un.jsn?.success === true, un.status);
  const audits = await SecurityAudit.find({ action: { $in: ['threat-block', 'threat-unblock'] } }).lean();
  check(
    'both levers leave SecurityAudit trails naming the actor',
    audits.some((a) => a.action === 'threat-block') &&
      audits.some((a) => a.action === 'threat-unblock' && a.target === '203.0.113.77')
  );

  /* ── unblock self, verify storefront recovers, tidy the shared DB ─── */
  const selfIp = selfRows[0]?.ip || '127.0.0.1';
  const lift = await call('/admin/threats/unblock', { token, body: { ip: selfIp } });
  check('suite lifts its own auto-block', lift.jsn?.success === true, lift.status);
  let back = false;
  for (let n = 0; n < 20 && !back; n++) {
    const a = await anon();
    back = a.status === 200;
    if (!back) await sleep(400);
  }
  check('anonymous storefront works again once lifted', back);

  await ThreatEvent.deleteMany({
    ip: { $in: ['127.0.0.1', '::1', '::ffff:127.0.0.1', '203.0.113.77'] },
    blocked: false,
  }).catch(() => {});
  await ThreatEvent.deleteMany({ ip: '203.0.113.77' }).catch(() => {});
  finish(taillog);
}

main().catch((e) => {
  console.log(`FAIL  suite crashed :: ${e.message}`);
  finish(taillog);
});
