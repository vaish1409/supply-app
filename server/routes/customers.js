// Optional customer accounts: register / log in, remember delivery details, list their own requirements.
// Guests can still order without an account. Phone numbers are not OTP-verified, so an account only ever
// lists orders that were placed while logged in to it.
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { requireCustomer } = require('../middleware/customer');
const { limit } = require('../lib/ratelimit');
const O = require('../lib/orders');

const router = express.Router();

const sign = (c) => jwt.sign({ id: c.id, role: 'customer', name: c.name }, process.env.JWT_SECRET, { expiresIn: '30d' });
const profile = (c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email, org_name: c.org_name, gstin: c.gstin, address: c.address });

router.post('/register', limit({ name: 'cust-register', windowMs: 60 * 60 * 1000, max: 10 }), (req, res) => {
  const b = req.body || {};
  const name = O.clean(b.name, 100), phone = O.last10(b.phone), password = String(b.password || '');
  const gstin = O.clean(b.gstin, 15).toUpperCase();
  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (String(b.phone || '').replace(/\D/g, '').length < 10) return res.status(400).json({ error: 'Enter a phone number with at least 10 digits.' });
  if (password.length < 8) return res.status(400).json({ error: 'Choose a password with at least 8 characters.' });
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) return res.status(400).json({ error: 'GSTIN should be 15 letters and digits.' });
  if (db.prepare('SELECT id FROM customers WHERE phone = ?').get(phone)) return res.status(409).json({ error: 'An account with this phone number already exists. Try logging in.' });
  const r = db.prepare('INSERT INTO customers (name, phone, email, org_name, gstin, address, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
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
