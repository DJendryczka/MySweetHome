// Header buttons + dialogs for the cloud: sign-in, approval, project list, sharing, user admin.
import * as C from './cloud.js';
import { emptyProject, starterProject, normalize } from './model.js';
import { t, locale } from './i18n.js';

const $ = (id) => document.getElementById(id);
const LAST = 'mysweethome-cloud-project';
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (text, fn, cls = '') => { const b = h('button', 'btn sm ' + cls, text); b.type = 'button'; b.onclick = fn; return b; };
const fmtDate = (d) => (d ? d.toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) : '');

export function setupCloud(store, { onLoaded } = {}) {
  const st = { user: null, ok: false, pid: null, unsub: null, lastJson: null, timer: 0 };
  const api = { startProject: async () => false };
  if (!C.cloudConfigured()) { $('gateLoading').hidden = true; $('gateOff').hidden = false; return api; }

  $('acct').hidden = false;
  status(t('c.connecting'));
  const gate = (mode) => {
    // mode: 'loading' | 'login' | 'wait' | 'off' | null (= let the user in)
    $('gate').hidden = !mode;
    $('gateLoading').hidden = mode !== 'loading';
    $('gateLogin').hidden = mode !== 'login';
    $('gateWait').hidden = mode !== 'wait';
    $('gateOff').hidden = mode !== 'off';
    $('gateErr').textContent = '';
  };
  gate('loading');
  const doLogin = () => C.signIn().catch((e) => {
    console.error(e);
    $('gateErr').textContent = e.code === 'auth/unauthorized-domain' ? t('c.badDomain') : t('c.loginFail', { code: e.code || e.message });
  });
  $('gLogin').onclick = doLogin;
  C.initCloud(onUser).catch((e) => { console.error(e); status(t('c.unavailable'), 'bad'); gate('off'); });

  function status(t, cls = '') { const s = $('cloudStat'); s.textContent = t; s.className = 'cloudstat ' + cls; }
  function buttons() {
    const logged = !!st.user;
    $('bLogin').hidden = logged;
    $('bAcct').hidden = !logged;
    if (logged) {
      const u = st.user, name = u.displayName || u.email || '';
      $('bAcct').textContent = (name.trim()[0] || '?').toUpperCase();
      $('bAcct').title = u.email || '';
      $('acctName').textContent = u.displayName || '';
      $('acctEmail').textContent = u.email || '';
    }
    $('bProjects').hidden = !logged;
    $('bShare').hidden = !(logged && st.ok && st.pid);
    $('bUsers').hidden = !(logged && C.isAdmin());
  }

  // admin: red badge on the account button and the Users item while someone waits; a desktop notice for new ones
  let unReq = null, known = null;
  function watchReq() {
    unReq?.(); unReq = null; known = null;
    const badge = (n) => {
      $('bAcct').dataset.badge = n ? String(n) : '';
      $('bUsers').textContent = t('btn.users') + (n ? ` (${n})` : '');
    };
    badge(0);
    if (!st.user || !C.isAdmin()) return;
    try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* ignore */ }
    unReq = C.watchRequests((list) => {
      badge(list.length);
      if (known) for (const r of list) if (!known.has(r.email)) {
        try { if (Notification.permission === 'granted') new Notification('MySweetHome', { body: t('c.newRequest', { e: r.email }) }); } catch { /* ignore */ }
      }
      known = new Set(list.map((r) => r.email));
    });
  }

  async function onUser(u) {
    st.user = u;
    detach();
    watchReq();
    if (!u) {
      // signed out: nothing of the previous user's work stays in this browser
      if (st.ok) { store.load(emptyProject()); try { localStorage.removeItem(LAST); } catch { /* ignore */ } }
      st.ok = false; status(''); buttons(); gate('login'); return;
    }
    gate('loading');
    st.ok = await C.isApproved();
    buttons();
    if (!st.ok) {
      status(t('c.waiting'), 'bad');
      await C.requestAccess().catch((e) => console.warn(e));
      $('waitText').textContent = t('g.waitP', { e: u.email });
      st.waitEmail = u.email;
      gate('wait');
      return;
    }
    gate(null);
    let list = [];
    try { list = await C.listProjects(); } catch (e) { console.error(e); status(t('c.error'), 'bad'); gate('off'); return; }
    let last = null;
    try { last = localStorage.getItem(LAST); } catch { /* ignore */ }
    const id = list.find((p) => p.id === last)?.id || list[0]?.id;
    if (id) await open(id);
    // first login: the administrator keeps the work from this browser, everyone else starts empty
    else await open(await C.createProject(C.isAdmin() ? JSON.parse(store.last) : emptyProject()));
  }

  function detach() {
    st.unsub?.(); st.unsub = null; st.pid = null; st.lastJson = null; clearTimeout(st.timer);
  }

  async function open(id) {
    detach();
    st.pid = id;
    try { localStorage.setItem(LAST, id); } catch { /* ignore */ }
    let first = true;
    st.unsub = C.watchProject(id, (x) => {
      if (st.pid !== id) return;
      if (!x) { detach(); status(t('c.gone'), 'bad'); buttons(); return; }
      if (x.pending) return;
      if (!first && x.json === st.lastJson) return;
      if (x.json !== store.last && (first || !x.byMe)) {
        try { store.replace(JSON.parse(x.json)); } catch (e) { console.error(e); }
        if (first) onLoaded?.();
      }
      st.lastJson = x.json;
      first = false;
      status(t('c.saved'), 'ok');
    });
    buttons();
  }

  // ---------- autosave ----------
  async function save() {
    st.timer = 0;
    const json = store.last, pid = st.pid;
    if (!pid || !st.ok) return;
    if (json === st.lastJson) { status(t('c.saved'), 'ok'); return; }
    try {
      st.lastJson = json;
      await C.saveProject(pid, json, store.p.name);
      if (st.pid === pid) status(t('c.saved'), 'ok');
    } catch (e) {
      console.error(e);
      st.lastJson = null;
      status(t('c.saveErr'), 'bad');
    }
  }
  store.on((kind) => {
    if (kind !== 'history' || !st.pid || !st.ok || store.last === st.lastJson) return;
    clearTimeout(st.timer);
    status(t('c.saving'));
    st.timer = setTimeout(save, 1200);
  });
  addEventListener('pagehide', () => { if (st.timer) { clearTimeout(st.timer); save(); } });

  api.startProject = async (p) => {
    if (!st.user || !st.ok) return false;
    status(t('c.creating'));
    await open(await C.createProject(normalize(p)));
    return true;
  };

  // ---------- header buttons ----------
  $('bLogin').onclick = doLogin;
  $('bProjects').onclick = () => (st.ok ? showProjects() : gate('wait'));
  $('bShare').onclick = showShare;
  $('bUsers').onclick = showUsers;

  // ---------- waiting for approval ----------
  $('waitLogout').onclick = () => C.signOut();
  $('waitCheck').onclick = async () => {
    if (await C.isApproved()) onUser(st.user);
    else $('gateErr').textContent = t('c.stillWaiting');
  };

  // ---------- projects ----------
  async function showProjects() {
    $('pjUser').textContent = t('c.loggedAs', { e: st.user.email });
    const box = $('pjList');
    box.replaceChildren(h('p', 'empty', t('c.loading')));
    if (!$('dProjects').open) $('dProjects').showModal();
    let list;
    try { list = await C.listProjects(); } catch (e) { box.replaceChildren(h('p', 'empty', t('c.listFail'))); return; }
    box.replaceChildren();
    if (!list.length) box.append(h('p', 'empty', t('c.noProjects')));
    for (const pj of list) {
      const row = h('div', 'pj' + (pj.id === st.pid ? ' cur' : ''));
      const meta = h('div', 'meta');
      meta.append(h('b', '', pj.name || t('p.project')),
        h('small', '', [pj.mine ? t('c.yours') : t('c.sharedBy', { e: pj.ownerEmail }), pj.access.length > 1 ? t('c.people', { n: pj.access.length }) : '', fmtDate(pj.updated)].filter(Boolean).join(' · ')));
      row.append(meta);
      if (pj.id === st.pid) row.append(h('small', '', t('c.open')));
      else row.append(btn(t('btn.openItem'), async () => { $('dProjects').close(); await open(pj.id); }));
      if (pj.mine) {
        row.append(btn(t('btn.delete'), async () => {
          if (!confirm(t('c.confirmDel', { n: pj.name }))) return;
          await C.deleteProject(pj.id);
          if (pj.id === st.pid) { detach(); buttons(); status(t('c.noProject')); }
          showProjects();
        }, 'danger'));
      }
      box.append(row);
    }
  }
  const create = async (p) => { $('dProjects').close(); await api.startProject(p); };
  $('pjNewEmpty').onclick = () => create(emptyProject());
  $('pjNewStarter').onclick = () => create(starterProject());
  $('pjUpload').onclick = () => create(JSON.parse(store.last));
  $('pjClose').onclick = () => $('dProjects').close();
  $('pjLogout').onclick = () => { $('dProjects').close(); C.signOut(); };
  $('bLogout').onclick = () => C.signOut();

  // ---------- sharing ----------
  async function showShare() {
    if (!st.pid) return;
    $('shErr').textContent = '';
    if (!$('dShare').open) $('dShare').showModal();
    const box = $('shList');
    box.replaceChildren(h('p', 'empty', t('c.loading')));
    const a = await C.getAccess(st.pid);
    box.replaceChildren();
    for (const email of a.access) {
      const row = h('div', 'pj');
      const meta = h('div', 'meta');
      meta.append(h('b', '', email), h('small', '', email === a.ownerEmail ? t('c.owner') : t('c.canEdit')));
      row.append(meta);
      if (email !== a.ownerEmail && (a.mine || email === st.user.email.toLowerCase())) {
        row.append(btn(t('btn.delete'), async () => { await C.setAccess(st.pid, a.access.filter((x) => x !== email)); showShare(); }, 'danger'));
      }
      box.append(row);
    }
  }
  $('shForm').onsubmit = async (e) => {
    e.preventDefault();
    const email = $('shEmail').value.trim().toLowerCase();
    if (!email) return;
    try {
      const a = await C.getAccess(st.pid);
      await C.setAccess(st.pid, [...a.access, email]);
      if (C.isAdmin()) await C.approve(email);
      $('shEmail').value = '';
      await showShare();
      $('shErr').textContent = C.isAdmin() ? '' : t('c.needApproval');
    } catch (err) { console.error(err); $('shErr').textContent = t('c.addFail'); }
  };
  $('shClose').onclick = () => $('dShare').close();

  // ---------- users (admin only) ----------
  async function showUsers() {
    $('usErr').textContent = '';
    if (!$('dUsers').open) $('dUsers').showModal();
    const req = $('usReq'), ok = $('usOk');
    req.replaceChildren(h('p', 'empty', t('c.loading'))); ok.replaceChildren();
    let rq = [], al = [];
    try { [rq, al] = await Promise.all([C.listRequests(), C.listAllowed()]); } catch (e) { req.replaceChildren(h('p', 'empty', t('c.listFail'))); return; }
    req.replaceChildren();
    if (!rq.length) req.append(h('p', 'empty', t('c.nobodyWaits')));
    for (const r of rq) {
      const row = h('div', 'pj'), meta = h('div', 'meta');
      meta.append(h('b', '', r.name || r.email), h('small', '', r.email));
      row.append(meta, btn(t('btn.approve'), async () => { await C.approve(r.email, r.name); showUsers(); }, 'primary'),
        btn(t('btn.reject'), async () => { await C.deny(r.email); showUsers(); }, 'danger'));
      req.append(row);
    }
    if (!al.length) ok.append(h('p', 'empty', t('c.onlyYou')));
    for (const u of al) {
      const row = h('div', 'pj'), meta = h('div', 'meta');
      meta.append(h('b', '', u.name || u.email), h('small', '', u.email));
      row.append(meta, btn(t('btn.revoke'), async () => {
        if (!confirm(t('c.confirmRevoke', { e: u.email }))) return;
        await C.revoke(u.email); showUsers();
      }, 'danger'));
      ok.append(row);
    }
  }
  $('usForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await C.approve($('usEmail').value); $('usEmail').value = ''; showUsers(); }
    catch (err) { console.error(err); $('usErr').textContent = t('c.approveFail'); }
  };
  $('usClose').onclick = () => $('dUsers').close();

  api.relang = () => {
    if (st.waitEmail) $('waitText').textContent = t('g.waitP', { e: st.waitEmail });
    const cls = $('cloudStat').className;
    if (cls.includes('ok')) status(t('c.saved'), 'ok');
    if ($('dProjects').open) showProjects();
    if ($('dShare').open) showShare();
    if ($('dUsers').open) showUsers();
  };
  return api;
}
