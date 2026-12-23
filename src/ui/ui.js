// Screens and HUD, all DOM over the canvas. Almost nothing shows in flight: three slim meters, the target list,
// thin gold markers on targets, a small aim ring, one line of speech.
import { STORY } from '../data/story.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
export class UI {
  constructor(root) {
    this.root = root;
    root.innerHTML = `
      <div id="hud" class="hidden">
        <div id="aim"></div>
        <div id="goals"></div>
        <div id="meters">${[['hp', 'Health', '<path d="M12 20.5 3.8 12.4a5 5 0 0 1 7.1-7l1.1 1.1 1.1-1.1a5 5 0 0 1 7.1 7z"/>'], ['fire', 'Fire', '<path d="M12.6 2c.5 3.6 5.9 6 5.9 11.6A6.5 6.5 0 0 1 12 20.500a6.500 6.500 0 0 1-6.500-6.700c0-2.600 1.500-4.300 2.700-5.800.4 1.500 1.200 2.300 2.100 2.600C9.700 7.400 10.700 4.200 12.600 2z"/>'], ['sta', 'Stamina', '<path d="M13.500 2 5 13.500h5.500L9.500 22 19 9.800h-6z"/>']].map(([c, n, d]) => `<div class="m ${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg><label>${n}</label><div class="track"><i></i></div></div>`).join('')}</div>
        <div id="alt"><label>Height</label><div class="rail"><div class="zone"></div><div class="tick"><b></b></div></div><span></span></div>
        <div id="say"></div><div id="toast"></div><div id="hint"></div><div id="warn"></div><div id="markers"></div><div id="edgeL" class="edge"></div><div id="edgeR" class="edge"></div><div id="turn"></div>
      </div>
      <div id="screen" class="hidden"></div>
      <div id="load"><div class="mark">EMBERWING</div><div class="bar"><i></i></div><div class="what">Waking the dragon</div></div>
      <div id="stats"></div>`;
    this.hud = root.querySelector('#hud'); this.screen = root.querySelector('#screen'); this.loadEl = root.querySelector('#load');
    this.q = s => root.querySelector(s); this.markers = []; this.sayT = 0; this.toastT = 0; this.hintT = 0;
  }
  loading(p, what) { this.loadEl.classList.remove('hidden'); this.q('#load .bar i').style.width = Math.round(p * 100) + '%'; if (what) this.q('#load .what').textContent = what; }
  loaded() { this.loadEl.classList.add('hidden'); }
  showHud(on) { this.hud.classList.toggle('hidden', !on); }
  /* a full screen: { kicker, title, sub, lines: [], buttons: [{ label, primary, fn }], cls, extra (html) } */
  show(o) {
    const s = this.screen; s.className = 'screen ' + (o.cls || ''); s.innerHTML = '';
    const box = el('div', 'box');
    if (o.kicker) box.append(el('div', 'kicker', o.kicker));
    if (o.title) box.append(el('h1', '', o.title));
    if (o.sub) box.append(el('div', 'sub', o.sub));
    if (o.lines) { const L = el('div', 'lines'); o.lines.forEach((t, i) => { const p = el('p', '', t); p.style.animationDelay = (0.5 + i * (o.pace || 1.1)) + 's'; L.append(p); }); box.append(L); }
    if (o.extra) box.append(el('div', 'extra', o.extra));
    const B = el('div', 'buttons'); (o.buttons || []).forEach(b => { const e = el('button', b.primary ? 'primary' : '', b.label); e.onclick = ev => { ev.stopPropagation(); b.fn(); }; B.append(e); }); box.append(B);
    if (o.foot) box.append(el('div', 'foot', o.foot));
    s.append(box); requestAnimationFrame(() => s.classList.add('in'));
    return box;
  }
  hide() { this.screen.className = 'hidden'; this.screen.innerHTML = ''; }
  goals(list) { const left = list.filter(g => !g.done).length; this.q('#goals').innerHTML = `<h3>Burn these <em>${list.length - left} of ${list.length}</em></h3>` + list.map(g => `<div class="${g.done ? 'done' : ''}"><b>${g.done ? '✓' : ''}</b>${g.name}</div>`).join(''); }
  meters(hp, fire, sta) { const m = this.M || (this.M = [...this.q('#meters').children].map(e => [e, e.querySelector('i')])), set = (k, v, low) => { m[k][1].style.transform = `scaleX(${Math.max(0, Math.min(1, v)).toFixed(3)})`; m[k][0].classList.toggle('low', v < low); }; set(0, hp, 0.35); set(1, fire, 0.15); set(2, sta, 0.12); }
  /* agl in metres above what is below; the burn zone is the bottom of the ladder */
  alt(agl, inZone) { const a = this.A || (this.A = { e: this.q('#alt'), t: this.q('#alt .tick'), n: this.q('#alt .tick b'), s: this.q('#alt span') }), m = Math.max(0, Math.round(agl / 5) * 5); a.t.style.bottom = (Math.min(1, agl / 320) * 100) + '%'; if (a.m !== m) { a.m = m; a.n.textContent = m + ' m'; } if (a.in !== inZone) { a.in = inZone; a.e.classList.toggle('in', inZone); a.s.textContent = inZone ? 'Fire reaches' : 'Too high to burn'; } }
  aim(reach, firing, lock) { const a = this.R || (this.R = this.q('#aim')); a.classList.toggle('reach', reach); a.classList.toggle('firing', firing); a.classList.toggle('lock', !!lock); }
  say(who, text, t = 5) { const s = this.q('#say'); s.innerHTML = `<b>${who}</b>${text}`; s.classList.add('on'); this.sayT = t; }
  toast(text, t = 3, cls = '') { const s = this.q('#toast'); s.textContent = text; s.className = 'on ' + cls; this.toastT = t; }
  hint(text, t = 6) { const s = this.q('#hint'); s.innerHTML = text; s.classList.add('on'); this.hintT = t; }
  warn(text) { const w = this.q('#warn'); w.textContent = text || ''; w.classList.toggle('on', !!text); }
  /* targets: [{ x, y (screen px), d (m), name, off ('up' | 'dn': ahead, but above or below the picture) }] */
  mark(list) {
    const host = this.q('#markers');
    while (this.markers.length < list.length) { const m = el('div', 'mk', '<i></i><span></span>'); host.append(m); this.markers.push(m); }
    this.markers.forEach((m, i) => { const t = list[i]; if (!t) { m.style.display = 'none'; return; } m.style.display = ''; m.style.transform = `translate(${t.x}px, ${t.y}px)`; m.classList.toggle('off', !!t.off); m.classList.toggle('up', t.off === 'up'); m.classList.toggle('dn', t.off === 'dn'); const d = t.d > 999 ? (t.d / 1000).toFixed(1) + ' km' : Math.round(t.d / 5) * 5 + ' m', txt = t.label === false ? '' : `${t.name || ''}|${d}`; if (m._t !== txt) { m._t = txt; m.lastChild.innerHTML = txt ? `${t.name ? `<u>${t.name}</u>` : ''}${d}` : ''; } m.classList.toggle('near', t.d < 300); });
  }
  /* the signs at the left and right edge: targets out of view, on the side that is the shorter turn. The two nearest by name, the rest
     as a count. turn: { side, behind } when no target at all is in view, or null */
  edges(e, y, turn) {
    const km = d => (d > 999 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 10) * 10 + ' m');
    for (const [k, id] of [['l', '#edgeL'], ['r', '#edgeR']]) { const h = this.q(id), a = e[k], txt = a.length ? `<i></i><div>${a.slice(0, 2).map(t => `<p><u>${t.name}</u> ${km(t.d)}</p>`).join('')}${a.length > 2 ? `<small>+ ${a.length - 2} more</small>` : ''}</div>` : ''; if (h._t !== txt) { h._t = txt; if (txt) h.innerHTML = txt; h.classList.toggle('on', !!txt); } h.style.top = y + 'px'; h.classList.toggle('go', !!turn && turn.side === k); }
    const t = this.q('#turn'), L = turn?.side === 'l', msg = turn ? `${L ? '<i class="l"></i>' : ''}Targets ${turn.behind ? 'behind you' : `on your ${L ? 'left' : 'right'}`}: turn ${L ? 'left' : 'right'}${L ? '' : '<i class="r"></i>'}` : ''; if (t._t !== msg) { t._t = msg; if (msg) t.innerHTML = msg; t.classList.toggle('on', !!msg); }
  }
  /* cannon balls and bolts that are on course for her: a red mark where each is (or at the edge it will come from) */
  threat(list) {
    const host = this.q('#markers'); this.threats = this.threats || [];
    while (this.threats.length < list.length) { const m = el('div', 'mk threat', '<i></i><span></span>'); host.append(m); this.threats.push(m); }
    this.threats.forEach((m, i) => { const t = list[i]; if (!t) { m.style.display = 'none'; return; } m.style.display = ''; m.style.transform = `translate(${t.x}px, ${t.y}px)`; m.lastChild.textContent = t.d < 170 ? 'TURN!' : ''; });
  }
  tick(dt) {
    if (this.sayT > 0 && (this.sayT -= dt) <= 0) this.q('#say').classList.remove('on');
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) this.q('#toast').className = '';
    if (this.hintT > 0 && (this.hintT -= dt) <= 0) this.q('#hint').classList.remove('on');
  }
  stats(t) { this.q('#stats').textContent = t; }
}
export { STORY };
