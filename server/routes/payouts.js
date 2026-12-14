import express from 'express';
import { verifyAdmin, verifySeller } from '../middleware/auth.js';
import {
  calculateSellerPayout,
  processPendingPayouts,
  getSellerPayoutHistory,
  getAllPayouts,
  getPayoutSummary,
} from '../services/sellerPayout.js';
import { requestPayout, approvePayout, rejectPayout, sellerEarnings } from '../services/payoutRequests.js';

const router = express.Router();

/**
 * @route   POST /api/payouts/calculate
 * @desc    Calculate payout for a seller for a given period
 * @access  Admin
 */
router.post('/calculate', verifyAdmin, async (req, res) => {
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
router.post('/process', verifyAdmin, async (req, res) => {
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
router.get('/my-earnings', verifySeller, async (req, res) => {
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
router.post('/request', verifySeller, async (req, res) => {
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
router.patch('/:id/approve', verifyAdmin, async (req, res) => {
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
router.patch('/:id/reject', verifyAdmin, async (req, res) => {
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

router.get('/history', verifySeller, async (req, res) => {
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
router.get('/', verifyAdmin, async (req, res) => {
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
router.get('/summary', verifyAdmin, async (req, res) => {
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
