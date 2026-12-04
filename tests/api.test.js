// Run with: npm test
// Exercises the quote -> approve -> pay flow end to end against a throwaway database, with a fake
// Razorpay client (no network, no real keys).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rana-test-'));
Object.assign(process.env, {
  STORAGE_DIR: dir, NODE_ENV: 'test', JWT_SECRET: 'test-secret-that-is-long-enough-123456',
  ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'test-password-1',
  RAZORPAY_KEY_ID: 'rzp_test_abc123', RAZORPAY_KEY_SECRET: 'rzp_secret_xyz', RAZORPAY_WEBHOOK_SECRET: 'whsec_123',
  ADVANCE_PERCENT: '50', DEFAULT_GST_PERCENT: '18', ADMIN_PATH: 'ops-test-path-12345',
});

const app = require('../server/app');
const rz = require('../server/lib/razorpay');
const db = require('../server/db');
const sent = []; // every OTP SMS the server "sends"
require('../server/lib/sms').sendOtpSms = async (phone, code) => { sent.push({ phone, code }); };

let n = 0;
rz.setClientForTests({ orders: { create: async (o) => ({ id: `order_TEST${++n}`, amount: o.amount, currency: o.currency, receipt: o.receipt }) } });

let server, base, adminToken;
test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const r = await call('POST', '/api/auth/login', { username: 'admin', password: 'test-password-1' });
  adminToken = r.body.token;
});
test.after(() => server.close());

async function call(method, url, body, headers = {}) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let parsed; try { parsed = JSON.parse(text); } catch (e) { parsed = text; }
  return { status: res.status, body: parsed };
}
const admin = (method, url, body) => call(method, url, body, { Authorization: `Bearer ${adminToken}` });

const sign = (orderId, paymentId) => crypto.createHmac('sha256', 'rzp_secret_xyz').update(`${orderId}|${paymentId}`).digest('hex');
const form = (extra = {}) => ({ org_name: 'Test Mess', contact_name: 'Asha Rana', phone: '98765 43210', address: '12 Cantonment Road, Pune', payment_method: 'online', ...extra });

let seq = 0;
const freshPhone = () => '9' + String(100000000 + ++seq * 7919);
// Walks the real OTP flow and returns the one-time proof the server asks for.
async function proof(phone, purpose = 'order') {
  db.prepare('UPDATE otps SET created_at = created_at - 120000').run(); // skip the 30s resend cooldown
  assert.equal((await call('POST', '/api/otp/send', { phone, purpose })).status, 200);
  const v = await call('POST', '/api/otp/verify', { phone, purpose, code: sent[sent.length - 1].code });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  return v.body.verification_id;
}
async function submit(items, extra = {}, headers = {}) {
  const phone = extra.phone || freshPhone();
  const products = (await call('GET', '/api/products')).body;
  const r = await call('POST', '/api/orders', { ...form({ ...extra, phone }), items: items(products), verification_id: await proof(phone) }, headers);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { ...r.body, phone };
}
async function sendQuote(order, over = {}) {
  const full = (await admin('GET', '/api/orders')).body.find((o) => o.requisition_no === order.requisition_no);
  const lines = full.items_raw.map((i) => ({ product_id: i.product_id, qty: i.qty, rate: i.price }));
  return admin('PUT', `/api/orders/${full.id}/quote`, { lines, delivery_charge: 500, gst_percent: 18, advance_percent: 50, ...over });
}

test('a requirement is saved as "requested" and totals are computed on the server', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 180 }]);
  assert.match(o.requisition_no, /^REQ-\d{8}$/);
  assert.equal(o.access_token.length, 32);
  const rice = (await call('GET', '/api/products')).body.find((p) => p.id === o.items[0].product_id);
  const expectedQty = Math.max(Math.ceil(180 * rice.per_person * 100 - 1e-9) / 100, rice.min_qty);
  assert.equal(o.items[0].qty, expectedQty);
  const view = (await call('POST', '/api/track/lookup', { req: o.requisition_no, token: o.access_token })).body;
  assert.equal(view.status, 'requested');
  assert.equal(view.payment_status, 'pending');
});

test('bad requirements are rejected', async () => {
  const p = (await call('GET', '/api/products')).body[0];
  assert.equal((await call('POST', '/api/orders', { ...form({ phone: '123' }), items: [{ product_id: p.id, headcount: 5 }] })).status, 400);
  assert.equal((await call('POST', '/api/orders', { ...form(), items: [] })).status, 400);
  assert.equal((await call('POST', '/api/orders', { ...form(), items: [{ product_id: p.id, headcount: 0 }] })).status, 400);
  assert.equal((await call('POST', '/api/orders', { ...form({ gstin: 'bad' }), items: [{ product_id: p.id, headcount: 5 }] })).status, 400);
});

test('customers can only open their own requirement (secret link), and can find it again with an OTP', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 50 }]);
  assert.equal((await call('POST', '/api/track/lookup', { req: o.requisition_no, token: o.access_token })).status, 200);
  assert.equal((await call('POST', '/api/track/lookup', { req: o.requisition_no, phone: o.phone })).status, 404); // a phone number is not a secret
  assert.equal((await call('POST', '/api/track/lookup', { req: o.requisition_no, token: 'nope' })).status, 404);
  assert.equal((await call('POST', '/api/track/lookup', { req: 'REQ-00000000', token: o.access_token })).status, 404);
  const vid = await proof(o.phone, 'lookup');
  const f = await call('POST', '/api/track/find', { phone: o.phone, verification_id: vid });
  assert.equal(f.status, 200); assert.equal(f.body.orders[0].access_token, o.access_token);
  assert.equal((await call('POST', '/api/track/find', { phone: o.phone, verification_id: vid })).status, 403);              // single use
  assert.equal((await call('POST', '/api/track/find', { phone: freshPhone(), verification_id: await proof(o.phone, 'lookup') })).status, 403); // proof is for another number
});

test('mobile OTP: required to place a requirement, single-use, tied to the number and purpose', async () => {
  const p = (await call('GET', '/api/products')).body[0], items = [{ product_id: p.id, headcount: 5 }];
  const phone = freshPhone();
  assert.equal((await call('POST', '/api/orders', { ...form({ phone }), items })).status, 403);                                    // no proof at all
  assert.equal((await call('POST', '/api/orders', { ...form({ phone }), items, verification_id: 'made-up' })).status, 403);
  assert.equal((await call('POST', '/api/otp/send', { phone: '12345', purpose: 'order' })).status, 400);
  assert.equal((await call('POST', '/api/otp/send', { phone, purpose: 'admin' })).status, 400);
  db.prepare('UPDATE otps SET created_at = created_at - 120000').run();
  await call('POST', '/api/otp/send', { phone, purpose: 'order' });
  assert.equal((await call('POST', '/api/otp/send', { phone, purpose: 'order' })).status, 429);                                    // 30s resend cooldown
  const code = sent[sent.length - 1].code;
  assert.equal((await call('POST', '/api/otp/verify', { phone, purpose: 'order', code: code === '000000' ? '111111' : '000000' })).status, 400);
  const ok = await call('POST', '/api/otp/verify', { phone, purpose: 'order', code });
  assert.equal(ok.status, 200);
  assert.equal((await call('POST', '/api/orders', { ...form({ phone: freshPhone() }), items, verification_id: ok.body.verification_id })).status, 403); // someone else's number
  assert.equal((await call('POST', '/api/customers/register', { name: 'X Y', phone, password: 'long-enough-pw', verification_id: ok.body.verification_id })).status, 403); // wrong purpose
  assert.equal((await call('POST', '/api/orders', { ...form({ phone }), items, verification_id: ok.body.verification_id })).status, 201);
  assert.equal((await call('POST', '/api/orders', { ...form({ phone }), items, verification_id: ok.body.verification_id })).status, 403);              // spent
  assert.equal(db.prepare('SELECT phone_verified FROM orders ORDER BY id DESC LIMIT 1').get().phone_verified, 1);
  // five wrong guesses lock a code
  const p2 = freshPhone(); await call('POST', '/api/otp/send', { phone: p2, purpose: 'order' });
  const real = sent[sent.length - 1].code, wrong = real === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) await call('POST', '/api/otp/verify', { phone: p2, purpose: 'order', code: wrong });
  assert.equal((await call('POST', '/api/otp/verify', { phone: p2, purpose: 'order', code: real })).status, 429);
});

test('the admin console is only at the secret path; the storefront never mentions it', async () => {
  assert.equal((await call('GET', '/admin.html')).status, 404);
  assert.equal((await call('GET', '/admin')).status, 404);
  assert.equal((await call('GET', '/js/admin.js')).status, 404);
  assert.equal((await call('GET', '/ops-test-path-12345/')).status, 200);
  const pub = require('fs').readdirSync(path.join(__dirname, '..', 'public'), { recursive: true }).filter((f) => /\.(html|js|css)$/.test(f));
  for (const f of pub) assert.ok(!/admin/i.test(require('fs').readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')), `${f} mentions admin`);
  const robots = await (await fetch(base + '/robots.txt')).text(); assert.ok(!robots.includes('ops-test-path'));
});

test('admin endpoints need an admin login', async () => {
  assert.equal((await call('GET', '/api/orders')).status, 401);
  assert.equal((await call('GET', '/api/orders', undefined, { Authorization: 'Bearer junk' })).status, 401);
});

test('quote maths: subtotal + delivery + GST, and a quote cannot be approved before it exists', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 100 }]);
  const early = await call('POST', '/api/track/approve', { req: o.requisition_no, token: o.access_token });
  assert.equal(early.status, 409);
  const q = await sendQuote(o);
  assert.equal(q.status, 200);
  const quote = q.body.quote;
  assert.equal(quote.subtotal, Math.round(quote.lines.reduce((a, l) => a + l.qty * l.rate, 0) * 100) / 100);
  assert.equal(quote.gst_amount, Math.round((quote.subtotal + 500) * 0.18 * 100) / 100);
  assert.equal(quote.total, Math.round((quote.subtotal + 500 + quote.gst_amount) * 100) / 100);
  assert.equal(q.body.status, 'quoted');
});

test('cash on delivery: approving the quote confirms the order', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 100 }]);
  await sendQuote(o);
  const r = await call('POST', '/api/track/approve', { req: o.requisition_no, token: o.access_token, payment_method: 'cod' });
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'confirmed');
  assert.equal(r.body.due_now, null);
});

test('customer can ask for changes and the admin can re-quote', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 100 }]);
  await sendQuote(o);
  const c = await call('POST', '/api/track/changes', { req: o.requisition_no, token: o.access_token, message: 'Can you lower the delivery charge?' });
  assert.equal(c.body.status, 'changes_requested');
  const again = await sendQuote(o, { delivery_charge: 100 });
  assert.equal(again.body.status, 'quoted');
  assert.equal(again.body.quote.delivery_charge, 100);
});

test('pay online in full: create -> verify signature -> confirmed and paid', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 100 }]);
  const q = (await sendQuote(o)).body.quote;
  // cannot pay before approving
  assert.equal((await call('POST', '/api/pay/create', { req: o.requisition_no, token: o.access_token })).status, 400);
  const a = await call('POST', '/api/track/approve', { req: o.requisition_no, token: o.access_token, payment_method: 'online' });
  assert.equal(a.body.status, 'approved');
  assert.equal(a.body.due_now.amount, q.total);

  const c = await call('POST', '/api/pay/create', { req: o.requisition_no, token: o.access_token });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  assert.equal(c.body.amount, Math.round(q.total * 100));
  assert.equal(c.body.key_id, 'rzp_test_abc123');

  const bad = await call('POST', '/api/pay/verify', { req: o.requisition_no, token: o.access_token, razorpay_order_id: c.body.razorpay_order_id, razorpay_payment_id: 'pay_1', razorpay_signature: 'wrong' });
  assert.equal(bad.status, 400);
  const still = (await call('POST', '/api/track/lookup', { req: o.requisition_no, token: o.access_token })).body;
  assert.equal(still.status, 'approved');

  const ok = await call('POST', '/api/pay/verify', { req: o.requisition_no, token: o.access_token, razorpay_order_id: c.body.razorpay_order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sign(c.body.razorpay_order_id, 'pay_1') });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'confirmed');
  assert.equal(ok.body.payment_status, 'paid');
  assert.equal(ok.body.balance, 0);
  // verifying twice is harmless
  const twice = await call('POST', '/api/pay/verify', { req: o.requisition_no, token: o.access_token, razorpay_order_id: c.body.razorpay_order_id, razorpay_payment_id: 'pay_1', razorpay_signature: sign(c.body.razorpay_order_id, 'pay_1') });
  assert.equal(twice.body.paid_total, q.total);
});

test('advance + balance: advance confirms, balance can be recorded by the admin', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 100 }], { payment_method: 'advance' });
  const q = (await sendQuote(o)).body.quote;
  const a = await call('POST', '/api/track/approve', { req: o.requisition_no, token: o.access_token, payment_method: 'advance' });
  const adv = Math.round(q.total * 50) / 100;
  assert.equal(a.body.due_now.purpose, 'advance');
  assert.equal(a.body.due_now.amount, adv);

  const c = await call('POST', '/api/pay/create', { req: o.requisition_no, token: o.access_token });
  const v = await call('POST', '/api/pay/verify', { req: o.requisition_no, token: o.access_token, razorpay_order_id: c.body.razorpay_order_id, razorpay_payment_id: 'pay_adv', razorpay_signature: sign(c.body.razorpay_order_id, 'pay_adv') });
  assert.equal(v.body.status, 'confirmed');
  assert.equal(v.body.payment_status, 'partial');
  assert.equal(v.body.due_now.purpose, 'balance');

  const id = (await admin('GET', '/api/orders')).body.find((x) => x.requisition_no === o.requisition_no).id;
  assert.equal((await admin('POST', `/api/orders/${id}/payments`, { amount: q.total, note: 'too much' })).status, 400);
  const rest = await admin('POST', `/api/orders/${id}/payments`, { amount: Math.round((q.total - adv) * 100) / 100, purpose: 'balance', note: 'cash on delivery' });
  assert.equal(rest.status, 201);
  assert.equal(rest.body.payment_status, 'paid');
});

test('webhook: signed events mark payments paid once; bad signatures and wrong amounts are ignored', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 100 }]);
  const q = (await sendQuote(o)).body.quote;
  await call('POST', '/api/track/approve', { req: o.requisition_no, token: o.access_token, payment_method: 'online' });
  const c = (await call('POST', '/api/pay/create', { req: o.requisition_no, token: o.access_token })).body;

  const send = (event, amount, secret = 'whsec_123') => {
    const raw = JSON.stringify({ event, payload: { payment: { entity: { id: 'pay_wh', order_id: c.razorpay_order_id, amount } } } });
    const sig = crypto.createHmac('sha256', secret).update(raw).digest('hex');
    return fetch(`${base}/api/razorpay/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': sig }, body: raw });
  };
  assert.equal((await send('payment.captured', c.amount, 'wrong-secret')).status, 400);
  await send('payment.captured', 100); // wrong amount
  let view = (await call('POST', '/api/track/lookup', { req: o.requisition_no, token: o.access_token })).body;
  assert.equal(view.status, 'approved');

  assert.equal((await send('payment.captured', c.amount)).status, 200);
  assert.equal((await send('payment.captured', c.amount)).status, 200); // duplicate delivery
  view = (await call('POST', '/api/track/lookup', { req: o.requisition_no, token: o.access_token })).body;
  assert.equal(view.status, 'confirmed');
  assert.equal(view.paid_total, q.total);
  assert.equal(view.payments.length, 1);
});

test('status rules: cannot jump ahead without a quote', async () => {
  const o = await submit((p) => [{ product_id: p[0].id, headcount: 10 }]);
  const id = (await admin('GET', '/api/orders')).body.find((x) => x.requisition_no === o.requisition_no).id;
  assert.equal((await admin('PATCH', `/api/orders/${id}/status`, { status: 'dispatched' })).status, 400);
  assert.equal((await admin('PATCH', `/api/orders/${id}/status`, { status: 'nonsense' })).status, 400);
  assert.equal((await admin('PATCH', `/api/orders/${id}/status`, { status: 'cancelled' })).status, 200);
});

test('customer accounts: OTP-verified registration, login, password reset, and only their own orders', async () => {
  const phone = '9123456780';
  assert.equal((await call('POST', '/api/customers/register', { name: 'Asha Rana', phone, password: 'long-enough-pw' })).status, 403); // no OTP, no account
  const reg = await call('POST', '/api/customers/register', { name: 'Asha Rana', phone, password: 'long-enough-pw', org_name: 'Test Mess', verification_id: await proof(phone, 'register') });
  assert.equal(reg.status, 201);
  assert.equal(db.prepare('SELECT phone_verified_at FROM customers WHERE phone = ?').get(phone).phone_verified_at !== null, true);
  assert.equal((await call('POST', '/api/customers/register', { name: 'Dup', phone, password: 'long-enough-pw', verification_id: 'x' })).status, 409);
  assert.equal((await call('POST', '/api/customers/login', { phone, password: 'wrong' })).status, 401);
  const login = await call('POST', '/api/customers/login', { phone: '+91 91234 56780', password: 'long-enough-pw' });
  assert.equal(login.status, 200);
  const auth = { Authorization: `Bearer ${login.body.token}` };

  const mine = await submit((p) => [{ product_id: p[0].id, headcount: 20 }], { phone }, auth);
  await submit((p) => [{ product_id: p[0].id, headcount: 20 }], { phone }); // guest order, same phone
  const me = await call('GET', '/api/customers/me', undefined, auth);
  assert.equal(me.body.orders.length, 1);
  assert.equal(me.body.orders[0].requisition_no, mine.requisition_no);
  assert.equal((await call('GET', '/api/orders', undefined, auth)).status, 401); // customer tokens do not unlock the admin API
  assert.equal((await call('GET', '/api/customers', undefined, auth)).status, 401);
  assert.ok((await admin('GET', '/api/customers')).body.some((c) => c.phone === phone));

  assert.equal((await call('POST', '/api/customers/reset', { phone, password: 'a-new-password' })).status, 403);
  assert.equal((await call('POST', '/api/customers/reset', { phone, password: 'a-new-password', verification_id: await proof(phone, 'reset') })).status, 200);
  assert.equal((await call('POST', '/api/customers/login', { phone, password: 'a-new-password' })).status, 200);
});

test('admin can change their password', async () => {
  assert.equal((await admin('POST', '/api/auth/change-password', { current_password: 'wrong', new_password: 'another-pass-1' })).status, 400);
  assert.equal((await admin('POST', '/api/auth/change-password', { current_password: 'test-password-1', new_password: 'short' })).status, 400);
  assert.equal((await admin('POST', '/api/auth/change-password', { current_password: 'test-password-1', new_password: 'another-pass-1' })).status, 200);
  assert.equal((await call('POST', '/api/auth/login', { username: 'admin', password: 'another-pass-1' })).status, 200);
});

test('production guard: console OTP is refused unless explicitly allowed for a private test run', () => {
  const cfg = require('../server/lib/config');
  const saved = { otp: cfg.otp, adminPath: cfg.adminPath, publicUrl: cfg.publicUrl };
  const env = { A: process.env.ALLOW_CONSOLE_OTP };
  try {
    Object.assign(cfg, { otp: { provider: 'console' }, adminPath: 'ops-abcdef123456', publicUrl: 'https://shop.example.in' });
    delete process.env.ALLOW_CONSOLE_OTP;
    assert.ok(cfg.productionProblems().some((m) => /OTP_PROVIDER=console/.test(m)), 'console OTP must be refused by default');
    process.env.ALLOW_CONSOLE_OTP = 'true';
    assert.deepEqual(cfg.productionProblems(), []);
    cfg.otp = { provider: 'msg91', msg91Key: '', msg91Template: '' };
    assert.ok(cfg.productionProblems().some((m) => /MSG91_AUTH_KEY/.test(m)), 'msg91 needs its key and template');
  } finally {
    Object.assign(cfg, saved);
    if (env.A === undefined) delete process.env.ALLOW_CONSOLE_OTP; else process.env.ALLOW_CONSOLE_OTP = env.A;
  }
});
