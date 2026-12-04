// Optional email alerts to the shop owner (new requirement, quote approved, payment received).
// Does nothing unless SMTP_HOST and NOTIFY_EMAIL_TO are set. On AWS, SES SMTP credentials work here.
let transporter = null;

const enabled = () => Boolean(process.env.SMTP_HOST && process.env.NOTIFY_EMAIL_TO);

async function notify(subject, text) {
  if (!enabled()) return;
  try {
    if (!transporter) {
      const port = parseInt(process.env.SMTP_PORT, 10) || 587;
      transporter = require('nodemailer').createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
      });
    }
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER || process.env.NOTIFY_EMAIL_TO,
      to: process.env.NOTIFY_EMAIL_TO,
      subject,
      text,
    });
  } catch (e) {
    console.error('Email alert failed:', e.message);
  }
}

module.exports = { notify, enabled };
