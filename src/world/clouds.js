// A sky with depth: cumulus clouds built from hundreds of soft billows at real heights over the land, between the
// dragon and the photographed sky. They drift with the wind, are lit by the sun from its side (bright tops, grey
// bases, a silver edge toward the sun), hide behind mountains, and can be flown through: inside one the view goes white.
import * as THREE from 'three';
import { HAZE } from '../render/engine.js';
import { rng } from './models.js';

const COLS = 8, ROWS = 6;
export class Clouds {
  constructor(cap = 2400) {
    this.cap = cap; this.n = 0; this.P = new Float32Array(cap * 8);   /* x, y, z, size, rot, frame, height in cloud (0 base .. 1 top), side (-1..1 along the sun) */
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aA = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage); this.aB = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aA', this.aA); g.setAttribute('aB', this.aB);
    const t = new THREE.TextureLoader().load('/assets/fx/smoke_smoke.webp'); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    this.uniforms = { ...HAZE, tPuff: { value: t }, uSun: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.5, 0.6, 0.7) }, uHor: { value: new THREE.Color(0.7, 0.7, 0.7) }, uSunV: { value: new THREE.Vector3(0, 1, 0) }, uCover: { value: 1 }, uT: { value: 0 } };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`attribute vec4 aA, aB; varying vec2 vUv; varying vec4 vB; varying vec3 vWP; varying float vD;
        void main() { vUv = position.xy + 0.5; vB = aB; float c = cos(aB.x), s = sin(aB.x); vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          vec4 mv = viewMatrix * vec4(aA.xyz, 1.0); vD = -mv.z; mv.xy += q * aA.w; vWP = aA.xyz; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */`uniform sampler2D tPuff; uniform vec3 uSun, uAmb, uHor, uSunV; uniform float uCover; varying vec2 vUv; varying vec4 vB; varying vec3 vWP; varying float vD;
        uniform float uT; float ch(vec2 p) { vec3 k = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); k += dot(k, k.yzx + 33.33); return fract((k.x + k.y) * k.z); }
        float cn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(ch(i), ch(i + vec2(1.0, 0.0)), f.x), mix(ch(i + vec2(0.0, 1.0)), ch(i + vec2(1.0, 1.0)), f.x), f.y); }
        uniform vec3 uHazeCol, uHazeSun, uSunDirW; uniform float uHazeK, uHazeH, uHazeMax;
        void main() {
          float i = floor(vB.y); vec2 uv = (vec2(mod(i, ${COLS}.0), ${ROWS - 1}.0 - floor(i / ${COLS}.0)) + vUv * 0.96 + 0.02) / vec2(${COLS}.0, ${ROWS}.0);
          vec4 sm = texture2D(tPuff, uv);
          /* each puff's rim is torn by noise that slowly boils: with their own smooth round edges a cloud was a heap of cotton balls */
          vec2 q = vUv - 0.5; float sd = vB.x * 3.7 + vB.y, r = length(q) * 2.0, n = cn(q * 2.6 + sd + uT * 0.012) * 0.5 + cn(q * 6.1 - sd * 1.7 - uT * 0.02) * 0.3 + cn(q * 14.0 + sd * 0.6) * 0.2;
          float a = smoothstep(0.98, 0.12, r + (n - 0.5) * 1.25) * smoothstep(1.0, 0.82, r) * mix(0.75, 1.0, sm.a) * 0.72 * uCover;
          /* light: tops and the sun's side bright, bases and the far side blue-grey; the sprite's own shading gives the billows */
          float top = vB.z, side = vB.w * 0.5 + 0.5, lit = clamp(0.16 + top * 0.5 + side * 0.26 + (q.x * sin(vB.x) + q.y * cos(vB.x)) * 0.75 + (n - 0.5) * 0.7, 0.0, 1.0) * mix(0.7, 1.0, sm.r);
          vec3 col = mix(uAmb * 0.62 + uHor * 0.1, uSun * 0.62 + uAmb * 0.4, lit);
          vec3 v = normalize(vWP - cameraPosition); float toSun = pow(max(dot(v, uSunDirW), 0.0), 8.0); col += uSun * toSun * (1.0 - a) * 1.4 * a;   /* silver edges near the sun */
          a *= smoothstep(40.0, 260.0, vD);                                            /* melt away round the camera */
          float hz = min(1.0 - exp(-vD * uHazeK * 0.5), 0.75); col = mix(col, uHazeCol * 1.05, hz); a *= 1.0 - smoothstep(9000.0, 16000.0, vD);
          gl_FragColor = vec4(col * a, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.name = 'clouds';
    this.wind = new THREE.Vector2(5, 2); this.span = 16000; this.veil = 0; this.order = new Uint32Array(cap); this.key = new Float32Array(cap);
  }
  /* look: { cover 0..1, base (m), top (m), size } */
  build(ch, sky) {
    const L = Object.assign({ cover: 0.5, base: 520, top: 1050, size: 1 }, ch.clouds || {}), R = rng(ch.seed * 131 + 9), P = this.P, sd = sky.sunDir, sl = Math.hypot(sd.x, sd.z) || 1;
    let n = 0; const count = Math.round(46 * L.cover + 6);
    for (let c = 0; c < count && n < this.cap - 40; c++) {
      const cx = (R() - 0.5) * this.span, cz = (R() - 0.5) * this.span, W = (450 + R() * R() * 1300) * L.size, base = L.base + R() * (L.top - L.base) * 0.7, H = W * (0.22 + R() * 0.16), m = Math.round(18 + W / 34);   /* many small puffs: when one was as big as its cloud, every cloud came out a ball */
      for (let k = 0; k < m && n < this.cap; k++) {
        const a = R() * 6.283, rr = Math.sqrt(R()), ox = Math.cos(a) * rr * W * 0.5, oz = Math.sin(a) * rr * W * 0.32, centre = 1 - rr, up = Math.pow(R(), 1.6) * centre;
        const s = W * (0.11 + 0.15 * centre + R() * 0.07), o = n * 8;
        P[o] = cx + ox; P[o + 1] = base + up * H * 1.15 + s * 0.55;   /* flat underneath */ P[o + 2] = cz + oz; P[o + 3] = s * 1.9; P[o + 4] = R() * 6.283; P[o + 5] = 16 + Math.floor(R() * 12); P[o + 6] = Math.min(1, up * 1.1 + centre * 0.12); P[o + 7] = (ox * sd.x + oz * sd.z) / sl / (W * 0.5); n++;
      }
    }
    this.n = n; this.uniforms.uSun.value.copy(sky.sunColor).multiplyScalar(ch.night ? 0.25 : 1.05 * Math.max(0.35, sd.y * 1.6 + 0.35)); this.uniforms.uAmb.value.copy(sky.ambient).multiplyScalar(1.0); this.uniforms.uHor.value.copy(sky.horizon);
    this.uniforms.uCover.value = 1; this.wind.set(5 + R() * 3, 1.5 + R() * 2);
  }
  update(dt, camera) {
    const P = this.P, n = this.n, half = this.span / 2, cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, wx = this.wind.x * dt, wz = this.wind.y * dt;
    const f = camera.getWorldDirection(this._f || (this._f = new THREE.Vector3())); let veil = 0;
    for (let i = 0; i < n; i++) { const o = i * 8; P[o] += wx; P[o + 2] += wz;
      /* wrap round the camera so the sky never empties */
      if (P[o] - cx > half) P[o] -= this.span; else if (P[o] - cx < -half) P[o] += this.span; if (P[o + 2] - cz > half) P[o + 2] -= this.span; else if (P[o + 2] - cz < -half) P[o + 2] += this.span;
      const dx = P[o] - cx, dy = P[o + 1] - cy, dz = P[o + 2] - cz; this.key[i] = dx * f.x + dy * f.y + dz * f.z; this.order[i] = i;
      const d = Math.sqrt(dx * dx + dy * dy * 6 + dz * dz), r = P[o + 3] * 0.3; if (d < r) veil = Math.max(veil, 1 - d / r); }
    this.uniforms.uT.value += dt;
    this.veil += (veil - this.veil) * Math.min(1, dt * 3);
    const ord = this.order.subarray(0, n), key = this.key; ord.sort((a, b) => key[b] - key[a]);
    const A = this.aA.array, B = this.aB.array;
    for (let j = 0; j < n; j++) { const o = ord[j] * 8; A[j * 4] = P[o]; A[j * 4 + 1] = P[o + 1]; A[j * 4 + 2] = P[o + 2]; A[j * 4 + 3] = P[o + 3]; B[j * 4] = P[o + 4]; B[j * 4 + 1] = P[o + 5]; B[j * 4 + 2] = P[o + 6]; B[j * 4 + 3] = P[o + 7]; }
    this.aA.needsUpdate = this.aB.needsUpdate = true; this.mesh.geometry.instanceCount = n;
  }
}
