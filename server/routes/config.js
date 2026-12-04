const express = require('express');
const cfg = require('../lib/config');
const rz = require('../lib/razorpay');
const notify = require('../lib/notify');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Public, safe to expose: lets the storefront know whether online payment is available and what to show in the footer.
router.get('/', (req, res) => {
  res.json({
    razorpay: { enabled: rz.enabled(), mode: rz.mode() },
    advance_percent: cfg.advancePercent,
    default_gst_percent: cfg.defaultGstPercent,
    quote_valid_days: cfg.quoteValidDays,
    business: cfg.business,
  });
});

// Admin: what is and is not set up, for the Settings tab.
router.get('/admin', requireAdmin, (req, res) => {
  const base = cfg.publicUrl || `${req.protocol}://${req.get('host')}`;
  res.json({
    razorpay: { enabled: rz.enabled(), mode: rz.mode(), webhook_configured: rz.webhookConfigured() },
    webhook_url: `${base}/api/razorpay/webhook`,
    public_url: base,
    email_alerts: notify.enabled(),
    otp_provider: cfg.otp.provider,
    production: cfg.isProd,
  });
});

module.exports = router;
