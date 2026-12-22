// Sound. Recorded files in /assets/audio (listed in manifest.json) are used where they exist; everything else is made
// in code: wind over the wings, wing beats on each downstroke, the fire's roar, crackling ruins, guns, blasts, the
// dragon's voice. One bus for effects (it ducks the music a little when fire and guns are loud), one for music.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export class Audio {
  constructor() { this.ctx = null; this.vol = 0.8; this.files = {}; this.buf = {}; this.lastPhase = 0; this.musicName = null; this.cool = {}; }
  async load() { if (new URLSearchParams(location.search).has('names')) this.tags = true; try { this.manifest = await fetch('/assets/audio/manifest.json').then(r => (r.ok ? r.json() : [])); } catch { this.manifest = []; } }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = C.createGain(); this.master.gain.value = this.vol; const comp = C.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.master.connect(comp).connect(C.destination);
    this.sfx = C.createGain(); this.sfx.gain.value = this.sv ?? 1; this.world = C.createGain(); this.sfx.connect(this.world).connect(this.master); this.say = C.createGain(); this.say.gain.value = this.sv ?? 1; this.say.connect(this.master); this.mus = C.createGain(); this.mus.gain.value = 0.5; this.mus.connect(this.master);
    /* noise sources */
    const n = C.sampleRate * 3, b = C.createBuffer(1, n, C.sampleRate), d = b.getChannelData(0); let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; d[i] = w; } this.white = b;
    const b2 = C.createBuffer(1, n, C.sampleRate), d2 = b2.getChannelData(0); for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d2[i] = last * 3.5; } this.brown = b2;
    const loop = (buf, type, f, q) => { const s = C.createBufferSource(); s.buffer = buf; s.loop = true; const fl = C.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = C.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.sfx); s.start(); return { fl, g }; };
    this.wind = loop(this.white, 'bandpass', 500, 0.6); this.rumble = loop(this.brown, 'lowpass', 160, 0.3);
    this.fireA = loop(this.brown, 'lowpass', 520, 0.4); this.fireB = loop(this.white, 'bandpass', 1500, 0.5); this.burn = loop(this.white, 'bandpass', 2600, 1.2); this.burnLow = loop(this.brown, 'lowpass', 300, 0.3);
    this.hum = C.createOscillator(); this.hum.type = 'sawtooth'; this.hum.frequency.value = 50; this.humG = C.createGain(); this.humG.gain.value = 0; const hf = C.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 400; this.hum.connect(hf).connect(this.humG).connect(this.sfx); this.hum.start();
    /* chest rumble: two low saws beating against each other through a lowpass */
    { const o1 = C.createOscillator(), o2 = C.createOscillator(), f = C.createBiquadFilter(), g = this.chestG = C.createGain(); o1.type = o2.type = 'sawtooth'; o1.frequency.value = 36; o2.frequency.value = 37.7; f.type = 'lowpass'; f.frequency.value = 150; g.gain.value = 0; o1.connect(f); o2.connect(f); f.connect(g).connect(this.sfx); o1.start(); o2.start(); this.chest = o1.frequency; this.chest2 = o2; }
    this.loops = {}; this.vars = {};
    for (const name of this.manifest || []) fetch(`/assets/audio/${name}.ogg`).then(r => r.arrayBuffer()).then(a => C.decodeAudioData(a)).then(bf => {
      this.buf[name] = bf; const base = name.replace(/_\d+$/, ''); (this.vars[base] || (this.vars[base] = [])).push(name);
      if (name.startsWith('loop_')) { const s = C.createBufferSource(); s.buffer = bf; s.loop = true; const g = C.createGain(); g.gain.value = 0; s.connect(g).connect(this.sfx); s.start(0, Math.random() * bf.duration); this.loops[name.slice(5)] = g; }
      if (this.musicName && name === 'music_' + this.musicName && !this.musicSrc) this.music(this.musicName, true);
    }).catch(() => { });
  }
  volume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  mix(m, sfx) { this.mv = m; this.sv = sfx; if (this.sfx) this.sfx.gain.value = sfx; if (this.say) this.say.gain.value = sfx; }
  /* a spoken line (files voice_<name>_<n>.ogg): never two at once, and not the same line twice in a row. A line that is
     allowed to start (the caller cleared voiceUntil to force it) first cuts off whatever was still being spoken, so
     moving on before a line ends never leaves two voices talking over each other. */
  voice(name, chance = 1) {
    if (!this.ctx || Math.random() > chance) return false; const t = this.ctx.currentTime; if (t < (this.voiceUntil || 0)) return false;
    /* a line may have versions for the act being played (voice_kael_burn_harbour_1): those come first */
    const all = Object.keys(this.buf), own = this.act ? all.filter(k => k.startsWith(`voice_${name}_${this.act}_`)) : [], opts = own.length ? own : all.filter(k => k.startsWith('voice_' + name) && /^_\d+$/.test(k.slice(6 + name.length))); if (!opts.length) return false;
    let pick = opts[Math.floor(Math.random() * opts.length)]; if (pick === this.lastVoice && opts.length > 1) pick = opts[(opts.indexOf(pick) + 1) % opts.length]; this.lastVoice = pick;
    this.stopVoice(0.12);
    const s = this.ctx.createBufferSource(); s.buffer = this.buf[pick]; const g = this.ctx.createGain(); g.gain.value = 1.15; s.connect(g).connect(this.say || this.sfx); s.start(t + 0.05); this.talk = t + s.buffer.duration;
    this.voiceSrc = s; this.voiceG = g; s.onended = () => { if (this.voiceSrc === s) this.voiceSrc = null; };
    this.voiceUntil = t + s.buffer.duration + 1.2; return true;
  }
  /* cut the line being spoken (leaving a screen, or a new line taking over) */
  stopVoice(fade = 0.15) {
    const s = this.voiceSrc, g = this.voiceG; this.voiceUntil = 0; if (!s || !this.ctx) return; this.voiceSrc = null; const t = this.ctx.currentTime;
    try { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + fade); s.stop(t + fade + 0.03); } catch { }
  }
  hush(on) { if (this.master) this.master.gain.setTargetAtTime(on ? this.vol * 0.25 : this.vol, this.ctx.currentTime, 0.2); }
  env(g, t, a, peak, dcy) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy); }
  noise(t, dur, type, f0, f1, q, vol, buf = this.white, a = 0.005) { const C = this.ctx, s = C.createBufferSource(); s.buffer = buf; s.loopStart = Math.random() * 2; s.loop = true; const fl = C.createBiquadFilter(); fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); const g = C.createGain(); this.env(g, t, a, vol, dur); s.connect(fl).connect(g).connect(this.sfx); s.start(t, Math.random() * 2); s.stop(t + dur + a + 0.1); }
  tone(t, dur, type, f0, f1, vol, a = 0.005) { const C = this.ctx, o = C.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur); const g = C.createGain(); this.env(g, t, a, vol, dur); o.connect(g).connect(this.sfx); o.start(t); o.stop(t + dur + a + 0.1); return o; }
  /* ?names on the game's link: each one-shot sound's name shows on screen as it plays, numbered as on /sounds.html,
     so the owner can say which one they mean */
  tag(name, delay) {
    if (this.tags === true) { const d = this.tags = document.createElement('div'); d.style.cssText = 'position:fixed;left:16px;top:64px;z-index:99;font:600 20px/1.5 system-ui,sans-serif;color:#fff;text-shadow:0 1px 4px #000,0 0 2px #000;pointer-events:none'; document.body.appendChild(d); }
    const L = { screech: '1 SCREAM', roar: '2 ROAR', growl: '3 GROWL', snarl: '4 SNARL', pain: '5 PAIN CRY', breath_start: '9 FIRE START' }[name]; if (!L && /^(flap|tick|ui|whizz|hit)$/.test(name)) return;
    setTimeout(() => { const e = document.createElement('div'); e.textContent = L || name; if (!L) { e.style.opacity = 0.6; e.style.fontSize = '15px'; } this.tags.appendChild(e); setTimeout(() => e.remove(), 3000); }, delay * 1000);
  }
  /* one-shot by name; v 0..1; delay seconds */
  play(name, v = 1, delay = 0) {
    if (!this.ctx || v <= 0.01) return; const C = this.ctx, t = C.currentTime + delay + 0.005;
    if (this.cool[name] > t - 0.04) return; this.cool[name] = t;
    if (this.tags) this.tag(name, delay);
    const opts = this.vars && this.vars[name];
    if (opts && opts.length) { const s = C.createBufferSource(); s.buffer = this.buf[opts[Math.floor(Math.random() * opts.length)]]; s.playbackRate.value = 0.93 + Math.random() * 0.14; const g = C.createGain(); g.gain.value = v; s.connect(g).connect(this.sfx); s.start(t); return; }
    switch (name) {
      case 'cannon': this.tone(t, 0.9, 'sine', 120, 30, v * 0.9); this.noise(t, 0.7, 'lowpass', 1800, 120, 0.5, v * 0.9); this.noise(t + 0.05, 1.8, 'lowpass', 500, 80, 0.3, v * 0.35, this.brown); break;
      case 'boom': this.tone(t, 1.4, 'sine', 90, 22, v); this.noise(t, 1.2, 'lowpass', 2400, 90, 0.4, v); this.noise(t + 0.1, 2.6, 'lowpass', 420, 60, 0.3, v * 0.5, this.brown); break;
      case 'bigboom': this.tone(t, 2.2, 'sine', 70, 18, v); this.noise(t, 1.8, 'lowpass', 3000, 70, 0.4, v); this.noise(t + 0.1, 4, 'lowpass', 360, 50, 0.3, v * 0.7, this.brown); break;
      case 'flak': this.noise(t, 0.35, 'lowpass', 3500, 200, 0.6, v * 0.8); this.tone(t, 0.4, 'sine', 150, 40, v * 0.6); break;
      case 'hit': this.tone(t, 0.3, 'sine', 140, 45, v); this.noise(t, 0.22, 'bandpass', 900, 200, 0.8, v * 0.7); break;
      case 'tick': this.noise(t, 0.07, 'bandpass', 2400, 900, 2, v * 0.5); break;
      case 'whizz': this.noise(t, 0.28, 'bandpass', 3800, 1300, 6, v * 0.5, this.white, 0.08); break;
      case 'whoosh': this.noise(t, 0.6, 'bandpass', 1400, 300, 2.5, v * 0.7, this.white, 0.15); break;
      case 'volley': for (let i = 0; i < 5; i++) this.noise(t + i * 0.05 + Math.random() * 0.05, 0.22, 'bandpass', 3000, 1500, 5, v * 0.22, this.white, 0.05); this.tone(t, 0.12, 'triangle', 220, 90, v * 0.25); break;
      case 'twang': this.tone(t, 0.5, 'sawtooth', 110, 60, v * 0.4); this.noise(t, 0.5, 'bandpass', 700, 250, 3, v * 0.5, this.white, 0.01); break;
      case 'creak': this.tone(t, 0.9, 'sawtooth', 60, 95, v * 0.18, 0.2); this.noise(t, 0.9, 'bandpass', 500, 900, 8, v * 0.2, this.white, 0.3); break;
      case 'fuse': this.noise(t, 0.9, 'highpass', 5000, 7000, 0.7, v * 0.25, this.white, 0.3); break;
      case 'snap': this.noise(t, 0.12, 'highpass', 2500, 5000, 1, v * 0.7); this.tone(t, 0.3, 'square', 900, 300, v * 0.2); break;
      case 'strain': this.tone(t, 0.3, 'sawtooth', 75, 110, v * 0.3, 0.05); break;
      case 'ignite': this.noise(t, 0.8, 'bandpass', 300, 1600, 0.8, v * 0.6, this.brown, 0.25); break;
      case 'collapse': this.noise(t, 2.2, 'lowpass', 700, 80, 0.4, v * 0.8, this.brown, 0.15); this.noise(t + 0.2, 0.8, 'bandpass', 1200, 400, 1, v * 0.3); break;
      case 'goal': [392, 587.3, 784].forEach((f, i) => { this.tone(t + i * 0.13, 1.4, 'sine', f, f, v * 0.16, 0.01); this.tone(t + i * 0.13, 0.9, 'triangle', f * 2, f * 2, v * 0.05, 0.01); }); break;
      case 'ui': this.tone(t, 0.25, 'sine', 520, 780, v * 0.2, 0.01); break;
      case 'roll': this.noise(t, 0.9, 'bandpass', 500, 1800, 1.5, v * 0.6, this.white, 0.3); break;
      case 'fall': this.tone(t, 2.4, 'sine', 500, 120, v * 0.12, 0.3); this.noise(t, 2.6, 'bandpass', 2000, 500, 1, v * 0.4, this.white, 0.6); break;
      case 'charge': this.tone(t, 3.1, 'sawtooth', 38, 130, v * 0.25, 2.6); this.tone(t, 3.1, 'sine', 300, 1500, v * 0.05, 2.9); break;
      case 'flap': this.noise(t, 0.42, 'bandpass', 420, 130, 1.1, v, this.brown, 0.12); this.noise(t + 0.02, 0.3, 'bandpass', 1500, 500, 1.2, v * 0.25, this.white, 0.1); break;
      case 'roar': {   /* three detuned saws through moving formants, a growl riding on them, breath noise on top */
        const dur = 1.5, g = C.createGain(); this.env(g, t, 0.12, v * 0.5, dur); const f1 = C.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 3; f1.frequency.setValueAtTime(420, t); f1.frequency.linearRampToValueAtTime(760, t + 0.4); f1.frequency.linearRampToValueAtTime(330, t + dur);
        const f2 = C.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 4; f2.frequency.setValueAtTime(1100, t); f2.frequency.linearRampToValueAtTime(1700, t + 0.35); f2.frequency.linearRampToValueAtTime(800, t + dur);
        const am = C.createGain(), lfo = C.createOscillator(); lfo.frequency.value = 27 + Math.random() * 6; const lg = C.createGain(); lg.gain.value = 0.55; lfo.connect(lg).connect(am.gain); am.gain.value = 0.6; lfo.start(t); lfo.stop(t + dur + 0.3);
        for (const dt of [1, 1.012, 0.497]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(96 * dt, t); o.frequency.linearRampToValueAtTime(128 * dt, t + 0.35); o.frequency.exponentialRampToValueAtTime(58 * dt, t + dur); o.connect(am); o.start(t); o.stop(t + dur + 0.3); }
        am.connect(f1).connect(g); am.connect(f2).connect(g); g.connect(this.sfx); this.noise(t, dur, 'bandpass', 900, 500, 0.8, v * 0.3, this.white, 0.15); break; }
    }
  }
  /* a sound out in the world: quieter and later with distance from the listener */
  at(name, p, v = 1, reach = 1100) { const L = this.listener; if (!L) return this.play(name, v * 0.5); const d = Math.hypot(p.x - L.x, (p.y || 0) - L.y, p.z - L.z); this.play(name, v * clamp(1.15 - d / reach, 0, 1) ** 2, Math.min(1.2, d / 340)); }
  music(name, force) {
    if (!this.ctx) { this.musicName = name; return; } if (name === this.musicName && !force && this.musicSrc) return; this.musicName = name; const C = this.ctx, t = C.currentTime;
    if (this.musicSrc) { const old = this.musicSrc, og = this.musicG; og.gain.setTargetAtTime(0, t, 0.8); setTimeout(() => { try { old.stop(); } catch { } }, 4000); this.musicSrc = null; }
    const b = name && (this.buf['music_' + name] || (name === 'dark' && this.buf.music_boss)); if (!b) return;
    const s = C.createBufferSource(); s.buffer = b; s.loop = true; const g = C.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(1, t, 1.2); s.connect(g).connect(this.mus); s.start(); this.musicSrc = s; this.musicG = g;
  }
  frame(dt, s) {
    if (!this.ctx) return; const t = this.ctx.currentTime, set = (p, v, k = 0.12) => p.setTargetAtTime(v, t, k), on = s.active ? 1 : 0.35;
    const L = this.loops || {}, rec = k => (L[k] ? 0.25 : 1);
    set(this.wind.g.gain, (0.05 + s.speedK * 0.3 + clamp((s.speed - 30) / 60, 0, 1) * 0.1) * on * rec('wind')); set(this.wind.fl.frequency, 380 + s.speed * 11);
    const gust = 0.85 + 0.15 * Math.sin(t * 0.7) * Math.sin(t * 1.9 + 1.0) + (s.surge || 0) * 0.12;
    if (L.wind) { set(L.wind.gain, (0.16 + s.speedK * 0.8 + clamp((s.speed - 30) / 60, 0, 1) * 0.24) * on * gust, 0.08); }
    /* Ashra herself: slow breathing that deepens with effort and swells on each stroke; under it a chest rumble made in code */
    const eff = clamp(0.6 + s.flap * 0.6 + (s.fire ? 0.3 : 0), 0, 1.4), swell = 0.72 + 0.28 * Math.cos(s.phase || 0);
    if (L.dragon) set(L.dragon.gain, (s.active ? 1.9 : 0.8) * eff * swell, 0.1);   /* measured: at 0.45 it sat 2 dB over silence, under the wind */
    set(this.chestG.gain, (s.active ? 0.24 : 0.07) * eff * swell, 0.1); set(this.chest, 34 + s.flap * 9 + (s.fire ? 10 : 0), 0.3); set(this.chest2.frequency, (34 + s.flap * 9 + (s.fire ? 10 : 0)) * 1.047, 0.3);
    /* men: a crowd of voices where soldiers have seen her, panic where they burn */
    if (L.men) set(L.men.gain, clamp(s.men || 0, 0, 1) * 1.0, 0.5); if (L.panic) set(L.panic.gain, clamp(s.panic || 0, 0, 1) * 1.0, 0.4);
    if (L.windlow) set(L.windlow.gain, (0.5 - s.speedK * 0.3) * on * clamp(1 - s.agl / 500, 0.2, 1));
    if (L.breath) set(L.breath.gain, s.fire * 1.0, 0.07); if (L.burn) set(L.burn.gain, s.burn * 0.9, 0.3);
    if (L.bell) set(L.bell.gain, (s.alarm || 0) * 0.55, 0.8); if (L.crowd) set(L.crowd.gain, (s.crowd || 0) * 1.0, 0.8);
    set(this.rumble.g.gain, (0.12 + s.speedK * 0.3) * on);
    set(this.fireA.g.gain, s.fire * 0.75 * rec('breath'), 0.06); set(this.fireB.g.gain, s.fire * 0.22 * rec('breath'), 0.06); set(this.fireB.fl.frequency, 1200 + Math.sin(t * 13) * 300);
    set(this.burn.g.gain, s.burn * (0.05 + 0.05 * Math.random()) * rec('burn'), 0.03); set(this.burnLow.g.gain, s.burn * 0.3 * rec('burn'));
    set(this.humG.gain, s.charge * 0.12); set(this.hum.frequency, 42 + s.charge * 70);
    /* a wing beat on each downstroke */
    const ph = s.phase % (Math.PI * 2); if (ph < this.lastPhase && s.flap > 0.1) { const v = clamp(0.5 + s.flap * 0.9, 0.5, 1.3) * on; this.play('flap', v); this.noise(t, 0.5, 'lowpass', 170, 55, 0.5, v * 0.55, this.brown, 0.09); this.noise(t + 0.03, 0.34, 'bandpass', 900, 320, 0.9, v * 0.16, this.white, 0.1); } this.lastPhase = ph;
    if (s.burn > 0.2 && Math.random() < dt * 9 * s.burn) this.noise(t, 0.05, 'highpass', 3000, 6000, 1, 0.12 * s.burn * Math.random());
    /* loud fire and guns push the music down a little */
    const tk = t < (this.talk || 0) ? 1 : 0; if (this.world) set(this.world.gain, tk ? 0.62 : 1, tk ? 0.06 : 0.35);   /* while she speaks the battle and the music step back */
    set(this.mus.gain, (tk ? 0.5 : 1) * 0.6 * (this.mv ?? 0.7) * (1 - 0.4 * Math.max(s.fire, s.alert * 0.5)), 0.4);
  }
}
