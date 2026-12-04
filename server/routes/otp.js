const express = require('express');
const otp = require('../lib/otp');
const { normalizePhone } = require('../lib/phone');
const { limit } = require('../lib/ratelimit');

const router = express.Router();
const fail = (status, message) => Object.assign(new Error(message), { status });

router.post('/send', limit({ name: 'otp-send', windowMs: 60 * 60 * 1000, max: 12, message: 'Too many code requests from this connection. Try again later.' }), async (req, res, next) => { // Express 4 does not catch errors thrown in async handlers, so forward them
  try {
    const phone = normalizePhone(req.body && req.body.phone), purpose = req.body && req.body.purpose;
    if (!phone) throw fail(400, 'Enter a valid 10-digit Indian mobile number.');
    if (!otp.PURPOSES.includes(purpose)) throw fail(400, 'Invalid request.');
    res.json(await otp.issue(phone, purpose));
  } catch (e) { next(e); }
});

router.post('/verify', limit({ name: 'otp-verify', windowMs: 15 * 60 * 1000, max: 30, message: 'Too many attempts. Try again later.' }), (req, res) => {
  const phone = normalizePhone(req.body && req.body.phone), purpose = req.body && req.body.purpose, code = String((req.body && req.body.code) || '');
  if (!phone || !otp.PURPOSES.includes(purpose) || !/^\d{6}$/.test(code)) throw fail(400, 'Enter the 6-digit code.');
  res.json({ verification_id: otp.check(phone, purpose, code) });
});
module.exports = router;
