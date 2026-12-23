// The front end: main menu, chapter select, the Roost (shop), codex, settings, credits. Dark glass and gold hairlines
// over the live scene of Ashra and Kael in flight. All state lives in the save object handed in.
import { STORY } from '../data/story.js';
import { CHAPTERS } from '../data/chapters.js';

export const SHOP = {
  upgrades: [
    { id: 'heat', name: 'Hotter Fire', icon: '🜂', tiers: [[220, 'Things catch a quarter sooner.'], [480, 'Things catch half again as fast.']] },
    { id: 'breath', name: 'Deeper Breath', icon: '◌', tiers: [[220, 'A third more flame before she must rest.'], [480, 'Two thirds more flame.']] },
    { id: 'scales', name: 'Tougher Scales', icon: '⛨', tiers: [[240, 'Every hit does 15% less harm.'], [520, 'Every hit does 30% less harm.']] },
    { id: 'wings', name: 'Swifter Wings', icon: '➶', tiers: [[200, 'Boost lasts longer and returns faster.'], [440, 'Boost lasts much longer; rolls cost less.']] },
  ],
  flames: [
    { id: 'ember', name: 'Emberfire', price: 0, col: [1, 1, 1], css: 'linear-gradient(135deg,#ffcf70,#ff5a14)', text: 'The fire she was born with.' },
    { id: 'azure', name: 'Azure Flame', price: 350, col: [0.35, 0.7, 1.9], css: 'linear-gradient(135deg,#bfe6ff,#2a7dff)', text: 'Burns blue, as the old riders\' dragons did.' },
    { id: 'jade', name: 'Wildfire', price: 350, col: [0.45, 1.7, 0.5], css: 'linear-gradient(135deg,#d8ffb0,#27b34a)', text: 'Green fire of the alchemists.' },
    { id: 'pale', name: 'Ghostfire', price: 500, col: [1.3, 1.3, 1.6], css: 'linear-gradient(135deg,#ffffff,#9fb6ff)', text: 'White-hot. They say it burns stone.' },
  ],
};
export const DIFF = { story: { name: 'Story', text: 'Guns hit softer and reload slower.', dmg: 0.6, rate: 0.8, burn: 1.5 }, rider: { name: 'Rider', text: 'The way it is meant to be flown.', dmg: 0.85, rate: 1, burn: 1 }, dragonlord: { name: 'Dragonlord', text: 'Guns hit hard and fast. No mending in the air.', dmg: 1.4, rate: 1.25, burn: 0.8 } };
const CODEX = [
  ['ASHRA', 'The last dragon', 'Hatched in a mountain cave from the only egg to survive the Burning Years. Black scales over a furnace heart: the seams of her chest glow when she is angry, and she is often angry. Twenty-two metres of wing at rest, thirty in a glide. She has never been chained.'],
  ['KAEL', 'The last rider', 'Daughter of the dragon-keepers of the high passes. She was nine when the Crown\'s cannon came. She carried the egg out under her coat and has carried the debt ever since. Her hair went white the winter she hid in the snow.'],
  ['THE IRON CROWN', 'King Aldric of Varrow', 'A kingdom built on dragon bone and black powder. Its foundries never cool. Its guns point at every sky.'],
  ['ARCHERS', 'Wall guard', 'Volleys from the towers. Each arrow is a scratch, but they come in dozens. Speed and height defeat them.'],
  ['CANNON', 'Bronze and iron', 'One heavy ball, aimed where you are going. Watch for the flash and the puff of smoke, then change your line or roll.'],
  ['CHAIN BALLISTA', 'Brenna\'s hooks', 'A harpoon on a chain. Hooked, Ashra is dragged down into the guns. Break the chain with Space, or burn the ballista first.'],
  ['ORGAN GUN', 'Flak', 'Nine barrels that fill the air with bursts. They aim ahead of you. Never fly straight for long.'],
  ['THE DRAGONBANE', 'Master Gunner Brenna\'s masterpiece', 'Thirty metres of bronze on the citadel of Highcrown. It drinks powder from four magazines. Its shell can kill a dragon in one blow.'],
];
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export class Menu {
  /* host: #screen element; api: { save, persist, play(i), newGame(), apply(), audio, eng, rankOf() } */
  constructor(ui, api) { this.ui = ui; this.api = api; this.page = 'home'; }
  open(page = 'home') { this.page = page; this.render(); }
  click() { this.api.audio.init(); this.api.audio.play('ui', 0.5); }
  top() { const s = this.api.save; return `<div class="topbar"><div class="brand">EMBERWING</div><div class="chips"><span class="chip"><i class="em"></i>${s.embers}<small>embers</small></span><span class="chip"><i class="ho"></i>${Math.round(s.honour)}<small>honour</small></span><span class="chip">${this.api.rankOf()}<small>rank</small></span></div></div>`; }
  render() {
    const s = this.api.save, host = this.ui.screen, P = this.page, unlocked = CHAPTERS.length - 1 /* all three chapters can be flown from the start; Continue still follows the story */, cont = s.ch > 0 && s.ch < CHAPTERS.length;
    host.className = 'screen menu ' + P; host.innerHTML = '';
    if (this.back && P !== 'home') { /* opened from a pause or results screen: one page and a way back */ }
    const nav = [['home', cont ? 'Continue' : 'Take Flight'], ['chapters', 'Chapters'], ['roost', 'The Roost'], ['codex', 'Codex'], ['settings', 'Settings'], ['credits', 'Credits']];
    let h = this.top() + `<div class="mwrap"><nav>${P === 'home' ? `<div class="kicker">A DRAGON RIDER'S WAR</div><h1>${STORY.title}</h1><div class="sub">${STORY.tag}</div>` : `<div class="navtitle">${nav.find(n => n[0] === P)[1].toUpperCase()}</div>`}<ul>` +
      nav.map(([id, label]) => `<li data-p="${id}" class="${id === P && P !== 'home' ? 'on' : ''} ${id === 'home' ? 'go' : ''}">${id === 'home' && P !== 'home' ? 'Back' : label}</li>`).join('') + (cont && P === 'home' ? '<li data-p="new" class="minor">New Game</li>' : '') + `</ul></nav><section>${this.body(P, s, unlocked)}</section></div><div class="foot2">${P === 'home' ? 'Best with headphones · Mouse and keyboard' : ''}</div>`;
    host.innerHTML = h; requestAnimationFrame(() => host.classList.add('in'));
    host.querySelectorAll('nav li').forEach(li => li.onclick = e => { e.stopPropagation(); this.click(); const p = li.dataset.p;
      if (p === 'home') { if (P === 'home') this.api.play(cont ? s.ch : 0, !cont); else if (this.back) { const b = this.back; this.back = null; b(); } else this.open('home'); } else if (p === 'new') this.confirm('Start a new game? Chapters stay unlocked; your embers and upgrades are kept.', () => this.api.play(0, true)); else this.open(p); });
    this.wire(host, s);
  }
  confirm(text, yes) { const d = document.createElement('div'); d.className = 'confirm'; d.innerHTML = `<div><p>${text}</p><button class="primary">Yes</button><button>No</button></div>`; this.ui.screen.append(d); const [a, b] = d.querySelectorAll('button'); a.onclick = e => { e.stopPropagation(); d.remove(); yes(); }; b.onclick = e => { e.stopPropagation(); d.remove(); }; }
  body(P, s, unlocked) {
    if (P === 'home') return '';
    if (P === 'chapters') return `<div class="cards">${CHAPTERS.map((c, i) => { const S = STORY.chapters[c.id], b = s.best?.[c.id], lock = i > unlocked;
      return `<div class="chcard ${lock ? 'lock' : ''}" data-ch="${i}" style="background-image:linear-gradient(180deg,rgba(0,0,0,.05),rgba(0,0,0,.82)),url(/assets/ui/ch_${c.id}.jpg)"><div class="num">${S.numeral}</div><h3>${c.name}</h3><div class="s">${lock ? 'Locked' : c.sub}</div><p>${lock ? 'Finish the chapter before to fly here.' : S.brief}</p>${b ? `<div class="best">Best ${Math.floor(b.t / 60)}:${String(Math.floor(b.t % 60)).padStart(2, '0')} · ${b.hits} hits · honour ${Math.round(b.honour)}</div>` : ''}${lock ? '' : '<button class="primary">Fly</button>'}</div>`; }).join('')}</div>`;
    if (P === 'roost') return `<p class="lead">Embers are won by burning the Crown's guns, towers and fleets. Spend them on Ashra.</p><h4>STRENGTH</h4><div class="grid">${SHOP.upgrades.map(u => { const lv = s.ups[u.id] || 0, next = u.tiers[lv];
      return `<div class="item"><div class="ic">${u.icon}</div><div><b>${u.name}</b><span class="pips">${u.tiers.map((_, k) => `<i class="${k < lv ? 'on' : ''}"></i>`).join('')}</span><p>${next ? next[1] : 'Mastered.'}</p></div>${next ? `<button data-up="${u.id}" class="${s.embers >= next[0] ? 'primary' : 'dis'}">${next[0]}<small>embers</small></button>` : '<div class="max">MAX</div>'}</div>`; }).join('')}</div>
      <h4>FLAME</h4><div class="grid">${SHOP.flames.map(f => { const own = s.owned.includes(f.id), on = s.flame === f.id;
      return `<div class="item"><div class="sw" style="background:${f.css}"></div><div><b>${f.name}</b><p>${f.text}</p></div>${on ? '<div class="max">IN USE</div>' : own ? `<button data-flame="${f.id}">Use</button>` : `<button data-buy="${f.id}" class="${s.embers >= f.price ? 'primary' : 'dis'}">${f.price}<small>embers</small></button>`}</div>`; }).join('')}</div>`;
    if (P === 'codex') return `<div class="codex">${CODEX.map(c => `<div class="entry"><b>${c[0]}</b><i>${c[1]}</i><p>${esc(c[2])}</p></div>`).join('')}</div>`;
    if (P === 'credits') return `<div class="credits"><p><b>EMBERWING</b></p><p>Design, code, art direction and world: Bapi Mondal.</p><p>Dragon, rider, soldiers, weapons, city and ships: custom 3D models, rigged and processed in Blender.</p><p>Fire, smoke and blasts: simulated in Blender (Mantaflow).</p>
      <p>Trees: "Realistic fir trees pack", "Oak trees pack" and "Maple trees pack" by lolipop_1707 on Sketchfab (CC BY 4.0), reduced and re-lit for this game.</p><p>Skies and ground scans: Poly Haven (CC0).</p>
      <p>Sound effects and music: recordings from Freesound under CC0, cut and layered.</p><p>Voices: made with Piper from the "alba" voice (University of Edinburgh, CC BY 4.0) and the CSTR VCTK voices (University of Edinburgh, CC BY 4.0). Kael: an invented voice made with Qwen3-TTS (Alibaba Qwen, Apache 2.0 licence).</p>
      <p>Type: Cinzel and Cormorant Garamond (SIL Open Font Licence).</p><p>Engine: three.js.</p></div>`;
    if (P === 'settings') { const t = this.tab || 'graphics', q = this.api.eng.qName;
      const tabs = [['graphics', 'Graphics'], ['audio', 'Audio'], ['controls', 'Controls'], ['game', 'Game']];
      const row = (label, html, note = '') => `<div class="row"><label>${label}${note ? `<small>${note}</small>` : ''}</label><div>${html}</div></div>`;
      const seg = (id, opts, cur) => `<div class="seg" data-seg="${id}">${opts.map(o => `<button data-v="${o[0]}" class="${String(o[0]) === String(cur) ? 'on' : ''}">${o[1]}</button>`).join('')}</div>`;
      const rng = (id, min, max, step, v) => `<input type="range" data-rng="${id}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${typeof v === 'number' && max <= 2.5 ? Math.round(v * 100) + '%' : v}</output>`;
      const pages = {
        graphics: row('Quality', seg('q', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], q), 'Medium suits most laptops') + row('Field of view', rng('fov', 66, 96, 1, s.fov), 'From the saddle') + row('Speed blur', seg('blur', [[1, 'On'], [0, 'Off']], s.blur ? 1 : 0)) + row('Camera shake', rng('shake', 0, 1.5, 0.05, s.shake)) + row('Film grain', seg('grain', [[1, 'On'], [0, 'Off']], s.grain ? 1 : 0)) + row('Sharpen to screen', seg('dyn', [[1, 'Adaptive'], [0, 'Fixed']], s.dyn ? 1 : 0), 'Adaptive lowers resolution to hold frame rate'),
        audio: row('Master volume', rng('vol', 0, 1, 0.02, s.vol)) + row('Music', rng('mvol', 0, 1, 0.02, s.mvol)) + row('Effects', rng('svol', 0, 1, 0.02, s.svol)),
        controls: row('Mouse sensitivity', rng('sens', 0.4, 2.2, 0.05, s.sens)) + row('Up and down', seg('invert', [[0, 'Normal'], [1, 'Inverted']], s.invert ? 1 : 0)) + row('View', seg('cam', [['fp', 'From the saddle'], ['chase', 'Behind Ashra']], s.cam), 'Switch in flight with C') + row('Rolls', seg('rollv', [[1, 'Roll with Ashra'], [0, 'Steady view']], s.rollv ? 1 : 0), 'Choose the steady view if rolls make you dizzy') + row('Automatic rise', seg('rise', [[1, 'On'], [0, 'Off']], s.rise ? 1 : 0), 'She pulls up by herself before hitting open ground') +
          `<div class="keys wide"><b>MOUSE</b><span>Steer: she follows your eyes</span><b>HOLD CLICK</b><span>Breathe fire</span><b>W · S</b><span>Beat the wings · Flare and slow</span><b>SHIFT</b><span>Boost</span><b>A · D</b><span>Barrel roll to dodge</span><b>SPACE</b><span>Break a chain</span><b>C</b><span>Change view</span><b>ESC</b><span>Pause</span><b>F</b><span>Frame rate</span></div>`,
        game: row('Difficulty', seg('diff', Object.entries(DIFF).map(([k, v]) => [k, v.name]), s.diff), DIFF[s.diff].text) + row('Target markers', seg('marks', [[1, 'On'], [0, 'Off']], s.marks ? 1 : 0)) + row('Hints', seg('hints', [[1, 'On'], [0, 'Off']], s.hints ? 1 : 0)) + row('Save', '<button data-reset>Erase all progress</button>'),
      };
      return `<div class="tabs">${tabs.map(([id, l]) => `<button data-tab="${id}" class="${id === t ? 'on' : ''}">${l}</button>`).join('')}</div><div class="rows">${pages[t]}</div>`; }
    return '';
  }
  wire(host, s) {
    const A = this.api, re = () => { A.persist(); A.apply(); this.render(); };
    host.querySelectorAll('.chcard:not(.lock) button').forEach(b => b.onclick = e => { e.stopPropagation(); this.click(); A.play(+b.closest('.chcard').dataset.ch, false); });
    host.querySelectorAll('[data-up]').forEach(b => b.onclick = e => { e.stopPropagation(); const u = SHOP.upgrades.find(x => x.id === b.dataset.up), lv = s.ups[u.id] || 0, pr = u.tiers[lv][0]; if (s.embers < pr) { A.audio.play('tick', 0.5); return; } s.embers -= pr; s.ups[u.id] = lv + 1; A.audio.play('goal', 0.7); re(); });
    host.querySelectorAll('[data-buy]').forEach(b => b.onclick = e => { e.stopPropagation(); const f = SHOP.flames.find(x => x.id === b.dataset.buy); if (s.embers < f.price) { A.audio.play('tick', 0.5); return; } s.embers -= f.price; s.owned.push(f.id); s.flame = f.id; A.audio.play('goal', 0.7); re(); });
    host.querySelectorAll('[data-flame]').forEach(b => b.onclick = e => { e.stopPropagation(); s.flame = b.dataset.flame; this.click(); re(); });
    host.querySelectorAll('[data-tab]').forEach(b => b.onclick = e => { e.stopPropagation(); this.tab = b.dataset.tab; this.click(); this.render(); });
    host.querySelectorAll('[data-seg] button').forEach(b => b.onclick = e => { e.stopPropagation(); const id = b.parentNode.dataset.seg, v = b.dataset.v; this.click();
      if (id === 'q') s.q = v; else if (id === 'diff' || id === 'cam') s[id] = v; else s[id] = v === '1'; re(); });
    host.querySelectorAll('[data-rng]').forEach(r => r.oninput = e => { e.stopPropagation(); const id = r.dataset.rng, v = +r.value; s[id] = v; r.nextElementSibling.textContent = r.max <= 2.5 ? Math.round(v * 100) + '%' : v; A.persist(); A.apply(); });
    const rs = host.querySelector('[data-reset]'); if (rs) rs.onclick = e => { e.stopPropagation(); this.confirm('Erase all progress, embers and upgrades?', () => A.reset()); };
  }
}
