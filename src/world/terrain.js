// One baked land per chapter (tools/bake-terrain.mjs): eroded heights as 16 x 16 tiles with distance levels and
// skirts, shaded per pixel from the bake's normal, erosion masks, sky occlusion and zone maps (city ground, farmland,
// roads, forest), plus a sun shadow marched over the heights once at load: zones from the broad shape, masses before lines, mottling at several scales, three-sided
// mapping on steep ground, a capped haze.
import * as THREE from 'three';
import { MAP } from '../data/chapters.js';
import { hazeUniforms } from '../render/engine.js';

const TL = new THREE.TextureLoader();
const texCache = new Map();
export function tex(name, srgb = false, aniso = 8) {
  const key = name + srgb; if (texCache.has(key)) return texCache.get(key);
  const t = TL.load(`/assets/tex/${name}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; texCache.set(key, t); return t;
}
async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0); const d = g.getImageData(0, 0, bmp.width, bmp.height); bmp.close();
  return { w: d.width, h: d.height, data: d.data };
}
const loadT = (url, srgb = false) => TL.loadAsync(url).then(t => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8; t.flipY = false; t.needsUpdate = true; return t; });

export class Terrain {
  constructor() { this.group = new THREE.Group(); this.group.name = 'terrain'; this.H = null; this.n = 0; }
  dispose() {
    this.group.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    for (const t of this.owned || []) t.dispose(); this.owned = []; this.group.clear(); this.material?.dispose();
  }
  async load(ch, sky) {
    this.dispose(); this.ch = ch;
    const base = `/assets/terrain/${ch.id}`;
    const [meta, hp, zp, fp, tN, tM, ap] = await Promise.all([
      fetch(`${base}.json`).then(async r => Object.assign(await r.json(), { paths: await fetch(`${base}_paths.json`).then(q => (q.ok ? q.json() : null)).catch(() => null) })), pixels(`${base}_h.png`), pixels(`${base}_z.png`), pixels(`${base}_f.png`),
      loadT(`${base}_n.webp`), loadT(`${base}_m.webp`), pixels(`${base}_a.webp`),
    ]);
    this.meta = meta; const n = this.n = hp.w, H = this.H = new Float32Array(n * n), k = (meta.hi - meta.lo) / 65535;
    for (let i = 0; i < n * n; i++) H[i] = meta.lo + (hp.data[i * 4] * 256 + hp.data[i * 4 + 1]) * k;
    this.zone = zp; this.field = fp;
    /* Apple GPUs take 16 textures in one shader, and three.js needs a few itself: the data maps are packed.
       tZ = city, farm, road, forest; tF = crop, hedge, built-up ground (filled by the city), -; tSA = sun shadow, sky occlusion */
    const mk = d => { const t = new THREE.DataTexture(d, zp.w, zp.h, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
    const zd = new Uint8Array(zp.w * zp.h * 4), fd = this.fd = new Uint8Array(zp.w * zp.h * 4);
    for (let i = 0, m = zp.w * zp.h; i < m; i++) { zd[i * 4] = zp.data[i * 4]; zd[i * 4 + 1] = zp.data[i * 4 + 1]; zd[i * 4 + 2] = zp.data[i * 4 + 2]; zd[i * 4 + 3] = fp.data[i * 4 + 2]; fd[i * 4] = fp.data[i * 4]; fd[i * 4 + 1] = fp.data[i * 4 + 1]; fd[i * 4 + 3] = 255; }
    const tZ = mk(zd), tF = this.tF = mk(fd);
    /* heights as a texture too (the water reads depth from it) */
    const hf = new Float32Array(n * n); hf.set(H);
    this.tH = new THREE.DataTexture(hf, n, n, THREE.RedFormat, THREE.FloatType); this.tH.magFilter = this.tH.minFilter = THREE.LinearFilter; this.tH.needsUpdate = true;
    const sh = this.sunShadow(sky.sunDir), sa = new Uint8Array(n * n * 2), aw = ap.w;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k2 = j * n + i; sa[k2 * 2] = sh[k2]; sa[k2 * 2 + 1] = ap.data[(Math.min(ap.h - 1, Math.round(j * (ap.h - 1) / (n - 1))) * aw + Math.min(aw - 1, Math.round(i * (aw - 1) / (n - 1)))) * 4]; }
    const tSA = this.tSA = new THREE.DataTexture(sa, n, n, THREE.RGFormat); tSA.magFilter = tSA.minFilter = THREE.LinearFilter; tSA.needsUpdate = true;
    /* what fire has blackened: a coarse map the game stamps into (fire breath, burning buildings, blasts) */
    this.burnN = 1024; this.burnD = new Uint8Array(this.burnN * this.burnN); this.tBurn = new THREE.DataTexture(this.burnD, this.burnN, this.burnN, THREE.RedFormat); this.tBurn.magFilter = this.tBurn.minFilter = THREE.LinearFilter; this.tBurn.needsUpdate = true; this.burnDirty = false; this.burnT = 0;
    this.owned = [tN, tM, tZ, tF, tSA, this.tH, this.tBurn];
    this.material = this.makeMaterial({ tN, tM, tZ, tF, tSA });
    this.build();
    return this;
  }
  /* bilinear height, metres */
  heightAt(x, z) {
    const n = this.n, fx = Math.min(n - 1.001, Math.max(0, (x / MAP + 0.5) * (n - 1))), fz = Math.min(n - 1.001, Math.max(0, (z / MAP + 0.5) * (n - 1)));
    const ix = fx | 0, iz = fz | 0, u = fx - ix, v = fz - iz, k = iz * n + ix, H = this.H;
    return H[k] * (1 - u) * (1 - v) + H[k + 1] * u * (1 - v) + H[k + n] * (1 - u) * v + H[k + n + 1] * u * v;
  }
  /* ground or water, whichever is higher */
  surfaceAt(x, z) { return Math.max(0, this.heightAt(x, z)); }
  normalAt(x, z, out = new THREE.Vector3()) { const e = 6; return out.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize(); }
  /* zones at a point: [city, farm, road, forest] 0..1 */
  zoneAt(x, z, out = [0, 0, 0, 0]) {
    const f = this.field, fi = Math.min(f.w - 1, Math.max(0, Math.round((x / MAP + 0.5) * (f.w - 1)))), fj = Math.min(f.h - 1, Math.max(0, Math.round((z / MAP + 0.5) * (f.h - 1))));
    const p = this.zone, i = Math.min(p.w - 1, Math.max(0, Math.round((x / MAP + 0.5) * (p.w - 1)))), j = Math.min(p.h - 1, Math.max(0, Math.round((z / MAP + 0.5) * (p.h - 1)))), k = (j * p.w + i) * 4;
    out[0] = p.data[k] / 255; out[1] = p.data[k + 1] / 255; out[2] = p.data[k + 2] / 255; out[3] = f.data[(fj * f.w + fi) * 4 + 2] / 255; return out;
  }
  fieldAt(x, z, out = [0, 0, 0]) {
    const p = this.field, i = Math.min(p.w - 1, Math.max(0, Math.round((x / MAP + 0.5) * (p.w - 1)))), j = Math.min(p.h - 1, Math.max(0, Math.round((z / MAP + 0.5) * (p.h - 1)))), k = (j * p.w + i) * 4;
    out[0] = p.data[k] / 255; out[1] = p.data[k + 1] / 255; out[2] = p.data[k + 2] / 255; return out;
  }
  /* first hit of a ray with the ground or water, stepping (for fire, shots, the camera). Returns distance or -1 */
  rayHit(o, d, max = 400, step = 4) {
    for (let t = step; t <= max; t += step) { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; if (y <= this.surfaceAt(x, z)) { let a = t - step, b = t; for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (o.y + d.y * m <= this.surfaceAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; } return b; } }
    return -1;
  }
  /* soft sun shadow of the land on itself: for each texel, the least clearance of the sun ray over the ground */
  sunShadow(sun) {
    const n = this.n, H = this.H, out = new Uint8Array(n * n), cell = MAP / (n - 1);
    const hl = Math.hypot(sun.x, sun.z) || 1e-4, dx = sun.x / hl, dz = sun.z / hl, tan = sun.y / hl;
    const steps = []; for (let s = 1.5; s < 420; s *= 1.22) steps.push(s);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const h0 = H[j * n + i] + 1.5; let lit = 1;
      for (const s of steps) {
        const x = i + dx * s, z = j + dz * s; if (x < 0 || z < 0 || x > n - 1 || z > n - 1) break;
        const hh = H[(z | 0) * n + (x | 0)], ray = h0 + s * cell * tan, c = (ray - hh) / (s * cell * 0.05 + 2);   /* clearance against a widening penumbra */
        if (c < lit) { lit = c; if (lit <= 0) break; }
      }
      out[j * n + i] = Math.max(0, Math.min(1, lit)) * 255;
    }
    return out;
  }
  /* the city tells the ground where buildings stand (a blurred grid): paving and contact shade */
  setOccupancy(o) {
    const w = this.zone.w, d = this.fd, i0 = Math.max(0, Math.floor((o.x0 / MAP + 0.5) * (w - 1))), i1 = Math.min(w - 1, Math.ceil(((o.x0 + o.n * o.cell) / MAP + 0.5) * (w - 1))), j0 = Math.max(0, Math.floor((o.z0 / MAP + 0.5) * (w - 1))), j1 = Math.min(w - 1, Math.ceil(((o.z0 + o.n * o.cell) / MAP + 0.5) * (w - 1)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = (i / (w - 1) - 0.5) * MAP, z = (j / (w - 1) - 0.5) * MAP, gi = Math.min(o.n - 1, Math.max(0, Math.round((x - o.x0) / o.cell))), gj = Math.min(o.n - 1, Math.max(0, Math.round((z - o.z0) / o.cell))); d[(j * w + i) * 4 + 2] = o.a[gj * o.n + gi] * 255; }
    this.tF.needsUpdate = true;
  }
  /* blacken the ground round a point: r metres, k 0..1 */
  scorch(x, z, r, k = 1) {
    const n = this.burnN, cell = MAP / n, D = this.burnD, R = r + cell, i0 = Math.max(0, Math.floor((x - R + MAP / 2) / cell)), i1 = Math.min(n - 1, Math.ceil((x + R + MAP / 2) / cell)), j0 = Math.max(0, Math.floor((z - R + MAP / 2) / cell)), j1 = Math.min(n - 1, Math.ceil((z + R + MAP / 2) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot((i + 0.5) * cell - MAP / 2 - x, (j + 0.5) * cell - MAP / 2 - z), v = 255 * k * Math.min(1, Math.max(0, (R - d) / (R * 0.6))), q = j * n + i; if (v > D[q]) { D[q] = v; this.burnDirty = true; } }
  }
  tick(dt) { this.burnT += dt; if (this.burnDirty && this.burnT > 0.3) { this.tBurn.needsUpdate = true; this.burnDirty = false; this.burnT = 0; } }
  build() {
    const T = 16, Cn = 64, NF = T * Cn, size = MAP, tsz = size / T;
    const Hm = new Float32Array((NF + 1) * (NF + 1));
    for (let j = 0; j <= NF; j++) for (let i = 0; i <= NF; i++) Hm[j * (NF + 1) + i] = this.heightAt((i / NF - 0.5) * size, (j / NF - 0.5) * size);
    const tileGeo = (ti, tj, st) => {
      const n = Cn / st, pos = [], idx = [], at = (i, j) => Hm[(tj * Cn + j * st) * (NF + 1) + ti * Cn + i * st];
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) pos.push(((ti * Cn + i * st) / NF - 0.5) * size, at(i, j), ((tj * Cn + j * st) / NF - 0.5) * size);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const ring = [];
      for (let i = 0; i <= n; i++) ring.push(i);
      for (let j = 1; j <= n; j++) ring.push(j * (n + 1) + n);
      for (let i = n - 1; i >= 0; i--) ring.push(n * (n + 1) + i);
      for (let j = n - 1; j >= 1; j--) ring.push(j * (n + 1));
      const drop = 8 + st * 8, b0 = pos.length / 3;
      ring.forEach(k => pos.push(pos[k * 3], pos[k * 3 + 1] - drop, pos[k * 3 + 2]));
      for (let q = 0; q < ring.length; q++) { const a = ring[q], b = ring[(q + 1) % ring.length], c = b0 + q, d = b0 + (q + 1) % ring.length; idx.push(a, c, b, b, c, d, a, b, c, b, d, c); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere(); return g;
    };
    for (let tj = 0; tj < T; tj++) for (let ti = 0; ti < T; ti++) {
      const lod = new THREE.LOD(), cx = ((ti + 0.5) / T - 0.5) * size, cz = ((tj + 0.5) / T - 0.5) * size;
      /* the tile's mid height, so distance levels are judged from where the ground is */
      const cy = Hm[(tj * Cn + Cn / 2) * (NF + 1) + ti * Cn + Cn / 2];
      [[1, 0], [2, 1100], [4, 2300], [8, 4200]].forEach(([st, d]) => {
        const m = new THREE.Mesh(tileGeo(ti, tj, st), this.material); m.receiveShadow = true; m.position.set(-cx, -cy, -cz); m.name = 'land'; lod.addLevel(m, d);
      });
      lod.position.set(cx, cy, cz); this.group.add(lod);
    }
    /* a wide apron beyond the map edge so the horizon is never the map's cut edge */
    const ag = new THREE.RingGeometry(MAP * 0.49, 60000, 64, 1); ag.rotateX(-Math.PI / 2);
    const apron = new THREE.Mesh(ag, new THREE.MeshStandardMaterial({ color: 0x3a4436, roughness: 1 })); apron.position.y = this.ch.land.base * 0.5 + 20; apron.name = 'apron';
    this.group.add(apron);
  }
  makeMaterial({ tN, tM, tZ, tF, tSA }) {
    const L = this.ch.land, night = this.ch.night ? 1 : 0;
    const m = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0, color: 0xffffff, envMapIntensity: 1 });
    const u = this.uniforms = {
      tGrass: { value: tex('aerial_grass_rock_diff', true) }, tRock: { value: tex('aerial_rocks_02_diff', true) }, tCliff: { value: tex('cliff_side_diff', true) },
      nRock: { value: tex('aerial_rocks_02_nor') }, nCliff: { value: tex('cliff_side_nor') },
      tCobble: { value: tex('cobblestone_floor_04_diff', true) },
      tN: { value: tN }, tM: { value: tM }, tZ: { value: tZ }, tF: { value: tF }, tSA: { value: tSA }, tBurn: { value: this.tBurn },
      uSize: { value: MAP }, uSnow: { value: L.snow }, uTree: { value: L.treeline }, uPine: { value: L.pine },
      uFC: { value: new THREE.Color(L.fc || '#26401e') }, uMC: { value: new THREE.Color(L.mc || '#4b5a2c') }, uTreeNear: { value: 900 }, uBurn: { value: null },
      uWet: { value: this.ch.rain ? 1 : 0 },
      /* outposts: the bake levels a pad under each and marks it as town ground; here it is trodden earth instead */
      uSites: { value: Array.from({ length: 6 }, (_, i) => { const s = (this.ch.sites || [])[i]; return s ? new THREE.Vector3(s.x, s.z, s.r) : new THREE.Vector3(0, 0, 0); }) },
    };
    m.onBeforeCompile = sh => {
      hazeUniforms(sh); Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D tGrass, tRock, tCliff, nRock, nCliff, tCobble, tN, tM, tZ, tF, tSA, tBurn;
        uniform float uSize, uSnow, uTree, uPine, uTreeNear, uWet; uniform vec3 uFC, uMC, uSites[6]; varying vec3 vWP;
        vec4 tp3(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
        float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }`)
        .replace('#include <map_fragment>', /* glsl */`
          vec2 buv = vWP.xz / uSize + 0.5; vec2 wuv = vWP.xz;
          float camD = length(vWP - cameraPosition), nearK = 1.0 - smoothstep(40.0, 260.0, camD), farK = smoothstep(900.0, 3400.0, camD);
          vec3 tn = texture2D(tN, buv).rgb * 2.0 - 1.0; float rg = 1.1 + 0.7 * farK;
          vec3 zt = texture2D(tN, buv, 3.0).rgb * 2.0 - 1.0; float slope = 1.0 - normalize(vec3(zt.r, zt.b, zt.g)).y;
          tn = mix(zt, tn, smoothstep(0.003, 0.03, slope));   /* level ground takes the smoothed normal: texel-to-texel noise in the baked map shows as a weave on bare flat earth */
          vec3 nB = normalize(vec3(tn.r * rg, tn.b, tn.g * rg));
          vec3 mB = mix(texture2D(tM, buv).rgb, texture2D(tM, buv, 3.0).rgb, 0.6);
          vec4 Z = texture2D(tZ, buv); vec3 F = texture2D(tF, buv).rgb; vec2 SA = texture2D(tSA, buv).rg;
          float sunSh = SA.r;
          float ga = lum(texture2D(tGrass, vec2(0.5), 14.0).rgb), ra = lum(texture2D(tRock, vec2(0.5), 14.0).rgb);
          float nz = texture2D(tRock, wuv * 0.0019).r - 0.5, nz2 = texture2D(tGrass, wuv * 0.0045).g - 0.5, nz3 = texture2D(tRock, wuv * 0.013 + 0.29).r - 0.5;
          vec3 an = pow(abs(nB), vec3(4.0)); an /= an.x + an.y + an.z;
          /* rock: aerial scan on the flats, the layered cliff scan from the sides, warm and cool patches, strata */
          vec3 cR = texture2D(tRock, wuv * 0.018).rgb * 0.5 + texture2D(tRock, wuv * 0.0027).rgb * 0.5;
          float wob = (texture2D(tGrass, wuv * 0.003).g - 0.5) * 16.0, cragA = an.x / max(an.x + an.z, 1e-3);
          vec2 sx = vec2(vWP.z, vWP.y + wob) / 26.0, sz = vec2(vWP.x, vWP.y + wob) / 26.0;
          vec3 cc = mix(texture2D(tCliff, sz).rgb * 0.6 + texture2D(tCliff, sz * 0.236 + 0.37).rgb * 0.4, texture2D(tCliff, sx).rgb * 0.6 + texture2D(tCliff, sx * 0.236 + 0.37).rgb * 0.4, cragA);
          { float lc = lum(cc); cc = mix(vec3(lc), cc, 0.55) * vec3(1.04, 0.99, 0.93); cc = max(cc - lc + (lc - 0.36) * 1.25 + 0.46, 0.0);
            float q1 = texture2D(tGrass, wuv * 0.0016 + 0.53).g, q2 = texture2D(tRock, vec2(wuv.x + vWP.y * 0.7, wuv.y) * 0.0042 + 0.11).r;
            cc *= mix(vec3(1.0), vec3(1.14, 0.97, 0.82), smoothstep(0.5, 0.72, q1) * 0.8); cc = mix(cc, cc * vec3(0.9, 1.06, 0.88), smoothstep(0.35, 0.15, q2) * 0.5); }
          { float cf = smoothstep(220.0, 1300.0, camD); cc = mix(cc, cc * (0.33 / max(lum(cc), 0.05)), cf * 0.75); }   /* far cliffs: one weathered tone, the bedding lines would read as stripes */
          float cragW = smoothstep(0.3, 0.6, 1.0 - nB.y);
          cR = mix(max(mix(vec3(lum(cR)), cR, 1.3), 0.0), mix(cc, vec3(lum(cc)) * vec3(1.02, 0.98, 0.93), farK * 0.7), cragW * mix(0.8, 0.45, farK));
          /* surface zones from the broad shape */
          float rock = smoothstep(0.4, 0.62, mix(slope, 1.0 - nB.y, 0.4) + nz * 0.14 + nz2 * 0.16 + nz3 * 0.08 + mB.b * 0.1);
          float se = vWP.y - uSnow + nz * 140.0 + nz3 * 36.0 + mB.r * 45.0 + mB.g * 30.0 - mB.b * 30.0, sw = max(5.0, fwidth(se) * 1.5);
          float snow = smoothstep(-sw, sw, se) * max(1.0 - smoothstep(0.62, 0.8, slope + nz2 * 0.12), smoothstep(40.0, 220.0, se) * (0.86 + 0.14 * nz3));   /* (high on a peak the steep faces keep their snow: the one bare patch there followed the map's grid, a brown saw-tooth) */
          float te = vWP.y - uTree + nz * 120.0 + nz3 * 30.0 - mB.r * 70.0 + mB.b * 50.0, tw = max(18.0, fwidth(te) * 1.5);
          float alp = smoothstep(-tw, tw, te);                               /* above the treeline: alpine meadow, then rock */
          float forest = Z.a * (1.0 - rock) * (1.0 - snow);
          float pad = 0.0; for (int i = 0; i < 6; i++) if (uSites[i].z > 0.0) pad = max(pad, 1.0 - smoothstep(uSites[i].z * 0.9, uSites[i].z * 1.25 + 20.0, distance(vWP.xz, uSites[i].xy)));
          /* town ground is paved where it is built on (streets, squares, yards); the rest of the levelled land is green */
          float town = Z.r * (1.0 - pad), city = town * smoothstep(0.03, 0.15, F.b + (nz3 - 0.2) * 0.04), road = Z.b * (1.0 - city), farm = Z.g * (1.0 - road) * (1.0 - pad) * (1.0 - town);
          /* vegetation colours: the scan's own light and dark on true greens */
          /* broad mottles are read flat from above, one lookup each: they only colour ground that is not steep */
          float gl = clamp(lum(mix(texture2D(tGrass, vWP.xz * 0.02).rgb, texture2D(tGrass, vWP.xz * 0.0031).rgb, 0.5)) / max(ga, 0.02), 0.65, 1.35);
          float cl = texture2D(tRock, vWP.xz * 0.055 + 0.13).r, cl2 = texture2D(tGrass, vWP.xz * 0.013 + 0.41).g, cl3 = texture2D(tRock, vWP.xz * 0.021 + 0.57).r;
          float m80 = clamp(texture2D(tRock, vWP.xz * 0.012 + 0.21).r / max(ra, 0.02) - 1.0, -0.6, 0.6), m300 = clamp(texture2D(tGrass, vWP.xz * 0.0036 + 0.63).g / max(ga, 0.02) - 1.0, -0.6, 0.6), m700 = clamp(texture2D(tRock, vWP.xz * 0.0015 + 0.39).r / max(ra, 0.02) - 1.0, -0.6, 0.6);
          float m30 = clamp(lum(texture2D(tGrass, vWP.xz * 0.033 + 0.52).rgb) / max(ga, 0.02) - 1.0, -0.6, 0.6);
          vec3 cF = uFC * mix(0.75, 1.2, gl) * mix(0.72, 1.3, smoothstep(0.25, 0.75, cl)) * mix(0.8, 1.15, cl3) * (1.0 + m30 * 0.4) * (1.0 + m80 * 0.5) * (1.0 + m300 * 0.4) * (1.0 + m700 * 0.4);
          float stand = smoothstep(-0.12, 0.18, texture2D(tRock, vWP.xz * 0.0044 + 0.77).r / max(ra, 0.02) - 1.0 + (uPine - 0.5) * 0.5);
          cF = mix(cF, cF * vec3(0.55, 0.74, 0.66), stand * 0.7);                   /* fir stands: darker, bluer */
          vec3 cM = uMC * mix(0.8, 1.2, gl) * mix(0.82, 1.15, cl2) * mix(0.9, 1.08, cl3) * (1.0 + m30 * 0.55) * (1.0 + m80 * 0.5) * (1.0 + m300 * 0.45) * (1.0 + m700 * 0.3);
          cM = mix(cM, cM * vec3(1.25, 1.08, 0.6), smoothstep(0.1, 0.4, m300) * 0.55);  /* sun-dried grass */
          cM = mix(cM, cM * vec3(1.1, 0.98, 0.7), alp * 0.7);
          /* where real trees stand (near the camera) the ground under them is shaded litter, not canopy */
          float treeNear = 1.0 - smoothstep(uTreeNear * 0.75, uTreeNear, camD);
          vec3 cFloor = mix(vec3(0.05, 0.062, 0.03), vec3(0.055, 0.1, 0.038), smoothstep(0.3, 0.7, cl)) * mix(0.8, 1.2, gl);   /* moss, fern and shade under the trees */
          cF = mix(cF, cFloor, treeNear * 0.85);
          vec3 cG = mix(cM, cF, forest);
          /* farmland: a crop per field, rows close up, darker hedges between */
          float cv = F.r, fl = floor(cv * 16.0) / 16.0;
          vec3 crop = cv < 0.34 ? mix(vec3(0.5, 0.39, 0.17), vec3(0.58, 0.47, 0.22), fract(cv * 31.0))             /* wheat and barley */
                    : cv < 0.58 ? mix(vec3(0.15, 0.27, 0.085), vec3(0.22, 0.33, 0.1), fract(cv * 47.0))          /* green crops */
                    : cv < 0.72 ? mix(vec3(0.2, 0.135, 0.085), vec3(0.27, 0.19, 0.12), fract(cv * 53.0))         /* ploughed */
                    : cv < 0.82 ? mix(vec3(0.25, 0.36, 0.13), vec3(0.31, 0.39, 0.15), fract(cv * 29.0))          /* pasture */
                    : vec3(0.2, 0.31, 0.115);                                                                  /* orchard grass */
          float ra2 = fract(cv * 7.31) * 3.1416, rowP = dot(wuv, vec2(cos(ra2), sin(ra2)));
          float rw = max(fwidth(rowP) / 1.6, 1e-3), rows = 0.5 + 0.5 * sin(rowP * 3.927) * clamp(1.0 - rw * 1.3, 0.0, 1.0);
          float rows2 = 0.5 + 0.5 * sin(rowP * 0.33 + m30 * 3.0);
          crop = max(mix(vec3(lum(crop)), crop, 1.12), 0.0) * 0.56; crop *= mix(0.86, 1.1, rows) * mix(0.92, 1.06, rows2) * (1.0 + m30 * 0.35 + m300 * 0.2) * mix(0.9, 1.1, gl);
          crop = mix(crop, vec3(0.12, 0.2, 0.07) * mix(0.8, 1.2, cl), F.g * 0.85);
          cG = mix(cG, crop, farm);
          /* roads: pale packed earth with wheel ruts; city: cobbles and packed dirt */
          vec3 dirt = vec3(0.3, 0.245, 0.18) * mix(0.8, 1.15, texture2D(tRock, wuv * 0.09).r / max(ra, 0.02) * 0.5 + 0.5 * gl);
          vec3 cob = texture2D(tCobble, wuv * 0.22).rgb * 0.7 + texture2D(tCobble, wuv * 0.037 + 0.3).rgb * 0.3;
          cob = mix(cob, texture2D(tCobble, vec2(0.5), 14.0).rgb * (1.0 + m30 * 0.25 + nz3 * 0.2), smoothstep(30.0, 170.0, camD) * 0.9);   /* from the air the setts are one worn tone, not a weave */
          /* city ground: paved and worn dark where the buildings stand close, packed earth in the yards, turf where nobody walks */
          { float occ = F.b;
            float built = smoothstep(0.06, 0.4, occ), yard = smoothstep(0.38, 0.6, texture2D(tRock, wuv * 0.0061 + 0.4).r + nz3 * 0.4), turf = smoothstep(0.42, 0.62, texture2D(tGrass, wuv * 0.0093 + 0.2).g + nz2 * 0.5) * (1.0 - built);
            vec3 pave = mix(vec3(lum(cob)), cob, 0.4) * vec3(1.08, 1.03, 0.94) * mix(0.85, 1.1, texture2D(tRock, wuv * 0.31).r / max(ra, 0.02) * 0.5 + 0.5 * gl);   /* worn setts: pale grey-buff, not mud */
            cob = mix(mix(dirt * 0.9, pave, max(built, 1.0 - yard * 0.8)), cM * 0.85, turf * 0.75) * mix(0.82, 1.08, m80 * 0.5 + 0.5) * mix(0.9, 1.06, m30 * 0.5 + 0.5);
            cob *= mix(1.0, 0.66, smoothstep(0.5, 1.0, occ)); }
          /* sand and gravel at the water's edge; wet near the line */
          float bank = (1.0 - smoothstep(0.4, 1.9, vWP.y + nz3 * 1.5)) * (1.0 - smoothstep(0.2, 0.5, slope));
          vec3 cS = vec3(0.4, 0.365, 0.3) * mix(0.75, 1.15, texture2D(tRock, wuv * 0.06).r / max(ra, 0.02) * 0.5 + 0.5);
          float patchN = texture2D(tGrass, wuv * 0.0007).g * 0.6 + texture2D(tRock, wuv * 0.0013 + 0.3).r * 0.4;
          vec3 cN = vec3(0.86, 0.89, 0.94) * mix(0.9, 1.08, texture2D(tRock, wuv * 0.01).r / max(ra, 0.02) * 0.5 + 0.5);
          float vegW = (1.0 - rock) * (1.0 - snow) * (1.0 - alp * smoothstep(0.25, 0.45, slope));
          vec3 col = mix(cR * (0.8 + patchN * 0.45), cG * (0.82 + patchN * 0.4), vegW);
          float scree = mB.g * (1.0 - smoothstep(0.45, 0.7, slope)) * (1.0 - snow) * (1.0 - forest) * (1.0 - farm);
          col = mix(col, vec3(lum(cR)) * vec3(1.16, 1.13, 1.08), scree * 0.3);
          col = mix(col, cS, bank * (1.0 - city));
          col = mix(col, dirt, road * 0.92);
          float site = max(smoothstep(0.06, 0.24, F.b + nz * 0.22 + nz3 * 0.14) * (1.0 - city), smoothstep(0.35, 0.75, pad + nz * 0.5 + nz3 * 0.3));
          { float worn = smoothstep(0.28, 0.5, texture2D(tGrass, wuv * 0.0105 + 0.3).g + nz2 * 0.5 + F.b * 0.9 + pad * 0.3);     /* trodden earth, with grass left between the paths */
            vec3 earth = vec3(0.25, 0.2, 0.14) * (1.0 + m80 * 0.35 + m300 * 0.3 + nz3 * 0.3) * mix(0.92, 1.06, texture2D(tRock, wuv * 0.0613 + 0.5).r / max(ra, 0.02) * 0.5 + 0.5) * mix(1.0, 0.6, smoothstep(0.3, 0.95, F.b));
            col = mix(col, mix(cM * 0.8, earth, worn), site * 0.92); }
          col = mix(col, cob, city);
          col = mix(col, cN, snow);
          float burnt = smoothstep(0.16, 0.58, texture2D(tBurn, buv).r + nz3 * 0.45 + nz2 * 0.3);       /* scorched black, ash-grey in patches */
          col = mix(col, mix(vec3(0.016, 0.014, 0.013), vec3(0.085, 0.08, 0.075), smoothstep(0.55, 0.8, texture2D(tRock, wuv * 0.021 + 0.3).r + nz2)) + col * 0.06, burnt * 0.94);
          col *= mix(1.0, 0.6, (1.0 - smoothstep(-0.3, 0.8, vWP.y)));                                 /* wet foot */
          col *= mix(1.0, mix(0.93, 0.76, farK), mB.r * smoothstep(0.12, 0.4, 1.0 - nB.y) * (1.0 - snow * 0.6) * (1.0 - farm));   /* gullies */
          if (nearK > 0.0) {   /* the scans' own fine grain close up */
            float dg = lum(tp3(tGrass, vWP * 0.16 + 0.31, an).rgb), dr = lum(tp3(tRock, vWP * 0.11 + 0.17, an).rgb);
            col *= 1.0 + clamp((dg / max(ga, 0.02) - 1.0) * vegW * 0.5 + (dr / max(ra, 0.02) - 1.0) * (1.0 - vegW) * 0.5, -0.45, 0.45) * nearK * (1.0 - city) * (1.0 - site);
          }
          { float lu = lum(col); col = max(mix(vec3(lu), col, 1.06 + 0.12 * farK) * mix(0.9, 1.08, smoothstep(0.02, 0.22, lu)), 0.0); }
          col *= mix(1.0, 0.72, uWet * (1.0 - snow));
          diffuseColor.rgb *= col;
          float vegK = vegW * forest * (1.0 - farm) * (1.0 - treeNear) * (1.0 - site) * (1.0 - burnt), crownN = cl;
          float wetK = uWet * (1.0 - snow) * (0.4 + 0.6 * city);
        `)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.42, wetK);')
        .replace('#include <normal_fragment_maps>', /* glsl */`#include <normal_fragment_maps>
          normal = normalize((viewMatrix * vec4(nB, 0.0)).xyz);
          {
            float nf = 1.0 - smoothstep(250.0, 1300.0, camD);
            vec3 nr = texture2D(nRock, vWP.xz * 0.018).xyz * 2.0 - 1.0, ng = texture2D(nRock, vWP.zx * 0.027 + 0.37).xyz * 2.0 - 1.0;
            float rk = (1.0 - vegW) * (1.0 - city);
            vec3 tnn = normalize(mix(vec3(0.0, 0.0, 1.0), nr, rk * 0.8 * nf) + vec3(ng.xy * vegW * 0.6 * nf * (1.0 - city), 0.0));
            if (nearK > 0.0) { vec3 ng2 = texture2D(nRock, vWP.zx * 0.19 + 0.31).xyz * 2.0 - 1.0, nr2 = texture2D(nRock, vWP.xz * 0.11 + 0.17).xyz * 2.0 - 1.0;
              tnn = normalize(tnn + vec3(ng2.xy * vegW * 0.7 + nr2.xy * rk * 0.6, 0.0) * nearK * (1.0 - city) * (1.0 - site * 0.7)); }
            if (city > 0.01) { vec3 nc = texture2D(nRock, vWP.xz * 0.27 + 0.6).xyz * 2.0 - 1.0; tnn = normalize(mix(tnn, nc, city * 0.6 * (1.0 - smoothstep(25.0, 150.0, camD)))); }
            tnn = normalize(mix(tnn, vec3(0.0, 0.0, 1.0), site * 0.9));   /* trodden earth is smooth: a tiled bump shows as a weave on bare ground */
            if (cragW > 0.0) { vec3 nc = mix(texture2D(nCliff, sz).xyz, texture2D(nCliff, sx).xyz, cragA) * 2.0 - 1.0; tnn = normalize(mix(tnn, nc, cragW * 0.85 * (1.0 - smoothstep(1200.0, 5500.0, camD)) * (1.0 - vegW * 0.7))); }
            if (vegK > 0.01) {   /* far forest: crowns stand up in relief (world-space differences, steady under motion) */
              const float e = 3.0; vec2 q = vWP.xz * 0.055 + 0.13;
              float gx = texture2D(tRock, q + vec2(e * 0.055, 0.0)).r - texture2D(tRock, q - vec2(e * 0.055, 0.0)).r, gz = texture2D(tRock, q + vec2(0.0, e * 0.055)).r - texture2D(tRock, q - vec2(0.0, e * 0.055)).r;
              normal = normalize(normal + (viewMatrix * vec4(vec3(-gx, 0.0, -gz) * (5.0 / (2.0 * e)) * vegK * nB.y * nB.y, 0.0)).xyz);
            }
            vec3 t = normalize(cross(normal, vec3(0.0, 0.0, 1.0)) + 1e-4), b = cross(normal, t);
            normal = normalize(normal * tnn.z + t * tnn.x + b * tnn.y);
          }`)
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n\t\tif ( UNROLLED_LOOP_INDEX == 0 ) directLight.color *= mix(0.04, 1.0, sunSh);'))
        .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
          reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * 0.9 + diffuseColor.rgb * vec3(1.0, 0.9, 0.74) * 0.22 * sunSh;
          { float ao = SA.g; reflectedLight.indirectDiffuse *= mix(mix(0.5, 0.32, farK), 1.06, ao); reflectedLight.directDiffuse *= mix(mix(0.74, 0.52, farK), 1.0, ao); }`);
    };
    return m;
  }
}
