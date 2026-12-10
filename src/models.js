// Ready-made 3D models (KayKit Furniture Bits, CC0 – www.kaylousberg.com) loaded from public/models.
// Every model is normalised (centred on x/z, standing on y = 0, front towards +z like our own items)
// and then stretched to the item's width / depth / height. Named materials can be tinted with the
// item's colour, so the colour picker in the panel keeps working.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const cache = new Map(); // name -> { scene, size }
let loading = null;

export function preloadModels(names, onReady) {
  if (loading) return loading;
  const loader = new GLTFLoader();
  const base = import.meta.env.BASE_URL + 'models/';
  loading = Promise.all([...new Set(names)].map((n) => loader.loadAsync(base + n)
    .then((g) => {
      const scene = g.scene;
      const box = new THREE.Box3().setFromObject(scene), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      const wrap = new THREE.Group();
      scene.position.set(-c.x, -box.min.y, -c.z);
      wrap.add(scene);
      wrap.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      cache.set(n, { scene: wrap, size });
    })
    .catch((e) => console.warn('model', n, e)))).then(() => onReady?.());
  return loading;
}

const tinted = new Map(); // material uuid + colour -> material
function tint(mat, color, k) {
  const key = mat.uuid + color + k;
  if (!tinted.has(key)) {
    const m = mat.clone();
    m.color = new THREE.Color(color).multiplyScalar(k);
    tinted.set(key, m);
  }
  return tinted.get(key);
}

// def.model = file name, def.tint = material names coloured with it.color ("…Dark"/"…Darker" get a darker shade)
export function modelInstance(def, it) {
  const m = cache.get(def.model);
  if (!m) return null;
  const g = m.scene.clone(true);
  const s = m.size;
  g.scale.set(it.w / Math.max(s.x, 1e-3), it.h / Math.max(s.y, 1e-3), it.d / Math.max(s.z, 1e-3));
  if (def.tint === '*' && it.color && it.color.toLowerCase() !== '#ffffff') {
    // textured models: the colour multiplies the whole texture
    g.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((x) => tint(x, it.color, 1)) : tint(o.material, it.color, 1); });
  } else if (Array.isArray(def.tint) && def.tint.length && it.color) {
    g.traverse((o) => {
      if (!o.isMesh) return;
      const swap = (mat) => {
        const base = def.tint.find((t) => mat.name === t || mat.name === t + 'Dark' || mat.name === t + 'Darker');
        if (!base) return mat;
        return tint(mat, it.color, mat.name === base ? 1 : mat.name.endsWith('Darker') ? 0.8 : 0.88);
      };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
  }
  const out = new THREE.Group();
  out.add(g);
  return out;
}
