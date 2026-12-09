// Профіль гравця (постійний прогрес), рюкзак забігу, предмети, лут, збереження.
import { DATA } from './assets.js?v=0.3.0-mxfzpg41';

export const STASH_SIZE = 60;
export const BAG_SIZE = 24;

export const P = {
  id: '', gold: 0, heroLevel: 1, heroXp: 0,
  mats: {},            // склад матеріалів
  stash: [],           // предмети на складі (у хабі)
  hero: 'knight',      // обраний герой
  equipBy: {},         // heroId -> { slot -> item }
  equip: {},           // посилання на equipBy[hero]
  cons: { hp_potion: 2, mana_potion: 1 },
  unlocked: 1,         // найвища відкрита складність
  stats: { runs: 0, wins: 0, kills: 0, bestWave: 0 },
  bag: null            // рюкзак забігу: { items:[], mats:{}, gold } — лише під час забігу
};

const rnd = (a, b) => a + Math.random() * (b - a);
const rndi = (a, b) => Math.floor(rnd(a, b + 1));
let ITEM_UID = Date.now() % 1e9;

// ---------- предмети ----------
export function rollRarity(weights, minRarity) {
  const min = minRarity ? DATA.rarity[minRarity].index : 0;
  const w = weights.map((x, i) => (i < min ? 0 : x));
  if (w.every(x => !x)) w[min] = 1;
  let s = w.reduce((a, b) => a + b, 0), r = Math.random() * s;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return DATA.items.rarities[i].id; }
  return DATA.items.rarities[min].id;
}

export function makeItem(baseId, rarityId, ilvl = 1, extra = {}) {
  const base = DATA.base[baseId];
  const rar = DATA.rarity[rarityId];
  const mul = 1 + 0.15 * (ilvl - 1);
  const stats = {};
  for (const k in base.stats) stats[k] = base.stats[k] * mul;
  const affixes = [];
  const pool = DATA.items.affixes.slice();
  for (let i = 0; i < rar.affixes && pool.length; i++) {
    const a = pool.splice(rndi(0, pool.length - 1), 1)[0];
    let v = rnd(a.min, a.max) * mul;
    v = a.max < 1 ? Math.round(v * 100) / 100 : Math.round(v);
    affixes.push({ stat: a.stat, v });
  }
  let effect = extra.effect || null;
  if (!effect && rar.effect) {
    const keys = Object.keys(DATA.items.effects);
    effect = keys[rndi(0, keys.length - 1)];
  }
  return {
    uid: ++ITEM_UID, base: baseId, slot: base.slot, rarity: rarityId, ilvl, up: 0,
    name: extra.name || (rar.unique ? 'Легендарн' + (base.name.endsWith('а') ? 'а ' : 'ий ') + base.name.toLowerCase() : base.name),
    stats, affixes, bonus: extra.bonus || null, effect, effectMult: rar.unique ? 1.5 : 1
  };
}

export function randomItem(diff, minRarity) {
  const d = DATA.items.difficulty[diff - 1];
  const rarity = rollRarity(d.rarityWeights, minRarity);
  const bases = DATA.items.bases;
  let b = bases[rndi(0, bases.length - 1)];
  // зброя частіше випадає під поточного героя
  const wt = (DATA.heroes[P.hero] || {}).weaponType;
  if (b.wtype && wt && b.wtype !== wt && Math.random() < 0.65) b = bases[rndi(0, bases.length - 1)];
  return makeItem(b.id, rarity, d.ilvl + (Math.random() < 0.3 ? 1 : 0));
}

// Сумарні характеристики предмета (з урахуванням покращення +5%/рівень до бази)
export function itemStats(it) {
  const s = {};
  const upM = 1 + 0.05 * (it.up || 0);
  for (const k in it.stats) s[k] = (s[k] || 0) + it.stats[k] * upM;
  for (const a of it.affixes) s[a.stat] = (s[a.stat] || 0) + a.v;
  if (it.bonus) for (const k in it.bonus) s[k] = (s[k] || 0) + it.bonus[k];
  return s;
}

export function itemValue(it) {
  const base = DATA.base[it.base];
  return Math.round(base.value * (1 + 0.15 * (it.ilvl - 1)) * DATA.rarity[it.rarity].sellMult * (1 + 0.05 * (it.up || 0)) * (1 + 0.15 * it.affixes.length));
}

export function effectText(it) {
  if (!it.effect) return '';
  const e = DATA.items.effects[it.effect];
  return e.name + ': ' + e.desc.replace('{v}', Math.round(e.v * (it.effectMult || 1)));
}

export function fmtStat(k, v) {
  const f = (DATA.items.stats[k] || {}).fmt;
  const sign = v < 0 ? '−' : '+';
  const a = Math.abs(v);
  if (f === 'pct') return sign + Math.round(a * 100) + '%';
  if (f === 'ms') return sign + a.toFixed(2) + ' м/с';
  if (f === 'dec') return sign + a.toFixed(1);
  return sign + Math.round(a);
}

// Бонуси від екіпірування → { stats, mods }
export function gearBonuses() {
  const stats = {}, mods = {};
  for (const slot in P.equip) {
    const it = P.equip[slot]; if (!it) continue;
    const s = itemStats(it);
    for (const k in s) stats[k] = (stats[k] || 0) + s[k];
    if (it.effect) {
      const v = DATA.items.effects[it.effect].v * (it.effectMult || 1);
      mods[it.effect] = (mods[it.effect] || 0) + v;
    }
  }
  if (mods.vampire) stats.lifesteal = (stats.lifesteal || 0) + mods.vampire / 100;
  return { stats, mods };
}

// ---------- рюкзак ----------
export function startBag() { P.bag = { items: [], mats: {}, gold: 0 }; }
export function bagAddMat(id, n) { P.bag.mats[id] = (P.bag.mats[id] || 0) + n; }
export function bagAddItem(it) { if (P.bag.items.length >= BAG_SIZE) return false; it.fromBag = true; P.bag.items.push(it); return true; }

// Закінчити забіг: 'win' | 'exit' | 'lose'. Повертає звіт
export function endBag(result) {
  const bag = P.bag; if (!bag) return null;
  const rep = { result, gold: 0, mats: {}, items: [], lostItems: [], lostMats: {} };
  if (result === 'practice') {
    // тренування: нічого не виноситься, предмети з рюкзака зникають
    for (const slot in P.equip) if (P.equip[slot] && P.equip[slot].fromBag) delete P.equip[slot];
    P.bag = null;
    return rep;
  }
  const keepMat = result === 'lose' ? 0.5 : 1;
  for (const id in bag.mats) {
    const keep = Math.floor(bag.mats[id] * keepMat);
    if (keep > 0) { P.mats[id] = (P.mats[id] || 0) + keep; rep.mats[id] = keep; }
    if (bag.mats[id] - keep > 0) rep.lostMats[id] = bag.mats[id] - keep;
  }
  const keepGold = Math.floor(bag.gold * (result === 'lose' ? 0.5 : 1));
  P.gold += keepGold; rep.gold = keepGold;
  for (const it of bag.items) {
    if (result === 'lose') rep.lostItems.push(it);
    else { delete it.fromBag; P.stash.push(it); rep.items.push(it); }
  }
  // екіпіровані з рюкзака предмети
  for (const slot in P.equip) {
    const it = P.equip[slot];
    if (it && it.fromBag) {
      if (result === 'lose') { rep.lostItems.push(it); delete P.equip[slot]; }
      else { delete it.fromBag; rep.items.push(it); }
    }
  }
  P.stats.runs++;
  if (result === 'win') P.stats.wins++;
  P.bag = null;
  return rep;
}

// ---------- збереження ----------
function uid() { return 'p' + Math.random().toString(36).slice(2, 12); }
// Веб-версія (GitHub Pages тощо) не має сервера — тоді лише localStorage. Шлях відносний, щоб працювало й у підпапці.
const SAVE_API = (window.MB_CONFIG || {}).saveApi !== false;
const API_URL = 'api/save?id=';

export async function loadProfile() {
  let id = localStorage.getItem('mb_id');
  if (!id) { id = uid(); localStorage.setItem('mb_id', id); }
  P.id = id;
  let data = null;
  if (SAVE_API) { try { const r = await fetch(API_URL + id); if (r.ok) data = await r.json(); } catch (e) { /* офлайн */ } }
  if (!data) { try { data = JSON.parse(localStorage.getItem('mb_save') || 'null'); } catch (e) { data = null; } }
  if (data) {
    // старі збереження: одне спорядження → спорядження лицаря
    if (data.equip && !data.equipBy) data.equipBy = { knight: data.equip };
    delete data.equip;
    Object.assign(P, data, { id, bag: null });
    P.stats = { runs: 0, wins: 0, kills: 0, bestWave: 0, ...P.stats };
    for (const e of Object.values(P.equipBy)) for (const it of [...P.stash, ...Object.values(e)]) if (it && it.uid > ITEM_UID) ITEM_UID = it.uid;
    selectHero(DATA.heroes[P.hero] ? P.hero : 'knight');
  } else {
    P.gold = 100;
    selectHero('knight');
    saveProfile();
  }
}

// Обрати героя: своє спорядження у кожного; стартова зброя — при першому виборі
export function selectHero(id) {
  P.hero = id;
  if (!P.equipBy[id]) {
    P.equipBy[id] = {};
    const st = DATA.heroes[id].starter;
    if (st) P.equipBy[id].weapon = makeItem(st, 'common', 1);
  }
  P.equip = P.equipBy[id];
}
export function canEquip(it, heroId = P.hero) {
  const b = DATA.base[it.base], h = DATA.heroes[heroId];
  return !b.wtype || !h.weaponType || b.wtype === h.weaponType;
}

let saveTimer = null;
export function saveProfile() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { bag, equip, ...data } = P;
    const json = JSON.stringify(data);
    localStorage.setItem('mb_save', json);
    if (SAVE_API) fetch(API_URL + P.id, { method: 'POST', body: json }).catch(() => {});
  }, 200);
}

export function resetProfile() {
  localStorage.removeItem('mb_save');
  Object.assign(P, { mats: {}, stash: [], equipBy: {}, gold: 100, heroLevel: 1, heroXp: 0, cons: { hp_potion: 2, mana_potion: 1 }, unlocked: 1, stats: { runs: 0, wins: 0, kills: 0, bestWave: 0 } });
  selectHero(P.hero || 'knight');
  saveProfile();
}
