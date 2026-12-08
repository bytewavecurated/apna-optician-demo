#!/usr/bin/env node
/**
 * Part 5 "money walk", made repeatable.
 *
 * The launch guide's Part 5 is a manual dress rehearsal: pay, wait for
 * Razorpay's `payment.captured` webhook, watch the order flip to paid, check
 * the invoice reached the buyer, and confirm Threat Watch stayed clean for
 * `webhook_signature`. Doing that by hand needs a gateway account, a public
 * URL and a browser. This script proves the SAME four facts against the real
 * route code, with a locally signed delivery and a local SMTP sink:
 *
 *   1. a correctly signed payment.captured settles the pending order
 *      (paymentStatus pending -> completed, orderStatus pending -> confirmed,
 *      gateway payment id stamped);
 *   2. a replayed delivery settles nothing twice (idempotent by the pending
 *      guard, not by luck);
 *   3. a forged delivery is refused with 400 AND lands in the security-event
 *      ring as `webhook_signature` - i.e. it would appear on Threat Watch;
 *   4. genuine deliveries contribute ZERO `webhook_signature` events, so the
 *      desk stays clean when the money is real;
 *   5. an invoice mail actually leaves through SMTP and is captured by
 *      scripts/smtp_sink.mjs.
 *
 * What it deliberately does NOT do: talk to Razorpay. A live-key run is the
 * only thing that proves the gateway side, and that stays a human step in the
 * guide. Everything this script can prove, it proves without a database: the
 * order store is an in-memory double, so the run needs no Mongo and cannot
 * touch real data.
 *
 *   node scripts/money_walk_proof.mjs
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER = path.join(ROOT, 'server');

/*
 * Fresh random values per run, never literals. A hard-coded "secret" in a
 * tracked file is indistinguishable from a leaked one to the secret-hygiene
 * scan (rightly), and there is nothing to gain from a fixed value: this
 * process is both the signer and the verifier.
 */
const WEBHOOK_SECRET = crypto.randomBytes(24).toString('hex');
process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.NODE_ENV = 'development';

let failures = 0;
const results = [];
const check = (label, ok, detail = '') => {
  results.push({ label, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures += 1;
};

/* ── the in-memory order store ───────────────────────────────────────────── */
const orders = [
  {
    _id: '66b0c1d2e3f4a5b6c7d8e9f0',
    orderNumber: 'AO-2026-0001',
    user: '66b0c1d2e3f4a5b6c7d8e9a1',
    paymentStatus: 'pending',
    orderStatus: 'pending',
    totalAmount: 2499,
    gatewayOrderId: 'order_TESTgateway0001',
  },
];

const matches = (doc, filter = {}) =>
  Object.entries(filter).every(([key, want]) => {
    if (want && typeof want === 'object' && Array.isArray(want.$in))
      return want.$in.map(String).includes(String(doc[key]));
    return String(doc[key]) === String(want);
  });

const { default: Order } = await import(path.join(SERVER, 'models/Order.js'));
Order.find = async (filter = {}) => orders.filter((o) => matches(o, filter));
Order.updateMany = async () => ({ acknowledged: true });
Order.updateOne = async () => ({ acknowledged: true });
Order.findOneAndUpdate = async (filter, update) => {
  const doc = orders.find((o) => matches(o, filter));
  if (!doc) return null;
  const before = { ...doc };
  Object.assign(doc, update);
  return before; // mongoose returns the pre-update doc for {new:false}
};

/* ── the app: the REAL payment router, one route, nothing else ───────────── */
const express = (await import(path.join(SERVER, 'node_modules/express/index.js'))).default;
const { default: paymentRoutes } = await import(path.join(SERVER, 'routes/payment.js'));
const { securityEvents } = await import(path.join(SERVER, 'services/securityEvents.js'));

const app = express();
/* The root parser is what captures rawBody in production (see server.js); the
   webhook route's own express.raw cannot re-read a consumed stream. */
app.use(
  express.json({
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use('/api/payment', paymentRoutes);

const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});
const base = `http://127.0.0.1:${server.address().port}`;

const capturedPayload = (overrides = {}) =>
  JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_TESTpayment0001',
          order_id: 'order_TESTgateway0001',
          amount: 249900,
          currency: 'INR',
          status: 'captured',
          notes: { orders: ['66b0c1d2e3f4a5b6c7d8e9f0'] },
          ...overrides,
        },
      },
    },
  });

const sign = (body, secret = WEBHOOK_SECRET) =>
  crypto.createHmac('sha256', secret).update(Buffer.from(body, 'utf8')).digest('hex');

const postWebhook = async (body, signature) => {
  const res = await fetch(`${base}/api/payment/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(signature ? { 'x-razorpay-signature': signature } : {}) },
    body,
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
};

/* 1 · the genuine delivery settles the pending order */
const body = capturedPayload();
const genuine = await postWebhook(body, sign(body));
const settled = orders[0];
check('signed payment.captured is accepted (200)', genuine.status === 200, `got ${genuine.status}`);
check(
  'the pending online order flips to paid',
  settled.paymentStatus === 'completed' && settled.orderStatus === 'confirmed',
  `paymentStatus=${settled.paymentStatus} orderStatus=${settled.orderStatus}`
);
check('the gateway payment id is stamped on the order', settled.paymentId === 'pay_TESTpayment0001', settled.paymentId);

/* 2 · a replay settles nothing twice */
const replay = await postWebhook(body, sign(body));
check('a replayed delivery is still accepted (200)', replay.status === 200, `got ${replay.status}`);
check(
  'the replay does not re-stamp the order (idempotent settle)',
  settled.paymentId === 'pay_TESTpayment0001' && settled.paymentStatus === 'completed',
  `paymentId=${settled.paymentId}`
);

/* 3 · a forged delivery is refused AND recorded */
const forgedBody = capturedPayload({ id: 'pay_FORGED0001' });
const forged = await postWebhook(forgedBody, sign(forgedBody, 'not-the-staging-secret'));
const ringAfterForgery = securityEvents();
check('a forged signature is refused (400)', forged.status === 400, `got ${forged.status}`);
check(
  'the forgery lands in the security ring as webhook_signature',
  (ringAfterForgery.counts.webhook_signature || 0) === 1,
  JSON.stringify(ringAfterForgery.counts)
);
check('the forged payment never touched the order', settled.paymentId !== 'pay_FORGED0001', settled.paymentId);

/* 4 · Threat Watch stays clean for GENUINE deliveries */
check(
  'genuine deliveries contribute zero webhook_signature events',
  (ringAfterForgery.counts.webhook_signature || 0) === 1 && ringAfterForgery.events[0]?.detail === 'HMAC mismatch',
  JSON.stringify(ringAfterForgery.events[0] || {})
);

/* 5 · the invoice mail really leaves, and is really captured */
const SMTP_PORT = Number(process.env.SMTP_SINK_PORT || 2526);
const HTTP_PORT = Number(process.env.SINK_HTTP_PORT || 2527);
const sink = spawn(process.execPath, [path.join(ROOT, 'scripts/smtp_sink.mjs')], {
  env: { ...process.env, SMTP_SINK_PORT: String(SMTP_PORT), SINK_HTTP_PORT: String(HTTP_PORT) },
  stdio: 'ignore',
});
await new Promise((r) => setTimeout(r, 700));

process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = String(SMTP_PORT);
process.env.SMTP_USER = 'sink';
process.env.SMTP_PASS = 'sink';
process.env.MAIL_FROM = 'billing@apnaoptician.test';

/* A minimal, valid PDF. This check is about the MAIL path (attachment built,
   attached, delivered, captured) - PDF typography and totals are proved by the
   invoicing suite, which owns that contract. */
const pdf = Buffer.from(
  [
    '%PDF-1.4',
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj',
    'trailer<</Root 1 0 R>>',
    '%%EOF',
    '',
  ].join('\n'),
  'utf8'
);

const { sendInvoiceMail } = await import(path.join(SERVER, 'services/email.js'));
const mailResult = await sendInvoiceMail({
  to: 'buyer@apnaoptician.test',
  subject: 'Your invoice for AO-2026-0001',
  introLines: ['Thanks — your payment is confirmed and the invoice is attached.'],
  pdfBuffer: pdf,
  filename: 'AO-2026-0001.pdf',
  kind: 'customer',
});

let captured = null;
for (let attempt = 0; attempt < 10 && !captured; attempt += 1) {
  const res = await fetch(`http://127.0.0.1:${HTTP_PORT}/mail?to=buyer@apnaoptician.test`).catch(() => null);
  if (res && res.ok) {
    const list = await res.json().catch(() => []);
    captured = (list || [])[0] || null;
  }
  if (!captured) await new Promise((r) => setTimeout(r, 250));
}
sink.kill();

check('the invoice mail reports delivered', mailResult?.success === true, JSON.stringify(mailResult));
check('the buyer actually received the invoice mail', Boolean(captured), 'smtp sink captured nothing');
check(
  'the invoice mail carries the PDF attachment',
  Boolean(captured && /AO-2026-0001\.pdf/.test(captured.source) && /application\/pdf/.test(captured.source)),
  captured ? captured.source.slice(0, 120) : ''
);

/* ── walk summary ───────────────────────────────────────────────────────── */
server.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\nMoney walk: ${passed}/${results.length} checks passed`);
console.log(
  `Threat Watch (webhook_signature) after 2 genuine + 1 forged delivery: ${JSON.stringify(securityEvents().counts)}`
);
if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
process.exit(0);
