// Kael, the rider: rigged humanoid model seated in the saddle by code. Her pose is aimed bone
// by bone like the dragon's wings: thighs forward and apart, knees bent, back leaning into the wind, both hands on the
// saddle grip, fingers closed. She leans with the bank and braces in a dive. In first person her head is hidden and
// the camera sits where her eyes are.
import * as THREE from 'three';
import { loader, model } from '../world/models.js';

const D2R = Math.PI / 180, X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
export const SEAT = new THREE.Vector3(0, 1.98, 0.9), EYE = new THREE.Vector3(0, 2.86, 0.98);
const SINK = 0.11, BACK = 0.05, FOOT = new THREE.Vector3(0.52, 0.1, 0.14);   /* the saddle is let down over her spine plate and a little back from the next one; where the ankles rest (out, above the skin, ahead of the hips) */

export class Rider {
  constructor() { this.group = new THREE.Group(); this.group.name = 'kael'; this.bones = {}; this.rest = {}; this.fp = false; this.t = 0; }
  async load(dragon) {
    const g = await loader.loadAsync('/assets/models/kael.glb'); const sc = g.scene;
    /* stand her up to 1.72 m, facing +Z, feet at the origin. Her size comes from the skeleton: the skinned mesh's own
       box is in the file's packed units */
    sc.updateMatrixWorld(true); let lo = 1e9, hi = -1e9; const bp = new THREE.Vector3();
    sc.traverse(o => { if (o.isBone) { o.getWorldPosition(bp); lo = Math.min(lo, bp.y); hi = Math.max(hi, bp.y); } });
    const k = 1.72 / ((hi - lo) * 1.17);
    this.fix = new THREE.Group(); this.fix.add(sc); this.fix.scale.setScalar(k); this.fix.rotation.y = -Math.PI / 2; this.fix.position.y = -lo * k; this.group.add(this.fix);
    this.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.group.matrixWorld).invert(), iq = new THREE.Quaternion().setFromRotationMatrix(inv);
    this.uFP = { value: 0 };
    sc.traverse(o => { if (o.isSkinnedMesh) { this.mesh = o; o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; o.material.envMapIntensity = 0.8;
      /* first person: whatever of her is within half a metre of the eye (head, hair, collar) is not drawn */
      o.material.onBeforeCompile = sh => { sh.uniforms.uFP = this.uFP; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFP;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (uFP > 0.5 && length(vViewPosition) < 0.52) discard;'); }; }
      if (o.isBone) this.bones[o.name] = o; });
    /* the rigger names bones by chain: find them by structure, not by name */
    const root = Object.values(this.bones).find(b => !b.parent.isBone), kids = b => b.children.filter(c => c.isBone);
    /* bind-pose positions, taken once (aiming must not read the skeleton after it has been posed) */
    const bind = {}; for (const b of Object.values(this.bones)) bind[b.uuid] = b.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const pos = b => bind[b.uuid];
    const rk = kids(root), spine0 = rk.reduce((a, b) => (pos(b).y > pos(a).y ? b : a)), legs = rk.filter(b => b !== spine0).sort((a, b) => pos(a).x - pos(b).x);
    const chain = b => { const out = [b]; while (kids(out[out.length - 1]).length === 1) out.push(kids(out[out.length - 1])[0]); return out; };
    let sp = [spine0]; while (kids(sp[sp.length - 1]).length === 1) sp.push(kids(sp[sp.length - 1])[0]);
    const chest = sp[sp.length - 1], ck = kids(chest), head = ck.find(b => Math.abs(pos(b).x) < 0.06 && pos(b).y > pos(chest).y - 0.02 && kids(b).length <= 1 && chain(b).length <= 3) || ck[0];
    const arms = ck.filter(b => b !== head).sort((a, b) => pos(a).x - pos(b).x);
    const armOf = c => { const a = [c]; let b = c; for (let i = 0; i < 3; i++) { b = kids(b)[0]; if (!b) break; a.push(b); } const hand = a[3], hk = hand ? kids(hand) : []; return { clav: a[0], upper: a[1], fore: a[2], hand, fingers: hk.map(chain) }; };
    this.R = { spine: sp, head: chain(head), legs: legs.map(chain), arms: arms.map(armOf), pos };
    for (const b of Object.values(this.bones)) { const w = b.getWorldQuaternion(new THREE.Quaternion()).premultiply(iq); this.rest[b.uuid] = { l: b.quaternion.clone(), w, wi: w.clone().invert(), s: b.scale.clone() }; }
    this.headBone = this.R.head[0];
    /* Saddle and rider ride on the bone that carries the skin under them, and sit on the skin itself: the back's
       surface is measured from the posed mesh, the saddle is let down until it bears on it everywhere, her hips go
       on the saddle's seat. */
    const fit = this.fit = this.measure(dragon), holder = this.holder = new THREE.Group(); holder.name = 'seat';
    fit.bone.add(holder); holder.matrix.copy(fit.bone.matrixWorld).invert().multiply(dragon.model.matrixWorld); holder.matrix.decompose(holder.position, holder.quaternion, holder.scale);
    const fp = (mat, r) => { mat.onBeforeCompile = sh => { sh.uniforms.uFP = this.uFP; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFP;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nif (uFP > 0.5 && length(vViewPosition) < ${r.toFixed(2)}) discard;`); }; };
    let seatY = fit.top(0, SEAT.z) + 0.16, seatZ = SEAT.z;
    const sm = await model('saddle').catch(() => null);
    if (sm) { const mat = sm.material.clone(), s = new THREE.Mesh(sm.lods[0], mat), k = 0.74, L = Math.max(sm.size.x, sm.size.z) * k, yaw = -Math.atan2(sm.top[0], sm.top[1]) + (+new URLSearchParams(location.search).get('sy') || 0);
      s.scale.setScalar(k); s.rotation.y = yaw; s.castShadow = true; s.receiveShadow = true; this.saddle = s; fp(mat, 0.7);
      /* the saddle's top, in 6 cm columns (saddle turned and scaled, base at 0) */
      const P = sm.lods[0].getAttribute('position'), cs = 0.06, hi = new Map(), v = new THREE.Vector3(), rot = new THREE.Matrix4().makeRotationY(yaw);
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(rot).multiplyScalar(k); const key = Math.round(v.x / cs) * 1000 + Math.round(v.z / cs); if (!(hi.get(key) >= v.y)) hi.set(key, v.y); }
      /* the seat: the lowest point of the top along the middle, between pommel and cantle */
      let dip = 1e9, dz = 0; for (const [key, y] of hi) { const ix = Math.round(key / 1000), iz = key - ix * 1000; if (ix === 0 && Math.abs(iz * cs) < L * 0.3 && y < dip) { dip = y; dz = iz * cs; } }
      const sz = SEAT.z - dz;
      /* Let it down until the seat itself rides a pad's thickness above the ridge of her back. (The model is a horse's
         saddle, 1.2 m from seat to stirrup: stood on the back as it is, the seat floats. On a trunk this broad the long
         flaps and stirrups go inside her flanks, and what shows is seat, pommel, cantle and the top of the skirts.) */
      let ridge = -1e9; for (let dx = -0.18; dx <= 0.181; dx += 0.06) for (let dz2 = -0.36; dz2 <= 0.361; dz2 += 0.06) ridge = Math.max(ridge, fit.top(dx, SEAT.z + dz2));
      const sy = ridge + 0.16 - dip - SINK;
      s.position.set(0, sy, sz - BACK); holder.add(s); seatY = sy + dip; seatZ -= BACK; this.saddleFit = { sy, sz, dip, ridge };
      this.drape(s, fit, fp, holder);
    }
    /* her hips on the seat; her eyes above them */
    const hipY = this.R.legs[0] ? pos(this.R.legs[0][0]).y : 0.9;
    SEAT.set(0, seatY + 0.085, seatZ); EYE.set(0, SEAT.y + 1.04 + (sm ? SINK : 0), SEAT.z + 0.12 + (sm ? BACK : 0));   /* she rides tall in the saddle: the view clears Ashra's neck */
    this.group.position.set(SEAT.x, SEAT.y - hipY, SEAT.z); holder.add(this.group); this.seatLegs(hipY);
    this.pose(0, {}); return this;
  }
  /* The saddle is a horse's, its flaps hanging straight down round a barrel; her back is a broad, almost flat saddle with a row of plates.
     Stood on it, it was a stool: a hollow a foot high under the arch and the flaps ending in the air. So it is fitted to her.
     For each slice across her back a line is drawn: from the saddle's frame it drops, curls outward and runs on along her skin.
     Every point of a flap keeps its distance down the flap and its thickness, but is laid along that line; and a quilted pad
     follows the same line under it, filling the hollow and bearing on the scales all round. */
  drape(s, fit, fp, holder) {
    s.updateMatrix(); const G0 = s.geometry, P0 = G0.getAttribute('position'), N0 = G0.getAttribute('normal'), n = P0.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3), v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(s.matrix);
    let z0 = 9, z1 = -9; for (let i = 0; i < n; i++) { v.fromBufferAttribute(P0, i).applyMatrix4(s.matrix); v.toArray(P, i * 3); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); v.fromBufferAttribute(N0, i).applyMatrix3(nm).normalize().toArray(N, i * 3); }
    /* per slice (6 cm): underside of the frame over the ridge, and how far out each flap hangs */
    const cs = 0.06, S = Math.ceil((z1 - z0) / cs) + 1, under = new Float32Array(S).fill(9), wall = [[], []]; for (let k = 0; k < S; k++) { wall[0].push([]); wall[1].push([]); }
    const sl = z => Math.min(S - 1, Math.max(0, Math.round((z - z0) / cs)));
    for (let i = 0; i < n; i++) if (Math.abs(P[i * 3]) < 0.1) { const k = sl(P[i * 3 + 2]); under[k] = Math.min(under[k], P[i * 3 + 1]); }
    const mid = [...under].filter(y => y < 9).sort((a, b) => a - b), yT = mid[Math.floor(mid.length * 0.4)];   /* the frame is level: one height for all of it */
    for (let i = 0; i < n; i++) { const x = P[i * 3], y = P[i * 3 + 1]; if (y < yT - 0.06 && y > yT - 0.34 && Math.abs(x) > 0.14) wall[x > 0 ? 1 : 0][sl(P[i * 3 + 2])].push(Math.abs(x)); }
    const blur = (a, m) => { let b = a.slice(); for (let q = 0; q < m; q++) { const c = b.slice(); for (let i = 0; i < b.length; i++) b[i] = (c[Math.max(0, i - 1)] + 2 * c[i] + c[Math.min(b.length - 1, i + 1)]) / 4; } return b; };
    const xw = wall.map(W => blur(W.map(a => (a.length > 3 ? a.sort((p, q) => p - q)[Math.floor(a.length * 0.15)] : 0.27)), 2));
    const at = (a, z) => { const f = Math.min(S - 1.001, Math.max(0, (z - z0) / cs)), i = Math.floor(f); return a[i] + (a[i + 1] - a[i]) * (f - i); };
    /* her skin beside the ridge, smoothed so the leather does not take the print of every scale */
    const GX = 18, GZ = S + 8, skin = [0, 1].map(side => { const g = []; for (let i = 0; i <= GX; i++) { const row = []; for (let k = 0; k < GZ; k++) { const x = Math.min(0.66, Math.max(0.2, i * cs)) * (side ? 1 : -1), y = fit.top(x, z0 + (k - 4) * cs); row.push(y > -9 ? y : 0.6); } g.push(blur(row, 2)); } for (let k = 0; k < GZ; k++) { const c = blur(g.map(r => r[k]), 2); g.forEach((r, i) => { r[k] = c[i]; }); } return g; });
    const skinAt = this.skinAt = (side, x, z) => { const g = skin[side], a = Math.min(GX - 0.001, Math.max(0, x / cs)), b = Math.min(GZ - 1.001, Math.max(0, (z - z0) / cs + 4)), i = Math.floor(a), k = Math.floor(b), u = a - i, w = b - k; return (g[i][k] * (1 - u) + g[i + 1][k] * u) * (1 - w) + (g[i][k + 1] * (1 - u) + g[i + 1][k + 1] * u) * w; };
    /* the line, as points every 2 cm of its own length */
    const L = 0.2, line = (side, z) => { const x0 = at(xw[side], z), g = yT - skinAt(side, x0, z) - 0.03, f = x => { const t = Math.min(1, (x - x0) / L); return skinAt(side, x, z) + 0.03 + g * (1 - t) * (1 - t); }, out = [[x0, yT]]; let x = x0, y = yT; while (out.length < 34) { let h = 0.02; for (let q = 0; q < 6; q++) { const dy = f(x + h) - y; h *= 0.02 / Math.hypot(h, dy); } x += h; y = f(x); out.push([x, y]); } return out; };
    const cache = [new Map(), new Map()], lineAt = (side, z) => { const k = Math.round(z * 50); let l = cache[side].get(k); if (!l) cache[side].set(k, l = line(side, k / 50)); return l; };
    const along = this.along = (side, z, d) => { const l = lineAt(side, z), f = Math.min(l.length - 2.001, d / 0.02), i = Math.floor(f), t = f - i, a = l[i], b = l[i + 1]; const tx = (b[0] - a[0]) / 0.02, ty = (b[1] - a[1]) / 0.02, m = Math.hypot(tx, ty) || 1; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, tx / m, ty / m]; };
    const Y0 = new Float32Array(n); for (let i = 0; i < n; i++) Y0[i] = P[i * 3 + 1];
    const D = 0.46;   /* (the stirrup leathers are drawn in: they would reach down among the wing roots) */
    for (let i = 0; i < n; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], side = x > 0 ? 1 : 0, sg = side ? 1 : -1, d = yT - y; if (d <= 0) continue; const off = Math.abs(x) - at(xw[side], z); if (off < -0.1) continue;
      const [px, py, tx, ty] = along(side, z, D * (1 - Math.exp(-d / D))), k = Math.min(1, d / 0.1); let nx = -ty * k + (1 - k), ny = tx * k; const m = Math.hypot(nx, ny); nx /= m; ny /= m; const o = Math.max(0.004, off);
      P[i * 3] = sg * (px + nx * o); P[i * 3 + 1] = py + ny * o; const a = N[i * 3] * sg, b = N[i * 3 + 1]; N[i * 3] = sg * (a * nx - b * ny); N[i * 3 + 1] = a * ny + b * nx; }
    /* the stirrup irons hung a yard below: laid on the pad they would lie there empty beside her boots, so they are left off */
    const low = new Uint8Array(n); for (let i = 0; i < n; i++) low[i] = yT - Y0[i] > 0.5 ? 1 : 0; const ix = G0.index, keep = []; for (let t = 0; t < ix.count; t += 3) { const a = ix.getX(t), b = ix.getX(t + 1), c = ix.getX(t + 2); if (!(low[a] && low[b] && low[c])) keep.push(a, b, c); }
    const G = G0.clone(); G.setIndex(keep); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3)); G.deleteAttribute('tangent'); G.boundingSphere = G.boundingBox = null; s.geometry = G; s.position.set(0, 0, 0); s.rotation.set(0, 0, 0); s.scale.setScalar(1);
    this.pad(yT, z0, z1, fit, fp, holder);
  }
  /* the pad: a sheet over the ridge and down both sides along the same lines, a little wider than the saddle, its hem turned down into the scales */
  pad(yT, z0, z1, fit, fp, holder) {
    const za = z0 - 0.13, zb = z1 + 0.02, NZ = 40, ND = 26, W = 0.43, pos = [], uv = [], idx = [], ez = [], cols = ND * 2 + 7;
    for (let k = 0; k <= NZ; k++) { const w = k / NZ, z = za + (zb - za) * w, hemZ = Math.min(1, (z - za) / 0.05, (zb - z) / 0.07), tail = Math.min(1, (z - za) / 0.34), down = 1 - tail * tail * (3 - 2 * tail), ridge = Math.max(fit.top(0, z), fit.top(0, z + 0.06)), eZ = Math.sqrt(1 - (1 - hemZ) ** 2);
      for (let c = 0; c < cols; c++) { let x, y, d; const j = c - (cols - 1) / 2, a = Math.abs(j), side = j > 0 ? 1 : 0, sg = j < 0 ? -1 : 1;
        /* corners rounded: the sheet is shorter at its front and back */
        const reach = W * (1 - 0.16 * (1 - eZ)) * (0.86 + 0.14 * Math.sin(Math.PI * Math.min(1, Math.max(0, w)))), q = Math.max(0, a - 3) / ND; d = q * reach; const [px, py] = this.along(side, z, d), hemD = Math.min(1, (1 - q) * ND / 2.5), eD = Math.sqrt(Math.max(0, 1 - (1 - hemD) ** 2));
        x = a <= 3 ? px * a / 3 : px; y = a <= 3 ? yT : py; { const u = Math.min(1, x / 0.3), bed = ridge + (this.skinAt(side, Math.max(0.2, x), z) - ridge) * u * u * (3 - 2 * u) + 0.045; y += (Math.min(y, bed) - y) * down; }   /* behind the saddle it comes down and lies on her back */ const thick = -0.012 - 0.055 * (1 - eD) - (1 - eZ) * Math.max(0.055, y - this.skinAt(side, Math.max(0.2, x), z) + 0.05); y += thick; pos.push(x * sg, y, z); ez.push(down); uv.push((0.5 + sg * (a <= 3 ? a * 0.07 / 3 : 0.07 + 0.43 * q)), w); } }
    /* cloth has no corners: soften the sheet, most where it leaves the saddle */
    for (let pass = 0; pass < 7; pass++) { const q = pos.slice(); for (let k = 1; k < NZ; k++) for (let c = 1; c < cols - 1; c++) { const i = k * cols + c, w = pass === 0 ? 1 : Math.min(1, ez[i] * 3); if (w > 0) for (const e of [0, 1]) { const o = i * 3 + e; pos[o] += ((q[o - 3] + q[o + 3] + q[o - cols * 3] + q[o + cols * 3]) / 4 - q[o]) * w * 0.8; } } }
    for (let k = 0; k < NZ; k++) for (let c = 0; c < cols - 1; c++) { const a = k * cols + c, b = a + cols; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    /* oxblood cloth, quilted in diamonds, with a worn bronze braid round the hem */
    const px = 1024, mk = fn => { const c = document.createElement('canvas'); c.width = c.height = px; const x = c.getContext('2d'); fn(x); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t; }, rnd = (i => () => { i = (i * 16807) % 2147483647; return i / 2147483647; })(77);
    const quilt = (x, st, w) => { x.strokeStyle = st; x.lineWidth = w; x.beginPath(); for (let i = -px; i < px * 2; i += 64) { x.moveTo(i, 0); x.lineTo(i + px * 0.7, px); x.moveTo(i, 0); x.lineTo(i - px * 0.7, px); } x.stroke(); };
    const map = mk(x => { x.fillStyle = '#34120f'; x.fillRect(0, 0, px, px); for (let i = 0; i < 26000; i++) { const l = rnd(); x.fillStyle = l > 0.5 ? `rgba(120,62,46,${0.1 * rnd()})` : `rgba(12,4,4,${0.2 * rnd()})`; x.fillRect(rnd() * px, rnd() * px, 1 + rnd() * 5, 1 + rnd() * 2); } quilt(x, 'rgba(20,6,5,.75)', 5); x.strokeStyle = '#2a1a10'; x.lineWidth = 60; x.strokeRect(24, 24, px - 48, px - 48); x.strokeStyle = '#6a4c24'; x.lineWidth = 7; x.strokeRect(50, 50, px - 100, px - 100); x.strokeStyle = 'rgba(122,92,50,.75)'; x.lineWidth = 3; x.setLineDash([14, 9]); x.strokeRect(30, 30, px - 60, px - 60); x.setLineDash([]); }); map.colorSpace = THREE.SRGBColorSpace;
    const bump = mk(x => { x.fillStyle = '#999'; x.fillRect(0, 0, px, px); for (const [w, o] of [[30, 0.12], [20, 0.18], [11, 0.3], [5, 0.6]]) quilt(x, `rgba(20,20,20,${o})`, w); x.strokeStyle = '#e8e8e8'; x.lineWidth = 46; x.strokeRect(30, 30, px - 60, px - 60); x.strokeStyle = '#777'; x.lineWidth = 5; x.setLineDash([14, 9]); x.strokeRect(30, 30, px - 60, px - 60); });
    const m = new THREE.MeshStandardMaterial({ map, bumpMap: bump, bumpScale: 6, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.6 }); fp(m, 0.7);
    const mesh = this.padMesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; mesh.name = 'saddle pad'; holder.add(mesh);
  }
  /* her legs: feet on the flanks, knees over the flaps. The thigh and shin are solved for where the foot has to be. */
  seatLegs(hipY) {
    this.legDir = this.skinAt ? this.R.legs.map((L, i) => { if (!L[2]) return null; const P = this.R.pos, sg = i === 0 ? -1 : 1, side = sg > 0 ? 1 : 0, h = P(L[0]).clone().add(this.group.position), a = P(L[1]).distanceTo(P(L[0])), b = P(L[2]).distanceTo(P(L[1]));
      const fz = SEAT.z + FOOT.z, f = new THREE.Vector3(sg * FOOT.x, this.skinAt(side, FOOT.x, fz) + FOOT.y, fz), u = f.clone().sub(h), d = Math.min(u.length(), (a + b) * 0.99); u.normalize(); const c = (a * a + d * d - b * b) / (2 * d), r = Math.sqrt(Math.max(0, a * a - c * c)), pole = new THREE.Vector3(sg * 0.16, 0.5, 1); pole.addScaledVector(u, -pole.dot(u)).normalize();
      const k = h.clone().addScaledVector(u, c).addScaledVector(pole, r); return { thigh: k.clone().sub(h).normalize(), shin: f.clone().sub(k).normalize(), knee: k, foot: f }; }) : null;
  }
  /* The dragon's back under the seat, from the posed, skinned mesh (glide pose, wings still). Returns the bone that
     carries it, top(x, z) = height of the skin there, and ring(z) = the body's outline in that cross-section. */
  measure(dragon) {
    const mesh = dragon.mesh, g = mesh.geometry, P = g.getAttribute('position'), SI = g.getAttribute('skinIndex'), SW = g.getAttribute('skinWeight'), bones = mesh.skeleton.bones;
    const flap = dragon.s.flap; dragon.s.flap = 0; dragon.pose(); dragon.s.flap = flap; dragon.group.updateMatrixWorld(true);
    const toModel = new THREE.Matrix4().copy(dragon.model.matrixWorld).invert().multiply(mesh.matrixWorld), v = new THREE.Vector3();
    const body = bones.map(b => (/^(spine|neck|tail|root|hip|pelvis|chest|body)/i.test(b.name) ? 1 : 0)), wsum = new Float32Array(bones.length);
    const cs = 0.06, top = new Map(), pts = [];
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(toModel); if (Math.abs(v.z - SEAT.z) > 1.5 || Math.abs(v.x) > 2.2) continue;   /* the trunk does not move between bind and glide: a cheap first cut */
      let wb = 0; for (let k = 0; k < 4; k++) if (body[SI.getComponent(i, k)]) wb += SW.getComponent(i, k); if (wb < 0.55) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(toModel); if (Math.abs(v.z - SEAT.z) > 1.2) continue;
      pts.push(v.x, v.y, v.z);
      const key = Math.round(v.x / cs) * 1000 + Math.round(v.z / cs); if (!(top.get(key) >= v.y)) top.set(key, v.y);
      if (Math.abs(v.z - SEAT.z) < 0.45 && Math.abs(v.x) < 0.5) for (let k = 0; k < 4; k++) wsum[SI.getComponent(i, k)] += SW.getComponent(i, k);
    }
    let bi = 0; for (let i = 1; i < wsum.length; i++) if (wsum[i] > wsum[bi]) bi = i;
    const bone = wsum[bi] > 0 ? bones[bi] : dragon.bones.spine1 || bones[0];
    /* skin height at a point: the highest vertex in the columns round it (the mesh is finer than the columns) */
    const topAt = (x, z) => { let y = -1e9; const ix = Math.round(x / cs), iz = Math.round(z / cs); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const t = top.get((ix + a) * 1000 + iz + b); if (t > y) y = t; } return y; };
    /* outline of the trunk in the plane z: the farthest skin in each direction from the middle, smoothed */
    const ring = z => { let lo = 1e9, hi = -1e9; const sl = []; for (let i = 0; i < pts.length; i += 3) if (Math.abs(pts[i + 2] - z) < 0.09) { sl.push(pts[i], pts[i + 1]); lo = Math.min(lo, pts[i + 1]); hi = Math.max(hi, pts[i + 1]); }
      if (sl.length < 60) return null; const cy = (lo + hi) / 2, n = 56, r = new Float32Array(n);
      for (let i = 0; i < sl.length; i += 2) { const a = Math.atan2(sl[i + 1] - cy, sl[i]), k = ((Math.round(a / (Math.PI * 2) * n) % n) + n) % n, d = Math.hypot(sl[i], sl[i + 1] - cy); if (d > r[k]) r[k] = d; }
      for (let pass = 0; pass < 3; pass++) { const c = r.slice(); for (let i = 0; i < n; i++) { const a = c[(i + n - 1) % n], b = c[(i + 1) % n]; r[i] = c[i] > 0 ? Math.max(c[i], (a + b) / 2 * 0.985) : (a + b) / 2; } }
      const out = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; out.push([Math.cos(a) * r[i], cy + Math.sin(a) * r[i]]); } out.cy = cy; return out; };
    return { bone, top: topAt, ring, cx: 0, n: pts.length / 3, boneName: bone.name };
  }
  /* the eye point (plus an offset in the seat's frame) in world space */
  eyeTo(out, dx = 0, dy = 0, dz = 0) { return this.holder.localToWorld(out.set(EYE.x + dx, EYE.y + dy, EYE.z + dz)); }
  set(b, q) { const r = this.rest[b.uuid]; b.quaternion.copy(r.l).multiply(_a.copy(r.wi).multiply(q).multiply(r.w)); }
  /* aim a bone (pointing from itself to `child` in the bind pose) along dir, after the parent's accumulated delta */
  aim(b, child, dir, parentAbs, out) { const P = this.R.pos, d0 = _v.copy(P(child)).sub(P(b)).normalize(); out.setFromUnitVectors(d0, _w.copy(dir).normalize()); this.set(b, _b.copy(parentAbs).invert().multiply(out)); return out; }
  setFP(on) { this.fp = on; this.uFP.value = on ? 1 : 0; if (this.mesh) this.mesh.castShadow = !on; }
  /* st: { bank (rad), pitch, speedK, flap phase bob, fire } */
  pose(dt, st) {
    this.t += dt; const R = this.R, bank = st.bank || 0, dive = Math.max(0, -(st.pitch || 0)), brace = Math.min(1, (st.speedK || 0) * 1.2 + dive * 0.6);
    const lean = 14 + brace * 20, sway = Math.sin(this.t * 1.1) * 1.2;
    /* spine: lean forward into the wind, counter the dragon's bank a little, breathe */
    const qs = _q0.setFromAxisAngle(Z, (bank * 0.25) + sway * D2R * 0.3).multiply(_a.setFromAxisAngle(X, (lean / R.spine.length) * D2R));
    let abs = new THREE.Quaternion();
    for (const b of R.spine) { this.set(b, qs); abs = abs.multiply(qs); }
    const chestAbs = abs.clone();
    /* head: level, looking where she steers */
    this.set(this.headBone, _q1.setFromAxisAngle(Y, (st.lookYaw || 0) * 0.6).multiply(_a.setFromAxisAngle(X, (-lean * 0.75 + (st.lookPitch || 0) * 30) * D2R)));
    /* legs: thighs forward and out round the saddle, shins down */
    R.legs.forEach((L, i) => { const sg = i === 0 ? -1 : 1; const K = this.legDir?.[i], t = this.aim(L[0], L[1], K ? _d.copy(K.thigh) : _d.set(sg * 0.42, -0.3, 0.86), _id, _q2); if (L[2]) { const s = this.aim(L[1], L[2], K ? _d.copy(K.shin) : _d.set(sg * 0.2, -0.95, -0.22), t, _q3); if (L[3]) this.aim(L[2], L[3], K ? _d.set(sg * 0.3, -0.2, 0.93) : _d.set(sg * 0.1, -0.35, 0.93), s, _q4); } });
    /* arms: both hands meet on the grip in front of her; elbows out; the grip tightens in a dive */
    R.arms.forEach((A, i) => {
      const sg = i === 0 ? -1 : 1; if (!A.upper || !A.fore) return;
      const reach = 0.1 + brace * 0.1;
      const c = _q5.copy(chestAbs); this.set(A.clav, _id);
      const u = this.aim(A.upper, A.fore, _d.set(sg * 0.38, -0.78 + reach, 0.5), chestAbs, _q2);
      const f = A.hand ? this.aim(A.fore, A.hand, _d.set(-sg * 0.42, -0.28, 0.86), u, _q3) : u;
      if (A.hand) { const tip = A.fingers.sort((a, b) => b.length - a.length)[0]; if (tip) { const h = this.aim(A.hand, tip[0], _d.set(-sg * 0.25, -0.25, 0.94), f, _q4);
        /* close the fingers round the bar */
        for (const F of A.fingers) F.forEach((b, j) => this.set(b, _q6.copy(h).invert().multiply(h).multiply(_a.setFromAxisAngle(_w.set(sg, 0, 0.2).normalize(), -(j === 0 ? 38 : 34) * D2R * (F.length > 2 ? 1 : 0.6))))); } }
    });
  }
}
const _a = new THREE.Quaternion(), _b = new THREE.Quaternion(), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion(), _q5 = new THREE.Quaternion(), _q6 = new THREE.Quaternion(), _id = new THREE.Quaternion();
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3();
