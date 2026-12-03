// Customer-facing: look up a requirement, approve / question / cancel the quote.
// A customer proves it is theirs with the secret link token, or with REQ number + the phone they ordered with.
const express = require('express');
const db = require('../db');
const { limit } = require('../lib/ratelimit');
const { notify } = require('../lib/notify');
const rz = require('../lib/razorpay');
const O = require('../lib/orders');

const router = express.Router();
router.use(limit({ name: 'track', windowMs: 15 * 60 * 1000, max: 120 }));

const NOT_FOUND = "We couldn't find a requirement with those details. Check the number and the phone you ordered with.";

function load(req, res) {
  const b = req.body || {};
  const order = O.getByReq(b.req);
  if (!O.authorize(order, { token: b.token, phone: b.phone })) {
    res.status(404).json({ error: NOT_FOUND });
    return null;
  }
  return order;
}
const touch = (id, sql, ...args) => db.prepare(`UPDATE orders SET ${sql}, updated_at = datetime('now') WHERE id = ?`).run(...args, id);

router.post('/lookup', (req, res) => {
  const order = load(req, res); if (!order) return;
  res.json(O.publicView(order));
});

router.post('/approve', (req, res) => {
  const order = load(req, res); if (!order) return;
  if (order.status !== 'quoted' || !order.quote) return res.status(409).json({ error: 'There is no quote waiting for your approval.' });
  if (O.quoteExpired(order.quote)) return res.status(409).json({ error: 'This quote has expired. Please contact us and we will send a fresh one.' });
  const method = O.METHODS.includes(req.body.payment_method) ? req.body.payment_method : order.payment_method;
  if (method !== 'cod' && !rz.enabled()) return res.status(400).json({ error: 'Online payment is not available right now. Please choose cash on delivery or contact us.' });

  touch(order.id, "payment_method = ?, status = ?, approved_at = datetime('now')", method, method === 'cod' ? 'confirmed' : 'approved');
  const fresh = O.recompute(order.id);
  notify(`Quote approved: ${order.requisition_no}`, `${order.contact_name} (${order.phone}) approved the quote of ₹${order.quote.total}.\nPayment: ${method}.\nStatus: ${fresh.status}.`);
  res.json(O.publicView(fresh));
});

router.post('/changes', (req, res) => {
  const order = load(req, res); if (!order) return;
  if (order.status !== 'quoted') return res.status(409).json({ error: 'There is no quote open for changes.' });
  const message = O.clean(req.body.message, 1000);
  if (!message) return res.status(400).json({ error: 'Tell us what you would like changed.' });
  touch(order.id, "status = 'changes_requested', change_request = ?", message);
  notify(`Changes requested: ${order.requisition_no}`, `${order.contact_name} (${order.phone}) asked for changes to the quote:\n\n${message}`);
  res.json(O.publicView(O.getById(order.id)));
});

router.post('/cancel', (req, res) => {
  const order = load(req, res); if (!order) return;
  const open = ['requested', 'received', 'quoted', 'changes_requested'].includes(order.status) || (order.status === 'approved' && O.paidTotal(order.id) === 0);
  if (!open) return res.status(409).json({ error: 'This requirement can no longer be cancelled online. Please contact us.' });
  touch(order.id, "status = 'cancelled'");
  notify(`Cancelled by customer: ${order.requisition_no}`, `${order.contact_name} (${order.phone}) cancelled the requirement.`);
  res.json(O.publicView(O.getById(order.id)));
});

module.exports = router;
