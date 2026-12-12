// 3D view: rebuilds a Three.js scene from the project whenever it changes.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { num } from './i18n.js';
import { buildItem, mat, GLASS, ZONE_TYPES, WALL_KINDS, CATALOG_BY } from './catalog.js';
import { len, dir, wallHeight, polyArea, polyCentroid, zoneOrder, pointInPoly, zoneTop, roofGeom, upperFloorY, itemCorners, houseBounds } from './model.js';

// ---------- fences: pickets / solid boards / welded panels / chain-link, with gates ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const UNIT = new THREE.BoxGeometry(1, 1, 1);
export const FENCE_COLORS = { pickets: '#9c7a55', boards: '#8a6a4a', panel: '#3d4a3f', mesh: '#3d4a3f' };

function buildFence(g, w, L, H, ops) {
  const style = w.fstyle || 'pickets', metal = style === 'panel' || style === 'mesh';
  const col = w.color || FENCE_COLORS[style];
  const batches = new Map(); // material -> boxes [x0,x1,y0,y1,t]
  const box = (material, x0, x1, y0, y1, t) => {
    if (x1 - x0 < 0.002 || y1 - y0 < 0.002) return;
    if (!batches.has(material)) batches.set(material, []);
    batches.get(material).push([x0, x1, y0, y1, t]);
  };
  const M = mat(col), P = mat(metal ? '#2f3a31' : '#6f5238'), F = mat(metal ? '#2f3a31' : '#5f4630');
  const NET = mat(col, { transparent: true, opacity: 0.35, depthWrite: false });
  const fill = (a, b, h0, h1) => {
    if (style === 'boards') { box(M, a, b, h0 + 0.05, h1, 0.03); return; }
    if (style === 'pickets') {
      box(F, a, b, h0 + 0.2, h0 + 0.27, 0.03); box(F, a, b, h1 - 0.3, h1 - 0.23, 0.03);
      const n = Math.max(1, Math.round((b - a) / 0.13));
      for (let i = 0; i < n; i++) { const x = a + ((i + 0.5) * (b - a)) / n; box(M, x - 0.04, x + 0.04, h0 + 0.06, h1, 0.022); }
      return;
    }
    if (style === 'panel') {
      box(M, a, b, h0 + 0.06, h0 + 0.1, 0.03); box(M, a, b, h1 - 0.04, h1, 0.03);
      for (const f of [0.33, 0.66]) box(M, a, b, h0 + (h1 - h0) * f - 0.005, h0 + (h1 - h0) * f + 0.005, 0.01);
      const n = Math.max(1, Math.round((b - a) / 0.2));
      for (let i = 0; i <= n; i++) { const x = a + (i * (b - a)) / n; box(M, x - 0.005, x + 0.005, h0 + 0.06, h1, 0.01); }
      return;
    }
    // chain-link: see-through mesh + top wire
    box(NET, a, b, h0 + 0.03, h1, 0.005);
    box(M, a, b, h1 - 0.02, h1, 0.02);
  };
  // spans between gates, posts every ≤ 2.5 m
  let cur = 0;
  const spans = [];
  for (const o of ops) { if (o.a > cur) spans.push([cur, o.a]); cur = o.b; }
  if (cur < L) spans.push([cur, L]);
  const post = (x, big) => { const s = big ? 0.06 : metal ? 0.03 : 0.045; box(P, x - s, x + s, 0, H + 0.05, s * 2); };
  for (const [a, b] of spans) {
    fill(a, b, 0, H);
    const n = Math.max(1, Math.ceil((b - a) / 2.5));
    for (let i = 0; i <= n; i++) post(a + ((b - a) * i) / n, false);
  }
  // gates: closed leaf in a frame, sturdy posts on both sides
  for (const o of ops) {
    const gh = Math.min(H, o.h || H);
    post(o.a, true); post(o.b, true);
    if (o.type === 'door') {
      fill(o.a + 0.08, o.b - 0.08, 0.04, gh);
      box(F, o.a + 0.07, o.b - 0.07, 0.04, 0.09, 0.04); box(F, o.a + 0.07, o.b - 0.07, gh - 0.05, gh, 0.04);
    } else {
      const mid = (o.a + o.b) / 2; // two leaves
      for (const [a, b] of [[o.a + 0.08, mid - 0.01], [mid + 0.01, o.b - 0.08]]) {
        fill(a, b, 0.04, gh);
        box(F, a, b, 0.04, 0.09, 0.04); box(F, a, b, gh - 0.05, gh, 0.04);
        box(F, a, a + 0.05, 0.04, gh, 0.04); box(F, b - 0.05, b, 0.04, gh, 0.04);
      }
    }
  }
  for (const [material, list] of batches) {
    const im = new THREE.InstancedMesh(UNIT, material, list.length);
    list.forEach(([x0, x1, y0, y1, t], i) => {
      _p.set((x0 + x1) / 2, (y0 + y1) / 2, 0); _s.set(x1 - x0, y1 - y0, t);
      im.setMatrixAt(i, _m.compose(_p, _q, _s));
    });
    im.castShadow = !material.transparent; im.receiveShadow = true;
    g.add(im);
  }
}

// top line of a shaped window, from its right end (b) back to its left end (a)
function winTop(o, a, b, sill, top, k = 1, L = 0) {
  const W = b - a, min = sill + 0.1, pts = [];
  // auto: the higher side faces the middle of the wall (under the ridge on a gable)
  const high = o.topHigh === 'start' || o.topHigh === 'end' ? o.topHigh : (a + b) / 2 < L / 2 ? 'end' : 'start';
  const tan = Math.tan(((o.topAngle ?? 35) * Math.PI) / 180);
  const N = o.topShape === 'arch' ? 24 : 1;
  const y = (x) => {
    if (o.topShape === 'slope') return Math.max(min, top - (high === 'end' ? b - x : x - a) * tan * k);
    if (o.topShape === 'gable') return Math.max(min, top - Math.abs(x - (a + b) / 2) * tan * k);
    const rise = Math.min(top - min, (o.topRise ?? W / 2) * k), u = (x - (a + b) / 2) / (W / 2);
    return top - rise + rise * Math.sqrt(Math.max(0, 1 - u * u));
  };
  if (o.topShape === 'gable') return [[b, y(b)], [(a + b) / 2, y((a + b) / 2)], [a, y(a)]];
  for (let i = 0; i <= N; i++) { const x = b - (W * i) / N; pts.push([x, y(x)]); }
  return pts;
}

export class View3D {
  constructor(host, store) {
    this.host = host;
    this.store = store;
    this.lowWalls = false;
    this.showLabels = true;
    this.levelView = 'all'; // all = with roof, cut = both floors without roof, ground = ground floor only
    this.clipMats = [];

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.localClippingEnabled = true;
    host.appendChild(r.domElement);
    this.lr = new CSS2DRenderer();
    this.lr.domElement.className = 'labels3d';
    host.appendChild(this.lr.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = null;
    this.cam = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
    this.ctl = new OrbitControls(this.cam, r.domElement);
    this.ctl.enableDamping = true;
    this.ctl.maxPolarAngle = Math.PI / 2 - 0.03;
    this.ctl.minDistance = 1;
    this.ctl.maxDistance = 120;

    this.walk = new PointerLockControls(this.cam, r.domElement);
    this.keys = new Set();
    this.walk.addEventListener('unlock', () => this.exitWalk());
    addEventListener('keydown', (e) => { if (this.walk.isLocked) this.keys.add(e.code); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8a7c, 1.15));
    const sun = (this.sun = new THREE.DirectionalLight(0xffffff, 1.6));
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    this.scene.add(sun, sun.target);

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), mat('#b9c7a8'));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.labels = new THREE.Group();
    this.scene.add(this.labels);
    this.helper = null;

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);

    // click (without dragging) selects
    let down = null;
    r.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    r.domElement.addEventListener('pointerup', (e) => {
      if (!down || this.walk.isLocked) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) this.pick(e);
      down = null;
    });

    r.domElement.addEventListener('dblclick', (e) => {
      if (this.walk.isLocked) return;
      const o = this.hitObject(e);
      if (o) this.focusObject(o);
    });

    this.clock = new THREE.Clock();
    this.goal = null;
    this.dirty = true;
    r.setAnimationLoop(() => this.loop());
    this.rebuild();
    this.fit(false);
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.lr.setSize(w, h);
  }

  // house = real walls only; all = everything incl. the yard
  bounds(all = false) {
    const p = this.store.p, b = new THREE.Box2(new THREE.Vector2(Infinity, Infinity), new THREE.Vector2(-Infinity, -Infinity));
    const add = (x, y) => b.expandByPoint(new THREE.Vector2(x, y));
    for (const w of p.walls) if (all || !w.kind || w.kind === 'wall') { add(w.x1, w.y1); add(w.x2, w.y2); }
    if (all || b.isEmpty()) {
      for (const z of p.zones) for (const [x, y] of z.points) add(x, y);
      for (const it of p.items) add(it.x, it.y);
    }
    if (b.isEmpty()) b.set(new THREE.Vector2(-5, -5), new THREE.Vector2(5, 5));
    return b;
  }

  // sun and shadows always cover the whole plot
  placeSun() {
    const b = this.bounds(true), c = b.getCenter(new THREE.Vector2()), s = b.getSize(new THREE.Vector2());
    const r = Math.max(s.x, s.y, 4);
    this.sun.position.set(c.x - r * 0.6, r * 1.4, c.y + r * 0.8);
    this.sun.target.position.set(c.x, 0, c.y);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -r * 0.9; sc.right = sc.top = r * 0.9; sc.far = r * 6;
    sc.updateProjectionMatrix();
  }

  moveTo(p, t, animate = true) {
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.goal = { p, t };
    else { this.cam.position.copy(p); this.ctl.target.copy(t); }
  }

  fit(animate = true, top = false, all = false) {
    const b = this.bounds(all);
    const c = b.getCenter(new THREE.Vector2()), s = b.getSize(new THREE.Vector2());
    const r = Math.max(s.x, s.y, 4);
    const t = new THREE.Vector3(c.x, 0, c.y);
    const p = top ? new THREE.Vector3(c.x, r * 1.9, c.y + 0.01) : new THREE.Vector3(c.x + r * 0.75, r * 1.05, c.y + r * 1.25);
    this.placeSun();
    this.moveTo(p, t, animate);
  }

  // orbit around one object (double-click in 3D, or "show selected")
  focusObject(obj) {
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    const r = Math.max(sz.x, sz.y, sz.z, 1.5);
    const dir = this.cam.position.clone().sub(this.ctl.target).normalize();
    if (dir.y < 0.35) { dir.y = 0.35; dir.normalize(); }
    this.moveTo(c.clone().add(dir.multiplyScalar(r * 1.9 + 1.5)), c);
  }
  focusSelected() {
    const sel = this.store.sel;
    if (!sel) return this.fit(true);
    const ref = sel.kind === 'opening' ? { kind: 'wall', id: this.store.get(sel)?.wallId } : sel;
    const obj = this.world.children.find((o) => o.userData.ref?.kind === ref.kind && o.userData.ref?.id === ref.id);
    if (obj) this.focusObject(obj);
  }
  setHouseOnly(v) { this.houseOnly = v; this.rebuild(); }

  setLowWalls(v) { this.lowWalls = v; this.rebuild(); }
  setLevelView(v) { this.levelView = v; this.rebuild(); }

  // ceiling slab between the floors (with holes above the stairs), gable roof and gable walls
  buildUpper(p, rg, H0, F, withRoof) {
    const hb = rg ? rg.hb : null;
    if (!hb) return;
    const shape = new THREE.Shape([[hb.x0, hb.y0], [hb.x1, hb.y0], [hb.x1, hb.y1], [hb.x0, hb.y1]].map(([x, y]) => new THREE.Vector2(x, -y)));
    // holes: above the stairs (the top part, as long as set) and 'opening in the floor' zones; touching holes merge into one rectangle
    let holes = [];
    for (const it of p.items) {
      if (it.lvl || !/stairs/.test(it.type)) continue;
      const hl = Math.max(0.3, Math.min(it.d, it.hole || it.d)), r = (it.rot * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r);
      holes.push([[-it.w / 2, -it.d / 2], [it.w / 2, -it.d / 2], [it.w / 2, -it.d / 2 + hl], [-it.w / 2, -it.d / 2 + hl]]
        .map(([x, z]) => [it.x + x * cs - z * sn, it.y + x * sn + z * cs]));
    }
    for (const z of p.zones) if (z.type === 'void' && z.lvl && z.points.length > 2) holes.push(z.points.map(([x, y]) => [x, y]));
    const bb = (h) => { const xs = h.map((q) => q[0]), ys = h.map((q) => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
    for (let merged = true; merged;) {
      merged = false;
      for (let i = 0; i < holes.length && !merged; i++) for (let j = i + 1; j < holes.length && !merged; j++) {
        const A = bb(holes[i]), Bb = bb(holes[j]);
        if (A[0] <= Bb[2] + 0.01 && Bb[0] <= A[2] + 0.01 && A[1] <= Bb[3] + 0.01 && Bb[1] <= A[3] + 0.01) {
          const x0 = Math.min(A[0], Bb[0]), y0 = Math.min(A[1], Bb[1]), x1 = Math.max(A[2], Bb[2]), y1 = Math.max(A[3], Bb[3]);
          holes.splice(j, 1); holes[i] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; merged = true;
        }
      }
    }
    // keep holes inside the slab
    holes = holes.map((h) => h.map(([x, y]) => [Math.max(hb.x0 + 0.01, Math.min(hb.x1 - 0.01, x)), Math.max(hb.y0 + 0.01, Math.min(hb.y1 - 0.01, y))]));
    for (const h of holes) {
      const pts = h.map(([x, y]) => new THREE.Vector2(x, -y));
      if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
      shape.holes.push(new THREE.Path(pts.reverse()));
    }
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: F - H0, bevelEnabled: false }), [mat('#d9c3a0'), mat(WALL_KINDS.wall.color3d)]);
    slab.rotation.x = -Math.PI / 2; slab.position.y = H0; slab.receiveShadow = slab.castShadow = true;
    this.world.add(slab);
    if (!p.roof.on) return;
    const r = p.roof, { a, tan, along, c } = rg, cosA = 1 / Math.sqrt(1 + tan * tan), dT = r.thick / cosA, o = r.overhang, go = 0.3;
    const yU = (u) => F + r.h0 + (a - Math.abs(u)) * tan;
    const L = along === 'x' ? hb.x1 - hb.x0 : hb.y1 - hb.y0, start = along === 'x' ? hb.x0 : hb.y0;
    const place = (m, s0) => {
      if (along === 'x') { m.rotation.y = Math.PI / 2; m.position.set(s0, 0, c); } else m.position.set(c, 0, s0);
      m.castShadow = m.receiveShadow = true;
      this.world.add(m);
    };
    const gt = Math.max(0.1, ...p.walls.filter((w) => !w.lvl && (!w.kind || w.kind === 'wall')).map((w) => w.t));
    const gable = new THREE.Shape([[-a, H0], [a, H0], [a, yU(a)], [0, yU(0)], [-a, yU(-a)]].map(([x, y]) => new THREE.Vector2(x, y)));
    if (!p.walls.some((w) => w.gable)) for (const s0 of [start, start + L - gt]) place(new THREE.Mesh(new THREE.ExtrudeGeometry(gable, { depth: gt, bevelEnabled: false }), mat(WALL_KINDS.wall.color3d)), s0);
    if (!withRoof) return;
    // two roof slabs built in the slope plane, so roof windows can cut holes in them
    const sin = tan * cosA, cos = cosA, S = (a + o) / cos + r.thick * tan, ax = along === 'x';
    const roofMat = mat(r.color || '#4b4f54', { roughness: 0.9 });
    const wins = p.items.filter((it) => it.type === 'roof-window' && it.lvl);
    for (const sg of [-1, 1]) {
      const R = ax ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const D = ax ? new THREE.Vector3(0, sin, -sg * cos) : new THREE.Vector3(-sg * cos, sin, 0);
      const N = new THREE.Vector3().crossVectors(R, D);
      const Nout = ax ? new THREE.Vector3(0, cos, sg * sin) : new THREE.Vector3(sg * sin, cos, 0);
      const E = ax ? new THREE.Vector3(start - go, F + r.h0 - o * tan, c + sg * (a + o)) : new THREE.Vector3(c + sg * (a + o), F + r.h0 - o * tan, start - go);
      const origin = N.dot(Nout) > 0 ? E.clone() : E.clone().addScaledVector(Nout, r.thick);
      const M = new THREE.Matrix4().makeBasis(R, D, N).setPosition(origin);
      const shape = new THREE.Shape([[0, 0], [L + 2 * go, 0], [L + 2 * go, S], [0, S]].map(([x, y]) => new THREE.Vector2(x, y)));
      const mine = [];
      for (const it of wins) {
        const acr = (ax ? it.y : it.x) - c;
        if (Math.sign(acr || 1) !== sg) continue;
        const uc = (ax ? it.x : it.y) - (start - go), vc = (o + a - Math.abs(acr)) / cos;
        const u0 = uc - it.w / 2, u1 = uc + it.w / 2, v0 = Math.max(0.05, vc - it.d / 2), v1 = Math.min(S - 0.05, vc + it.d / 2);
        if (u0 < 0.05 || u1 > L + 2 * go - 0.05 || v1 - v0 < 0.1) continue;
        shape.holes.push(new THREE.Path([[u0, v0], [u0, v1], [u1, v1], [u1, v0]].map(([x, y]) => new THREE.Vector2(x, y))));
        mine.push({ it, u0, u1, v0, v1 });
      }
      const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: r.thick, bevelEnabled: false }), roofMat);
      slab.applyMatrix4(M); slab.castShadow = slab.receiveShadow = true;
      this.world.add(slab);
      // light ceiling lining on the underside (what you see from inside the attic)
      const lining = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false }), mat('#eeebe4'));
      lining.applyMatrix4(new THREE.Matrix4().makeBasis(R, D, N).setPosition(N.dot(Nout) > 0 ? E.clone().addScaledVector(Nout, -0.013) : E));
      lining.receiveShadow = true;
      this.world.add(lining);
      // window: frame and glass in the slope plane (local z runs along N, from origin)
      const zTop = N.dot(Nout) > 0 ? r.thick : 0, zIn = r.thick - zTop, dir = zTop > zIn ? 1 : -1;
      for (const { it, u0, u1, v0, v1 } of mine) {
        const g = new THREE.Group(), fc = it.color || '#3d3f42', fw = 0.06;
        const box = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); };
        const fm = mat(fc), zt = zTop + dir * 0.03, zm = (zTop + zIn) / 2;
        const W = u1 - u0, H = v1 - v0, cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
        box(W + 0.08, fw, r.thick + 0.06, cu, v0 + fw / 2 - 0.04, zm + dir * 0.03, fm);
        box(W + 0.08, fw, r.thick + 0.06, cu, v1 - fw / 2 + 0.04, zm + dir * 0.03, fm);
        box(fw, H + 0.08, r.thick + 0.06, u0 + fw / 2 - 0.04, cv, zm + dir * 0.03, fm);
        box(fw, H + 0.08, r.thick + 0.06, u1 - fw / 2 + 0.04, cv, zm + dir * 0.03, fm);
        box(W - 0.04, H - 0.04, 0.01, cu, cv, zt - dir * 0.02, GLASS);
        box(W - 0.04, 0.03, 0.03, cu, v1 - 0.06, zt, fm);
        g.applyMatrix4(M);
        g.userData.ref = { kind: 'item', id: it.id };
        this.world.add(g);
      }
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(ax ? L + 2 * go : 0.22, 0.1, ax ? 0.22 : L + 2 * go), roofMat);
    cap.position.set(ax ? start + L / 2 : c, yU(0) + dT + 0.02, ax ? c : start + L / 2);
    cap.castShadow = true;
    this.world.add(cap);
  }
  setLabels(v) { this.showLabels = v; this.labels.visible = v; }

  enterWalk() {
    const b = this.bounds(), c = b.getCenter(new THREE.Vector2());
    this.savedCam = { p: this.cam.position.clone(), t: this.ctl.target.clone() };
    this.ctl.enabled = false;
    this.cam.position.set(c.x, 1.65, c.y);
    this.cam.lookAt(c.x, 1.65, c.y - 1);
    this.walk.lock();
  }
  exitWalk() {
    this.ctl.enabled = true;
    if (this.savedCam) { this.cam.position.copy(this.savedCam.p); this.ctl.target.copy(this.savedCam.t); this.savedCam = null; }
    this.onWalkEnd?.();
  }

  screenshot() { this.renderer.render(this.scene, this.cam); return this.renderer.domElement.toDataURL('image/png'); }

  hitObject(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(v, this.cam);
    for (const h of rc.intersectObjects(this.world.children, true)) {
      let o = h.object;
      while (o && !o.userData.ref) o = o.parent;
      if (o) return o;
    }
    return null;
  }

  pick(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(v, this.cam);
    const hits = rc.intersectObjects(this.world.children, true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.ref) o = o.parent;
      if (o) { this.store.select(o.userData.ref); return; }
    }
    this.store.select(null);
  }

  dispose(obj) {
    obj.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.geometry && o.geometry !== UNIT) o.geometry.dispose();
    });
  }

  rebuild() {
    this.dispose(this.world);
    this.world.clear();
    for (const l of [...this.labels.children]) { l.element?.remove(); this.labels.remove(l); }
    const p = this.store.p;
    const k = this.lowWalls ? 0.4 : 1;
    for (const m of this.clipMats) m.dispose();
    this.clipMats = [];
    const H0 = p.settings.wallHeight, F = upperFloorY(p), rg = roofGeom(p);
    const showUpper = !this.lowWalls && this.levelView !== 'ground';
    const hasUpper = p.roof.on || p.walls.some((w) => w.lvl) || p.items.some((i) => i.lvl) || p.zones.some((z) => z.lvl);
    const lift = (o) => (o.lvl ? F : 0);
    const skip = (o) => o.lvl && !showUpper;
    // upper floor under the roof: walls and furniture are cut by the roof slopes and the flat ceiling
    let planes = null;
    if (p.roof.on && rg) {
      const A = rg.along === 'x' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), base = F + p.roof.h0;
      planes = [
        new THREE.Plane(A.clone().multiplyScalar(-rg.tan).sub(Y), base + (rg.a + rg.c) * rg.tan).normalize(),
        new THREE.Plane(A.clone().multiplyScalar(rg.tan).sub(Y), base + (rg.a - rg.c) * rg.tan).normalize(),
        new THREE.Plane(Y.clone().negate(), F + p.roof.flat),
      ];
    }
    const caches = [new Map(), new Map()];
    // gable walls are cut only by the roof slopes, everything else also by the flat ceiling
    const clip = (obj, gable = false) => {
      if (!planes) return;
      const cache = caches[gable ? 1 : 0], pl = gable ? planes.slice(0, 2) : planes;
      obj.traverse((o) => {
        if (!o.isMesh) return;
        const one = (m) => {
          if (!cache.has(m)) { const c = m.clone(); c.clippingPlanes = pl; c.side = THREE.DoubleSide; cache.set(m, c); this.clipMats.push(c); }
          return cache.get(m);
        };
        o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material);
      });
    };

    // zones
    const ordered = zoneOrder(p.zones);
    ordered.forEach((z, rank) => {
      if (z.points.length < 3 || skip(z) || z.type === 'void') return;
      if (this.houseOnly && z.type !== 'room' && z.type !== 'tile') return;
      const def = ZONE_TYPES[z.type] || ZONE_TYPES.room;
      const shape = new THREE.Shape(z.points.map(([x, y]) => new THREE.Vector2(x, -y)));
      // sit on top of any raised zone (deck) that contains this one
      const c0 = polyCentroid(z.points);
      let base = 0;
      for (const o of ordered.slice(0, rank)) {
        const od = ZONE_TYPES[o.type];
        if (od?.depth && o.points.length > 2 && pointInPoly(c0, o.points)) base = Math.max(base, zoneTop(o));
      }
      let geo, y = base + def.y + rank * 0.0015;
      // a deck is a solid block from the ground up to its own height (two-level terraces = two decks)
      if (def.depth) { y = def.y + rank * 0.0015; geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.02, zoneTop(z) - def.y), bevelEnabled: false }); }
      else geo = new THREE.ShapeGeometry(shape);
      const m = new THREE.Mesh(geo, z.type === 'water'
        ? new THREE.MeshStandardMaterial({ color: z.color || def.color, transparent: true, opacity: 0.85, roughness: 0.1 })
        : mat(z.color || def.color));
      m.rotation.x = -Math.PI / 2;
      m.position.y = y + lift(z) + (z.lvl ? 0.003 : 0);
      m.receiveShadow = true;
      m.userData.ref = { kind: 'zone', id: z.id };
      this.world.add(m);
      const covered = (z.type === 'room' || z.type === 'tile') && showUpper && hasUpper && (!z.lvl || (p.roof.on && this.levelView === 'all'));
      if (z.name && z.type !== 'plot' && !covered) {
        const c = polyCentroid(z.points);
        const el = document.createElement('div');
        el.className = 'lbl3d';
        el.textContent = z.name;
        if (z.type === 'room' || z.type === 'tile') {
          const s = document.createElement('small');
          s.textContent = num(polyArea(z.points)) + ' m²';
          el.appendChild(s);
        }
        const o = new CSS2DObject(el);
        o.position.set(c.x, (z.type === 'room' || z.type === 'tile' ? 1.2 * k : 0.3) + lift(z), c.y);
        this.labels.add(o);
      }
    });

    // walls with openings
    const houseBoundsCache = houseBounds(p);
    for (const w of p.walls) {
      const L = len(w);
      if (L < 0.01 || skip(w)) continue;
      if (this.houseOnly && w.kind && w.kind !== 'wall') continue;
      const kind = WALL_KINDS[w.kind || 'wall'] || WALL_KINDS.wall;
      const H = w.gable && rg && p.roof.on ? p.roof.h0 + rg.a * rg.tan + 0.2 : wallHeight(p, w) * (w.kind === 'wall' || !w.kind ? k : 1);
      const g = new THREE.Group();
      const u = dir(w);
      g.position.set(w.x1, lift(w), w.y1);
      g.rotation.y = -Math.atan2(u.y, u.x);
      g.userData.ref = { kind: 'wall', id: w.id };
      const wallMat = mat(kind.color3d);
      // window / door frames in the frame colour (project default, or set per opening)
      const FW = 0.06;
      const bar = (x0, y0, x1, y1, m, dep = 0.08) => {
        const Lb = Math.hypot(x1 - x0, y1 - y0);
        if (Lb < 0.01) return;
        const b = new THREE.Mesh(new THREE.BoxGeometry(Lb + FW, FW, dep), m);
        b.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); b.rotation.z = Math.atan2(y1 - y0, x1 - x0); b.castShadow = true; g.add(b);
      };
      const frameOf = (o) => mat(o.frame || p.settings.frameColor || '#ffffff', { roughness: 0.6 });
      // which side of the wall is indoors (towards the middle of the house); local +z is the wall's left normal
      const hbx = houseBoundsCache, mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
      const inSide = hbx ? (((hbx.x0 + hbx.x1) / 2 - mid.x) * -u.y + ((hbx.y0 + hbx.y1) / 2 - mid.y) * u.x >= 0 ? 1 : -1) : 1;
      // inner window board (parapet) on the room side
      const innerSill = (o, a, b, y) => {
        if (!o.innerSill) return;
        const dep = w.t / 2 + 0.04, m = new THREE.Mesh(new THREE.BoxGeometry(b - a + 0.08, 0.03, dep), mat(o.innerSill, { roughness: 0.55 }));
        m.position.set((a + b) / 2, y - 0.015, inSide * dep / 2); m.castShadow = m.receiveShadow = true; g.add(m);
      };
      const seg = (s, e, h0, h1, m, t = w.t) => {
        if (e - s < 0.002 || h1 - h0 < 0.002) return;
        const b = new THREE.Mesh(new THREE.BoxGeometry(e - s, h1 - h0, t), m);
        b.position.set((s + e) / 2, (h0 + h1) / 2, 0);
        b.castShadow = m !== GLASS;
        b.receiveShadow = true;
        g.add(b);
      };
      if (w.kind === 'slats' || w.kind === 'railing') {
        // vertical battens (about 45 mm every 105 mm) with a top and bottom rail
        const sl = 0.045, step = 0.105, cnt = Math.max(1, Math.floor(L / step)), rail = w.kind === 'railing';
        const wm = mat(w.color || kind.color3d);
        const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(sl, 1, sl), wm, cnt), M = new THREE.Matrix4();
        const yb = rail ? 0.05 : 0, ht = H - yb - (rail ? 0.095 : 0.045);
        for (let i = 0; i < cnt; i++) {
          M.makeScale(1, ht, 1).setPosition((L - (cnt - 1) * step) / 2 + i * step, yb + ht / 2, 0);
          inst.setMatrixAt(i, M);
        }
        inst.castShadow = inst.receiveShadow = true; g.add(inst);
        seg(0, L, H - (rail ? 0.095 : 0.045), H, wm, rail ? 0.07 : 0.07);
        seg(0, L, 0, rail ? 0.05 : 0.045, wm, 0.07);
      } else if (w.kind === 'hedge' && w.style !== 'square') {
        // trimmed hedge: slightly tapered with a rounded top
        const hw = w.t / 2, bw = hw * 0.85, r = Math.min(hw * 0.9, H * 0.4, 0.35), sh = new THREE.Shape();
        sh.moveTo(-bw, 0); sh.lineTo(bw, 0); sh.lineTo(hw, H - r);
        sh.quadraticCurveTo(hw, H, hw - r, H); sh.lineTo(-hw + r, H); sh.quadraticCurveTo(-hw, H, -hw, H - r); sh.closePath();
        const hm = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: L, bevelEnabled: true, bevelSize: Math.min(0.12, hw * 0.4), bevelThickness: Math.min(0.12, hw * 0.4), bevelSegments: 4, curveSegments: 10 }),
          new THREE.MeshStandardMaterial({ color: kind.color3d, roughness: 1 }));
        hm.rotation.y = Math.PI / 2; hm.castShadow = hm.receiveShadow = true;
        g.add(hm);
      } else if (w.kind === 'fence') {
        const ops = p.openings.filter((o) => o.wallId === w.id)
          .map((o) => ({ ...o, a: Math.max(0, o.offset - o.w / 2), b: Math.min(L, o.offset + o.w / 2) }))
          .sort((a, b) => a.a - b.a);
        buildFence(g, w, L, H, ops);
      } else {
        const ext = w.kind === 'hedge' ? 0 : w.t / 2;
        const ops = p.openings.filter((o) => o.wallId === w.id)
          .map((o) => ({ ...o, a: Math.max(0, o.offset - o.w / 2), b: Math.min(L, o.offset + o.w / 2) }))
          .sort((a, b) => a.a - b.a);
        let cur = -ext;
        for (const o of ops) {
          if (o.a > cur) seg(cur, o.a, 0, H, wallMat);
          const top = Math.min(H, (o.sill + o.h) * k), sill = Math.min(H, o.sill * k);
          if (o.type === 'window' && (o.stack || 1) > 1) {
            // several windows one above the other in one opening, wall between them
            const n = Math.min(4, o.stack), gap = Math.max(0.05, (o.stackGap ?? 0.3) * k), wh = Math.max(0.15, (top - sill - gap * (n - 1)) / n);
            const fm = frameOf(o), h2 = FW / 2;
            seg(o.a, o.b, 0, sill, wallMat);
            seg(o.a, o.b, top, H, wallMat);
            for (let i = 0; i < n; i++) {
              const y0 = sill + i * (wh + gap), y1 = y0 + wh;
              seg(o.a, o.b, y0, y1, GLASS, 0.03);
              bar(o.a + h2, y0 + h2, o.b - h2, y0 + h2, fm); bar(o.a + h2, y1 - h2, o.b - h2, y1 - h2, fm);
              bar(o.a + h2, y0 + h2, o.a + h2, y1 - h2, fm); bar(o.b - h2, y0 + h2, o.b - h2, y1 - h2, fm);
              const np = o.panes || 1;
              for (let j = 1; j < np; j++) { const x = o.a + ((o.b - o.a) * j) / np; bar(x, y0 + h2, x, y1 - h2, fm); }
              if (i < n - 1) seg(o.a, o.b, y1, y1 + gap, wallMat);
              innerSill(o, o.a, o.b, y0);
            }
            seg(o.a, o.b, sill - 0.03, sill, mat('#ffffff'), w.t + 0.06);
            cur = o.b;
            continue;
          }
          if (o.type === 'window') innerSill(o, o.a, o.b, sill);
          if (o.type === 'window' && o.topShape && o.topShape !== 'rect') {
            // window with a sloped, pointed or arched top: wall above and glass follow the top line
            const pts = winTop(o, o.a, o.b, sill, top, k, L);
            const ext = (shape, d, z, m) => {
              const ms = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }), m);
              ms.position.z = z; ms.castShadow = m !== GLASS; ms.receiveShadow = true; g.add(ms);
            };
            const V = (x, y) => new THREE.Vector2(x, y);
            ext(new THREE.Shape([V(o.a, H), V(o.b, H), ...pts.map(([x, y]) => V(x, Math.min(H, y)))]), w.t, -w.t / 2, wallMat);
            ext(new THREE.Shape([V(o.a, sill), V(o.b, sill), ...pts.map(([x, y]) => V(x, Math.min(H, y)))]), 0.03, -0.015, GLASS);
            const fm = frameOf(o), h2 = FW / 2;
            bar(o.a + h2, sill + h2, o.b - h2, sill + h2, fm);
            bar(o.b - h2, sill + h2, o.b - h2, Math.min(H, pts[0][1]) - h2, fm);
            bar(o.a + h2, sill + h2, o.a + h2, Math.min(H, pts[pts.length - 1][1]) - h2, fm);
            for (let i = 0; i < pts.length - 1; i++) bar(pts[i][0], Math.min(H, pts[i][1]) - h2, pts[i + 1][0], Math.min(H, pts[i + 1][1]) - h2, fm);
            seg(o.a, o.b, 0, sill, wallMat);
            seg(o.a, o.b, sill - 0.03, sill, mat('#ffffff'), w.t + 0.06);
            cur = o.b;
            continue;
          }
          seg(o.a, o.b, top, H, wallMat);
          if (o.type === 'window') {
            seg(o.a, o.b, 0, sill, wallMat);
            seg(o.a, o.b, sill, top, GLASS, 0.03);
            seg(o.a, o.b, sill - 0.03, sill, mat('#ffffff'), w.t + 0.06);
            const fm = frameOf(o), h2 = FW / 2;
            bar(o.a + h2, sill + h2, o.b - h2, sill + h2, fm); bar(o.a + h2, top - h2, o.b - h2, top - h2, fm);
            bar(o.a + h2, sill + h2, o.a + h2, top - h2, fm); bar(o.b - h2, sill + h2, o.b - h2, top - h2, fm);
            // sashes: vertical bars between panes, and an optional transom near the top
            const np = o.panes || (o.b - o.a > 1.3 ? 2 : 1), Wd = o.b - o.a;
            for (let i = 1; i < np; i++) { const x = o.a + (Wd * i) / np; bar(x, sill + h2, x, top - h2, fm); }
            if (o.transom) { const y = top - Math.min(0.45, (top - sill) * 0.3); bar(o.a + h2, y, o.b - h2, y, fm); }
          } else if (o.type === 'slide') {
            seg(o.a, o.b, 0, top, GLASS, 0.03);
            const fm = frameOf(o), h2 = FW / 2;
            bar(o.a + h2, h2, o.b - h2, h2, fm); bar(o.a + h2, top - h2, o.b - h2, top - h2, fm);
            bar(o.a + h2, h2, o.a + h2, top - h2, fm); bar(o.b - h2, h2, o.b - h2, top - h2, fm);
            const np = o.panes || 2;
            for (let i = 1; i < np; i++) { const x = o.a + ((o.b - o.a) * i) / np; bar(x, h2, x, top - h2, fm, 0.1); }
          } else if (o.type === 'gap') {
            // plain opening, nothing in it
          } else {
            // door frame round the opening, then the leaf opened ~75°
            const fm = frameOf(o), h2 = 0.025;
            for (const [x0, y0, x1, y1] of [[o.a + h2, 0, o.a + h2, top], [o.b - h2, 0, o.b - h2, top], [o.a, top - h2, o.b, top - h2]]) {
              const Lb = Math.hypot(x1 - x0, y1 - y0), bb = new THREE.Mesh(new THREE.BoxGeometry(Lb, 0.05, w.t + 0.02), fm);
              bb.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); bb.rotation.z = Math.atan2(y1 - y0, x1 - x0); g.add(bb);
            }
            const hx = o.hinge ? o.b : o.a, v = o.hinge ? -1 : 1, s = o.swing ? -1 : 1;
            const ang = (75 * Math.PI) / 180, lw = o.b - o.a - 0.02;
            const dx = Math.cos(ang) * v, dz = Math.sin(ang) * s;
            const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, top - 0.01, 0.04), mat('#cdbba3'));
            leaf.position.set(hx + (dx * lw) / 2, (top - 0.01) / 2, (dz * lw) / 2);
            leaf.rotation.y = -Math.atan2(dz, dx);
            leaf.castShadow = true;
            g.add(leaf);
          }
          cur = o.b;
        }
        if (cur < L + ext) seg(cur, L + ext, 0, H, wallMat);
      }
      if (w.lvl) clip(g, !!w.gable);
      this.world.add(g);
    }

    // items
    for (const it of p.items) {
      if (skip(it) || (this.houseOnly && CATALOG_BY[it.type]?.cat === 'out')) continue;
      if (it.type === 'roof-window' && it.lvl && p.roof.on) continue; // built into the roof
      const g = buildItem(it);
      // stand on top of a raised zone (terrace deck) if the item is on one
      let base = 0;
      if (!it.lvl) for (const z of p.zones) {
        const zd = ZONE_TYPES[z.type];
        if (zd?.depth && z.points.length > 2 && pointInPoly({ x: it.x, y: it.y }, z.points)) base = Math.max(base, zoneTop(z));
      }
      g.position.set(it.x, base + lift(it) + (it.elev || 0) * (it.elev > 1 ? k : 1), it.y);
      g.rotation.y = (-it.rot * Math.PI) / 180;
      if (this.lowWalls && it.h + (it.elev || 0) > 1.2 && it.type !== 'tree' && it.type !== 'pine') g.scale.y = Math.max(0.35, (2.5 * k) / (it.h + (it.elev || 0)));
      g.userData.ref = { kind: 'item', id: it.id };
      if (it.lvl) clip(g);
      this.world.add(g);
    }
    if (showUpper && hasUpper) this.buildUpper(p, rg, H0, F, this.levelView === 'all');
    this.labels.visible = this.showLabels;
    this.placeSun();
    this.highlight();
  }

  highlight() {
    if (this.helper) { this.scene.remove(this.helper); this.helper.dispose?.(); this.helper = null; }
    const sel = this.store.sel;
    if (!sel || sel.kind === 'zone') return;
    const ref = sel.kind === 'opening' ? { kind: 'wall', id: this.store.get(sel)?.wallId } : sel;
    const obj = this.world.children.find((o) => o.userData.ref?.kind === ref.kind && o.userData.ref?.id === ref.id);
    if (!obj) return;
    this.helper = new THREE.BoxHelper(obj, 0xf07c1e);
    this.scene.add(this.helper);
  }

  loop() {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (!this.host.offsetParent && !document.fullscreenElement) return;
    if (this.walk.isLocked) {
      const sp = (this.keys.has('ShiftLeft') ? 3.2 : 1.6) * dt;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) this.walk.moveForward(sp);
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) this.walk.moveForward(-sp);
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) this.walk.moveRight(-sp);
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) this.walk.moveRight(sp);
    } else {
      if (this.goal) {
        this.cam.position.lerp(this.goal.p, 0.1);
        this.ctl.target.lerp(this.goal.t, 0.1);
        if (this.cam.position.distanceTo(this.goal.p) < 0.02) this.goal = null;
      }
      this.ctl.update();
    }
    this.renderer.render(this.scene, this.cam);
    this.lr.render(this.scene, this.cam);
  }
}
