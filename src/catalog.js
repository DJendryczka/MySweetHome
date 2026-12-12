// Furniture and yard object library.
// Every item is built in local coordinates: centered on x/z, standing on y=0,
// width along x (w), depth along z (d), height (h). The "back" of an item is at -z.
import * as THREE from 'three';
import { t } from './i18n.js';
import { modelInstance } from './models.js';

const cache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!cache.has(key)) cache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...opts }));
  return cache.get(key);
}
export const GLASS = new THREE.MeshStandardMaterial({
  color: 0x9fd0e6, transparent: true, opacity: 0.35, roughness: 0.05, depthWrite: false,
});

function B(g, w, h, d, x, y, z, color) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.005), Math.max(h, 0.005), Math.max(d, 0.005)),
    typeof color === 'string' ? mat(color) : color);
  m.position.set(x, y + h / 2, z);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}
function Cyl(g, rt, rb, h, x, y, z, color, seg = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), typeof color === 'string' ? mat(color) : color);
  m.position.set(x, y + h / 2, z);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}
function legs(g, w, d, h, color, t = 0.04, inset = 0.03) {
  const xs = w / 2 - inset - t / 2, zs = d / 2 - inset - t / 2;
  for (const [x, z] of [[-xs, -zs], [xs, -zs], [-xs, zs], [xs, zs]]) B(g, t, h, t, x, 0, z, color);
}

const CAB = '#ece8df', TOP = '#3a3a3a', DARKWOOD = '#5a3e2a', WHITE = '#f7f7f5';
// soft, rounded foliage: a few lumpy spheres (deterministic per item, so it doesn't change on every redraw)
const LEAF = new Map();
function foliage(g, w, d, h, y0, color, seed = 1) {
  if (!LEAF.has(color)) LEAF.set(color, new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  const m = LEAF.get(color);
  let sd = 0;
  for (const ch of String(seed)) sd = (sd * 31 + ch.charCodeAt(0)) % 9973;
  const rnd = () => ((sd = (sd * 9301 + 49297) % 233280) / 233280);
  const lump = (rx, ry, rz, x, y, z) => {
    const geo = new THREE.SphereGeometry(1, 22, 16), pos = geo.attributes.position, ph = rnd() * 6;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const k = 1 + 0.06 * Math.sin(vx * 5 + ph) * Math.sin(vy * 4 + ph * 0.7) + 0.04 * Math.sin(vz * 7 - ph);
      pos.setXYZ(i, vx * k, vy * k, vz * k);
    }
    geo.computeVertexNormals();
    const o = new THREE.Mesh(geo, m);
    o.scale.set(rx, ry, rz); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true;
    g.add(o);
  };
  const rx = w / 2, ry = h / 2, rz = d / 2;
  lump(rx * 0.8, ry * 0.85, rz * 0.8, 0, y0 + ry * 0.95, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rnd(), s = 0.45 + rnd() * 0.15;
    lump(rx * s, ry * (0.5 + rnd() * 0.2), rz * s, Math.cos(a) * rx * 0.45, y0 + ry * (0.6 + rnd() * 0.5), Math.sin(a) * rz * 0.45);
  }
}

// stairs: n risers; with a turn, the first nw steps are winders in a w×w square at the bottom (front, +z)
export function stairGeom(it) {
  const { w, d } = it, h = it.h || 2.5;
  const n = Math.max(3, Math.round(h / 0.18)), rise = h / n;
  const turn = it.turn === 'left' || it.turn === 'right' ? it.turn : null;
  const nw = turn ? Math.max(2, Math.min(4, Math.round(it.winders || 3))) : 0;
  const q = turn ? Math.min(w, d * 0.6) : 0, z0 = d / 2 - q, ns = n - nw, sd = (z0 + d / 2) / ns;
  const winders = [];
  let pivot = null;
  if (turn) {
    const s = turn === 'right' ? 1 : -1, P = [s * w / 2, z0];
    pivot = P;
    const hit = (f) => {
      const dx = -s * Math.sin(f), dz = Math.cos(f);
      const t1 = Math.abs(dx) > 1e-9 ? w / Math.abs(dx) : Infinity, t2 = dz > 1e-9 ? q / dz : Infinity, t = Math.min(t1, t2);
      return [P[0] + dx * t, P[1] + dz * t];
    };
    const fc = Math.atan2(w, q); // direction of the far corner
    for (let k = 0; k < nw; k++) {
      const fa = (k * Math.PI) / 2 / nw, fb = ((k + 1) * Math.PI) / 2 / nw, pts = [P, hit(fa)];
      if (fa < fc && fc < fb) pts.push([-s * w / 2, z0 + q]);
      pts.push(hit(fb));
      winders.push(pts);
    }
  }
  return { n, rise, nw, ns, z0, sd, q, winders, pivot };
}

// outdoor lounge furniture: woven frame (horizontal bands), thick seat and back cushions, a few pillows
function lounge(g, it, w, d, corner) {
  const frame = it.color || '#6b5a48', band = shade(frame, 0.8), cush = it.color2 || '#9a9893', h = it.h || 0.75;
  const sh = 0.3, bt = 0.16, arm = 0.14, ah = 0.6;
  const woven = (bw, bh, bd, x, y, z, alongX) => {
    B(g, bw, bh, bd, x, y, z, frame);
    for (let yy = y + 0.05; yy < y + bh - 0.02; yy += 0.07) B(g, alongX ? bw + 0.004 : bw + 0.004, 0.018, alongX ? bd + 0.004 : bd + 0.004, x, yy, z, band);
  };
  const seat = (sw, sd, x, z) => { // cushion with a small gap between pieces
    const n = Math.max(1, Math.round(sw / 0.75)), pw = sw / n;
    for (let i = 0; i < n; i++) B(g, pw - 0.02, 0.13, sd - 0.02, x - sw / 2 + pw * (i + 0.5), sh, z, cush);
  };
  const pil = [['#f1eee8', 0.12], ['#3d3f44', 0.6], ['#f1eee8', 1.1]];
  if (!corner) {
    const single = w < 1.2;
    woven(w, sh, d, 0, 0, 0, true);                         // base
    woven(w, h - sh, bt, 0, sh, -d / 2 + bt / 2, true);       // back
    for (const x of [-1, 1]) woven(arm, ah - sh, d, x * (w / 2 - arm / 2), sh, 0, false); // arms
    const sw = w - 2 * arm, sd = d - bt;
    seat(sw, sd, 0, bt / 2);
    const n = Math.max(1, Math.round(sw / 0.75)), pw = sw / n;
    for (let i = 0; i < n; i++) {
      const m = B(g, pw - 0.04, h - sh - 0.08, 0.14, -sw / 2 + pw * (i + 0.5), sh + 0.13, -d / 2 + bt + 0.07, cush); m.rotation.x = -0.12;
    }
    if (!single) for (const [c, f] of pil.slice(0, Math.min(3, n + 1))) {
      const x = -sw / 2 + sw * (f / 1.2);
      const p = B(g, 0.4, 0.4, 0.12, Math.max(-sw / 2 + 0.25, Math.min(sw / 2 - 0.25, x)), sh + 0.13, -d / 2 + bt + 0.2, c); p.rotation.x = -0.25;
    }
    return;
  }
  // corner: long part along the back, the other along the left side (mirrored for the right)
  const k = CATALOG_BY['garden-corner'].leg(it);
  woven(w, sh, k, 0, 0, -d / 2 + k / 2, true);
  woven(k, sh, d - k, -w / 2 + k / 2, 0, k / 2, false);
  woven(w, h - sh, bt, 0, sh, -d / 2 + bt / 2, true);
  woven(bt, h - sh, d - bt, -w / 2 + bt / 2, sh, bt / 2, false);
  woven(arm, ah - sh, k, w / 2 - arm / 2, sh, -d / 2 + k / 2, false);
  woven(k, ah - sh, arm, -w / 2 + k / 2, sh, d / 2 - arm / 2, true);
  seat(w - bt - arm, k - bt, -w / 2 + bt + (w - bt - arm) / 2, -d / 2 + bt + (k - bt) / 2);
  const sl = d - k - arm, n2 = Math.max(1, Math.round(sl / 0.75)), pl = sl / n2;
  for (let i = 0; i < n2; i++) B(g, k - bt - 0.02, 0.13, pl - 0.02, -w / 2 + bt + (k - bt) / 2, sh, -d / 2 + k + pl * (i + 0.5), cush);
  const lw = w - bt - arm, nb = Math.max(1, Math.round(lw / 0.75)), bw = lw / nb;
  for (let i = 0; i < nb; i++) { const m = B(g, bw - 0.04, h - sh - 0.08, 0.14, -w / 2 + bt + bw * (i + 0.5), sh + 0.13, -d / 2 + bt + 0.07, cush); m.rotation.x = -0.12; }
  const ls = d - bt - arm - k + bt, ns = Math.max(1, Math.round((d - k - arm) / 0.75)), sp = (d - k - arm) / ns;
  for (let i = 0; i < ns; i++) { const m = B(g, 0.14, h - sh - 0.08, sp - 0.04, -w / 2 + bt + 0.07, sh + 0.13, -d / 2 + k + sp * (i + 0.5), cush); m.rotation.z = 0.12; }
  void ls;
  for (const [c, x, z] of [['#f1eee8', -w / 2 + 0.45, -d / 2 + bt + 0.2], ['#3d3f44', 0, -d / 2 + bt + 0.2], ['#f1eee8', -w / 2 + bt + 0.2, d / 2 - arm - 0.35]]) {
    const p = B(g, 0.4, 0.4, 0.12, x, sh + 0.13, z, c); p.rotation.x = -0.25;
  }
}

// flames: glowing cones and a warm light
const FLAME = new THREE.MeshStandardMaterial({ color: 0xffa040, emissive: 0xff5a00, emissiveIntensity: 1.6 });
const FLAME_CORE = new THREE.MeshStandardMaterial({ color: 0xfff1a0, emissive: 0xffc240, emissiveIntensity: 1.8 });
function fire(g, x, y, z, width, height) {
  const n = Math.max(3, Math.round(width / 0.09));
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1) - 0.5, hh = height * (0.55 + 0.45 * Math.cos(f * Math.PI)) * (0.8 + ((i * 37) % 10) / 40);
    const c = new THREE.Mesh(new THREE.ConeGeometry(width / n * 0.7, hh, 8), FLAME);
    c.position.set(x + f * width, y + hh / 2, z); g.add(c);
    const k = new THREE.Mesh(new THREE.ConeGeometry(width / n * 0.35, hh * 0.6, 8), FLAME_CORE);
    k.position.set(x + f * width, y + hh * 0.3, z + 0.01); g.add(k);
  }
  const light = new THREE.PointLight(0xff8a3c, 2.2, 5, 1.6);
  light.position.set(x, y + height * 0.5, z + 0.35); g.add(light);
}
export const FIRE_STYLES = { modern: 0, classic: 0, stove: 0 };
export const FIRE_DEFAULTS = {
  modern: { w: 1.4, d: 0.45, h: 2.5, color: '#dcd8d1' },
  classic: { w: 1.6, d: 0.6, h: 2.5, color: '#9b4a2c' },
  stove: { w: 0.55, d: 0.5, h: 2.5, color: '#232323' },
};
export const BUSH_STYLES = { natural: 0, ball: 0 };
for (const k of Object.keys(BUSH_STYLES)) Object.defineProperty(BUSH_STYLES, k, { get: () => t('bush.' + k), enumerable: true, configurable: true });
export const HEDGE_STYLES = { round: 0, square: 0 };
for (const k of Object.keys(HEDGE_STYLES)) Object.defineProperty(HEDGE_STYLES, k, { get: () => t('hedge.' + k), enumerable: true, configurable: true });
const shade = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
const GLASS_2SIDED = GLASS.clone(); GLASS_2SIDED.side = THREE.DoubleSide;
// quarter-round outline: corner at back-left (-w/2, -d/2), rounded towards the front-right; inset in metres.
// Shape y is -z, so after rotating -90° around x it lies on the floor the right way round.
export function quarterShape(w, d, inset = 0) {
  const s = new THREE.Shape(), x0 = -w / 2 + inset, z0 = -d / 2 + inset, rx = Math.max(0.05, w - 2 * inset), rz = Math.max(0.05, d - 2 * inset);
  s.moveTo(x0, -z0);
  s.lineTo(x0 + rx, -z0);
  s.absellipse(x0, -z0, rx, rz, 0, -Math.PI / 2, true, 0);
  s.lineTo(x0, -z0);
  return s;
}

function seat(g, { w, d, h, color }) {
  const sh = Math.min(0.42, h * 0.5);
  B(g, w, sh, d, 0, 0, 0, color);
  B(g, w, h - sh, 0.18, 0, sh, -d / 2 + 0.09, color);
  if (w > 0.6) {
    B(g, 0.14, 0.2, d - 0.18, -w / 2 + 0.07, sh, 0.09, color);
    B(g, 0.14, 0.2, d - 0.18, w / 2 - 0.07, sh, 0.09, color);
  }
}
function counter(g, { w, d, h, color }) {
  B(g, w, h - 0.04, d, 0, 0, 0, color);
  B(g, w + 0.01, 0.04, d + 0.01, 0, h - 0.04, 0, TOP);
}
function table(g, { w, d, h, color }) {
  B(g, w, 0.04, d, 0, h - 0.04, 0, color);
  legs(g, w, d, h - 0.04, DARKWOOD, 0.05);
}

export const CATALOG = [
  // ---- inside ----
  { type: 'sofa', name: 'Sofa', cat: 'in', w: 2.0, d: 0.9, h: 0.85, color: '#677788', build: seat },
  { type: 'armchair', name: 'Fotel', cat: 'in', w: 0.85, d: 0.85, h: 0.85, color: '#677788', build: seat },
  {
    type: 'bed', name: 'Łóżko podwójne', cat: 'in', w: 1.6, d: 2.0, h: 0.56, color: '#9fb3c8',
    build(g, { w, d, color }) {
      B(g, w, 0.4, d, 0, 0, 0, '#c8bfb2');
      B(g, w - 0.04, 0.14, d - 0.04, 0, 0.4, 0, WHITE);
      B(g, w, 1.0, 0.08, 0, 0, -d / 2 + 0.04, '#8f7b66');
      const pw = w > 1.2 ? (w - 0.2) / 2 : w - 0.2;
      for (const x of (w > 1.2 ? [-(pw / 2 + 0.05), pw / 2 + 0.05] : [0])) B(g, pw, 0.1, 0.4, x, 0.54, -d / 2 + 0.32, '#e6e9ef');
      B(g, w - 0.02, 0.04, d * 0.62, 0, 0.54, d / 2 - d * 0.31, color);
    },
  },
  {
    type: 'bed-single', name: 'Łóżko pojedyncze', cat: 'in', w: 0.9, d: 2.0, h: 0.56, color: '#b5c7a3',
    build(g, it) { CATALOG_BY.bed.build(g, it); },
  },
  {
    type: 'nightstand', name: 'Szafka nocna', cat: 'in', w: 0.45, d: 0.4, h: 0.5, color: '#9a6a45',
    build(g, { w, d, h, color }) { B(g, w, h, d, 0, 0, 0, color); B(g, w * 0.7, 0.02, 0.01, 0, h * 0.6, d / 2, DARKWOOD); },
  },
  {
    type: 'wardrobe', name: 'Szafa', cat: 'in', w: 1.2, d: 0.6, h: 2.2, color: '#d9d3c8',
    build(g, { w, d, h, color }) {
      B(g, w, h, d, 0, 0, 0, color);
      const n = Math.max(1, Math.round(w / 0.6));
      for (let i = 1; i < n; i++) B(g, 0.01, h - 0.1, 0.01, -w / 2 + (w / n) * i, 0.05, d / 2, '#a9a297');
    },
  },
  {
    type: 'dresser', name: 'Komoda', cat: 'in', w: 1.0, d: 0.45, h: 0.8, color: '#9a6a45',
    build(g, { w, d, h, color }) {
      B(g, w, h, d, 0, 0, 0, color);
      for (let i = 1; i < 3; i++) B(g, w - 0.04, 0.01, 0.01, 0, (h / 3) * i, d / 2, DARKWOOD);
    },
  },
  {
    type: 'bookshelf', name: 'Regał', cat: 'in', w: 0.8, d: 0.3, h: 2.0, color: '#b08865',
    build(g, { w, d, h, color }) {
      B(g, 0.03, h, d, -w / 2 + 0.015, 0, 0, color); B(g, 0.03, h, d, w / 2 - 0.015, 0, 0, color);
      B(g, w, h, 0.02, 0, 0, -d / 2 + 0.01, color);
      const n = Math.max(2, Math.round(h / 0.38));
      for (let i = 0; i <= n; i++) B(g, w, 0.025, d, 0, Math.min(i * (h / n), h - 0.025), 0, color);
    },
  },
  { type: 'table', name: 'Stół', cat: 'in', w: 1.6, d: 0.9, h: 0.75, color: '#9a6a45', build: table },
  {
    type: 'chair', name: 'Krzesło', cat: 'in', w: 0.45, d: 0.45, h: 0.9, color: '#9a6a45',
    build(g, { w, d, h, color }) {
      B(g, w, 0.04, d, 0, 0.43, 0, color);
      legs(g, w, d, 0.43, DARKWOOD, 0.035, 0.01);
      B(g, w, h - 0.47, 0.04, 0, 0.47, -d / 2 + 0.02, color);
    },
  },
  { type: 'desk', name: 'Biurko', cat: 'in', w: 1.2, d: 0.6, h: 0.75, color: '#e0dbd2', build: table },
  { type: 'coffee-table', name: 'Stolik kawowy', cat: 'in', w: 1.0, d: 0.6, h: 0.44, color: '#9a6a45', build: table },
  {
    type: 'tv-bench', name: 'Szafka RTV', cat: 'in', w: 1.6, d: 0.4, h: 0.5, color: '#3d3a36',
    build(g, { w, d, h, color }) { B(g, w, h - 0.08, d, 0, 0.08, 0, color); legs(g, w, d, 0.08, '#222', 0.03); },
  },
  {
    type: 'tv', name: 'Telewizor', cat: 'in', w: 1.2, d: 0.08, h: 0.7, color: '#111111', elev: 0.6,
    build(g, { w, d, h, color }) { B(g, w, h, Math.min(d, 0.05), 0, 0, 0, color); },
  },
  {
    type: 'rug', name: 'Dywan', cat: 'in', w: 2.0, d: 1.4, h: 0.01, color: '#b7a68e',
    build(g, { w, d, color }) { const m = B(g, w, 0.01, d, 0, 0.005, 0, color); m.castShadow = false; },
  },
  {
    type: 'plant', name: 'Roślina', cat: 'in', w: 0.45, d: 0.45, h: 1.1, color: '#3f7d3a', round: true,
    build(g, { w, h, color }) {
      Cyl(g, w * 0.36, w * 0.27, h * 0.32, 0, 0, 0, '#a0522d');
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(w * 0.9, 1), new THREE.MeshStandardMaterial({ color, flatShading: true }));
      m.position.y = h * 0.62; m.scale.y = (h * 0.7) / (w * 1.8); m.castShadow = true; g.add(m);
    },
  },
  { type: 'counter', name: 'Szafka kuchenna', cat: 'in', w: 0.6, d: 0.6, h: 0.9, color: CAB, build: counter },
  {
    type: 'sink-counter', name: 'Zlewozmywak', cat: 'in', w: 0.8, d: 0.6, h: 0.9, color: CAB,
    build(g, it) { counter(g, it); B(g, it.w * 0.7, 0.01, it.d * 0.6, 0, it.h, 0, '#b8bdc1'); },
  },
  {
    type: 'stove-counter', name: 'Kuchenka', cat: 'in', w: 0.6, d: 0.6, h: 0.9, color: CAB,
    build(g, it) {
      counter(g, it);
      const s = Math.min(it.w, it.d) * 0.85;
      B(g, s, 0.01, s, 0, it.h, 0, '#151515');
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) Cyl(g, s * 0.16, s * 0.16, 0.006, x * s * 0.24, it.h + 0.01, z * s * 0.24, '#555');
    },
  },
  {
    type: 'tall-cabinet', name: 'Słupek kuchenny', cat: 'in', w: 0.6, d: 0.6, h: 2.15, color: CAB,
    build(g, { w, d, h, color }) { B(g, w, h, d, 0, 0, 0, color); B(g, w - 0.02, 0.01, 0.01, 0, h * 0.42, d / 2, '#bdb7ab'); },
  },
  {
    type: 'wall-cabinet', name: 'Szafka wisząca', cat: 'in', w: 0.6, d: 0.35, h: 0.7, color: CAB, elev: 1.45,
    build(g, { w, d, h, color }) { B(g, w, h, d, 0, 0, 0, color); },
  },
  {
    type: 'fridge', name: 'Lodówka', cat: 'in', w: 0.6, d: 0.65, h: 1.85, color: '#e8eaec',
    build(g, { w, d, h, color }) { B(g, w, h, d, 0, 0, 0, color); B(g, w - 0.02, 0.01, 0.01, 0, h * 0.62, d / 2, '#c2c6ca'); },
  },
  { type: 'island', name: 'Wyspa kuchenna', cat: 'in', w: 1.6, d: 0.9, h: 0.9, color: CAB, build: counter },
  {
    type: 'toilet', name: 'WC', cat: 'in', w: 0.4, d: 0.65, h: 0.8, color: WHITE,
    build(g, { w, d, h, color }) {
      B(g, w, h, 0.18, 0, h * 0.35, -d / 2 + 0.09, color);
      const bowl = Cyl(g, w / 2, w * 0.4, 0.4, 0, 0, 0.05, color);
      bowl.scale.z = (d - 0.18) / w;
    },
  },
  {
    type: 'vanity', name: 'Umywalka z szafką', cat: 'in', w: 0.8, d: 0.5, h: 0.85, color: CAB,
    build(g, { w, d, h, color }) {
      B(g, w, h, d, 0, 0, 0, color);
      const n = w > 1.1 ? 2 : 1;
      for (let i = 0; i < n; i++) B(g, Math.min(0.5, w / n - 0.1), 0.03, d * 0.7, -w / 2 + (w / n) * (i + 0.5), h, 0, WHITE);
      B(g, Math.min(w, 1.2), 0.8, 0.01, 0, h + 0.25, -d / 2 + 0.005, '#cfdde4');
    },
  },
  {
    type: 'bathtub', name: 'Wanna', cat: 'in', w: 1.7, d: 0.75, h: 0.55, color: WHITE,
    build(g, { w, d, h, color }) {
      B(g, w, h, d, 0, 0, 0, color);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.01, 40), mat('#cfe3ea'));
      m.scale.set(w / 2 - 0.08, 1, d / 2 - 0.08); m.position.y = h + 0.005; g.add(m);
    },
  },
  {
    type: 'shower', name: 'Prysznic', cat: 'in', w: 0.9, d: 0.9, h: 2.0, color: WHITE,
    build(g, { w, d, h, color }) {
      B(g, w, 0.06, d, 0, 0, 0, color);
      const a = B(g, w, h - 0.06, 0.01, 0, 0.06, d / 2, GLASS); a.castShadow = false;
      const b = B(g, 0.01, h - 0.06, d, w / 2, 0.06, 0, GLASS); b.castShadow = false;
    },
  },
  {
    type: 'washer', name: 'Pralka', cat: 'in', w: 0.6, d: 0.6, h: 0.85, color: WHITE,
    build(g, { w, d, h, color }) {
      B(g, w, h, d, 0, 0, 0, color);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.3, w * 0.3, 0.02, 32), mat('#9aa3ab'));
      c.rotation.x = Math.PI / 2; c.position.set(0, h * 0.45, d / 2); g.add(c);
    },
  },
  {
    type: 'stairs', name: 'Schody', cat: 'in', w: 0.9, d: 3.0, h: 2.5, color: '#b08865',
    props: { style: 'solid', railing: 'none' },
    build(g, it) {
      const { w, d, h, color } = it, G = stairGeom(it);
      const { n, rise, nw, z0, sd, ns } = G, open = it.style === 'open', tt = 0.045, sw = 0.06, sh = 0.26;
      // straight flight: steps go up towards the back (-z)
      for (let i = 0; i < ns; i++) {
        const top = rise * (nw + i + 1), z = z0 - sd * (i + 0.5);
        if (open) B(g, w - 2 * sw, tt, sd * 1.08, 0, top - tt, z, color);
        else B(g, w, top, sd, 0, 0, z, color);
      }
      // winders: a quarter turn at the bottom, fanning round the newel post
      G.winders.forEach((pts, k) => {
        const top = rise * (k + 1), dep = open ? tt : top;
        const m = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: dep, bevelEnabled: false }), mat(color));
        m.rotation.x = -Math.PI / 2; m.position.y = top - dep; m.castShadow = m.receiveShadow = true; g.add(m);
      });
      const y0 = rise * nw, fl = z0 + d / 2; // flight starts at height y0 and runs from z0 to the top end (-d/2)
      if (open) {
        const L = Math.hypot(fl, h - y0), ang = Math.atan2(h - y0, fl);
        for (const x of [-(w / 2 - sw / 2), w / 2 - sw / 2]) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, L), mat(color));
          m.rotation.x = ang; m.position.set(x, (y0 + h) / 2 - sh * 0.35, (z0 - d / 2) / 2); m.castShadow = m.receiveShadow = true; g.add(m);
        }
      }
      if (nw) {
        const P = G.pivot, sx = P[0] > 0 ? 1 : -1;
        B(g, 0.09, y0 + 1.0, 0.09, P[0] - sx * 0.045, 0, P[1] + 0.045, color);
        if (open) {
          // stringers carrying the winders: along the outer side and the front, like the straight flight's
          // the outer stringer carries on down past the turn to the floor (treads housed in it)
          const slope = (h - y0) / fl, xo = -sx * (w / 2 - sw / 2), yAt = (z) => y0 - sh * 0.35 + (z0 - z) * slope;
          const zEnd = Math.min(z0 + G.q - sw / 2, z0 + (y0 - sh * 0.35 - sh * 0.5) / slope);
          if (zEnd > z0 + 0.05) {
            const za = z0 - 0.03, Lb = Math.hypot(zEnd - za, yAt(za) - yAt(zEnd));
            const m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, Lb), mat(color));
            m.rotation.x = Math.atan2(h - y0, fl); m.position.set(xo, (yAt(za) + yAt(zEnd)) / 2, (za + zEnd) / 2);
            m.castShadow = m.receiveShadow = true; g.add(m);
          }
        }
      }
      // railing: left / right when walking up, along the straight flight
      const sides = { left: [-1], right: [1], both: [-1, 1] }[it.railing] || [];
      // under a floor opening the railing stops at the opening's edge; upstairs a level railing round the opening takes over
      const zTop = it.hole && it.hole < d - 0.05 ? Math.min(z0 - 0.3, -d / 2 + it.hole) : -d / 2;
      const rfl = z0 - zTop, slope = (h - y0) / fl, yTop = y0 + rfl * slope;
      const rh = 0.9, L = Math.hypot(rfl, yTop - y0), ang = Math.atan2(yTop - y0, rfl), wood = it.railStyle === 'slats', rc = wood ? color : '#3b3b3b';
      for (const sx of rfl > 0.2 ? sides : []) {
        const x = sx * (w / 2 - 0.03);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(wood ? 0.045 : 0.05, wood ? 0.095 : 0.05, L), mat(rc));
        rail.rotation.x = ang; rail.position.set(x, (y0 + yTop) / 2 + rh, (z0 + zTop) / 2); rail.castShadow = true; g.add(rail);
        const posts = wood ? Math.max(2, Math.floor(rfl / 0.105)) : Math.max(2, Math.ceil(rfl / 0.9) + 1);
        for (let i = 0; i < posts; i++) {
          const f = (i + (wood ? 0.5 : 0)) / (wood ? posts : posts - 1), z = z0 - f * rfl, yb = y0 + f * (yTop - y0);
          B(g, wood ? 0.045 : 0.03, rh, wood ? 0.045 : 0.03, x, yb, z, rc);
        }
      }
    },
  },
  {
    type: 'sofa-corner', name: 'Narożnik', cat: 'in', w: 2.6, d: 2.0, h: 0.85, color: '#677788', shape: 'L', props: { side: 'left', leg: 0.95 }, leg: (it) => Math.max(0.3, Math.min(it.leg ?? 0.95, it.w - 0.3, it.d - 0.3)),
    build(g, it) {
      // long part along the back, chaise along the left side (mirrored for the right side)
      const { w, d, h, color } = it, sd = CATALOG_BY['sofa-corner'].leg(it), sh = 0.42;
      B(g, w, sh, sd, 0, 0, -d / 2 + sd / 2, color);
      B(g, sd, sh, d - sd, -w / 2 + sd / 2, 0, sd / 2, color);
      B(g, w, h - sh, 0.18, 0, sh, -d / 2 + 0.09, color);
      B(g, 0.18, h - sh, d - 0.18, -w / 2 + 0.09, sh, 0.09, color);
      B(g, 0.15, 0.2, sd - 0.18, w / 2 - 0.075, sh, -d / 2 + 0.18 + (sd - 0.18) / 2, color);
      for (let i = 0; i < 3; i++) B(g, (w - sd) / 3 - 0.04, 0.06, sd - 0.25, -w / 2 + sd + ((w - sd) / 3) * (i + 0.5), sh, -d / 2 + 0.18 + (sd - 0.25) / 2, shade(color, 1.08));
    },
  },
  {
    type: 'desk-chair', name: 'Krzesło biurowe', cat: 'in', w: 0.6, d: 0.6, h: 1.1, color: '#3d4a5c',
    build(g, { w, d, h, color }) {
      const sh = 0.47, dark = '#2a2a2a';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2, leg = B(g, 0.05, 0.04, w * 0.46, Math.sin(a) * w * 0.23, 0.04, Math.cos(a) * w * 0.23, dark);
        leg.rotation.y = a;
        Cyl(g, 0.03, 0.03, 0.04, Math.sin(a) * w * 0.45, 0, Math.cos(a) * w * 0.45, dark, 10);
      }
      Cyl(g, 0.03, 0.03, sh - 0.12, 0, 0.08, 0, '#777', 10);
      B(g, w * 0.85, 0.08, d * 0.8, 0, sh - 0.08, 0, color);
      B(g, w * 0.75, h - sh - 0.08, 0.07, 0, sh + 0.06, -d / 2 + 0.08, color);
      B(g, 0.04, 0.2, d * 0.5, -w * 0.43, sh, -0.02, dark); B(g, 0.04, 0.2, d * 0.5, w * 0.43, sh, -0.02, dark);
    },
  },
  {
    type: 'bar-stool', name: 'Hoker', cat: 'in', w: 0.4, d: 0.4, h: 0.75, color: '#3a3a3a', round: true,
    build(g, { w, h, color }) {
      const s = Cyl(g, w / 2, w / 2.2, 0.07, 0, h - 0.07, 0, color, 20);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, 0.03, h - 0.07, 0.03, x * w * 0.3, 0, z * w * 0.3, '#888');
      for (const [x, z, ww, dd] of [[0, -1, w * 0.6, 0.02], [0, 1, w * 0.6, 0.02], [-1, 0, 0.02, w * 0.6], [1, 0, 0.02, w * 0.6]]) B(g, ww, 0.02, dd, x * w * 0.3, h * 0.3, z * w * 0.3, '#888');
      return s;
    },
  },
  {
    type: 'round-table', name: 'Stół okrągły', cat: 'in', w: 1.1, d: 1.1, h: 0.75, color: '#9a6a45', round: true,
    build(g, { w, d, h, color }) {
      const top = Cyl(g, 1, 1, 0.04, 0, h - 0.04, 0, color, 40); top.scale.set(w / 2, 1, d / 2);
      Cyl(g, 0.05, 0.07, h - 0.04, 0, 0, 0, DARKWOOD, 16);
      const base = Cyl(g, 1, 1, 0.03, 0, 0, 0, DARKWOOD, 30); base.scale.set(w * 0.22, 1, d * 0.22);
    },
  },
  { type: 'side-table', name: 'Konsola', cat: 'in', w: 1.0, d: 0.4, h: 0.75, color: '#9a6a45', build: table },
  {
    type: 'bunk-bed', name: 'Łóżko piętrowe', cat: 'in', w: 0.95, d: 2.0, h: 1.6, color: '#9fb3c8',
    build(g, { w, d, h, color }) {
      const wood = '#b08865', p = 0.06;
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, p, h, p, x * (w / 2 - p / 2), 0, z * (d / 2 - p / 2), wood);
      for (const y of [0.22, h * 0.62]) {
        B(g, w, 0.12, d, 0, y, 0, wood);
        B(g, w - 0.06, 0.14, d - 0.06, 0, y + 0.12, 0, WHITE);
        B(g, w - 0.06, 0.03, d * 0.62, 0, y + 0.26, d / 2 - d * 0.31, color);
        B(g, w * 0.6, 0.08, 0.35, 0, y + 0.26, -d / 2 + 0.3, '#e6e9ef');
      }
      // safety rail on the upper bunk and a ladder at the front
      B(g, 0.04, 0.2, d * 0.6, w / 2 - 0.02, h * 0.62 + 0.3, -d * 0.15, wood);
      for (const x of [-0.18, 0.18]) B(g, 0.035, h * 0.62 + 0.3, 0.035, x + w * 0.0, 0, d / 2 + 0.04, wood);
      for (let i = 1; i < 5; i++) B(g, 0.4, 0.03, 0.03, 0, (h * 0.62 * i) / 4, d / 2 + 0.04, wood);
    },
  },
  {
    type: 'floor-lamp', name: 'Lampa stojąca', cat: 'in', w: 0.4, d: 0.4, h: 1.6, color: '#f3e7c9', round: true,
    build(g, { w, h, color }) {
      Cyl(g, w * 0.35, w * 0.4, 0.03, 0, 0, 0, '#555', 24);
      Cyl(g, 0.015, 0.015, h - 0.3, 0, 0.03, 0, '#666', 8);
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.32, w * 0.48, 0.32, 24, 1, true), mat(color, { side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.25 }));
      sh.position.y = h - 0.16; sh.castShadow = true; g.add(sh);
    },
  },
  {
    type: 'coat-rack', name: 'Wieszak stojący', cat: 'in', w: 0.5, d: 0.5, h: 1.8, color: '#9a6a45', round: true,
    build(g, { w, h, color }) {
      Cyl(g, 0.025, 0.03, h, 0, 0, 0, color, 10);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const f = B(g, w * 0.5, 0.03, 0.04, Math.cos(a) * w * 0.25, 0.02, Math.sin(a) * w * 0.25, color); f.rotation.y = -a;
        const k = B(g, 0.12, 0.02, 0.02, Math.cos(a) * 0.07, h - 0.12, Math.sin(a) * 0.07, color); k.rotation.y = -a; k.rotation.z = 0.5;
      }
    },
  },
  {
    type: 'washer-dryer', name: 'Pralka z suszarką', cat: 'in', w: 0.6, d: 0.6, h: 1.75, color: WHITE,
    build(g, it) {
      const half = { ...it, h: it.h / 2 - 0.01 };
      CATALOG_BY.washer.build(g, half);
      const top = new THREE.Group(); top.position.y = it.h / 2 + 0.01; CATALOG_BY.washer.build(top, half); g.add(top);
    },
  },
  {
    type: 'microwave', name: 'Mikrofalówka', cat: 'in', w: 0.5, d: 0.38, h: 0.3, color: '#cfd6d6', elev: 0.9,
    build(g, { w, d, h, color }) {
      B(g, w, h, d, 0, 0, 0, color);
      B(g, w * 0.66, h * 0.7, 0.01, -w * 0.12, h * 0.15, d / 2, '#1d2328');
      B(g, w * 0.2, h * 0.7, 0.01, w * 0.36, h * 0.15, d / 2, '#9aa3ab');
    },
  },
  {
    type: 'fireplace', name: 'Kominek', cat: 'in', w: 1.4, d: 0.45, h: 2.5, color: '#dcd8d1',
    props: { style: 'modern' },
    build(g, it) {
      const { w, d, h, color } = it, style = it.style || 'modern';
      if (style === 'classic') {
        // brick surround with an arched opening, mantel shelf, hearth and a brick chimney breast
        const mh = Math.min(1.15, h * 0.5), mortar = shade(color, 0.72);
        B(g, w, mh, d, 0, 0, 0, color);
        B(g, w * 0.78, h - mh, d * 0.75, 0, mh, -d * 0.125, color);
        for (let y = 0.15; y < h; y += 0.15) {
          if (y < mh) B(g, w + 0.004, 0.012, d + 0.004, 0, y, 0, mortar);
          else B(g, w * 0.78 + 0.004, 0.012, d * 0.75 + 0.004, 0, y, -d * 0.125, mortar);
        }
        const ow = w * 0.52, oh = mh * 0.55, r = ow / 2;
        B(g, ow, oh, 0.02, 0, 0.12, d / 2 + 0.001, '#171210');
        const arch = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.02, 24, 1, false, -Math.PI / 2, Math.PI), mat('#171210'));
        arch.rotation.x = -Math.PI / 2; arch.position.set(0, 0.12 + oh, d / 2 + 0.002); g.add(arch);
        B(g, w + 0.16, 0.08, d + 0.14, 0, mh, 0.04, '#5a3e2a');
        B(g, w + 0.3, 0.05, d * 0.5 + 0.4, 0, 0, d / 2 + 0.2 - d * 0.25, '#6f6f6f');
        for (const [x, rot] of [[-0.06, 0.3], [0.07, -0.25]]) {
          const log = Cyl(g, 0.045, 0.045, ow * 0.7, x, 0.15, d / 2 + 0.05, '#5b3a22', 10);
          log.rotation.z = Math.PI / 2; log.rotation.y = rot; log.position.y = 0.17;
        }
        fire(g, 0, 0.2, d / 2 + 0.05, ow * 0.6, Math.min(0.32, oh * 0.6));
      } else if (style === 'stove') {
        // freestanding wood stove with a glass door and a flue pipe to the ceiling
        const bh = Math.min(1.1, h * 0.45), black = '#232323';
        B(g, w, bh, d, 0, 0.06, 0, black);
        for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, 0.04, 0.06, 0.04, x * (w / 2 - 0.05), 0, z * (d / 2 - 0.05), black);
        B(g, w * 0.7, bh * 0.5, 0.012, 0, 0.06 + bh * 0.25, d / 2, '#3a2a20');
        fire(g, 0, 0.06 + bh * 0.27, d / 2 - 0.08, w * 0.5, bh * 0.38);
        B(g, w * 0.78, 0.02, 0.02, 0, 0.06 + bh * 0.77, d / 2 + 0.01, '#555');
        Cyl(g, 0.075, 0.075, Math.max(0.1, h - bh - 0.06), 0, bh + 0.06, -d * 0.1, black, 16);
        B(g, w + 0.2, 0.01, d + 0.3, 0, 0, 0.1, '#4b4b4b');
      } else {
        // modern: plastered column to the ceiling, wide glass firebox, dark stone bench
        B(g, w, h, d, 0, 0, 0, color);
        const fw = w * 0.82, fy = 0.55, fh = 0.42;
        B(g, fw + 0.06, fh + 0.06, 0.02, 0, fy - 0.03, d / 2 + 0.001, '#1b1b1b');
        B(g, fw, fh, 0.012, 0, fy, d / 2 + 0.012, '#0d0d0d');
        fire(g, 0, fy + 0.05, d / 2 + 0.03, fw * 0.85, fh * 0.75);
        const glass = B(g, fw, fh, 0.005, 0, fy, d / 2 + 0.06, GLASS); glass.castShadow = false;
        B(g, w + 0.8, 0.38, d + 0.12, 0.4, 0, 0.06, '#3b3836');
      }
    },
  },
  {
    type: 'billiard', name: 'Stół bilardowy', cat: 'in', w: 2.7, d: 1.5, h: 0.8, color: '#1f7a4a',
    build(g, it) {
      const { w, d, h } = it, cloth = it.color || '#1f7a4a', wood = '#5a3520', r = 0.1;
      // legs and apron
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, 0.14, h - 0.2, 0.14, sx * (w / 2 - 0.25), 0, sz * (d / 2 - 0.22), wood);
      B(g, w - 0.12, 0.2, d - 0.12, 0, h - 0.24, 0, wood);
      // playing bed and wooden rails
      B(g, w - 2 * r, 0.04, d - 2 * r, 0, h - 0.06, 0, cloth);
      for (const z of [-1, 1]) B(g, w, 0.07, r, 0, h - 0.07, z * (d / 2 - r / 2), wood);
      for (const x of [-1, 1]) B(g, r, 0.07, d - 2 * r, x * (w / 2 - r / 2), h - 0.07, 0, wood);
      // cushions
      const cush = shade(cloth, 0.85);
      for (const z of [-1, 1]) B(g, w - 2 * r - 0.1, 0.035, 0.035, 0, h - 0.02, z * (d / 2 - r - 0.0175), cush);
      for (const x of [-1, 1]) B(g, 0.035, 0.035, d - 2 * r - 0.1, x * (w / 2 - r - 0.0175), h - 0.02, 0, cush);
      // six pockets
      for (const x of [-1, 0, 1]) for (const z of [-1, 1])
        Cyl(g, 0.055, 0.055, 0.012, x * (w / 2 - r - 0.01), h - 0.016, z * (d / 2 - r - 0.01), '#111', 16);
      // racked balls and the cue ball
      const ball = (x, z, col) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.028, 14, 10), mat(col, { roughness: 0.25 }));
        m.position.set(x, h - 0.02 + 0.028, z); m.castShadow = true; g.add(m);
      };
      const cols = ['#f2c21b', '#1d4fb8', '#d0312d', '#5b2a86', '#f07f1d', '#1c7a3a', '#7a1f1f', '#111111', '#f2c21b', '#1d4fb8', '#d0312d', '#5b2a86', '#f07f1d', '#1c7a3a', '#7a1f1f'];
      let k = 0;
      for (let row = 0; row < 5; row++) for (let i = 0; i <= row; i++)
        ball(w / 4 + row * 0.049, (i - row / 2) * 0.057, cols[k++]);
      ball(-w / 4, 0, '#f6f3ea');
      // a cue lying on the table
      const cue = Cyl(g, 0.006, 0.014, 1.45, -0.1, h + 0.012, d / 2 - r - 0.12, '#c9a26b', 10);
      cue.rotation.z = Math.PI / 2; cue.position.y = h + 0.012;
    },
  },
  {
    type: 'roof-window', name: 'Okno dachowe', cat: 'in', w: 0.78, d: 1.18, h: 0.1, color: '#3d3f42',
    // on the upper floor with the gable roof on, it is built into the roof slope (see view3d); otherwise a flat window
    build(g, it) {
      B(g, it.w, 0.06, it.d, 0, 0, 0, it.color || '#3d3f42');
      B(g, it.w - 0.1, 0.01, it.d - 0.1, 0, 0.06, 0, GLASS);
    },
  },
  {
    type: 'pergola', name: 'Pergola', cat: 'out', w: 4.0, d: 3.5, h: 2.6, color: '#4a4440',
    props: { ptype: 'louver', open: 60, sides: 'none' },
    build(g, it) {
      const { w, d, h } = it, type = it.ptype || 'louver', open = Math.max(0, Math.min(100, it.open ?? 60)) / 100;
      const wood = type === 'wood', fc = it.color || (wood ? '#8a6a4a' : '#4a4440'), ps = wood ? 0.12 : 0.15, bh = wood ? 0.2 : 0.22;
      const top = h, y0 = top - bh;
      // posts and the frame round the top
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, ps, y0, ps, x * (w / 2 - ps / 2), 0, z * (d / 2 - ps / 2), fc);
      if (!wood) {
        for (const z of [-1, 1]) B(g, w, bh, ps, 0, y0, z * (d / 2 - ps / 2), fc);
        for (const x of [-1, 1]) B(g, ps, bh, d - 2 * ps, x * (w / 2 - ps / 2), y0, 0, fc);
      }
      const iw = w - 2 * ps, id = d - 2 * ps;
      if (type === 'louver') {
        // bioclimatic roof: aluminium louvres across the width, turned open by the set amount
        const n = Math.max(3, Math.round(id / 0.2)), step = id / n, ang = open * (Math.PI / 180) * 85;
        for (let i = 0; i < n; i++) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(iw, 0.03, step * 0.98), mat(shade(fc, 1.25)));
          m.position.set(0, top - bh * 0.35, -id / 2 + step * (i + 0.5)); m.rotation.x = ang; m.castShadow = m.receiveShadow = true; g.add(m);
        }
      } else if (type === 'glass') {
        // sliding glass roof: panels on rails, pushed together towards the back when open
        const n = Math.max(2, Math.round(id / 1.1)), pl = id / n;
        for (const x of [-1, 0, 1]) B(g, 0.05, 0.05, id, x * (iw / 2 - 0.025), top - 0.05, 0, fc);
        for (let i = 0; i < n; i++) {
          const zc = -id / 2 + pl * (i + 0.5), zs = -id / 2 + pl / 2 + i * 0.06, z = zc + (zs - zc) * open;
          const yy = top - 0.03 + (n - i) * 0.025;
          B(g, iw, 0.02, pl + 0.02, 0, yy, z, GLASS_2SIDED);
          B(g, iw, 0.03, 0.04, 0, yy - 0.005, z - pl / 2, fc);
        }
      } else if (type === 'fabric') {
        // retractable fabric roof, gathered at the back
        const len = id * (1 - open * 0.85);
        for (const x of [-1, 1]) B(g, 0.05, 0.05, id, x * (iw / 2 - 0.025), top - 0.06, 0, fc);
        const folds = Math.max(2, Math.round(len / 0.45));
        for (let i = 0; i < folds; i++) {
          const fl = len / folds, m = new THREE.Mesh(new THREE.BoxGeometry(iw - 0.05, 0.015, fl * 1.02), mat(it.color2 || '#ece6da'));
          m.position.set(0, top - 0.04 - (i % 2) * 0.04, -id / 2 + fl * (i + 0.5)); m.rotation.x = (i % 2 ? -1 : 1) * 0.09; m.castShadow = true; g.add(m);
        }
      } else {
        // wooden pergola: two beams along the width and rafters across, ends sticking out
        for (const z of [-1, 1]) B(g, w + 0.3, bh, 0.07, 0, y0, z * (d / 2 - ps / 2), fc);
        const n = Math.max(3, Math.round(w / 0.5));
        for (let i = 0; i < n; i++) B(g, 0.05, bh * 0.9, d + 0.3, -w / 2 + ps / 2 + (i * (w - ps)) / (n - 1), top, 0, fc);
      }
      // glass side walls (frameless sliding panels)
      const sides = { none: [], back: ['b'], three: ['b', 'l', 'r'], all: ['b', 'l', 'r', 'f'] }[it.sides || 'none'] || [];
      const gh = y0 - 0.02;
      for (const sd of sides) {
        const along = sd === 'b' || sd === 'f', L = along ? iw : id, n = Math.max(2, Math.round(L / 0.9)), pw = L / n;
        const off = along ? (sd === 'b' ? -1 : 1) * (d / 2 - ps / 2) : (sd === 'l' ? -1 : 1) * (w / 2 - ps / 2);
        for (let i = 0; i < n; i++) {
          const c = -L / 2 + pw * (i + 0.5), dz = (i % 2) * 0.03 - 0.015;
          if (along) B(g, pw - 0.01, gh - 0.06, 0.01, c, 0.03, off + dz, GLASS_2SIDED);
          else B(g, 0.01, gh - 0.06, pw - 0.01, off + dz, 0.03, c, GLASS_2SIDED);
        }
        if (along) { B(g, L, 0.03, 0.08, 0, 0, off, fc); B(g, L, 0.03, 0.08, 0, gh - 0.03, off, fc); }
        else { B(g, 0.08, 0.03, L, off, 0, 0, fc); B(g, 0.08, 0.03, L, off, gh - 0.03, 0, fc); }
      }
    },
  },
  {
    type: 'garden-sofa', name: 'Sofa ogrodowa', cat: 'out', w: 2.1, d: 0.85, h: 0.75, color: '#6b5a48',
    build(g, it) { lounge(g, it, it.w, it.d, false); },
  },
  {
    type: 'garden-corner', name: 'Narożnik ogrodowy', cat: 'out', w: 2.6, d: 2.2, h: 0.75, color: '#6b5a48', shape: 'L', props: { side: 'left', leg: 0.85 },
    leg: (it) => Math.max(0.6, Math.min(it.leg ?? 0.85, it.w - 0.6, it.d - 0.6)),
    build(g, it) { lounge(g, it, it.w, it.d, true); },
  },
  {
    type: 'garden-armchair', name: 'Fotel ogrodowy', cat: 'out', w: 0.85, d: 0.85, h: 0.75, color: '#6b5a48',
    build(g, it) { lounge(g, it, it.w, it.d, false); },
  },
  {
    type: 'garden-coffee', name: 'Stolik kawowy ogrodowy', cat: 'out', w: 1.1, d: 0.6, h: 0.38, color: '#a87a4f',
    build(g, { w, d, h, color }) {
      B(g, w, 0.04, d, 0, h - 0.04, 0, color);
      for (let i = 0; i < 5; i++) B(g, w - 0.04, 0.012, d / 5 - 0.02, 0, h - 0.002, -d / 2 + (d / 5) * (i + 0.5), shade(color, 0.92));
      for (const x of [-1, 1]) B(g, 0.05, h - 0.04, d - 0.06, x * (w / 2 - 0.08), 0, 0, '#3e3a36');
    },
  },
  {
    type: 'counter-diagonal', name: 'Szafka narożna skośna', cat: 'in', w: 1.0, d: 1.0, h: 0.9, color: '#b9bec6', shape: 'diag', props: { top: 'cooktop', leg: 0.6 },
    leg: (it) => Math.max(0.3, Math.min(it.leg ?? 0.6, it.w - 0.2, it.d - 0.2)),
    // sits in a corner (back-left in its own frame); the front is cut at 45° and faces the room
    build(g, it) {
      const { w, d, h } = it, k = CATALOG_BY['counter-diagonal'].leg(it), col = it.color || '#b9bec6';
      const poly = (inset) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, -d / 2 + k - inset], [-w / 2 + k - inset, d / 2], [-w / 2, d / 2]];
      const slab = (pts, y0, th, m) => {
        const me = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: th, bevelEnabled: false }), m);
        me.rotation.x = -Math.PI / 2; me.position.y = y0; me.castShadow = me.receiveShadow = true; g.add(me);
      };
      slab(poly(0.03), 0.1, h - 0.14, mat(col));                       // carcass
      slab(poly(0.07), 0, 0.1, mat(shade(col, 0.8)));                  // plinth, set back
      slab([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, -d / 2 + k + 0.02], [-w / 2 + k + 0.02, d / 2], [-w / 2, d / 2]], h - 0.04, 0.04, mat(it.color2 || '#6b4226', { roughness: 0.5 })); // worktop
      // diagonal front with three drawers and cup handles
      const ax = w / 2, az = -d / 2 + k - 0.03, bx = -w / 2 + k - 0.03, bz = d / 2;
      const fl = Math.hypot(ax - bx, az - bz), ang = Math.atan2(az - bz, ax - bx), cx = (ax + bx) / 2, cz = (az + bz) / 2;
      const nx = -Math.sin(ang), nz = Math.cos(ang); // outward normal of the front
      const front = new THREE.Group(); front.position.set(cx + nx * 0.01, 0, cz + nz * 0.01); front.rotation.y = -ang; g.add(front);
      const hs = [0.2, 0.22, 0.34], gap = 0.008;
      let y = 0.1;
      for (let i = hs.length - 1; i >= 0; i--) {
        const dh = (hs[i] / 0.76) * (h - 0.14) - gap;
        B(front, fl - 0.01, dh, 0.02, 0, y, 0, mat(col, { roughness: 0.45 }));
        B(front, fl - 0.09, dh - 0.08, 0.004, 0, y + 0.04, 0.011, mat(shade(col, 0.93)));   // panel line (shaker look)
        const hd = B(front, 0.11, 0.035, 0.03, 0, y + dh - 0.07, 0.025, mat(it.color3 || '#9a7b45', { metalness: 0.6, roughness: 0.35 }));
        hd.castShadow = false;
        y += dh + gap;
      }
      if ((it.top || 'cooktop') === 'cooktop') {
        const s = Math.min(0.58, fl * 0.75), c = new THREE.Mesh(new THREE.BoxGeometry(s, 0.008, s * 0.9), mat('#111111', { roughness: 0.15, metalness: 0.3 }));
        c.position.set(cx - nx * (s * 0.45 + 0.06), h + 0.004, cz - nz * (s * 0.45 + 0.06)); c.rotation.y = -ang; g.add(c);
      } else if (it.top === 'sink') {
        const sk = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.6, fl * 0.7), 0.01, 0.42), mat('#b8bdc1', { metalness: 0.6, roughness: 0.3 }));
        sk.position.set(cx - nx * 0.33, h + 0.003, cz - nz * 0.33); sk.rotation.y = -ang; g.add(sk);
      }
    },
  },
  // ---- new kitchen / bathroom pieces ----
  {
    type: 'counter-corner', name: 'Szafka narożna', cat: 'in', w: 1.0, d: 1.0, h: 0.9, color: CAB, shape: 'L', props: { side: 'left', leg: 0.6 }, leg: (it) => Math.max(0.3, Math.min(it.leg ?? 0.6, it.w - 0.2, it.d - 0.2)),
    build(g, it) {
      // L-shaped base unit along the back and the left side (mirrored for the right side)
      const { w, d, h, color } = it, k = CATALOG_BY['counter-corner'].leg(it);
      B(g, w, h - 0.04, k, 0, 0, -d / 2 + k / 2, color); B(g, k, h - 0.04, d - k, -w / 2 + k / 2, 0, k / 2, color);
      B(g, w + 0.01, 0.04, k + 0.01, 0, h - 0.04, -d / 2 + k / 2, TOP); B(g, k + 0.01, 0.04, d - k, -w / 2 + k / 2, h - 0.04, k / 2, TOP);
      B(g, w - k - 0.04, h * 0.8, 0.01, k / 2, h * 0.08, -d / 2 + k, shade(color, 0.93));
      B(g, 0.01, h * 0.8, d - k - 0.04, -w / 2 + k, h * 0.08, k / 2, shade(color, 0.93));
    },
  },
  {
    type: 'dishwasher', name: 'Zmywarka', cat: 'in', w: 0.6, d: 0.6, h: 0.9, color: CAB,
    build(g, it) {
      counter(g, it);
      B(g, it.w - 0.03, it.h * 0.86, 0.01, 0, 0.04, it.d / 2, '#d9dde0');
      B(g, it.w * 0.6, 0.03, 0.03, 0, it.h * 0.8, it.d / 2 + 0.01, '#8d959c');
    },
  },
  {
    type: 'oven-tower', name: 'Słupek z piekarnikiem', cat: 'in', w: 0.6, d: 0.6, h: 2.15, color: CAB,
    build(g, { w, d, h, color }) {
      B(g, w, h, d, 0, 0, 0, color);
      B(g, w - 0.04, 0.6, 0.012, 0, 0.85, d / 2, '#2b2f33');
      B(g, w - 0.14, 0.32, 0.014, 0, 0.95, d / 2, '#46525c');
      B(g, w * 0.7, 0.025, 0.03, 0, 1.38, d / 2 + 0.01, '#b9c0c6');
      B(g, w - 0.04, 0.01, 0.01, 0, 0.84, d / 2, '#bdb7ab'); B(g, w - 0.04, 0.01, 0.01, 0, 1.46, d / 2, '#bdb7ab');
    },
  },
  {
    type: 'vanity-double', name: 'Umywalka podwójna', cat: 'in', w: 1.4, d: 0.5, h: 0.85, color: CAB,
    build(g, it) { CATALOG_BY.vanity.build(g, it); },
  },
  {
    type: 'bathtub-corner', name: 'Wanna narożna', cat: 'in', w: 1.4, d: 1.4, h: 0.55, color: WHITE, shape: 'quarter',
    build(g, { w, d, h, color }) {
      // straight sides along the back (-z) and left (-x) walls, rounded front
      const body = new THREE.Mesh(new THREE.ExtrudeGeometry(quarterShape(w, d, 0), { depth: h, bevelEnabled: false, curveSegments: 32 }), mat(color));
      body.rotation.x = -Math.PI / 2; body.castShadow = body.receiveShadow = true; g.add(body);
      const basin = new THREE.Mesh(new THREE.ShapeGeometry(quarterShape(w, d, 0.11), 32), mat('#cfe3ea'));
      basin.rotation.x = -Math.PI / 2; basin.position.y = h + 0.003; g.add(basin);
      const rim = new THREE.Mesh(new THREE.ShapeGeometry(quarterShape(w, d, 0.2), 32), mat('#b9d4de'));
      rim.rotation.x = -Math.PI / 2; rim.position.y = h + 0.005; g.add(rim);
      Cyl(g, 0.025, 0.025, 0.12, -w / 2 + 0.2, h, -d / 2 + 0.2, '#b8bdc1', 10);
    },
  },
  {
    type: 'shower-quarter', name: 'Prysznic półokrągły', cat: 'in', w: 0.9, d: 0.9, h: 2.0, color: WHITE, shape: 'quarter',
    build(g, { w, d, h, color }) {
      const tray = new THREE.Mesh(new THREE.ExtrudeGeometry(quarterShape(w, d, 0), { depth: 0.06, bevelEnabled: false, curveSegments: 32 }), mat(color));
      tray.rotation.x = -Math.PI / 2; tray.receiveShadow = true; g.add(tray);
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, h - 0.06, 32, 1, true, 0, Math.PI / 2), GLASS_2SIDED);
      glass.scale.set(w, 1, d); glass.position.set(-w / 2, 0.06 + (h - 0.06) / 2, -d / 2); g.add(glass);
      Cyl(g, 0.012, 0.012, h - 0.4, -w / 2 + 0.08, 0.06, -d / 2 + 0.08, '#b8bdc1', 8);
      const head = Cyl(g, 0.1, 0.1, 0.02, -w / 2 + 0.2, h - 0.25, -d / 2 + 0.2, '#b8bdc1', 16);
    },
  },
  // ---- ready-made models (KayKit Furniture Bits, CC0 – www.kaylousberg.com) ----
  { type: 'sofa-kk', color2d: '#e9a23b', model: 'kaykit/couch_pillows.gltf', tint: '*', name: 'Sofa z poduszkami', cat: 'in', w: 2.0, d: 0.95, h: 0.9, color: '#ffffff', build: seat },
  { type: 'armchair-kk', color2d: '#e9a23b', model: 'kaykit/armchair_pillows.gltf', tint: '*', name: 'Fotel z poduszką', cat: 'in', w: 0.95, d: 0.9, h: 0.9, color: '#ffffff', build: seat },
  { type: 'bed-kk', color2d: '#5aa6d1', model: 'kaykit/bed_double_A.gltf', tint: '*', name: 'Łóżko podwójne z ramą', cat: 'in', w: 1.7, d: 2.15, h: 1.0, color: '#ffffff', build: (g, it) => CATALOG_BY.bed.build(g, it) },
  { type: 'bed-single-kk', color2d: '#5aa6d1', model: 'kaykit/bed_single_A.gltf', tint: '*', name: 'Łóżko pojedyncze z ramą', cat: 'in', w: 1.0, d: 2.1, h: 0.95, color: '#ffffff', build: (g, it) => CATALOG_BY.bed.build(g, it) },
  { type: 'rug-stripes', color2d: '#e9a23b', model: 'kaykit/rug_rectangle_stripes_A.gltf', tint: '*', name: 'Dywan w paski', cat: 'in', w: 2.0, d: 1.4, h: 0.02, color: '#ffffff', build: (g, it) => CATALOG_BY.rug.build(g, it) },
  // ---- outside ----
  {
    type: 'tree', name: 'Drzewo', cat: 'out', w: 3.5, d: 3.5, h: 6, color: '#4f8a3c', round: true,
    build(g, { w, d, h, color }) {
      Cyl(g, 0.12, 0.18, h * 0.45, 0, 0, 0, '#6b4a2f', 10);
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color, flatShading: true }));
      m.scale.set(w / 2, h * 0.36, d / 2); m.position.y = h * 0.62; m.castShadow = true; g.add(m);
    },
  },
  {
    type: 'pine', name: 'Świerk', cat: 'out', w: 2.5, d: 2.5, h: 7, color: '#2f5f3a', round: true,
    build(g, { w, h, color }) {
      Cyl(g, 0.1, 0.15, h * 0.2, 0, 0, 0, '#6b4a2f', 10);
      const m = new THREE.Mesh(new THREE.ConeGeometry(w / 2, h * 0.85, 10), new THREE.MeshStandardMaterial({ color, flatShading: true }));
      m.position.y = h * 0.15 + h * 0.425; m.castShadow = true; g.add(m);
    },
  },
  {
    type: 'bush', name: 'Krzew', cat: 'out', w: 1.2, d: 1.2, h: 1.0, color: '#5d9447', round: true,
    build(g, it) {
      const { w, d, h, color } = it;
      if (it.style === 'ball') {
        // trimmed ball (buxus / topiary)
        const m = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), new THREE.MeshStandardMaterial({ color, roughness: 1 }));
        m.scale.set(w / 2, h / 2, d / 2); m.position.y = h / 2; m.castShadow = m.receiveShadow = true; g.add(m);
      } else foliage(g, w, d, h * 0.95, 0, color, it.id);
    },
  },
  {
    type: 'car', name: 'Samochód', cat: 'out', w: 1.85, d: 4.7, h: 1.5, color: '#4a5a6a',
    build(g, { w, d, h, color }) {
      B(g, w, h * 0.42, d, 0, h * 0.16, 0, color);
      B(g, w * 0.86, h * 0.36, d * 0.5, 0, h * 0.58, d * 0.04, color);
      B(g, w * 0.87, h * 0.26, d * 0.48, 0, h * 0.62, d * 0.04, '#26323c');
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const wh = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.21, h * 0.21, 0.22, 20), mat('#1c1c1c'));
        wh.rotation.z = Math.PI / 2; wh.position.set(x * (w / 2 - 0.08), h * 0.21, z * d * 0.32); wh.castShadow = true; g.add(wh);
      }
    },
  },
  {
    type: 'shed', name: 'Domek narzędziowy', cat: 'out', w: 2.5, d: 2.0, h: 2.4, color: '#a0522d',
    build(g, { w, d, h, color }) {
      const wh = h * 0.75;
      B(g, w, wh, d, 0, 0, 0, color);
      const shape = new THREE.Shape();
      shape.moveTo(-w / 2 - 0.1, 0); shape.lineTo(w / 2 + 0.1, 0); shape.lineTo(0, h - wh); shape.lineTo(-w / 2 - 0.1, 0);
      const roof = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: d + 0.2, bevelEnabled: false }), mat('#4a4a4a'));
      roof.position.set(0, wh, -d / 2 - 0.1); roof.castShadow = true; g.add(roof);
      B(g, 0.8, wh * 0.85, 0.02, 0, 0, d / 2, '#6b3a1f');
    },
  },
  {
    type: 'garage', name: 'Garaż', cat: 'out', w: 6, d: 6, h: 2.6, color: '#e8e4dc',
    props: { roof: 'gable', roofH: 1.2, gateW: 2.5, gates: 1, roofColor: '#4a4f55' },
    build(g, it) {
      const { w, d, h, color } = it, roofH = it.roofH ?? 1.2, rc = it.roofColor || '#4a4f55';
      B(g, w, h, d, 0, 0, 0, color);
      // sectional gates on the front (+z), spread evenly
      const gh = Math.min(2.2, h - 0.2);
      for (const { x, gw } of garageGates(it)) {
        B(g, gw, gh, 0.04, x, 0, d / 2, '#9aa0a6');
        for (let i = 1; i < 5; i++) B(g, gw, 0.015, 0.05, x, (gh / 5) * i, d / 2, '#7d838a');
      }
      const o = 0.2; // roof overhang
      if (it.roof === 'flat') {
        B(g, w + o, 0.15, d + o, 0, h, 0, rc);
      } else if (it.roof === 'mono') {
        const D = d / 2 + o / 2, sh = new THREE.Shape();
        sh.moveTo(-D, 0); sh.lineTo(D, 0); sh.lineTo(D, roofH); sh.lineTo(-D, 0.12); sh.lineTo(-D, 0);
        const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: w + o, bevelEnabled: false }), [mat(color), mat(rc)]);
        m.rotation.y = -Math.PI / 2; m.position.set(w / 2 + o / 2, h, 0); m.castShadow = m.receiveShadow = true; g.add(m);
      } else {
        const W2 = w / 2 + o / 2, sh = new THREE.Shape();
        sh.moveTo(-W2, 0); sh.lineTo(W2, 0); sh.lineTo(0, roofH); sh.lineTo(-W2, 0);
        // caps (gable ends) in wall colour, slopes in roof colour
        const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: d + o, bevelEnabled: false }), [mat(color), mat(rc)]);
        m.position.set(0, h, -d / 2 - o / 2); m.castShadow = m.receiveShadow = true; g.add(m);
      }
    },
  },
  {
    type: 'greenhouse', name: 'Szklarnia', cat: 'out', w: 2.5, d: 3.0, h: 2.4, color: '#dfe6e8',
    build(g, { w, d, h }) {
      const m = B(g, w, h, d, 0, 0, 0, GLASS); m.castShadow = false;
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) B(g, 0.05, h, 0.05, x, 0, z, '#dfe6e8');
    },
  },
  { type: 'garden-table', name: 'Stół ogrodowy', cat: 'out', w: 1.6, d: 0.9, h: 0.74, color: '#8b6b4a', build: table },
  {
    type: 'garden-chair', name: 'Krzesło ogrodowe', cat: 'out', w: 0.55, d: 0.55, h: 0.9, color: '#8b6b4a',
    build(g, it) { CATALOG_BY.chair.build(g, it); },
  },
  {
    type: 'lounger', name: 'Leżak', cat: 'out', w: 0.7, d: 1.9, h: 0.7, color: '#e8e2d6',
    build(g, { w, d, color }) {
      // frame on four legs, a cushion, and a raised backrest hinged at the end of the seat (head end at the back, -z)
      const fr = '#55595e', ly = 0.26, seat = d * 0.6, lb = d * 0.4, a = 0.7;
      for (const x of [-1, 1]) B(g, 0.04, 0.05, d * 0.98, x * (w / 2 - 0.02), ly, 0, fr);
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B(g, 0.04, ly, 0.04, x * (w / 2 - 0.02), 0, z * (d / 2 - 0.06), fr);
      B(g, w - 0.04, 0.07, seat, 0, ly + 0.05, d / 2 - seat / 2, color);
      const hinge = new THREE.Group();
      hinge.position.set(0, ly + 0.05, d / 2 - seat);
      hinge.rotation.x = a;
      const back = B(hinge, w - 0.04, 0.07, lb, 0, 0, -lb / 2, color);
      back.castShadow = true;
      g.add(hinge);
      // support strut under the backrest
      const st = B(g, w * 0.7, 0.03, 0.03, 0, ly + 0.05 + Math.sin(a) * lb * 0.55 - 0.04, d / 2 - seat - Math.cos(a) * lb * 0.55, fr);
      st.castShadow = true;
    },
  },
  {
    type: 'grill', name: 'Grill', cat: 'out', w: 0.6, d: 0.5, h: 1.0, color: '#2b2b2b',
    build(g, { w, d, h, color }) { B(g, w, h * 0.3, d, 0, h * 0.6, 0, color); legs(g, w, d, h * 0.6, '#555', 0.03); },
  },
  {
    type: 'lamp', name: 'Lampa ogrodowa', cat: 'out', w: 0.25, d: 0.25, h: 2.5, color: '#333333', round: true,
    build(g, { w, h, color }) { Cyl(g, 0.04, 0.05, h, 0, 0, 0, color, 10); B(g, w, w, w, 0, h, 0, '#fff4c2'); },
  },
  {
    type: 'pool', name: 'Basen', cat: 'out', w: 4, d: 8, h: 1.5, color: '#4fa3d9', shape: 'rect', radius: 0.5, edge: 0.3,
    build(g, it) {
      const { w, d, color } = it, e = it.edge ?? 0.3;
      const inner = poolShape(w, d, it.shape, it.radius), outer = poolShape(w + 2 * e, d + 2 * e, it.shape, (it.radius ?? 0) + e);
      outer.holes.push(new THREE.Path(inner.getPoints(48)));
      const cop = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.05, bevelEnabled: false, curveSegments: 24 }), mat('#d9d4c8'));
      cop.rotation.x = -Math.PI / 2; cop.receiveShadow = cop.castShadow = true; g.add(cop);
      const deep = new THREE.Mesh(new THREE.ShapeGeometry(poolShape(w, d, it.shape, it.radius), 24), mat('#1f5f8a'));
      deep.rotation.x = -Math.PI / 2; deep.position.y = 0.012; g.add(deep);
      const inset = Math.min(0.35, Math.min(w, d) * 0.12);
      const mid = new THREE.Mesh(new THREE.ShapeGeometry(poolShape(w - 2 * inset, d - 2 * inset, it.shape, Math.max(0, (it.radius ?? 0) - inset)), 24), mat('#3b8cc4'));
      mid.rotation.x = -Math.PI / 2; mid.position.y = 0.016; g.add(mid);
      const water = new THREE.Mesh(new THREE.ShapeGeometry(poolShape(w, d, it.shape, it.radius), 24),
        new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.55, roughness: 0.05, metalness: 0.1 }));
      water.rotation.x = -Math.PI / 2; water.position.y = 0.03; water.receiveShadow = true; g.add(water);
      if (it.cover && it.cover !== 'none') poolCover(g, it);
    },
  },
  {
    type: 'trampoline', name: 'Trampolina', cat: 'out', w: 3.0, d: 3.0, h: 0.9, color: '#2a3b4c', round: true,
    build(g, { w, h, color }) { Cyl(g, w / 2, w / 2, 0.06, 0, h - 0.06, 0, color, 32); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; B(g, 0.04, h - 0.06, 0.04, Math.cos(a) * w * 0.47, 0, Math.sin(a) * w * 0.47, '#888'); } },
  },
];
// ---- pool enclosures: telescopic polycarbonate segments on rails, or a slatted roller cover ----
export const PERGOLA_TYPES = { louver: 0, glass: 0, fabric: 0, wood: 0 };
for (const k of Object.keys(PERGOLA_TYPES)) Object.defineProperty(PERGOLA_TYPES, k, { get: () => t('perg.' + k), enumerable: true, configurable: true });
export const PERGOLA_SIDES = { none: 0, back: 0, three: 0, all: 0 };
for (const k of Object.keys(PERGOLA_SIDES)) Object.defineProperty(PERGOLA_SIDES, k, { get: () => t('psides.' + k), enumerable: true, configurable: true });
export const POOL_COVERS = { none: 0, 'dome-low': 0, 'dome-high': 0, flat: 0, lean: 0, slats: 0 };
for (const k of Object.keys(POOL_COVERS)) Object.defineProperty(POOL_COVERS, k, { get: () => t('cover.' + k), enumerable: true, configurable: true });
export const COVER_H = { 'dome-low': 0.95, 'dome-high': 2.3, flat: 0.45, lean: 2.2 };
const POLY = new THREE.MeshStandardMaterial({ color: 0xd8ecf7, transparent: true, opacity: 0.32, roughness: 0.15, metalness: 0.05, side: THREE.DoubleSide, depthWrite: false });
const ALU = new THREE.MeshStandardMaterial({ color: 0xc4c9ce, roughness: 0.45, metalness: 0.6 });
function poolCover(g, it) {
  const e = it.edge ?? 0.3, alongX = it.w > it.d;
  const across = (alongX ? it.d : it.w) + 2 * e, len = (alongX ? it.w : it.d) + 2 * e;
  const fr = it.coverColor ? mat(it.coverColor) : ALU;
  if (it.cover === 'slats') {
    // automatic slatted cover lying on the water, with the roller box at one end
    const wl = alongX ? it.w : it.d, wa = alongX ? it.d : it.w, n = Math.round(wl / 0.08);
    const sl = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(wa - 0.02, 0.025, 0.07), mat(it.coverColor || '#e9eef2', { roughness: 0.4 }));
      b.position.set(0, 0.045, -wl / 2 + (i + 0.5) * (wl / n)); b.receiveShadow = true; sl.add(b);
    }
    if (it.coverOpen) sl.scale.z = 0.02, sl.position.z = -wl / 2 + 0.01;
    const box = new THREE.Mesh(new THREE.BoxGeometry(across, 0.45, 0.55), mat('#d9d4c8'));
    box.position.set(0, 0.225, -len / 2 - 0.3); box.castShadow = box.receiveShadow = true;
    const grp = new THREE.Group(); grp.add(sl, box);
    if (alongX) grp.rotation.y = Math.PI / 2;
    g.add(grp);
    return;
  }
  const H = it.coverH || COVER_H[it.cover] || 1, W = across / 2;
  // cross-section of the shell from one rail to the other
  const prof = (s) => {
    const pts = [], N = 28;
    if (it.cover === 'flat') {
      const r = Math.min(H * 0.9, 0.35);
      pts.push([W, 0], [W, H - r]);
      for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; pts.push([W - r + r * Math.cos(a), H - r + r * Math.sin(a)]); }
      for (let i = 0; i <= 8; i++) { const a = Math.PI / 2 + (i / 8) * Math.PI / 2; pts.push([-W + r + r * Math.cos(a), H - r + r * Math.sin(a)]); }
      pts.push([-W, 0]);
    } else if (it.cover === 'lean') {
      const lo = Math.min(0.6, H * 0.3);
      pts.push([W, 0]);
      for (let i = 0; i <= N; i++) { const x = W - (2 * W * i) / N; pts.push([x, lo + (H - lo) * Math.sin(((W - x) / (2 * W)) * Math.PI / 2)]); }
      pts.push([-W, 0]);
    } else for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI; pts.push([W * Math.cos(a), H * Math.sin(a)]); }
    return pts.map(([x, y]) => new THREE.Vector2(x * s, y * s));
  };
  const shell = (s, th) => {
    const o = prof(s), inner = prof(s - th / Math.max(W, H)).reverse();
    return new THREE.Shape([...o, ...inner]);
  };
  const n = Math.max(2, Math.round(len / 2.2)), seg = len / n, grp = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const s = 1 - 0.025 * i, z0 = it.coverOpen ? -len / 2 + i * 0.18 : -len / 2 + i * seg, sl = seg + 0.04;
    const skin = new THREE.Mesh(new THREE.ExtrudeGeometry(shell(s, 0.012), { depth: sl, bevelEnabled: false }), POLY);
    skin.position.z = z0; skin.renderOrder = 2; grp.add(skin);
    for (const zz of [z0, z0 + sl - 0.05]) {
      const arch = new THREE.Mesh(new THREE.ExtrudeGeometry(shell(s, 0.06), { depth: 0.05, bevelEnabled: false }), fr);
      arch.position.z = zz; arch.castShadow = true; grp.add(arch);
    }
  }
  // closed ends
  for (const [i, zz] of [[0, -len / 2], [n - 1, it.coverOpen ? -len / 2 + (n - 1) * 0.18 + seg : len / 2]]) {
    const end = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(prof(1 - 0.025 * i))), POLY);
    end.position.z = zz; end.renderOrder = 2; grp.add(end);
  }
  // rails
  for (const x of [-W, W]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, len + (it.coverOpen ? 0 : 0.1)), fr); r.position.set(x, 0.025, 0); grp.add(r); }
  if (alongX) grp.rotation.y = Math.PI / 2;
  grp.position.y = 0.05;
  g.add(grp);
}

// pool outline: rect | rounded | stadium (round ends) | oval
// garage gates: centres along the front wall and the width of each
export function garageGates(it) {
  const n = Math.max(1, Math.min(3, Math.round(it.gates || 1)));
  const gw = Math.max(0.6, Math.min(it.gateW ?? 2.5, (it.w - 0.3 * (n + 1)) / n));
  const gap = (it.w - n * gw) / (n + 1);
  return Array.from({ length: n }, (_, i) => ({ x: -it.w / 2 + gap * (i + 1) + gw * (i + 0.5), gw }));
}
export const FENCE_STYLES = { pickets: 0, boards: 0, panel: 0, mesh: 0 };
export const STAIR_STYLES = { solid: 0, open: 0 };
export const STAIR_TURNS = { none: 0, left: 0, right: 0 };
for (const k of Object.keys(STAIR_TURNS)) Object.defineProperty(STAIR_TURNS, k, { get: () => t('sturn.' + k), enumerable: true, configurable: true });
export const RAIL_STYLES = { metal: 0, slats: 0 };
for (const k of Object.keys(RAIL_STYLES)) Object.defineProperty(RAIL_STYLES, k, { get: () => t('rstyle.' + k), enumerable: true, configurable: true });
export const RAILINGS = { none: 0, left: 0, right: 0, both: 0 };
export const ROOF_TYPES = { gable: 'Dwuspadowy', mono: 'Jednospadowy', flat: 'Płaski' };
export const POOL_SHAPES = { rect: 'Prostokątny', rounded: 'Zaokrąglone narożniki', stadium: 'Zaokrąglone końce', oval: 'Owalny' };
export function poolShape(w, d, shape = 'rect', radius = 0.5) {
  const s = new THREE.Shape();
  if (shape === 'oval') { s.absellipse(0, 0, w / 2, d / 2, 0, Math.PI * 2, false, 0); return s; }
  const r = shape === 'stadium' ? Math.min(w, d) / 2 : shape === 'rounded' ? Math.max(0, Math.min(radius, w / 2, d / 2)) : 0;
  const x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); if (r) s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + d - r); if (r) s.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + d); if (r) s.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); if (r) s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

export const MODEL_NAMES = () => CATALOG.filter((c) => c.model).map((c) => c.model);
export const CATALOG_BY = Object.fromEntries(CATALOG.map((c) => [c.type, c]));

export function buildItem(it) {
  const def = CATALOG_BY[it.type];
  if (def?.model) { const m = modelInstance(def, it); if (m) return m; }
  const g = new THREE.Group();
  if (def) def.build(g, it);
  else B(g, it.w, it.h, it.d, 0, 0, 0, it.color || '#999');
  if (def?.shape === 'L' && it.side === 'right') g.scale.x = -1;
  return g;
}

// ---- zones (floors / yard surfaces) ----
export const ZONE_TYPES = {
  room: { name: 'Pokój (podłoga drewniana)', color: '#d8b78e', y: 0.02, layer: 4 },
  tile: { name: 'Pokój (płytki)', color: '#dfe4e7', y: 0.02, layer: 4 },
  deck: { name: 'Taras drewniany', color: '#a67c52', y: 0.0, depth: 0.12, layer: 3 },
  paving: { name: 'Kostka / chodnik', color: '#a9a49b', y: 0.012, layer: 2 },
  gravel: { name: 'Żwir', color: '#c9c1b0', y: 0.01, layer: 2 },
  water: { name: 'Woda / oczko wodne', color: '#5aa9d6', y: 0.014, layer: 2 },
  grass: { name: 'Trawnik', color: '#7fae5a', y: 0.006, layer: 1 },
  plot: { name: 'Granica działki', color: '#93bb6e', y: 0.003, layer: 0 },
  void: { name: 'Otwór w stropie', color: '#ffffff', y: 0, layer: 5 },
};

export const WALL_KINDS = {
  wall: { name: 'Ściana', t: 0.12, h: null, color2d: '#2b2f33', color3d: '#f6f4ef' },
  fence: { name: 'Ogrodzenie', t: 0.05, h: 1.2, color2d: '#8b6b4a', color3d: '#9c7a55' },
  hedge: { name: 'Żywopłot', t: 0.6, h: 1.6, color2d: '#4f8a3c', color3d: '#4f8a3c' },
  slats: { name: 'Ścianka z listew', t: 0.045, h: null, color2d: '#c9a46e', color3d: '#d8b889' },
  railing: { name: 'Balustrada z listew', t: 0.045, h: 1.0, color2d: '#c9a46e', color3d: '#d8b889' },
};

export const OPENING_TYPES = {
  window: { name: 'Okno', w: 1.2, h: 1.2, sill: 0.9 },
  door: { name: 'Drzwi', w: 0.9, h: 2.1, sill: 0 },
  slide: { name: 'Drzwi przesuwne / tarasowe', w: 2.4, h: 2.2, sill: 0 },
  gap: { name: 'Otwór (bez drzwi)', w: 0.9, h: 2.1, sill: 0 },
};

// ---------- translated names (read at use time, so switching language updates everything) ----------
const named = (obj, prefix, keyOf = (k) => k) => {
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'object') Object.defineProperty(v, 'name', { get: () => t(prefix + keyOf(k, v)), configurable: true, enumerable: true });
  }
};
for (const c of CATALOG) Object.defineProperty(c, 'name', { get: () => t('item.' + c.type), configurable: true, enumerable: true });
named(ZONE_TYPES, 'zone.');
named(WALL_KINDS, 'wall.');
named(OPENING_TYPES, 'open.');
for (const k of Object.keys(POOL_SHAPES)) Object.defineProperty(POOL_SHAPES, k, { get: () => t('shape.' + k), enumerable: true, configurable: true });
for (const k of Object.keys(FIRE_STYLES)) Object.defineProperty(FIRE_STYLES, k, { get: () => t('fire.' + k), enumerable: true, configurable: true });
for (const k of Object.keys(FENCE_STYLES)) Object.defineProperty(FENCE_STYLES, k, { get: () => t('fs.' + k), enumerable: true, configurable: true });
for (const k of Object.keys(STAIR_STYLES)) Object.defineProperty(STAIR_STYLES, k, { get: () => t('stair.' + k), enumerable: true, configurable: true });
for (const k of Object.keys(RAILINGS)) Object.defineProperty(RAILINGS, k, { get: () => t('rail.' + k), enumerable: true, configurable: true });
for (const k of Object.keys(ROOF_TYPES)) Object.defineProperty(ROOF_TYPES, k, { get: () => t('roof.' + k), enumerable: true, configurable: true });
