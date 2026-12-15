import express from 'express';
import { verifyToken, verifyAdmin } from '../middleware/auth.js';
import BrandGst from '../models/BrandGst.js';
import { resolveGst, topCategories, subcategoriesFor } from '../services/brandGst.js';

const router = express.Router();

/**
 * @route   GET /api/brand-gst/taxonomy
 * @desc    The three-level structure the console's cascading dropdowns draw from.
 * @access  Any signed-in user (the listing screen needs it too)
 */
router.get('/taxonomy', verifyToken, (req, res) => {
  res.json({ success: true, topCategories: topCategories() });
});

/**
 * @route   GET /api/brand-gst/subcategories/:top
 * @access  Any signed-in user
 */
router.get('/subcategories/:top', verifyToken, (req, res) => {
  res.json({ success: true, subcategories: subcategoriesFor(req.params.top) });
});

/**
 * @route   GET /api/brand-gst
 * @desc    The rules, for the admin page. Search, filter, paginate.
 * @access  Admin
 */
router.get('/', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const filter = {};
    if (req.query.topCategory) filter.topCategory = String(req.query.topCategory).toLowerCase();
    if (req.query.subCategory) filter.subCategory = String(req.query.subCategory).toLowerCase();
    if (req.query.brand)
      filter.brand = new RegExp(
        String(req.query.brand)
          .slice(0, 40)
          .replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
        'i'
      );

    const [rules, total] = await Promise.all([
      BrandGst.find(filter)
        .sort({ topCategory: 1, subCategory: 1, brand: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      BrandGst.countDocuments(filter),
    ]);

    res.json({
      success: true,
      rules,
      pagination: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not read the GST rules.' });
  }
});

/**
 * @route   POST /api/brand-gst
 * @desc    Create or update the rule for a (category, subcategory, brand).
 * @access  Admin
 */
router.post('/', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const topCategory = String(req.body?.topCategory || '')
      .toLowerCase()
      .trim();
    const subCategory = String(req.body?.subCategory || '')
      .toLowerCase()
      .trim();
    const brand = String(req.body?.brand || '').trim();
    const gstPercent = Number(req.body?.gstPercent);

    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 28) {
      return res.status(400).json({ success: false, message: 'GST must be between 0 and 28 percent.' });
    }
    if (!topCategory && !brand) {
      return res.status(400).json({ success: false, message: 'A rule needs a category or a brand.' });
    }

    const rule = await BrandGst.findOneAndUpdate(
      { topCategory, subCategory, brand },
      { $set: { gstPercent, isActive: req.body?.isActive !== false, updatedBy: req.user?.email || 'admin' } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({ success: true, rule });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not save the GST rule.' });
  }
});

/** @route DELETE /api/brand-gst/:id @access Admin */
router.delete('/:id', verifyToken, verifyAdmin, async (req, res) => {
  try {
    await BrandGst.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not delete the rule.' });
  }
});

/**
 * @route   GET /api/brand-gst/resolve
 * @desc    What GST applies to this brand and category, and which rule decided it.
 * @access  Any signed-in user
 */
router.get('/resolve', verifyToken, async (req, res) => {
  try {
    const rules = await BrandGst.find({ isActive: true }).lean();
    const resolved = resolveGst({
      brand: req.query.brand,
      topCategory: req.query.topCategory,
      subCategory: req.query.subCategory,
      rules,
    });
    res.json({ success: true, ...resolved });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not resolve the GST rate.' });
  }
});

export default router;
