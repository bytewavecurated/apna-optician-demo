import express from 'express';
import { persistMulterFile } from '../services/storage.js';
import Banner from '../models/Banner.js';
import Product from '../models/Product.js';
import { VISIBLE_PRODUCTS } from '../config/catalog.js';
import { verifyToken, verifyAdmin } from '../middleware/auth.js';
import { uploadSingleImage } from '../middleware/upload.js';

const router = express.Router();

/**
 * Read the "what is this creative an offer for" fields off a request body.
 * Accepts the ids either as a JSON array (admin app) or a comma-separated
 * string (multipart form, where every field arrives as text).
 */
const readTargeting = (body = {}) => {
  const kind = ['none', 'brand', 'category', 'product'].includes(body.targetingKind) ? body.targetingKind : 'none';
  const rawProducts = body.targetingProducts ?? body['targetingProducts[]'] ?? '';
  const products = (Array.isArray(rawProducts) ? rawProducts : String(rawProducts).split(','))
    .map((s) => String(s || '').trim())
    .filter((s) => /^[0-9a-fA-F]{24}$/.test(s));
  return {
    kind,
    brand: kind === 'brand' ? String(body.targetingBrand || '').trim() : '',
    category: kind === 'category' ? String(body.targetingCategory || '').trim() : '',
    products: kind === 'product' ? products : [],
  };
};

/**
 * The products a banner's offer actually covers, through the SAME visibility
 * gate the browse grid uses - an offer page must never reveal a listing the
 * catalogue hides.
 */
const productsForBanner = async (banner) => {
  const t = banner.targeting || {};
  const base = { ...VISIBLE_PRODUCTS };
  let query = null;
  if (t.kind === 'product' && t.products?.length) query = { ...base, _id: { $in: t.products } };
  else if (t.kind === 'brand' && t.brand) query = { ...base, brand: new RegExp(`^${escapeRegex(t.brand)}$`, 'i') };
  else if (t.kind === 'category' && t.category) query = { ...base, category: t.category };
  if (!query) return [];
  return Product.find(query).sort({ createdAt: -1 }).limit(48).lean();
};

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True when the request actually carries targeting fields (so a PUT that
 *  omits them leaves the stored targeting alone instead of wiping it). */
const bodyHasTargeting = (body = {}) =>
  body.targetingKind !== undefined ||
  body.targetingBrand !== undefined ||
  body.targetingCategory !== undefined ||
  body.targetingProducts !== undefined;

/*
 * An image may arrive two ways: as an uploaded file (the original path) or as a
 * pasted https URL. The second exists because a campaign creative often already
 * lives somewhere - the owner's CDN, an Unsplash photo they picked - and forcing
 * a download-then-upload round trip for it is friction that ends in "I'll do it
 * later". Only http(s) is accepted: a data: or javascript: URL here would be a
 * stored XSS vector rendered straight into an <img src>.
 */
const remoteImageUrl = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
};

// Build the per-device image object saved on the banner.
const buildImages = (url) => ({
  desktop: { url: url || '', aspectRatio: '1:1' },
  tablet: { url: url || '', aspectRatio: '16:9' },
  mobile: { url: url || '', aspectRatio: '9:16' },
});

// Public: active banners for the home page carousel
router.get('/active', async (req, res) => {
  try {
    const banners = await Banner.find({ isActive: true }).sort({ order: 1, createdAt: -1 });
    res.json({ success: true, banners });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching banners', error: error.message });
  }
});

// Public: single banner detail page (used by the discount detail page)
router.get('/slug/:slug', async (req, res) => {
  try {
    const banner = await Banner.findOne({ slug: req.params.slug, isActive: true });
    if (!banner) {
      return res.status(404).json({ success: false, message: 'Banner not found.' });
    }
    res.json({ success: true, banner });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching banner', error: error.message });
  }
});

/*
 * Public: the offer a banner stands for, plus every product it covers.
 * One request, because the page cannot render anything useful with half of
 * that answer, and two round trips let the two halves disagree.
 */
router.get('/offer/:slug', async (req, res) => {
  try {
    const banner = await Banner.findOne({ slug: req.params.slug, isActive: true });
    if (!banner) {
      return res.status(404).json({ success: false, message: 'This offer is no longer running.' });
    }
    const products = await productsForBanner(banner);
    res.json({ success: true, banner, products, count: products.length });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching offer', error: error.message });
  }
});

// Admin: all banners — kit search/status/sort/window/paging (the console list
// is a data table now; 'show me every dead campaign from August' must be a
// filter, not a scroll).
router.get('/', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const { buildListQuery, listResponse } = await import('../services/adminQuery.js');
    const { query, sort, skip, limit, meta } = buildListQuery(req.query, {
      base: {},
      fields: ['title', 'subtitle', 'linkUrl', 'slug', 'eyebrow'],
      statuses: {
        active: { isActive: true },
        inactive: { isActive: false },
        demo: { dataOrigin: 'demo' },
        live: { dataOrigin: 'live' },
        // categorised by what the creative sells, so the console can answer
        // "show me every brand campaign" without scrolling the grid
        offers: { 'targeting.kind': { $in: ['brand', 'category', 'product'] } },
        plain: { 'targeting.kind': 'none' },
      },
      statusField: '_mapped',
      dateField: 'createdAt',
      sortable: { order: { order: 1, createdAt: -1 }, newest: { createdAt: -1 }, title: { title: 1 } },
    });
    const banners = await Banner.find(query).sort(sort).skip(skip).limit(limit);
    const total = await Banner.countDocuments(query);
    return listResponse(res, 'banners', banners, total, meta);
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error fetching banners', error: error.message });
  }
});

// Admin: create banner. Image is uploaded from device (no external links).
router.post('/', verifyToken, verifyAdmin, uploadSingleImage, async (req, res) => {
  try {
    const {
      title,
      subtitle,
      linkUrl,
      link,
      order,
      isActive,
      description,
      discountType,
      discountValue,
      minPrice,
      maxPrice,
      startDate,
      endDate,
    } = req.body;

    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, message: 'Title is required.' });
    }
    const pastedUrl = remoteImageUrl(req.body.imageUrl);
    if (!req.file && !pastedUrl) {
      return res.status(400).json({ success: false, message: 'Upload a banner image, or paste an https image URL.' });
    }
    if (!req.file && req.body.imageUrl && !pastedUrl) {
      return res.status(400).json({ success: false, message: 'That image URL is not a valid http(s) address.' });
    }

    const imageUrl = req.file ? await persistMulterFile(req.file, 'banners') : pastedUrl;

    const banner = await Banner.create({
      title: String(title).trim(),
      subtitle: subtitle || '',
      images: buildImages(imageUrl),
      linkUrl: linkUrl || link || '',
      description: description || '',
      discount: {
        kind: discountType || 'none',
        value: Number(discountValue || 0),
        minPrice: Number(minPrice || 0),
        maxPrice: Number(maxPrice || 0),
        startDate: startDate ? new Date(startDate) : null,
        endDate: endDate ? new Date(endDate) : null,
      },
      order: Number(order || 0),
      isActive: isActive === undefined || isActive === true || isActive === 'true',
      targeting: readTargeting(req.body),
      createdBy: req.user.id,
    });

    res.status(201).json({ success: true, message: 'Banner created successfully', banner });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Error creating banner',
      ...(error.reason ? { reason: error.reason } : {}),
    });
  }
});

// Admin: update banner. Image replacement is optional.
router.put('/:id', verifyToken, verifyAdmin, uploadSingleImage, async (req, res) => {
  try {
    const {
      title,
      subtitle,
      linkUrl,
      link,
      order,
      isActive,
      description,
      discountType,
      discountValue,
      minPrice,
      maxPrice,
      startDate,
      endDate,
    } = req.body;

    const banner = await Banner.findById(req.params.id);
    if (!banner) {
      return res.status(404).json({ success: false, message: 'Banner not found.' });
    }

    const existingUrl = banner.images?.desktop?.url || '';
    const pastedUrl = remoteImageUrl(req.body.imageUrl);
    const nextUrl = req.file ? await persistMulterFile(req.file, 'banners') : pastedUrl || existingUrl;

    banner.title = title || banner.title;
    banner.subtitle = subtitle ?? banner.subtitle;
    banner.images = buildImages(nextUrl);
    banner.linkUrl = linkUrl ?? link ?? banner.linkUrl;
    banner.description = description ?? banner.description;
    banner.discount = {
      kind: discountType || banner.discount?.kind || 'none',
      value: Number(discountValue ?? banner.discount?.value ?? 0),
      minPrice: Number(minPrice ?? banner.discount?.minPrice ?? 0),
      maxPrice: Number(maxPrice ?? banner.discount?.maxPrice ?? 0),
      startDate: startDate ? new Date(startDate) : banner.discount?.startDate || null,
      endDate: endDate ? new Date(endDate) : banner.discount?.endDate || null,
    };
    banner.order = Number(order ?? banner.order ?? 0);
    if (bodyHasTargeting(req.body)) banner.targeting = readTargeting(req.body);
    if (isActive !== undefined) {
      banner.isActive = isActive === true || isActive === 'true';
    }

    await banner.save();
    res.json({ success: true, message: 'Banner updated successfully', banner });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Error updating banner',
      ...(error.reason ? { reason: error.reason } : {}),
    });
  }
});

// Admin: delete banner
router.delete('/:id', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const banner = await Banner.findByIdAndDelete(req.params.id);
    if (!banner) {
      return res.status(404).json({ success: false, message: 'Banner not found.' });
    }
    res.json({ success: true, message: 'Banner deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Error deleting banner', error: error.message });
  }
});

export default router;
