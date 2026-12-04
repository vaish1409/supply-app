/* =========================================================
   Rana Catalogue — shared storefront code (no build step)
   Exposes window.Rana. Page scripts live in /js/pages/*.js
   ========================================================= */
(function () {
  'use strict';

  /* Contact details are filled in from the server (BUSINESS_PHONE / BUSINESS_EMAIL / BUSINESS_CITY in .env). */
  const CONFIG = { name: 'Rana Catalogue', tagline: 'Bulk & institutional supply', phone: '', email: '', city: '' };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ready = (fn) => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn());

  /* ---------- formatting & maths (same rules as the server) ---------- */
  const money = (n) => '₹\u00a0' + Math.round(+n || 0).toLocaleString('en-IN');
  // Exact amounts (paise shown only when there are any): used for quotes and payments where rounding would mislead.
  const money2 = (n) => { n = +n || 0; return '₹\u00a0' + (Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })); };
  const fmt = (n) => (+(+n).toFixed(2)).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function calc(p, headcount) {
    const hc = Math.max(0, Math.floor(+headcount || 0));
    let qty = Math.ceil(hc * p.per_person * 100 - 1e-9) / 100;
    let atMin = false;
    if (qty < p.min_qty) { qty = p.min_qty; atMin = true; }
    const total = Math.round(qty * p.price * 100) / 100;
    return { hc, qty, total, atMin };
  }
  const qtyLabel = (p, c) => `${fmt(c.qty)} ${p.unit}`;
  const stepFor = (n, dir) => { const m = dir < 0 ? n - 1 : n; return m >= 100 ? 10 : m >= 20 ? 5 : 1; };

  /* ---------- icons ---------- */
  const P = {
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    clipboard: '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5h6v3H9zM8.5 12h7M8.5 16h5"/>',
    users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M17.5 14c2.2.2 3.8 1.9 3.8 4.2"/>',
    shield: '<path d="M12 3l7 3v5.5c0 4.3-2.9 7.6-7 9.5-4.1-1.9-7-5.2-7-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
    receipt: '<path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    truck: '<path d="M3 6.5h11v9H3zM14 10h4l3 3v2.5h-7"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    cash: '<rect x="3" y="6.5" width="18" height="11" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 9.5v.01M17.5 14.5v.01"/>',
    card: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>',
    split: '<path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5H12z"/><path d="M15 3.8a8.5 8.5 0 0 1 5.2 5.2H15z"/>',
    wheat: '<path d="M12 21V8M12 8c0-2 1.2-3.5 3-4 .3 2-.8 3.7-3 4zM12 8c0-2-1.2-3.5-3-4-.3 2 .8 3.7 3 4zM12 13c0-2 1.2-3.5 3-4 .3 2-.8 3.7-3 4zM12 13c0-2-1.2-3.5-3-4-.3 2 .8 3.7 3 4zM12 18c0-2 1.2-3.5 3-4 .3 2-.8 3.7-3 4zM12 18c0-2-1.2-3.5-3-4-.3 2 .8 3.7 3 4z"/>',
    shirt: '<path d="M8.5 4L3.5 7l2.2 4 2.3-1V20h8V10l2.3 1 2.2-4-5-3c-.5 1.4-1.8 2.2-3.5 2.2S9 5.4 8.5 4z"/>',
    pack: '<path d="M8 8a4 4 0 0 1 8 0"/><rect x="5.5" y="8" width="13" height="12.5" rx="3"/><path d="M9 14h6M9 17.5h6"/>',
    kit: '<rect x="3.5" y="7" width="17" height="13" rx="2"/><path d="M9 7V5h6v2M12 10.5v6M9 13.5h6"/>',
    box: '<path d="M3.5 7.5L12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5L12 11.5l8.5-4M12 11.5v9"/>',
    file: '<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 12h6M9 16h6"/>',
    download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>'
  };
  const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || P.box}</svg>`;

  const CATS = {
    food: { cls: 'cat-food', icon: 'wheat', blurb: 'Rations & staples' },
    apparel: { cls: 'cat-apparel', icon: 'shirt', blurb: 'Uniforms & wear' },
    gear: { cls: 'cat-gear', icon: 'pack', blurb: 'Packs & field gear' },
    equipment: { cls: 'cat-equipment', icon: 'kit', blurb: 'Kits & equipment' }
  };
  const catMeta = (c) => CATS[String(c || '').toLowerCase()] || { cls: 'cat-other', icon: 'box', blurb: 'Bulk supply' };

  /* ---------- API ---------- */
  let productsPromise = null, configPromise = null;
  const api = {
    products() {
      if (!productsPromise) {
        productsPromise = fetch('/api/products')
          .then((r) => { if (!r.ok) throw new Error('Could not load the catalog.'); return r.json(); })
          .then((rows) => rows.map((p) => ({ ...p, price: +p.price, per_person: +p.per_person, min_qty: +p.min_qty })))
          .catch((e) => { productsPromise = null; throw e; });
      }
      return productsPromise;
    },
    config() {
      if (!configPromise) {
        configPromise = fetch('/api/config').then((r) => (r.ok ? r.json() : Promise.reject(new Error('config'))))
          .then((c) => { Object.assign(CONFIG, c.business || {}, { name: CONFIG.name }); return c; })
          .catch(() => ({ razorpay: { enabled: false, mode: 'off' }, advance_percent: 50, business: {} }));
      }
      return configPromise;
    },
    /** JSON request helper. Sends the customer login token when there is one. Throws Error(message) on failure. */
    async request(method, path, body) {
      const headers = { 'Content-Type': 'application/json' };
      const t = account.token();
      if (t) headers.Authorization = 'Bearer ' + t;
      const r = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { const e = new Error(data.error || 'Something went wrong. Please try again.'); e.status = r.status; throw e; }
      return data;
    },
    submit(payload) { return api.request('POST', '/api/orders', payload); }
  };

  /* ---------- customer account (optional login, kept in localStorage) ---------- */
  const ACC_KEY = 'rana.customer.v1';
  let memAcc = null;
  const accRead = () => {
    if (memAcc) return memAcc;
    try { memAcc = JSON.parse(localStorage.getItem(ACC_KEY)) || {}; } catch (e) { memAcc = {}; }
    return memAcc;
  };
  const account = {
    token: () => accRead().token || null,
    info: () => accRead().customer || null,
    customer: () => accRead().customer || null,
    headers() { const t = accRead().token; return t ? { Authorization: 'Bearer ' + t } : {}; },
    save(token, customer) { memAcc = { token, customer }; try { localStorage.setItem(ACC_KEY, JSON.stringify(memAcc)); } catch (e) { /* ignore */ } paintAccount(); },
    clear() { memAcc = {}; try { localStorage.removeItem(ACC_KEY); } catch (e) { /* ignore */ } paintAccount(); }
  };
  // Keeps the header's login button in step with the login state (first name, or "Log in").
  function paintAccount() {
    const c = account.info();
    $$('[data-acct]').forEach((a) => { a.textContent = c ? String(c.name).split(' ')[0] : 'Log in'; });
  }

  /* ---------- requirement store (localStorage, in-memory fallback) ---------- */
  const KEY = 'rana.requirement.v1';
  let mem = null;
  const subs = new Set();
  function readStore() {
    if (mem) return mem;
    let o = null;
    try { o = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* storage unavailable */ }
    mem = {
      people: Math.max(1, Math.floor(o && o.people) || 180),
      items: Array.isArray(o && o.items) ? o.items.filter((i) => i && i.product_id && i.headcount > 0) : []
    };
    return mem;
  }
  function commit() {
    try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { /* ignore */ }
    subs.forEach((fn) => fn(mem));
  }
  const store = {
    get: readStore,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    setPeople(n) { readStore().people = Math.max(1, Math.floor(+n) || 1); commit(); },
    has(id) { return readStore().items.some((i) => i.product_id === +id); },
    headcountOf(id) { const it = readStore().items.find((i) => i.product_id === +id); return it ? it.headcount : 0; },
    add(id, headcount) {
      const s = readStore(); id = +id; headcount = Math.max(1, Math.floor(+headcount) || 1);
      const it = s.items.find((i) => i.product_id === id);
      if (it) it.headcount = headcount; else s.items.push({ product_id: id, headcount });
      commit();
    },
    remove(id) { const s = readStore(); s.items = s.items.filter((i) => i.product_id !== +id); commit(); },
    clear() { readStore().items = []; commit(); },
    count() { return readStore().items.length; },
    lines(products) {
      return readStore().items.map((i) => {
        const product = products.find((p) => p.id === i.product_id);
        return product ? { product, headcount: i.headcount, ...calc(product, i.headcount) } : null;
      }).filter(Boolean);
    },
    total(lines) { return Math.round(lines.reduce((a, l) => a + l.total, 0) * 100) / 100; }
  };
  window.addEventListener('storage', (e) => { if (e.key === KEY) { mem = null; readStore(); subs.forEach((fn) => fn(mem)); } });

  /* ---------- motion helpers ---------- */
  function countTo(el, to, format, dur = 200) {
    if (!el) return;
    const from = el._v == null ? to : el._v;
    el._v = to;
    cancelAnimationFrame(el._raf);
    if (reduce || from === to || dur <= 0) { el.textContent = format(to); return; }
    const t0 = performance.now();
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      el.textContent = format(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) el._raf = requestAnimationFrame(tick); else el.textContent = format(to);
    };
    el._raf = requestAnimationFrame(tick);
  }

  const observers = {};
  function makeObserver(th) {
    return new IntersectionObserver((entries, o) => {
      const vis = entries.filter((e) => e.isIntersecting)
        .sort((a, b) => (a.target.compareDocumentPosition(b.target) & 4 ? -1 : 1));
      let i = 0;
      vis.forEach((e) => {
        const el = e.target;
        o.unobserve(el);
        const kind = el.dataset.reveal;
        if (el.style.getPropertyValue('--d') === '') {
          el.style.setProperty('--d', Math.min(i++, 7) * (kind === 'card' ? 90 : 60) + 'ms');
        }
        const delay = parseFloat(el.style.getPropertyValue('--d')) || 0;
        el.classList.add('in');
        // Once it has landed, drop the reveal hooks so hover transitions etc. behave normally.
        setTimeout(() => { el.removeAttribute('data-reveal'); el.classList.remove('in'); el.style.removeProperty('--d'); }, delay + 760);
      });
    }, { threshold: th });
  }
  function reveal(root) {
    const els = $$('[data-reveal]:not(.in)', root || document).filter((el) => !el._rv);
    if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('in')); return; }
    els.forEach((el) => {
      el._rv = true;
      const th = el.dataset.reveal === 'card' ? 0.2 : 0.15;
      (observers[th] = observers[th] || makeObserver(th)).observe(el);
    });
  }

  function carousel(root) {
    const vp = $('.carousel-viewport', root), prev = $('.prev', root), next = $('.next', root);
    if (!vp) return;
    const step = () => {
      const c = vp.firstElementChild;
      if (!c) return 312;
      return c.getBoundingClientRect().width + (parseFloat(getComputedStyle(vp).columnGap) || 0);
    };
    const upd = () => {
      if (prev) prev.disabled = vp.scrollLeft < 4;
      if (next) next.disabled = vp.scrollLeft + vp.clientWidth >= vp.scrollWidth - 4;
    };
    if (prev) prev.addEventListener('click', () => vp.scrollBy({ left: -step(), behavior: reduce ? 'auto' : 'smooth' }));
    if (next) next.addEventListener('click', () => vp.scrollBy({ left: step(), behavior: reduce ? 'auto' : 'smooth' }));
    vp.addEventListener('scroll', upd, { passive: true });
    window.addEventListener('resize', upd);
    upd();
    return upd;
  }

  /** Keeps a big number input only as wide as its value, so the unit label sits right beside it. */
  function autosize(input, extra) {
    const fit = () => { input.style.width = Math.max(1, String(input.value).length) + (extra || 0.5) + 'ch'; };
    input.addEventListener('input', fit); fit();
    return fit;
  }

  /* ---------- toast ---------- */
  let toastEl, toastTimer;
  function toast(msg, link) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.innerHTML = `<span>${esc(msg)}</span>${link ? `<a href="${esc(link.href)}">${esc(link.label)}</a>` : ''}`;
    requestAnimationFrame(() => toastEl.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 4200);
  }
  function bumpReq() {
    $$('.req-btn').forEach((b) => { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); });
  }

  /* ---------- product card ---------- */
  function productCard(p, headcount, opts) {
    const o = opts || {};
    const m = catMeta(p.category), c = calc(p, headcount);
    const href = `/item.html?id=${p.id}`;
    const media = p.image_path
      ? `<img src="${esc(p.image_path)}" alt="" loading="lazy" decoding="async" width="264" height="168">`
      : icon(m.icon, 'pcard-icon');
    return `<article class="pcard ${m.cls}" data-id="${p.id}"${o.reveal === false ? '' : ' data-reveal="card"'}>
      <a class="pcard-media" href="${href}" tabindex="-1" aria-hidden="true">${media}</a>
      <span class="pcard-cat">${esc(p.category)}</span>
      <div class="pcard-body">
        <h3><a href="${href}">${esc(p.name)}</a></h3>
        ${p.description ? `<p class="pcard-spec">${esc(p.description)}</p>` : ''}
        <p class="pcard-rule">${fmt(p.per_person)} ${esc(p.unit)} per person · min ${fmt(p.min_qty)} ${esc(p.unit)}</p>
        <label class="pcard-people"><span>People</span><input type="number" min="1" inputmode="numeric" value="${c.hc}" data-people aria-label="People for ${esc(p.name)}"></label>
        <div class="pcard-foot">
          <div class="pcard-result" data-result><span data-qty>${fmt(c.qty)} ${esc(p.unit)}</span> · <b data-total>${money(c.total)}</b></div>
          <button class="btn btn-primary btn-sm pcard-add" type="button" data-add aria-label="Quick add ${esc(p.name)}">
            <span class="lbl-long">Quick add</span><span class="lbl-short">Add</span>${icon('plus', 'plus-ico')}
          </button>
        </div>
      </div>
    </article>`;
  }

  /** Wire people inputs and Quick add buttons inside a container of product cards. */
  function bindCards(container, products) {
    const byId = (el) => products.find((p) => p.id === +el.closest('.pcard').dataset.id);
    container.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-people]');
      if (!inp) return;
      const p = byId(inp), c = calc(p, Math.max(1, +inp.value || 1)), card = inp.closest('.pcard');
      card.querySelector('[data-qty]').textContent = `${fmt(c.qty)} ${p.unit}`;
      countTo(card.querySelector('[data-total]'), c.total, money);
    });
    container.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-add]');
      if (!btn) return;
      const card = btn.closest('.pcard'), inp = card.querySelector('[data-people]');
      quickAdd.open(byId(btn), Math.max(1, +inp.value || store.get().people), btn);
    });
  }

  /** Re-prices every card in a container for a new planning headcount. */
  function setCardPeople(container, products, n) {
    $$('.pcard', container).forEach((card) => {
      const p = products.find((x) => x.id === +card.dataset.id); if (!p) return;
      const inp = card.querySelector('[data-people]'); inp.value = n;
      const c = calc(p, n);
      card.querySelector('[data-qty]').textContent = `${fmt(c.qty)} ${p.unit}`;
      countTo(card.querySelector('[data-total]'), c.total, money);
    });
  }

  /* ---------- Quick add: right-side panel (bottom sheet on phones) ---------- */
  const quickAdd = (function () {
    let scrim, panel, cur, lastFocus, built = false;
    const PRESETS = [50, 180, 500, 1000];

    function build() {
      if (built) return; built = true;
      scrim = document.createElement('div'); scrim.className = 'qa-scrim'; scrim.setAttribute('data-qa-close', '');
      panel = document.createElement('aside'); panel.className = 'qa-panel';
      panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'qa-title'); panel.setAttribute('aria-hidden', 'true');
      panel.innerHTML = `
        <div class="qa-head"><h2 id="qa-title">Quick add</h2><button class="qa-close" type="button" data-qa-close aria-label="Close">${icon('close')}</button></div>
        <div class="qa-item"><div class="qa-tile" data-qa-tile></div><div><h3 data-qa-name></h3><div class="muted" style="font-size:13px" data-qa-rule></div></div></div>
        <div class="field"><span class="lbl">How many people?</span>
          <div class="stepper">
            <button class="stepper-btn" type="button" data-step="-1" aria-label="Fewer people">${icon('minus')}</button>
            <label class="stepper-val"><input type="number" min="1" inputmode="numeric" data-qa-input aria-label="Number of people"><span>people</span></label>
            <button class="stepper-btn plus" type="button" data-step="1" aria-label="More people">${icon('plus')}</button>
          </div></div>
        <div class="presets">${PRESETS.map((n) => `<button class="chip" type="button" data-preset="${n}">${n.toLocaleString('en-IN')}</button>`).join('')}</div>
        <div class="qa-box">
          <div class="qa-row"><span>Quantity needed</span><b data-qa-qty></b></div>
          <div class="qa-row"><span>Rate</span><b data-qa-rate></b></div>
          <div class="qa-row big"><span>Indicative total</span><b data-qa-total></b></div>
        </div>
        <div class="qa-hint" data-qa-hint aria-live="polite"></div>
        <button class="btn btn-accent btn-block" type="button" data-qa-add><span data-qa-add-label>Add to requirement</span>${icon('arrow')}</button>
        <p class="qa-note">This only adds to your requirement. You get a quote before anything is charged.</p>`;
      document.body.append(scrim, panel);

      document.addEventListener('click', (e) => { if (e.target.closest('[data-qa-close]')) close(); });
      document.addEventListener('keydown', (e) => {
        if (!panel.classList.contains('open')) return;
        if (e.key === 'Escape') { e.preventDefault(); close(); }
        if (e.key === 'Tab') {
          const f = $$('button:not([disabled]),input,a[href]', panel).filter((x) => x.offsetParent !== null);
          if (!f.length) return;
          const first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      });
      const input = $('[data-qa-input]', panel);
      input.addEventListener('input', () => { cur.hc = Math.max(1, Math.floor(+input.value) || 1); paint(false); });
      panel.addEventListener('click', (e) => {
        const st = e.target.closest('[data-step]'), pr = e.target.closest('[data-preset]');
        if (st) { const d = +st.dataset.step; cur.hc = Math.max(1, cur.hc + d * stepFor(cur.hc, d)); input.value = cur.hc; paint(true); }
        if (pr) { cur.hc = +pr.dataset.preset; input.value = cur.hc; paint(true); }
        if (e.target.closest('[data-qa-add]')) add();
      });
    }

    function paint(animate) {
      const p = cur.p, c = calc(p, cur.hc);
      $('[data-qa-qty]', panel).textContent = qtyLabel(p, c);
      $('[data-qa-rate]', panel).textContent = `${money(p.price)} / ${p.unit}`;
      countTo($('[data-qa-total]', panel), c.total, money, animate ? 200 : 120);
      $('[data-qa-hint]', panel).textContent = c.atMin ? `Minimum order is ${fmt(p.min_qty)} ${p.unit}, so that is what is quoted.` : '';
      $$('[data-preset]', panel).forEach((b) => b.setAttribute('aria-pressed', +b.dataset.preset === cur.hc ? 'true' : 'false'));
      $$('[data-preset]', panel).forEach((b) => b.classList.toggle('active', +b.dataset.preset === cur.hc));
    }

    function open(p, hc, trigger) {
      build();
      const m = catMeta(p.category);
      cur = { p, hc: Math.max(1, Math.floor(+hc) || 1) };
      lastFocus = trigger || document.activeElement;
      const tile = $('[data-qa-tile]', panel);
      tile.className = 'qa-tile ' + m.cls;
      tile.innerHTML = p.image_path ? `<img src="${esc(p.image_path)}" alt="">` : icon(m.icon);
      $('[data-qa-name]', panel).textContent = p.name;
      $('[data-qa-rule]', panel).textContent = `${money(p.price)} / ${p.unit} · ${fmt(p.per_person)} ${p.unit} per person`;
      $('[data-qa-input]', panel).value = cur.hc;
      const inReq = store.has(p.id);
      $('[data-qa-add-label]', panel).textContent = inReq ? 'Update requirement' : 'Add to requirement';
      $('[data-qa-total]', panel)._v = null;
      paint(false);
      if (inReq) $('[data-qa-hint]', panel).textContent = 'Already in your requirement — this will update it.' + ($('[data-qa-hint]', panel).textContent ? ' ' + $('[data-qa-hint]', panel).textContent : '');
      panel.setAttribute('aria-hidden', 'false');
      scrim.classList.add('open'); panel.classList.add('open');
      document.documentElement.style.overflow = 'hidden';
      setTimeout(() => { const i = $('[data-qa-input]', panel); i.focus({ preventScroll: true }); i.select(); }, reduce ? 0 : 80);
    }

    function close() {
      if (!panel || !panel.classList.contains('open')) return;
      panel.classList.remove('open'); scrim.classList.remove('open');
      panel.setAttribute('aria-hidden', 'true');
      document.documentElement.style.overflow = '';
      if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }

    function add() {
      const p = cur.p, existed = store.has(p.id);
      store.add(p.id, cur.hc);
      close();
      bumpReq();
      toast(`${existed ? 'Updated' : 'Added'} ${p.name} · ${cur.hc.toLocaleString('en-IN')} people`, { href: '/requirement.html', label: 'View requirement' });
    }
    return { open, close };
  })();


  /* ---------- JSON helpers (thin aliases over api.request, which also sends the customer token) ---------- */
  api.get = (path) => api.request('GET', path);
  api.post = (path, body) => api.request('POST', path, body);
  api.send = (method, path, body) => api.request(method, path, body);
  // CSP forbids inline onclick handlers, so "Try again" buttons use data-reload instead.
  document.addEventListener('click', (e) => { if (e.target.closest('[data-reload]')) location.reload(); });

  /* ---------- mobile OTP dialog ---------- */
  // Rana.verifyPhone(phone, 'order' | 'lookup') -> Promise<verification_id>. Rejects if the buyer closes the dialog.
  function verifyPhone(phone, purpose) {
    return new Promise((resolve, reject) => {
      const prev = document.activeElement;
      const scrim = document.createElement('div'); scrim.className = 'modal-scrim';
      scrim.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="otp-t">
        <button class="modal-x" type="button" data-x aria-label="Close">${icon('close')}</button>
        <span class="eyebrow">Verify your mobile</span><h2 id="otp-t">Enter the code we sent you</h2>
        <p class="modal-sub" data-sub>Sending a 6-digit code…</p>
        <div class="field"><label for="otp-in">6-digit code</label><input class="input otp-input" id="otp-in" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······" disabled></div>
        <div class="field-error" data-err role="alert"></div>
        <button class="btn btn-primary btn-block" type="button" data-go disabled>Verify</button>
        <p class="modal-foot"><button class="linkbtn" type="button" data-resend disabled>Resend code</button></p></div>`;
      document.body.appendChild(scrim); requestAnimationFrame(() => scrim.classList.add('open'));
      const q = (s) => scrim.querySelector(s), input = q('#otp-in'), go = q('[data-go]'), rs = q('[data-resend]'), err = q('[data-err]');
      let timer = null, done = false;
      const close = (ok, val) => { if (done) return; done = true; clearInterval(timer); scrim.classList.remove('open'); setTimeout(() => scrim.remove(), 250); if (prev && prev.focus) prev.focus(); ok ? resolve(val) : reject(new Error('cancelled')); };
      const countdown = (s) => { clearInterval(timer); rs.disabled = true; const t = () => { if (s <= 0) { clearInterval(timer); rs.disabled = false; rs.textContent = 'Resend code'; } else rs.textContent = `Resend code in ${s--}s`; }; t(); timer = setInterval(t, 1000); };
      const send = async () => {
        err.textContent = ''; input.disabled = true; go.disabled = true;
        try {
          const r = await api.post('/api/otp/send', { phone, purpose });
          q('[data-sub]').innerHTML = `We sent a code to <b>${esc(r.sent_to)}</b>. It is valid for ${Math.round(r.expires_in / 60)} minutes.`;
          input.disabled = false; go.disabled = false; input.focus(); countdown(r.resend_in || 30);
        } catch (e) { q('[data-sub]').textContent = 'We could not send the code.'; err.textContent = e.message; rs.disabled = false; rs.textContent = 'Try again'; }
      };
      const verify = async () => {
        const code = input.value.trim(); if (!/^\d{6}$/.test(code)) { err.textContent = 'Enter the 6-digit code.'; return; }
        go.disabled = true; go.textContent = 'Verifying…'; err.textContent = '';
        try { const r = await api.post('/api/otp/verify', { phone, purpose, code }); close(true, r.verification_id); }
        catch (e) { err.textContent = e.message; go.disabled = false; go.textContent = 'Verify'; input.select(); }
      };
      go.addEventListener('click', verify); rs.addEventListener('click', send);
      input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, ''); if (input.value.length === 6) verify(); });
      scrim.addEventListener('click', (e) => { if (e.target === scrim || e.target.closest('[data-x]')) close(false); });
      scrim.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(false); if (e.key === 'Enter') verify(); });
      send();
    });
  }

  /* ---------- header & footer ---------- */
  const here = location.pathname.replace(/\/index\.html$/, '/');
  function headerHTML() {
    const cur = (path) => (here === path ? ' aria-current="page"' : '');
    return `<div class="wrap nav">
      <a class="brand" href="/" aria-label="${esc(CONFIG.name)} — home">
        <span class="brand-mark" aria-hidden="true">R</span>
        <span class="brand-text"><span class="brand-name">${esc(CONFIG.name)}</span><span class="brand-sub">${esc(CONFIG.tagline)}</span></span>
      </a>
      <nav class="nav-links" aria-label="Main">
        <a href="/catalog.html"${cur('/catalog.html')}>Catalog</a>
        <a href="/#how">How it works</a>
        <a href="/#trust">Quotes &amp; GST</a>
        <a href="/track.html"${cur('/track.html')}>Track order</a>
        <a href="#contact">Contact</a>
      </nav>
      <div class="nav-actions">
        <a class="btn btn-ghost btn-sm acct-btn" href="/account.html" data-acct>${account.info() ? esc(account.info().name.split(' ')[0]) : 'Log in'}</a>
        <a class="btn btn-secondary btn-sm req-btn" href="/requirement.html" aria-label="Your requirement">${icon('clipboard')}<span class="count-lbl">Requirement · </span><span data-req-count>0</span></a>
        <a class="btn btn-primary btn-sm" href="/requirement.html">Request a quote ${icon('arrow')}</a>
        <button class="menu-btn" type="button" aria-expanded="false" aria-controls="mobile-menu" aria-label="Open menu">${icon('menu')}</button>
      </div>
    </div>
    <nav class="mobile-menu" id="mobile-menu" aria-label="Mobile">
      <a href="/catalog.html">Catalog</a><a href="/#how">How it works</a><a href="/#trust">Quotes &amp; GST</a><a href="/track.html">Track order</a><a href="/account.html">${account.info() ? 'My account' : 'Log in or register'}</a><a href="#contact">Contact</a><a href="/requirement.html">Request a quote</a>
    </nav>`;
  }
  function footerHTML() {
    const cats = ['Food', 'Apparel', 'Gear', 'Equipment'].map((c) => `<a href="/catalog.html?cat=${c}">${c}</a>`).join('');
    const contact = contactHTML();
    return `<div class="wrap">
      <div class="footer-grid">
        <div class="footer-brand">
          <a class="brand" href="/"><span class="brand-mark" aria-hidden="true">R</span><span class="brand-text"><span class="brand-name">${esc(CONFIG.name)}</span><span class="brand-sub">${esc(CONFIG.tagline)}</span></span></a>
          <p>Supply for every headcount. Tell us how many people, get a quote, approve it, then pay.</p>
        </div>
        <div class="footer-col"><h4>Catalogue</h4>${cats}</div>
        <div class="footer-col"><h4>Ordering</h4><a href="/#how">How it works</a><a href="/requirement.html">Request a quote</a><a href="/track.html">Track a requirement</a><a href="/#trust">Payment options</a></div>
        <div class="footer-col" id="contact"><h4>Contact</h4>${contact}</div>
      </div>
      <div class="footer-bottom"><span>© ${new Date().getFullYear()} ${esc(CONFIG.name)}. All rights reserved.</span><span class="legal"><a href="/policies/terms">Terms</a><a href="/policies/privacy">Privacy</a><a href="/policies/refunds">Refunds</a><a href="/policies/shipping">Shipping</a></span></div>
    </div>`;
  }
  function contactHTML() {
    return [CONFIG.phone && `<a href="tel:${esc(CONFIG.phone.replace(/\s/g, ''))}">${esc(CONFIG.phone)}</a>`,
      CONFIG.email && `<a href="mailto:${esc(CONFIG.email)}">${esc(CONFIG.email)}</a>`,
      CONFIG.city && `<span>${esc(CONFIG.city)}</span>`].filter(Boolean).join('')
      || '<span>Send a requirement and we will reply with a quote.</span>';
  }

  function mountChrome() {
    const h = $('#site-header'), f = $('#site-footer');
    if (h) {
      h.className = 'site-header'; h.innerHTML = headerHTML();
      const btn = $('.menu-btn', h), menu = $('#mobile-menu', h);
      btn.addEventListener('click', () => {
        const open = menu.classList.toggle('open');
        btn.setAttribute('aria-expanded', open); btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
        btn.innerHTML = icon(open ? 'close' : 'menu');
      });
      menu.addEventListener('click', (e) => { if (e.target.closest('a')) menu.classList.remove('open'); });
      const onScroll = () => h.classList.toggle('scrolled', window.scrollY > 8);
      window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
    }
    if (f) { f.className = 'site-footer'; f.innerHTML = footerHTML(); }
    const paintCount = () => $$('[data-req-count]').forEach((el) => { el.textContent = store.count(); });
    store.subscribe(paintCount); paintCount();
    // Business phone / email / city come from the server settings (BUSINESS_* env vars).
    api.config().then(() => { const c = $('#contact'); if (c) c.innerHTML = '<h4>Contact</h4>' + contactHTML(); });
  }

  ready(() => { mountChrome(); reveal(); });

  window.Rana = { config: api.config(), CONFIG, $, $$, esc, reduce, ready, money, money2, fmt, plural, calc, qtyLabel, stepFor, icon, catMeta, api, account, store, verifyPhone, countTo, autosize, reveal, carousel, toast, bumpReq, productCard, bindCards, setCardPeople, quickAdd };
})();
