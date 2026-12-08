/**
 * threatMonitor — detect, correlate, and where warranted: lock the door.
 *
 * Doctrine (owner instruction, this batch): attempts against the platform are
 * not merely logged — persistent, machine-scaled probing gets the source
 * address BLOCKED immediately, with every fact the server legitimately holds
 * about the attempt kept so a human can trace it. Proportionality is the
 * design, not an afterthought:
 *
 *  - Signals are CLASSIFIED (see SEVERITY); ordinary credential typos are low
 *    and never auto-block alone. Automation markers (NoSQL operator payloads,
 *  webhook signature forgeries, recon path storms, honeypots, path traversal,
 *    repeated limiter storms) are high.
 *  - AUTO-BLOCK fires when one address accrues THREAT_AUTOBLOCK_THRESHOLD high
 *    marks inside THREAT_AUTOBLOCK_WINDOW_MS (defaults 25 in 5 minutes).
 *  - Blocked addresses receive 403 on anonymous and non-admin-authenticated
 *    traffic. A VALID admin session always passes (a defender must not be
 *    locked out of the lockdown page by their own tripwire) — that exception
 *    is itself recorded, so the page is honest about who touched what.
 *  - Nothing here is surveillance theatre: no keystrokes, no payloads, no
 *    geolocation guesses. IP, path, UA, timestamps, counts — the facts a
 *    network log already holds, aggregated so a human can act on them.
 *    Lawful handling of that record (retention, any local requirement to file
 *    a report on breach) stays an owner duty, noted on the page.
 */
import ThreatEvent from '../models/ThreatEvent.js';
import jwt from 'jsonwebtoken';

/*
 * Optional shared blocklist (Upstash Redis REST). With replicas behind a
 * load balancer, a per-process cache means an attacker blocked on pod A
 * still gets pod B. UPSTASH_REDIS_REST_URL + TOKEN switch the list to a
 * shared HASH of ip -> expiry(ms); every read path remains the local cache
 * (fast), the mirror exists for cross-replica truth + survives restarts.
 * Commands are piped to the fixed REST endpoint from ENV - never a
 * request-shaped URL (the attack-surface audit watches exactly that).
 */
const upstash = () => {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
};
const uCall = async (cmd) => {
  const u = upstash();
  if (!u) return null;
  try {
    const r = await fetch(`${u.url}`, {
      method: 'POST',
      signal: AbortSignal.timeout(4000),
      headers: { Authorization: `Bearer ${u.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
    });
    return r.ok ? (await r.json()).result : null;
  } catch {
    return null; /* the local cache + DB remain the fallback pair */
  }
};

const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

export const SEVERITY = {
  webhook_signature: 'high',
  nosql_operator: 'high',
  recon_probe: 'high',
  honeypot_signup: 'high',
  path_traversal: 'high',
  upload_refused: 'medium',
  rate_limit_auth: 'medium',
  rate_limit_api: 'low',
  reset_flood_suppressed: 'medium',
  signup_spike: 'medium',
  coupon_misuse_block: 'medium',
  payment_amount_mismatch: 'high',
  weak_passwordAccepted: 'low',
  admin_bypass: 'low',
  auth_throttle: 'medium',
  guard_drop: 'high',
  blocked_hit: 'low',
  signup_spike: 'medium',
};

const THRESHOLD = num(process.env.THREAT_AUTOBLOCK_THRESHOLD, 25);
const WINDOW_MS = num(process.env.THREAT_AUTOBLOCK_WINDOW_MS, 5 * 60 * 1000);
const ENABLED_DEFAULT = String(process.env.THREAT_AUTOBLOCK || 'true') !== 'false';

// hot-path mirror of blocked IPs (DB is truth; this is speed)
const blockCache = new Map(); // ip -> expiresAt(ms)
let reconciledAt = 0;
let lastCount = { at: 0, n: 0 };

export const config = () => ({
  threshold: THRESHOLD,
  windowMs: WINDOW_MS,
  enabled: ENABLED_DEFAULT,
  blockedNow: blockCache.size,
});

const cachePrune = () => {
  const now = Date.now();
  for (const [ip, exp] of blockCache) if (exp < now) blockCache.delete(ip);
};

export async function feed({ ip, kind, path = '', ua = '', accountId = null }) {
  if (!ip || !kind) return;
  const severity = SEVERITY[kind] || 'medium';
  try {
    const existing = await ThreatEvent.findOne({ ip, kind });
    if (existing) {
      existing.count += 1;
      existing.lastAt = new Date();
      if (path && !existing.samplePaths.includes(path))
        existing.samplePaths = [...existing.samplePaths.slice(-7), path];
      if (ua && !existing.userAgents.includes(ua)) existing.userAgents = [...existing.userAgents.slice(-2), ua];
      if (accountId && !existing.accountId) existing.accountId = String(accountId);
      await existing.save();
    } else {
      await ThreatEvent.create({
        ip,
        kind,
        severity,
        samplePaths: path ? [path] : [],
        userAgents: ua ? [ua] : [],
        accountId,
      });
    }
    if (severity === 'high' && ENABLED_DEFAULT) {
      const since = new Date(Date.now() - WINDOW_MS);
      const agg = await ThreatEvent.aggregate([
        { $match: { ip, severity: 'high', lastAt: { $gte: since } } },
        { $group: { _id: null, n: { $sum: '$count' } } },
      ]);
      const n = agg[0]?.n || 0;
      if (n >= THRESHOLD)
        await addBlock(
          ip,
          `auto: ${n} high-severity marks in ${Math.round(WINDOW_MS / 60000)}m`,
          agg[0] ? 'auto' : 'auto'
        );
    }
  } catch (e) {
    console.error(JSON.stringify({ event: 'threat_feed_failed', message: String(e.message).slice(0, 120) }));
  }
}

export async function addBlock(ip, reason = 'manual', by = 'admin') {
  if (!ip) return;
  blockCache.set(ip, Date.now() + 60 * 60 * 1000); // cache entry TTL 1h; DB rows persist until lifted
  // upsert a marker row so a block on an address the app never saw otherwise
  // is still VISIBLE and liftable from the page — a lever nobody can see is a
  // lever nobody can undo
  await ThreatEvent.updateOne(
    { ip, kind: 'manual_block' },
    {
      $set: { blocked: true, blockReason: `${by}: ${reason}`, severity: 'high', lastAt: new Date() },
      $setOnInsert: { firstAt: new Date(), count: 1, samplePaths: [], userAgents: [] },
    },
    { upsert: true }
  ).catch(() => {});
  await ThreatEvent.updateMany(
    { ip, kind: { $ne: 'manual_block' } },
    { $set: { blocked: true, blockReason: `${by}: ${reason}` }, $currentDate: { lastAt: true } }
  ).catch(() => {});
  uCall(['HSET', 'threat:blocks', ip, String(blockCache.get(ip) || Date.now())]);
  uCall(['EXPIRE', 'threat:blocks', String(24 * 3600)]); // rolling key TTL: stale mirrors prune on hydrate anyway
  console.warn(JSON.stringify({ event: 'ip_blocked', ip, reason, by }));
}

export async function liftBlock(ip) {
  blockCache.delete(ip);
  uCall(['HDEL', 'threat:blocks', ip]);
  await ThreatEvent.updateMany({ ip }, { $set: { blocked: false, blockReason: '' } }).catch(() => {});
  console.warn(JSON.stringify({ event: 'ip_unblocked', ip }));
}

const isBlocked = (ip) => {
  cachePrune();
  const exp = blockCache.get(ip);
  if (exp && exp > Date.now()) return true;
  if (Date.now() - reconciledAt > 30 * 1000) {
    reconciledAt = Date.now();
    ThreatEvent.find({ blocked: true, lastAt: { $gte: new Date(Date.now() - 24 * 3600 * 1000) } })
      .select('ip')
      .lean()
      .then(async (rows) => {
        for (const r of rows) if (!blockCache.has(r.ip)) blockCache.set(r.ip, Date.now() + 60 * 60 * 1000);
        const shared = await uCall(['HGETALL', 'threat:blocks']);
        if (Array.isArray(shared)) {
          for (let i = 0; i < shared.length; i += 2) {
            const exp = Number(shared[i + 1]);
            if (exp > Date.now()) blockCache.set(shared[i], exp);
          }
        }
      })
      .catch(() => {});
  }
  return false;
};

/**
 * Admin-session exemption: a correctly signed admin token passes the block (a
 * defender locked out of the lockdown page is the failure mode this exists to
 * avoid). Verified by signature only — the fast, stateless half of auth.
 */
function validAdminBearer(req) {
  const raw = String(req.headers?.authorization || '');
  if (!raw.startsWith('Bearer ')) return false;
  try {
    const d = jwt.verify(raw.slice(7).trim(), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    return d && (d.role === 'admin' || d.role === 'staff');
  } catch {
    return false;
  }
}

/** Mounted FIRST after requestContext — before the heavy machinery. */
export function threatGuard(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || '';
  if (ip && isBlocked(ip)) {
    if (validAdminBearer(req)) {
      feed({ ip, kind: 'admin_bypass', path: req.path });
      return next();
    }
    feed({ ip, kind: 'blocked_hit', path: req.path, ua: req.headers?.['user-agent'] || '' });
    return res.status(403).json({
      success: false,
      message: 'Access from this address is temporarily restricted by the platform security policy.',
    });
  }
  next();
}

const RECON_PATTERNS =
  /^\/(wp-admin|wp-login|xmlrpc\.php|\.env|\.git|phpmyadmin|adminer|cgi-bin|shell|cmd|eval|\.aws|server-status|actuator|wp-content)/i;

/** Cheap recon detector for the static-catchall zone (runs only for non-API GETs). */
export function reconWatch(req, res, next) {
  if (req.method === 'GET' && RECON_PATTERNS.test(req.path)) {
    feed({
      ip: req.ip || '',
      kind: 'recon_probe',
      path: req.path.slice(0, 120),
      ua: String(req.headers?.['user-agent'] || '').slice(0, 160),
    }).catch(() => {});
  }
  next();
}

export async function summary() {
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const [bySeverity, topIps, rowsTotal, blockedNow] = await Promise.all([
    ThreatEvent.aggregate([
      { $match: { lastAt: { $gte: since } } },
      { $group: { _id: '$severity', n: { $sum: '$count' } } },
    ]),
    ThreatEvent.aggregate([
      { $match: { lastAt: { $gte: since } } },
      {
        $group: {
          _id: '$ip',
          marks: { $sum: '$count' },
          kinds: { $addToSet: '$kind' },
          blocked: { $max: '$blocked' },
          last: { $max: '$lastAt' },
        },
      },
      { $sort: { marks: -1 } },
      { $limit: 8 },
    ]),
    ThreatEvent.countDocuments({ lastAt: { $gte: since } }),
    Promise.resolve(blockCache.size),
  ]);
  const sev = Object.fromEntries(bySeverity.map((r) => [r._id, r.n]));
  return {
    since24h: { high: sev.high || 0, medium: sev.medium || 0, low: sev.low || 0 },
    rows: rowsTotal,
    blockedNow,
    top: topIps.map((t) => ({
      ip: t._id,
      marks: t.marks,
      kinds: t.kinds.slice(0, 6),
      blocked: !!t.blocked,
      last: t.last,
    })),
    policy: config(),
  };
}
