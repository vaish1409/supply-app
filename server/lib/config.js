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
  // The admin console is served ONLY at /<ADMIN_PATH>; nothing on the storefront links to it.
  adminPath: (process.env.ADMIN_PATH || (isProd ? '' : 'admin-dev')).replace(/^\/+|\/+$/g, ''),
  adminIps: (process.env.ADMIN_IP_ALLOWLIST || '').split(',').map((x) => x.trim()).filter(Boolean),
  otp: { provider: process.env.OTP_PROVIDER || 'console', msg91Key: process.env.MSG91_AUTH_KEY || '', msg91Template: process.env.MSG91_TEMPLATE_ID || '' },
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  business: {
    name: process.env.BUSINESS_NAME || 'Rana Catalogue',
    phone: process.env.BUSINESS_PHONE || '',
    email: process.env.BUSINESS_EMAIL || '',
    city: process.env.BUSINESS_CITY || '',
    address: process.env.BUSINESS_ADDRESS || '',
    gstin: process.env.BUSINESS_GSTIN || '',
    reviewed: process.env.POLICIES_REVIEWED === 'true',
  },
};

// Things that must be right before real customers and real money are involved.
module.exports.productionProblems = () => {
  const c = module.exports, bad = [];
  if (!/^[a-z0-9-]{12,}$/.test(c.adminPath) || /change/.test(c.adminPath)) bad.push('ADMIN_PATH must be 12+ characters of a-z, 0-9 and - (a secret URL segment, not the example)');
  if (c.otp.provider === 'console' && process.env.ALLOW_CONSOLE_OTP !== 'true') bad.push('OTP_PROVIDER=console only prints codes to the server log, so real customers could never receive them. Use msg91 (or, for a private test run before SMS approval, set ALLOW_CONSOLE_OTP=true)');
  if (c.otp.provider === 'msg91' && (!c.otp.msg91Key || !c.otp.msg91Template)) bad.push('MSG91_AUTH_KEY and MSG91_TEMPLATE_ID are required for OTP_PROVIDER=msg91');
  if (!/^https:\/\//.test(c.publicUrl)) bad.push('PUBLIC_URL must start with https://');
  if (!process.env.STORAGE_DIR) bad.push('STORAGE_DIR must be set (e.g. /var/lib/rana) so data survives redeploys');
  if (process.env.RAZORPAY_KEY_ID && !process.env.RAZORPAY_WEBHOOK_SECRET) bad.push('RAZORPAY_WEBHOOK_SECRET is required when Razorpay keys are set');
  return bad;
};
