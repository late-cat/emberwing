// The Crown's guns. Each weapon is a structure in the city (it dies when it burns). Every shot has a tell before it
// (glint, creak, hum), a visible projectile aimed with lead, and misses a dragon that turns after the tell.
import * as THREE from 'three';

const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/* range (m), reload (s), tell (s), projectile speed (m/s), damage */
export const GUNS = {
  archers: { range: 190, reload: [2.4, 3.6], tell: 0.5, speed: 68, dmg: 1.6, n: 7 },
  cannon: { range: 540, reload: [5.2, 7.5], tell: 0.95, speed: 118, dmg: 15 },
  ballista: { range: 310, reload: [8, 11], tell: 1.1, speed: 96, dmg: 6 },
  flak: { range: 520, reload: [6, 8], tell: 0.7, speed: 150, dmg: 9, n: 5 },
  dragonbane: { range: 1500, reload: [9, 9], tell: 3.2, speed: 175, dmg: 46 },
};
const G9 = 9.8;

export class Enemies {
  constructor(scene, city, fx, flight) {
    this.scene = scene; this.city = city; this.fx = fx; this.flight = flight; this.shots = []; this.alert = 0; this.lateOn = false; this.hardK = 1; this.errK = 1; this.tells = [];
    /* projectiles: arrows and bolts (stretched boxes), cannon balls and shells (spheres) */
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.7, metalness: 0.4, emissive: 0xff6a1a, emissiveIntensity: 1.6 });   /* fire arrows: they have to be seen coming */
    this.bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), dark, 400); this.bars.count = 0; this.bars.frustumCulled = false; this.bars.castShadow = false;
    const hot = new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.5, metalness: 0.6, emissive: 0xff3a08, emissiveIntensity: 0.9 });
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), hot, 96); this.balls.count = 0; this.balls.frustumCulled = false;
    /* the ballista's chain: one line per hook in flight or lodged */
    this.chainGeo = new THREE.BufferGeometry(); this.chainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 6), 3));
    this.chains = new THREE.LineSegments(this.chainGeo, new THREE.LineBasicMaterial({ color: 0x15130f })); this.chains.frustumCulled = false;
    this.group = new THREE.Group(); this.group.add(this.bars, this.balls, this.chains); scene.add(this.group);
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(); this.Z = new THREE.Vector3(0, 0, 1);
    this.hook = null; this.bossState = { charge: 0, mags: 4, silent: false };
  }
  reset() { this.shots.length = 0; this.hook = null; this.alert = 0; this.lateOn = false; this.tells.length = 0; this.bossState = { charge: 0, mags: 4, silent: false }; }
  muzzleOf(it) { const m = it.model, top = it.y + it.h * 0.82; return this.v.set(it.x, top, it.z).clone(); }
  /* where to aim so a shot at `speed` meets a target moving at `vel` (a few rounds of refinement), with gravity drop */
  lead(from, pos, vel, speed, grav, out) {
    let t = from.distanceTo(pos) / speed;
    for (let i = 0; i < 3; i++) { out.copy(pos).addScaledVector(vel, t); t = from.distanceTo(out) / speed; }
    out.y += 0.5 * grav * t * t; return t;
  }
  update(dt, time, hurt) {
    const F = this.flight, city = this.city, P = F.pos; let threat = 0;
    for (const it of city.weapons) {
      const w = it.weapon; if (!w || w.dead || it.dead || it.fire || (it.gunDead)) continue;
      if (it.late && !this.lateOn) continue;
      const g = GUNS[w.type], mz = this.muzzleOf(it), d = mz.distanceTo(P), el = Math.asin(clamp((P.y - mz.y) / Math.max(d, 1), -1, 1));
      const inRange = d < g.range && el > (w.type === 'dragonbane' ? 0.05 : -0.05) && (w.type !== 'dragonbane' || d > 130);
      if (w.type === 'dragonbane') { this.boss(it, w, g, mz, d, inRange, dt, time, hurt); if (inRange) threat = Math.max(threat, 1); continue; }
      if (!inRange) { w.tellT = 0; w.cool = Math.max(w.cool, 0.6); continue; }
      threat = Math.max(threat, 1 - d / g.range);
      /* the piece turns to follow (the whole model turns on its base) */
      if (it.kind === 'weapon') { const want = Math.atan2(P.x - it.x, P.z - it.z) - Math.atan2(it.model.top[0], it.model.top[1]); const dy = Math.atan2(Math.sin(want - it.yaw), Math.cos(want - it.yaw)); it.yaw += clamp(dy, -dt * 0.9, dt * 0.9); city.compose(it); it.set.dirty = true; }
      w.cool -= dt * this.hardK;
      if (w.cool > g.tell) continue;
      if (!w.tellT) { w.tellT = 1; this.onTell?.(w.type, mz, d); if (w.type !== 'archers') this.fx.add(mz.x, mz.y + 1, mz.z, { life: g.tell, s0: 3, s1: 12, kind: 4, col: [1.7, 1.3, 0.8, 1], drag: 0 }); }
      if (w.cool > 0) continue;
      w.cool = rnd(g.reload[0], g.reload[1]); w.tellT = 0; this.fire(it, w, g, mz, d);
    }
    this.alert += (threat - this.alert) * Math.min(1, dt * 2);
    this.fly(dt, time, hurt);
  }
  fire(it, w, g, mz, d) {
    const F = this.flight, aim = new THREE.Vector3(), fx = this.fx;
    if (w.type === 'archers') {
      for (let i = 0; i < g.n; i++) { const t = this.lead(mz, F.pos, F.vel, g.speed, G9, aim), e = this.errK; aim.x += rnd(-9, 9) * e; aim.y += rnd(-7, 7) * e; aim.z += rnd(-9, 9) * e;
        const v = aim.sub(mz).normalize().multiplyScalar(g.speed * rnd(0.94, 1.06)); this.shots.push({ type: 'arrow', p: mz.clone().add(new THREE.Vector3(rnd(-4, 4), rnd(0, 1), rnd(-4, 4))), v: v.clone(), life: 5, dmg: g.dmg, grav: G9 }); }
      this.onShot?.('archers', mz, d); return;
    }
    if (w.type === 'cannon') {
      /* aimed where the dragon will be if it keeps its line: a turn or a roll after the flash carries it clear */
      this.lead(mz, F.pos, F.vel, g.speed, G9, aim); const err = (3 + d * 0.018) * this.errK; aim.x += rnd(-err, err); aim.y += rnd(-err, err) * 0.7; aim.z += rnd(-err, err);
      const dir = aim.sub(mz).normalize(); this.shots.push({ type: 'ball', p: mz.clone().addScaledVector(dir, 3), v: dir.clone().multiplyScalar(g.speed), life: 7, dmg: g.dmg, grav: G9, r: 1.05, trail: 0 });
      fx.muzzle(mz.x, mz.y, mz.z, dir, 2.6); this.onShot?.('cannon', mz, d); return;
    }
    if (w.type === 'ballista') {
      this.lead(mz, F.pos, F.vel, g.speed, G9 * 0.6, aim); const err = (2 + d * 0.012) * this.errK; aim.x += rnd(-err, err); aim.y += rnd(-err, err) * 0.6; aim.z += rnd(-err, err);
      const dir = aim.sub(mz).normalize(); this.shots.push({ type: 'bolt', p: mz.clone(), v: dir.multiplyScalar(g.speed), life: 4.5, dmg: g.dmg, grav: G9 * 0.6, from: mz.clone(), src: it });
      this.onShot?.('ballista', mz, d); return;
    }
    if (w.type === 'flak') {
      for (let i = 0; i < g.n; i++) { const t0 = i * 0.22; const tt = this.lead(mz, F.pos, F.vel, g.speed, 0, aim); const err = 10 + d * 0.03; aim.x += rnd(-err, err); aim.y += rnd(-err, err) * 0.6; aim.z += rnd(-err, err);
        const dist = mz.distanceTo(aim), dir = aim.clone().sub(mz).normalize(); this.shots.push({ type: 'shell', p: mz.clone(), v: dir.multiplyScalar(g.speed), life: dist / g.speed + t0, wait: t0, dmg: g.dmg, grav: 0, r: 0.3, from: mz.clone() }); }
      fx.muzzle(mz.x, mz.y, mz.z, aim.clone().sub(mz).normalize(), 1); this.onShot?.('flak', mz, d);
    }
  }
  /* the Dragonbane: a long glowing charge, then one huge shell. Each powder magazine burned slows it; with none left it falls silent */
  boss(it, w, g, mz, d, inRange, dt, time, hurt) {
    const B = this.bossState, city = this.city, F = this.flight;
    B.mags = city.targets.filter(t => t.magazine && !t.dead && !t.fire).length; B.silent = B.mags === 0;
    const want = Math.atan2(F.pos.x - it.x, F.pos.z - it.z) - Math.atan2(it.model.top[0], it.model.top[1]), dy = Math.atan2(Math.sin(want - it.yaw), Math.cos(want - it.yaw)); it.yaw += clamp(dy, -dt * 0.35, dt * 0.35); city.compose(it); it.set.dirty = true;
    if (B.silent || !inRange) { B.charge = Math.max(0, B.charge - dt); w.cool = Math.max(w.cool, 2); return; }
    w.cool -= dt;
    if (w.cool < g.tell) {
      if (B.charge === 0) this.onTell?.('dragonbane', mz, d);
      B.charge = clamp(1 - w.cool / g.tell, 0.001, 1);
      if (Math.random() < dt * 30) this.fx.add(mz.x + rnd(-2, 2), mz.y + 6 + rnd(-2, 2), mz.z + rnd(-2, 2), { life: 0.3, s0: 6 + B.charge * 14, s1: 2, kind: 4, col: [1.8, 0.7 + B.charge, 0.3, 0.8], drag: 0 });
    }
    if (w.cool <= 0) {
      const aim = new THREE.Vector3(); this.lead(mz, F.pos, F.vel, g.speed, G9, aim); const err = 6; aim.x += rnd(-err, err); aim.z += rnd(-err, err);
      const dir = aim.sub(mz).normalize(), from = mz.clone().addScaledVector(dir, 14); from.y += 8;
      this.shots.push({ type: 'great', p: from, v: dir.clone().multiplyScalar(g.speed), life: 9, dmg: g.dmg, grav: G9, r: 2.2, trail: 0 });
      this.fx.muzzle(from.x, from.y, from.z, dir, 5); this.fx.blast(from.x, from.y, from.z, 1.2, 0.5); this.onShot?.('dragonbane', mz, d);
      w.cool = g.reload[0] + (4 - B.mags) * 3.5; B.charge = 0;
    }
  }
  fly(dt, time, hurt) {
    const F = this.flight, P = F.pos, fx = this.fx, city = this.city; let nb = 0, ns = 0, nc = 0; const cp = this.chainGeo.attributes.position.array;
    const body = this.v.copy(P).addScaledVector(F.fwd, 2);
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]; if (s.wait > 0) { s.wait -= dt; continue; }
      s.life -= dt; s.v.y -= s.grav * dt; s.p.addScaledVector(s.v, dt);
      const dd = s.p.distanceTo(body); let done = s.life <= 0;
      if (s.type === 'shell') { if (done || dd < 9) { fx.flak(s.p.x, s.p.y, s.p.z); const k = clamp(1 - (dd - 12) / 22, 0, 1); if (k > 0) hurt(s.dmg * k, 'flak', s.p); this.onBurst?.(s.p, dd); done = true; } }
      else if (s.type === 'great') { s.trail += dt; if (s.trail > 0.03) { s.trail = 0; fx.trail(s.p.x, s.p.y, s.p.z, 5, 0.25); }
        const g = Math.max(city.terrain.surfaceAt(s.p.x, s.p.z), city.roofAt(s.p.x, s.p.z));
        if (dd < 16 || s.p.y < g || done) { fx.blast(s.p.x, Math.max(s.p.y, g + 2), s.p.z, 3.2, 0.08); const k = clamp(1 - (dd - 14) / 42, 0, 1); if (k > 0 && !F.dodging) hurt(s.dmg * k, 'great', s.p); else if (k > 0) hurt(s.dmg * k * 0.35, 'great', s.p); this.onBurst?.(s.p, dd, true); done = true; } }
      else {
        const hitR = s.type === 'arrow' ? 6.5 : 7.5;
        if (dd < hitR && !F.dodging) { hurt(s.dmg, s.type, s.p); if (s.type === 'bolt') this.hook = { src: s.src, t: 4.2, pulls: 0 }; done = true; }
        else if (dd < 26 && !s.whizzed) { s.whizzed = true; this.onNear?.(s.type, dd); }
        const g = city.terrain.surfaceAt(s.p.x, s.p.z);
        if (s.p.y < g) { if (s.type === 'ball') { if (g <= 0.01) fx.splash(s.p.x, s.p.z, 2.2); else fx.dust(s.p.x, g, s.p.z, 1.6); } done = true; }
        if (s.type === 'ball') { s.trail += dt; if (s.trail > 0.03) { s.trail = 0; fx.trail(s.p.x, s.p.y, s.p.z, 3.4, 0.2, 2.2); fx.add(s.p.x, s.p.y, s.p.z, { life: 0.13, s0: 13, s1: 7, kind: 4, col: [3.0, 1.2, 0.35, 1], drag: 0 }); } }
      }
      if (done) { this.shots.splice(i, 1); continue; }
      if (s.type === 'arrow' || s.type === 'bolt') { if (nb < 400) { const L = s.type === 'arrow' ? 4.2 : 8, T = s.type === 'arrow' ? 0.26 : 0.5; this.q.setFromUnitVectors(this.Z, this.s.copy(s.v).normalize()); this.m4.compose(s.p, this.q, this.s.set(T, T, L)); this.bars.setMatrixAt(nb++, this.m4); }
        if (s.type === 'bolt' && nc < 16) { cp.set([s.from.x, s.from.y, s.from.z, s.p.x, s.p.y, s.p.z], nc * 6); nc++; } }
      else if (ns < 96) { const r = s.r || 0.5; this.m4.compose(s.p, this.q.identity(), this.s.set(r, r, r)); this.balls.setMatrixAt(ns++, this.m4); }
    }
    /* hooked: the chain runs from the ballista to her chest and drags her down until she breaks it */
    if (this.hook) { const h = this.hook; h.t -= dt; F.hooked = 1; if (nc < 16) { cp.set([h.src.x, h.src.y + h.src.h * 0.8, h.src.z, body.x, body.y - 2, body.z], nc * 6); nc++; }
      if (h.t <= 0 || h.pulls >= 7 || h.src.dead || h.src.fire) { this.hook = null; F.hooked = 0; this.onUnhook?.(h.pulls >= 7); } }
    this.bars.count = nb; this.balls.count = ns; this.bars.instanceMatrix.needsUpdate = true; this.balls.instanceMatrix.needsUpdate = true;
    this.chainGeo.setDrawRange(0, nc * 2); this.chainGeo.attributes.position.needsUpdate = true;
  }
  pull() { if (this.hook) { this.hook.pulls++; return true; } return false; }
}
