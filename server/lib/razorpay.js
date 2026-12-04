// Razorpay wiring in one place. Keys come from RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET.
// Test keys start with "rzp_test_", live keys with "rzp_live_".
const crypto = require('crypto');

let client = null;

const keyId = () => process.env.RAZORPAY_KEY_ID || '';
const keySecret = () => process.env.RAZORPAY_KEY_SECRET || '';
const webhookSecret = () => process.env.RAZORPAY_WEBHOOK_SECRET || '';

const enabled = () => Boolean(keyId() && keySecret());
const mode = () => (!enabled() ? 'off' : keyId().startsWith('rzp_live_') ? 'live' : 'test');

function getClient() {
  if (client) return client;
  if (!enabled()) return null;
  const Razorpay = require('razorpay');
  client = new Razorpay({ key_id: keyId(), key_secret: keySecret() });
  return client;
}
// Lets automated tests swap in a fake client so no real network call is made.
function setClientForTests(fake) { client = fake; }

const safeEqualHex = (a, b) => {
  const A = Buffer.from(String(a || ''), 'utf8'), B = Buffer.from(String(b || ''), 'utf8');
  return A.length === B.length && crypto.timingSafeEqual(A, B);
};

// Signature Razorpay Checkout returns to the browser: HMAC_SHA256(order_id + "|" + payment_id, key_secret)
function verifyCheckoutSignature(orderId, paymentId, signature) {
  const expected = crypto.createHmac('sha256', keySecret()).update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqualHex(expected, signature);
}

// Signature on webhook calls: HMAC_SHA256(raw request body, webhook secret) in X-Razorpay-Signature
function verifyWebhookSignature(rawBody, signature) {
  const secret = webhookSecret();
  if (!secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}

module.exports = { enabled, mode, keyId, webhookConfigured: () => Boolean(webhookSecret()), getClient, setClientForTests, verifyCheckoutSignature, verifyWebhookSignature };
