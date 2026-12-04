(function () {
  'use strict';
  var $ = function (s) { return document.querySelector(s); }, $$ = function (s) { return [].slice.call(document.querySelectorAll(s)); };
  var h = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var inr = function (n) { return '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var r2 = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
  var toast = function (m) { var t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove('on'); }, 2600); };
  var TK = 'rana.admin.token';
  function token() { try { return sessionStorage.getItem(TK) || ''; } catch (e) { return ''; } }

  function api(path, o) {
    o = o || {}; o.headers = Object.assign({}, o.headers, token() ? { Authorization: 'Bearer ' + token() } : {});
    if (o.body && !(o.body instanceof FormData)) { o.headers['Content-Type'] = 'application/json'; if (typeof o.body !== 'string') o.body = JSON.stringify(o.body); }
    return fetch(path, o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401 && path.indexOf('/auth/login') < 0) showLogin();
        if (!r.ok) throw new Error(d.error || 'Request failed.'); return d;
      });
    });
  }
  function showLogin() { $('#login').hidden = false; $('#app').hidden = true; $('#who').hidden = true; }
  function showApp(name) { $('#login').hidden = true; $('#app').hidden = false; $('#who').hidden = false; $('#whoName').textContent = name; loadDefaults(); loadOrders(); loadProducts(); }

  $('#lgo').onclick = function () {
    $('#lerr').textContent = '';
    api('/api/auth/login', { method: 'POST', body: { username: $('#u').value.trim(), password: $('#p').value } })
      .then(function (d) { try { sessionStorage.setItem(TK, d.token); } catch (e) { /* ignore */ } $('#p').value = ''; showApp(d.username); })
      .catch(function (e) { $('#lerr').textContent = e.message; });
  };
  $('#p').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#lgo').click(); });
  $('#logout').onclick = function () { try { sessionStorage.removeItem(TK); } catch (e) { /* ignore */ } showLogin(); };
  if (token()) api('/api/auth/me').then(function (d) { showApp(d.username); }).catch(showLogin); else showLogin();

  $('#tabs').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tab]'); if (!b) return;
    $$('#tabs button').forEach(function (x) { x.classList.toggle('on', x === b); });
    ['orders', 'catalog', 'customers', 'settings'].forEach(function (t) { $('#t-' + t).hidden = t !== b.dataset.tab; });
    if (b.dataset.tab === 'customers') loadCustomers();
    if (b.dataset.tab === 'settings') loadSetup();
  });

  /* ---------- defaults + setup status ---------- */
  var D = { default_gst_percent: 0, advance_percent: 50, quote_valid_days: 7 };
  function loadDefaults() { fetch('/api/config').then(function (r) { return r.json(); }).then(function (d) { D = d; }).catch(function () {}); }
  function loadSetup() {
    api('/api/config/admin').then(function (c) {
      var row = function (ok, t, d) { return '<p><span class="' + (ok ? 'ok-t' : 'bad-t') + '">' + (ok ? '✓ ' : '✗ ') + t + '</span><br><span class="m">' + d + '</span></p>'; };
      $('#setup').innerHTML =
        row(c.razorpay.enabled, 'Razorpay keys (' + c.razorpay.mode + ' mode)', c.razorpay.enabled ? (c.razorpay.mode === 'test' ? 'Test keys: payments are not real money. Switch to rzp_live_ keys when you go live.' : 'Live keys: real money.') : 'Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on the server.') +
        row(c.razorpay.webhook_configured, 'Razorpay webhook', 'In Razorpay Dashboard → Webhooks add this URL and the events payment.captured, order.paid and payment.failed. Use the same secret as RAZORPAY_WEBHOOK_SECRET.<code class="mono">' + h(c.webhook_url) + '</code>') +
        row(c.email_alerts, 'Email alerts to you', c.email_alerts ? 'On: you get an email for new requirements, approvals and payments.' : 'Optional. Set SMTP_HOST and NOTIFY_EMAIL_TO to get emails.') +
        row(c.production, 'Production mode', c.production ? 'On.' : 'Off (development). Set NODE_ENV=production on the server.') +
        '<p class="m">Public address: ' + h(c.public_url) + '</p>';
    }).catch(function (e) { $('#setup').textContent = e.message; });
  }
  $('#cpgo').onclick = function () {
    $('#cperr').textContent = '';
    api('/api/auth/change-password', { method: 'POST', body: { current_password: $('#cpOld').value, new_password: $('#cpNew').value } })
      .then(function () { $('#cpOld').value = ''; $('#cpNew').value = ''; toast('Password changed'); }).catch(function (e) { $('#cperr').textContent = e.message; });
  };

  /* ---------- requirements ---------- */
  var orders = [];
  var PSL = { pending: ['Payment pending', 'warn'], partial: ['Part-paid', 'ok'], paid: ['Paid', 'ok'] };
  var SL = { requested: 'Needs a quote', received: 'Needs a quote', changes_requested: 'Changes requested', quoted: 'Quoted', approved: 'Approved', confirmed: 'Confirmed', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
  var NEED = ['requested', 'received', 'changes_requested'];
  function link(o) { return location.origin + '/track.html?req=' + encodeURIComponent(o.requisition_no) + '&t=' + encodeURIComponent(o.access_token); }
  function loadOrders() {
    api('/api/orders').then(function (d) { orders = d; var n = d.filter(function (o) { return NEED.indexOf(o.status) > -1; }).length; $('#newCount').textContent = n; $('#newCount').hidden = !n; renderOrders(); }).catch(function (e) { toast(e.message); });
  }
  function qeHtml(o) {
    var q = o.quote, base = q ? q.lines : o.items_raw.map(function (i) { return { product_id: i.product_id, name: i.name, unit: i.unit, qty: i.qty, rate: i.price, headcount: i.headcount }; });
    return '<div class="qe" data-qe="' + o.id + '"><b>' + (q ? 'Edit quote' : 'Prepare quote') + '</b><p class="m">Adjust quantity or rate per line if needed (bulk discount, substitutions). Totals are calculated on the server.</p>' +
      '<table><tr><th>Item</th><th>For</th><th>Quantity</th><th>Rate (₹)</th><th>Amount</th></tr>' + base.map(function (l) {
        return '<tr data-line="' + l.product_id + '"><td>' + h(l.name) + ' <small>(' + h(l.unit) + ')</small></td><td>' + l.headcount + ' people</td><td><input class="num" data-k="qty" type="number" min="0.001" step="0.001" value="' + l.qty + '"></td><td><input class="num" data-k="rate" type="number" min="0" step="0.01" value="' + l.rate + '"></td><td data-amt></td></tr>';
      }).join('') + '</table>' +
      '<div class="grid"><label>Delivery charge (₹)<input data-f="delivery_charge" type="number" min="0" step="0.01" value="' + (q ? q.delivery_charge : 0) + '"></label>' +
      '<label>GST %<input data-f="gst_percent" type="number" min="0" max="50" step="0.01" value="' + (q ? q.gst_percent : D.default_gst_percent) + '"></label>' +
      '<label>Advance % (for “advance + balance”)<input data-f="advance_percent" type="number" min="1" max="100" step="1" value="' + (q ? q.advance_percent : D.advance_percent) + '"></label>' +
      '<label>Valid for (days)<input data-f="valid_days" type="number" min="1" max="90" value="' + D.quote_valid_days + '"></label></div>' +
      '<label>Note to buyer (optional)<input data-f="note" maxlength="1000" value="' + h(q ? q.note : '') + '" placeholder="Dispatch timeline, terms…"></label>' +
      '<div class="tot" data-tot></div><p class="err" data-qerr></p><button class="b brass" data-send="' + o.id + '" type="button">' + (q ? 'Update quote' : 'Send quote') + '</button></div>';
  }
  function qeTotal(box) {
    var sub = 0;
    box.querySelectorAll('[data-line]').forEach(function (tr) { var a = r2((+tr.querySelector('[data-k=qty]').value || 0) * (+tr.querySelector('[data-k=rate]').value || 0)); tr.querySelector('[data-amt]').textContent = inr(a); sub += a; });
    var f = function (k) { return Number(box.querySelector('[data-f="' + k + '"]').value) || 0; };
    var gst = r2((sub + f('delivery_charge')) * f('gst_percent') / 100);
    box.querySelector('[data-tot]').textContent = 'Quote total ' + inr(r2(sub + f('delivery_charge') + gst)) + ' (items ' + inr(sub) + ', GST ' + inr(gst) + ')';
  }
  function renderOrders() {
    var q = $('#fq').value.trim().toLowerCase(), st = $('#fs').value;
    var list = orders.filter(function (o) { return (!st || o.status === st || (st === 'requested' && o.status === 'received')) && (!q || [o.requisition_no, o.contact_name, o.phone, o.org_name].join(' ').toLowerCase().indexOf(q) > -1); });
    $('#orders').innerHTML = list.map(function (o) {
      var ps = PSL[o.payment_status] || [o.payment_status, ''], quote = o.quote, total = quote ? quote.total : o.indicative_total;
      var wa = 'https://wa.me/91' + String(o.phone).slice(-10) + '?text=' + encodeURIComponent('Hello ' + o.contact_name + ', ' + (quote ? 'your quote for ' + o.requisition_no + ' is ready. View and approve it here: ' + link(o) : 'we received your requirement ' + o.requisition_no + '. Track it here: ' + link(o)));
      var canQuote = ['requested', 'received', 'changes_requested', 'quoted'].indexOf(o.status) > -1;
      return '<div class="o' + (NEED.indexOf(o.status) > -1 ? ' need' : '') + '" data-o="' + o.id + '"><div class="h"><span>' + h(o.requisition_no) + ' · ' + h(o.org_name || o.contact_name) + '</span><span>' + inr(total) + '</span></div>' +
        '<div class="m">' + h(o.created_at) + ' UTC · ' + h(o.contact_name) + ' · <a href="tel:+91' + h(o.phone) + '">+91 ' + h(o.phone) + '</a> ' + (o.phone_verified ? '(OTP-verified)' : '') + ' · wants ' + h(o.payment_method) + (o.gstin ? ' · GSTIN ' + h(o.gstin) : '') + '</div>' +
        '<div class="m">' + h(o.address) + (o.delivery_date ? ' · wanted by ' + h(o.delivery_date) : '') + (o.instructions ? '<br>Note: ' + h(o.instructions) : '') + '</div>' +
        (o.change_request ? '<div class="warn-box"><b>Buyer asked for changes:</b> ' + h(o.change_request) + '</div>' : '') +
        '<table>' + o.items.map(function (i) { return '<tr><td>' + h(i.name) + ' <small>(' + i.headcount + ' people)</small></td><td>' + i.qty + ' ' + h(i.unit) + '</td><td>' + inr(i.lineTotal) + '</td></tr>'; }).join('') + '</table>' +
        (quote ? '<div class="m">Quote: subtotal ' + inr(quote.subtotal) + ' · delivery ' + inr(quote.delivery_charge) + ' · GST ' + quote.gst_percent + '% ' + inr(quote.gst_amount) + ' · <b>total ' + inr(quote.total) + '</b> · valid until ' + h(quote.valid_until) + (quote.expired ? ' <span class="bad-t">(expired)</span>' : '') + ' · advance ' + quote.advance_percent + '%</div>' +
          '<div class="m">Paid ' + inr(o.paid_total) + ' · Balance <b>' + inr(o.balance) + '</b></div>' +
          o.payments_all.filter(function (p) { return p.status === 'paid'; }).map(function (p) { return '<div class="pay-line"><span>' + h(p.paid_at) + ' · ' + h(p.purpose) + ' · ' + (p.kind === 'online' ? 'Razorpay ' + h(p.razorpay_payment_id || '') : 'recorded' + (p.note ? ' (' + h(p.note) + ')' : '')) + ' · <b>' + inr(p.amount) + '</b></span>' + (p.kind === 'manual' ? '<button class="b sm ghost" data-delpay="' + p.id + '" data-id="' + o.id + '" type="button">Remove</button>' : '') + '</div>'; }).join('') : '') +
        '<div class="act"><span class="pill ' + (NEED.indexOf(o.status) > -1 ? 'warn' : o.status === 'cancelled' ? 'bad' : 'ok') + '">' + (SL[o.status] || o.status) + '</span>' + (quote ? '<span class="pill ' + ps[1] + '">' + ps[0] + '</span>' : '') +
        (canQuote ? '<button class="b sm" data-qopen="' + o.id + '" type="button">' + (quote ? 'Edit quote' : 'Prepare quote') + '</button>' : '') +
        (quote && o.balance > 0.005 && ['approved', 'confirmed', 'dispatched', 'delivered'].indexOf(o.status) > -1 ? '<button class="b sm" data-recpay="' + o.id + '" type="button">Record payment received</button>' : '') +
        (o.status === 'confirmed' ? '<button class="b sm" data-st="dispatched" data-id="' + o.id + '" type="button">Mark dispatched</button>' : '') +
        (o.status === 'dispatched' ? '<button class="b sm" data-st="delivered" data-id="' + o.id + '" type="button">Mark delivered</button>' : '') +
        (['delivered', 'cancelled'].indexOf(o.status) < 0 ? '<button class="b sm danger" data-st="cancelled" data-id="' + o.id + '" type="button">Cancel</button>' : '') +
        '<button class="b sm ghost" data-copy="' + o.id + '" type="button">Copy tracking link</button><a class="b sm ghost" target="_blank" rel="noopener" href="' + h(wa) + '">WhatsApp</a></div>' +
        '<div data-slot="' + o.id + '"></div></div>';
    }).join('') || '<p class="m">No requirements match.</p>';
  }
  $('#fgo').onclick = loadOrders; $('#fq').addEventListener('input', renderOrders); $('#fs').onchange = renderOrders;
  var find = function (id) { return orders.filter(function (o) { return o.id === +id; })[0]; };
  $('#orders').addEventListener('input', function (e) { var box = e.target.closest('[data-qe]'); if (box) qeTotal(box); });
  $('#orders').addEventListener('click', function (e) {
    var t;
    if ((t = e.target.closest('[data-qopen]'))) { var o = find(t.dataset.qopen), slot = $('[data-slot="' + o.id + '"]'); slot.innerHTML = slot.innerHTML ? '' : qeHtml(o); if (slot.innerHTML) qeTotal(slot.firstChild); return; }
    if ((t = e.target.closest('[data-send]'))) {
      var box = t.closest('[data-qe]'), err = box.querySelector('[data-qerr]'), body = {};
      box.querySelectorAll('[data-f]').forEach(function (i) { body[i.dataset.f] = i.value; });
      body.lines = [].slice.call(box.querySelectorAll('[data-line]')).map(function (tr) { return { product_id: +tr.dataset.line, qty: tr.querySelector('[data-k=qty]').value, rate: tr.querySelector('[data-k=rate]').value }; });
      err.textContent = ''; t.disabled = true;
      api('/api/orders/' + t.dataset.send + '/quote', { method: 'PUT', body: body }).then(function () { toast('Quote saved. Send the tracking link to the buyer.'); loadOrders(); }).catch(function (x) { err.textContent = x.message; t.disabled = false; });
      return;
    }
    if ((t = e.target.closest('[data-recpay]'))) {
      var o2 = find(t.dataset.recpay), amt = window.prompt('Amount received (₹). Balance is ' + o2.balance + ':', o2.balance); if (!amt) return;
      var note = window.prompt('Note (cash, UPI, bank transfer…):', 'Cash') || '';
      api('/api/orders/' + o2.id + '/payments', { method: 'POST', body: { amount: amt, note: note } }).then(function () { toast('Payment recorded'); loadOrders(); }).catch(function (x) { toast(x.message); }); return;
    }
    if ((t = e.target.closest('[data-delpay]')) && confirm('Remove this recorded payment?')) { api('/api/orders/' + t.dataset.id + '/payments/' + t.dataset.delpay, { method: 'DELETE' }).then(function () { toast('Removed'); loadOrders(); }).catch(function (x) { toast(x.message); }); return; }
    if ((t = e.target.closest('[data-st]'))) {
      var verb = t.dataset.st; if (verb === 'cancelled' && !confirm('Cancel this requirement? If the buyer already paid online, refund it from the Razorpay dashboard.')) return;
      api('/api/orders/' + t.dataset.id + '/status', { method: 'PATCH', body: { status: verb } }).then(function () { toast('Updated'); loadOrders(); }).catch(function (x) { toast(x.message); }); return;
    }
    if ((t = e.target.closest('[data-copy]'))) { var u = link(find(t.dataset.copy)); (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(function () { toast('Tracking link copied'); }).catch(function () { window.prompt('Copy this link:', u); }); }
  });

  /* ---------- customers ---------- */
  function loadCustomers() {
    api('/api/customers').then(function (d) {
      $('#clist').innerHTML = d.length ? '<table class="t"><tr><th>Customer</th><th>Mobile (verified)</th><th>Requirements</th><th>Joined</th></tr>' + d.map(function (c) {
        return '<tr><td>' + h(c.name) + (c.org_name ? '<br><small>' + h(c.org_name) + '</small>' : '') + '</td><td><a href="tel:+91' + h(c.phone) + '">+91 ' + h(c.phone) + '</a></td><td>' + c.orders + '</td><td>' + h(c.created_at) + '</td></tr>';
      }).join('') + '</table>' : '<p class="m">No registered customers yet. Guests who order are listed under Requirements.</p>';
    }).catch(function (e) { toast(e.message); });
  }

  /* ---------- catalogue ---------- */
  var products = [];
  function loadProducts() {
    fetch('/api/products').then(function (r) { return r.json(); }).then(function (d) {
      products = d;
      $('#plist').innerHTML = d.map(function (p) {
        return '<div class="prow"><div class="l">' + (p.image_path ? '<img src="' + h(p.image_path) + '" alt="">' : '') + '<div>' + h(p.name) + '<br><small>' + h(p.category) + ' · ' + inr(p.price) + '/' + h(p.unit) + ' · ' + p.per_person + '/person · min ' + p.min_qty + '</small></div></div>' +
          '<div><button class="b sm ghost" data-edit="' + p.id + '" type="button">Edit</button> <button class="b sm danger" data-del="' + p.id + '" type="button">Remove</button></div></div>';
      }).join('') || '<p class="m">No items yet.</p>';
    });
  }
  var pf = $('#pf');
  function resetForm() { pf.reset(); $('#pid').value = ''; $('#fTitle').textContent = 'Add an item'; $('#psave').textContent = 'Add to catalogue'; $('#pcancel').hidden = true; $('#perr').textContent = ''; }
  $('#pcancel').onclick = resetForm;
  $('#plist').addEventListener('click', function (e) {
    var ed = e.target.closest('[data-edit]'), del = e.target.closest('[data-del]');
    if (ed) {
      var p = products.filter(function (x) { return x.id === +ed.dataset.edit; })[0]; pf.reset(); $('#pid').value = p.id;
      ['name', 'category', 'price', 'unit', 'per_person', 'min_qty', 'description'].forEach(function (k) { pf.elements[k].value = p[k] == null ? '' : p[k]; });
      $('#fTitle').textContent = 'Edit item'; $('#psave').textContent = 'Save changes'; $('#pcancel').hidden = false; $('#tabs button[data-tab=catalog]').click(); window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (del && confirm('Remove this item from the catalogue? Past orders keep their own copy.')) api('/api/products/' + del.dataset.del, { method: 'DELETE' }).then(function () { toast('Removed'); loadProducts(); }).catch(function (x) { toast(x.message); });
  });
  pf.addEventListener('submit', function (e) {
    e.preventDefault(); $('#perr').textContent = '';
    var id = $('#pid').value, btn = $('#psave'); btn.disabled = true;
    api(id ? '/api/products/' + id : '/api/products', { method: id ? 'PUT' : 'POST', body: new FormData(pf) })
      .then(function () { toast(id ? 'Saved' : 'Item added'); resetForm(); loadProducts(); })
      .catch(function (x) { $('#perr').textContent = x.message; }).then(function () { btn.disabled = false; });
  });
})();
