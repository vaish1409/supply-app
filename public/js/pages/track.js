/* Track page: status, approve the quote, ask for changes, pay with Razorpay. The link (requirement no. + secret token) is the key. */
Rana.ready(async () => {
  const { $, esc, money, fmt, icon, api, toast } = Rana;
  const root = $('#track-root');
  const qs = new URLSearchParams(location.search), no = qs.get('req'), token = qs.get('t');
  const cfg = await Rana.config;
  const fdate = (d) => (d ? new Date((d.length <= 10 ? d + 'T00:00:00' : d.replace(' ', 'T') + 'Z')).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const post = (path, extra) => api.post(path, { req: no, token, ...extra });
  let timer = null;

  /* ---------- lost your link? find requirements by mobile OTP ---------- */
  function finder() {
    let mine = []; try { mine = JSON.parse(localStorage.getItem('rana.mine') || '[]'); } catch (e) { /* ignore */ }
    root.innerHTML = `<div class="wrap"><div class="req-top"><h1>Track your requirement</h1></div>
      <div class="conf-layout"><article class="conf-card"><h2>Find your requirements</h2>
        <p class="muted">Enter the mobile number you used. We will text you a code, then show your requirements.</p>
        <form id="find-form" novalidate style="margin-top:14px"><div class="field"><label for="find-phone">Mobile number</label>
        <input class="input" id="find-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="10-digit mobile"><div class="field-error" id="find-err"></div></div>
        <button class="btn btn-primary" type="submit" style="margin-top:12px">Send code ${icon('arrow')}</button></form><div id="find-list"></div></article>
      <aside>${mine.length ? `<div class="next-card"><h2>On this device</h2><ol>${mine.slice(0, 6).map((m) => `<li><span class="n">${icon('clipboard')}</span><span><b><a href="/track.html?req=${encodeURIComponent(m.no)}&t=${encodeURIComponent(m.t)}">${esc(m.no)}</a></b></span></li>`).join('')}</ol></div>` : ''}</aside></div></div>`;
    $('#find-form').addEventListener('submit', async (e) => {
      e.preventDefault(); const phone = $('#find-phone').value, err = $('#find-err'); err.textContent = '';
      if (phone.replace(/\D/g, '').length < 10) { err.textContent = 'Enter your 10-digit mobile number.'; return; }
      let vid; try { vid = await Rana.verifyPhone(phone, 'lookup'); } catch (x) { return; }
      try {
        const r = await api.post('/api/track/find', { phone, verification_id: vid });
        $('#find-list').innerHTML = r.orders.length ? `<div class="conf-items" style="margin-top:16px">${r.orders.map((o) => `<a class="qa-row" href="/track.html?req=${encodeURIComponent(o.requisition_no)}&t=${encodeURIComponent(o.access_token)}"><span><b>${esc(o.requisition_no)}</b><br><small class="muted">${esc(o.status.replace('_', ' '))} · ${fdate(o.created_at)}</small></span><b>${money(o.total)}</b></a>`).join('')}</div>` : '<p class="muted" style="margin-top:14px">No requirements found for this number.</p>';
      } catch (x) { err.textContent = x.message; }
    });
  }

  /* ---------- requirement view ---------- */
  const STEPS = [['requested', 'Requirement received'], ['quoted', 'Quote ready'], ['approved', 'Quote approved'], ['confirmed', 'Order confirmed'], ['dispatched', 'Dispatched'], ['delivered', 'Delivered']];
  const PAYL = { cod: 'Cash on delivery', online: 'Pay online', advance: 'Advance + balance' };
  const PURP = { full: 'Pay in full', advance: 'Pay the advance', balance: 'Pay the balance' };
  const stepIndex = (s) => (s === 'received' || s === 'changes_requested' ? 0 : STEPS.findIndex((x) => x[0] === s));

  function render(o) {
    document.title = `${o.requisition_no} — Rana Catalogue`;
    const q = o.quote, cancelled = o.status === 'cancelled', idx = stepIndex(o.status);
    const total = q ? q.total : o.indicative_total;
    const onlineOk = cfg.razorpay && cfg.razorpay.enabled;
    const lines = q ? q.lines.map((l) => ({ name: l.name, sub: `${l.headcount.toLocaleString('en-IN')} people · ${fmt(l.qty)} ${l.unit} × ${money(l.rate)}`, amt: l.amount }))
      : o.items.map((i) => ({ name: i.name, sub: `${i.headcount.toLocaleString('en-IN')} people · ${fmt(i.qty)} ${i.unit}`, amt: i.lineTotal }));
    const rows = [['Items', money(q ? q.subtotal : o.indicative_total)]];
    if (q) { if (q.delivery_charge) rows.push(['Delivery', money(q.delivery_charge)]); if (q.gst_amount) rows.push([`GST (${fmt(q.gst_percent)}%)`, money(q.gst_amount)]); }
    const opt = (v, t, d, off) => `<label class="pay-choice"${off ? ' style="opacity:.5"' : ''}><input type="radio" name="pm" value="${v}"${v === o.payment_method && !off ? ' checked' : ''}${off ? ' disabled' : ''}><span class="mark">${icon('check')}</span><span class="tile">${icon(v === 'cod' ? 'cash' : v === 'online' ? 'card' : 'split')}</span><span><b>${t}</b><small>${off ? 'Not available right now' : d}</small></span></label>`;
    const canCancel = ['requested', 'received', 'quoted', 'changes_requested'].includes(o.status) || (o.status === 'approved' && !o.paid_total);
    let action;
    if (cancelled) action = `<h2>Cancelled</h2><p class="muted">This requirement was cancelled. Contact us if this is a mistake.</p>`;
    else if (o.status === 'requested' || o.status === 'received') action = `<h2>Preparing your quote</h2><p class="muted">We are reviewing your requirement. This page updates by itself when your quote is ready, and you can come back to this link any time.</p>`;
    else if (o.status === 'changes_requested') action = `<h2>Changes requested</h2><p class="muted">We are reviewing your request and will send a revised quote.</p><p class="sum-note">${icon('clipboard')}<span>${esc(o.change_request)}</span></p>`;
    else if (o.status === 'quoted' && q.expired) action = `<h2>This quote has expired</h2><p class="muted">It was valid until ${fdate(q.valid_until)}. Please contact us and we will refresh it.</p>`;
    else if (o.status === 'quoted') action = `<h2>Approve your quote</h2><p class="muted">Valid until <b>${fdate(q.valid_until)}</b>.${q.note ? ' ' + esc(q.note) : ''}</p>
      <div class="pay-options" role="radiogroup" aria-label="Payment method" style="margin-top:12px">
        ${opt('cod', 'Cash on delivery', `Pay ${money(total)} when it arrives`)}
        ${opt('online', 'Pay online', `${money(total)} now by UPI, card or netbanking`, !onlineOk)}
        ${opt('advance', 'Advance + balance', `${money(o.advance_amount)} now (${fmt(q.advance_percent)}%), ${money(total - o.advance_amount)} later`, !onlineOk)}</div>
      <div class="form-error" id="t-err" role="alert" hidden></div>
      <button class="btn btn-accent btn-block" id="approve" type="button" style="margin-top:14px">Approve quote ${icon('arrow')}</button>
      <div id="chg-box" hidden style="margin-top:12px"><div class="field"><label for="chg">What would you like changed?</label><textarea class="input" id="chg" rows="3" maxlength="1000"></textarea></div><button class="btn btn-secondary btn-block" id="chg-send" type="button" style="margin-top:8px">Send to us</button></div>
      <div class="act-row"><button class="linkbtn" id="chg-toggle" type="button">Ask for changes</button><button class="linkbtn" id="print" type="button">Download quote (PDF)</button></div>`;
    else if (o.due_now) action = `<h2>${o.status === 'approved' ? 'Complete your payment' : 'Pay the balance online'}</h2><p class="muted">${o.status === 'approved' ? 'Your quote is approved. Pay to confirm the order.' : 'Your order is confirmed. You can pay the balance now, or on delivery.'}</p>
      <div class="sum-total" style="margin:12px 0"><span>${esc(PURP[o.due_now.purpose])}</span><b>${money(o.due_now.amount)}</b></div>
      <div class="form-error" id="t-err" role="alert" hidden></div>
      <button class="btn btn-accent btn-block" id="pay" type="button" style="margin-top:10px">Pay ${money(o.due_now.amount)} securely ${icon('arrow')}</button>
      <p class="sum-note" style="margin-top:12px">${icon('lock')}<span>Payments are processed by Razorpay. We never see your card details.</span></p>
      <div class="act-row"><button class="linkbtn" id="print" type="button">Download quote (PDF)</button></div>`;
    else action = `<h2>${esc((STEPS[idx] || [0, o.status])[1])}</h2><p class="muted">${o.payment_status === 'paid' ? `Paid ${money(o.paid_total)}. Thank you.` : o.payment_method === 'cod' ? `Pay ${money(o.balance)} on delivery.` : `Balance ${money(o.balance)} is due on delivery.`}</p><div class="act-row"><button class="linkbtn" id="print" type="button">Download quote (PDF)</button></div>`;

    root.innerHTML = `<div class="wrap">
      <section class="thanks"><span class="eyebrow">Requirement</span><h1>${esc(o.requisition_no)}</h1><p>${esc(o.org_name || o.contact_name)} · ${esc(o.address)}</p></section>
      <div class="conf-layout">
        <article class="conf-card">
          <div class="conf-top"><div><span class="eyebrow">${q ? 'Quote' : 'Indicative total'}</span><h2>${money(total)}</h2></div><span class="pill ${cancelled ? 'pill--brick' : 'pill--sand'}">${esc(cancelled ? 'Cancelled' : o.status === 'changes_requested' ? 'Changes requested' : (STEPS[idx] || [0, o.status])[1])}</span></div>
          <div class="conf-items">${lines.map((l) => `<div class="qa-row"><span><b>${esc(l.name)}</b><br><small class="muted">${esc(l.sub)}</small></span><b>${money(l.amt)}</b></div>`).join('')}</div>
          <div class="sum-rows">${rows.map((r) => `<div><span>${r[0]}</span><span>${r[1]}</span></div>`).join('')}</div>
          <div class="conf-total"><div><span class="lbl">${q ? 'Total' : 'Indicative total'}</span><small>${q ? (PAYL[o.payment_method] ? 'Payment: ' + PAYL[o.payment_method] : '') : 'Your quote confirms the final amount.'}</small></div><b>${money(total)}</b></div>
          ${o.payments.length ? `<div class="sum-rows">${o.payments.map((p) => `<div><span>Paid · ${esc(p.purpose)} (${esc(p.kind === 'online' ? 'online' : 'recorded')})</span><span>${money(p.amount)}</span></div>`).join('')}<div><span><b>Balance</b></span><span><b>${money(o.balance)}</b></span></div></div>` : ''}
        </article>
        <aside>
          <div class="next-card"><h2 style="margin-bottom:12px">Status</h2><ol>${STEPS.map((s, i) => `<li class="${!cancelled && i < idx ? 'done' : ''}" ${!cancelled && i === idx ? 'aria-current="step"' : ''}><span class="n">${!cancelled && i < idx ? icon('check') : i + 1}</span><span><b>${s[1]}</b></span></li>`).join('')}</ol></div>
          <div class="conf-card" id="action-card" style="margin-top:16px">${action}${canCancel && !cancelled ? '<div class="act-row"><button class="linkbtn danger" id="cancel" type="button">Cancel this requirement</button></div>' : ''}</div>
        </aside></div></div>`;

    const err = (m) => { const e = $('#t-err'); if (e) { e.textContent = m; e.hidden = false; } else toast(m); };
    const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
    on('#print', () => window.print());
    on('#chg-toggle', () => { $('#chg-box').hidden = !$('#chg-box').hidden; });
    on('#chg-send', async (ev) => {
      const b = ev.currentTarget; b.disabled = true;
      try { render(await post('/api/track/changes', { message: $('#chg').value })); toast('Sent. We will revise your quote.'); } catch (x) { b.disabled = false; err(x.message); }
    });
    on('#cancel', async () => {
      if (!confirm('Cancel this requirement?')) return;
      try { render(await post('/api/track/cancel')); toast('Cancelled'); } catch (x) { err(x.message); }
    });
    on('#approve', async (ev) => {
      const b = ev.currentTarget, pm = ($('input[name=pm]:checked') || {}).value; b.disabled = true;
      try { const r = await post('/api/track/approve', { payment_method: pm }); render(r); if (r.due_now) pay(); else toast('Quote approved'); }
      catch (x) { b.disabled = false; err(x.message); }
    });
    on('#pay', pay);
  }

  function loadRzp() {
    return new Promise((ok, bad) => {
      if (window.Razorpay) return ok();
      const s = document.createElement('script'); s.src = 'https://checkout.razorpay.com/v1/checkout.js'; s.onload = ok;
      s.onerror = () => bad(new Error('Could not load the payment window. Check your connection and try again.')); document.body.appendChild(s);
    });
  }
  async function pay() {
    const showErr = (m) => { const e = $('#t-err'); if (e) { e.textContent = m; e.hidden = false; } else toast(m); };
    const btn = $('#pay'); if (btn) btn.disabled = true;
    try {
      const c = await post('/api/pay/create');
      await loadRzp();
      const rz = new window.Razorpay({
        key: c.key_id, amount: c.amount, currency: c.currency, name: c.name, description: c.description, order_id: c.razorpay_order_id, prefill: c.prefill, theme: { color: '#3f4a2a' },
        handler: async (r) => {
          const card = $('#action-card'); if (card) card.innerHTML = '<h2>Confirming payment…</h2><p class="muted">Please do not close this page or pay again.</p>';
          try { await post('/api/pay/verify', r); toast('Payment received. Thank you!'); }
          catch (x) { toast('Payment received. We are confirming it; this page will update shortly.'); }
          load();
        },
        modal: { ondismiss: () => { if (btn) btn.disabled = false; showErr('The payment window was closed before the payment finished.'); } },
      });
      rz.on('payment.failed', (r) => { if (btn) btn.disabled = false; showErr((r.error && r.error.description) || 'The payment failed. Please try again.'); });
      rz.open();
    } catch (x) { if (btn) btn.disabled = false; showErr(x.message); }
  }

  async function load() {
    try { const o = await post('/api/track/lookup'); render(o); schedule(o); }
    catch (x) { root.innerHTML = `<div class="wrap"><div class="empty-page"><h1>We could not open that requirement.</h1><p>${esc(x.message)}</p><a class="btn btn-primary" href="/track.html">Find my requirements</a></div></div>`; }
  }
  // While waiting for a quote or a payment confirmation, refresh quietly every 30 seconds.
  function schedule(o) {
    clearTimeout(timer);
    if (['requested', 'received', 'changes_requested', 'approved'].includes(o.status)) timer = setTimeout(() => { if (!document.hidden && !document.querySelector('.razorpay-container')) load(); else schedule(o); }, 30000);
  }
  if (no && token) load(); else finder();
});
