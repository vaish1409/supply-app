/* Admin panel: orders (quotes, payments, status), catalog, customers, settings */
(function () {
  'use strict';
  const { $, $$, esc, money2, fmt, icon, toast, reduce } = Rana;
  const root = $('#adm-root'), drRoot = $('#dr-root');
  const TK = 'rana.admin.token';

  let token = null;
  try { token = sessionStorage.getItem(TK); } catch (e) { /* ignore */ }

  const S = { tab: 'orders', orders: [], products: [], cfg: null, adminCfg: null, filter: 'all', q: '', editing: null, openId: null, seen: null, customerQ: '' };

  const LABEL = { requested: 'New', received: 'New', quoted: 'Quoted', changes_requested: 'Changes asked', approved: 'Awaiting payment', confirmed: 'Confirmed', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
  const PILL = { requested: 'brass', received: 'brass', quoted: 'olive', changes_requested: 'brass', approved: 'sand', confirmed: 'sage', dispatched: 'sage', delivered: 'olive', cancelled: 'brick' };
  const PAYPILL = { pending: ['sand', 'Unpaid'], partial: ['sage', 'Part paid'], paid: ['olive', 'Paid'] };
  const METHOD = { cod: 'Cash on delivery', online: 'Pay online', advance: 'Advance + balance' };
  const FILTERS = [
    { id: 'all', label: 'All orders', st: null },
    { id: 'new', label: 'New', st: ['requested', 'received'], alert: true },
    { id: 'quoted', label: 'Quote sent', st: ['quoted'] },
    { id: 'changes', label: 'Changes asked', st: ['changes_requested'], alert: true },
    { id: 'awaiting', label: 'Awaiting payment', st: ['approved'] },
    { id: 'active', label: 'In progress', st: ['confirmed', 'dispatched'] },
    { id: 'delivered', label: 'Delivered', st: ['delivered'] },
    { id: 'cancelled', label: 'Cancelled', st: ['cancelled'] },
  ];
  const LOCKED = ['approved', 'confirmed', 'dispatched', 'delivered', 'cancelled'];
  const STATUS_OPTIONS = ['requested', 'changes_requested', 'approved', 'confirmed', 'dispatched', 'delivered', 'cancelled'];
  const round2 = (n) => Math.round((+n || 0) * 100) / 100;
  const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10);
  const fmtDT = (d) => (d ? new Date(String(d).replace(' ', 'T') + 'Z').toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
  const fmtD = (d) => (d ? new Date(String(d).length <= 10 ? d + 'T00:00:00' : String(d).replace(' ', 'T') + 'Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

  /* ---------- api ---------- */
  async function api(method, path, body) {
    const isForm = body instanceof FormData;
    const headers = {};
    if (!isForm && body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const r = await fetch(path, { method, headers, body: body === undefined ? undefined : (isForm ? body : JSON.stringify(body)) });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && token && path !== '/api/auth/login') { logout('Your session expired. Please log in again.'); throw new Error(data.error || 'Session expired.'); }
    if (!r.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }
  function logout(message) {
    token = null; try { sessionStorage.removeItem(TK); } catch (e) { /* ignore */ }
    closeDrawer(true); loginScreen(message);
  }

  /* ---------- login ---------- */
  function loginScreen(msg) {
    document.title = 'Admin — Rana Catalogue';
    root.innerHTML = `<div class="adm-login"><div class="brand" style="margin-bottom:28px"><span class="brand-mark">R</span><span class="brand-text"><span class="brand-name">Rana Catalogue</span><span class="brand-sub">Admin</span></span></div>
      <h1>Log in</h1>
      <form class="form-card" id="login-form" novalidate>
        <div class="field"><label for="u">Username</label><input class="input" id="u" autocomplete="username" required></div>
        <div class="field"><label for="p">Password</label><input class="input" id="p" type="password" autocomplete="current-password" required></div>
        <div class="form-error" id="login-err" role="alert"${msg ? '' : ' hidden'}>${esc(msg || '')}</div>
        <button class="btn btn-primary btn-block" type="submit">Log in ${icon('arrow')}</button>
      </form></div>`;
    $('#u').focus();
    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button', e.currentTarget); btn.disabled = true;
      try {
        const r = await api('POST', '/api/auth/login', { username: $('#u').value.trim(), password: $('#p').value });
        token = r.token; try { sessionStorage.setItem(TK, token); } catch (x) { /* ignore */ }
        boot();
      } catch (ex) { btn.disabled = false; const el = $('#login-err'); el.textContent = ex.message; el.hidden = false; }
    });
  }

  /* ---------- shell ---------- */
  const counts = () => {
    const c = {};
    FILTERS.forEach((f) => { c[f.id] = f.st ? S.orders.filter((o) => f.st.includes(o.status)).length : S.orders.length; });
    return c;
  };
  function shell() {
    const c = counts(), todo = c.new + c.changes;
    document.title = (todo ? `(${todo}) ` : '') + 'Admin — Rana Catalogue';
    const tab = (id, label, badge) => `<button class="adm-tab" role="tab" data-tab="${id}" aria-selected="${S.tab === id}">${label}${badge ? `<span class="count">${badge}</span>` : ''}</button>`;
    root.innerHTML = `<header class="adm-top"><div class="wrap adm-bar">
        <a class="brand" href="./"><span class="brand-mark">R</span><span class="brand-text"><span class="brand-name">Rana Catalogue</span><span class="brand-sub">Admin</span></span></a>
        <nav class="adm-tabs" role="tablist" aria-label="Admin sections">${tab('orders', 'Orders', todo)}${tab('catalog', 'Catalog')}${tab('customers', 'Customers')}${tab('settings', 'Settings')}</nav>
        <div class="adm-right"><a class="btn btn-ghost btn-sm" href="/" target="_blank" rel="noopener">View site</a><button class="btn btn-secondary btn-sm" id="logout" type="button">Log out</button></div>
      </div></header>
      <main class="wrap adm-main" id="adm-view"></main>`;
    $('#logout').addEventListener('click', () => logout());
    $$('.adm-tab', root).forEach((b) => b.addEventListener('click', () => { S.tab = b.dataset.tab; shell(); view(); }));
  }
  function view() {
    const v = $('#adm-view');
    ({ orders: ordersView, catalog: catalogView, customers: customersView, settings: settingsView })[S.tab](v);
  }

  /* ---------- orders ---------- */
  const total = (o) => (o.quote ? o.quote.total : o.indicative_total);
  function ordersView(v) {
    const c = counts();
    v.innerHTML = `<h1>Orders</h1>
      <div class="stats">${FILTERS.map((f) => `<button class="stat${f.alert && c[f.id] ? ' alert' : ''}" type="button" data-filter="${f.id}" aria-pressed="${S.filter === f.id}"><b>${c[f.id]}</b><span>${f.label}</span></button>`).join('')}</div>
      <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">Search orders</span><input class="input" id="oq" type="search" placeholder="Search number, name, phone" value="${esc(S.q)}" autocomplete="off"></label></div>
      <div class="otable" id="otable"></div>`;
    $$('[data-filter]', v).forEach((b) => b.addEventListener('click', () => { S.filter = b.dataset.filter; ordersView(v); }));
    $('#oq').addEventListener('input', (e) => { S.q = e.target.value; paintOrders(); });
    paintOrders();
  }
  function filteredOrders() {
    const f = FILTERS.find((x) => x.id === S.filter) || FILTERS[0];
    const q = S.q.trim().toLowerCase();
    return S.orders.filter((o) => (!f.st || f.st.includes(o.status))
      && (!q || `${o.requisition_no} ${o.contact_name} ${o.org_name} ${o.phone}`.toLowerCase().includes(q) || last10(o.phone).includes(q.replace(/\D/g, '') || '§')));
  }
  function paintOrders() {
    const list = filteredOrders(), t = $('#otable');
    if (!t) return;
    t.innerHTML = `<div class="orow head"><span>Requirement</span><span>Customer</span><span>Amount</span><span>Status</span><span>Payment</span></div>` + (list.length
      ? list.map((o) => {
        const pp = o.quote ? PAYPILL[o.payment_status] || PAYPILL.pending : null;
        return `<button class="orow" type="button" data-open="${o.id}"><span><b>${esc(o.requisition_no)}</b><small>${fmtDT(o.created_at)}</small></span>
          <span><b>${esc(o.org_name || o.contact_name)}</b><small>${esc(o.org_name ? o.contact_name + ' · ' : '')}${esc(o.phone)} · ${Rana.plural(o.items.length, 'item', 'items')}</small></span>
          <span class="tot">${money2(total(o))}<small>${o.quote ? 'quoted' : 'indicative'}</small></span>
          <span><span class="pill pill--${PILL[o.status] || 'sand'}">${LABEL[o.status] || o.status}</span></span>
          <span>${pp ? `<span class="pill pill--${pp[0]}">${pp[1]}</span><small>${METHOD[o.payment_method] || ''}</small>` : '<small>—</small>'}</span></button>`;
      }).join('') : '<div class="none">No orders match.</div>');
    $$('[data-open]', t).forEach((b) => b.addEventListener('click', () => openOrder(+b.dataset.open, b)));
  }
  async function loadOrders(quiet) {
    const prev = S.seen;
    S.orders = await api('GET', '/api/orders');
    const ids = new Set(S.orders.filter((o) => ['requested', 'received'].includes(o.status)).map((o) => o.id));
    if (prev && !quiet) { const fresh = [...ids].filter((id) => !prev.has(id)); if (fresh.length) toast(`${fresh.length} new requirement${fresh.length > 1 ? 's' : ''} received`); }
    S.seen = ids;
  }
  const replaceOrder = (o) => { const i = S.orders.findIndex((x) => x.id === o.id); if (i >= 0) S.orders[i] = o; else S.orders.unshift(o); };

  /* ---------- order drawer ---------- */
  let scrim, drawer, lastFocus;
  function ensureDrawer() {
    if (drawer) return;
    scrim = document.createElement('div'); scrim.className = 'dr-scrim';
    drawer = document.createElement('aside'); drawer.className = 'dr'; drawer.setAttribute('role', 'dialog'); drawer.setAttribute('aria-modal', 'true'); drawer.setAttribute('aria-label', 'Order details');
    drRoot.append(scrim, drawer);
    scrim.addEventListener('click', () => closeDrawer());
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.classList.contains('open')) closeDrawer(); });
    drawer.addEventListener('click', onDrawerClick);
    drawer.addEventListener('input', (e) => { if (e.target.closest('#qe')) recalcQuote(); });
    drawer.addEventListener('change', (e) => { if (e.target.closest('#qe')) recalcQuote(); });
  }
  function openOrder(id, trigger) {
    ensureDrawer();
    S.openId = id; lastFocus = trigger || document.activeElement;
    paintDrawer();
    scrim.classList.add('open'); drawer.classList.add('open');
    document.documentElement.style.overflow = 'hidden';
    setTimeout(() => { const c = $('[data-act="close"]', drawer); if (c) c.focus({ preventScroll: true }); }, reduce ? 0 : 80);
  }
  function closeDrawer(silent) {
    if (!drawer || !drawer.classList.contains('open')) return;
    drawer.classList.remove('open'); scrim.classList.remove('open');
    document.documentElement.style.overflow = ''; S.openId = null;
    if (!silent) { shell(); view(); if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); }
  }
  const current = () => S.orders.find((o) => o.id === S.openId);
  const trackLink = (o) => `${(S.adminCfg && S.adminCfg.public_url) || location.origin}/track.html?req=${encodeURIComponent(o.requisition_no)}&t=${o.access_token}`;
  function waLink(o) {
    const digits = String(o.phone).replace(/\D/g, '');
    const num = digits.length === 10 ? '91' + digits : digits;
    const msg = o.quote
      ? `Hello ${o.contact_name}, your quote ${o.requisition_no} (${money2(o.quote.total)}) is ready. You can review and approve it here: ${trackLink(o)}`
      : `Hello ${o.contact_name}, here is the link to track your requirement ${o.requisition_no}: ${trackLink(o)}`;
    return `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
  }

  function quoteEditorHTML(o) {
    const q = o.quote;
    if (LOCKED.includes(o.status) && q) {
      return `<section class="dr-sec"><h3>Quote</h3>
        ${q.lines.map((l) => `<div class="pay-line"><span><b>${esc(l.name)}</b><small>${fmt(l.qty)} ${esc(l.unit)} × ${money2(l.rate)}</small></span><b>${money2(l.amount)}</b><span></span></div>`).join('')}
        <div class="qe-totals"><div><span>Subtotal</span><b>${money2(q.subtotal)}</b></div>${q.delivery_charge ? `<div><span>Delivery</span><b>${money2(q.delivery_charge)}</b></div>` : ''}${q.gst_percent ? `<div><span>GST (${fmt(q.gst_percent)}%)</span><b>${money2(q.gst_amount)}</b></div>` : ''}<div class="grand"><span>Total</span><b>${money2(q.total)}</b></div></div>
        <p class="muted" style="font-size:13px">Approved ${fmtDT(o.approved_at)}. The quote is locked once the customer approves it.${q.note ? ` Note sent: “${esc(q.note)}”` : ''}</p></section>`;
    }
    if (LOCKED.includes(o.status)) return '';
    const byId = new Map((q ? q.lines : []).map((l) => [l.product_id, l]));
    const cfgGst = S.cfg ? S.cfg.default_gst_percent : 0;
    return `<section class="dr-sec" id="qe"><h3>${q ? 'Revise quote' : 'Prepare quote'}</h3>
      <p class="muted" style="font-size:13px;margin-bottom:12px">Set the final quantity and rate for each item. The customer sees exactly this, and nothing is charged until they approve.</p>
      <div class="qe-head"><span></span><span>Item</span><span>Quantity</span><span>Rate (₹)</span><span>Amount</span></div>
      ${o.items_raw.map((i) => { const l = byId.get(i.product_id); const on = !q || Boolean(l);
        return `<div class="qe-row${on ? '' : ' off'}" data-pid="${i.product_id}"><input class="qe-inc" type="checkbox" ${on ? 'checked' : ''} aria-label="Include ${esc(i.name)}">
          <span class="nm"><b>${esc(i.name)}</b><small>${i.headcount.toLocaleString('en-IN')} people · list ₹${fmt(i.price)} / ${esc(i.unit)}</small></span>
          <input class="input qe-qty" type="number" min="0" step="any" inputmode="decimal" value="${l ? l.qty : i.qty}" aria-label="Quantity for ${esc(i.name)} in ${esc(i.unit)}">
          <input class="input qe-rate" type="number" min="0" step="any" inputmode="decimal" value="${l ? l.rate : i.price}" aria-label="Rate for ${esc(i.name)}">
          <span class="qe-amt">—</span></div>`; }).join('')}
      <div class="qe-opts">
        <div class="field"><label for="qe-del">Delivery (₹)</label><input class="input" id="qe-del" type="number" min="0" step="any" inputmode="decimal" value="${q ? q.delivery_charge : 0}"></div>
        <div class="field"><label for="qe-gst">GST (%)</label><input class="input" id="qe-gst" type="number" min="0" max="50" step="any" inputmode="decimal" value="${q ? q.gst_percent : cfgGst}"></div>
        <div class="field"><label for="qe-adv">Advance (%)</label><input class="input" id="qe-adv" type="number" min="1" max="100" inputmode="numeric" value="${q ? q.advance_percent : (S.cfg ? S.cfg.advance_percent : 50)}"></div>
        <div class="field"><label for="qe-days">Valid for (days)</label><input class="input" id="qe-days" type="number" min="1" max="90" inputmode="numeric" value="${S.cfg ? S.cfg.quote_valid_days : 7}"></div>
      </div>
      <div class="field"><label for="qe-note">Note to customer (optional)</label><textarea class="input" id="qe-note" rows="2" maxlength="1000" placeholder="Delivery timing, substitutions, payment terms…">${esc(q ? q.note : '')}</textarea></div>
      <div class="qe-totals" id="qe-totals"></div>
      <div class="form-error" id="qe-err" role="alert" hidden></div>
      <button class="btn btn-primary" type="button" data-act="send-quote" style="margin-top:8px">${q ? 'Send revised quote' : 'Send quote'} ${icon('arrow')}</button>
    </section>`;
  }
  function readQuoteForm() {
    const rows = $$('#qe .qe-row').filter((r) => $('.qe-inc', r).checked);
    const lines = rows.map((r) => ({ product_id: +r.dataset.pid, qty: parseFloat($('.qe-qty', r).value), rate: parseFloat($('.qe-rate', r).value) }));
    return { lines, delivery_charge: parseFloat($('#qe-del').value) || 0, gst_percent: parseFloat($('#qe-gst').value) || 0,
      advance_percent: parseFloat($('#qe-adv').value) || 50, valid_days: parseFloat($('#qe-days').value) || 7, note: $('#qe-note').value };
  }
  function recalcQuote() {
    if (!$('#qe')) return;
    let sub = 0;
    $$('#qe .qe-row').forEach((r) => {
      const on = $('.qe-inc', r).checked; r.classList.toggle('off', !on);
      const amt = round2((parseFloat($('.qe-qty', r).value) || 0) * (parseFloat($('.qe-rate', r).value) || 0));
      $('.qe-amt', r).textContent = on ? money2(amt) : '—'; if (on) sub += amt;
    });
    const del = Math.max(0, parseFloat($('#qe-del').value) || 0), gstP = parseFloat($('#qe-gst').value) || 0;
    const gst = round2((sub + del) * gstP / 100);
    $('#qe-totals').innerHTML = `<div><span>Subtotal</span><b>${money2(round2(sub))}</b></div><div><span>Delivery</span><b>${money2(del)}</b></div><div><span>GST (${fmt(gstP)}%)</span><b>${money2(gst)}</b></div><div class="grand"><span>Total</span><b>${money2(round2(sub + del + gst))}</b></div>`;
  }

  function paymentsHTML(o) {
    if (!o.quote) return '';
    const paid = o.payments_all.filter((p) => p.status === 'paid');
    return `<section class="dr-sec"><h3>Payments</h3>
      <div class="qe-totals" style="border-top:0;padding-top:0"><div><span>Quote total</span><b>${money2(o.quote.total)}</b></div><div><span>Received</span><b>${money2(o.paid_total)}</b></div><div class="grand"><span>Balance</span><b>${money2(o.balance)}</b></div></div>
      ${o.payment_method === 'advance' ? `<p class="muted" style="font-size:13px">Customer chose advance + balance: advance is ${money2(o.advance_amount)} (${o.quote.advance_percent}%).</p>` : `<p class="muted" style="font-size:13px">Customer preference: ${METHOD[o.payment_method] || '—'}.</p>`}
      ${paid.map((p) => `<div class="pay-line"><span><b>${p.purpose === 'advance' ? 'Advance' : p.purpose === 'balance' ? 'Balance' : 'Full payment'}</b> · ${p.kind === 'online' ? 'Razorpay' : 'recorded by you'}<small>${fmtDT(p.paid_at)}${p.razorpay_payment_id ? ' · ' + esc(p.razorpay_payment_id) : ''}${p.note ? ' · ' + esc(p.note) : ''}</small></span><b>${money2(p.amount)}</b>${p.kind === 'manual' ? `<button class="linkbtn" type="button" data-act="del-pay" data-pid="${p.id}">Remove</button>` : '<span></span>'}</div>`).join('')}
      ${o.balance > 0 ? `<div class="pay-form"><input class="input" id="pf-amt" type="number" min="0" step="any" inputmode="decimal" value="${o.balance}" aria-label="Amount received (₹)">
        <select class="input" id="pf-purpose" aria-label="Purpose"><option value="">Auto</option><option value="advance">Advance</option><option value="balance">Balance</option><option value="full">Full</option></select>
        <input class="input" id="pf-note" placeholder="Note (e.g. cash on delivery)" maxlength="200"><button class="btn btn-secondary" type="button" data-act="add-pay">Record payment</button></div>
        <div class="form-error" id="pf-err" role="alert" hidden></div>` : ''}
    </section>`;
  }

  function paintDrawer() {
    const o = current(); if (!o) return;
    const row = (k, val, full) => `<div${full ? ' class="full"' : ''}><span class="eyebrow">${k}</span><span>${esc(val) || '—'}</span></div>`;
    const next = o.status === 'confirmed' ? ['dispatched', 'Mark dispatched'] : o.status === 'dispatched' ? ['delivered', 'Mark delivered'] : null;
    drawer.innerHTML = `<div class="dr-head"><div><h2>${esc(o.requisition_no)}</h2><span class="pill pill--${PILL[o.status] || 'sand'}">${LABEL[o.status] || o.status}</span></div>
        <button class="qa-close" type="button" data-act="close" aria-label="Close">${icon('close')}</button></div>
      <div class="dr-body">
        <section class="dr-sec"><h3>Share with customer</h3>
          <div class="share-row"><button class="btn btn-secondary btn-sm" type="button" data-act="copy-link">Copy customer link</button>
            <a class="btn btn-secondary btn-sm" href="${waLink(o)}" target="_blank" rel="noopener">Send on WhatsApp</a>
            <a class="btn btn-ghost btn-sm" href="${trackLink(o)}" target="_blank" rel="noopener">Open tracking page</a></div>
          <p class="muted" style="font-size:13px;margin-top:10px">The link lets them view the quote, approve it and pay. Keep it private to them.</p></section>
        ${o.status === 'changes_requested' ? `<section class="dr-sec alert"><h3>Customer asked for changes</h3><p style="white-space:pre-wrap">${esc(o.change_request)}</p><p class="muted" style="font-size:13px;margin-top:6px">Revise the quote below and send it again.</p></section>` : ''}
        <section class="dr-sec"><h3>Customer</h3><div class="kv2">
          ${row('Organisation', o.org_name)}${row('Contact', o.contact_name)}
          <div><span class="eyebrow">Phone</span><a href="tel:+91${esc(o.phone)}" style="text-decoration:underline">+91 ${esc(o.phone)}</a>${o.phone_verified ? ' <span class="pill pill--olive" title="The buyer confirmed this number with an SMS code">OTP verified</span>' : ''}</div>${row('GSTIN', o.gstin)}
          ${row('Delivery address', o.address, true)}${row('Requested delivery', o.delivery_date ? fmtD(o.delivery_date) : '')}${row('Sent', fmtDT(o.created_at))}
          ${o.instructions ? row('Special instructions', o.instructions, true) : ''}</div></section>
        <section class="dr-sec"><h3>Requested items</h3>
          ${o.items_raw.map((i) => `<div class="pay-line"><span><b>${esc(i.name)}</b><small>${i.headcount.toLocaleString('en-IN')} people · ${fmt(i.qty)} ${esc(i.unit)} at list ₹${fmt(i.price)}</small></span><b>${money2(i.lineTotal)}</b><span></span></div>`).join('')}
          <div class="pay-line"><span><b>Indicative total</b></span><b>${money2(o.indicative_total)}</b><span></span></div></section>
        ${quoteEditorHTML(o)}
        ${paymentsHTML(o)}
        <section class="dr-sec"><h3>Status</h3><div class="status-row">
          ${next ? `<button class="btn btn-primary btn-sm" type="button" data-act="status" data-status="${next[0]}">${next[1]}</button>` : ''}
          <select class="input" id="st-sel" aria-label="Set status">${STATUS_OPTIONS.map((s) => `<option value="${s}"${s === o.status || (o.status === 'received' && s === 'requested') ? ' selected' : ''}>${LABEL[s] || s}</option>`).join('')}${o.status === 'quoted' ? '<option value="quoted" selected>Quoted</option>' : ''}</select>
          <button class="btn btn-secondary btn-sm" type="button" data-act="status-set">Save status</button></div>
          <div class="form-error" id="st-err" role="alert" hidden></div></section>
      </div>`;
    recalcQuote();
  }

  async function mutate(btn, fn, errId) {
    if (btn) btn.disabled = true;
    try { const o = await fn(); replaceOrder(o); paintDrawer(); return true; }
    catch (e) { const el = errId && $(errId, drawer); if (el) { el.textContent = e.message; el.hidden = false; } else toast(e.message); if (btn && btn.isConnected) btn.disabled = false; return false; }
  }
  async function onDrawerClick(e) {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const o = current(); if (!o) return;
    const act = el.dataset.act;
    if (act === 'close') closeDrawer();
    if (act === 'copy-link') {
      try { await navigator.clipboard.writeText(trackLink(o)); toast('Customer link copied.'); }
      catch (x) { window.prompt('Copy this link:', trackLink(o)); }
    }
    if (act === 'send-quote') {
      if (await mutate(el, () => api('PUT', `/api/orders/${o.id}/quote`, readQuoteForm()), '#qe-err')) toast('Quote sent. Share the link with the customer.');
    }
    if (act === 'add-pay') {
      if (await mutate(el, () => api('POST', `/api/orders/${o.id}/payments`, { amount: $('#pf-amt').value, purpose: $('#pf-purpose').value, note: $('#pf-note').value }), '#pf-err')) toast('Payment recorded.');
    }
    if (act === 'del-pay') {
      if (confirm('Remove this payment entry?')) await mutate(el, () => api('DELETE', `/api/orders/${o.id}/payments/${el.dataset.pid}`), null);
    }
    if (act === 'status' || act === 'status-set') {
      const status = act === 'status' ? el.dataset.status : $('#st-sel').value;
      if (status === 'cancelled' && !confirm(o.paid_total > 0 ? 'Cancel this requirement? The buyer already paid ' + money2(o.paid_total) + '. Refund online payments from the Razorpay dashboard.' : 'Cancel this requirement?')) return;
      if (await mutate(el, () => api('PATCH', `/api/orders/${o.id}/status`, { status }), '#st-err')) toast(`Status: ${LABEL[status] || status}`);
    }
  }

  /* ---------- catalog ---------- */
  async function loadProducts() { S.products = await api('GET', '/api/products'); }
  function catalogView(v) {
    const p = S.editing ? S.products.find((x) => x.id === S.editing) : null;
    const cats = [...new Set(['Food', 'Apparel', 'Gear', 'Equipment', ...S.products.map((x) => x.category)])];
    v.innerHTML = `<h1>Catalog</h1>
      <form class="form-card cat-form" id="pform" novalidate>
        <h2 class="full" style="font:600 22px/28px var(--font-display)">${p ? 'Edit item' : 'Add an item'}</h2>
        <div class="field"><label for="pName">Name</label><input class="input" id="pName" required value="${esc(p ? p.name : '')}"></div>
        <div class="field"><label for="pCategory">Category</label><input class="input" id="pCategory" list="cat-list" required value="${esc(p ? p.category : '')}" placeholder="Food, Apparel, Gear…"><datalist id="cat-list">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
        <div class="field"><label for="pPrice">Price (₹ per unit)</label><input class="input" id="pPrice" type="number" min="0" step="any" inputmode="decimal" required value="${p ? p.price : ''}"></div>
        <div class="field"><label for="pUnit">Unit</label><input class="input" id="pUnit" required placeholder="kg, unit, kit…" value="${esc(p ? p.unit : '')}"></div>
        <div class="field"><label for="pPer">Amount per person</label><input class="input" id="pPer" type="number" min="0" step="any" inputmode="decimal" required placeholder="e.g. 0.25" value="${p ? p.per_person : ''}"></div>
        <div class="field"><label for="pMin">Minimum order quantity</label><input class="input" id="pMin" type="number" min="0" step="any" inputmode="decimal" value="${p ? p.min_qty : 1}"></div>
        <div class="field full"><label for="pDesc">Description</label><textarea class="input" id="pDesc" rows="2">${esc(p ? p.description : '')}</textarea></div>
        <div class="field full"><label for="pImg">Photo ${p && p.image_path ? '(leave empty to keep the current one)' : '(optional, max 5MB)'}</label><input class="input" id="pImg" type="file" accept="image/*"></div>
        <div class="form-error full" id="p-err" role="alert" hidden></div>
        <div class="full" style="display:flex;gap:10px"><button class="btn btn-primary" type="submit">${p ? 'Save changes' : 'Add item'}</button>${p ? '<button class="btn btn-ghost" type="button" id="p-cancel">Cancel</button>' : ''}</div>
      </form>
      <div class="panel-card"><div class="panel-head"><h2>${S.products.length} item${S.products.length === 1 ? '' : 's'}</h2></div>
        ${S.products.map((x) => { const m = Rana.catMeta(x.category);
          return `<div class="prow"><span class="thumb ${m.cls}">${x.image_path ? `<img src="${esc(x.image_path)}" alt="" loading="lazy">` : icon(m.icon)}</span>
            <span><b>${esc(x.name)}</b><small>${esc(x.category)} · ₹${fmt(x.price)} / ${esc(x.unit)} · ${fmt(x.per_person)} ${esc(x.unit)} per person · min ${fmt(x.min_qty)}</small></span>
            <span class="acts"><button class="btn btn-secondary btn-sm" type="button" data-edit="${x.id}">Edit</button><button class="btn btn-ghost btn-sm" type="button" data-del="${x.id}" style="color:var(--brick)">Remove</button></span></div>`; }).join('') || '<p class="muted">No items yet.</p>'}
      </div>`;
    $('#pform').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('button[type=submit]', e.currentTarget), err = $('#p-err'); err.hidden = true;
      const fd = new FormData();
      [['name', 'pName'], ['category', 'pCategory'], ['description', 'pDesc'], ['price', 'pPrice'], ['unit', 'pUnit'], ['per_person', 'pPer'], ['min_qty', 'pMin']].forEach(([k, id]) => fd.append(k, $('#' + id).value));
      const file = $('#pImg').files[0]; if (file) fd.append('image', file);
      btn.disabled = true;
      try {
        await api(p ? 'PUT' : 'POST', p ? `/api/products/${p.id}` : '/api/products', fd);
        toast(p ? 'Item updated.' : 'Item added.'); S.editing = null; await loadProducts(); catalogView(v);
      } catch (ex) { btn.disabled = false; err.textContent = ex.message; err.hidden = false; }
    });
    const cancel = $('#p-cancel'); if (cancel) cancel.addEventListener('click', () => { S.editing = null; catalogView(v); });
    $$('[data-edit]', v).forEach((b) => b.addEventListener('click', () => { S.editing = +b.dataset.edit; catalogView(v); window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); }));
    $$('[data-del]', v).forEach((b) => b.addEventListener('click', async () => {
      const x = S.products.find((i) => i.id === +b.dataset.del);
      if (!confirm(`Remove “${x.name}” from the catalog? Existing orders keep their copy.`)) return;
      try { await api('DELETE', `/api/products/${x.id}`); toast('Item removed.'); await loadProducts(); catalogView(v); } catch (ex) { toast(ex.message); }
    }));
  }

  /* ---------- customers (grouped from orders by phone) ---------- */
  function customersView(v) {
    const map = new Map();
    S.orders.forEach((o) => {
      const k = last10(o.phone) || o.phone;
      const c = map.get(k) || { phone: o.phone, name: o.contact_name, org: o.org_name, orders: 0, value: 0, paid: 0, last: o.created_at };
      c.orders += 1; if (o.status !== 'cancelled') { c.value += total(o); } c.paid += o.paid_total || 0;
      if (o.created_at > c.last) { c.last = o.created_at; c.name = o.contact_name; c.org = o.org_name; }
      map.set(k, c);
    });
    const q = S.customerQ.trim().toLowerCase();
    const list = [...map.values()].filter((c) => !q || `${c.name} ${c.org} ${c.phone}`.toLowerCase().includes(q)).sort((a, b) => (a.last < b.last ? 1 : -1));
    v.innerHTML = `<h1>Customers</h1>
      <div class="toolbar"><label class="search">${icon('search')}<span class="sr-only">Search customers</span><input class="input" id="cq" type="search" placeholder="Search name, organisation, phone" value="${esc(S.customerQ)}" autocomplete="off"></label></div>
      <div class="otable"><div class="orow head" style="grid-template-columns:minmax(0,1.6fr) 150px 90px 130px 130px"><span>Customer</span><span>Phone</span><span>Orders</span><span>Order value</span><span>Last order</span></div>
        ${list.length ? list.map((c) => `<button class="orow cust-row" type="button" data-phone="${esc(c.phone)}" style="grid-template-columns:minmax(0,1.6fr) 150px 90px 130px 130px"><span><b>${esc(c.org || c.name)}</b><small>${esc(c.org ? c.name : '')}</small></span><span>${esc(c.phone)}</span><span>${c.orders}</span><span class="tot">${money2(c.value)}<small>${money2(c.paid)} paid</small></span><span>${fmtD(c.last)}</span></button>`).join('') : '<div class="none">No customers yet.</div>'}</div>`;
    $('#cq').addEventListener('input', (e) => { S.customerQ = e.target.value; customersView(v); const i = $('#cq'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); });
    $$('[data-phone]', v).forEach((b) => b.addEventListener('click', () => { S.tab = 'orders'; S.filter = 'all'; S.q = b.dataset.phone; shell(); view(); }));
  }

  /* ---------- settings ---------- */
  function settingsView(v) {
    const a = S.adminCfg || { razorpay: {} }, r = a.razorpay || {};
    const modeLabel = r.mode === 'live' ? '<span class="pill pill--olive">LIVE keys</span>' : r.mode === 'test' ? '<span class="pill pill--brass">TEST mode</span>' : '<span class="pill pill--brick">Not set up</span>';
    const https = /^https:\/\//.test(a.public_url || '');
    v.innerHTML = `<h1>Settings</h1><div class="settings">
      <section class="panel-card"><h2>Online payments (Razorpay)</h2>
        <div class="kvline"><span>Status</span>${modeLabel}</div>
        <div class="kvline"><span>Webhook secret</span><b>${r.webhook_configured ? 'Set' : 'Not set'}</b></div>
        ${r.enabled ? '' : '<p style="margin-top:12px">Add <b>RAZORPAY_KEY_ID</b> and <b>RAZORPAY_KEY_SECRET</b> to the server settings, then restart. Start with test keys (they begin with <b>rzp_test_</b>).</p>'}
        <p style="margin-top:12px">In the Razorpay dashboard → Settings → Webhooks, add this URL and tick <b>payment.captured</b> and <b>order.paid</b>. Use the same secret as <b>RAZORPAY_WEBHOOK_SECRET</b> on the server.</p>
        <div class="copybox"><span style="flex:1">${esc(a.webhook_url || '')}</span><button class="btn btn-secondary btn-sm" type="button" id="copy-wh">Copy</button></div>
        ${https ? '' : '<p style="margin-top:10px;color:var(--brick)">Razorpay can only reach a public https address. This one will work once the site is live on your domain.</p>'}
        <p style="margin-top:10px">Keep <b>automatic capture</b> on in Razorpay (Settings → Payment capture), otherwise payments are refunded after a few days.</p></section>
      <section class="panel-card"><h2>Mobile verification (OTP)</h2>
        <div class="kvline"><span>SMS provider</span><b>${a.otp_provider === 'msg91' ? 'MSG91 (real SMS)' : a.otp_provider === 'console' ? 'Console (testing only)' : esc(a.otp_provider || '—')}</b></div>
        <div class="kvline"><span>Server mode</span><b>${a.production ? 'Production' : 'Development'}</b></div>
        ${a.otp_provider === 'console' ? '<p style="margin-top:12px;color:var(--brick)">Codes are only printed in the server log, so customers cannot receive them. Set <b>OTP_PROVIDER=msg91</b> with <b>MSG91_AUTH_KEY</b> and <b>MSG91_TEMPLATE_ID</b> before real customers use the site.</p>' : ''}</section>
      <section class="panel-card"><h2>Email alerts</h2>
        <div class="kvline"><span>New requirement, approval and payment emails</span><b>${a.email_alerts ? 'On' : 'Off'}</b></div>
        ${a.email_alerts ? '' : '<p style="margin-top:12px">Optional. Set <b>SMTP_HOST</b>, <b>SMTP_USER</b>, <b>SMTP_PASS</b> and <b>NOTIFY_EMAIL_TO</b> on the server (AWS SES SMTP works). This panel also shows a count of new requirements and refreshes every minute.</p>'}</section>
      <section class="panel-card"><h2>Defaults for new quotes</h2>
        <div class="kvline"><span>GST %</span><b>${S.cfg ? fmt(S.cfg.default_gst_percent) : '—'}</b></div>
        <div class="kvline"><span>Advance %</span><b>${S.cfg ? S.cfg.advance_percent : '—'}</b></div>
        <div class="kvline"><span>Quote valid for</span><b>${S.cfg ? S.cfg.quote_valid_days : '—'} days</b></div>
        <p style="margin-top:12px">You can change GST, advance and validity on every quote. To change the defaults, set <b>DEFAULT_GST_PERCENT</b>, <b>ADVANCE_PERCENT</b> and <b>QUOTE_VALID_DAYS</b> on the server. Phone, email, address and GSTIN shown on the site and on printed quotes come from <b>BUSINESS_PHONE</b>, <b>BUSINESS_EMAIL</b>, <b>BUSINESS_ADDRESS</b>, <b>BUSINESS_GSTIN</b>.</p></section>
      <form class="panel-card" id="pw-form" novalidate><h2>Change admin password</h2>
        <div class="field"><label for="pw0">Current password</label><input class="input" id="pw0" type="password" autocomplete="current-password" required></div>
        <div class="field" style="margin-top:12px"><label for="pw1">New password (8+ characters)</label><input class="input" id="pw1" type="password" autocomplete="new-password" required></div>
        <div class="form-error" id="pw-err" role="alert" hidden></div>
        <button class="btn btn-primary" type="submit" style="margin-top:14px">Change password</button></form>
    </div>`;
    $('#copy-wh').addEventListener('click', async () => { try { await navigator.clipboard.writeText(a.webhook_url); toast('Webhook URL copied.'); } catch (e) { window.prompt('Copy this URL:', a.webhook_url); } });
    $('#pw-form').addEventListener('submit', async (e) => {
      e.preventDefault(); const err = $('#pw-err'); err.hidden = true;
      try { await api('POST', '/api/auth/change-password', { current_password: $('#pw0').value, new_password: $('#pw1').value }); toast('Password changed.'); e.currentTarget.reset(); }
      catch (ex) { err.textContent = ex.message; err.hidden = false; }
    });
  }

  /* ---------- boot + refresh ---------- */
  async function boot() {
    root.innerHTML = '<div class="wrap" style="padding:48px 0"><p class="muted">Loading…</p></div>';
    try {
      const [cfg, adminCfg] = await Promise.all([fetch('/api/config').then((r) => r.json()), api('GET', '/api/config/admin')]);
      S.cfg = cfg; S.adminCfg = adminCfg;
      await Promise.all([loadOrders(true), loadProducts()]);
    } catch (e) { if (token) { root.innerHTML = `<div class="wrap" style="padding:48px 0"><p class="form-error">${esc(e.message)}</p></div>`; } return; }
    shell(); view();
  }
  setInterval(async () => {
    if (!token || document.visibilityState !== 'visible' || (drawer && drawer.classList.contains('open'))) return;
    try { await loadOrders(false); shell(); view(); } catch (e) { /* ignore */ }
  }, 60000);

  if (token) boot(); else loginScreen();
})();
