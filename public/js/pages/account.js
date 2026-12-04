/* Customer account: log in / register, saved details, list of my requirements */
Rana.ready(() => {
  const { $, $$, esc, money2, icon, api, account, toast } = Rana;
  const root = $('#account-root');
  const LABEL = { requested: 'Requested', received: 'Requested', quoted: 'Quote ready', changes_requested: 'Changes requested', approved: 'Awaiting payment', confirmed: 'Confirmed', dispatched: 'Dispatched', delivered: 'Delivered', cancelled: 'Cancelled' };
  const PILL = { requested: 'sand', received: 'sand', quoted: 'olive', changes_requested: 'sand', approved: 'sand', confirmed: 'sage', dispatched: 'sage', delivered: 'olive', cancelled: 'brick' };
  const fmtDate = (d) => new Date(String(d).replace(' ', 'T') + 'Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

  const field = (id, label, attrs = '', extra = '') => `<div class="field"><label for="${id}">${label}</label><input class="input" id="${id}" name="${id.replace(/^a-/, '')}" ${attrs}>${extra}</div>`;

  function authScreen(tab, error) {
    const reset = tab === 'reset', login = tab !== 'register' && !reset;
    root.innerHTML = `<div class="wrap"><div class="lookup" data-reveal="up">
      <span class="eyebrow">Your account</span>
      <h1>${reset ? 'Reset your password.' : login ? 'Welcome back.' : 'Create your account.'}</h1>
      <p class="muted">${reset ? 'We will text a code to your registered mobile number, then you can choose a new password.' : login ? 'Log in to see your requirements and skip retyping delivery details.' : 'We confirm your mobile number with a one-time code. An account saves your delivery details and keeps all your requirements in one place.'} ${reset ? '' : 'You can also order without an account.'}</p>
      ${reset ? '' : `<div class="auth-tabs" role="tablist"><button class="chip${login ? ' active' : ''}" role="tab" aria-selected="${login}" data-tab="login" type="button">Log in</button><button class="chip${login ? '' : ' active'}" role="tab" aria-selected="${!login}" data-tab="register" type="button">Create account</button></div>`}
      <form id="auth-form" class="form-card" novalidate>
        ${reset ? `
          ${field('a-phone', 'Mobile number', 'type="tel" inputmode="tel" autocomplete="tel" required')}
          ${field('a-password', 'New password (8+ characters)', 'type="password" autocomplete="new-password" minlength="8" required')}` : login ? `
          ${field('a-phone', 'Phone number', 'type="tel" inputmode="tel" autocomplete="tel" required')}
          ${field('a-password', 'Password', 'type="password" autocomplete="current-password" required')}`
        : `
          <div class="form-grid">
            ${field('a-name', 'Your name *', 'autocomplete="name" required')}
            ${field('a-phone', 'Phone number *', 'type="tel" inputmode="tel" autocomplete="tel" required')}
            ${field('a-password', 'Password * (8+ characters)', 'type="password" autocomplete="new-password" minlength="8" required')}
            ${field('a-email', 'Email', 'type="email" autocomplete="email"')}
            ${field('a-org_name', 'Organisation', 'autocomplete="organization"')}
            ${field('a-gstin', 'GSTIN', 'maxlength="15" autocapitalize="characters"')}
            <div class="field full"><label for="a-address">Delivery address</label><textarea class="input" id="a-address" name="address" rows="2" autocomplete="street-address"></textarea></div>
          </div>`}
        <div class="form-error" id="a-error" role="alert"${error ? '' : ' hidden'}>${esc(error || '')}</div>
        <button class="btn btn-primary btn-block" type="submit" style="margin-top:20px">${reset ? 'Verify mobile & set password' : login ? 'Log in' : 'Verify mobile & create account'} ${icon('arrow')}</button>
        ${login ? '<p style="margin-top:14px;text-align:center"><button class="linkbtn" type="button" data-tab="reset">Forgot your password?</button></p>' : ''}
        ${reset ? '<p style="margin-top:14px;text-align:center"><button class="linkbtn" type="button" data-tab="login">Back to log in</button></p>' : ''}
      </form>
    </div></div>`;
    Rana.reveal(root);
    $$('[data-tab]', root).forEach((b) => b.addEventListener('click', () => authScreen(b.dataset.tab)));
    $('#auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget, btn = $('button[type=submit]', f), data = Object.fromEntries(new FormData(f).entries());
      btn.disabled = true;
      try {
        if (reset) {
          if (String(data.password || '').length < 8) throw new Error('Choose a password with at least 8 characters.');
          let vid; try { vid = await Rana.verifyPhone(data.phone, 'reset'); } catch (x) { btn.disabled = false; return; }
          await api.request('POST', '/api/customers/reset', { phone: data.phone, password: data.password, verification_id: vid });
          toast('Password updated. Please log in.'); authScreen('login'); return;
        }
        if (!login) {
          if (!String(data.name || '').trim()) throw new Error('Please enter your name.');
          if (String(data.password || '').length < 8) throw new Error('Choose a password with at least 8 characters.');
          let vid; try { vid = await Rana.verifyPhone(data.phone, 'register'); } catch (x) { btn.disabled = false; return; } // dialog closed
          data.verification_id = vid;
        }
        const r = await api.request('POST', login ? '/api/customers/login' : '/api/customers/register', data);
        account.save(r.token, r.customer);
        home();
      } catch (ex) { btn.disabled = false; const el = $('#a-error'); el.textContent = ex.message; el.hidden = false; }
    });
  }

  async function home() {
    root.innerHTML = '<div class="wrap"><div class="page-head"><p class="muted">Loading your requirements…</p></div></div>';
    let me;
    try { me = await api.request('GET', '/api/customers/me'); }
    catch (e) { account.clear(); authScreen('login', e.status === 401 ? 'Please log in again.' : e.message); return; }
    account.save(account.token(), me.customer);
    const c = me.customer;
    root.innerHTML = `<div class="wrap">
      <div class="page-head"><span class="eyebrow">Your account</span>
        <div class="page-head-row"><h1 style="font-size:clamp(36px,5vw,60px)">Hello, ${esc(c.name.split(' ')[0])}.</h1>
          <div class="track-tools"><a class="btn btn-primary" href="/catalog.html">New requirement ${icon('arrow')}</a><button class="btn btn-secondary" type="button" id="logout">Log out</button></div></div></div>
      <div class="track-layout">
        <section class="track-main"><div class="panel-card"><div class="panel-head"><h2>Your requirements</h2><span class="muted">${me.orders.length}</span></div>
          ${me.orders.length ? me.orders.map((o) => `<a class="order-row" href="/track.html?req=${encodeURIComponent(o.requisition_no)}&t=${o.access_token}">
            <span><b>${esc(o.requisition_no)}</b><small class="muted">${fmtDate(o.created_at)} · ${Rana.plural(o.item_count, 'item', 'items')}</small></span>
            <span class="pill pill--${PILL[o.status] || 'sand'}">${LABEL[o.status] || o.status}</span><b>${money2(o.total)}</b></a>`).join('')
            : '<p class="muted">Nothing here yet. Requirements you send while logged in will appear here.</p>'}
        </div></section>
        <aside class="track-side"><form class="panel-card" id="profile-form" novalidate><div class="panel-head"><h2>Saved details</h2></div>
          <div class="form-grid" style="grid-template-columns:1fr">
            ${field('p-name', 'Name', `value="${esc(c.name)}" required autocomplete="name"`)}
            <div class="field"><label>Phone</label><input class="input" value="${esc(c.phone)}" disabled></div>
            ${field('p-email', 'Email', `type="email" value="${esc(c.email)}" autocomplete="email"`)}
            ${field('p-org_name', 'Organisation', `value="${esc(c.org_name)}" autocomplete="organization"`)}
            ${field('p-gstin', 'GSTIN', `maxlength="15" value="${esc(c.gstin)}" autocapitalize="characters"`)}
            <div class="field"><label for="p-address">Delivery address</label><textarea class="input" id="p-address" name="address" rows="3">${esc(c.address)}</textarea></div>
          </div>
          <div class="form-error" id="p-error" role="alert" hidden></div>
          <button class="btn btn-primary btn-block" type="submit" style="margin-top:16px">Save details</button>
          <p class="qa-note" style="margin-top:10px">These fill in automatically on the requirement form.</p></form></aside>
      </div></div>`;
    $('#logout').addEventListener('click', () => { account.clear(); toast('Logged out.'); location.reload(); });
    $('#profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.currentTarget, data = Object.fromEntries(new FormData(f).entries());
      try { const r = await api.request('PUT', '/api/customers/me', data); account.save(account.token(), r.customer); toast('Details saved.'); }
      catch (ex) { const el = $('#p-error'); el.textContent = ex.message; el.hidden = false; }
    });
  }

  if (account.token()) home(); else authScreen('login');
});
