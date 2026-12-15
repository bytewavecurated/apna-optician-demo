import express from 'express';
import { verifyAdmin, verifyToken, verifySeller } from '../middleware/auth.js';
import Seller from '../models/Seller.js';
import SellerBankDetails from '../models/SellerBankDetails.js';
import { submitBankDetails, decideBankDetails, submitAccount, decideAccount } from '../services/sellerVerification.js';

const router = express.Router();

/* ── seller side ───────────────────────────────────────────────────────── */

/** What state this seller's account and bank details are in. */
router.get('/me', verifyToken, verifySeller, async (req, res) => {
  try {
    const seller = await Seller.findById(req.seller._id)
      .select('verificationStatus verificationNote isVerified')
      .lean();
    const bank = await SellerBankDetails.findOne({ seller: req.seller._id })
      .select('status accountLast4 ifsc bankName accountHolder rejectionReason submittedAt')
      .lean();
    res.json({
      success: true,
      account: {
        status: seller?.verificationStatus || (seller?.isVerified ? 'verified' : 'draft'),
        note: seller?.verificationNote || '',
      },
      bank: bank || null,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not read your verification state.' });
  }
});

/** Submit the account for review. */
router.post('/account/submit', verifyToken, verifySeller, async (req, res) => {
  try {
    const result = await submitAccount(req.seller._id);
    if (!result.ok) return res.status(400).json({ success: false, message: result.message });
    res.json({ success: true, status: result.status });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not submit your account.' });
  }
});

/** Submit bank details for review. */
router.post('/bank', verifyToken, verifySeller, async (req, res) => {
  try {
    const result = await submitBankDetails(req.seller._id, req.body || {});
    if (!result.ok) return res.status(400).json({ success: false, message: result.message, errors: result.errors });
    res.status(201).json({ success: true, bank: result.bank });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not save your bank details.' });
  }
});

/* ── admin side ────────────────────────────────────────────────────────── */

/**
 * The review queues, newest first.
 *
 * New applications sit at the top and the ones already decided slide down - an
 * operator opening this page should see the work, not a history sorted by date
 * with today's arrivals buried at the bottom.
 */
router.get('/queue', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const status = String(req.query.status || 'pending');

    const accountFilter = status === 'all' ? {} : { verificationStatus: status };
    const bankFilter = status === 'all' ? {} : { status };

    const [accounts, banks, accountTotal, bankTotal] = await Promise.all([
      Seller.find(accountFilter)
        .select(
          'shopName name email phone sellerType verificationStatus verificationSubmittedAt verificationNote createdAt'
        )
        .sort({ verificationStatus: 1, verificationSubmittedAt: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SellerBankDetails.find(bankFilter)
        .populate('seller', 'shopName name email')
        .sort({ submittedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Seller.countDocuments(accountFilter),
      SellerBankDetails.countDocuments(bankFilter),
    ]);

    res.json({
      success: true,
      accounts,
      banks,
      pagination: { accountTotal, bankTotal, page, limit },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not read the verification queue.' });
  }
});

/** Decide an account. */
router.patch('/account/:sellerId', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const decision = String(req.body?.decision || '');
    if (!['verified', 'rejected'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Decision must be verified or rejected.' });
    }
    if (decision === 'rejected' && String(req.body?.note || '').trim().length < 5) {
      return res.status(400).json({ success: false, message: 'A reason is required so the seller knows what to fix.' });
    }
    const result = await decideAccount(req.params.sellerId, decision, req.body?.note);
    if (!result.ok) return res.status(400).json({ success: false, message: result.message });
    res.json({ success: true, status: result.status });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not save the decision.' });
  }
});

/** Decide bank details. */
router.patch('/bank/:bankId', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const decision = String(req.body?.decision || '');
    if (!['verified', 'rejected'].includes(decision)) {
      return res.status(400).json({ success: false, message: 'Decision must be verified or rejected.' });
    }
    if (decision === 'rejected' && String(req.body?.note || '').trim().length < 5) {
      return res.status(400).json({ success: false, message: 'A reason is required so the seller knows what to fix.' });
    }
    const result = await decideBankDetails(req.params.bankId, decision, req.body?.note, req.user?.email || 'admin');
    if (!result.ok) return res.status(400).json({ success: false, message: result.message });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not save the decision.' });
  }
});

export default router;
