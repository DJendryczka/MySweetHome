// Floor-plan underlay: an image, a PDF page or a DXF drawing shown under the 2D plan,
// so walls can be traced on top of it. Stored per project in this browser (IndexedDB).
//
// Underlay object:
//   { kind: 'image', src, w, h, x, y, mpp, opacity, visible }   // w/h in pixels, mpp = metres per pixel
//   { kind: 'vector', segs: [x1,y1,x2,y2,…], w, h, x, y, mpp, opacity, visible } // segs in metres, mpp = scale factor
// A local point (lx, ly) is drawn at world (x + lx·mpp, y + ly·mpp).

const MAX_PX = 3000;

function readAs(file, how) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r[how](file);
  });
}
function loadImg(src) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image')); i.src = src; });
}
// scale big images down so they stay light
async function imageFromCanvasOrSrc(src) {
  const img = await loadImg(src);
  const k = Math.min(1, MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
  if (k === 1) return { src, w: img.naturalWidth, h: img.naturalHeight };
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return { src: c.toDataURL('image/png'), w: c.width, h: c.height };
}

async function fromPdf(file) {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const page = await pdf.getPage(1);
  const v1 = page.getViewport({ scale: 1 });
  const scale = Math.min(4, MAX_PX / Math.max(v1.width, v1.height));
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
  return { src: c.toDataURL('image/png'), w: c.width, h: c.height };
}

// ---- DXF: lines, polylines, arcs, circles, blocks -> segments in metres ----
const UNIT = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };
async function fromDxf(file) {
  const { DxfParser } = await import('dxf-parser');
  const dxf = new DxfParser().parseSync(await file.text());
  if (!dxf) throw new Error('dxf');
  const segs = [];
  const arc = (cx, cy, r, a0, a1, T) => {
    if (a1 < a0) a1 += Math.PI * 2;
    const n = Math.max(6, Math.ceil(((a1 - a0) / (Math.PI * 2)) * 48));
    let px = cx + r * Math.cos(a0), py = cy + r * Math.sin(a0);
    for (let i = 1; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n, qx = cx + r * Math.cos(a), qy = cy + r * Math.sin(a);
      line(px, py, qx, qy, T); px = qx; py = qy;
    }
  };
  const line = (x1, y1, x2, y2, T) => {
    const [a, b] = T(x1, y1), [c, d] = T(x2, y2);
    segs.push(a, b, c, d);
  };
  const poly = (vs, closed, T) => {
    for (let i = 0; i + 1 < vs.length; i++) line(vs[i].x, vs[i].y, vs[i + 1].x, vs[i + 1].y, T);
    if (closed && vs.length > 2) line(vs.at(-1).x, vs.at(-1).y, vs[0].x, vs[0].y, T);
  };
  const walk = (ents, T, depth) => {
    for (const e of ents || []) {
      if (e.visible === false || e.inPaperSpace) continue;
      if (e.type === 'LINE' && e.vertices?.length >= 2) line(e.vertices[0].x, e.vertices[0].y, e.vertices[1].x, e.vertices[1].y, T);
      else if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') && e.vertices?.length) poly(e.vertices, e.shape, T);
      else if (e.type === 'ARC') arc(e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle, T);
      else if (e.type === 'CIRCLE') arc(e.center.x, e.center.y, e.radius, 0, Math.PI * 2, T);
      else if (e.type === 'SPLINE') poly(e.fitPoints?.length ? e.fitPoints : e.controlPoints || [], e.closed, T);
      else if (e.type === 'INSERT' && depth < 6) {
        const b = dxf.blocks?.[e.name];
        if (!b) continue;
        const sx = e.xScale ?? 1, sy = e.yScale ?? 1, r = ((e.rotation || 0) * Math.PI) / 180;
        const bx = b.position?.x || 0, by = b.position?.y || 0, px = e.position?.x || 0, py = e.position?.y || 0;
        const c = Math.cos(r), s = Math.sin(r);
        walk(b.entities, (x, y) => {
          const lx = (x - bx) * sx, ly = (y - by) * sy;
          return T(px + lx * c - ly * s, py + lx * s + ly * c);
        }, depth + 1);
      }
    }
  };
  walk(dxf.entities, (x, y) => [x, y], 0);
  if (!segs.length) throw new Error('empty');
  // units: header or a guess from the size (house drawings in mm are thousands of units wide)
  let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
  for (let i = 0; i < segs.length; i += 2) {
    xmin = Math.min(xmin, segs[i]); xmax = Math.max(xmax, segs[i]);
    ymin = Math.min(ymin, segs[i + 1]); ymax = Math.max(ymax, segs[i + 1]);
  }
  let u = UNIT[dxf.header?.$INSUNITS];
  if (!u) { const size = Math.max(xmax - xmin, ymax - ymin); u = size > 2000 ? 0.001 : size > 200 ? 0.01 : 1; }
  // to metres, origin top-left, y downwards like the plan
  const out = new Array(segs.length);
  for (let i = 0; i < segs.length; i += 2) {
    out[i] = +((segs[i] - xmin) * u).toFixed(4);
    out[i + 1] = +((ymax - segs[i + 1]) * u).toFixed(4);
  }
  return { segs: out, w: (xmax - xmin) * u, h: (ymax - ymin) * u };
}

export async function underlayFromFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.dwg')) throw Object.assign(new Error('dwg'), { code: 'dwg' });
  if (name.endsWith('.dxf')) {
    const v = await fromDxf(file);
    return { kind: 'vector', ...v, x: 0, y: 0, mpp: 1, opacity: 0.8, visible: true, name: file.name };
  }
  const im = name.endsWith('.pdf') || file.type === 'application/pdf'
    ? await fromPdf(file)
    : await imageFromCanvasOrSrc(await readAs(file, 'readAsDataURL'));
  // first guess: the drawing is about 20 m wide; calibrate to get it exact
  return { kind: 'image', ...im, x: 0, y: 0, mpp: 20 / im.w, opacity: 0.5, visible: true, name: file.name };
}

export function underlayBounds(u) {
  return { x0: u.x, y0: u.y, x1: u.x + u.w * u.mpp, y1: u.y + u.h * u.mpp };
}

// ---- persistence (IndexedDB, one record per project) ----
const DB = 'mysweethome', STORE = 'underlays';
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode), s = t.objectStore(STORE);
    const r = fn(s);
    t.oncomplete = () => res(r?.result);
    t.onerror = () => rej(t.error);
  });
}
export const saveUnderlay = (key, u) => tx('readwrite', (s) => (u ? s.put(u, key) : s.delete(key))).catch((e) => console.warn('underlay save', e));
export const loadUnderlay = (key) => tx('readonly', (s) => s.get(key)).catch(() => null);
