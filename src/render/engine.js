// Renderer and frame pipeline. Linear HDR until the last pass:
//   1. scene -> rtMain (half float, MSAA, reversed float depth)
//   2. bloom: bright parts downsampled 6 times and added back (fire, sun glints, embers)
//   3. output: speed blur toward the vanishing point, bloom, exposure, filmic tone map, grade, vignette, grain
import * as THREE from 'three';

const quadVert = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const QUALITY = {
  /* px: the most pixels drawn (millions), whatever the screen: a laptop's retina panel is more than its GPU should fill */
  ultra: { scale: 1, samples: 4, shadow: 4096, bloom: 6, trees: 1.3, far: 1.2, px: 9 },
  high: { scale: 1, samples: 4, shadow: 4096, bloom: 6, trees: 1, far: 1, px: 4.4 },
  medium: { scale: 0.85, samples: 4, shadow: 2048, bloom: 5, trees: 0.7, far: 0.8, px: 2.5 },
  low: { scale: 0.65, samples: 0, shadow: 1024, bloom: 4, trees: 0.45, far: 0.65, px: 1.5 },
};

/* haze shared by every material: distance and height, tinted toward the sun. Patched into three's fog chunk once. */
export const HAZE = {
  uHazeCol: { value: new THREE.Color(0.6, 0.7, 0.8) }, uHazeSun: { value: new THREE.Color(1, 0.8, 0.6) },
  uHazeK: { value: 0.0001 }, uHazeH: { value: 1 / 420 }, uHazeMax: { value: 0.82 }, uSunDirW: { value: new THREE.Vector3(0, 1, 0) },
  uFogLow: { value: 0 },
};
THREE.ShaderChunk.fog_pars_vertex = /* glsl */`#ifdef USE_FOG
  varying vec3 vHazeP;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */`#ifdef USE_FOG
  { vec4 hp = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
    hp = batchingMatrix * hp;
  #endif
  #ifdef USE_INSTANCING
    hp = instanceMatrix * hp;
  #endif
  vHazeP = (modelMatrix * hp).xyz; }
#endif`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */`#ifdef USE_FOG
  varying vec3 vHazeP;
  uniform vec3 uHazeCol, uHazeSun, uSunDirW; uniform float uHazeK, uHazeH, uHazeMax, uFogLow;
  vec3 applyHaze(vec3 col, vec3 wp) {
    vec3 v = wp - cameraPosition; float d = length(v); v /= max(d, 1e-3);
    /* exponential height falloff, integrated along the ray */
    float a = uHazeH, y0 = max(cameraPosition.y, 0.0), dy = v.y * d;
    float od = uHazeK * exp(-a * y0) * d * (abs(dy) > 1.0 ? (1.0 - exp(-a * dy)) / (a * dy) : 1.0);
    /* low ground mist (valleys at dawn, rain at night) */
    od += uFogLow * d * exp(-max(min(wp.y, cameraPosition.y), 0.0) / 60.0) * 0.5;
    float k = min(1.0 - exp(-od), uHazeMax);
    float s = pow(max(dot(v, uSunDirW), 0.0), 10.0);
    return mix(col, mix(uHazeCol, uHazeSun, s * 0.35), k);
  }
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */`#ifdef USE_FOG
  gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vHazeP);
#endif`;
/* every material that compiles with fog gets the haze uniforms */
const _obc = THREE.Material.prototype.onBeforeCompile;
export function hazeUniforms(shader) { Object.assign(shader.uniforms, HAZE); }
THREE.Material.prototype.onBeforeCompile = function (shader, renderer) { hazeUniforms(shader); _obc.call(this, shader, renderer); };

export class Engine {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, reversedDepthBuffer: true, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xffffff, 0.0001);   /* only switches USE_FOG on: the haze chunk above does the work */
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.25, 60000);
    this.q = QUALITY.high; this.qName = 'high'; this.dyn = 1; this.dynRes = true;
    this.size = new THREE.Vector2(1, 1); this.res = new THREE.Vector2(1, 1);
    this.rtMain = null; this.mips = [];
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.mDown = new THREE.ShaderMaterial({
      vertexShader: quadVert, depthTest: false, depthWrite: false,
      uniforms: { t: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uThresh: { value: 1.15 } },
      fragmentShader: /* glsl */`uniform sampler2D t; uniform vec2 uTexel; uniform float uFirst, uThresh; varying vec2 vUv;
        vec3 pre(vec3 c) { c = min(c, vec3(64.0)); if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= max(l - uThresh, 0.0) / max(l, 1e-4); } return c; }
        void main(){
          vec3 a = pre(texture2D(t, vUv + uTexel * vec2(-1.0, -1.0)).rgb), b = pre(texture2D(t, vUv + uTexel * vec2(1.0, -1.0)).rgb);
          vec3 c = pre(texture2D(t, vUv + uTexel * vec2(-1.0, 1.0)).rgb), d = pre(texture2D(t, vUv + uTexel * vec2(1.0, 1.0)).rgb);
          vec3 e = pre(texture2D(t, vUv).rgb);
          gl_FragColor = vec4((a + b + c + d) * 0.125 + e * 0.5, 1.0);
        }`,
    });
    this.mUp = new THREE.ShaderMaterial({
      vertexShader: quadVert, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true,
      uniforms: { t: { value: null }, uTexel: { value: new THREE.Vector2() }, uK: { value: 1 } },
      fragmentShader: /* glsl */`uniform sampler2D t; uniform vec2 uTexel; uniform float uK; varying vec2 vUv;
        void main(){ vec3 s = vec3(0.0);
          s += texture2D(t, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(t, vUv + uTexel * vec2(1.0, 0.0)).rgb + texture2D(t, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture2D(t, vUv + uTexel * vec2(0.0, 1.0)).rgb;
          s = s * 0.125 + texture2D(t, vUv).rgb * 0.5; gl_FragColor = vec4(s * uK, 1.0); }`,
    });
    this.mOut = new THREE.ShaderMaterial({
      vertexShader: quadVert, depthTest: false, depthWrite: false,
      uniforms: {
        tColor: { value: null }, tBloom: { value: null }, uBloom: { value: 0.09 }, uExposure: { value: 1 }, uVignette: { value: 0.32 },
        uTint: { value: new THREE.Vector3(1, 1, 1) }, uSat: { value: 1.05 }, uContrast: { value: 1.04 }, uTime: { value: 0 },
        uBlur: { value: 0 }, uBlurC: { value: new THREE.Vector2(0.5, 0.5) }, uFlash: { value: new THREE.Vector4(1, 0.5, 0.2, 0) }, uHurt: { value: 0 }, uFade: { value: 0 },
        uLetter: { value: 0 }, uGrain: { value: 1 }, uVeil: { value: new THREE.Vector4(1, 1, 1, 0) },
      },
      fragmentShader: /* glsl */`uniform sampler2D tColor, tBloom; uniform float uBloom, uExposure, uVignette, uSat, uContrast, uTime, uBlur, uHurt, uFade, uLetter, uGrain; uniform vec3 uTint; uniform vec2 uBlurC; uniform vec4 uFlash, uVeil; varying vec2 vUv;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        /* ACES filmic (Narkowicz fit) with a slightly lifted toe */
        vec3 film(vec3 x) { x *= 0.8; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
        void main(){
          vec2 d = vUv - uBlurC; float r = length(d);
          vec3 c = texture2D(tColor, vUv).rgb;
          if (uBlur > 0.001) {   /* streaks from the vanishing point, strongest at the frame edge */
            float k = uBlur * smoothstep(0.12, 0.75, r) * 0.085; float j = hash(vUv * 913.0 + uTime) - 0.5;
            vec3 s = c; for (int i = 1; i < 8; i++) s += texture2D(tColor, vUv - d * k * (float(i) + j) / 7.0).rgb;
            c = s / 8.0;
          }
          c = min(c, vec3(48.0));
          c += texture2D(tBloom, vUv).rgb * uBloom;
          c *= uExposure * uTint;
          c = mix(c, uVeil.rgb, uVeil.a);
          c += uFlash.rgb * uFlash.a;
          vec2 q = vUv - 0.5; float vg = dot(q, q);
          c *= 1.0 - uVignette * vg * 1.7;
          c = film(c);
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, uSat); c = (c - 0.5) * uContrast + 0.5;
          c = mix(c, vec3(0.42, 0.02, 0.0) * (0.35 + l), uHurt * smoothstep(0.08, 0.5, vg));   /* red at the edges when hit */
          c = pow(max(c, 0.0), vec3(1.0 / 2.2));
          c += (hash(vUv * 1031.0 + fract(uTime) * 61.0) - 0.5) * (0.004 + 0.02 * uGrain);
          c *= 1.0 - uFade;
          c *= step(uLetter, vUv.y) * step(uLetter, 1.0 - vUv.y);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.out = this.mOut.uniforms;
    this.setQuality('high');
    this._ft = []; this._slow = 0; this._fast = 0;
  }
  setQuality(name) {
    this.qName = name; this.q = QUALITY[name] || QUALITY.high; this.dyn = 1;
    this.rtMain?.dispose(); this.mips.forEach(m => m.dispose()); this.mips = [];
    this.rtMain = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.q.samples, colorSpace: THREE.LinearSRGBColorSpace, depthTexture: new THREE.DepthTexture(4, 4, THREE.FloatType) });
    for (let i = 0; i < this.q.bloom; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, colorSpace: THREE.LinearSRGBColorSpace }));
    this.resize();
  }
  resize(w = this.size.x, h = this.size.y) {
    this.size.set(w, h);
    const dpr = Math.min(window.devicePixelRatio || 1, 2), s = Math.min(this.q.scale, Math.sqrt((this.q.px || 9) * 1e6 / Math.max(1, w * h * dpr * dpr))) * this.dyn;
    const W = Math.max(8, Math.round(w * dpr * s)), H = Math.max(8, Math.round(h * dpr * s));
    this.renderer.setPixelRatio(dpr); this.renderer.setSize(w, h, false);
    this.rtMain.setSize(W, H); this.res.set(W, H);
    let mw = W, mh = H; for (const m of this.mips) { mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1); m.setSize(mw, mh); }
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  /* dynamic resolution: judge against the screen's own frame interval (learned from the fastest frames) */
  pace(dt) {
    if (!this.dynRes) return;
    const f = this._ft; f.push(dt); if (f.length > 90) f.shift(); if (f.length < 60) return;
    const s = [...f].sort((a, b) => a - b), base = Math.max(1 / 120, Math.min(1 / 50, s[4])), med = s[45];
    if (med > base * 1.45) { this._slow++; this._fast = 0; } else if (med < base * 1.12) { this._fast++; this._slow = 0; } else { this._slow = this._fast = 0; }
    if (this._slow > 45 && this.dyn > 0.55) { this.dyn = Math.max(0.55, this.dyn - 0.1); this._slow = 0; f.length = 0; this.resize(); }
    if (this._fast > 240 && this.dyn < 1) { this.dyn = Math.min(1, this.dyn + 0.1); this._fast = 0; f.length = 0; this.resize(); }
  }
  render(time) {
    const r = this.renderer; r.info.reset();
    r.setRenderTarget(this.rtMain); r.clear(); r.render(this.scene, this.camera);
    /* bloom chain */
    let src = this.rtMain.texture, sw = this.res.x, sh = this.res.y;
    this.quad.material = this.mDown;
    for (let i = 0; i < this.mips.length; i++) {
      this.mDown.uniforms.t.value = src; this.mDown.uniforms.uTexel.value.set(1 / sw, 1 / sh); this.mDown.uniforms.uFirst.value = i === 0 ? 1 : 0;
      r.setRenderTarget(this.mips[i]); r.render(this.qScene, this.ortho);
      src = this.mips[i].texture; sw = this.mips[i].width; sh = this.mips[i].height;
    }
    this.quad.material = this.mUp; const ac = r.autoClear; r.autoClear = false;
    for (let i = this.mips.length - 1; i > 0; i--) {
      this.mUp.uniforms.t.value = this.mips[i].texture; this.mUp.uniforms.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); this.mUp.uniforms.uK.value = 0.9;
      r.setRenderTarget(this.mips[i - 1]); r.render(this.qScene, this.ortho);
    }
    r.autoClear = ac;
    this.quad.material = this.mOut; this.out.tColor.value = this.rtMain.texture; this.out.tBloom.value = this.mips[0].texture; this.out.uTime.value = time;
    r.setRenderTarget(null); r.render(this.qScene, this.ortho);
  }
}
