require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const compression = require('compression');
const path = require('path');
const fs = require('fs');
const cfg = require('./lib/config');

// ---- Secrets: refuse weak ones in production, make a throwaway one for local development ----
const PLACEHOLDERS = ['change-this-to-a-long-random-string', 'secret', 'changeme'];
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24 || PLACEHOLDERS.includes(process.env.JWT_SECRET)) {
  if (cfg.isProd) {
    throw new Error('JWT_SECRET must be set to a long random string (24+ characters) in production.');
  }
  process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('JWT_SECRET is not set, so a temporary one is being used. Logins reset when the server restarts.');
}

if (cfg.isProd) {
  const bad = cfg.productionProblems();
  if (bad.length) throw new Error('Fix these before starting in production:\n - ' + bad.join('\n - '));
  if (cfg.otp.provider === 'console') console.warn('TEST MODE: OTP codes are only printed in this log (ALLOW_CONSOLE_OTP=true). Customers cannot receive them. Switch to OTP_PROVIDER=msg91 before going public.');
}

require('./db'); // initializes DB + seeds admin/catalog on first run

const productRoutes = require('./routes/products');
const orderRoutes = require('./routes/orders');
const trackRoutes = require('./routes/track');
const payRoutes = require('./routes/pay');
const authRoutes = require('./routes/auth');
const customerRoutes = require('./routes/customers');
const configRoutes = require('./routes/config');
const otpRoutes = require('./routes/otp');
const { adminIpGate } = require('./middleware/auth');

const storageDir = process.env.STORAGE_DIR || path.join(__dirname, '..');
const uploadsDir = path.join(storageDir, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const app = express();
app.set('query parser', 'simple'); // no nested query strings are used; skips the qs parser (which has a known DoS advisory)
app.disable('x-powered-by');
app.set('trust proxy', cfg.isProd ? 1 : false); // one proxy (Caddy / Render) in front in production

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.razorpay.com; font-src 'self'; connect-src 'self' https://lumberjack.razorpay.com https://api.razorpay.com; frame-src https://api.razorpay.com https://checkout.razorpay.com; form-action 'self'; frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
  });
  if (cfg.isProd) res.set('Strict-Transport-Security', 'max-age=15552000');
  next();
});
app.use(compression());

app.get('/healthz', (req, res) => res.json({ ok: true }));

// Razorpay webhook needs the exact raw bytes to check its signature, so it is mounted before express.json().
app.post('/api/razorpay/webhook', express.raw({ type: '*/*', limit: '200kb' }), payRoutes.webhook);

app.use(express.json({ limit: '100kb' }));

app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));
app.use('/api/config', configRoutes);
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/track', trackRoutes);
app.use('/api/pay', payRoutes.router);
app.use('/api/otp', otpRoutes);
app.use('/api/auth', adminIpGate, authRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use('/policies', require('./routes/policies'));

// Admin console: served ONLY at the secret path. It is not in /public and nothing on the storefront links to it.
app.use('/' + cfg.adminPath, adminIpGate, (req, res, next) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow, noarchive' });
  next();
}, express.static(path.join(__dirname, '..', 'admin'), { index: 'admin.html' }));
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nAllow: /\nDisallow: /track.html\n')); // never list the admin path here

// Serve the frontend. Fonts never change (cache a year); HTML/CSS/JS revalidate cheaply so deploys show up at once.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  etag: true,
  setHeaders(res, file) {
    if (/\.woff2$/.test(file)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
    else res.set('Cache-Control', 'no-cache');
  },
}));

app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || (err.code === 'LIMIT_FILE_SIZE' ? 400 : 500);
  if (status >= 500) console.error(err);
  const message = err.code === 'LIMIT_FILE_SIZE' ? 'That image is larger than 5MB.'
    : status < 500 || !cfg.isProd ? err.message : 'Something went wrong.';
  res.status(status).json({ error: message || 'Something went wrong.' });
});

module.exports = app;
