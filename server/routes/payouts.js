import express from 'express';
import { verifyAdmin, verifyToken, verifySeller } from '../middleware/auth.js';
import {
  calculateSellerPayout,
  processPendingPayouts,
  getSellerPayoutHistory,
  getAllPayouts,
  getPayoutSummary,
} from '../services/sellerPayout.js';
import { requestPayout, approvePayout, rejectPayout, sellerEarnings } from '../services/payoutRequests.js';
import SellerPayout from '../models/SellerPayout.js';
import SellerBankDetails from '../models/SellerBankDetails.js';
import Seller from '../models/Seller.js';
import { isRazorpayXConfigured, upsertContact, createFundAccount, createPayout } from '../services/razorpayX.js';
import { decryptAccountNumber } from '../services/bankVault.js';

const router = express.Router();

/**
 * @route   POST /api/payouts/calculate
 * @desc    Calculate payout for a seller for a given period
 * @access  Admin
 */
router.post('/calculate', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { sellerId, startDate, endDate } = req.body;

    if (!sellerId || !startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: 'Please provide sellerId, startDate, and endDate',
      });
    }

    const result = await calculateSellerPayout(sellerId, startDate, endDate);

    if (!result.success) {
      return res.status(400).json(result);
    }

    res.json({
      success: true,
      message: 'Payout calculated successfully',
      data: {
        payout: result.payout,
        orderCount: result.orderCount,
      },
    });
  } catch (error) {
    console.error('Error calculating payout:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * @route   POST /api/payouts/process
 * @desc    Process all pending payouts
 * @access  Admin
 */
router.post('/process', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const result = await processPendingPayouts();

    res.json({
      success: true,
      message: 'Payout processing completed',
      data: result,
    });
  } catch (error) {
    console.error('Error processing payouts:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * @route   GET /api/payouts/history
 * @desc    Get seller's payout history
 * @access  Seller
 */
/**
 * @route   GET /api/payouts/my-earnings
 * @desc    What this seller has earned and not yet been paid - the figure the
 *          request button acts on. Computed from orders, never from a stored
 *          balance that could drift.
 * @access  Seller
 */
router.get('/my-earnings', verifyToken, verifySeller, async (req, res) => {
  try {
    const earnings = await sellerEarnings(req.seller._id);
    res.json({ success: true, earnings });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not read your earnings.' });
  }
});

/**
 * @route   POST /api/payouts/request
 * @desc    Ask for everything owed. No amount is read from the body on purpose:
 *          the server derives it, so a forged request changes nothing.
 * @access  Seller
 */
router.post('/request', verifyToken, verifySeller, async (req, res) => {
  try {
    const result = await requestPayout(req.seller._id);
    if (!result.ok) {
      const status = result.reason === 'not-found' ? 404 : result.reason === 'already-pending' ? 409 : 400;
      return res.status(status).json({ success: false, message: result.message, reason: result.reason });
    }
    res.status(201).json({ success: true, payout: result.payout, earnings: result.earnings });
  } catch (error) {
    console.error('Payout request error:', error.message);
    res.status(500).json({ success: false, message: 'Could not raise the payout request.' });
  }
});

/**
 * @route   PATCH /api/payouts/:id/approve
 * @desc    Acknowledge a request; the seller is emailed that it will be credited.
 * @access  Admin
 */
router.patch('/:id/approve', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const result = await approvePayout(req.params.id, req.user?.email || 'admin');
    if (!result.ok) return res.status(400).json({ success: false, message: result.message, reason: result.reason });
    res.json({ success: true, payout: result.payout });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not approve the payout.' });
  }
});

/**
 * @route   PATCH /api/payouts/:id/reject
 * @desc    Refuse a request, with a reason the seller can read.
 * @access  Admin
 */
router.patch('/:id/reject', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) return res.status(400).json({ success: false, message: 'A reason is required.' });
    const result = await rejectPayout(req.params.id, reason, req.user?.email || 'admin');
    if (!result.ok) return res.status(400).json({ success: false, message: result.message, reason: result.reason });
    res.json({ success: true, payout: result.payout });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not reject the payout.' });
  }
});

router.get('/history', verifyToken, verifySeller, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 20;
    const payouts = await getSellerPayoutHistory(req.seller._id, limit);

    res.json({
      success: true,
      data: payouts,
    });
  } catch (error) {
    console.error('Error getting payout history:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * @route   GET /api/payouts
 * @desc    Get all payouts (admin view)
 * @access  Admin
 */
/**
 * @route   GET /api/payouts/queue
 * @desc    The admin payout queue: search, filter, paginate. Completed payouts
 *          stay in it - it is a history, not a to-do list that erases itself.
 * @access  Admin
 */
router.get('/queue', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const filter = {};

    if (req.query.status && req.query.status !== 'all') filter.status = String(req.query.status);
    if (req.query.seller) filter.seller = String(req.query.seller);
    if (req.query.from || req.query.to) {
      filter.createdAt = {};
      if (req.query.from) filter.createdAt.$gte = new Date(String(req.query.from));
      if (req.query.to) filter.createdAt.$lte = new Date(String(req.query.to));
    }
    /* A search over the payout number and the shop name, which is how an operator
       actually looks for one. */
    if (req.query.search) {
      const term = String(req.query.search)
        .slice(0, 60)
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(term, 'i');
      const shops = await Seller.find({ $or: [{ shopName: re }, { name: re }, { email: re }] })
        .select('_id')
        .limit(200)
        .lean();
      filter.$or = [{ payoutNumber: re }, { seller: { $in: shops.map((s) => s._id) } }];
    }

    const [rows, total] = await Promise.all([
      SellerPayout.find(filter)
        .populate('seller', 'shopName name email sellerType')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      SellerPayout.countDocuments(filter),
    ]);

    res.json({
      success: true,
      payouts: rows,
      pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) },
      razorpayxReady: isRazorpayXConfigured(),
    });
  } catch (error) {
    console.error('Payout queue error:', error.message);
    res.status(500).json({ success: false, message: 'Could not read the payout queue.' });
  }
});

/**
 * @route   POST /api/payouts/:id/transfer
 * @desc    Send an approved payout through RazorpayX. Idempotent per payout, so
 *          a retry after a timeout cannot pay a seller twice.
 * @access  Admin
 */
router.post('/:id/transfer', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const payout = await SellerPayout.findById(req.params.id);
    if (!payout) return res.status(404).json({ success: false, message: 'Payout not found.' });
    if (payout.status !== 'approved') {
      return res.status(400).json({ success: false, message: 'Approve the payout before transferring it.' });
    }

    const seller = await Seller.findById(payout.seller).lean();
    const bank = await SellerBankDetails.findOne({ seller: payout.seller }).lean();
    if (!seller || !bank) return res.status(400).json({ success: false, message: 'Seller or bank details missing.' });

    if (!isRazorpayXConfigured()) {
      return res.status(503).json({
        success: false,
        message:
          'RazorpayX is not configured on this server. The payout is recorded and can be transferred once it is.',
      });
    }

    const contact = await upsertContact({
      sellerId: String(payout.seller),
      name: seller.shopName || seller.name,
      email: seller.email,
      phone: seller.phone,
    });
    if (!contact.ok)
      return res.status(502).json({ success: false, message: contact.error || 'Could not create the payee.' });

    const accountNumber = decryptAccountNumber(bank.accountNumberEnc);
    const fund = await createFundAccount({
      contactId: contact.contactId,
      accountHolder: bank.accountHolder,
      accountNumber,
      ifsc: bank.ifsc,
    });
    if (!fund.ok)
      return res.status(502).json({ success: false, message: fund.error || 'Could not attach the bank account.' });

    const transfer = await createPayout({
      payoutId: String(payout._id),
      fundAccountId: fund.fundAccountId,
      amount: payout.netAmount,
      narration: `Payout ${payout.payoutNumber}`,
    });
    if (!transfer.ok)
      return res.status(502).json({ success: false, message: transfer.error || 'The transfer failed.' });

    payout.status = 'processing';
    payout.razorpayTransferId = transfer.payoutId;
    payout.statusHistory.push({ status: 'processing', at: new Date(), by: req.user?.email || 'admin' });
    await payout.save();

    res.json({ success: true, payout, transfer });
  } catch (error) {
    console.error('Payout transfer error:', error.message);
    res.status(500).json({ success: false, message: 'Could not transfer the payout.' });
  }
});

router.get('/', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { status, limit } = req.query;
    const filters = {};

    if (status) {
      filters.status = status;
    }

    const payouts = await getAllPayouts(filters, parseInt(limit) || 50);

    res.json({
      success: true,
      data: payouts,
    });
  } catch (error) {
    console.error('Error getting payouts:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

/**
 * @route   GET /api/payouts/summary
 * @desc    Get payout summary statistics
 * @access  Admin
 */
router.get('/summary', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const summary = await getPayoutSummary();

    res.json({
      success: true,
      data: summary,
    });
  } catch (error) {
    console.error('Error getting payout summary:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
    });
  }
});

export default router;
