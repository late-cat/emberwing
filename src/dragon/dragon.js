// Ashra: the rigged hero model (tools/blender/rig_dragon.py), animated entirely in code from the flight state, so
// every wing beat, fold, bank, neck turn and tail swing answers the controls. Model space: +Z forward (head),
// +Y up (out of the back), X along the wings. Bone rotations are given as model-space deltas from the bind pose.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const D2R = Math.PI / 180;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), qd = new THREE.Quaternion();
const _ma = new THREE.Vector3(), _mb = new THREE.Vector3(), _mc = new THREE.Vector3(), _md = new THREE.Vector3();
const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* The bind pose is a heraldic spread (body upright, head turned to the belly, tail kicked back, wrists reaching
   forward and down, wings cupped). FLIGHT turns it into a level glide.
   Body angles are degrees about the model's X axis: + tips a forward-pointing bone DOWN, - lifts it (the tail, pointing
   back, is the other way round). Wings are aimed: directions for the +X wing (mirrored for the other). */
export const FLIGHT = {
  spine: [0, 0, 0, 0],
  neck: [-4, -6, -6, -8], head: -38, jaw: -14,
  tail: [-20, -10, -6, -1, 0, 1, 1, 1, 1],
  leg: [0, -38, 32, 14], legOut: 10,   /* thighs back and low, shins folded under: clear of the tail, which runs level above them */
  upper: [0.95, 0.14, -0.2],        /* shoulder to elbow: out, a little up and back */
  fore: [0.78, 0.04, 0.62],         /* elbow to wrist: out and forward */
  fanN: [-0.11, 0.99, -0.045],      /* the hand's membrane plane: a few degrees of dihedral, leading edge slightly up */
  fanBack: [0.38, 0.04, -0.92],     /* the long finger: back and outward */
};

/* Her eyes, measured on the model from its texture (metres in the bind pose: centre; along the eye toward the muzzle; toward the brow).
   eyeAt: where a point lies in its eye's oval, 1 at the rim of the glow. */
const FILL = 4;   /* the inner sheet bellies four times as far as the skin between two fingers: about 60 cm at a full stroke */
const EYES = /* glsl */`
  vec3 eyeV(vec3 p) { return p.x > 0.0 ? vec3(0.015, -0.296, 0.955) : vec3(-0.074, -0.479, 0.875); }
  vec2 eyeAt(vec3 p) { vec3 d = p - (p.x > 0.0 ? vec3(0.635, -4.449, 6.705) : vec3(-0.686, -4.373, 6.687)); if (dot(d, d) > 0.7) return vec2(9.0);
    return vec2(dot(d, p.x > 0.0 ? vec3(-0.596, -0.77, -0.229) : vec3(0.372, -0.827, -0.421)) / 0.3, dot(d, eyeV(p)) / 0.165); }
`;

export class Dragon {
  constructor() {
    this.group = new THREE.Group(); this.group.name = 'ashra';
    this.bones = {}; this.rest = {}; this.t = 0; this.phase = 0; this.breath = 0;   /* (unset, the first pose gave the jaw a NaN rotation until the first update) */
    this.P = JSON.parse(JSON.stringify(FLIGHT));
    /* live state, eased */
    this.s = { flap: 0.5, fold: 0, bankVis: 0, pitchVis: 0, lookYaw: 0, lookPitch: 0, jaw: 0, yawRate: 0, pitchRate: 0, ember: 0.6, hurt: 0, brake: 0, speedK: 0, idle: 1, fire: 0 };
    this.fireT = 9; this.coil = 0; this.coilV = 0; this.heat = 0;   /* the strike: the neck as a spring (1 drawn back, below 0 thrown forward); heat: fire rising up the throat */
    this.tailV = []; this.uniforms = { uThroat: { value: new THREE.Vector2(-1, 0) }, uMaw: { value: 0 }, uCup: { value: 0 }, uFlutter: { value: 0.5 }, uSeam: { value: new THREE.Vector3(1.6, 0.75, 0.32) }, uEmber: { value: 1 }, uTime: { value: 0 }, uDamage: { value: 0 }, uSunDirV: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uScales: { value: 1 }, uRestK: { value: 1 }, uLid: { value: 0 } };
    this.air = { x: 0.2, v: 0 };   /* how full the wings' skin is (1: bellied up) */
    this.lid = { t: 0, next: 3, dur: null, again: false, since: 9 };   /* blinking: see blink() */
  }
  async load(url = '/assets/models/ashra.glb') {
    const [gltf, bits, wing] = await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url), fetch(url.replace('.glb', '_jaw.json')).then(r => (r.ok ? r.json() : null)).catch(() => null), fetch(url.replace('.glb', '_wing.bin')).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null)]);
    const root = gltf.scene; this.group.add(root); this.model = root;
    root.updateMatrixWorld(true);
    root.traverse(o => {
      if (o.isBone) this.bones[o.name] = o;
      if (o.isSkinnedMesh) { this.mesh = o; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
    });
    this.longTail();
    /* bind pose: local and model-space rotation of every bone */
    this._inv = root.matrixWorld.clone().invert();
    const inv = new THREE.Quaternion(); root.getWorldQuaternion(inv).invert();
    for (const [n, b] of Object.entries(this.bones)) {
      const w = new THREE.Quaternion(); b.getWorldQuaternion(w); w.premultiply(inv);
      this.rest[n] = { l: b.quaternion.clone(), w, wi: w.clone().invert(), p: b.position.clone() };
    }
    /* how much of each vertex is wing membrane (carried by the finger bones): the membranes ripple in the wind */
    { const g = this.mesh.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), bones = this.mesh.skeleton.bones, fin = bones.map(b => /^f\d/.test(b.name) ? 1 : 0), mem = new Float32Array(si.count);
      for (let i = 0; i < si.count; i++) { let m = 0; for (let k = 0; k < 4; k++) m += fin[si.getComponent(i, k)] * sw.getComponent(i, k); mem[i] = m; }
      /* skin that hangs from the arm itself is membrane too, though the arm's bones carry it (drawn as hide, its scales were stretched into a grey smear) */
      { const at = n => { const i = bones.findIndex(b => b.name === n); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(this.mesh.skeleton.boneInverses[i].clone().invert()); }, Q = g.getAttribute('position'), p = new THREE.Vector3(), e = new THREE.Vector3(), k = 1 / 11; for (const sn of ['R', 'L']) { const A = at(`arm${sn}0`), E = at(`arm${sn}1`), W = at(`f2${sn}0`), ia = bones.findIndex(b => b.name === `arm${sn}0`), ib = bones.findIndex(b => b.name === `arm${sn}1`); if (!A || !E || !W) continue; const ds = (a, b) => { e.copy(b).sub(a); const t = Math.max(0, Math.min(1, (p.x - a.x) * e.x + (p.y - a.y) * e.y + (p.z - a.z) * e.z) / e.lengthSq()); tw = t; return Math.hypot(p.x - a.x - e.x * t, p.y - a.y - e.y * t, p.z - a.z - e.z * t); }; let tw = 0;
          for (let i = 0; i < si.count; i++) { let w = 0; for (let q = 0; q < 4; q++) { const b = si.getComponent(i, q); if (b === ia || b === ib) w += sw.getComponent(i, q); } if (w < 0.35) continue; p.fromBufferAttribute(Q, i); const d1 = ds(A, E), d2 = ds(E, W), d = Math.min(d1, d2) / k, near = d2 < d1 ? Math.max(0, tw - 0.55) / 0.45 : 0, m = Math.min(1, Math.max(0, (d - 0.86 + near * 0.7) / 0.4)) * w;   /* (toward the wrist it is leather all round: the scales there were drawn out into white threads) */ if (m > mem[i]) mem[i] = m; } } }
      g.setAttribute('aMem', new THREE.BufferAttribute(mem, 1));
      /* and how far each membrane vertex is from the bones that carry it: 1 midway between two fingers, 0 on a finger.
         There the skin bellies with the air on each stroke (uCup). */
      const chain = bones.map(b => b.name.replace(/\d+$/, '')), cup = new Float32Array(si.count);
      for (let i = 0; i < si.count; i++) { const sum = {}; for (let k = 0; k < 4; k++) { const c = chain[si.getComponent(i, k)]; sum[c] = (sum[c] || 0) + sw.getComponent(i, k); } const v = Object.values(sum).sort((a, b) => b - a); cup[i] = Math.min(1, 4 * v[0] * (v[1] || 0)) * mem[i]; }
      g.setAttribute('aCup', new THREE.BufferAttribute(cup, 1)); }
    /* the skeleton's bind space is not in metres: measure it against the posed model (the scales are sized in metres) */
    { const sk = this.mesh.skeleton, ia = sk.bones.findIndex(b => b.name === 'spine0'), ib = sk.bones.findIndex(b => b.name === 'neck0');
      if (ia >= 0 && ib >= 0) { const pa = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(sk.boneInverses[ia]).invert()), pb = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(sk.boneInverses[ib]).invert());
        const wa = sk.bones[ia].getWorldPosition(new THREE.Vector3()), wb = sk.bones[ib].getWorldPosition(new THREE.Vector3()); this.uniforms.uRestK.value = wa.distanceTo(wb) / Math.max(1e-6, pa.distanceTo(pb)); } }
    this.fuseMembrane(); this.wingSheet(wing); this.throat();
    this.material(this.mesh.material);
    for (let i = 0; i < 9; i++) this.tailV.push({ y: 0, p: 0, vy: 0, vp: 0 });
    this.pose(0); this.splitJaw(bits); this.pose(0); this.findMouth(); this.lightMaw();
    this.layLeather();
    return this;
  }
  /* The tail ended level with her toes. It is drawn out to about one and a half times its length in the bind pose itself:
     each tail bone's stretch grows toward the tip, skin and joints alike, so thickness, weights and spines are kept. */
  longTail() {
    const mesh = this.mesh, sk = mesh.skeleton, B = sk.bones, g = mesh.geometry, old = g.getAttribute('position'), n = old.count, K = [1.05, 1.15, 1.35, 1.55, 1.7, 1.8, 1.8, 1.8, 1.75];
    const id = K.map((_, i) => B.findIndex(b => b.name === 'tail' + i)); if (id.some(i => i < 0)) return;
    const J = id.map(i => new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[i].clone().invert())), ax = J.map((a, i) => (i < 8 ? J[i + 1].clone().sub(a) : a.clone().sub(J[i - 1])).normalize());
    const J2 = [J[0].clone()]; for (let i = 0; i < 8; i++) J2.push(J2[i].clone().addScaledVector(J[i + 1].clone().sub(J[i]), K[i]));
    const SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), of = new Int8Array(B.length).fill(-1); id.forEach((b, i) => { of[b] = i; });
    const P = new Float32Array(n * 3), p = new THREE.Vector3(), q = new THREE.Vector3(), d = new THREE.Vector3(), M = mesh.bindMatrix, Mi = mesh.bindMatrixInverse;
    for (let v = 0; v < n; v++) { p.fromBufferAttribute(old, v); let wt = 0; for (let k = 0; k < 4; k++) if (of[SI.getComponent(v, k)] >= 0) wt += SW.getComponent(v, k);
      if (wt > 0) { p.applyMatrix4(M); q.copy(p).multiplyScalar(1 - Math.min(1, wt)); for (let k = 0; k < 4; k++) { const i = of[SI.getComponent(v, k)], w = SW.getComponent(v, k); if (i < 0 || !w) continue; d.copy(p).sub(J[i]); const al = d.dot(ax[i]); q.addScaledVector(J2[i], w).addScaledVector(d, w).addScaledVector(ax[i], w * al * (al > 0 ? K[i] - 1 : 0)); } p.copy(q).applyMatrix4(Mi); }
      P[v * 3] = p.x; P[v * 3 + 1] = p.y; P[v * 3 + 2] = p.z; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.boundingSphere = g.boundingBox = null; mesh.boundingSphere = mesh.boundingBox = null;
    id.forEach((b, i) => { sk.boneInverses[b].copy(sk.boneInverses[b].clone().invert().setPosition(J2[i])).invert(); if (i < 8) B[id[i + 1]].position.multiplyScalar(K[i]); });
    this.model.updateMatrixWorld(true); sk.update();
  }
  /* A wing membrane is two skins a hand's breadth apart. They had slightly different bone weights and each rippled along its
     own normals, so on a deep stroke one came through the other in grey shards. In small cells of the bind pose both skins
     now share one set of weights, one direction and one amount of ripple: they move as one. */
  fuseMembrane() {
    const g = this.mesh.geometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), mem = g.getAttribute('aMem').array, cup = g.getAttribute('aCup').array, n = P.count, nb = this.mesh.skeleton.bones.length;
    const cs = 0.42 / this.uniforms.uRestK.value, cells = new Map(), key = (i, j, k) => (i + 512) * 1048576 + (j + 512) * 1024 + (k + 512), R = [0.37, 0.61, 0.7];
    for (let v = 0; v < n; v++) { if (mem[v] < 0.45) continue; const kk = key(Math.floor(P.getX(v) / cs), Math.floor(P.getY(v) / cs), Math.floor(P.getZ(v) / cs)); let c = cells.get(kk); if (!c) cells.set(kk, c = { w: new Float32Array(nb), d: [0, 0, 0], n: 0, cup: 0, mem: 0 });
      const x = N.getX(v), y = N.getY(v), z = N.getZ(v), sg = x * R[0] + y * R[1] + z * R[2] >= 0 ? 1 : -1; c.d[0] += x * sg; c.d[1] += y * sg; c.d[2] += z * sg; c.n++; c.cup += cup[v]; c.mem += mem[v]; for (let k = 0; k < 4; k++) c.w[SI.getComponent(v, k)] += SW.getComponent(v, k); }
    const D = new Float32Array(n * 3), W2 = new Float32Array(n * 4), I2 = new Uint8Array(n * 4), acc = new Float32Array(nb);
    for (let v = 0; v < n; v++) { for (let k = 0; k < 4; k++) { W2[v * 4 + k] = SW.getComponent(v, k); I2[v * 4 + k] = SI.getComponent(v, k); } if (mem[v] < 0.45) continue;
      const fx = P.getX(v) / cs - 0.5, fy = P.getY(v) / cs - 0.5, fz = P.getZ(v) / cs - 0.5, i0 = Math.floor(fx), j0 = Math.floor(fy), k0 = Math.floor(fz); acc.fill(0); let tot = 0, dx = 0, dy = 0, dz = 0, cu = 0, me = 0;
      for (let a = 0; a < 8; a++) { const i = a & 1, j = (a >> 1) & 1, k = a >> 2, c = cells.get(key(i0 + i, j0 + j, k0 + k)); if (!c) continue; const t = (i ? fx - i0 : 1 - fx + i0) * (j ? fy - j0 : 1 - fy + j0) * (k ? fz - k0 : 1 - fz + k0) + 1e-4, u = t / c.n; tot += t; for (let b = 0; b < nb; b++) if (c.w[b]) acc[b] += c.w[b] * u; dx += c.d[0] * u; dy += c.d[1] * u; dz += c.d[2] * u; cu += c.cup * u; me += c.mem * u; }
      if (!tot) continue; const dl = Math.hypot(dx, dy, dz) || 1; D[v * 3] = dx / dl; D[v * 3 + 1] = dy / dl; D[v * 3 + 2] = dz / dl; const mk = Math.min(1, Math.max(0, (mem[v] - 0.45) / 0.4));
      for (let b = 0; b < nb; b++) acc[b] = acc[b] / tot * mk; for (let k = 0; k < 4; k++) acc[SI.getComponent(v, k)] += SW.getComponent(v, k) * (1 - mk);
      let sum = 0; for (let k = 0; k < 4; k++) { let bi = 0; for (let b = 1; b < nb; b++) if (acc[b] > acc[bi]) bi = b; I2[v * 4 + k] = bi; W2[v * 4 + k] = acc[bi]; sum += acc[bi]; acc[bi] = 0; } for (let k = 0; k < 4; k++) W2[v * 4 + k] /= sum || 1;
      cup[v] = cu / tot * mk; mem[v] += (me / tot - mem[v]) * mk; }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(I2, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W2, 4)); g.setAttribute('aDir', new THREE.BufferAttribute(D, 3));
  }
  /* The inner wing, as tools/wing_sheet.py worked it out: one sheet held by her flank, the arm and the last finger. Its root had been tied
     stiffly to the spine: it stood up beside the rider as a scaled block, and all the stretch fell in a narrow band at the elbow.
     Now both skins of the sheet share evenly spread bone weights (so they cannot cross), the back of the arm follows the arm, and
     aCup says how far the air can fill it: nothing at any edge that is held, most in the middle. */
  wingSheet(buf) {
    const g = this.mesh.geometry, P = g.getAttribute('position'), dv = buf && new DataView(buf); if (!dv || dv.getUint32(0, false) !== 0x574e4732 || dv.getUint32(4, true) !== P.count) { console.warn('ashra_wing.bin does not fit this model'); return; }
    const m = dv.getUint32(8, true), q = dv.getUint32(12, true), nt = dv.getUint32(16, true); let o = 20; const take = (T, n) => { const a = new T(buf.slice(o, o + n * T.BYTES_PER_ELEMENT)); o += n * T.BYTES_PER_ELEMENT; return a; };
    const lids = take(Uint32Array, nt * 3), id = take(Uint32Array, m), far = take(Uint32Array, q), pos = take(Float32Array, m * 3), nor = take(Int16Array, m * 3), dir = take(Int16Array, m * 3), wt = take(Uint16Array, m * 4), cup = take(Uint16Array, m), bi = take(Uint8Array, m * 4), mem = take(Uint8Array, m), sheet = take(Uint8Array, m), out = take(Uint8Array, q);
    const K = this.uniforms.uRestK.value, Mi = this.mesh.bindMatrixInverse, Ni = new THREE.Matrix3().setFromMatrix4(Mi), v = new THREE.Vector3(), N0 = g.getAttribute('normal'), n = P.count, P2 = new Float32Array(n * 3), N2 = new Float32Array(n * 3); for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).toArray(P2, i * 3); v.fromBufferAttribute(N0, i).toArray(N2, i * 3); }
    const SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), M = g.getAttribute('aMem').array, C = g.getAttribute('aCup').array, D = g.getAttribute('aDir').array;
    for (let k = 0; k < m; k++) { const i = id[k]; v.set(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]).divideScalar(K).applyMatrix4(Mi).toArray(P2, i * 3); v.set(nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]).applyMatrix3(Ni).normalize().toArray(N2, i * 3);
      for (let c = 0; c < 4; c++) { SI.setComponent(i, c, bi[k * 4 + c]); SW.setComponent(i, c, wt[k * 4 + c] / 65535); } if (!sheet[k]) continue; M[i] = mem[k] / 255; C[i] = cup[k] / 65535 * FILL; v.set(dir[k * 3], dir[k * 3 + 1], dir[k * 3 + 2]).applyMatrix3(Ni).normalize().toArray(D, i * 3); }
    g.setAttribute('position', new THREE.BufferAttribute(P2, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N2, 3)); g.setIndex([...g.index.array, ...lids]);   /* (lids: the model had one small hole in the left wing) */ g.deleteAttribute('tangent'); g.boundingSphere = g.boundingBox = null; this.mesh.boundingSphere = this.mesh.boundingBox = null; this.drawn = { far, out };
  }
  /* The leather's veins and wrinkles are laid out on the wing as it is spread (its plan, in metres), not on the folded bind pose: there the
     skin by the elbow is bunched small, and in flight its pattern was pulled out into grey streaks. z: how much a spot is drawn out. */
  layLeather() {
    const mesh = this.mesh, g = mesh.geometry, n = g.getAttribute('position').count, M = g.getAttribute('aMem').array, L = new Float32Array(n * 3), v = new THREE.Vector3(), s = this.s, K = this.stroke, f = s.flap, ph = this.phase;
    /* hide that is drawn out far is leather: scales pulled to several times their length were pale streaks. Below zero in z: the thick skin
       under the arm, which lets no light through */
    if (this.drawn) for (let k = 0; k < this.drawn.far.length; k++) { const i = this.drawn.far[k], o = this.drawn.out[k] / 255; L[i * 3 + 2] = o; M[i] = Math.max(M[i], sm(0.02, 0.22, o)); }
    { const SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), C = g.getAttribute('aCup').array, arm = mesh.skeleton.bones.map(b => (/^arm/.test(b.name) ? 1 : 0)); for (let i = 0; i < n; i++) { if (M[i] < 0.005 || C[i] > 0.02) continue; let w = 0; for (let c = 0; c < 4; c++) if (arm[SI.getComponent(i, c)]) w += SW.getComponent(i, c); const t = sm(0.55, 0.85, w); if (t > 0) L[i * 3 + 2] = lerp(L[i * 3 + 2], -0.4, t); } }
    /* leather passes into scales over a hand's breadth, without stray specks of one in the other */
    { const P = g.getAttribute('position'), Kr = this.uniforms.uRestK.value, cs = 0.2, N = g.getAttribute('normal'), key = (a, b, c, d) => ((a + 256) * 512 + b + 256) * 1024 + (c + 256) * 2 + d; const at = i => { v.fromBufferAttribute(P, i).applyMatrix4(mesh.bindMatrix).multiplyScalar(Kr / cs); return N.getY(i) > 0 ? 1 : 0; };
      const wing = new Uint8Array(n), SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), arm = mesh.skeleton.bones.map(b => (/^(arm|f\d)/.test(b.name) ? 1 : 0)); for (let i = 0; i < n; i++) { let w = 0; for (let c = 0; c < 4; c++) if (arm[SI.getComponent(i, c)]) w += SW.getComponent(i, c); wing[i] = w > 0.2 || M[i] > 0.02 ? 1 : 0; }
      for (let pass = 0; pass < 2; pass++) { const cells = new Map(); for (let i = 0; i < n; i++) if (wing[i]) { const d = at(i), k = key(Math.floor(v.x), Math.floor(v.y), Math.floor(v.z), d); let c = cells.get(k); if (!c) cells.set(k, c = [0, 0]); c[0] += M[i]; c[1]++; }
        for (let i = 0; i < n; i++) if (wing[i]) { const d = at(i), x = v.x - 0.5, y = v.y - 0.5, z = v.z - 0.5, a = Math.floor(x), b = Math.floor(y), c = Math.floor(z); let t = 0, q = 0; for (let e = 0; e < 8; e++) { const ex = e & 1, ey = (e >> 1) & 1, ez = e >> 2, cc = cells.get(key(a + ex, b + ey, c + ez, d)); if (!cc) continue; const w = (ex ? x - a : 1 - x + a) * (ey ? y - b : 1 - y + b) * (ez ? z - c : 1 - z + c) + 1e-5; t += cc[0] / cc[1] * w; q += w; } if (q) M[i] = t / q; } } }
    s.flap = 0; this.phase = 0; this.pose(); this.group.updateMatrixWorld(true); mesh.skeleton.update(); for (let i = 0; i < n; i++) if (M[i] > 0.005) { mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld); L[i * 3] = v.x; L[i * 3 + 1] = v.z; }
    s.flap = f; this.phase = ph; this.pose(); this.group.updateMatrixWorld(true); g.setAttribute('aLea', new THREE.BufferAttribute(L, 3));
  }
  /* where along the chest, neck and head a vertex lies (0 at the chest, 1 at the head, -1 elsewhere): the fire climbs along it. x: that, y: inside of the mouth, z: underside (see lightMaw) */
  throat() {
    const g = this.mesh.geometry, SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), at = { spine2: 0.05, spine3: 0.25, neck0: 0.42, neck1: 0.56, neck2: 0.7, neck3: 0.84, head: 1, jaw: 1 }, par = this.mesh.skeleton.bones.map(b => at[b.name] ?? -1), T = new Float32Array(SI.count * 3);
    for (let v = 0; v < SI.count; v++) { let a = 0, w = 0; for (let k = 0; k < 4; k++) { const p = par[SI.getComponent(v, k)], q = SW.getComponent(v, k); if (p >= 0) { a += p * q; w += q; } } T[v * 3] = w > 0.6 ? a / w : -1; }
    g.setAttribute('aThr', new THREE.BufferAttribute(T, 3));
  }
  /* The rigger gave the roof of her mouth to the jaw bone, so opening the mouth dragged it down like a curtain: the upper jaw
     seemed to grow, and the fire came out through it. Which skin is jaw and which is skull was worked out once, offline, by
     looking along every normal inside the mouth (tools/split_jaw.py -> ashra_jaw.json). Here each vertex is given wholly to its own
     bone, blending only round the hinge; the cheek skin is kept and stretches, and the few faces bridging the lips are cut. */
  splitJaw(bits) {
    const mesh = this.mesh, g = mesh.geometry, SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), B = mesh.skeleton.bones, ih = B.indexOf(this.bones.head), ij = B.indexOf(this.bones.jaw), ix = g.index, n = SI.count; if (ih < 0 || ij < 0 || !ix || !bits) return;
    const A = [], v = new THREE.Vector3(); this.group.updateMatrixWorld(true); mesh.skeleton.update(); const hinge = this.bones.jaw.getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < n; i++) { let h = 0, j = 0; for (let k = 0; k < 4; k++) { const b = SI.getComponent(i, k), w = SW.getComponent(i, k); if (b === ih) h += w; else if (b === ij) j += w; } if (h + j < 0.5) continue; mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).sub(hinge); A.push([i, v.x, v.y, v.z, h, j]); }
    if (A.length !== bits.n) { console.warn('ashra_jaw.json does not fit this model', A.length, bits.n); return; } const raw = atob(bits.jaw), isJaw = k => (raw.charCodeAt(k >> 3) >> (7 - (k & 7))) & 1;
    /* the mouth's line in profile: from the corner of the lips to the front of the muzzle's underside */
    const far = new THREE.Vector3(); let cd = 0; for (const a of A) if (a[5] / (a[4] + a[5]) < 0.1 && a[3] > 0 && a[2] < 0) { const d = Math.hypot(a[2], a[3]); if (d > cd) { cd = d; far.set(0, a[2], a[3]); } }
    const y0 = -0.35, dz = far.z * 0.9, dy = far.y * 0.84 - y0, L = Math.hypot(dy, dz), uy = dz / L, uz = -dy / L, cls = new Map();
    A.forEach(([i, , y, z, h, j], q) => { const a = (y - y0) * dy / L + z * dz / L, jaw = !!isJaw(q), k = Math.min(1, Math.max(0, (a - 0.35) / 0.6)); cls.set(i, [jaw, a]); if (k <= 0) return; const from = jaw ? ih : ij, to = jaw ? ij : ih; let w = 0, slot = -1, free = -1;
      for (let c = 0; c < 4; c++) { const b = SI.getComponent(i, c), x = SW.getComponent(i, c); if (b === from && x > 0) { w += x * k; SW.setComponent(i, c, x * (1 - k)); free = c; } else if (b === to) slot = c; } if (!w) return;
      if (slot < 0) { slot = k >= 1 ? free : [0, 1, 2, 3].reduce((m, c) => (SW.getComponent(i, c) < SW.getComponent(i, m) ? c : m), 0); SI.setComponent(i, slot, to); SW.setComponent(i, slot, 0); } SW.setComponent(i, slot, SW.getComponent(i, slot) + w); });
    /* Faces that still join skull and jaw: in front they are scraps between the lips (cut); behind they are the cheeks and the back
       of the mouth. Those are not left to stretch flat across the gape like a panel: each is rebuilt as a lining of eight steps
       from the upper edge to the lower, its middle drawn back toward the throat, carried partly by the skull and partly by the
       jaw. It folds away when the mouth shuts and opens into a deep, closed throat. `heat`: how far back in it a point lies. */
    const keep = [], web = this.web = new Map(), seam = []; let cut = 0; for (let t = 0; t < ix.count; t += 3) { const f = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)], q = f.map(x => cls.get(x)); if (q[0] && q[1] && q[2] && !(q[0][0] === q[1][0] && q[1][0] === q[2][0])) { const lo = Math.min(q[0][1], q[1][1], q[2][1]); if (lo > 1.85) { cut++; continue; } if (lo > 0.5) { seam.push(f); f.forEach((x, c) => web.set(x, Math.min(1, Math.max(0, (q[c][1] - 0.62) / 0.3)))); continue; } } keep.push(...f); }
    { const Mh = new THREE.Matrix4().multiplyMatrices(this.bones.head.matrixWorld, mesh.skeleton.boneInverses[ih]), Mj = new THREE.Matrix4().multiplyMatrices(this.bones.jaw.matrixWorld, mesh.skeleton.boneInverses[ij]), M = new THREE.Matrix4(), S = 8, pos = [], si = [], sw = [], heat = [], idx = [], done = new Map(), at = new Map(A.map(q => [q[0], q])), wj = x => { let w = 0; for (let c = 0; c < 4; c++) if (SI.getComponent(x, c) === ij) w += SW.getComponent(x, c); return w; };
      const bk = new THREE.Vector3(0, -dy / L, -dz / L), Q = g.getAttribute('position'), key = x => `${Math.round(Q.getX(x) * 2e4)},${Math.round(Q.getY(x) * 2e4)},${Math.round(Q.getZ(x) * 2e4)}`, lace = (u, l) => { const kk = key(u) + '|' + key(l); if (done.has(kk)) return done.get(kk); const a = at.get(u), b = at.get(l), wa = wj(u), wb = wj(l), al = (cls.get(u)[1] + cls.get(l)[1]) / 2, deep = Math.max(0, al - 0.5), first = pos.length / 3;
        for (let n = 0; n <= S; n++) { const t = n / S, w = wa + (wb - wa) * t, e = Math.sin(Math.PI * t) ** 0.6, x = (a[1] + (b[1] - a[1]) * t); v.set(x * (1 - 0.3 * e * Math.min(1, deep * 2)), a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t).addScaledVector(bk, deep * 0.85 * e).add(hinge);
          for (let m = 0; m < 16; m++) M.elements[m] = Mh.elements[m] * (1 - w) + Mj.elements[m] * w; v.applyMatrix4(M.invert()); pos.push(v.x, v.y, v.z); si.push(ih, ij, 0, 0); sw.push(1 - w, w, 0, 0); heat.push(0.25 + 0.75 * e); } done.set(kk, first); return first; };
      for (const f of seam) { const hd = f.filter(x => !cls.get(x)[0]), jw = f.filter(x => cls.get(x)[0]), [p, q] = hd.length === 2 ? [lace(hd[0], jw[0]), lace(hd[1], jw[0])] : [lace(hd[0], jw[0]), lace(hd[0], jw[1])]; for (let n = 0; n < S; n++) idx.push(p + n, q + n, p + n + 1, q + n, q + n + 1, p + n + 1); }
      const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); G.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); G.setAttribute('aHeat', new THREE.Float32BufferAttribute(heat, 1)); G.setIndex(idx); G.computeVertexNormals();
      const gm = this.gulletM = new THREE.MeshStandardMaterial({ color: 0x1c0605, roughness: 0.62, side: THREE.DoubleSide, envMapIntensity: 0.25 }), u = this.uniforms; gm.onBeforeCompile = sh => { sh.uniforms.uMaw = u.uMaw; sh.uniforms.uTime = u.uTime; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aHeat; varying float vHeat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = aHeat;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHeat; uniform float uMaw, uTime;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(vec3(1.0, 0.2, 0.02), vec3(1.0, 0.72, 0.34), smoothstep(0.35, 0.95, vHeat)) * vHeat * vHeat * uMaw * 7.0 * (0.92 + 0.08 * sin(uTime * 29.0 + vHeat * 9.0));'); };
      const lin = this.gullet = new THREE.SkinnedMesh(G, gm); lin.name = 'gullet'; lin.frustumCulled = false; mesh.parent.add(lin); lin.position.copy(mesh.position); lin.quaternion.copy(mesh.quaternion); lin.scale.copy(mesh.scale); lin.updateMatrixWorld(true); lin.bind(mesh.skeleton, mesh.bindMatrix); this.lining = seam.length; }
    g.setIndex(keep); SI.needsUpdate = SW.needsUpdate = true; this.split = { cut, lining: this.lining, L: +L.toFixed(2), head: A.length };
  }
  /* the walls of the mouth: skin of the head and jaw that faces the line from hinge to gape when the jaws are open. It is
     lit from within as the fire comes (uMaw), brightest deep in the throat, so the open mouth is a furnace and not a dark hole */
  lightMaw() {
    if (!this.chinL) return; const mesh = this.mesh, g = mesh.geometry, SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), N = g.getAttribute('normal'), T = g.getAttribute('aThr').array, B = mesh.skeleton.bones, ih = B.indexOf(this.bones.head), ij = B.indexOf(this.bones.jaw), j0 = this.s.jaw;
    this.s.jaw = 1; this.pose(); this.group.updateMatrixWorld(true); mesh.skeleton.update();
    const m = this.mouth(new THREE.Vector3()).clone(), hinge = this.bones.jaw.getWorldPosition(new THREE.Vector3()), ax = m.clone().sub(hinge), L = ax.length(), v = new THREE.Vector3(), nn = new THREE.Vector3(), r = new THREE.Vector3(), q = B.map((b, i) => new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().multiplyMatrices(b.matrixWorld, mesh.skeleton.boneInverses[i]))); ax.normalize(); let lit = 0;
    for (let i = 0; i < SI.count; i++) { let bi = -1, bw = 0; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; bi = SI.getComponent(i, k); } } if (T[i * 3] >= 0) { nn.fromBufferAttribute(N, i).applyMatrix3(q[bi]).normalize(); T[i * 3 + 2] = Math.min(1, Math.max(0, (-nn.y - 0.05) / 0.6)); }
      if (this.web?.has(i)) T[i * 3 + 1] = Math.max(T[i * 3 + 1], 0.4 * this.web.get(i));   /* fire shows through the thin skin at the corner of the mouth, strongest at its edge */
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld); r.copy(v).sub(hinge); const a = r.dot(ax) / L; if (a < 0.4 || a > 1.08) continue;   /* (not behind the hinge: the cheek spikes there lit up white, seen from the saddle) */ r.addScaledVector(ax, -a * L); const d = r.length() || 1e-3; nn.fromBufferAttribute(N, i).applyMatrix3(q[bi]).normalize(); const face = -nn.dot(r) / d;
      const k = Math.min(1, Math.max(0, (face - 0.2) / 0.4)) * Math.min(1, Math.max(0, (1.9 - d) / 0.5)); if (k > 0) { T[i * 3 + 1] = k * (1 - 0.72 * Math.min(1, Math.max(0, a))); lit++; } }
    this.mawLit = lit; this.s.jaw = j0; this.pose(); this.group.updateMatrixWorld(true);
  }
  /* Where her fire comes from: measured on the posed mesh, not guessed from the head bone (whose far end is up by the horns).
     The snout is the head's skin farthest along the skull from the neck joint, the chin the jaw's; the mouth lies between,
     just inside the lips. Kept in the head bone's own space, so it turns and nods with her. */
  findMouth() {
    const mesh = this.mesh, g = mesh.geometry, SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), bones = mesh.skeleton.bones, ih = bones.indexOf(this.bones.head), ij = bones.indexOf(this.bones.jaw);
    this.mouthL = new THREE.Vector3(0, 4.4, 0); this.mouthAim = new THREE.Vector3(0, 6.4, 0); if (ih < 0) return;
    this.group.updateMatrixWorld(true);
    const J = this.bones.head.getWorldPosition(new THREE.Vector3()), H = [], Jw = [], v = new THREE.Vector3();
    for (let i = 0; i < SI.count; i++) { let bi = -1, bw = 0; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; bi = SI.getComponent(i, k); } }
      if (bw < 0.5 || (bi !== ih && bi !== ij)) continue; mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld); (bi === ih ? H : Jw).push(v.clone()); }
    if (H.length < 20) return;
    const mean = new THREE.Vector3(); for (const p of H) mean.add(p); mean.multiplyScalar(1 / H.length);
    const far = (list, dir) => { let best = list[0], bd = -1e9; for (const p of list) { const d = (p.x - J.x) * dir.x + (p.y - J.y) * dir.y + (p.z - J.z) * dir.z; if (d > bd) { bd = d; best = p; } } return best; };
    /* the horns sweep back from the skull, so the direction from the joint to the middle of the head points down the muzzle; refine it once on the tip it finds */
    let dir = mean.clone().sub(J).normalize(), tip = far(H, dir); dir = tip.clone().sub(J).normalize(); tip = far(H, dir);
    const chin = Jw.length > 10 ? far(Jw, dir) : tip, m = tip.clone().add(chin).multiplyScalar(0.5).addScaledVector(dir, -0.35);
    this.mouthL.copy(this.bones.head.worldToLocal(m.clone())); this.mouthAim.copy(this.bones.head.worldToLocal(m.clone().addScaledVector(dir, 2)));
    /* nose tip and line of the muzzle in the head bone's space, chin in the jaw bone's: the opening is found between them each frame, as the jaw swings */
    this.tipL = this.bones.head.worldToLocal(tip.clone()); this.snoutL = this.bones.head.worldToLocal(tip.clone().addScaledVector(dir, 2)); this.chinL = this.bones.jaw && Jw.length > 10 ? this.bones.jaw.worldToLocal(chin.clone()) : null;
    /* how deep the mouth is: most of the jaw's length, from its hinge to the chin */
    this.mawDepth = this.bones.jaw ? Math.min(2.6, Math.max(0.8, chin.distanceTo(this.bones.jaw.getWorldPosition(new THREE.Vector3())) * 0.72)) : 1.4;
    this.mouthInfo = { head: H.length, jaw: Jw.length, len: +tip.distanceTo(J).toFixed(2), gape: +tip.distanceTo(chin).toFixed(2) };
  }
  /* The mouth now (world space). The fire's line is the line of the mouth itself: from the jaw's hinge out through the
     middle of the gape, halfway between the upper and the lower teeth, so the core of the jet continues the cut of her
     face however wide the jaws are. out = just inside the lips on that line; dirOut = the line; throatOut = deep on it. */
  mouth(out, dirOut, throatOut) {
    const h = this.bones.head, j = this.bones.jaw; if (!this.tipL) { h.localToWorld(out.copy(this.mouthL)); if (dirOut) h.localToWorld(dirOut.copy(this.mouthAim)).sub(out).normalize(); if (throatOut) throatOut.copy(out); return out; }
    h.localToWorld(_ma.copy(this.tipL)); if (this.chinL) j.localToWorld(_mb.copy(this.chinL)); else _mb.copy(_ma);
    _md.copy(_ma).add(_mb).multiplyScalar(0.5);                                   /* middle of the gape, at the front teeth */
    if (this.chinL) { j.getWorldPosition(_mc); _mc.subVectors(_md, _mc); } else h.localToWorld(_mc.copy(this.snoutL)).sub(_ma);
    const reach = _mc.length() || 1; _mc.multiplyScalar(1 / reach);              /* hinge -> gape: the mouth's own line */
    this.gape = _ma.distanceTo(_mb);
    out.copy(_md).addScaledVector(_mc, -0.2); if (dirOut) dirOut.copy(_mc);
    if (throatOut) throatOut.copy(_md).addScaledVector(_mc, -Math.min(this.mawDepth || 1.4, reach * 0.8));
    return out;
  }
  /* ember seams glow from within (the albedo's own orange drives it), membranes pass sunlight, damage chars the scales */
  material(m) {
    m.envMapIntensity = 0.5; m.roughness = 1; m.metalness = 0.2; m.color.setScalar(0.74); m.normalScale.set(1.7, 1.7);     const u = this.uniforms;
    /* fine skin grain: a tiling bump over the baked scales, so the hide holds up a metre from the eye */
    const dt = new THREE.TextureLoader().load('/assets/tex/aerial_rocks_02_nor.webp'); dt.wrapS = dt.wrapT = THREE.RepeatWrapping; dt.anisotropy = 8; u.tDetail = { value: dt };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute float aMem, aCup; attribute vec3 aDir; attribute vec3 aThr, aLea; varying vec3 vLea; ${EYES} uniform float uTime, uFlutter, uCup, uLid, uRestK; varying float vRip, vMem; varying vec3 vThr; varying vec3 vRest, vRestN;`)
        .replace('#include <skinning_vertex>', `
          /* a blink: the skin round the eye is drawn in toward the slit, and the shut lids stand a little proud of the socket */
          if (uLid > 0.001) { vec3 bp = (bindMatrix * vec4(position, 1.0)).xyz * uRestK, V = eyeV(bp); vec2 e = eyeAt(bp); float r = length(e);
            if (r < 2.4) { vec3 mv = -V * clamp(e.y, -1.2, 1.2) * 0.034 * smoothstep(2.4, 1.0, r) * smoothstep(0.35, 1.0, r) + normalize(mat3(bindMatrix) * normal) * 0.014 * smoothstep(1.15, 0.6, r);
              transformed += (bindMatrixInverse * vec4(mv * uLid / uRestK, 0.0)).xyz; } }
          vRest = (bindMatrix * vec4(position, 1.0)).xyz; vRestN = normalize(mat3(bindMatrix) * normal); vMem = aMem; vThr = aThr; vLea = aLea;
          #include <skinning_vertex>
          { float w = aMem * aMem, ph = position.x * 0.5 + position.z * 0.7;
            float r = sin(uTime * 8.0 + ph * 2.1) * 0.6 + sin(uTime * 13.0 + ph * 4.7 + position.x) * 0.4;
            vec3 md = (skinMatrix * vec4(aDir, 0.0)).xyz;   /* one direction for both skins of the membrane (fuseMembrane) */
            transformed += md / max(length(md), 1e-4) * (r * 0.085 * w * uFlutter + aCup * uCup * 0.16) * step(1e-3, length(aDir)); vRip = r * w * uFlutter; }`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
          ${EYES} uniform float uEmber, uTime, uDamage, uScales, uRestK, uMaw, uLid; uniform vec2 uThroat; varying vec3 vThr, vLea; uniform vec3 uSunDirV, uSunCol, uSeam; uniform sampler2D tDetail; varying float vRip, vMem; varying vec3 vRest, vRestN;
          float sHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
          /* Overlapping scales in rows: p.x across, p.y along the body (tips toward -y, the tail). Each scale is a rounded
             shield tilted up toward its tip; a point takes the highest of the scales that could cover it.
             Returns height 0..1, how far inside the scale's rim (0 at the rim), and the scale's own number. */
          vec3 scales(vec2 p) {
            float best = 0.0, rim = 0.0, id = 0.0;
            for (int r = -1; r <= 1; r++) { float row = floor(p.y) + float(r), off = mod(row, 2.0) * 0.5;
              for (int c = -1; c <= 1; c++) { float col = floor(p.x + off) + float(c); vec2 cen = vec2(col + 0.5 - off, row + 0.5), q = p - cen;
                float j = sHash(cen); q.x += (j - 0.5) * 0.12; float d = length(q * vec2(1.62, 1.02 + j * 0.16)), inside = 1.0 - d;
                if (inside <= 0.0) continue;
                float h = (0.3 + 0.7 * smoothstep(0.0, 0.3, inside)) * (0.56 - q.y * 0.42) + row * 1e-4;
                if (h > best) { best = h; rim = inside; id = j; } } }
            return vec3(clamp(best, 0.0, 1.0), rim, id);
          }
          vec3 bumpN(vec3 N, vec3 vp, float h) { vec3 dpx = dFdx(vp), dpy = dFdy(vp); float hx = dFdx(h), hy = dFdy(h); vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1);
            return normalize(abs(det) * N - sign(det) * (hx * r1 + hy * r2)); }
          float vn2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), f.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), f.x), f.y); }
          float scH = 0.0, scK = 0.0, scRim = 1.0, memK = 0.0, memVein = 0.0, lidK = 0.0, lidIn = 0.0;`)
        .replace('#include <map_fragment>', /* glsl */`if (!gl_FrontFacing && vMem > 0.3) discard;   /* the wing's skin is two sheets back to back: the inside of one must never show through the other where they touch */
#include <map_fragment>
          /* her eyelids: hide drawn over the glowing eye from above and below, meeting under its middle. Being dark it puts the glow out by itself */
          float lidFold = 0.0;
          if (uLid > 0.001) { vec2 e = eyeAt(vRest * uRestK); float r = length(e), w = max(fwidth(e.y), 0.012);
            if (r < 1.5) { float arch = sqrt(max(0.04, 1.0 - 0.88 * e.x * e.x)), k = smoothstep(0.0, 1.0, uLid), yU = mix(1.04, -0.34, k) * arch, yL = mix(-1.04, -0.25, smoothstep(0.1, 1.0, uLid)) * arch;
              float up = smoothstep(-w, w, e.y - yU), lo = smoothstep(-w, w, yL - e.y), in1 = 1.0 - smoothstep(1.02, 1.2, r);
              lidK = max(up, lo) * in1 * smoothstep(0.0, 0.05, uLid); lidIn = lidK * (1.0 - smoothstep(0.72, 1.12, r)); float from = up > lo ? e.y - yU : yL - e.y;
              diffuseColor.rgb *= 1.0 - in1 * (1.0 - lidK) * 0.75 * exp(-max(0.0, min(yU - e.y, e.y - yL)) * 9.0) * smoothstep(0.0, 0.2, uLid);   /* the lid's shadow on the eye */
              float wob = vn2(e * vec2(5.0, 3.0) + 7.0) * 0.16, fold = abs(fract((from + wob) * 2.9) - 0.5) * 2.0;
              lidFold = (smoothstep(0.05, 0.5, fold) * 0.6 + exp(-from * from * 90.0) * 1.1 + vn2(e * vec2(26.0, 15.0)) * 0.22);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.036, 0.029, 0.029) * (0.55 + 0.75 * smoothstep(0.0, 0.5, fold)), lidK); } }
          {   /* scales on the hide: not on the wing membranes, the horns and claws, or the glowing seams */
            vec3 a0 = diffuseColor.rgb; float mx0 = max(a0.r, max(a0.g, a0.b));
            float skin = (1.0 - smoothstep(0.12, 0.4, vMem)) * (1.0 - smoothstep(0.13, 0.24, mx0)) * uScales;
            /* the wing membranes: dark oxblood leather, a net of veins, fine wrinkles along the span */
            memK = smoothstep(0.1, 0.45, vMem) * uScales;   /* (it starts where the scales leave off: between the two a band of bare pale hide showed) */
            if (memK > 0.01) { vec2 mp = vLea.xy * vec2(1.0, 0.38); mp += (vec2(vn2(vLea.xy * 0.5), vn2(vLea.xy * 0.5 + 17.0)) - 0.5) * 0.5;   /* veins run with the fingers, from the arm to the free edge */ float v1 = abs(vn2(mp * 0.8 + 3.0) - 0.5) * 2.0, v2 = abs(vn2(mp * 2.3 + 11.0) - 0.5) * 2.0, wr = vn2(vLea.xy * vec2(2.6, 0.9)) * 0.6 + vn2(vLea.xy * vec2(7.0, 4.0)) * 0.4;
              memVein = max(1.0 - smoothstep(0.0, 0.13, v1), (1.0 - smoothstep(0.0, 0.17, v2)) * 0.45); memVein *= memVein;
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.06, 0.025, 0.021), vec3(0.029, 0.013, 0.012), memVein) * (0.78 + 0.44 * wr), memK * 0.95);
              scH += (memVein * 0.006 + wr * 0.003) * memK; scK = max(scK, memK * 0.8); scRim = mix(scRim, 0.06 + wr * 0.1, memK); }
            if (skin > 0.01) {
              vec3 an = abs(normalize(vRestN)); float top = smoothstep(0.35, 0.75, an.y / (an.x + an.y + 1e-4));
              /* big plates along the back and belly, smaller scales down the flanks, neck and limbs */
              vec3 rp = vRest * uRestK;   /* bind space to metres */
              vec2 pT = vec2(rp.x, rp.z) / 0.19, pS = vec2(rp.y, rp.z) / 0.125;
              vec2 fw = max(fwidth(pT), fwidth(pS)); float seen = 1.0 - smoothstep(0.28, 0.8, max(fw.x, fw.y));
              if (seen > 0.0) {
                vec3 sT = top > 0.001 ? scales(pT) : vec3(0.0), sS = top < 0.999 ? scales(pS) : vec3(0.0), sc = mix(sS, sT, top);
                scK = skin * seen; scRim = sc.y; scH = sc.x * mix(0.125, 0.19, top) * 0.3;
                float edge = smoothstep(0.0, 0.26, sc.y), var = 0.8 + 0.4 * sc.z;
                diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * mix(0.42, 1.45, edge) * var * mix(vec3(1.08, 1.0, 0.9), vec3(0.92, 0.98, 1.12), sc.z), scK);
              }
            }
            if (lidIn > 0.0) { scH = mix(scH, lidFold * 0.02, lidIn); scK = max(scK, lidIn); scRim = mix(scRim, 0.2, lidIn); }   /* folds in the middle of the lid, running out into the scales round the socket */
          }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor, 0.5, 0.95); roughnessFactor = mix(roughnessFactor, mix(0.9, 0.36, smoothstep(0.05, 0.4, scRim)), scK * 0.85); float leath = smoothstep(0.01, 0.18, vMem); roughnessFactor = mix(roughnessFactor, 0.86, leath);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - leath;')   /* the skin between arm and sail is leather: polished like the scales it flashed white where it is stretched */
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { float cd = length(vViewPosition); float nk = 1.0 - smoothstep(6.0, 40.0, cd);
            vec3 d1 = texture2D(tDetail, vNormalMapUv * 46.0).xyz * 2.0 - 1.0, d2 = texture2D(tDetail, vNormalMapUv * 190.0).xyz * 2.0 - 1.0;
            vec3 dn = normalize(vec3(d1.xy * 0.4 * nk + d2.xy * 0.18 * (1.0 - smoothstep(1.0, 9.0, cd)), 1.0));
            { float dr = clamp(vLea.z, 0.0, 1.0); mapN.xy *= 1.0 - 0.9 * dr; dn.xy *= 1.0 - dr; }   /* (baked bumps fade where the skin is drawn out: they would be streaks) */
            normal = normalize(tbn * normalize(vec3(mapN.xy + dn.xy, mapN.z)));
            if (scK > 0.0) normal = normalize(mix(normal, bumpN(normal, -vViewPosition, scH), scK)); }`)
        .replace('#include <emissivemap_fragment>', /* glsl */`#include <emissivemap_fragment>
          {
            vec3 a = diffuseColor.rgb; float mx = max(a.r, max(a.g, a.b)), mn = min(a.r, min(a.g, a.b));
            float warm = smoothstep(0.1, 0.42, a.r - max(a.g * 0.85, a.b)) * smoothstep(0.16, 0.5, mx) * smoothstep(0.25, 0.6, (mx - mn) / max(mx, 1e-3));
            float pulse = 0.85 + 0.15 * sin(uTime * 2.3 + vViewPosition.y * 0.6);
            totalEmissiveRadiance += (uSeam.g > 0.76 || uSeam.b > 0.33 ? vec3(dot(a, vec3(0.5, 0.4, 0.1))) * 1.6 : a) * uSeam * warm * uEmber * pulse * 5.5;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35, warm * 0.6) * (1.0 + vRip * 0.22);
            /* fire climbing from the chest to the jaws, seen through the gaps between the scales; then the lit mouth */
            if (uThroat.y > 0.001 && vThr.x >= 0.0) { float at = vThr.x - uThroat.x, band = exp(-at * at * (at > 0.0 ? 60.0 : 9.0));
              float gap = mix(0.03, 1.0, (1.0 - smoothstep(0.02, 0.2, scRim)) * scK) * vThr.z * (1.0 - smoothstep(0.86, 0.98, vThr.x));   /* only along the underside of the throat, only between the scales, and not on the face */
              totalEmissiveRadiance += mix(vec3(1.0, 0.14, 0.01), vec3(1.0, 0.45, 0.09), band * band) * band * gap * uThroat.y * (0.85 + 0.15 * sin(uTime * 23.0 + vThr.x * 30.0)) * 2.2; }
            { float pk = max(totalEmissiveRadiance.r, totalEmissiveRadiance.g); totalEmissiveRadiance *= 1.0 / (1.0 + pk * 0.55); totalEmissiveRadiance.g *= mix(1.0, 0.72, smoothstep(0.5, 1.6, pk)); }   /* embers stay orange however bright the day: past a point they burned out to white */
            if (uMaw > 0.001) { float m = vThr.y * vThr.y; totalEmissiveRadiance += mix(vec3(1.0, 0.26, 0.03), vec3(1.0, 0.78, 0.4), smoothstep(0.15, 0.8, vThr.y)) * m * uMaw * 9.0 * (0.9 + 0.1 * sin(uTime * 31.0)); }
            /* a cold sheen on the scale edges: the black reads as polished stone, not as matte clay */
            float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0); totalEmissiveRadiance += vec3(0.05, 0.065, 0.09) * rim * (1.0 - warm) * (1.0 - 0.75 * leath);
          }`)
        .replace('#include <lights_fragment_end>', /* glsl */`#include <lights_fragment_end>
          {   /* thin membrane: sunlight from behind comes through warm */
            float thin = max(smoothstep(0.02, 0.09, max(diffuseColor.r - diffuseColor.b, 0.0)) * (1.0 - smoothstep(0.25, 0.5, max(diffuseColor.r, diffuseColor.g))), memK * (1.0 - memVein * 0.75) * 0.5) * (1.0 - clamp(-vLea.z * 1.6, 0.0, 1.0));
            float back = pow(max(dot(normalize(vViewPosition), -uSunDirV) * 0.5 + 0.5, 0.0), 2.0) * max(dot(-geometryNormal, uSunDirV), 0.0);
            reflectedLight.directDiffuse += diffuseColor.rgb * uSunCol * vec3(1.6, 0.5, 0.3) * back * thin * 1.2;
          }`);
    };
    m.needsUpdate = true;
  }
  /* rotate a bone by a model-space delta from its bind pose */
  set(name, q) { const b = this.bones[name], r = this.rest[name]; if (!b) return; b.quaternion.copy(r.l).multiply(q2.copy(r.wi).multiply(q).multiply(r.w)); }
  rx(deg, out = qd) { return out.setFromAxisAngle(X, deg * D2R); }
  /* model-space position of a bone's head in the bind pose */
  head(name) { return this.bones[name].getWorldPosition(new THREE.Vector3()).applyMatrix4(this._inv); }
  /* wing bases: the rotations that carry each bind-pose wing part onto the glide directions in P */
  wingBases() {
    const P = this.P, W = this.wing = {};
    for (const [sn, sg] of [['R', 1], ['L', -1]]) {
      const m = v => new THREE.Vector3(v[0] * sg, v[1], v[2]).normalize();
      const S = this.head(`arm${sn}0`), E = this.head(`arm${sn}1`), Wr = this.head(`f2${sn}0`), A = this.head(`f1b${sn}2`), Bk = this.head(`f2${sn}3`);
      const B0 = new THREE.Quaternion().setFromUnitVectors(E.clone().sub(S).normalize(), m(P.upper));
      const B1 = new THREE.Quaternion().setFromUnitVectors(Wr.clone().sub(E).normalize(), m(P.fore));
      /* the fan: bind frame (long finger, normal) onto the target frame */
      const f0 = Bk.clone().sub(Wr).normalize(), n0 = A.clone().sub(Wr).cross(Bk.clone().sub(Wr)).multiplyScalar(sg).normalize();
      const frame = (f, n) => { const e3 = n.clone().addScaledVector(f, -n.dot(f)).normalize(), e2 = e3.clone().cross(f); return new THREE.Matrix4().makeBasis(f, e2, e3); };
      const M0 = frame(f0, n0), M1 = frame(m(P.fanBack), m(P.fanN));
      const Bh = new THREE.Quaternion().setFromRotationMatrix(M1.multiply(M0.transpose()));
      W[sn] = { B0, B1, Bh, n: m(P.fanN), sg };
    }
  }
  update(dt, st = {}) {
    const s = this.s, k = 1 - Math.exp(-dt * 6);
    for (const key of Object.keys(st)) if (key in s && key !== 'yawRate' && key !== 'pitchRate') s[key] += (st[key] - s[key]) * (key === 'jaw' ? 1 - Math.exp(-dt * 12) : k);
    s.yawRate += ((st.yawRate || 0) - s.yawRate) * k; s.pitchRate += ((st.pitchRate || 0) - s.pitchRate) * k;
    /* beat rate: slow and deep when cruising, faster and harder when climbing or braking, almost still in a glide */
    if (st.fire && !this.wasFire) this.fireT = 0; this.wasFire = !!st.fire; this.fireT += dt;
    /* the strike. Winding up (st.wind 0..1) the neck is drawn back like a spring; let go, it is thrown forward past its line
       and settles there, pressed against the blast. A stiff spring, stepped finely so it behaves the same at any frame rate. */
    { const wind = st.wind || 0, to = st.fire ? -0.2 : wind > 0 ? 1 : 0, w = st.fire ? 27 : wind > 0 ? 4.6 / Math.max(0.2, st.windFor || 0.35) : 5, z = st.fire ? 0.55 : 0.95;
      for (let left = dt; left > 1e-5; left -= 1 / 240) { const h = Math.min(left, 1 / 240); this.coilV += ((to - this.coil) * w * w - 2 * z * w * this.coilV) * h; this.coil += this.coilV * h; }
      /* heat climbs the throat while she draws back and floods the mouth as she lets go */
      this.heat = st.fire ? 1 : wind > 0 ? wind : Math.max(0, this.heat - dt * 1.6);
      this.uniforms.uThroat.value.set(st.fire ? 0.95 : wind > 0 ? 0.05 + wind * 0.95 : 0.95, st.fire ? 1 : wind > 0 ? Math.min(1, wind * 2) : this.heat * this.heat);
      const mw = st.fire ? 1 : wind > 0 ? Math.max(0, wind - 0.45) * 1.1 : this.heat * this.heat * 0.5; this.uniforms.uMaw.value += (mw - this.uniforms.uMaw.value) * (1 - Math.exp(-dt * 22)); }
    const rate = lerp(0.6, 1.4, s.flap) * (1 - s.fold * 0.7);
    this.phase += dt * rate * Math.PI * 2; this.t += dt;
    /* she breathes: the seams swell and fade with it; the membranes ripple harder the faster she flies */
    const breath = Math.sin(this.t * 1.25); this.breath = breath;
    this.uniforms.uTime.value = this.t; this.uniforms.uEmber.value = s.ember * (1 + breath * 0.22); this.uniforms.uFlutter.value = 0.35 + s.speedK * 1.3 + s.flap * 0.25;
    /* The air. The skin is pushed the way the wing is not going: it bellies up as the wing drives down and hangs slack, a little below its
       line, as it lifts (it used to be the other way round). A soft spring, so it lags and settles as cloth does; flying fast keeps it filled. */
    { const a = this.air, to = clamp((0.2 + s.speedK * 0.22 - Math.cos(this.phase) * s.flap * 1.05) * (1 - s.fold * 0.85), -0.55, 1.2); for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 1 / 120) { const h = Math.min(left, 1 / 120); a.v += ((to - a.x) * 95 - a.v * 11) * h; a.x += a.v * h; } this.uniforms.uCup.value = a.x; }
    /* Tail: stiff where it leaves the hips and passes the legs, a whip at the end. A wave runs down it, each bone a little
       later than the one before; in a turn it curves after her along the path she has flown; each wing stroke sends a pulse. */
    const live = lerp(0.6, 1, s.flap);
    for (let i = 0; i < this.tailV.length; i++) {
      const v = this.tailV[i], f = 6 - i * 0.36, g = i / 8, A = 1.1 + 8.2 * g * g ** 0.3,
        tgY = clamp(s.yawRate * (3 + i * 2.1), -17, 17) + Math.sin(this.t * 1.35 - i * 0.62) * A + Math.sin(this.t * 0.47 + 1 - i * 0.3) * (0.4 + g * 4),
        tgP = clamp(-s.pitchRate * (2 + i * 2.2), -14, 14) + Math.sin(this.phase - 1.1 - i * 0.52) * live * (0.9 + g * 5) + Math.sin(this.t * 0.83 - i * 0.55 + 2) * (0.4 + g * 3.4);
      v.vy += ((tgY - v.y) * f * f - v.vy * f * 1.3) * dt; v.y += v.vy * dt; v.vp += ((tgP - v.p) * f * f - v.vp * f * 1.3) * dt; v.p += v.vp * dt;
    }
    this.blink(dt, st); this.pose(dt);
  }
  /* She blinks now and then: every 4 to 11 seconds, slower than a person because she is big, sometimes twice in a row, and when at
     ease sometimes a long drowsy one. Never while she takes aim and breathes fire: her eyes stay on the target, and she
     often blinks soon after it. Lids shut fast and open slowly. `dur`: seconds to shut, stay shut, open. */
  blink(dt, st) {
    const L = this.lid, u = this.uniforms.uLid; L.since += dt;
    if (L.dur) { L.t += dt; const [a, b, c] = L.dur; u.value = L.t < a ? sm(0, a, L.t) : L.t < a + b ? 1 : 1 - sm(0, c, L.t - a - b);
      if (L.t >= a + b + c) { L.dur = null; u.value = 0; L.since = 0; L.next = L.again ? 0.12 : 4 + Math.random() * 7; L.again = false; } return; }
    if (st.fire || st.wind > 0) { L.hot = true; return; }
    if (L.hot) { L.hot = false; if (L.since > 3) L.next = Math.min(L.next, 0.5 + Math.random() * 0.7); }
    if ((L.next -= dt) > 0) return;
    const lazy = this.s.idle > 0.8 && L.since > 1 && Math.random() < 0.18; L.t = 0; L.dur = lazy ? [0.3, 0.28, 0.55] : [0.11, 0.06, 0.24]; L.again = !lazy && L.since > 1 && Math.random() < 0.14;
  }
  pose() {
    const P = this.P, s = this.s, ph = this.phase, fl = s.flap * (1 - s.fold), fold = s.fold;
    if (!this.wing || this.rebase) { this.wingBases(); this.rebase = false; }
    const beat = Math.sin(ph), beat2 = Math.sin(ph - 0.55), beat3 = Math.sin(ph - 1.05), up = Math.max(0, -Math.cos(ph));
    /* A great wing moves as one long curve: the shoulder does the work and the joints beyond it only trail a little. (Elbow, wrist and
       fingers each used to add half of the shoulder's swing again: 57 degrees of hook at the tip in a cruise, past 110 at full
       effort, so from behind the wings looked bent.) `k`: stroke at rest and at full effort, share at elbow, wrist, fingers, fold on the upstroke,
       and how far the wrist is straightened (in the model's own pose the hands hang) */
    const K = this.stroke || (this.stroke = { lo: 12, hi: 36, el: 0.2, wr: 0.22, fi: 0.11, up: 0.4, lift: 30 }), A = lerp(K.lo, K.hi, fl);
    /* The body answers every stroke. `m` is how much: even in a lazy cruise (fl 0.3) over half of the full movement, where it
       used to fade to a degree or two and leave the wings flapping on a statue. One wave runs forward from the hips through
       the chest and up the neck, each part a little later than the one behind it; the head floats, steadier than the neck. */
    const m = lerp(0.5, 1, fl) * (1 - fold * 0.7), yr = clamp(s.yawRate, -1.2, 1.2), pr = clamp(s.pitchRate, -1, 1), c = this.coil * (this.coil > 0 ? this.coilK ?? 1 : 1), cb = Math.max(0, c);
    const bob = -Math.cos(ph - 0.4) * 1.2 * fl; this.bob = bob; this.model.position.y = bob; this.model.rotation.x = Math.sin(ph - 0.9) * 0.055 * fl;
    const wv = k => Math.sin(ph - 0.35 - k * 0.5);
    /* (the rider sits on spine1: the hips stay quiet, the chest does the work) chest: heave, arch back and fill as she draws breath for the fire */
    const SP = [-0.9 * wv(0), -1.3 * wv(0.4), 4.2 * wv(1), 4.8 * wv(1.5)], SC = [0, 0, -4.5, -6.5];
    for (let i = 0; i < 4; i++) this.set('spine' + i, qd.setFromAxisAngle(Y, (i > 1 ? yr * 5.5 : 0) * D2R).multiply(q1.setFromAxisAngle(X, (P.spine[i] + SP[i] * m - (i > 1 ? pr * 4 : 0) + SC[i] * c) * D2R)));
    /* neck and head: lead into the turn, carry the look, coil and strike */
    const idle = s.idle, wander = Math.sin(this.t * 0.37) * Math.sin(this.t * 0.17 + 1.7), nod = Math.sin(this.t * 0.53 + 0.6) * Math.sin(this.t * 0.23);
    const ft = this.fireT, blast = s.fire * Math.exp(-ft * 0.9) * 0.7 + s.fire * 0.3, shake = blast * Math.sin(this.t * 43) * Math.sin(this.t * 27.3);
    const ly = (s.lookYaw + wander * 30 * idle + shake * 2.6) / 5 + yr * 3.2, lp = (s.lookPitch + nod * 9 * idle) / 5 + shake * 0.5 - pr * 2.2;
    /* drawn back it is an S: the root of the neck lifts and folds back, the upper neck and head bend down over it, so her eyes
       never leave the target; thrown forward (c < 0) the S snaps out straight */
    const NC = [-27, -21, 7, 20], HC = 33;
    for (let i = 0; i < 4; i++) this.set('neck' + i, qd.setFromAxisAngle(Y, (ly + Math.sin(this.t * 0.71 - i * 0.8) * 1.6) * D2R).multiply(q1.setFromAxisAngle(X, (P.neck[i] + lp * 0.8 - wv(2 + i * 0.75) * (3.4 + i * 0.5) * m + Math.sin(this.t * 0.6 - i * 0.7) * 1.2 + NC[i] * c) * D2R)));
    this.set('head', qd.setFromAxisAngle(Y, ly * 1.4 * D2R).multiply(q1.setFromAxisAngle(Z, -yr * 7 * D2R)).multiply(q3.setFromAxisAngle(X, (P.head + lp * 1.8 - wv(5.2) * 4.5 * m + HC * c) * D2R)));
    this.set('jaw', this.rx(P.jaw + s.jaw * 38 + (0.5 + 0.5 * this.breath) * 2.5 + Math.max(0, Math.sin(this.t * 0.23 + 2.0) - 0.93) * 120 * idle));
    for (let i = 0; i < 9; i++) { const v = this.tailV[i] || { y: 0, p: 0 }; this.set('tail' + i, qd.setFromAxisAngle(Y, v.y * D2R).multiply(q1.setFromAxisAngle(X, (P.tail[i] + v.p) * D2R))); }
    const dA = this._dA || (this._dA = new THREE.Quaternion()), dB = this._dB || (this._dB = new THREE.Quaternion()), dC = this._dC || (this._dC = new THREE.Quaternion()), abs = this._abs || (this._abs = new THREE.Quaternion()), par = this._par || (this._par = new THREE.Quaternion()), tq = this._tq || (this._tq = new THREE.Quaternion());
    const R = (out, sg, stroke, sweep, twist) => out.setFromAxisAngle(Z, sg * stroke * D2R).multiply(q1.setFromAxisAngle(Y, sg * sweep * D2R)).multiply(q3.setFromAxisAngle(X, twist * D2R));
    for (const [sn, sg] of [['R', 1], ['L', -1]]) {
      /* legs: carried under her, knees bent; they swing with the stroke, trail in a dive, reach forward when she brakes,
         gather under the belly as she coils to strike and kick back as it goes */
      { const t = this.t, o = sg * 1.3, slow = Math.sin(t * 0.43 + o), slow2 = Math.sin(t * 0.67 + o * 1.7 + 0.8), slow3 = Math.sin(t * 0.29 + o * 0.6 + 2.1), turn = clamp(-yr * 8 * sg, -4, 9);
        const a = [wv(-0.6) * 6 * m + fold * 14 - s.brake * 24 + slow * 3.5 - c * 9 - pr * 5, wv(-1.3) * 8 * m - fold * 10 + s.brake * 12 + slow2 * 5 + c * 7, wv(-2) * 7 * m + slow3 * 5 + slow2 * 3 + cb * 8, Math.sin(t * 0.9 + o * 2) * 8 + slow * 5 + fold * 10 - cb * 14];
        for (let i = 0; i < 4; i++) this.set(`leg${sn}${i}`, i === 0 ? qd.setFromAxisAngle(Z, (P.legOut + turn + slow2 * 2) * sg * D2R).multiply(q1.setFromAxisAngle(X, (P.leg[0] + a[0]) * D2R)) : this.rx(P.leg[i] + a[i])); }
      /* wing: the shoulder strokes about the body axis; forearm and hand follow later (a wave running out to the tip);
         on the upstroke the wing folds a little at elbow and wrist and its leading edge lifts; in a dive it sweeps
         back and the fan closes. Each part = (motion so far down the arm) x (its glide base). */
      const w = this.wing[sn], dih = 1 + fold * 8;
      const twist = Math.cos(ph) * 10 * fl, tuck = clamp(s.yawRate * sg, 0, 1) * 16, reach = clamp(-s.yawRate * sg, 0, 1);   /* in a turn the inside wing draws in, the outside wing reaches and strokes deeper */
      R(dA, sg, dih + beat * A * (1 + reach * 0.18), up * 10 * fl + fold * 42 + tuck, twist * 0.5);                                   /* shoulder */
      abs.copy(dA).multiply(w.B0); this.set(`arm${sn}0`, abs); this.bones[`arm${sn}0`].scale.setScalar(this.span ?? 1.25); par.copy(abs);
      dB.copy(dA).multiply(R(tq, sg, beat2 * A * K.el, -up * 23 * K.up * fl - fold * 62 - tuck * 1.3, twist * 0.5));            /* elbow: closes forward-in as the arm sweeps back */
      abs.copy(dB).multiply(w.B1); this.set(`arm${sn}1`, tq.copy(par).invert().multiply(abs)); par.copy(abs);
      dC.copy(dB).multiply(R(tq, sg, beat3 * A * K.wr + K.lift * (1 - fold * 0.6), up * 13 * K.up * fl + fold * 25 + tuck * 0.6, twist * 0.6));              /* wrist */
      const parHand = this._ph || (this._ph = new THREE.Quaternion()); parHand.copy(par);
      for (const [f, close] of [['f1', -0.5], ['f1b', -0.2], ['f2', 0.25], ['f3', 0.8]]) {
        /* closing the fan: fingers swing together about the membrane's normal */
        const cl = (up * 14 * K.up * fl + fold * 46 + tuck * 0.8) * close;
        abs.copy(dC).multiply(tq.setFromAxisAngle(w.n, sg * cl * D2R)).multiply(w.Bh);
        this.set(`${f}${sn}0`, q3.copy(parHand).invert().multiply(abs));
        for (let j = 1; j < 4; j++) if (this.bones[`${f}${sn}${j}`]) this.set(`${f}${sn}${j}`, tq.setFromAxisAngle(Z, sg * Math.sin(ph - 1.75 - j * 0.5) * A * K.fi * D2R));
      }
    }
  }
}
