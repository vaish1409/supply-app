// Central place for settings read from environment variables (.env locally, Render/AWS env in production).
const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };

const isProd = process.env.NODE_ENV === 'production';

module.exports = {
  isProd,
  // Default share paid up-front for "Advance + balance". Each quote can override it.
  advancePercent: Math.min(100, Math.max(1, Math.round(num(process.env.ADVANCE_PERCENT, 50)))),
  // Default GST % pre-filled on a new quote. The admin can change it per quote.
  defaultGstPercent: Math.min(50, Math.max(0, num(process.env.DEFAULT_GST_PERCENT, 0))),
  // How many days a quote stays open for approval.
  quoteValidDays: Math.max(1, Math.floor(num(process.env.QUOTE_VALID_DAYS, 7))),
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  business: {
    name: process.env.BUSINESS_NAME || 'Rana Catalogue',
    phone: process.env.BUSINESS_PHONE || '',
    email: process.env.BUSINESS_EMAIL || '',
    city: process.env.BUSINESS_CITY || '',
    address: process.env.BUSINESS_ADDRESS || '',
    gstin: process.env.BUSINESS_GSTIN || '',
  },
};
