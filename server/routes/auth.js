const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { limit } = require('../lib/ratelimit');

const router = express.Router();

router.post('/login', limit({ name: 'admin-login', windowMs: 15 * 60 * 1000, max: 15, message: 'Too many login attempts. Please wait 15 minutes and try again.' }), (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password required.' });

  const admin = db.prepare('SELECT * FROM admins WHERE username = ?').get(String(username));
  if (!admin || !bcrypt.compareSync(String(password), admin.password_hash)) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }

  const token = jwt.sign({ id: admin.id, username: admin.username, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '12h' });
  res.json({ token, username: admin.username });
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({ username: req.admin.username });
});

router.post('/change-password', requireAdmin, limit({ name: 'admin-pw', windowMs: 15 * 60 * 1000, max: 10 }), (req, res) => {
  const { current_password, new_password } = req.body || {};
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(req.admin.id);
  if (!admin || !bcrypt.compareSync(String(current_password || ''), admin.password_hash)) {
    return res.status(400).json({ error: 'Your current password is not correct.' });
  }
  if (typeof new_password !== 'string' || new_password.length < 8) return res.status(400).json({ error: 'The new password needs at least 8 characters.' });
  if (new_password === current_password) return res.status(400).json({ error: 'Choose a password different from the current one.' });
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(new_password, 10), admin.id);
  res.json({ ok: true });
});

module.exports = router;
