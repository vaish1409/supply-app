// Sends the OTP text message. OTP_PROVIDER=console prints it to the server log (development only).
// OTP_PROVIDER=msg91 uses MSG91 (needs a DLT-registered template in India): set MSG91_AUTH_KEY and MSG91_TEMPLATE_ID.
const cfg = require('./config');

async function sendOtpSms(phone10, code) {
  if (cfg.otp.provider === 'console') { console.log(`[DEV OTP] +91${phone10}: ${code}`); return; }
  if (cfg.otp.provider === 'msg91') {
    const url = new URL('https://control.msg91.com/api/v5/otp');
    url.search = new URLSearchParams({ template_id: cfg.otp.msg91Template, mobile: '91' + phone10, authkey: cfg.otp.msg91Key, otp: code, otp_expiry: '5' });
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.type === 'error') throw new Error('SMS provider rejected the request.');
    return;
  }
  throw new Error('Unknown OTP_PROVIDER');
}
module.exports = { sendOtpSms };
