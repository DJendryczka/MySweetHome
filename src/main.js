import './style.css';
import { Store, starterProject, emptyProject, normalize, newId } from './model.js';
import { Editor2D } from './editor2d.js';
import { View3D } from './view3d.js';
import { buildLibrary, markTool, Props } from './ui.js';
import { setupCloud } from './cloudui.js';
import { setupUnderlay } from './underlayui.js';
import { preloadModels } from './models.js';
import { MODEL_NAMES } from './catalog.js';
import { helpHtml } from './help.js';
import { t, applyStatic, setLang, onLang } from './i18n.js';

applyStatic();

const $ = (id) => document.getElementById(id);

const saved = Store.restore();
const store = new Store(saved && saved.app === 'MySweetHome' ? saved : starterProject());

const editor = new Editor2D($('plan'), store);
const view = new View3D($('v3d'), store);
preloadModels(MODEL_NAMES(), () => view.rebuild());
const props = new Props($('props'), store, editor);
const lib = $('lib');
const libPanel = $('libPanel');
buildLibrary(lib, editor);

editor.onStatus = (hint, coords) => { $('hint').textContent = hint; $('coords').textContent = coords; };
editor.onTool = (tool, arg) => { markTool(lib, tool, arg); if (innerWidth <= 900) libPanel.classList.remove('open'); };
editor.setTool('select');

// ---------- store wiring ----------
let raf3d = 0;
const rebuild3d = () => { if (!raf3d) raf3d = requestAnimationFrame(() => { raf3d = 0; view.rebuild(); }); };
store.on((kind, source) => {
  if (kind === 'change') {
    editor.draw();
    rebuild3d();
    if (source !== 'panel') props.render();
    $('pname').value = store.p.name;
  } else if (kind === 'select') {
    editor.draw();
    view.highlight();
    props.render();
    if (store.sel && innerWidth <= 900 && !$('lib').classList.contains('open')) { /* keep panels closed on mobile */ }
  } else if (kind === 'history') {
    $('bUndo').disabled = !store.undoStack.length;
    $('bRedo').disabled = !store.redoStack.length;
  }
});
props.render();
$('pname').value = store.p.name;
store.emit('history');

// ---------- cloud (Firebase) ----------
const cloud = setupCloud(store, { onLoaded: () => { editor.fit(); view.fit(false); } });

// ---------- floor-plan underlay ----------
const underlay = setupUnderlay({
  store, editor,
  onNewFromPlan: async () => { const p = emptyProject(); if (!(await cloud.startProject(p))) store.load(p); },
});

// ---------- language ----------
for (const sel of document.querySelectorAll('select.langsel')) sel.onchange = (e) => setLang(e.target.value);
onLang(() => {
  buildLibrary(lib, editor);
  markTool(lib, editor.tool, editor.toolArg);
  props.render();
  editor.status();
  editor.draw();
  view.rebuild();
  cloud.relang?.();
  underlay.render();
});

// ---------- header ----------
$('pname').addEventListener('input', (e) => { store.p.name = e.target.value; store.change('header'); });
$('pname').addEventListener('change', () => store.commit('header'));
$('bUndo').onclick = () => store.undo();
$('bRedo').onclick = () => store.redo();

$('bNew').onclick = () => $('dNew').showModal();
document.querySelector('#dNew button[value="plan"]').addEventListener('click', () => underlay.pickForNew());
$('dNew').addEventListener('close', async () => {
  const v = $('dNew').returnValue;
  if (v === 'plan') return; // handled on click (the file picker needs the click itself)
  const p = v === 'empty' ? emptyProject() : v === 'starter' ? starterProject() : null;
  if (!p) return;
  if (!(await cloud.startProject(p))) store.load(p);
  editor.fit(); view.fit(false);
});

const safeName = () => (store.p.name || 'projekt').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '_') || 'projekt';
function download(name, href) {
  const a = document.createElement('a');
  a.href = href; a.download = name;
  document.body.append(a); a.click(); a.remove();
}
$('bSave').onclick = () => {
  const blob = new Blob([JSON.stringify(store.p, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  download(`${safeName()}.json`, url);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
$('bOpen').onclick = () => $('file').click();
// ---------- account menu ----------
{
  const menu = $('acctMenu'), btn = $('bAcct');
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); };
  menu.addEventListener('click', (e) => { if (e.target.closest('button')) close(); });
  document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('#acct')) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}
// ---------- help ----------
const openHelp = () => { $('helpBody').innerHTML = helpHtml(); $('dHelp').showModal(); };
$('bHelp').onclick = openHelp;
$('bHelp2').onclick = openHelp;
$('helpClose').onclick = () => $('dHelp').close();
// first visit: show the guide once the user is past the login screen
try {
  if (!localStorage.getItem('msh.helpSeen')) {
    const iv = setInterval(() => {
      if (!$('gate').hidden) return;
      clearInterval(iv);
      try { localStorage.setItem('msh.helpSeen', '1'); } catch { /* ignore */ }
      openHelp();
    }, 1000);
  }
} catch { /* ignore */ }
$('file').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || !Array.isArray(data.walls)) throw new Error('format');
    if (!(await cloud.startProject(data))) store.load(normalize(data));
    editor.fit(); view.fit(false);
  } catch {
    alert(t('file.bad'));
  }
});

// ---------- views ----------
const layout = $('layout');
function setView(v) {
  layout.dataset.view = v;
  for (const b of document.querySelectorAll('.seg button')) b.setAttribute('aria-pressed', b.dataset.view === v);
  try { localStorage.setItem('mysweethome-view', v); } catch { /* ignore */ }
}
for (const b of document.querySelectorAll('.seg button')) b.onclick = () => setView(b.dataset.view);
let startView = 'split';
try { startView = localStorage.getItem('mysweethome-view') || 'split'; } catch { /* ignore */ }
setView(startView);

$('bFit').onclick = () => editor.fit();
$('cSnap').onchange = (e) => { editor.snapOn = e.target.checked; };
$('b3Fit').onclick = () => view.fit(true, false);
$('b3All').onclick = () => view.fit(true, false, true);
$('b3Focus').onclick = () => view.focusSelected();
$('b3House').onclick = (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); view.setHouseOnly(on); if (on) view.fit(true); };
$('b3Top').onclick = () => view.fit(true, true);
$('b3Low').onclick = (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); view.setLowWalls(on); };
// ---------- floors ----------
const setLevel = (l) => {
  store.level = l; store.sel = null; editor.draft = null;
  for (const b of document.querySelectorAll('#lvlSeg button')) b.setAttribute('aria-pressed', String(+b.dataset.lvl === l));
  const v = l ? 'cut' : 'all';
  $('b3Lvl').value = v; view.setLevelView(v);
  editor.draw(); editor.status(); store.emit('select');
};
for (const b of document.querySelectorAll('#lvlSeg button')) b.onclick = () => setLevel(+b.dataset.lvl);
store.on((kind, src) => { if (kind === 'change' && src === 'load') setLevel(store.level || 0); });
$('b3Lvl').onchange = (e) => view.setLevelView(e.target.value);
$('b3Lab').onclick = (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); view.setLabels(on); };
$('b3Walk').onclick = () => { $('walkhint').hidden = false; view.enterWalk(); };
view.onWalkEnd = () => { $('walkhint').hidden = true; };
$('b3Png').onclick = () => download(`${safeName()}_3d.png`, view.screenshot());

// mobile drawers
$('bLib').onclick = () => { libPanel.classList.toggle('open'); $('props').classList.remove('open'); };
$('bProps').onclick = () => { $('props').classList.toggle('open'); libPanel.classList.remove('open'); };
const topH = () => document.documentElement.style.setProperty('--top-h', document.querySelector('.top').offsetHeight + 'px');
new ResizeObserver(topH).observe(document.querySelector('.top'));

// ---------- keyboard ----------
const typing = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
addEventListener('keydown', (e) => {
  if (e.key === 'Shift') editor.shiftDown = true;
  if (typing(e.target) || view.walk.isLocked) return;
  if (e.code === 'Space') { editor.spaceDown = true; e.preventDefault(); return; }
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return; }
  if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo(); return; }
  if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); $('bSave').click(); return; }
  if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); props.duplicate(); return; }
  if (ctrl) return;
  if (editor.key(e)) { e.preventDefault(); return; }
  const sel = store.sel, obj = store.get(sel);
  if ((e.key === 'Delete' || e.key === 'Backspace') && obj) { e.preventDefault(); props.remove(); return; }
  if (e.key.toLowerCase() === 'r' && obj && sel.kind === 'item') {
    obj.rot = (obj.rot + (e.shiftKey ? 270 : 90)) % 360; store.commit('key'); return;
  }
  if (e.key.startsWith('Arrow') && obj && (sel.kind === 'item' || sel.kind === 'zone' || sel.kind === 'wall')) {
    e.preventDefault();
    const st = e.shiftKey ? 0.5 : 0.05;
    const dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0;
    const dy = e.key === 'ArrowUp' ? -st : e.key === 'ArrowDown' ? st : 0;
    if (sel.kind === 'item') { obj.x = +(obj.x + dx).toFixed(3); obj.y = +(obj.y + dy).toFixed(3); }
    else if (sel.kind === 'zone') obj.points = obj.points.map(([x, y]) => [+(x + dx).toFixed(3), +(y + dy).toFixed(3)]);
    else {
      const j1 = editor.joined(obj.x1, obj.y1, obj), j2 = editor.joined(obj.x2, obj.y2, obj);
      obj.x1 += dx; obj.x2 += dx; obj.y1 += dy; obj.y2 += dy;
      for (const j of j1) editor.setEnd(j.w, j.end, obj.x1, obj.y1);
      for (const j of j2) editor.setEnd(j.w, j.end, obj.x2, obj.y2);
    }
    store.commit('key'); return;
  }
  const map = { v: 'select', w: 'wall', f: 'fence', d: 'door', o: 'window' };
  const t = map[e.key.toLowerCase()];
  if (t) editor.setTool(t);
});
addEventListener('keyup', (e) => {
  if (e.key === 'Shift') editor.shiftDown = false;
  if (e.code === 'Space') editor.spaceDown = false;
});

// expose for debugging in the console
window.msh = { store, editor, view, newId };
