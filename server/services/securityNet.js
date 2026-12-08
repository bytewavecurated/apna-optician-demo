/**
 * Security net, batch 2 (Vibe-Coding risk PDF, second edition: videos 7-9,
 * attack items 20-32). Every function here is pure enough to unit-test and
 * wired into the exact route the attack needs. Items already defended were
 * verified, not re-written: upload byte-sniffing + per-route size caps (28),
 * server-only money/role decisions (22/23), storage guards + PHI private
 * delivery (21), webhooks HMAC (repeats of 10), ws/engine.io patch lines and
 * the secrets git-scan (repeats of 15), nginx flood zone (repeats of 18).
 */

/* ───────────────────────────── email aliases (attack 25) ─────────────────────────────
 * `name+filter@gmail.com` is the same mailbox as `name@gmail.com`. Without
 * normalisation, plus-tagging is an unlimited supply of "distinct" accounts -
 * trial farming in the video, coupon per-user limits here. We store the REAL
 * address (mail must arrive where the customer wrote it) and a derived
 * aliasKey used ONLY for uniqueness lookups. Gmail-family strips dots too;
 * other domains strip only the +tag (conservative: some custom domains route
 * plus-addresses differently, and a false collision would lock a real person
 * out of their own account).
 */
const DOTLESS = ['gmail.com', 'googlemail.com'];
export const normalizeEmail = (raw) => {
  const e = String(raw || '')
    .trim()
    .toLowerCase();
  const at = e.lastIndexOf('@');
  if (at <= 0) return e;
  let local = e.slice(0, at);
  const domain = e.slice(at + 1);
  const tagCut = local.indexOf('+');
  if (tagCut >= 0) local = local.slice(0, tagCut);
  if (DOTLESS.includes(domain)) local = local.replace(/\./g, '');
  return `${local}@${domain}`;
};

/* ─────────────── password policy: classics list (attack 20) ───────────────
 * The blocklist below is the printed-top-100 shape (extended with the Indian
 * ecommerce patterns seen in breach corpora: team/season/keyboard walks).
 * It blocks ONLY exact/near-exact classics; composition (length>=8 from
 * validation + mixed classes) is a WARNING unless PWD_SCREEN=enforce, so
 * existing test suites and human passwords keep working while the obvious
 * ones never. HIBP range-checking is opt-in (BREACH_SCREEN=enforce): it
 * needs outbound network, and a signup flow must never hard-fail because
 * an external API is down - fail-open BY DESIGN, with a security event
 * either way so the audit trail records what was screened.
 */
const CLASSICS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'passw0rd',
  'passwor1',
  '123456',
  '1234567',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty',
  'qwerty123',
  'qwertyuiop',
  'abc123',
  'abcd1234',
  'iloveyou',
  'welcome',
  'welcome1',
  'welcome123',
  'monkey',
  'dragon',
  'trustno1',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'superman',
  'batman',
  'starwars',
  'whatever',
  'computer',
  'internet',
  'samsung',
  'nokia',
  'orange',
  'google',
  'admin',
  'admin123',
  'administrator',
  'root',
  'test',
  'test123',
  'testing',
  'user',
  'user123',
  'guest',
  'letmein',
  'changeme',
  'changeit',
  'secret',
  'optikart',
  'optikart123',
  'flipkart',
  'amazon',
  'paytm',
  'india123',
  'indiain',
  'meraki',
  '1q2w3e4r',
  '1qaz2wsx',
  'qaz123',
  'zaq12wsx',
  'asdfghjkl',
  '987654321',
  '9876543210',
  '87654321',
  '0987654321',
  '654321',
  '321321',
  '7777777',
  '88888888',
  '111111',
  '000000',
  '00000000',
  '121212',
  '131313',
  '232323',
  '666666',
  'a1b2c3d4',
  'abcd@1234',
]);

export const weakPasswordVerdict = (pwd) => {
  const p = String(pwd || '');
  const lower = p.toLowerCase();
  if (CLASSICS.has(lower)) return { level: 'block', reason: 'This password is published in breach lists.' };
  if (/(.)\1{4,}/.test(p) && p.length <= 12)
    return { level: 'block', reason: 'Repeated-character passwords are refused.' };
  /*
   * Character classes, with brackets.
   *
   * `/a-z/` and `/A-Z/` match the literal three-character text "a-z" and "A-Z",
   * not a range - so lowercase and uppercase were NEVER counted as classes.
   * "Abcdefghij" scored 0 modes (and "abcdefghij!" scored 1, for the symbol),
   * which means PWD_SCREEN=enforce refused a perfectly ordinary mixed-case
   * password with "use 10+ characters mixing letters with digits or symbols".
   * The unit that caught it was a test whose random suffix happened to contain
   * no digit: the password it built fell from two counted classes to one and the
   * verdict flipped from ok to warn, intermittently, run to run.
   */
  const modes = [/[a-z]/.test(p), /[A-Z]/.test(p), /\d/.test(p), /[^A-Za-z0-9]/.test(p)].filter(Boolean).length;
  const enforce = String(process.env.PWD_SCREEN || 'warn').toLowerCase();
  if (enforce === 'enforce' && (p.length < 10 || modes < 2)) {
    return { level: 'block', reason: 'Use 10+ characters mixing letters with digits or symbols.' };
  }
  if (p.length < 10 || modes < 2) return { level: 'warn', reason: 'Consider a longer mixed-character password.' };
  return { level: 'ok' };
};

/** HaveIBeenPwned k-anonymity range check. Opt-in, fail-open, 2.5s budget. */
export const breachedPassword = async (pwd) => {
  if (String(process.env.BREACH_SCREEN || 'off').toLowerCase() !== 'enforce') return { checked: false };
  const crypto = await import('node:crypto');
  const sha = crypto.createHash('sha1').update(String(pwd)).digest('hex').toUpperCase();
  const [pre, rest] = [sha.slice(0, 5), sha.slice(5)];
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${pre}`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { checked: true, breached: null }; // provider down: fail OPEN
    const text = await res.text();
    const hit = text.split('\n').some((line) => line.startsWith(`${rest}:`));
    return { checked: true, breached: hit };
  } catch {
    return { checked: true, breached: null };
  }
};

/* ─────────── reset-mail flood guard per TARGET (attack 27) ───────────
 * otpLimiter/otpProbeLimiter pace the CALLER's IP. Item 27's abuse is
 * different: a scripted attacker burns a VICTIM's inbox (their address, many
 * IPs/bots). Cap SENDS per target address, sliding window, in-memory - a
 * restart clears the tally, which is fine because the cap exists to blunt
 * drive-by floods, not persist grudges. Over the cap: the caller still gets
 * the normal "if that email is registered…" answer (never an oracle), the
 * mail simply does not go, and the suppression is a security event an admin
 * can see in /api/admin/system/metrics.
 */
const targetWindow = new Map(); // key -> number[] timestamps
const TARGET_CAP_15M = Number(process.env.RESET_MAIL_TARGET_CAP || 3);
const WINDOW_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 3600 * 1000;
const DAY_CAP = TARGET_CAP_15M * 4;

export const resetSendAllowed = (email, purpose = 'reset', now = Date.now()) => {
  const key = `${purpose}:${normalizeEmail(email)}`;
  const arr = (targetWindow.get(key) || []).filter((t) => now - t < DAY_MS);
  const in15 = arr.filter((t) => now - t < WINDOW_MS).length;
  if (in15 >= TARGET_CAP_15M || arr.length >= DAY_CAP) {
    targetWindow.set(key, arr);
    return { allowed: false, inWindow: in15, dayCount: arr.length };
  }
  arr.push(now);
  targetWindow.set(key, arr);
  if (targetWindow.size > 50000) {
    // hard ceiling on the ledger itself so this can never BE the memory issue
    for (const [k, v] of targetWindow) {
      if (!v.length || now - v[v.length - 1] > DAY_MS) targetWindow.delete(k);
    }
  }
  return { allowed: true };
};

/* ─────────── sign-up spike watch (video 7 hygiene + attack 26) ───────────
 * Honeypot catches dumb bots; the real mass-register defence is structural
 * (email OTP on every login means bought accounts still cannot be USED
 * without inboxes) plus THIS watch: enough registrations in ten minutes and
 * the security-events ring gets a named, timestamped spike entry an operator
 * can act on. Injectable 'now' for deterministic tests.
 */
const signupTimes = [];
const SPIKE_N = Number(process.env.SIGNUP_SPIKE_PER_10M || 20);
export const noteSignup = (now = Date.now()) => {
  signupTimes.push(now);
  while (signupTimes.length && now - signupTimes[0] > 10 * 60 * 1000) signupTimes.shift();
  return { count: signupTimes.length, spike: signupTimes.length >= SPIKE_N };
};
export const signupWindow = (now = Date.now()) => signupTimes.filter((t) => now - t <= 10 * 60 * 1000).length;

/**
 * Honeypot verdict (attack 26, cheap half): any submission that FILLS the
 * hidden `_company` field is a script. The response policy is deliberate -
 * answer the SAME shape a success would, while creating nothing - because a
 * 400 teaches the bot operator which signal worked.
 */
export const honeypotFilled = (body) =>
  Boolean(body && String(body._company ?? body.company_website ?? '').trim() !== '');
