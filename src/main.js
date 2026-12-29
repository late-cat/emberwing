// Emberwing: the game. Engine, world, dragon and rider, flight, fire, the Crown's guns, HUD, story, endings.
import * as THREE from 'three';
import { Engine, HAZE } from './render/engine.js';
import { loadSky, applySky } from './render/sky.js';
import { CHAPTERS } from './data/chapters.js';
import { STORY } from './data/story.js';
import { Terrain } from './world/terrain.js';
import { Water } from './world/water.js';
import { City } from './world/city.js';
import { Forest } from './world/forest.js';
import { Clouds } from './world/clouds.js';
import { Dragon } from './dragon/dragon.js';
import { Rider, EYE } from './dragon/rider.js';
import { Flight, TUNE } from './game/flight.js';
import { Enemies } from './game/enemies.js';
import { Soldiers } from './game/soldiers.js';
import { Debris } from './fx/debris.js';
import { FX } from './fx/fx.js';
import { UI } from './ui/ui.js';
import { Menu, SHOP, DIFF } from './ui/menu.js';
import { Audio } from './audio/audio.js';

const qs = new URLSearchParams(location.search), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rnd = (a, b) => a + Math.random() * (b - a);
const canvas = document.getElementById('c'), ui = new UI(document.getElementById('ui'));
const SAVE_KEY = 'emberwing.save.v2';
const FRESH = () => ({ ch: 0, ups: {}, embers: 0, owned: ['ember'], flame: 'ember', best: {}, honour: 50, hits: 0, falls: 0, burned: 0, q: null, sens: 1, invert: false, vol: 0.8, mvol: 0.7, svol: 1, fov: 78, blur: true, shake: 1, grain: true, dyn: true, cam: 'fp', diff: 'rider', marks: true, hints: true, rise: true, rollv: true });
const save = Object.assign(FRESH(), JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'));
const persist = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));
const eng = new Engine(canvas); eng.resize(innerWidth, innerHeight); addEventListener('resize', () => eng.resize(innerWidth, innerHeight));
/* laptops with integrated graphics start a step down */
const gpu = (() => { try { const gl = eng.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; } catch { return ''; } })();
eng.setQuality(qs.get('q') || save.q || (/Apple|Intel/i.test(gpu) ? 'medium' : 'high'));
const scene = eng.scene, camera = eng.camera;
const sun = new THREE.DirectionalLight(0xffffff, 3); scene.add(sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(eng.q.shadow, eng.q.shadow); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.7;
const terrain = new Terrain(), water = new Water(), city = new City(), forest = new Forest(), dragon = new Dragon(), rider = new Rider(), flight = new Flight(), fx = new FX(eng.qName === 'low' ? 3500 : 6500), audio = new Audio(), clouds = new Clouds(), soldiers = new Soldiers(), debris = new Debris(eng.qName === 'low' ? 300 : 700);
scene.add(terrain.group, water.mesh, city.group, forest.group, dragon.group, clouds.mesh, fx.mesh, soldiers.group, fx.light, fx.light2, debris.mesh);
const enemies = new Enemies(scene, city, fx, flight);
flight.bind(canvas);
const camQq = new THREE.Quaternion();
const G = window.__ew = { head: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, fov: 78 }, eng, terrain, water, city, forest, clouds, dragon, rider, flight, fx, enemies, soldiers, ui, audio, save, debris, camRoll: 0, ch: null, sky: null, time: 0, mode: 'boot', cam: 'fp', hp: 100, fire: 1, fireLock: false, honour: save.honour, trauma: 0, hurtFx: 0, stat: { hits: 0, falls: 0, burned: 0, homes: 0, t: 0, embers: 0 }, modeT: 0, said: {}, chIndex: 0, warnedHomes: false };
const lock = () => { try { canvas.requestPointerLock?.()?.catch?.(() => { }); } catch { } };
const lv = id => save.ups[id] || 0;
const rankOf = () => { const sc = Math.round(clamp(save.honour * 0.5 + save.ch * 14 + Object.values(save.ups).reduce((a, b) => a + b, 0) * 3 - save.falls * 2, 0, 100)); return STORY.ranks.filter(r => sc >= r[0]).pop()[1]; };
/* settings and purchases onto the running systems */
function apply() {
  flight.sensK = save.sens; flight.invertY = save.invert; audio.volume(save.vol); audio.mix(save.mvol, save.svol);
  if (save.q && save.q !== eng.qName) { eng.setQuality(save.q); sun.shadow.mapSize.set(eng.q.shadow, eng.q.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; }
  eng.dynRes = save.dyn && !qs.has('fixed'); if (!eng.dynRes && eng.dyn !== 1) { eng.dyn = 1; eng.resize(); }
  eng.out.uGrain.value = save.grain ? 1 : 0; G.cam = save.cam; flight.guard = save.rise;
  const f = SHOP.flames.find(x => x.id === save.flame) || SHOP.flames[0]; fx.uniforms.uFireTint.value.fromArray(f.col); fx.uniforms.uTintK.value = f.id === 'ember' ? 0 : 0.85; dragon.uniforms.uSeam.value.set(f.id === 'ember' ? 1.6 : f.col[0] * 1.3, f.id === 'ember' ? 0.75 : f.col[1] * 1.3, f.id === 'ember' ? 0.32 : f.col[2] * 1.3);
}

// ---------- world
async function loadChapter(i) {
  const ch = CHAPTERS[i]; G.chIndex = i; G.ch = ch; audio.act = ch.id; ui.loading(0.1, `Flying to ${ch.name}`);
  fx.clear(); debris.clear(); enemies.reset(); G.sky?.texture.dispose();
  const sky = G.sky = await loadSky(`/assets/hdri/${qs.get('hdri') || ch.hdri}.hdr`, eng.renderer, { sunAz: ch.sunAz });
  applySky(scene, sky, sun, { sunIntensity: ch.night ? 0.5 : 3.3, envIntensity: 1 });
  const hm = Math.max(sky.horizon.r, sky.horizon.g, sky.horizon.b, 1e-3);
  HAZE.uHazeK.value = ch.grade.haze; HAZE.uHazeCol.value.copy(sky.horizon).multiplyScalar(0.7 * Math.min(1, hm) / hm);
  HAZE.uHazeSun.value.copy(sky.sunColor).multiplyScalar(0.9); HAZE.uSunDirW.value.copy(sky.sunDir);
  eng.out.uTint.value.fromArray(ch.grade.tint); eng.out.uSat.value = ch.grade.sat; eng.out.uContrast.value = ch.grade.contrast; eng.out.uExposure.value = ch.exposure;
  ui.loading(0.3, 'Raising the land'); await terrain.load(ch, sky); water.setup(terrain, sky, ch);
  ui.loading(0.55, 'Building the city'); await city.build(ch, terrain, terrain.meta, eng.q.far);
  forest.roof = (x, z) => city.roofAt(x, z) > 0;
  terrain.setOccupancy(city.occupancy()); soldiers.build(city, terrain); G.seen = new Set();
  /* the first chapter's gunners are green: slower, and wider of the mark */
  G.threat = [{ rate: 0.72, err: 1.7 }, { rate: 0.9, err: 1.25 }, { rate: 1, err: 1 }][i] || { rate: 1, err: 1 };
  ui.loading(0.75, 'Planting the forest'); await forest.build(ch, terrain, (x, z) => city.clearAt(x, z), eng.q.trees, [...(city.gardens || []), ...city.parks, ...city.bare.map(b => [b[0], b[1], b[2], 2])]);
  clouds.build(ch, sky);
  fx.setSky(sky, ch); dragon.uniforms.uSunCol.value.copy(sky.sunColor).multiplyScalar(3.3);
  startPos(); G.hp = 100; G.fire = 1; G.stat = { hits: 0, falls: 0, burned: 0, homes: 0, t: 0, embers: 0 }; G.said = {}; G.total = city.targets.length;
  goals(); ui.loading(1, ''); await eng.renderer.compileAsync(scene, camera).catch(() => { }); ui.loaded();
}
function startPos() { const c = G.ch.city, a = (G.ch.roads?.[0] ?? 0.35) + 2.4, x = c.x + Math.cos(a) * 1900, z = c.z + Math.sin(a) * 1900; let top = 0; for (let d = 0; d < 700; d += 50) top = Math.max(top, terrain.surfaceAt(x - Math.cos(a) * d, z - Math.sin(a) * d));
  flight.place(x, Math.max(c.h + 240, top + 190), z, Math.atan2(-Math.cos(a), -Math.sin(a))); G.camRoll = 0; }
fx.groundAt = (x, z) => terrain.surfaceAt(x, z);
const ground = (x, z) => Math.max(terrain.surfaceAt(x, z), city.roofAt(x, z));
const hard = (x, z) => Math.max(terrain.surfaceAt(x, z), city.solidAt(x, z));   /* what stops her: land, water, and the few buildings too massive to break */
function goals() { ui.goals(city.targets.map(t => ({ name: t.target, done: t.fire || t.dead }))); }

/* the sun's shadow box follows the action, snapped to texels so edges do not crawl */
const sv = new THREE.Vector3(), m4a = new THREE.Matrix4(), m4b = new THREE.Matrix4();
function placeSun(focus, radius) {
  const cam = sun.shadow.camera, d = G.sky.sunDir, tex = radius * 2 / sun.shadow.mapSize.x;
  if (cam.right !== radius) { cam.left = cam.bottom = -radius; cam.right = cam.top = radius; cam.near = 10; cam.far = 3200; cam.updateProjectionMatrix(); }
  sun.position.copy(focus).addScaledVector(d, 1600); m4a.lookAt(sun.position, focus, THREE.Object3D.DEFAULT_UP); m4b.copy(m4a).invert();
  sv.copy(focus).applyMatrix4(m4b); sv.x = Math.round(sv.x / tex) * tex; sv.y = Math.round(sv.y / tex) * tex; sv.applyMatrix4(m4a);
  sun.target.position.copy(sv); sun.position.copy(sv).addScaledVector(d, 1600); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
}

// ---------- events from the world
city.onIgnite = it => {
  terrain.scorch(it.x, it.z, it.r * 1.35 + 7, 1); if (it.kind === 'weapon' || it.kind === 'prop') soldiers.heat(it.x, it.y, it.z, 5);
  if (it.kind === 'soldier' || it.kind === 'prop') return;
  audio.at('ignite', it, 0.5); if (Math.abs(it.x - camera.position.x) + Math.abs(it.z - camera.position.z) < 1500) fx.catch(it, city);
  if (it.target) { goals(); ui.toast(`${it.target.toUpperCase()} IS BURNING`, 3); audio.play('goal', 0.7); audio.voice('kael_goal', 0.7); if (G.mode === 'play') { if (Math.random() < 0.5) cry(0.9, 0.7); else audio.play('roar', 0.8, 0.7); } }
  const mil = it.military; G.stat.burned++; G.stat.embers += it.target ? 30 : mil && it.kind !== 'wall' ? 6 : 0;
  const d = it.target ? 5 : mil ? (it.kind === 'wall' ? 0 : 1) : !it.byHer ? 0 : it.kind === 'landmark' ? -6 : -2.5; G.honour = clamp(G.honour + d, 0, 100);   /* homes that catch from a neighbour or an exploding magazine are the fire's doing, not hers: they used to turn a careful run into the bad ending */
  if (!mil && it.byHer) { G.stat.homes++; if (!G.warnedHomes || G.stat.homes % 12 === 0) { G.warnedHomes = true; ui.toast('HOMES ARE BURNING · HONOUR FALLS', 3.5, 'bad'); } }
};
/* She went through something. What flies off depends on what it was; it costs her speed and some blood, and a home is still a home */
city.onSmash = (it, dx, dz, sp) => {
  const tent = /tent|stall|cart/.test(it.name), wood = /timber|barn|mill|granary|crane|tavern|warehouse/.test(it.name), wall = it.kind === 'wall' || /tower|stone|armoury|magazine/.test(it.name), big = clamp(it.r * it.h / 110, 0.25, 2.6), y = clamp(flight.pos.y, it.y + it.h * 0.35, it.y + it.h * 0.9), vx = dx * sp * 0.5, vz = dz * sp * 0.5, S = it.r * 0.6;
  if (tent) { debris.burst('cloth', 5, it.x, it.y + it.h * 0.6, it.z, S, vx, vz, 8); debris.burst('plank', 6, it.x, it.y + 1, it.z, S, vx, vz, 7); }
  else { if (wall || !wood) debris.burst('stone', Math.round(13 * big), it.x, y, it.z, S, vx, vz, 8); if (wood || it.kind === 'house') { debris.burst('beam', Math.round(8 * big), it.x, y, it.z, S, vx, vz, 10); debris.burst('plank', Math.round(7 * big), it.x, y, it.z, S, vx, vz, 11); } if (it.kind === 'house' || it.kind === 'tower') debris.burst('tile', Math.round(14 * big), it.x, it.y + it.h * 0.85, it.z, S, vx, vz, 10); }
  fx.wreck(it.x, it.y, it.z, it.r, it.h, dx * sp, dz * sp, tent ? 0.3 : 1); soldiers.blast(it.x, it.z, it.r + 3); audio.at(tent ? 'snap' : 'collapse', it, tent ? 0.7 : 1); if (!tent) audio.at('boom', it, 0.45 * Math.min(1, big));
  if (it.target) { goals(); ui.toast(`${it.target.toUpperCase()} IS DOWN`, 3); audio.play('goal', 0.7); audio.voice('kael_goal', 0.7); }
  const mil = it.military; if (it.kind !== 'prop') { G.stat.burned++; G.stat.embers += it.target ? 30 : mil && it.kind !== 'wall' ? 6 : 0; G.honour = clamp(G.honour + (it.target ? 5 : mil ? (it.kind === 'wall' ? 0 : 1) : it.kind === 'landmark' ? -6 : -2.5), 0, 100); if (!mil) { G.stat.homes++; if (!G.warnedCrash) { G.warnedCrash = true; ui.toast('HOMES ARE FALLING · HONOUR FALLS', 3.5, 'bad'); } } }
};
city.onLand = (it, x, z) => { const y = terrain.surfaceAt(x, z); for (let i = 0; i < 4; i++) fx.dust(x + rnd(-6, 6), y, z + rnd(-6, 6), 4); debris.burst('stone', 16, x, y + 3, z, 6, 0, 0, 7); audio.at('collapse', { x, y, z }, 0.9); audio.at('boom', { x, y, z }, 0.5); soldiers.blast(x, z, 9); G.trauma = Math.max(G.trauma, 0.45 * near({ x, y, z }, 260)); };
function crashed(list) {
  let w = 0; for (const it of list) w += /tent|cart|stall/.test(it.name) ? 0.15 : clamp(it.r * it.h / 130, 0.4, 1.8); w = Math.min(w, 2.4);
  flight.speed *= 1 - 0.13 * Math.min(1.6, w); flight.pitchV += (Math.random() - 0.35) * 0.25 * w; flight.yawV += (Math.random() - 0.5) * 0.35 * w; G.trauma = Math.min(1, Math.max(G.trauma, 0.35 + 0.3 * w)); hurt(5 * w, 'ground');
  /* what she tears loose flies on with her, past the rider's eyes */
  const v = flight.vel, f = flight.fwd, p = flight.pos, n = Math.round(6 + 8 * w), it = list[0], y = p.y + 1; const px = p.x + f.x * 15, pz = p.z + f.z * 15; debris.burst(/tent|cart|stall/.test(it.name) ? 'cloth' : it.kind === 'wall' || /tower|stone/.test(it.name) ? 'stone' : 'plank', n, px, y + f.y * 15, pz, 7, v.x * 1.5, v.z * 1.5, 9, 0.5); if (w > 0.35) debris.burst('tile', n, px, y + f.y * 15, pz, 7, v.x * 1.5, v.z * 1.5, 10, 0.5);
  for (let i = 0; i < 3 + 4 * w; i++) fx.add(px + rnd(-6, 6), y + rnd(-3, 3), pz + rnd(-6, 6), { v: [v.x * rnd(0.5, 0.95), rnd(0, 5), v.z * rnd(0.5, 0.95)], life: rnd(0.7, 1.5), s0: 2.5, s1: rnd(8, 13), kind: 1, col: [0.48, 0.44, 0.38, 0.5], drag: 1.1, f0: 4, f1: 40, rv: rnd(-0.5, 0.5) });
}
city.onDestroy = it => { if (it.kind === 'soldier' || it.kind === 'prop') return; fx.dust(it.x, it.y + 3, it.z, 3); audio.at('collapse', it, 0.6); G.trauma = Math.max(G.trauma, 0.25 * near(it, 300)); };
city.onExplode = it => { const big = it.magazine || it.boss ? 3.2 : it.big ? 2.3 : 1.3; soldiers.blast(it.x, it.z, big * 11); terrain.scorch(it.x, it.z, big * 14, 1); fx.blast(it.x, it.y + it.h * 0.5, it.z, big, 0.07); audio.at('boom', it, 1); G.trauma = Math.max(G.trauma, 0.8 * near(it, 500)); eng.out.uFlash.value.set(1, 0.55, 0.2, 0.5 * near(it, 600)); };
const near = (p, r) => clamp(1 - Math.hypot(p.x - flight.pos.x, (p.y || 0) - flight.pos.y, p.z - flight.pos.z) / r, 0, 1);
enemies.onTell = (type, p, d) => { if (type === 'dragonbane') { ui.warn('THE DRAGONBANE'); audio.play('charge', 0.9); } else if (type === 'cannon') audio.at('fuse', p, 0.5); else if (type === 'ballista') audio.at('creak', p, 0.6); };
enemies.onShot = (type, p, d) => { audio.at(type === 'archers' ? 'volley' : type === 'ballista' ? 'twang' : type === 'dragonbane' ? 'bigboom' : 'cannon', p, type === 'dragonbane' ? 1 : 0.85); if (type === 'dragonbane') { ui.warn(''); G.trauma = Math.max(G.trauma, 0.5); } };
enemies.onNear = (type, d) => { audio.play(type === 'arrow' ? 'whizz' : 'whoosh', 0.5); if (type !== 'arrow') G.trauma = Math.max(G.trauma, 0.18); };
enemies.onBurst = (p, d, big) => { audio.at(big ? 'boom' : 'flak', p, big ? 1 : 0.8); G.trauma = Math.max(G.trauma, (big ? 0.9 : 0.35) * clamp(1 - d / (big ? 220 : 90), 0, 1)); };
soldiers.onBurn = a => { G.stat.embers += 1; if (G.time - (G.screamAt || 0) > 0.3) { G.screamAt = G.time; audio.at('scream', a, 1.4, 800); } };
soldiers.onAlarm = a => { if (G.time - (G.shoutAt || 0) > 0.6) { G.shoutAt = G.time; audio.at(Math.random() < 0.8 ? 'shout' : 'hey', a, 1.9, 800); } };
enemies.onUnhook = broke => { ui.hint(''); ui.toast(broke ? 'CHAIN BROKEN' : 'THE CHAIN SLIPS', 2); audio.play('snap', 0.8); };
flight.onScrape = k => { hurt(4 + k * 9, 'ground'); fx.dust(flight.pos.x, flight.pos.y - 6, flight.pos.z, 2); };
flight.wild = (x, z) => { const c = G.ch?.city; if (!c || Math.hypot(x - c.x, z - c.z) < c.r + 45) return false; for (const s of city.sites) if (s.kind !== 'house' && Math.hypot(x - s.x, z - s.z) < s.r + 40) return false; return true; };   /* open country: no town, no camp */
flight.onRise = () => { if (G.mode !== 'play') return; G.trauma = Math.max(G.trauma, 0.12); audio.play('flap', 1); if (G.time - (G.riseSaid ?? -99) > 25) { G.riseSaid = G.time; ui.hint('Ashra pulls up by herself <small>(Settings, Controls: Automatic rise)</small>', 3.5); } };
flight.onRoll = () => { audio.play('roll', 0.6); audio.voice('kael_roll', 0.35); };
function hurt(amount, type, pos) {
  if (G.mode !== 'play') return;
  const a = amount * (1 - 0.15 * lv('scales')) * DIFF[save.diff].dmg; G.hp -= a; G.stat.hits++; G.hurtFx = Math.min(1, G.hurtFx + a / 18); G.trauma = Math.min(1, G.trauma + a / 22);
  audio.play(type === 'arrow' ? 'tick' : 'hit', clamp(a / 14, 0.3, 1));
  if (type === 'bolt') { ui.hint('Hooked! Mash <b>SPACE</b> to break the chain', 5); say('hook'); audio.voice('kael_hooked'); }
  else if (a > 8 && Math.random() < 0.6) audio.voice(G.hp < 35 ? 'kael_low' : 'kael_hit');
  if (a > 8) { audio.play(Math.random() < 0.5 ? 'pain' : 'roar', 0.8); for (let i = 0; i < 8; i++) fx.ember(flight.pos.x + rnd(-4, 4), flight.pos.y + rnd(-2, 2), flight.pos.z + rnd(-4, 4), 0.3); }
  if (G.hp <= 0) die();
}
/* Ashra screams: the high cry that carries down a valley (it comes back as an echo). Her head lifts and her jaws open with it. */
function cry(v = 0.95, delay = 0) { audio.play('screech', v * 1.5, delay); G.cryAt = G.time + delay; G.growlT = 5 + delay; }
function say(key) { const L = STORY.chapters[G.ch.id].lines[key]; if (!L || G.said[key]) return; G.said[key] = true; ui.say(L[0], L[1], 5.5); audio.voiceUntil = 0; audio.voice(`line_${G.ch.id}_${key}`); }

// ---------- modes
function setMode(m) { G.mode = m; G.modeT = 0; ui.showHud(m === 'play'); if (m !== 'play') { ui.warn(''); flight.fire = false; } }
const menu = new Menu(ui, { save, persist, apply, audio, eng, rankOf,
  play: (i, fresh) => { audio.init(); if (fresh) { Object.assign(save, { honour: 50, hits: 0, falls: 0, burned: 0 }); G.honour = 50; persist(); prologue(); } else chapterCard(i); },
  reset: () => { const keep = { q: save.q, sens: save.sens, vol: save.vol }; for (const k of Object.keys(save)) delete save[k]; Object.assign(save, FRESH(), keep); G.honour = 50; persist(); apply(); menu.open('home'); } });
function title() { setMode('title'); audio.stopVoice(); ui.say?.('', '', 0); eng.out.uLetter.value = 0; rider.setFP(false); audio.music('menu'); menu.back = null; menu.open('home');
  /* she is found over the river (the owner's pick for the home screen) */
  const rv = G.ch?.features.find(f => f.t === 'river'); if (rv) { const a = rv.pts[1], b = rv.pts[2]; G.rv = { i: 1, d: 1 }; flight.place(a[0] + (b[0] - a[0]) * 0.25, 170, a[1] + (b[1] - a[1]) * 0.25, Math.atan2(b[0] - a[0], b[1] - a[1])); } }
function prologue() { audio.voiceUntil = 0; audio.voice('prologue'); ui.show({ cls: 'card', kicker: 'PROLOGUE', lines: STORY.prologue, pace: 2.2, buttons: [{ label: 'Continue', primary: true, fn: () => chapterCard(0) }] }); setMode('card'); }
async function chapterCard(i) {
  setMode('card');
  if (G.chIndex !== i || !G.ch) { ui.hide(); await loadChapter(i); }
  else if (city.burning.size || city.items.some(t => t.dead)) { ui.hide(); await loadChapter(i); }
  const ch = CHAPTERS[i], S = STORY.chapters[ch.id]; audio.voiceUntil = 0; audio.voice('card_' + ch.id); audio.music(ch.id === 'capital' ? 'boss' : 'menu');
  ui.show({ cls: 'card', kicker: `CHAPTER ${S.numeral} · ${ch.sub.toUpperCase()}`, title: ch.name.toUpperCase(), sub: S.brief, lines: [`“${S.kael}”`, S.goal],
    extra: `<div class="keys"><b>MOUSE</b><span>Steer: she follows your eyes</span><b>HOLD CLICK</b><span>Breathe fire</span><b>W · S</b><span>Beat the wings · Flare and slow</span><b>SHIFT</b><span>Boost</span><b>A · D</b><span>Barrel roll to dodge</span><b>SPACE</b><span>Break a chain</span></div>`,
    buttons: [{ label: 'Fly', primary: true, fn: () => { audio.init(); intro(); } }, { label: 'Back', fn: () => title() }], foot: S.tips[Math.floor(Math.random() * S.tips.length)] });
}
function intro() { ui.hide(); startPos(); G.summonT = 0.7; G.diveAt = G.time; G.cam = save.cam; setMode('intro'); G.hp = 100; G.fire = 1; rider.setFP(false); lock(); audio.play('roar', 0.9); cry(0.9, 1.7); G.cryNext = G.time + 20; audio.music(G.ch.id === 'capital' ? 'boss' : 'battle'); }
function play() { setMode('play'); rider.setFP(G.cam === 'fp'); say('start'); if (save.hints) ui.hint('<b>HOLD CLICK</b> to breathe fire · dive until it says <b>Fire reaches</b>', 9); if (!flight.locked) lock(); }
function die() { if (G.mode !== 'play') return; setMode('dead'); G.stat.falls++; audio.voiceUntil = 0; audio.voice('kael_fall'); audio.play('roar', 0.8, 0.5); audio.play('fall', 0.8); ui.toast('ASHRA FALLS', 3, 'bad'); enemies.hook = null; flight.hooked = 0; }
function respawn() { startPos(); G.hp = 70; G.fire = 1; enemies.shots.length = 0; eng.out.uFade.value = 1; setMode('play'); rider.setFP(G.cam === 'fp'); ui.toast('SHE RISES AGAIN', 3); audio.voiceUntil = 0; audio.voice('kael_rise'); }
function win() { setMode('won'); say('done'); audio.play('roar', 1); cry(1, 0.5); audio.music('calm'); rider.setFP(false); }
function results() {
  setMode('results'); document.exitPointerLock?.();
  const s = G.stat, last = G.chIndex === CHAPTERS.length - 1, bonus = 150 + Math.round(G.honour), earned = s.embers + bonus;
  save.honour = G.honour; save.hits += s.hits; save.falls += s.falls; save.burned += s.burned; save.ch = Math.max(save.ch, G.chIndex + 1); save.embers += earned;
  const b = save.best[G.ch.id]; if (!b || s.t < b.t) save.best[G.ch.id] = { t: s.t, hits: s.hits, honour: G.honour }; persist();
  ui.show({ cls: 'results', kicker: `CHAPTER ${STORY.chapters[G.ch.id].numeral} COMPLETE`, title: G.ch.name.toUpperCase(),
    extra: `<div class="stat"><div>${s.burned}<span>structures burned</span></div><div>${s.hits}<span>hits taken</span></div><div>${s.falls}<span>falls</span></div><div>${Math.floor(s.t / 60)}:${String(Math.floor(s.t % 60)).padStart(2, '0')}<span>time</span></div></div>
      <div class="honour"><i style="left:${G.honour}%"></i></div><div class="sub" style="margin-top:0;font-size:18px">Honour: ${G.honour < 35 ? 'the people fear you' : G.honour < 60 ? 'the people are watching' : 'the people cheer you'}</div>
      <div class="earn"><b>+${earned}</b> embers<small>${s.embers} from the fires · ${bonus} for the victory and your honour</small></div>`,
    buttons: [{ label: last ? 'The ending' : 'Next chapter', primary: true, fn: () => { audio.play('ui', 0.6); last ? ending() : chapterCard(G.chIndex + 1); } }, { label: 'The Roost', fn: () => { menu.back = results2; menu.open('roost'); } }] });
}
const results2 = () => { const last = G.chIndex === CHAPTERS.length - 1; last ? ending() : chapterCard(G.chIndex + 1); };
function ending() {
  setMode('ending'); const E = STORY.endings[G.honour >= 50 ? 'liberator' : 'tyrant'], sc = Math.round(clamp(G.honour * 0.6 + 40 - save.falls * 6 - save.hits * 0.15, 0, 100)), rank = STORY.ranks.filter(r => sc >= r[0]).pop()[1];
  audio.music(G.honour >= 50 ? 'calm' : 'dark');
  ui.show({ cls: 'ending', kicker: 'THE END', title: E.title, lines: E.text, pace: 3,
    extra: `<div class="stat" style="margin-top:20px"><div>${save.burned}<span>structures burned</span></div><div>${save.hits}<span>hits taken</span></div><div>${save.falls}<span>falls</span></div><div>${rank}<span>rider rank</span></div></div>`,
    buttons: [{ label: 'Return to the roost', primary: true, fn: () => { loadChapter(0).then(title); } }], foot: 'Emberwing · thank you for flying' });
}
function settings(back) { menu.back = back; menu.open('settings'); }
function pause() {
  if (G.mode !== 'play') return; setMode('pause'); audio.hush(true);
  ui.show({ cls: 'pause', title: 'PAUSED', buttons: [
    { label: 'Resume', primary: true, fn: resume }, { label: 'Restart chapter', fn: () => { audio.hush(false); chapterCard(G.chIndex); } }, { label: 'Settings', fn: () => settings(pauseAgain) }, { label: 'Quit to title', fn: () => { audio.hush(false); audio.music(null); loadChapter(0).then(title); } }] });
}
const pauseAgain = () => { G.mode = 'play'; pause(); };
function resume() { ui.hide(); audio.hush(false); setMode('play'); lock(); }
flight.onLock = locked => { if (!locked && G.mode === 'play' && !qs.has('auto')) pause(); };
flight.onKey = (code, down) => {
  if (!down) return;
  if (code === 'KeyF') G.showStats = !G.showStats;
  if (G.mode !== 'play') return;
  if (code === 'KeyA') flight.barrel(-1); if (code === 'KeyD') flight.barrel(1);
  if (code === 'KeyC') { G.cam = G.cam === 'fp' ? 'chase' : 'fp'; rider.setFP(G.cam === 'fp'); }
  if (code === 'KeyW' && Math.random() < 0.25) audio.voice('kael_up');
  if (code === 'Space' && enemies.pull()) { G.trauma = Math.max(G.trauma, 0.3); audio.play('strain', 0.6); }
  if (code === 'Escape') pause();
};
canvas.addEventListener('click', () => { audio.init(); if (G.mode === 'play' && !flight.locked) lock(); });

// ---------- frame
const camF = new THREE.Vector3(), eye = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), mouth = new THREE.Vector3(), throat = new THREE.Vector3(), fdir = new THREE.Vector3(), tgt = new THREE.Vector3(), camQ = new THREE.Euler();
const timer = new THREE.Timer(); let acc = 0, scorchT = 0, burnFxT = 0, fps = 60;
function autopilot(dt, radius, alt) {
  /* circle the city: used by the title and by the flight out after a win */
  const c = G.ch.city, a = Math.atan2(flight.pos.x - c.x, flight.pos.z - c.z), r = Math.hypot(flight.pos.x - c.x, flight.pos.z - c.z);
  const tx = c.x + Math.sin(a + 0.5) * radius, tz = c.z + Math.cos(a + 0.5) * radius;
  flight.aimYaw = Math.atan2(tx - flight.pos.x, tz - flight.pos.z); flight.aimPitch = clamp((c.h + alt - flight.pos.y) / 250, -0.3, 0.3);
}
/* the home screen's flight: up and down the river, low over the water, turning back at each end of the valley */
function riverPilot(dt = 0) {
  const rv = G.ch.features.find(f => f.t === 'river'); if (!rv) return false;
  const W = rv.pts.slice(1, -1), R = G.rv || (G.rv = { i: 1, d: 1 }); if (R.i >= W.length || R.i < 0) { R.i = 1; R.d = 1; }
  const w = W[R.i]; if (Math.hypot(w[0] - flight.pos.x, w[1] - flight.pos.z) < 280) { R.i += R.d; if (R.i >= W.length || R.i < 0) { R.d = -R.d; R.i += 2 * R.d; } }
  const t = W[R.i]; flight.aimYaw = Math.atan2(t[0] - flight.pos.x, t[1] - flight.pos.z);
  flight.aimPitch = clamp((Math.max(150, ground(flight.pos.x, flight.pos.z) + 120) - flight.pos.y) / 220, -0.3, 0.3);
  /* after a burst of fire she banks hard away and comes back to the river (G.peel is set as the fire starts) */
  if (G.peel > 0) { const was = G.peel; G.peel -= dt; if (was >= 2.4 && G.peel < 2.4) G.peelDir = -(G.peelDir || 1); if (G.peel < 2.4) { const k = Math.sin(Math.PI * (2.4 - G.peel) / 2.4); flight.aimYaw += (G.peelDir || 1) * 0.92 * k; flight.aimPitch += 0.16 * k; } }
  return true;
}
/* The strike. A dragon does not switch her fire on: she draws her neck back, her chest fills and lights, and then she throws
   it. `press`: the trigger is held; W: how long the draw takes. Once begun it always ends in a shot (a quick tap gives one
   sharp burst), and if she stopped less than half a second ago she goes on without drawing again. Returns whether fire is out. */
function strike(dt, press, W) {
  let on = false; if (press && !G.firing && !(G.windT > 0)) { if (G.time - (G.fireEnd ?? -9) < 0.5) on = true; else { G.windT = 1e-4; G.windFor = W; G.onDraw?.(); } }
  if (G.windT > 0) { G.windT += dt; if (G.windT >= G.windFor) { G.windT = 0; G.holdT = 0.32; on = true; } }
  else if (G.firing) { G.holdT -= dt; on = press || G.holdT > 0; }
  if (G.firing && !on) G.fireEnd = G.time; G.wind = G.windT > 0 ? G.windT / G.windFor : 0; return on;
}
/* her face follows what she burns: the line of the mouth is brought onto the line of the fire (degrees, added to the look) */
const qi = new THREE.Quaternion(), va = new THREE.Vector3(), vb = new THREE.Vector3();
function faceFire(dt, on, line, want) {
  const A = G.face || (G.face = { y: 0, p: 0 }); if (!on) { const k = Math.exp(-dt * 4); A.y *= k; A.p *= k; return; }
  qi.copy(flight.quat).invert(); va.copy(line).applyQuaternion(qi); vb.copy(want).applyQuaternion(qi); const k = (1 - Math.exp(-dt * 9)) * 57.3;
  A.y = clamp(A.y + (Math.atan2(vb.x, vb.z) - Math.atan2(va.x, va.z)) * k, -42, 42); A.p = clamp(A.p - (Math.asin(clamp(vb.y, -1, 1)) - Math.asin(clamp(va.y, -1, 1))) * k, -40, 46);
}
/* The two fire lights. `on`: she is breathing fire (the big light is then placed by the caller); otherwise the big light
   goes to the nearest burning building (set in the frame's fire loop), so a street on fire lights its neighbours. */
function fireLight(on, power) {
  const fl = 0.8 + 0.2 * Math.sin(G.time * 31) * Math.sin(G.time * 17.3);
  fx.lightK += ((on ? 1 : 0) - fx.lightK) * (on ? 0.22 : 0.08);
  fx.light2.position.copy(mouth).addScaledVector(fdir, 4.5); fx.light2.position.y += 0.4; fx.light2.intensity = 70 * fx.lightK * fl;
  if (on || fx.lightK > 0.05) { G.glowK = 0; fx.light.intensity = power * fx.lightK * fl; }
  else { const b = G.nearBurn; G.glowK = (G.glowK || 0) + ((b ? G.nearBurnK : 0) - (G.glowK || 0)) * 0.05; if (b) { fx.light.position.set(b.x, b.y + b.h * 0.8 + 7, b.z); } fx.light.intensity = 1500 * G.glowK * (0.85 + 0.15 * Math.sin(G.time * 9.1) * Math.sin(G.time * 5.3)); }
}
function breathe(dt) {
  const press = flight.fire && G.mode === 'play' && !G.fireLock && G.fire > 0;
  if (G.mode !== 'play' && G.mode !== 'title') { G.windT = 0; G.wind = 0; }
  G.onDraw = () => { if (G.mode === 'title') { audio.play('breath_start', 0.75); G.growlT = 7; return; } audio.play('breath_start', 1); if (G.time - (G.burnSaid ?? -99) > 7 && audio.voice('kael_burn', 0.7)) G.burnSaid = G.time; };
  const want = G.mode === 'play' ? strike(dt, press, 0.35) && G.fire > 0 : false;
  const cap = 6 * (1 + 0.33 * lv('breath')), regen = (flight.agl > 160 ? 0.21 : 0.07);
  if (G.firing) G.fire = Math.max(0, G.fire - dt / cap); else if (!(G.windT > 0)) G.fire = Math.min(1, G.fire + dt * regen);
  if (G.fire <= 0) G.fireLock = true; if (G.fireLock && G.fire > 0.18) G.fireLock = false;
  /* mouth: at the end of the head bone; fire goes to where the rider looks, within the neck's reach */
  const hb = dragon.bones.head; dragon.mouth(mouth, tmp2, throat);
  if (G.mode === 'title') {   /* on the home screen she shows what she is: a burst of fire straight ahead every quarter minute or so */
    G.tfT = (G.tfT ?? 5) - dt; const pr = G.tfT < 0; if (G.tfT < -3.1) G.tfT = 10 + Math.random() * 8; const on = strike(dt, pr, 0.75);
    G.fireT = on ? (G.firing ? G.fireT + dt : 0) : 0; fdir.copy(flight.fwd); fdir.y -= 0.2; fdir.normalize(); faceFire(dt, on || G.wind > 0, tmp2, fdir);   /* a steady line: the fire does not swing about with the neck's throw */
    if (G.wind > 0.3) fx.maw(throat, mouth, fdir, flight.vel, dt, (G.wind - 0.3) / 0.75);
    if (on) { fx.maw(throat, mouth, fdir, flight.vel, dt); if (G.fireT > 0.05) fx.breath(mouth, fdir, flight.vel, dt, 1.3 * (1 + Math.exp(-G.fireT * 7)), clamp(G.fireT / 0.09, 0.5, 1)); if (!G.firing) { audio.play('screech', 0.95); G.growlT = 6; G.peel = 5.0; G.trauma = Math.max(G.trauma, 0.2); } fx.light.position.copy(mouth).addScaledVector(fdir, 30); }
    fireLight(on, 2600); G.firing = on; return;
  }
  const dHit = terrain.rayHit(eye, flight.aimDir, 420, 6); tgt.copy(eye).addScaledVector(flight.aimDir, dHit > 0 ? dHit : 260);
  /* roofs stop the eye ray too */
  let onRoof = false; for (let t = 20; t < (dHit > 0 ? dHit : 260); t += 8) { tmp.copy(eye).addScaledVector(flight.aimDir, t); if (tmp.y < city.roofAt(tmp.x, tmp.z)) { let a = t - 8, b = t; for (let i = 0; i < 5; i++) { const m = (a + b) / 2; tmp.copy(eye).addScaledVector(flight.aimDir, m); if (tmp.y < city.roofAt(tmp.x, tmp.z)) b = m; else a = m; } tgt.copy(eye).addScaledVector(flight.aimDir, b); onRoof = true; break; } }
  /* a steady hand: fire that would pass just beside a target she can reach is laid on it (a tower at 200 m is three degrees wide) */
  { let best = null, bm = 1; const lim = tgt.distanceTo(eye) + 30; for (const t of city.targets) { if (t.fire || t.dead) continue; const dx = t.x - eye.x, dz = t.z - eye.z, d = Math.hypot(dx, dz); if (d > 250 || d < 12) continue; const h = Math.hypot(flight.aimDir.x, flight.aimDir.z) || 1e-3, along = (dx * flight.aimDir.x + dz * flight.aimDir.z) / h; if (along < 0) continue; const y = eye.y + flight.aimDir.y / h * along, side = Math.abs(dx * flight.aimDir.z - dz * flight.aimDir.x) / h, over = Math.max(0, y - (t.y + t.h), t.y - y), m = Math.hypot(Math.max(0, side - t.r * 0.6), over) / (5 + d * 0.045);
      if (m < bm && (along < lim || onRoof && tgt.distanceTo(eye) > 40 && along < lim + 40)) { bm = m; best = t; tmp.set(t.x, clamp(y, t.y + t.h * 0.2, t.y + t.h * 0.82), t.z); } } if (best) { tgt.copy(tmp).addScaledVector(tmp2.set(eye.x - tmp.x, 0, eye.z - tmp.z).normalize(), best.r * 0.5); onRoof = true; } G.lockOn = best; }
  dragon.mouth(mouth, tmp2, throat);   /* (tmp2 was borrowed) */
  fdir.copy(tgt).sub(mouth); const dist = fdir.length(); fdir.normalize();
  if (fdir.dot(flight.fwd) < 0.35) fdir.lerp(flight.fwd, 0.6).normalize();
  const reach = 220, inReach = dist < reach + 8; ui.aim(inReach, want, inReach && !!G.lockOn);
  /* the fire's light: at her mouth (jaw, neck, wings), and where the jet lands (walls, roofs, ground) */
  G.fireT = want ? (G.firing ? G.fireT + dt : 0) : 0; const ramp = clamp(G.fireT / 0.09, 0.5, 1); faceFire(dt, want || G.wind > 0, tmp2, fdir);
  if (want) { if (inReach) fx.light.position.copy(tgt).addScaledVector(fdir, -9), fx.light.position.y += 6; else fx.light.position.copy(mouth).addScaledVector(fdir, 50); }
  fireLight(want, 3400 * (0.4 + 0.6 * ramp));
  if (want && !G.firing) { G.trauma = Math.max(G.trauma, 0.34); if (G.time - (G.fireCryAt || -99) > 4.5) { G.fireCryAt = G.time; audio.play('screech', 1.35); G.growlT = 6; } }
  G.firing = want; if (G.wind > 0.3) fx.maw(throat, mouth, tmp2, flight.vel, dt, (G.wind - 0.3) / 0.75);
  if (!want) return;
  fx.maw(throat, mouth, fdir, flight.vel, dt); if (G.fireT > 0.05) fx.breath(mouth, fdir, flight.vel, dt, 1 + Math.exp(-G.fireT * 7), ramp);   /* the first instant is the hardest: one sharp blast, then the steady jet */
  const heat = dt * 2.3 * (1 + 0.25 * lv('heat')) * (DIFF[save.diff].burn || 1);   /* a beacon tower takes about 1.3 s of fire on the middle setting: one good pass */
  const end = Math.min(dist, reach);
  for (const t of [30, 58, 88, 120, 152, 186, end]) { if (t > dist + 4) continue; tmp.copy(mouth).addScaledVector(fdir, t); if (t !== end && tmp.y < terrain.surfaceAt(tmp.x, tmp.z) - 3) continue;   /* (measured against roofs, this threw away every shot at the side of a tower: only its top could be lit) */ const r = 6.5 + t * 0.048; city.heat(tmp.x, tmp.y, tmp.z, r, heat * (t === end ? 1 : 0.55)); soldiers.heat(tmp.x, tmp.y, tmp.z, r * 0.8); }
  if (inReach) { scorchT -= dt; if (scorchT <= 0) { scorchT = 0.06; const gy = terrain.surfaceAt(tgt.x, tgt.z); if (gy > 0.05) { if (G.fireT > 0.1 + dist / 205) { const b = onRoof && city.struck(tgt.x, tgt.y, tgt.z, va, vb); if (b) fx.scorch(va.x, va.y, va.z, 6, fdir, true); else fx.scorch(tgt.x, gy, tgt.z, 8, fdir, false); } terrain.scorch(tgt.x, tgt.z, 10, 1); } else fx.splash(tgt.x, tgt.z, 1.8); } }
  G.trauma = Math.max(G.trauma, 0.16);
}
function frame() {
  if (G.slow && (G.fc = (G.fc || 0) + 1) % G.slow) return;   /* test hook: run every nth frame, to see the game at a laptop's frame rate */
  timer.update(); const dt = Math.min(0.05, timer.getDelta()); G.time += dt; G.modeT += dt; eng.pace(dt); fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  const M = G.mode, live = M !== 'pause' && M !== 'boot';
  if (live) {
    if (M === 'title') { if (!riverPilot(dt)) autopilot(dt, 1050, 330); } else if (M === 'card' || M === 'results' || M === 'ending') autopilot(dt, 1050, 330);
    if (M === 'intro') { if (G.summonT > 0 && (G.summonT -= dt) <= 0) { audio.voiceUntil = 0; audio.voice('kael_summon'); } flight.aimPitch = -0.12; if (G.modeT > 5.2) play(); }
    if (M === 'won') { autopilot(dt, 1400, 520); if (G.modeT > 7.5) results(); }
    if (M === 'dead') { flight.aimPitch = -1.2; flight.stun = 1; G.hp = 0; eng.out.uFade.value = clamp((G.modeT - 1.2) / 1.6, 0, 1); if (G.modeT > 3.1) respawn(); }
    else eng.out.uFade.value = Math.max(0, eng.out.uFade.value - dt * 0.9);
    if (G.auto) G.auto(dt);
    TUNE.staminaUse = 0.062 * (1 - 0.15 * lv('wings')); TUNE.staminaGain = 0.09 * (1 + 0.3 * lv('wings'));
    flight.wingPhase = dragon.phase;
    acc += dt; while (acc > 0) { const h = Math.min(acc, 1 / 120); flight.step(h, hard); acc -= h; }
    if (M === 'play' && flight.rollT <= 0.2) { const broke = city.crash(flight.pos, flight.vel, 5 + 3 * (1 - flight.fold)); if (broke) crashed(broke); }
    dragon.group.position.copy(flight.pos); dragon.group.quaternion.copy(flight.quat);
    const ly = Math.atan2(Math.sin(flight.aimYaw - flight.yaw), Math.cos(flight.aimYaw - flight.yaw)), lp = flight.aimPitch - flight.pitch;
    const crying = G.cryAt != null && G.time > G.cryAt && G.time < G.cryAt + 1.9; if (crying && !G.wasCry) G.trauma = Math.max(G.trauma, 0.22); G.wasCry = crying;
    fx.saddle = M === 'play' && G.cam === 'fp'; dragon.coilK = fx.saddle ? 0.5 : 1;   /* from the saddle the full draw would hold her neck up across the target */
    dragon.update(dt, { fire: G.firing ? 1 : 0, speedK: flight.speedK, idle: G.firing || M === 'dead' ? 0 : clamp(1 - (Math.abs(ly) + Math.abs(lp)) * 4, 0, 1), flap: flight.flap, fold: flight.fold, wind: G.wind || 0, windFor: G.windFor, lookYaw: ly * 32 + (G.face?.y || 0), lookPitch: -lp * 30 + (G.face?.p || 0) - (crying ? 13 : 0) - (M === 'title' && (G.firing || G.wind > 0) ? 22 : 0),   /* on the home screen she lifts her head to throw the fire out level, across the picture */ yawRate: flight.yawV, pitchRate: flight.pitchV, jaw: G.firing ? 1 : G.wind > 0 ? G.wind * 0.45 : crying ? 0.62 : (M === 'dead' ? 0.8 : 0), ember: G.firing ? 0.95 : G.wind > 0 ? 0.6 + G.wind * 0.4 : 0.55 + (1 - G.hp / 100) * 0.3 });
    dragon.uniforms.uDamage.value = 1 - G.hp / 100;
    /* her voice: a growl, a snarl or a call every few seconds, a roar as she tips into a fast dive, a snarl when she is driven hard */
    G.growlT = (G.growlT ?? 4) - dt; if (G.growlT < 0 && (M === 'play' || M === 'title' || M === 'intro')) { G.growlT = M === 'title' ? 7 + Math.random() * 7 : 4.5 + Math.random() * 6; if (!G.firing) { const u = Math.random(); if (M === 'title' && u > 0.62) cry(0.7); else audio.play(u < 0.45 ? 'growl' : u < 0.85 ? 'snarl' : 'roar', M === 'title' ? 0.55 : u < 0.85 ? 0.95 : 0.6); const hb = dragon.bones.head; if (hb) { dragon.mouth(tmp); for (let i = 0; i < 5; i++) fx.add(tmp.x, tmp.y, tmp.z, { v: [flight.vel.x * 0.9, flight.vel.y * 0.9 + 1, flight.vel.z * 0.9], life: 1.6 + Math.random(), s0: 0.5, s1: 2.6, kind: 1, col: [0.16, 0.15, 0.14, 0.4], drag: 1.2, f0: 10, f1: 40 }); } } }
    if (M === 'play') { if (flight.pitch < -0.5 && flight.speed > 58 && G.time - (G.diveAt || 0) > 22) { G.diveAt = G.time; audio.voice('kael_dive', 0.75); }
      if (flight.pitch < -0.55 && flight.speed > 66 && G.time - (G.roarAt || -99) > 13) { G.roarAt = G.time; if (Math.random() < 0.65) cry(0.95); else audio.play('roar', 0.9); G.growlT = 5; }
      /* and now and then for no reason but that she is a dragon */
      if (G.time > (G.cryNext ?? (G.cryNext = G.time + 12)) && !G.firing) { cry(0.9); G.cryNext = G.time + 24 + Math.random() * 22; }
      if (flight.boosting && !G.wasBoost && G.time - (G.snarlAt || -99) > 5) { G.snarlAt = G.time; audio.play('snarl', 0.85); } G.wasBoost = flight.boosting; }
    rider.pose(dt, { bank: flight.roll, pitch: flight.pitch, speedK: flight.speedK, lookYaw: ly, lookPitch: lp });
  }
  dragon.group.updateMatrixWorld(true);
  /* cameras */
  rider.eyeTo(eye);
  const sh = G.trauma * G.trauma;
  if (G.camFn) G.camFn(camera, dt);
  else if (M === 'play' && G.cam === 'fp' || M === 'dead') {
    /* Her head, not a bolted camera: it is thrown against every acceleration (out of a turn, down in a pull-up, back on a
       wing beat) on a spring, nods with the stroke, rolls with the dragon, and the wind buffets it harder the faster she goes. */
    const H = G.head, loc = tmp2.copy(flight.accel).applyQuaternion(camQq.copy(flight.quat).invert());
    const tx = clamp(-loc.x * 0.011, -0.4, 0.4), ty = clamp(-loc.y * 0.012, -0.32, 0.24), tz = clamp(-loc.z * 0.03, -0.45, 0.3) - flight.surge * 0.06;
    const hs = Math.min(dt, 0.033);
    H.vx += ((tx - H.x) * 70 - H.vx * 10) * hs; H.x += H.vx * hs; H.vy += ((ty - H.y) * 70 - H.vy * 10) * hs; H.y += H.vy * hs; H.vz += ((tz - H.z) * 55 - H.vz * 9) * hs; H.z += H.vz * hs;
    rider.eyeTo(eye, H.x, H.y, H.z);
    /* She rolls; the view does not roll all the way with her. It takes under half of a bank, and takes it late, so the horizon
       tips a little while her neck and wings roll over in front of you. In a barrel roll the view lifts off her shoulders and
       stays near level to watch her go round beneath it, then settles back into the saddle. */
    const ru = flight.rollT > 0 ? 1 - clamp(flight.rollT / 0.95, 0, 1) : -1, lift = ru >= 0 ? Math.sin(ru * Math.PI) ** 0.75 : 0;
    /* (that was the rule until a player asked to roll with her. Now the rider goes all the way round, bank and barrel roll alike;
       the steady view is a setting) */
    const full = save.rollv, spin = full ? flight.rollSpin : 0; G.camRoll += (flight.roll * (full ? 1 : 0.42) - G.camRoll) * (1 - Math.exp(-dt * (full ? 11 : 3.2)));
    camQq.setFromEuler(camQ.set(-flight.pitch, flight.yaw, -(G.camRoll + spin + (!full && ru >= 0 ? -flight.rollDir * Math.sin(ru * Math.PI * 2) * 0.3 : 0)), 'YXZ'));
    up.set(0, 1, 0).applyQuaternion(camQq);
    if (lift > 0 && !full) eye.lerp(tmp.set(0, EYE.y + 2.7, EYE.z - 6.4).applyQuaternion(camQq).add(flight.pos), lift);
    camera.position.copy(eye); camera.up.copy(up); look.copy(eye).addScaledVector(flight.aimDir, 60).addScaledVector(flight.fwd, 22); camera.lookAt(look);
    const air = clamp((flight.speed - 30) / 70, 0, 1), t = G.time, buf = (air * air * 0.011 + (flight.boosting ? 0.004 : 0) + (G.firing ? 0.003 : 0)) * save.shake;
    camera.rotateX(Math.sin(dragon.phase - 0.5) * 0.016 * flight.flap * (1 - flight.fold) + (Math.sin(t * 31.7) + Math.sin(t * 47.3 + 1.3)) * buf * 0.5 - H.vy * 0.012);
    camera.rotateZ(H.vx * 0.02 + (Math.sin(t * 23.1 + 2.0) + Math.sin(t * 38.9)) * buf * 0.5); camera.rotateY((Math.sin(t * 27.9 + 0.7)) * buf * 0.4);
    const fovT = save.fov + flight.speedK * 21 + (flight.boosting ? 6 : 0) + flight.surge * 1.4 * flight.flap - flight.brake * 5;
    H.fov += (fovT - H.fov) * Math.min(1, dt * 4); camera.fov = H.fov; camera.near = 0.1;
    const sk = sh * save.shake; camera.rotateZ((Math.random() - 0.5) * sk * 0.06); camera.rotateX((Math.random() - 0.5) * sk * 0.05); camera.rotateY((Math.random() - 0.5) * sk * 0.05);
  } else if (M === 'play') {
    /* outside view: a camera on a long spring behind her; it swings wide in turns, drops back as she speeds up, and banks with her */
    const back = 29 + flight.speedK * 12, C = G.chase || (G.chase = { yaw: flight.yaw, pitch: 0 }), wr = a => Math.atan2(Math.sin(a), Math.cos(a)); if (Math.abs(wr(flight.yaw - C.yaw)) > 1.2) C.yaw = flight.yaw; C.yaw += wr(flight.yaw - C.yaw) * (1 - Math.exp(-dt * 3.4)); C.pitch += (flight.pitch - C.pitch) * (1 - Math.exp(-dt * 3));
    /* (held at a fixed distance and only its bearing lags: on a spring in the open it was left behind, and in a turn she slid out of the picture) */
    camera.position.set(0, (G.chUp ?? 14) - C.pitch * 3, -back).applyEuler(camQ.set(-C.pitch * 0.6, C.yaw, 0, 'YXZ')).add(flight.pos); { const g = terrain.surfaceAt(camera.position.x, camera.position.z) + 3; if (camera.position.y < g) camera.position.y = g; } up.set(0, 1, 0).applyQuaternion(flight.quat).lerp(tmp2.set(0, 1, 0), 0.72).normalize(); camera.up.lerp(up, Math.min(1, dt * 5)).normalize();
    look.copy(flight.pos).addScaledVector(flight.fwd, 15).addScaledVector(flight.aimDir, 13); look.y -= 2.5; camera.lookAt(look); G.head.fov += (60 + flight.speedK * 20 + (flight.boosting ? 5 : 0) - G.head.fov) * Math.min(1, dt * 4); camera.fov = G.head.fov; camera.near = 0.5;
    const sk = (sh + flight.speedK * flight.speedK * 0.05) * save.shake; camera.rotateZ((Math.random() - 0.5) * sk * 0.04); camera.rotateX((Math.random() - 0.5) * sk * 0.03);
  } else if (M === 'intro') {
    /* from her face, round her shoulder, into her eyes */
    const u = clamp(G.modeT / 5.2, 0, 1), e = u * u * (3 - 2 * u), ang = 2.75 - e * 2.75, dist = 10.5 - e * 9.9, h = 4.6 * (1 - e) * (1 - e) + 0.2 * (1 - e);
    tmp.set(Math.sin(ang) * dist * 0.3, h + Math.sin(e * Math.PI) * 1.6, Math.cos(ang) * -dist + 1.2 * (1 - e)).applyQuaternion(flight.quat).add(eye);   /* from ahead and above, over her head (clear of the wings), down into her eyes */
    { const lk = clamp((u - 0.55) / 0.45, 0, 1); camera.position.copy(tmp); camera.up.set(0, 1, 0).applyQuaternion(flight.quat).lerp(tmp2.set(0, 1, 0), 0.5); look.copy(eye).addScaledVector(flight.fwd, lk * lk * 60); } camera.lookAt(look); camera.fov = 50 + e * 28; camera.near = 0.15;
    if (u > 0.6) rider.setFP(true);   /* her head and hair are hidden (by distance from the eye) before the view comes down through them */
  } else {
    /* title and cards: a slow turn round dragon and rider; after a win, a wide shot falling behind */
    const won = M === 'won', t = 0.75 + Math.sin(G.time * 0.05) * 0.5, dist = won ? 34 + G.modeT * 9 : 28 + Math.sin(G.time * 0.07) * 3;
    /* in her own frame (so a banked turn does not show her belly): above and ahead of the shoulder, looking down the neck at the rider */
    if (won) tmp.set(Math.sin(t) * dist, 11 + Math.sin(G.time * 0.08) * 3, Math.cos(t) * dist - 10).applyEuler(camQ.set(0, flight.yaw, 0)).add(flight.pos);
    else tmp.set(Math.sin(t) * dist, 10 + Math.sin(G.time * 0.08) * 2, Math.cos(t) * dist + 3).applyQuaternion(camQq.setFromEuler(camQ.set(-flight.pitch, flight.yaw, -flight.roll * 0.6, 'YXZ'))).add(flight.pos);
    camera.position.copy(tmp); camera.up.set(0, 1, 0); camera.lookAt(look.copy(eye).addScaledVector(flight.fwd, won ? 0 : 2.5)); if (!won) { camera.rotateY(0.19); camera.rotateX(-0.1); }   /* she sits a little high in the frame: room below and ahead for the fire */   /* the owner's choice: from her right and ahead, looking down on rider and back (the first placement), a little further out; turned a touch so she sits right of the menu */
    camera.fov = won ? 50 : 36; camera.near = 0.3;
  }
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  if (live) {
    breathe(dt);
    if (M === 'play') {
      G.stat.t += dt;
      /* an outpost that sees her sounds its horn; the city rings its bells (the bell loop) */
      for (const st of city.sites) if (st.kind !== 'hamlet' && !G.seen.has(st.id) && Math.hypot(st.x - flight.pos.x, st.z - flight.pos.z) < 720) { G.seen.add(st.id); audio.at('horn', { x: st.x, y: terrain.heightAt(st.x, st.z), z: st.z }, 1, 1800); }
      if (!G.seen.has('city') && Math.hypot(G.ch.city.x - flight.pos.x, G.ch.city.z - flight.pos.z) < G.ch.city.r + 520) { G.seen.add('city'); audio.at('horn', { x: G.ch.city.x, y: G.ch.city.h, z: G.ch.city.z }, 1, 2400); }
      if (soldiers.caller && soldiers.men > 0.05 && Math.random() < dt * (0.35 + soldiers.men * 0.9)) audio.at('shout', soldiers.caller, 1.7, 800);
      enemies.hardK = (G.honour < 35 ? 1.25 : 1) * DIFF[save.diff].rate * G.threat.rate; enemies.errK = G.threat.err; if (G.stat.t > 3.5) enemies.update(dt, G.time, hurt);
      const done = city.targets.filter(t => t.fire || t.dead).length;
      if (!enemies.lateOn && done >= 3) { enemies.lateOn = true; say('half'); if (G.ch.id === 'fort') setTimeout(() => { G.said.late = false; say('late'); }, 6000); }
      if (G.ch.id === 'capital' && enemies.bossState.silent) say('silent');
      if (done >= G.total && G.total > 0) { G.winT = (G.winT || 0) + dt; if (G.winT > 3) { G.winT = 0; win(); } }
      /* she mends above the guns */
      if (enemies.alert < 0.04 && flight.agl > 200 && save.diff !== 'dragonlord') G.hp = Math.min(100, G.hp + dt * 2.6);
      ui.meters(G.hp / 100, G.fire, flight.stamina); ui.alt(flight.agl, flight.agl < 150); ui.warn(enemies.bossState.charge > 0 ? 'THE DRAGONBANE' : flight.edge > 0.3 ? 'THE STORM WALL TURNS HER BACK' : '');
      /* markers on what still stands */
      /* In view: a diamond on the target. Not in view: no diamond in the picture, but a line on the sign at the left or right edge, whichever
         is the shorter way to turn. (What is behind the camera is told by its direction from the camera. The projected depth cannot tell:
         with the reversed depth buffer it is never above 1, and everything behind the player was drawn ahead of her, mirrored.) */
      const W = innerWidth, H = innerHeight, list = [], cf = camera.getWorldDirection(camF), hd = Math.atan2(cf.x, cf.z), edge = { l: [], r: [] }, back = []; let best = null, bs = 0, bc = 0;
      for (const t of city.targets) { if (t.fire || t.dead) continue; tmp.set(t.x, t.y + t.h + 6, t.z); const d = tmp.distanceTo(camera.position), ahead = tmp2.copy(tmp).sub(camera.position).dot(cf) > 1, turn = Math.atan2(Math.sin(Math.atan2(tmp2.x, tmp2.z) - hd), Math.cos(Math.atan2(tmp2.x, tmp2.z) - hd)); tmp.project(camera); const x = (tmp.x * 0.5 + 0.5) * W, y = (-tmp.y * 0.5 + 0.5) * H;
        if (ahead && x > 30 && x < W - 30) { if (y > 30 && y < H - 30) list.push({ x, y, d, name: t.target }); else list.push({ x, y: y < H / 2 ? 34 : H - (Math.abs(x - W / 2) < 390 ? 112 : 34), d, off: y < H / 2 ? 'up' : 'dn', name: t.target }); continue; }
        const m = { d, name: t.target, turn: Math.abs(turn), sd: turn > 0 ? 'l' : 'r' }; if (m.turn > 2.2) { back.push(m); bs += Math.sin(turn); bc += Math.cos(turn); } else edge[m.sd].push(m); if (!best || d < best.d * (best.name === G.turnTo ? 0.8 : 1)) best = m; }
      /* what lies more or less straight behind goes on one sign, all together: either way round is as good, and a town split between
         both edges tells nobody where to turn. The side changes only when the other is clearly the shorter way. */
      if (back.length) { const mid = Math.atan2(bs, bc); if (!G.backSide || Math.abs(mid) < 2.9) G.backSide = mid > 0 ? 'l' : 'r'; for (const m of back) { m.sd = G.backSide; edge[m.sd].push(m); } } else G.backSide = null;
      for (const k of ['l', 'r']) { const was = G.edgeTop || (G.edgeTop = {}); edge[k].sort((p, q) => p.d * (was[k] === p.name ? 0.85 : 1) - q.d * (was[k] === q.name ? 0.85 : 1)); was[k] = edge[k][0]?.name; }
      G.turnTo = best?.name; G.lostT = !list.length && best ? (G.lostT || 0) + dt : 0;
      ui.edges(save.marks ? edge : { l: [], r: [] }, Math.max(H / 2, 112 + 25 * city.targets.length), save.marks && G.lostT > 0.7 ? { side: edge.l.length > edge.r.length ? 'l' : edge.r.length > edge.l.length ? 'r' : best.sd, behind: back.length * 2 >= edge.l.length + edge.r.length } : null);   /* (toward most of them) */
      /* names on the nearest ones, four at most, each only where it has room: never over another name, the target list, the height scale or
         the bars. One that is showing keeps its place until something clearly nearer wants it, so names do not flicker */
      { const placed = [[0, 0, 290, 56 + 25 * city.targets.length], [W - 132, H / 2 - 150, W, H / 2 + 150], [W / 2 - 360, H - 90, W / 2 + 360, H]], ey = Math.max(H / 2, 112 + 25 * city.targets.length), shown = G.named || (G.named = new Set()), now = new Set(); if (edge.l.length) placed.push([0, ey - 46, 300, ey + 46]); if (edge.r.length) placed.push([W - 420, ey - 46, W, ey + 46]); if (ui.hintT > 0) placed.push([W / 2 - 310, H - (ui.sayT > 0 ? 275 : 160), W / 2 + 310, H - 95]);   /* (nor over the hint) */
        for (const m of [...list].sort((p, q) => p.d * (shown.has(p.name) ? 0.8 : 1) - q.d * (shown.has(q.name) ? 0.8 : 1))) { m.label = false; if (m.off || now.size >= 4) continue; const w = (m.name.length * 7.4 + 26) / 2, b = [m.x - w, m.y + 12, m.x + w, m.y + 60]; if (b[0] < 4 || b[2] > W - 4 || placed.some(r => b[0] < r[2] + 4 && b[2] > r[0] - 4 && b[1] < r[3] + 4 && b[3] > r[1] - 4)) continue; m.label = true; placed.push(b); now.add(m.name); } G.named = now; }
      ui.mark(save.marks ? list : []);
      /* shots that will meet her if she holds her line: marked in red, so a cannon ball is seen coming */
      { const th = [];
        for (const s of enemies.shots) { if (s.type !== 'ball' && s.type !== 'great' && s.type !== 'bolt') continue;
          tmp.copy(flight.pos).sub(s.p); const d = tmp.length(); if (d > 480 || d < 8) continue; tmp2.copy(s.v).sub(flight.vel); if (tmp.dot(tmp2) < 0.965 * d * tmp2.length()) continue;
          tmp.copy(s.p).project(camera); let x = (tmp.x * 0.5 + 0.5) * W, y = (-tmp.y * 0.5 + 0.5) * H; if (tmp2.copy(s.p).sub(camera.position).dot(cf) < 1) { x = W - x; y = H - y; const k = Math.max(Math.abs(x - W / 2) / (W / 2), Math.abs(y - H / 2) / (H / 2), 1e-3); x = W / 2 + (x - W / 2) / k; y = H / 2 + (y - H / 2) / k; }
          th.push({ x: clamp(x, 40, W - 40), y: clamp(y, 40, H - 40), d }); if (th.length >= 6) break; }
        ui.threat(th); }
    }
    /* fires: every burning thing gets flames and smoke, thinned when many burn or far away */
    /* the fire budget: a set number of flames, shared so that what is near burns in full however many burn behind it */
    const nb = city.burning.size, B = G.burnList || (G.burnList = []); let nearFire = 0, fxp = null; B.length = 0;
    for (const it of city.burning) { if (it.kind === 'soldier') continue; const d = Math.hypot(it.x - camera.position.x, it.z - camera.position.z); if (d > 2600) continue; B.push([d, it]); const k = clamp(1 - d / 500, 0, 1); if (k > nearFire) { nearFire = k; fxp = it; } }
    B.sort((a, b) => a[0] - b[0]); { let left = fx.cap * 0.36, smoke = 30; for (const [d, it] of B) { const lod = d > 450 ? 3.6 : d > 220 ? 1.82 : 1, need = fx.flames(it) / lod, share = clamp(left / Math.max(need * 6, 1), 0.14, 1), sm = clamp(smoke / 22, 0.07, 1) * (it.h < 5 ? 0.3 : 1); left = Math.max(0, left - need * share); smoke = Math.max(0, smoke - sm); fx.burnAt(it, dt, city, share * (d > 1400 ? 0.5 : 1), sm, d); } }
    G.nearBurn = fxp; G.nearBurnK = nearFire;
    water.uniforms.uFire.value.set(fxp ? fxp.x : 0, 0, fxp ? fxp.z : 0, Math.min(1, nb * 0.2) * 1.2);
    /* beacon baskets and camp fires */
    for (const f of city.fires) { const it = f.it; if (it && (it.dead || it.fire)) continue; const x = it ? it.x : f.x, z = it ? it.z : f.z; if (Math.abs(x - camera.position.x) + Math.abs(z - camera.position.z) < 1900) { if (f.smoke) fx.chimney({ x, y: it.y + it.h * f.top, z, rate: 3, size: f.size, col: [0.1, 0.1, 0.1, 0.55] }, dt); else fx.standing(x, it ? it.y + it.h * f.top : f.y, z, f.size, dt); } }
    /* ruins go on smoking for minutes: tall dark columns that pale as the heat goes out of them, and low flames while it lasts */
    { const nr = city.ruins.length, rr = clamp(44 / Math.max(nr, 1), 0.14, 1), cp = camera.position;
      for (const it of city.ruins) { const d = Math.abs(it.x - cp.x) + Math.abs(it.z - cp.z); if (d > 3200) continue; const e = it.ember, big = Math.min(2.4, 0.8 + it.h / 20), c = 0.16 + (1 - e) * 0.16;
        if (Math.random() < dt * 0.7 * rr * (0.3 + e)) fx.add(it.x + rnd(-0.25, 0.25) * it.r, it.y + it.h * 0.42, it.z + rnd(-0.25, 0.25) * it.r, { v: [fx.wind.x * 0.5, rnd(7, 10), fx.wind.z * 0.5], life: rnd(12, 18), s0: rnd(3, 5) * big, s1: rnd(18, 28) * big, kind: 1, col: [c, c, c * 1.03, 0.8], drag: 0.07, buoy: 0.6, f0: 12, f1: 46, rv: rnd(-0.2, 0.2), glow: e * 0.4 });
        if (e > 0.25 && d < 1600 && Math.random() < dt * 7 * rr * e && it.set) { city.skin(it, (Math.random() * 480) | 0, va, vb); if (va.y > it.y + 0.2) { const z0 = rnd(1.4, 3.2) * big * (0.5 + e * 0.5); fx.add(va.x, va.y - z0 * 0.12, va.z, { v: [0, 0, 0], life: rnd(0.8, 1.5), s0: z0, s1: z0 * 0.7, kind: 2, col: [1, 0.9, 0.8, 1], drag: 0 }); } }
        if (d < 900 && Math.random() < dt * 1.2 * rr * e && it.set) { city.skin(it, (Math.random() * 480) | 0, va, vb); fx.ember(va.x, Math.max(va.y, it.y), va.z); } } }
    terrain.tick(dt);
    water.spray(fx, camera.position, dt); debris.update(dt, (x, z) => terrain.surfaceAt(x, z)); fx.tick(dt, camera.position); soldiers.update(dt, camera.position, flight, fx);
    city.update(dt, camera.position, G.time, camera); forest.update(camera.position, G.time, camera); clouds.update(dt, camera); fx.update(dt, camera);
    eng.out.uVeil.value.set(HAZE.uHazeCol.value.r * 1.25, HAZE.uHazeCol.value.g * 1.25, HAZE.uHazeCol.value.b * 1.25, clouds.veil * 0.92); water.update(G.time); ui.tick(dt);
    G.trauma = Math.max(0, G.trauma - dt * 1.3); G.hurtFx = Math.max(0, G.hurtFx - dt * 0.7);
    eng.out.uHurt.value = Math.max(G.hurtFx, G.hp < 30 && M === 'play' ? 0.35 + 0.15 * Math.sin(G.time * 5) : 0);
    eng.out.uFlash.value.w = Math.max(0, eng.out.uFlash.value.w - dt * 2.2);
    eng.out.uBlur.value = G.camFn || M !== 'play' || !save.blur ? 0 : Math.max(0, flight.speedK * 1.5 - 0.12) + (flight.boosting ? 0.3 : 0) + flight.surge * 0.06;
    /* the air itself: threads of mist tearing past, cloud wisps up high, vapour off the wingtips in hard turns and dives */
    if (M === 'play' || M === 'intro' || M === 'won') {
      const air = clamp((flight.speed - 34) / 55, 0, 1); fx.streaks(camera.position, flight.vel, flight.speed, air);
      if (flight.pos.y > G.ch.city.h + 200 && Math.random() < dt * (0.6 + air * 2)) fx.wisp(camera.position, flight.vel);
      const gk = clamp((Math.abs(flight.yawV) + Math.abs(flight.pitchV)) * flight.speed / 9.8 / 4 - 0.25, 0, 1) + clamp(flight.speedK * 1.6 - 0.6, 0, 1);
      if (gk > 0.05 && Math.random() < dt * 60) for (const b of ['f2R3', 'f2L3']) { const bn = dragon.bones[b]; if (bn) fx.vortex(bn.getWorldPosition(tmp), flight.vel, Math.min(1, gk)); }
    }
    eng.out.uLetter.value += ((M === 'intro' || M === 'won' ? 0.09 : 0) - eng.out.uLetter.value) * Math.min(1, dt * 3);
    audio.listener = camera.position;
    audio.frame(dt, { surge: flight.surge, speed: flight.speed, speedK: flight.speedK, flap: flight.flap, phase: dragon.phase, fire: G.firing ? 1 : 0, burn: Math.min(1, nearFire * Math.min(1, nb / 3)), alert: enemies.alert, charge: enemies.bossState.charge, agl: flight.agl, hp: G.hp / 100, alarm: M === 'play' ? clamp(Math.max(enemies.alert * 2, nb > 0 ? 0.7 : 0), 0, 1) * clamp(1.3 - Math.hypot(flight.pos.x - G.ch.city.x, flight.pos.z - G.ch.city.z) / 1400, 0, 1) : 0, crowd: clamp(nb / 8, 0, 1) * nearFire, men: M === 'play' ? soldiers.men : 0, panic: soldiers.panic, active: M === 'play' || M === 'intro' || M === 'won' });
  }
  placeSun(M === 'play' && G.cam === 'fp' ? tmp.copy(flight.pos).addScaledVector(flight.aimDir, 140) : flight.pos, eng.qName === 'low' ? 300 : 420);
  dragon.uniforms.uSunDirV.value.copy(G.sky.sunDir).transformDirection(camera.matrixWorldInverse);
  eng.render(G.time);
  if (G.showStats || qs.has('stats')) ui.stats(`${fps.toFixed(0)} fps  x${eng.dyn.toFixed(2)} ${eng.qName}\n${(eng.renderer.info.render.triangles / 1e6).toFixed(2)} M tris  ${eng.renderer.info.render.calls} draws\nfx ${fx.n}  burning ${city.burning.size}  men ${soldiers.seen}/${soldiers.A.length}\n${gpu.slice(0, 44)}`); else ui.stats('');
}
/* test hooks: skip ahead without playing */
G.samplers = () => { const gl = eng.renderer.getContext(), out = []; for (const p of eng.renderer.info.programs || []) { const pr = p.program; let n = 0; const c = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); for (let i = 0; i < c; i++) { const u = gl.getActiveUniform(pr, i); if ([gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_2D_ARRAY_SHADOW, gl.SAMPLER_CUBE_SHADOW].includes(u.type)) n += u.size; } out.push([n, p.name || p.type || '?']); } return { max: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), programs: out.sort((a, b) => b[0] - a[0]).slice(0, 8) }; };
G.api = { start: i => chapterCard(i ?? 0), fly: () => { ui.hide(); startPos(); play(); }, winNow: () => { for (const t of city.targets) if (!t.fire && !t.dead) city.ignite(t); }, results, ending, hurt, burn: n => { let k = 0; for (const t of city.items) if (!t.fire && !t.dead && k++ < n) city.ignite(t); } };

// ---------- boot
ui.loading(0.02, 'Waking the dragon');
await Promise.all([dragon.load(), audio.load(), soldiers.load()]); await rider.load(dragon);
apply();
await loadChapter(clamp(+(qs.get('ch') ?? 0), 0, CHAPTERS.length - 1));
eng.renderer.setAnimationLoop(frame);
if (qs.has('fly')) G.api.fly(); else { title();
  /* A page may not make a sound until the player has clicked or pressed a key. If they already have (during loading), start
     now; if not, one curtain over the home screen asks for it, and the dragon is heard from the first moment after. */
  if (navigator.userActivation?.hasBeenActive || qs.has('nogate')) audio.init();   /* ?nogate skips the audio gate curtain */
  else { const g = document.createElement('div'); g.className = 'gate'; g.innerHTML = '<div class="gk">A DRAGON RIDER\'S WAR</div><div class="gt">EMBERWING</div><div class="gs">Click to enter</div>'; document.body.append(g); const uiEl = document.getElementById('ui'); uiEl.style.visibility = 'hidden';
    const go = () => { audio.init(); G.growlT = 1.2; G.tfT = 4; uiEl.style.visibility = ''; g.classList.add('out'); setTimeout(() => g.remove(), 800); removeEventListener('keydown', go); };
    g.addEventListener('pointerdown', go); addEventListener('keydown', go); } }
// VibeDock: the meter runs from the paid pass on, menus too. Only a pause is free. The owner is the address that lists the game.
window.VibeDock?.init({ owner: 'GAD5IUU4QR2JX5CIK7GUEQEPIXTQ43PS3RMPD5NSCVICUQ2ZCE6UUV32', isPlaying: () => G.mode !== 'pause' });
window.__ready = true;
