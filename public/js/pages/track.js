/* Track a requirement: status, quote, approve / ask for changes, pay with Razorpay, print the quote */
Rana.ready(async () => {
  const { $, $$, esc, money2, fmt, icon, api, toast, CONFIG } = Rana;
  const root = $('#track-root');
  const cfg = await api.config();
  const online = cfg.razorpay && cfg.razorpay.enabled;
  const SS = 'rana.track.v1';

  let creds = null, view = null, busy = false, pollTimer = null;

  const params = new URLSearchParams(location.search);
  if (params.get('req') && params.get('t')) creds = { req: params.get('req'), token: params.get('t') };
  else { try { creds = JSON.parse(sessionStorage.getItem(SS)); } catch (e) { /* ignore */ } }

  const post = (path, extra) => api.request('POST', path, { ...creds, ...(extra || {}) });
  const fmtDate = (d) => {
    if (!d) return '—';
    const dt = new Date(String(d).length <= 10 ? d + 'T00:00:00' : String(d).replace(' ', 'T') + 'Z');
    return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const LABEL = { requested: 'Requested', received: 'Requested', quoted: 'Quote ready', changes_requested: 'Changes requested', approved: 'Awaiting payment', confirmed: 'Confirmed', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
  const PILL = { requested: 'sand', received: 'sand', quoted: 'olive', changes_requested: 'sand', approved: 'sand', confirmed: 'sage', dispatched: 'sage', delivered: 'olive', cancelled: 'brick' };
  const METHOD = { cod: 'Cash on delivery', online: 'Pay online', advance: 'Advance + balance' };
  const PURPOSE = { full: 'Full payment', advance: 'Advance', balance: 'Balance' };

  /* ---------- lost your link? find requirements with a mobile OTP ---------- */
  function renderLookup(error) {
    let mine = [];
    try { mine = JSON.parse(localStorage.getItem('rana.mine') || '[]'); } catch (e) { /* ignore */ }
    const link = (no, t) => `/track.html?req=${encodeURIComponent(no)}&t=${encodeURIComponent(t)}`;
    root.innerHTML = `<div class="wrap"><div class="lookup" data-reveal="up">
      <span class="eyebrow">Track a requirement</span>
      <h1>Where is my requirement?</h1>
      <p class="muted">Open the tracking link we gave you. Lost it? Enter your mobile number and we will text you a code, then show your requirements.</p>
      ${mine.length ? `<div class="panel-card" style="margin-bottom:20px"><div class="panel-head"><h2>On this device</h2></div>${mine.slice(0, 6).map((m) => `<a class="order-row" href="${link(m.no, m.t)}"><span><b>${esc(m.no)}</b></span><span></span><b>Open</b></a>`).join('')}</div>` : ''}
      <form id="lookup-form" class="form-card" novalidate>
        <div class="field"><label for="l-phone">Mobile number</label><input class="input" id="l-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="10-digit mobile number" required></div>
        <div class="form-error" id="l-error" role="alert"${error ? '' : ' hidden'}>${esc(error || '')}</div>
        <button class="btn btn-primary btn-block" type="submit">Send code ${icon('arrow')}</button>
      </form>
      <div id="find-list"></div>
      <p class="muted" style="margin-top:20px">Have an account? <a href="/account.html" style="text-decoration:underline">Log in</a> to see all your requirements.</p>
    </div></div>`;
    Rana.reveal(root);
    $('#lookup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget, btn = $('button', f), err = $('#l-error'); err.hidden = true;
      const phone = f.phone.value.trim();
      if (phone.replace(/\D/g, '').length < 10) { err.textContent = 'Enter your 10-digit mobile number.'; err.hidden = false; return; }
      btn.disabled = true;
      try {
        let vid;
        try { vid = await Rana.verifyPhone(phone, 'lookup'); } catch (x) { btn.disabled = false; return; } // dialog closed
        const r = await api.request('POST', '/api/track/find', { phone, verification_id: vid });
        $('#find-list').innerHTML = r.orders.length
          ? `<div class="panel-card" style="margin-top:20px"><div class="panel-head"><h2>Your requirements</h2></div>${r.orders.map((o) => `<a class="order-row" href="${link(o.requisition_no, o.access_token)}"><span><b>${esc(o.requisition_no)}</b><small class="muted">${fmtDate(o.created_at)}</small></span><span class="pill pill--${PILL[o.status] || 'sand'}">${LABEL[o.status] || esc(o.status)}</span><b>${money2(o.total)}</b></a>`).join('')}</div>`
          : '<p class="muted" style="margin-top:20px">No requirements were found for this number.</p>';
        btn.disabled = false;
      } catch (ex) { btn.disabled = false; err.textContent = ex.message; err.hidden = false; }
    });
  }

  /* ---------- pieces ---------- */
  function timelineHTML(v) {
    const steps = ['Requested', 'Quoted', 'Approved', 'Confirmed', 'Dispatched', 'Delivered'];
    const at = { requested: 0, received: 0, changes_requested: 1, quoted: 1, approved: 2, confirmed: 3, dispatched: 4, delivered: 5 }[v.status];
    return `<ol class="timeline" aria-label="Progress">${steps.map((s, i) => {
      const cls = i < at || (v.status === 'delivered' && i === 5) ? 'done' : i === at ? 'now' : '';
      return `<li class="tl-step ${cls}"${i === at ? ' aria-current="step"' : ''}><span class="tl-dot">${cls === 'done' ? icon('check') : i + 1}</span><span>${s}</span></li>`;
    }).join('')}</ol>`;
  }

  function quoteHTML(v) {
    const q = v.quote;
    return `<section class="panel-card quote-card">
      <div class="panel-head"><h2>Your quote</h2><span class="muted">Valid until ${fmtDate(q.valid_until)}${q.expired ? ' (expired)' : ''}</span></div>
      <div class="ql head"><span>Item</span><span>Quantity × rate</span><span class="a">Amount</span></div>
      ${q.lines.map((l) => `<div class="ql"><span class="n"><b>${esc(l.name)}</b><small>for ${l.headcount.toLocaleString('en-IN')} people</small></span>
        <span class="q">${fmt(l.qty)} ${esc(l.unit)} × ${money2(l.rate)}</span><span class="a">${money2(l.amount)}</span></div>`).join('')}
      <div class="quote-sum">
        <div><span>Subtotal</span><b>${money2(q.subtotal)}</b></div>
        ${q.delivery_charge ? `<div><span>Delivery</span><b>${money2(q.delivery_charge)}</b></div>` : ''}
        ${q.gst_percent ? `<div><span>GST (${fmt(q.gst_percent)}%)</span><b>${money2(q.gst_amount)}</b></div>` : ''}
        <div class="grand"><span>Total</span><b>${money2(q.total)}</b></div>
      </div>
      ${q.note ? `<p class="quote-note"><b>Note from us:</b> ${esc(q.note)}</p>` : ''}
    </section>`;
  }

  function detailsHTML(v) {
    const row = (k, val) => `<div><span class="eyebrow">${k}</span><span>${esc(val) || '—'}</span></div>`;
    return `<section class="panel-card">
      <div class="panel-head"><h2>Your requirement</h2><span class="muted">Sent ${fmtDate(v.created_at)}</span></div>
      <div class="conf-meta">
        ${row('Organisation', v.org_name)}${row('Contact', `${v.contact_name} · ${v.phone}`)}
        ${row('Delivery address', v.address)}${row('Requested delivery', v.delivery_date ? fmtDate(v.delivery_date) : 'Not specified')}
        ${row('GSTIN', v.gstin)}${row('Payment', METHOD[v.payment_method] || '')}
        ${v.instructions ? `<div style="grid-column:1/-1">${row('Special instructions', v.instructions)}</div>` : ''}
      </div>
      <div class="conf-items">${v.items.map((i) => `<div class="qa-row"><span><b>${esc(i.name)}</b><br><small class="muted">${i.headcount.toLocaleString('en-IN')} people · ${fmt(i.qty)} ${esc(i.unit)}</small></span><b>${money2(i.lineTotal)}</b></div>`).join('')}</div>
      <div class="conf-total"><div><span class="lbl">Indicative total</span><small>${v.quote ? 'Replaced by your quote above.' : 'Your quote confirms the final amount.'}</small></div><b>${money2(v.indicative_total)}</b></div>
    </section>`;
  }

  function paymentsHTML(v) {
    if (!v.payments.length) return '';
    return `<section class="panel-card"><div class="panel-head"><h2>Payments received</h2><span class="muted">${money2(v.paid_total)} paid</span></div>
      ${v.payments.map((p) => `<div class="qa-row" style="padding:8px 0"><span>${PURPOSE[p.purpose] || 'Payment'} · ${p.kind === 'online' ? 'online' : 'recorded by us'}<br><small class="muted">${fmtDate(p.paid_at)}</small></span><b>${money2(p.amount)}</b></div>`).join('')}
      ${v.balance > 0 ? `<div class="qa-row" style="padding-top:12px;border-top:1px solid var(--line)"><span>Balance</span><b>${money2(v.balance)}</b></div>` : ''}
    </section>`;
  }

  function methodChoices(v) {
    const q = v.quote;
    const opts = [['cod', 'cash', 'Cash on delivery', `Pay ${money2(q.total)} when the order arrives`]];
    if (online) {
      opts.push(['online', 'card', 'Pay online', `${money2(q.total)} by UPI, card or netbanking`]);
      opts.push(['advance', 'split', 'Advance + balance', `${money2(v.advance_amount)} now (${q.advance_percent}%), the rest later`]);
    }
    const sel = opts.some((o) => o[0] === v.payment_method) ? v.payment_method : 'cod';
    return `<div class="pay-options stack" role="radiogroup" aria-label="Payment method">${opts.map(([val, ic, t, sub]) =>
      `<label class="pay-choice"><input type="radio" name="pm" value="${val}"${val === sel ? ' checked' : ''}><span class="mark">${icon('check')}</span><span class="tile">${icon(ic)}</span><span><b>${t}</b><small>${sub}</small></span></label>`).join('')}</div>
      ${online ? '' : '<p class="qa-note" style="margin-top:10px">Online payment is not available yet.</p>'}`;
  }

  function actionHTML(v) {
    const s = v.status, q = v.quote;
    const testNote = online && cfg.razorpay.mode === 'test' ? '<p class="test-note"><b>Test mode.</b> No real money is taken. Use Razorpay’s test card or UPI details.</p>' : '';
    const err = '<div class="form-error" id="act-error" role="alert" hidden></div>';
    const contact = [CONFIG.phone, CONFIG.email].filter(Boolean).join(' · ');
    if (s === 'requested' || s === 'received') {
      return `<aside class="action-card"><h2>We’re preparing your quote</h2>
        <p>We are reviewing your requirement and will send a quote. This page updates by itself, and you pay nothing until you approve it.</p>
        ${contact ? `<p class="qa-note">Questions? ${esc(contact)}</p>` : ''}
        <button class="btn btn-ghost btn-block" type="button" data-act="cancel">Cancel this requirement</button>${err}</aside>`;
    }
    if (s === 'quoted' && q) {
      if (q.expired) return `<aside class="action-card"><h2>This quote has expired</h2><p>Quotes stay open until ${fmtDate(q.valid_until)}. Please contact us and we will send a fresh one.</p>${contact ? `<p class="qa-note">${esc(contact)}</p>` : ''}</aside>`;
      return `<aside class="action-card"><span class="eyebrow">Quote ready</span><div class="act-total">${money2(q.total)}</div>
        <p class="muted" style="font-size:13px">Valid until ${fmtDate(q.valid_until)}. Nothing is charged until you approve.</p>
        <div id="approve-box"><p class="pay-q" style="margin-top:8px">How would you like to pay?</p>${methodChoices(v)}
          <button class="btn btn-accent btn-block" type="button" data-act="approve" style="margin-top:16px">Approve quote ${icon('arrow')}</button>
          <button class="btn btn-secondary btn-block" type="button" data-act="changes-toggle" style="margin-top:10px">Ask for changes</button></div>
        <div id="changes-box" hidden><label class="field"><span class="lbl">What would you like changed?</span><textarea class="input" id="changes-text" rows="4" maxlength="1000" placeholder="For example: reduce the quantity of rice, or deliver on a different date."></textarea></label>
          <button class="btn btn-primary btn-block" type="button" data-act="changes-send" style="margin-top:12px">Send to us</button>
          <button class="btn btn-ghost btn-block" type="button" data-act="changes-toggle" style="margin-top:6px">Back</button></div>
        <button class="btn btn-ghost btn-block" type="button" data-act="cancel" style="margin-top:6px">Cancel this requirement</button>${err}</aside>`;
    }
    if (s === 'changes_requested') {
      return `<aside class="action-card"><h2>We’ve got your note</h2><p>We will review it and send a revised quote.</p>
        <blockquote class="note-quote">${esc(v.change_request)}</blockquote>${contact ? `<p class="qa-note">${esc(contact)}</p>` : ''}
        <button class="btn btn-ghost btn-block" type="button" data-act="cancel">Cancel this requirement</button>${err}</aside>`;
    }
    if (s === 'approved' && v.due_now) {
      return `<aside class="action-card"><span class="eyebrow">${PURPOSE[v.due_now.purpose]} due</span><div class="act-total">${money2(v.due_now.amount)}</div>
        <p>Pay securely with Razorpay (UPI, cards, netbanking). Your order is confirmed as soon as the payment goes through.</p>${testNote}
        <button class="btn btn-accent btn-block" type="button" data-act="pay">${icon('lock')} Pay ${money2(v.due_now.amount)}</button>
        <button class="btn btn-ghost btn-block" type="button" data-act="cancel" style="margin-top:6px">Cancel this requirement</button>${err}</aside>`;
    }
    if (s === 'confirmed' || s === 'dispatched' || s === 'delivered') {
      const head = { confirmed: 'Your order is confirmed', dispatched: 'Your order is on its way', delivered: 'Delivered. Thank you!' }[s];
      let body = '';
      if (v.balance > 0 && v.payment_method === 'cod') body = `<p>Please keep <b>${money2(v.balance)}</b> ready to pay on delivery.</p>`;
      else if (v.balance > 0 && v.due_now) body = `<p>A balance of <b>${money2(v.balance)}</b> remains. You can pay it online now or on delivery.</p>${testNote}<button class="btn btn-accent btn-block" type="button" data-act="pay">${icon('lock')} Pay balance ${money2(v.due_now.amount)}</button>`;
      else if (v.balance > 0) body = `<p>A balance of <b>${money2(v.balance)}</b> is due on delivery.</p>`;
      else body = '<p>Payment received in full.</p>';
      return `<aside class="action-card"><h2>${head}</h2>${body}${contact ? `<p class="qa-note">Questions? ${esc(contact)}</p>` : ''}${err}</aside>`;
    }
    if (s === 'cancelled') return '<aside class="action-card"><h2>This requirement was cancelled</h2><p>You can start a new one any time.</p><a class="btn btn-primary btn-block" href="/catalog.html">Browse the catalog</a></aside>';
    return '';
  }

  function printHeader(v) {
    return `<div class="print-only print-head"><div><b style="font-size:20px">${esc(CONFIG.name)}</b><br>${esc(CONFIG.address || CONFIG.city || '')}
      ${CONFIG.gstin ? `<br>GSTIN: ${esc(CONFIG.gstin)}` : ''}${CONFIG.phone ? `<br>${esc(CONFIG.phone)}` : ''}${CONFIG.email ? ` · ${esc(CONFIG.email)}` : ''}</div>
      <div style="text-align:right"><b>${v.quote ? 'QUOTATION' : 'REQUIREMENT'}</b><br>${esc(v.requisition_no)}<br>${fmtDate(v.quote ? v.quote.quoted_at : v.created_at)}</div></div>`;
  }

  /* ---------- render ---------- */
  function render() {
    const v = view;
    document.title = `${v.requisition_no} — Rana Catalogue`;
    root.innerHTML = `<div class="wrap">
      <div class="page-head">
        <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="/track.html" data-act="other">Track</a><span aria-hidden="true">/</span><span aria-current="page">${esc(v.requisition_no)}</span></nav>
        <div class="page-head-row"><div><span class="eyebrow">Requirement</span><h1 class="track-title">${esc(v.requisition_no)}</h1></div>
          <div class="track-tools"><span class="pill pill--${PILL[v.status] || 'sand'}">${LABEL[v.status] || v.status}</span>
          ${v.quote ? `<button class="btn btn-secondary btn-sm" type="button" data-act="print">${icon('download')} Download quote (PDF)</button>` : ''}</div></div>
      </div>
      ${printHeader(v)}
      ${v.status === 'cancelled' ? '' : timelineHTML(v)}
      <div class="track-layout">
        <div class="track-main">${v.quote ? quoteHTML(v) : ''}${detailsHTML(v)}${paymentsHTML(v)}</div>
        <div class="track-side">${actionHTML(v)}</div>
      </div>
    </div>`;
    $$('.pay-choice input', root).forEach((i) => i.addEventListener('change', () => {}));
  }

  const showError = (msg) => { const e = $('#act-error'); if (e) { e.textContent = msg; e.hidden = false; e.scrollIntoView({ block: 'center', behavior: Rana.reduce ? 'auto' : 'smooth' }); } else toast(msg); };
  async function run(btn, fn) {
    if (busy) return; busy = true; if (btn) btn.disabled = true;
    try { await fn(); } catch (e) { showError(e.message); } finally { busy = false; if (btn && btn.isConnected) btn.disabled = false; }
  }

  /* ---------- Razorpay Checkout ---------- */
  function loadCheckout() {
    if (window.Razorpay) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load the payment window. Check your connection and try again.'));
      document.head.appendChild(s);
    });
  }
  async function pay(btn) {
    await run(btn, async () => {
      const c = await post('/api/pay/create');
      await loadCheckout();
      await new Promise((resolve) => {
        const rzp = new window.Razorpay({
          key: c.key_id, amount: c.amount, currency: c.currency, name: c.name, description: c.description,
          order_id: c.razorpay_order_id, prefill: c.prefill, theme: { color: '#3f4a2a' },
          handler: async (resp) => {
            try {
              view = await post('/api/pay/verify', resp); render();
              toast('Payment received. Thank you!'); window.scrollTo({ top: 0, behavior: Rana.reduce ? 'auto' : 'smooth' });
            } catch (e) {
              showError('Your payment went through, but we could not confirm it on this page yet. It will update shortly. Please refresh in a minute.');
            }
            resolve();
          },
          modal: { ondismiss: () => resolve() },
        });
        rzp.on('payment.failed', (r) => toast((r.error && r.error.description) || 'The payment did not go through. Please try again.'));
        rzp.open();
      });
    });
  }

  /* ---------- actions ---------- */
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const act = el.dataset.act;
    if (act === 'other') { e.preventDefault(); creds = null; try { sessionStorage.removeItem(SS); } catch (x) { /* ignore */ } history.replaceState(null, '', '/track.html'); stopPolling(); renderLookup(); }
    if (act === 'print') window.print();
    if (act === 'pay') pay(el);
    if (act === 'changes-toggle') { $('#approve-box').hidden = !$('#approve-box').hidden; $('#changes-box').hidden = !$('#changes-box').hidden; const t = $('#changes-text'); if (t && !t.closest('[hidden]')) t.focus(); }
    if (act === 'approve') run(el, async () => {
      const pm = ($('input[name="pm"]:checked', root) || {}).value;
      view = await post('/api/track/approve', { payment_method: pm }); render();
      window.scrollTo({ top: 0, behavior: Rana.reduce ? 'auto' : 'smooth' });
      toast(view.status === 'confirmed' ? 'Quote approved. Your order is confirmed.' : 'Quote approved. One step left: payment.');
    });
    if (act === 'changes-send') run(el, async () => {
      view = await post('/api/track/changes', { message: $('#changes-text').value }); render(); toast('Sent. We will send a revised quote.');
    });
    if (act === 'cancel') { if (confirm('Cancel this requirement?')) run(el, async () => { view = await post('/api/track/cancel'); render(); toast('Requirement cancelled.'); }); }
  });

  /* ---------- keep the page fresh while waiting on us ---------- */
  const sig = (v) => [v.status, v.paid_total, v.quote && v.quote.quoted_at].join('|');
  function startPolling() {
    stopPolling();
    pollTimer = setInterval(async () => {
      if (document.visibilityState !== 'visible' || busy || !view || !['requested', 'received', 'quoted', 'changes_requested', 'approved'].includes(view.status)) return;
      const t = $('#changes-text'); if (t && t.value) return;
      try { const next = await post('/api/track/lookup'); if (sig(next) !== sig(view)) { view = next; render(); toast('This requirement was updated.'); } } catch (e) { /* ignore */ }
    }, 45000);
  }
  const stopPolling = () => { clearInterval(pollTimer); pollTimer = null; };

  /* ---------- start ---------- */
  if (!creds) { renderLookup(); return; }
  try { view = await post('/api/track/lookup'); render(); startPolling(); }
  catch (e) { creds = null; renderLookup(e.message); }
});
