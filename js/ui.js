// Інтерфейс: HUD у стилі LoL, головне меню, вибір режиму й героя, налаштування,
// інвентар (K), Таверна, Кузня, підсумки, підказки, звуки.
import { E, saveSettings } from './engine.js?v=0.3.0-mxfzpg41';
import { DATA, icon } from './assets.js?v=0.3.0-mxfzpg41';
import { P, BAG_SIZE, STASH_SIZE, itemStats, itemValue, effectText, fmtStat, makeItem, rollRarity, saveProfile, resetProfile, selectHero, canEquip } from './profile.js?v=0.3.0-mxfzpg41';
import { xpToNext, abilityCd, canLevel } from './hero.js?v=0.3.0-mxfzpg41';

const $ = (s, r = document) => r.querySelector(s);
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export const ICONS = {};
let G = null; // контролер гри з main.js

// ======================= ЗВУК =======================
let actx = null;
const oggs = {};
function ctx() { if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (actx.state === 'suspended') actx.resume(); return actx; }
function ogg(name, vol = 0.5) {
  if (!oggs[name]) oggs[name] = new Audio('assets/sfx/' + name + '.ogg');
  const v = vol * E.settings.volume; if (v <= 0.001) return;
  const a = oggs[name].cloneNode(); a.volume = Math.min(1, v); a.play().catch(() => {});
}
function tone(f0, f1, dur, type = 'sine', vol = 0.15, delay = 0) {
  const c = ctx(); if (!c) return;
  vol *= E.settings.volume; if (vol <= 0.0005) return;
  const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, freq = 1200, delay = 0, q = 1) {
  const c = ctx(); if (!c) return;
  vol *= E.settings.volume; if (vol <= 0.0005) return;
  const t = c.currentTime + delay, n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource(); s.buffer = b;
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(c.destination); s.start(t);
}
let lastHit = 0;
export function sfx(n) {
  switch (n) {
    case 'click': ogg('click-a', 0.5); break;
    case 'open': ogg('switch-a', 0.45); break;
    case 'close': ogg('switch-b', 0.45); break;
    case 'error': ogg('tap-b', 0.6); tone(220, 160, 0.15, 'square', 0.05); break;
    case 'hit': if (E.time - lastHit < 0.05) return; lastHit = E.time; noise(0.09, 0.18, 2200, 0, 2); tone(180, 90, 0.08, 'triangle', 0.08); break;
    case 'cast': noise(0.25, 0.12, 800, 0, 0.7); break;
    case 'dash': noise(0.2, 0.1, 500, 0, 0.6); break;
    case 'level': [523, 659, 784, 1046].forEach((f, i) => tone(f, f, 0.18, 'triangle', 0.1, i * 0.08)); break;
    case 'pickup': ogg('tap-a', 0.5); tone(880, 1320, 0.12, 'sine', 0.08); break;
    case 'gold': tone(1320, 1760, 0.08, 'square', 0.04); tone(1760, 2200, 0.1, 'square', 0.04, 0.06); break;
    case 'rare': [880, 1108, 1318].forEach((f, i) => tone(f, f, 0.35, 'sine', 0.06, i * 0.07)); break;
    case 'tower': tone(900, 300, 0.2, 'sawtooth', 0.04); break;
    case 'potion': tone(400, 800, 0.25, 'sine', 0.08); break;
    case 'roar': noise(0.9, 0.25, 200, 0, 0.5); tone(90, 50, 0.9, 'sawtooth', 0.08); break;
    case 'crumble': noise(1.0, 0.3, 300, 0, 0.4); break;
    case 'death': tone(300, 80, 0.8, 'sawtooth', 0.08); break;
    case 'victory': [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, f, 0.4, 'triangle', 0.1, i * 0.12)); break;
    case 'defeat': [392, 330, 262, 196].forEach((f, i) => tone(f, f, 0.45, 'triangle', 0.1, i * 0.18)); break;
    case 'sell': tone(1500, 2400, 0.12, 'square', 0.04); break;
    case 'forge': noise(0.15, 0.3, 3500, 0, 3); noise(0.15, 0.25, 3000, 0.18, 3); tone(1200, 1100, 0.5, 'triangle', 0.05, 0.05); break;
  }
}

// ======================= ПОВІДОМЛЕННЯ =======================
export function toast(msg, cls = '') {
  const box = $('#toasts'); if (!box) return;
  const el = h(`<div class="toast ${cls}">${msg}</div>`);
  box.appendChild(el);
  while (box.children.length > 5) box.firstChild.remove();
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
}

// ======================= ІКОНКИ =======================
const SVG = {
  cleave: '<path d="M6 40 Q24 4 42 16" stroke="#ffd98a" stroke-width="4" fill="none"/><path d="M10 38 L30 18 L34 22 L14 42Z" fill="#dfe6ee"/><path d="M8 40 l6 -2 -4 -4z" fill="#8a5a2a"/>',
  warcry: '<path d="M12 18 h8 l12 -8 v28 l-12 -8 h-8z" fill="#cfd7e3"/><path d="M36 14 q6 10 0 20 M40 10 q9 14 0 28" stroke="#6fb8ff" stroke-width="3" fill="none"/>',
  shieldbash: '<path d="M24 6 L40 12 V24 Q40 36 24 42 Q8 36 8 24 V12Z" fill="#9fb3c8" stroke="#ffd98a" stroke-width="2"/><path d="M2 24 h8 M2 18 h6 M2 30 h6" stroke="#fff" stroke-width="2"/>',
  groundslam: '<path d="M24 4 v18" stroke="#dfe6ee" stroke-width="5"/><path d="M16 22 h16 l-8 8z" fill="#ffb04a"/><path d="M4 40 L14 34 L20 42 L28 33 L34 41 L44 36" stroke="#ff7a2e" stroke-width="3" fill="none"/>',
  dash: '<circle cx="28" cy="24" r="9" fill="none" stroke="#cfe3ff" stroke-width="3"/><path d="M4 18 h12 M2 24 h12 M4 30 h12" stroke="#cfe3ff" stroke-width="3"/>',
  passive: '<path d="M24 6 L40 12 V24 Q40 36 24 42 Q8 36 8 24 V12Z" fill="none" stroke="#9fd4ff" stroke-width="3"/><path d="M18 24 l5 5 9 -11" stroke="#9fd4ff" stroke-width="3" fill="none"/>',
  gloves: '<path d="M14 42 V22 q0 -4 3 -4 V10 q0-3 3-3 t3 3 v8 V8 q0-3 3-3 t3 3 v10 V11 q0-3 3-3 t3 3 v14 l3 -4 q3 -3 5 0 L34 42z" fill="#a0764a" stroke="#5a3a1a" stroke-width="2"/>',
  gauntlets: '<path d="M14 42 V22 q0 -4 3 -4 V10 q0-3 3-3 t3 3 v8 V8 q0-3 3-3 t3 3 v10 V11 q0-3 3-3 t3 3 v14 l3 -4 q3 -3 5 0 L34 42z" fill="#b8c2cc" stroke="#55606a" stroke-width="2"/>',
  boots: '<path d="M16 6 h12 v22 l12 6 q4 2 4 6 v4 H12 V32z" fill="#8a5a32" stroke="#4a2a12" stroke-width="2"/><path d="M12 38 h32" stroke="#4a2a12" stroke-width="3"/>',
  amulet: '<path d="M10 6 Q24 26 38 6" stroke="#d9b45a" stroke-width="2.5" fill="none"/><circle cx="24" cy="30" r="10" fill="#d9b45a"/><circle cx="24" cy="30" r="6" fill="#c0304a"/>',
  gold: '<circle cx="20" cy="28" r="11" fill="#f2c14e" stroke="#a87a16" stroke-width="2"/><circle cx="30" cy="20" r="11" fill="#ffd76a" stroke="#a87a16" stroke-width="2"/>',
  charge: '<path d="M30 8 L42 14 V24 Q42 34 30 40 Q18 34 18 24 V14Z" fill="#9fb3c8" stroke="#ffd98a" stroke-width="2"/><path d="M2 16 h12 M4 24 h12 M2 32 h12" stroke="#fff" stroke-width="3"/>',
  grit: '<path d="M24 6 L40 12 V24 Q40 36 24 42 Q8 36 8 24 V12Z" fill="none" stroke="#9fd4ff" stroke-width="3"/><path d="M18 24 l5 5 9 -11" stroke="#9fd4ff" stroke-width="3" fill="none"/>',
  resonance: '<circle cx="24" cy="24" r="6" fill="#7dffea"/><circle cx="24" cy="24" r="12" fill="none" stroke="#7dffea" stroke-width="2" opacity=".7"/><circle cx="24" cy="24" r="18" fill="none" stroke="#7dffea" stroke-width="2" opacity=".35"/>',
  plasma: '<circle cx="30" cy="20" r="9" fill="#bffff5"/><circle cx="30" cy="20" r="13" fill="none" stroke="#7dffea" stroke-width="3"/><path d="M4 42 L22 26" stroke="#7dffea" stroke-width="4" stroke-linecap="round"/>',
  gravity: '<circle cx="24" cy="24" r="17" fill="#3a1a5a"/><path d="M24 8 A16 16 0 0 1 40 24 M24 40 A16 16 0 0 1 8 24 M14 14 A12 12 0 0 1 34 14" stroke="#d09cff" stroke-width="3" fill="none"/><circle cx="24" cy="24" r="4" fill="#fff"/>',
  phase: '<circle cx="12" cy="30" r="6" fill="none" stroke="#7dffea" stroke-width="2" stroke-dasharray="3 3"/><circle cx="36" cy="16" r="7" fill="#7dffea"/><path d="M16 27 L30 19" stroke="#bffff5" stroke-width="3" stroke-dasharray="4 3"/>',
  starfall: '<path d="M8 6 L30 30" stroke="#ffb060" stroke-width="5" stroke-linecap="round" opacity=".7"/><circle cx="32" cy="32" r="9" fill="#ffd0a0" stroke="#ff7a30" stroke-width="3"/><path d="M6 44 h36" stroke="#ff5a2a" stroke-width="3"/>',
  flash: '<path d="M26 4 L12 26 h10 L18 44 L36 18 H26 Z" fill="#fff2a0" stroke="#d0a020" stroke-width="2"/>',
  heal: '<circle cx="24" cy="24" r="17" fill="#1f6a34"/><path d="M24 12 v24 M12 24 h24" stroke="#9dffb0" stroke-width="7" stroke-linecap="round"/>',
  recall: '<circle cx="24" cy="26" r="15" fill="none" stroke="#7fd0ff" stroke-width="3"/><path d="M24 6 v14 M18 14 l6 -8 6 8" stroke="#bfe8ff" stroke-width="3" fill="none"/>',
  s_ad: '<path d="M10 38 L34 14 L38 10 L36 16 L12 40Z" fill="#e8c27a"/><path d="M10 32 l6 6" stroke="#a37a3a" stroke-width="3"/>',
  s_ap: '<path d="M24 6 L28 18 L40 20 L30 28 L33 40 L24 33 L15 40 L18 28 L8 20 L20 18Z" fill="#8fb8ff"/>',
  s_armor: '<path d="M24 6 L40 12 V24 Q40 36 24 42 Q8 36 8 24 V12Z" fill="#d8a85a"/>',
  s_mr: '<path d="M24 6 L40 12 V24 Q40 36 24 42 Q8 36 8 24 V12Z" fill="#b58aff"/>',
  s_as: '<path d="M8 36 L30 14 M18 40 L40 18" stroke="#ffd76a" stroke-width="4"/><path d="M28 10 h10 v10" stroke="#ffd76a" stroke-width="3" fill="none"/>',
  s_crit: '<path d="M24 4 L28 20 L44 24 L28 28 L24 44 L20 28 L4 24 L20 20Z" fill="#ff7a5a"/>',
  s_ah: '<circle cx="24" cy="24" r="16" fill="none" stroke="#9fd4ff" stroke-width="4"/><path d="M24 12 v12 l8 6" stroke="#9fd4ff" stroke-width="4" fill="none"/>',
  s_ms: '<path d="M10 36 h10 l6 -10 l8 4 l6 -12" stroke="#c0e0a0" stroke-width="4" fill="none"/><circle cx="30" cy="12" r="4" fill="#c0e0a0"/>',
  cs: '<path d="M14 40 L34 8 M34 40 L14 8" stroke="#e8e0cc" stroke-width="4"/>',
  kill: '<path d="M8 40 L32 16 M32 16 l6 -8 M16 40 l-6 -6 M40 40 L16 16 M16 16 l-6 -8 M32 40 l6 -6" stroke="#e8e0cc" stroke-width="3"/>',
  skull: '<path d="M24 6 C12 6 8 14 8 22 C8 28 12 31 14 32 V40 H34 V32 C36 31 40 28 40 22 C40 14 36 6 24 6Z" fill="#e8e0cc"/><circle cx="18" cy="22" r="4" fill="#222"/><circle cx="30" cy="22" r="4" fill="#222"/>'
};
export const svgIcon = k => `<svg viewBox="0 0 48 48" class="svgi">${SVG[k] || ''}</svg>`;

export async function buildIcons() {
  const jobs = [];
  for (const b of DATA.items.bases) if (b.model) jobs.push(icon(b.model, { ry: /Helmet/.test(b.model) ? 0.6 : 0.8, rz: /Sword|Katana|Club|staff|wand/.test(b.model) ? 0.7 : 0 }).then(u => ICONS['base:' + b.id] = u));
  for (const m of DATA.items.materials) jobs.push(icon(m.model, { tint: m.tint, emissive: m.tint ? m.tint : null }).then(u => ICONS['mat:' + m.id] = u));
  for (const c of DATA.items.consumables) jobs.push(icon(c.model, { tint: c.tint }).then(u => ICONS['cons:' + c.id] = u));
  for (const id in DATA.heroes) {
    const d = DATA.heroes[id];
    jobs.push(icon(d.model, { ry: 0.35, rx: 0, pose: 'idle', poseT: 0.5 }).then(u => ICONS['hero:' + id] = u));
    // портрет: лише голова й плечі
    jobs.push(icon(d.model, { ry: 0.3, rx: 0, dist: 0.85, pose: 'idle', poseT: 0.5, crop: 0.3 }).then(u => ICONS['face:' + id] = u));
  }
  for (const id of ['skelMinion', 'skelMage', 'skelWarrior', 'skelRogue']) jobs.push(icon(DATA.mobs[id].model, { ry: 0.4, rx: 0, pose: 'idle_a' }).then(u => ICONS['mob:' + id] = u));
  await Promise.all(jobs.map(j => j.catch(e => console.warn(e))));
}
const heroImg = id => ICONS['hero:' + id] || '';
function itemIcon(it) {
  const b = DATA.base[it.base];
  return b.model ? `<img src="${ICONS['base:' + b.id] || ''}">` : svgIcon(b.icon);
}

// ======================= ПІДКАЗКИ =======================
let tipEl;
function bindTip(el, fn) { el._tip = fn; }
function initTips() {
  tipEl = $('#tooltip');
  addEventListener('mousemove', e => {
    let t = e.target;
    while (t && !t._tip) t = t.parentElement;
    if (!t) { tipEl.style.display = 'none'; return; }
    tipEl.innerHTML = t._tip(); tipEl.style.display = 'block';
    const r = tipEl.getBoundingClientRect();
    let x = e.clientX + 18, y = e.clientY + 14;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
    if (y + r.height > innerHeight - 8) y = innerHeight - r.height - 8;
    tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  });
  addEventListener('mousedown', () => { tipEl.style.display = 'none'; });
}

export function itemTip(it, compare = true) {
  const r = DATA.rarity[it.rarity], b = DATA.base[it.base];
  const s = itemStats(it);
  let html = `<div class="tip-title" style="color:${r.color}">${it.name}${it.up ? ' +' + it.up : ''}</div>`;
  html += `<div class="tip-sub">${r.name} · ${DATA.items.slots.find(x => x.id === it.slot).name} · рівень ${it.ilvl}</div>`;
  html += '<div class="tip-stats">';
  for (const k in s) html += `<div>${fmtStat(k, s[k])} <span>${DATA.items.stats[k].name}</span></div>`;
  html += '</div>';
  if (it.affixes.length) html += `<div class="tip-aff">Афікси: ${it.affixes.map(a => fmtStat(a.stat, a.v) + ' ' + DATA.items.stats[a.stat].name.toLowerCase()).join(', ')}</div>`;
  if (it.effect) html += `<div class="tip-eff">${effectText(it)}</div>`;
  if (it.fromBag) html += '<div class="tip-warn">З рюкзака — стане твоїм, коли винесеш із забігу</div>';
  if (!canEquip(it)) html += `<div class="tip-warn">${DATA.heroes[P.hero].name} не може це використати (${DATA.base[it.base].wtype === 'staff' ? 'зброя мага' : 'зброя воїна'})</div>`;
  if (compare) {
    const eq = P.equip[it.slot];
    if (eq && eq !== it) {
      const s2 = itemStats(eq), keys = new Set([...Object.keys(s), ...Object.keys(s2)]);
      const diff = [...keys].map(k => ({ k, d: (s[k] || 0) - (s2[k] || 0) })).filter(x => Math.abs(x.d) > 0.001);
      if (diff.length) html += `<div class="tip-cmp">Порівняно з «${eq.name}»: ${diff.map(x => `<b class="${x.d > 0 ? 'up' : 'down'}">${fmtStat(x.k, x.d)} ${DATA.items.stats[x.k].name.toLowerCase()}</b>`).join(', ')}</div>`;
    }
  }
  html += `<div class="tip-price">Ціна продажу: ${itemValue(it)} <i class="coin"></i></div>`;
  return html;
}
function matTip(id, n) {
  const m = DATA.mat[id], r = DATA.rarity[m.rarity];
  return `<div class="tip-title" style="color:${r.color}">${m.name}</div><div class="tip-sub">Матеріал · ${r.name}</div><div>У наявності: ${n}</div><div class="tip-price">Ціна: ${m.price} <i class="coin"></i> за шт.</div>`;
}

// ======================= HUD (у стилі LoL) =======================
export function initUI(game) {
  G = game;
  initTips();
  document.addEventListener('mousedown', () => ctx(), { once: true });
}

const STAT_ROWS = [['ad', 's_ad', 'Сила атаки'], ['ap', 's_ap', 'Сила здібностей'], ['armor', 's_armor', 'Броня'], ['mr', 's_mr', 'Опір магії'],
  ['as', 's_as', 'Швидкість атаки'], ['crit', 's_crit', 'Шанс криту'], ['ah', 's_ah', 'Прискорення вмінь'], ['ms', 's_ms', 'Швидкість руху']];
const ITEM_SLOTS = ['weapon', 'helmet', 'armor', 'gloves', 'boots', 'amulet'];

export function buildHud(mode) {
  const hud = $('#hud');
  hud.innerHTML = '';
  hud.className = 'mode-' + mode;
  if (mode === 'menu') return;
  const hero = G.world.hero;
  const def = hero.def;
  // ---- нижня панель: характеристики | портрет + вміння + смуги | предмети ----
  const bar = h(`<div class="lhud">
      <div class="lh-stats panel"></div>
      <div class="lh-main panel">
        <div class="lh-portrait"><img src="${ICONS['face:' + hero.heroId] || heroImg(hero.heroId)}"><svg class="xpring" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" class="xp-bg"/><circle cx="50" cy="50" r="46" class="xp-fg"/></svg><div class="lvl">1</div></div>
        <div class="lh-center">
          <div class="abil-row"></div>
          <div class="bars">
            <div class="bar hp"><div class="fill"></div><div class="sh"></div><span></span><em></em></div>
            <div class="bar mp"><div class="fill"></div><span></span><em></em></div>
          </div>
        </div>
        <div class="lh-items"><div class="it-grid"></div><div class="it-side"><div class="cons-row"></div><div class="gold-line">${svgIcon('gold')}<span class="g">0</span></div></div></div>
      </div>
    </div>`);
  hud.appendChild(bar);
  const st = $('.lh-stats', bar);
  for (const [k, ic, name] of STAT_ROWS) { const el = h(`<div class="st" data-k="${k}">${svgIcon(ic)}<b></b></div>`); bindTip(el, () => `<div class="tip-title">${name}</div>`); st.appendChild(el); }
  const row = $('.abil-row', bar);
  const pas = h(`<div class="abil passive">${svgIcon(def.passive.id)}</div>`);
  bindTip(pas, () => `<div class="tip-title">${def.passive.name} <small>(пасивка)</small></div><div>${def.passive.desc}</div>`);
  row.appendChild(pas);
  for (const a of def.abilities) {
    const el = h(`<div class="abil ${a.ult ? 'ult' : ''}" data-id="${a.id}">${svgIcon(a.id)}<div class="cd"></div><div class="cdt"></div><div class="key">${a.key}</div><div class="cost">${a.cost}</div><div class="ranks"></div><div class="plus">+</div></div>`);
    bindTip(el, () => abilTip(a));
    $('.plus', el).addEventListener('mousedown', e => { e.stopPropagation(); hero.levelUp(a.key); });
    row.appendChild(el);
  }
  row.appendChild(h('<div class="abil-sep"></div>'));
  for (const s of DATA.summoners) {
    const el = h(`<div class="abil summ" data-id="${s.id}" data-summ="1">${svgIcon(s.id)}<div class="cd"></div><div class="cdt"></div><div class="key">${s.key}</div></div>`);
    bindTip(el, () => `<div class="tip-title">${s.name} <small>(${s.key})</small></div><div>${s.desc}</div><div class="tip-sub">Перезарядка ${s.cd} с</div>`);
    row.appendChild(el);
  }
  // предмети: 6 слотів спорядження
  const ig = $('.it-grid', bar);
  for (const sl of ITEM_SLOTS) {
    const el = h(`<div class="it-slot" data-slot="${sl}"></div>`);
    bindTip(el, () => P.equip[sl] ? itemTip(P.equip[sl], false) : `<div class="tip-sub">${DATA.items.slots.find(x => x.id === sl).name}: порожньо (K — інвентар)</div>`);
    el.addEventListener('mousedown', e => { e.stopPropagation(); toggleInventory(); });
    ig.appendChild(el);
  }
  const cr = $('.cons-row', bar);
  for (const c of DATA.items.consumables) {
    const el = h(`<div class="cons" data-id="${c.id}"><img src="${ICONS['cons:' + c.id] || ''}"><div class="n"></div><div class="key">${c.key}</div></div>`);
    bindTip(el, () => `<div class="tip-title">${c.name}</div><div>${c.heal ? 'Відновлює ' + c.heal * 100 + '% здоров\'я' : 'Відновлює ' + c.mana * 100 + '% мани'} за ${c.dur} с.</div><div class="tip-sub">Клавіша ${c.key}. Купити — у Таверні.</div>`);
    el.addEventListener('mousedown', e => { e.stopPropagation(); G.usePotion(c.id); });
    cr.appendChild(el);
  }
  if (mode === 'run') {
    const rc = h(`<div class="cons recall" data-id="recall">${svgIcon('recall')}<div class="cdt"></div><div class="key">B</div></div>`);
    bindTip(rc, () => '<div class="tip-title">Повернення <small>(B)</small></div><div>6 с концентрації — і ти на базі біля фонтана. Перериває рух, урон або вміння.</div>');
    rc.addEventListener('mousedown', e => { e.stopPropagation(); G.recall(); });
    cr.appendChild(rc);
  }
  refreshItemSlots();

  if (mode === 'run') {
    const w = G.world;
    hud.appendChild(h(`<div class="lh-score panel"><span class="sc-k">${svgIcon('kill')}<b>0</b></span><span class="sc-d">${svgIcon('skull')}<b>0</b></span><span class="sc-cs">${svgIcon('cs')}<b>0</b></span><span class="sc-t">0:00</span></div>`));
    hud.appendChild(h(`<div class="lh-info panel"><div class="ri-title">${MODE_NAMES[w.mode]}${w.mode === 'campaign' ? ' · <b class="dlabel"></b>' : ''}</div><div class="ri-line wave"></div><div class="ri-line lives"></div><div class="ri-line bag"></div></div>`));
    hud.appendChild(h(`<div class="lh-map panel"><canvas class="minimap" width="320" height="142"></canvas></div>`));
    hud.appendChild(h(`<div class="objective"></div>`));
    hud.appendChild(h(`<div class="bossbar" style="display:none"><div class="bn">Страж Обеліска</div><div class="bb"><div class="fill"></div></div></div>`));
    hud.appendChild(h(`<div class="respawn" style="display:none"></div>`));
    hud.appendChild(h(`<div class="channel" style="display:none"><span>Повернення</span><div class="cb"><i></i></div></div>`));
    const mm = $('.minimap', hud);
    mm.addEventListener('contextmenu', e => e.preventDefault());
    mm.addEventListener('mousedown', e => {
      e.stopPropagation(); e.preventDefault();
      const r = mm.getBoundingClientRect(), B = G.world.bounds;
      const x = (e.clientX - r.left) / r.width * 2 * B.x - B.x, z = (e.clientY - r.top) / r.height * 2 * B.z - B.z;
      if (e.button === 2) G.minimapMove(x, z);
      else { E.cam.locked = false; E.cam.target.set(x, 0, z); }
    });
    if (w.mode === 'practice') buildPracticePanel(hud);
  } else {
    hud.appendChild(h(`<div class="lh-info panel"><div class="ri-title">Містечко найманців</div><div class="ri-line">Рівень профілю: <b class="hl"></b></div><div class="ri-line small">Перемог <b class="wins"></b> · Походів <b class="runs"></b> · Рекорд оборони <b class="bw"></b></div></div>`));
  }
  hud.appendChild(h(`<div class="lh-target panel" style="display:none"></div>`));
  hud.appendChild(h(`<div class="prompt" style="display:none"></div>`));
  hud.appendChild(h(`<div class="hud-help">ПКМ — рух/атака · A — атака-рух · S — стоп · ${mode === 'run' ? 'Enter — лут · B — база · Tab — статистика' : 'E — говорити'} · K — інвентар · H — керування</div>`));
  hudCache = null;
}

export function refreshItemSlots() {
  for (const el of document.querySelectorAll('.it-slot')) {
    const it = P.equip[el.dataset.slot];
    el.className = 'it-slot' + (it ? ' r-' + it.rarity : '');
    el.innerHTML = it ? itemIcon(it) + (it.up ? `<b class="up">+${it.up}</b>` : '') : '';
  }
}

const MODE_NAMES = { campaign: 'Похід на міст', survival: 'Оборона мосту', practice: 'Тренування' };

function abilTip(a) {
  const hero = G.world.hero, r = hero.ranks[a.id];
  const parts = [`<div class="tip-title">${a.name} <small>(${a.key})</small></div>`, `<div>${a.desc}</div>`];
  if (a.dmg) {
    const ratios = [a.adRatio ? Math.round(a.adRatio * 100) + '% СА' : '', a.bonusAdRatio ? Math.round(a.bonusAdRatio * 100) + '% бонусної СА' : '', a.apRatio ? Math.round(a.apRatio * 100) + '% СЗ' : ''].filter(Boolean).join(' + ');
    parts.push(`<div class="tip-sub">Урон: ${a.dmg.join(' / ')}${ratios ? ' (+ ' + ratios + ')' : ''}</div>`);
  }
  if (a.armor) parts.push(`<div class="tip-sub">Броня: ${a.armor.join(' / ')}</div>`);
  parts.push(`<div class="tip-sub">Мана: ${a.cost} · Перезарядка: ${a.cd.join(' / ')} с</div>`);
  parts.push(`<div class="tip-sub">Ранг ${r} / ${a.ult ? 3 : 5}${a.ult ? ' · відкривається на 6/11/16 рівні' : ''}</div>`);
  if (canLevel(hero, a)) parts.push('<div class="tip-eff">Ctrl+' + a.key + ' або «+» — прокачати</div>');
  return parts.join('');
}

let hudCache = null;
function q(sel) { if (!hudCache) hudCache = {}; return hudCache[sel] || (hudCache[sel] = $(sel)); }
const fmtT = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

export function updateHud() {
  const w = G.world; if (!w || !w.hero || G.mode === 'menu') return;
  const hero = w.hero, s = hero.stats;
  const hpEl = q('.bar.hp'); if (!hpEl) return;
  const sh = hero.shieldAmt(), tot = Math.max(s.hp, hero.hp + sh);
  hpEl.children[0].style.width = (hero.hp / tot * 100) + '%';
  hpEl.children[1].style.left = (hero.hp / tot * 100) + '%'; hpEl.children[1].style.width = (sh / tot * 100) + '%';
  hpEl.children[2].textContent = Math.ceil(hero.hp) + ' / ' + Math.round(s.hp) + (sh > 1 ? ' (+' + Math.round(sh) + ')' : '');
  hpEl.children[3].textContent = '+' + s.hpRegen.toFixed(1);
  const mp = q('.bar.mp');
  mp.children[0].style.width = (hero.mana / s.mana * 100) + '%';
  mp.children[1].textContent = Math.floor(hero.mana) + ' / ' + Math.round(s.mana);
  mp.children[2].textContent = '+' + s.manaRegen.toFixed(1);
  q('.lh-portrait .lvl').textContent = hero.level;
  const xpk = hero.level >= 18 ? 1 : hero.xp / xpToNext(hero.level);
  q('.xp-fg').style.strokeDashoffset = 289 * (1 - xpk);
  q('.lh-portrait').classList.toggle('dead', hero.dead);
  // характеристики
  for (const el of q('.lh-stats').children) {
    const k = el.dataset.k, v = s[k] || 0;
    el.lastChild.textContent = k === 'as' ? v.toFixed(2) : k === 'crit' ? Math.round(v * 100) + '%' : k === 'ms' ? Math.round(v * 74) : Math.round(v);
  }
  // вміння
  for (const el of document.querySelectorAll('.abil[data-id]')) {
    const id = el.dataset.id;
    let cd, max, ready = true;
    if (el.dataset.summ) { const sm = DATA.summoners.find(x => x.id === id); cd = hero.cds[id]; max = sm.cd; }
    else {
      const a = hero.def.abilities.find(x => x.id === id);
      cd = hero.cds[id]; max = abilityCd(hero, a);
      const r = hero.ranks[id];
      el.classList.toggle('locked', r === 0);
      el.classList.toggle('nomana', r > 0 && hero.mana < a.cost);
      el.classList.toggle('canlevel', canLevel(hero, a) && G.mode === 'run');
      const rk = el.querySelector('.ranks');
      const n = a.ult ? 3 : 5;
      if (rk.childElementCount !== n) rk.innerHTML = '<i></i>'.repeat(n);
      [...rk.children].forEach((c, i) => c.classList.toggle('on', i < r));
      ready = r > 0;
    }
    const k = cd > 0 ? cd / max : 0;
    el.querySelector('.cd').style.background = k > 0 ? `conic-gradient(rgba(0,0,0,0) ${360 * (1 - k)}deg, rgba(5,8,15,.78) 0)` : 'none';
    el.querySelector('.cdt').textContent = cd > 0 ? (cd < 1 ? cd.toFixed(1) : Math.ceil(cd)) : '';
    el.classList.toggle('ready', ready && cd <= 0);
    el.classList.toggle('held', G.heldKey === el.querySelector('.key').textContent);
  }
  for (const el of document.querySelectorAll('.cons[data-id]')) { const n = el.querySelector('.n'); if (n) n.textContent = P.cons[el.dataset.id] || 0; }
  q('.gold-line .g').textContent = P.gold + (P.bag ? ' +' + P.bag.gold : '');
  // ціль під курсором / обрана
  updateTargetFrame(w);

  if (G.mode === 'run') {
    q('.sc-k b').textContent = w.stats.kills; q('.sc-d b').textContent = hero.deaths; q('.sc-cs b').textContent = hero.cs;
    q('.sc-t').textContent = fmtT(w.time);
    const dl = q('.lh-info .dlabel'); if (dl) dl.textContent = 'складність ' + DATA.items.difficulty[w.diff - 1].name;
    q('.lh-info .wave').textContent = 'Хвиля ' + w.wave + (w.mode === 'practice' && !w.practice.waves ? ' · хвилі вимкнено' : ' · наступна за ' + Math.max(0, Math.ceil(w.waveT)) + ' с');
    q('.lh-info .lives').textContent = w.maxDeaths < 99 ? '♥ Відроджень: ' + Math.max(0, w.maxDeaths - hero.deaths) : '♥ Відродження без обмежень';
    if (P.bag) q('.lh-info .bag').textContent = '🎒 ' + P.bag.items.length + '/' + BAG_SIZE + ' предм. · ' + Object.values(P.bag.mats).reduce((a, b) => a + b, 0) + ' мат.';
    q('.objective').innerHTML = objectiveText(w);
    const bb = q('.bossbar');
    if (w.boss && !w.boss.dead) { bb.style.display = ''; bb.querySelector('.fill').style.width = (w.boss.hp / w.boss.stats.hp * 100) + '%'; }
    else bb.style.display = 'none';
    const rs = q('.respawn');
    if (hero.dead && !w.ended) { rs.style.display = ''; rs.textContent = hero.deaths > w.maxDeaths ? 'Відродження вичерпано' : 'Відродження через ' + Math.max(0, Math.ceil(hero.respawnT)) + ' с'; }
    else rs.style.display = 'none';
    document.body.classList.toggle('hero-dead', hero.dead);
    const ch = q('.channel');
    if (hero.recall) { ch.style.display = ''; ch.querySelector('i').style.width = (100 * (1 - hero.recall.t / hero.recall.max)) + '%'; }
    else ch.style.display = 'none';
    drawMinimap(w);
    const pr = q('.prompt');
    const p = w.map.portal;
    if (!hero.dead && Math.hypot(hero.pos.x - p.x, hero.pos.z - p.z) < 3.5) { pr.style.display = ''; pr.innerHTML = '<kbd>Enter</kbd> Вийти через портал у містечко (зберегти весь рюкзак)'; }
    else if (w.nearLoot && !hero.dead) { pr.style.display = ''; pr.innerHTML = '<kbd>Enter</kbd> Підібрати: ' + w.nearLoot.label.textContent; }
    else pr.style.display = 'none';
  } else {
    document.body.classList.remove('hero-dead');
    q('.lh-info .hl').textContent = P.heroLevel;
    q('.lh-info .wins').textContent = P.stats.wins;
    q('.lh-info .runs').textContent = P.stats.runs;
    q('.lh-info .bw').textContent = P.stats.bestWave || 0;
    const pr = q('.prompt');
    if (w.nearNpc && !openWin) { pr.style.display = ''; pr.innerHTML = '<kbd>E</kbd> ' + ({ tavern: 'Таверна — продати лут, купити зілля', forge: 'Кузня — кування й покращення', guild: 'Гільдія — режими гри', heroes: 'Зала героїв — обрати героя', stash: 'Скриня — склад предметів', portal: 'Портал — почати бій' })[w.nearNpc.id]; }
    else pr.style.display = 'none';
  }
  if (openWin === 'inv' && invDirty) renderInventory();
}

let lastTarget = null;
function updateTargetFrame(w) {
  const el = q('.lh-target'); if (!el) return;
  const u = (w.hovered && !w.hovered.dead && w.hovered !== w.hero && w.hovered.kind !== 'npc') ? w.hovered : (w.selected && !w.selected.dead ? w.selected : null);
  if (!u) { el.style.display = 'none'; lastTarget = null; return; }
  el.style.display = '';
  if (lastTarget !== u) {
    lastTarget = u;
    const img = u.mobId && ICONS['mob:' + u.mobId] ? `<img src="${ICONS['mob:' + u.mobId]}">` : `<div class="tg-ic team-${u.team}">${svgIcon(u.kind === 'tower' || u.kind === 'structure' ? 's_armor' : 'skull')}</div>`;
    el.innerHTML = `<div class="tg-row">${img}<div class="tg-info"><div class="tg-name team-${u.team}"></div><div class="tg-role"></div><div class="tg-hp"><div class="fill"></div><span></span></div><div class="tg-st"></div></div></div>`;
    el.querySelector('.tg-name').textContent = u.name;
    el.querySelector('.tg-role').textContent = (u.def && u.def.role) || (u.kind === 'tower' ? 'Вежа' : u.kind === 'structure' ? 'Будівля' : '');
  }
  const k = Math.max(0, u.hp / u.stats.hp);
  el.querySelector('.tg-hp .fill').style.width = (k * 100) + '%';
  el.querySelector('.tg-hp span').textContent = Math.ceil(u.hp) + ' / ' + Math.round(u.stats.hp);
  const fx = Object.keys(u.fx).map(x => ({ bleed: 'кровотеча', burn: 'підпал', poison: 'отрута', slow: 'сповільнення', stun: 'оглушення', knockup: 'підкинуто', armorBuff: 'броня+', haste: 'прискорення' })[x]).filter(Boolean);
  el.querySelector('.tg-st').innerHTML = `<span>${svgIcon('s_ad')}${Math.round(u.stats.ad || 0)}</span><span>${svgIcon('s_armor')}${Math.round(u.stats.armor || 0)}</span><span>${svgIcon('s_mr')}${Math.round(u.stats.mr || 0)}</span>` + (u.protectedBy ? '<em>захищено</em>' : '') + (fx.length ? '<em>' + fx.join(', ') + '</em>' : '');
}

function objectiveText(w) {
  if (w.mode === 'survival') return '🛡 Втримай <b>ядро</b> якомога довше · рекорд: <b>' + (P.stats.bestWave || 0) + '</b> хвиль';
  if (w.mode === 'practice') return '🎯 Тренування: пробуй вміння, керування й предмети';
  const order = ['tower1', 'tower2', 'seal', 'coreTowerN', 'core'];
  for (const id of order) {
    const u = w.structs['red:' + id];
    if (u && !u.dead) {
      if (id === 'core' && w.boss && !w.boss.dead) return '🎯 Здолай <b>Стража Обеліска</b>';
      if (id === 'coreTowerN') return '🎯 Зруйнуй <b>вежі ядра</b>';
      return '🎯 Зруйнуй: <b>' + (id === 'core' ? 'Обеліск' : u.name) + '</b>';
    }
  }
  const s = w.structs['red:coreTowerS'];
  if (s && !s.dead) return '🎯 Зруйнуй <b>вежу ядра</b>';
  return '';
}

// ---------- великі оголошення по центру ----------
export function announce(text, cls = '') {
  const el = h(`<div class="announce ${cls}">${text}</div>`);
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2200);
  setTimeout(() => el.remove(), 2800);
}

// ---------- панель тренування ----------
function buildPracticePanel(hud) {
  const w = G.world, p = w.practice;
  const el = h('<div class="practice panel"><h4>Тренування</h4></div>');
  const add = (label, fn, on) => {
    const b = h(`<button class="btn sm ${on !== undefined ? 'tog' : ''}">${label}</button>`);
    const upd = () => { if (on !== undefined) b.classList.toggle('on', !!on()); };
    b.onmousedown = e => { e.stopPropagation(); fn(); upd(); sfx('click'); };
    upd(); el.appendChild(b);
  };
  add('Хвилі', () => { p.waves = !p.waves; }, () => p.waves);
  add('Без перезарядок', () => { p.noCd = !p.noCd; }, () => p.noCd);
  add('Безсмертя', () => { p.god = !p.god; }, () => p.god);
  add('Хвиля зараз', () => { w.waveT = 0; if (!p.waves) w.spawnWave(); });
  add('+1 рівень', () => { const hr = w.hero; hr.gainXp(Math.max(1, 200 + 100 * (hr.level - 1) - hr.xp)); });
  add('Рівень 6 + ульта', () => { const hr = w.hero; while (hr.level < 6) hr.gainXp(1000);
    const ab = hr.def.abilities, ult = ab.find(a => a.ult);
    hr.levelUp(ult.key); for (const a of ab) if (!hr.ranks[a.id]) hr.levelUp(a.key);
    for (const a of ab) while (hr.levelUp(a.key)); });
  add('Повне HP/мана', () => { const hr = w.hero; hr.hp = hr.stats.hp; hr.mana = hr.stats.mana; });
  add('Бос', () => { if (!w.boss || w.boss.dead) w.spawnBoss(true); });
  hud.appendChild(el);
}

// ======================= МІНІКАРТА =======================
function drawMinimap(w) {
  const cv = q('.minimap'); if (!cv) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, B = w.bounds;
  const X = x => (x + B.x) / (2 * B.x) * W, Z = z => (z + B.z) / (2 * B.z) * H;
  g.fillStyle = '#22381f'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#35592f'; g.fillRect(X(-B.x + 4), Z(-B.z + 4), X(B.x - 4) - X(-B.x + 4), Z(B.z - 4) - Z(-B.z + 4));
  g.fillStyle = '#2f6fa0'; g.fillRect(X(-10), 0, X(10) - X(-10), H);
  g.fillStyle = '#8b8577'; g.fillRect(X(-96), Z(-10), X(96) - X(-96), Z(10) - Z(-10));
  const fo = w.map.fountain; g.fillStyle = 'rgba(99,198,255,.35)'; g.beginPath(); g.arc(X(fo.x), Z(fo.z), fo.r / (2 * B.x) * W, 0, 7); g.fill();
  for (const c of w.camps) { const alive = c.units.some(u => !u.dead); g.fillStyle = alive ? '#e0b44a' : '#555'; g.beginPath(); g.arc(X(c.x), Z(c.z), 3.5, 0, 7); g.fill(); }
  for (const p of w.loot) { g.fillStyle = DATA.items.rarities[p.best].color; g.fillRect(X(p.x) - 1.5, Z(p.z) - 1.5, 3, 3); }
  for (const u of w.units) {
    if (u.dead || u === w.hero) continue;
    const col = u.team === 'blue' ? '#5fb4ff' : u.team === 'red' ? '#ff5a4a' : '#e0b44a';
    if (u.kind === 'tower' || u.kind === 'structure') { g.fillStyle = u.invuln ? '#666' : col; const s = u.sid === 'core' ? 10 : 7; g.fillRect(X(u.pos.x) - s / 2, Z(u.pos.z) - s / 2, s, s); g.strokeStyle = '#000'; g.strokeRect(X(u.pos.x) - s / 2, Z(u.pos.z) - s / 2, s, s); }
    else if (u.team !== 'neutral') { g.fillStyle = col; const s = u.def.boss ? 8 : u.def.aura ? 5 : 3; g.fillRect(X(u.pos.x) - s / 2, Z(u.pos.z) - s / 2, s, s); }
  }
  const p = w.map.portal; g.fillStyle = '#b6e0ff'; g.beginPath(); g.arc(X(p.x), Z(p.z), 3, 0, 7); g.fill();
  // шлях героя
  const hr = w.hero;
  if (hr.path && hr.path.length && hr.cmd) { g.strokeStyle = 'rgba(255,255,255,.6)'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(hr.pos.x), Z(hr.pos.z)); for (const q2 of hr.path) g.lineTo(X(q2.x), Z(q2.z)); g.stroke(); g.setLineDash([]); }
  const hp = hr.pos; g.fillStyle = '#fff'; g.strokeStyle = '#1b6fd6'; g.lineWidth = 2;
  g.beginPath(); g.arc(X(hp.x), Z(hp.z), 4.5, 0, 7); g.fill(); g.stroke(); g.lineWidth = 1;
  // рамка камери
  const c = E.cam.target; g.strokeStyle = 'rgba(255,255,255,.75)';
  g.strokeRect(X(c.x - 17), Z(c.z - 11), X(c.x + 17) - X(c.x - 17), Z(c.z + 9) - Z(c.z - 11));
}

// ======================= ВІКНА =======================
let openWin = null, invDirty = false, invTab = 'items';
export function isOpen() { return openWin; }
export function closeWindows() {
  if (!openWin) return false;
  $('#windows').innerHTML = ''; openWin = null; E.uiBlocking = false; sfx('close');
  return true;
}
function openWindow(name, title, content, opt = {}) {
  $('#windows').innerHTML = '';
  openWin = name;
  E.uiBlocking = !!opt.block;
  const win = h(`<div class="window panel ${opt.cls || ''}"><div class="win-head"><h2>${title}</h2><button class="x">✕</button></div><div class="win-body"></div></div>`);
  $('.win-body', win).appendChild(content);
  $('.x', win).onclick = () => closeWindows();
  $('#windows').appendChild(win);
  sfx('open');
  return win;
}
export function markInvDirty() { invDirty = true; }

// ---------- ІНВЕНТАР (K) ----------
export function toggleInventory() {
  if (openWin === 'inv') { closeWindows(); return; }
  openWindow('inv', 'Інвентар', h('<div class="inv"></div>'), { cls: 'wide' });
  renderInventory();
}

function slotEl(it, onClick, extraCls = '') {
  const el = h(`<div class="slot ${it ? 'r-' + it.rarity : 'empty'} ${extraCls}">${it ? itemIcon(it) + (it.up ? `<b class="up">+${it.up}</b>` : '') : ''}</div>`);
  if (it) { bindTip(el, () => itemTip(it)); el.onclick = () => onClick && onClick(it); el.oncontextmenu = e => { e.preventDefault(); onClick && onClick(it, true); }; }
  return el;
}

function renderInventory() {
  invDirty = false;
  const root = $('.inv'); if (!root) return;
  const inRun = G.mode === 'run' && !!P.bag;
  const hero = G.world.hero;
  root.innerHTML = '';
  // --- спорядження ---
  const eq = h(`<div class="inv-col eq-col"><h3>Спорядження · ${DATA.heroes[P.hero].name}</h3><div class="paperdoll"><img class="pd-hero" src="${heroImg(P.hero)}"></div><div class="statlist"></div></div>`);
  const pd = $('.paperdoll', eq);
  for (const sl of DATA.items.slots) {
    const it = P.equip[sl.id];
    const el = slotEl(it, () => unequip(sl.id), 'eq eq-' + sl.id);
    if (!it) { el.innerHTML = `<span class="slot-name">${sl.name}</span>`; }
    pd.appendChild(el);
  }
  const s = hero.stats;
  const st = $('.statlist', eq);
  const rows = [['Здоров\'я', Math.round(s.hp)], ['Мана', Math.round(s.mana)], ['Сила атаки', Math.round(s.ad) + (s.bonusAd > 0.5 ? ` <small>(+${Math.round(s.bonusAd)})</small>` : '')], ['Сила здібностей', Math.round(s.ap || 0)],
    ['Броня', Math.round(s.armor)], ['Опір магії', Math.round(s.mr)], ['Шв. атаки', s.as.toFixed(2)], ['Шанс криту', Math.round(s.crit * 100) + '%'],
    ['Шв. руху', s.ms.toFixed(2)], ['Прискорення вмінь', Math.round(s.ah)], ['Вампіризм', Math.round(s.lifesteal * 100) + '%']];
  st.innerHTML = rows.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  const mods = Object.keys(hero.mods || {});
  if (mods.length) st.innerHTML += `<div class="mods">${mods.map(m => DATA.items.effects[m].name).join(' · ')}</div>`;
  root.appendChild(eq);

  // --- рюкзак або склад ---
  const list = inRun ? P.bag.items : P.stash;
  const cap = inRun ? BAG_SIZE : STASH_SIZE;
  const col = h(`<div class="inv-col bag-col"><div class="tabs"><button data-t="items">${inRun ? 'Рюкзак' : 'Склад'} (${list.length}/${cap})</button><button data-t="mats">Матеріали</button></div><div class="tabbody"></div>
    <div class="inv-foot">${inRun ? '<span class="warn">Лут у рюкзаку стане твоїм, лише коли винесеш його: перемога або портал. При поразці — лише 50% матеріалів.</span>' : ''}
    <span class="goldbig">${svgIcon('gold')} ${P.gold}${inRun ? ' <small>+' + P.bag.gold + ' у рюкзаку</small>' : ''}</span></div></div>`);
  for (const b of col.querySelectorAll('.tabs button')) { b.classList.toggle('on', b.dataset.t === invTab); b.onclick = () => { invTab = b.dataset.t; renderInventory(); sfx('click'); }; }
  const body = $('.tabbody', col);
  if (invTab === 'items') {
    const grid = h('<div class="grid"></div>');
    for (let i = 0; i < cap; i++) {
      const it = list[i];
      grid.appendChild(slotEl(it, (x) => equipFrom(list, x)));
    }
    body.appendChild(grid);
    body.appendChild(h('<div class="hint">Клік — вдягнути / зняти. Наведи — порівняння з поточним.</div>'));
  } else {
    const mats = inRun ? P.bag.mats : P.mats;
    const ml = h('<div class="matlist"></div>');
    const ids = DATA.items.materials.map(m => m.id).filter(id => mats[id]);
    if (!ids.length) ml.appendChild(h('<div class="hint">Поки порожньо. Бий монстрів і підбирай лут (Enter).</div>'));
    for (const id of ids) {
      const m = DATA.mat[id];
      const el = h(`<div class="matrow"><img src="${ICONS['mat:' + id] || ''}"><span style="color:${DATA.rarity[m.rarity].color}">${m.name}</span><b>×${mats[id]}</b><small>${m.price} <i class="coin"></i></small></div>`);
      bindTip(el, () => matTip(id, mats[id]));
      ml.appendChild(el);
    }
    body.appendChild(ml);
  }
  root.appendChild(col);
}

function equipFrom(list, it) {
  const i = list.indexOf(it); if (i < 0) return;
  if (!canEquip(it)) { toast(DATA.heroes[P.hero].name + ' не може взяти ' + it.name.toLowerCase() + ' — ' + (DATA.base[it.base].wtype === 'staff' ? 'це зброя мага' : 'це зброя воїна'), 'boss'); sfx('error'); return; }
  const prev = P.equip[it.slot];
  P.equip[it.slot] = it;
  list.splice(i, 1);
  if (prev) list.splice(i, 0, prev);
  afterGear();
}
function unequip(slot) {
  const it = P.equip[slot]; if (!it) return;
  const inRun = G.mode === 'run' && !!P.bag;
  const list = inRun ? P.bag.items : P.stash;
  if (list.length >= (inRun ? BAG_SIZE : STASH_SIZE)) { toast('Немає місця'); sfx('error'); return; }
  delete P.equip[slot];
  list.push(it);
  afterGear();
}
function afterGear() {
  sfx('click');
  G.world.hero.refreshGear().then(() => { renderInventory(); refreshItemSlots(); });
  if (G.mode === 'hub') saveProfile();
}

// ---------- ТАВЕРНА ----------
let tavTab = 'sell';
export function openTavern() {
  openWindow('tavern', 'Таверна «Сита Ропуха»', h('<div class="shop"></div>'), { block: true, cls: 'wide' });
  renderTavern();
}
function renderTavern() {
  const root = $('.shop'); if (!root) return;
  root.innerHTML = '';
  const tabs = h(`<div class="tabs"><button data-t="sell">Продати лут</button><button data-t="buy">Купити зілля</button></div>`);
  for (const b of tabs.children) { b.classList.toggle('on', b.dataset.t === tavTab); b.onclick = () => { tavTab = b.dataset.t; renderTavern(); sfx('click'); }; }
  root.appendChild(h(`<div class="npc-say">«Що приніс з мосту, найманцю? Плачу чесно — ну, майже.»</div>`));
  root.appendChild(tabs);
  if (tavTab === 'sell') {
    const wrap = h('<div class="sell-wrap"></div>');
    // матеріали
    const ml = h('<div class="sell-mats"><h3>Матеріали</h3></div>');
    let any = false;
    for (const m of DATA.items.materials) {
      const n = P.mats[m.id] || 0; if (!n) continue; any = true;
      const row = h(`<div class="matrow"><img src="${ICONS['mat:' + m.id]}"><span style="color:${DATA.rarity[m.rarity].color}">${m.name}</span><b>×${n}</b><small>${m.price} <i class="coin"></i></small><button class="btn sm" data-n="1">Продати 1</button><button class="btn sm gold" data-n="all">Усі (${n * m.price})</button></div>`);
      for (const b of row.querySelectorAll('button')) b.onclick = () => { const k = b.dataset.n === 'all' ? P.mats[m.id] : 1; sellMat(m.id, k); };
      bindTip(row.querySelector('img'), () => matTip(m.id, n));
      ml.appendChild(row);
    }
    if (!any) ml.appendChild(h('<div class="hint">Матеріалів немає. Принеси їх із забігу.</div>'));
    wrap.appendChild(ml);
    // предмети
    const il = h('<div class="sell-items"><h3>Предмети зі складу</h3><div class="grid"></div><div class="row-btns"></div></div>');
    const grid = $('.grid', il);
    for (const it of P.stash) {
      const el = slotEl(it, (x) => sellItem(x));
      grid.appendChild(el);
    }
    if (!P.stash.length) grid.appendChild(h('<div class="hint">Склад порожній.</div>'));
    const commons = P.stash.filter(i => i.rarity === 'common');
    if (commons.length) {
      const b = h(`<button class="btn">Продати всі звичайні (${commons.reduce((a, i) => a + itemValue(i), 0)} зол.)</button>`);
      b.onclick = () => { for (const i of commons) sellItem(i, true); sfx('sell'); renderTavern(); };
      $('.row-btns', il).appendChild(b);
    }
    il.appendChild(h('<div class="hint">Клік по предмету — продати.</div>'));
    wrap.appendChild(il);
    root.appendChild(wrap);
  } else {
    const bl = h('<div class="buy-list"></div>');
    for (const c of DATA.items.consumables) {
      const row = h(`<div class="buyrow"><img src="${ICONS['cons:' + c.id]}"><div><b>${c.name}</b><small>${c.heal ? 'Відновлює ' + c.heal * 100 + '% здоров\'я' : 'Відновлює ' + c.mana * 100 + '% мани'} за ${c.dur} с · клавіша ${c.key}</small></div><span>Є: ${P.cons[c.id] || 0}</span><button class="btn gold">${c.price} <i class="coin"></i></button></div>`);
      $('button', row).onclick = () => { if (P.gold < c.price) { toast('Не вистачає золота'); sfx('error'); return; } P.gold -= c.price; P.cons[c.id] = (P.cons[c.id] || 0) + 1; sfx('gold'); saveProfile(); renderTavern(); };
      bl.appendChild(row);
    }
    root.appendChild(bl);
  }
  root.appendChild(h(`<div class="shop-foot"><span class="goldbig">${svgIcon('gold')} ${P.gold}</span></div>`));
}
function sellMat(id, n) {
  n = Math.min(n, P.mats[id] || 0); if (!n) return;
  P.mats[id] -= n; if (!P.mats[id]) delete P.mats[id];
  P.gold += n * DATA.mat[id].price;
  sfx('sell'); saveProfile(); renderTavern();
}
function sellItem(it, silent) {
  const i = P.stash.indexOf(it); if (i < 0) return;
  P.stash.splice(i, 1); P.gold += itemValue(it);
  if (!silent) { sfx('sell'); toast('Продано: ' + it.name + ' за ' + itemValue(it) + ' зол.', 'gold'); }
  saveProfile(); if (!silent) renderTavern();
}

// ---------- КУЗНЯ ----------
let forgeTab = 'craft';
export function openForge() {
  openWindow('forge', 'Кузня', h('<div class="forge"></div>'), { block: true, cls: 'wide' });
  renderForge();
}
function haveMats(mats) { return Object.entries(mats).every(([id, n]) => (P.mats[id] || 0) >= n); }
function renderForge() {
  const root = $('.forge'); if (!root) return;
  root.innerHTML = '';
  root.appendChild(h('<div class="npc-say">«Руда, шкіра, кістки — неси все. З доброго заліза кую добру долю.»</div>'));
  const tabs = h('<div class="tabs"><button data-t="craft">Кування</button><button data-t="upgrade">Покращення</button><button data-t="reforge">Перековка</button><button data-t="salvage">Розбирання</button></div>');
  for (const b of tabs.children) { b.classList.toggle('on', b.dataset.t === forgeTab); b.onclick = () => { forgeTab = b.dataset.t; renderForge(); sfx('click'); }; }
  root.appendChild(tabs);
  const body = h('<div class="forge-body"></div>');
  if (forgeTab === 'craft') {
    for (const r of DATA.items.recipes) {
      const base = DATA.base[r.base];
      const ok = haveMats(r.mats) && P.gold >= r.gold;
      const mats = Object.entries(r.mats).map(([id, n]) => `<span class="req ${(P.mats[id] || 0) >= n ? 'ok' : 'no'}"><img src="${ICONS['mat:' + id]}">${DATA.mat[id].name} ${P.mats[id] || 0}/${n}</span>`).join('');
      const eff = r.effect ? `<span class="eff">${DATA.items.effects[r.effect].name}</span>` : '';
      const bonus = r.bonus ? Object.entries(r.bonus).map(([k, v]) => `<span class="eff">${fmtStat(k, v)} ${DATA.items.stats[k].name.toLowerCase()}</span>`).join('') : '';
      const row = h(`<div class="recipe ${ok ? '' : 'dim'}"><div class="ri">${base.model ? `<img src="${ICONS['base:' + base.id]}">` : svgIcon(base.icon)}</div>
        <div class="rinfo"><b>${r.name}</b><small>${DATA.items.slots.find(s => s.id === base.slot).name} · база: ${base.name}</small><div>${eff}${bonus}</div><div class="reqs">${mats}<span class="req ${P.gold >= r.gold ? 'ok' : 'no'}">${svgIcon('gold')} ${r.gold}</span></div></div>
        <button class="btn gold" ${ok ? '' : 'disabled'}>Кувати</button></div>`);
      bindTip(row.querySelector('.ri'), () => `<div class="tip-title">${r.name}</div><div>База й ефект гарантовані, афікси — випадкові. Рідкість: від Звичайного до Рідкісного${r.minRarity ? ' (мінімум ' + DATA.rarity[r.minRarity].name + ')' : ''}.</div>${r.effect ? '<div class="tip-eff">' + DATA.items.effects[r.effect].name + ': ' + DATA.items.effects[r.effect].desc.replace('{v}', DATA.items.effects[r.effect].v) + '</div>' : ''}`);
      $('button', row).onclick = () => craft(r);
      body.appendChild(row);
    }
  } else {
    const items = [...Object.values(P.equip).filter(Boolean), ...P.stash];
    if (!items.length) body.appendChild(h('<div class="hint">Немає предметів.</div>'));
    for (const it of items) {
      const eq = Object.values(P.equip).includes(it);
      let action = '', ok = true, cost = '';
      if (forgeTab === 'upgrade') {
        if ((it.up || 0) >= 10) { action = 'Максимум'; ok = false; }
        else { const c = upgradeCost(it); ok = P.gold >= c.gold && (P.mats.iron_ore || 0) >= c.ore; cost = `${svgIcon('gold')} ${c.gold} · руда ${P.mats.iron_ore || 0}/${c.ore}`; action = 'Покращити до +' + ((it.up || 0) + 1); }
      } else if (forgeTab === 'reforge') {
        ok = it.affixes.length > 0 && (P.mats.abyss_essence || 0) >= 1; cost = `Есенція Безодні ${P.mats.abyss_essence || 0}/1`; action = it.affixes.length ? 'Перекувати афікс' : 'Без афіксів';
      } else {
        ok = !eq; action = eq ? 'Спершу зніми' : 'Розібрати'; cost = 'отримаєш 30–50% матеріалів';
      }
      const row = h(`<div class="recipe ${ok ? '' : 'dim'}"><div class="ri r-${it.rarity}">${itemIcon(it)}</div><div class="rinfo"><b style="color:${DATA.rarity[it.rarity].color}">${it.name}${it.up ? ' +' + it.up : ''}</b><small>${eq ? 'Вдягнуто' : 'На складі'}</small><div class="reqs">${cost}</div></div><button class="btn ${forgeTab === 'salvage' ? '' : 'gold'}" ${ok ? '' : 'disabled'}>${action}</button></div>`);
      bindTip(row.querySelector('.ri'), () => itemTip(it, false));
      $('button', row).onclick = () => { if (forgeTab === 'upgrade') upgrade(it); else if (forgeTab === 'reforge') reforge(it); else salvage(it); };
      body.appendChild(row);
    }
  }
  root.appendChild(body);
  root.appendChild(h(`<div class="shop-foot"><span class="goldbig">${svgIcon('gold')} ${P.gold}</span></div>`));
}
function craft(r) {
  if (!haveMats(r.mats) || P.gold < r.gold) return;
  if (P.stash.length >= STASH_SIZE) { toast('Склад повний'); return; }
  for (const [id, n] of Object.entries(r.mats)) { P.mats[id] -= n; if (!P.mats[id]) delete P.mats[id]; }
  P.gold -= r.gold;
  const rar = rollRarity([40, 40, 20, 0, 0], r.minRarity);
  const it = makeItem(r.base, rar, 1 + Math.min(2, Math.floor(P.heroLevel / 4)), { name: r.name, effect: r.effect, bonus: r.bonus });
  it.recipe = r.id;
  P.stash.push(it);
  sfx('forge'); toast('Викувано: <b style="color:' + DATA.rarity[rar].color + '">' + it.name + '</b> (' + DATA.rarity[rar].name + ')', 'gold');
  saveProfile(); renderForge();
}
const upgradeCost = it => ({ gold: Math.round(60 * Math.pow((it.up || 0) + 1, 1.5)), ore: 2 + (it.up || 0) * 2 });
function upgrade(it) {
  const c = upgradeCost(it);
  if (P.gold < c.gold || (P.mats.iron_ore || 0) < c.ore) return;
  P.gold -= c.gold; P.mats.iron_ore -= c.ore;
  it.up = (it.up || 0) + 1;
  sfx('forge'); toast(it.name + ' → +' + it.up, 'gold');
  G.world.hero.recalc(); saveProfile(); renderForge();
}
function reforge(it) {
  if (!it.affixes.length || !(P.mats.abyss_essence >= 1)) return;
  P.mats.abyss_essence--;
  const i = Math.floor(Math.random() * it.affixes.length);
  const pool = DATA.items.affixes.filter(a => !it.affixes.some(x => x.stat === a.stat) || it.affixes[i].stat === a.stat);
  const a = pool[Math.floor(Math.random() * pool.length)];
  const mul = 1 + 0.15 * (it.ilvl - 1);
  let v = (a.min + Math.random() * (a.max - a.min)) * mul; v = a.max < 1 ? Math.round(v * 100) / 100 : Math.round(v);
  it.affixes[i] = { stat: a.stat, v };
  sfx('forge'); toast('Новий афікс: ' + fmtStat(a.stat, v) + ' ' + DATA.items.stats[a.stat].name.toLowerCase(), 'gold');
  G.world.hero.recalc(); saveProfile(); renderForge();
}
function salvage(it) {
  const i = P.stash.indexOf(it); if (i < 0) return;
  P.stash.splice(i, 1);
  const rec = it.recipe && DATA.items.recipes.find(r => r.id === it.recipe);
  const mats = rec ? rec.mats : (it.slot === 'weapon' ? { iron_ore: 4, wood: 2 } : it.slot === 'boots' || it.slot === 'gloves' ? { leather: 4 } : it.slot === 'amulet' ? { mana_crystal: 1, knight_bone: 1 } : { iron_ore: 5, leather: 1 });
  const got = [];
  for (const [id, n] of Object.entries(mats)) {
    const k = Math.max(1, Math.round(n * (0.3 + Math.random() * 0.2) * (1 + DATA.rarity[it.rarity].index * 0.3)));
    P.mats[id] = (P.mats[id] || 0) + k; got.push(DATA.mat[id].name + ' ×' + k);
  }
  sfx('forge'); toast('Розібрано: ' + got.join(', '));
  saveProfile(); renderForge();
}

// ======================= ГОЛОВНЕ МЕНЮ =======================
export function openMainMenu() {
  closeWindows();
  let el = $('#mainmenu');
  if (el) el.remove();
  el = h(`<div id="mainmenu">
    <div class="mm-side">
      <div class="mm-logo"><small>Гільдія Мосту представляє</small><h1>Міст Безодні</h1><div class="mm-sub">MOBA · RPG · PvE</div></div>
      <div class="mm-btns"></div>
      <div class="mm-prof"></div>
    </div>
    <div class="mm-hero"><img src="${heroImg(P.hero)}"><div class="mm-hname"><b>${DATA.heroes[P.hero].name}</b><span>${DATA.heroes[P.hero].title}</span></div></div>
    <div class="mm-ver">Фаза 1 · 2 герої · 3 режими · v${(window.MB_CONFIG || {}).version || 'dev'}</div>
  </div>`);
  const btns = $('.mm-btns', el);
  const add = (t, sub, fn, cls = '') => { const b = h(`<button class="mm-btn ${cls}"><b>${t}</b><span>${sub}</span></button>`); b.onclick = () => { sfx('click'); fn(); }; btns.appendChild(b); };
  add('Грати', 'режим, герой, складність', () => openPlay(), 'primary');
  add('Містечко', 'таверна, кузня, скриня, інвентар', () => { closeMainMenu(); });
  add('Герої', 'Вартовий і Ксеро', () => openHeroes());
  add('Налаштування', 'звук, графіка, камера', () => openSettings());
  add('Керування', 'клавіші й мишка', () => openHelp());
  $('.mm-prof', el).innerHTML = `<div>${svgIcon('gold')}<b>${P.gold}</b></div><div>Рівень профілю <b>${P.heroLevel}</b></div><div>Перемог <b>${P.stats.wins}</b> · Рекорд оборони <b>${P.stats.bestWave || 0}</b></div>`;
  document.body.appendChild(el);
  E.uiBlocking = true;
  G.mode === 'hub' && (G.menuOpen = true);
  $('#hud').style.display = 'none';
}
export function closeMainMenu() {
  const el = $('#mainmenu'); if (el) el.remove();
  G.menuOpen = false; E.uiBlocking = !!openWin && openWin !== 'inv';
  $('#hud').style.display = '';
}
export function mainMenuOpen() { return !!$('#mainmenu'); }
export function refreshMainMenuHero() {
  const el = $('#mainmenu .mm-hero'); if (!el) return;
  el.querySelector('img').src = heroImg(P.hero);
  el.querySelector('.mm-hname').innerHTML = `<b>${DATA.heroes[P.hero].name}</b><span>${DATA.heroes[P.hero].title}</span>`;
}

// ======================= ВИБІР РЕЖИМУ (Грати) =======================
let playSel = { mode: 'campaign', diff: 1 };
export function openPlay() {
  const c = h('<div class="play"></div>');
  openWindow('play', 'Грати', c, { block: true, cls: 'xwide' });
  renderPlay();
}
function renderPlay() {
  const c = $('.play'); if (!c) return;
  c.innerHTML = '';
  const modes = [
    { id: 'campaign', name: 'Похід на міст', desc: 'Класичний PvE-матч: веди хвилі, руйнуй вежі, зламай Печатку, здолай Стража й знищ Обеліск. Лут — у рюкзак.', tag: '5v∞ · лінія · бос' },
    { id: 'survival', name: 'Оборона мосту', desc: 'Нескінченні хвилі скелетів ідуть на твоє ядро. Союзників немає. Кожна 10-та хвиля — Страж. Скільки протримаєшся?', tag: 'рекорд: ' + (P.stats.bestWave || 0) + ' хв.' },
    { id: 'practice', name: 'Тренування', desc: 'Карта без ризику: вмикай хвилі, вимикай перезарядки, піднімай рівень. Нічого не втрачаєш — і нічого не виносиш.', tag: 'без нагород' },
    { id: 'pvp', name: 'Арена 1v1', desc: 'Бій гравців — у наступних фазах (потрібен серверний бій).', tag: 'скоро', locked: true }
  ];
  const left = h('<div class="play-modes"></div>');
  for (const m of modes) {
    const el = h(`<div class="pm ${m.id === playSel.mode ? 'on' : ''} ${m.locked ? 'locked' : ''}"><div class="pm-h"><b>${m.name}</b><span>${m.tag}</span></div><p>${m.desc}</p></div>`);
    if (!m.locked) el.onclick = () => { playSel.mode = m.id; sfx('click'); renderPlay(); };
    left.appendChild(el);
  }
  c.appendChild(left);
  const right = h('<div class="play-side"></div>');
  // складність
  if (playSel.mode !== 'practice') {
    const dd = h('<div class="play-diff"><h3>Складність</h3><div class="dd-row"></div><div class="dd-info"></div></div>');
    const row = $('.dd-row', dd);
    for (const d of DATA.items.difficulty) {
      const locked = d.id > P.unlocked;
      const b = h(`<button class="dd ${playSel.diff === d.id ? 'on' : ''}" ${locked ? 'disabled' : ''}>${d.name}${locked ? ' 🔒' : ''}</button>`);
      b.onclick = () => { playSel.diff = d.id; sfx('click'); renderPlay(); };
      row.appendChild(b);
    }
    if (playSel.diff > P.unlocked) playSel.diff = P.unlocked;
    const d = DATA.items.difficulty[playSel.diff - 1], w = d.rarityWeights;
    $('.dd-info', dd).innerHTML = `Сила ворогів ×${d.mult} · рівень предметів ${d.ilvl}<div class="rw">${DATA.items.rarities.map((r, i) => w[i] ? `<span style="color:${r.color}">${r.name} ${w[i]}%</span>` : '').join(' ')}</div>` + (P.unlocked < 3 ? `<small>Перемога в Поході відкриває наступну складність.</small>` : '');
    right.appendChild(dd);
  }
  // герой
  const hs = h('<div class="play-heroes"><h3>Герой</h3><div class="ph-row"></div></div>');
  const hr = $('.ph-row', hs);
  for (const id of heroIds()) {
    const d = DATA.heroes[id];
    const el = h(`<div class="ph ${P.hero === id ? 'on' : ''}"><img src="${heroImg(id)}"><b>${d.name}</b><span>${d.role}</span></div>`);
    el.onclick = () => { selectHero(id); saveProfile(); sfx('click'); renderPlay(); G.onHeroChanged && G.onHeroChanged(); };
    hr.appendChild(el);
  }
  right.appendChild(hs);
  const go = h('<button class="btn gold big go">У бій!</button>');
  go.onclick = () => { closeWindows(); closeMainMenu(); G.startRun({ mode: playSel.mode, diff: playSel.mode === 'practice' ? 1 : playSel.diff }); };
  right.appendChild(go);
  c.appendChild(right);
}
export function openGuild() { openPlay(); }
const heroIds = () => Object.keys(DATA.heroes).sort((a, b) => DATA.heroes[a].order - DATA.heroes[b].order);

// ======================= ГЕРОЇ =======================
let heroView = null;
export function openHeroes() {
  heroView = P.hero;
  openWindow('heroes', 'Зала героїв', h('<div class="heroes"></div>'), { block: true, cls: 'xwide' });
  renderHeroes();
}
function renderHeroes() {
  const c = $('.heroes'); if (!c) return;
  c.innerHTML = '';
  const list = h('<div class="hl-list"></div>');
  for (const id of heroIds()) {
    const d = DATA.heroes[id];
    const el = h(`<div class="hl-card ${heroView === id ? 'on' : ''}"><img src="${ICONS['face:' + id] || heroImg(id)}"><div><b>${d.name}</b><span>${d.role}</span></div>${P.hero === id ? '<i>обраний</i>' : ''}</div>`);
    el.onclick = () => { heroView = id; sfx('click'); renderHeroes(); };
    list.appendChild(el);
  }
  c.appendChild(list);
  const d = DATA.heroes[heroView];
  const R = d.ratings;
  const bars = [['Атака', R.attack], ['Захист', R.defense], ['Магія', R.magic], ['Мобільність', R.mobility], ['Складність', R.difficulty]]
    .map(([n, v]) => `<div class="rt"><span>${n}</span><div class="rt-b"><i style="width:${v * 10}%"></i></div></div>`).join('');
  const b = d.base;
  const det = h(`<div class="hd">
    <div class="hd-left"><img src="${heroImg(heroView)}"></div>
    <div class="hd-right">
      <div class="hd-name"><h2>${d.name}</h2><span>${d.title} · ${d.role}</span></div>
      <p class="hd-lore">${d.lore}</p>
      <div class="hd-rt">${bars}</div>
      <div class="hd-base">Здоров'я <b>${b.hp}</b> · Мана <b>${b.mana}</b> · Атака <b>${b.ad}</b> · Броня <b>${b.armor}</b> · Опір <b>${b.mr}</b> · Дальність <b>${b.range} м</b> · Зброя: <b>${d.weaponType === 'staff' ? 'посохи й жезли' : 'мечі й булави'}</b></div>
      <div class="hd-ab"></div>
    </div></div>`);
  const ab = $('.hd-ab', det);
  ab.appendChild(h(`<div class="ab"><div class="ab-ic passive">${svgIcon(d.passive.id)}</div><div><b>${d.passive.name}</b> <small>пасивка</small><p>${d.passive.desc}</p></div></div>`));
  for (const a of d.abilities) ab.appendChild(h(`<div class="ab"><div class="ab-ic">${svgIcon(a.id)}<kbd>${a.key}</kbd></div><div><b>${a.name}</b> <small>${a.ult ? 'ультімейт' : 'мана ' + a.cost + ' · ' + a.cd[0] + ' с'}</small><p>${a.desc}</p></div></div>`));
  const sel = h(`<button class="btn gold big" ${P.hero === heroView ? 'disabled' : ''}>${P.hero === heroView ? 'Обраний' : 'Обрати ' + d.name}</button>`);
  sel.onclick = () => { selectHero(heroView); saveProfile(); sfx('level'); toast('Твій герой: ' + d.name, 'gold'); renderHeroes(); G.onHeroChanged && G.onHeroChanged(); };
  $('.hd-right', det).appendChild(sel);
  c.appendChild(det);
}

// ======================= НАЛАШТУВАННЯ =======================
export function openSettings() {
  const S = E.settings;
  const c = h(`<div class="settings">
    <label>Гучність <input type="range" min="0" max="1" step="0.05" data-k="volume"><b></b></label>
    <label>Швидкість камери від краю <input type="range" min="0.4" max="2" step="0.1" data-k="edgePan"><b></b></label>
    <label class="cb"><input type="checkbox" data-k="quickCast"> Швидке застосування (вміння одразу при натисканні, без прицілу)</label>
    <label class="cb"><input type="checkbox" data-k="dmgNumbers"> Цифри урону</label>
    <label class="cb"><input type="checkbox" data-k="shadows"> Тіні (вимкни на слабкому ПК)</label>
    <label class="cb"><input type="checkbox" data-k="camLock"> Камера закріплена на герої (Y — перемкнути в грі)</label>
    <div class="set-foot"><button class="btn red reset">Скинути весь прогрес</button></div>
  </div>`);
  for (const inp of c.querySelectorAll('input')) {
    const k = inp.dataset.k;
    const show = () => { const b = inp.parentElement.querySelector('b'); if (b) b.textContent = k === 'volume' ? Math.round(S[k] * 100) + '%' : '×' + S[k]; };
    if (inp.type === 'checkbox') inp.checked = !!S[k]; else inp.value = S[k];
    show();
    inp.oninput = () => { S[k] = inp.type === 'checkbox' ? inp.checked : parseFloat(inp.value); if (k === 'camLock') E.cam.locked = S[k]; show(); saveSettings(); if (k === 'volume') sfx('click'); };
  }
  $('.reset', c).onclick = () => { if (confirm('Точно стерти весь прогрес (золото, предмети, рівні)?')) { resetProfile(); closeWindows(); G.toHub(); } };
  openWindow('settings', 'Налаштування', c, { block: true });
}

// ======================= ПІДСУМКИ ЗАБІГУ =======================
export function showResults(rep) {
  const T = {
    win: ['Перемога!', 'Обеліск зруйновано. Весь рюкзак і скриня боса — твої.'],
    exit: ['Повернення через портал', 'Ти виніс весь рюкзак (без скрині боса).'],
    lose: ['Поразка', 'Залишилось 50% матеріалів і золота. Предмети з рюкзака втрачено.'],
    survival: ['Оборону завершено', 'Протримано хвиль: ' + rep.wave + (rep.wave >= (P.stats.bestWave || 0) ? ' — новий рекорд!' : '') + '. Увесь рюкзак — твій.'],
    practice: ['Тренування завершено', 'Нічого не втрачено й не винесено.']
  }[rep.mode === 'practice' ? 'practice' : rep.result];
  const c = h('<div class="results"></div>');
  const win = openWindow('results', T[0], c, { block: true, cls: 'res-' + rep.result });
  win.querySelector('.x').remove();
  c.appendChild(h(`<div class="res-sub">${T[1]}</div>`));
  c.appendChild(h(`<div class="res-stats"><div><b>${fmtT(rep.time)}</b><span>час</span></div><div><b>${rep.level}</b><span>рівень</span></div><div><b>${rep.stats.kills}</b><span>убивств</span></div><div><b>${rep.cs}</b><span>добито</span></div><div><b>${rep.deaths}</b><span>смертей</span></div><div><b>${rep.wave}</b><span>хвиль</span></div><div><b>+${rep.heroXp}</b><span>досвід профілю</span></div></div>`));
  if (rep.mode !== 'practice') {
    const got = h('<div class="res-loot"><h3>Винесено</h3><div class="res-row"></div></div>');
    const row = $('.res-row', got);
    if (rep.gold) row.appendChild(h(`<div class="res-it">${svgIcon('gold')}<b>${rep.gold}</b></div>`));
    for (const id in rep.mats) { const el = h(`<div class="res-it"><img src="${ICONS['mat:' + id]}"><b>×${rep.mats[id]}</b></div>`); bindTip(el, () => matTip(id, rep.mats[id])); row.appendChild(el); }
    for (const it of rep.items) row.appendChild(slotEl(it, null));
    if (!row.children.length) row.appendChild(h('<div class="hint">Нічого.</div>'));
    c.appendChild(got);
    if (rep.lostItems.length || Object.keys(rep.lostMats).length) {
      const lost = h('<div class="res-loot lost"><h3>Втрачено</h3><div class="res-row"></div></div>');
      const lr = $('.res-row', lost);
      for (const id in rep.lostMats) lr.appendChild(h(`<div class="res-it"><img src="${ICONS['mat:' + id]}"><b>×${rep.lostMats[id]}</b></div>`));
      for (const it of rep.lostItems) lr.appendChild(slotEl(it, null));
      c.appendChild(lost);
    }
  }
  const btns = h('<div class="res-btns"></div>');
  const b1 = h('<button class="btn gold big">У містечко</button>'); b1.onclick = () => { closeWindows(); G.toHub(); };
  const b2 = h('<button class="btn big">Ще раз</button>'); b2.onclick = () => { closeWindows(); G.startRun({ mode: rep.mode, diff: rep.diff }); };
  const b3 = h('<button class="btn big">Головне меню</button>'); b3.onclick = () => { closeWindows(); G.toMenu(); };
  btns.append(b1, b2, b3);
  c.appendChild(btns);
}

// ---------- Tab: статистика забігу ----------
export function toggleRunStats(show) {
  let el = $('#runstats');
  if (!show) { el && el.remove(); return; }
  if (el || G.mode !== 'run' || !P.bag) return;
  const w = G.world, hero = w.hero;
  el = h(`<div id="runstats" class="panel"><h3>${MODE_NAMES[w.mode]} — статистика</h3>
    <div class="rs-grid"><span>Час</span><b>${fmtT(w.time)}</b><span>Хвиля</span><b>${w.wave}</b><span>Герой</span><b>${hero.name}, рівень ${hero.level}</b><span>Убивств / смертей</span><b>${w.stats.kills} / ${hero.deaths}</b><span>Добито міньйонів (CS)</span><b>${hero.cs}</b>
    <span>Табори зачищено (мобів)</span><b>${w.stats.campKills}</b><span>Будівель ворога</span><b>${w.stats.towers}</b><span>Золото в рюкзаку</span><b>${P.bag.gold}</b></div></div>`);
  document.body.appendChild(el);
}

// ---------- ESC: меню, H: керування ----------
export function openMenu() {
  const c = h('<div class="menu-list"></div>');
  openWindow('menu', 'Пауза', c, { block: true });
  const add = (t, fn, cls = '') => { const b = h(`<button class="btn ${cls}">${t}</button>`); b.onclick = fn; c.appendChild(b); };
  add('Продовжити', () => closeWindows(), 'gold');
  add('Налаштування', () => openSettings());
  add('Керування', () => openHelp());
  add('Камера: ' + (E.cam.locked ? 'закріплена (Y)' : 'вільна (Y)'), () => { E.cam.locked = !E.cam.locked; closeWindows(); openMenu(); });
  if (G.mode === 'run') {
    if (G.world.mode === 'practice') add('Завершити тренування', () => { closeWindows(); G.world.finish('lose'); }, 'red');
    else if (G.world.mode === 'survival') add('Здатися (зберегти рюкзак)', () => { closeWindows(); G.world.finish('survival'); }, 'red');
    else add('Покинути забіг (поразка)', () => { closeWindows(); G.world.finish('lose'); }, 'red');
  } else add('Головне меню', () => { closeWindows(); openMainMenu(); });
}
export function openHelp() {
  const rows = [['ПКМ по землі', 'Іти (шлях оминає дерева й річку). Тримай ПКМ — герой іде за курсором'], ['ПКМ по ворогу', 'Атакувати (герой сам підійде на дистанцію)'], ['A + ЛКМ', 'Атака-рух: йти й бити першого ворога на шляху'], ['S', 'Стоп'],
    ['Q W E R', 'Вміння (тримай — видно зону, відпусти — удар). R — ультімейт'], ['E', 'Ривок: до ворога під курсором або в бік руху'], ['Ctrl + Q/W/E/R', 'Прокачати вміння'], ['D / F', 'Спалах / Зцілення'],
    ['B', 'Повернутися на базу (6 с)'], ['1 / 2', 'Зілля здоров\'я / мани'], ['Enter', 'Підібрати лут поруч · портал'], ['K', 'Інвентар і спорядження'], ['Tab (тримати)', 'Статистика'],
    ['ЛКМ', 'Обрати ціль (видно її характеристики)'], ['Пробіл (тримати)', 'Камера на героя'], ['Y', 'Закріпити / звільнити камеру'], ['ПКМ по мінікарті', 'Іти в ту точку'], ['Коліщатко', 'Зум'], ['Esc', 'Меню / закрити вікно'],
    ['У містечку: E / ПКМ по NPC', 'Поговорити']];
  const c = h(`<div class="help"><div class="help-grid">${rows.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div></div>`);
  openWindow('help', 'Керування', c, { block: true });
}
