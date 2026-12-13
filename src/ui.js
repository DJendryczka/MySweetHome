// Left library panel + right properties panel.
import { CATALOG, CATALOG_BY, ZONE_TYPES, WALL_KINDS, OPENING_TYPES, POOL_SHAPES, ROOF_TYPES, STAIR_STYLES, RAILINGS, FENCE_STYLES, FIRE_STYLES, FIRE_DEFAULTS, BUSH_STYLES, HEDGE_STYLES, POOL_COVERS, COVER_H, STAIR_TURNS, RAIL_STYLES, stairGeom, PERGOLA_TYPES, PERGOLA_SIDES } from './catalog.js';
import { t, num, allNames } from './i18n.js';
import { FENCE_COLORS } from './view3d.js';
import { len, dir, polyArea, newId, houseBounds, polyBounds, isRect, rectPts, itemBounds, gapSide, encloses, makeItem, makeWall, makeZone, makeOpening, zoneTop, roofGeom, addGables, upperFloorY } from './model.js';

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
};
const fmt = (v, d = 2) => (Math.round(v * 10 ** d) / 10 ** d).toString();

// ---------- library ----------
// items that can be switched to a related kind in place
const VARIANTS = {};
for (const [label, types] of [['p.tubKind', ['bathtub', 'bathtub-corner']], ['p.showerKind', ['shower', 'shower-quarter']]]) for (const k of types) VARIANTS[k] = { label, types };

const FRAME_COLORS = [['#ffffff', 'white'], ['#3c3f43', 'anthracite'], ['#1f1f1f', 'black'], ['#5a3d2b', 'brown'], ['#7b5236', 'walnut'], ['#b8885a', 'oak'], ['#8c8f91', 'grey']];
const TOOLS = [['select', 'V'], ['wall', 'W'], ['door', 'D'], ['window', 'O'], ['slide', ''], ['fence', 'F'], ['gate', ''], ['bigGate', ''], ['hedge', ''], ['slats', ''], ['railing', '']];

export function buildLibrary(host, editor) {
  host.innerHTML = '';
  const toolBox = el('div', { class: 'tools' });
  for (const [tool, key] of TOOLS) {
    const name = t('tool.' + tool);
    toolBox.append(el('button', { class: 'tool', 'data-tool': tool, title: key ? `${name} (${key})` : name, onclick: () => editor.setTool(tool) },
      name, key ? el('kbd', {}, key) : null));
  }
  host.append(el('h3', {}, t('lib.tools')), toolBox);

  const zones = el('div', { class: 'chips' });
  for (const [zt, d] of Object.entries(ZONE_TYPES)) {
    zones.append(el('button', { class: 'chip', 'data-tool': 'zone', 'data-arg': zt, onclick: () => editor.setTool('zone', zt) },
      el('i', { style: `background:${d.color}` }), d.name));
  }
  host.append(el('h3', {}, t('lib.zones')), el('p', { class: 'note' }, t('lib.zonesNote')), zones);

  // furniture grouped by room; an item may sit in several groups
  const search = el('input', { type: 'search', class: 'libsearch', placeholder: t('lib.search'), 'aria-label': t('lib.search') });
  const results = el('div', { class: 'lib' });
  const groupsBox = el('div', {});
  const itemBtn = (d) => el('button', { class: 'libitem', 'data-tool': 'item', 'data-arg': d.type, onclick: () => editor.setTool('item', d.type) },
    el('i', { class: d.round ? 'round' : d.shape === 'quarter' ? 'quarter' : '', style: `background:${d.color2d || d.color}` }), d.name);
  const deckBtn = () => el('button', { class: 'libitem', 'data-tool': 'zone', 'data-arg': 'deck', onclick: () => editor.setTool('zone', 'deck') },
    el('i', { style: `background:${ZONE_TYPES.deck.color}` }), t('lib.deck'));
  let open = {};
  try { open = JSON.parse(localStorage.getItem('mysweethome-libopen') || '{}'); } catch { /* ignore */ }
  for (const [part, groups] of [['in', GROUPS_IN], ['out', GROUPS_OUT]]) {
    groupsBox.append(el('h3', {}, t(part === 'in' ? 'lib.in' : 'lib.out')));
    for (const [key, types] of groups) {
      const items = types.map((k) => CATALOG_BY[k]).filter(Boolean);
      const det = el('details', { class: 'libgrp', open: open[key] ?? key === 'living' },
        el('summary', {}, t('grp.' + key), el('span', { class: 'cnt' }, String(items.length + (key === 'terrace' ? 1 : 0)))),
        el('div', { class: 'lib' }, items.map(itemBtn), key === 'terrace' ? deckBtn() : null));
      det.addEventListener('toggle', () => {
        open[key] = det.open;
        try { localStorage.setItem('mysweethome-libopen', JSON.stringify(open)); } catch { /* ignore */ }
      });
      groupsBox.append(det);
    }
  }
  search.addEventListener('input', () => {
    const norm = (x) => x.toLowerCase().replace(/[\s\-()]/g, '');
    const q = norm(search.value.trim());
    groupsBox.hidden = !!q;
    results.hidden = !q;
    results.replaceChildren(...(q ? CATALOG.filter((d) => norm(d.name + '|' + allNames('item.' + d.type)).includes(q)).map(itemBtn) : []));
    if (q && !results.children.length) results.append(el('p', { class: 'note' }, t('lib.noResults')));
  });
  results.hidden = true;
  host.append(el('h3', {}, t('lib.furniture')), search, results, groupsBox);
}

const GROUPS_IN = [
  ['living', ['fireplace', 'sofa', 'sofa-kk', 'sofa-corner', 'armchair', 'armchair-kk', 'coffee-table', 'tv-bench', 'tv', 'bookshelf', 'side-table', 'rug', 'rug-stripes', 'floor-lamp', 'plant', 'billiard', 'roof-window']],
  ['dining', ['table', 'round-table', 'chair', 'bar-stool', 'dresser']],
  ['kitchen', ['counter', 'counter-corner', 'counter-diagonal', 'sink-counter', 'stove-counter', 'dishwasher', 'oven-tower', 'tall-cabinet', 'wall-cabinet', 'fridge', 'island', 'microwave', 'bar-stool']],
  ['bedroom', ['bed', 'bed-kk', 'nightstand', 'wardrobe', 'dresser', 'rug', 'floor-lamp']],
  ['guest', ['bed-single', 'bed-single-kk', 'bunk-bed', 'desk', 'desk-chair', 'wardrobe', 'bookshelf', 'nightstand']],
  ['office', ['desk', 'desk-chair', 'bookshelf', 'side-table', 'floor-lamp', 'plant']],
  ['bathroom', ['toilet', 'vanity', 'vanity-double', 'bathtub', 'bathtub-corner', 'shower', 'shower-quarter', 'washer']],
  ['laundry', ['washer', 'washer-dryer', 'tall-cabinet', 'wall-cabinet', 'coat-rack']],
  ['hall', ['coat-rack', 'dresser', 'side-table', 'wardrobe', 'plant']],
  ['stairs', ['stairs']],
];
const GROUPS_OUT = [
  ['plants', ['tree', 'pine', 'bush']],
  ['terrace', ['pergola', 'garden-sofa', 'garden-corner', 'garden-armchair', 'garden-coffee', 'garden-table', 'garden-chair', 'lounger', 'grill', 'lamp', 'pool', 'trampoline']],
  ['buildings', ['garage', 'shed', 'greenhouse', 'car']],
];
export function markTool(host, tool, arg) {
  for (const b of host.querySelectorAll('[data-tool]')) {
    const on = b.dataset.tool === tool && (b.dataset.arg ?? null) === (arg ?? null);
    b.setAttribute('aria-pressed', on);
  }
}

// ---------- properties ----------
// a foldable section of the panel: its first child is the <h3> title
const secbox = (arr) => (arr && arr.length ? [el('div', { class: 'secbox' }, ...arr.filter(Boolean))] : []);

export class Props {
  constructor(host, store, editor) {
    this.host = host; this.store = store; this.editor = editor;
  }
  live() { this.store.change('panel'); }
  done() { this.store.commit('panel'); }

  // lazy: apply only when the value is confirmed (Enter / leaving the field), not on every keystroke
  num(label, value, set, { step = 0.01, min = null, max = null, unit = 'm', digits = 2, lazy = false } = {}) {
    const inp = el('input', { type: 'number', step, inputmode: 'decimal', value: fmt(value, digits), min, max, 'data-k': label });
    if (!lazy) inp.addEventListener('input', () => { const v = parseFloat(inp.value); if (isFinite(v)) { set(v); this.live(); } });
    inp.addEventListener('change', () => {
      if (lazy) { const v = parseFloat(inp.value); if (isFinite(v)) set(v); this.done(); this.render(); return; }
      this.done();
    });
    return el('label', { class: 'field' }, el('span', {}, label), el('div', { class: 'inp' }, inp, unit ? el('em', {}, unit) : null));
  }
  text(label, value, set) {
    const inp = el('input', { type: 'text', value: value || '' });
    inp.addEventListener('input', () => { set(inp.value); this.live(); });
    inp.addEventListener('change', () => this.done());
    return el('label', { class: 'field wide' }, el('span', {}, label), inp);
  }
  select(label, value, options, set) {
    const s = el('select', {}, Object.entries(options).map(([k, v]) => el('option', { value: k, selected: k === value }, v)));
    s.addEventListener('change', () => { set(s.value); this.done(); this.render(); });
    return el('label', { class: 'field wide' }, el('span', {}, label), s);
  }
  color(label, value, set, reset) {
    const inp = el('input', { type: 'color', value: value || '#cccccc' });
    inp.addEventListener('input', () => { set(inp.value); this.live(); });
    inp.addEventListener('change', () => this.done());
    return el('label', { class: 'field wide' }, el('span', {}, label),
      el('div', { class: 'row' }, inp, reset ? el('button', { class: 'btn sm', type: 'button', onclick: () => { reset(); this.done(); this.render(); } }, t('btn.default')) : null));
  }
  // colour picker plus a row of ready-made frame colours
  frameColor(label, value, set, reset) {
    const f = this.color(label, value, set, reset);
    const row = el('div', { class: 'swatches' }, FRAME_COLORS.map(([c, k]) => el('button', {
      type: 'button', class: 'swatch' + ((value || '').toLowerCase() === c ? ' on' : ''), title: t('fc.' + k), 'aria-label': t('fc.' + k), style: `background:${c}`,
      onclick: () => { set(c); this.done(); this.render(); },
    })));
    f.append(row);
    return f;
  }
  actions(...btns) { return el('div', { class: 'actions' }, btns); }
  btn(label, fn, cls = '') { return el('button', { class: 'btn ' + cls, type: 'button', onclick: fn }, label); }

  remove() {
    this.store.remove(this.store.sel);
    this.store.commit('ui'); this.store.emit('select');
  }
  duplicate() {
    const s = this.store, sel = s.sel, o = s.get(sel);
    if (!o) return;
    const c = JSON.parse(JSON.stringify(o));
    c.id = newId(sel.kind[0]);
    if (sel.kind === 'item') { c.x += 0.5; c.y += 0.5; }
    else if (sel.kind === 'zone') c.points = c.points.map(([x, y]) => [x + 0.5, y + 0.5]);
    else if (sel.kind === 'wall') { c.x1 += 0.5; c.x2 += 0.5; c.y1 += 0.5; c.y2 += 0.5; }
    else if (sel.kind === 'opening') {
      const w = s.p.walls.find((w) => w.id === c.wallId), L = len(w);
      c.offset = Math.min(L - c.w / 2, c.offset + c.w + 0.3);
    }
    s.list(sel.kind).push(c);
    s.sel = { kind: sel.kind, id: c.id };
    s.commit('ui'); s.emit('select');
  }

  render() {
    this.renderPanel();
    this.sectionize();
  }
  // every <h3> in the panel starts a section the user can fold; rarely used ones start folded, the choice is remembered
  sectionize() {
    const h = this.host, ADV = new Set([t('cut.title'), t('srail.title'), t('p.keys'), t('p.gapsTitle')]);
    let mem = {};
    try { mem = JSON.parse(localStorage.getItem('msh.sec') || '{}'); } catch { /* ignore */ }
    const fold = (title, kids, anchor) => {
      const key = title.textContent, det = el('details', { class: 'sec' }, el('summary', {}, key), ...kids);
      det.open = key in mem ? mem[key] : !ADV.has(key);
      det.addEventListener('toggle', () => {
        try { const m = JSON.parse(localStorage.getItem('msh.sec') || '{}'); m[key] = det.open; localStorage.setItem('msh.sec', JSON.stringify(m)); } catch { /* ignore */ }
      });
      anchor.replaceWith(det);
      return det;
    };
    let attic = null;
    for (const box of [...h.querySelectorAll(':scope > .secbox')]) {
      const [title, ...rest] = [...box.children];
      if (title?.tagName !== 'H3') continue;
      const det = fold(title, rest, box);
      if (title.textContent === t('attic.title')) attic = det;
    }
    // folded sections go below the main fields (size, colour…), just above delete / duplicate
    if (this.store.sel) {
      const foot = [...h.children].find((k) => k.querySelector?.('.danger'));
      for (const det of [...h.querySelectorAll(':scope > details.sec')]) foot ? h.insertBefore(det, foot) : h.append(det);
    }
    // the keyboard shortcuts heading at the end of the project panel folds everything after it
    const keys = [...h.children].find((k) => k.tagName === 'H3' && k.textContent === t('p.keys'));
    if (keys) { const rest = []; for (let n = keys.nextElementSibling; n; n = n.nextElementSibling) rest.push(n); fold(keys, rest, keys); }
    // on the upper floor the roof settings are what you need first
    if (attic && this.store.level && !this.store.sel) { attic.open = true; h.querySelector('h2')?.after(attic); }
  }
  renderPanel() {
    const s = this.store, sel = s.sel, o = s.get(sel), h = this.host;
    h.innerHTML = '';
    const put = (...n) => h.append(...n.filter(Boolean));
    if (!o) return this.renderProject();
    const del = this.btn(t('btn.delete'), () => this.remove(), 'danger');
    const dup = this.btn(t('btn.duplicate'), () => this.duplicate());

    if (sel.kind === 'item') {
      const d = CATALOG_BY[o.type] || { name: o.type };
      const pool = o.type === 'pool', garage = o.type === 'garage', ell = d.shape === 'L';
      put(el('h2', {}, d.name),
        pool ? this.select(t('p.shape'), o.shape || 'rect', POOL_SHAPES, (v) => { o.shape = v; if (v === 'rounded' && !(o.radius > 0)) o.radius = 0.5; }) : null,
        pool ? this.select(t('p.cover'), o.cover || 'none', POOL_COVERS, (v) => { o.cover = v; o.coverH = null; }) : null,
        pool && o.cover && o.cover !== 'none' ? el('div', { class: 'grid2' },
          o.cover !== 'slats' ? this.num(t('p.coverH'), o.coverH || COVER_H[o.cover], (v) => (o.coverH = Math.max(0.2, Math.min(4, v))), { step: 0.05, min: 0.2 }) : null,
          this.select(t('p.coverPos'), o.coverOpen ? 'open' : 'closed', { closed: t('cover.closed'), open: t('cover.open') }, (v) => (o.coverOpen = v === 'open'))) : null,
        pool && o.cover && o.cover !== 'none' ? this.color(t('p.coverColor'), o.coverColor || (o.cover === 'slats' ? '#e9eef2' : '#c4c9ce'), (v) => (o.coverColor = v), () => (o.coverColor = null)) : null,
        garage ? this.select(t('p.roof'), o.roof || 'gable', ROOF_TYPES, (v) => (o.roof = v)) : null,
        VARIANTS[o.type] ? this.select(t(VARIANTS[o.type].label), o.type, Object.fromEntries(VARIANTS[o.type].types.map((k) => [k, CATALOG_BY[k].name])), (v) => {
          // swap the kind but keep place and size; corner pieces need equal sides to sit in a corner
          o.type = v;
          if (CATALOG_BY[v].shape === 'quarter') { const m = Math.max(o.w, o.d); o.w = o.d = +Math.min(m, 1.6).toFixed(2); }
        }) : null,
        o.type === 'pergola' ? this.select(t('p.pType'), o.ptype || 'louver', PERGOLA_TYPES, (v) => { o.ptype = v; o.color = v === 'wood' ? '#8a6a4a' : '#4a4440'; }) : null,
        o.type === 'pergola' && (o.ptype || 'louver') !== 'wood' ? this.num(t('p.pOpen'), o.open ?? 60, (v) => (o.open = Math.max(0, Math.min(100, Math.round(v)))), { step: 5, min: 0, max: 100, unit: '%', digits: 0 }) : null,
        o.type === 'pergola' ? this.select(t('p.pSides'), o.sides || 'none', PERGOLA_SIDES, (v) => (o.sides = v)) : null,
        o.type === 'counter-diagonal' ? el('div', { class: 'grid2' },
          this.select(t('p.diagTop'), o.top || 'cooktop', { cooktop: t('dtop.cooktop'), sink: t('dtop.sink'), none: t('dtop.none') }, (v) => (o.top = v)),
          this.num(t('p.diagDepth'), CATALOG_BY['counter-diagonal'].leg(o), (v) => (o.leg = v), { step: 0.05, min: 0.3 })) : null,
        o.type === 'counter-diagonal' ? this.color(t('p.worktop'), o.color2 || '#6b4226', (v) => (o.color2 = v), () => (o.color2 = null)) : null,
        o.type === 'counter-diagonal' ? this.color(t('p.handles'), o.color3 || '#9a7b45', (v) => (o.color3 = v), () => (o.color3 = null)) : null,
        o.type === 'bush' ? this.select(t('p.bushStyle'), o.style || 'natural', BUSH_STYLES, (v) => (o.style = v)) : null,
        o.type === 'fireplace' ? this.select(t('p.fireStyle'), o.style || 'modern', FIRE_STYLES, (v) => { o.style = v; Object.assign(o, FIRE_DEFAULTS[v]); }) : null,
        ell ? this.select(t('p.side'), o.side || 'left', { left: t('side.left'), right: t('side.right') }, (v) => (o.side = v)) : null,
        o.type === 'stairs' ? this.select(t('p.stairStyle'), o.style || 'solid', STAIR_STYLES, (v) => (o.style = v)) : null,
        o.type === 'stairs' ? this.select(t('p.railing'), o.railing || 'none', RAILINGS, (v) => (o.railing = v)) : null,
        o.type === 'stairs' && o.railing && o.railing !== 'none' ? this.select(t('p.railStyle'), o.railStyle || 'metal', RAIL_STYLES, (v) => (o.railStyle = v)) : null,
        o.type === 'stairs' ? el('div', { class: 'grid2' },
          this.select(t('p.stairTurn'), o.turn || 'none', STAIR_TURNS, (v) => (o.turn = v)),
          o.turn && o.turn !== 'none' ? this.num(t('p.winders'), o.winders || 3, (v) => (o.winders = Math.max(2, Math.min(4, Math.round(v)))), { step: 1, digits: 0, min: 2, max: 4, unit: '' }) : null) : null,
        o.type === 'stairs' ? this.actions(this.btn(t('p.stairToFloor', { h: num(upperFloorY(s.p), 2) }), () => { o.h = +upperFloorY(s.p).toFixed(3); this.done(); this.render(); })) : null,
        o.type === 'stairs' ? this.num(t('p.stairHole'), o.hole || o.d, (v) => (o.hole = Math.max(0.3, Math.min(o.d, v))), { step: 0.05, min: 0.3, lazy: true }) : null,
        ...secbox(o.type === 'stairs' && !o.lvl ? this.stairCutFields(o) : []),
        ...secbox(o.type === 'stairs' && !o.lvl ? this.stairRailFields(o) : []),
        o.type === 'stairs' ? el('p', { class: 'note' }, t('p.note.stairGeom', { n: CATALOG_BY.stairs && (() => { const n = Math.max(3, Math.round((o.h || 2.5) / 0.18)); return `${n} × ${num((o.h || 2.5) / n * 100, 1)} cm`; })() })) : null,
        el('div', { class: 'grid2' },
          this.num(pool ? t('p.waterW') : ell ? t('p.lenBack') : t('p.width'), o.w, (v) => (o.w = Math.max(0.02, v)), { min: 0.02 }),
          this.num(pool ? t('p.waterL') : ell ? t('p.lenSide') : t('p.depth'), o.d, (v) => (o.d = Math.max(0.01, v)), { min: 0.01 }),
          ell ? this.num(o.type === 'sofa-corner' ? t('p.legDepth') : t('p.cabDepth'), d.leg(o), (v) => (o.leg = Math.max(0.3, v)), { min: 0.3 }) : null,
          this.num(pool ? t('p.poolDepth') : garage ? t('p.wallH') : t('p.height'), o.h, (v) => (o.h = Math.max(0.01, v)), { min: 0.01 }),
          pool ? this.num(t('p.edge'), (o.edge ?? 0.3) * 100, (v) => (o.edge = Math.max(0, v) / 100), { step: 5, unit: 'cm', digits: 0 })
            : garage ? this.num(t('p.gateW'), o.gateW ?? 2.5, (v) => (o.gateW = Math.max(0.6, v)), { step: 0.1, min: 0.6 })
            : this.num(t('p.elev'), o.elev || 0, (v) => (o.elev = Math.max(0, v)), { min: 0 }),
          garage ? this.num(t('p.gates'), o.gates || 1, (v) => (o.gates = Math.max(1, Math.min(3, Math.round(v)))), { step: 1, min: 1, max: 3, unit: '', digits: 0 }) : null,
          garage && o.roof !== 'flat' ? this.num(t('p.roofH'), o.roofH ?? 1.2, (v) => (o.roofH = Math.max(0.1, v)), { step: 0.1, min: 0.1 }) : null,
          pool && o.shape === 'rounded' ? this.num(t('p.radius'), o.radius ?? 0.5, (v) => (o.radius = Math.max(0, v)), { step: 0.05, min: 0 }) : null,
          this.num(t('p.rot'), o.rot, (v) => (o.rot = ((v % 360) + 360) % 360), { step: 15, unit: '°', digits: 0 })),
        ...secbox(this.itemGapFields(o)),
        this.actions(
          this.btn('↺ 90°', () => { o.rot = (o.rot + 270) % 360; this.done(); this.render(); }),
          this.btn('↻ 90°', () => { o.rot = (o.rot + 90) % 360; this.done(); this.render(); })),
        d.cat === 'out' ? this.itemHouseDist(o) : null,
        el('div', { class: 'grid2' }, this.num('X', o.x, (v) => (o.x = v)), this.num('Y', o.y, (v) => (o.y = v))),
        this.color(pool ? t('p.waterColor') : garage ? t('p.wallColor') : t('p.color'), o.color, (v) => (o.color = v), () => (o.color = d.color)),
        garage ? this.color(t('p.roofColor'), o.roofColor, (v) => (o.roofColor = v), () => (o.roofColor = d.props.roofColor)) : null,
        this.actions(dup, del),
        garage ? el('p', { class: 'note' }, t('p.note.garage'))
        : pool ? el('p', { class: 'note' }, t('p.note.pool'))
          : o.type === 'stairs' ? el('p', { class: 'note' }, t('p.note.stairs'))
          : el('p', { class: 'note' }, t('p.note.item')));
    }

    if (sel.kind === 'wall') {
      const L = len(o);
      const kindOpts = Object.fromEntries(Object.entries(WALL_KINDS).map(([k, v]) => [k, v.name]));
      put(el('h2', {}, WALL_KINDS[o.kind || 'wall'].name),
        this.select(t('p.kind'), o.kind || 'wall', kindOpts, (v) => { o.kind = v; o.t = WALL_KINDS[v].t; o.h = null; }),
        o.kind === 'hedge' ? this.select(t('p.hedgeStyle'), o.style || 'round', HEDGE_STYLES, (v) => (o.style = v)) : null,
        o.kind === 'fence' ? this.select(t('p.fenceStyle'), o.fstyle || 'pickets', FENCE_STYLES, (v) => { o.fstyle = v; o.color = null; }) : null,
        o.kind === 'fence' ? this.color(t('p.color'), o.color || FENCE_COLORS[o.fstyle || 'pickets'], (v) => (o.color = v), () => (o.color = null)) : null,
        el('div', { class: 'grid2' },
          this.num(t('p.length'), L, (v) => this.setWallLength(o, v), { min: 0.05, lazy: true }),
          this.num(t('p.thick'), o.t * 100, (v) => (o.t = Math.max(1, v) / 100), { step: 1, unit: 'cm', digits: 1 }),
          this.num(t('p.height'), o.h ?? (WALL_KINDS[o.kind || 'wall'].h ?? s.p.settings.wallHeight), (v) => (o.h = Math.max(0.1, v)), { min: 0.1 }),
          this.num(t('p.angle'), ((Math.atan2(o.y2 - o.y1, o.x2 - o.x1) * 180) / Math.PI + 360) % 360, (v) => this.setWallAngle(o, v), { step: 15, unit: '°', digits: 1 })),
        ...this.wallGapFields(o),
        el('p', { class: 'note' }, t('p.note.wallLen')),
        el('p', { class: 'note' }, t('p.note.wall')),
        this.actions(this.btn(t('p.straighten'), () => { this.editor.fixWalls(o); this.done(); this.render(); })),
        this.actions(this.btn(t('p.reverse'), () => { [o.x1, o.y1, o.x2, o.y2] = [o.x2, o.y2, o.x1, o.y1]; for (const op of s.p.openings) if (op.wallId === o.id) { op.offset = L - op.offset; op.swing ^= 1; op.hinge ^= 1; } this.done(); this.render(); }), dup, del));
    }

    if (sel.kind === 'opening') {
      const w = s.p.walls.find((w) => w.id === o.wallId), L = len(w);
      const onFence = w.kind === 'fence';
      const typeOpts = onFence ? { door: t('open.gate'), slide: t('open.bigGate') }
        : Object.fromEntries(Object.entries(OPENING_TYPES).map(([k, v]) => [k, v.name]));
      put(el('h2', {}, typeOpts[o.type] || OPENING_TYPES[o.type].name),
        this.select(t('p.type'), o.type, typeOpts, (v) => {
          const d = OPENING_TYPES[v];
          Object.assign(o, onFence ? { type: v } : { type: v, h: d.h, sill: d.sill });
        }),
        el('div', { class: 'grid2' },
          this.num(t('p.width'), o.w, (v) => { o.w = Math.max(0.2, Math.min(L, v)); o.offset = Math.max(o.w / 2, Math.min(L - o.w / 2, o.offset)); }, { min: 0.2 }),
          this.num(t('p.height'), o.h, (v) => (o.h = Math.max(0.2, v)), { min: 0.2 }),
          o.type === 'window' ? this.num(t('p.sill'), o.sill, (v) => (o.sill = Math.max(0, v)), { min: 0 }) : null,
          this.num(t('p.fromStart'), o.offset - o.w / 2, (v) => (o.offset = Math.max(o.w / 2, Math.min(L - o.w / 2, v + o.w / 2))), { min: 0 })),
        !onFence && o.type !== 'gap' ? this.frameColor(t('p.frame'), o.frame || s.p.settings.frameColor || '#ffffff', (v) => (o.frame = v), () => (o.frame = null)) : null,
        !onFence && o.type !== 'gap' ? el('p', { class: 'note' }, t('p.note.frame')) : null,
        !onFence && (o.type === 'window' || o.type === 'slide') ? el('div', { class: 'grid2' },
          this.num(t('p.panes'), o.panes || (o.type === 'slide' ? 2 : o.w > 1.3 ? 2 : 1), (v) => (o.panes = Math.max(1, Math.min(8, Math.round(v)))), { step: 1, digits: 0, min: 1, max: 8, unit: '' }),
          o.type === 'window' ? this.select(t('p.transom'), o.transom ? 'yes' : 'no', { no: t('p.transomNo'), yes: t('p.transomYes') }, (v) => (o.transom = v === 'yes')) : null) : null,
        !onFence && o.type === 'window' ? el('div', { class: 'grid2' },
          this.num(t('p.stack'), o.stack || 1, (v) => (o.stack = Math.max(1, Math.min(4, Math.round(v)))), { step: 1, digits: 0, min: 1, max: 4, unit: '' }),
          (o.stack || 1) > 1 ? this.num(t('p.stackGap'), o.stackGap ?? 0.3, (v) => (o.stackGap = Math.max(0.05, Math.min(1, v))), { step: 0.05, min: 0.05 }) : null) : null,
        !onFence && o.type === 'window' && (o.stack || 1) > 1 ? el('p', { class: 'note' }, t('p.note.stack')) : null,
        !onFence && o.type === 'window' ? this.select(t('p.innerSill'), o.innerSill || 'none', { none: t('isill.none'), '#6b4630': t('isill.wood'), '#a8794e': t('isill.oak'), '#f4f2ee': t('isill.white'), '#8d8f91': t('isill.stone') }, (v) => (o.innerSill = v === 'none' ? null : v)) : null,
        ...this.windowTopFields(o, w),
        ...secbox(this.openingGapFields(o, w)),
        o.type === 'door' && !onFence ? this.actions(
          this.btn(t('p.swing'), () => { o.swing ^= 1; this.done(); }),
          this.btn(t('p.hinge'), () => { o.hinge ^= 1; this.done(); })) : null,
        this.actions(dup, del));
    }

    if (sel.kind === 'zone') {
      const def = ZONE_TYPES[o.type] || ZONE_TYPES.room;
      const typeOpts = Object.fromEntries(Object.entries(ZONE_TYPES).map(([k, v]) => [k, v.name]));
      put(el('h2', {}, o.name || def.name),
        this.text(t('p.name'), o.name, (v) => (o.name = v)),
        this.select(t('p.kind'), o.type, typeOpts, (v) => (o.type = v)),
        this.color(t('p.color'), o.color || def.color, (v) => (o.color = v), () => (o.color = null)),
        o.type === 'deck' ? this.num(t('p.zoneH'), zoneTop(o), (v) => (o.h = Math.max(0.02, v)), { step: 0.05, min: 0.02 }) : null,
        o.type === 'deck' ? el('p', { class: 'note' }, t('p.note.deck')) : null,
        this.zoneDims(o),
        o.type === 'water' ? this.actions(this.btn(t('p.toPool'), () => {
          const b = polyBounds(o.points), e = 0.3;
          const it = makeItem('pool', +((b.x0 + b.x1) / 2).toFixed(3), +((b.y0 + b.y1) / 2).toFixed(3),
            { w: +Math.max(1, b.x1 - b.x0 - 2 * e).toFixed(2), d: +Math.max(1, b.y1 - b.y0 - 2 * e).toFixed(2) });
          this.store.remove(this.store.sel);
          this.store.p.items.push(it);
          this.store.sel = { kind: 'item', id: it.id };
          this.done(); this.store.emit('select');
        }, 'primary')) : null,
        el('div', { class: 'stat' }, el('span', {}, t('p.area')), el('b', { id: 'zoneArea' }, num(polyArea(o.points)) + ' m²')),
        el('div', { class: 'stat' }, el('span', {}, t('p.vertices')), el('b', {}, String(o.points.length))),
        el('p', { class: 'note' }, t('p.note.zone')),
        this.actions(dup, del));
    }
  }

  // width/length + distances from the house for rectangular zones (plot, terrace, driveway…)
  zoneDims(o) {
    const box = el('div', { class: 'dims' });
    if (!isRect(o.points)) {
      box.append(el('p', { class: 'note' }, t('p.notRect')),
        this.actions(this.btn(t('p.toRect'), () => { o.points = rectPts(polyBounds(o.points)); this.done(); this.render(); })));
      return box;
    }
    const b = polyBounds(o.points), hb = houseBounds(this.store.p);
    const fields = [];
    const apply = (src) => {
      if (b.x1 - b.x0 < 0.1) b.x1 = b.x0 + 0.1;
      if (b.y1 - b.y0 < 0.1) b.y1 = b.y0 + 0.1;
      o.points = rectPts(b);
      for (const f of fields) if (f.inp !== src && document.activeElement !== f.inp) f.inp.value = (Math.round(f.get() * 100) / 100).toString();
      const a = document.getElementById('zoneArea');
      if (a) a.textContent = num(polyArea(o.points)) + ' m²';
      this.live();
    };
    const f = (label, get, set) => {
      const inp = el('input', { type: 'number', step: 0.05, inputmode: 'decimal', value: (Math.round(get() * 100) / 100).toString() });
      inp.addEventListener('input', () => { const v = parseFloat(inp.value); if (isFinite(v)) { set(v); apply(inp); } });
      inp.addEventListener('change', () => this.done());
      fields.push({ inp, get });
      return el('label', { class: 'field' }, el('span', {}, label), el('div', { class: 'inp' }, inp, el('em', {}, 'm')));
    };
    box.append(el('h3', {}, t('p.dims')), el('div', { class: 'grid2' },
      f(t('p.dimW'), () => b.x1 - b.x0, (v) => (b.x1 = b.x0 + Math.max(0.1, v))),
      f(t('p.dimL'), () => b.y1 - b.y0, (v) => (b.y1 = b.y0 + Math.max(0.1, v)))));
    if (hb && !encloses(b, hb)) {
      this.afterMove = () => { const nb = polyBounds(o.points); Object.assign(b, nb); };
      box.append(this.gapFields(() => polyBounds(o.points), (dx, dy) => {
        o.points = o.points.map(([x, y]) => [+(x + dx).toFixed(3), +(y + dy).toFixed(3)]);
      }));
    } else if (hb) {
      box.append(el('h3', {}, t('p.dist')),
        el('p', { class: 'note' }, t('p.dist.encl')),
        el('div', { class: 'grid2' },
          f(t('p.d.left'), () => hb.x0 - b.x0, (v) => (b.x0 = Math.min(hb.x0 - v, b.x1 - 0.1))),
          f(t('p.d.right'), () => b.x1 - hb.x1, (v) => (b.x1 = Math.max(hb.x1 + v, b.x0 + 0.1))),
          f(t('p.d.top'), () => hb.y0 - b.y0, (v) => (b.y0 = Math.min(hb.y0 - v, b.y1 - 0.1))),
          f(t('p.d.bottom'), () => b.y1 - hb.y1, (v) => (b.y1 = Math.max(hb.y1 + v, b.y0 + 0.1)))));
    }
    return box;
  }

  // distance between the house and something standing next to it (pool, shed, terrace…)
  // getB() -> current bounds, move(dx, dy) moves the object
  gapFields(getB, move) {
    const hb = houseBounds(this.store.p);
    if (!hb) return null;
    const box = el('div', { class: 'dims' });
    const [k, g0] = gapSide(hb, getB());
    if (g0 < -0.05) { // a terrace touching the wall counts as 0 m, not as overlapping
      box.append(el('h3', {}, t('p.dist')), el('p', { class: 'note' }, t('p.dist.overlap')));
      return box;
    }
    const fields = [];
    const f = (label, get, set) => {
      const inp = el('input', { type: 'number', step: 0.05, inputmode: 'decimal', value: (Math.round(get() * 100) / 100).toString() });
      inp.addEventListener('input', () => {
        const v = parseFloat(inp.value);
        if (!isFinite(v)) return;
        set(v);
        for (const q of fields) if (q.inp !== inp) q.inp.value = (Math.round(q.get() * 100) / 100).toString();
        this.afterMove?.();
        this.live();
      });
      inp.addEventListener('change', () => this.done());
      fields.push({ inp, get });
      return el('label', { class: 'field' }, el('span', {}, label), el('div', { class: 'inp' }, inp, el('em', {}, 'm')));
    };
    const B = getB;
    const gap = {
      left: [() => hb.x0 - B().x1, (v) => move(hb.x0 - B().x1 - v, 0)],
      right: [() => B().x0 - hb.x1, (v) => move(v - (B().x0 - hb.x1), 0)],
      top: [() => hb.y0 - B().y1, (v) => move(0, hb.y0 - B().y1 - v)],
      bottom: [() => B().y0 - hb.y1, (v) => move(0, v - (B().y0 - hb.y1))],
    }[k];
    const along = k === 'left' || k === 'right'
      ? f(t('p.alongTop'), () => B().y0 - hb.y0, (v) => move(0, v - (B().y0 - hb.y0)))
      : f(t('p.alongLeft'), () => B().x0 - hb.x0, (v) => move(v - (B().x0 - hb.x0), 0));
    box.append(el('h3', {}, t('p.dist')),
      el('p', { class: 'note' }, t('p.dist.note', { side: t('p.side.' + k) })),
      el('div', { class: 'grid2' }, f(t('p.gap'), ...gap), along));
    return box;
  }

  itemHouseDist(o) {
    this.afterMove = () => {
      const kx = this.host.querySelector('[data-k="X"]'), ky = this.host.querySelector('[data-k="Y"]');
      if (kx) kx.value = fmt(o.x); if (ky) ky.value = fmt(o.y);
    };
    return this.gapFields(() => itemBounds(o), (dx, dy) => { o.x = +(o.x + dx).toFixed(3); o.y = +(o.y + dy).toFixed(3); });
  }

  setWallLength(w, L) {
    L = Math.max(0.05, L);
    const u = dir(w);
    this.editor.moveWallEnd(w, 2, w.x1 + u.x * L, w.y1 + u.y * L);
  }
  setWallAngle(w, deg) {
    const L = len(w), a = (deg * Math.PI) / 180, ox = w.x2, oy = w.y2;
    const joined = this.editor.joined(ox, oy, w);
    w.x2 = +(w.x1 + Math.cos(a) * L).toFixed(3); w.y2 = +(w.y1 + Math.sin(a) * L).toFixed(3);
    for (const j of joined) this.editor.setEnd(j.w, j.end, w.x2, w.y2);
  }

  houseSize() {
    const hb = houseBounds(this.store.p);
    if (!hb) return null;
    const W = hb.x1 - hb.x0, H = hb.y1 - hb.y0;
    return el('div', { class: 'dims' }, el('h3', {}, t('p.houseSize')),
      el('div', { class: 'grid2' },
        this.num(t('p.dimW'), W, (v) => v > 0.5 && this.editor.resizeHouse(v, H), { min: 0.5, lazy: true }),
        this.num(t('p.dimL'), H, (v) => v > 0.5 && this.editor.resizeHouse(W, v), { min: 0.5, lazy: true })),
      el('p', { class: 'note' }, t('p.houseNote')),
      this.actions(this.btn(t('p.fixAll'), () => {
        const changed = this.editor.fixWalls();
        this.done(); this.render();
        const n = this.host.querySelector('.fixmsg');
        if (n) n.textContent = changed ? t('p.fixDone') : t('p.fixNone');
      })),
      el('p', { class: 'note fixmsg' }));
  }

  // headroom on the stairs under the upper floor; one click cuts the knee wall and the floor behind it, and closes the sides under the roof
  stairCutCalc(o) {
    const p = this.store.p, G = stairGeom(o), r = (o.rot * Math.PI) / 180;
    const D = { x: -Math.sin(r), y: Math.cos(r) }, T = { x: o.x + (o.d / 2) * Math.sin(r), y: o.y - (o.d / 2) * Math.cos(r) };
    const slope = G.rise / G.sd, H0 = p.settings.wallHeight, c = o.headroom || 2.0, top = o.h || 2.5;
    const xReq = (top - H0 + c) / slope; // from the top nosing, horizontally
    let knee = null, Lk = Infinity;
    for (const w of p.walls) {
      if (!w.knee || !w.lvl) continue;
      const u = dir(w), cr = D.x * u.y - D.y * u.x;
      if (Math.abs(cr) < 0.3) continue;
      const dx = w.x1 - T.x, dy = w.y1 - T.y, tt = (dx * u.y - dy * u.x) / cr, ss = (dx * D.y - dy * D.x) / cr;
      if (tt > 0 && ss >= 0 && ss <= len(w) && tt < Lk) { Lk = tt; knee = { w, ss, cr }; }
    }
    // clearance under the roof slope behind the knee wall, along the cut
    let minRoof = Infinity;
    const g = p.roof.on ? roofGeom(p) : null;
    if (g && knee) for (let x = Lk; x <= xReq; x += 0.05) {
      const px = T.x + D.x * x, py = T.y + D.y * x, sdist = g.a - Math.abs((g.along === 'x' ? py : px) - g.c);
      const roofY = upperFloorY(p) + p.roof.h0 + sdist * g.tan, stepY = top - x * slope;
      minRoof = Math.min(minRoof, roofY - stepY);
    }
    return { G, D, T, slope, H0, c, top, xReq, knee, Lk, minRoof };
  }
  stairCutFields(o) {
    const C = this.stairCutCalc(o), fmt = (v) => num(v, 2);
    const out = [el('h3', {}, t('cut.title')),
      this.num(t('cut.headroom'), o.headroom || 2.0, (v) => (o.headroom = Math.max(1.8, Math.min(2.5, v))), { step: 0.05, min: 1.8, max: 2.5 }),
      el('p', { class: 'note' }, t('cut.need', { x: fmt(C.xReq) }))];
    if (!C.knee) return [...out, el('p', { class: 'note' }, t('cut.noKnee'))];
    const kt = C.knee.w.t, beyond = C.xReq - (C.Lk + kt / 2);
    if (beyond <= 0.02) return [...out, el('p', { class: 'note' }, t('cut.ok', { k: fmt(C.Lk) }))];
    out.push(el('p', { class: 'note' }, t('cut.result', { k: fmt(C.Lk - kt / 2), b: fmt(beyond) })));
    if (C.minRoof < Infinity) out.push(el('p', { class: 'note' }, t(C.minRoof >= C.c ? 'cut.roofOk' : 'cut.roofLow', { m: fmt(C.minRoof) })));
    out.push(this.actions(this.btn(t('cut.do'), () => { this.stairCut(o, C); this.done(); this.render(); }, 'primary')));
    out.push(el('p', { class: 'note' }, t('cut.insul')));
    return out;
  }
  // level railing upstairs along the floor opening over the stairs (from the top step to the end of the opening)
  stairRailFields(o) {
    const side = this.railSide || 'both';
    return [el('h3', {}, t('srail.title')),
      this.select(t('srail.side'), side, { left: t('rail.left'), right: t('rail.right'), both: t('rail.both') }, (v) => { this.railSide = v; }),
      this.actions(this.btn(t('srail.do'), () => { this.stairRail(o, this.railSide || 'both'); this.done(); this.render(); }, 'primary')),
      el('p', { class: 'note' }, t('srail.note'))];
  }
  stairRail(o, side) {
    const p = this.store.p, r = (o.rot * Math.PI) / 180;
    const D = { x: -Math.sin(r), y: Math.cos(r) }, T = { x: o.x + (o.d / 2) * Math.sin(r), y: o.y - (o.d / 2) * Math.cos(r) }, n = { x: -D.y, y: D.x };
    const old = new Set(p.walls.filter((w) => w.railFor === o.id).map((w) => w.id));
    p.walls = p.walls.filter((w) => !old.has(w.id));
    // the opening runs from the top step to the hole length (and on through a cut behind the knee wall, if there is one)
    let len2 = Math.min(o.d, o.hole || o.d);
    for (const z of p.zones) if (z.cutFor === o.id) for (const [x, y] of z.points) len2 = Math.max(len2, (x - T.x) * D.x + (y - T.y) * D.y);
    const r3 = (v) => +v.toFixed(3), off = o.w / 2 + 0.03;
    // stairs go up to -D… walking up you face -D, so "left" is +n
    for (const sgn of side === 'both' ? [1, -1] : side === 'left' ? [1] : [-1]) {
      const a = [T.x + n.x * off * sgn, T.y + n.y * off * sgn], b = [a[0] + D.x * len2, a[1] + D.y * len2];
      const w = makeWall(r3(a[0]), r3(a[1]), r3(b[0]), r3(b[1]), 'railing', 0.045);
      w.lvl = 1; w.railFor = o.id; p.walls.push(w);
    }
  }
  stairCut(o, C) {
    const p = this.store.p, { D, T, xReq, knee, Lk } = C, kw = knee.w, kt = kw.t;
    // remove a previous cut for these stairs
    const old = new Set(p.walls.filter((w) => w.cutFor === o.id).map((w) => w.id));
    p.walls = p.walls.filter((w) => !old.has(w.id));
    p.openings = p.openings.filter((op) => !old.has(op.wallId) && op.cutFor !== o.id);
    p.zones = p.zones.filter((z) => z.cutFor !== o.id);
    const W = o.w, n = { x: -D.y, y: D.x }, r3 = (v) => +v.toFixed(3);
    const at = (x, side) => [r3(T.x + D.x * x + n.x * side), r3(T.y + D.y * x + n.y * side)];
    // the floor stays open from the top of the stairs to the knee wall; below the knee wall and behind it a new opening
    o.hole = r3(Math.min(o.d, Lk - kt / 2));
    const x0 = Lk - kt / 2, x1 = xReq + 0.05;
    const z = makeZone('void', [at(x0, -W / 2), at(x0, W / 2), at(x1, W / 2), at(x1, -W / 2)], '');
    z.lvl = 1; z.cutFor = o.id; p.zones.push(z);
    // passage through the knee wall, full height
    p.openings.push({ ...makeOpening(kw.id, 'gap', r3(knee.ss), { w: r3(W + 0.02), h: Math.max(2.5, kw.h || 0), sill: 0 }), cutFor: o.id });
    // side and end walls behind the knee wall: they are cut by the roof slope, so they take its angle
    const xs = Lk + kt / 2, wt = 0.1;
    for (const [a, b] of [[at(xs, -W / 2 - wt / 2), at(x1, -W / 2 - wt / 2)], [at(xs, W / 2 + wt / 2), at(x1, W / 2 + wt / 2)], [at(x1 + wt / 2, -W / 2 - wt), at(x1 + wt / 2, W / 2 + wt)]]) {
      const w = makeWall(a[0], a[1], b[0], b[1], 'wall', wt);
      w.lvl = 1; w.cutFor = o.id; p.walls.push(w);
    }
  }

  // shaped window top: sloped (e.g. along the roof), pointed or arched
  windowTopFields(o, w) {
    if (o.type !== 'window' || (w.kind && w.kind !== 'wall')) return [];
    const r = this.store.p.roof, sh = o.topShape || 'rect', u = dir(w);
    const [s1, s2] = Math.abs(u.x) > 0.9 ? (u.x > 0 ? ['left', 'right'] : ['right', 'left'])
      : Math.abs(u.y) > 0.9 ? (u.y > 0 ? ['top', 'bottom'] : ['bottom', 'top']) : ['side1', 'side2'];
    const out = [this.select(t('p.topShape'), sh, { rect: t('top.rect'), slope: t('top.slope'), gable: t('top.gable'), arch: t('top.arch') }, (v) => {
      o.topShape = v;
      if (o.topAngle == null) o.topAngle = r.on ? r.pitch : 35;
    })];
    if (sh === 'slope' || sh === 'gable') out.push(el('div', { class: 'grid2' },
      this.num(t('p.topAngle'), o.topAngle ?? 35, (v) => (o.topAngle = Math.max(1, Math.min(75, v))), { step: 1, unit: '°', digits: 1, min: 1, max: 75 }),
      sh === 'slope' ? this.select(t('p.topHigh'), o.topHigh || 'auto', { auto: t('p.hside.auto'), start: t('p.hside.' + s1), end: t('p.hside.' + s2) }, (v) => (o.topHigh = v)) : null));
    if (sh === 'slope') out.push(this.actions(this.btn(t('p.topFlip'), () => {
      const L = len(w), cur = o.topHigh === 'start' || o.topHigh === 'end' ? o.topHigh : o.offset < L / 2 ? 'end' : 'start';
      o.topHigh = cur === 'start' ? 'end' : 'start'; this.done(); this.render();
    })));
    if (sh === 'arch') out.push(this.num(t('p.topRise'), o.topRise ?? o.w / 2, (v) => (o.topRise = Math.max(0.05, v)), { step: 0.05, min: 0.05 }));
    if ((sh === 'slope' || sh === 'gable') && r.on) out.push(this.actions(this.btn(t('p.topRoof', { a: r.pitch }), () => { o.topAngle = r.pitch; this.done(); this.render(); })));
    if (sh !== 'rect') out.push(el('p', { class: 'note' }, t('p.note.top')));
    return out;
  }

  // where an opening sits between the walls around it: from its edges or its centre, centring, aligning with the other floor
  openingGapFields(o, w) {
    if (w.kind && w.kind !== 'wall') return [];
    const g = this.editor.openingGaps(w, o.offset, o.w), u = dir(w), mode = this.gapMode || 'edge';
    const [s1, s2] = Math.abs(u.x) > 0.9 ? (u.x > 0 ? ['left', 'right'] : ['right', 'left'])
      : Math.abs(u.y) > 0.9 ? (u.y > 0 ? ['top', 'bottom'] : ['bottom', 'top']) : ['side1', 'side2'];
    const clamp = (v) => +Math.max(o.w / 2, Math.min(g.L - o.w / 2, v)).toFixed(3);
    const half = mode === 'edge' ? o.w / 2 : 0;
    const f1 = this.num(t('p.ogap.' + s1), mode === 'edge' ? g.st - g.a : g.offset - g.a, (v) => (o.offset = clamp(g.a + v + half)), { lazy: true });
    const f2 = this.num(t('p.ogap.' + s2), mode === 'edge' ? g.b - g.en : g.b - g.offset, (v) => (o.offset = clamp(g.b - v - half)), { lazy: true });
    const fields = s1 === 'right' || s1 === 'bottom' ? [f2, f1] : [f1, f2];
    // an opening on the other floor in the same wall line (window above window)
    const p = this.store.p, lvl = w.lvl || 0, n = { x: -u.y, y: u.x };
    let other = null;
    for (const o2 of p.openings) {
      const w2 = p.walls.find((x) => x.id === o2.wallId);
      if (!w2 || (w2.lvl || 0) === lvl) continue;
      const u2 = dir(w2);
      if (Math.abs(u.x * u2.y - u.y * u2.x) > 0.02 || Math.abs((w2.x1 - w.x1) * n.x + (w2.y1 - w.y1) * n.y) > 0.25) continue;
      const cx = w2.x1 + u2.x * o2.offset, cy = w2.y1 + u2.y * o2.offset, tt = (cx - w.x1) * u.x + (cy - w.y1) * u.y;
      if (tt < 0 || tt > g.L) continue;
      if (!other || Math.abs(tt - o.offset) < Math.abs(other - o.offset)) other = tt;
    }
    return [
      el('h3', {}, t('p.gapsTitle')),
      this.select(t('p.gapFrom'), mode, { edge: t('p.gapEdge'), center: t('p.gapCenter') }, (v) => { this.gapMode = v; }),
      el('div', { class: 'grid2' }, ...fields),
      this.actions(
        this.btn(t('p.centreOpen'), () => { o.offset = clamp((g.a + g.b) / 2); this.done(); this.render(); }),
        other != null ? this.btn(t(lvl ? 'p.alignBelow' : 'p.alignAbove'), () => { o.offset = clamp(other); this.done(); this.render(); }) : null),
      el('p', { class: 'note' }, t('p.note.openGap'))];
  }

  // distances from an item to the walls around it: from its edge or from its centre, plus centring
  itemGapFields(o) {
    const gaps = this.editor.itemGaps(o);
    if (!gaps.length) return [];
    const mode = this.gapMode || 'edge', by = Object.fromEntries(gaps.map((g) => [g.side, g]));
    const move = (dx, dy) => { o.x = +(o.x + dx).toFixed(3); o.y = +(o.y + dy).toFixed(3); };
    const centre = [];
    if (by.left && by.right) centre.push(this.btn(t('p.centreX'), () => { move((by.right.center - by.left.center) / 2, 0); this.done(); this.render(); }));
    if (by.top && by.bottom) centre.push(this.btn(t('p.centreY'), () => { move(0, (by.bottom.center - by.top.center) / 2); this.done(); this.render(); }));
    return [
      el('h3', {}, t('p.gapsTitle')),
      this.select(t('p.gapFrom'), mode, { edge: t('p.gapEdge'), center: t('p.gapCenter') }, (v) => { this.gapMode = v; }),
      el('div', { class: 'grid2' }, ...['left', 'right', 'top', 'bottom'].filter((k) => by[k]).map((k) => {
        const g = by[k], cur = g[mode];
        return this.num(t('p.gap.' + k), cur, (v) => { const sh = cur - v; move(g.dx * sh, g.dy * sh); }, { lazy: true });
      })),
      centre.length ? this.actions(...centre) : null,
      el('p', { class: 'note' }, t('p.note.itemGap'))];
  }

  // type the clear distance to the next wall on either side; the wall moves, joined walls follow
  wallGapFields(w) {
    const gaps = this.editor.wallGaps(w);
    if (!gaps.length) return [];
    const u = dir(w);
    const side = (g) => {
      const nx = g.n.x * g.sgn, ny = g.n.y * g.sgn;
      if (Math.abs(u.y) > 0.9) return nx < 0 ? 'left' : 'right';
      if (Math.abs(u.x) > 0.9) return ny < 0 ? 'top' : 'bottom';
      return g.sgn < 0 ? 'side1' : 'side2';
    };
    const rank = { left: 0, top: 0, side1: 0, right: 1, bottom: 1, side2: 1 };
    gaps.sort((a, b) => rank[side(a)] - rank[side(b)]);
    return [el('div', { class: 'grid2' }, ...gaps.map((g) => this.num(t('p.gap.' + side(g)), g.clear, (v) => {
      const d = Math.max(0, v) - g.clear;
      this.editor.moveWallBy(w, -g.n.x * g.sgn * d, -g.n.y * g.sgn * d);
    }, { min: 0, lazy: true }))), el('p', { class: 'note' }, t('p.note.gap'))];
  }

  // upper floor + gable roof settings
  roofSection() {
    const p = this.store.p, r = p.roof;
    const chk = el('input', { type: 'checkbox', checked: r.on });
    chk.addEventListener('change', () => { r.on = chk.checked; if (r.on && !p.walls.some((w) => w.knee)) this.makeKneeWalls(); this.done(); this.render(); });
    const out = [el('h3', {}, t('attic.title')), el('label', { class: 'tog wide' }, chk, el('span', {}, t('attic.on')))];
    if (!r.on) return [...out, el('p', { class: 'note' }, t('attic.noteOff'))];
    const L = { min: 0, step: 0.05, lazy: true };
    out.push(
      this.num(t('attic.pitch'), r.pitch, (v) => (r.pitch = Math.max(5, Math.min(70, v))), { unit: '°', step: 1, digits: 1, min: 5, max: 70, lazy: true }),
      this.num(t('attic.knee'), r.knee, (v) => (r.knee = Math.max(0, v)), L),
      this.num(t('attic.h0'), r.h0, (v) => (r.h0 = v), { step: 0.05, lazy: true }),
      this.num(t('attic.flat'), r.flat, (v) => (r.flat = Math.max(1, v)), L),
      this.num(t('attic.slab'), r.slab, (v) => (r.slab = Math.max(0.05, v)), { ...L, min: 0.05 }),
      this.num(t('attic.overhang'), r.overhang, (v) => (r.overhang = Math.max(0, v)), L),
      this.select(t('attic.axis'), r.axis, { auto: t('attic.axAuto'), x: t('attic.axX'), y: t('attic.axY') }, (v) => (r.axis = v)),
      this.color(t('attic.color'), r.color, (v) => (r.color = v), () => (r.color = '#4b4f54')),
      this.actions(this.btn(t('attic.makeKnee'), () => {
        const n = this.makeKneeWalls();
        this.done(); this.render();
        const m = this.host.querySelector('.kneemsg');
        if (m) m.textContent = n ? t('attic.kneeDone') : t('attic.kneeNone');
      }, 'primary')),
      el('p', { class: 'note kneemsg' }),
      el('p', { class: 'note' }, t('attic.note')));
    return out;
  }
  // knee walls on the upper floor along both eaves, where the slope is at knee-wall height
  makeKneeWalls() {
    const p = this.store.p, r = p.roof, g = roofGeom(p);
    if (!g) return 0;
    const s = (r.knee - r.h0) / g.tan, kt = 0.15;
    if (s <= 0 || s >= g.a) return 0;
    const hb = g.hb, gt = Math.max(0.1, ...p.walls.filter((w) => !w.lvl && (!w.kind || w.kind === 'wall')).map((w) => w.t));
    // drop old knee walls first
    const old = new Set(p.walls.filter((w) => w.lvl && (w.knee || w.gable)).map((w) => w.id));
    p.walls = p.walls.filter((w) => !old.has(w.id));
    p.openings = p.openings.filter((o) => !old.has(o.wallId));
    for (const sgn of [-1, 1]) {
      const v = +(g.c + sgn * (g.a - s - kt / 2)).toFixed(3);
      const [x1, y1, x2, y2] = g.along === 'x' ? [hb.x0 + gt, v, hb.x1 - gt, v] : [v, hb.y0 + gt, v, hb.y1 - gt];
      const w = makeWall(+x1.toFixed(3), +y1.toFixed(3), +x2.toFixed(3), +y2.toFixed(3), 'wall', kt);
      w.lvl = 1; w.knee = true; w.h = r.knee;
      p.walls.push(w);
    }
    addGables(p);
    return 2;
  }

  renderProject() {
    const s = this.store, p = s.p, h = this.host;
    const rooms = p.zones.filter((z) => z.type === 'room' || z.type === 'tile');
    const plot = p.zones.filter((z) => z.type === 'plot');
    const put = (...n) => h.append(...n.filter(Boolean));
    const area = (zs) => num(zs.reduce((a, z) => a + polyArea(z.points), 0)) + ' m²';
    put(el('h2', {}, t('p.project')),
      this.text(t('p.pname'), p.name, (v) => { p.name = v; document.getElementById('pname').value = v; }),
      this.num(t('p.defWallH'), p.settings.wallHeight, (v) => (p.settings.wallHeight = Math.max(1, v)), { min: 1 }),
      this.frameColor(t('p.frameDef'), p.settings.frameColor || '#ffffff', (v) => (p.settings.frameColor = v), () => (p.settings.frameColor = null)),
      this.houseSize(),
      ...secbox(this.roofSection()),
      el('div', { class: 'stat' }, el('span', {}, t('p.roomsArea')), el('b', {}, area(rooms))),
      plot.length ? el('div', { class: 'stat' }, el('span', {}, t('p.plot')), el('b', {}, area(plot))) : null,
      el('div', { class: 'stat' }, el('span', {}, t('p.counts')), el('b', {}, `${p.walls.length} / ${p.openings.length} / ${p.items.length}`)),
      el('h3', {}, t('p.keys')),
      el('dl', { class: 'keys' },
        ...[['V', t('k.select')], ['W', t('k.wall')], ['D / O', t('k.doorwin')], ['F', t('k.fence')], [t('k.numKey'), t('k.num')],
          ['Shift', t('k.angle')], ['R', t('k.rot')], [t('k.arrowsKey'), t('k.arrows')], ['Ctrl+D', t('k.dup')], ['Delete', t('k.del')],
          ['Ctrl+Z / Ctrl+Y', t('k.undo')], [t('k.spaceKey'), t('k.space')], ['Esc', t('k.esc')]]
          .flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
      el('p', { class: 'note' }, t('p.note.project')));
  }
}
