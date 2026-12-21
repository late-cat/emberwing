// The garrison: men on the walls, in the yards and at the guns. Each is one instance of a posed figure (walk and run
// animations baked to a few poses), stepped through its cycle
// as it moves. They patrol, run to the walls or for cover when the dragon comes low, catch fire, and fall.
import * as THREE from 'three';
import { loader, floatGeo } from '../world/models.js';

const POSES = ['idle0', 'walk0', 'walk1', 'walk2', 'walk3', 'run0', 'run1', 'run2', 'run3'];
const TALL = 1.8 * 1.45, CAP = 260, FACE = -Math.PI / 2, TAU = Math.PI * 2;   /* drawn a little over life size so they read from the air */
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const IDLE = 0, WALK = 1, RUN = 2, BURN = 3, DEAD = 4;

export class Soldiers {
  constructor() { this.group = new THREE.Group(); this.group.name = 'soldiers'; this.A = []; this.sets = []; this.kills = 0; this.seen = 0; }
  async load() {
    for (const file of ['soldiers_archer', 'soldiers_gunner']) {
      const g = await loader.loadAsync(`/assets/models/${file}.glb`).catch(() => null); if (!g) continue;
      g.scene.updateMatrixWorld(true); const by = {}; let mat = null;
      g.scene.traverse(o => { if (o.isMesh) { const geo = floatGeo(o.geometry); geo.applyMatrix4(o.matrixWorld); by[o.name.replace(/^pose_/, '')] = geo; mat = mat || o.material; } });
      if (!by.idle0) continue;
      /* stand the figure on the origin at its drawn height, facing +Z; every pose gets the same fit so strides keep their length */
      by.idle0.computeBoundingBox(); const b = by.idle0.boundingBox, c = b.getCenter(new THREE.Vector3()), k = TALL / (b.max.y - b.min.y);
      for (const geo of Object.values(by)) { geo.translate(-c.x, -b.min.y, -c.z); geo.scale(k, k, k); geo.rotateY(FACE); geo.computeBoundingSphere(); }
      mat.envMapIntensity = 0.9; mat.roughness = Math.max(mat.roughness, 0.6);
      const ims = POSES.map(p => { const im = new THREE.InstancedMesh(by[p] || by.idle0, mat, CAP); im.count = 0; im.visible = false; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.setColorAt(0, new THREE.Color(1, 1, 1)); im.instanceColor.setUsage(THREE.DynamicDrawUsage); im.name = 'soldier'; this.group.add(im); return im; });
      this.sets.push({ ims, n: new Array(POSES.length).fill(0) });
    }
    return this;
  }
  /* troops from the city plan: { mode: 'wall' | 'yard' | 'crew', x, z, y (fixed height on a wall or tower), a, b (wall ends), home: [x, z, r], on (the structure stood on) } */
  build(city, terrain) {
    this.city = city; this.terrain = terrain; this.kills = 0;
    this.A = (city.troops || []).map((t, i) => ({ ...t, y: t.y ?? terrain.heightAt(t.x, t.z), fixed: t.y != null, yaw: t.yaw ?? rnd(TAU), type: i % 5 < 3 ? 0 : 1, st: IDLE, t: rnd(1, 7), ph: rnd(1), tx: t.x, tz: t.z, tint: rnd(0.82, 1.08), alarm: false, burnt: false, flee: Math.random() < 0.45 }));
  }
  free(x, z) { return !(this.city.roofAt(x, z) > 0) && this.terrain.heightAt(x, z) > 1.2; }
  /* somewhere to go: along the wall, or a clear spot in the yard */
  wander(a, run) {
    if (a.mode === 'wall') { const u = Math.random(); a.tx = a.a[0] + (a.b[0] - a.a[0]) * u; a.tz = a.a[1] + (a.b[1] - a.a[1]) * u; a.st = run ? RUN : WALK; return; }
    if (a.mode !== 'yard') return;
    for (let k = 0; k < 5; k++) { const an = rnd(TAU), d = rnd(6, 26), x = a.x + Math.cos(an) * d, z = a.z + Math.sin(an) * d;
      if (Math.hypot(x - a.home[0], z - a.home[1]) > a.home[2] || !this.free(x, z) || !this.free((x + a.x) / 2, (z + a.z) / 2)) continue; a.tx = x; a.tz = z; a.st = run ? RUN : WALK; return; }
    a.t = rnd(1, 3);
  }
  /* the dragon is low and close: wall men run to their posts, some in the yards run from her line, the rest stand to */
  react(a, px, pz) {
    if (a.mode === 'crew') return;
    if (a.mode === 'yard' && a.flee) { const an = Math.atan2(a.z - pz, a.x - px) + rnd(-0.7, 0.7);
      for (let d = 60; d > 12; d -= 12) { const x = a.x + Math.cos(an) * d, z = a.z + Math.sin(an) * d; if (this.free(x, z) && this.free((x + a.x) / 2, (z + a.z) / 2)) { a.tx = x; a.tz = z; a.st = RUN; return; } } }
    this.wander(a, true);
  }
  ignite(a) { if (a.st >= BURN) return; a.st = BURN; a.t = rnd(1.1, 2.6); a.burnt = true; a.ph = rnd(1); this.kills++; this.onBurn?.(a); }
  /* flame at a point */
  heat(x, y, z, r) { const r2 = (r + 1.6) * (r + 1.6); for (const a of this.A) { if (a.st >= BURN) continue; const dx = a.x - x, dz = a.z - z; if (dx * dx + dz * dz < r2 && y > a.y - r - 3 && y < a.y + r + 7) this.ignite(a); } }
  blast(x, z, R) { const r2 = R * R; for (const a of this.A) { if (a.st >= DEAD) continue; const dx = a.x - x, dz = a.z - z; if (dx * dx + dz * dz < r2) { if (a.st < BURN) { this.kills++; a.burnt = true; } a.st = DEAD; a.lie = rnd(TAU); a.fixed = false; a.y = this.terrain.heightAt(a.x, a.z); } } }
  update(dt, cam, F, fx) {
    const T = this.terrain, low = F.agl < 260, px = F.pos.x, pz = F.pos.z; let seen = 0, men = 0, panic = 0;
    for (const s of this.sets) s.n.fill(0);
    for (const a of this.A) {
      if (a.st < BURN) {
        if (a.on && a.on.dead) { a.st = DEAD; a.lie = rnd(TAU); a.fixed = false; a.y = T.heightAt(a.x, a.z); a.burnt = true; }
        else {
          const dx = px - a.x, dz = pz - a.z, d2 = dx * dx + dz * dz, alarm = low && d2 < 108900;
          if (alarm && !a.alarm) { a.alarm = true; this.react(a, px, pz); this.onAlarm?.(a); } else if (a.alarm && d2 > 250000) a.alarm = false;
          if (a.st === IDLE) {
            if (a.alarm) { const w = Math.atan2(dx, dz), e = Math.atan2(Math.sin(w - a.yaw), Math.cos(w - a.yaw)); a.yaw += e * Math.min(1, dt * 4); }
            a.t -= dt; if (a.t <= 0) { if (a.mode === 'crew') { a.t = rnd(3, 8); if (!a.alarm) a.yaw += rnd(-0.5, 0.5); } else this.wander(a, a.alarm && Math.random() < 0.5); }
          } else this.move(a, dt, a.st === RUN ? 6.4 : 1.9, a.st === RUN ? 0.85 : 0.95);
        }
      } else if (a.st === BURN) {
        a.t -= dt; if (Math.hypot(a.tx - a.x, a.tz - a.z) < 1) { if (a.mode === 'wall') this.wander(a, true); else { const an = rnd(TAU); a.tx = a.x + Math.cos(an) * 9; a.tz = a.z + Math.sin(an) * 9; if (a.fixed || !this.free(a.tx, a.tz)) { a.tx = a.x; a.tz = a.z; } } a.st = BURN; }
        this.move(a, dt, 5.6, 1.1);
        if (a.t <= 0) { a.st = DEAD; a.lie = a.yaw; }
      }
      /* draw: only those near enough to be more than a pixel */
      const cx = a.x - cam.x, cy = a.y - cam.y, cz = a.z - cam.z, c2 = cx * cx + cy * cy + cz * cz; if (c2 > 490000) continue;
      if (a.st === BURN) panic += Math.max(0, 1 - Math.sqrt(c2) / 520); else if (a.alarm && a.st < BURN) { men += Math.max(0, 1 - Math.sqrt(c2) / 520); if (Math.random() < 0.04) this.caller = a; }
      const S = this.sets[a.type % this.sets.length]; if (!S) continue;
      if (a.st === BURN && c2 < 200000 && Math.random() < dt * 11) fx.add(a.x + rnd(-0.4, 0.4), a.y + 1.4, a.z + rnd(-0.4, 0.4), { v: [0, 1.5, 0], life: rnd(0.4, 0.7), s0: rnd(2.6, 3.8), s1: 2, kind: 2, col: [1, 0.9, 0.8, 1], f0: rnd(0, 12), f1: rnd(24, 30), drag: 0 });
      const p = a.st === IDLE || a.st === DEAD ? 0 : (a.st === WALK ? 1 : 5) + (Math.floor(a.ph * 4) & 3), im = S.ims[p], k = S.n[p]; if (k >= CAP) continue; S.n[p]++; seen++;
      if (a.st === DEAD) { _q.setFromAxisAngle(_Y, a.lie || 0).multiply(_q2.setFromAxisAngle(_X, -Math.PI / 2)); _p.set(a.x, a.y + 0.28, a.z); }
      else { _q.setFromAxisAngle(_Y, a.yaw); _p.set(a.x, a.y, a.z); }
      _m.compose(_p, _q, _s); im.setMatrixAt(k, _m); const c = a.burnt ? (a.st === DEAD ? 0.07 : 0.3) : a.tint * 2.1; im.setColorAt(k, _c.setRGB(c * (a.burnt ? 1 : 1.15), c * (a.burnt ? 0.9 : 0.88), c * (a.burnt ? 0.85 : 0.82)));   /* the models are dark; lifted, and warmed toward the Crown's red */
    }
    for (const s of this.sets) s.ims.forEach((im, i) => { im.count = s.n[i]; im.visible = s.n[i] > 0; if (s.n[i]) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; } });
    this.seen = seen; this.men = Math.min(1, men / 9); this.panic = Math.min(1, panic / 3);
  }
  move(a, dt, sp, rate) {
    const dx = a.tx - a.x, dz = a.tz - a.z, d = Math.hypot(dx, dz), st = sp * dt;
    if (d <= st + 0.15) { a.x = a.tx; a.z = a.tz; if (a.st !== BURN) { a.st = IDLE; a.t = a.alarm ? rnd(2, 5) : rnd(2, 9); } }
    else { a.x += dx / d * st; a.z += dz / d * st; const w = Math.atan2(dx, dz), e = Math.atan2(Math.sin(w - a.yaw), Math.cos(w - a.yaw)); a.yaw += e * Math.min(1, dt * 9); a.ph += dt * rate; }
    if (!a.fixed) a.y = this.terrain.heightAt(a.x, a.z);
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color(), _Y = new THREE.Vector3(0, 1, 0), _X = new THREE.Vector3(1, 0, 0);
