// The cities: walls with towers and gates, ring streets of houses round a market square, landmarks, harbours, gardens,
// and the Crown's guns. Every structure is an instance of a 3D model at three distance levels; each one can catch
// fire, char along a spreading front, and collapse. The layout is generated from the chapter's seed and its land.
import * as THREE from 'three';
import { model, rng, loadManifest } from './models.js';
import { hazeUniforms } from '../render/engine.js';

const TAU = Math.PI * 2, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const HOUSES = ['house_timber_a', 'house_timber_b', 'house_stone_a', 'house_stone_b', 'house_timber_a', 'house_stone_a', 'tavern'];
/* how hard each kind is to light (seconds of flame) and how long it burns before it falls */
const BURN = { house: [0.9, 34], landmark: [2.2, 50], wall: [99, 30], tower: [1.8, 36], weapon: [0.7, 14], ship: [1.4, 42], prop: [0.35, 15], powder: [0.5, 1.3], boss: [6, 12], soldier: [0.2, 2] };
const SMOULDER = 300;   /* seconds a ruin goes on smoking and glowing after it falls */
const _f = new THREE.Vector3(), _tq = new THREE.Quaternion();
/* too massive for even her to fly through: she is thrown off them. Everything else gives way (City.crash) */
const SOLID = /^(keep|citadel|gatehouse|church|cathedral|foundry|sea_fort|lighthouse|dragonbane|warship|barge|bridge|crag)/;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const fxU = { uFxTime: { value: 0 }, uNight: { value: 0 } };

/* one model's instances, binned into distance levels as the camera moves */
class InstSet {
  constructor(group, m, cap, dist) {
    this.m = m; this.cap = cap; this.items = []; this.dist = dist; this.dirty = true;
    const mat = this.mat = m.material.clone(); this.patch(mat);
    const fm = this.far = m.farMaterial ? m.farMaterial.clone() : mat; if (fm !== mat) this.patch(fm);
    if (/^(wall_|gatehouse|keep|watchtower|citadel|lighthouse|foundry)/.test(m.name)) { mat.color.multiplyScalar(1.5); if (fm !== mat) fm.color.multiplyScalar(1.5); }   /* lift dark stone so walls read as masonry and not as a black band */
    /* three bins: near, middle, far. A model with two copies draws its second in the far bin too, without a shadow */
    this.meshes = (m.lods.length === 2 ? [...m.lods, m.lods[1]] : m.lods).map((geo, i) => {
      const g = geo.clone(); g.setAttribute('aFx', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const im = new THREE.InstancedMesh(g, i > 0 ? fm : mat, cap); im.count = 0; im.frustumCulled = false; im.castShadow = i < 2; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.name = m.name + '_' + i; group.add(im); return im;
    });
  }
  patch(mat) {
    mat.onBeforeCompile = sh => {
      hazeUniforms(sh); Object.assign(sh.uniforms, fxU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFx; varying vec4 vFx; varying vec3 vWP2;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvFx = aFx; vWP2 = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
        uniform float uFxTime, uNight; varying vec4 vFx; varying vec3 vWP2;
        float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float vn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z); }`)
        .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
          {
            /* fire eats the surface along a ragged front: black char behind it, a glowing edge on it */
            float n = vn3(vWP2 * 0.22 + vFx.z * 7.0) * 0.65 + vn3(vWP2 * 0.7) * 0.35;
            float front = vFx.y * 1.3 - n;
            float ch = smoothstep(0.0, 0.14, front);
            float edge = smoothstep(-0.03, 0.02, front) * (1.0 - smoothstep(0.02, 0.09, front));
            float fl = 0.75 + 0.25 * sin(uFxTime * 7.0 + n * 20.0) * sin(uFxTime * 4.3 + vWP2.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.06 + vec3(0.01, 0.009, 0.008), ch);
            totalEmissiveRadiance += vec3(1.0, 0.2, 0.02) * edge * 1.3 * fl * step(0.001, vFx.y + vFx.x) * (1.0 - smoothstep(0.75, 1.0, vFx.y));
            /* firelight washing over the walls of a burning building */
            totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.4, 0.1) * vFx.x * (1.0 - ch) * fl * 0.7;
            /* a ruin keeps its heat: beds of embers glow in the char and breathe */
            if (vFx.w > 0.0) { float em = smoothstep(0.5, 0.78, vn3(vWP2 * 0.8 + vFx.z * 5.0) * 0.6 + vn3(vWP2 * 2.6) * 0.4);
              totalEmissiveRadiance += vec3(1.0, 0.24, 0.03) * em * vFx.w * ch * (0.55 + 0.45 * sin(uFxTime * 1.7 + vWP2.x * 2.0 + vWP2.z * 1.3)) * 2.2; }
            /* lit windows at dusk and night: small warm panes picked by a cell hash on the walls */
            if (uNight > 0.0) { vec3 q = vWP2 * vec3(0.45, 0.4, 0.45); vec3 c = floor(q), f = fract(q); float on = step(0.82, h31(c + vFx.z * 3.0)) * step(0.3, f.y) * step(f.y, 0.62) * step(0.35, max(f.x, f.z)) * step(max(f.x, f.z), 0.6);
              totalEmissiveRadiance += vec3(1.0, 0.62, 0.25) * on * uNight * (1.0 - ch) * 1.6 * step(abs(normalize(vNormal).y), 0.5); }
          }`);
    };
  }
  /* points spread evenly over the model's own skin (position and outward normal, model space), so fire can be put on the
     building itself: 480 of them, more on roofs than on walls, none on undersides */
  surface() {
    if (this.surf) return this.surf; const g = this.meshes[Math.min(1, this.meshes.length - 1)].geometry, P = g.getAttribute('position'), ix = g.index, nt = (ix ? ix.count : P.count) / 3, cum = new Float32Array(nt), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(); let sum = 0;
    const tri = t => { const i = ix ? ix.getX(t * 3) : t * 3, j = ix ? ix.getX(t * 3 + 1) : t * 3 + 1, k = ix ? ix.getX(t * 3 + 2) : t * 3 + 2; a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, j); c.fromBufferAttribute(P, k); n.copy(b).sub(a).cross(c.clone().sub(a)); return n.length(); };
    for (let t = 0; t < nt; t++) { const A = tri(t), up = A > 0 ? n.y / A : -1; sum += up < -0.35 ? 0 : A * (up > 0.3 ? 1.7 : 1); cum[t] = sum; }
    const N = 480, S = this.surf = new Float32Array(N * 6);
    for (let q = 0; q < N; q++) { const r = Math.random() * sum; let lo = 0, hi = nt - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; } const A = tri(lo) || 1; let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      S[q * 6] = a.x + (b.x - a.x) * u + (c.x - a.x) * v; S[q * 6 + 1] = a.y + (b.y - a.y) * u + (c.y - a.y) * v; S[q * 6 + 2] = a.z + (b.z - a.z) * u + (c.z - a.z) * v; S[q * 6 + 3] = n.x / A; S[q * 6 + 4] = n.y / A; S[q * 6 + 5] = n.z / A; }
    return S;
  }
  add(it) { it.set = this; it.idx = this.items.length; this.items.push(it); this.dirty = true; }
  /* refill the level meshes (camera moved, or a structure changed) */
  /* cull: { x, y, z (view direction), cos } leaves out what is far and well outside the view (near things stay: they cast shadows) */
  bin(cam, cull) {
    const n = [0, 0, 0], L = this.meshes, [d0, d1] = this.dist, last = L.length - 1;
    for (const it of this.items) {
      if (it.hidden) continue;
      const dx = it.x - cam.x, dy = it.y + it.h * 0.5 - cam.y, dz = it.z - cam.z, d2 = dx * dx + dy * dy + dz * dz, big = it.s * this.m.size.y > 30 ? 2.2 : 1;
      if (cull && d2 > 78400) { const d = Math.sqrt(d2), rad = Math.max(it.r * 1.6, it.h) / d; if ((dx * cull.x + dy * cull.y + dz * cull.z) / d < cull.cos - rad) continue; }
      const l = Math.min(last, d2 < d0 * d0 * big ? 0 : d2 < d1 * d1 * big ? 1 : 2), im = L[l], k = n[l]++;
      it.mat.toArray(im.instanceMatrix.array, k * 16);
      const a = im.geometry.attributes.aFx.array; a[k * 4] = it.glow; a[k * 4 + 1] = it.char; a[k * 4 + 2] = it.seed; a[k * 4 + 3] = it.ember || 0;
    }
    L.forEach((im, l) => { im.count = n[l]; im.instanceMatrix.needsUpdate = true; im.geometry.attributes.aFx.needsUpdate = true; });
    this.dirty = false;
  }
}

export class City {
  constructor() { this.group = new THREE.Group(); this.group.name = 'city'; this.sets = new Map(); this.items = []; this.weapons = []; this.targets = []; this.burning = new Set(); this.falling = new Set(); this.last = new THREE.Vector3(1e9, 0, 0); this.cell = 48; this.hash = new Map(); this.hg = null; this.troops = []; this.sites = []; this.fires = []; this.ruins = []; this.frame = 0; }
  dispose() { this.group.traverse(o => { if (o.isInstancedMesh) { o.geometry.dispose(); o.dispose(); } }); for (const s of this.sets.values()) { s.mat.dispose(); if (s.far !== s.mat) s.far.dispose(); } this.group.clear(); this.sets.clear(); this.items = []; this.weapons = []; this.targets = []; this.burning.clear(); this.falling.clear(); this.hash.clear(); this.troops = []; this.sites = []; this.fires = []; this.ruins = []; this.walls = []; this.flagMesh = null; }
  /* y: ground height; opts: s (scale), kind, military, target (name shown), hp/burn overrides, sx (stretch along the model's length) */
  put(name, x, z, yaw = 0, o = {}) {
    const it = { name, x, z, yaw, s: o.s || 1, sx: o.sx || 1, kind: o.kind || 'house', military: !!o.military, target: o.target || null, sy: o.sy || 1, y: o.y ?? this.terrain.heightAt(x, z), glow: 0, char: 0, heat: 0, fire: 0, dead: false, seed: Math.random(), hidden: false, mat: new THREE.Matrix4(), tilt: 0, sink: 0, weapon: o.weapon || null, r: 6, h: 8, fuse: 0, fixedY: o.y != null, lift: o.lift || 0, late: !!o.late, onTower: o.onTower || null, wallLen: o.wallLen || 0, alignLong: !!o.alignLong };
    it.y += it.lift;
    this.pending.push(it); return it;
  }
  compose(it) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(it.tilt, it.yaw, it.tilt * 0.6, 'YXZ')), m = it.model, long = m.long;
    if (it.topple) q.premultiply(_tq.setFromAxisAngle(it.topple.axis, it.topple.a));
    it.mat.compose(new THREE.Vector3(it.x, it.y - it.sink, it.z), q, new THREE.Vector3(it.s * (long === 'x' ? it.sx : 1), it.s * it.sy * (it.crush ?? 1), it.s * (long === 'z' ? it.sx : 1)));
  }
  async build(ch, terrain, meta, quality = 1) {
    this.dispose(); this.ch = ch; this.terrain = terrain; this.pending = []; this.R = rng(ch.seed * 977 + 5); this.gardens = []; this.walls = []; this.wallR = null;
    fxU.uNight.value = ch.night ? 1 : (ch.dusk || 0);
    const c = ch.city; this.c = c; this.roads = (ch.roads || [0.35, 1.9, 3.5, 5.1]);
    { const man = await loadManifest().catch(() => ({})); this.has = n => !!man[n]; } this.paved = []; this.parks = []; this.bare = [];
    this['plan_' + c.kind](c, meta);
    for (const st of ch.sites || []) this.site(st);
    this.wayside(meta.paths);
    this.crews();
    /* load every model used, then make the instance sets */
    const names = [...new Set(this.pending.map(p => p.name))];
    const loaded = {}; await Promise.all(names.map(async n => { loaded[n] = await model(n).catch(e => { console.warn('model missing', n, e); return null; }); }));
    const counts = {}; for (const p of this.pending) counts[p.name] = (counts[p.name] || 0) + 1;
    for (const n of names) if (loaded[n]) this.sets.set(n, new InstSet(this.group, loaded[n], counts[n], [165 * quality, 480 * quality]));
    /* a gun on the ground that landed inside a building is walked out to the nearest clear spot */
    { const rad = it => { const m = loaded[it.name]; return m ? Math.max(m.size.x, m.size.z) * 0.5 * it.s : 4; }, solid = this.pending.filter(p => p.kind !== 'weapon' && p.kind !== 'prop' && p.kind !== 'wall' && loaded[p.name]).map(p => [p.x, p.z, rad(p) * 0.85]);
      const hit = (x, z, r) => solid.some(q => Math.abs(q[0] - x) < q[2] + r && Math.abs(q[1] - z) < q[2] + r && Math.hypot(q[0] - x, q[1] - z) < q[2] + r) || terrain.heightAt(x, z) < 2.2;
      for (const it of this.pending) { if (it.kind !== 'weapon' || it.onTower) continue; const r = rad(it) * 0.7 + 1.5; if (!hit(it.x, it.z, r)) continue;
        search: for (let d = 6; d <= 72; d += 6) for (let k = 0; k < 12; k++) { const a = k / 12 * TAU + d, x = it.x + Math.cos(a) * d, z = it.z + Math.sin(a) * d; if (!hit(x, z, r)) { it.x = x; it.z = z; it.y = terrain.heightAt(x, z) + it.lift; break search; } } } }
    for (const it of this.pending) {
      const m = loaded[it.name]; if (!m) continue; it.model = m;
      if (it.wallLen) { it.sx = it.wallLen / Math.max(m.size.x, m.size.z) * 1.03; if (m.long === 'x') it.yaw -= Math.PI / 2; }
      else if (it.alignLong && m.long === 'x') it.yaw -= Math.PI / 2;   /* yaw was given for the model's long side */
      it.r = Math.max(m.size.x, m.size.z) * 0.5 * it.s * (it.sx > 1 ? 1 : 1); it.h = m.size.y * it.s * it.sy; it.hp = (BURN[it.kind] || BURN.house)[0] * (it.h > 30 ? 1.6 : 1); it.life = (BURN[it.kind] || BURN.house)[1];
      if (!it.fixedY && it.kind !== 'wall' && it.kind !== 'ship' && !it.onTower) { const q = it.r * 0.6; let lo = it.y - it.lift; for (const [dx, dz] of [[q, q], [q, -q], [-q, q], [-q, -q]]) lo = Math.min(lo, terrain.heightAt(it.x + dx, it.z + dz)); it.y = Math.max(lo, it.y - it.lift - it.h * 0.22) + it.lift; }
      this.compose(it); this.sets.get(it.name).add(it); this.items.push(it);
      const k = `${Math.floor(it.x / this.cell)},${Math.floor(it.z / this.cell)}`; (this.hash.get(k) || this.hash.set(k, []).get(k)).push(it);
      if (it.target) this.targets.push(it); if (it.weapon) this.weapons.push(it);
    }
    this.pending = null; this.heights(); this.makeFlags();
    /* men stand on top of what they were posted on; nobody starts inside a house */
    this.troops = this.troops.filter(t => { if (t.by) { t.x = t.by.x + t.dx; t.z = t.by.z + t.dz; }   /* a crew follows its gun if the gun was moved clear of a house */
      if (t.on && t.topK) { if (!t.on.model) return false; t.y = t.on.y + t.on.h * t.topK; } if (t.mode !== 'yard') return true;
      for (let k = 0; k < 10 && this.roofAt(t.x, t.z) > 0; k++) { t.x += (Math.random() - 0.5) * 30; t.z += (Math.random() - 0.5) * 30; } return !(this.roofAt(t.x, t.z) > 0) && terrain.heightAt(t.x, t.z) > 1.5; });
    for (const f of this.fires) if (!f.it) f.y = terrain.heightAt(f.x, f.z) + 0.4;
    return this;
  }
  /* a grid of roof heights for flight: the city is solid */
  heights() {
    const c = this.c; this.og = null; const half = Math.max(c.r + 260, ...this.sites.map(s => Math.max(Math.abs(s.x - c.x), Math.abs(s.z - c.z)) + s.r + 90)), n = this.hn = Math.ceil(half * 2 / 6), g = this.hg = new Float32Array(n * n), sg = this.sg = new Float32Array(n * n), og = this.og = new Float32Array(n * n); this.h0 = [c.x - half, c.z - half];
    for (const it of this.items) { if (it.kind === 'soldier' || it.kind === 'prop') continue; const r = Math.max(2, it.r * 0.8), top = it.y + it.h * 0.86;
      const i0 = Math.max(0, Math.floor((it.x - r - this.h0[0]) / 6)), i1 = Math.min(n - 1, Math.ceil((it.x + r - this.h0[0]) / 6)), j0 = Math.max(0, Math.floor((it.z - r - this.h0[1]) / 6)), j1 = Math.min(n - 1, Math.ceil((it.z + r - this.h0[1]) / 6));
      const w = it.kind === 'wall' || it.wallTower ? 0.3 : 1;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { if (top > g[j * n + i]) g[j * n + i] = top; if (SOLID.test(it.name) && top > sg[j * n + i]) sg[j * n + i] = top; if (w > og[j * n + i]) og[j * n + i] = w; } }
  }
  /* a building has come down: its place in the height grid comes down with it (fire aimed at the ruin used to burn in the air where the roof had been) */
  regrid(it) {
    const g = this.hg, n = this.hn; if (!g) return; const r = Math.max(2, it.r * 0.8), span = (x, z, rr) => [Math.max(0, Math.floor((x - rr - this.h0[0]) / 6)), Math.min(n - 1, Math.ceil((x + rr - this.h0[0]) / 6)), Math.max(0, Math.floor((z - rr - this.h0[1]) / 6)), Math.min(n - 1, Math.ceil((z + rr - this.h0[1]) / 6))], [a0, a1, b0, b1] = span(it.x, it.z, r);
    for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) g[j * n + i] = 0;
    this.near(it.x, it.z, r + 70, o => { if (o.kind === 'soldier' || o.kind === 'prop') return; const top = o.y + o.h * (o.smashed ? 0.3 : 0.86) - (o.dead && !o.smashed ? o.h * (o.kind === 'ship' ? 0.75 : 0.42) : 0), [i0, i1, j0, j1] = span(o.x, o.z, Math.max(2, o.r * 0.8));
      for (let j = Math.max(j0, b0); j <= Math.min(j1, b1); j++) for (let i = Math.max(i0, a0); i <= Math.min(i1, a1); i++) if (top > g[j * n + i]) g[j * n + i] = top; });
  }
  /* a point on a building's skin, where it stands now (sunk and tilted with it). k: which of its points; out: position, nrm: outward */
  skin(it, k, out, nrm) { const S = it.set.surface(), i = (k % 480) * 6; out.set(S[i], S[i + 1], S[i + 2]).applyMatrix4(it.mat); if (nrm) nrm.set(S[i + 3], S[i + 4], S[i + 5]).transformDirection(it.mat); return out; }
  /* the building struck at a point, and the nearest spot of its skin */
  struck(x, y, z, out, nrm) {
    let best = null, bd = 1e9; this.near(x, z, 30, it => { if (it.kind === 'soldier' || it.kind === 'prop' || !it.set) return; const d = Math.hypot(it.x - x, it.z - z) - it.r; if (d < bd && d < 5 && y < it.y + it.h + 6) { bd = d; best = it; } }); if (!best) return null;
    let k0 = 0, m = 1e9; for (let k = 0; k < 480; k += 2) { this.skin(best, k, out); const d = (out.x - x) ** 2 + (out.y - y) ** 2 + (out.z - z) ** 2; if (d < m && out.y > best.y) { m = d; k0 = k; } } this.skin(best, k0, out, nrm); return best;
  }
  /* where buildings stand, blurred: the ground shader darkens and paves round them (texture over the height grid) */
  occupancy() {
    const n = this.hn, g = this.hg, a = new Float32Array(n * n), b = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) a[i] = this.og ? this.og[i] : (g[i] > 0 ? 1 : 0);
    for (let pass = 0; pass < 2; pass++) { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = -2; k <= 2; k++) { const q = i + k; if (q >= 0 && q < n) { s += a[j * n + q]; c++; } } b[j * n + i] = s / c; }
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = -2; k <= 2; k++) { const q = j + k; if (q >= 0 && q < n) { s += b[q * n + i]; c++; } } a[j * n + i] = s / c; } }
    for (const g of this.paved) { const r = g[2], i0 = Math.max(0, Math.floor((g[0] - r - this.h0[0]) / 6)), i1 = Math.min(n - 1, Math.ceil((g[0] + r - this.h0[0]) / 6)), j0 = Math.max(0, Math.floor((g[1] - r - this.h0[1]) / 6)), j1 = Math.min(n - 1, Math.ceil((g[1] + r - this.h0[1]) / 6));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(this.h0[0] + i * 6 - g[0], this.h0[1] + j * 6 - g[1]) < r && a[j * n + i] < 0.22) a[j * n + i] = 0.22; }
    /* the trodden ground of camps and batteries */
    for (const st of this.sites) { const r = st.r, i0 = Math.max(0, Math.floor((st.x - r - this.h0[0]) / 6)), i1 = Math.min(n - 1, Math.ceil((st.x + r - this.h0[0]) / 6)), j0 = Math.max(0, Math.floor((st.z - r - this.h0[1]) / 6)), j1 = Math.min(n - 1, Math.ceil((st.z + r - this.h0[1]) / 6));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(this.h0[0] + i * 6 - st.x, this.h0[1] + j * 6 - st.z) / r, v = (st.kind === 'hamlet' ? 0.14 : 0.26) * (1 - Math.min(1, Math.max(0, (d - 0.5) / 0.4))); if (v > a[j * n + i]) a[j * n + i] = v; } }
    for (let i = 0; i < n * n; i++) a[i] = Math.min(1, a[i]);
    return { a, n, cell: 6, x0: this.h0[0], z0: this.h0[1] };
  }
  /* the height grid of what she cannot break: used for her flight (roofAt, the full one, is for aiming and for height above the roofs) */
  solidAt(x, z) { if (!this.sg) return 0; const i = Math.floor((x - this.h0[0]) / 6), j = Math.floor((z - this.h0[1]) / 6); return i < 0 || j < 0 || i >= this.hn || j >= this.hn ? 0 : this.sg[j * this.hn + i]; }
  /* Her body goes through a town: several tonnes at fifty metres a second. A tower struck high topples the way she was going; a
     house caves in; a wall is breached; a tent is torn away. p: her position, v: her velocity, half: her width. Returns what broke. */
  crash(p, v, half = 5) {
    let out = null; const sp = Math.hypot(v.x, v.z) || 1; this.near(p.x, p.z, 34, it => {
      if (it.dead || it.smashed || it.kind === 'soldier' || it.kind === 'ship' || it.boss || SOLID.test(it.name) || it.onTower) return; const d = Math.hypot(it.x - p.x, it.z - p.z), wall = it.kind === 'wall';
      if (wall) { const c = Math.cos(it.yaw), s = Math.sin(it.yaw), L = it.model.long === 'x', dx = p.x - it.x, dz = p.z - it.z, al = L ? dx * c - dz * s : dx * s + dz * c, ac = L ? dx * s + dz * c : dx * c - dz * s; if (Math.abs(al) > it.r + 2 || Math.abs(ac) > half + 1.5) return; } else if (d > it.r * 0.72 + half) return;
      if (p.y - 4.5 > it.y + it.h * (it.h / it.r > 3 ? 0.96 : 0.84) || p.y + 4 < it.y) return; this.smash(it, v.x / sp, v.z / sp, sp); (out = out || []).push(it); }); return out;
  }
  smash(it, dx, dz, sp = 40) {
    if (it.dead || it.smashed) return; it.smashed = true; it.dead = true; it.ruinT = 0; it.weapon = it.weapon && { ...it.weapon, dead: true }; if (it.onTower) it.onTower.gunDead = true;
    const slim = it.h / Math.max(1, it.r) > 2.1, axis = new THREE.Vector3(dz, 0, -dx).normalize(); it.topple = { axis, a: 0, w: 0.25 + sp * 0.004, to: slim ? 1.36 : it.kind === 'wall' ? 0.7 : 0.1 + Math.random() * 0.14, slim }; it.crush = 1; it.crushTo = slim ? 1 : it.kind === 'wall' ? 0.62 : 0.34 + Math.random() * 0.14; it.fallDir = [dx, dz]; this.falling.add(it);
    if (it.flag != null && this.flagMesh) { this.flagMesh.setMatrixAt(it.flag, ZERO); this.flagMesh.instanceMatrix.needsUpdate = true; }
    for (const o of this.items) if (o.onTower === it && !o.dead) { o.dead = true; o.hidden = true; o.weapon = o.weapon && { ...o.weapon, dead: true }; o.set.dirty = true; }
    this.onSmash?.(it, dx, dz, sp);
  }
  roofAt(x, z) { if (!this.hg) return 0; const i = Math.floor((x - this.h0[0]) / 6), j = Math.floor((z - this.h0[1]) / 6); return i < 0 || j < 0 || i >= this.hn || j >= this.hn ? 0 : this.hg[j * this.hn + i]; }
  /* no tree may stand here: under a roof, or on a camp's ground */
  clearAt(x, z) { if (this.roofAt(x, z) > 0) return true; for (const s of this.sites) if ((x - s.x) * (x - s.x) + (z - s.z) * (z - s.z) < (s.r + 6) * (s.r + 6)) return true; return false; }
  near(x, z, r, fn) { const c = this.cell, i0 = Math.floor((x - r) / c), i1 = Math.floor((x + r) / c), j0 = Math.floor((z - r) / c), j1 = Math.floor((z + r) / c);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const L = this.hash.get(`${i},${j}`); if (L) for (const it of L) fn(it); } }

  // ---------- layouts
  /* lobes: 0..0.25 pulls the wall in and out in broad bays (kept inside R), so the town has an outline of its own */
  ring(c, R, { gates = this.roads, skip = () => false, towerEvery = 1, lobes = 0 } = {}) {
    const n = Math.max(8, Math.round(TAU * R / 44)), pts = [], Rn = this.R, p1 = Rn() * TAU, p2 = Rn() * TAU, p3 = Rn() * TAU;
    const wallR = a => R * (1 - lobes * (0.5 + 0.5 * (0.5 * Math.sin(2 * a + p1) + 0.32 * Math.sin(3 * a + p2) + 0.18 * Math.sin(5 * a + p3)))); if (lobes) this.wallR = wallR;
    for (let i = 0; i < n; i++) { const a = i / n * TAU, r = wallR(a) * (0.985 + Rn() * 0.03); pts.push([c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, a]); }
    const gateAt = gates.map(g => Math.round(((g % TAU + TAU) % TAU) / TAU * n - 0.5 + n) % n);
    this.gates = [];
    for (let i = 0; i < n; i++) {
      const [x0, z0] = pts[i], [x1, z1] = pts[(i + 1) % n], mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, len = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(x1 - x0, z1 - z0);
      const wet = p => this.terrain.heightAt(p[0], p[1]) < 2.2 || skip(p[0], p[1]);
      if (!wet(pts[i])) { const t = this.put('wall_tower', x0, z0, pts[i][2] + Rn() * 0.2, { kind: 'tower', military: true, s: 1 + Rn() * 0.12 }); t.wallTower = true; }
      if (wet([mx, mz]) || (wet(pts[i]) && wet(pts[(i + 1) % n]))) continue;
      if (gateAt.includes(i)) { const out = Math.atan2(mx - c.x, mz - c.z); this.put('gatehouse', mx, mz, out, { kind: 'landmark', military: true }); this.gates.push({ x: mx, z: mz, a: Math.atan2(mz - c.z, mx - c.x) }); continue; }
      /* the wall model's length runs along one horizontal axis: turn that axis onto the chord and stretch it to fit */
      const wl = this.put(Rn() < 0.5 ? 'wall_straight_a' : 'wall_straight_b', mx, mz, yaw, { kind: 'wall', military: true, wallLen: len });
      this.walls = this.walls || []; this.walls.push({ x0, z0, x1, z1, it: wl });
    }
    return pts;
  }
  /* rings of houses facing ring streets, with lanes kept clear along the roads to the gates and round a square */
  houses(c, R, { r0 = 46, step = 21, width = 14, plaza = 34, clear = [], set = HOUSES, keepOut = () => false } = {}) {
    const Rn = this.R; let k = 0;
    for (let rad = r0; rad < R - 16; rad += step, k++) {
      const n = Math.floor(TAU * rad / width), off = Rn() * TAU;
      for (let i = 0; i < n; i++) {
        const a = off + i / n * TAU, x = c.x + Math.cos(a) * rad, z = c.z + Math.sin(a) * rad;
        if (rad < plaza + 12) continue;
        if (this.roads.some(g => { const d = Math.atan2(Math.sin(a - g), Math.cos(a - g)); return Math.abs(d) * rad < 7.5; })) continue;
        if (clear.some(q => Math.hypot(x - q[0], z - q[1]) < q[2]) || keepOut(x, z)) continue;
        if (this.terrain.heightAt(x, z) < 2.4) continue;
        if (Rn() < 0.06) continue;   /* a yard, a lane */
        const jr = (Rn() - 0.5) * 5;
        const name = set[Math.floor(Rn() * set.length)];
        this.put(name, x + Math.cos(a) * jr + (Rn() - 0.5) * 2, z + Math.sin(a) * jr + (Rn() - 0.5) * 2, Math.atan2(Math.cos(a), Math.sin(a)) + (k % 2 ? Math.PI : 0) + (Rn() - 0.5) * 0.5, { s: 1.15 + Rn() * 0.35, sy: Rn() < 0.28 ? 1.18 + Rn() * 0.34 : 1 + Rn() * 0.12, kind: 'house' });
      }
    }
  }
  gun(type, x, z, o = {}) {
    const name = { cannon: 'cannon_wall', field: 'cannon_a', ballista: 'ballista_a', flak: 'flak_gun' }[type];
    return this.put(name, x, z, this.R() * TAU, { kind: 'weapon', military: true, weapon: { type: type === 'field' ? 'cannon' : type, cool: 2 + this.R() * 4, aim: 0 }, s: 1.5, ...o });
  }
  /* guns on top of wall towers (every nth), crewed */
  armTowers(every, types) {
    let k = 0; for (const it of [...this.pending]) if (it.wallTower && (k++ % every) === 0) { const t = types[Math.floor(this.R() * types.length)]; if (t === 'archers') { it.weapon = { type: 'archers', cool: 1 + this.R() * 3 }; it.archerPost = true; } else this.gun(t, it.x, it.z, { lift: 21 * it.s * 0.93, onTower: it, s: 1.3 }); }
  }
  /* men in the yards and streets: where(i) -> [x, z]; home: [x, z, r] they keep to */
  soldiers(n, where, home) { for (let i = 0; i < n; i++) { const p = where(i); if (!p) continue; this.troops.push({ mode: 'yard', x: p[0], z: p[1], home: home || [p[0], p[1], 45] }); } }
  onWalls(n) { const W = this.walls || []; if (W.length) for (let i = 0; i < n; i++) { const w = W[Math.floor(this.R() * W.length)], t = 0.1 + this.R() * 0.8, dx = w.x1 - w.x0, dz = w.z1 - w.z0;
    this.troops.push({ mode: 'wall', x: w.x0 + dx * t, z: w.z0 + dz * t, a: [w.x0 + dx * 0.08, w.z0 + dz * 0.08], b: [w.x0 + dx * 0.92, w.z0 + dz * 0.92], on: w.it, topK: 0.8 }); } }
  /* crews at every gun, archers on their towers */
  crews() {
    const Rn = this.R;
    for (const it of this.pending) {
      if (it.kind === 'weapon' || it.boss) { const n = it.boss ? 8 : 3, rad = it.boss ? 16 : 3.6; for (let i = 0; i < n; i++) { const a = Rn() * TAU, d = rad * (0.75 + Rn() * 0.5); this.troops.push({ mode: 'crew', by: it, dx: Math.cos(a) * d, dz: Math.sin(a) * d, x: it.x + Math.cos(a) * d, z: it.z + Math.sin(a) * d, y: it.onTower ? it.y : undefined, on: it.onTower || null, yaw: a + Math.PI }); } }
      if (it.archerPost) for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + Rn(); this.troops.push({ mode: 'crew', x: it.x + Math.cos(a) * 2.8, z: it.z + Math.sin(a) * 2.8, on: it, topK: 0.93, yaw: a }); }
    }
  }
  /* along the forest roads (tools/bake-paths.mjs): bridges over the river, and homes facing the road, closer together as a town comes near */
  wayside(W) {
    if (!W) return; const Rn = this.R;
    for (const b of W.bridges) this.put('bridge', b.x, b.z, b.yaw, { kind: 'landmark', y: 0.4, wallLen: b.len });
    for (const [x, z, yaw, near] of W.plots) { const u = Rn(); this.put(near ? HOUSES[Math.floor(Rn() * HOUSES.length)] : u < 0.22 ? 'barn' : HOUSES[Math.floor(Rn() * Math.min(4, HOUSES.length))], x, z, yaw + (Rn() - 0.5) * 0.16, { kind: 'house', s: 1.05 + Rn() * 0.2 });
      if (u > 0.72) this.put('cart', x + Math.cos(yaw) * 10, z - Math.sin(yaw) * 10, Rn() * 6, { kind: 'prop', s: 1.15 }); }
  }
  /* a place beyond the walls: a beacon tower, a supply depot, a camp of tents, a gun battery, a hamlet */
  site(st) {
    const Rn = this.R, { x, z, r } = st, lvl = this.ch.n, mil = { military: true };
    this.sites.push(st);
    const round = (n, rad, fn) => { const o = Rn() * TAU; for (let i = 0; i < n; i++) { const a = o + (i + Rn() * 0.3) / n * TAU, d = rad * (0.85 + Rn() * 0.3); fn(x + Math.cos(a) * d, z + Math.sin(a) * d, a); } };
    const guard = (n, rad) => this.soldiers(n, () => { const a = Rn() * TAU, d = 5 + Rn() * rad; return [x + Math.cos(a) * d, z + Math.sin(a) * d]; }, [x, z, r * 0.92]);
    if (st.kind === 'beacon') {
      const t = this.put('watchtower', x, z, Rn() * TAU, { kind: 'tower', ...mil, target: st.name, s: 1.4 }); t.weapon = { type: 'archers', cool: 2 + Rn() * 2 };
      this.fires.push({ it: t, top: 1.02, size: 7 });
      round(4, 24, (px, pz) => this.put('tent', px, pz, Rn() * 6, { kind: 'prop', ...mil, s: 1.05 + Rn() * 0.3 }));
      this.put('cart', x + 13, z - 9, Rn() * 6, { kind: 'prop', ...mil, s: 1.3 }); this.put('powder_barrels', x - 12, z + 9, Rn() * 6, { kind: 'powder', ...mil, s: 1.3 });
      this.gun('field', x + 19, z + 15); guard(7, 26);
    } else if (st.kind === 'depot') {
      const m = this.put('armoury', x, z, Rn() * 6, { kind: 'powder', ...mil, target: st.name, s: 1.75 }); m.big = true;
      round(9, 15, (px, pz) => this.put('powder_barrels', px, pz, Rn() * 6, { kind: 'powder', ...mil, s: 1.4 }));
      round(3, 40, (px, pz, a) => this.put('house_stone_a', px, pz, -a, { kind: 'house', ...mil, s: 1.25 }));
      round(6, 28, (px, pz) => this.put('cart', px, pz, Rn() * 6, { kind: 'prop', ...mil, s: 1.3 }));
      this.put('granary_tower', x - 46, z + 30, 0, { kind: 'landmark', ...mil, s: 1.2 });
      round(2, 56, (px, pz) => this.gun('field', px, pz)); if (lvl > 1) this.gun('ballista', x + 30, z - 44);
      this.fires.push({ x: x + 22, z: z + 20, size: 2.4 }); guard(13, r * 0.6);
    } else if (st.kind === 'camp') {
      const t = this.put('tent', x, z, Rn() * 6, { kind: 'landmark', ...mil, target: st.name, s: 3.4 }); t.flagged = true;
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { const px = x + i * 14 + (Rn() - 0.5) * 4, pz = z + j * 13 + (Rn() - 0.5) * 4, d = Math.hypot(px - x, pz - z); if (d < 21 || d > r * 0.72 || Rn() < 0.15) continue; this.put('tent', px, pz, Rn() < 0.5 ? 0 : Math.PI / 2, { kind: 'prop', ...mil, s: 1.55 + Rn() * 0.5 }); }
      round(7, r * 0.8, (px, pz) => this.put(Rn() < 0.6 ? 'cart' : 'powder_barrels', px, pz, Rn() * 6, { kind: Rn() < 0.5 ? 'prop' : 'powder', ...mil, s: 1.3 }));
      round(2 + lvl, r * 0.9, (px, pz, a) => this.gun(lvl > 2 && Rn() < 0.4 ? 'flak' : lvl > 1 && Rn() < 0.4 ? 'ballista' : 'field', px, pz));
      for (const [dx, dz] of [[-21, 6], [20, -7], [3, 34]]) this.fires.push({ x: x + dx, z: z + dz, size: 2.6 });
      guard(20, r * 0.7);
    } else if (st.kind === 'battery') {
      const m = this.put('armoury', x, z, Rn() * 6, { kind: 'powder', ...mil, target: st.name, s: 1.35 }); m.big = true;
      const out = Math.atan2(z - this.c.z, x - this.c.x) + Math.PI;   /* the guns look back over the approach to the city */
      for (let i = -1; i <= 1; i++) { const a = out + i * 0.75; this.gun('field', x + Math.cos(a) * 22, z + Math.sin(a) * 22); }
      if (lvl > 1) this.gun('ballista', x - Math.cos(out) * 24, z - Math.sin(out) * 24); if (lvl > 2) this.gun('flak', x - Math.cos(out + 1.2) * 30, z - Math.sin(out + 1.2) * 30);
      const tw = this.put('wall_tower', x + Math.cos(out + 2.2) * 34, z + Math.sin(out + 2.2) * 34, Rn() * 6, { kind: 'tower', ...mil, s: 1 }); tw.wallTower = true; tw.weapon = { type: 'archers', cool: 2 }; tw.archerPost = true;
      round(4, 12, (px, pz) => this.put('powder_barrels', px, pz, Rn() * 6, { kind: 'powder', ...mil, s: 1.4 }));
      round(4, 44, (px, pz) => this.put('tent', px, pz, Rn() * 6, { kind: 'prop', ...mil, s: 1.1 }));
      this.fires.push({ x: x + 30, z: z - 26, size: 2.4 }); guard(11, r * 0.6);
    } else if (st.kind === 'hamlet') {
      this.put('windmill', x + 30, z - 40, 0.5, { kind: 'landmark', s: 1.2 }); this.put('barn', x - 40, z + 20, 1, { kind: 'house', s: 1.4 });
      round(12, 52, (px, pz) => this.put(HOUSES[Math.floor(Rn() * 4)], px, pz, Rn() * 6, { kind: 'house', s: 1.15 + Rn() * 0.25 }));
      round(5, 70, (px, pz) => this.put('cart', px, pz, Rn() * 6, { kind: 'prop', s: 1.2 }));
    }
  }
  /* the Crown's colours on towers, gates and keeps: one instanced pole and cloth, waved in the vertex shader */
  makeFlags() {
    /* every target on land flies the colours, larger than the rest: what to burn can be read from the air */
    const list = this.items.filter((it, i) => (it.wallTower && i % 2 === 0) || it.name === 'gatehouse' || it.name === 'keep' || it.name === 'watchtower' || it.flagged || (it.target && it.kind !== 'ship' && !it.boss));
    if (!list.length) return;
    const pole = new THREE.BoxGeometry(0.3, 11, 0.3).translate(0, 5.5, 0).toNonIndexed(), cloth = new THREE.PlaneGeometry(8, 4.5, 16, 9).translate(4.15, 8.6, 0).toNonIndexed();
    const np = pole.attributes.position.count, nc = cloth.attributes.position.count, n = np + nc, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), w = new Float32Array(n);
    pos.set(pole.attributes.position.array); pos.set(cloth.attributes.position.array, np * 3); nor.set(pole.attributes.normal.array); nor.set(cloth.attributes.normal.array, np * 3);
    for (let i = 0; i < np; i++) col.set([0.1, 0.075, 0.05], i * 3);
    for (let t = 0; t < nc; t += 3) { let cy = 0, cx = 0; for (let k = 0; k < 3; k++) { cy += cloth.attributes.position.getY(t + k) / 3; cx += cloth.attributes.position.getX(t + k) / 3; }
      const gold = Math.abs(cx - 4.9) / 1.9 + Math.abs(cy - 8.6) / 1.5 < 1, hoist = cx < 1.75;
      for (let k = 0; k < 3; k++) { col.set(gold ? [0.8, 0.58, 0.12] : hoist ? [0.03, 0.028, 0.03] : [0.42, 0.03, 0.035], (np + t + k) * 3); w[np + t + k] = Math.max(0, (cloth.attributes.position.getX(t + k) - 0.15) / 8); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aW', new THREE.BufferAttribute(w, 1));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
    mat.onBeforeCompile = sh => { hazeUniforms(sh); Object.assign(sh.uniforms, fxU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aW; uniform float uFxTime;').replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        { float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
          transformed.z += (sin(uFxTime * 5.5 - position.x * 1.3 + ph) * 0.6 + sin(uFxTime * 9.1 - position.x * 2.9 + ph * 1.7) * 0.22) * aW;
          transformed.y += (sin(uFxTime * 3.7 - position.x * 0.9 + ph) * 0.28 - 0.55 * aW) * aW; }`); };
    const im = this.flagMesh = new THREE.InstancedMesh(g, mat, list.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    list.forEach((it, i) => { it.flag = i; const s = (0.55 + Math.min(0.55, it.h / 70)) * (it.target ? 1.9 : 1); q.setFromAxisAngle(Y, -0.4 + (it.seed - 0.5) * 0.5); m.compose(new THREE.Vector3(it.x, it.y + it.h - 1.5, it.z), q, new THREE.Vector3(s, s, s)); im.setMatrixAt(i, m); });
    im.frustumCulled = false; im.castShadow = false; im.name = 'flags'; this.group.add(im);
  }

  /* A town of blocks. Each quarter (between two gate roads) has its own grid of streets, turned to suit the quarter:
     houses stand in back-to-back pairs along the streets, cross lanes cut the rows, the avenues to the gates and the
     squares stay open, and the houses grow taller toward the middle. From the air it is quarters and streets, not rings. */
  blocks(c, R, { plaza = 34, clear = [], set = HOUSES, keepOut = () => false, pitch = 13.5, row = 11, street = 10.5, run = 7 } = {}) {
    const Rn = this.R, T = this.terrain, roads = this.roads.map(a => ((a % TAU) + TAU) % TAU).sort((a, b) => a - b), per = row * 2 + street;
    for (let q = 0; q < roads.length; q++) {
      const a0 = roads[q], span = (q + 1 < roads.length ? roads[q + 1] : roads[0] + TAU) - a0, th = a0 + span / 2 + (Rn() - 0.5) * 0.7, cs = Math.cos(th), sn = Math.sin(th);
      const ou = Rn() * pitch, ov = Rn() * per, N = Math.ceil(R / pitch) + 2, M = Math.ceil(R / per) + 1;
      for (let j = -M; j <= M; j++) for (let r2 = 0; r2 < 2; r2++) for (let i = -N; i <= N; i++) {
        if ((((i + j * 2) % (run + 1)) + run + 1) % (run + 1) === run) continue;                    /* a cross lane, staggered from street to street */
        const u = i * pitch + ou, v = j * per + ov + r2 * row, x = c.x + cs * u - sn * v, z = c.z + sn * u + cs * v, rad = Math.hypot(x - c.x, z - c.z);
        if (rad > R - 16 || rad < plaza + 12) continue;
        const a = Math.atan2(z - c.z, x - c.x); if ((((a - a0) % TAU) + TAU) % TAU >= span) continue;      /* not this quarter */
        if (this.wallR && rad > this.wallR(a) - 24) continue;                                                 /* inside the wall's own line */
        if (roads.some(g => { const d = Math.atan2(Math.sin(a - g), Math.cos(a - g)); return Math.abs(d) * rad < 10.5; })) continue;   /* the avenue to a gate */
        if (clear.some(k => Math.hypot(x - k[0], z - k[1]) < k[2]) || keepOut(x, z) || T.heightAt(x, z) < 2.4 || Rn() < 0.06) continue;
        const mid = 1 - rad / R, yaw = (r2 ? Math.atan2(-sn, cs) : Math.atan2(sn, -cs)) + (Rn() - 0.5) * 0.14;
        this.put(set[Math.floor(Rn() * set.length)], x + (Rn() - 0.5) * 2, z + (Rn() - 0.5) * 2, yaw, { s: 1.1 + Rn() * 0.28 + mid * 0.3, sy: Rn() < 0.2 + mid * 0.35 ? 1.2 + Rn() * 0.36 : 1 + Rn() * 0.12, kind: 'house' });
      }
    }
  }
  /* a small square with a well and trees; returns its clear-zone entry */
  square(x, z, r = 22) { this.put('fountain', x, z, this.R() * 6, { kind: 'landmark', s: 0.8 }); this.paved.push([x, z, r * 0.55]); this.parks.push([x, z, r, 1]); return [x, z, r]; }

  plan_fort(c) {
    const R = c.r, Rn = this.R, IN = 104, g0 = this.roads[0], at = (a, r) => [c.x + Math.cos(a) * r, c.z + Math.sin(a) * r];
    const compass = a => ['East', 'South-east', 'South', 'South-west', 'West', 'North-west', 'North', 'North-east'][((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
    /* the town wall, and the garrison's ward on its mound round the keep */
    this.ring(c, R - 14); const gates = this.gates;
    this.ring(c, IN, { gates: [g0 + 0.3] }); this.gates = gates;
    this.put('keep', c.x - 6, c.z - 12, 0.3, { kind: 'landmark', military: true, s: 1.3 });
    const ar = this.put('armoury', c.x + 50, c.z - 34, 1.2, { kind: 'powder', military: true, target: 'The armoury', s: 1.6 }); ar.big = true;
    for (let i = 0; i < 6; i++) this.put('powder_barrels', ar.x + 11 + (i % 3) * 4, ar.z - 9 + Math.floor(i / 3) * 4.2, Rn() * 6, { kind: 'powder', military: true, s: 1.3 });
    /* barracks, a yard of tents, stores */
    for (let i = 0; i < 4; i++) this.put('house_stone_a', c.x - 58 + i * 19, c.z + 48 + (i % 2) * 2, Math.PI + (Rn() - 0.5) * 0.1, { kind: 'house', military: true, s: 1.15 });
    for (let i = 0; i < 3; i++) this.put('house_stone_a', c.x - 46 + i * 19, c.z + 71, (Rn() - 0.5) * 0.1, { kind: 'house', military: true, s: 1.15 });
    for (let i = 0; i < 12; i++) { const a = 2.5 + Rn() * 2.0, r = 30 + Rn() * 52; this.put('tent', c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, Rn() * 6, { kind: 'prop', military: true, s: 1 + Rn() * 0.4 }); }
    for (let i = 0; i < 8; i++) { const a = Rn() * TAU, r = 24 + Rn() * 62; this.put(Rn() < 0.5 ? 'cart' : 'powder_barrels', c.x + Math.cos(a) * r, c.z + Math.sin(a) * r, Rn() * 6, { kind: Rn() < 0.5 ? 'prop' : 'powder', military: true, s: 1.25 }); }
    this.put('granary_tower', c.x + 64, c.z + 32, 0, { kind: 'landmark', military: true, s: 1.25 });
    /* three watchtowers stand over the town, between the roads */
    const R4 = this.roads, mids = [0, 1, 2].map(i => (R4[i] + R4[i + 1]) / 2), wt = mids.map(a => at(a, 238));
    mids.forEach((a, i) => this.put('watchtower', wt[i][0], wt[i][1], a, { kind: 'tower', military: true, target: `${compass(a)} watchtower`, s: 1.35 }));
    /* the town between the walls: homes, a church and market on the gate road, inns. These are not your enemy. */
    const sq = at(g0, 226), chp = at(g0 + 0.33, 232), mkp = at(g0 - 0.3, 228);
    this.put('church', chp[0], chp[1], g0, { kind: 'landmark', s: 0.85 });
    this.put('market_hall', mkp[0], mkp[1], g0 + 1, { kind: 'landmark', s: 1 });
    this.put('fountain', sq[0], sq[1], 0, { kind: 'landmark', s: 1.2 });
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; this.put('market_stall', sq[0] + Math.cos(a) * 14, sq[1] + Math.sin(a) * 14, a, { kind: 'prop', s: 1.2 }); }
    this.houses(c, R - 20, { r0: 126, step: 23.5, width: 16.5, plaza: 0, clear: [[sq[0], sq[1], 26], [chp[0], chp[1], 36], [mkp[0], mkp[1], 30], ...wt.map(p => [p[0], p[1], 21])] });
    this.armTowers(4, ['cannon', 'archers', 'archers']);
    /* two more cannon are dragged to the square once the alarm is up */
    this.gun('field', sq[0] + 17, sq[1] + 11, { late: true }); this.gun('field', sq[0] - 15, sq[1] - 13, { late: true });
    this.onWalls(90);
    this.soldiers(34, () => { const a = Rn() * TAU, r = 12 + Rn() * 80; return at(a, r); }, [c.x, c.z, 96]);
    this.soldiers(30, () => at(R4[Math.floor(Rn() * 4)] + (Rn() - 0.5) * 0.04, 130 + Rn() * 180));
  }
  plan_harbour(c) {
    const R = c.r, Rn = this.R, T = this.terrain, bay = this.ch.features.find(f => f.t === 'bay'), at = (a, r) => [c.x + Math.cos(a) * r, c.z + Math.sin(a) * r];
    this.ring(c, R - 16, { lobes: 0.16 });
    /* the market square, and the upper town on its terrace: keep and church above the roofs */
    const pl = [c.x - 10, c.z - 60];
    this.put('fountain', pl[0], pl[1], 0, { kind: 'landmark', s: 1.3 }); this.put('market_hall', pl[0] + 58, pl[1] + 6, 1.6, { kind: 'landmark', s: 1.1 }); this.paved.push([pl[0], pl[1], 46]);
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; this.put('market_stall', pl[0] + Math.cos(a) * 21, pl[1] + Math.sin(a) * 21, a, { kind: 'prop', s: 1.2 }); }
    const kp = [c.x - 196, c.z - 160], chp = [pl[0] - 112, pl[1] - 34];
    this.put('keep', kp[0], kp[1], 0.2, { kind: 'landmark', military: true, s: 1.25 }); this.put('church', chp[0], chp[1], 0.4, { kind: 'landmark', s: 1.1 }); this.paved.push([kp[0], kp[1], 44], [chp[0], chp[1], 40]);
    /* the arsenal: the cannon foundry in its own yard, chimneys alight */
    const ars = [c.x + 205, c.z - 150], fo = this.put('foundry', ars[0], ars[1], 0.9, { kind: 'landmark', military: true, target: 'The arsenal', s: 1.5 }); fo.big = true; this.fires.push({ it: fo, top: 0.97, size: 4, smoke: true }); this.paved.push([ars[0], ars[1], 58]);
    for (let i = 0; i < 8; i++) this.put('powder_barrels', ars[0] + 34 + (i % 4) * 4.2, ars[1] + 30 + Math.floor(i / 4) * 4.4, Rn() * 6, { kind: 'powder', military: true, s: 1.4 });
    for (let i = 0; i < 3; i++) this.put('cannon_a', ars[0] - 40 + i * 9, ars[1] + 40, 0.4, { kind: 'prop', military: true, s: 1.3 });
    /* the waterfront: where the bay meets the town */
    const shore = a => { let x = bay.x, z = bay.z; for (let d = 0; d < bay.r * 1.6 + 200; d += 3) { x = bay.x + Math.cos(a) * d; z = bay.z + Math.sin(a) * d; if (T.heightAt(x, z) > 1.6) break; } return [x, z]; };
    const inTown = p => Math.hypot(p[0] - c.x, p[1] - c.z) < R - 30, quay = [];
    for (let a = -2.75; a <= -0.4; a += 0.045) { const p = shore(a); if (inTown(p)) quay.push({ a, p }); }
    const WH = this.has('warehouse') ? 'warehouse' : 'barn', PIER = this.has('pier') ? 'pier' : null, clear = [[pl[0], pl[1], 44], [pl[0] + 58, pl[1] + 6, 34], [kp[0], kp[1], 50], [chp[0], chp[1], 50], [ars[0], ars[1], 66]];
    const piers = [];
    if (quay.length > 8) {
      /* warehouses in a row behind the quay, the long side to the water */
      for (let k = 1; k < quay.length - 1; k += 2) { const { a, p } = quay[k], n = [Math.cos(a), Math.sin(a)]; const x = p[0] + n[0] * 40, z = p[1] + n[1] * 40; if (T.heightAt(x, z) < 3) continue;
        this.put(WH, x, z, Math.atan2(-n[1], n[0]), { kind: 'house', military: true, s: WH === 'barn' ? 1.9 : 1, alignLong: true }); clear.push([x, z, 30]); }
      for (const { p } of quay) clear.push([p[0], p[1], 34]);                                                          /* the quay itself stays open */
      for (let k = 0; k < quay.length; k += 3) this.paved.push([quay[k].p[0] + Math.cos(quay[k].a) * 10, quay[k].p[1] + Math.sin(quay[k].a) * 10, 22]);
      /* three great cranes on the quay edge */
      [0.2, 0.5, 0.8].forEach((f, i) => { const { a, p } = quay[Math.floor(f * (quay.length - 1))]; this.put('harbor_crane', p[0] + Math.cos(a) * 13, p[1] + Math.sin(a) * 13, Math.atan2(-Math.cos(a), -Math.sin(a)), { kind: 'landmark', military: true, target: `Harbour crane ${i + 1}`, s: 2.3 }); });
      /* piers out into the bay, a warship alongside each */
      [0.1, 0.35, 0.65, 0.9].forEach((f, i) => { const { a, p } = quay[Math.floor(f * (quay.length - 1))], n = [Math.cos(a), Math.sin(a)], L = 62, px = p[0] - n[0] * (L / 2 - 4), pz = p[1] - n[1] * (L / 2 - 4);
        if (PIER) this.put(PIER, px, pz, Math.atan2(n[0], n[1]), { kind: 'landmark', military: true, y: -2.2, alignLong: true });
        piers.push({ x: px - n[0] * 6, z: pz - n[1] * 6, n, t: [-n[1], n[0]] }); });
    }
    /* the fleet: three ships alongside the piers, two at anchor out in the bay; barges and boats between */
    const names = ['Iron Tide', 'Crownsworn', 'Grey Maiden', 'Harrow', 'Stormbreak']; let ships = 0;
    for (const P of piers.slice(0, 3)) { const side = ships % 2 ? 1 : -1, x = P.x + P.t[0] * side * 17, z = P.z + P.t[1] * side * 17; if (T.heightAt(x, z) > -1.2) continue;
      this.put(ships % 2 ? 'warship_b' : 'warship_a', x, z, Math.atan2(P.n[0], P.n[1]), { kind: 'ship', military: true, target: `Warship ${names[ships]}`, y: -1.6, s: 1.15, alignLong: true }); ships++; }
    for (let k = 0; k < 600 && ships < 5; k++) { const a = Rn() * TAU, d = Rn() * bay.r * 0.7, x = bay.x + Math.cos(a) * d, z = bay.z + Math.sin(a) * d + 40;
      if (T.heightAt(x, z) > -5 || this.pending.some(p => p.kind === 'ship' && Math.hypot(p.x - x, p.z - z) < 95) || piers.some(P => Math.hypot(P.x - x, P.z - z) < 90)) continue;
      this.put(ships % 2 ? 'warship_b' : 'warship_a', x, z, Rn() * TAU, { kind: 'ship', military: true, target: `Warship ${names[ships]}`, y: -1.6, s: 1.15 }); ships++; }
    for (let k = 0, b = 0; k < 300 && b < 9; k++) { const a = -Math.PI * Rn(), d = bay.r * (0.45 + Rn() * 0.5), x = bay.x + Math.cos(a) * d, z = bay.z + Math.sin(a) * d; if (T.heightAt(x, z) > -2 || this.pending.some(p => (p.kind === 'ship' || p.name === PIER) && Math.hypot(p.x - x, p.z - z) < 38)) continue; this.put('barge', x, z, Rn() * TAU, { kind: 'ship', military: true, y: -0.5, s: 1.1 }); b++; }
    /* the harbour mouth: the lighthouse on one head, a gun tower on the other */
    { const [x, z] = shore(0.3); this.put('lighthouse', x + 10, z, 0, { kind: 'landmark', s: 1.2 }); }
    { const [x, z] = shore(Math.PI - 0.35), nm = this.has('sea_fort') ? 'sea_fort' : 'wall_tower'; const t = this.put(nm, x - 12, z, 0, { kind: 'tower', military: true, s: nm === 'sea_fort' ? 1 : 1.5 }); t.weapon = { type: 'cannon', cool: 3, aim: 0 }; t.flagged = true; }
    /* squares with wells and trees in each quarter; then the streets */
    for (const [a, r] of [[1.1, 250], [2.7, 300], [4.2, 280], [5.6, 300], [0.9, 120]]) { const [x, z] = at(a, r); if (T.heightAt(x, z) > 4 && !clear.some(k => Math.hypot(x - k[0], z - k[1]) < k[2] + 20)) clear.push(this.square(x, z, 24)); }
    this.blocks(c, R - 22, { plaza: 40, clear });
    this.armTowers(3, ['cannon', 'ballista', 'cannon', 'archers']);
    [[-90, 250], [70, 262], [230, 150], [-250, 140]].forEach(([dx, dz], i) => { if (T.heightAt(c.x + dx, c.z + dz) > 3) this.gun(i % 2 ? 'ballista' : 'field', c.x + dx, c.z + dz); });
    this.onWalls(110); this.soldiers(40, () => { const a = Rn() * TAU, r = Rn() * (R - 30); const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; return T.heightAt(x, z) > 3 ? [x, z] : null; });
    if (quay.length) this.soldiers(26, () => { const q = quay[Math.floor(Rn() * quay.length)]; return [q.p[0] + Math.cos(q.a) * (6 + Rn() * 14), q.p[1] + Math.sin(q.a) * (6 + Rn() * 14)]; });
    /* the cliff-top gardens: pavilions, a fountain, villas among the trees (no soldiers) */
    const g = this.ch.features.filter(f => f.t === 'plateau')[2];
    if (g) { this.gardens = [[g.x, g.z, g.r - 30]]; this.put('pavilion', g.x, g.z, 0, { kind: 'landmark', s: 1.5 }); this.put('fountain', g.x - 46, g.z + 30, 0, { kind: 'landmark', s: 1.2 }); this.put('pavilion', g.x + 70, g.z - 50, 0, { kind: 'landmark', s: 1.2 }); this.paved.push([g.x, g.z, 22]);
      for (let i = 0; i < 7; i++) { const a = 1.6 + i * 0.5; this.put('house_stone_b', g.x + Math.cos(a) * (g.r - 70), g.z + Math.sin(a) * (g.r - 70), -a, { kind: 'house', s: 1.3 }); } }
    /* farms beyond the walls */
    for (let i = 0; i < 16; i++) { const a = Math.PI + Rn() * Math.PI, r = R + 150 + Rn() * 900, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; if (T.zoneAt(x, z)[1] > 0.5) { this.put(Rn() < 0.3 ? 'windmill' : 'barn', x, z, Rn() * 6, { kind: 'house', s: 1.2 }); this.put('house_stone_a', x + 18, z + 9, Rn() * 6, { kind: 'house' }); } }
  }
  plan_capital(c) {
    const R = c.r, Rn = this.R, T = this.terrain, P = this.ch.features.filter(f => f.t === 'plateau'), rock = P[1], gard = P[2], at = (a, r) => [c.x + Math.cos(a) * r, c.z + Math.sin(a) * r];
    const keepOut = (x, z) => Math.hypot(x - rock.x, z - rock.z) < rock.r + 70 || Math.hypot(x - gard.x, z - gard.z) < gard.r + 20;
    this.ring(c, R - 16, { skip: keepOut, lobes: 0.15 });
    /* the great square: cathedral, market hall, fountain */
    const pl = [c.x + 10, c.z + 40], cath = [pl[0] - 86, pl[1] + 6];
    this.put('fountain', pl[0], pl[1], 0, { kind: 'landmark', s: 1.7 }); this.put('church', cath[0], cath[1], 0.2, { kind: 'landmark', s: 1.5 }); this.put('market_hall', pl[0] + 70, pl[1] - 10, 1.5, { kind: 'landmark', s: 1.3 }); this.paved.push([pl[0], pl[1], 56], [cath[0], cath[1], 50]);
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; this.put('market_stall', pl[0] + Math.cos(a) * 26, pl[1] + Math.sin(a) * 26, a, { kind: 'prop', s: 1.2 }); }
    const k1 = [c.x + 250, c.z + 170], k2 = [c.x - 280, c.z + 220], fo = [c.x + 300, c.z - 140];
    this.put('keep', k1[0], k1[1], 0.5, { kind: 'landmark', military: true, s: 1.2 }); this.put('keep', k2[0], k2[1], 1.1, { kind: 'landmark', military: true, s: 1.05 });
    { const f = this.put('foundry', fo[0], fo[1], 0.4, { kind: 'landmark', military: true, s: 1.3 }); this.fires.push({ it: f, top: 0.97, size: 3.5, smoke: true }); } this.paved.push([k1[0], k1[1], 44], [k2[0], k2[1], 40], [fo[0], fo[1], 52]);
    /* four powder magazines feed the Dragonbane: each alone in a bare yard behind a blast wall of barrels, flying the colours */
    const MAG = this.has('magazine') ? 'magazine' : 'armoury';
    const mags = [[-210, 40], [215, 30], [-110, 300], [150, 330]].map(([dx, dz], i) => { const m = this.put(MAG, c.x + dx, c.z + dz, Rn() * 6, { kind: 'powder', military: true, target: `Powder magazine ${['west', 'east', 'south-west', 'south-east'][i]}`, s: MAG === 'magazine' ? 1.65 : 2.1 }); m.magazine = true;
      for (let k = 0; k < 10; k++) { const a = k / 10 * TAU; this.put('powder_barrels', m.x + Math.cos(a) * 23, m.z + Math.sin(a) * 23, Rn() * 6, { kind: 'powder', military: true, s: 1.5 }); }
      this.paved.push([m.x, m.z, 34]); return m; });
    const clear = [[pl[0], pl[1], 54], [cath[0], cath[1], 64], [pl[0] + 70, pl[1] - 10, 44], [k1[0], k1[1], 50], [k2[0], k2[1], 46], [fo[0], fo[1], 62], ...mags.map(m => [m.x, m.z, 40])];
    for (const [a, r] of [[1.1, 300], [1.2, 150], [2.7, 360], [2.6, 190], [4.3, 380], [4.2, 200], [5.9, 330], [5.7, 170]]) { const [x, z] = at(a, r); if (!keepOut(x, z) && !clear.some(k => Math.hypot(x - k[0], z - k[1]) < k[2] + 22)) clear.push(this.square(x, z, 26)); }
    this.blocks(c, R - 22, { plaza: 46, keepOut, clear });
    /* the citadel on its rock, and the Dragonbane on the terrace before it */
    const CIT = this.has('citadel_b') ? 'citadel_b' : 'citadel';
    this.put(CIT, rock.x, rock.z - 36, Math.PI, { kind: 'wall', military: true, s: CIT === 'citadel_b' ? 1 : 1.35 }).flagged = true;
    { const keepGates = this.gates, r0 = this.roads; this.roads = [Math.PI / 2]; this.ring({ x: rock.x, z: rock.z, r: rock.r }, rock.r - 24, { gates: [Math.PI / 2] }); this.roads = r0; this.gates = keepGates; }
    const db = this.put('dragonbane', rock.x + 20, rock.z + rock.r - 66, 0, { kind: 'boss', military: true, target: 'The Dragonbane', weapon: { type: 'dragonbane', cool: 6, aim: 0 }, s: 1.25 }); db.boss = true; this.paved.push([db.x, db.z, 40], [rock.x, rock.z - 30, 70]);
    this.bare = [[rock.x, rock.z, rock.r + 30]];
    /* royal gardens on their hill */
    this.gardens = [[gard.x, gard.z, gard.r - 24]];
    this.put('pavilion', gard.x, gard.z, 0, { kind: 'landmark', s: 1.7 }); this.put('fountain', gard.x + 60, gard.z + 40, 0, { kind: 'landmark', s: 1.3 }); this.put('fountain', gard.x - 70, gard.z - 30, 0, { kind: 'landmark', s: 1.3 }); this.put('pavilion', gard.x - 60, gard.z + 90, 0, { kind: 'landmark', s: 1.2 }); this.put('pavilion', gard.x + 80, gard.z - 80, 0, { kind: 'landmark', s: 1.2 }); this.paved.push([gard.x, gard.z, 24]);
    this.armTowers(3, ['cannon', 'flak', 'ballista', 'cannon', 'archers']);
    [[-120, -150], [140, -120], [-300, 60], [320, 60], [0, 250], [-180, 360], [200, 400]].forEach(([dx, dz], i) => this.gun(['flak', 'field', 'ballista'][i % 3], c.x + dx, c.z + dz));
    this.onWalls(150); this.soldiers(70, () => { const a = Rn() * TAU, r = Rn() * (R - 30); const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; return keepOut(x, z) ? null : [x, z]; });
    for (let i = 0; i < 22; i++) { const a = Rn() * TAU, r = R + 160 + Rn() * 1000, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; if (T.zoneAt(x, z)[1] > 0.5) { this.put(Rn() < 0.3 ? 'windmill' : 'barn', x, z, Rn() * 6, { kind: 'house', s: 1.2 }); this.put('house_stone_a', x + 18, z + 9, Rn() * 6, { kind: 'house' }); } }
  }

  // ---------- burning
  /* flame at a point: heats everything in reach; returns what was touched */
  heat(x, y, z, r, amount) {
    let hit = null;
    this.near(x, z, r + 30, it => { if (it.dead) return; const d = Math.hypot(it.x - x, it.z - z) - it.r * 0.7; if (d > r || y > it.y + it.h + r || y < it.y - r) return; hit = hit || it; if (!it.fire) { it.heat += amount * (1 - clamp(d / r, 0, 1) * 0.5); if (it.heat >= it.hp) this.ignite(it, x, y, z, true); } });
    return hit;
  }
  ignite(it, x, y, z, byHer = false) { if (it.fire || it.dead) return; it.fire = 1; it.byHer = byHer;   /* struck by her own fire, not caught from a neighbour or a blast */ it.at = x === undefined ? null : [x, y, z];   /* fire starts where it was struck and spreads over the skin from there */ it.burnT = 0; this.burning.add(it); if (it.kind === 'powder' || it.boss) it.fuse = it.boss ? 0 : 0.9 + Math.random() * 0.8; this.onIgnite?.(it); }
  update(dt, cam, time, camera) {
    fxU.uFxTime.value = time; this.frame++;
    for (const it of this.burning) {
      it.burnT += dt; const u = clamp(it.burnT / it.life, 0, 1);
      it.glow = Math.min(1, it.burnT * 1.2) * (1 - u * u * 0.6); it.char = Math.min(1, u * 1.1); it.set.dirty = true;
      if (it.fuse > 0) { it.fuse -= dt; if (it.fuse <= 0) this.explode(it); }
      /* fire spreads to what stands close */
      if (it.kind !== 'soldier' && Math.random() < dt * 0.38) this.near(it.x, it.z, it.r + 9, o => { if (o !== it && !o.fire && !o.dead && o.kind !== 'wall' && Math.hypot(o.x - it.x, o.z - it.z) < it.r + o.r + 5.5) { o.heat += o.hp * 0.2; if (o.heat >= o.hp) this.ignite(o, it.x, it.y + it.h * 0.6, it.z); } });
      if (u >= 1 && !it.dead) this.fall(it);
      if (it.dead) { it.sink = Math.min(it.h * (it.kind === 'ship' ? 0.75 : 0.42), it.sink + dt * it.h * 0.2); it.tilt += (it.tiltTo - it.tilt) * Math.min(1, dt * 1.5); it.glow *= Math.exp(-dt * 0.12); this.compose(it); if (it.glow < 0.05 && it.sink >= it.h * 0.4) this.burning.delete(it); }
    }
    for (const it of this.falling) { const T = it.topple; it.set.dirty = true;
      if (T.a < T.to) { T.w += dt * (T.slim ? 0.35 + Math.sin(Math.min(T.a, 1.4)) * 1.9 : 3); T.a = Math.min(T.to, T.a + T.w * dt); if (T.a >= T.to) { T.done = 0; if (T.slim) { const [dx, dz] = it.fallDir, L = it.h * 0.72; this.onLand?.(it, it.x + dx * L, it.z + dz * L); for (const f of [0.35, 0.65, 0.95]) this.near(it.x + dx * it.h * f, it.z + dz * it.h * f, 9, o => { if (o !== it && !o.dead && !SOLID.test(o.name) && o.kind !== 'soldier' && o.kind !== 'ship' && Math.hypot(o.x - it.x - dx * it.h * f, o.z - it.z - dz * it.h * f) < o.r * 0.6 + 4) this.smash(o, dx, dz, 18); }); } } }
      it.crush += (it.crushTo - it.crush) * (1 - Math.exp(-dt * 5.5)); if (T.slim) it.sink = Math.min(it.r * 0.35, it.sink + dt * 1.2); this.compose(it); if (T.a >= T.to && Math.abs(it.crush - it.crushTo) < 0.01 && (T.done += dt) > 1) { this.falling.delete(it); this.regrid(it); } }
    let moved = this.last.distanceToSquared(cam) > 400; if (moved) this.last.copy(cam);
    for (let i = this.ruins.length - 1; i >= 0; i--) { const r = this.ruins[i]; r.ruinT += dt; r.ember = Math.max(0, 1 - r.ruinT / SMOULDER); if (r.ember <= 0) this.ruins.splice(i, 1); }
    /* every few frames the instance lists are rebuilt against the view, so only what can be seen is drawn */
    let cull = null; const sweep = camera && this.frame % 4 === 0;
    if (camera) { const f = camera.getWorldDirection(_f), half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.hypot(1, camera.aspect)); cull = { x: f.x, y: f.y, z: f.z, cos: Math.cos(Math.min(3.1, half + 0.38)) }; }
    for (const s of this.sets.values()) if (moved || s.dirty || sweep) s.bin(cam, cull);
  }
  fall(it) { it.dead = true; if (it.kind !== 'soldier') { it.ruinT = 0; it.ember = 1; this.ruins.push(it); this.regrid(it); } it.tiltTo = (Math.random() - 0.5) * (it.kind === 'ship' ? 0.5 : 0.16); it.weapon = it.weapon && { ...it.weapon, dead: true }; if (it.onTower) it.onTower.gunDead = true; this.onDestroy?.(it);
    if (it.flag != null && this.flagMesh) { this.flagMesh.setMatrixAt(it.flag, ZERO); this.flagMesh.instanceMatrix.needsUpdate = true; }
    /* what stood on a fallen tower falls with it */
    for (const o of this.items) if (o.onTower === it && !o.dead) { o.fire || this.ignite(o); } }
  explode(it) { this.onExplode?.(it); const R = it.magazine || it.boss ? 46 : it.big ? 30 : 16; this.near(it.x, it.z, R, o => { if (o !== it && !o.dead && Math.hypot(o.x - it.x, o.z - it.z) < R) { if (o.kind === 'wall') return; o.heat = o.hp; this.ignite(o); } }); it.burnT = it.life; }
}
