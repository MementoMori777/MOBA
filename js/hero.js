// Герої: керування мишкою як у LoL (ПКМ — рух/атака, A — атака-рух, S — стоп), вміння Q W E R,
// заклинання D/F, повернення на базу (B), рівні й спорядження на моделі.
/* global THREE */
import { E, coneFx, circleFx, slashFx, burstFx, floatText, glowTex } from './engine.js?v=0.3.0-mxfzpg41';
import { DATA, load, isSkinned } from './assets.js?v=0.3.0-mxfzpg41';
import { Unit } from './units.js?v=0.3.0-mxfzpg41';
import { P, gearBonuses } from './profile.js?v=0.3.0-mxfzpg41';
import { sfx } from './ui.js?v=0.3.0-mxfzpg41';

export const MAX_LEVEL = 18;
export const xpToNext = lvl => 200 + 100 * (lvl - 1);

// Де кріпити речі до кісток. meters — модель у метрах (glTF), інакше — у сирих одиницях FBX, як персонаж
const ATTACH = {
  knight: {
    weapon: { bone: 'PalmR', pos: [0, 40, 0], rot: [0, 0, 0], scale: 1 },
    helmet: { bone: 'Head', pos: [0, 70, 0], rot: [0, 0, 0], scale: 1 },
    armor:  { bone: 'Torso', pos: [0, 60, 0], rot: [0, 0, 0], scale: 1 }
  },
  alien: {
    weapon: { bone: 'PalmR', pos: [0, 0, 0], rot: [0, 0, Math.PI / 2], scale: 0.85, meters: true, grip: 0.32 }
  }
};
export function setAttach(rig, slot, o) { Object.assign(ATTACH[rig][slot], o); }
export { ATTACH };

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
export function attachToBone(model, boneName, obj, cfg) {
  let bone = null;
  model.traverse(o => { if (o.isBone && o.name === boneName) bone = o; });
  if (!bone) return null;
  model.updateMatrixWorld(true);
  bone.getWorldScale(_v1); model.getWorldScale(_v2);
  // FBX-речі мають масштаб персонажа; glTF-речі — справжні метри
  const k = cfg.meters ? 1 / _v1.x : _v2.x / _v1.x;
  let o = obj;
  if (cfg.grip !== undefined) {
    // тримати за нижню третину довжини (посохи різної форми)
    const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3());
    obj.position.y -= box.min.y + size.y * cfg.grip;
    obj.position.x -= (box.min.x + box.max.x) / 2; obj.position.z -= (box.min.z + box.max.z) / 2;
    o = new THREE.Group(); o.add(obj);
  }
  o.scale.setScalar(k * (cfg.scale || 1));
  o.position.fromArray(cfg.pos).multiplyScalar(k);
  o.rotation.set(...cfg.rot);
  bone.add(o);
  return o;
}

export async function createHero(world, x, z, heroId = P.hero) {
  const def = DATA.heroes[heroId];
  const h = new Unit(world, { name: def.name, team: 'blue', kind: 'hero', x, z, radius: def.radius, stats: def.base, def, barY: 2.35, barClass: 'hero' });
  h.heroId = heroId;
  h.level = 1; h.xp = 0; h.points = 1;
  h.ranks = {}; h.cds = { flash: 0, heal: 0 };
  for (const a of def.abilities) { h.ranks[a.id] = 0; h.cds[a.id] = 0; }
  h.deaths = 0; h.kills = 0; h.cs = 0; h.respawnT = 0;
  h.mods = {}; h.gearObjs = {};
  h.channel = null; h.potion = null; h.recall = null;
  h.cmd = null; h.path = null; h.moveDir = new THREE.Vector3(1, 0, 0);
  h.recalc = () => recalc(h);
  h.update = dt => heroUpdate(h, dt);
  h.levelUp = key => levelAbility(h, key);
  h.gainXp = n => gainXp(h, n);
  h.refreshGear = () => refreshGear(h);
  h.onDamaged = (src) => { if (h.recall && src) cancelRecall(h, true); };
  await refreshGear(h);
  h.ranks[def.abilities[0].id] = 1; h.points = 0; // 1 очко на старті — у Q
  recalc(h); h.hp = h.stats.hp; h.mana = h.stats.mana;
  return h;
}

function recalc(h) {
  const def = h.def, g = def.growth, L = h.level - 1;
  const ratioHp = h.stats.hp ? h.hp / h.stats.hp : 1, ratioMp = h.stats.mana ? h.mana / h.stats.mana : 1;
  const s = {
    hp: def.base.hp + g.hp * L, mana: def.base.mana + g.mana * L, ad: def.base.ad + g.ad * L, ap: (def.base.ap || 0) + (g.ap || 0) * L,
    armor: def.base.armor + g.armor * L, mr: def.base.mr + g.mr * L, range: def.base.range, ms: def.base.ms,
    hpRegen: def.base.hpRegen + g.hpRegen * L, manaRegen: def.base.manaRegen + g.manaRegen * L, crit: 0, ah: 0, lifesteal: 0, critMult: 1.75
  };
  const baseAd = s.ad;
  let asPct = g.asPct * L;
  const { stats, mods } = gearBonuses();
  for (const k in stats) { if (k === 'asPct') asPct += stats[k]; else s[k] = (s[k] || 0) + stats[k]; }
  s.as = def.base.as * (1 + asPct);
  if (mods.rage && h.hp / Math.max(1, s.hp) < 0.3) s.as *= 1 + mods.rage / 100;
  s.bonusAd = s.ad - baseAd;
  h.mods = mods;
  h.stats = s;
  h.hp = Math.min(s.hp, ratioHp * s.hp); h.mana = Math.min(s.mana, ratioMp * s.mana);
}

function gainXp(h, n) {
  if (h.level >= MAX_LEVEL) return;
  h.xp += n;
  while (h.level < MAX_LEVEL && h.xp >= xpToNext(h.level)) {
    h.xp -= xpToNext(h.level); h.level++; h.points++;
    const before = h.stats.hp;
    recalc(h); h.hp += h.stats.hp - before;
    floatText(h.pos, 'Рівень ' + h.level + '!', 'lvlup', 2.8);
    burstFx(h.pos, 0xffd76a, 24, 5, 0.9, 0.2);
    circleFx(h.pos, 2.2, 0xffd76a, 0.8, { expand: 0.6 });
    sfx('level');
    h.world.onLevel && h.world.onLevel(h);
  }
}

function maxRank(a) { return a.ult ? 3 : 5; }
function canRank(h, a) {
  const r = h.ranks[a.id];
  if (h.points <= 0 || r >= maxRank(a)) return false;
  if (a.ult) return h.level >= [6, 11, 16][r];
  return r < Math.ceil(h.level / 2);
}
export function canLevel(h, a) { return canRank(h, a); }
function levelAbility(h, key) {
  const a = h.def.abilities.find(x => x.key === key);
  if (!a || !canRank(h, a)) return false;
  h.ranks[a.id]++; h.points--; sfx('click');
  return true;
}

export function abilityCd(h, a) {
  const r = Math.max(1, h.ranks[a.id]);
  return a.cd[Math.min(a.cd.length, r) - 1] * 100 / (100 + (h.stats.ah || 0));
}
const val = (arr, r) => arr[Math.min(arr.length, Math.max(1, r)) - 1];

// ---------- модель і спорядження ----------
async function refreshGear(h) {
  const def = h.def;
  // прибулець: шолом — це окрема модель зі шоломом
  const want = def.helmetModel && P.equip.helmet ? def.helmetModel : def.model;
  if (h.modelPath !== want) {
    await h.setModel(want, def.height);
    h.modelPath = want;
    h.bones = {}; h.model.traverse(o => { if (o.isBone) h.bones[o.name] = o; });
    h.anim.play('idle', { fade: 0 });
  }
  for (const k in h.gearObjs) { const o = h.gearObjs[k]; o.parent && o.parent.remove(o); }
  h.gearObjs = {};
  const cfgs = ATTACH[h.anim.rig] || {};
  for (const slot of ['weapon', 'helmet', 'armor']) {
    const it = P.equip[slot]; if (!it) continue;
    const base = DATA.base[it.base]; const cfg = cfgs[slot];
    if (!base.model || !cfg) continue;
    const a = await load(base.model);
    const o = isSkinned(base.model) ? THREE.SkeletonUtils.clone(a.scene) : a.scene.clone(true);
    o.traverse(c => { if (c.isMesh) { c.castShadow = true; c.frustumCulled = false; } });
    if (it.rarity === 'epic' || it.rarity === 'legendary') {
      const col = new THREE.Color(DATA.rarity[it.rarity].color);
      o.traverse(c => { if (c.isMesh) { const ms = [].concat(c.material).map(m => { const n = m.clone(); if (n.emissive) n.emissive = col.clone().multiplyScalar(0.35); return n; }); c.material = ms.length === 1 ? ms[0] : ms; } });
    }
    const att = attachToBone(h.model, cfg.bone, o, cfg);
    if (att) h.gearObjs[slot] = att;
  }
  if (h.anim) { h.anim.armed = !!P.equip.weapon; h.anim.curName = ''; }
  recalc(h);
}

// ---------- команди мишкою ----------
// cmd: { type: 'move'|'attack'|'amove'|'interact', x, z, target, fn }
export function heroCommand(h, cmd) {
  if (h.dead) return;
  if (h.recall) cancelRecall(h, false);
  // скасувати замах автоатаки, якщо ще не влучила (анімаційний «кенсел»)
  if (cmd.type !== 'attack' || cmd.target !== h.target) {
    if (h.attacking > 0) { h.atkToken = (h.atkToken || 0) + 1; h.attacking = 0; h.atkCd = 0; }
  }
  if (cmd.type === 'stop') { h.cmd = null; h.path = null; h.target = null; return; }
  h.cmd = cmd; h.path = null; h.repathT = 0; h.stuckT = 0;
  if (cmd.type === 'attack') h.target = cmd.target;
}

function stepPath(h, gx, gz, dt, repathEvery) {
  const w = h.world;
  h.repathT = (h.repathT || 0) - dt;
  const far = !h.pathGoal || Math.hypot(h.pathGoal.x - gx, h.pathGoal.z - gz) > 0.8;
  if (!h.path || (far && h.repathT <= 0) || (repathEvery && h.repathT <= 0)) {
    h.path = w.nav ? w.nav.find(h.pos.x, h.pos.z, gx, gz) : [{ x: gx, z: gz }];
    h.pathGoal = { x: gx, z: gz }; h.repathT = repathEvery || 0.35;
    if (!h.path) return 'fail';
  }
  if (!h.path.length) return 'arrived';
  const p = h.path[0];
  const dx = p.x - h.pos.x, dz = p.z - h.pos.z, L = Math.hypot(dx, dz);
  if (L < 0.12) { h.path.shift(); return h.path.length ? 'moving' : 'arrived'; }
  const sp = h.moveSpeed(), s = Math.min(L, sp * dt);
  const ox = h.pos.x, oz = h.pos.z;
  h.pos.x += dx / L * s; h.pos.z += dz / L * s;
  h.facing = Math.atan2(dx, dz);
  h.moveDir.set(dx / L, 0, dz / L);
  h.moving = true;
  w.collide(h);
  // застрягли (штовхають юніти/кут) — перебудувати шлях
  const moved = Math.hypot(h.pos.x - ox, h.pos.z - oz);
  if (moved < s * 0.3) { h.stuckT = (h.stuckT || 0) + dt; if (h.stuckT > 0.35) { h.path = null; h.stuckT = 0; } }
  else h.stuckT = 0;
  return 'moving';
}

// найближчий ворог у радіусі (для атаки-руху та автоатаки)
function nearestEnemy(h, radius, idleNeutralsToo) {
  const w = h.world; let best = null, bd = radius;
  for (const u of w.units) {
    if (!h.enemyOf(u) || !w.attackable(u)) continue;
    if (!idleNeutralsToo && u.team === 'neutral' && u.state !== 'chase') continue;
    const d = h.edgeDist(u);
    if (d < bd) { bd = d; best = u; }
  }
  return best;
}

// ---------- головний апдейт героя ----------
function heroUpdate(h, dt) {
  const w = h.world;
  for (const k in h.cds) h.cds[k] = Math.max(0, h.cds[k] - dt);
  if (h.mods.rage) recalc(h);
  if (h.dead) { h.respawnT -= dt; return; }

  if (h.potion) {
    h.potion.t -= dt;
    if (h.potion.hp) h.heal(h.potion.hp * dt, true);
    if (h.potion.mp) h.mana = Math.min(h.stats.mana, h.mana + h.potion.mp * dt);
    if (h.potion.t <= 0) h.potion = null;
  }

  // ривок у процесі
  if (h.channel) {
    const c = h.channel;
    c.t -= dt;
    const step = Math.min(c.left, c.speed * dt);
    h.pos.x += c.dir.x * step; h.pos.z += c.dir.z * step; c.left -= step;
    w.collide(h);
    if (c.onStep) c.onStep();
    if (c.left <= 0.01 || c.t <= 0) { h.channel = null; c.onEnd && c.onEnd(); }
    h.moving = true;
    return;
  }
  // повернення на базу
  if (h.recall) {
    h.recall.t -= dt; h.moving = false;
    h.recall.fx -= dt; if (h.recall.fx <= 0) { h.recall.fx = 0.15; burstFx(h.pos, 0x7fd0ff, 3, 1.5, 0.6, 0.1); }
    if (h.recall.t <= 0) finishRecall(h);
    return;
  }
  if (!h.canAct()) { h.moving = false; return; }

  h.moving = false;
  if (h.attacking > 0) h.attacking -= dt;
  const c = h.cmd;
  let tgt = null, goal = null;
  if (c && c.type === 'attack') {
    if (!c.target || c.target.dead || !w.attackable(c.target)) { h.cmd = null; h.target = null; }
    else tgt = c.target;
  } else if (c && c.type === 'amove') {
    tgt = nearestEnemy(h, h.stats.range + 4, true);
    if (tgt) { h.cmd = { type: 'attack', target: tgt }; h.target = tgt; }
    else goal = c;
  } else if (c && (c.type === 'move' || c.type === 'interact')) goal = c;
  else if (!c) {
    // стоїмо — автоатака ворогів у радіусі атаки (сплячі табори не чіпаємо)
    const t = h.target && !h.target.dead && w.attackable(h.target) && h.edgeDist(h.target) <= h.stats.range + 0.3 ? h.target : nearestEnemy(h, h.stats.range + 0.3, false);
    if (t) tgt = t;
  }

  if (tgt) {
    h.target = tgt;
    if (h.edgeDist(tgt) <= h.stats.range) {
      h.path = null;
      if (h.tryAttack(tgt, t2 => onHeroHit(h, t2))) {}
      else if (!(h.attacking > 0)) h.faceTo(tgt.pos.x, tgt.pos.z);
    } else if (h.attacking <= 0) {
      const r = stepPath(h, tgt.pos.x, tgt.pos.z, dt, 0.3);
      if (r === 'fail') { h.cmd = null; }
    }
  } else if (goal && !(h.attacking > 0)) {
    const r = stepPath(h, goal.x, goal.z, dt, 0);
    if (r === 'arrived' || r === 'fail') {
      if (goal.type === 'interact' && goal.fn && r === 'arrived') goal.fn();
      h.cmd = null; h.path = null;
    }
    if (goal.type === 'interact' && goal.fn && Math.hypot(h.pos.x - goal.x, h.pos.z - goal.z) < (goal.reach || 2.5)) { h.cmd = null; h.path = null; goal.fn(); }
  }

  if (h.anim) {
    if (h.moving) h.anim.play('move', { speed: h.moveSpeed() / 4.6 });
    else h.anim.play('idle');
  }
}

// Ефекти на автоатаку: пасивки, предмети
function onHeroHit(h, tgt) {
  h.passiveCount = (h.passiveCount || 0) + 1;
  const ps = h.def.passive, w = h.world;
  if (h.heroId === 'knight') {
    slashFx(h.pos, h.facing, 2.2, 0xfff2c0);
    if (h.passiveCount % ps.every === 0) { h.addShield(h.stats.hp * ps.shieldPct, ps.dur); burstFx(h.pos, 0x9fd4ff, 10, 3, 0.5, 0.6); }
  } else if (h.heroId === 'alien' && h.passiveCount % ps.every === 0) {
    const dmg = ps.base + ps.perLvl * h.level + ps.apRatio * h.stats.ap;
    burstFx(tgt.pos, 0x7dffea, 16, 4, 0.5, 0.6);
    circleFx(tgt.pos, ps.radius, 0x7dffea, 0.4, { expand: 0.4, fill: 0.3 });
    for (const u of w.units) if (h.enemyOf(u) && w.attackable(u) && u.distTo(tgt) <= ps.radius + u.radius) h.dealDamage(u, dmg, 'magic');
    h.mana = Math.min(h.stats.mana, h.mana + h.stats.mana * ps.manaPct);
  }
  sfx('hit');
  const m = h.mods;
  if (m.burnOnHit) tgt.applyEffect({ id: 'burn', dur: 3, dmg: m.burnOnHit }, h);
  if (m.frostOnHit) tgt.applyEffect({ id: 'slow', dur: 1.5, pct: m.frostOnHit / 100 }, h);
  if (m.chain && h.passiveCount % 4 === 0) {
    const others = w.units.filter(u => u !== tgt && h.enemyOf(u) && u.distTo(tgt) < 6 && w.attackable(u)).slice(0, 3);
    for (const o of others) { w.lightning(tgt, o); h.dealDamage(o, m.chain, 'magic'); }
  }
}

// ---------- повернення на базу (B) ----------
export function startRecall(h) {
  if (h.dead || h.recall || h.channel || !h.world.spawnPoint) return;
  h.cmd = null; h.path = null; h.target = null;
  h.recall = { t: 6, max: 6, fx: 0, ring: circleFx(h.pos, 1.6, 0x7fd0ff, 6, { grow: true }) };
  h.anim.play('recall', { force: true });
  sfx('cast');
}
function cancelRecall(h, msg) {
  if (!h.recall) return;
  if (h.recall.ring) h.recall.ring.t = 99;
  h.recall = null;
  if (msg) floatText(h.pos, 'Перервано', 'status', 2.6);
}
function finishRecall(h) {
  const sp = h.world.spawnPoint;
  if (h.recall.ring) h.recall.ring.t = 99;
  h.recall = null;
  burstFx(h.pos, 0x7fd0ff, 24, 5, 0.8, 0.3);
  h.pos.set(sp.x, 0, sp.z);
  E.cam.target.set(sp.x, 0, sp.z);
  burstFx(h.pos, 0x7fd0ff, 24, 5, 0.8, 0.3);
  sfx('potion');
}

// ---------- вміння ----------
const groundPt = (h, range) => {
  const g = E.mouse.ground, dx = g.x - h.pos.x, dz = g.z - h.pos.z, L = Math.hypot(dx, dz);
  if (L <= range) return { x: g.x, z: g.z };
  return { x: h.pos.x + dx / L * range, z: h.pos.z + dz / L * range };
};
// найдальша прохідна точка на відрізку (для телепортів)
function landing(h, x, z) {
  const nav = h.world.nav; if (!nav) return { x, z };
  const dx = x - h.pos.x, dz = z - h.pos.z;
  for (let k = 1; k >= 0; k -= 0.05) { const px = h.pos.x + dx * k, pz = h.pos.z + dz * k; if (!nav.blockedAt(px, pz)) return { x: px, z: pz }; }
  return { x: h.pos.x, z: h.pos.z };
}

export function castAbility(h, key) {
  const w = h.world;
  if (h.dead || !h.canAct() || h.channel || E.uiBlocking) return false;
  if (key === 'D' || key === 'F') return castSummoner(h, key);
  const a = h.def.abilities.find(x => x.key === key);
  if (!a) return false;
  const r = h.ranks[a.id];
  if (r <= 0) { w.toast('Вміння ще не вивчене — Ctrl+' + key); sfx('error'); return false; }
  if (h.cds[a.id] > 0) { sfx('error'); return false; }
  if (h.mana < a.cost) { w.toast('Недостатньо мани'); sfx('error'); return false; }
  if (h.recall) cancelRecall(h, false);
  h.mana -= a.cost;
  h.cds[a.id] = abilityCd(h, a);
  const g = E.mouse.ground;
  const ang = Math.atan2(g.x - h.pos.x, g.z - h.pos.z);
  const dmgOf = () => val(a.dmg, r) + (a.adRatio || 0) * h.stats.ad + (a.bonusAdRatio || 0) * h.stats.bonusAd + (a.apRatio || 0) * (h.stats.ap || 0);
  const hitAll = (x, z, rad, fn) => { for (const u of w.units) if (h.enemyOf(u) && w.attackable(u) && Math.hypot(u.pos.x - x, u.pos.z - z) <= rad + u.radius) fn(u); };
  const fxs = u => { for (const e of a.effects || []) u.applyEffect(e, h); };
  sfx('cast');
  h.atkToken = (h.atkToken || 0) + 1; h.attacking = 0;

  switch (a.id) {
    // ===== Вартовий =====
    case 'cleave': {
      h.facing = ang;
      h.anim.play('attack', { once: true, restart: true, speed: 1.6, lock: true, lockFrac: 0.8, force: true });
      coneFx(h.pos, ang, a.range, a.angle, 0xffc04d, 0.35);
      slashFx(h.pos, ang, a.range, 0xffe08a);
      w.later(0.12, () => {
        const half = THREE.MathUtils.degToRad(a.angle) / 2;
        for (const u of w.units) {
          if (!h.enemyOf(u) || !w.attackable(u) || h.edgeDist(u) > a.range) continue;
          let d = Math.atan2(u.pos.x - h.pos.x, u.pos.z - h.pos.z) - ang; d = Math.atan2(Math.sin(d), Math.cos(d));
          if (Math.abs(d) > half + 0.15) continue;
          h.dealDamage(u, dmgOf(), 'phys'); fxs(u);
          burstFx(u.pos, 0xc0102a, 6, 3, 0.5);
        }
        w.shake(0.15);
      });
      break;
    }
    case 'warcry': {
      h.anim.play('cast', { once: true, restart: true, speed: 1.4, lock: true, lockFrac: 0.6, force: true });
      h.applyEffect({ id: 'armorBuff', dur: a.dur, v: val(a.armor, r) });
      circleFx(h.pos, a.radius, 0x6fb8ff, 0.6, { expand: 0.3, fill: 0.15 });
      burstFx(h.pos, 0x9fd4ff, 18, 4, 0.6, 0.4);
      floatText(h.pos, '+' + val(a.armor, r) + ' броні', 'status', 2.8);
      hitAll(h.pos.x, h.pos.z, a.radius, fxs);
      break;
    }
    case 'charge': {
      // ривок до ворога під курсором, інакше — у бік руху (або курсора, якщо стоїмо)
      const tgt = w.hovered && h.enemyOf(w.hovered) && w.attackable(w.hovered) && h.edgeDist(w.hovered) <= a.range + 0.5 ? w.hovered : null;
      let dir, dist;
      if (tgt) {
        dir = new THREE.Vector3(tgt.pos.x - h.pos.x, 0, tgt.pos.z - h.pos.z).normalize();
        dist = Math.max(0, h.distTo(tgt) - h.radius - tgt.radius - 0.2);
      } else {
        dir = h.moving || h.cmd ? h.moveDir.clone() : new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
        dist = a.range;
      }
      h.facing = Math.atan2(dir.x, dir.z);
      h.anim.play('roll', { once: true, restart: true, speed: 1.8, force: true });
      sfx('dash');
      let hit = false;
      const strike = u => {
        hit = true;
        h.dealDamage(u, dmgOf(), 'phys'); fxs(u);
        burstFx(u.pos, 0xffffff, 12, 4, 0.5); w.shake(0.25);
        h.cmd = { type: 'attack', target: u }; h.target = u;
      };
      h.channel = { dir, left: dist, speed: 22, t: 0.6,
        onStep: () => {
          if (hit) return;
          for (const u of w.units) {
            if (!h.enemyOf(u) || !w.attackable(u) || h.edgeDist(u) > 0.35) continue;
            strike(u); h.channel.left = 0; break;
          }
        },
        onEnd: () => { if (!hit && tgt && !tgt.dead && h.edgeDist(tgt) < 1) strike(tgt); if (!hit) { h.cmd = null; h.path = null; } } };
      break;
    }
    case 'groundslam': {
      h.anim.play('slam', { once: true, restart: true, speed: 1.3, lock: true, lockFrac: 0.9, force: true });
      circleFx(h.pos, a.radius, 0xff7a2e, 0.55, { grow: true });
      const p = { x: h.pos.x, z: h.pos.z };
      w.later(0.5, () => {
        circleFx(p, a.radius, 0xffa040, 0.6, { expand: 0.2, fill: 0.35 });
        burstFx(p, 0xb08a5a, 40, 7, 1.0, 0.1);
        w.shake(0.6);
        hitAll(p.x, p.z, a.radius, u => { h.dealDamage(u, dmgOf(), 'phys'); fxs(u); });
      });
      break;
    }
    // ===== Ксеро =====
    case 'plasma': {
      h.facing = ang;
      h.anim.play('attack', { once: true, restart: true, speed: 1.5, lock: true, lockFrac: 0.5, force: true });
      const dir = new THREE.Vector3(Math.sin(ang), 0, Math.cos(ang));
      w.later(0.12, () => w.skillshot({ src: h, x: h.pos.x + dir.x * 0.6, z: h.pos.z + dir.z * 0.6, dir, speed: a.speed, range: a.range, width: a.width, color: '#7dffea', size: 1.3,
        onHit: (u, m) => {
          const d = dmgOf();
          h.dealDamage(u, d, 'magic');
          burstFx(u.pos, 0x7dffea, 18, 5, 0.6, 0.6);
          circleFx({ x: m.x, z: m.z }, a.splash, 0x7dffea, 0.4, { expand: 0.3, fill: 0.3 });
          hitAll(m.x, m.z, a.splash, o => { if (o !== u) h.dealDamage(o, d * 0.5, 'magic'); });
          sfx('hit');
        } }));
      break;
    }
    case 'gravity': {
      const p = groundPt(h, a.range);
      h.faceTo(p.x, p.z);
      h.anim.play('cast', { once: true, restart: true, speed: 1.6, lock: true, lockFrac: 0.5, force: true });
      circleFx(p, a.radius, 0xb46cff, a.delay, { grow: true });
      vortexFx(p, a.radius, a.delay + 0.5);
      w.later(a.delay, () => {
        circleFx(p, a.radius, 0xd09cff, 0.5, { expand: -0.3, fill: 0.4 });
        burstFx(p, 0xb46cff, 26, 4, 0.7, 0.2);
        hitAll(p.x, p.z, a.radius, u => { h.dealDamage(u, dmgOf(), 'magic'); fxs(u); });
        w.shake(0.2);
      });
      break;
    }
    case 'phase': {
      // до ворога під курсором (на дистанцію атаки), інакше — у бік руху / курсора
      let tgt = w.hovered && h.enemyOf(w.hovered) && w.attackable(w.hovered) ? w.hovered : null;
      let to = null;
      if (tgt) {
        const d = h.distTo(tgt), want = Math.max(0, d - (h.stats.range - 0.6) - tgt.radius);
        if (want > 0.5) {
          const k = Math.min(want, a.range) / Math.max(0.01, d);
          to = { x: h.pos.x + (tgt.pos.x - h.pos.x) * k, z: h.pos.z + (tgt.pos.z - h.pos.z) * k };
        }
      }
      if (!to) {
        // у бік курсора (не далі за курсор), а якщо курсор під ногами — у бік руху
        const L = Math.hypot(g.x - h.pos.x, g.z - h.pos.z);
        if (L > 1) to = groundPt(h, a.range);
        else { const dir = h.moveDir; to = { x: h.pos.x + dir.x * a.range, z: h.pos.z + dir.z * a.range }; }
      }
      to = landing(h, to.x, to.z);
      burstFx(h.pos, 0x7dffea, 20, 4, 0.6, 0.4);
      h.pos.set(to.x, 0, to.z); h.root.position.set(to.x, 0, to.z);
      w.collide(h);
      h.anim.play('blink', { once: true, restart: true, speed: 2, force: true });
      circleFx(h.pos, a.radius, 0x7dffea, 0.45, { expand: 0.4, fill: 0.3 });
      burstFx(h.pos, 0x7dffea, 24, 5, 0.6, 0.3);
      hitAll(h.pos.x, h.pos.z, a.radius, u => h.dealDamage(u, dmgOf(), 'magic'));
      sfx('dash');
      if (tgt && !tgt.dead) { h.cmd = { type: 'attack', target: tgt }; h.target = tgt; } else { h.cmd = null; h.path = null; }
      break;
    }
    case 'starfall': {
      const p = groundPt(h, a.range);
      h.faceTo(p.x, p.z);
      h.anim.play('cast', { once: true, restart: true, speed: 1.1, lock: true, lockFrac: 0.7, force: true });
      circleFx(p, a.radius, 0xff5a2a, a.delay, { grow: true });
      meteorFx(p, a.delay);
      w.later(a.delay, () => {
        circleFx(p, a.radius, 0xffb040, 0.7, { expand: 0.25, fill: 0.45 });
        burstFx(p, 0xff8a30, 60, 9, 1.1, 0.2); burstFx(p, 0x7dffea, 30, 6, 0.9, 0.4);
        w.shake(0.8); sfx('crumble');
        hitAll(p.x, p.z, a.radius, u => { h.dealDamage(u, dmgOf(), 'magic'); fxs(u); });
      });
      break;
    }
  }
  return true;
}

// ---------- заклинання призивача: D — Спалах, F — Зцілення ----------
export function castSummoner(h, key) {
  const s = DATA.summoners.find(x => x.key === key); if (!s) return false;
  if (h.cds[s.id] > 0) { sfx('error'); return false; }
  if (h.recall) cancelRecall(h, false);
  h.cds[s.id] = s.cd;
  if (s.id === 'flash') {
    const p = groundPt(h, s.range), to = landing(h, p.x, p.z);
    burstFx(h.pos, 0xfff2a0, 18, 4, 0.5, 0.6);
    h.pos.set(to.x, 0, to.z); h.root.position.set(to.x, 0, to.z);
    h.channel = null;
    if (h.cmd && h.cmd.type !== 'attack') { h.path = null; }
    burstFx(h.pos, 0xfff2a0, 18, 4, 0.5, 0.6);
    sfx('dash');
  } else if (s.id === 'heal') {
    h.heal(s.base + s.perLvl * h.level);
    h.applyEffect({ id: 'haste', dur: 1, pct: 0.3 });
    circleFx(h.pos, 1.6, 0x6dff8a, 0.6, { expand: 0.5, fill: 0.3 });
    burstFx(h.pos, 0x6dff8a, 18, 3, 0.8, 0.3);
    sfx('potion');
  }
  return true;
}

// ---------- ефекти вмінь прибульця ----------
function vortexFx(p, radius, dur) {
  const g = new THREE.Group(); g.position.set(p.x, 0.15, p.z);
  const mat = new THREE.MeshBasicMaterial({ color: 0xb46cff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (let i = 0; i < 3; i++) { const rg = new THREE.RingGeometry(radius * (0.3 + i * 0.25), radius * (0.36 + i * 0.25), 32, 1, i, 4.2); rg.rotateX(-Math.PI / 2); g.add(new THREE.Mesh(rg, mat)); }
  E.scene.add(g);
  E.fx.push({ t: 0, update(dt) { this.t += dt; g.children.forEach((m, i) => m.rotation.y += dt * (3 + i * 2)); mat.opacity = 0.6 * (1 - this.t / dur); return this.t < dur; },
    dispose() { E.scene.remove(g); g.children.forEach(m => m.geometry.dispose()); mat.dispose(); } });
}
function meteorFx(p, dur) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 0), new THREE.MeshBasicMaterial({ color: 0xffd0a0 }));
  const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xff7a30, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  gl.scale.setScalar(5); m.add(gl);
  E.scene.add(m);
  const from = new THREE.Vector3(p.x - 10, 30, p.z - 6);
  E.fx.push({ t: 0, trail: 0, update(dt) {
    this.t += dt; const k = Math.min(1, this.t / dur);
    m.position.lerpVectors(from, new THREE.Vector3(p.x, 0.5, p.z), k * k);
    m.rotation.x += dt * 6; m.rotation.y += dt * 4;
    this.trail -= dt; if (this.trail <= 0) { this.trail = 0.04; burstFx(m.position, 0xff9a40, 3, 1.5, 0.4, 0); }
    return this.t < dur;
  }, dispose() { E.scene.remove(m); m.geometry.dispose(); m.material.dispose(); gl.material.dispose(); } });
}

export function usePotion(h, id) {
  if (h.dead) return;
  const c = DATA.cons[id];
  if (!P.cons[id]) { h.world.toast('Немає: ' + c.name); sfx('error'); return; }
  if (h.potion && h.potion.id === id) return;
  P.cons[id]--;
  h.potion = { id, t: c.dur, hp: c.heal ? c.heal * h.stats.hp / c.dur : 0, mp: c.mana ? c.mana * h.stats.mana / c.dur : 0 };
  burstFx(h.pos, c.heal ? 0xff6060 : 0x6090ff, 14, 2.5, 0.8, 0.3);
  sfx('potion');
}
