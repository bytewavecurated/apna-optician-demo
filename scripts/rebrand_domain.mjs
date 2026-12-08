#!/usr/bin/env node
/**
 * Rebrand-domain adoption sweep — the "when I give you the real domain" tool.
 *
 *   node scripts/rebrand_domain.mjs apnaoptician.in yourdomain.com            # preview
 *   node scripts/rebrand_domain.mjs apnaoptician.in yourdomain.com --write    // apply
 *
 * Sweeps the placeholder (or whatever the current public domain token is) across
 * client copy, server services/config copy, docs - exactly the surface the
 * December rebrand touched - and reports per-file counts BEFORE changing
 * anything, so the diff is reviewable as a brand change, not a surprise.
 *
 * Explicitly NOT touched (same carve-out the rebrand documented):
 *  - server/fixtures demo identity emails: they migrated to the brand domain on
 *    purpose (owner decision Dec 2026) and DO sweep - test accounts naming the
 *    real domain stays consistent because the fixtures ARE the brand's demo
 *    face. If you want them frozen on the placeholder instead, pass --keep-fx.
 *  - compose/DB/volume names, localStorage keys: infrastructure, not display.
 *
 * After --write: run `node scripts/verify.mjs` (identity-dependent suites
 * included) and the client build. The server side additionally respects
 * PUBLIC_DOMAIN at runtime (server/config/brand.js), so outbound mail is
 * correct before this sweep even runs; the sweep is what fixes pages.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const [, , OLD, NEW, ...flags] = process.argv;
if (!OLD || !NEW || OLD === NEW) {
  console.error('usage: node scripts/rebrand_domain.mjs <current-domain> <new-domain> [--write] [--keep-fx]');
  process.exit(2);
}
if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(NEW)) {
  console.error(`"${NEW}" does not look like a domain`);
  process.exit(2);
}
const WRITE = flags.includes('--write');
const KEEP_FX = flags.includes('--keep-fx');
/*
 * Three occurrence classes, one command:
 *   apnaoptician.in   public contact + display copy -> the real domain
 *   apnaoptician.test synthetic test identities     -> <base>.test
 *   apnaoptician      folders/vault/systemd tokens  -> <base>
 * (base = first label of the new domain). Storage keys and compose/volume
 * names are OUT OF SCOPE by owner instruction and are matched by none of
 * these patterns, so the carve-out is structural, not hopeful.
 */
const OLD_BASE = OLD.split('.')[0];
const NEW_BASE = NEW.split('.')[0].toLowerCase();
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SKIP_DIRS = new Set(['node_modules', 'build', 'uploads', '.git', 'coverage', 'dist']);
const EXT = new Set(['.js', '.jsx', '.mjs', '.md', '.html', '.css']);

const walk = (dir, acc = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && !SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), acc);
    else if (e.isFile() && EXT.has(path.extname(e.name))) acc.push(path.join(dir, e.name));
  }
  return acc;
};

const roots = ['client', 'server', 'scripts'].map((d) => path.join(ROOT, d)).filter((d) => fs.existsSync(d));
const docs = ['SYSTEM.md', 'PRODUCTION-CHECKLIST.md', 'STAGING-RUNBOOK.md', 'GO-LIVE-BRIEF.md']
  .filter((f) => fs.existsSync(path.join(ROOT, f)))
  .map((f) => path.join(ROOT, f));
const files = roots.flatMap((r) => walk(r)).concat(docs);

let total = 0;
const touched = [];
for (const f of files) {
  const rel = path.relative(ROOT, f);
  if (KEEP_FX && rel.startsWith('server' + path.sep + 'fixtures')) continue;
  let s;
  try {
    s = fs.readFileSync(f, 'utf8');
  } catch {
    continue;
  }
  let c = 0;
  for (const [o, n2] of [
    [OLD, NEW],
    [`${OLD_BASE}.test`, `${NEW_BASE}.test`],
    ...(OLD_BASE !== NEW_BASE ? [[OLD_BASE, NEW_BASE]] : []),
  ]) {
    if (!o || !n2 || o === n2) continue;
    const k = s.split(o).length - 1;
    if (!k) continue;
    c += k;
    s = s.split(o).join(n2);
  }
  if (!c) continue;
  total += c;
  touched.push([rel, c]);
  if (WRITE) fs.writeFileSync(f, s);
}

console.log(
  `${WRITE ? 'REPLACED' : 'WOULD REPLACE'} ${total} occurrences of ${OLD} -> ${NEW} in ${touched.length} files`
);
for (const [rel, c] of touched) console.log(`  ${c}x ${rel}`);
if (!WRITE)
  console.log('\nre-run with --write to apply, then: node scripts/verify.mjs && (cd client && npm run build)');
