/* Optional customer account: register (mobile OTP), log in, reset password, saved details, my requirements. */
Rana.ready(async () => {
  const { $, esc, money, icon, api, toast, account } = Rana;
  const root = $('#acct-root');
  const GST = /^[0-9A-Z]{15}$/;
  const fdate = (d) => new Date(d.replace(' ', 'T') + 'Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const field = (id, label, extra = '', tag = 'input', val = '') => `<div class="field"><label for="${id}">${label}</label>${tag === 'textarea' ? `<textarea class="input" id="${id}" ${extra}>${esc(val)}</textarea>` : `<input class="input" id="${id}" ${extra} value="${esc(val)}">`}</div>`;
  const val = (id) => ($('#' + id).value || '').trim();
  const shell = (inner) => { root.innerHTML = `<div class="wrap"><div class="req-top"><h1>Your account</h1></div>${inner}</div>`; };
  const showErr = (m) => { const e = $('#a-err'); e.textContent = m; e.hidden = false; };
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (x) { if (x.message !== 'cancelled') showErr(x.message); } finally { btn.disabled = false; } };

  function loggedOut(view = 'login') {
    const tabs = `<div class="tabs-row"><button class="tab${view === 'login' ? ' on' : ''}" data-v="login" type="button">Log in</button><button class="tab${view === 'register' ? ' on' : ''}" data-v="register" type="button">Create account</button></div>`;
    let body = '';
    if (view === 'login') body = `<h2>Log in</h2>${field('f-phone', 'Mobile number', 'type="tel" inputmode="tel" autocomplete="tel"')}${field('f-pass', 'Password', 'type="password" autocomplete="current-password"')}
      <div class="form-error" id="a-err" role="alert" hidden></div><button class="btn btn-primary" id="go" type="button" style="margin-top:12px">Log in ${icon('arrow')}</button>
      <p style="margin-top:12px"><button class="linkbtn" data-v="reset" type="button">Forgot your password?</button></p>`;
    else if (view === 'register') body = `<h2>Create your account</h2><p class="muted">We confirm your mobile number with a one-time code. An account saves your details and keeps all your requirements in one place. You can also order without one.</p>
      <div class="form-grid">${field('f-name', 'Your name <span aria-hidden="true">*</span>', 'autocomplete="name"')}${field('f-org', 'Organisation', 'autocomplete="organization"')}${field('f-phone', 'Mobile number <span aria-hidden="true">*</span>', 'type="tel" inputmode="tel" autocomplete="tel"')}${field('f-email', 'Email (optional)', 'type="email" autocomplete="email"')}
      ${field('f-gst', 'GSTIN (optional)', 'maxlength="15" autocapitalize="characters"')}${field('f-pass', 'Password (8+ characters) <span aria-hidden="true">*</span>', 'type="password" autocomplete="new-password"')}<div class="full">${field('f-addr', 'Delivery address (optional)', 'rows="2" autocomplete="street-address"', 'textarea')}</div></div>
      <div class="form-error" id="a-err" role="alert" hidden></div><button class="btn btn-primary" id="go" type="button" style="margin-top:12px">Verify mobile &amp; create account ${icon('arrow')}</button>`;
    else body = `<h2>Reset your password</h2><p class="muted">We will text a code to your registered number.</p>${field('f-phone', 'Mobile number', 'type="tel" inputmode="tel"')}${field('f-pass', 'New password (8+ characters)', 'type="password" autocomplete="new-password"')}
      <div class="form-error" id="a-err" role="alert" hidden></div><button class="btn btn-primary" id="go" type="button" style="margin-top:12px">Verify &amp; set password</button><p style="margin-top:12px"><button class="linkbtn" data-v="login" type="button">Back to log in</button></p>`;
    shell(`${view === 'reset' ? '' : tabs}<div class="form-card" style="max-width:640px">${body}</div>`);
    root.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', () => loggedOut(b.dataset.v)));
    $('#go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
      $('#a-err').hidden = true;
      if (view === 'login') {
        const r = await api.post('/api/customers/login', { phone: val('f-phone'), password: $('#f-pass').value });
        account.save(r.token, r.customer); toast('Welcome back'); loggedIn();
      } else if (view === 'register') {
        const b = { name: val('f-name'), org_name: val('f-org'), phone: val('f-phone'), email: val('f-email'), gstin: val('f-gst').toUpperCase(), password: $('#f-pass').value, address: val('f-addr') };
        if (!b.name) throw new Error('Please enter your name.');
        if (b.password.length < 8) throw new Error('Choose a password with at least 8 characters.');
        if (b.gstin && !GST.test(b.gstin)) throw new Error('GSTIN should be 15 letters and digits.');
        b.verification_id = await Rana.verifyPhone(b.phone, 'register');
        const r = await api.post('/api/customers/register', b);
        account.save(r.token, r.customer); toast('Account created'); loggedIn();
      } else {
        const phone = val('f-phone'), password = $('#f-pass').value;
        if (password.length < 8) throw new Error('Choose a password with at least 8 characters.');
        const verification_id = await Rana.verifyPhone(phone, 'reset');
        await api.post('/api/customers/reset', { phone, password, verification_id });
        toast('Password updated. Please log in.'); loggedOut('login');
      }
    }));
  }

  async function loggedIn() {
    let me;
    try { me = await api.get('/api/customers/me', account.headers()); }
    catch (e) { account.clear(); return loggedOut('login'); }
    const c = me.customer; account.save(account.token(), c);
    shell(`<div class="conf-layout">
      <article class="conf-card"><h2>My requirements</h2>${me.orders.length ? `<div class="conf-items">${me.orders.map((o) => `<a class="qa-row" href="/track.html?req=${encodeURIComponent(o.requisition_no)}&t=${encodeURIComponent(o.access_token)}"><span><b>${esc(o.requisition_no)}</b><br><small class="muted">${esc(o.status.replace('_', ' '))} · ${o.item_count} item${o.item_count === 1 ? '' : 's'} · ${fdate(o.created_at)}</small></span><b>${money(o.total)}</b></a>`).join('')}</div>` : `<p class="muted">Nothing yet. Requirements you send while logged in appear here.</p><a class="btn btn-primary" href="/catalog.html" style="margin-top:12px">Browse the catalog ${icon('arrow')}</a>`}</article>
      <aside><div class="form-card"><h2>My details</h2><p class="muted">Mobile ${esc(c.phone)} (verified). These pre-fill your requirements.</p>
        ${field('f-name', 'Name', 'autocomplete="name"', 'input', c.name)}${field('f-org', 'Organisation', '', 'input', c.org_name)}${field('f-email', 'Email', 'type="email"', 'input', c.email)}${field('f-gst', 'GSTIN', 'maxlength="15"', 'input', c.gstin)}${field('f-addr', 'Delivery address', 'rows="3"', 'textarea', c.address)}
        <div class="form-error" id="a-err" role="alert" hidden></div><button class="btn btn-primary" id="save" type="button" style="margin-top:12px">Save details</button> <button class="btn btn-ghost" id="out" type="button" style="margin-top:12px">Log out</button></div></aside></div>`);
    $('#save').addEventListener('click', (e) => busy(e.currentTarget, async () => {
      $('#a-err').hidden = true; const gstin = val('f-gst').toUpperCase();
      if (gstin && !GST.test(gstin)) throw new Error('GSTIN should be 15 letters and digits.');
      const r = await api.send('PUT', '/api/customers/me', { name: val('f-name'), org_name: val('f-org'), email: val('f-email'), gstin, address: val('f-addr') }, account.headers());
      account.save(account.token(), r.customer); toast('Saved');
    }));
    $('#out').addEventListener('click', () => { account.clear(); loggedOut('login'); });
  }
  if (account.token()) loggedIn(); else loggedOut(new URLSearchParams(location.search).get('v') === 'register' ? 'register' : 'login');
});
