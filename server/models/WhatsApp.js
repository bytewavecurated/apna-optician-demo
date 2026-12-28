import mongoose from 'mongoose';

const settings = new mongoose.Schema({
  key: { type: String, default: 'main', unique: true },
  enabled: { type: Boolean, default: false },
  statuses: { type: [String], default: ['confirmed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'] },
  // Twilio Content SIDs of approved templates, by order status.
  templates: { type: Map, of: String, default: {} },
});

const log = new mongoose.Schema({
  to: String,
  status: String,
  order: String,
  ok: Boolean,
  error: String,
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 90 },
});

export const WhatsAppSettings = mongoose.model('WhatsAppSettings', settings);
export const WhatsAppLog = mongoose.model('WhatsAppLog', log);
