/* Catalog page: filters, grid, sticky requirement panel, planning headcount */
Rana.ready(async () => {
  const { $, $$, esc, autosize, money, fmt, icon, catMeta, api, store, reveal, productCard, bindCards, setCardPeople, stepFor } = Rana;
  const grid = $('#grid'), chipsEl = $('#chips'), side = $('#req-side'), mbar = $('#mbar');
  const planInput = $('#plan-input');

  let products;
  try { products = await api.products(); }
  catch (e) {
    grid.innerHTML = '<div class="empty">We could not load the catalog. <button class="btn btn-secondary btn-sm" id="retry" type="button">Try again</button></div>';
    $('#retry').addEventListener('click', () => location.reload());
    return;
  }

  const cats = [...new Set(products.map((p) => p.category))];
  const params = new URLSearchParams(location.search);
  const wanted = (params.get('cat') || '').toLowerCase();
  const state = { cat: cats.find((c) => c.toLowerCase() === wanted) || 'All', q: '', sort: 'featured' };

  /* planning headcount */
  planInput.value = store.get().people;
  const fitPlan = autosize(planInput, 0.35);
  planInput.addEventListener('input', () => { const n = Math.floor(+planInput.value); if (n >= 1) store.setPeople(n); });
  planInput.addEventListener('blur', () => { planInput.value = store.get().people; fitPlan(); });
  const bump = (d) => { const n = store.get().people; const v = Math.max(1, n + d * stepFor(n, d)); planInput.value = v; fitPlan(); store.setPeople(v); };
  $('#plan-minus').addEventListener('click', () => bump(-1));
  $('#plan-plus').addEventListener('click', () => bump(1));

  /* filters */
  function paintChips() {
    chipsEl.innerHTML = ['All', ...cats].map((c) => `<button class="chip${c === state.cat ? ' active' : ''}" type="button" data-cat="${esc(c)}" aria-pressed="${c === state.cat}">${esc(c)}</button>`).join('');
  }
  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    state.cat = b.dataset.cat; paintChips(); paintGrid(false);
  });
  $('#q').addEventListener('input', (e) => { state.q = e.target.value.trim().toLowerCase(); paintGrid(false); });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; paintGrid(false); });

  function filtered() {
    const list = products.filter((p) => (state.cat === 'All' || p.category === state.cat)
      && (!state.q || `${p.name} ${p.description} ${p.category}`.toLowerCase().includes(state.q)));
    if (state.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    if (state.sort === 'low') list.sort((a, b) => a.price - b.price);
    if (state.sort === 'high') list.sort((a, b) => b.price - a.price);
    return list;
  }
  function paintGrid(first) {
    const list = filtered(), n = store.get().people;
    grid.innerHTML = list.length
      ? list.map((p) => productCard(p, n, { reveal: first })).join('')
      : '<div class="empty">No items match your search. <button class="btn btn-secondary btn-sm" id="clear" type="button">Clear filters</button></div>';
    if (first) reveal(grid);
    const clear = $('#clear');
    if (clear) clear.addEventListener('click', () => { state.cat = 'All'; state.q = ''; $('#q').value = ''; paintChips(); paintGrid(false); });
  }
  bindCards(grid, products);

  /* requirement side panel + phone bar */
  function paintReq() {
    const lines = store.lines(products), total = store.total(lines);
    if (!lines.length) {
      side.innerHTML = `<div class="req-side-head"><h2>Your requirement</h2><span class="pill pill--sand">0</span></div>
        <p class="req-empty">No items yet. Set a headcount, then use Quick add on any item.</p>
        <p class="req-note">You get a quote before anything is charged.</p>`;
      mbar.classList.add('is-empty'); mbar.innerHTML = '';
      return;
    }
    side.innerHTML = `<div class="req-side-head"><h2>Your requirement</h2><span class="pill pill--sand">${lines.length}</span></div>
      <div class="req-list">${lines.map((l) => {
        const m = catMeta(l.product.category);
        return `<div class="req-item ${m.cls}"><span class="tile tile-bg">${icon(m.icon)}</span>
          <div class="nm"><b>${esc(l.product.name)}</b><small>${l.hc.toLocaleString('en-IN')} people · ${fmt(l.qty)} ${esc(l.product.unit)}</small></div>
          <div><div class="amt">${money(l.total)}</div><button class="rm" type="button" data-rm="${l.product.id}" aria-label="Remove ${esc(l.product.name)}">Remove</button></div></div>`;
      }).join('')}</div>
      <div class="req-total"><span class="lbl">Indicative total</span><b>${money(total)}</b></div>
      <a class="btn btn-primary btn-block" href="/requirement.html">Review requirement ${icon('arrow')}</a>
      <p class="req-note">Indicative only. You get a quote before anything is charged.</p>`;
    mbar.classList.remove('is-empty');
    mbar.innerHTML = `<div><small>${Rana.plural(lines.length, 'item', 'items')} · indicative total</small><b>${money(total)}</b></div>
      <a class="btn btn-primary btn-sm" href="/requirement.html">Review ${icon('arrow')}</a>`;
  }
  side.addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) store.remove(b.dataset.rm); });

  let lastPeople = store.get().people;
  store.subscribe((s) => {
    if (s.people !== lastPeople) { lastPeople = s.people; setCardPeople(grid, products, s.people); if (document.activeElement !== planInput) planInput.value = s.people; fitPlan(); }
    paintReq();
  });

  paintChips();
  paintGrid(true);
  paintReq();
});
