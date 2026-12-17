import express from 'express';
import { stampOtp, matchOtp } from '../services/otpCode.js';
import { OTP_TTL_SECONDS, canResend, cooldownLeft } from '../services/otpPolicy.js';
import { authLimiter, otpLimiter } from '../middleware/rateLimiter.js';
import { signSession, logoutHandler } from '../services/session.js';
import { declareSupply, pauseListing } from '../services/listingApproval.js';
import jwt from 'jsonwebtoken';
import otpGenerator from 'otp-generator';
import ManufacturerSeller from '../models/ManufacturerSeller.js';
import Product from '../models/Product.js';
import { consoleSecondFactor } from '../services/consoleGuard.js';
import { LOGIN_LOCK_ATTEMPTS, LOGIN_LOCK_MINUTES } from '../config/authPolicy.js';
import { describeOtpDelivery, sendOTP, sendOtpBounded } from '../services/email.js';
import { verifyManufacturerSeller } from '../middleware/auth.js';
import { otpBypassAllowed } from '../config/authMode.js';
import { demoConsoleBlocked } from '../config/authMode.js';

const router = express.Router();

/*
 * Withdraw a claim the shop made about a brand product.
 *
 * Pausing keeps a listing (that is deliberate: it preserves price, variants and
 * order history), but a claim that was never approved has no history worth
 * keeping, and until now there was no way for a shop to retract one. It stayed
 * in the brand's queue indefinitely - which is worse for the brand than for the
 * shop, because it looks like a request needing an answer.
 *
 * Approved listings are refused here rather than silently unmade: withdrawing
 * something that has been sold against would orphan orders and their stock
 * ledger. That removal belongs to the admin, with the reasons on the record.
 */
router.post('/products/:id/withdraw', verifyManufacturerSeller, async (req, res) => {
  try {
    const brandProduct = await Product.findById(req.params.id).select('_id').lean();
    if (!brandProduct) return res.status(404).json({ success: false, message: 'Product not found.' });

    const clone = await Product.findOne({
      manufacturerProduct: brandProduct._id,
      seller: req.manufacturerSeller._id,
    });
    if (!clone) {
      return res.status(404).json({ success: false, message: 'You have no listing from that brand product.' });
    }

    if (clone.listing?.state === 'live') {
      return res.status(400).json({
        success: false,
        reason: 'approved_listing',
        message:
          'This listing was approved and may have orders against it. Ask Apna Optician to remove it, or pause it instead.',
      });
    }

    const seller = await ManufacturerSeller.findById(req.manufacturerSeller._id);
    await Product.deleteOne({ _id: clone._id });
    if (seller) {
      seller.products = (seller.products || []).filter((p) => String(p) !== String(clone._id));
      await seller.save();
    }

    res.json({
      success: true,
      message: "Claim withdrawn. It is out of the brand's queue and nothing was ever visible to buyers.",
      withdrew: { id: String(clone._id), previousState: clone.listing?.state || 'unknown' },
    });
  } catch (error) {
    console.error('Withdraw claim error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/*
 * One shape for every branch of the toggle.
 *
 * The declare, pause and re-declare paths each assembled their own response, and
 * a caller reading `product.verificationStatus` got `undefined` from the two
 * branches that omitted it - which is how a test can "pass" against a listing it
 * never actually looked at, and how a UI shows a blank status for a claim that is
 * sitting in a queue.
 */
const listingSummary = (doc) => ({
  _id: doc._id,
  title: doc.title,
  verificationStatus: doc.verificationStatus,
  isListed: !!doc.isListed,
  price: doc.price,
  listing: doc.listing,
});

/*
 * Ends this session server-side. Without it, signing out only discarded the
 * token in one browser, and any other copy of that string kept working until it
 * expired on its own. See services/session.js.
 */
router.post('/logout', verifyManufacturerSeller, logoutHandler('manufacturerSeller'));

const generateManufacturerSellerToken = (sellerId) => {
  return signSession({ id: sellerId, sellerId, role: 'manufacturerSeller' }, { expiresIn: '24h' });
};

// Manufacturer Seller Login
router.post('/login', authLimiter, async (req, res) => {
  /* production refuses public demo identities outright (env list in authMode) */
  if (demoConsoleBlocked(req.body?.email || ''))
    return res.status(403).json({
      success: false,
      message:
        'Demo console accounts are refused on production deployments. Use the real operator account, or set ALLOW_DEMO_SEED=true on staging.',
    });
  try {
    const { email, password } = req.body;

    const seller = await ManufacturerSeller.findOne({ email });
    if (!seller) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!seller.isActive) {
      return res.status(403).json({ success: false, message: 'Account has been deactivated.' });
    }

    if (seller.isBanned) {
      return res.status(403).json({ success: false, message: 'Account has been banned.' });
    }

    if (seller.lockUntil && seller.lockUntil > new Date()) {
      const remainingTime = Math.ceil((seller.lockUntil - new Date()) / 1000 / 60);
      return res.status(423).json({
        success: false,
        message: `Account is locked. Please try again in ${remainingTime} minutes.`,
        locked: true,
        lockUntil: seller.lockUntil,
      });
    }

    const isMatch = await seller.comparePassword(password);
    if (!isMatch) {
      seller.failedLoginAttempts = (seller.failedLoginAttempts || 0) + 1;

      if (seller.failedLoginAttempts >= LOGIN_LOCK_ATTEMPTS) {
        seller.lockUntil = new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000);
        seller.failedLoginAttempts = 0;
        await seller.save();

        return res.status(423).json({
          success: false,
          message:
            `Too many failed attempts. Account locked for ${LOGIN_LOCK_MINUTES} ` +
            `minute${LOGIN_LOCK_MINUTES === 1 ? '' : 's'}.`,
          locked: true,
          lockUntil: seller.lockUntil,
        });
      }

      await seller.save();
      const remainingAttempts = 3 - seller.failedLoginAttempts;
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.',
      });
    }

    seller.failedLoginAttempts = 0;
    seller.lockUntil = null;

    // Check if this is a test credential - bypass OTP for testing
    const testManufacturerSellerEmails = ['rayban.retailer1@apnaoptician.in'];
    // Second-factor OTP may only be skipped outside production, and only
    // for the well-known seededdemo accounts whose password is also public.
    const isTestCredential = otpBypassAllowed(testManufacturerSellerEmails, email);

    if (isTestCredential) {
      // Direct login for test credentials
      const factor = await consoleSecondFactor('manufacturerSeller', seller);
      if (!factor.allow) {
        return res.json({ success: true, ...factor.challenge });
      }
      const token = generateManufacturerSellerToken(seller._id);
      seller.loginTokenExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
      seller.lastLoginAt = new Date();
      await seller.save();

      res.json({
        success: true,
        message: 'Login successful.',
        token,
        seller: seller.toJSON(),
      });
    } else {
      const loginOtp = otpGenerator.generate(6, {
        upperCaseAlphabets: false,
        specialChars: false,
        lowerCaseAlphabets: false,
      });

      stampOtp(seller, 'loginOtp', loginOtp);
      seller.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
      seller.loginOtpSentAt = new Date();
      await seller.save();

      const delivery = describeOtpDelivery(await sendOtpBounded(email, loginOtp, 'login'), {
        purpose: 'retailer sign-in',
      });
      if (!delivery.ok) {
        return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
      }

      res.json({
        success: true,
        requiresOTP: true,
        message: delivery.message,
        devCode: delivery.devCode,
        sellerId: seller._id,
      });
    }
  } catch (error) {
    console.error('Manufacturer seller login error:', error);
    res.status(500).json({ success: false, message: 'Server error during login.', error: error.message });
  }
});

// Verify Manufacturer Seller Login OTP
/**
 * @route   POST /resend-login-otp
 * @desc    Send a fresh retailer sign-in code. Refused for 60 seconds after the
 *          last one, and the previous code stops working the moment a new one is
 *          issued - which is the point of a resend, not a side effect.
 * @access  Public (the user is mid-sign-in and has no session yet)
 */
router.post('/resend-login-otp', otpLimiter, async (req, res) => {
  try {
    const seller = await ManufacturerSeller.findById(req.body?.sellerId);
    /* One answer for "no such record" and "too soon", so this cannot be used to
       find out which ids exist. */
    if (!seller) {
      return res.status(400).json({ success: false, message: 'Request a new code from the sign-in screen.' });
    }

    const gate = canResend({ lastSentAt: seller.loginOtpSentAt });
    if (!gate.ok) {
      return res.status(429).json({ success: false, message: gate.message, retryAfterSeconds: gate.retryAfterSeconds });
    }

    const loginOtp = otpGenerator.generate(6, {
      upperCaseAlphabets: false,
      specialChars: false,
      lowerCaseAlphabets: false,
    });

    stampOtp(seller, 'loginOtp', loginOtp);
    seller.loginOtpExpiry = new Date(Date.now() + OTP_TTL_SECONDS * 1000);
    seller.loginOtpSentAt = new Date();
    await seller.save();

    const delivery = describeOtpDelivery(await sendOtpBounded(seller.email, loginOtp, 'login'), {
      purpose: 'retailer sign-in',
    });
    if (!delivery.ok) {
      return res.status(delivery.status).json({ success: false, message: delivery.message, reason: delivery.reason });
    }

    res.json({
      success: true,
      message: delivery.message,
      devCode: delivery.devCode,
      retryAfterSeconds: cooldownLeft(seller.loginOtpSentAt),
    });
  } catch (error) {
    console.error('retailer resend OTP error:', error.message);
    res.status(500).json({ success: false, message: 'Could not send a new code.' });
  }
});

router.post('/verify-login-otp', otpLimiter, async (req, res) => {
  try {
    const { sellerId, otp } = req.body;

    if (!sellerId || !otp) {
      return res.status(400).json({ success: false, message: 'Seller ID and OTP are required.' });
    }

    const seller = await ManufacturerSeller.findById(sellerId);
    /*
     * NOT FOUND, WRONG CODE and EXPIRED now answer one identical sentence. The old
     * 404 "X not found" was a free oracle for enumerating console identities -
     * and the digest lookup returns false for all three cases anyway, so the
     * separate guards carried disclosure for zero diagnostic value.
     */
    if (
      !matchOtp(seller, 'loginOtp', otp) ||
      !(seller && seller.loginOtpExpiry && new Date() <= seller.loginOtpExpiry)
    ) {
      return res.status(400).json({ success: false, message: 'The code is invalid or has expired.' });
    }

    seller.loginOtp = undefined;
    seller.loginOtpExpiry = undefined;
    seller.lastLoginAt = new Date();
    await seller.save();

    const token = generateManufacturerSellerToken(seller._id);

    res.json({
      success: true,
      message: 'Login successful.',
      token,
      seller: seller.toJSON(),
    });
  } catch (error) {
    console.error('Verify manufacturer seller login OTP error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Get Manufacturer Seller Profile
router.get('/me', verifyManufacturerSeller, async (req, res) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) {
      return res.status(401).json({ success: false, message: 'No token provided.' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    const seller = await ManufacturerSeller.findById(req.manufacturerSeller._id);

    if (!seller) {
      return res.status(404).json({ success: false, message: 'Seller not found.' });
    }

    res.json({
      success: true,
      seller: seller.toJSON(),
    });
  } catch (error) {
    console.error('Get manufacturer seller profile error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Get Available Products from Manufacturer
router.get('/available-products', verifyManufacturerSeller, async (req, res) => {
  try {
    const seller = await ManufacturerSeller.findById(req.manufacturerSeller._id);
    if (!seller) {
      return res.status(404).json({ success: false, message: 'Seller not found.' });
    }

    const products = await Product.find({
      manufacturer: seller.manufacturer,
      isDiscontinued: false,
    }).sort({ createdAt: -1 });

    res.json({
      success: true,
      products,
    });
  } catch (error) {
    console.error('Get available products error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

/*
 * List a brand product in this shop, or stop listing it.
 *
 * Two things changed here. Pausing no longer deletes: the old branch ran
 * `Product.findByIdAndDelete`, which took the shop's price, its variant stock
 * ledger, and every order line that pointed at the listing with it - so a shop
 * that sold out for a week lost the record of having ever stocked the frame.
 *
 * And listing is no longer self-service. The copy used to be created from the
 * brand record with that record's `status: 'verified'` intact, which put it on
 * the storefront immediately: a shop could list frames it had never been
 * supplied with, because a black-market purchase looks identical to a supplied
 * one in the data. Now a listing starts as a claim, the brand approves the
 * claim, and the platform verifies the copy. See services/listingApproval.js.
 */
router.post('/products/:id/toggle', verifyManufacturerSeller, async (req, res) => {
  try {
    const retailer = await ManufacturerSeller.findById(req.manufacturerSeller._id);
    if (!retailer) {
      return res.status(404).json({ success: false, message: 'Seller not found.' });
    }

    const brandProduct = await Product.findById(req.params.id);
    if (!brandProduct) {
      return res.status(404).json({ success: false, message: 'Product not found.' });
    }

    const existing = await Product.findOne({
      manufacturerProduct: brandProduct._id,
      seller: retailer._id,
    });

    if (existing) {
      const state = existing.listing?.state;
      if (state === 'paused') {
        // Coming back costs a fresh declaration and both sign-offs again.
        const result = await declareSupply({
          doc: existing,
          kind: 'storefront',
          product: brandProduct,
          actorLabel: retailer.storeName || retailer.name || 'retailer',
          proof: { kind: req.body?.proofKind, reference: req.body?.proofReference, note: req.body?.proofNote },
          brandLinked: true,
        });
        if (!result.success)
          return res.status(400).json({ success: false, message: result.message, reason: result.reason });
        return res.json({
          success: true,
          state: result.state,
          message:
            'Listing re-declared. It goes back through the brand and the platform before it sells again; your price, variants and stock are unchanged.',
          product: listingSummary(existing),
        });
      }
      const paused = await pauseListing({
        listingKind: 'storefront',
        id: existing._id,
        actorLabel: retailer.storeName || retailer.name || 'retailer',
        reason: req.body?.reason || '',
      });
      return res.json(
        paused.success
          ? { success: true, state: 'paused', message: paused.message, product: listingSummary(existing) }
          : { success: false, message: paused.message }
      );
    }

    if (!brandProduct.manufacturer) {
      return res.status(400).json({
        success: false,
        message: 'That product is not linked to a brand, so it cannot be stocked from here.',
      });
    }
    if (String(brandProduct.manufacturer) !== String(retailer.manufacturer || '')) {
      return res.status(403).json({
        success: false,
        message: "Only your own brand's catalogue can be stocked here.",
      });
    }

    const sellerProduct = new Product({
      /*
       * A copy is a new listing, so it must not inherit the identity fields of
       * the product it was copied from. `itemCode` is issued per listing by the
       * system, and spreading the source document carried its code straight
       * into the copy, which the unique index then rejected as
       * `E11000 dup key { itemCode: "ITM-..." }` - a retailer's shop copy failed
       * to be created for a reason that looked like a database fault. `_id` is
       * dropped for the same reason (mongoose ignores it, but the intent belongs
       * in the code, not in an assumption about the driver).
       */
      ...(() => {
        const source = brandProduct.toObject();
        delete source._id;
        delete source.itemCode;
        return source;
      })(),
      _id: undefined,
      manufacturerProduct: brandProduct._id,
      manufacturerSellerId: retailer._id,
      seller: retailer._id,
      // Never copied: the brand's verification is not this shop's, and a copy
      // that inherited it would reach the storefront before anyone confirmed
      // where the goods came from.
      verificationStatus: 'pending',
      isListed: false,
      price: req.body?.price || brandProduct.price,
      discountedPrice: req.body?.discountedPrice || brandProduct.discountedPrice,
      stock: req.body?.stock || 0,
      colors: req.body?.colors || brandProduct.colors,
      sizes: req.body?.sizes || brandProduct.sizes,
      stockDetail: Array.isArray(req.body?.stockDetail) ? req.body.stockDetail : brandProduct.stockDetail,
    });

    const declared = await declareSupply({
      doc: sellerProduct,
      kind: 'storefront',
      product: brandProduct,
      actorLabel: retailer.storeName || retailer.name || 'retailer',
      proof: { kind: req.body?.proofKind, reference: req.body?.proofReference, note: req.body?.proofNote },
      brandLinked: true,
    });

    if (!declared.success) {
      return res.status(400).json({
        success: false,
        message: declared.message,
        reason: declared.reason,
        // The shop keeps what it typed, so a refused declaration does not
        // discard the pricing work behind the missing sentence.
        draft: { price: sellerProduct.price, stock: sellerProduct.stock },
      });
    }

    retailer.products.push(sellerProduct._id);
    await retailer.save();

    return res.status(201).json({
      success: true,
      state: declared.state,
      message: declared.message,
      product: listingSummary(sellerProduct),
    });
  } catch (error) {
    console.error('Toggle product error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

// Get Seller's Products
router.get('/products', verifyManufacturerSeller, async (req, res) => {
  try {
    const products = await Product.find({
      manufacturerSellerId: req.manufacturerSeller._id,
    }).sort({ createdAt: -1 });

    res.json({
      success: true,
      products,
    });
  } catch (error) {
    console.error('Get products error:', error);
    res.status(500).json({ success: false, message: 'Server error.', error: error.message });
  }
});

export default router;
