// River and sea: one plane at y = 0. Shaded from code alone for a view from the air:
// Fresnel reflection of the HDRI sky, a GGX sun glint, a body colour that deepens with the baked depth, wind ripples as
// normal detail that fades with pixel footprint (so far water neither glitters nor turns to glass), shore foam where
// the bed comes up, haze into the horizon.
import * as THREE from 'three';
import { MAP } from '../data/chapters.js';
import { HAZE } from '../render/engine.js';

export class Water {
  constructor() {
    const g = new THREE.PlaneGeometry(1, 1, 1, 1); g.rotateX(-Math.PI / 2);
    this.uniforms = {
      ...HAZE,
      uTime: { value: 0 }, tH: { value: null }, uSize: { value: MAP }, tEnv: { value: null }, uEnvRot: { value: new THREE.Matrix3() },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
      uDeep: { value: new THREE.Color(0.012, 0.045, 0.06) }, uShallow: { value: new THREE.Color(0.09, 0.16, 0.13) },
      uWind: { value: new THREE.Vector2(0.8, 0.6) }, uChop: { value: 1 }, uFire: { value: new THREE.Vector4(0, 0, 0, 0) },
      tSA: { value: null }, uSea: { value: 0 }, tRocks: { value: null }, uRk: { value: new THREE.Vector4(24, 12, 1, 5) }, uFlow: { value: 6.5 }, uRivN: { value: 0 }, uRiv: { value: Array.from({ length: 26 }, () => new THREE.Vector2()) }, uAbs: { value: new THREE.Vector3(0.9, 0.3, 0.36) },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, fog: false,
      vertexShader: /* glsl */`varying vec3 vWP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`
        #define USE_FOG
        #define RIVN 26
        varying vec3 vWP;
        uniform sampler2D tRocks; uniform vec4 uRk; uniform float uTime, uSize, uChop, uSea, uFlow; uniform int uRivN; uniform vec2 uRiv[RIVN]; uniform vec3 uAbs; uniform sampler2D tH, tEnv, tSA; uniform mat3 uEnvRot; uniform vec3 uSunDir, uSunCol, uDeep, uShallow; uniform vec2 uWind; uniform vec4 uFire;
        #include <common>
        vec3 vHazeP;
        uniform vec3 uHazeCol, uHazeSun, uSunDirW; uniform float uHazeK, uHazeH, uHazeMax, uFogLow;
        vec3 applyHaze(vec3 col, vec3 wp) {
          vec3 v = wp - cameraPosition; float d = length(v); v /= max(d, 1e-3);
          float a = uHazeH, y0 = max(cameraPosition.y, 0.0), dy = v.y * d;
          float od = uHazeK * exp(-a * y0) * d * (abs(dy) > 1.0 ? (1.0 - exp(-a * dy)) / (a * dy) : 1.0);
          od += uFogLow * d * exp(-max(min(wp.y, cameraPosition.y), 0.0) / 60.0) * 0.5;
          float k = min(1.0 - exp(-od), uHazeMax); float s = pow(max(dot(v, uSunDirW), 0.0), 10.0);
          return mix(col, mix(uHazeCol, uHazeSun, s * 0.35), k);
        }
        uint hsh(uvec2 p) { p = p * uvec2(1597334673u, 3812015801u); uint n = (p.x ^ p.y) * 1597334673u; return n ^ (n >> 15); }
        float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); uvec2 u = uvec2(ivec2(i) + 32768);
          float a = float(hsh(u) & 0xffffu) / 65535.0, b = float(hsh(u + uvec2(1u, 0u)) & 0xffffu) / 65535.0, c = float(hsh(u + uvec2(0u, 1u)) & 0xffffu) / 65535.0, d = float(hsh(u + uvec2(1u, 1u)) & 0xffffu) / 65535.0;
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
        /* the river's own coordinates: x = metres downstream along its course, y = metres across (from the baked curve) */
        vec2 riverUV(vec2 p, out vec2 dir) {
          float best = 1e9, s = 0.0, run = 0.0, side = 0.0; dir = vec2(1.0, 0.0);
          for (int i = 0; i < RIVN - 1; i++) { if (i >= uRivN - 1) break; vec2 a = uRiv[i], ab = uRiv[i + 1] - a; float L = length(ab), t = clamp(dot(p - a, ab) / (L * L), 0.0, 1.0); vec2 q = p - (a + ab * t); float d = length(q);
            if (d < best) { best = d; s = run + t * L; dir = ab / L; side = sign(ab.x * q.y - ab.y * q.x); } run += L; }
          return vec2(s, best * side);
        }
        /* foam is bubbles packed into cells, pulled into lace by the current: bright at the walls between two cells */
        vec2 h2(vec2 p) { uvec2 u = uvec2(ivec2(p) + 32768); uint a = hsh(u), b = hsh(u + uvec2(91u, 17u)); return vec2(float(a & 0xffffu), float(b & 0xffffu)) / 65535.0; }
        float lace(vec2 p) { vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), r = g + h2(i + g) * 0.86 + 0.07 - f; float d = dot(r, r); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return 1.0 - smoothstep(0.02, 0.34, sqrt(b) - sqrt(a)); }
        /* boulders standing in the stream (placed by Water.rocks, kept in a small table by river coordinates). x: white water round and
           behind them, y: how far the surface is thrown up or drawn down */
        vec2 boulders(vec2 q, float t) {
          vec2 o = vec2(0.0); vec2 c = floor(vec2(q.x / uRk.x, q.y / uRk.y + uRk.w * 0.5));
          for (int j = -1; j <= 1; j++) for (int i = -2; i <= 1; i++) { vec2 g = c + vec2(float(i), float(j)); if (g.x < 0.0 || g.y < 0.0 || g.x >= uRk.z || g.y >= uRk.w) continue; vec4 k = texelFetch(tRocks, ivec2(g), 0); if (k.w < 0.5) continue;
            vec2 d = q - k.xy; float r = k.z, L = length(d * vec2(0.9, 1.0)), n = vn(vec2(q.x * 0.9 - t * 1.5, q.y * 0.9)) - 0.5;
            float collar = exp(-pow((L - r * 1.08 + n * 0.5) / (0.34 * r + 0.2), 2.0)) * (d.x < 0.0 ? 1.0 : 0.75);
            float bk = d.x / r, wide = r * (0.85 + bk * 0.16), wake = bk > 0.0 ? smoothstep(0.0, 0.7, bk) * exp(-bk * 0.2) : 0.0, side = abs(d.y + n * r * 0.9);
            float vee = exp(-pow((side - wide) / (0.22 * r + 0.05 * d.x + 0.1), 2.0)), core = 1.0 - smoothstep(wide * 0.35, wide, side);
            o.x = max(o.x, max(collar, wake * (vee * 0.85 + core * (0.5 + n)))); o.y += (d.x < 0.0 ? exp(-L * L / (r * r * 2.6)) : -0.5 * exp(-L * L / (r * r * 2.0))) + wake * vee * 0.4; }
          return o; }
        /* ripple height in surface coordinates q. River: long ribs and threads carried downstream at the current's speed.
           Sea: three bands of wind waves moving at their own speeds */
        float rip(vec2 q, float fade1, float fade2) {
          float h = 0.0;
          if (uSea < 0.5) {
            float t = uTime * uFlow;
            h += (vn(vec2((q.x - t) * 0.035, q.y * 0.07)) - 0.5) * 1.1;
            h += (vn(vec2((q.x - t * 1.25) * 0.11, q.y * 0.3) + 7.3) - 0.5) * 0.85 * fade1;
            h += (vn(vec2((q.x - t * 1.6) * 0.5, q.y * 1.3) + 3.1) - 0.5) * 0.3 * fade2;
            h += (vn(vec2((q.x - t * 0.8) * 1.7, q.y * 2.6 + uTime * 0.3)) - 0.5) * 0.07 * fade2 * fade2;
          } else {
            vec2 w = normalize(uWind), wp = vec2(-w.y, w.x);
            h += (vn(q * 0.045 + w * uTime * 0.35) - 0.5) * 1.6;
            h += (vn(vec2(dot(q, w) * 0.22, dot(q, wp) * 0.11) + vec2(uTime * 0.9, 0.0)) - 0.5) * 0.55 * fade1;
            h += (vn(q * 0.9 - w * uTime * 1.4) - 0.5) * 0.16 * fade2;
            h += (vn(q * 2.3 + wp * uTime * 1.1) - 0.5) * 0.07 * fade2 * fade2;
          }
          return h * uChop;
        }
        vec3 skyAt(vec3 d, float lod) { vec3 q = uEnvRot * d; vec2 uv = vec2(atan(q.z, q.x) * 0.15915494 + 0.5, asin(clamp(q.y, -1.0, 1.0)) * 0.31830989 + 0.5); return textureLod(tEnv, uv, lod).rgb; }
        void main() {
          vec3 V = cameraPosition - vWP; float dist = length(V); V /= dist;
          vec2 buv = vWP.xz / uSize + 0.5;
          float bed = texture2D(tH, buv).r, depth = max(-bed, 0.0);
          if (bed > 0.3) discard;
          float sh = mix(0.12, 1.0, texture2D(tSA, buv).r);     /* the mountains' shadow lies on the water too */
          vec2 fdir; vec2 q = uSea < 0.5 ? riverUV(vWP.xz, fdir) : vWP.xz; if (uSea > 0.5) fdir = vec2(1.0, 0.0);
          /* pixel footprint on the water, to fade ripples that would alias */
          float fp = dist * 0.0012 / max(V.y, 0.05);
          float f1 = 1.0 - smoothstep(1.5, 9.0, fp), f2 = 1.0 - smoothstep(0.15, 1.2, fp);
          float e = max(0.25, fp * 1.5);
          float h0 = rip(q, f1, f2), hx = rip(q + vec2(e, 0.0), f1, f2), hz = rip(q + vec2(0.0, e), f1, f2);
          if (uSea < 0.5 && dist < 1400.0) { float zn = smoothstep(0.55, 0.74, vn(vec2(q.x * 0.0042, 3.0)) * 0.75 + vn(vec2(q.x * 0.017, q.y * 0.02 + 8.0)) * 0.25) * f1, tt = uTime * uFlow * 0.6;
            vec2 ex = vec2(e, 0.0), ey = vec2(0.0, e); 
            #define STAND(P) ((sin((P).x * 0.85 + sin((P).y * 0.31) * 1.7 - uTime * 1.1) * 0.5 + (vn(vec2((P).x * 0.5 - uTime * 2.4, (P).y * 0.6)) - 0.5)) * 0.75 * zn)
            h0 += STAND(q) + boulders(q, tt).y * 0.9 * f1; hx += STAND(q + ex) + boulders(q + ex, tt).y * 0.9 * f1; hz += STAND(q + ey) + boulders(q + ey, tt).y * 0.9 * f1; }
          vec2 gq = vec2(hx - h0, hz - h0) / e * 0.5, gw = uSea < 0.5 ? fdir * gq.x + vec2(-fdir.y, fdir.x) * gq.y : gq;
          vec3 N = normalize(vec3(-gw.x, 1.0, -gw.y));
          float rough = mix(0.06, 0.3, 1.0 - f2) + 0.1 * (1.0 - f1);   /* sub-pixel slopes become roughness */
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          float edge = smoothstep(0.0, 0.4, depth);             /* the last hand's depth of water is wet gravel, not a mirror */
          float fres = (0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0)) * edge;
          vec3 refl = min(skyAt(R, 1.0 + rough * 9.0), vec3(12.0));
          /* sun glint (GGX) */
          vec3 Hh = normalize(uSunDir + V); float nh = max(dot(N, Hh), 0.0), a2 = rough * rough * rough * rough + 1e-5, dd = nh * nh * (a2 - 1.0) + 1.0;
          vec3 glint = uSunCol * a2 / (3.14159 * dd * dd) * 0.04 * max(dot(N, uSunDir), 0.0) * sh * edge;
          /* body: the bed seen through the water. Red light dies first, so shallows run from gravel through green to the deep colour */
          vec3 amb = skyAt(vec3(0.0, 1.0, 0.0), 8.0), light = amb * 1.0 + uSunCol * max(uSunDir.y, 0.0) * 0.33 * sh;
          float gv = vn(vWP.xz * 0.35 + N.xz * 3.0) * 0.6 + vn(vWP.xz * 0.06) * 0.4;
          vec3 bedC = mix(vec3(0.3, 0.27, 0.21), vec3(0.42, 0.39, 0.31), gv) * mix(0.62, 1.0, smoothstep(0.0, 0.5, bed + 0.5));
          vec3 trans = exp(-depth * uAbs);
          vec3 body = (bedC * trans + uDeep * (1.0 - trans.g) * 1.25) * light * 0.8;
          vec3 col = mix(body, refl, fres) + glint;
          /* fires on the bank or ships light the water */
          if (uFire.w > 0.0) { vec3 fd = vec3(uFire.x, 6.0, uFire.z) - vWP; float fl = uFire.w / (1.0 + dot(fd, fd) * 0.0009); col += vec3(1.0, 0.42, 0.12) * fl * (0.3 + fres * 2.0); }
          vec3 white = (amb * 1.3 + uSunCol * max(uSunDir.y, 0.0) * sh) * 0.72;
          if (uSea < 0.5) {
            /* The river runs: fast and smooth down the middle, slower and broken at the sides. What the water carries is moved by the
               local current; because neighbouring threads move at different speeds the pattern would shear apart, so two copies half a
               cycle apart are run and the one being reset is always the one that is faded out. */
            float wide = max(depth, 0.0), mid = smoothstep(0.25, 1.8, depth), sp = uFlow * mix(0.3, 1.15, smoothstep(0.2, 2.6, depth)) * (0.82 + 0.36 * vn(vec2(q.x * 0.011, q.y * 0.05 + 3.0)));
            float near = 1.0 - smoothstep(500.0, 1500.0, dist), T = 4.2, pa = fract(uTime / T), pb = fract(uTime / T + 0.5), wb = abs(pa - 0.5) * 2.0;
            float zone = smoothstep(0.55, 0.74, vn(vec2(q.x * 0.0042, 3.0)) * 0.75 + vn(vec2(q.x * 0.017, q.y * 0.02 + 8.0)) * 0.25);
            vec2 rk = dist < 1400.0 ? boulders(q, uTime * uFlow * 0.6) : vec2(0.0);
            float foam = 0.0, tone = 0.0, soft = 0.0;
            for (int c = 0; c < 2; c++) { float ph = c == 0 ? pa : pb, wt = c == 0 ? 1.0 - wb : wb; vec2 p = vec2(q.x - sp * (ph - 0.5) * T, q.y) + vec2(0.0, float(c) * 37.0);
              vec2 wp = p + (vec2(vn(p * 0.11), vn(p * 0.11 + 19.0)) - 0.5) * vec2(5.0, 3.4) + (vec2(vn(p * 0.37 + 5.0), vn(p * 0.37 + 31.0)) - 0.5) * vec2(1.6, 1.3);
              float th = 1.0 - abs(vn(vec2(wp.x * 0.045, wp.y * 0.34)) * 2.0 - 1.0), th2 = 1.0 - abs(vn(vec2(wp.x * 0.13, wp.y * 0.85) + 7.0) * 2.0 - 1.0);   /* long drawn threads */
              float drift = smoothstep(0.42, 0.78, vn(vec2(wp.x * 0.014, wp.y * 0.07) + 23.0)), am = (pow(th, 8.0) * 0.42 + pow(th2, 10.0) * 0.26) * mid * (0.25 + 0.75 * drift);                                                               /* lines of foam on the fast water */
              am += zone * mid * (0.12 + 0.72 * smoothstep(0.45, 0.8, vn(vec2(wp.x * 0.09 + sp * (ph - 0.5) * T * 0.06, wp.y * 0.13) + 2.0)));          /* rapids */
              am += (1.0 - smoothstep(0.2, 0.75, depth)) * smoothstep(0.02, 0.14, depth) * 0.42 * smoothstep(0.35, 0.7, vn(wp * 0.2 + 11.0));           /* riffle along the gravel */
              am = max(am, rk.x * (0.65 + 0.5 * vn(wp * 0.8)));
              float fine = mix(vn(wp * 0.6) * 0.75 + 0.2, lace(wp * vec2(0.42, 1.05) + (vec2(vn(wp * 0.9), vn(wp * 0.9 + 7.0)) - 0.5) * 1.3) * (0.3 + 0.45 * vn(wp * vec2(0.3, 0.6) + 3.0)) + lace(wp * vec2(1.5, 2.9) + 4.0) * 0.2 + vn(wp * vec2(2.2, 4.5)) * 0.24, near), f = smoothstep(0.98 - am * 0.95, 1.42 - am * 0.7, fine + 0.3);
              foam += f * wt; soft += clamp(am, 0.0, 1.0) * wt; tone += (vn(vec2(wp.x * 0.022, wp.y * 0.16) + 13.0) - 0.5) * wt; }
            col *= 1.0 + tone * 0.42 * mid;                                                                                                   /* tongues of darker and lighter water */
            vec3 air = mix(vec3(0.085, 0.125, 0.115), vec3(0.33, 0.39, 0.38), soft) * light; col = mix(col, air, clamp(soft * 0.8, 0.0, 0.6) * (1.0 - fres * 0.7));       /* air beaten into the water under the foam */
            col = mix(col, white * (0.78 + 0.3 * foam), clamp(foam, 0.0, 1.0) * 0.8 * (1.0 - smoothstep(1800.0, 5200.0, dist)));
          } else {
            /* surf: broken lines of foam walking up the shallows, a wash on the sand; whitecaps and swell on open water */
            vec2 w = normalize(uWind); float n = vn(vWP.xz * 0.05 + uTime * 0.03), n2 = vn(vWP.xz * 0.7 - uTime * 0.15);
            float band = sin(depth * 2.6 + uTime * 0.85 + n * 9.0) * 0.5 + 0.5;
            float surf = smoothstep(0.8, 0.97, band) * smoothstep(0.1, 0.5, depth) * (1.0 - smoothstep(1.4, 3.2, depth)) * smoothstep(0.3, 0.6, n2 + n * 0.5);
            float wash = (1.0 - smoothstep(0.05, 0.4, depth + (n2 - 0.5) * 0.3)) * smoothstep(0.03, 0.12, depth) * (0.5 + 0.5 * sin(uTime * 0.6 + n * 12.0));
            float swell = vn(vec2(dot(vWP.xz, w) * 0.035 - uTime * 0.28, dot(vWP.xz, vec2(-w.y, w.x)) * 0.008)), open = smoothstep(2.0, 6.0, depth);
            /* whitecaps: where a swell breaks, in gusts, long across the wind, and made of the same torn lace as the river's foam (a plain
               threshold on soft noise had covered the bay in round white blobs) */
            vec2 sq = vec2(dot(vWP.xz, w), dot(vWP.xz, vec2(-w.y, w.x))), lp = sq * vec2(0.5, 0.26) - vec2(uTime * 0.35, 0.0) + (vec2(vn(sq * 0.35), vn(sq * 0.35 + 9.0)) - 0.5) * 2.2;
            float nearK = 1.0 - smoothstep(350.0, 1200.0, dist), tex = mix(0.5, lace(lp) * 0.5 + lace(lp * 2.7 + 4.0) * 0.28 + vn(sq * 1.6 - uTime * 0.3) * 0.34, nearK);
            float crest = smoothstep(0.62, 0.86, swell * 0.55 + vn(vec2(sq.x * 0.14 - uTime * 0.62, sq.y * 0.04)) * 0.45) * smoothstep(0.5, 0.78, vn(sq * 0.008 + 40.0 - uTime * 0.01)) * open;
            float caps = smoothstep(1.0 - crest * 0.55, 1.5 - crest * 0.55, tex + 0.38) * smoothstep(0.02, 0.4, crest) * mix(0.4, 0.62, nearK);
            surf *= mix(0.8, smoothstep(0.1, 0.75, tex) * 1.1, nearK); wash *= mix(0.8, 0.35 + 0.9 * tex, nearK);
            col *= 1.0 + (swell - 0.5) * 0.3 * open;
            col = mix(col, white, clamp(surf * 0.85 + wash * 0.55 + caps, 0.0, 1.0) * (1.0 - smoothstep(1500.0, 4500.0, dist)));
          }
          gl_FragColor = vec4(applyHaze(col, vWP), 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material); this.mesh.scale.set(120000, 1, 120000); this.mesh.frustumCulled = false; this.mesh.name = 'water'; this.mesh.renderOrder = 1;
  }
  setup(terrain, sky, ch) {
    const u = this.uniforms; u.tH.value = terrain.tH; u.tEnv.value = sky.texture; u.uEnvRot.value.copy(sky.envRot);
    u.uSunDir.value.copy(sky.sunDir); u.uSunCol.value.copy(sky.sunColor).multiplyScalar(ch.night ? 0.25 : 3.2);
    const sea = ch.features.some(f => f.t === 'sea'), riv = ch.features.find(f => f.t === 'river');
    u.tSA.value = terrain.tSA; u.uSea.value = sea ? 1 : 0;
    /* deep colour (scattered light) and how fast each colour dies with depth: a green mountain river, a blue-green sea */
    u.uDeep.value.setRGB(...(sea ? [0.012, 0.06, 0.075] : [0.024, 0.042, 0.037])); u.uAbs.value.set(...(sea ? [0.5, 0.13, 0.1] : [0.72, 0.36, 0.5])); u.uChop.value = sea ? 1.25 : 0.8;
    /* the river's course as the bake drew it (the same Catmull-Rom curve), thinned to what the shader can walk */
    let n = 0;
    if (riv && !sea) { const p = riv.pts, c = [];
      for (let i = 0; i < p.length - 1; i++) { const p0 = p[Math.max(0, i - 1)], p1 = p[i], p2 = p[i + 1], p3 = p[Math.min(p.length - 1, i + 2)];
        for (let k = 0; k < 4; k++) { const t = k / 4, t2 = t * t, t3 = t2 * t; c.push([0, 1].map(j => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3))); } }
      c.push(p[p.length - 1]); n = Math.min(26, c.length); for (let i = 0; i < n; i++) u.uRiv.value[i].set(c[i][0], c[i][1]); }
    u.uRivN.value = n; if (!n && !sea) u.uSea.value = 1; this.width = riv ? riv.w : 60; this.rocks(terrain, n);
  }
  /* Boulders in the stream, thickest in the rapids. The same table feeds the shader (collars, wakes) and the stones themselves. */
  rocks(terrain, n) {
    if (this.stones) { this.stones.geometry.dispose(); this.stones.material.dispose(); this.mesh.parent?.remove(this.stones); this.stones = null; } const u = this.uniforms; if (this.rockTex) this.rockTex.dispose(); const P = u.uRiv.value.slice(0, n), cell = 24, across = 5, list = [];
    const hsh = (a, b) => { a = Math.imul(a, 1597334673) >>> 0; b = Math.imul(b, 3812015801 | 0) >>> 0; const m = Math.imul((a ^ b) >>> 0, 1597334673) >>> 0; return (m ^ (m >>> 15)) >>> 0; }, vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); const h = (a, b) => (hsh(a + 32768, b + 32768) & 0xffff) / 65535, a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1); return (a + (b - a) * f) * (1 - g) + (c + (d - c) * f) * g; };
    let run = 0, seed = 7; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, W = this.width || 60, wc = W / across, total = P.reduce((s, p, i) => (i ? s + p.distanceTo(P[i - 1]) : 0), 0), nx = Math.max(1, Math.ceil(total / cell)), D = new Float32Array(nx * across * 4);
    for (let i = 0; i < P.length - 1; i++) { const a = P[i], ab = P[i + 1].clone().sub(a), L = ab.length(); ab.divideScalar(L); for (let s = run === 0 ? 0 : cell - (run % cell); s < L; s += cell) for (let j = 0; j < across; j++) {
      const S = run + s, gx = Math.floor(S / cell), zone = Math.min(1, Math.max(0, (vn(S * 0.0042, 3) * 0.75 + vn(S * 0.017, 8) * 0.25 - 0.52) / 0.18)); if (gx >= nx || R() > 0.05 + zone * 0.42) continue; const r = 0.9 + R() * R() * 3.1 + zone * 0.5, sx = gx * cell + cell * (0.25 + R() * 0.5), sy = (j - across / 2 + 0.2 + R() * 0.6) * wc, t = sx - run; if (t < 0 || t > L) continue;
      const x = a.x + ab.x * t - ab.y * sy, z = a.y + ab.y * t + ab.x * sy, bed = terrain.heightAt(x, z); if (bed > -0.25 || bed < -4.2) continue; const k = (j * nx + gx) * 4; D[k] = sx; D[k + 1] = sy; D[k + 2] = r; D[k + 3] = 1; list.push([x, z, r, R() * 6.28]); } run += L; }
    const tx = this.rockTex = new THREE.DataTexture(D, nx, across, THREE.RGBAFormat, THREE.FloatType); tx.needsUpdate = true; u.tRocks.value = tx; u.uRk.value.set(cell, wc, nx, across); this.rockList = list; if (!list.length) return;
    const g = new THREE.IcosahedronGeometry(1, 4), p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const f = 0.8 + 0.34 * vn(v.x * 1.7 + 9, v.y * 1.7 + v.z * 1.3 + 9) + 0.16 * vn(v.x * 4.3 + v.z * 3 + 20, v.y * 4.3 + 20); const q = v.clone().multiplyScalar(f); q.y *= 0.78; if (q.y > 0.42) q.y = 0.42 + (q.y - 0.42) * 0.45; p.setXYZ(i, q.x, q.y, q.z); } g.computeVertexNormals();
    const tl = new THREE.TextureLoader(), T = (f, c) => { const t = tl.load(`/assets/tex/${f}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); t.anisotropy = 4; if (c) t.colorSpace = THREE.SRGBColorSpace; return t; }, m = new THREE.MeshStandardMaterial({ map: T('aerial_rocks_02_diff', 1), normalMap: T('aerial_rocks_02_nor'), color: 0xb9b4aa, roughness: 0.85 });
    m.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vWy;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWy = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWy;').replace('#include <map_fragment>', '#include <map_fragment>\nfloat wet = 1.0 - smoothstep(0.15, 0.95, vWy); diffuseColor.rgb *= mix(1.0, 0.42, wet);').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.22, wet);'); };
    const im = this.stones = new THREE.InstancedMesh(g, m, list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0); list.forEach(([x, z, r, a], i) => im.setMatrixAt(i, M.compose(v.set(x, -0.05 * r, z), q.setFromAxisAngle(Y, a), new THREE.Vector3(r * 1.06, r * 0.95, r * (0.85 + (a % 1) * 0.35))))); im.castShadow = im.receiveShadow = true; im.name = 'river stones'; im.frustumCulled = false; this.mesh.parent?.add(im);
  }
  /* spray off the bigger stones, near the eye only */
  spray(fx, cam, dt) { if (!this.rockList) return; for (const [x, z, r] of this.rockList) { if (r < 1.6) continue; const d = Math.abs(x - cam.x) + Math.abs(z - cam.z); if (d > 420 || cam.y > 190 || Math.random() > dt * 2.2) continue; const a = Math.random() * 6.28; fx.add(x + Math.cos(a) * r * 0.8, 0.3, z + Math.sin(a) * r * 0.8, { v: [(Math.random() - 0.5) * 3, 1.5 + Math.random() * 2.6, (Math.random() - 0.5) * 3], life: 0.7 + Math.random() * 0.6, s0: 0.5, s1: 1.4 + r * 0.8, kind: 1, col: [0.95, 0.98, 1, 0.3], drag: 1.2, grav: 5, f0: 4, f1: 40 }); } }
  update(t) { this.uniforms.uTime.value = t; }
}
