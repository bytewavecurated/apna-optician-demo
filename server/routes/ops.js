import express from 'express';
import crypto from 'node:crypto';
import { sweepExpiredUnpaidOrders } from '../services/unpaidOrderExpiry.js';
import { sweepExpiredAssignments } from '../services/proximityOrderRouting.js';

/*
 * Ops surface for EXTERNAL schedulers (Trigger.dev HTTP task, GitHub cron,
 * plain crontab - deliberately vendor-neutral). The app already owns these
 * sweeps in-process as a safety net; this endpoint lets a reliable outside
 * timer drive them so a single sleeping pod is never the reason payment
 * windows sit open.
 *
 * Auth model: a shared secret header. Without TRIGGER_SECRET set, the route
 * does not exist (404, indistinguishable from any unknown path) - no
 * discovery aid, no default, no soft-fail. Compare is constant-time; the
 * scheduler is machine-to-machine, so per-IP limiters would only punish NAT
 * neighbours of the runner - the secret is the gate here, and the payload
 * response carries counts, nothing user-shaped.
 */
const router = express.Router();

router.post('/sweeps', async (req, res) => {
  const secret = process.env.TRIGGER_SECRET || '';
  if (!secret) return res.status(404).json({ success: false, message: 'Not found.' });
  const got = String(req.headers['x-ops-secret'] || '');
  const a = Buffer.from(secret.slice(0, 200));
  const b = Buffer.from(got.slice(0, 200));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    console.warn(JSON.stringify({ event: 'ops_sweep_rejected', ip: req.ip }));
    return res.status(401).json({ success: false, message: 'Invalid operations secret.' });
  }
  try {
    const out = await sweepExpiredUnpaidOrders({ io: req.app.get('io') || null });
    /* Assignments whose 30-minute window lapsed are re-offered here too, so an
       outside cron keeps routing moving even if this process was restarted. */
    const routing = await sweepExpiredAssignments().catch(() => ({ returned: 0 }));
    console.log(JSON.stringify({ event: 'ops_sweeps_ok', ...out, routing }));
    res.json({ success: true, ...out, at: new Date().toISOString() });
  } catch (e) {
    console.error(JSON.stringify({ event: 'ops_sweeps_failed', message: String(e.message).slice(0, 160) }));
    res.status(500).json({ success: false, message: 'Sweep failed; see server log (request id in header).' });
  }
});

export default router;
