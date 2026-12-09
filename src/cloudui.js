// Header buttons + dialogs for the cloud: sign-in, approval, project list, sharing, user admin.
import * as C from './cloud.js';
import { emptyProject, starterProject, normalize } from './model.js';

const $ = (id) => document.getElementById(id);
const LAST = 'mysweethome-cloud-project';
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (text, fn, cls = '') => { const b = h('button', 'btn sm ' + cls, text); b.type = 'button'; b.onclick = fn; return b; };
const fmtDate = (d) => (d ? d.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '');

export function setupCloud(store, { onLoaded } = {}) {
  const st = { user: null, ok: false, pid: null, unsub: null, lastJson: null, timer: 0 };
  const api = { startProject: async () => false };
  if (!C.cloudConfigured()) { $('gateLoading').hidden = true; $('gateOff').hidden = false; return api; }

  $('acct').hidden = false;
  status('Łączenie…');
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
    $('gateErr').textContent = e.code === 'auth/unauthorized-domain'
      ? 'Ta domena nie jest dodana w Firebase (Authentication → Settings → Authorized domains).'
      : 'Logowanie nie powiodło się (' + (e.code || e.message) + ').';
  });
  $('gLogin').onclick = doLogin;
  C.initCloud(onUser).catch((e) => { console.error(e); status('Chmura niedostępna', 'bad'); gate('off'); });

  function status(t, cls = '') { const s = $('cloudStat'); s.textContent = t; s.className = 'cloudstat ' + cls; }
  function buttons() {
    const logged = !!st.user;
    $('bLogin').hidden = logged;
    $('bProjects').hidden = !logged;
    $('bShare').hidden = !(logged && st.ok && st.pid);
    $('bUsers').hidden = !(logged && C.isAdmin());
  }

  async function onUser(u) {
    st.user = u;
    detach();
    if (!u) {
      // signed out: nothing of the previous user's work stays in this browser
      if (st.ok) { store.load(emptyProject()); try { localStorage.removeItem(LAST); } catch { /* ignore */ } }
      st.ok = false; status(''); buttons(); gate('login'); return;
    }
    gate('loading');
    st.ok = await C.isApproved();
    buttons();
    if (!st.ok) {
      status('Czeka na zatwierdzenie', 'bad');
      await C.requestAccess().catch((e) => console.warn(e));
      $('waitEmail').textContent = u.email;
      gate('wait');
      return;
    }
    gate(null);
    let list = [];
    try { list = await C.listProjects(); } catch (e) { console.error(e); status('Błąd chmury', 'bad'); gate('off'); return; }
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
      if (!x) { detach(); status('Projekt niedostępny', 'bad'); buttons(); return; }
      if (x.pending) return;
      if (!first && x.json === st.lastJson) return;
      if (x.json !== store.last && (first || !x.byMe)) {
        try { store.replace(JSON.parse(x.json)); } catch (e) { console.error(e); }
        if (first) onLoaded?.();
      }
      st.lastJson = x.json;
      first = false;
      status('Zapisano w chmurze', 'ok');
    });
    buttons();
  }

  // ---------- autosave ----------
  async function save() {
    st.timer = 0;
    const json = store.last, pid = st.pid;
    if (!pid || !st.ok) return;
    if (json === st.lastJson) { status('Zapisano w chmurze', 'ok'); return; }
    try {
      st.lastJson = json;
      await C.saveProject(pid, json, store.p.name);
      if (st.pid === pid) status('Zapisano w chmurze', 'ok');
    } catch (e) {
      console.error(e);
      st.lastJson = null;
      status('Błąd zapisu', 'bad');
    }
  }
  store.on((kind) => {
    if (kind !== 'history' || !st.pid || !st.ok || store.last === st.lastJson) return;
    clearTimeout(st.timer);
    status('Zapisywanie…');
    st.timer = setTimeout(save, 1200);
  });
  addEventListener('pagehide', () => { if (st.timer) { clearTimeout(st.timer); save(); } });

  api.startProject = async (p) => {
    if (!st.user || !st.ok) return false;
    status('Tworzenie projektu…');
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
    else $('gateErr').textContent = 'Nadal czeka na zatwierdzenie.';
  };

  // ---------- projects ----------
  async function showProjects() {
    $('pjUser').textContent = `Zalogowano jako ${st.user.email}`;
    const box = $('pjList');
    box.replaceChildren(h('p', 'empty', 'Ładowanie…'));
    if (!$('dProjects').open) $('dProjects').showModal();
    let list;
    try { list = await C.listProjects(); } catch (e) { box.replaceChildren(h('p', 'empty', 'Nie udało się pobrać listy.')); return; }
    box.replaceChildren();
    if (!list.length) box.append(h('p', 'empty', 'Nie masz jeszcze projektów w chmurze.'));
    for (const pj of list) {
      const row = h('div', 'pj' + (pj.id === st.pid ? ' cur' : ''));
      const meta = h('div', 'meta');
      meta.append(h('b', '', pj.name || 'Projekt'),
        h('small', '', [pj.mine ? 'Twój' : `Udostępnił: ${pj.ownerEmail}`, pj.access.length > 1 ? `${pj.access.length} osoby` : '', fmtDate(pj.updated)].filter(Boolean).join(' · ')));
      row.append(meta);
      if (pj.id === st.pid) row.append(h('small', '', 'otwarty'));
      else row.append(btn('Otwórz', async () => { $('dProjects').close(); await open(pj.id); }));
      if (pj.mine) {
        row.append(btn('Usuń', async () => {
          if (!confirm(`Usunąć projekt „${pj.name}” z chmury? Tego nie da się cofnąć.`)) return;
          await C.deleteProject(pj.id);
          if (pj.id === st.pid) { detach(); buttons(); status('Tylko w tej przeglądarce'); }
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

  // ---------- sharing ----------
  async function showShare() {
    if (!st.pid) return;
    $('shErr').textContent = '';
    if (!$('dShare').open) $('dShare').showModal();
    const box = $('shList');
    box.replaceChildren(h('p', 'empty', 'Ładowanie…'));
    const a = await C.getAccess(st.pid);
    box.replaceChildren();
    for (const email of a.access) {
      const row = h('div', 'pj');
      const meta = h('div', 'meta');
      meta.append(h('b', '', email), h('small', '', email === a.ownerEmail ? 'właściciel' : 'może edytować'));
      row.append(meta);
      if (email !== a.ownerEmail && (a.mine || email === st.user.email.toLowerCase())) {
        row.append(btn('Usuń', async () => { await C.setAccess(st.pid, a.access.filter((x) => x !== email)); showShare(); }, 'danger'));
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
      $('shErr').textContent = C.isAdmin() ? '' : 'Ta osoba musi też zostać zatwierdzona przez administratora.';
    } catch (err) { console.error(err); $('shErr').textContent = 'Nie udało się dodać tej osoby.'; }
  };
  $('shClose').onclick = () => $('dShare').close();

  // ---------- users (admin only) ----------
  async function showUsers() {
    $('usErr').textContent = '';
    if (!$('dUsers').open) $('dUsers').showModal();
    const req = $('usReq'), ok = $('usOk');
    req.replaceChildren(h('p', 'empty', 'Ładowanie…')); ok.replaceChildren();
    let rq = [], al = [];
    try { [rq, al] = await Promise.all([C.listRequests(), C.listAllowed()]); } catch (e) { req.replaceChildren(h('p', 'empty', 'Nie udało się pobrać listy.')); return; }
    req.replaceChildren();
    if (!rq.length) req.append(h('p', 'empty', 'Nikt nie czeka.'));
    for (const r of rq) {
      const row = h('div', 'pj'), meta = h('div', 'meta');
      meta.append(h('b', '', r.name || r.email), h('small', '', r.email));
      row.append(meta, btn('Zatwierdź', async () => { await C.approve(r.email, r.name); showUsers(); }, 'primary'),
        btn('Odrzuć', async () => { await C.deny(r.email); showUsers(); }, 'danger'));
      req.append(row);
    }
    if (!al.length) ok.append(h('p', 'empty', 'Na razie tylko Ty (administrator).'));
    for (const u of al) {
      const row = h('div', 'pj'), meta = h('div', 'meta');
      meta.append(h('b', '', u.name || u.email), h('small', '', u.email));
      row.append(meta, btn('Odbierz dostęp', async () => {
        if (!confirm(`Odebrać dostęp dla ${u.email}?`)) return;
        await C.revoke(u.email); showUsers();
      }, 'danger'));
      ok.append(row);
    }
  }
  $('usForm').onsubmit = async (e) => {
    e.preventDefault();
    try { await C.approve($('usEmail').value); $('usEmail').value = ''; showUsers(); }
    catch (err) { console.error(err); $('usErr').textContent = 'Nie udało się zatwierdzić.'; }
  };
  $('usClose').onclick = () => $('dUsers').close();

  return api;
}
