#!/usr/bin/env node
/**
 * Banner round-trip (owner-reported 'banner error in admin panel', design v3).
 * Exercises the EXACT sequence BannerManagement performs — list, create with a
 * real PNG multipart, appear in /banners/active (storefront reads that), update
 * without replacing the image, toggle off (must vanish from active), delete —
 * against the wire, so a future multer/field/shape slip names itself in CI
 * instead of in a screenshot.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
const reqS = createRequire(new URL('../server/server.js', import.meta.url));
const mongoose = reqS('mongoose');
import Banner from '../server/models/Banner.js';

const BASE = process.argv[2] || process.env.VERIFY_BASE || 'http://localhost:3111';
const results = [];
const check = (n, ok, d = '') => {
  results.push({ n, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? ` :: ${String(d).slice(0, 140)}` : ''}`);
  return ok;
};

// honest 1x1 transparent PNG bytes (magic-correct): the sniff gate must ACCEPT these
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

const j = async (p, { token, method, body, form } = {}) => {
  const res = await fetch(BASE + '/api' + p, {
    method: method || (body || form ? 'POST' : 'GET'),
    headers: {
      ...(form ? {} : body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const t = await res.text();
  let jsn = null;
  try {
    jsn = JSON.parse(t);
  } catch {
    /**/
  }
  return { status: res.status, jsn, t };
};

async function main() {
  await mongoose.connect(process.env.MONGODB_URI);
  const login = await j('/admin/auth/login', {
    body: { email: 'samedayopticians@gmail.com', password: 'Sameday123@' },
  });
  const tok = login.jsn?.token;
  if (!check('admin console signs in', !!tok, login.t?.slice(0, 60))) return finish();

  const list0 = await j('/banners', { token: tok });
  check(
    'admin banner list answers 200 with the kit shape',
    list0.status === 200 && Array.isArray(list0.jsn?.banners) && typeof list0.jsn?.total === 'number',
    `${list0.status}`
  );

  const stamp = Date.now().toString(36);
  const fd = new FormData();
  fd.append('title', `RT ${stamp}`);
  fd.append('subtitle', 'round-trip');
  fd.append('link', '/offers');
  fd.append('discountType', 'none');
  fd.append('isActive', 'true');
  fd.append('image', new Blob([PNG], { type: 'image/png' }), 'rt.png');
  const created = await j('/banners', { token: tok, form: fd });
  const id = created.jsn?.banner?._id;
  check(
    'create (real PNG multipart) => 201 with stored image url',
    created.status === 201 && id && /uploads|cloudinary/.test(String(created.jsn?.banner?.images?.desktop?.url)),
    `${created.status}`
  );

  const active = await j('/banners/active');
  const inActive = (active.jsn?.banners || []).some((b) => b._id === id);
  check('new banner appears where the storefront carousel reads it', active.status === 200 && inActive);

  const fd2 = new FormData();
  fd2.append('title', `RT ${stamp} edited`);
  fd2.append('subtitle', 'still no file');
  fd2.append('isActive', 'true');
  const upd = await j(`/banners/${id}`, { token: tok, method: 'PUT', form: fd2 });
  check(
    'edit WITHOUT replacing the image keeps the stored one',
    upd.status === 200 && upd.jsn?.banner?.images?.desktop?.url && upd.jsn?.banner?.title?.includes('edited'),
    `${upd.status}`
  );

  const fd3 = new FormData();
  fd3.append('title', `RT ${stamp} edited`);
  fd3.append('isActive', 'false');
  const off = await j(`/banners/${id}`, { token: tok, method: 'PUT', form: fd3 });
  const active2 = await j('/banners/active');
  check(
    'toggling inactive removes it from the carousel feed',
    off.status === 200 && !(active2.jsn?.banners || []).some((b) => b._id === id)
  );

  const del = await j(`/banners/${id}`, { token: tok, method: 'DELETE' });
  check('delete removes it server-side too', del.status === 200 && (await Banner.countDocuments({ _id: id })) === 0);

  return finish();
}

function finish() {
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} banner round-trip checks passed`);
  if (bad.length) {
    bad.forEach((b) => console.log('  - ' + b.n));
    process.exitCode = 1;
  }
  return mongoose
    .disconnect()
    .catch(() => {})
    .finally(() => {});
}
main().catch(async (e) => {
  console.error(e);
  console.log(`FAIL  suite crashed :: ${String(e.message).slice(0, 160)}`);
  await finish();
  process.exitCode = 2;
});
