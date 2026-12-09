// Left library panel + right properties panel.
import { CATALOG, CATALOG_BY, ZONE_TYPES, WALL_KINDS, OPENING_TYPES, POOL_SHAPES, ROOF_TYPES } from './catalog.js';
import { len, dir, polyArea, newId, houseBounds, polyBounds, isRect, rectPts, itemBounds, gapSide, encloses, makeItem } from './model.js';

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
const TOOLS = [
  ['select', 'Zaznacz', 'V'], ['wall', 'Ściana', 'W'], ['door', 'Drzwi', 'D'], ['window', 'Okno', 'O'],
  ['slide', 'Drzwi tarasowe', ''], ['fence', 'Ogrodzenie', 'F'], ['hedge', 'Żywopłot', ''],
];

export function buildLibrary(host, editor) {
  host.innerHTML = '';
  const toolBox = el('div', { class: 'tools' });
  for (const [t, name, key] of TOOLS) {
    toolBox.append(el('button', { class: 'tool', 'data-tool': t, title: key ? `${name} (${key})` : name, onclick: () => editor.setTool(t) },
      name, key ? el('kbd', {}, key) : null));
  }
  host.append(el('h3', {}, 'Narzędzia'), toolBox);

  const zones = el('div', { class: 'chips' });
  for (const [t, d] of Object.entries(ZONE_TYPES)) {
    zones.append(el('button', { class: 'chip', 'data-tool': 'zone', 'data-arg': t, onclick: () => editor.setTool('zone', t) },
      el('i', { style: `background:${d.color}` }), d.name));
  }
  host.append(el('h3', {}, 'Strefy i podłogi'), el('p', { class: 'note' }, 'Rysujesz wielokąt: pokój, trawnik, taras, podjazd…'), zones);

  for (const [cat, title] of [['in', 'Meble i wyposażenie'], ['out', 'Ogród i podwórko']]) {
    const grid = el('div', { class: 'lib' });
    for (const d of CATALOG.filter((c) => c.cat === cat)) {
      grid.append(el('button', { class: 'libitem', 'data-tool': 'item', 'data-arg': d.type, onclick: () => editor.setTool('item', d.type) },
        el('i', { class: d.round ? 'round' : '', style: `background:${d.color}` }), d.name));
    }
    if (cat === 'out') {
      grid.append(el('button', { class: 'libitem', 'data-tool': 'zone', 'data-arg': 'deck', onclick: () => editor.setTool('zone', 'deck') },
        el('i', { style: `background:${ZONE_TYPES.deck.color}` }), 'Taras (rysuj narożniki)'));
    }
    host.append(el('h3', {}, title), grid);
  }
}
export function markTool(host, tool, arg) {
  for (const b of host.querySelectorAll('[data-tool]')) {
    const on = b.dataset.tool === tool && (b.dataset.arg ?? null) === (arg ?? null);
    b.setAttribute('aria-pressed', on);
  }
}

// ---------- properties ----------
export class Props {
  constructor(host, store, editor) {
    this.host = host; this.store = store; this.editor = editor;
  }
  live() { this.store.change('panel'); }
  done() { this.store.commit('panel'); }

  num(label, value, set, { step = 0.01, min = null, max = null, unit = 'm', digits = 2 } = {}) {
    const inp = el('input', { type: 'number', step, inputmode: 'decimal', value: fmt(value, digits), min, max, 'data-k': label });
    inp.addEventListener('input', () => { const v = parseFloat(inp.value); if (isFinite(v)) { set(v); this.live(); } });
    inp.addEventListener('change', () => this.done());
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
      el('div', { class: 'row' }, inp, reset ? el('button', { class: 'btn sm', type: 'button', onclick: () => { reset(); this.done(); this.render(); } }, 'Domyślny') : null));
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
    const s = this.store, sel = s.sel, o = s.get(sel), h = this.host;
    h.innerHTML = '';
    const put = (...n) => h.append(...n.filter(Boolean));
    if (!o) return this.renderProject();
    const del = this.btn('Usuń', () => this.remove(), 'danger');
    const dup = this.btn('Duplikuj', () => this.duplicate());

    if (sel.kind === 'item') {
      const d = CATALOG_BY[o.type] || { name: o.type };
      const pool = o.type === 'pool', garage = o.type === 'garage';
      put(el('h2', {}, d.name),
        pool ? this.select('Kształt', o.shape || 'rect', POOL_SHAPES, (v) => { o.shape = v; if (v === 'rounded' && !(o.radius > 0)) o.radius = 0.5; }) : null,
        garage ? this.select('Dach', o.roof || 'gable', ROOF_TYPES, (v) => (o.roof = v)) : null,
        el('div', { class: 'grid2' },
          this.num(pool ? 'Szerokość wody' : 'Szerokość', o.w, (v) => (o.w = Math.max(0.02, v)), { min: 0.02 }),
          this.num(pool ? 'Długość wody' : 'Głębokość', o.d, (v) => (o.d = Math.max(0.01, v)), { min: 0.01 }),
          this.num(pool ? 'Głębokość' : garage ? 'Wysokość ścian' : 'Wysokość', o.h, (v) => (o.h = Math.max(0.01, v)), { min: 0.01 }),
          pool ? this.num('Obrzeże', (o.edge ?? 0.3) * 100, (v) => (o.edge = Math.max(0, v) / 100), { step: 5, unit: 'cm', digits: 0 })
            : garage ? this.num('Szerokość bramy', o.gateW ?? 2.5, (v) => (o.gateW = Math.max(0.6, v)), { step: 0.1, min: 0.6 })
            : this.num('Nad podłogą', o.elev || 0, (v) => (o.elev = Math.max(0, v)), { min: 0 }),
          garage && o.roof !== 'flat' ? this.num('Wysokość dachu', o.roofH ?? 1.2, (v) => (o.roofH = Math.max(0.1, v)), { step: 0.1, min: 0.1 }) : null,
          pool && o.shape === 'rounded' ? this.num('Promień narożnika', o.radius ?? 0.5, (v) => (o.radius = Math.max(0, v)), { step: 0.05, min: 0 }) : null,
          this.num('Obrót', o.rot, (v) => (o.rot = ((v % 360) + 360) % 360), { step: 15, unit: '°', digits: 0 })),
        this.actions(
          this.btn('↺ 90°', () => { o.rot = (o.rot + 270) % 360; this.done(); this.render(); }),
          this.btn('↻ 90°', () => { o.rot = (o.rot + 90) % 360; this.done(); this.render(); })),
        d.cat === 'out' ? this.itemHouseDist(o) : null,
        el('div', { class: 'grid2' }, this.num('X', o.x, (v) => (o.x = v)), this.num('Y', o.y, (v) => (o.y = v))),
        this.color(pool ? 'Kolor wody' : garage ? 'Kolor ścian' : 'Kolor', o.color, (v) => (o.color = v), () => (o.color = d.color)),
        garage ? this.color('Kolor dachu', o.roofColor, (v) => (o.roofColor = v), () => (o.roofColor = d.props.roofColor)) : null,
        this.actions(dup, del),
        garage ? el('p', { class: 'note' }, 'Brama jest po stronie zaznaczonej na planie grubą linią. Obróć garaż (R lub przyciski ↺ ↻), żeby brama była od strony podjazdu.')
        : pool ? el('p', { class: 'note' }, 'Wymiary to lustro wody, obrzeże jest dookoła. Wymiar zewnętrzny = wymiar wody + 2 × obrzeże.')
          : el('p', { class: 'note' }, 'Gruba krawędź na planie to tył mebla (np. oparcie). Pomarańczowe kółko obraca, R obraca o 90°.'));
    }

    if (sel.kind === 'wall') {
      const L = len(o);
      const kindOpts = Object.fromEntries(Object.entries(WALL_KINDS).map(([k, v]) => [k, v.name]));
      put(el('h2', {}, WALL_KINDS[o.kind || 'wall'].name),
        this.select('Rodzaj', o.kind || 'wall', kindOpts, (v) => { o.kind = v; o.t = WALL_KINDS[v].t; o.h = null; }),
        el('div', { class: 'grid2' },
          this.num('Długość', L, (v) => this.setWallLength(o, v), { min: 0.05 }),
          this.num('Grubość', o.t * 100, (v) => (o.t = Math.max(1, v) / 100), { step: 1, unit: 'cm', digits: 1 }),
          this.num('Wysokość', o.h ?? (WALL_KINDS[o.kind || 'wall'].h ?? s.p.settings.wallHeight), (v) => (o.h = Math.max(0.1, v)), { min: 0.1 }),
          this.num('Kąt', ((Math.atan2(o.y2 - o.y1, o.x2 - o.x1) * 180) / Math.PI + 360) % 360, (v) => this.setWallAngle(o, v), { step: 15, unit: '°', digits: 1 })),
        el('p', { class: 'note' }, 'Przeciągnij kwadraciki na końcach, żeby zmienić kształt. Połączone ściany przesuwają się razem.'),
        this.actions(this.btn('Odwróć kierunek', () => { [o.x1, o.y1, o.x2, o.y2] = [o.x2, o.y2, o.x1, o.y1]; for (const op of s.p.openings) if (op.wallId === o.id) { op.offset = L - op.offset; op.swing ^= 1; op.hinge ^= 1; } this.done(); this.render(); }), dup, del));
    }

    if (sel.kind === 'opening') {
      const w = s.p.walls.find((w) => w.id === o.wallId), L = len(w);
      const typeOpts = Object.fromEntries(Object.entries(OPENING_TYPES).map(([k, v]) => [k, v.name]));
      put(el('h2', {}, OPENING_TYPES[o.type].name),
        this.select('Typ', o.type, typeOpts, (v) => { const d = OPENING_TYPES[v]; Object.assign(o, { type: v, h: d.h, sill: d.sill }); }),
        el('div', { class: 'grid2' },
          this.num('Szerokość', o.w, (v) => { o.w = Math.max(0.2, Math.min(L, v)); o.offset = Math.max(o.w / 2, Math.min(L - o.w / 2, o.offset)); }, { min: 0.2 }),
          this.num('Wysokość', o.h, (v) => (o.h = Math.max(0.2, v)), { min: 0.2 }),
          o.type === 'window' ? this.num('Parapet', o.sill, (v) => (o.sill = Math.max(0, v)), { min: 0 }) : null,
          this.num('Od początku ściany', o.offset - o.w / 2, (v) => (o.offset = Math.max(o.w / 2, Math.min(L - o.w / 2, v + o.w / 2))), { min: 0 })),
        o.type === 'door' ? this.actions(
          this.btn('Otwieranie na drugą stronę', () => { o.swing ^= 1; this.done(); }),
          this.btn('Zawias z drugiej strony', () => { o.hinge ^= 1; this.done(); })) : null,
        this.actions(dup, del));
    }

    if (sel.kind === 'zone') {
      const def = ZONE_TYPES[o.type] || ZONE_TYPES.room;
      const typeOpts = Object.fromEntries(Object.entries(ZONE_TYPES).map(([k, v]) => [k, v.name]));
      put(el('h2', {}, o.name || def.name),
        this.text('Nazwa', o.name, (v) => (o.name = v)),
        this.select('Rodzaj', o.type, typeOpts, (v) => (o.type = v)),
        this.color('Kolor', o.color || def.color, (v) => (o.color = v), () => (o.color = null)),
        this.zoneDims(o),
        o.type === 'water' ? this.actions(this.btn('Zamień na basen (z zaokrągleniem i obrzeżem)', () => {
          const b = polyBounds(o.points), e = 0.3;
          const it = makeItem('pool', +((b.x0 + b.x1) / 2).toFixed(3), +((b.y0 + b.y1) / 2).toFixed(3),
            { w: +Math.max(1, b.x1 - b.x0 - 2 * e).toFixed(2), d: +Math.max(1, b.y1 - b.y0 - 2 * e).toFixed(2) });
          this.store.remove(this.store.sel);
          this.store.p.items.push(it);
          this.store.sel = { kind: 'item', id: it.id };
          this.done(); this.store.emit('select');
        }, 'primary')) : null,
        el('div', { class: 'stat' }, el('span', {}, 'Powierzchnia'), el('b', { id: 'zoneArea' }, polyArea(o.points).toFixed(2).replace('.', ',') + ' m²')),
        el('div', { class: 'stat' }, el('span', {}, 'Wierzchołki'), el('b', {}, String(o.points.length))),
        el('p', { class: 'note' }, 'Przeciągnij narożnik, żeby zmienić rozmiar (prostokąt zostaje prostokątem, Shift = dowolny kształt). Przeciągnij środek, żeby przesunąć całą strefę.'),
        this.actions(dup, del));
    }
  }

  // width/length + distances from the house for rectangular zones (plot, terrace, driveway…)
  zoneDims(o) {
    const box = el('div', { class: 'dims' });
    if (!isRect(o.points)) {
      box.append(el('p', { class: 'note' }, 'Ta strefa nie jest prostokątem, więc wymiarów nie da się wpisać. Możesz ją zamienić na prostokąt, który ją obejmuje.'),
        this.actions(this.btn('Zamień na prostokąt', () => { o.points = rectPts(polyBounds(o.points)); this.done(); this.render(); })));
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
      if (a) a.textContent = polyArea(o.points).toFixed(2).replace('.', ',') + ' m²';
      this.live();
    };
    const f = (label, get, set) => {
      const inp = el('input', { type: 'number', step: 0.05, inputmode: 'decimal', value: (Math.round(get() * 100) / 100).toString() });
      inp.addEventListener('input', () => { const v = parseFloat(inp.value); if (isFinite(v)) { set(v); apply(inp); } });
      inp.addEventListener('change', () => this.done());
      fields.push({ inp, get });
      return el('label', { class: 'field' }, el('span', {}, label), el('div', { class: 'inp' }, inp, el('em', {}, 'm')));
    };
    box.append(el('h3', {}, 'Wymiary'), el('div', { class: 'grid2' },
      f('Szerokość (←→)', () => b.x1 - b.x0, (v) => (b.x1 = b.x0 + Math.max(0.1, v))),
      f('Długość (↑↓)', () => b.y1 - b.y0, (v) => (b.y1 = b.y0 + Math.max(0.1, v)))));
    if (hb && !encloses(b, hb)) {
      this.afterMove = () => { const nb = polyBounds(o.points); Object.assign(b, nb); };
      box.append(this.gapFields(() => polyBounds(o.points), (dx, dy) => {
        o.points = o.points.map(([x, y]) => [+(x + dx).toFixed(3), +(y + dy).toFixed(3)]);
      }, ' strefy'));
    } else if (hb) {
      box.append(el('h3', {}, 'Odległość od domu'),
        el('p', { class: 'note' }, 'Strefa otacza dom. Liczone od zewnętrznej krawędzi ścian do granicy strefy.'),
        el('div', { class: 'grid2' },
          f('Z lewej', () => hb.x0 - b.x0, (v) => (b.x0 = Math.min(hb.x0 - v, b.x1 - 0.1))),
          f('Z prawej', () => b.x1 - hb.x1, (v) => (b.x1 = Math.max(hb.x1 + v, b.x0 + 0.1))),
          f('Od góry planu', () => hb.y0 - b.y0, (v) => (b.y0 = Math.min(hb.y0 - v, b.y1 - 0.1))),
          f('Od dołu planu', () => b.y1 - hb.y1, (v) => (b.y1 = Math.max(hb.y1 + v, b.y0 + 0.1)))));
    }
    return box;
  }

  // distance between the house and something standing next to it (pool, shed, terrace…)
  // getB() -> current bounds, move(dx, dy) moves the object
  gapFields(getB, move, extraNote = '') {
    const hb = houseBounds(this.store.p);
    if (!hb) return null;
    const box = el('div', { class: 'dims' });
    const [k, g0] = gapSide(hb, getB());
    if (g0 < 0) {
      box.append(el('h3', {}, 'Odległość od domu'), el('p', { class: 'note' }, 'Nachodzi na dom, więc odległość od domu nie jest liczona.'));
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
    const names = { left: 'na lewo od domu', right: 'na prawo od domu', top: 'nad domem (góra planu)', bottom: 'pod domem (dół planu)' };
    const gap = {
      left: [() => hb.x0 - B().x1, (v) => move(hb.x0 - B().x1 - v, 0)],
      right: [() => B().x0 - hb.x1, (v) => move(v - (B().x0 - hb.x1), 0)],
      top: [() => hb.y0 - B().y1, (v) => move(0, hb.y0 - B().y1 - v)],
      bottom: [() => B().y0 - hb.y1, (v) => move(0, v - (B().y0 - hb.y1))],
    }[k];
    const along = k === 'left' || k === 'right'
      ? f('Od górnej krawędzi domu', () => B().y0 - hb.y0, (v) => move(0, v - (B().y0 - hb.y0)))
      : f('Od lewej krawędzi domu', () => B().x0 - hb.x0, (v) => move(v - (B().x0 - hb.x0), 0));
    box.append(el('h3', {}, 'Odległość od domu'),
      el('p', { class: 'note' }, `Leży ${names[k]}. Liczone od zewnętrznej ściany domu do najbliższej krawędzi${extraNote}.`),
      el('div', { class: 'grid2' }, f('Odstęp od domu', ...gap), along));
    return box;
  }

  itemHouseDist(o) {
    this.afterMove = () => {
      const kx = this.host.querySelector('[data-k="X"]'), ky = this.host.querySelector('[data-k="Y"]');
      if (kx) kx.value = fmt(o.x); if (ky) ky.value = fmt(o.y);
    };
    return this.gapFields(() => itemBounds(o), (dx, dy) => { o.x = +(o.x + dx).toFixed(3); o.y = +(o.y + dy).toFixed(3); },
      o.type === 'pool' ? ' obrzeża' : ' obiektu');
  }

  setWallLength(w, L) {
    L = Math.max(0.05, L);
    const u = dir(w), ox = w.x2, oy = w.y2;
    const joined = this.editor.joined(ox, oy, w);
    w.x2 = +(w.x1 + u.x * L).toFixed(3); w.y2 = +(w.y1 + u.y * L).toFixed(3);
    for (const j of joined) this.editor.setEnd(j.w, j.end, w.x2, w.y2);
  }
  setWallAngle(w, deg) {
    const L = len(w), a = (deg * Math.PI) / 180, ox = w.x2, oy = w.y2;
    const joined = this.editor.joined(ox, oy, w);
    w.x2 = +(w.x1 + Math.cos(a) * L).toFixed(3); w.y2 = +(w.y1 + Math.sin(a) * L).toFixed(3);
    for (const j of joined) this.editor.setEnd(j.w, j.end, w.x2, w.y2);
  }

  renderProject() {
    const s = this.store, p = s.p, h = this.host;
    const rooms = p.zones.filter((z) => z.type === 'room' || z.type === 'tile');
    const plot = p.zones.filter((z) => z.type === 'plot');
    const put = (...n) => h.append(...n.filter(Boolean));
    const area = (zs) => zs.reduce((a, z) => a + polyArea(z.points), 0).toFixed(2).replace('.', ',') + ' m²';
    put(el('h2', {}, 'Projekt'),
      this.text('Nazwa projektu', p.name, (v) => { p.name = v; document.getElementById('pname').value = v; }),
      this.num('Domyślna wysokość ścian', p.settings.wallHeight, (v) => (p.settings.wallHeight = Math.max(1, v)), { min: 1 }),
      el('div', { class: 'stat' }, el('span', {}, 'Powierzchnia pomieszczeń'), el('b', {}, area(rooms))),
      plot.length ? el('div', { class: 'stat' }, el('span', {}, 'Działka'), el('b', {}, area(plot))) : null,
      el('div', { class: 'stat' }, el('span', {}, 'Ściany / otwory / obiekty'), el('b', {}, `${p.walls.length} / ${p.openings.length} / ${p.items.length}`)),
      el('h3', {}, 'Skróty klawiszowe'),
      el('dl', { class: 'keys' },
        ...[['V', 'zaznaczanie'], ['W', 'rysuj ściany'], ['D / O', 'drzwi / okno'], ['F', 'ogrodzenie'], ['liczba + Enter', 'długość ściany'],
          ['Shift', 'dowolny kąt'], ['R', 'obróć o 90°'], ['Strzałki', 'przesuń o 5 cm'], ['Ctrl+D', 'duplikuj'], ['Delete', 'usuń'],
          ['Ctrl+Z / Ctrl+Y', 'cofnij / ponów'], ['Spacja + mysz', 'przesuwanie widoku'], ['Esc', 'zakończ / odznacz']]
          .flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
      el('p', { class: 'note' }, 'Projekt zapisuje się automatycznie w tej przeglądarce. Przycisk Zapisz pobiera plik .json, który możesz potem otworzyć gdzie indziej.'));
  }
}
