// Optional customer accounts: register / log in, remember delivery details, list their own requirements.
// Registration needs a mobile OTP, so every account has a verified number. Guests can still order (each order is OTP-verified too).
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { requireCustomer } = require('../middleware/customer');
const { requireAdmin } = require('../middleware/auth');
const otp = require('../lib/otp');
const { normalizePhone } = require('../lib/phone');
const { limit } = require('../lib/ratelimit');
const O = require('../lib/orders');

const router = express.Router();

const sign = (c) => jwt.sign({ id: c.id, role: 'customer', name: c.name }, process.env.JWT_SECRET, { expiresIn: '30d' });
const profile = (c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email, org_name: c.org_name, gstin: c.gstin, address: c.address });

router.post('/register', limit({ name: 'cust-register', windowMs: 60 * 60 * 1000, max: 10 }), (req, res) => {
  const b = req.body || {};
  const name = O.clean(b.name, 100), phone = normalizePhone(b.phone), password = String(b.password || '');
  const gstin = O.clean(b.gstin, 15).toUpperCase();
  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (!phone) return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
  if (password.length < 8) return res.status(400).json({ error: 'Choose a password with at least 8 characters.' });
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) return res.status(400).json({ error: 'GSTIN should be 15 letters and digits.' });
  if (db.prepare('SELECT id FROM customers WHERE phone = ?').get(phone)) return res.status(409).json({ error: 'An account with this phone number already exists. Try logging in.' });
  if (!otp.consume(b.verification_id, phone, 'register')) return res.status(403).json({ error: 'Please verify your mobile number with the code we send you.' });
  const r = db.prepare("INSERT INTO customers (name, phone, email, org_name, gstin, address, password_hash, phone_verified_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))")
    .run(name, phone, O.clean(b.email, 120), O.clean(b.org_name, 150), gstin, O.clean(b.address, 500), bcrypt.hashSync(password, 10));
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(r.lastInsertRowid);
  res.status(201).json({ token: sign(c), customer: profile(c) });
});

router.post('/login', limit({ name: 'cust-login', windowMs: 15 * 60 * 1000, max: 20, message: 'Too many login attempts. Please wait 15 minutes and try again.' }), (req, res) => {
  const phone = O.last10(req.body && req.body.phone), password = String((req.body && req.body.password) || '');
  const c = phone.length === 10 ? db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone) : null;
  if (!c || !bcrypt.compareSync(password, c.password_hash)) return res.status(401).json({ error: 'Incorrect phone number or password.' });
  res.json({ token: sign(c), customer: profile(c) });
});

router.post('/reset', limit({ name: 'cust-reset', windowMs: 60 * 60 * 1000, max: 10 }), (req, res) => {
  const phone = normalizePhone(req.body && req.body.phone), password = String((req.body && req.body.password) || '');
  if (password.length < 8) return res.status(400).json({ error: 'Choose a password with at least 8 characters.' });
  const c = phone ? db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone) : null;
  if (!c || !otp.consume(req.body.verification_id, phone, 'reset')) return res.status(403).json({ error: 'Please verify your mobile number first.' });
  db.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 10), c.id);
  res.json({ ok: true });
});

// Admin: customer list with order counts.
router.get('/', requireAdmin, (req, res) => {
  res.json(db.prepare(`SELECT c.id, c.name, c.phone, c.org_name, c.email, c.created_at, COUNT(o.id) AS orders
    FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id ORDER BY c.id DESC LIMIT 500`).all());
});

router.get('/me', requireCustomer, (req, res) => {
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.customer.id);
  if (!c) return res.status(401).json({ error: 'Please log in again.' });
  const orders = db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC LIMIT 200').all(c.id).map((r) => {
    const o = O.parse(r);
    return { requisition_no: o.requisition_no, status: o.status, payment_status: o.payment_status, total: o.quote ? o.quote.total : o.total,
      quoted: Boolean(o.quote), item_count: o.items.length, created_at: o.created_at, access_token: o.access_token };
  });
  res.json({ customer: profile(c), orders });
});

router.put('/me', requireCustomer, (req, res) => {
  const b = req.body || {};
  const gstin = O.clean(b.gstin, 15).toUpperCase();
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) return res.status(400).json({ error: 'GSTIN should be 15 letters and digits.' });
  const name = O.clean(b.name, 100);
  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  db.prepare('UPDATE customers SET name = ?, email = ?, org_name = ?, gstin = ?, address = ? WHERE id = ?')
    .run(name, O.clean(b.email, 120), O.clean(b.org_name, 150), gstin, O.clean(b.address, 500), req.customer.id);
  res.json({ customer: profile(db.prepare('SELECT * FROM customers WHERE id = ?').get(req.customer.id)) });
});

module.exports = router;
