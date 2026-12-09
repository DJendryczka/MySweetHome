// Panel + calibration dialog for the floor-plan underlay.
import { t, num } from './i18n.js';
import { underlayFromFile, saveUnderlay, loadUnderlay } from './underlay.js';

const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};

export function setupUnderlay({ store, editor, onNewFromPlan }) {
  let key = null, busy = false, err = '', calib = null, saveT = 0;
  const box = $('ulbox');

  const save = () => { clearTimeout(saveT); saveT = setTimeout(() => key && saveUnderlay(key, editor.ul), 400); };

  let gen = 0; // drops a stale load when a newer underlay was set meanwhile
  async function syncProject() {
    if (store.p.uid === key) return;
    key = store.p.uid;
    const my = ++gen;
    const u = (await loadUnderlay(key)) || null;
    if (my !== gen) return;
    editor.setUnderlay(u);
    render();
  }

  function render() {
    const u = editor.ul;
    box.replaceChildren(h('h3', {}, t('ul.title')));
    if (busy) { box.append(h('p', { class: 'note' }, t('ul.loading'))); return; }
    if (!u) {
      box.append(h('button', { class: 'btn primary full', type: 'button', onclick: () => $('ulFile').click() }, t('ul.load')),
        h('p', { class: 'note' }, t('ul.formats')));
    } else {
      const op = h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: u.opacity ?? 0.5, 'aria-label': t('ul.opacity') });
      op.oninput = () => { u.opacity = +op.value; editor.draw(); save(); };
      const vis = h('input', { type: 'checkbox', checked: u.visible !== false });
      vis.onchange = () => { u.visible = vis.checked; editor.draw(); save(); };
      box.append(
        h('p', { class: 'fname' }, u.name || ''),
        h('div', { class: 'row' },
          u.kind === 'image' ? h('button', { class: 'btn sm', type: 'button', onclick: () => editor.setTool('calib') }, t('ul.calib')) : null,
          h('button', { class: 'btn sm', type: 'button', onclick: () => editor.setTool('ulmove') }, t('ul.move')),
          h('button', { class: 'btn sm', type: 'button', onclick: () => editor.fitUnderlay() }, t('ul.fit'))),
        h('label', {}, t('ul.opacity')), op,
        h('label', {}, vis, t('ul.show')),
        h('div', { class: 'row' },
          h('button', { class: 'btn sm', type: 'button', onclick: () => $('ulFile').click() }, t('ul.replace')),
          h('button', { class: 'btn sm danger', type: 'button', onclick: () => { editor.setUnderlay(null); saveUnderlay(key, null); render(); } }, t('ul.remove'))),
        h('p', { class: 'note' }, u.kind === 'vector' ? t('ul.vectorNote') : t('ul.imageNote')),
        h('p', { class: 'note' }, t('ul.local')));
    }
    if (err) box.append(h('p', { class: 'note err' }, err));
  }

  // ---- loading a file ----
  let pendingNew = false;
  $('ulFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    const fresh = pendingNew;
    pendingNew = false;
    if (!f) return;
    busy = true; err = ''; render();
    try {
      const u = await underlayFromFile(f);
      if (fresh) { await onNewFromPlan(); await syncProject(); }
      gen++;
      editor.setUnderlay(u);
      saveUnderlay(key, u);
      busy = false; render();
      editor.fitUnderlay();
      if (u.kind === 'image') editor.setTool('calib');
    } catch (ex) {
      if (ex.code !== 'dwg') console.error(ex);
      busy = false;
      err = ex.code === 'dwg' ? t('ul.dwg') : t('ul.fail', { e: ex.message || ex });
      render();
    }
  });
  const pickForNew = () => { pendingNew = true; $('ulFile').click(); };

  // ---- calibration ----
  editor.onCalib = (a, b) => {
    calib = { a, b, d: Math.hypot(b.x - a.x, b.y - a.y) };
    $('calNow').textContent = t('cal.now', { v: num(calib.d) });
    $('calLen').value = '';
    $('dCalib').showModal();
    $('calLen').focus();
  };
  $('calCancel').onclick = () => $('dCalib').close();
  $('calForm').onsubmit = (e) => {
    e.preventDefault();
    const real = parseFloat(String($('calLen').value).replace(',', '.'));
    const u = editor.ul;
    if (!(real > 0) || !u || !calib) return;
    const k = real / calib.d, { a } = calib;
    u.x = a.x - (a.x - u.x) * k;
    u.y = a.y - (a.y - u.y) * k;
    u.mpp *= k;
    $('dCalib').close();
    editor.draw();
    save();
  };
  editor.onUlChange = save;

  store.on((kind) => { if (kind === 'change') syncProject(); });
  syncProject();
  return { render, pickForNew };
}
