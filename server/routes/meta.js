import express from 'express';
import Product from '../models/Product.js';
import { isProduction } from '../config/authMode.js';

/*
 * Two honest public surfaces the GO-LIVE brief §5/§8 asked for and the app did
 * not have: an XML sitemap with REAL product rows in it (there was no
 * robots/sitemap at all — a store invisible to search engines), and a feature
 * flags endpoint so the storefront can show truth about simulated features
 * instead of pretending (brief §2: "Finish each one or hide it").
 */
const router = express.Router();

/*
 * ── /api/config/features ─────────────────────────────────────────────────
 * READ-ONLY posture booleans: no key EVER appears here; the point is that the
 * UI must be able to distinguish "configured" from "simulated" without the
 * browser guessing from environment defaults. Cached per request cycle is
 * cheap enough — this is a handful of env reads.
 */
router.get('/api/config/features', (req, res) => {
  const flag = (v) => String(v || '').toLowerCase() === 'true';
  const set = (v) => Boolean(v && !/^(your|change|test|placeholder)/i.test(String(v)));
  res.json({
    success: true,
    features: {
      /* Face shape advice: real only with a provider configured; the service
         now REFUSES in production without one (services/faceDetection.js). */
      faceDetection: (() => {
        const svc = String(process.env.FACE_DETECTION_SERVICE || 'aws').toLowerCase();
        if (svc === 'azure') return set(process.env.AZURE_FACE_API_KEY) || set(process.env.AZURE_FACE_ENDPOINT);
        if (svc === 'google') return set(process.env.GOOGLE_VISION_API_KEY);
        if (svc === 'aws') return set(process.env.AWS_ACCESS_KEY_ID);
        return false;
      })(),
      /* Try-on: the canvas page is a fit PREVIEW, never an AR try-on. It is
         only advertised as "live" when an actual provider is wired — there is
         none in this codebase yet, so honest default is false. */
      virtualTryOn: flag(process.env.VIRTUAL_TRYON_ENABLED) && set(process.env.VIRTUAL_TRYON_API_KEY),
      /* Assistant: backend answerable either way; `ai: true` means an actual
         model answers, otherwise the KNOWLEDGE-BASE (rule) responder answers —
         both are real code paths, the label is what must be honest. */
      chatbot: { enabled: flag(process.env.CHATBOT_ENABLED), ai: set(process.env.OPENAI_API_KEY) },
      speech: (() => {
        const svc = String(process.env.SPEECH_RECOGNITION_SERVICE || 'none').toLowerCase();
        return (
          svc !== 'none' &&
          (svc === 'aws' ? flag(process.env.AWS_TRANSCRIBE_ENABLED) : set(process.env.GOOGLE_SPEECH_API_KEY))
        );
      })(),
      paidAiCeilingPerHour: Number(process.env.PAID_AI_MAX_PER_HOUR || 30),
      environment: process.env.NODE_ENV || 'development',
    },
  });
});

/*
 * ── /sitemap.xml ──────────────────────────────────────────────────────────
 * Generated from the live catalogue, cached briefly. The static pages are
 * exactly the ones a crawler should know about; seller drafts, inactive rows
 * and admin paths never appear. Loc hostnames come from FRONTEND_URL so staging
 * and production each describe themselves, and unknown hosts degrade to
 * relative-quality output rather than throwing.
 */
let cache = { at: 0, xml: '' };
const TTL_MS = 10 * 60 * 1000;

const PAGES = [
  '',
  'products',
  'categories',
  'about',
  'contact',
  'faq',
  'offers',
  'shipping-policy',
  'return-policy',
  'privacy-policy',
  'terms',
];

router.get('/sitemap.xml', async (req, res) => {
  try {
    const base = String(process.env.FRONTEND_URL || `${req.protocol}://${req.get('host') || 'localhost'}`).replace(
      /\/+$/,
      ''
    );
    if (Date.now() - cache.at < TTL_MS && cache.xml) {
      res.type('application/xml').send(cache.xml);
      return;
    }
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const urls = PAGES.map((p) => `  <url><loc>${esc(`${base}/${p}`)}</loc></url>`);
    const products = await Product.find({ isActive: true })
      .select('_id title updatedAt')
      .sort({ featured: -1, updatedAt: -1 })
      .limit(4500)
      .lean();
    for (const pr of products) {
      const lastmod = pr.updatedAt ? `<lastmod>${new Date(pr.updatedAt).toISOString().slice(0, 10)}</lastmod>` : '';
      urls.push(`  <url><loc>${esc(`${base}/product/${pr._id}`)}</loc>${lastmod}</url>`);
    }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
    cache = { at: Date.now(), xml };
    res.type('application/xml').send(xml);
  } catch (e) {
    console.error('sitemap failed:', e.message);
    res.status(500).end();
  }
});

export default router;
