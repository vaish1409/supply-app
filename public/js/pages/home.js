/* Home page: calculator, category tiles, featured carousel */
Rana.ready(async () => {
  const { $, $$, esc, autosize, money, fmt, calc, icon, catMeta, api, store, countTo, reveal, carousel, toast, bumpReq, productCard, bindCards, CONFIG } = Rana;

  // "Send your requirement" goes to the best contact route that is configured.
  const cta = $('#cta-link');
  if (CONFIG.email) cta.href = `mailto:${CONFIG.email}?subject=${encodeURIComponent('Requirement enquiry')}`;
  else if (CONFIG.phone) cta.href = `tel:${CONFIG.phone.replace(/\s/g, '')}`;

  const linesEl = $('#calc-lines'), totalEl = $('#calc-total'), addBtn = $('#calc-add');
  const num = $('#calc-people'), range = $('#calc-range'), presetsEl = $('#calc-presets');
  const PRESETS = [50, 180, 500, 1000];
  let people = store.get().people, products = [], picks = [];

  const fitNum = autosize(num, 0.35);
  presetsEl.innerHTML = PRESETS.map((n) => `<button class="chip" type="button" data-n="${n}">${n.toLocaleString('en-IN')}</button>`).join('');

  function paintControls(fromInput) {
    if (!fromInput) { num.value = people; fitNum(); }
    range.value = Math.min(1000, Math.max(10, people));
    range.style.setProperty('--fill', ((range.value - range.min) / (range.max - range.min)) * 100 + '%');
    $$('.chip', presetsEl).forEach((b) => { const on = +b.dataset.n === people; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
  }
  function paintLines() {
    let sum = 0;
    picks.forEach((p, i) => {
      const c = calc(p, people); sum += c.total;
      const row = linesEl.children[i];
      row.querySelector('[data-q]').textContent = `${fmt(c.qty)} ${p.unit}`;
      countTo(row.querySelector('[data-a]'), c.total, money);
    });
    countTo(totalEl, sum, money);
  }
  function setPeople(n, fromInput) {
    people = Math.max(1, Math.floor(+n) || 1);
    paintControls(fromInput);
    paintLines();
  }

  num.addEventListener('input', () => setPeople(num.value, true));
  num.addEventListener('blur', () => { num.value = people; });
  range.addEventListener('input', () => setPeople(range.value));
  presetsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-n]'); if (b) setPeople(+b.dataset.n); });
  paintControls();

  let list;
  try { list = await api.products(); }
  catch (e) {
    linesEl.innerHTML = '<p class="muted" style="font-size:14px">We could not load the catalog just now. Please refresh in a moment.</p>';
    $('#tiles').innerHTML = $('#featured-row').innerHTML = '';
    return;
  }
  products = list;

  /* calculator: one item per category, up to three */
  const seen = new Set();
  picks = products.filter((p) => !seen.has(p.category) && seen.add(p.category)).slice(0, 3);
  if (picks.length) {
    linesEl.innerHTML = picks.map((p) => {
      const m = catMeta(p.category);
      return `<div class="calc-line ${m.cls}"><span class="tile tile-bg">${icon(m.icon)}</span>
        <span class="nm"><b>${esc(p.name)}</b><small data-q></small></span><span class="amt" data-a></span></div>`;
    }).join('');
    addBtn.disabled = false;
    paintLines();
  } else {
    linesEl.innerHTML = '<p class="muted" style="font-size:14px">Items will appear here once the catalog has been set up.</p>';
  }
  addBtn.addEventListener('click', () => {
    if (!picks.length) return;
    store.setPeople(people);
    picks.forEach((p) => store.add(p.id, people));
    bumpReq();
    toast(`Added ${picks.length} item${picks.length > 1 ? 's' : ''} for ${people.toLocaleString('en-IN')} people`, { href: '/requirement.html', label: 'View requirement' });
  });

  /* category tiles from real data */
  const order = ['Food', 'Apparel', 'Gear', 'Equipment'];
  const counts = {};
  products.forEach((p) => { counts[p.category] = (counts[p.category] || 0) + 1; });
  const cats = Object.keys(counts).sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  $('#tiles').style.minHeight = '';
  $('#tiles').innerHTML = cats.map((c) => {
    const m = catMeta(c);
    return `<a class="tile-link tile-bg ${m.cls}" href="/catalog.html?cat=${encodeURIComponent(c)}" data-reveal="up">
      <div class="tile-top"><span class="tile-ico">${icon(m.icon)}</span><span class="tile-go">${icon('arrow')}</span></div>
      <div><h3>${esc(c)}</h3><p>${esc(m.blurb)} · ${Rana.plural(counts[c], 'item', 'items')}</p></div></a>`;
  }).join('');

  /* featured carousel */
  const row = $('#featured-row');
  row.style.minHeight = '';
  const featured = products.slice(0, 8);
  row.innerHTML = featured.map((p) => productCard(p, people)).join('');
  bindCards(row, products);
  carousel($('#featured-carousel').closest('.wrap'));
  // the nav buttons live in the section head, so hand the whole wrap to the carousel helper
  reveal();
});
