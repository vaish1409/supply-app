// Order, quote and payment rules in one place so the routes stay thin.
//
// Status flow:  requested -> quoted -> approved -> confirmed -> dispatched -> delivered
//               (changes_requested and cancelled can branch off before approval)
//   * COD:               approving the quote confirms the order straight away.
//   * Pay online:        approved until the full quote is paid, then confirmed.
//   * Advance + balance: approved until the advance is paid, then confirmed; the balance
//                        is paid online later or recorded by the admin when received.
const crypto = require('crypto');
const db = require('../db');
const cfg = require('./config');

const STATUSES = ['requested', 'received', 'quoted', 'changes_requested', 'approved', 'confirmed', 'dispatched', 'delivered', 'cancelled'];
const METHODS = ['cod', 'online', 'advance'];

const round2 = (n) => Math.round((+n || 0) * 100) / 100;
const num = (v, d = NaN) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const newToken = () => crypto.randomBytes(16).toString('hex');
const clean = (s, max) => String(s == null ? '' : s).trim().slice(0, max);

function safeEqual(a, b) {
  const A = Buffer.from(String(a || '')), B = Buffer.from(String(b || ''));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

function parse(row) {
  if (!row) return null;
  return { ...row, items: JSON.parse(row.items_json), quote: row.quote_json ? JSON.parse(row.quote_json) : null };
}
const getById = (id) => parse(db.prepare('SELECT * FROM orders WHERE id = ?').get(id));
const getByReq = (req) => parse(db.prepare('SELECT * FROM orders WHERE requisition_no = ?').get(clean(req, 40).toUpperCase()));

/** A customer proves it is their order with the secret link token. (A phone number is not a secret, so it is never enough;
 *  buyers who lost the link get it back by verifying their number with an OTP: POST /api/track/find.) */
function authorize(order, creds) {
  if (!order) return false;
  const { token } = creds || {};
  return Boolean(token && order.access_token && safeEqual(token, order.access_token));
}

const paymentsFor = (orderId) => db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id').all(orderId);
const paidTotal = (orderId) => round2(db.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE order_id = ? AND status = 'paid'").get(orderId).s);

const quoteTotal = (order) => (order.quote ? order.quote.total : order.total);
const advanceAmount = (order) => round2(order.quote.total * order.quote.advance_percent / 100);

/** What the customer can pay online right now, or null. */
function dueNow(order) {
  const q = order.quote;
  if (!q || !['approved', 'confirmed'].includes(order.status)) return null;
  const paid = paidTotal(order.id);
  const remaining = round2(q.total - paid);
  if (remaining <= 0.005) return null;
  if (order.payment_method === 'online') return { purpose: paid > 0 ? 'balance' : 'full', amount: remaining };
  if (order.payment_method === 'advance') {
    const adv = advanceAmount(order);
    if (paid + 0.005 < adv) return { purpose: 'advance', amount: round2(adv - paid) };
    return { purpose: 'balance', amount: remaining };
  }
  return null; // cash on delivery: nothing to pay online
}

/** Re-derives payment_status and moves approved -> confirmed once the required amount is in. */
function recompute(orderId) {
  const o = getById(orderId);
  if (!o) return null;
  const total = quoteTotal(o), paid = paidTotal(orderId);
  const paymentStatus = paid <= 0.005 ? 'pending' : paid + 0.005 >= total ? 'paid' : 'partial';
  let status = o.status;
  if (o.quote && status === 'approved') {
    const required = o.payment_method === 'online' ? o.quote.total : o.payment_method === 'advance' ? advanceAmount(o) : 0;
    if (required > 0 && paid + 0.005 >= required) status = 'confirmed';
  }
  db.prepare("UPDATE orders SET payment_status = ?, status = ?, updated_at = datetime('now') WHERE id = ?").run(paymentStatus, status, orderId);
  return getById(orderId);
}

/** Marks a payment row paid. Safe to call twice (browser verify and webhook both arrive). */
const markPaid = db.transaction((paymentId, razorpayPaymentId) => {
  const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
  if (!p) return null;
  const wasPaid = p.status === 'paid';
  if (!wasPaid) {
    db.prepare("UPDATE payments SET status = 'paid', razorpay_payment_id = COALESCE(?, razorpay_payment_id), paid_at = datetime('now') WHERE id = ?")
      .run(razorpayPaymentId || null, paymentId);
  }
  return { order: recompute(p.order_id), newlyPaid: !wasPaid, payment: db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) };
});

/** Turns the admin's quote form into a validated quote with totals computed on the server. */
function buildQuote(order, input) {
  const inLines = Array.isArray(input && input.lines) ? input.lines : [];
  if (!inLines.length) throw new Error('A quote needs at least one item.');
  const seen = new Set();
  const lines = inLines.map((l) => {
    const base = order.items.find((i) => i.product_id === +l.product_id);
    if (!base) throw new Error('One of the quote lines is not part of this requirement.');
    if (seen.has(base.product_id)) throw new Error(`${base.name} appears twice in the quote.`);
    seen.add(base.product_id);
    const qty = num(l.qty), rate = num(l.rate);
    if (!(qty > 0)) throw new Error(`Enter a quantity for ${base.name}.`);
    if (!(rate >= 0)) throw new Error(`Enter a rate for ${base.name}.`);
    return { product_id: base.product_id, name: base.name, unit: base.unit, headcount: base.headcount, qty: Math.round(qty * 1000) / 1000, rate: round2(rate), amount: round2(qty * rate) };
  });
  const subtotal = round2(lines.reduce((a, l) => a + l.amount, 0));
  const delivery = round2(Math.max(0, num(input.delivery_charge, 0)));
  const gstPercent = Math.min(50, Math.max(0, num(input.gst_percent, cfg.defaultGstPercent)));
  const gstAmount = round2((subtotal + delivery) * gstPercent / 100);
  const advancePercent = Math.min(100, Math.max(1, Math.round(num(input.advance_percent, cfg.advancePercent))));
  const days = Math.min(90, Math.max(1, Math.round(num(input.valid_days, cfg.quoteValidDays))));
  const validUntil = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  return {
    lines, subtotal, delivery_charge: delivery, gst_percent: gstPercent, gst_amount: gstAmount,
    total: round2(subtotal + delivery + gstAmount), advance_percent: advancePercent,
    valid_until: validUntil, note: clean(input.note, 1000), quoted_at: new Date().toISOString(),
  };
}

const quoteExpired = (q) => Boolean(q && q.valid_until && q.valid_until < new Date().toISOString().slice(0, 10));

/** What a customer is allowed to see. No access token, no internal ids. */
function publicView(order) {
  const paid = paidTotal(order.id);
  const q = order.quote;
  return {
    requisition_no: order.requisition_no,
    status: order.status,
    payment_status: order.payment_status,
    payment_method: order.payment_method,
    org_name: order.org_name, contact_name: order.contact_name, phone: order.phone, address: order.address,
    delivery_date: order.delivery_date, gstin: order.gstin, instructions: order.instructions,
    items: order.items, indicative_total: order.total,
    quote: q ? { ...q, expired: quoteExpired(q) } : null,
    change_request: order.change_request || '',
    payments: paymentsFor(order.id).filter((p) => p.status === 'paid').map((p) => ({ purpose: p.purpose, kind: p.kind, amount: p.amount, paid_at: p.paid_at })),
    paid_total: paid,
    balance: q ? Math.max(0, round2(q.total - paid)) : null,
    due_now: dueNow(order),
    advance_amount: q ? advanceAmount(order) : null,
    created_at: order.created_at, approved_at: order.approved_at,
  };
}

/** The admin's full view of an order. */
function adminView(order) {
  const base = publicView(order);
  return { ...base, id: order.id, phone_verified: !!order.phone_verified, access_token: order.access_token, customer_id: order.customer_id,
    payments_all: paymentsFor(order.id), total: order.total, items_raw: order.items, updated_at: order.updated_at };
}

module.exports = {
  STATUSES, METHODS, round2, num, last10, newToken, clean, safeEqual,
  getById, getByReq, parse, authorize, paymentsFor, paidTotal, dueNow, recompute, markPaid,
  buildQuote, quoteExpired, publicView, adminView, advanceAmount,
};
