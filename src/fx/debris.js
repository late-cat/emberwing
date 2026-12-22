// What breaks off when something is hit or comes down: blocks of stone, beams, tiles and planks, thrown, tumbling, landing
// and staying where they fall. One instanced mesh, a few hundred pieces, simple ballistics against the ground.
import * as THREE from 'three';
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a)), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _d = new THREE.Quaternion(), _a = new THREE.Vector3(), _c = new THREE.Color();
const STUFF = {   /* size ranges (x, y, z) in metres, colours */
  stone: [[[0.7, 1.9], [0.5, 1.2], [0.6, 1.6]], [[0.34, 0.32, 0.29], [0.26, 0.245, 0.225], [0.42, 0.39, 0.34]]], beam: [[[0.28, 0.45], [0.28, 0.45], [2.4, 5.5]], [[0.12, 0.075, 0.045], [0.17, 0.11, 0.07]]],
  tile: [[[0.8, 1.5], [0.12, 0.2], [0.7, 1.3]], [[0.4, 0.12, 0.06], [0.32, 0.1, 0.06], [0.2, 0.17, 0.15]]], plank: [[[0.25, 0.5], [0.08, 0.14], [1.3, 3]], [[0.2, 0.135, 0.085], [0.27, 0.19, 0.12]]], cloth: [[[1.2, 2.8], [0.04, 0.07], [1.2, 2.6]], [[0.5, 0.44, 0.34], [0.42, 0.12, 0.1]]],
};
export class Debris {
  constructor(cap = 700) {
    const g = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1).toNonIndexed(), P = g.attributes.position, seen = new Map();   /* a broken block: corners knocked in, still closed */
    for (let i = 0; i < P.count; i++) { const k = `${P.getX(i)},${P.getY(i)},${P.getZ(i)}`; let j = seen.get(k); if (!j) seen.set(k, j = [rnd(0.72, 1.05), rnd(0.7, 1.05), rnd(0.72, 1.05)]); P.setXYZ(i, P.getX(i) * j[0], P.getY(i) * j[1], P.getZ(i) * j[2]); } g.computeVertexNormals();
    this.cap = cap; this.mesh = new THREE.InstancedMesh(g, Debris.skin(), cap); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.name = 'debris'; this.mesh.setColorAt(0, _c.setRGB(1, 1, 1)); this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.clear();
  }
  /* broken stone and timber have a grain: the rock scan, laid over each piece's own colour */
  static skin() { const L = new THREE.TextureLoader(), T = (f, c) => { const t = L.load(`/assets/tex/${f}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.4, 0.4); t.anisotropy = 4; if (c) t.colorSpace = THREE.SRGBColorSpace; return t; }; const m = new THREE.MeshStandardMaterial({ map: T('aerial_rocks_02_diff', 1), normalMap: T('aerial_rocks_02_nor'), roughness: 0.95, metalness: 0, color: new THREE.Color(3.4, 3.5, 3.7) }); m.normalScale.set(1.6, 1.6); return m; }
  clear() { this.n = 0; this.next = 0; this.live = []; this.mesh.count = 0; }
  /* n pieces of `kind` from about (x, y, z), thrown with the blow (vx, vz) and outward */
  burst(kind, n, x, y, z, spread, vx, vz, up = 9, k2 = 1) {
    const [S, C] = STUFF[kind]; for (let i = 0; i < n; i++) { const k = this.next; this.next = (this.next + 1) % this.cap; this.n = Math.min(this.cap, this.n + 1); const a = rnd(6.283), o = rnd(3, 11), f = rnd(0.12, 0.6);
      this.live = this.live.filter(q => q.k !== k); this.live.push({ k, p: [x + Math.cos(a) * rnd(spread), y + rnd(-0.5, 0.5) * spread, z + Math.sin(a) * rnd(spread)], v: [Math.cos(a) * o + vx * f, rnd(0.3, 1.3) * up, Math.sin(a) * o + vz * f], q: new THREE.Quaternion().setFromAxisAngle(_a.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), rnd(6.28)), w: [rnd(-7, 7), rnd(-5, 5), rnd(-7, 7)], s: S.map(r => rnd(r[0], r[1]) * k2), cloth: kind === 'cloth', t: 0, hit: 0 });
      const c = C[(Math.random() * C.length) | 0], t = rnd(0.8, 1.2); this.mesh.setColorAt(k, _c.setRGB(c[0] * t, c[1] * t, c[2] * t)); }
    this.mesh.instanceColor.needsUpdate = true; this.mesh.count = this.n;
  }
  update(dt, ground) {
    if (!this.live.length) return; const keep = [];
    for (const b of this.live) { b.t += dt; b.v[1] -= (b.cloth ? 7 : 21) * dt; if (b.cloth) { const f = Math.exp(-dt * 1.4); b.v[0] *= f; b.v[1] *= f; b.v[2] *= f; } for (let i = 0; i < 3; i++) b.p[i] += b.v[i] * dt;
      const w = Math.hypot(...b.w) || 1; b.q.premultiply(_d.setFromAxisAngle(_a.set(b.w[0] / w, b.w[1] / w, b.w[2] / w), w * dt)); const gy = ground(b.p[0], b.p[2]) + Math.min(...b.s) * 0.42; let rest = false;
      if (b.p[1] < gy) { b.p[1] = gy; if (b.v[1] < -5 && b.hit < 3 && !b.cloth) { b.hit++; b.v[1] *= -0.28; b.v[0] *= 0.55; b.v[2] *= 0.55; b.w = b.w.map(q => q * 0.5); } else rest = true; }
      if (rest) { /* lies flat on its broad side */ _a.set(0, 1, 0).applyQuaternion(b.q); const i = b.s.indexOf(Math.min(...b.s)); _a.set(+(i === 0), +(i === 1), +(i === 2)).applyQuaternion(b.q); _d.setFromUnitVectors(_a, _p.set(0, _a.y < 0 ? -1 : 1, 0)); b.q.premultiply(_d); }
      _m.compose(_p.set(...b.p), b.q, _s.set(...b.s)); this.mesh.setMatrixAt(b.k, _m); if (!rest && b.t < 14) keep.push(b); }
    this.live = keep; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
