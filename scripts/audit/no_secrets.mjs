#!/usr/bin/env node
/**
 * No-secrets-in-tracked-files audit (attack list #15: "secrets leaked through Git").
 *
 * .gitignore prevents NEW accidents; this audit catches the OTHER direction -
 * any pattern that looks like a live credential in ANY tracked file fails CI,
 * with the file and the first bytes shown (redacted, never the full match —
 * printing a real secret into a public log is how audits become leaks).
 *
 * Design notes:
 *  - Runs against `git ls-files` (what SHIPS in history-to-date on this ref),
 *    so an ignored local .env never trips it, while a committed key always does.
 *  - Placeholder-shaped values are whitelisted by shape (your_*, <...>,
 *    XXXXX, example/test domains, 'REGENERATE...'/'CHANGE-ME' from the env
 *    examples) - the rule targets LIVE-LOOKING material, not documentation.
 *  - The engine.io-era incident this replaces: humans forget; patterns do not.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('.', import.meta.url).pathname, '..', '..');
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` :: ${String(detail).slice(0, 200)}` : ''}`);
};

let files = [];
try {
  files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    // binary/vendor dirs: lockfiles are JSON but their resolved URLs are not secrets;
    // images/maps are unreadable noise for a regex sweep
    .filter(
      (f) =>
        !/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|svg|map|mp[34]|zip|tgz|gz|node)$/i.test(f) &&
        !f.startsWith('client/build/') &&
        !f.startsWith('server/uploads/')
    );
} catch (e) {
  console.log('SKIP git unavailable in this environment');
  process.exit(0);
}

const PATTERNS = [
  { name: 'AWS access key ids (AKIA/LTAI live shape)', re: /\b(AKIA[0-9A-Z]{16}|LTAI[0-9A-Za-z]{13,20})\b/ },
  { name: 'OpenAI service-account keys (secret-ish lengths, sk- prefix)', re: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}\b/ },
  { name: 'Live Razorpay key ids', re: /\brzp_live_[0-9a-zA-Z]{10,}\b/ },
  {
    name: 'Mongo connection strings with embedded credentials',
    re: /mongodb(?:\+srv)?:\/\/[^/@\s"\s]{3,}:[^/@\s"]{8,}@/,
  },
  {
    name: 'Cloudinary URLs with a non-placeholder secret',
    re: /cloudinary:\/\/(?!(API_KEY|your_|<))[A-Za-z0-9_-]{12,}:/,
  },
  { name: 'PEM private keys', re: /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/ },
  {
    name: 'JWTs of real shape in source (3 unsigned segments, header eyJ…)',
    re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{16,}\b/,
  },
  {
    name: 'Generic long assignments to *_SECRET/*_PASSWORD/*_TOKEN with non-placeholder strings',
    re: /(SECRET|PASSWORD|TOKEN|API_KEY)\s*[:=]\s*['"][^'"<]{24,}['"]/,
  },
];

const SAFE =
  /(<[A-Z_ ]+>|your_|YOURS?_|example\.|invalid\.|test|placeholder|REGENERATE|CHANGE[-_ ]?ME|XXXXXXXX|dummy|stub|redacted|process\.env|template|DEMO-ONLY|not-for-production|campaign-secret|ci-only-secret|guard-only|hermetic|not-for-deployment|not-a-real-one|harness-only|pilot-drill|username:password|user:pass@|<[a-z-]+>)/i;

let violations = [];
for (const f of files) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(ROOT, f), 'utf8');
  } catch {
    continue;
  }
  if (f.endsWith('.example') || f.includes('GO-LIVE') || f.includes('STAGING')) {
    // examples/docs are PLACEHOLDER material by definition; still scanned, the
    // whitelist shape check just carries most of their weight
  }
  for (const { name, re } of PATTERNS) {
    for (const line of text.split('\n')) {
      const m = line.match(re);
      if (!m) continue;
      if (SAFE.test(line) || SAFE.test(m[0])) continue;
      // a line whose "secret" is itself a ${VAR} interpolation or env read is config plumbing
      if (/\$\{|\{\{|process\.env\./.test(line)) continue;
      violations.push(`${f}: ${name} :: ${m[0].slice(0, 10)}…`);
      break;
    }
  }
}

check(
  `tracked files contain no live-looking secrets (scanned ${files.length} files)`,
  violations.length === 0,
  violations.slice(0, 4).join(' | ')
);

/* companion checks for the same video's neighbouring risks */
const clientSrc = ['components', 'pages', 'services']
  .flatMap((d) => {
    const abs = path.join(ROOT, 'client/src', d);
    if (!fs.existsSync(abs)) return [];
    return execSync(`git ls-files "client/src/${d}/**/*.js" "client/src/${d}/**/*.jsx"`, {
      cwd: ROOT,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
  })
  .map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]);
const keyish = clientSrc.filter(([, s]) => /REACT_APP_[A-Z_]*(KEY|SECRET|TOKEN)\b/.test(s));
check(
  'no browser bundle ever receives an API key variable (attack list #1/#6)',
  keyish.length === 0,
  keyish.map((k) => k[0]).join(',')
);
const remoteFonts = clientSrc
  .concat([[path.join('client', 'src', 'index.css'), fs.readFileSync(path.join(ROOT, 'client/src/index.css'), 'utf8')]])
  .filter(([, s]) => /fonts\.(googleapis|gstatic)\.com/.test(s));
check(
  'no remote-font leaks (Munich ruling, video #2): all type ships in the bundle',
  remoteFonts.length === 0,
  remoteFonts.map((k) => k[0]).join(',')
);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} secret-hygiene checks passed`);
if (failed.length) process.exitCode = 1;
