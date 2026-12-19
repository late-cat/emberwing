// Processed models (tools/process-assets.mjs): loaded once, normalised so the base sits at y = 0, the footprint is
// centred and the model has its real size in metres. Each gives its distance copies as plain geometries that share
// one material, ready for instancing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
/* real sizes: h = height, l = longest horizontal side (metres). face: yaw that turns the model's front to +Z */
export const SIZE = {
  house_timber_a: { h: 11 }, house_timber_b: { h: 15 }, house_stone_a: { h: 8.5 }, house_stone_b: { h: 13.5 }, tavern: { h: 12 }, market_hall: { h: 14 },
  church: { h: 44 }, watchtower: { h: 27 }, wall_tower: { h: 21 }, wall_segment: { h: 14 }, wall_straight_a: { l: 40 }, wall_straight_b: { l: 40 }, gatehouse: { h: 23 }, keep: { h: 36 }, citadel: { h: 110 },
  foundry: { h: 26 }, armoury: { h: 10 }, windmill: { h: 21 }, barn: { h: 9.5 }, granary_tower: { h: 15 }, fountain: { h: 5.5 }, pavilion: { h: 8.5 },
  bridge: { l: 74 }, lighthouse: { h: 34 }, harbor_crane: { h: 16 }, warship_a: { l: 48 }, warship_b: { l: 32 }, barge: { l: 24 },
  tent: { h: 4.8 }, cart: { h: 2.8 }, market_stall: { h: 3 }, powder_barrels: { h: 2.4 },
  cannon_a: { l: 5.2 }, cannon_wall: { l: 5.6 }, ballista_a: { l: 7 }, flak_gun: { l: 5.6 }, dragonbane: { l: 38 }, searchlight: { h: 5 },
  soldier_archer: { h: 2.1 }, soldier_gunner: { h: 2.1 }, saddle: { l: 1.5 },
  citadel_b: { h: 82 }, magazine: { h: 10.5 }, pier: { l: 62 }, warehouse: { h: 17 }, sea_fort: { h: 23 },
};
let manifest = null;
const cache = new Map();
export async function loadManifest() { return manifest || (manifest = await fetch('/assets/models/manifest.json').then(r => r.json())); }
export function floatGeo(g) {
  /* meshopt stores quantized ints: turn positions, normals and uvs back into floats before baking transforms */
  const out = g.clone();
  for (const k of ['position', 'normal', 'uv']) { const a = out.getAttribute(k); if (!a || (a.array instanceof Float32Array && !a.normalized)) continue;
    const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j); out.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); }
  out.deleteAttribute('tangent'); return out;
}
/* -> { lods: [geometry...], material, size: Vector3 (metres), top: [x, z] (unit direction of the raised part, weapons) } */
export function model(name) {
  if (cache.has(name)) return cache.get(name);
  const p = (async () => {
    await loadManifest();
    const [g, fg] = await Promise.all([loader.loadAsync(`/assets/models/${name}.glb`), manifest[name]?.far ? loader.loadAsync(`/assets/models/${name}_far.glb`).catch(() => null) : null]); g.scene.updateMatrixWorld(true);
    const found = []; let material = null;
    g.scene.traverse(o => { if (o.isMesh) { const m = /_lod(\d)$/.exec(o.name); found.push({ i: m ? +m[1] : 0, o }); material = material || o.material; } });
    found.sort((a, b) => a.i - b.i);
    const lods = found.map(f => { const geo = floatGeo(f.o.geometry); geo.applyMatrix4(f.o.matrixWorld); return geo; });
    /* clean distant copies with their own baked texture (tools/blender/far_lods.py) take the place of the reduced ones */
    let farMaterial = null; if (fg) { fg.scene.updateMatrixWorld(true); const F = []; fg.scene.traverse(o => { if (o.isMesh) { F.push(o); farMaterial = o.material; } }); F.sort((a, b) => (/_f1/.test(a.name) ? 0 : 1) - (/_f1/.test(b.name) ? 0 : 1)); lods.length = 1; for (const o of F) { const geo = floatGeo(o.geometry); geo.applyMatrix4(o.matrixWorld); lods.push(geo); } if (farMaterial.map) farMaterial.map.anisotropy = 8; farMaterial.envMapIntensity = 1.0; }
    const box = new THREE.Box3(); lods[0].computeBoundingBox(); box.copy(lods[0].boundingBox);
    const s3 = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), S = SIZE[name] || { h: 1 };
    const k = S.h ? S.h / s3.y : S.l / Math.max(s3.x, s3.z);
    for (const geo of lods) { geo.translate(-c.x, -box.min.y, -c.z); geo.scale(k, k, k); geo.computeBoundingSphere(); geo.computeBoundingBox(); }
    const mt = manifest[name]?.top || [0, 0], tl = Math.hypot(mt[0], mt[1]) || 1;
    material.envMapIntensity = 1.2;
    for (const t of [material.map, material.normalMap, material.roughnessMap]) if (t) t.anisotropy = 8;
    return { name, lods, material, farMaterial, size: s3.multiplyScalar(k), top: [mt[0] / tl, mt[1] / tl], long: s3.x >= s3.z ? 'x' : 'z' };
  })();
  cache.set(name, p); return p;
}
export function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909), (s ^= s >>> 16) >>> 0) / 4294967296); }
