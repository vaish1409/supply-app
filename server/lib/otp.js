// Mobile OTP. A code proves the person controls the number; the proof (verification_id) is single-use,
// bound to the number and the purpose, and expires 15 minutes after verification.
const crypto = require('crypto');
const db = require('../db');
const sms = require('./sms');
const { mask } = require('./phone');

const TTL = 5 * 60 * 1000, COOLDOWN = 30 * 1000, PER_HOUR = 5, MAX_ATTEMPTS = 5;
const PURPOSES = ['register', 'order', 'lookup', 'reset'];
const hash = (phone, purpose, code) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`${phone}|${purpose}|${code}`).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

async function issue(phone, purpose) {
  const now = Date.now();
  const recent = db.prepare('SELECT created_at FROM otps WHERE phone = ? AND purpose = ? AND created_at > ? ORDER BY created_at DESC').all(phone, purpose, now - 3600e3);
  if (recent.length >= PER_HOUR) throw fail(429, 'Too many codes requested for this number. Try again in an hour.');
  if (recent.length && now - recent[0].created_at < COOLDOWN) throw fail(429, 'Please wait 30 seconds before asking for another code.');
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0'), id = crypto.randomUUID();
  db.prepare('INSERT INTO otps (id, phone, purpose, code_hash, expires_at, created_at) VALUES (?,?,?,?,?,?)').run(id, phone, purpose, hash(phone, purpose, code), now + TTL, now);
  try { await sms.sendOtpSms(phone, code); }
  catch (e) { db.prepare('DELETE FROM otps WHERE id = ?').run(id); console.error('SMS failed:', e.message); throw fail(502, 'We could not send the SMS. Please try again.'); }
  return { sent_to: mask(phone), expires_in: TTL / 1000, resend_in: COOLDOWN / 1000 };
}

function check(phone, purpose, code) {
  const row = db.prepare('SELECT * FROM otps WHERE phone = ? AND purpose = ? AND verified_at IS NULL ORDER BY created_at DESC LIMIT 1').get(phone, purpose);
  if (!row || row.expires_at < Date.now()) throw fail(400, 'That code has expired. Request a new one.');
  if (row.attempts >= MAX_ATTEMPTS) throw fail(429, 'Too many wrong attempts. Request a new code.');
  const a = Buffer.from(hash(phone, purpose, String(code))), b = Buffer.from(row.code_hash);
  if (!crypto.timingSafeEqual(a, b)) { db.prepare('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(row.id); throw fail(400, 'Incorrect code.'); }
  db.prepare('UPDATE otps SET verified_at = ? WHERE id = ?').run(Date.now(), row.id);
  return row.id;
}

/** Atomically spend a verified proof. Returns true once, false afterwards or if it is for another number/purpose. */
const consume = (id, phone, purpose) => db.prepare(
  'UPDATE otps SET used_at = ? WHERE id = ? AND phone = ? AND purpose = ? AND verified_at IS NOT NULL AND used_at IS NULL AND verified_at > ?'
).run(Date.now(), String(id || ''), phone, purpose, Date.now() - 15 * 60e3).changes === 1;

module.exports = { issue, check, consume, PURPOSES };
