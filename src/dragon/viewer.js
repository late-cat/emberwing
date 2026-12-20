// Test page for the dragon alone: /dragon.html?hdri=...&az=..&el=..&d=..  Hooks: __view(az, el, dist, ty, tz), __st({flap, fold, ...}),
// __freeze(phase | null), __P (the flight pose table, live), __ready.
import * as THREE from 'three';
import { Engine, HAZE } from '../render/engine.js';
import { loadSky, applySky } from '../render/sky.js';
import { Dragon } from './dragon.js';

const qs = new URLSearchParams(location.search);
const eng = new Engine(document.getElementById('c'));
eng.dynRes = false; eng.resize(innerWidth, innerHeight); addEventListener('resize', () => eng.resize(innerWidth, innerHeight));
const sun = new THREE.DirectionalLight(0xffffff, 3); eng.scene.add(sun); eng.scene.add(sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 200 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
const sky = await loadSky(`/assets/hdri/${qs.get('hdri') || 'kloofendal_48d_partly_cloudy_puresky_2k'}.hdr`, eng.renderer, { sunAz: +(qs.get('sunaz') ?? -2.2) });
applySky(eng.scene, sky, sun, { sunIntensity: 3.4 });
sun.position.copy(sky.sunDir).multiplyScalar(80);
HAZE.uHazeK.value = 0.00002; HAZE.uHazeCol.value.copy(sky.horizon); HAZE.uSunDirW.value.copy(sky.sunDir);
const dragon = new Dragon(); await dragon.load(qs.get('model') || '/assets/models/ashra.glb'); eng.scene.add(dragon.group);
dragon.uniforms.uSunCol.value.copy(sky.sunColor).multiplyScalar(3.4);
const view = { az: +(qs.get('az') ?? 0.6), el: +(qs.get('el') ?? 0.35), d: +(qs.get('d') ?? 34), ty: 0, tz: 0 };
let st = { flap: +(qs.get('flap') ?? 0.5), fold: +(qs.get('fold') ?? 0) }, frozen = qs.has('phase') ? +qs.get('phase') : null;
window.__view = (az, el, d, ty = 0, tz = 0) => Object.assign(view, { az, el, d, ty, tz });
window.__st = o => { Object.assign(st, o); Object.assign(dragon.s, o); };
window.__freeze = p => { frozen = p; };
let cam = null; window.__cam = (px, py, pz, tx, ty, tz, fov = 40) => { cam = px == null ? null : { p: [px, py, pz], t: [tx, ty, tz], fov }; };
window.__zero = () => { const z = v => Array.isArray(v[0]) ? v.forEach(z) : v.fill(0); Object.values(dragon.P).forEach(z); };
window.__P = dragon.P; window.__dragon = dragon; window.__eng = eng;
const clock = new THREE.Timer();
eng.renderer.setAnimationLoop(() => {
  clock.update(); const dt = Math.min(0.05, clock.getDelta());
  if (frozen != null) { dragon.phase = frozen; dragon.update(0, st); } else dragon.update(dt, st);
  const c = eng.camera; c.position.set(Math.sin(view.az) * Math.cos(view.el) * view.d, view.ty + Math.sin(view.el) * view.d, view.tz + Math.cos(view.az) * Math.cos(view.el) * view.d);
  c.lookAt(0, view.ty, view.tz); c.fov = 40;
  if (cam) { c.position.set(...cam.p); c.lookAt(...cam.t); c.fov = cam.fov; }
  c.updateProjectionMatrix();
  dragon.uniforms.uSunDirV.value.copy(sky.sunDir).transformDirection(c.matrixWorldInverse);
  eng.render(clock.getElapsed());
});
window.__ready = true;
