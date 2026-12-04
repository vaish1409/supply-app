const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { readCustomer } = require('../middleware/customer');
const { limit } = require('../lib/ratelimit');
const { notify } = require('../lib/notify');
const O = require('../lib/orders');
const otp = require('../lib/otp');
const { normalizePhone } = require('../lib/phone');

const router = express.Router();

function newRequisitionNo() {
  return `REQ-${crypto.randomInt(10000000, 100000000)}`;
}

function recalcAndValidate(items) {
  // Re-derive prices server-side from the current catalog so a client can't submit fake totals.
  let total = 0;
  const resolved = [];
  for (const item of items) {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.product_id);
    if (!product) throw new Error('One of the items is no longer in the catalog. Please refresh and try again.');
    // The small epsilon stops floating-point noise (7.000000000000001) from rounding a whole number up.
    let qty = Math.ceil(item.headcount * product.per_person * 100 - 1e-9) / 100;
    if (qty < product.min_qty) qty = product.min_qty;
    const lineTotal = Math.round(qty * product.price * 100) / 100;
    total += lineTotal;
    resolved.push({ product_id: product.id, name: product.name, headcount: item.headcount, qty, unit: product.unit, price: product.price, lineTotal });
  }
  return { items: resolved, total: Math.round(total * 100) / 100 };
}

// Public: submit a requirement. Quote-first: nothing is charged here. The payment method is only the
// buyer's preference for AFTER they approve the quote (requested -> quoted -> approved -> confirmed).
router.post('/', limit({ name: 'order-submit', windowMs: 60 * 60 * 1000, max: 20, message: 'Too many requirements were sent from this connection. Please try again in a little while.' }), (req, res) => {
  try {
    const b = req.body || {};
    const contact_name = O.clean(b.contact_name, 100);
    const phone = normalizePhone(b.phone);
    const address = O.clean(b.address, 500);
    const org_name = O.clean(b.org_name, 150);
    const instructions = O.clean(b.instructions, 1000);
    const gstin = O.clean(b.gstin, 15).toUpperCase();
    const delivery_date = O.clean(b.delivery_date, 10);

    if (!contact_name || !address) return res.status(400).json({ error: 'Contact name and address are required.' });
    if (!phone) return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
    if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) return res.status(400).json({ error: 'GSTIN should be 15 letters and digits.' });
    if (delivery_date && !/^\d{4}-\d{2}-\d{2}$/.test(delivery_date)) return res.status(400).json({ error: 'Delivery date is not valid.' });

    const rawItems = Array.isArray(b.items) ? b.items : [];
    if (!rawItems.length) return res.status(400).json({ error: 'Your requirement has no items.' });
    if (rawItems.length > 50) return res.status(400).json({ error: 'A requirement can have at most 50 items.' });
    const merged = new Map();
    for (const i of rawItems) {
      const product_id = Math.floor(+i.product_id), headcount = Math.floor(+i.headcount);
      if (!(product_id > 0) || !(headcount >= 1) || headcount > 1000000) return res.status(400).json({ error: 'Each item needs a headcount between 1 and 1,000,000.' });
      merged.set(product_id, { product_id, headcount });
    }

    const method = O.METHODS.includes(b.payment_method) ? b.payment_method : 'cod';
    const { items: resolved, total } = recalcAndValidate([...merged.values()]);
    // Mobile OTP: the buyer must have verified this exact number (single-use proof, valid 15 minutes).
    if (!otp.consume(b.verification_id, phone, 'order')) return res.status(403).json({ error: 'Please verify your mobile number with the code we send you.' });
    const customer = readCustomer(req);
    const access_token = O.newToken();

    let requisition_no;
    for (let attempt = 0; ; attempt++) {
      requisition_no = newRequisitionNo();
      try {
        db.prepare(`INSERT INTO orders (requisition_no, org_name, contact_name, phone, address, delivery_date, gstin, instructions,
            payment_method, payment_status, status, items_json, total, access_token, customer_id, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'requested', ?, ?, ?, ?, datetime('now'))`)
          .run(requisition_no, org_name, contact_name, phone, address, delivery_date, gstin, instructions, method,
            JSON.stringify(resolved), total, access_token, customer ? customer.id : null);
        break;
      } catch (e) {
        if (attempt < 5 && /UNIQUE/.test(e.message)) continue;
        throw e;
      }
    }

    db.prepare('UPDATE orders SET phone_verified = 1 WHERE requisition_no = ?').run(requisition_no);

    notify(`New requirement ${requisition_no} from ${org_name || contact_name}`,
      `${contact_name} (${phone}) sent a requirement.\n\n${resolved.map((i) => `${i.name}: ${i.qty} ${i.unit} for ${i.headcount} people`).join('\n')}\n\nIndicative total: ₹${total}\nOpen the admin panel to send a quote.`);

    res.status(201).json({ requisition_no, total, items: resolved, access_token });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

/* ---------------------------- Admin ---------------------------- */

router.get('/', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 1000').all();
  res.json(rows.map((r) => O.adminView(O.parse(r))));
});

router.get('/:id', requireAdmin, (req, res) => {
  const order = O.getById(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  res.json(O.adminView(order));
});

// Send (or revise) the quote. Totals are computed here, not trusted from the browser.
router.put('/:id/quote', requireAdmin, (req, res) => {
  const order = O.getById(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (['approved', 'confirmed', 'dispatched', 'delivered', 'cancelled'].includes(order.status)) {
    return res.status(409).json({ error: `This requirement is ${order.status}, so its quote can no longer be changed.` });
  }
  try {
    const quote = O.buildQuote(order, req.body);
    db.prepare("UPDATE orders SET quote_json = ?, status = 'quoted', change_request = '', updated_at = datetime('now') WHERE id = ?")
      .run(JSON.stringify(quote), order.id);
    res.json(O.adminView(O.getById(order.id)));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.patch('/:id/status', requireAdmin, (req, res) => {
  const { status } = req.body || {};
  if (!O.STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status.' });
  const order = O.getById(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (status === 'quoted') return res.status(400).json({ error: 'Use "Send quote" to move a requirement to quoted.' });
  if (['approved', 'confirmed', 'dispatched', 'delivered'].includes(status) && !order.quote && order.status !== 'received') {
    return res.status(400).json({ error: 'Send a quote before moving this requirement forward.' });
  }
  db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, order.id);
  res.json(O.adminView(O.getById(order.id)));
});

// Record money received outside Razorpay (cash on delivery, bank transfer, UPI to your own number).
router.post('/:id/payments', requireAdmin, (req, res) => {
  const order = O.getById(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (!order.quote) return res.status(400).json({ error: 'Send a quote before recording a payment.' });
  const amount = O.round2(O.num(req.body && req.body.amount, 0));
  if (!(amount > 0)) return res.status(400).json({ error: 'Enter the amount received.' });
  const remaining = O.round2(order.quote.total - O.paidTotal(order.id));
  if (amount > remaining + 0.005) return res.status(400).json({ error: `That is more than the balance of ₹${remaining}.` });
  const purpose = ['advance', 'balance', 'full'].includes(req.body.purpose) ? req.body.purpose : (amount >= remaining - 0.005 ? 'full' : 'advance');
  db.prepare("INSERT INTO payments (order_id, kind, purpose, amount, status, note, paid_at) VALUES (?, 'manual', ?, ?, 'paid', ?, datetime('now'))")
    .run(order.id, purpose, amount, O.clean(req.body.note, 200));
  res.status(201).json(O.adminView(O.recompute(order.id)));
});

router.delete('/:id/payments/:pid', requireAdmin, (req, res) => {
  const p = db.prepare("SELECT * FROM payments WHERE id = ? AND order_id = ? AND kind = 'manual'").get(req.params.pid, req.params.id);
  if (!p) return res.status(404).json({ error: 'Only payments you recorded by hand can be removed.' });
  db.prepare('DELETE FROM payments WHERE id = ?').run(p.id);
  res.json(O.adminView(O.recompute(p.order_id)));
});

module.exports = router;
