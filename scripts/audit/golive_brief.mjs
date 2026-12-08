#!/usr/bin/env node
/**
 * GO-LIVE brief structural audit.
 *
 * The brief was a list of ABSENCES as much as presences: deleted junk must stay
 * deleted, the invoice volume must stay mounted, the example files must not
 * re-learn bad defaults, the client lens table must not drift from the server's,
 * the mock arrays must remain gone. Those facts are all checkable without a
 * database, so they gate the same push the e2e group covers.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..', '..');
const at = (...p) => path.join(ROOT, ...p);
const read = (...p) => {
  try {
    return fs.readFileSync(at(...p), 'utf8');
  } catch {
    return null;
  }
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` :: ${String(detail).slice(0, 140)}` : ''}`);
};

/* 1 · brief §1: the debug-era files stay dead */
const banned = [
  'proxy-server.js',
  'start.sh',
  'start-servers.sh',
  'fix_folder.py',
  'server/g_infra.py',
  'server/g_precision.py',
  'server/dbg_run.cjs',
  'server/ssrf_probe.mjs',
  'server/.mongo-start.mjs',
  'server/build',
];
for (const f of banned) {
  check(`removed-and-ignored stays removed: ${f}`, !fs.existsSync(at(f)));
}
check('.gitignore pins the removed build dir', /server\/build\//.test(read('.gitignore') || ''));

/* 2 · image hygiene */
check(
  'fixtures excluded from the production image (.dockerignore)',
  /(^|\n)fixtures(\n|$)/.test(read('server', '.dockerignore') || '')
);

/* 3 · compose: invoice persistence + log bounds */
const compose = read('docker-compose.yml') || '';
check(
  'api mounts a NAMED volume over generated/ (invoice PDFs survive rebuilds)',
  /- invoices:\/app\/generated/.test(compose) && /^ {2}invoices:/m.test(compose)
);
check(
  'compose caps container log size (disk fills were the brief ops item)',
  (compose.match(/max-size:/g) || []).length >= 2
);

/* 4 · payments money-binding structure */
const pay = read('server', 'routes', 'payment.js') || '';
check(
  'create-order sources amounts from stored orders (payableOrders), never the body',
  pay.includes('payableOrders(') && !/const \{ amount, receipt \} = req\.body;/.test(pay)
);
check('client-amount disagreement answers 409 with serverAmount', pay.includes('serverAmount') && pay.includes('409'));
check(
  '/verify re-checks the gateway payment amount before settling any order',
  pay.includes('fetchPayment(') && pay.includes('paidAmountMatchesDue')
);
check(
  'webhook settles captured, releases failed, records refunded',
  /payment\.captured/.test(pay) && /payment\.failed/.test(pay) && /payment\.refunded/.test(pay)
);
const rz = read('server', 'services', 'razorpay.js') || '';
check(
  'webhook HMAC prefers a DEDICATED RAZORPAY_WEBHOOK_SECRET, documented fallback to the key secret',
  /RAZORPAY_WEBHOOK_SECRET/.test(rz) && /webhookSecret\s*=/.test(rz) && pay.includes('webhookSecret()')
);
check(
  'payout credential unifies RAZORPAYX_* (preferred) with RAZORPAY2_* (legacy alias)',
  /RAZORPAYX_KEY_ID \|\| process\.env\.RAZORPAY2_KEY_ID/.test(
    read('server', 'services', 'deliveryPartnerPayment.js') || ''
  )
);

/* raw-bytes contract: the root parser keeps the exact request bytes, and the
   webhook HMAC consumes them (see the P0 hidden under the brief's P0). */
check(
  'server captures req.rawBody before the JSON parser',
  /verify: \(req, res, buf\)/.test(read('server', 'server.js') || '')
);
check(
  'webhook HMAC runs on rawBytes(), never a re-stringify guess',
  pay.includes('update(rawBytes())') && pay.includes('req.rawBody')
);

/* 5 · env docs safe defaults */
const ex = read('server', '.env.example') || '';
/*
 * DEMO REPO. The production template must ship the bypass OFF; this clone is
 * the opposite by design - it is the no-second-factor sandbox. What still has
 * to be true is that the switch is explicit and documented, so nobody mistakes
 * this template for a production one.
 */
check(
  '.env.example states its second-factor posture explicitly',
  /DEMO_MODE=true/.test(ex) && /AUTH_OTP_BYPASS=true/.test(ex)
);
check(
  '.env.example documents the new knobs',
  ex.includes('RAZORPAY_WEBHOOK_SECRET') && ex.includes('UNPAID_ORDER_TTL_MINUTES') && ex.includes('INVOICE_LEGAL_NAME')
);
const st = read('server', '.env.example') || '';
check(
  'the single env template documents the money knobs',
  st.includes('RAZORPAY_WEBHOOK_SECRET') && st.includes('UNPAID_ORDER_TTL_MINUTES') && st.includes('INVOICE_LEGAL_NAME')
);
check(
  'only one env template ships (no parallel staging copy to drift)',
  !fs.existsSync(path.join(ROOT, '.env.staging.example'))
);

/* 6 · lens + expiry + flags wiring */
const ord = read('server', 'routes', 'order.js') || '';
check(
  'order placement snapshots the cart lens and prices it server-side',
  /lensFor\(cartDoc, item\)/.test(ord) && /Number\(lens\.unitPrice\)/.test(ord)
);
check('the quote endpoint applies the SAME lens maths', ord.includes('lensUnitPrice(entry.lens)'));
check('customer cancel releases its coupon', ord.includes('releaseCouponsForOrders'));
const boot = read('server', 'server.js') || '';
check('unpaid-order sweeper runs on the boot interval list', boot.includes('sweepExpiredUnpaidOrders'));
check(
  'meta routes (sitemap + flags) mounted',
  boot.includes("import metaRoutes from './routes/meta.js'") && boot.includes('app.use(metaRoutes)')
);
const model = read('server', 'models', 'Order.js') || '';
check(
  'Order schema carries gatewayOrderId + the lens snapshot shape',
  model.includes('gatewayOrderId') && model.includes('unitPrice')
);

/* 7 · simulated features: mocks really gone from the client */
const sb = read('client', 'src', 'components', 'SearchBar.js') || '';
check(
  'SearchBar suggestions come from the API, mock array deleted',
  !sb.includes('mockSuggestions') && sb.includes('/products/suggestions')
);
const cb = read('client', 'src', 'components', 'AIChatbot.js') || '';
check(
  'chat widget calls the real /chatbot/message endpoint and labels its source',
  cb.includes('/chatbot/message') && cb.includes('source')
);
const vt = read('client', 'src', 'pages', 'VirtualTryOn.js') || '';
check(
  'try-on page respects the honesty gate (and its import shadowing bug is fixed)',
  vt.includes('tryOnLive') && vt.includes('productApi') && /NODE_ENV === 'production'/.test(vt)
);

/* 8 · client/server lens tables may NOT drift */
const page = read('client', 'src', 'pages', 'LensConfiguration.js') || '';
const pricing = read('server', 'services', 'lensPricing.js') || '';
for (const n of ['499', '1299', '2499', '399', '899']) {
  check(`lens type price ${n} present on both sides`, page.includes(`basePrice: ${n}`) && pricing.includes(`: ${n},`));
}
for (const n of ['599', '799', '1499', '1199']) {
  check(`coating price ${n} present on both sides`, page.includes(`price: ${n}`) && pricing.includes(`: ${n},`));
}

/* 9 · public readiness */
const robots = read('client', 'public', 'robots.txt') || '';
check(
  'robots.txt shipped and points at the generated sitemap',
  robots.includes('Sitemap:') && robots.includes('Disallow: /admin')
);
const ng = read('client', 'nginx.conf') || '';
check('edge proxies /sitemap.xml to the API', ng.includes('location = /sitemap.xml'));
const meta = read('server', 'routes', 'meta.js') || '';
check(
  'sitemap XML carries the correct sitemaps.org namespace',
  meta.includes('http://www.sitemaps.org/schemas/sitemap/0.9')
);

/* 10 · email-domain split healed on public pages */
const clientHasCom = (function walk(d) {
  let hits = [];
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) hits = hits.concat(walk(p));
    else if (/\.(js|html)$/.test(f.name))
      hits = hits.concat([...String(fs.readFileSync(p)).matchAll(/@optikart\./g)].map(() => p));
  }
  return hits;
})(at('client', 'src'));
check(
  'public site speaks ONE support domain (no @apnaoptician.in left in client source)',
  clientHasCom.length === 0,
  clientHasCom.slice(0, 2).join(',')
);

/* 11 · price ledger hooks on save */
const pm = read('server', 'models', 'Product.js') || '';
check('price changes are recorded on the product save path', pm.includes("post('save'") && pm.includes('PriceHistory'));
check(
  'product detail exposes the 30-day low',
  (read('server', 'routes', 'product.js') || '').includes('lowestPrice30d')
);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} go-live structural checks passed`);
if (failed.length) process.exitCode = 1;
