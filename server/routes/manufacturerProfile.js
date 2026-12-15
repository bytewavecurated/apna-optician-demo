import express from 'express';
import { verifyToken, verifyAdmin } from '../middleware/auth.js';
import Manufacturer from '../models/Manufacturer.js';
import { profileFor, submitProfileChange, decideProfileChange } from '../services/manufacturerProfile.js';

const router = express.Router();

/*
 * The manufacturer's own session. `verifyToken` resolves a User; a manufacturer
 * token carries its own id, so the principal is read from the token the same way
 * the rest of the manufacturer console does it.
 */
const verifyManufacturer = async (req, res, next) => {
  try {
    if (!req.user) return res.status(401).json({ success: false, message: 'Sign in to continue.' });
    const id = req.user.manufacturerId || req.user.id;
    const m = await Manufacturer.findById(id).select('_id').lean();
    if (!m) return res.status(403).json({ success: false, message: 'This account is not a manufacturer.' });
    req.manufacturerId = id;
    next();
  } catch {
    res.status(401).json({ success: false, message: 'Sign in to continue.' });
  }
};

/** Live values plus any proposal waiting. */
router.get('/me', verifyToken, verifyManufacturer, async (req, res) => {
  try {
    const profile = await profileFor(req.manufacturerId);
    if (!profile) return res.status(404).json({ success: false, message: 'Manufacturer not found.' });
    res.json({ success: true, ...profile });
  } catch {
    res.status(500).json({ success: false, message: 'Could not read the profile.' });
  }
});

/** Submit an edit for review. Nothing live changes. */
router.post('/change', verifyToken, verifyManufacturer, async (req, res) => {
  try {
    const result = await submitProfileChange(req.manufacturerId, req.body || {});
    if (!result.ok) return res.status(400).json({ success: false, message: result.message });
    res.status(201).json({ success: true, pending: result.pending });
  } catch {
    res.status(500).json({ success: false, message: 'Could not submit the change.' });
  }
});

/** The desk's queue: proposals waiting, newest first. */
router.get('/queue', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const status = String(req.query.status || 'pending');

    const filter = status === 'all' ? { pendingChanges: { $ne: null } } : { profileStatus: status, pendingChanges: { $ne: null } };

    const [rows, total] = await Promise.all([
      Manufacturer.find(filter)
        .select('companyName signInEmail email pendingChanges profileStatus profileSubmittedAt')
        .sort({ profileSubmittedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Manufacturer.countDocuments(filter),
    ]);

    res.json({ success: true, requests: rows, pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) } });
  } catch {
    res.status(500).json({ success: false, message: 'Could not read the review queue.' });
  }
});

/** Approve applies the proposal; reject keeps the old data. */
router.patch('/:manufacturerId', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const decision = String(req.body?.decision || '');
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Decision must be approved or rejected.' });
    }
    if (decision === 'rejected' && String(req.body?.note || '').trim().length < 5) {
      return res.status(400).json({ success: false, message: 'A reason is required so the maker knows what to fix.' });
    }
    const result = await decideProfileChange(req.params.manufacturerId, decision, req.body?.note);
    if (!result.ok) return res.status(400).json({ success: false, message: result.message });
    res.json({ success: true, ...result });
  } catch {
    res.status(500).json({ success: false, message: 'Could not save the decision.' });
  }
});

export default router;
