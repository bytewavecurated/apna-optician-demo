#!/usr/bin/env node
/**
 * Staging boot guard.
 *
 * STAGING-RUNBOOK.md Phase 2 asks the operator to empty one variable and watch
 * the container refuse. This suite runs that drill on every push instead: it
 * spawns real `node server.js` processes in PRODUCTION mode with STUB
 * (fake-value, correct-shape) environments and asserts that each blocker causes
 * a CLEAN REFUSAL - non-zero exit, a named reason in the output, and crucially
 * NO listening socket - rather than a degraded server quietly signing sessions
 * with an empty secret or locking every account out by having no mail.
 *
 * It also proves the two sides of "refuses cleanly" that a missing refusal
 * would otherwise blur:
 *   - compose PLAN TIME: the stack cannot even be configured without
 *     JWT_SECRET ([B] fail-early by the `:?` interpolation), and the staging
 *     overlay cannot plan without its .env.staging file (required: true);
 *   - the valid-and-stub config: booting with every blocker filled (but all
 *     values fake) must SUCCEED, keep PHI locked (410 on disk prescriptions),
 *     log its posture warnings, and answer /api/health. Refusing everything
 *     would be as wrong as refusing nothing.
 *
 * No real secrets exist in this file or are needed to run it.
 *
 * Requires: a reachable MongoDB at MONGODB_URI (scripts/verify.mjs provides
 * one; the SMTP/seed-refusal scenarios need the DB connect to succeed before
 * server.js reaches productionBootErrors, which runs after connection).
 *
 *   MONGODB_URI=mongodb://127.0.0.1:27017/eyewear node scripts/staging_boot_guard.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` :: ${String(detail).slice(0, 180)}` : ''}`);
  return ok;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI is required (point it at a scratch database).');
  process.exit(2);
}

/*
 * ENV_FILE points at an empty file for every scenario: server/config/loadEnv.js
 * otherwise loads server/.env, and on a staging-like box that file could carry
 * real SMTP credentials - which would silently satisfy the "missing SMTP"
 * blocker and turn the refusal drill into a false pass.
 */
const EMPTY_ENV = path.join(os.tmpdir(), `apna-guard-empty-${process.pid}.env`);
fs.writeFileSync(EMPTY_ENV, '\n');

const STRONG_SECRET = 'guard-only-deterministic-secret-0123456789abcdef-xyz'; // shape-valid, owns nothing
const STUB_SMTP = { SMTP_HOST: 'smtp.invalid.example', SMTP_PORT: '587', SMTP_USER: 'stub', SMTP_PASS: 'stub' };

/** Minimal OS-plausible env: no leakage of the harness's own secrets into a scenario. */
const baseEnv = {
  PATH: process.env.PATH,
  ENV_FILE: EMPTY_ENV,
  ...(process.platform === 'win32'
    ? { SystemRoot: process.env.SystemRoot, COMSPEC: process.env.COMSPEC, PATHEXT: process.env.PATHEXT }
    : {}),
};

let portCursor = 3241;
const liveChildren = [];
const runScenario = ({ name, env, expect, timeoutMs = 90000 }) =>
  new Promise(async (resolve) => {
    const PORT = String(portCursor++);
    const child = spawn('node', ['server.js'], {
      cwd: path.join(ROOT, 'server'),
      env: { ...baseEnv, NODE_ENV: 'production', PORT, MONGODB_URI: process.env.MONGODB_URI, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    liveChildren.push(child);
    let out = '';
    const collect = (c) => {
      out = (out + String(c)).slice(-30000);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);

    let exited = null;
    child.on('exit', (code, signal) => {
      exited = { code, signal };
    });

    if (expect === 'refuse') {
      const until = Date.now() + timeoutMs;
      while (Date.now() < until && exited === null) await sleep(400);
      resolve({ PORT, out, exited: exited || { code: null, signal: null }, served: false });
      child.kill('SIGKILL');
      return;
    }

    /* expect === 'serve': wait for /api/health to answer, fail loudly on early exit */
    const until = Date.now() + timeoutMs;
    let healthy = false;
    while (Date.now() < until && !healthy && exited === null) {
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/api/health`, { signal: AbortSignal.timeout(2500) });
        healthy = r.ok;
      } catch {
        /* not up yet */
      }
      if (!healthy) await sleep(700);
    }
    resolve({ PORT, out, exited, served: healthy });
  });

const contains = (hay, needle) => hay.includes(needle);
const notServing = (s) => !contains(s.out, 'Server running on port');

const scenarios = [];
const assert = async (label, cond, detail) => check(label, cond, detail);

/* ---- 1. No MONGODB_URI: exit before anything listens --------------------- */
scenarios.push(async () => {
  const s = await runScenario({
    name: 'no-db',
    env: { JWT_SECRET: STRONG_SECRET, ...STUB_SMTP, MONGODB_URI: '' },
    expect: 'refuse',
    timeoutMs: 30000,
  });
  await assert(
    'missing MONGODB_URI => refuses (exit ≠0, names the variable)',
    s.exited.code !== null && s.exited.code !== 0 && contains(s.out, 'MONGODB_URI not found'),
    `exit=${s.exited.code}`
  );
  await assert('missing MONGODB_URI => never opens a port', notServing(s));
});

/* ---- 2. No JWT_SECRET: the import-time refusal ---------------------------- */
scenarios.push(async () => {
  const s = await runScenario({
    name: 'no-jwt',
    env: { JWT_SECRET: '', ...STUB_SMTP, BOOTSTRAP_ADMIN_EMAIL: '' },
    expect: 'refuse',
    timeoutMs: 30000,
  });
  await assert(
    'missing JWT_SECRET => refuses, saying it will not sign sessions with an empty secret',
    s.exited.code !== null && s.exited.code !== 0 && contains(s.out, 'JWT_SECRET is not set'),
    `exit=${s.exited.code}`
  );
  await assert('missing JWT_SECRET => never opens a port', notServing(s));
});

/* ---- 3. Placeholder-shaped JWT in production: also a refusal -------------- */
scenarios.push(async () => {
  const s = await runScenario({
    name: 'weak-jwt',
    env: { JWT_SECRET: 'change-me-0123456789-0123456789-0123456789ab', ...STUB_SMTP },
    expect: 'refuse',
    timeoutMs: 30000,
  });
  await assert(
    'template-shaped JWT_SECRET in production => refuses with the fresh-value sentence',
    s.exited.code !== null && s.exited.code !== 0 && contains(s.out, 'must be a fresh value'),
    `exit=${s.exited.code}`
  );
  await assert('weak JWT => never opens a port', notServing(s));
});

/* ---- 4. No SMTP: boot reaches productionBootErrors and stops -------------- */
scenarios.push(async () => {
  const s = await runScenario({ name: 'no-smtp', env: { JWT_SECRET: STRONG_SECRET }, expect: 'refuse' });
  await assert(
    'production without mail => refuses with the OTP-lockout reason (not a warning beside a live server)',
    contains(s.out, 'Refusing to start') && contains(s.out, 'Mail delivery is required in production'),
    `exit=${s.exited.code}`
  );
  await assert('no SMTP => never opens a port', s.exited.code !== null && s.exited.code !== 0 && notServing(s));
});

/* ---- 5. Seed interlock: SEED_ON_BOOT without acknowledgement -------------- */
scenarios.push(async () => {
  const s = await runScenario({
    name: 'seed-interlock',
    env: { JWT_SECRET: STRONG_SECRET, ...STUB_SMTP, SEED_ON_BOOT: 'true' },
    expect: 'refuse',
  });
  await assert(
    'SEED_ON_BOOT=true on a production-mode boot => refused with the demo-wipe explanation',
    contains(s.out, 'Refusing to start') && contains(s.out, 'SEED_ON_BOOT=true is set on a production-mode process'),
    `exit=${s.exited.code}`
  );
  await assert('forced seed => never opens a port', s.exited.code !== null && s.exited.code !== 0 && notServing(s));
});

/* ---- 6. Valid stub config: boots, serves, keeps PHI locked ---------------- */
scenarios.push(async () => {
  const s = await runScenario({
    name: 'stub-complete',
    env: {
      JWT_SECRET: STRONG_SECRET,
      ...STUB_SMTP,
      FRONTEND_URL: 'http://127.0.0.1:8080',
      TRUST_PROXY_HOPS: '0',
      ALLOW_LOCAL_STORED_UPLOADS: 'false',
    },
    expect: 'serve',
    timeoutMs: 120000,
  });
  await assert('fully-stubbed production config BOOTS (blockers filled => serves)', s.served, `exit=${s.exited?.code}`);
  if (s.served) {
    const phi = await fetch(`http://127.0.0.1:${s.PORT}/uploads/prescriptions/whatever.jpg`, {
      signal: AbortSignal.timeout(8000),
    });
    const phiBody = await phi.json().catch(() => ({}));
    check(
      'PHI on local disk without Cloudinary => hard 410 refusal, never a silent serve',
      phi.status === 410 && phiBody.success === false,
      `status ${phi.status}`
    );
    check(
      'the refusal is explained in the body (operator can act on it)',
      contains(String(phiBody.message), 'CLOUDINARY_URL')
    );
    check('boot logged phi_storage_warning instead of hiding the gap', contains(s.out, 'phi_storage_warning'));
    check('boot logged the no-bootstrap-admin guidance', contains(s.out, 'BOOTSTRAP_ADMIN_EMAIL'));
    check('session policy announced at boot', contains(s.out, 'session'));
  }
});

/* ---- 7. Compose plan-time interlocks (skipped if docker is absent) -------- */
const dockerAvailable = await new Promise((res) => {
  const d = spawn('docker', ['compose', 'version'], { stdio: 'ignore' });
  d.on('error', () => res(false));
  d.on('exit', (c) => res(c === 0));
});

if (!dockerAvailable) {
  console.log('SKIP  compose plan-time checks (docker not available on this host)');
} else {
  const compose = (args, env) =>
    new Promise((res) => {
      const c = spawn('docker', ['compose', ...args], {
        cwd: ROOT,
        env: env || process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let o = '';
      c.stdout.on('data', (d) => (o += d));
      c.stderr.on('data', (d) => (o += d));
      c.on('exit', (code) => res({ code, o }));
    });
  const NO_JWT_ENV = path.join(os.tmpdir(), `apna-guard-nojwt-${process.pid}.env`);
  fs.writeFileSync(NO_JWT_ENV, 'CLIENT_PORT=8080\n');
  /*
   * The guard writes its OWN staging env file. It used to copy
   * `.env.staging.example`, which meant the check could only run when a second
   * hand-maintained template shipped in the repo - and that template drifted
   * from server/.env.example. The contract being proved is compose's refusal
   * behaviour, not the template's contents, so the values live here.
   */
  const STAGING_ENV = path.join(os.tmpdir(), `apna-guard-staging-${process.pid}.env`);
  fs.writeFileSync(
    STAGING_ENV,
    [
      'CLIENT_PORT=8080',
      'NODE_ENV=production',
      'PUBLIC_DOMAIN=staging.example.test',
      'FRONTEND_URL=https://staging.example.test',
      'JWT_SECRET=guard-only-secret-at-least-32-characters-long',
      'STORAGE_BACKEND=cloudinary',
      'ALLOW_LOCAL_STORED_UPLOADS=false',
      '',
    ].join('\n')
  );
  const stagingCopy = path.join(ROOT, '.env.staging');
  const stagingCopyCreated = !fs.existsSync(stagingCopy);
  /*
   * The harness itself runs with JWT_SECRET set (every suite server needs one),
   * and compose interpolation gives the OS environment HIGHER priority than
   * `--env-file`. Without scrubbing it here, the no-JWT scenario (c) passes on
   * an inherited secret and the assertion proves nothing - on CI this was the
   * single failure. DOCKER_* stays so the CLI can still reach the daemon.
   */
  const composeEnv = { ...process.env };
  delete composeEnv.JWT_SECRET;
  try {
    /* (a) plan WITH the required env file present must succeed */
    if (stagingCopyCreated) fs.copyFileSync(STAGING_ENV, stagingCopy);
    const okPlan = await compose(
      [
        '--env-file',
        STAGING_ENV,
        '-f',
        'docker-compose.yml',
        '-f',
        'docker-compose.override.staging.yml',
        'config',
        '-q',
      ],
      composeEnv
    );
    check(
      'staging compose plans cleanly with .env.staging present (files lint: valid YAML, keys, ports)',
      okPlan.code === 0,
      (okPlan.o || '').slice(0, 200)
    );
    /* (b) the overlay requires .env.staging; removing it must break the plan */
    if (stagingCopyCreated) fs.rmSync(stagingCopy);
    const badPlan = await compose(
      [
        '--env-file',
        STAGING_ENV,
        '-f',
        'docker-compose.yml',
        '-f',
        'docker-compose.override.staging.yml',
        'config',
        '-q',
      ],
      composeEnv
    );
    check(
      'staging compose REFUSES to plan without .env.staging (required: true, not silent defaults)',
      badPlan.code !== 0 && /env/i.test(badPlan.o),
      `code=${badPlan.code} ${String(badPlan.o).slice(0, 140)}`
    );
    /* (c) JWT_SECRET has no default: `${var:?}` => plan fails with the named reason */
    if (stagingCopyCreated) fs.copyFileSync(STAGING_ENV, stagingCopy);
    const noJwt = await compose(
      [
        '--env-file',
        NO_JWT_ENV,
        '-f',
        'docker-compose.yml',
        '-f',
        'docker-compose.override.staging.yml',
        'config',
        '-q',
      ],
      composeEnv
    );
    check(
      'compose REFUSES to plan without JWT_SECRET - fail-early is encoded in the stack file too',
      noJwt.code !== 0 && contains(noJwt.o, 'JWT_SECRET'),
      `code=${noJwt.code} ${String(noJwt.o).slice(0, 140)}`
    );
    if (stagingCopyCreated) fs.rmSync(stagingCopy);
  } finally {
    fs.rmSync(NO_JWT_ENV, { force: true });
    if (fs.existsSync(stagingCopy) && stagingCopyCreated) fs.rmSync(stagingCopy);
  }
}

/* ---- run + finish ------------------------------------------------------------ */
for (const run of scenarios) await run();

/* any scenario still listening (the serve case) is stopped here, not orphaned */
for (const c of liveChildren) {
  if (c.exitCode === null) c.kill('SIGTERM');
}
await sleep(1200);
for (const c of liveChildren) {
  if (c.exitCode === null) c.kill('SIGKILL');
}
fs.rmSync(EMPTY_ENV, { force: true });

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} staging-boot assertions passed`);
if (failed.length) {
  console.log(' failing:');
  for (const f of failed) console.log(`  - ${f.name}`);
  process.exitCode = 1;
} else {
  console.log(
    'production-mode boot refuses cleanly on every blocker; the complete stub config serves, with PHI still locked.'
  );
}
process.exit();
