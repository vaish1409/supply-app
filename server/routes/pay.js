// Online payment with Razorpay, only after a quote has been approved.
//   POST /api/pay/create  -> makes a Razorpay order for the amount currently due
//   POST /api/pay/verify  -> checks the signature Razorpay Checkout returns in the browser
//   POST /api/razorpay/webhook -> Razorpay's server-to-server confirmation (covers closed tabs / bad networks)
const express = require('express');
const db = require('../db');
const cfg = require('../lib/config');
const rz = require('../lib/razorpay');
const O = require('../lib/orders');
const { limit } = require('../lib/ratelimit');
const { notify } = require('../lib/notify');

const router = express.Router();
router.use(limit({ name: 'pay', windowMs: 15 * 60 * 1000, max: 60 }));

const PURPOSE_LABEL = { full: 'Full payment', advance: 'Advance payment', balance: 'Balance payment' };
const NOT_FOUND = "We couldn't find a requirement with those details.";

function load(req, res) {
  const b = req.body || {};
  const order = O.getByReq(b.req);
  if (!O.authorize(order, { token: b.token, phone: b.phone })) { res.status(404).json({ error: NOT_FOUND }); return null; }
  return order;
}

router.post('/create', async (req, res) => {
  if (!rz.enabled()) return res.status(503).json({ error: 'Online payment is not set up yet. Please contact us or choose cash on delivery.' });
  const order = load(req, res); if (!order) return;
  const due = O.dueNow(order);
  if (!due) return res.status(400).json({ error: 'Nothing is due online for this requirement right now.' });

  try {
    const count = db.prepare('SELECT COUNT(*) AS c FROM payments WHERE order_id = ?').get(order.id).c;
    const rpOrder = await rz.getClient().orders.create({
      amount: Math.round(due.amount * 100), // paise
      currency: 'INR',
      receipt: `${order.requisition_no}-${count + 1}`.slice(0, 40),
      notes: { requisition_no: order.requisition_no, purpose: due.purpose },
    });
    db.prepare("INSERT INTO payments (order_id, kind, purpose, amount, status, razorpay_order_id) VALUES (?, 'online', ?, ?, 'created', ?)")
      .run(order.id, due.purpose, due.amount, rpOrder.id);
    res.json({
      key_id: rz.keyId(), mode: rz.mode(),
      razorpay_order_id: rpOrder.id, amount: rpOrder.amount, currency: rpOrder.currency,
      name: cfg.business.name, description: `${order.requisition_no} · ${PURPOSE_LABEL[due.purpose]}`,
      prefill: { name: order.contact_name, contact: order.phone },
      purpose: due.purpose,
    });
  } catch (e) {
    console.error('Razorpay order failed:', e.error ? JSON.stringify(e.error) : e.message);
    res.status(502).json({ error: 'We could not start the payment. Please try again in a moment.' });
  }
});

router.post('/verify', (req, res) => {
  if (!rz.enabled()) return res.status(503).json({ error: 'Online payment is not set up.' });
  const order = load(req, res); if (!order) return;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  const row = db.prepare('SELECT * FROM payments WHERE razorpay_order_id = ? AND order_id = ?').get(String(razorpay_order_id || ''), order.id);
  if (!row) return res.status(404).json({ error: 'We could not match this payment to your requirement.' });
  if (!rz.verifyCheckoutSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return res.status(400).json({ error: 'Payment verification failed. If money was taken, it will be matched automatically or refunded.' });
  }
  const r = O.markPaid(row.id, razorpay_payment_id);
  if (r.newlyPaid) notify(`Payment received: ${order.requisition_no}`, `₹${row.amount} (${row.purpose}) paid online by ${order.contact_name} (${order.phone}).\nOrder status: ${r.order.status}.`);
  res.json(O.publicView(r.order));
});

/** Mounted separately in app.js with express.raw(), because the signature is over the exact raw bytes. */
function webhook(req, res) {
  if (!rz.webhookConfigured()) return res.status(503).json({ error: 'Webhook secret is not configured.' });
  if (!Buffer.isBuffer(req.body) || !rz.verifyWebhookSignature(req.body, req.get('x-razorpay-signature'))) {
    return res.status(400).json({ error: 'Invalid signature.' });
  }
  let evt;
  try { evt = JSON.parse(req.body.toString('utf8')); } catch (e) { return res.status(400).json({ error: 'Bad payload.' }); }

  const payload = evt.payload || {};
  const pay = payload.payment && payload.payment.entity;
  const ord = payload.order && payload.order.entity;
  const rpOrderId = (pay && pay.order_id) || (ord && ord.id);
  const row = rpOrderId ? db.prepare('SELECT * FROM payments WHERE razorpay_order_id = ?').get(rpOrderId) : null;
  if (!row) return res.json({ ok: true, ignored: 'unknown order' });

  if (evt.event === 'payment.captured' || evt.event === 'order.paid') {
    const paidPaise = pay ? pay.amount : ord && ord.amount_paid;
    if (paidPaise !== Math.round(row.amount * 100)) {
      console.error(`Webhook amount mismatch for ${rpOrderId}: got ${paidPaise}, expected ${Math.round(row.amount * 100)}`);
      return res.json({ ok: true, ignored: 'amount mismatch' });
    }
    const r = O.markPaid(row.id, pay && pay.id);
    if (r && r.newlyPaid) notify(`Payment received: ${r.order.requisition_no}`, `₹${row.amount} (${row.purpose}) paid online.\nOrder status: ${r.order.status}.`);
  }
  res.json({ ok: true });
}

module.exports = { router, webhook };
