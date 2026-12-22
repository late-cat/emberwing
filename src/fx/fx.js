// Fire, smoke, sparks: one pool of camera-facing sprites drawn in one call, sorted far to near. The sprites are
// frames of real simulations (tools/blender/fire_sim.py): a ball of fire that swells and burns out into smoke, a rolling
// smoke billow, a standing flame. Each is lit by the sun and sky (smoke) or by itself (fire, HDR, so it blooms).
// Output is premultiplied: fire adds light, smoke covers.
import * as THREE from 'three';
import { HAZE } from '../render/engine.js';

const COLS = 8, ROWS = 6, FRAMES = 48;
const KIND = { PUFF: 0, SMOKE: 1, FLAME: 2, SPARK: 3, GLOW: 4, STREAK: 5, JET: 6, BLAZE: 7, CHIP: 8 };
const LAST = [15.5, 29, 31, 0, 0, 0], FILL = [2.0, 1.3, 1.5, 1, 1, 1];
const TL = new THREE.TextureLoader();
const tex = (n, srgb) => { const t = TL.load(`/assets/fx/${n}.webp`); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 2; return t; };
const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

export class FX {
  constructor(cap = 6000) {
    this.cap = cap; this.n = 0; const N = cap;
    /* simulation state */
    this.p = new Float32Array(N * 3); this.v = new Float32Array(N * 3); this.age = new Float32Array(N); this.life = new Float32Array(N);
    this.s0 = new Float32Array(N); this.s1 = new Float32Array(N); this.rot = new Float32Array(N); this.rv = new Float32Array(N); this.kind = new Uint8Array(N);
    this.col = new Float32Array(N * 4); this.drag = new Float32Array(N); this.buoy = new Float32Array(N); this.f0 = new Float32Array(N); this.f1 = new Float32Array(N); this.grav = new Float32Array(N);
    this.order = new Uint32Array(N); this.depth = new Float32Array(N);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const A = (name, n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(N * n), n); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.aPos = A('aPos', 4); this.aCol = A('aCol', 4); this.aMisc = A('aMisc', 4);   /* pos + size; colour + alpha; frame, kind, rotation, stretch */
    this.uniforms = {
      ...HAZE, tPuffF: { value: tex('puff_fire', true) }, tPuffS: { value: tex('puff_smoke', false) }, tSmoke: { value: tex('smoke_smoke', false) }, tFlame: { value: tex('flame_fire', true) },
      uSun: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.4, 0.45, 0.5) }, uFlip: { value: 1 }, uTime: { value: 0 }, uFireK: { value: 3.4 }, uFireTint: { value: new THREE.Vector3(1, 1, 1) }, uTintK: { value: 0 },
    };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`
        attribute vec4 aPos, aCol, aMisc; varying vec2 vUv; varying vec4 vCol; varying vec3 vWP; varying vec4 vMisc; varying float vSz; uniform float uFlip;
        void main() {
          vCol = aCol; vMisc = aMisc; vSz = aPos.w; vUv = position.xy + 0.5; if (aMisc.y < 2.5) vUv.x = uFlip > 0.0 ? vUv.x : 1.0 - vUv.x;
          float c = cos(aMisc.z), s = sin(aMisc.z); vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
          if (aMisc.y > 1.5 && aMisc.y < 2.5) q = position.xy * vec2(0.5 + 0.55 * fract(aMisc.z * 1.7), 1.0) + vec2(0.0, 0.42);   /* flames stand upright on their base */
          vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
          if (aMisc.y > 4.5 && aMisc.y < 6.5) {   /* streak: the colour slot carries its world direction and length; width in aPos.w */
            vec3 ax = (viewMatrix * vec4(aCol.xyz, 0.0)).xyz, side = normalize(cross(ax, mv.xyz) + 1e-5) * aPos.w;
            mv.xyz += ax * (aMisc.y > 5.5 ? position.x + 0.5 : position.x) + side * position.y; vCol = vec4(1.0, 1.0, 1.0, aCol.a);
          } else if (aMisc.y > 1.5 && aMisc.y < 2.5) { vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz; mv.xyz += (vec3(1.0, 0.0, 0.0) * q.x + up * q.y) * aPos.w; }
          else mv.xy += q * aPos.w;
          vWP = (inverse(viewMatrix) * mv).xyz; gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        #define USE_FOG
        uniform sampler2D tPuffF, tPuffS, tSmoke, tFlame; uniform vec3 uSun, uAmb, uFireTint; uniform float uFireK, uTintK, uTime;
        vec3 tintF(vec3 f) { return mix(f, vec3(dot(f, vec3(0.45, 0.45, 0.1))) * uFireTint, uTintK); }
        varying vec2 vUv; varying vec4 vCol; varying vec3 vWP; varying vec4 vMisc; varying float vSz; vec3 vHazeP;
        float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float vn2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
        /* the simulated puffs are round balls: wear the rim away with noise that turns with the sprite, so smoke is ragged and soft */
        float wisp(float a) { vec2 q = vUv - 0.5; float r = length(q) * 2.0, n = vn2(q * 2.6 + vMisc.z * 3.0) * 0.6 + vn2(q * 6.3 - vMisc.z * 2.0) * 0.4; return smoothstep(0.05, 0.9, a * 1.2) * smoothstep(1.0, 0.25, r + (n - 0.45) * 0.95); }
        uniform vec3 uHazeCol, uHazeSun, uSunDirW; uniform float uHazeK, uHazeH, uHazeMax, uFogLow;
        float hazeK(vec3 wp) { vec3 v = wp - cameraPosition; float d = length(v); v /= max(d, 1e-3); float a = uHazeH, y0 = max(cameraPosition.y, 0.0), dy = v.y * d;
          float od = uHazeK * exp(-a * y0) * d * (abs(dy) > 1.0 ? (1.0 - exp(-a * dy)) / (a * dy) : 1.0); return min(1.0 - exp(-od), uHazeMax); }
        /* Fire is coloured by how hot it is, not by one tint: deep red where it is thin and cooling, orange, yellow, and white
           only in the dense heart. Each sprite also carries its own boiling turbulence, and fire covers what is behind it
           (it is not simply added), so a thick jet keeps its tongues and filaments instead of piling up to a white bar. */
        vec3 ramp(float t) { t = clamp(t, 0.0, 1.4); vec3 c = mix(vec3(0.85, 0.17, 0.01), vec3(1.0, 0.3, 0.025), smoothstep(0.0, 0.34, t)); c = mix(c, vec3(1.0, 0.64, 0.14), smoothstep(0.3, 0.68, t)); return mix(c, vec3(1.0, 0.93, 0.7), smoothstep(0.68, 1.1, t)); }
        float fbm2(vec2 p) { return vn2(p) * 0.55 + vn2(p * 2.3 + 7.1) * 0.3 + vn2(p * 5.1 + 3.3) * 0.15; }
        vec2 cell(float f, vec2 uv) { float i = clamp(floor(f), 0.0, ${FRAMES - 1}.0); return (vec2(mod(i, ${COLS}.0), ${ROWS - 1}.0 - floor(i / ${COLS}.0)) + uv * 0.98 + 0.01) / vec2(${COLS}.0, ${ROWS}.0); }
        vec4 fbu(sampler2D t, float f, vec2 uv) { return mix(texture2D(t, cell(f, uv)), texture2D(t, cell(f + 1.0, uv)), fract(f)); }
        vec4 fb(sampler2D t, float f) { return fbu(t, f, vUv); }
        void main() {
          float k = vMisc.y, f = vMisc.x; vec3 rgb = vec3(0.0); float a = 0.0; float hz = hazeK(vWP);
          if (k < 0.5) {            /* ball of fire burning out into dark smoke */
            vec3 ft = fb(tPuffF, f).rgb; vec4 sm = fb(tPuffS, f); float lum = max(ft.r, max(ft.g, ft.b)), sd = vMisc.z;
            vec2 q = vUv - 0.5; float n = fbm2(q * 5.5 + vec2(sd * 3.1, sd * 1.7 - uTime * 1.7)), n2 = vn2(q * 14.0 + vec2(sd * 5.0, -uTime * 3.4));
            float heat = pow(lum, 1.3) * (0.5 + 1.0 * n + 0.3 * (n2 - 0.5)) * (1.15 - 0.7 * f / 15.5);     /* white only in the dense heart; a ball reddens as it ages */
            heat *= 0.82; float fa = smoothstep(0.0, 0.85, heat) * 0.85 * min(vCol.a * 1.5, 1.0) * smoothstep(1.0, 0.5, length(q) * 2.0);   /* soft: thin, cool fire is nearly clear, so nothing is outlined */
            float sa = wisp(sm.a) * vCol.a * 0.7 * smoothstep(3.5, 10.0, f);                                      /* soot comes as it burns out */
            rgb = sm.rgb * (uAmb + uSun * 0.5) * 0.16 * sa * (1.0 - fa) + tintF(ramp(heat)) * (0.3 + 0.95 * heat) * uFireK * 0.44 * fa * vCol.rgb; a = fa + sa * (1.0 - fa);
          } else if (k < 1.5) {     /* smoke: the sprite's own shading lit by sun and sky, tinted (white steam to black soot) */
            /* drawn, not filmed: a torn body, lit from above, with folds in it (the filmed balls always showed their round rim) */
            vec2 q = vUv - 0.5; float sd = vMisc.z, r = length(q) * 2.0, y = q.x * sin(sd) + q.y * cos(sd), n1 = vn2(q * 2.1 + sd * 3.0), n2 = vn2(q * 4.9 - sd * 2.0), n3 = vn2(q * 11.0 + sd), n = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;
            float lit = clamp(0.42 + y * 0.85 + (n2 - 0.5) * 0.95 + (n3 - 0.5) * 0.45, 0.0, 1.0);
            a = smoothstep(1.0, 0.2, r + (n - 0.47) * 1.45) * smoothstep(1.0, 0.8, r) * vCol.a; vec3 li = uAmb * 0.6 + uSun * 0.34 * lit; li = mix(li, vec3(dot(li, vec3(0.3, 0.5, 0.2))) * vec3(0.98, 1.0, 1.05), 0.8);
            rgb = (vCol.rgb * 0.91 + 0.09) * li * (0.62 + 0.62 * lit) * a;   /* soot is grey: the low sun had made it olive */
            rgb += vec3(1.0, 0.42, 0.12) * vMisc.w * a * smoothstep(0.1, -0.5, y) * 0.16;   /* (a strong red glow on black smoke made maroon balls) */   /* fire light from below on the column's foot */
          } else if (k < 2.5) {     /* a flame rooted on what it burns: full and hot at its foot, torn into tongues as it climbs (the filmed-looking sheet
                                       used before had an empty margin under it, so each flame hung a little above its roof like a candle) */
            float h = vUv.y, sd = vMisc.z, x = vUv.x - 0.5; vec2 q = vec2(x * 3.2 + sd * 5.0, h * 2.3 - uTime * 1.9 + sd * 7.0);
            float n = vn2(q) * 0.62 + vn2(q * 2.5 + 4.0) * 0.38, n2 = vn2(vec2(x * 9.0 - sd * 3.0, h * 5.0 - uTime * 3.7));
            float w = mix(0.46, 0.1, pow(h, 0.75)) * smoothstep(-0.06, 0.26, h + (n2 - 0.5) * 0.12), d = abs(x + (n - 0.5) * 0.75 * h) / w;
            float body = smoothstep(1.0, 0.1, d + (n2 - 0.5) * 0.5) * smoothstep(0.0, 0.16, h) * smoothstep(1.0, 0.35, h + (n - 0.5) * 0.9);
            float heat = body * (1.08 - 0.72 * h) * (0.55 + 0.8 * n), fa = smoothstep(0.06, 0.6, heat) * 0.85 * vCol.a;
            vec3 fc = ramp(heat); if (vCol.b > 0.75) fc = tintF(fc);
            rgb = fc * (0.3 + 0.95 * heat) * uFireK * 0.44 * fa; a = fa * 0.72;
          } else if (k > 7.5) {     /* debris: a tumbling chip of tile, timber or earth, dark against the fire, its hot edge glowing */
            vec2 q = vUv - 0.5; float r = max(abs(q.x) * 1.5, abs(q.y)) * 2.0 + (vn2(q * 6.0 + vMisc.z) - 0.5) * 0.5;
            a = smoothstep(0.95, 0.8, r) * vCol.a; rgb = (vCol.rgb * (uAmb * 0.7 + uSun * 0.35) + vec3(1.0, 0.32, 0.05) * vMisc.w * smoothstep(0.3, 0.9, r) * 1.6) * a;
          } else if (k > 6.5) {     /* blaze: living fire with no drawn outline. A soft body torn by turbulence that boils outward; it is
                                       born white-yellow, cools through orange to red as it ages, and ends as soot. vCol: r heat, g soot */
            float u = f, sd = vMisc.z; vec2 q = vUv - 0.5; float r = length(q) * 2.0;
            float n = fbm2(q * 3.4 + vec2(sd * 3.1, sd * 1.7 - uTime * 1.4)), n2 = vn2(q * 9.5 + vec2(sd * 5.0, -uTime * 3.2));
            float body = smoothstep(1.0, 0.05, r + (n - 0.5) * (0.4 + 0.95 * u) + (n2 - 0.5) * (0.12 + 0.3 * u));
            float heat = body * vCol.r * (1.3 - 1.22 * u) * (0.5 + 0.95 * n);
            float fa = smoothstep(0.16, 0.62, heat) * vCol.a, sa = body * body * vCol.g * smoothstep(0.5, 0.95, u) * vCol.a * 0.42;   /* fire that has cooled goes out: left faintly red it piled up into a maroon veil */
            rgb = tintF(ramp(heat)) * (0.3 + 0.95 * heat) * uFireK * 0.46 * fa + vec3(0.11, 0.1, 0.095) * (uAmb + uSun * 0.4) * sa * (1.0 - fa); a = fa * mix(0.5, 0.88, smoothstep(0.0, 0.3, u)) * (vCol.b > 1.5 ? 0.6 : 1.0) + sa * (1.0 - fa);   /* young fire mostly adds: the hot core runs together in one bright mass instead of showing each puff's orange outline */
          } else if (k > 5.5) {     /* a tongue of the jet: the flame sheet laid along its flight, root behind and tip leading */
            vec3 ft = fbu(tFlame, f, vec2(vUv.y, vUv.x * 0.92 + 0.04)).rgb; float l = max(ft.r, ft.g), y = abs(vUv.y - 0.5) * 2.0;
            float e = smoothstep(0.0, 0.06, vUv.x) * smoothstep(0.0, 0.35, 1.0 - vUv.x) * smoothstep(0.0, 0.3, 1.0 - y);
            /* filaments racing out along the tongue, a white-hot spine, cooler and redder toward its tip and its edges */
            float n = fbm2(vec2(vUv.x * 7.5 - uTime * 7.0 + vMisc.z * 5.0, vUv.y * 4.2 + vMisc.z * 9.0)), n2 = vn2(vec2(vUv.x * 22.0 - uTime * 15.0, vUv.y * 9.0 + vMisc.z * 3.0));
            float spine = exp(-y * y * 6.5) * (1.0 - vUv.x * 0.8);
            float wide = smoothstep(1.4, 6.0, vSz);   /* broad tongues are flame, not the white heart */
            float heat = (l * mix(0.85, 1.25, wide) + spine * mix(0.95, 0.3, wide)) * (0.45 + 0.9 * n + 0.3 * (n2 - 0.5)) * (1.2 - vUv.x * 0.55) * mix(1.0, 0.62, wide) * 0.7;
            float fa = smoothstep(0.0, 0.8, heat) * 0.88 * e * vCol.a;
            rgb = tintF(ramp(heat)) * (0.3 + 1.0 * heat) * uFireK * 0.5 * fa; a = fa * 0.8;
          } else if (k > 4.5) {     /* streak of mist rushing past */
            float e = (1.0 - abs(vUv.y - 0.5) * 2.0) * smoothstep(0.0, 0.25, vUv.x) * smoothstep(0.0, 0.25, 1.0 - vUv.x);
            a = e * vCol.a; rgb = (uAmb * 0.9 + uSun * 0.35) * a;
          } else {                  /* spark, ember, glow */
            vec2 q = vUv - 0.5; float d = dot(q, q) * 4.0; float core = k < 3.5 ? smoothstep(1.0, 0.0, d) * smoothstep(1.0, 0.2, d) : exp(-d * 4.0) * smoothstep(1.0, 0.5, d);   /* a glow dies before the edge of its card: a bright one showed as a square */
            rgb = vCol.rgb * vCol.a * core * (k < 3.5 ? uFireK * 1.6 : 1.0);
          }
          float dC = distance(vWP, cameraPosition), nearF = k > 4.5 ? smoothstep(1.5, 8.0, dC) : smoothstep(3.0, 16.0, dC); if (k < 1.5) nearF *= smoothstep(vSz * 0.12, vSz * 0.75, dC); rgb *= nearF; a *= nearF;
          rgb = mix(rgb, uHazeCol * a, hz * (k < 1.5 ? 1.0 : 0.4));
          gl_FragColor = vec4(rgb, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.name = 'fx';
    this.wind = new THREE.Vector3(3.5, 0, 1.5); this.emitters = new Set(); this.columns = 0; this.fires = []; this._p = new THREE.Vector3(); this._n = new THREE.Vector3();
    /* the fire's own light on whatever it reaches: neck and wings, walls, the ground it lands on */
    this.light = new THREE.PointLight(0xff7a2c, 0, 190, 2); this.lightK = 0;
    this.light2 = new THREE.PointLight(0xff8f3c, 0, 20, 2);   /* at her mouth: jaw, neck, the underside of the wings */
  }
  setSky(sky, ch) { this.uniforms.uSun.value.copy(sky.sunColor).multiplyScalar(ch.night ? 0.3 : 2.4); this.uniforms.uAmb.value.copy(sky.ambient).multiplyScalar(1.0); this.sunDir = sky.sunDir; }
  clear() { this.n = 0; this.emitters.clear(); this.fires.length = 0; }
  /* one particle. o: { v:[x,y,z], life, s0, s1, kind, col:[r,g,b,a], drag, buoy, grav, rot, rv, f0, f1, glow } */
  add(x, y, z, o) {
    let i = this.n; if (i >= this.cap) { i = Math.floor(Math.random() * this.cap); } else this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z; const v = o.v || [0, 0, 0]; this.v[i * 3] = v[0]; this.v[i * 3 + 1] = v[1]; this.v[i * 3 + 2] = v[2];
    this.age[i] = 0; this.life[i] = o.life || 1; this.s0[i] = o.s0 || 1; this.s1[i] = o.s1 ?? this.s0[i]; this.rot[i] = o.rot ?? rnd(6.28); this.rv[i] = o.rv ?? 0; this.kind[i] = o.kind ?? 0;
    const c = o.col || [1, 1, 1, 1]; this.col[i * 4] = c[0]; this.col[i * 4 + 1] = c[1]; this.col[i * 4 + 2] = c[2]; this.col[i * 4 + 3] = c[3];
    this.drag[i] = o.drag ?? 0.5; this.buoy[i] = o.buoy ?? 0; this.grav[i] = o.grav ?? 0; this.f0[i] = o.f0 ?? 0; this.f1[i] = o.f1 ?? (FRAMES - 2); this.depth[i] = o.glow || 0;
    /* the usable part of each sheet (later frames run into the simulation's walls), and how much of its cell the subject fills */
    const k = this.kind[i], lim = LAST[k]; if (lim) { const sc = lim / (FRAMES - 2); this.f0[i] *= sc; this.f1[i] = Math.min(lim, this.f1[i] * sc); this.s0[i] *= FILL[k]; this.s1[i] *= FILL[k]; }
    return i;
  }
  // ---------- recipes
  /* Dragon fire: one living cone. It leaves her lips as a thin white-hot stream, widens steadily, and its edges tear and
     boil; it cools from white-yellow through orange to red along its length and ends in soot. `ramp` 0..1 is the build-up:
     a bright ball at the lips that grows into the full throw in a third of a second. The fire keeps the velocity it was
     born with, so the jet bends and trails when her head sweeps.
     Every particle is born one frame's travel BEHIND where it should first be seen (the pool moves it by v * dt before it
     is drawn), so the fire starts at the mouth at any frame rate: at 25 fps the fast ones used to appear 7 m out. */
  breath(o, d, vel, dt, power = 1, ramp = 1) {
    const R = ramp, far = 0.32 + 0.68 * R, sad = this.saddle ? this.sadK ?? 1 : 0;   /* from the saddle the jet is seen down its length: cooler, darker between its tongues, and flung wider, or it reads as a flat yellow disc */
    /* the lips move between frames (fast, as the head is thrown forward): births are spread along the way they came, or a
       frame's worth of fire hangs off as a stream of its own */
    const last = this._o || (this._o = { p: new THREE.Vector3(), t: -1 }), now = this.uniforms.uTime.value, go = now - last.t < 0.12, bx = go ? last.p.x + vel.x * dt - o.x : 0, by = go ? last.p.y + vel.y * dt - o.y : 0, bz = go ? last.p.z + vel.z * dt - o.z : 0; last.p.copy(o); last.t = now;
    /* the body of the cone */
    for (let i = 0, n = Math.max(9, Math.ceil(dt * 360 * power * (0.35 + 0.65 * R))); i < n; i++) { const sp = (212 + rnd(42)) * (0.86 + 0.14 * R), j = 0.05, t = (i + rnd()) / n * dt - dt, b = -t / dt;   /* (evenly spread over the frame: no gaps at a low frame rate) */
      const vx = d.x * sp + vel.x + rnd(-1, 1) * sp * j, vy = d.y * sp + vel.y + rnd(-1, 1) * sp * j, vz = d.z * sp + vel.z + rnd(-1, 1) * sp * j;
      this.add(o.x + bx * b + vx * t, o.y + by * b + vy * t, o.z + bz * b + vz * t, { v: [vx, vy, vz], life: rnd(1.15, 1.6) * far, s0: rnd(0.8, 1.05), s1: rnd(17, 27) * far, kind: KIND.BLAZE, col: [rnd(0.74, 0.98) - sad * rnd(0.04, 0.3), 0.55, 1, 0.9], drag: 0.62, grav: 4, f0: 0, f1: 1, rv: rnd(-1.6, 1.6) }); }
    /* the crown: fire torn off the jet's shoulders and flung wide before it dies. From the side it roughens the cone; from the
       saddle, looking down the jet, it is most of what is seen: tongues leaping out past her horns all round the core */
    for (let i = 0, n = Math.ceil(dt * 120 * power * R * (0.7 + sad * 1.7)); i < n; i++) { const a = rnd(6.283), w = rnd(0.1, 0.27 + sad * 0.12), sp = rnd(95, 165), t = rnd(dt) - dt, b = -t / dt; const ux = d.z, uz = -d.x, ul = Math.hypot(ux, uz) || 1, cx = Math.cos(a) * w, cy = Math.sin(a) * w, vx = (d.x + ux / ul * cx - d.y * d.x * cy) * sp + vel.x, vy = (d.y + cy * ul) * sp + vel.y, vz = (d.z + uz / ul * cx - d.y * d.z * cy) * sp + vel.z;
      if (i % 3 === 0 && !sad) { /* (end-on, tongues are little blocks) */ const len = rnd(7, 15), q = 1 / Math.hypot(vx - vel.x, vy - vel.y, vz - vel.z); this.add(o.x + bx * b + vx * t, o.y + by * b + vy * t, o.z + bz * b + vz * t, { v: [vx, vy, vz], life: rnd(0.28, 0.52), s0: rnd(0.8, 1.2), s1: rnd(4, 7.5), kind: KIND.JET, col: [(vx - vel.x) * q * len, (vy - vel.y) * q * len, (vz - vel.z) * q * len, 0.62], drag: 1.2, f0: rnd(0, 10), f1: rnd(20, 30) }); }
      else this.add(o.x + bx * b + vx * t, o.y + by * b + vy * t, o.z + bz * b + vz * t, { v: [vx, vy, vz], life: rnd(0.35, 0.72) * (1 + sad * 0.3), s0: rnd(0.7, 1.1), s1: rnd(6, 11) * (1 + sad * 0.3), kind: KIND.BLAZE, col: [rnd(0.5, 0.78) + sad * 0.12, 0.25, 1, 0.85], drag: 1.5, grav: -5, f0: 0.12 + sad * rnd(0.06, 0.3), f1: 1, rv: rnd(-2.2, 2.2) }); }
    /* its hot heart: a few long tongues inside the first third, which give the throw its direction */
    for (let i = 0, nj = Math.ceil(dt * 20 * power * R); i < nj; i++) { const sp = 150 + rnd(50), len = rnd(8, 15), t = rnd(dt) - dt, jx = rnd(-0.02, 0.02), jy = rnd(-0.02, 0.02), jz = rnd(-0.02, 0.02), dx = d.x + jx, dy = d.y + jy, dz = d.z + jz, vx = dx * sp + vel.x, vy = dy * sp + vel.y, vz = dz * sp + vel.z;
      this.add(o.x + vx * t, o.y + vy * t, o.z + vz * t, { v: [vx, vy, vz], life: rnd(0.22, 0.36), s0: rnd(0.5, 0.7), s1: rnd(2.4, 3.4), kind: KIND.JET, col: [dx * len, dy * len, dz * len, 0.6], drag: 0.45, f0: rnd(0, 10), f1: rnd(20, 30) }); }
    /* broad tongues that streak the cone lengthwise */
    for (let i = 0, nw = Math.ceil(dt * 28 * power * R); i < nw; i++) { const sp = 112 + rnd(46), len = rnd(12, 22), t = rnd(dt) - dt, j = 0.05, dx = d.x + rnd(-j, j), dy = d.y + rnd(-j, j), dz = d.z + rnd(-j, j), vx = dx * sp + vel.x, vy = dy * sp + vel.y, vz = dz * sp + vel.z;
      this.add(o.x + vx * t, o.y + vy * t, o.z + vz * t, { v: [vx, vy, vz], life: rnd(0.45, 0.8), s0: rnd(0.7, 1.0), s1: rnd(7, 11), kind: KIND.JET, col: [dx * len, dy * len, dz * len, 0.55], drag: 0.75, f0: rnd(0, 10), f1: rnd(20, 30) }); }
    /* the root, between her jaws: small, white-hot, slow, there from the first instant (the ball the jet grows out of) */
    for (let i = 0, nr = Math.ceil(dt * 90 * power); i < nr; i++) { const sp = rnd(22, 58) * (0.5 + 0.5 * R), j = 0.07, t = rnd(dt) - dt, vx = d.x * sp + vel.x + rnd(-1, 1) * sp * j, vy = d.y * sp + vel.y + rnd(-1, 1) * sp * j, vz = d.z * sp + vel.z + rnd(-1, 1) * sp * j;
      this.add(o.x + vx * t, o.y + vy * t, o.z + vz * t, { v: [vx, vy, vz], life: rnd(0.2, 0.34), s0: rnd(0.4, 0.55), s1: rnd(1.8, 3.0), kind: KIND.BLAZE, col: [1.6, 0, 1, 1], drag: 0.4, f0: 0, f1: 0.55, rv: rnd(-2, 2) }); }
    for (let i = 0, ns = Math.ceil(dt * 55 * power * R); i < ns; i++) { const sp = rnd(70, 150), j = 0.13, t = rnd(dt) - dt, vx = d.x * sp + vel.x + rnd(-1, 1) * sp * j, vy = d.y * sp + vel.y + rnd(-1, 1) * sp * j, vz = d.z * sp + vel.z + rnd(-1, 1) * sp * j; this.add(o.x + vx * t, o.y + vy * t, o.z + vz * t, { v: [vx, vy, vz], life: rnd(0.5, 1.3), s0: rnd(0.35, 0.7), s1: 0.15, kind: KIND.SPARK, col: [1, rnd(0.5, 0.7), 0.16, 1], drag: 0.9, grav: 7 }); }
  }
  /* The core: white-hot fire standing in the mouth, from the throat out between the jaws and on into the first metres of
     the jet. It is laid afresh along that line every frame and rides with her head, so it is whole at any frame rate and
     never drifts off her face. There is no halo picture: the glow round it is the light of the core itself, bloomed.
     k 0..1: how strong (it kindles deep in the throat while she draws back) */
  maw(throat, lips, d, vel, dt, k = 1, out = 7) {
    const put = (x, y, z, s, h) => this.add(x - vel.x * dt + rnd(-1, 1) * s * 0.12, y - vel.y * dt + rnd(-1, 1) * s * 0.12, z - vel.z * dt + rnd(-1, 1) * s * 0.12, { v: [vel.x, vel.y, vel.z], life: dt * 1.45, s0: s, s1: s * 1.05, kind: KIND.BLAZE, col: [h, 0, 2, Math.min(1, k * 1.2)], drag: 0, f0: 0.02, f1: 0.12 });
    const n = 9; for (let i = 0; i < n; i++) { const u = (i + rnd()) / n * (k < 1 ? k * 0.45 : 1); put(throat.x + (lips.x - throat.x) * u, throat.y + (lips.y - throat.y) * u, throat.z + (lips.z - throat.z) * u, (0.7 + 0.45 * u) * rnd(0.85, 1.15) * (k < 1 ? 0.22 + 0.3 * k : 1), 1.5 + 0.3 * k); }   /* (small while the jaws are still closing on it, or it shows through her chin) */
    if (k >= 1) for (let i = 0; i < 12; i++) { const u = (i + rnd()) / 12 * out; put(lips.x + d.x * u, lips.y + d.y * u, lips.z + d.z * u, (1.05 + u * 0.2) * rnd(0.85, 1.15), 1.75 - u * 0.05); }
  }
  /* Where the jet lands. Fire does not stop at a surface: it runs on along it in the direction of the throw and curls
     out to the sides; against a wall or roof it flares upward; it throws chips of tile and timber; black smoke comes
     at once; and the spot keeps burning. dir: the jet's direction; wall: it struck a building, not open ground */
  scorch(x, y, z, r, dir, wall) {
    const h = dir ? Math.atan2(dir.z, dir.x) : rnd(6.28), fan = dir ? 1.0 : 3.14;
    for (let i = 0; i < 3; i++) { const a = h + rnd(-fan, fan), sp = rnd(13, 34), d = rnd(r * 0.4);
      this.add(x + Math.cos(a) * d, y + 0.7, z + Math.sin(a) * d, { v: [Math.cos(a) * sp, rnd(0, 3), Math.sin(a) * sp], life: rnd(0.7, 1.3), s0: rnd(2.4, 4), s1: rnd(7, 11.5), kind: KIND.BLAZE, col: [rnd(0.95, 1.15), 0.9, 1, 0.95], drag: 2.3, buoy: 6, f0: 0, f1: 1, rv: rnd(-1.5, 1.5) }); }
    { const a = h + rnd(-1.6, 1.6), d = rnd(r * 0.5), sp = rnd(5, 15); this.add(x + Math.cos(a) * d, y + 0.3, z + Math.sin(a) * d, { v: [Math.cos(a) * sp, 0, Math.sin(a) * sp], life: rnd(1.3, 2.6), s0: rnd(4, 10), s1: rnd(3, 7), kind: KIND.FLAME, col: [1, 0.9, 0.8, 1], f0: rnd(0, 12), f1: rnd(26, 31), drag: 2.4 }); }
    if (wall) for (let i = 0; i < 2; i++) this.add(x + rnd(-r, r) * 0.4, y + 1, z + rnd(-r, r) * 0.4, { v: [rnd(-4, 4), rnd(12, 24), rnd(-4, 4)], life: rnd(0.6, 1.05), s0: rnd(2.5, 3.5), s1: rnd(8, 13), kind: KIND.BLAZE, col: [1.1, 0.75, 1, 0.95], drag: 1.3, f0: 0, f1: 1, rv: rnd(-1.5, 1.5) });
    if (Math.random() < (wall ? 0.9 : 0.3)) for (let i = 0, n = wall ? 3 : 1; i < n; i++) { const a = h + rnd(-1.3, 1.3), sp = rnd(4, 18), c = wall ? (Math.random() < 0.6 ? [0.42, 0.17, 0.1] : [0.1, 0.08, 0.065]) : [0.16, 0.13, 0.09];
      this.add(x + rnd(-r, r) * 0.4, y + 1.5, z + rnd(-r, r) * 0.4, { v: [Math.cos(a) * sp, rnd(9, 26), Math.sin(a) * sp], life: rnd(1.3, 2.4), s0: rnd(0.35, 1.0), s1: rnd(0.3, 0.8), kind: KIND.CHIP, col: [c[0], c[1], c[2], 1], drag: 0.25, grav: 24, rv: rnd(-10, 10), glow: rnd(0.3, 1) }); }
    for (let i = 0, n = wall ? 2 : 1; i < n; i++) this.add(x + rnd(-r, r), y + 2, z + rnd(-r, r), { v: [rnd(-2, 2) + this.wind.x * 0.3, rnd(6, 11), rnd(-2, 2) + this.wind.z * 0.3], life: rnd(3.5, 6), s0: 3, s1: rnd(9, 15), kind: KIND.SMOKE, col: [0.08, 0.076, 0.072, 0.7], drag: 0.4, buoy: 2.5, f0: 10, f1: 44, rv: rnd(-0.3, 0.3), glow: 0.15 });
    for (let i = 0; i < 4; i++) this.ember(x + rnd(-r, r), y + 1, z + rnd(-r, r), 1.4);
    if (wall) return;   /* a building carries its own fire (burnAt); a patch left at roof height would hang in the air when it falls */
    const L = this.fires[this.fires.length - 1];
    if (L && Math.hypot(L.x - x, L.z - z) < 7) L.life = Math.max(L.life, L.t + 14); else { if (this.fires.length >= 80) this.fires.shift(); this.fires.push({ x, y, z, t: 0, life: rnd(16, 28), s: rnd(0.8, 1.4) }); }
  }
  /* a building catches: fire bursts over the part that was struck, tiles fly, a first black cloud goes up */
  catch(it, city) {
    const big = Math.min(2, 0.7 + it.h / 22), p = this._p, n = this._n, a = it.at, cx = a ? (it.x + a[0]) / 2 : it.x, cz = a ? (it.z + a[2]) / 2 : it.z, top = it.y + it.h * 0.8, r = it.r * 0.5;
    for (let i = 0; i < 16; i++) { this.spot(it, city, p, n, 7); this.add(p.x, p.y, p.z, { v: [n.x * rnd(3, 9) + rnd(-2, 2), rnd(5, 14), n.z * rnd(3, 9) + rnd(-2, 2)], life: rnd(0.7, 1.3), s0: rnd(2, 3.4) * big, s1: rnd(6, 10) * big, kind: KIND.BLAZE, col: [rnd(1, 1.2), 0.7, 1, 0.95], drag: 1.6, buoy: 4, f0: 0, f1: 1, rv: rnd(-1.5, 1.5) }); }
    for (let i = 0; i < 9; i++) { const an = rnd(6.28), sp = rnd(5, 17), c = Math.random() < 0.6 ? [0.42, 0.17, 0.1] : [0.1, 0.08, 0.065]; this.spot(it, city, p, n, 9); this.add(p.x, p.y + 0.5, p.z, { v: [Math.cos(an) * sp, rnd(10, 26), Math.sin(an) * sp], life: rnd(1.4, 2.6), s0: rnd(0.4, 1.1), s1: 0.5, kind: KIND.CHIP, col: [c[0], c[1], c[2], 1], drag: 0.25, grav: 24, rv: rnd(-10, 10), glow: rnd(0.3, 1) }); }
    for (let i = 0; i < 3; i++) this.add(cx + rnd(-r, r), top + 3, cz + rnd(-r, r), { v: [this.wind.x * 0.4, rnd(9, 14), this.wind.z * 0.4], life: rnd(6, 9), s0: rnd(3, 4.5) * big, s1: rnd(12, 18) * big, kind: KIND.SMOKE, col: [0.06, 0.06, 0.06, 0.85], drag: 0.25, buoy: 2, f0: 6, f1: 46, rv: rnd(-0.3, 0.3), glow: 0.2 });
    for (let i = 0; i < 10; i++) { this.spot(it, city, p, n, 9); this.ember(p.x, p.y, p.z, 1.5); }
  }
  /* a burning spot on a building's skin: within `reach` of where the fire began, and above the ground */
  spot(it, city, p, n, reach) {
    const a = it.at; for (let t = 0; t < 7; t++) { city.skin(it, (Math.random() * 480) | 0, p, n); if (p.y < it.y + 0.3) continue; if (!a || (p.x - a[0]) ** 2 + (p.y - a[1]) ** 2 + (p.z - a[2]) ** 2 < reach * reach) return true; }
    return p.y >= it.y + 0.3 && !a;
  }
  /* ground that was set alight goes on burning for a while */
  tick(dt, cam) {
    for (let i = this.fires.length - 1; i >= 0; i--) { const f = this.fires[i]; f.t += dt; const k = 1 - f.t / f.life; if (k <= 0) { this.fires.splice(i, 1); continue; }
      if (Math.abs(f.x - cam.x) + Math.abs(f.z - cam.z) > 1800) continue;
      /* a patch that keeps burning: flames of every size with fire licking up between them (a row of equal flames read as candles) */
      const G = (dx, dz) => (this.groundAt ? this.groundAt(f.x + dx, f.z + dz) : f.y); let ox = rnd(-4.5, 4.5) * f.s, oz = rnd(-4.5, 4.5) * f.s;
      if (Math.random() < dt * 9 * (0.3 + k)) this.add(f.x + ox, G(ox, oz) - 0.1, f.z + oz, { v: [0, rnd(0.5, 1.5), 0], life: rnd(0.8, 1.6), s0: rnd(1.8, 5) * f.s * (0.5 + k * 0.5), s1: rnd(1.5, 3.4) * f.s, kind: KIND.FLAME, col: [1, 0.9, 0.8, 1], f0: rnd(0, 12), f1: rnd(26, 31), drag: 0 });
      ox = rnd(-5, 5) * f.s; oz = rnd(-5, 5) * f.s; if (Math.random() < dt * 5 * (0.3 + k)) this.add(f.x + ox, G(ox, oz) + 0.6, f.z + oz, { v: [this.wind.x * 0.5 + rnd(-1.5, 1.5), rnd(3, 8), this.wind.z * 0.5 + rnd(-1.5, 1.5)], life: rnd(0.7, 1.3), s0: rnd(1.5, 2.6) * f.s, s1: rnd(4, 7.5) * f.s * (0.6 + k * 0.4), kind: KIND.BLAZE, col: [rnd(0.85, 1.05), 1, 1, 0.9], drag: 0.9, buoy: 3, f0: 0, f1: 1, rv: rnd(-1.5, 1.5) });
      if (Math.random() < dt * 0.9) this.add(f.x + rnd(-3, 3), f.y + 3, f.z + rnd(-3, 3), { v: [this.wind.x * 0.3, rnd(4, 7), this.wind.z * 0.3], life: rnd(5, 8), s0: 4, s1: rnd(16, 26), kind: KIND.SMOKE, col: [0.07, 0.066, 0.06, 0.55], drag: 0.25, buoy: 1.6, f0: 12, f1: 46, rv: rnd(-0.25, 0.25), glow: 0.4 });
      if (Math.random() < dt * 2.5 * k) this.ember(f.x + rnd(-3, 3), f.y + 1, f.z + rnd(-3, 3)); }
  }
  /* a standing fire: a beacon basket on a tower, a camp fire. size in metres */
  standing(x, y, z, size, dt) {
    if (Math.random() < dt * 7) this.add(x + rnd(-0.3, 0.3) * size * 0.3, y, z + rnd(-0.3, 0.3) * size * 0.3, { v: [0, rnd(0.6, 1.6), 0], life: rnd(0.7, 1.2), s0: size * rnd(0.9, 1.25), s1: size * 0.7, kind: KIND.FLAME, col: [1, 0.9, 0.8, 1], f0: rnd(0, 12), f1: rnd(26, 31), drag: 0 });
    if (Math.random() < dt * 0.9) this.add(x, y + size, z, { v: [this.wind.x * 0.3, rnd(3, 5), this.wind.z * 0.3], life: rnd(6, 10), s0: size * 0.9, s1: size * 6, kind: KIND.SMOKE, col: [0.2, 0.2, 0.2, 0.4], drag: 0.15, buoy: 0.8, f0: 8, f1: 46, rv: rnd(-0.15, 0.15), glow: 0.3 });
  }
  ember(x, y, z, up = 1) { this.add(x, y, z, { v: [rnd(-4, 4), rnd(5, 14) * up, rnd(-4, 4)], life: rnd(1.5, 4), s0: rnd(0.25, 0.6), s1: 0.1, kind: KIND.SPARK, col: [1, rnd(0.4, 0.65), 0.12, 1], drag: 0.5, buoy: 3, grav: 1.5 }); }
  /* how many flames it takes to cover a building */
  flames(it) { const full = Math.min(84, Math.max(6, it.r * it.h * 0.34)); return full * (it.dead ? 0.25 + 0.4 * it.glow : Math.min(1, 0.25 + it.burnT * 0.16)); }
  /* A structure on fire. Every flame is rooted on its own skin, starting where it was struck and running over it until all of
     it burns; as it comes down the fire comes down with it. One column of black smoke climbs from the middle.
     share 0..1: how many of its flames the fire budget allows; far: distance, where fewer and larger ones do the same work */
  burnAt(it, dt, city, share = 1, smoke = 1, far = 0) {
    const big = Math.min(1.8, 0.75 + it.h / 30), lod = far > 450 ? 1.9 : far > 220 ? 1.35 : 1, reach = it.dead ? 1e3 : 5 + it.burnT * (2.2 + it.h * 0.09), p = this._p, n = this._n, fall = it.dead && it.sink < it.h * 0.41 ? it.h * 0.2 : 0;
    let k = this.flames(it) * share / (lod * lod) / 1.15 * dt + Math.random(); for (k = Math.floor(k); k > 0; k--) {
      if (!this.spot(it, city, p, n, reach)) continue; const roof = n.y > 0.35;
      if (Math.random() < (roof ? 0.86 : 0.78)) { const s = (roof ? rnd(2.6, 6.4) : rnd(2.2, 4.6)) * big * lod; this.add(p.x + n.x * 0.25, p.y - s * 0.12, p.z + n.z * 0.25, { v: [0, -fall, 0], life: rnd(0.8, 1.5), s0: s, s1: s * rnd(0.6, 0.9), kind: KIND.FLAME, col: [1, 0.9, 0.8, 1], drag: 0 }); }
      else this.add(p.x + n.x * 0.5, p.y + 0.4, p.z + n.z * 0.5, { v: [this.wind.x * 0.5 + n.x * 2, rnd(4, 9) - fall * 0.5, this.wind.z * 0.5 + n.z * 2], life: rnd(0.8, 1.5), s0: rnd(1.8, 2.8) * big * lod, s1: rnd(5, 8) * big * lod, kind: KIND.BLAZE, col: [rnd(0.6, 0.82), 1, 1, 0.8], drag: 0.8, buoy: 3, f0: 0, f1: 1, rv: rnd(-1.4, 1.4) }); }
    const up = Math.min(1, 0.35 + it.burnT * 0.12);
    if (Math.random() < dt * 3.2 * smoke * up) { const c = (it.kind === 'ship' || it.kind === 'powder' ? 0.14 : 0.19) + rnd(0.07), top = it.y + it.h * (it.dead ? 0.45 : 0.85), r = it.r * 0.3, w = 1 / Math.max(0.5, Math.sqrt(smoke));   /* fewer columns when a whole quarter burns, each of them wider */
      this.add(it.x + rnd(-r, r), top + rnd(0, 3), it.z + rnd(-r, r), { v: [this.wind.x * 0.5, rnd(10, 13), this.wind.z * 0.5], life: rnd(9, 13), s0: rnd(4, 5.5) * big, s1: rnd(22, 31) * big * Math.min(w, 1.35), kind: KIND.SMOKE, col: [c, c, c * 1.04, 0.8], drag: 0.06, buoy: 0.4, f0: 8, f1: 46, rv: rnd(-0.22, 0.22), glow: 0.8 }); }
    if (Math.random() < dt * 5 * share) { if (this.spot(it, city, p, n, reach)) this.ember(p.x, p.y, p.z); }
  }
  blast(x, y, z, size = 1, dark = 0.1) {
    for (let i = 0; i < 9 * Math.min(2, size); i++) { const a = rnd(6.28), e = rnd(-0.2, 1.2), sp = rnd(4, 16) * size; this.add(x, y, z, { v: [Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 6, Math.sin(a) * Math.cos(e) * sp], life: rnd(1.1, 2.1), s0: 5 * size, s1: rnd(16, 26) * size, kind: KIND.PUFF, col: [1, 0.9, 0.75, 1], drag: 1.6, buoy: 4, f0: 0, f1: 40, rv: rnd(-0.6, 0.6) }); }
    for (let i = 0; i < 7 * Math.min(2, size); i++) { const a = rnd(6.28), sp = rnd(3, 10) * size; this.add(x + rnd(-3, 3) * size, y + rnd(0, 4), z + rnd(-3, 3) * size, { v: [Math.cos(a) * sp, rnd(6, 14), Math.sin(a) * sp], life: rnd(5, 9), s0: 8 * size, s1: rnd(36, 60) * size, kind: KIND.SMOKE, col: [dark, dark, dark, 0.9], drag: 0.5, buoy: 1.5, f0: 0, f1: 46, rv: rnd(-0.2, 0.2), glow: 1 }); }
    for (let i = 0; i < 26 * Math.min(2, size); i++) { const a = rnd(6.28), e = rnd(0.1, 1.4), sp = rnd(14, 46) * Math.sqrt(size); this.add(x, y + 1, z, { v: [Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp], life: rnd(0.8, 2.6), s0: rnd(0.4, 0.9), s1: 0.15, kind: KIND.SPARK, col: [1, rnd(0.45, 0.7), 0.15, 1], drag: 0.35, grav: 14 }); }
    this.add(x, y + 2, z, { life: 0.28, s0: 30 * size, s1: 70 * size, kind: KIND.GLOW, col: [1.6, 0.9, 0.4, 1], drag: 0 });
  }
  /* a gun going off: flash, a jet of white smoke along the bore, a ring that hangs */
  muzzle(x, y, z, d, size = 1) {
    this.add(x, y, z, { life: 0.14, s0: 11 * size, s1: 22 * size, kind: KIND.GLOW, col: [2.2, 1.4, 0.7, 1], drag: 0 });
    this.add(x + d.x * 2, y + d.y * 2, z + d.z * 2, { v: [d.x * 14, d.y * 14, d.z * 14], life: 0.5, s0: 3 * size, s1: 9 * size, kind: KIND.PUFF, col: [1, 0.9, 0.7, 1], drag: 3, f0: 0, f1: 22 });
    for (let i = 0; i < 5; i++) { const sp = rnd(8, 26) * size; this.add(x + d.x * 2, y + d.y * 2, z + d.z * 2, { v: [d.x * sp + rnd(-3, 3), d.y * sp + rnd(-2, 4), d.z * sp + rnd(-3, 3)], life: rnd(3, 6), s0: 3 * size, s1: rnd(12, 20) * size, kind: KIND.SMOKE, col: [0.62, 0.6, 0.57, 0.75], drag: 1.6, buoy: 0.8, f0: 0, f1: 44, rv: rnd(-0.3, 0.3) }); }
  }
  /* air you can see: threads of mist that stand still while the dragon tears through them. dir = her velocity */
  streaks(cam, vel, speed, k) {
    const f = this._wf || (this._wf = new THREE.Vector3()); f.copy(vel).normalize();
    const n = Math.random() < k * 2.2 ? 1 + Math.floor(k * 3 * Math.random()) : 0;
    for (let i = 0; i < n; i++) { const d = rnd(40, 150), a = rnd(6.28), r = rnd(4, 34), ux = f.z, uz = -f.x, len = speed * rnd(0.035, 0.07);
      const x = cam.x + f.x * d + ux * Math.cos(a) * r, y = cam.y + f.y * d + Math.sin(a) * r * 0.8, z = cam.z + f.z * d + uz * Math.cos(a) * r;
      this.add(x, y, z, { life: rnd(0.9, 1.6), s0: rnd(0.05, 0.12), s1: 0.03, kind: KIND.STREAK, col: [-f.x * len, -f.y * len, -f.z * len, rnd(0.1, 0.24) * k], drag: 0 }); }
  }
  /* a wisp torn from a wingtip in a hard turn or a dive */
  vortex(p, vel, k) { this.add(p.x, p.y, p.z, { v: [vel.x * 0.12, vel.y * 0.12 + 0.5, vel.z * 0.12], life: rnd(0.7, 1.3), s0: 0.5, s1: rnd(2.2, 3.6), kind: KIND.SMOKE, col: [0.95, 0.97, 1, 0.16 * k], drag: 1.5, f0: 10, f1: 40, rv: rnd(-1, 1) }); }
  /* thin cloud rushing by up high */
  wisp(cam, vel) { const f = this._wf || (this._wf = new THREE.Vector3()); f.copy(vel).normalize(); const d = rnd(160, 320), a = rnd(6.28), r = rnd(20, 90);
    this.add(cam.x + f.x * d + f.z * Math.cos(a) * r, cam.y + f.y * d + Math.sin(a) * r * 0.6, cam.z + f.z * d - f.x * Math.cos(a) * r, { life: rnd(2.5, 4), s0: rnd(30, 60), s1: rnd(50, 90), kind: KIND.SMOKE, col: [1, 1, 1, rnd(0.05, 0.11)], drag: 0, f0: 14, f1: 30, rv: rnd(-0.1, 0.1) }); }
  trail(x, y, z, s = 1.6, c = 0.5, life = 1) { this.add(x, y, z, { v: [rnd(-0.5, 0.5), rnd(0, 1), rnd(-0.5, 0.5)], life: rnd(0.9, 1.6) * life, s0: s, s1: s * 3.2, kind: KIND.SMOKE, col: [c, c, c, 0.4 + 0.25 * Math.min(1, life - 1)], drag: 0.6, f0: 6, f1: 44 }); }
  flak(x, y, z) {
    this.add(x, y, z, { life: 0.14, s0: 16, s1: 30, kind: KIND.GLOW, col: [1.7, 1.1, 0.5, 1], drag: 0 });
    for (let i = 0; i < 4; i++) this.add(x + rnd(-3, 3), y + rnd(-3, 3), z + rnd(-3, 3), { v: [rnd(-4, 4), rnd(-2, 4), rnd(-4, 4)], life: rnd(4, 7), s0: 7, s1: rnd(22, 30), kind: KIND.SMOKE, col: [0.05, 0.05, 0.055, 0.92], drag: 1.2, buoy: 0.3, f0: 0, f1: 44, rv: rnd(-0.2, 0.2) });
    for (let i = 0; i < 10; i++) { const a = rnd(6.28), e = rnd(-1.5, 1.5), sp = rnd(20, 50); this.add(x, y, z, { v: [Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp], life: rnd(0.4, 0.9), s0: 0.6, s1: 0.1, kind: KIND.SPARK, col: [1, 0.7, 0.3, 1], drag: 1, grav: 8 }); }
  }
  /* a building struck by her: a burst of dust the way she went, a cloud that rolls out along the ground and hangs, chips and splinters */
  wreck(x, y, z, r, h, vx, vz, k = 1) {
    const D = () => { const t = rnd(0.8, 1.15); return [0.5 * t, 0.455 * t, 0.39 * t, 0.85]; };
    for (let i = 0; i < 9 * k; i++) this.add(x + rnd(-r, r) * 0.7, y + rnd(0.2, 0.9) * h, z + rnd(-r, r) * 0.7, { v: [vx * rnd(0.15, 0.5) + rnd(-4, 4), rnd(1, 7), vz * rnd(0.15, 0.5) + rnd(-4, 4)], life: rnd(2.4, 4.6), s0: 3 + r * 0.3, s1: rnd(10, 16) + r * 0.6, kind: KIND.SMOKE, col: D(), drag: 1.3, grav: 0.6, f0: 2, f1: 40, rv: rnd(-0.4, 0.4) });
    for (let i = 0; i < 10 * k; i++) { const a = rnd(6.28), sp = rnd(6, 15); this.add(x + Math.cos(a) * r * 0.6, y + 1.5, z + Math.sin(a) * r * 0.6, { v: [Math.cos(a) * sp, rnd(0.3, 2), Math.sin(a) * sp], life: rnd(3.5, 6.5), s0: 4, s1: rnd(13, 20), kind: KIND.SMOKE, col: D(), drag: 1.6, f0: 2, f1: 42, rv: rnd(-0.3, 0.3) }); }
    for (let i = 0; i < 26 * k; i++) { const a = rnd(6.28), sp = rnd(5, 22), c = Math.random() < 0.5 ? [0.4, 0.37, 0.32] : [0.3, 0.12, 0.07]; this.add(x + rnd(-r, r) * 0.5, y + rnd(0.4, 1) * h, z + rnd(-r, r) * 0.5, { v: [Math.cos(a) * sp + vx * 0.4, rnd(4, 18), Math.sin(a) * sp + vz * 0.4], life: rnd(1.2, 2.4), s0: rnd(0.25, 0.8), s1: rnd(0.25, 0.7), kind: KIND.CHIP, col: [c[0], c[1], c[2], 1], drag: 0.3, grav: 22, rv: rnd(-11, 11), glow: 0 }); }
  }
  splash(x, z, size = 1) { for (let i = 0; i < 4; i++) this.add(x + rnd(-1, 1), 1, z + rnd(-1, 1), { v: [rnd(-2, 2) * size, rnd(8, 16) * size, rnd(-2, 2) * size], life: rnd(1, 1.8), s0: 2 * size, s1: 7 * size, kind: KIND.SMOKE, col: [0.95, 0.97, 1, 0.7], drag: 1.2, grav: 12, f0: 4, f1: 40 }); }
  dust(x, y, z, size = 1) { for (let i = 0; i < 3; i++) this.add(x + rnd(-2, 2), y + 1, z + rnd(-2, 2), { v: [rnd(-3, 3), rnd(2, 6), rnd(-3, 3)], life: rnd(1.5, 3), s0: 3 * size, s1: 11 * size, kind: KIND.SMOKE, col: [0.5, 0.44, 0.36, 0.6], drag: 1.4, f0: 2, f1: 44 }); }
  /* chimney smoke and other standing sources: { x, y, z, rate, size, col } */
  chimney(c, dt) { if (Math.random() < dt * c.rate) this.add(c.x, c.y, c.z, { v: [this.wind.x * 0.25, rnd(1.5, 3), this.wind.z * 0.25], life: rnd(7, 11), s0: c.size, s1: c.size * 6, kind: KIND.SMOKE, col: c.col || [0.6, 0.6, 0.62, 0.35], drag: 0.15, buoy: 0.5, f0: 3, f1: 46, rv: rnd(-0.1, 0.1) }); }

  update(dt, camera) {
    const { p, v, age, life, n } = this, wx = this.wind.x, wz = this.wind.z; this.uniforms.uTime.value += dt;
    /* integrate; dead particles are replaced by the last */
    let i = 0, m = this.n;
    while (i < m) {
      age[i] += dt;
      if (age[i] >= life[i]) { m--; if (i !== m) this.move(m, i); continue; }
      const dr = Math.exp(-this.drag[i] * dt), k = this.kind[i], sm = k === 1 ? 1 : k >= 5 ? 0 : 0.15, i3 = i * 3;
      v[i3] = (v[i3] - wx * sm) * dr + wx * sm; v[i3 + 2] = (v[i3 + 2] - wz * sm) * dr + wz * sm; v[i3 + 1] = v[i3 + 1] * dr + (this.buoy[i] - this.grav[i]) * dt;
      p[i3] += v[i3] * dt; p[i3 + 1] += v[i3 + 1] * dt; p[i3 + 2] += v[i3 + 2] * dt; this.rot[i] += this.rv[i] * dt; i++;
    }
    this.n = m;
    /* sort far to near, write the draw buffers */
    const cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, f = camera.getWorldDirection(this._f || (this._f = new THREE.Vector3()));
    const ord = this.order, key = this._key || (this._key = new Float32Array(this.cap));
    for (let j = 0; j < m; j++) { ord[j] = j; key[j] = (p[j * 3] - cx) * f.x + (p[j * 3 + 1] - cy) * f.y + (p[j * 3 + 2] - cz) * f.z; }
    const view = ord.subarray(0, m); view.sort((a, b) => key[b] - key[a]);
    const P = this.aPos.array, C = this.aCol.array, M = this.aMisc.array;
    for (let j = 0; j < m; j++) {
      const s = ord[j], u = age[s] / life[s], k = this.kind[s], e = 1 - (1 - u) * (1 - u);
      P[j * 4] = p[s * 3]; P[j * 4 + 1] = p[s * 3 + 1]; P[j * 4 + 2] = p[s * 3 + 2]; P[j * 4 + 3] = this.s0[s] + (this.s1[s] - this.s0[s]) * (k === 3 ? u : e);
      /* fade: smoke eases in and thins out; flames flick on and die back; sparks cool */
      const fade = k === 7 ? Math.min(1, u * 28) * Math.min(1, (1 - u) * 3.5) : k === 8 ? 1 - u * u * u * u : k === 6 ? Math.min(1, u * 40) * (1 - u * u) : k === 5 ? Math.min(1, u * 6) * (1 - u) * 1.6 : k === 1 ? Math.min(1, u * 8) * (1 - u) * (1 - u * u) * 1.6 : k === 2 ? Math.min(1, u * 6) * Math.min(1, (1 - u) * 3) : k === 0 ? Math.min(1, u * (this.depth[s] > 0.9 ? 60 : this.depth[s] > 0.4 ? 11 : 30)) * Math.min(1, (1 - u) * 2.2) : 1 - u * u;   /* the jet's fireballs come up a few metres out: the first stretch is the hard lances alone */
      C[j * 4] = this.col[s * 4]; C[j * 4 + 1] = this.col[s * 4 + 1]; C[j * 4 + 2] = this.col[s * 4 + 2]; C[j * 4 + 3] = this.col[s * 4 + 3] * Math.min(1, fade);
      M[j * 4] = this.f0[s] + (this.f1[s] - this.f0[s]) * u; M[j * 4 + 1] = k; M[j * 4 + 2] = this.rot[s]; M[j * 4 + 3] = this.depth[s] * Math.max(0, 1 - u * 2.5);
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aMisc.needsUpdate = true; this.mesh.geometry.instanceCount = m;
    /* the sprites are lit from one side: keep that side toward the sun as the camera turns */
    if (this.sunDir) { const right = (this._r || (this._r = new THREE.Vector3())).setFromMatrixColumn(camera.matrixWorld, 0); this.uniforms.uFlip.value = right.dot(this.sunDir) < 0 ? 1 : -1; }
  }
  move(a, b) {
    const c3 = (A) => { A[b * 3] = A[a * 3]; A[b * 3 + 1] = A[a * 3 + 1]; A[b * 3 + 2] = A[a * 3 + 2]; }; c3(this.p); c3(this.v);
    for (const A of [this.age, this.life, this.s0, this.s1, this.rot, this.rv, this.kind, this.drag, this.buoy, this.f0, this.f1, this.grav, this.depth]) A[b] = A[a];
    for (let k = 0; k < 4; k++) this.col[b * 4 + k] = this.col[a * 4 + k];
  }
}
export { KIND };
