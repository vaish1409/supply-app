/* Item detail page */
Rana.ready(async () => {
  const { $, $$, esc, money, fmt, calc, qtyLabel, icon, catMeta, api, store, countTo, reveal, carousel, toast, bumpReq, productCard, bindCards, stepFor } = Rana;
  const root = $('#item-root');
  const id = +new URLSearchParams(location.search).get('id');

  let products;
  try { products = await api.products(); }
  catch (e) {
    root.innerHTML = '<div class="wrap"><div class="empty-page"><h1>We could not load this item.</h1><p>Please check your connection and try again.</p><button class="btn btn-primary" onclick="location.reload()">Try again</button></div></div>';
    return;
  }
  const p = products.find((x) => x.id === id);
  if (!p) {
    root.innerHTML = '<div class="wrap"><div class="empty-page"><h1>Item not found.</h1><p>It may have been removed from the catalog.</p><a class="btn btn-primary" href="/catalog.html">Back to catalog</a></div></div>';
    return;
  }

  document.title = `${p.name} — Rana Catalogue`;
  const m = catMeta(p.category);
  let hc = store.headcountOf(p.id) || store.get().people;
  const PRESETS = [50, 180, 500, 1000];
  const media = p.image_path
    ? `<img src="${esc(p.image_path)}" alt="${esc(p.name)}" decoding="async">`
    : icon(m.icon, 'pcard-icon');

  root.innerHTML = `
  <div class="wrap">
    <div class="page-head">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><a href="/catalog.html">Catalog</a><span aria-hidden="true">/</span><a href="/catalog.html?cat=${encodeURIComponent(p.category)}">${esc(p.category)}</a><span aria-hidden="true">/</span><span aria-current="page">${esc(p.name)}</span></nav>
    </div>
    <div class="item-layout">
      <div class="${m.cls}" data-reveal="left"><div class="gallery"><span class="pcard-cat">${esc(p.category)}</span>${media}</div></div>
      <div class="item-info" data-reveal="right">
        <span class="eyebrow">${esc(p.category)}</span>
        <h1>${esc(p.name)}</h1>
        <div class="item-price"><b>${money(p.price)}</b><span>per ${esc(p.unit)}</span></div>
        ${p.description ? `<p class="item-desc">${esc(p.description)}</p>` : ''}
        <div class="calc2">
          <div class="calc2-head"><span>How many people?</span><span class="muted" style="font-weight:400">Quantity updates as you type</span></div>
          <div class="stepper">
            <button class="stepper-btn" type="button" id="i-minus" aria-label="Fewer people">${icon('minus')}</button>
            <label class="stepper-val"><input type="number" min="1" inputmode="numeric" id="i-people" aria-label="Number of people"><span>people</span></label>
            <button class="stepper-btn plus" type="button" id="i-plus" aria-label="More people">${icon('plus')}</button>
          </div>
          <div class="presets" id="i-presets">${PRESETS.map((n) => `<button class="chip" type="button" data-n="${n}">${n.toLocaleString('en-IN')}</button>`).join('')}</div>
          <div class="kv">
            <div class="kv-row"><span>Per person</span><b>${fmt(p.per_person)} ${esc(p.unit)}</b></div>
            <div class="kv-row"><span>Minimum order</span><b>${fmt(p.min_qty)} ${esc(p.unit)}</b></div>
            <div class="kv-row"><span>Quantity needed</span><b id="i-qty"></b></div>
            <div class="kv-row big"><span>Indicative total</span><b id="i-total"></b></div>
          </div>
          <div class="qa-hint" id="i-hint" aria-live="polite"></div>
          <div class="actions">
            <button class="btn btn-primary btn-block" type="button" id="i-add"><span id="i-add-label">Add to requirement</span>${icon('arrow')}</button>
            <a class="btn btn-secondary btn-block" href="/catalog.html">Keep browsing</a>
          </div>
          <p class="qa-note">You get a quote before anything is charged.</p>
        </div>
      </div>
    </div>
  </div>

  <section class="info-band">
    <div class="wrap info-grid">
      <div data-reveal="up">
        <h2>How the quantity is worked out</h2>
        <div class="formula">Quantity = people × ${fmt(p.per_person)} ${esc(p.unit)} per person, rounded up, and never below the minimum order of ${fmt(p.min_qty)} ${esc(p.unit)}.
          <code>${esc(p.name)} · ${money(p.price)} / ${esc(p.unit)}</code></div>
      </div>
      <div data-reveal="up">
        <h2>What happens after you add it</h2>
        <ul class="checklist" style="color:var(--ink)">
          <li><span class="ck"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>Review your requirement and add delivery details.</li>
          <li><span class="ck"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>We send a quote. Nothing is charged yet.</li>
          <li><span class="ck"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>Approve it, then pay by COD, online or advance + balance.</li>
        </ul>
      </div>
    </div>
  </section>
  <div class="mobile-bar narrow-only"><div><small>Indicative total</small><b id="ib-total"></b></div><button class="btn btn-primary" type="button" id="ib-add">Add to requirement</button></div>
  <div id="related-slot"></div>`;

  const input = $('#i-people');
  function paint(animate) {
    const c = calc(p, hc);
    $('#i-qty').textContent = qtyLabel(p, c);
    countTo($('#i-total'), c.total, money, animate ? 200 : 0);
    countTo($('#ib-total'), c.total, money, animate ? 200 : 0);
    $('#i-hint').textContent = c.atMin ? `Minimum order is ${fmt(p.min_qty)} ${p.unit}, so that is what is quoted.` : '';
    $$('#i-presets .chip').forEach((b) => { const on = +b.dataset.n === hc; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    const inReq = store.has(p.id);
    $('#i-add-label').textContent = inReq ? 'Update requirement' : 'Add to requirement';
    $('#ib-add').textContent = inReq ? 'Update requirement' : 'Add to requirement';
  }
  input.value = hc; paint(false);
  input.addEventListener('input', () => { hc = Math.max(1, Math.floor(+input.value) || 1); paint(true); });
  input.addEventListener('blur', () => { input.value = hc; });
  $('#i-minus').addEventListener('click', () => { hc = Math.max(1, hc - stepFor(hc, -1)); input.value = hc; paint(true); });
  $('#i-plus').addEventListener('click', () => { hc += stepFor(hc, 1); input.value = hc; paint(true); });
  $('#i-presets').addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b) { hc = +b.dataset.n; input.value = hc; paint(true); } });

  const add = () => {
    const existed = store.has(p.id);
    store.add(p.id, hc); bumpReq(); paint(false);
    toast(`${existed ? 'Updated' : 'Added'} ${p.name} · ${hc.toLocaleString('en-IN')} people`, { href: '/requirement.html', label: 'View requirement' });
  };
  $('#i-add').addEventListener('click', add);
  $('#ib-add').addEventListener('click', add);

  /* related items */
  const others = products.filter((x) => x.id !== p.id).sort((a, b) => (b.category === p.category) - (a.category === p.category)).slice(0, 8);
  if (others.length) {
    $('#related-slot').innerHTML = `<section class="related"><div class="wrap">
      <div class="section-head" data-reveal="up"><div><span class="eyebrow">You may also need</span><h2 class="h2">More for ${hc.toLocaleString('en-IN')} people.</h2></div>
        <div class="carousel-nav"><button class="carousel-btn prev" type="button" aria-label="Previous items" disabled>${icon('arrow')}</button><button class="carousel-btn next" type="button" aria-label="Next items">${icon('arrow')}</button></div></div>
      <div class="carousel"><div class="carousel-viewport" id="rel-row">${others.map((o) => productCard(o, hc)).join('')}</div></div>
    </div></section>`;
    bindCards($('#rel-row'), products);
    carousel($('#related-slot .wrap'));
  }
  reveal();
});
