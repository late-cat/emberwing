// Flight: the rider looks where she wants to go (the mouse moves an aim direction), and Ashra turns to follow with
// the weight of a big animal: limited turn rates that build and ease, bank from the turn, speed traded against height.
// Arcade, never stalls. Units: metres, seconds, radians. Model forward is +Z.
import * as THREE from 'three';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export const TUNE = {
  cruise: 47, vMin: 18, vMaxLevel: 64, vMaxDive: 108, boost: 1.4,
  yawRate: 1.15, pitchRate: 0.9, rateAccel: 3.6,       /* rad/s, rad/s^2 */
  aimYawLead: 0.95, aimPitchLead: 0.7,                    /* how far the look may run ahead of the nose */
  bankPerYaw: 1.25, bankMax: 1.15, sens: 0.0022,
  staminaUse: 0.062, staminaGain: 0.09,   /* a full bar is 16 s of boost, some 1,350 m: the farthest two markers are 1,250 m apart */
};

export class Flight {
  constructor() {
    this.pos = new THREE.Vector3(0, 300, 0); this.yaw = 0; this.pitch = 0; this.roll = 0; this.speed = TUNE.cruise;
    this.yawV = 0; this.pitchV = 0; this.aimYaw = 0; this.aimPitch = 0;
    this.stamina = 1; this.flap = 0.5; this.fold = 0; this.brake = 0; this.boosting = false;
    this.rollSpin = 0; this.rollDir = 0; this.rollT = 0; this.rollCd = 0; this.slip = 0;
    this.keys = {}; this.fire = false; this.locked = false; this.invertY = false; this.sensK = 1;
    this.hooked = 0; this.stun = 0; this.auto = null; this.guard = true; this.rising = 0; this.guardT = 0; this.wild = null;
    this.quat = new THREE.Quaternion(); this.fwd = new THREE.Vector3(0, 0, 1); this.aimDir = new THREE.Vector3(0, 0, 1);
    this.vel = new THREE.Vector3(); this.g = 1; this.scrape = 0; this.speedK = 1; this.agl = 300; this.surge = 0; this.accel = new THREE.Vector3(); this._pv = new THREE.Vector3(); this.wingPhase = 0;
  }
  bind(el) {
    addEventListener('keydown', e => { if (e.repeat) return; this.keys[e.code] = true; this.onKey?.(e.code, true); });
    addEventListener('keyup', e => { this.keys[e.code] = false; this.onKey?.(e.code, false); });
    el.addEventListener('mousedown', e => { if (e.button === 0) this.fire = true; });
    addEventListener('mouseup', e => { if (e.button === 0) this.fire = false; });
    addEventListener('mousemove', e => { if (!this.locked) return; this.look(e.movementX, e.movementY); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; if (!this.locked) { this.fire = false; this.keys = {}; } this.onLock?.(this.locked); });
    addEventListener('blur', () => { this.keys = {}; this.fire = false; });
  }
  look(dx, dy) {
    const s = TUNE.sens * this.sensK;
    this.aimYaw -= dx * s; this.aimPitch += (this.invertY ? dy : -dy) * s;
  }
  place(x, y, z, yaw = 0, speed = TUNE.cruise) { this.pos.set(x, y, z); this.yaw = this.aimYaw = yaw; this.pitch = this.aimPitch = 0; this.roll = 0; this.yawV = this.pitchV = 0; this.speed = speed; this.stun = 0; this.hooked = 0; this.rising = 0; }
  barrel(dir) { if (this.rollCd > 0 || this.rollT > 0 || this.stamina < 0.12) return false; this.rollDir = dir; this.rollT = 0.95; this.rollCd = 1.6; this.stamina -= 0.12; this.onRoll?.(dir); return true; }
  get dodging() { return this.rollT > 0.15 && this.rollT < 0.85; }
  /* ground(x, z) -> height of whatever is solid there (land, water, roofs) */
  step(dt, ground, bounds = 3600) {
    const T = TUNE, k = this.keys;
    if (this.stun > 0) this.stun -= dt;
    /* the look can only run so far ahead of the nose */
    this.aimPitch = clamp(this.aimPitch, -1.25, 1.1);
    let ey = wrap(this.aimYaw - this.yaw), ep = this.aimPitch - this.pitch;
    if (Math.abs(ey) > T.aimYawLead) { this.aimYaw = this.yaw + Math.sign(ey) * T.aimYawLead; ey = Math.sign(ey) * T.aimYawLead; }
    if (Math.abs(ep) > T.aimPitchLead) { this.aimPitch = this.pitch + Math.sign(ep) * T.aimPitchLead; ep = Math.sign(ep) * T.aimPitchLead; }
    /* the valley's edge and the ceiling turn her back */
    const r = Math.hypot(this.pos.x, this.pos.z); this.edge = clamp((r - bounds) / 500, 0, 1);
    if (this.edge > 0) { const home = Math.atan2(-this.pos.x, -this.pos.z); this.aimYaw += wrap(home - this.aimYaw) * this.edge * dt * 1.6; }
    if (this.pos.y > 1150) this.aimPitch = Math.min(this.aimPitch, (1250 - this.pos.y) / 200);
    /* keys add to the mouse: W / S beat or flare; arrows steer too */
    const beat = (k.KeyW || k.ArrowUp) ? 1 : 0, flare = (k.KeyS || k.ArrowDown) ? 1 : 0;
    this.boosting = !!(k.ShiftLeft || k.ShiftRight) && this.stamina > 0.02 && !flare;
    this.stamina = clamp(this.stamina + (this.boosting ? -T.staminaUse : T.staminaGain * (this.pos.y > 0 ? 1 : 0)) * dt, 0, 1);
    const ctl = this.stun > 0 ? 0.25 : 1, slow = clamp((this.speed - T.vMin) / 14, 0.45, 1), fast = 1 - clamp((this.speed - 55) / 60, 0, 0.45);
    const wantY = clamp(ey * 2.4, -1, 1) * T.yawRate * slow * fast * ctl, wantP = clamp(ep * 2.6, -1, 1) * T.pitchRate * fast * ctl;
    /* Automatic rise (a setting): over open country she will not be flown into the ground. Fifteen times a second the pull-up
       is flown ahead of her: were she to haul back this instant, would she clear the trees? When the answer is no, she does it. */
    if (this.guard && this.stun <= 0 && this.hooked <= 0 && this.rollT <= 0) { this.guardT -= dt;
      if (this.guardT <= 0) { this.guardT = 1 / 30; if (!this.rising) { let x = this.pos.x, y = this.pos.y, z = this.pos.z, p = this.pitch, hit = false; const v = Math.max(this.speed, 30), h = 0.14; for (let i = 0; i < 17 && !hit; i++) { const c = Math.cos(p) * v * h; x += Math.sin(this.yaw) * c; z += Math.cos(this.yaw) * c; y += Math.sin(p) * v * h; if (i > 0) p = Math.min(0.95, p + 1.3 * h); if ((!this.wild || this.wild(x, z)) && y < ground(x, z) + 20) hit = true; } if (hit) { this.rising = 1; this.onRise?.(); } } }
    } else this.rising = 0;
    if (this.rising) { const gy = this.pos.y - ground(this.pos.x, this.pos.z); let up = 0.42;   /* as steep a climb as the slope ahead asks for */
      for (const t of [0.4, 0.8, 1.3, 1.9, 2.6]) { const d = Math.max(this.speed, 30) * t; up = Math.max(up, Math.atan2(ground(this.pos.x + Math.sin(this.yaw) * d, this.pos.z + Math.cos(this.yaw) * d) + 24 - this.pos.y, d) + 0.12); } up = Math.min(up, 1.1); this.aimPitch = Math.max(this.aimPitch, up); this.pitchV += ((this.pitch < up ? 1.75 : 0) - this.pitchV) * (1 - Math.exp(-dt * 16)); if (this.pitch > up * 0.8 && gy > 48 && up < 0.5) { this.rising = 0; this.aimPitch = 0.12; } }
    const acc = T.rateAccel * dt;
    this.yawV += clamp(wantY - this.yawV, -acc, acc); if (!this.rising) this.pitchV += clamp(wantP - this.pitchV, -acc * 1.2, acc * 1.2);
    if (this.hooked > 0) { this.pitchV = Math.min(this.pitchV, -0.12); }
    this.yaw = wrap(this.yaw + this.yawV * dt); this.pitch = clamp(this.pitch + this.pitchV * dt, -1.3, 1.15);
    /* speed: thrust from the wings, drag, and gravity along the path */
    const vTop = (this.boosting ? T.vMaxLevel * T.boost : beat ? T.vMaxLevel : T.cruise);
    let thrust = (vTop - this.speed) * (beat || this.boosting ? 0.55 : 0.28);
    if (flare) thrust = (T.vMin - this.speed) * 1.3;
    if (this.hooked > 0) thrust = (T.vMin * 0.7 - this.speed) * 2.2;
    const grav = -9.8 * Math.sin(this.pitch) * (this.pitch < 0 ? 1.25 : 0.95);
    /* each downstroke shoves her forward and up: speed comes in pulses, not as a steady push */
    const beatK = Math.max(0, Math.cos(this.wingPhase)) ** 2 * this.flap * (1 - this.fold);
    this.surge = beatK;
    this.speed = clamp(this.speed + (thrust * (0.55 + beatK * 1.5) + grav) * dt, T.vMin * 0.6, T.vMaxDive);
    this.brake += ((flare ? 1 : 0) - this.brake) * (1 - Math.exp(-dt * 5));
    /* wings: fold in a fast steep dive, beat hard when climbing, slow, or asked to; glide when quick and level */
    const diving = clamp((-this.pitch - 0.35) / 0.5, 0, 1) * clamp((this.speed - 48) / 14, 0, 1);
    this.fold += ((flare ? 0 : diving) - this.fold) * (1 - Math.exp(-dt * 3));
    const effort = clamp(0.32 + (beat ? 0.4 : 0) + (this.boosting ? 0.5 : 0) + clamp(this.pitch * 1.4, -0.3, 0.6) + clamp((T.cruise - this.speed) / 30, -0.25, 0.4) + flare * 0.5, 0.06, 1);
    this.flap += (effort - this.flap) * (1 - Math.exp(-dt * 2.5));
    /* bank follows the turn; a barrel roll spins through and slides sideways */
    let bank = clamp(this.yawV * T.bankPerYaw * (0.6 + this.speed / 70), -T.bankMax, T.bankMax);
    if (this.rollT > 0) { this.rollT -= dt; const u = 1 - clamp(this.rollT / 0.95, 0, 1), e = u * u * (3 - 2 * u); this.rollSpin = -this.rollDir * e * Math.PI * 2; this.slip = this.rollDir * Math.sin(u * Math.PI) * 26; if (this.rollT <= 0) { this.rollSpin = 0; this.slip = 0; } }
    if (this.rollCd > 0) this.rollCd -= dt;
    this.roll += (bank - this.roll) * (1 - Math.exp(-dt * 4.0));   /* quicker into the bank: she throws herself into a turn */
    /* move */
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.fwd.set(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    this.vel.copy(this.fwd).multiplyScalar(this.speed);
    if (this.slip) { this.vel.x += Math.cos(this.yaw) * -this.slip; this.vel.z += -Math.sin(this.yaw) * -this.slip; }
    if (this.hooked > 0) this.vel.y -= 14;
    this.vel.y += (beatK - 0.3) * 2.6 * this.flap;
    this.accel.copy(this.vel).sub(this._pv).multiplyScalar(1 / Math.max(dt, 1e-4)); this._pv.copy(this.vel);
    this.pos.addScaledVector(this.vel, dt);
    /* the ground is solid: a touch scrapes and throws her back up */
    const gh = ground(this.pos.x, this.pos.z), ahead = ground(this.pos.x + this.fwd.x * this.speed * 0.6, this.pos.z + this.fwd.z * this.speed * 0.6), clear = 7;
    this.agl = this.pos.y - gh; this.scrape = 0;
    if (this.pos.y < gh + clear) {
      const pen = gh + clear - this.pos.y; this.pos.y = gh + clear;
      this.scrape = clamp((Math.max(0, -this.vel.y) + this.speed * 0.15) / 30, 0.1, 1); this.onScrape?.(this.scrape, pen);
      this.pitch = Math.max(this.pitch, 0.18); this.aimPitch = Math.max(this.aimPitch, 0.3); this.pitchV = Math.max(this.pitchV, 0.5); this.speed = Math.max(T.vMin, this.speed * 0.8);
    } else if (this.guard && this.pos.y < ahead + clear + 6 && this.pitch < 0.25) {
      /* rising ground ahead: she lifts her nose by herself (the rider is not flown into a hillside) */
      this.pitchV += (0.9 - this.pitchV) * (1 - Math.exp(-dt * 6)); this.aimPitch = Math.max(this.aimPitch, this.pitch);
    }
    this.aimDir.set(Math.sin(this.aimYaw) * Math.cos(this.aimPitch), Math.sin(this.aimPitch), Math.cos(this.aimYaw) * Math.cos(this.aimPitch));
    this.quat.setFromEuler(E.set(-this.pitch, this.yaw, -(this.roll + this.rollSpin), 'YXZ'));
    this.speedK = clamp((this.speed - T.cruise) / (T.vMaxDive - T.cruise), 0, 1);
  }
}
const E = new THREE.Euler();
