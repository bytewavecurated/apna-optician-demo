#!/usr/bin/env node
/**
 * Demo boot: seed an empty database, then start the API.
 *
 * The production repository retired boot-time seeding on purpose - a seed that
 * wipes collections on every "looks empty" boot is how an operator loses a real
 * database to a mistyped MONGODB_URI. That reasoning still holds, so this clone
 * does NOT put the dataset back into the server. It lives here, in a script,
 * exactly where `fixtures/apply.mjs` already lives: a process that starts the
 * API still cannot delete a collection.
 *
 * What this adds is the convenience the demo needs: one command that produces a
 * working, populated shop. It refuses to touch a database that already holds
 * data (applyDemoFixtures skips rather than wipes), so running it twice is safe.
 *
 *   npm run demo                      # seed if empty, then serve
 *   SEED_ON_BOOT=false npm run demo   # just serve
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const HERE = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: process.env.ENV_FILE || path.join(HERE, '..', '.env'), quiet: true });

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI is not set. Copy server/.env.example to server/.env and fill it in.');
  process.exit(1);
}

const ownerEmail = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '')
  .trim()
  .toLowerCase();

const wantsSeed = !['false', '0', 'no', 'off'].includes(
  String(process.env.SEED_ON_BOOT ?? 'true')
    .trim()
    .toLowerCase()
);

if (wantsSeed) {
  const mongoose = (await import('mongoose')).default;
  const { default: User } = await import('../models/User.js');
  const { applyDemoFixtures } = await import('../fixtures/demoData.js');
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 30000, connectTimeoutMS: 30000 });
    const users = await User.estimatedDocumentCount();
    if (users === 0) {
      console.log('Empty database: applying the demo fixtures (products, sellers, consoles, banners)…');
      const result = await applyDemoFixtures({ acceptWipe: false });
      if (result.skipped) console.warn(`Fixtures were not applied: ${result.reason}`);
      else console.log('Demo fixtures applied.');
    } else {
      const owner = ownerEmail ? await User.findOne({ email: ownerEmail, role: 'admin' }).lean() : null;
      console.log(`Database already has ${users} accounts; leaving it alone.`);
      if (ownerEmail && !owner) {
        console.warn(
          `…but there is no administrator for ${ownerEmail}. Run "npm run demo:seed" to rebuild the demo ` +
            'dataset (it clears the collections it owns), then start again.'
        );
      }
    }
    await mongoose.disconnect();
  } catch (error) {
    // A seed failure must not stop the API: an operator with a reachable database
    // and a broken fixture file still wants the server up to see the error.
    console.error('Demo seed skipped:', error.message);
    try {
      await mongoose.disconnect();
    } catch {
      /* already gone */
    }
  }
  // The flag has been honoured; clear it so server.js does not print its
  // "SEED_ON_BOOT no longer has any effect" notice for a seed that just ran.
  delete process.env.SEED_ON_BOOT;
}

await import('../server.js');
