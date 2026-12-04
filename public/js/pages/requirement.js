/* Requirement page: delivery details, payment preference, submit for quote */
Rana.ready(async () => {
  const { $, $$, esc, money, fmt, icon, catMeta, api, account, store, quickAdd } = Rana;
  const root = $('#req-root');
  const CONTACT_KEY = 'rana.contact.v1';

  let products;
  try { products = await api.products(); }
  catch (e) {
    root.innerHTML = '<div class="wrap"><div class="empty-page"><h1>We could not load your requirement.</h1><p>Please check your connection and try again.</p><button class="btn btn-primary" data-reload>Try again</button></div></div>';
    return;
  }

  const cfg = await api.config();
  const online = cfg.razorpay && cfg.razorpay.enabled;
  const acct = account.info() || {};
  const remembered = (() => { try { return JSON.parse(localStorage.getItem(CONTACT_KEY)) || {}; } catch (e) { return {}; } })();
  // Logged-in details win, then whatever this browser used last time.
  const saved = { org_name: acct.org_name || remembered.org_name, contact_name: acct.name || remembered.contact_name, phone: acct.phone || remembered.phone, gstin: acct.gstin || remembered.gstin, address: acct.address || remembered.address };
  let built = false, submitting = false;

  function emptyPage() {
    built = false;
    root.innerHTML = `<div class="wrap"><div class="empty-page">
      <h1>Your requirement is empty.</h1>
      <p>Pick the items you need and set a headcount. We will work out the quantities and send you a quote.</p>
      <a class="btn btn-primary" href="/catalog.html">Browse the catalog ${icon('arrow')}</a></div></div>`;
  }

  function shell() {
    built = true;
    const today = new Date().toISOString().slice(0, 10);
    root.innerHTML = `<div class="wrap">
      <div class="req-top">
        <h1>Your requirement</h1>
        <div class="stepper-flow" aria-label="Progress">
          <span class="st done"><span class="dot">${icon('check')}</span>Requirement</span><span class="bar on"></span>
          <span class="st now"><span class="dot">2</span>Delivery</span><span class="bar"></span>
          <span class="st"><span class="dot">3</span>Submit</span>
        </div>
      </div>
      <div class="progress-bars" aria-hidden="true"><i class="on"></i><i class="on"></i><i></i></div>
      <div class="req-layout">
        <form class="form-card" id="req-form" novalidate>
          <h2>Delivery details</h2>
          <div class="form-grid">
            <div class="field"><label for="f-org">Organisation</label><input class="input" id="f-org" name="org_name" autocomplete="organization" placeholder="Unit, school, office or company" value="${esc(saved.org_name || '')}"></div>
            <div class="field"><label for="f-contact">Contact name <span aria-hidden="true">*</span></label><input class="input" id="f-contact" name="contact_name" autocomplete="name" required value="${esc(saved.contact_name || '')}"><div class="field-error" data-err="contact_name"></div></div>
            <div class="field"><label for="f-phone">Phone <span aria-hidden="true">*</span></label><input class="input" id="f-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" required value="${esc(saved.phone || '')}"><div class="field-error" data-err="phone"></div></div>
            <div class="field"><label for="f-gstin">GSTIN</label><input class="input" id="f-gstin" name="gstin" maxlength="15" autocapitalize="characters" placeholder="Optional · 15 characters" value="${esc(saved.gstin || '')}"><div class="field-error" data-err="gstin"></div></div>
            <div class="field full"><label for="f-address">Delivery address <span aria-hidden="true">*</span></label><textarea class="input" id="f-address" name="address" rows="3" autocomplete="street-address" required>${esc(saved.address || '')}</textarea><div class="field-error" data-err="address"></div></div>
            <div class="field"><label for="f-date">Requested delivery date</label><input class="input" id="f-date" name="delivery_date" type="date" min="${today}"></div>
            <div class="field full"><label for="f-notes">Special instructions</label><textarea class="input" id="f-notes" name="instructions" rows="2" placeholder="Gate timings, packing, contact on arrival…"></textarea></div>
          </div>
          <p class="pay-q" id="pay-q">How would you like to pay once your quote is approved?</p>
          <div class="pay-options" role="radiogroup" aria-labelledby="pay-q">
            <label class="pay-choice"><input type="radio" name="payment_method" value="cod" checked><span class="mark">${icon('check')}</span><span class="tile">${icon('cash')}</span><span><b>Cash on delivery</b><small>Pay when the order arrives</small></span></label>
            ${online ? `<label class="pay-choice"><input type="radio" name="payment_method" value="online"><span class="mark">${icon('check')}</span><span class="tile">${icon('card')}</span><span><b>Pay online</b><small>UPI, cards or netbanking</small></span></label>
            <label class="pay-choice"><input type="radio" name="payment_method" value="advance"><span class="mark">${icon('check')}</span><span class="tile">${icon('split')}</span><span><b>Advance + balance</b><small>${cfg.advance_percent}% now, the rest on delivery</small></span></label>` : ''}
          </div>
          ${online ? '' : '<p class="qa-note" style="margin-top:10px">Online payment is coming soon. For now, you pay on delivery once you approve the quote.</p>'}
          <div class="form-error" id="form-error" role="alert" hidden></div>
        </form>
        <aside class="summary" id="summary" aria-label="Requirement summary"></aside>
      </div>
    </div>`;
    $('#req-form').addEventListener('submit', onSubmit);
    $('#req-form').addEventListener('input', (e) => {
      e.target.classList.remove('invalid');
      const err = $(`[data-err="${e.target.name}"]`); if (err) err.textContent = '';
    });
    $('#summary').addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]'), ed = e.target.closest('[data-edit]');
      if (rm) store.remove(rm.dataset.rm);
      if (ed) { const l = store.lines(products).find((x) => x.product.id === +ed.dataset.edit); if (l) quickAdd.open(l.product, l.hc, ed); }
    });
  }

  function paintSummary() {
    const lines = store.lines(products), total = store.total(lines);
    $('#summary').innerHTML = `<h2>Requirement summary</h2>
      <p class="plan">${Rana.plural(lines.length, 'item', 'items')}</p>
      <div class="sum-list">${lines.map((l) => {
        const m = catMeta(l.product.category);
        return `<div class="sum-item"><span class="tile">${icon(m.icon)}</span>
          <div class="nm"><b>${esc(l.product.name)}</b><small>${l.hc.toLocaleString('en-IN')} people · ${fmt(l.qty)} ${esc(l.product.unit)}</small>
            <button class="rm" type="button" data-edit="${l.product.id}">Edit</button> · <button class="rm" type="button" data-rm="${l.product.id}">Remove</button></div>
          <div class="amt">${money(l.total)}</div></div>`;
      }).join('')}</div>
      <div class="sum-rows"><div><span>Items</span><span>${lines.length}</span></div><div><span>Delivery &amp; taxes</span><span>Added in your quote</span></div></div>
      <div class="sum-total"><span>Indicative total</span><b>${money(total)}</b></div>
      <button class="btn btn-accent btn-block" type="submit" form="req-form" id="submit-btn"${submitting ? ' disabled' : ''}>${submitting ? 'Submitting…' : 'Verify mobile &amp; submit'} ${icon('arrow')}</button>
      <div class="sum-note">${icon('lock')}<span>You will not be charged now. We confirm your mobile number with a one-time code, review your requirement and send a quote. You pay only after you approve it.</span></div>`;
  }

  function render() {
    if (!store.lines(products).length) { if (!submitting) emptyPage(); return; }
    if (!built) shell();
    paintSummary();
  }

  function validate(f) {
    const errs = {};
    if (!f.contact_name.trim()) errs.contact_name = 'Please enter a contact name.';
    const digits = f.phone.replace(/\D/g, '');
    if (!f.phone.trim()) errs.phone = 'Please enter a phone number.';
    else if (digits.length < 10) errs.phone = 'Enter a phone number with at least 10 digits.';
    if (!f.address.trim()) errs.address = 'Please enter the delivery address.';
    if (f.gstin && !/^[0-9A-Z]{15}$/.test(f.gstin)) errs.gstin = 'GSTIN should be 15 letters and digits.';
    return errs;
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    const form = e.currentTarget, data = Object.fromEntries(new FormData(form).entries());
    data.gstin = (data.gstin || '').trim().toUpperCase();
    $$('.input.invalid', form).forEach((i) => i.classList.remove('invalid'));
    $$('[data-err]', form).forEach((el) => { el.textContent = ''; });
    const errs = validate(data);
    const keys = Object.keys(errs);
    if (keys.length) {
      keys.forEach((k) => { $(`[data-err="${k}"]`, form).textContent = errs[k]; const inp = form.elements[k]; if (inp) inp.classList.add('invalid'); });
      form.elements[keys[0]].focus();
      return;
    }
    const lines = store.lines(products);
    const err = $('#form-error'); err.hidden = true;
    submitting = true; paintSummary();
    try {
      // Mobile OTP: the buyer must prove they own this number before the requirement is accepted.
      let verification_id;
      try { verification_id = await Rana.verifyPhone(data.phone, 'order'); }
      catch (c) { submitting = false; paintSummary(); return; } // dialog closed
      const res = await api.submit({
        ...data, verification_id,
        items: lines.map((l) => ({ product_id: l.product.id, headcount: l.hc }))
      });
      try { const mine = JSON.parse(localStorage.getItem('rana.mine') || '[]'); mine.unshift({ no: res.requisition_no, t: res.access_token, at: Date.now() }); localStorage.setItem('rana.mine', JSON.stringify(mine.slice(0, 20))); } catch (x) { /* ignore */ }
      if (!account.token()) try { localStorage.setItem(CONTACT_KEY, JSON.stringify({ org_name: data.org_name, contact_name: data.contact_name, phone: data.phone, gstin: data.gstin, address: data.address })); } catch (x) { /* ignore */ }
      try {
        sessionStorage.setItem('rana.lastOrder', JSON.stringify({
          requisition_no: res.requisition_no, total: res.total, items: res.items, access_token: res.access_token,
          org_name: data.org_name, contact_name: data.contact_name, phone: data.phone, address: data.address,
          delivery_date: data.delivery_date, payment_method: data.payment_method, submitted_at: new Date().toISOString()
        }));
      } catch (x) { /* ignore */ }
      store.clear();
      location.href = `/confirmation.html?req=${encodeURIComponent(res.requisition_no)}`;
    } catch (ex) {
      submitting = false; paintSummary();
      err.textContent = ex.message; err.hidden = false;
      err.scrollIntoView({ block: 'center', behavior: Rana.reduce ? 'auto' : 'smooth' });
    }
  }

  store.subscribe(render);
  render();
});
