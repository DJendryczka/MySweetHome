// 2D plan editor on a canvas: draw walls, fences, zones; place doors, windows and items; select, move, edit.
import { CATALOG_BY, stairGeom, ZONE_TYPES, WALL_KINDS, garageGates } from './catalog.js';
import { t as tr, num, numShort } from './i18n.js';

// rounded-rectangle / oval path centred on 0,0 (pixels)
function poolPath(c, w, d, shape, r) {
  c.beginPath();
  if (shape === 'oval') { c.ellipse(0, 0, w / 2, d / 2, 0, 0, Math.PI * 2); return; }
  const rr = shape === 'stadium' ? Math.min(w, d) / 2 : shape === 'rounded' ? Math.max(0, Math.min(r, w / 2, d / 2)) : 0;
  c.roundRect(-w / 2, -d / 2, w, d, rr);
}
import {
  len, dir, projectOnWall, polyArea, polyCentroid, pointInPoly, itemToLocal, itemCorners, houseBounds, polyBounds, roofGeom, isRect, zoneOrder, gapSide, encloses, itemBounds,
  makeWall, makeOpening, makeItem, makeZone, wallHeight,
} from './model.js';

const ACC = '#f07c1e';
// tools that put an opening into a wall or a fence
const OPEN_TOOLS = {
  door: { type: 'door', on: 'wall', w: 0.9 },
  window: { type: 'window', on: 'wall', w: 1.2 },
  slide: { type: 'slide', on: 'wall', w: 2.4 },
  gate: { type: 'door', on: 'fence', w: 1.0 },
  bigGate: { type: 'slide', on: 'fence', w: 4.0 },
};
const HIT_PX = 8;

export class Editor2D {
  constructor(canvas, store) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.store = store;
    this.scale = 40; // px per metre
    this.ox = 0; this.oy = 0;
    this.tool = 'select';
    this.toolArg = null;
    this.draft = null; // {pts:[{x,y}]}
    this.mouse = { x: 0, y: 0 };
    this.mouseScr = null;
    this.drag = null;
    this.snapOn = true;
    this.grid = 0.05;
    this.typed = '';
    this.pointers = new Map();
    this.onStatus = () => {};
    this.onTool = () => {};
    this.ul = null; // floor-plan underlay (see underlay.js)
    this.ulImg = null;
    this.onCalib = () => {};
    this.onUlChange = () => {};

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement);
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    canvas.addEventListener('dblclick', () => this.finishDraft());
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---------- underlay ----------
  setUnderlay(u) {
    this.ul = u || null;
    this.ulImg = null;
    if (u?.kind === 'image') {
      const img = new Image();
      img.onload = () => { this.ulImg = img; this.draw(); };
      img.src = u.src;
    }
    this.draw();
  }
  fitUnderlay() {
    const u = this.ul;
    if (!u) return;
    const w = u.w * u.mpp, h = u.h * u.mpp, pad = 1;
    this.scale = Math.min(this.W / (w + pad * 2), this.H / (h + pad * 2));
    this.ox = this.W / 2 - (u.x + w / 2) * this.scale;
    this.oy = this.H / 2 - (u.y + h / 2) * this.scale;
    this.draw();
  }
  drawUnderlay() {
    const c = this.ctx, u = this.ul;
    c.save();
    c.globalAlpha = u.opacity ?? 0.5;
    if (u.kind === 'image' && this.ulImg) {
      c.imageSmoothingQuality = 'high';
      c.drawImage(this.ulImg, this.sx(u.x), this.sy(u.y), u.w * u.mpp * this.scale, u.h * u.mpp * this.scale);
    } else if (u.kind === 'vector') {
      const k = u.mpp * this.scale, ox = this.sx(u.x), oy = this.sy(u.y), sg = u.segs;
      c.strokeStyle = '#2f5d8a'; c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i < sg.length; i += 4) { c.moveTo(ox + sg[i] * k, oy + sg[i + 1] * k); c.lineTo(ox + sg[i + 2] * k, oy + sg[i + 3] * k); }
      c.stroke();
    }
    if (this.tool === 'ulmove') {
      c.globalAlpha = 1; c.strokeStyle = ACC; c.lineWidth = 2; c.setLineDash([6, 4]);
      c.strokeRect(this.sx(u.x), this.sy(u.y), u.w * u.mpp * this.scale, u.h * u.mpp * this.scale);
    }
    c.restore();
  }

  // ---------- view ----------
  resize() {
    const el = this.cv.parentElement, dpr = Math.min(devicePixelRatio, 2);
    this.W = el.clientWidth; this.H = el.clientHeight;
    if (!this.W || !this.H) return;
    this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
    this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.fitted) { this.fit(); this.fitted = true; }
    this.draw();
  }
  fit() {
    const p = this.store.p;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    for (const w of p.walls) { add(w.x1, w.y1); add(w.x2, w.y2); }
    if (!isFinite(x0)) { for (const z of p.zones) for (const [x, y] of z.points) add(x, y); for (const i of p.items) add(i.x, i.y); }
    if (!isFinite(x0)) { x0 = -5; y0 = -5; x1 = 5; y1 = 5; }
    const pad = 1.5;
    this.scale = Math.min((this.W || 600) / (x1 - x0 + pad * 2), (this.H || 400) / (y1 - y0 + pad * 2));
    this.ox = (this.W || 600) / 2 - ((x0 + x1) / 2) * this.scale;
    this.oy = (this.H || 400) / 2 - ((y0 + y1) / 2) * this.scale;
    this.draw();
  }
  // objects of the floor being edited
  lv() {
    const p = this.store.p, L = this.store.level || 0, on = (o) => (o.lvl || 0) === L;
    const walls = p.walls.filter(on), ids = new Set(walls.map((w) => w.id));
    return { walls, openings: p.openings.filter((o) => ids.has(o.wallId)), items: p.items.filter(on), zones: p.zones.filter(on), settings: p.settings };
  }
  sx(x) { return this.ox + x * this.scale; }
  sy(y) { return this.oy + y * this.scale; }
  toWorld(e) {
    const r = this.cv.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.ox) / this.scale, y: (e.clientY - r.top - this.oy) / this.scale, sx: e.clientX - r.left, sy: e.clientY - r.top };
  }
  zoomAt(sx, sy, f) {
    const ns = Math.max(4, Math.min(600, this.scale * f));
    f = ns / this.scale;
    this.ox = sx - (sx - this.ox) * f;
    this.oy = sy - (sy - this.oy) * f;
    this.scale = ns;
    this.draw();
  }
  wheel(e) {
    e.preventDefault();
    const p = this.toWorld(e);
    this.zoomAt(p.sx, p.sy, Math.exp(-e.deltaY * 0.0015));
  }

  // ---------- tools ----------
  setTool(tool, arg = null) {
    this.tool = tool; this.toolArg = arg; this.draft = null; this.typed = '';
    this.cv.style.cursor = tool === 'select' ? 'default' : tool === 'ulmove' ? 'move' : 'crosshair';
    this.onTool(tool, arg);
    this.status();
    this.draw();
  }
  status() {
    const m = this.mouse, t = this.tool;
    const key = t !== 'wall' && WALL_KINDS[t] ? 'wall' : OPEN_TOOLS[t] ? (OPEN_TOOLS[t].on === 'fence' ? 'gate' : 'opening') : t;
    let s = ['select', 'wall', 'zone', 'opening', 'gate', 'item', 'ulmove'].includes(key) ? tr('h.' + key)
      : key === 'calib' ? tr(this.draft ? 'h.calib2' : 'h.calib1') : '';
    if (this.typed) s = tr('h.typed', { v: this.typed });
    this.onStatus(s, `x ${num(m.x)}  y ${num(m.y)} m`);
  }

  snap(p, from = null, free = false, exclude = null) {
    // 1. wall endpoints
    let best = null, bd = 12 / this.scale;
    for (const w of this.store.p.walls.filter((w) => (w.lvl || 0) <= (this.store.level || 0))) {
      for (const [x, y, end] of [[w.x1, w.y1, 1], [w.x2, w.y2, 2]]) {
        if (exclude && exclude.some((e) => e.w === w && e.end === end)) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bd) { bd = d; best = { x, y, snapped: true }; }
      }
    }
    if (!best && this.ul?.visible && this.ul.kind === 'vector') {
      const u = this.ul, sg = u.segs;
      for (let i = 0; i < sg.length; i += 2) {
        const x = u.x + sg[i] * u.mpp, y = u.y + sg[i + 1] * u.mpp, d = Math.hypot(p.x - x, p.y - y);
        if (d < bd) { bd = d; best = { x, y, snapped: true }; }
      }
    }
    if (this.draft && this.draft.pts.length > 1) {
      const f = this.draft.pts[0], d = Math.hypot(p.x - f.x, p.y - f.y);
      if (d < bd) best = { x: f.x, y: f.y, snapped: true };
    }
    if (best) return best;
    let q = { x: p.x, y: p.y };
    if (from && !free) {
      if (Math.abs(q.x - from.x) > Math.abs(q.y - from.y)) q.y = from.y; else q.x = from.x;
    }
    if (this.snapOn) {
      const g = this.grid;
      if (!(from && !free && q.y === from.y)) q.y = Math.round(q.y / g) * g;
      if (!(from && !free && q.x === from.x)) q.x = Math.round(q.x / g) * g;
    }
    return q;
  }

  // ---------- hit testing ----------
  hit(p) {
    const s = this.lv(), tol = HIT_PX / this.scale;
    for (const o of s.openings) {
      const w = s.walls.find((w) => w.id === o.wallId);
      if (!w) continue;
      const pr = projectOnWall(w, p);
      if (pr.dist < w.t / 2 + tol && Math.abs(pr.t - o.offset) < o.w / 2) return { kind: 'opening', id: o.id };
    }
    // items: elevated first (drawn on top), then by reverse order
    const items = [...s.items].reverse().sort((a, b) => (b.elev || 0) - (a.elev || 0));
    for (const it of items) {
      const l = itemToLocal(it, p);
      if (Math.abs(l.x) <= it.w / 2 + tol / 2 && Math.abs(l.y) <= it.d / 2 + tol / 2) return { kind: 'item', id: it.id };
    }
    for (const w of [...s.walls].reverse()) {
      if (projectOnWall(w, p).dist < w.t / 2 + tol) return { kind: 'wall', id: w.id };
    }
    const zones = zoneOrder(s.zones).reverse();
    for (const z of zones) if (z.points.length > 2 && pointInPoly(p, z.points)) return { kind: 'zone', id: z.id };
    return null;
  }
  handleAt(p) {
    const sel = this.store.sel, obj = this.store.get(sel), tol = 10 / this.scale;
    if (!obj) return null;
    if (sel.kind === 'wall') {
      if (Math.hypot(p.x - obj.x1, p.y - obj.y1) < tol) return { type: 'wallEnd', end: 1 };
      if (Math.hypot(p.x - obj.x2, p.y - obj.y2) < tol) return { type: 'wallEnd', end: 2 };
    }
    if (sel.kind === 'zone') {
      const i = obj.points.findIndex(([x, y]) => Math.hypot(p.x - x, p.y - y) < tol);
      if (i >= 0) return { type: 'zoneVert', i };
    }
    if (sel.kind === 'item') {
      const a = (obj.rot * Math.PI) / 180, r = obj.d / 2 + 24 / this.scale;
      const hx = obj.x + Math.sin(a) * r, hy = obj.y - Math.cos(a) * r;
      if (Math.hypot(p.x - hx, p.y - hy) < tol) return { type: 'rotate' };
    }
    return null;
  }
  // endpoints of other walls touching (x,y)
  joined(x, y, skip) {
    const out = [];
    for (const w of this.lv().walls) {
      if (w === skip) continue;
      if (Math.hypot(w.x1 - x, w.y1 - y) < 0.01) out.push({ w, end: 1 });
      if (Math.hypot(w.x2 - x, w.y2 - y) < 0.01) out.push({ w, end: 2 });
    }
    return out;
  }

  // ---------- pointer ----------
  down(e) {
    this.cv.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) { this.drag = { type: 'pinch', ...this.pinchState() }; return; }
    const p = this.toWorld(e);
    this.mouse = p;
    if (e.button === 1 || e.button === 2 && this.tool === 'select' || (e.button === 0 && this.spaceDown)) {
      this.drag = { type: 'pan', sx: p.sx, sy: p.sy, ox: this.ox, oy: this.oy };
      return;
    }
    if (e.button === 2) { this.finishDraft(); return; }
    const t = this.tool, s = this.store;

    if (t === 'calib') {
      const q = this.snap(p, this.draft?.pts[0], e.shiftKey);
      if (!this.draft) { this.draft = { pts: [q] }; this.status(); this.draw(); return; }
      const a = this.draft.pts[0];
      this.draft = null;
      this.setTool('select');
      if (Math.hypot(q.x - a.x, q.y - a.y) > 0.01) this.onCalib(a, q);
      return;
    }
    if (t === 'ulmove') {
      if (this.ul) this.drag = { type: 'ul', p0: p, x0: this.ul.x, y0: this.ul.y, moved: false };
      return;
    }

    if (t === 'select') {
      const h = this.handleAt(p);
      const obj = s.get(s.sel);
      if (h && h.type === 'wallEnd') {
        const x = h.end === 1 ? obj.x1 : obj.x2, y = h.end === 1 ? obj.y1 : obj.y2;
        this.drag = { type: 'wallEnd', w: obj, end: h.end, joined: this.joined(x, y, obj), moved: false };
        return;
      }
      if (h && h.type === 'zoneVert') { this.drag = { type: 'zoneVert', z: obj, i: h.i, rect: isRect(obj.points), pts0: obj.points.map((q) => [...q]), moved: false }; return; }
      if (h && h.type === 'rotate') { this.drag = { type: 'rotate', it: obj, moved: false }; return; }
      const hit = this.hit(p);
      s.select(hit);
      if (!hit) { this.drag = { type: 'pan', sx: p.sx, sy: p.sy, ox: this.ox, oy: this.oy }; return; }
      const o = s.get(hit);
      if (hit.kind === 'item') this.drag = { type: 'item', it: o, p0: p, x0: o.x, y0: o.y, moved: false };
      else if (hit.kind === 'opening') this.drag = { type: 'opening', o, w: s.p.walls.find((w) => w.id === o.wallId), moved: false };
      else if (hit.kind === 'wall') {
        this.drag = { type: 'wall', w: o, p0: p, c0: { ...o }, j1: this.joined(o.x1, o.y1, o), j2: this.joined(o.x2, o.y2, o), moved: false };
      } else if (hit.kind === 'zone') this.drag = { type: 'zone', z: o, p0: p, pts0: o.points.map((q) => [...q]), moved: false };
      return;
    }
    if (WALL_KINDS[t]) {
      const last = this.draft?.pts.at(-1);
      const q = this.snap(p, last, e.shiftKey);
      this.addWallPoint(q);
      return;
    }
    if (t === 'zone') {
      const q = this.snap(p, null, true);
      if (this.draft && this.draft.pts.length > 2) {
        const f = this.draft.pts[0];
        if (Math.hypot(q.x - f.x, q.y - f.y) < 12 / this.scale) { this.finishDraft(); return; }
      }
      if (!this.draft) this.draft = { pts: [] };
      const lp = this.draft.pts.at(-1);
      if (lp && Math.hypot(q.x - lp.x, q.y - lp.y) < 0.02) return;
      this.draft.pts.push(q);
      this.draw();
      return;
    }
    if (OPEN_TOOLS[t]) {
      const g = this.openingGhost(p);
      if (!g) return;
      const extra = g.fence ? { h: wallHeight(s.p, g.w), sill: 0 } : {};
      const o = makeOpening(g.w.id, g.type, g.offset, { w: g.width, ...extra });
      s.p.openings.push(o);
      s.sel = { kind: 'opening', id: o.id };
      s.commit('2d'); s.emit('select');
      return;
    }
    if (t === 'item') {
      const q = this.snap(p);
      const it = makeItem(this.toolArg, q.x, q.y);
      if (s.level) it.lvl = s.level;
      if (this.snapOn) this.backToWall(it);
      s.p.items.push(it);
      s.sel = { kind: 'item', id: it.id };
      s.commit('2d'); s.emit('select');
      this.setTool('select');
    }
  }

  addWallPoint(q) {
    if (!this.draft) { this.draft = { pts: [q] }; this.draw(); return; }
    const last = this.draft.pts.at(-1);
    if (Math.hypot(q.x - last.x, q.y - last.y) < 0.02) return;
    const w = makeWall(last.x, last.y, q.x, q.y, this.tool === 'wall' ? 'wall' : this.tool);
    if (this.store.level) w.lvl = this.store.level;
    this.store.p.walls.push(w);
    this.store.commit('2d');
    const first = this.draft.pts[0];
    if (Math.hypot(q.x - first.x, q.y - first.y) < 0.01) { this.draft = null; this.draw(); return; }
    this.draft.pts.push(q);
    this.typed = '';
    this.status();
    this.draw();
  }

  openingGhost(p) {
    const s = this.lv(), ot = OPEN_TOOLS[this.tool];
    if (!ot) return null;
    let best = null;
    for (const w of s.walls) {
      if ((w.kind || 'wall') !== ot.on) continue;
      const pr = projectOnWall(w, p);
      if (pr.dist < w.t / 2 + 0.35 && (!best || pr.dist < best.dist)) best = { w, ...pr };
    }
    if (!best) return null;
    const L = len(best.w);
    const width = Math.min(ot.w, L - 0.1);
    if (width < 0.3) return null;
    let off = this.snapOn ? Math.round(best.t / this.grid) * this.grid : best.t;
    off = Math.max(width / 2, Math.min(L - width / 2, off));
    return { w: best.w, offset: +off.toFixed(3), width, type: ot.type, fence: ot.on === 'fence' };
  }

  pinchState() {
    const [a, b] = [...this.pointers.values()];
    const r = this.cv.getBoundingClientRect();
    return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top };
  }

  move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = this.toWorld(e);
    this.mouse = p; this.mouseScr = p;
    const d = this.drag, s = this.store;
    if (d) {
      if (d.type === 'pinch') {
        if (this.pointers.size < 2) return;
        const n = this.pinchState();
        this.ox += n.cx - d.cx; this.oy += n.cy - d.cy;
        this.zoomAt(n.cx, n.cy, n.d / d.d);
        Object.assign(d, n);
        return;
      }
      if (d.type === 'pan') { this.ox = d.ox + p.sx - d.sx; this.oy = d.oy + p.sy - d.sy; this.draw(); return; }
      d.moved = true;
      const g = (v) => (this.snapOn ? Math.round(v / this.grid) * this.grid : v);
      if (d.type === 'ul') {
        this.ul.x = d.x0 + p.x - d.p0.x; this.ul.y = d.y0 + p.y - d.p0.y;
        this.draw();
        return;
      }
      if (d.type === 'item') {
        const rx = d.x0 + p.x - d.p0.x, ry = d.y0 + p.y - d.p0.y, m = e.altKey ? { x: rx, y: ry } : this.magnet(d.it, rx, ry);
        d.it.x = +(m.sx ? m.x : g(rx)).toFixed(3); d.it.y = +(m.sy ? m.y : g(ry)).toFixed(3);
      } else if (d.type === 'rotate') {
        let a = (Math.atan2(p.x - d.it.x, -(p.y - d.it.y)) * 180) / Math.PI;
        a = e.shiftKey ? Math.round(a) : Math.round(a / 15) * 15;
        d.it.rot = ((a % 360) + 360) % 360;
      } else if (d.type === 'opening') {
        const pr = projectOnWall(d.w, p), L = len(d.w);
        d.o.offset = +Math.max(d.o.w / 2, Math.min(L - d.o.w / 2, g(pr.t))).toFixed(3);
      } else if (d.type === 'wall') {
        const dx = g(p.x - d.p0.x), dy = g(p.y - d.p0.y);
        Object.assign(d.w, { x1: d.c0.x1 + dx, y1: d.c0.y1 + dy, x2: d.c0.x2 + dx, y2: d.c0.y2 + dy });
        for (const j of d.j1) this.setEnd(j.w, j.end, d.w.x1, d.w.y1);
        for (const j of d.j2) this.setEnd(j.w, j.end, d.w.x2, d.w.y2);
      } else if (d.type === 'wallEnd') {
        const other = d.end === 1 ? { x: d.w.x2, y: d.w.y2 } : { x: d.w.x1, y: d.w.y1 };
        const q = this.snap(p, other, e.shiftKey, [{ w: d.w, end: d.end }, ...d.joined]);
        this.setEnd(d.w, d.end, q.x, q.y);
        for (const j of d.joined) this.setEnd(j.w, j.end, q.x, q.y);
      } else if (d.type === 'zone') {
        const dx = g(p.x - d.p0.x), dy = g(p.y - d.p0.y);
        d.z.points = d.pts0.map(([x, y]) => [+(x + dx).toFixed(3), +(y + dy).toFixed(3)]);
      } else if (d.type === 'zoneVert') {
        const q = this.snap(p, null, true);
        const nx = +q.x.toFixed(3), ny = +q.y.toFixed(3);
        if (d.rect && !e.shiftKey) {
          // keep rectangles rectangular: neighbours follow the dragged corner
          const [ox, oy] = d.pts0[d.i];
          d.z.points = d.pts0.map(([x, y]) => [Math.abs(x - ox) < 0.005 ? nx : x, Math.abs(y - oy) < 0.005 ? ny : y]);
        } else d.z.points[d.i] = [nx, ny];
      }
      s.change('2d');
      return;
    }
    // hover cursor
    if (this.tool === 'select') {
      const h = this.handleAt(p);
      this.cv.style.cursor = h ? (h.type === 'rotate' ? 'grab' : 'move') : this.hit(p) ? 'pointer' : 'default';
    }
    this.status();
    this.draw();
  }
  setEnd(w, end, x, y) {
    if (end === 1) {
      // openings are measured from the start: keep them where they are when the start moves
      const dx = x - w.x1, dy = y - w.y1;
      w.x1 = +x.toFixed(3); w.y1 = +y.toFixed(3);
      const u = dir(w), along = dx * u.x + dy * u.y;
      if (along) for (const o of this.store.p.openings) if (o.wallId === w.id) o.offset = +(o.offset - along).toFixed(3);
    } else { w.x2 = +x.toFixed(3); w.y2 = +y.toFixed(3); }
  }
  // clear distances from a wall to the nearest parallel wall on each side (upstairs also to the outer walls below)
  wallGaps(w) {
    const L = len(w);
    if (L < 0.05 || (w.kind && w.kind !== 'wall')) return [];
    const p = this.store.p, u = dir(w), n = { x: -u.y, y: u.x }, lvl = w.lvl || 0, hb = houseBounds(p);
    const outer = (k) => hb && [[k.x1, k.x2, hb.x0, hb.x1], [k.y1, k.y2, hb.y0, hb.y1]].some(([a, b, lo, hi]) =>
      [lo, hi].some((e) => Math.abs(a - e) <= k.t && Math.abs(b - e) <= k.t));
    const best = {};
    for (const k of p.walls) {
      if (k === w || (k.kind && k.kind !== 'wall')) continue;
      if ((k.lvl || 0) !== lvl && !(lvl && !k.lvl && outer(k))) continue;
      const ku = dir(k);
      if (Math.abs(ku.x * u.y - ku.y * u.x) > 0.02) continue;
      const d = (k.x1 - w.x1) * n.x + (k.y1 - w.y1) * n.y, sgn = d > 0 ? 1 : -1;
      const clear = Math.abs(d) - w.t / 2 - k.t / 2;
      if (clear < -0.001) continue;
      const t1 = (k.x1 - w.x1) * u.x + (k.y1 - w.y1) * u.y, t2 = (k.x2 - w.x1) * u.x + (k.y2 - w.y1) * u.y;
      const a = Math.max(0, Math.min(t1, t2)), b = Math.min(L, Math.max(t1, t2));
      if (b - a < 0.05) continue;
      if (!best[sgn] || clear < best[sgn].clear) best[sgn] = { clear: +clear.toFixed(3), sgn, mid: a + (b - a) * 0.28, n }; // off-centre, so it does not cover the length label
    }
    return [best[-1], best[1]].filter(Boolean);
  }
  // distances from an item to the nearest wall face left/right/up/down, from its edge and from its centre
  itemGaps(it) {
    const b = itemBounds(it), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, faces = [];
    for (const w of this.lv().walls) {
      if (w.kind === 'hedge' || len(w) < 0.05) continue;
      const u = dir(w), n = { x: -u.y, y: u.x }, h = (w.t || 0.05) / 2;
      for (const sg of [-1, 1]) faces.push([w.x1 + n.x * h * sg - u.x * h, w.y1 + n.y * h * sg - u.y * h, w.x2 + n.x * h * sg + u.x * h, w.y2 + n.y * h * sg + u.y * h]);
    }
    const sides = { left: [-1, 0, cx - b.x0], right: [1, 0, b.x1 - cx], top: [0, -1, cy - b.y0], bottom: [0, 1, b.y1 - cy] }, out = [];
    for (const [side, [dx, dy, half]] of Object.entries(sides)) {
      let best = Infinity;
      for (const [ax, ay, bx, by] of faces) {
        const ex = bx - ax, ey = by - ay, den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const sv = ((ax - cx) * ey - (ay - cy) * ex) / den, r = ((ax - cx) * dy - (ay - cy) * dx) / den;
        if (sv > 1e-6 && r >= -1e-6 && r <= 1 + 1e-6 && sv < best) best = sv;
      }
      if (best < 40) out.push({ side, dx, dy, half, cx, cy, b, center: +best.toFixed(3), edge: +(best - half).toFixed(3) });
    }
    return out;
  }
  drawItemGuides(it) {
    const c = this.ctx, gaps = this.itemGaps(it);
    if (!gaps.length) return;
    // centre lines
    c.strokeStyle = '#e8772e'; c.lineWidth = 1.2; c.setLineDash([6, 4]);
    c.beginPath();
    for (const g of gaps) { c.moveTo(this.sx(g.cx), this.sy(g.cy)); c.lineTo(this.sx(g.cx + g.dx * g.center), this.sy(g.cy + g.dy * g.center)); }
    c.stroke(); c.setLineDash([]);
    c.fillStyle = '#e8772e'; c.beginPath(); c.arc(this.sx(gaps[0].cx), this.sy(gaps[0].cy), 3.5, 0, Math.PI * 2); c.fill();
    const sort = (l) => (l[2] < l[0] || l[3] < l[1] ? [l[2], l[3], l[0], l[1]] : l);
    const edge = [], centre = [];
    for (const g of gaps) {
      const hx = g.cx + g.dx * g.center, hy = g.cy + g.dy * g.center;
      const big = (m) => m * this.scale > 34; // too short on screen for a readable label
      if (g.edge > 0.02 && big(g.edge)) edge.push(sort([g.cx + g.dx * g.half, g.cy + g.dy * g.half, hx, hy]));
      if (g.edge <= 0.02 || !big(g.center)) continue; // standing against this wall: centre distance is just half the depth
      // centre dimension drawn beside the item so it does not cover the edge dimension
      const off = (g.dx ? (g.b.y1 - g.b.y0) / 2 : (g.b.x1 - g.b.x0) / 2) + 18 / this.scale;
      const ox = g.dx ? 0 : off, oy = g.dx ? -off : 0;
      centre.push(sort([g.cx + ox, g.cy + oy, hx + ox, hy + oy]));
    }
    this.dimLines(centre, '#e8772e');
    this.dimLines(edge);
  }
  // walls crossing or touching wall w, as [from, to] intervals along w (their faces); upstairs also the outer walls below
  openingSpan(w) {
    const L = len(w), u = dir(w), lvl = w.lvl || 0, p = this.store.p, hb = houseBounds(p), faces = [];
    const outer = (k) => hb && [[k.x1, k.x2, hb.x0, hb.x1], [k.y1, k.y2, hb.y0, hb.y1]].some(([a, b, lo, hi]) =>
      [lo, hi].some((e) => Math.abs(a - e) <= k.t && Math.abs(b - e) <= k.t));
    for (const k of p.walls) {
      if (k === w || (k.kind && k.kind !== 'wall') || k.knee || len(k) < 0.05) continue;
      if ((k.lvl || 0) !== lvl && !(lvl && !k.lvl && outer(k))) continue;
      const ku = dir(k), cr = u.x * ku.y - u.y * ku.x;
      if (Math.abs(cr) < 0.3) continue;
      const dx = k.x1 - w.x1, dy = k.y1 - w.y1;
      const tt = (dx * ku.y - dy * ku.x) / cr, ss = (dx * u.y - dy * u.x) / cr;
      if (ss < -w.t || ss > len(k) + w.t || tt < -k.t || tt > L + k.t) continue;
      const hw = k.t / 2 / Math.abs(cr);
      faces.push([tt - hw, tt + hw]);
    }
    return { faces, L };
  }
  // free space around an opening along its wall: a = nearest wall face before it, b = after it
  openingGaps(w, offset, width) {
    const { faces, L } = this.openingSpan(w), st = offset - width / 2, en = offset + width / 2;
    let a = -Infinity, b = Infinity;
    for (const [f0, f1] of faces) {
      if (f1 <= st + 1e-6 && f1 > a) a = f1;
      if (f0 >= en - 1e-6 && f0 < b) b = f0;
    }
    if (a === -Infinity) a = 0;
    if (b === Infinity) b = L;
    return { a, b, st, en, offset, L };
  }
  drawOpeningGaps(w, offset, width) {
    const g = this.openingGaps(w, offset, width), u = dir(w), n = { x: -u.y, y: u.x };
    const P = (t, side) => { const o = side * (w.t / 2 + 16 / this.scale); return [w.x1 + u.x * t + n.x * o, w.y1 + u.y * t + n.y * o]; };
    const seg = (t1, t2, side) => { const l = [...P(t1, side), ...P(t2, side)]; return l[2] < l[0] || l[3] < l[1] ? [l[2], l[3], l[0], l[1]] : l; };
    const big = (m) => m * this.scale > 30;
    this.dimLines([[g.offset - g.a, seg(g.a, g.offset, -1)], [g.b - g.offset, seg(g.offset, g.b, -1)]].filter(([m]) => big(m)).map(([, l]) => l), '#e8772e');
    this.dimLines([[g.st - g.a, seg(g.a, g.st, 1)], [g.b - g.en, seg(g.en, g.b, 1)]].filter(([m]) => m > 0.02 && big(m)).map(([, l]) => l));
  }
  // magnetic snapping for furniture: edges stick to wall faces and to other items' edges (and centres line up)
  magnet(it, x, y) {
    this.magLines = [];
    const r = ((Math.round(it.rot) % 360) + 360) % 360;
    if (!this.snapOn || r % 90 !== 0) return { x, y, sx: false, sy: false };
    const sw = r % 180 === 0 ? it.w : it.d, sd = r % 180 === 0 ? it.d : it.w, tol = 14 / this.scale;
    const V = [], Hh = []; // [coordinate, from, to]
    for (const w of this.lv().walls) {
      if (len(w) < 0.05) continue;
      const u = dir(w), h = (w.t || 0.05) / 2;
      if (Math.abs(u.x) < 0.02) for (const sg of [-1, 1]) V.push([w.x1 + sg * h, Math.min(w.y1, w.y2) - h, Math.max(w.y1, w.y2) + h]);
      if (Math.abs(u.y) < 0.02) for (const sg of [-1, 1]) Hh.push([w.y1 + sg * h, Math.min(w.x1, w.x2) - h, Math.max(w.x1, w.x2) + h]);
    }
    for (const o of this.lv().items) {
      if (o === it || (o.rot % 90)) continue;
      const b = itemBounds(o);
      V.push([b.x0, b.y0, b.y1], [b.x1, b.y0, b.y1], [(b.x0 + b.x1) / 2, b.y0, b.y1, 'c']);
      Hh.push([b.y0, b.x0, b.x1], [b.y1, b.x0, b.x1], [(b.y0 + b.y1) / 2, b.x0, b.x1, 'c']);
    }
    const pick = (lines, pos, half, lo, hi) => {
      let best = null;
      for (const [c, a, b, kind] of lines) {
        if (b < lo - tol * 4 || a > hi + tol * 4) continue; // only lines next to the item
        for (const e of kind === 'c' ? [pos] : [pos - half, pos + half, pos]) {
          const dd = c - e;
          if (Math.abs(dd) < tol && (!best || Math.abs(dd) < Math.abs(best.d))) best = { d: dd, c, a, b };
        }
      }
      return best;
    };
    const bx = pick(V, x, sw / 2, y - sd / 2, y + sd / 2), by = pick(Hh, y, sd / 2, x - sw / 2, x + sw / 2);
    if (bx) { x += bx.d; this.magLines.push([bx.c, Math.min(bx.a, y - sd / 2) - 0.3, bx.c, Math.max(bx.b, y + sd / 2) + 0.3]); }
    if (by) { y += by.d; this.magLines.push([Math.min(by.a, x - sw / 2) - 0.3, by.c, Math.max(by.b, x + sw / 2) + 0.3, by.c]); }
    return { x, y, sx: !!bx, sy: !!by };
  }
  // a new cabinet, bed, sofa… dropped near a wall turns its back to the wall and stands against it
  backToWall(it) {
    const def = CATALOG_BY[it.type] || {};
    if (def.cat !== 'in' || def.round || /table|rug|stool|chair|island|billiard|stairs|plant|lamp|bath-mat/.test(it.type)) return;
    let best = null;
    for (const w of this.lv().walls) {
      if (len(w) < 0.3 || (w.kind && w.kind !== 'wall')) continue;
      const u = dir(w), h = w.t / 2;
      if (Math.abs(u.x) < 0.02 && it.y > Math.min(w.y1, w.y2) && it.y < Math.max(w.y1, w.y2)) {
        for (const sg of [-1, 1]) { const c = w.x1 + sg * h, dd = it.x - c; if (Math.sign(dd) === sg && Math.abs(dd) < 0.8 && (!best || Math.abs(dd) < best.dist)) best = { dist: Math.abs(dd), rot: sg > 0 ? 270 : 90, c, axis: 'x', sg }; }
      }
      if (Math.abs(u.y) < 0.02 && it.x > Math.min(w.x1, w.x2) && it.x < Math.max(w.x1, w.x2)) {
        for (const sg of [-1, 1]) { const c = w.y1 + sg * h, dd = it.y - c; if (Math.sign(dd) === sg && Math.abs(dd) < 0.8 && (!best || Math.abs(dd) < best.dist)) best = { dist: Math.abs(dd), rot: sg > 0 ? 0 : 180, c, axis: 'y', sg }; }
      }
    }
    if (!best) return;
    it.rot = best.rot;
    if (best.axis === 'x') it.x = +(best.c + best.sg * it.d / 2).toFixed(3);
    else it.y = +(best.c + best.sg * it.d / 2).toFixed(3);
    const m = this.magnet(it, it.x, it.y);
    it.x = +m.x.toFixed(3); it.y = +m.y.toFixed(3);
  }
  // shift a whole wall; walls joined at its ends follow
  moveWallBy(w, dx, dy) {
    const j1 = this.joined(w.x1, w.y1, w), j2 = this.joined(w.x2, w.y2, w);
    Object.assign(w, { x1: +(w.x1 + dx).toFixed(3), y1: +(w.y1 + dy).toFixed(3), x2: +(w.x2 + dx).toFixed(3), y2: +(w.y2 + dy).toFixed(3) });
    for (const j of j1) this.setEnd(j.w, j.end, w.x1, w.y1);
    for (const j of j2) this.setEnd(j.w, j.end, w.x2, w.y2);
  }
  drawWallGaps(w) {
    const u = dir(w), lines = [];
    for (const g of this.wallGaps(w)) {
      const px = w.x1 + u.x * g.mid + g.n.x * g.sgn * w.t / 2, py = w.y1 + u.y * g.mid + g.n.y * g.sgn * w.t / 2;
      const qx = px + g.n.x * g.sgn * g.clear, qy = py + g.n.y * g.sgn * g.clear;
      lines.push(qx < px || qy < py ? [qx, qy, px, py] : [px, py, qx, qy]);
    }
    this.dimLines(lines);
  }
  // move one end of a wall to a new point; perpendicular walls joined there slide along in parallel,
  // together with the partition walls that touch them, so corners stay square
  moveWallEnd(w, end, nx, ny) {
    const ox = end === 1 ? w.x1 : w.x2, oy = end === 1 ? w.y1 : w.y2, d = { x: nx - ox, y: ny - oy };
    const u = dir(w), walls = this.lv().walls;
    const joined = this.joined(ox, oy, w);
    this.setEnd(w, end, nx, ny);
    for (const j of joined) {
      const ju = dir(j.w);
      if (Math.abs(ju.x * u.x + ju.y * u.y) > 0.3) { this.setEnd(j.w, j.end, nx, ny); continue; }
      const far = j.end === 1 ? 2 : 1;
      const fx = far === 1 ? j.w.x1 : j.w.x2, fy = far === 1 ? j.w.y1 : j.w.y2;
      const farJoined = this.joined(fx, fy, j.w).filter((k) => k.w !== w);
      const L = len(j.w), tees = [];
      for (const k of walls) {
        if (k === w || k === j.w) continue;
        for (const [e, x, y] of [[1, k.x1, k.y1], [2, k.x2, k.y2]]) {
          const pr = projectOnWall(j.w, { x, y });
          if (pr.dist < 0.02 && pr.t > 0.02 && pr.t < L - 0.02) tees.push({ w: k, end: e, x, y });
        }
      }
      this.setEnd(j.w, j.end, nx, ny);
      this.setEnd(j.w, far, fx + d.x, fy + d.y);
      for (const k of farJoined) this.setEnd(k.w, k.end, fx + d.x, fy + d.y);
      for (const k of tees) this.setEnd(k.w, k.end, k.x + d.x, k.y + d.y);
    }
  }
  // straighten slightly crooked walls to exact horizontal/vertical and re-attach partitions that
  // stopped touching the wall they belong to. Returns how many walls were changed.
  fixWalls(only = null) {
    const p = this.store.p, house = this.lv().walls.filter((w) => !w.kind || w.kind === 'wall');
    const list = only ? [only] : house;
    const before = JSON.stringify(p.walls);
    const MAX = Math.sin((12 * Math.PI) / 180);
    for (const w of list) {
      const u = dir(w);
      if (Math.abs(u.x) >= Math.abs(u.y)) { if (Math.abs(u.y) > 1e-6 && Math.abs(u.y) < MAX) this.stretchEnd(w, 2, w.x2, w.y1); }
      else if (Math.abs(u.x) > 1e-6 && Math.abs(u.x) < MAX) this.stretchEnd(w, 2, w.x1, w.y2);
    }
    // loose ends: snap onto the centre line of the wall they point at (within 60 cm)
    for (const w of list) {
      for (const end of [1, 2]) {
        const x = end === 1 ? w.x1 : w.x2, y = end === 1 ? w.y1 : w.y2;
        if (this.joined(x, y, w).length) continue;
        const u = dir(w), out = end === 1 ? { x: -u.x, y: -u.y } : u;
        let best = null;
        for (const k of house) {
          if (k === w) continue;
          const v = dir(k), den = u.x * v.y - u.y * v.x;
          if (Math.abs(den) < 0.5) continue; // only walls that cross at a good angle
          // intersection of the two centre lines
          const t = ((k.x1 - x) * v.y - (k.y1 - y) * v.x) / (out.x * v.y - out.y * v.x);
          const ix = x + out.x * t, iy = y + out.y * t;
          const pr = projectOnWall(k, { x: ix, y: iy });
          if (Math.abs(t) > 0.6 || pr.dist > 0.01) continue;
          if (!best || Math.abs(t) < Math.abs(best.t)) best = { t, ix, iy };
        }
        if (best && Math.abs(best.t) > 0.002) this.setEnd(w, end, best.ix, best.iy);
      }
    }
    return before === JSON.stringify(p.walls) ? 0 : 1;
  }
  stretchEnd(w, end, nx, ny) {
    const ox = end === 1 ? w.x1 : w.x2, oy = end === 1 ? w.y1 : w.y2;
    const joined = this.joined(ox, oy, w);
    this.setEnd(w, end, nx, ny);
    for (const j of joined) this.setEnd(j.w, j.end, nx, ny);
  }

  // stretch the whole house (walls, rooms, openings, furniture inside) to an exact outer size
  resizeHouse(newW, newH) {
    const p = this.store.p, hw = p.walls.filter((w) => !w.kind || w.kind === 'wall');
    const hb = houseBounds(p);
    if (!hb || !hw.length) return;
    const xs = hw.flatMap((w) => [w.x1, w.x2]), ys = hw.flatMap((w) => [w.y1, w.y2]);
    const cx0 = Math.min(...xs), cx1 = Math.max(...xs), cy0 = Math.min(...ys), cy1 = Math.max(...ys);
    const mx = hb.x1 - hb.x0 - (cx1 - cx0), my = hb.y1 - hb.y0 - (cy1 - cy0);
    const kx = cx1 > cx0 ? Math.max(0.05, newW - mx) / (cx1 - cx0) : 1, ky = cy1 > cy0 ? Math.max(0.05, newH - my) / (cy1 - cy0) : 1;
    const fx = (x) => +(cx0 + (x - cx0) * kx).toFixed(3), fy = (y) => +(cy0 + (y - cy0) * ky).toFixed(3);
    const inside = (x, y) => x >= hb.x0 && x <= hb.x1 && y >= hb.y0 && y <= hb.y1;
    for (const w of hw) {
      const u = dir(w), k = Math.hypot(u.x * kx, u.y * ky);
      for (const o of p.openings) if (o.wallId === w.id) o.offset = +(o.offset * k).toFixed(3);
      Object.assign(w, { x1: fx(w.x1), y1: fy(w.y1), x2: fx(w.x2), y2: fy(w.y2) });
    }
    for (const z of p.zones) if ((z.type === 'room' || z.type === 'tile') && z.points.every(([x, y]) => inside(x, y))) z.points = z.points.map(([x, y]) => [fx(x), fy(y)]);
    for (const it of p.items) if (CATALOG_BY[it.type]?.cat !== 'out' && inside(it.x, it.y)) { it.x = fx(it.x); it.y = fy(it.y); }
  }
  up(e) {
    this.pointers.delete(e.pointerId);
    const d = this.drag;
    if (d && d.type === 'pinch') { if (this.pointers.size < 2) this.drag = null; return; }
    this.drag = null;
    if (this.magLines?.length) { this.magLines = []; this.draw(); }
    if (d && d.type === 'ul') { this.onUlChange(); return; }
    if (d && d.moved) {
      // keep openings inside shortened walls
      for (const o of this.store.p.openings) {
        const w = this.store.p.walls.find((w) => w.id === o.wallId);
        if (w) { const L = len(w); o.w = Math.min(o.w, Math.max(0.3, L - 0.05)); o.offset = Math.max(o.w / 2, Math.min(L - o.w / 2, o.offset)); }
      }
      this.store.commit('2d');
    }
  }

  // ---------- keyboard helpers (called from main) ----------
  key(e) {
    const drawingWall = !!WALL_KINDS[this.tool] && this.draft;
    if (drawingWall && /^[0-9.,]$/.test(e.key)) { this.typed += e.key === ',' ? '.' : e.key; this.status(); this.draw(); return true; }
    if (drawingWall && e.key === 'Backspace' && this.typed) { this.typed = this.typed.slice(0, -1); this.status(); this.draw(); return true; }
    if (e.key === 'Enter') {
      if (drawingWall && this.typed) {
        const L = parseFloat(this.typed), last = this.draft.pts.at(-1);
        if (L > 0) {
          let dx = this.mouse.x - last.x, dy = this.mouse.y - last.y;
          if (!e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
          const n = Math.hypot(dx, dy) || 1;
          this.typed = '';
          this.addWallPoint({ x: +(last.x + (dx / n) * L).toFixed(3), y: +(last.y + (dy / n) * L).toFixed(3) });
        }
        return true;
      }
      if (this.draft) { this.finishDraft(); return true; }
    }
    if (e.key === 'Escape') {
      if (this.draft) { this.finishDraft(); return true; }
      if (this.tool !== 'select') { this.setTool('select'); return true; }
      this.store.select(null);
      return true;
    }
    return false;
  }
  finishDraft() {
    const pts = [];
    for (const q of this.draft?.pts || []) {
      const last = pts.at(-1);
      if (!last || Math.hypot(q.x - last.x, q.y - last.y) > 0.02) pts.push(q);
    }
    if (pts.length > 2 && Math.hypot(pts[0].x - pts.at(-1).x, pts[0].y - pts.at(-1).y) < 0.02) pts.pop();
    const area = pts.length > 2 ? polyArea(pts.map((q) => [q.x, q.y])) : 0;
    if (this.tool === 'zone' && pts.length > 2 && area >= 0.05) {
      const type = this.toolArg || 'grass';
      const z = makeZone(type, pts.map((q) => [+q.x.toFixed(3), +q.y.toFixed(3)]), '');
      if (this.store.level) z.lvl = this.store.level;
      this.store.p.zones.push(z);
      this.store.sel = { kind: 'zone', id: z.id };
      this.store.commit('2d'); this.store.emit('select');
    }
    this.draft = null; this.typed = '';
    this.status();
    this.draw();
  }

  // ---------- drawing ----------
  draw() {
    const c = this.ctx, W = this.W, H = this.H;
    if (!W) return;
    const css = getComputedStyle(document.documentElement);
    const bg = css.getPropertyValue('--plan-bg').trim() || '#fbfaf7';
    const gridC = css.getPropertyValue('--plan-grid').trim() || '#e6e3dc';
    const gridC2 = css.getPropertyValue('--plan-grid2').trim() || '#d2cec5';
    c.fillStyle = bg; c.fillRect(0, 0, W, H);

    // grid
    const steps = [0.1, 0.5, 1, 5, 10];
    const minor = steps.find((s) => s * this.scale >= 9) || 10;
    const major = minor < 1 ? 1 : minor * 5;
    for (const [step, col] of [[minor, gridC], [major, gridC2]]) {
      c.strokeStyle = col; c.lineWidth = 1; c.beginPath();
      const x0 = Math.floor(-this.ox / this.scale / step) * step, y0 = Math.floor(-this.oy / this.scale / step) * step;
      for (let x = x0; this.sx(x) < W; x += step) { const X = Math.round(this.sx(x)) + 0.5; c.moveTo(X, 0); c.lineTo(X, H); }
      for (let y = y0; this.sy(y) < H; y += step) { const Y = Math.round(this.sy(y)) + 0.5; c.moveTo(0, Y); c.lineTo(W, Y); }
      c.stroke();
    }

    const s = this.lv(), sel = this.store.sel;
    const isSel = (k, id) => sel && sel.kind === k && sel.id === id;

    // upper floor: the ground floor shows faintly underneath
    if (this.store.level) {
      const all = this.store.p;
      c.globalAlpha = 0.22;
      for (const w of all.walls) if (!w.lvl && (!w.kind || w.kind === 'wall')) {
        const P = this.wallPoly(w, w.t / 2);
        c.beginPath(); P.forEach(([x, y], i) => (i ? c.lineTo(this.sx(x), this.sy(y)) : c.moveTo(this.sx(x), this.sy(y)))); c.closePath();
        c.fillStyle = '#5b5750'; c.fill();
      }
      for (const it of all.items) if (!it.lvl && /stairs/.test(it.type)) this.drawItem(it, false);
      c.globalAlpha = 0.4;
      for (const o of all.openings) { const w = all.walls.find((x) => x.id === o.wallId); if (w && !w.lvl && (!w.kind || w.kind === 'wall')) this.drawOpening(o, false); }
      c.globalAlpha = 1;
      this.drawRoofLines();
    }

    // zones
    const zones = zoneOrder(s.zones);
    for (const z of zones) {
      if (z.points.length < 2) continue;
      const def = ZONE_TYPES[z.type] || ZONE_TYPES.room;
      c.beginPath();
      z.points.forEach(([x, y], i) => (i ? c.lineTo(this.sx(x), this.sy(y)) : c.moveTo(this.sx(x), this.sy(y))));
      c.closePath();
      c.globalAlpha = z.type === 'plot' ? 0.35 : 0.85;
      c.fillStyle = z.color || def.color; c.fill();
      c.globalAlpha = 1;
      if (z.type === 'plot') { c.setLineDash([10, 6]); c.strokeStyle = '#b5473a'; c.lineWidth = 2; c.stroke(); c.setLineDash([]); }
      if (isSel('zone', z.id)) { c.strokeStyle = ACC; c.lineWidth = 2.5; c.stroke(); }
    }

    if (this.ul?.visible) this.drawUnderlay();

    // items (floor level first, elevated after with dashed outline)
    const items = [...s.items].sort((a, b) => (a.elev || 0) - (b.elev || 0));
    for (const it of items) this.drawItem(it, isSel('item', it.id));

    // walls
    for (const w of s.walls) this.drawWall(w, isSel('wall', w.id));
    for (const o of s.openings) this.drawOpening(o, isSel('opening', o.id));
    if (sel?.kind === 'wall') { const w = s.walls.find((w) => w.id === sel.id); if (w) this.drawWallGaps(w); }
    if (sel?.kind === 'item') { const it = s.items.find((i) => i.id === sel.id); if (it) this.drawItemGuides(it); }
    if (this.magLines?.length && this.drag) {
      c.strokeStyle = '#e8772e'; c.lineWidth = 1.5; c.setLineDash([3, 3]); c.beginPath();
      for (const [x1, y1, x2, y2] of this.magLines) { c.moveTo(this.sx(x1), this.sy(y1)); c.lineTo(this.sx(x2), this.sy(y2)); }
      c.stroke(); c.setLineDash([]);
    }
    if (this.store.level) {
      // openings of the floor below also show through the upstairs walls (to put windows above windows)
      const all = this.store.p;
      c.globalAlpha = 0.35;
      for (const o of all.openings) { const w = all.walls.find((x) => x.id === o.wallId); if (w && !w.lvl && (!w.kind || w.kind === 'wall')) this.drawOpening(o, false); }
      c.globalAlpha = 1;
    }
    if (sel?.kind === 'opening') {
      const o = s.openings.find((o) => o.id === sel.id), w = o && s.walls.find((w) => w.id === o.wallId);
      if (w) this.drawOpeningGaps(w, o.offset, o.w);
    }

    // zone labels (on top)
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const z of s.zones) {
      if (z.points.length < 3 || (!z.name && z.type !== 'room' && z.type !== 'tile')) continue;
      if (this.scale < 14) continue;
      const xs = z.points.map((q) => q[0]), ys = z.points.map((q) => q[1]);
      const zw = (Math.max(...xs) - Math.min(...xs)) * this.scale;
      const ct = z.type === 'plot' ? { x: Math.min(...xs), y: Math.min(...ys) } : polyCentroid(z.points);
      const area = num(polyArea(z.points)) + ' m²';
      const lines = z.name ? [z.name, area] : [area];
      c.font = '600 12px Inter, system-ui, sans-serif';
      const fitTxt = (t) => { while (t.length > 3 && c.measureText(t).width > zw - 14) t = t.slice(0, -2) + '…'; return t; };
      const shown = lines.map(fitTxt);
      const wmax = Math.max(...shown.map((l) => c.measureText(l).width)) + 12;
      let X = this.sx(ct.x), Y = this.sy(ct.y);
      if (z.type === 'plot') { X += wmax / 2 + 8; Y += 24; }
      c.fillStyle = 'rgba(255,255,255,.85)';
      c.beginPath(); c.roundRect(X - wmax / 2, Y - shown.length * 8 - 3, wmax, shown.length * 16 + 6, 5); c.fill();
      c.fillStyle = '#1b1f23';
      shown.forEach((l, i) => { c.font = i === 0 && z.name ? '600 12px Inter, system-ui, sans-serif' : '12px Inter, system-ui, sans-serif'; c.fillText(l, X, Y + (i - (shown.length - 1) / 2) * 16); });
    }

    // selection extras
    const obj = this.store.get(sel);
    if (obj && sel.kind === 'wall') {
      this.handle(obj.x1, obj.y1); this.handle(obj.x2, obj.y2);
      this.dimLabel(obj.x1, obj.y1, obj.x2, obj.y2, obj.t);
    }
    if (obj && sel.kind === 'zone') {
      this.zoneDimLines(obj);
      for (const [x, y] of obj.points) this.handle(x, y);
    }
    if (obj && sel.kind === 'item' && CATALOG_BY[obj.type]?.cat === 'out') this.gapLines(itemBounds(obj));
    if (obj && sel.kind === 'item') {
      const a = (obj.rot * Math.PI) / 180, r = obj.d / 2 + 24 / this.scale;
      const hx = obj.x + Math.sin(a) * r, hy = obj.y - Math.cos(a) * r;
      const ex = obj.x + Math.sin(a) * (obj.d / 2), ey = obj.y - Math.cos(a) * (obj.d / 2);
      c.strokeStyle = ACC; c.lineWidth = 1.5; c.beginPath(); c.moveTo(this.sx(ex), this.sy(ey)); c.lineTo(this.sx(hx), this.sy(hy)); c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(this.sx(hx), this.sy(hy), 6, 0, Math.PI * 2); c.fill(); c.stroke();
    }

    // drafts and ghosts
    const m = this.mouse;
    if (WALL_KINDS[this.tool]) {
      const last = this.draft?.pts.at(-1);
      const q = this.snap(m, last, this.shiftDown);
      if (last) {
        let end = q;
        if (this.typed) {
          const L = parseFloat(this.typed) || 0;
          let dx = q.x - last.x, dy = q.y - last.y; const n = Math.hypot(dx, dy) || 1;
          end = { x: last.x + (dx / n) * L, y: last.y + (dy / n) * L };
        }
        const t = WALL_KINDS[this.tool].t;
        c.globalAlpha = 0.55; this.drawWall({ x1: last.x, y1: last.y, x2: end.x, y2: end.y, t, kind: this.tool }, false); c.globalAlpha = 1;
        this.dimLabel(last.x, last.y, end.x, end.y, t);
      }
      this.cross(q);
    }
    if (this.tool === 'calib') {
      const a = this.draft?.pts[0], q = this.snap(m, a, this.shiftDown);
      if (a) {
        c.strokeStyle = '#d0342c'; c.lineWidth = 2; c.setLineDash([8, 5]);
        c.beginPath(); c.moveTo(this.sx(a.x), this.sy(a.y)); c.lineTo(this.sx(q.x), this.sy(q.y)); c.stroke(); c.setLineDash([]);
        this.handle(a.x, a.y);
      }
      this.cross(q);
    }
    if (this.tool === 'zone') {
      const pts = this.draft?.pts || [];
      const q = this.snap(m, null, true);
      if (pts.length) {
        c.strokeStyle = ACC; c.lineWidth = 2; c.setLineDash([6, 4]); c.beginPath();
        pts.forEach((p, i) => (i ? c.lineTo(this.sx(p.x), this.sy(p.y)) : c.moveTo(this.sx(p.x), this.sy(p.y))));
        c.lineTo(this.sx(q.x), this.sy(q.y)); c.stroke(); c.setLineDash([]);
        for (const p of pts) this.handle(p.x, p.y);
        if (pts.length > 1) {
          const tmp = [...pts.map((p) => [p.x, p.y]), [q.x, q.y]];
          this.onStatus(tr('h.area', { v: num(polyArea(tmp)) }), `x ${num(m.x)}  y ${num(m.y)} m`);
        }
      }
      this.cross(q);
    }
    if (OPEN_TOOLS[this.tool]) {
      const g = this.openingGhost(m);
      if (g) {
        c.globalAlpha = 0.7;
        this.drawOpening({ wallId: g.w.id, type: g.type, offset: g.offset, w: g.width, swing: 0, hinge: 0 }, true);
        c.globalAlpha = 1;
        this.drawOpeningGaps(g.w, g.offset, g.width);
      }
    }
    if (this.tool === 'item' && this.toolArg) {
      const q = this.snap(m), d = CATALOG_BY[this.toolArg];
      c.globalAlpha = 0.6; this.drawItem({ ...d, x: q.x, y: q.y, rot: 0, elev: d.elev || 0, type: d.type }, true); c.globalAlpha = 1;
    }

    // scale bar
    const sb = [0.5, 1, 2, 5, 10, 20, 50].find((v) => v * this.scale > 70) || 50;
    const by = H - 40;
    c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(10, by - 16, sb * this.scale + 50, 22);
    c.strokeStyle = '#1b1f23'; c.lineWidth = 2; c.beginPath(); c.moveTo(16, by); c.lineTo(16 + sb * this.scale, by); c.stroke();
    c.fillStyle = '#1b1f23'; c.font = '12px Inter, system-ui, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText(`${numShort(sb)} m`, 22 + sb * this.scale, by - 4);
  }

  // dimension lines between the house and a selected rectangular zone
  zoneDimLines(z) {
    const hb = houseBounds(this.store.p), b = polyBounds(z.points);
    if (!hb) return;
    if (!encloses(b, hb)) return this.gapLines(b);
    if (!isRect(z.points)) return;
    const midY = (Math.max(b.y0, hb.y0) + Math.min(b.y1, hb.y1)) / 2;
    const midX = (Math.max(b.x0, hb.x0) + Math.min(b.x1, hb.x1)) / 2;
    const lines = [
      [b.x0, midY, hb.x0, midY], [hb.x1, midY, b.x1, midY],
      [midX, b.y0, midX, hb.y0], [midX, hb.y1, midX, b.y1],
    ];
    this.dimLines(lines);
  }

  // dimension lines for something next to the house: clear gap + offset along the house
  gapLines(b) {
    const hb = houseBounds(this.store.p);
    if (!hb) return;
    const [k, g] = gapSide(hb, b);
    if (g < -0.05) return;
    let lines;
    if (k === 'bottom' || k === 'top') {
      const yH = k === 'bottom' ? hb.y1 : hb.y0, yB = k === 'bottom' ? b.y0 : b.y1;
      const mx = (b.x0 + b.x1) / 2, ym = (yH + yB) / 2;
      lines = [[mx, yH, mx, yB], [hb.x0, ym, b.x0, ym]];
    } else {
      const xH = k === 'right' ? hb.x1 : hb.x0, xB = k === 'right' ? b.x0 : b.x1;
      const my = (b.y0 + b.y1) / 2, xm = (xH + xB) / 2;
      lines = [[xH, my, xB, my], [xm, hb.y0, xm, b.y0]];
    }
    this.dimLines(lines);
  }
  dimLines(lines, col = '#1b1f23') {
    const c = this.ctx;
    for (const [x1, y1, x2, y2] of lines) {
      const L = Math.hypot(x2 - x1, y2 - y1);
      if (L < 0.05) continue;
      const neg = x2 < x1 || y2 < y1;
      const X1 = this.sx(x1), Y1 = this.sy(y1), X2 = this.sx(x2), Y2 = this.sy(y2);
      c.strokeStyle = col; c.lineWidth = 1.2; c.setLineDash([]);
      c.beginPath(); c.moveTo(X1, Y1); c.lineTo(X2, Y2);
      const nx = (Y2 - Y1) / (L * this.scale) * 6, ny = -(X2 - X1) / (L * this.scale) * 6;
      for (const [X, Y] of [[X1, Y1], [X2, Y2]]) { c.moveTo(X - nx, Y - ny); c.lineTo(X + nx, Y + ny); }
      c.stroke();
      const txt = (neg ? '−' : '') + num(L) + ' m';
      c.font = '600 12px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const w = c.measureText(txt).width + 10;
      c.fillStyle = col; c.beginPath(); c.roundRect((X1 + X2) / 2 - w / 2, (Y1 + Y2) / 2 - 10, w, 20, 5); c.fill();
      c.fillStyle = '#fff'; c.fillText(txt, (X1 + X2) / 2, (Y1 + Y2) / 2);
    }
  }

  cross(q) {
    const c = this.ctx, X = this.sx(q.x), Y = this.sy(q.y);
    c.strokeStyle = q.snapped ? ACC : '#555'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(X - 8, Y); c.lineTo(X + 8, Y); c.moveTo(X, Y - 8); c.lineTo(X, Y + 8); c.stroke();
    if (q.snapped) { c.beginPath(); c.arc(X, Y, 6, 0, Math.PI * 2); c.stroke(); }
  }
  handle(x, y) {
    const c = this.ctx;
    c.fillStyle = '#fff'; c.strokeStyle = ACC; c.lineWidth = 2;
    c.beginPath(); c.rect(this.sx(x) - 5, this.sy(y) - 5, 10, 10); c.fill(); c.stroke();
  }
  dimLabel(x1, y1, x2, y2, t) {
    const c = this.ctx, L = Math.hypot(x2 - x1, y2 - y1);
    if (L < 0.01) return;
    const nx = -(y2 - y1) / L, ny = (x2 - x1) / L, off = t / 2 + 16 / this.scale;
    const X = this.sx((x1 + x2) / 2 + nx * off), Y = this.sy((y1 + y2) / 2 + ny * off);
    const txt = num(L) + ' m';
    c.font = '600 12px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const w = c.measureText(txt).width + 10;
    c.fillStyle = ACC; c.beginPath(); c.roundRect(X - w / 2, Y - 10, w, 20, 5); c.fill();
    c.fillStyle = '#fff'; c.fillText(txt, X, Y);
  }

  // upper floor under a gable roof: lines where the sloped ceiling is at knee-wall height and where it reaches the flat ceiling
  drawRoofLines() {
    const p = this.store.p, r = p.roof;
    if (!r.on) return;
    const g = roofGeom(p);
    if (!g) return;
    const c = this.ctx, hb = g.hb;
    const line = (off, col, dash, label) => {
      for (const sgn of off ? [-1, 1] : [1]) {
        const v = g.c + sgn * off;
        const [x1, y1, x2, y2] = g.along === 'x' ? [hb.x0, v, hb.x1, v] : [v, hb.y0, v, hb.y1];
        c.strokeStyle = col; c.lineWidth = 1.5; c.setLineDash(dash);
        c.beginPath(); c.moveTo(this.sx(x1), this.sy(y1)); c.lineTo(this.sx(x2), this.sy(y2)); c.stroke(); c.setLineDash([]);
        if (label && this.scale > 12) {
          c.fillStyle = col; c.font = '600 11px system-ui, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'bottom';
          c.fillText(label, this.sx(x1) + 6, this.sy(y1) - 3);
        }
      }
    };
    const off = (hh) => g.a - (hh - r.h0) / g.tan;
    line(0, '#8a6d3b', [12, 4, 2, 4], tr('attic.ridge'));
    if (off(r.flat) > 0.05) line(off(r.flat), '#b5473a', [4, 4], tr('attic.flatLine', { h: numShort(r.flat) }));
    if (off(r.knee) > 0 && off(r.knee) < g.a) line(off(r.knee), '#b5473a', [8, 5], tr('attic.kneeLine', { h: numShort(r.knee) }));
  }
  wallPoly(w, ext) {
    const u = dir(w), n = { x: -u.y, y: u.x }, h = w.t / 2;
    const a = { x: w.x1 - u.x * ext, y: w.y1 - u.y * ext }, b = { x: w.x2 + u.x * ext, y: w.y2 + u.y * ext };
    return [[a.x + n.x * h, a.y + n.y * h], [b.x + n.x * h, b.y + n.y * h], [b.x - n.x * h, b.y - n.y * h], [a.x - n.x * h, a.y - n.y * h]];
  }
  drawWall(w, selected) {
    const c = this.ctx, kind = w.kind || 'wall';
    if (len(w) < 0.005) return;
    const pts = this.wallPoly(w, kind === 'wall' ? w.t / 2 : 0);
    c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(this.sx(x), this.sy(y)) : c.moveTo(this.sx(x), this.sy(y)))); c.closePath();
    c.fillStyle = selected ? ACC : kind === 'fence' && w.color ? w.color : WALL_KINDS[kind].color2d;
    if (kind === 'fence') {
      c.fill();
      const L = len(w), u = dir(w), n = Math.max(1, Math.ceil(L / 2));
      for (let i = 0; i <= n; i++) { const x = w.x1 + u.x * (L / n) * i, y = w.y1 + u.y * (L / n) * i; c.fillRect(this.sx(x) - 3, this.sy(y) - 3, 6, 6); }
    } else if (kind === 'hedge') {
      c.globalAlpha *= 0.85; c.fill(); c.globalAlpha = Math.min(1, c.globalAlpha / 0.85);
    } else c.fill();
  }
  drawOpening(o, selected) {
    const c = this.ctx, w = this.store.p.walls.find((w) => w.id === o.wallId);
    if (!w) return;
    const u = dir(w), n = { x: -u.y, y: u.x }, h = w.t / 2 + 0.005;
    const a = { x: w.x1 + u.x * (o.offset - o.w / 2), y: w.y1 + u.y * (o.offset - o.w / 2) };
    const b = { x: w.x1 + u.x * (o.offset + o.w / 2), y: w.y1 + u.y * (o.offset + o.w / 2) };
    const P = (p, k) => [this.sx(p.x + n.x * k), this.sy(p.y + n.y * k)];
    // clear the wall
    c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--plan-bg').trim() || '#fbfaf7';
    c.beginPath(); c.moveTo(...P(a, h)); c.lineTo(...P(b, h)); c.lineTo(...P(b, -h)); c.lineTo(...P(a, -h)); c.closePath(); c.fill();
    const col = selected ? ACC : '#2b2f33';
    c.strokeStyle = col; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(...P(a, h)); c.lineTo(...P(a, -h)); c.moveTo(...P(b, h)); c.lineTo(...P(b, -h)); c.stroke();
    if (o.type === 'window') {
      c.strokeStyle = selected ? ACC : '#4d9cc4'; c.lineWidth = 2;
      c.beginPath(); for (const k of [-h * 0.25, h * 0.25]) { c.moveTo(...P(a, k)); c.lineTo(...P(b, k)); } c.stroke();
    } else if (o.type === 'slide') {
      c.strokeStyle = selected ? ACC : '#4d9cc4'; c.lineWidth = 2;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      c.beginPath(); c.moveTo(...P(a, h * 0.3)); c.lineTo(...P({ x: mid.x + u.x * 0.1, y: mid.y + u.y * 0.1 }, h * 0.3));
      c.moveTo(...P({ x: mid.x - u.x * 0.1, y: mid.y - u.y * 0.1 }, -h * 0.3)); c.lineTo(...P(b, -h * 0.3)); c.stroke();
    } else if (o.type === 'gap') {
      c.setLineDash([4, 3]); c.strokeStyle = col; c.lineWidth = 1;
      c.beginPath(); c.moveTo(...P(a, 0)); c.lineTo(...P(b, 0)); c.stroke(); c.setLineDash([]);
    } else {
      const hinge = o.hinge ? b : a, other = o.hinge ? a : b, s = o.swing ? -1 : 1;
      const tip = { x: hinge.x + n.x * s * o.w, y: hinge.y + n.y * s * o.w };
      c.strokeStyle = col; c.lineWidth = 2;
      c.beginPath(); c.moveTo(this.sx(hinge.x), this.sy(hinge.y)); c.lineTo(this.sx(tip.x), this.sy(tip.y)); c.stroke();
      const a1 = Math.atan2(tip.y - hinge.y, tip.x - hinge.x), a2 = Math.atan2(other.y - hinge.y, other.x - hinge.x);
      let diff = a2 - a1; while (diff > Math.PI) diff -= 2 * Math.PI; while (diff < -Math.PI) diff += 2 * Math.PI;
      c.lineWidth = 1; c.beginPath(); c.arc(this.sx(hinge.x), this.sy(hinge.y), o.w * this.scale, a1, a1 + diff, diff < 0); c.stroke();
    }
  }
  drawItem(it, selected) {
    const c = this.ctx, def = CATALOG_BY[it.type] || {};
    const X = this.sx(it.x), Y = this.sy(it.y), w = it.w * this.scale, d = it.d * this.scale;
    c.save();
    c.translate(X, Y); c.rotate((it.rot * Math.PI) / 180);
    c.fillStyle = (def.color2d && (!it.color || it.color.toLowerCase() === '#ffffff') ? def.color2d : it.color) || '#999';
    c.strokeStyle = selected ? ACC : 'rgba(0,0,0,.55)';
    c.lineWidth = selected ? 2.5 : 1;
    if ((it.elev || 0) >= 1.2) c.setLineDash([5, 3]);
    if (it.type === 'pool') {
      const e = (it.edge ?? 0.3) * this.scale, r = (it.radius ?? 0) * this.scale;
      poolPath(c, w + 2 * e, d + 2 * e, it.shape, r + e); c.fillStyle = '#d9d4c8'; c.fill(); c.stroke();
      poolPath(c, w, d, it.shape, r); c.fillStyle = it.color || '#4fa3d9'; c.fill(); c.stroke();
      if (it.cover && it.cover !== 'none') {
        // enclosure / roller cover outline
        c.setLineDash([6, 4]); c.strokeStyle = '#6b7580'; c.lineWidth = 1.5;
        if (it.cover === 'slats') {
          for (let i = 1; i < 12; i++) { const yy = -d / 2 + (d * i) / 12, xx = -w / 2 + (w * i) / 12; c.beginPath(); if (it.w > it.d) { c.moveTo(xx, -d / 2); c.lineTo(xx, d / 2); } else { c.moveTo(-w / 2, yy); c.lineTo(w / 2, yy); } c.stroke(); }
        } else c.strokeRect(-w / 2 - e, -d / 2 - e, w + 2 * e, d + 2 * e);
      }
      c.setLineDash([]);
      c.restore();
      if (this.scale > 12) {
        c.font = '600 12px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff';
        c.fillText(tr('pool.label', { w: numShort(it.w), d: numShort(it.d) }), X, Y);
      }
      return;
    }
    c.beginPath();
    if (def.round) c.ellipse(0, 0, w / 2, d / 2, 0, 0, Math.PI * 2);
    else if (def.shape === 'L') {
      const k = def.leg(it) * this.scale;
      if (it.side === 'right') c.scale(-1, 1);
      c.moveTo(-w / 2, -d / 2); c.lineTo(w / 2, -d / 2); c.lineTo(w / 2, -d / 2 + k); c.lineTo(-w / 2 + k, -d / 2 + k); c.lineTo(-w / 2 + k, d / 2); c.lineTo(-w / 2, d / 2); c.closePath();
    }
    else if (def.shape === 'diag') {
      const k = def.leg(it) * this.scale;
      c.moveTo(-w / 2, -d / 2); c.lineTo(w / 2, -d / 2); c.lineTo(w / 2, -d / 2 + k); c.lineTo(-w / 2 + k, d / 2); c.lineTo(-w / 2, d / 2); c.closePath();
    }
    else if (def.shape === 'quarter') { c.moveTo(-w / 2, -d / 2); c.lineTo(w / 2, -d / 2); c.ellipse(-w / 2, -d / 2, w, d, 0, 0, Math.PI / 2); c.closePath(); }
    else c.rect(-w / 2, -d / 2, w, d);
    c.globalAlpha *= (it.elev || 0) >= 1.2 ? 0.35 : it.type === 'rug' ? 0.6 : 0.9;
    c.fill();
    c.globalAlpha = 1;
    c.stroke();
    c.setLineDash([]);
    if (it.type === 'stairs') {
      // tread lines and an arrow pointing up the stairs (towards the back)
      const G = stairGeom(it), k = this.scale, sd = G.sd * k, z0 = G.z0 * k;
      c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 1; c.setLineDash(it.style === 'open' ? [4, 3] : []);
      c.beginPath();
      for (let i = 1; i < G.ns; i++) { const y = z0 - sd * i; c.moveTo(-w / 2, y); c.lineTo(w / 2, y); }
      if (G.nw) { c.moveTo(-w / 2, z0); c.lineTo(w / 2, z0); }
      for (const pts of G.winders) { c.moveTo(pts[0][0] * k, pts[0][1] * k); c.lineTo(pts[1][0] * k, pts[1][1] * k); }
      c.stroke(); c.setLineDash([]);
      // walking line: round the turn, then straight up
      c.strokeStyle = '#1b1f23'; c.lineWidth = 1.5; c.beginPath();
      if (G.nw) {
        const P = G.pivot, sx = P[0] > 0 ? 1 : -1, r = (w / 2);
        c.moveTo(P[0] * k, z0 + r);
        c.arc(P[0] * k, z0, r, Math.PI / 2, sx > 0 ? Math.PI : 0, sx < 0);
      } else c.moveTo(0, d / 2 - sd * 0.5);
      c.lineTo(0, -d / 2 + sd * 0.6);
      c.moveTo(-Math.min(6, w * 0.2), -d / 2 + sd * 0.6 + 7); c.lineTo(0, -d / 2 + sd * 0.6); c.lineTo(Math.min(6, w * 0.2), -d / 2 + sd * 0.6 + 7);
      c.stroke();
      if (it.hole && it.hole < it.d && this.store.level) {
        c.setLineDash([6, 4]); c.strokeStyle = '#b5473a'; c.strokeRect(-w / 2, -d / 2, w, it.hole * k); c.setLineDash([]);
      }
    } else
    if (it.type === 'garage') {
      // gate on the front edge, ridge line for a gable roof
      c.strokeStyle = selected ? ACC : '#2b2f33'; c.lineWidth = Math.max(3, Math.min(6, d * 0.06));
      c.beginPath();
      for (const gt of garageGates(it)) { const x = gt.x * this.scale, gw = gt.gw * this.scale; c.moveTo(x - gw / 2, d / 2); c.lineTo(x + gw / 2, d / 2); }
      c.stroke();
      c.lineWidth = 1; c.setLineDash([6, 4]); c.strokeStyle = 'rgba(0,0,0,.35)';
      if (it.roof === 'gable') { c.beginPath(); c.moveTo(0, -d / 2); c.lineTo(0, d / 2); c.stroke(); }
      c.setLineDash([]);
    } else
    // back edge marker
    if (!def.round && it.type !== 'rug') {
      c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = Math.max(1.5, Math.min(4, d * 0.08));
      c.beginPath(); c.moveTo(-w / 2, -d / 2); c.lineTo(w / 2, -d / 2); c.stroke();
    }
    c.restore();
    // label, always upright
    const a = (it.rot * Math.PI) / 180;
    const bw = Math.abs(w * Math.cos(a)) + Math.abs(d * Math.sin(a)), bh = Math.abs(w * Math.sin(a)) + Math.abs(d * Math.cos(a));
    if (!def.round && bw > 40 && bh > 16 && this.scale > 25) {
      c.font = '11px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      let txt = def.name || it.type;
      while (txt.length > 3 && c.measureText(txt).width > bw - 8) txt = txt.slice(0, -2) + '…';
      if (c.measureText(txt).width < bw - 4) { c.fillStyle = 'rgba(0,0,0,.75)'; c.fillText(txt, X, Y); }
    }
    c.save();
    c.restore();
  }
}

export { itemCorners };
