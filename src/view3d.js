// 3D view: rebuilds a Three.js scene from the project whenever it changes.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { num } from './i18n.js';
import { buildItem, mat, GLASS, ZONE_TYPES, WALL_KINDS, CATALOG_BY } from './catalog.js';
import { len, dir, wallHeight, polyArea, polyCentroid, zoneOrder, pointInPoly, zoneTop } from './model.js';

export class View3D {
  constructor(host, store) {
    this.host = host;
    this.store = store;
    this.lowWalls = false;
    this.showLabels = true;

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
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
    obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }

  rebuild() {
    this.dispose(this.world);
    this.world.clear();
    for (const l of [...this.labels.children]) { l.element?.remove(); this.labels.remove(l); }
    const p = this.store.p;
    const k = this.lowWalls ? 0.4 : 1;

    // zones
    const ordered = zoneOrder(p.zones);
    ordered.forEach((z, rank) => {
      if (z.points.length < 3) return;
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
      m.position.y = y;
      m.receiveShadow = true;
      m.userData.ref = { kind: 'zone', id: z.id };
      this.world.add(m);
      if (z.name && z.type !== 'plot') {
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
        o.position.set(c.x, z.type === 'room' || z.type === 'tile' ? 1.2 * k : 0.3, c.y);
        this.labels.add(o);
      }
    });

    // walls with openings
    for (const w of p.walls) {
      const L = len(w);
      if (L < 0.01) continue;
      if (this.houseOnly && w.kind && w.kind !== 'wall') continue;
      const kind = WALL_KINDS[w.kind || 'wall'] || WALL_KINDS.wall;
      const H = wallHeight(p, w) * (w.kind === 'wall' || !w.kind ? k : 1);
      const g = new THREE.Group();
      const u = dir(w);
      g.position.set(w.x1, 0, w.y1);
      g.rotation.y = -Math.atan2(u.y, u.x);
      g.userData.ref = { kind: 'wall', id: w.id };
      const wallMat = mat(kind.color3d);
      const seg = (s, e, h0, h1, m, t = w.t) => {
        if (e - s < 0.002 || h1 - h0 < 0.002) return;
        const b = new THREE.Mesh(new THREE.BoxGeometry(e - s, h1 - h0, t), m);
        b.position.set((s + e) / 2, (h0 + h1) / 2, 0);
        b.castShadow = m !== GLASS;
        b.receiveShadow = true;
        g.add(b);
      };
      if (w.kind === 'fence') {
        // posts + boards
        const n = Math.max(1, Math.ceil(L / 2));
        for (let i = 0; i <= n; i++) seg((L / n) * i - 0.05, (L / n) * i + 0.05, 0, H + 0.05, mat('#7a5c3e'), 0.1);
        seg(0, L, 0.1, H, wallMat);
      } else {
        const ext = w.kind === 'hedge' ? 0 : w.t / 2;
        const ops = p.openings.filter((o) => o.wallId === w.id)
          .map((o) => ({ ...o, a: Math.max(0, o.offset - o.w / 2), b: Math.min(L, o.offset + o.w / 2) }))
          .sort((a, b) => a.a - b.a);
        let cur = -ext;
        for (const o of ops) {
          if (o.a > cur) seg(cur, o.a, 0, H, wallMat);
          const top = Math.min(H, (o.sill + o.h) * k), sill = Math.min(H, o.sill * k);
          seg(o.a, o.b, top, H, wallMat);
          if (o.type === 'window') {
            seg(o.a, o.b, 0, sill, wallMat);
            seg(o.a, o.b, sill, top, GLASS, 0.03);
            seg(o.a, o.b, sill - 0.03, sill, mat('#ffffff'), w.t + 0.06);
          } else if (o.type === 'slide') {
            seg(o.a, o.b, 0, top, GLASS, 0.03);
            seg((o.a + o.b) / 2 - 0.02, (o.a + o.b) / 2 + 0.02, 0, top, mat('#e8e8e8'), 0.05);
          } else {
            // door leaf, opened ~75°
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
      this.world.add(g);
    }

    // items
    for (const it of p.items) {
      if (this.houseOnly && CATALOG_BY[it.type]?.cat === 'out') continue;
      const g = buildItem(it);
      // stand on top of a raised zone (terrace deck) if the item is on one
      let base = 0;
      for (const z of p.zones) {
        const zd = ZONE_TYPES[z.type];
        if (zd?.depth && z.points.length > 2 && pointInPoly({ x: it.x, y: it.y }, z.points)) base = Math.max(base, zoneTop(z));
      }
      g.position.set(it.x, base + (it.elev || 0) * (it.elev > 1 ? k : 1), it.y);
      g.rotation.y = (-it.rot * Math.PI) / 180;
      if (this.lowWalls && it.h + (it.elev || 0) > 1.2 && it.type !== 'tree' && it.type !== 'pine') g.scale.y = Math.max(0.35, (2.5 * k) / (it.h + (it.elev || 0)));
      g.userData.ref = { kind: 'item', id: it.id };
      this.world.add(g);
    }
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
