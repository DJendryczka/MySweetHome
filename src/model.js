// Project data model, geometry helpers, undo/redo store and the starter project.
// Units: metres. Plan coordinates: x to the right, y downwards (y becomes z in 3D).
import { CATALOG_BY, WALL_KINDS, OPENING_TYPES, ZONE_TYPES } from './catalog.js';
import { t } from './i18n.js';

let seq = 0;
export const newId = (p) => p + Date.now().toString(36) + (seq++).toString(36);

// ---------- geometry ----------
export const len = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
export function dir(w) {
  const L = len(w) || 1;
  return { x: (w.x2 - w.x1) / L, y: (w.y2 - w.y1) / L };
}
export function projectOnWall(w, p) {
  const u = dir(w), L = len(w);
  const t = Math.max(0, Math.min(L, (p.x - w.x1) * u.x + (p.y - w.y1) * u.y));
  const q = { x: w.x1 + u.x * t, y: w.y1 + u.y * t };
  return { t, q, dist: Math.hypot(p.x - q.x, p.y - q.y) };
}
export function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a / 2);
}
export function polyCentroid(pts) {
  let cx = 0, cy = 0, a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const n = pts.length || 1;
    return { x: pts.reduce((s, p) => s + p[0], 0) / n, y: pts.reduce((s, p) => s + p[1], 0) / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}
// bounding box of the house = all real walls (incl. thickness)
export function houseBounds(p) {
  const ws = p.walls.filter((w) => (!w.kind || w.kind === 'wall') && !w.lvl);
  if (!ws.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const w of ws) {
    const h = w.t / 2;
    x0 = Math.min(x0, w.x1 - h, w.x2 - h); x1 = Math.max(x1, w.x1 + h, w.x2 + h);
    y0 = Math.min(y0, w.y1 - h, w.y2 - h); y1 = Math.max(y1, w.y1 + h, w.y2 + h);
  }
  return { x0, y0, x1, y1 };
}
// which side of the house a box is on, and the clear gap ([side, gap]); gap < 0 means it overlaps
export function gapSide(hb, b) {
  const gaps = { left: hb.x0 - b.x1, right: b.x0 - hb.x1, top: hb.y0 - b.y1, bottom: b.y0 - hb.y1 };
  return Object.entries(gaps).sort((a, c) => c[1] - a[1])[0];
}
export const encloses = (b, hb) => b.x0 <= hb.x0 && b.y0 <= hb.y0 && b.x1 >= hb.x1 && b.y1 >= hb.y1;
export function polyBounds(pts) {
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
export function isRect(pts) {
  if (pts.length !== 4) return false;
  const b = polyBounds(pts), e = 0.005;
  return pts.every(([x, y]) => (Math.abs(x - b.x0) < e || Math.abs(x - b.x1) < e) && (Math.abs(y - b.y0) < e || Math.abs(y - b.y1) < e));
}
export const rectPts = (b) => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]);

// zones in drawing order: plot first, then bigger before smaller (a zone inside another ends up on top)
export function zoneOrder(zones) {
  return [...zones].sort((a, b) => (a.type === 'plot') !== (b.type === 'plot')
    ? (a.type === 'plot' ? -1 : 1)
    : polyArea(b.points) - polyArea(a.points));
}

export function pointInPoly(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// item local <-> plan. rot in degrees, clockwise on the plan.
export function itemToLocal(it, p) {
  const a = (-it.rot * Math.PI) / 180, dx = p.x - it.x, dy = p.y - it.y;
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
}
// axis-aligned bounds of a (rotated) item, including a pool's edge
export function itemBounds(it) {
  const e = it.type === 'pool' ? (it.edge ?? 0.3) : 0;
  const pts = itemCorners({ ...it, w: it.w + 2 * e, d: it.d + 2 * e });
  const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
export function itemCorners(it) {
  const a = (it.rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const lx = (i * it.w) / 2, ly = (j * it.d) / 2;
    return { x: it.x + lx * c - ly * s, y: it.y + lx * s + ly * c };
  });
}
// top of a raised zone (terrace deck) above the ground; other zones lie flat
export const zoneTop = (z) => {
  const d = ZONE_TYPES[z.type];
  return d?.depth ? (z.h ?? d.y + d.depth) : (d?.y ?? 0);
};
export const wallHeight = (p, w) => w.h ?? WALL_KINDS[w.kind || 'wall'].h ?? p.settings.wallHeight;

// ---------- factories ----------
export function makeWall(x1, y1, x2, y2, kind = 'wall', t) {
  return { id: newId('w'), kind, x1, y1, x2, y2, t: t ?? WALL_KINDS[kind].t, h: null };
}
export function makeOpening(wallId, type, offset, extra = {}) {
  const d = OPENING_TYPES[type];
  return { id: newId('o'), wallId, type, offset, w: d.w, h: d.h, sill: d.sill, swing: 0, hinge: 0, ...extra };
}
export function makeItem(type, x, y, extra = {}) {
  const d = CATALOG_BY[type];
  const it = { id: newId('i'), type, x, y, rot: 0, w: d.w, d: d.d, h: d.h, elev: d.elev || 0, color: d.color };
  if (type === 'pool') Object.assign(it, { shape: d.shape, radius: d.radius, edge: d.edge });
  if (d.props) Object.assign(it, d.props);
  return Object.assign(it, extra);
}
export function makeZone(type, points, name = '') {
  return { id: newId('z'), type, points, name, color: null };
}

export function emptyProject() {
  return { app: 'MySweetHome', version: 1, name: t('s.newProject'), settings: { wallHeight: 2.5 }, walls: [], openings: [], items: [], zones: [] };
}

// ---------- upper floor + gable roof ----------
export const ROOF_DEFAULTS = { on: false, pitch: 35, h0: 0, flat: 2.5, slab: 0.27, overhang: 0.5, thick: 0.45, knee: 1.3, axis: 'auto', color: '#4b4f54' };
export const lvlOf = (o) => o.lvl || 0;
export const upperFloorY = (p) => p.settings.wallHeight + p.roof.slab;
// geometry of the gable roof over the ground-floor walls
export function roofGeom(p) {
  const hb = houseBounds(p);
  if (!hb) return null;
  const r = p.roof, wx = hb.x1 - hb.x0, wy = hb.y1 - hb.y0;
  const along = r.axis === 'x' || r.axis === 'y' ? r.axis : wx >= wy ? 'x' : 'y';
  const a = (along === 'x' ? wy : wx) / 2, tan = Math.tan((Math.max(5, Math.min(70, r.pitch)) * Math.PI) / 180);
  return { hb, along, a, tan, F: upperFloorY(p), c: along === 'x' ? (hb.y0 + hb.y1) / 2 : (hb.x0 + hb.x1) / 2 };
}
// clear height under the roof above the upper floor, at plan point (x,y)
export function atticCeil(p, g, x, y) {
  const s = g.a - Math.abs((g.along === 'x' ? y : x) - g.c);
  return Math.min(p.roof.flat, p.roof.h0 + s * g.tan);
}

// gable walls upstairs at both ends of the ridge, built from the ground-floor outline, so windows can go in them
export function addGables(p) {
  const g = roofGeom(p);
  if (!g) return false;
  const old = new Set(p.walls.filter((w) => w.gable).map((w) => w.id));
  p.walls = p.walls.filter((w) => !old.has(w.id));
  p.openings = p.openings.filter((o) => !old.has(o.wallId));
  const hb = g.hb, gt = Math.max(0.1, ...p.walls.filter((w) => !w.lvl && (!w.kind || w.kind === 'wall')).map((w) => w.t)), h = gt / 2;
  const r3 = (v) => +v.toFixed(3);
  const lines = g.along === 'x'
    ? [[hb.x0 + h, hb.y0 + h, hb.x0 + h, hb.y1 - h], [hb.x1 - h, hb.y0 + h, hb.x1 - h, hb.y1 - h]]
    : [[hb.x0 + h, hb.y0 + h, hb.x1 - h, hb.y0 + h], [hb.x0 + h, hb.y1 - h, hb.x1 - h, hb.y1 - h]];
  for (const [x1, y1, x2, y2] of lines) {
    const w = makeWall(r3(x1), r3(y1), r3(x2), r3(y2), 'wall', gt);
    w.lvl = 1; w.gable = true;
    p.walls.push(w);
  }
  return true;
}

export function normalize(p) {
  const e = emptyProject();
  const out = { ...e, ...p, settings: { ...e.settings, ...(p.settings || {}) } };
  for (const k of ['walls', 'openings', 'items', 'zones']) out[k] = Array.isArray(p[k]) ? p[k] : [];
  out.roof = { ...ROOF_DEFAULTS, ...(p.roof || {}) };
  // projects made before gable walls existed
  if (out.roof.on && out.walls.some((w) => w.knee) && !out.walls.some((w) => w.gable)) addGables(out);
  if (!out.uid) out.uid = newId('p'); // stable key for things kept outside the project (underlay)
  const wallIds = new Set(out.walls.map((w) => w.id));
  out.openings = out.openings.filter((o) => wallIds.has(o.wallId));
  return out;
}

// ---------- store with undo/redo + autosave ----------
const LS_KEY = 'mysweethome-project';
export class Store {
  constructor(project) {
    this.p = normalize(project);
    this.sel = null;
    this.level = 0; // floor being edited in 2D (0 = ground, 1 = upper)
    this.undoStack = [];
    this.redoStack = [];
    this.last = JSON.stringify(this.p);
    this.listeners = new Set();
    this.persist(); // keeps a newly assigned uid
  }
  on(fn) { this.listeners.add(fn); }
  emit(kind, source) { for (const fn of this.listeners) fn(kind, source); }
  // live change (no history entry)
  change(source) { this.emit('change', source); }
  commit(source) {
    const s = JSON.stringify(this.p);
    if (s === this.last) { this.emit('change', source); return; }
    this.undoStack.push(this.last);
    if (this.undoStack.length > 150) this.undoStack.shift();
    this.redoStack = [];
    this.last = s;
    this.persist();
    this.emit('change', source);
    this.emit('history');
  }
  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this.last);
    this.last = this.undoStack.pop();
    this.p = JSON.parse(this.last);
    this.validateSel();
    this.persist();
    this.emit('change', 'history'); this.emit('select'); this.emit('history');
  }
  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.last);
    this.last = this.redoStack.pop();
    this.p = JSON.parse(this.last);
    this.validateSel();
    this.persist();
    this.emit('change', 'history'); this.emit('select'); this.emit('history');
  }
  load(project) {
    this.p = normalize(project);
    this.sel = null;
    this.level = 0; // floor being edited in 2D (0 = ground, 1 = upper)
    this.undoStack = []; this.redoStack = [];
    this.last = JSON.stringify(this.p);
    this.persist();
    this.emit('change', 'load'); this.emit('select'); this.emit('history');
  }
  // replace the project with a version that came from someone else (cloud); history restarts
  replace(project) {
    this.p = normalize(project);
    this.last = JSON.stringify(this.p);
    this.undoStack = []; this.redoStack = [];
    this.validateSel();
    this.persist();
    this.emit('change', 'remote'); this.emit('select'); this.emit('history');
  }
  persist() { try { localStorage.setItem(LS_KEY, this.last); } catch { /* storage unavailable */ } }
  static restore() {
    try { const s = localStorage.getItem(LS_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
  }
  select(sel) { this.sel = sel; this.emit('select'); }
  validateSel() { if (this.sel && !this.get(this.sel)) this.sel = null; }
  list(kind) { return { wall: this.p.walls, opening: this.p.openings, item: this.p.items, zone: this.p.zones }[kind]; }
  get(sel) { return sel && this.list(sel.kind)?.find((o) => o.id === sel.id); }
  remove(sel) {
    const arr = this.list(sel.kind);
    const i = arr.findIndex((o) => o.id === sel.id);
    if (i >= 0) arr.splice(i, 1);
    if (sel.kind === 'wall') this.p.openings = this.p.openings.filter((o) => o.wallId !== sel.id);
    if (this.sel && this.sel.id === sel.id) this.sel = null;
  }
}

// ---------- starter project: the house from the floor plan (12 x 10 m) ----------
// The plan was traced in image pixels; these convert to metres.
const SX = 12 / 903, SY = 10 / 717;
const mx = (px) => +((px - 47) * SX).toFixed(3);
const my = (py) => +((py - 25) * SY).toFixed(3);

export function starterProject() {
  const p = emptyProject();
  p.name = t('s.myHouse');
  const W = (x1, y1, x2, y2, t, ops = []) => {
    const w = makeWall(mx(x1), my(y1), mx(x2), my(y2), 'wall', t);
    p.walls.push(w);
    const horiz = y1 === y2;
    const start = horiz ? x1 : y1, S = horiz ? SX : SY;
    for (const [a, b, type, extra] of ops) {
      p.openings.push(makeOpening(w.id, type, +(((a + b) / 2 - start) * S).toFixed(3), { w: +((b - a) * S).toFixed(2), ...extra }));
    }
  };
  // outer walls
  W(59.5, 37.5, 937.5, 37.5, 0.35, [[175, 290, 'window'], [480, 550, 'door', { swing: 1 }], [555, 650, 'window'], [770, 855, 'window']]);
  W(937.5, 37.5, 937.5, 729.5, 0.35, [[562, 658, 'window']]);
  W(937.5, 729.5, 59.5, 729.5, 0.35);
  W(59.5, 729.5, 59.5, 37.5, 0.35);
  // bottom/left openings added separately (walls run reversed)
  const bottom = p.walls[2], left = p.walls[3];
  const addRev = (w, start, a, b, type, S, extra = {}) =>
    p.openings.push(makeOpening(w.id, type, +((start - (a + b) / 2) * S).toFixed(3), { w: +((b - a) * S).toFixed(2), ...extra }));
  addRev(bottom, 937.5, 115, 330, 'slide', SX);
  addRev(bottom, 937.5, 492, 588, 'door', SX, { swing: 1 });
  addRev(bottom, 937.5, 765, 810, 'window', SX, { w: 0.6 });
  addRev(bottom, 937.5, 838, 880, 'window', SX, { w: 0.6 });
  addRev(left, 729.5, 283, 322, 'window', SY, { w: 0.6 });
  addRev(left, 729.5, 443, 483, 'window', SY, { w: 0.6 });
  // interior walls
  W(427, 37.5, 427, 337, 0.12);
  W(427, 337, 937.5, 337, 0.12, [[478, 548, 'door', { swing: 0, w: 0.9 }]]);
  W(709, 37.5, 709, 337, 0.12, [[263, 333, 'door', { swing: 1, hinge: 1, w: 0.8 }]]);
  W(613, 337, 613, 729.5, 0.12, [[425, 495, 'door', { swing: 0, w: 0.8 }], [525, 590, 'door', { swing: 0, w: 0.8 }]]);
  W(796, 337, 796, 512, 0.12, [[435, 497, 'door', { swing: 0, w: 0.8 }]]);
  W(613, 512, 937.5, 512, 0.12);

  // furniture: rect in plan pixels -> item. rot 90/270 swaps width/depth.
  const R = (type, x1, y1, x2, y2, rot = 0, extra = {}) => {
    const sx = (x2 - x1) * SX, sy = (y2 - y1) * SY;
    const sw = rot % 180 === 0;
    p.items.push(makeItem(type, +mx((x1 + x2) / 2).toFixed(3), +my((y1 + y2) / 2).toFixed(3), {
      rot, w: +(sw ? sx : sy).toFixed(2), d: +(sw ? sy : sx).toFixed(2), ...extra,
    }));
  };
  const P = (type, cx, cy, rot = 0, extra = {}) => p.items.push(makeItem(type, mx(cx), my(cy), { rot, ...extra }));
  // kitchen
  R('counter', 72, 50, 200, 93); R('sink-counter', 200, 50, 300, 93); R('counter', 300, 50, 345, 93);
  R('stove-counter', 345, 50, 422, 125); R('counter', 378, 125, 422, 268, 90); R('tall-cabinet', 374, 268, 422, 335, 90);
  R('wall-cabinet', 72, 50, 170, 75); R('wall-cabinet', 300, 50, 422, 75);
  R('island', 190, 165, 317, 252);
  // dining
  R('table', 220, 323, 283, 445);
  for (const cy of [345, 385, 425]) { P('chair', 203, cy, 270); P('chair', 300, cy, 90); }
  // living room
  P('armchair', 97, 382, 270, { w: 0.9, d: 0.8 });
  P('tv-bench', 86, 567, 270, { w: 1.4, d: 0.4 }); P('tv', 79, 567, 270, { w: 1.2, d: 0.06, elev: 0.6 });
  R('sofa', 310, 503, 368, 655, 90); R('sofa', 207, 655, 368, 715, 180);
  R('coffee-table', 180, 543, 240, 603); R('rug', 150, 515, 300, 640);
  P('plant', 110, 650);
  R('stairs', 426, 501, 489, 715, 0, { h: 2.5 });
  // bedroom
  R('wardrobe', 431, 50, 477, 258, 270); R('bed', 555, 95, 705, 222, 90);
  R('nightstand', 669, 58, 705, 93, 90); R('nightstand', 669, 224, 705, 258, 90);
  // bathroom
  P('toilet', 737, 95, 270); R('vanity', 713, 140, 750, 235, 270); R('bathtub', 800, 210, 925, 332); R('shower', 860, 50, 925, 115);
  // WC + utility
  R('vanity', 620, 343, 685, 375); P('toilet', 702, 366, 0); R('shower', 735, 342, 792, 420);
  R('washer', 888, 343, 925, 385, 90); R('washer', 888, 428, 925, 472, 90);

  // floors
  const Zp = (type, name, pts) => p.zones.push(makeZone(type, pts.map(([x, y]) => [mx(x), my(y)]), name));
  Zp('room', t('s.living'), [[72, 50], [421, 50], [421, 343], [607, 343], [607, 717], [72, 717]]);
  Zp('room', t('s.bedroom'), [[433, 50], [703, 50], [703, 331], [433, 331]]);
  Zp('tile', t('s.bath'), [[715, 50], [925, 50], [925, 331], [715, 331]]);
  Zp('tile', t('s.wc'), [[619, 343], [790, 343], [790, 506], [619, 506]]);
  Zp('tile', t('s.utility'), [[802, 343], [925, 343], [925, 506], [802, 506]]);
  Zp('room', t('s.room'), [[619, 518], [925, 518], [925, 717], [619, 717]]);

  // sample yard (not from the plan — just an example to edit)
  const Z = (type, name, pts) => p.zones.push(makeZone(type, pts, name));
  Z('plot', t('s.plot'), [[-10, -8], [25, -8], [25, 23], [-10, 23]]);
  Z('deck', t('s.terrace'), [[0.4, 10], [5, 10], [5, 13.2], [0.4, 13.2]]);
  Z('paving', t('s.path'), [[5.9, 10], [7.2, 10], [7.2, 23], [5.9, 23]]);
  Z('paving', t('s.driveway'), [[14, 13], [19, 13], [19, 23], [14, 23]]);
  p.items.push(makeItem('car', 16.5, 18.5, { rot: 0 }));
  p.items.push(makeItem('tree', -6, -4), makeItem('tree', 21, -4, { w: 4, d: 4, h: 7 }), makeItem('tree', -6, 18));
  p.items.push(makeItem('pine', 22, 6), makeItem('pine', 22, 9.5));
  for (const x of [1, 2.4, 3.8]) p.items.push(makeItem('bush', x, 15));
  p.items.push(makeItem('garden-table', 2.7, 11.6), makeItem('grill', 4.4, 12.6));
  return p;
}
