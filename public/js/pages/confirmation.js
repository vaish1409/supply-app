/* Confirmation page: shows the requirement that was just submitted on this device */
Rana.ready(() => {
  const { $, esc, money, fmt, icon, catMeta, reveal } = Rana;
  const root = $('#conf-root');
  const req = new URLSearchParams(location.search).get('req');

  let order = null;
  try { order = JSON.parse(sessionStorage.getItem('rana.lastOrder')); } catch (e) { /* ignore */ }
  if (!order || !order.requisition_no || (req && order.requisition_no !== req)) {
    root.innerHTML = `<div class="wrap"><div class="empty-page">
      <h1>${req ? `We can’t show ${esc(req)} here.` : 'No requirement to show.'}</h1>
      <p>For privacy, a submitted requirement is shown only on the device and browser it was sent from. If you have sent one, we will contact you with your quote.</p>
      <a class="btn btn-primary" href="/catalog.html">Back to catalog</a></div></div>`;
    return;
  }

  const PAY = { cod: 'Cash on delivery', online: 'Pay online', advance: 'Advance + balance' };
  const first = (order.contact_name || '').trim().split(/\s+/)[0] || 'there';
  const heads = [...new Set(order.items.map((i) => i.headcount))];
  const headcount = heads.length === 1 ? `${heads[0].toLocaleString('en-IN')} people` : 'Varies by item';
  const when = order.delivery_date ? new Date(order.delivery_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not specified';
  document.title = `${order.requisition_no} — Rana Catalogue`;

  const trackUrl = `/track.html?req=${encodeURIComponent(order.requisition_no)}&t=${encodeURIComponent(order.access_token || '')}`;
  const meta = (k, v) => `<div><span class="eyebrow">${k}</span><span>${esc(v) || '—'}</span></div>`;
  root.innerHTML = `<div class="wrap">
    <section class="thanks" data-reveal="up">
      <span class="badge" aria-hidden="true">${icon('check')}</span>
      <span class="eyebrow">Requirement received</span>
      <h1>Thank you, ${esc(first)}.</h1>
      <p>Your mobile number is verified and your requirement is with us. We will review it and prepare a quote. Nothing has been charged. Keep your tracking link: you approve the quote and pay there.</p>
    </section>
    <div class="conf-layout">
      <article class="conf-card" data-reveal="left">
        <div class="conf-top"><div><span class="eyebrow">Requirement number</span><h2>${esc(order.requisition_no)}</h2></div><span class="pill pill--sand">Received</span></div>
        <div class="conf-meta">
          ${meta('Organisation', order.org_name)}
          ${meta('Contact', `${order.contact_name} · ${order.phone}`)}
          ${meta('Delivery address', order.address)}
          ${meta('Requested delivery', when)}
          ${meta('Headcount', headcount)}
          ${meta('Payment after approval', PAY[order.payment_method] || '')}
        </div>
        <div class="conf-items">${order.items.map((i) => `<div class="qa-row"><span><b>${esc(i.name)}</b><br><small class="muted">${i.headcount.toLocaleString('en-IN')} people · ${fmt(i.qty)} ${esc(i.unit)}</small></span><b>${money(i.lineTotal)}</b></div>`).join('')}</div>
        <div class="conf-total"><div><span class="lbl">Indicative total</span><small>Your quote confirms the final amount.</small></div><b>${money(order.total)}</b></div>
      </article>
      <aside>
        <div class="next-card" data-reveal="right">
          <h2>What happens next</h2>
          <ol>
            <li class="done"><span class="n">${icon('check')}</span><span><b>Requirement received</b><small>${esc(order.requisition_no)} is with us.</small></span></li>
            <li><span class="n">2</span><span><b>We review and send a quote</b><small>We will contact you on ${esc(order.phone)}. You can also track it here.</small></span></li>
            <li><span class="n">3</span><span><b>You approve the quote</b><small>You pay only after you are happy with the price.</small></span></li>
            <li><span class="n">4</span><span><b>Pay and receive</b><small>${esc(PAY[order.payment_method] || 'As you chose')}, then dispatch.</small></span></li>
          </ol>
        </div>
        <div class="conf-actions">
          <a class="btn btn-primary btn-block" href="${trackUrl}">Track &amp; approve your quote ${icon('arrow')}</a>
          <button class="btn btn-secondary btn-block" type="button" id="copy-btn">Copy your tracking link</button>
          <button class="btn btn-secondary btn-block" type="button" id="print-btn">${icon('download')} Download requirement (PDF)</button>
          <a class="btn btn-ghost btn-block" href="/catalog.html">Back to catalog</a>
        </div>
      </aside>
    </div>
  </div>`;
  $('#print-btn').addEventListener('click', () => window.print());
  $('#copy-btn').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.origin + trackUrl); Rana.toast('Tracking link copied'); }
    catch (e) { window.prompt('Copy your tracking link:', location.origin + trackUrl); }
  });
  reveal();
});
