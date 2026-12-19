// Forests and trees: firs, big and small oaks and maples, each placed where it would grow. Firs take the high and
// cold ground, oaks and maples the valleys; they mix in stands, thin out toward the treeline, line the field hedges,
// stand in rows in the orchards, crowd the river banks, and a few great oaks stand alone in the pastures.
// Every tree comes from the baked forest and field maps, in 500 m cells. Far cells draw the packs' own crossed
// cards (one draw per kind per cell, thinned with range by drawing only the first instances of a shuffled list); trees
// close to the camera are swapped for the full models. Leaves are alpha-tested with a mip alpha lift and sway.
// Models: "Realistic fir trees pack", "Oak trees pack", "Maple trees pack" by lolipop_1707 (Sketchfab, CC BY).
import * as THREE from 'three';
import { loader, rng } from './models.js';
import { MAP } from '../data/chapters.js';
import { hazeUniforms } from '../render/engine.js';

const CELL = 500, windU = { uWind: { value: 0 }, uNearR: { value: 130 }, tTSA: { value: null }, tTBurn: { value: null }, uTSize: { value: 9000 } };
/* slots: what one cell can draw. Each cell picks one variant per slot. h = [min, max] height in metres */
const SLOTS = [
  { kind: 'fir', lod: 'firs_lod', far: 'firs_far', names: [1, 2, 3, 4, 5, 6].map(i => `Christmas_tree_${i === 1 ? '' : i + '_'}LOD`), h: [13, 25], tint: [0.76, 0.9, 0.72] },
  { kind: 'oak', lod: 'oaks_lod', far: 'oaks_far', names: ['Big_oak_tree__001_', 'Big_oak_tree__002_', 'Big_oak_tree__003_'], h: [15, 23], tint: [0.88, 1.0, 0.72] },
  { kind: 'oakm', lod: 'oaks_lod', far: 'oaks_far', names: ['Medium_oak_tree__001_', 'Medium_oak_tree__002_', 'Medium_oak_tree__003_'], h: [8, 13], tint: [0.92, 1.02, 0.72] },
  { kind: 'maple', lod: 'maples_lod', far: 'maples_far', names: ['Acer_large_2_', 'Acer_large_3_', 'Acer_medium_1_', 'Acer_medium_2_'], h: [10, 18], tint: [1.0, 1.05, 0.7] },
  { kind: 'fruit', lod: 'maples_lod', far: 'maples_far', names: ['Acer_small_1_', 'Acer_small_2_', 'Acer_medium_3_'], h: [4.5, 6.5], tint: [0.95, 1.1, 0.7] },
];
const FIR = 0, OAK = 1, OAKM = 2, MAPLE = 3, FRUIT = 4, SHRUB = 4;   /* bushes are the small maples grown low and wide (FORM.bush), so they cost no draw of their own */
/* habits: the same few models grown differently. w = crown width against height, h = height factor, c = leaf colour factor.
   A stand of one habit reads as its own kind of tree from the air: poplar spires, pale birch, spreading pasture oaks,
   old dark firs, young bright ones, gold and red in autumn drifts. */
const FORM = {
  plain: { w: 1, h: 1, c: [1, 1, 1] }, bush: { w: 1.55, h: 0.5, c: [0.84, 0.9, 0.88] }, thorn: { w: 1.4, h: 0.42, c: [1.0, 0.9, 0.62] }, poplar: { w: 0.4, h: 1.75, c: [0.9, 1.04, 0.74] }, birch: { w: 0.66, h: 1.12, c: [1.3, 1.26, 0.8] }, wide: { w: 1.45, h: 0.82, c: [0.95, 1.0, 0.9] },
  giant: { w: 0.82, h: 1.42, c: [0.78, 0.84, 0.9] }, young: { w: 1.15, h: 0.5, c: [1.18, 1.2, 0.85] }, slim: { w: 0.7, h: 1.15, c: [0.9, 0.95, 1.0] },
  gold: { w: 1, h: 1, c: [1.7, 1.28, 0.42] }, amber: { w: 1, h: 0.95, c: [1.75, 0.95, 0.34] }, red: { w: 0.95, h: 0.9, c: [1.45, 0.6, 0.34] }, olive: { w: 1.1, h: 0.9, c: [1.05, 0.98, 0.62] }, dark: { w: 1, h: 1.08, c: [0.72, 0.82, 0.7] },
};
function floatGeo(g, mtx) {
  const out = g.clone();
  for (const k of ['position', 'normal', 'uv']) { const a = out.getAttribute(k); if (!a || (a.array instanceof Float32Array && !a.normalized)) continue;
    const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) f[i * a.itemSize + j] = a.getComponent(i, j); out.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); }
  out.deleteAttribute('tangent'); out.applyMatrix4(mtx); return out;
}
/* normalise a set of meshes (one tree) to height 1, base at 0, centred on the trunk */
function fit(geos) {
  const box = new THREE.Box3(); for (const g of geos) { g.computeBoundingBox(); box.union(g.boundingBox); }
  const s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()), k = 1 / s.y;
  for (const g of geos) { g.translate(-c.x, -box.min.y, -c.z); g.scale(k, k, k); g.computeBoundingSphere(); }
}
/* Far trees are crossed cards, which from a dragon's height read as flat crosses. A solid core inside them (a cone for firs,
   a rounded crown for broadleaf), wrapped in the middle of the card's own picture and lit by its own normals, gives each
   tree a body from above and a sunlit and a shaded side. */
function withCore(far, conifer) {
  const g = far.index ? far.toNonIndexed() : far.clone(), P = g.getAttribute('position'), U = g.getAttribute('uv');
  let lo = 0, hi = 0; for (let i = 1; i < Math.min(6, P.count); i++) { if (P.getY(i) < P.getY(lo)) lo = i; if (P.getY(i) > P.getY(hi)) hi = i; }
  let u0 = 1, u1 = 0; for (let i = 0; i < Math.min(6, U.count); i++) { u0 = Math.min(u0, U.getX(i)); u1 = Math.max(u1, U.getX(i)); }
  const vb = U.getY(lo), vt = U.getY(hi), uc = (u0 + u1) / 2, du = (u1 - u0) * 0.3;
  const shell = (rings, seg, fat) => { const pos = [], nor = [], uv = [];
    const push = (k, a) => { const [y, r0] = rings[k], r = r0 * fat; pos.push(Math.cos(a) * r, y, Math.sin(a) * r); const cy = conifer ? 0.35 : (y - 0.64) * 2.2; const l = Math.hypot(Math.cos(a), cy, Math.sin(a)); nor.push(Math.cos(a) / l, cy / l, Math.sin(a) / l); uv.push(uc + (a / 6.283 - 0.5) * du, vb + (vt - vb) * (0.12 + 0.76 * y)); };
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < seg; i++) { const a0 = i / seg * 6.283, a1 = (i + 1) / seg * 6.283;
      if (rings[k][1] > 0) { push(k, a0); push(k + 1, a0); push(k, a1); } if (rings[k + 1][1] > 0) { push(k, a1); push(k + 1, a0); push(k + 1, a1); } }
    return { pos, nor, uv }; };
  const core = shell(conifer ? [[0.1, 0.19], [0.45, 0.115], [0.95, 0.0]] : [[0.3, 0.0], [0.42, 0.25], [0.66, 0.33], [0.9, 0.2], [0.99, 0.0]], conifer ? 6 : 5, 1);
  const cat = (name, add, n) => { const a = g.getAttribute(name), out = new Float32Array(a.count * n + add.length); for (let i = 0; i < a.count; i++) for (let j = 0; j < n; j++) out[i * n + j] = a.getComponent(i, j); out.set(add, a.count * n); return new THREE.BufferAttribute(out, n); };
  const o = new THREE.BufferGeometry(); o.setAttribute('position', cat('position', core.pos, 3)); o.setAttribute('normal', cat('normal', core.nor, 3)); o.setAttribute('uv', cat('uv', core.uv, 2)); o.computeBoundingSphere();
  /* beyond a few hundred metres a tree is a handful of pixels: a plain cone or a rounded crown of 5 to 10 triangles,
     cut from the same picture, stands in for the cards (which cost 40 to 70 and turn to sub-pixel slivers) */
  const lowp = shell(conifer ? [[0.05, 0.27], [0.5, 0.15], [0.98, 0.0]] : [[0.24, 0.0], [0.52, 0.42], [0.99, 0.0]], conifer ? 4 : 6, 1), sp = new THREE.BufferGeometry();
  sp.setAttribute('position', new THREE.Float32BufferAttribute(lowp.pos, 3)); sp.setAttribute('normal', new THREE.Float32BufferAttribute(lowp.nor, 3)); sp.setAttribute('uv', new THREE.Float32BufferAttribute(lowp.uv, 2)); sp.boundingSphere = o.boundingSphere.clone();
  o.userData.speck = sp; return o;
}
/* A middle copy of a tree, made from the real model: its mesh falls into islands (one leaf card or spray, one limb each).
   Leaves: keep a share of the islands and grow each about its own middle, so the crown stays full with a fraction of
   the triangles and still shows separate sprays, gaps and branches. Bark: keep the trunk and the big limbs. */
function thin(geo, leaf, keep, R) {
  if (!geo.index) return geo;
  const idx = geo.index.array, P = geo.getAttribute('position'), nv = P.count, par = new Int32Array(nv); for (let i = 0; i < nv; i++) par[i] = i;
  const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let t = 0; t < idx.length; t += 3) { const a = find(idx[t]), b = find(idx[t + 1]), c = find(idx[t + 2]); if (b !== a) par[b] = a; if (c !== a) par[find(c)] = a; }
  const isl = new Map(); let y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < nv; i++) { const r = find(i); let I = isl.get(r); if (!I) isl.set(r, I = { n: 0, x: 0, y: 0, z: 0, lo: 1e9, hi: -1e9, tris: 0, keep: false }); const y = P.getY(i); I.n++; I.x += P.getX(i); I.y += y; I.z += P.getZ(i); I.lo = Math.min(I.lo, y); I.hi = Math.max(I.hi, y); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  for (let t = 0; t < idx.length; t += 3) isl.get(find(idx[t])).tris++;
  const all = [...isl.values()], H = y1 - y0; let grow = 1;
  if (leaf) { const k = Math.min(1, Math.max(keep, 14 / all.length)); for (const I of all) I.keep = R() < k; if (!all.some(I => I.keep)) all[0].keep = true; grow = Math.min(3.0, Math.sqrt(1.5 / k)); }   /* grown past its share: seen from above a crown should close over the ground */
  else { let kt = 0; for (const I of all) { I.keep = I.hi - I.lo > H * 0.3; if (I.keep) kt += I.tris; } if (kt > 240 || !kt) return null; }   /* a trunk that costs more than the leaves (the firs') is left out: the boughs hide it from the air */
  const map = new Int32Array(nv).fill(-1), ni = [], attrs = Object.keys(geo.attributes), out = new THREE.BufferGeometry(), pick = [];
  for (let t = 0; t < idx.length; t += 3) { if (!isl.get(find(idx[t])).keep) continue; for (let k = 0; k < 3; k++) { const v = idx[t + k]; if (map[v] < 0) { map[v] = pick.length; pick.push(v); } ni.push(map[v]); } }
  for (const name of attrs) { const a = geo.getAttribute(name), n = a.itemSize, arr = new Float32Array(pick.length * n); for (let i = 0; i < pick.length; i++) for (let j = 0; j < n; j++) arr[i * n + j] = a.getComponent(pick[i], j);
    if (name === 'position' && grow !== 1) for (let i = 0; i < pick.length; i++) { const I = isl.get(find(pick[i])), cx = I.x / I.n, cy = I.y / I.n, cz = I.z / I.n; arr[i * 3] = cx + (arr[i * 3] - cx) * grow; arr[i * 3 + 1] = cy + (arr[i * 3 + 1] - cy) * grow; arr[i * 3 + 2] = cz + (arr[i * 3 + 2] - cz) * grow; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, n)); }
  out.setIndex(ni); out.computeBoundingSphere(); out.userData.stat = [all.length, idx.length / 3, ni.length / 3];
  return out;
}
const matCache = new Map();
function leafy(src, far) {
  const key = src.uuid + far; if (matCache.has(key)) return matCache.get(key);
  const m = src.clone(), leaf = m.alphaTest > 0 || m.transparent;
  if (leaf) { m.transparent = false; m.depthWrite = true; m.alphaTest = 0.42; m.alphaToCoverage = true; m.side = THREE.DoubleSide; m.roughness = 0.95; m.metalness = 0; }
  m.envMapIntensity = 0.45; if (far) m.normalMap = null; m.aoMap = null;
  m.onBeforeCompile = sh => {
    hazeUniforms(sh); Object.assign(sh.uniforms, windU);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind, uNearR; varying float vTH; varying vec3 vTP;').replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
      vTH = transformed.y;
      #ifdef USE_INSTANCING
      { vec3 ip = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float cd = distance(ip, cameraPosition);
        ${far ? 'transformed *= (1.0 + 0.9 * smoothstep(900.0, 4000.0, cd)) * step(uNearR, cd);' : ''}
        float hh = max(transformed.y - 0.12, 0.0) * 14.0, ph = ip.x * 0.13 + ip.z * 0.11;
        transformed.x += (sin(uWind * 1.3 + ph) * 0.012 * hh + sin(uWind * 3.1 + ph * 2.0 + transformed.y * 9.0) * 0.02 * smoothstep(4.0, 9.0, hh)) / 14.0;
        transformed.z += cos(uWind * 1.1 + ph) * 0.009 * hh / 14.0; vTP = ip; }
      #endif`);
    /* the land's own sun shadow and sky occlusion fall on the trees too; crowns are darker inside and low down */
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tTSA, tTBurn; uniform float uTSize; varying float vTH; varying vec3 vTP;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.05, 0.9, vTH));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.01, 0.009), smoothstep(0.3, 0.7, texture2D(tTBurn, vTP.xz / uTSize + 0.5).r) * 0.93);   /* fire has been through here */`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tif ( UNROLLED_LOOP_INDEX == 0 ) directLight.color *= mix(0.05, 1.0, texture2D(tTSA, vTP.xz / uTSize + 0.5).r);'))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= mix(0.45, 1.0, texture2D(tTSA, vTP.xz / uTSize + 0.5).g) * 1.1;
        #if NUM_DIR_LIGHTS > 0
          /* light comes through a crown and round it: the side away from the sun is green shade, not a black lump */
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * mix(0.05, 1.0, texture2D(tTSA, vTP.xz / uTSize + 0.5).r) * vec3(0.105, 0.125, 0.07);
        #endif`)
      .replace('#include <alphatest_fragment>', /* glsl */`#ifdef USE_MAP
      { vec2 ts = vec2(textureSize(map, 0)); vec2 ddx = dFdx(vMapUv * ts), ddy = dFdy(vMapUv * ts);
        float lod = max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy)))); diffuseColor.a *= 1.0 + lod * 0.35; }
      #endif
      #include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => 'ewleaf' + (far ? 1 : 0) + (leaf ? 1 : 0);
  matCache.set(key, m); return m;
}
/* smooth value noise for stands of one kind of tree */
const hsh = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x, y, s) { const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return (hsh(xi, yi, s) * (1 - a) + hsh(xi + 1, yi, s) * a) * (1 - b) + (hsh(xi, yi + 1, s) * (1 - a) + hsh(xi + 1, yi + 1, s) * a) * b; }

export class Forest {
  constructor() { this._col = new THREE.Color(); this.group = new THREE.Group(); this.group.name = 'forest'; this.cells = []; this.near = []; this.last = new THREE.Vector3(1e9, 0, 0); this.count = 0; }
  dispose() { this.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); this.group.clear(); this.cells = []; this.near = []; this.count = 0; }
  async kit() {
    if (this._kit) return this._kit;
    const files = [...new Set(SLOTS.flatMap(s => [s.lod, s.far]))], G = {};
    await Promise.all(files.map(async f => { G[f] = await loader.loadAsync(`/assets/models/${f}.glb`).catch(() => null); G[f]?.scene.updateMatrixWorld(true); }));
    const pick = (g, prefix) => { const out = []; g?.scene.traverse(o => { if (o.isMesh && o.name.startsWith(prefix)) out.push(o); }); return out; };
    const kit = SLOTS.map(S => ({ ...S, vars: S.names.map(nm => { const a = pick(G[S.lod], nm), b = pick(G[S.far], nm); if (!a.length || !b.length) return null;
      const ng = a.map(o => floatGeo(o.geometry, o.matrixWorld)), fg = b.map(o => floatGeo(o.geometry, o.matrixWorld)); fit(ng); fit(fg);
      const far = withCore(fg[0], S.kind === 'fir'), TR = rng(nm.length * 131 + 7); return { near: a.map((o, k) => ({ geo: ng[k], mat: leafy(o.material, false) })), mid: a.map((o, k) => { const m = leafy(o.material, false), leaf = m.alphaTest > 0; return { geo: thin(ng[k], leaf, S.kind === 'fir' ? 0.17 : 0.14, TR), mat: m }; }).filter(p => p.geo), far: { geo: far, speck: far.userData.speck, mat: leafy(b[0].material, true) } }; }).filter(Boolean) }));
    return (this._kit = kit);
  }
  /* clear(x, z) -> true where no tree may stand; gardens: [[x, z, r]] planted formally */
  async build(ch, terrain, clear = () => false, quality = 1, gardens = []) {
    this.dispose(); const kit = await this.kit(), R = rng(ch.seed * 31 + 7), L = ch.land, S = ch.seed;
    this.quality = quality; terrain.uniforms.uTreeNear.value = 1500 * quality; windU.tTSA.value = terrain.tSA; windU.tTBurn.value = terrain.tBurn;
    const nc = Math.ceil(MAP / CELL), buckets = new Map(), step = 10.5, half = MAP / 2 - 40, z4 = [0, 0, 0, 0], f3 = [0, 0, 0], N = 9;
    const has = k => kit[k].vars.length > 0, slotOf = k => (has(k) ? k : 0);
    /* one tree: its slot (model family), habit, and size factor. Two models of each family share a cell */
    const put = (slot, x, y, z, form = FORM.plain, hk = 1, tintK = 1) => {
      const ci = Math.floor((x + MAP / 2) / CELL), cj = Math.floor((z + MAP / 2) / CELL), key = ((cj * nc + ci) * 8 + slot) * 2;
      let b = buckets.get(key); if (!b) buckets.set(key, b = []);
      const K = kit[slot], u = R(), t = (0.8 + R() * 0.34) * tintK, h = (K.h[0] + u * u * (K.h[1] - K.h[0]) * 1.15) * hk * form.h * (0.9 + R() * 0.2);
      b.push(x, y - 0.4, z, h, R() * 6.283, K.tint[0] * t * form.c[0], K.tint[1] * t * form.c[1], K.tint[2] * t * form.c[2], form.w * (0.88 + R() * 0.24));
    };
    const mid = L.base + (L.treeline - L.base) * 0.42, autumnAt = L.autumn ?? (L.snow < 900 ? 0.6 : 0.72);
    const road = (x, z) => terrain.zoneAt(x, z, z4)[2];
    for (let z = -half; z < half; z += step) for (let x = -half; x < half; x += step) {
      const px = x + (R() - 0.5) * step * 0.95, pz = z + (R() - 0.5) * step * 0.95, zn = terrain.zoneAt(px, pz, z4), f = zn[3], city = zn[0], farm = zn[1], rd = zn[2];
      if (city > 0.4) {   /* town ground: parks and squares, formal gardens, and loose trees on the green outside the walls */
        let done = false; const hy = terrain.heightAt(px, pz), roofed = this.roof && this.roof(px, pz);
        for (const g of gardens) { if (!g[3]) continue; const d = Math.hypot(px - g[0], pz - g[1]); if (d > g[2]) continue; done = true;
          if (g[3] === 1 && d > 6 && hy > 2 && !roofed && R() < 0.55) put(slotOf(R() < 0.5 ? OAKM : MAPLE), px, hy, pz, R() < 0.3 ? FORM.wide : FORM.plain, 0.8); }
        if (!done && !roofed && hy > 2.5 && Math.hypot(px - ch.city.x, pz - ch.city.z) > ch.city.r - 4 && !clear(px, pz) && zn[2] < 0.2) { const u = R(); if (u < 0.035) put(slotOf(u < 0.012 ? OAK : u < 0.024 ? MAPLE : SHRUB), px, hy, pz, u < 0.012 ? FORM.wide : u < 0.024 ? FORM.plain : FORM.bush); }
        if (done) continue;
        for (const g of gardens) { if (g[3]) continue; const d = Math.hypot(px - g[0], pz - g[1]); if (d < g[2] && d > 16 && terrain.heightAt(px, pz) > 2 && !(this.roof && this.roof(px, pz))) { const gi = Math.round(x / step), gj = Math.round(z / step), bed = ((gi % 6) + 6) % 6 < 4 && ((gj % 6) + 6) % 6 < 4, ring = bed && (gi + gj) % 2 === 0;   /* beds of four by four, walks between */
            if (ring && R() < 0.85) put(slotOf(((Math.floor(gi / 6) + Math.floor(gj / 6)) & 1) ? FRUIT : OAKM), x, terrain.heightAt(x, z), z, ((Math.floor(gi / 6) + Math.floor(gj / 6)) & 1) ? FORM.plain : FORM.poplar, 1, 1.05); else if (R() < 0.05) put(slotOf(OAK), px, terrain.heightAt(px, pz), pz, FORM.wide, 0.9); else if (R() < 0.04) put(slotOf(SHRUB), px, terrain.heightAt(px, pz), pz, FORM.bush); } }
        continue;
      }
      const y = terrain.heightAt(px, pz); if (y < 1.6) continue;
      /* roadsides: poplars in broken rows, a thorn bush here and there */
      if (rd < 0.1 && f < 0.3 && y < L.treeline * 0.8 && R() < 0.34 && Math.max(road(px + 8, pz), road(px - 8, pz), road(px, pz + 8), road(px, pz - 8)) > 0.45 && !clear(px, pz)) { if (R() < 0.78) put(slotOf(OAKM), px, y, pz, FORM.poplar); else put(slotOf(SHRUB), px, y, pz, FORM.bush); continue; }
      if (farm > 0.5) {   /* farmland: hedgerow trees, orchards in rows, a few lone oaks */
        if (rd > 0.3 || clear(px, pz)) continue;
        const F = terrain.fieldAt(px, pz, f3);
        if (F[1] > 0.45) { const u = R(); if (u < 0.5) put(slotOf(u < 0.2 ? OAKM : u < 0.3 ? MAPLE : u < 0.36 ? OAK : SHRUB), px, y, pz, u < 0.06 ? FORM.poplar : u > 0.3 && u < 0.36 ? FORM.wide : u >= 0.36 ? FORM.bush : FORM.plain, 0.9); }
        else if (F[0] > 0.82) { if ((Math.round(x / step) + Math.round(z / step)) % 2 === 0) put(slotOf(FRUIT), x, terrain.heightAt(x, z), z, FORM.plain, 1, 1.1); }
        else if (R() < 0.004) put(slotOf(OAK), px, y, pz, FORM.wide, 1.15);
        continue;
      }
      /* river and lake banks grow a fringe of broadleaf even where the forest map is open */
      const bank = y < 5.5 && rd < 0.2 ? 0.5 : 0, dens = Math.max(f, bank);
      if (dens < 0.08) {   /* open meadow: gorse and thorn in drifts, a birch or a broad oak standing alone */
        if (y > L.treeline || clear(px, pz)) continue; const m = vnoise(px / 150, pz / 150, S + 41);
        if (R() < 0.012 + Math.max(0, m - 0.55) * 0.16) put(slotOf(SHRUB), px, y, pz, m > 0.72 ? FORM.thorn : FORM.bush, 1, 0.95);
        else if (R() < 0.0022) { const u = R(); put(slotOf(u < 0.4 ? MAPLE : u < 0.75 ? OAK : FIR), px, y, pz, u < 0.4 ? FORM.birch : u < 0.75 ? FORM.wide : FORM.slim); }
        continue;
      }
      if (R() > dens * 1.05 || clear(px, pz)) continue;
      /* which tree: firs higher up and in their own stands; oaks and maples below, in drifts; each stand has its habit */
      const st = vnoise(px / 340, pz / 340, S + 3), st2 = vnoise(px / 190, pz / 190, S + 9), st3 = vnoise(px / 120, pz / 120, S + 17), au = vnoise(px / 270, pz / 270, S + 21);
      const conif = Math.min(0.98, Math.max(0.03, L.pine + (y - mid) / (L.treeline * 0.3) + (st - 0.5) * 1.6)) * (bank && f < 0.08 ? 0.1 : 1);
      const hK = 1 - 0.45 * Math.min(1, Math.max(0, (y - L.treeline * 0.55) / (L.treeline * 0.5)));
      const edge = f < 0.36;   /* the wood's edge is lower and scrubbier */
      if (edge && R() < 0.3) { put(slotOf(SHRUB), px, y, pz, R() < 0.3 ? FORM.thorn : FORM.bush); continue; }
      if (R() < conif || !has(OAK)) { const u = st3 + (R() - 0.5) * 0.3; put(FIR, px, y, pz, u > 0.7 ? FORM.giant : u < 0.27 ? FORM.young : R() < 0.12 ? FORM.slim : R() < 0.1 ? FORM.dark : FORM.plain, hK * (edge ? 0.8 : 1)); }
      else {
        const u = st2 + (R() - 0.5) * 0.5, autumn = au > autumnAt && R() < 0.8, v = R();
        const slot = slotOf(u < 0.36 ? OAK : u < 0.56 ? OAKM : MAPLE);
        const form = autumn ? (v < 0.4 ? FORM.gold : v < 0.75 ? FORM.amber : FORM.red) : slot === MAPLE ? (st3 > 0.62 ? FORM.birch : v < 0.1 ? FORM.dark : FORM.plain) : slot === OAKM ? (st3 < 0.3 ? FORM.poplar : v < 0.15 ? FORM.olive : FORM.plain) : (v < 0.14 ? FORM.wide : v < 0.24 ? FORM.dark : FORM.plain);
        put(slot, px, y, pz, form, hK * (edge ? 0.85 : 1));
      }
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();
    for (const [key, b] of buckets) {
      const sub = key % 2, k2 = Math.floor(key / 2), slot = k2 % 8, cell = Math.floor(k2 / 8), K = kit[slot], nv = K.vars.length, v0 = (cell * 7 + slot * 3) % nv, vi = sub && nv > 1 ? (v0 + 1 + (cell % (nv - 1))) % nv : v0, v = K.vars[vi], n = b.length / N, order = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      const im = new THREE.InstancedMesh(v.far.geo, v.far.mat, n), data = new Float32Array(n * N);
      order.forEach((o, i) => { data.set(b.slice(o * N, o * N + N), i * N); p.set(b[o * N], b[o * N + 1], b[o * N + 2]); q.setFromAxisAngle(up, b[o * N + 4]); const h = b[o * N + 3], w = h * b[o * N + 8]; s.set(w, h, w); m4.compose(p, q, s); im.setMatrixAt(i, m4); im.setColorAt(i, col.setRGB(b[o * N + 5], b[o * N + 6], b[o * N + 7])); });
      im.castShadow = false; im.receiveShadow = false; im.computeBoundingSphere(); im.name = 'trees'; this.group.add(im);
      const ci = cell % nc, cj = Math.floor(cell / nc);
      this.cells.push({ im, n, data, cx: (ci + 0.5) * CELL - MAP / 2, cz: (cj + 0.5) * CELL - MAP / 2, slot, vi, full: v.far.geo, speck: v.far.speck }); this.count += n;
    }
    /* near pools: full models for the trees within reach, one pool per variant in use; middle pools: the thinned models out to a few hundred metres */
    const cap = Math.round(300 * Math.min(1.2, quality + 0.2)), capM = 1400; this.cap = cap; this.capM = capM; this.pools = new Map(); this.midStats = {};
    const pool = (parts, n, shadow) => parts.map(part => { const im = new THREE.InstancedMesh(part.geo, part.mat, n); im.count = 0; im.frustumCulled = false; im.castShadow = shadow; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.setColorAt(0, new THREE.Color(1, 1, 1)); this.group.add(im); return im; });
    for (const c of this.cells) { const k = c.slot * 16 + c.vi; if (this.pools.has(k)) continue; const v = kit[c.slot].vars[c.vi];
      this.pools.set(k, { n: 0, m: 0, ims: pool(v.near, cap, true), mid: pool(v.mid, capM, false) }); this.midStats[k] = v.mid.map(p => p.geo.userData.stat); }
    return this;
  }
  /* camera: the view camera (the middle trees are drawn only where it looks) */
  update(cam, time, camera) {
    windU.uWind.value = time; this.frame = (this.frame || 0) + 1;
    const moved = this.last.distanceToSquared(cam) >= 144; if (!moved && this.frame % 6) return; if (moved) this.last.copy(cam);
    const nearR = Math.min(170, 130 * this.quality), n2 = nearR * nearR, midR = 200 + 250 * this.quality, m2 = midR * midR, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), N = 9, speckD = 160 + 260 * this.quality;   /* cards only fill the band between the middle trees and the far cones */
    let fx = 0, fy = 0, fz = 1, cosL = -2;
    if (camera) { const f = camera.getWorldDirection(this._fw || (this._fw = new THREE.Vector3())); fx = f.x; fy = f.y; fz = f.z; cosL = Math.cos(Math.min(3.1, Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.hypot(1, camera.aspect)) + 0.4)); }
    windU.uNearR.value = midR; for (const P of this.pools.values()) { P.n = 0; P.m = 0; }
    for (const c of this.cells) {
      const d = Math.hypot(c.cx - cam.x, c.cz - cam.z), dk = Math.max(0, d - CELL * 0.7);
      /* thin with range: all within 800 m, a fifth by 2.7 km (the far ones are drawn larger to hold the canopy) */
      c.im.count = Math.ceil(c.n * Math.min(1, (0.22 + 0.78 * Math.min(1, Math.max(0, (2700 - dk) / 1900))) * Math.min(1, this.quality + 0.1)));
      const geo = dk > speckD && c.speck ? c.speck : c.full; if (c.im.geometry !== geo) c.im.geometry = geo;
      if (d > midR + CELL * 0.75) continue;
      const D = c.data, P = this.pools.get(c.slot * 16 + c.vi);
      for (let i = 0; i < c.n; i++) { const dx = D[i * N] - cam.x, dy = D[i * N + 1] - cam.y, dz = D[i * N + 2] - cam.z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > m2) continue;
        const near = d2 <= n2 && P.n < this.cap;
        if (!near) { if (P.m >= this.capM || dx * fx + dy * fy + dz * fz < cosL * Math.sqrt(d2) - 25) continue; }
        p.set(D[i * N], D[i * N + 1], D[i * N + 2]); q.setFromAxisAngle(up, D[i * N + 4]); s.set(D[i * N + 3] * D[i * N + 8], D[i * N + 3], D[i * N + 3] * D[i * N + 8]); m4.compose(p, q, s); this._col.setRGB(D[i * N + 5], D[i * N + 6], D[i * N + 7]);
        if (near) { for (const im of P.ims) { im.setMatrixAt(P.n, m4); im.setColorAt(P.n, this._col); } P.n++; } else { for (const im of P.mid) { im.setMatrixAt(P.m, m4); im.setColorAt(P.m, this._col); } P.m++; } }
    }
    for (const P of this.pools.values()) { for (const im of P.ims) { im.count = P.n; im.visible = P.n > 0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
      for (const im of P.mid) { im.count = P.m; im.visible = P.m > 0; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; } }
  }
}
