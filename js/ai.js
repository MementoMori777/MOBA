// AI: міньйони лінії, хижаки таборів, вежі, бос.
/* global THREE */
import { E, circleFx, coneFx, burstFx, floatText } from './engine.js?v=0.3.0-mxfzpg41';
import { sfx } from './ui.js?v=0.3.0-mxfzpg41';

const AGGRO = 7;

function stepTo(u, x, z, dt, w, mult = 1) {
  const dx = x - u.pos.x, dz = z - u.pos.z, L = Math.hypot(dx, dz);
  if (L < 0.05) return false;
  const s = Math.min(L, u.moveSpeed() * mult * dt);
  u.pos.x += dx / L * s; u.pos.z += dz / L * s;
  u.facing = Math.atan2(dx, dz);
  w.collide(u);
  return true;
}

function animMove(u, moving) {
  if (!u.anim) return;
  if (moving) u.anim.play('move', { speed: Math.max(0.6, u.moveSpeed() / (u.def.ms || 3.4)) });
  else u.anim.play('idle');
}

function chaseAndHit(u, t, dt, w) {
  if (u.edgeDist(t) > u.stats.range) { const m = stepTo(u, t.pos.x, t.pos.z, dt, w); animMove(u, m); return; }
  u.faceTo(t.pos.x, t.pos.z);
  if (!u.tryAttack(t)) animMove(u, false);
}

// ---------------- міньйони лінії ----------------
export function laneAI(u, dt, w) {
  if (u.dead) return;
  if (!u.canAct()) { animMove(u, false); return; }
  u.think = (u.think || 0) - dt;
  if (u.think <= 0 || !u.target || u.target.dead) {
    u.think = 0.3;
    u.target = pickLaneTarget(u, w);
  }
  const t = u.target;
  if (t) { chaseAndHit(u, t, dt, w); return; }
  // іти лінією до ворожої бази
  const goalX = u.team === 'blue' ? w.enemyCoreX : w.allyCoreX;
  const m = stepTo(u, goalX, u.laneZ, dt, w);
  animMove(u, m);
}

function pickLaneTarget(u, w) {
  // спровокований (герой ударив союзника поруч)
  if (u.provoked && u.provoked.until > w.time && !u.provoked.by.dead && u.distTo(u.provoked.by) < 10) return u.provoked.by;
  const cur = u.target;
  if (cur && !cur.dead && w.attackable(cur) && u.distTo(cur) < AGGRO + 3 + cur.radius) return cur;
  let best = null, bs = 1e9;
  for (const o of w.units) {
    if (o.team === 'neutral' || !u.enemyOf(o) || !w.attackable(o)) continue;
    const d = u.edgeDist(o);
    const hunt = u.def.huntsHero && o.kind === 'hero';
    if (d > (hunt ? AGGRO + 4 : AGGRO)) continue;
    // пріоритет: міньйон → будівля → герой (GDD C6); різник — одразу героя
    const pri = hunt ? -20 : o.kind === 'mob' ? 0 : (o.kind === 'tower' || o.kind === 'structure') ? 30 : 60;
    const score = pri + d;
    if (score < bs) { bs = score; best = o; }
  }
  return best;
}

// Герой ударив моба → відповідає лише сам потерпілий (як у LoL, хвиля не кидається на героя через добивання).
// Еліта (Лицар Безодні) кличе ще одного найближчого союзника.
export function provoke(w, victim, attacker) {
  if (!attacker || attacker.kind !== 'hero' || victim.team === 'neutral' || victim.kind !== 'mob') return;
  victim.provoked = { by: attacker, until: w.time + 1.5 };
  if (victim.distTo(attacker) < 8) victim.target = attacker;
  if (!victim.def.aura) return;
  let best = null, bd = 6;
  for (const o of w.units) if (o !== victim && o.team === victim.team && o.kind === 'mob' && !o.dead && o.distTo(victim) < bd) { bd = o.distTo(victim); best = o; }
  if (best) { best.provoked = { by: attacker, until: w.time + 1.5 }; best.target = attacker; }
}

// ---------------- хижаки таборів ----------------
export function campAI(u, dt, w) {
  if (u.dead) return;
  if (!u.canAct()) { animMove(u, false); return; }
  const home = u.home;
  const dh = Math.hypot(u.pos.x - home.x, u.pos.z - home.z);
  if (u.state === 'return') {
    u.invuln = true;
    const m = stepTo(u, home.x, home.z, dt, w, 1.6);
    u.heal(u.stats.hp * 0.5 * dt, true);
    animMove(u, m);
    if (!m || dh < 0.5) { u.state = 'idle'; u.invuln = false; u.hp = u.stats.hp; u.fx = {}; }
    return;
  }
  if (u.state === 'chase') {
    const t = u.target;
    if (!t || t.dead || dh > 15 || Math.hypot(t.pos.x - home.x, t.pos.z - home.z) > 18) { u.state = 'return'; u.target = null; return; }
    chaseAndHit(u, t, dt, w);
    return;
  }
  // idle: невеличке блукання й перевірка агро
  const hero = w.hero;
  if (hero && !hero.dead && u.distTo(hero) < (u.def.aggro || 6)) { alertCamp(w, u, hero); return; }
  u.wander = (u.wander || Math.random() * 4) - dt;
  if (u.wander <= 0) { u.wander = 3 + Math.random() * 4; u.wTo = { x: home.x + (Math.random() - 0.5) * 3, z: home.z + (Math.random() - 0.5) * 3 }; }
  if (u.wTo) { const m = stepTo(u, u.wTo.x, u.wTo.z, dt, w, 0.4); if (!m) u.wTo = null; animMove(u, m); }
  else animMove(u, false);
}

export function alertCamp(w, u, attacker) {
  if (!attacker || attacker.dead) return;
  const camp = u.camp;
  const list = camp ? camp.units : [u];
  for (const o of list) if (!o.dead && o.state !== 'return') { o.state = 'chase'; o.target = attacker; }
  if (u.state !== 'return') { u.state = 'chase'; u.target = attacker; }
}

// ---------------- вежі ----------------
export function towerAI(u, dt, w) {
  if (u.dead || !u.def.ad) return;
  u.atkCd = Math.max(0, u.atkCd - dt);
  let t = u.target;
  if (t && (t.dead || !w.attackable(t) || u.distTo(t) > u.stats.range + t.radius)) t = null;
  if (!t || (t.kind === 'hero' && u.atkCd <= 0)) {
    // спершу міньйони, потім герой
    let best = null, bd = 1e9, hero = null;
    for (const o of w.units) {
      if (o.team === 'neutral' || !u.enemyOf(o) || !w.attackable(o)) continue;
      const d = u.distTo(o);
      if (d > u.stats.range + o.radius) continue;
      if (o.kind === 'hero') { hero = o; continue; }
      if (o.kind === 'mob' && d < bd) { bd = d; best = o; }
    }
    const nt = best || hero;
    if (nt !== u.target) u.ramp = 0;
    t = nt;
  }
  u.target = t;
  // лінія прицілу
  if (u.aimLine) {
    u.aimLine.visible = !!t;
    if (t) {
      const p = u.aimLine.geometry.attributes.position;
      p.setXYZ(0, u.pos.x, u.shotY, u.pos.z); p.setXYZ(1, t.pos.x, 1, t.pos.z); p.needsUpdate = true;
      u.aimLine.material.color.set(t.kind === 'hero' ? 0xff3030 : 0xffffff);
    }
  }
  if (!t || u.atkCd > 0) return;
  u.atkCd = 1.15;
  const ramp = t.kind === 'hero' ? Math.min(1.2, (u.ramp || 0)) : 0;
  if (t.kind === 'hero') u.ramp = (u.ramp || 0) + 0.4;
  // як у LoL: вежа зносить міньйонів частками здоров'я (ближній — 2 постріли, облоговий/еліт — довше)
  const vsMob = t.def.aura || t.def.boss ? t.stats.hp * 0.08 : t.def.siegeMult ? t.stats.hp * 0.16 : t.stats.hp * 0.46;
  const dmg = t.kind === 'mob' ? Math.max(u.stats.ad * 0.6, vsMob) : u.stats.ad * (1 + ramp);
  sfx('tower');
  w.projectile(u, t, { color: u.team === 'blue' ? '#6fc3ff' : '#ff6a3a', speed: 22, size: 1.6 }, () => u.dealDamage(t, dmg, t.kind === 'mob' ? 'true' : 'magic'));
}

// ---------------- бос ----------------
export function bossAI(u, dt, w) {
  if (u.dead) return;
  const home = u.home;
  const pct = u.hp / u.stats.hp;
  const phase = pct > 0.66 ? 1 : pct > 0.33 ? 2 : 3;
  if (phase !== u.phase) {
    u.phase = phase;
    if (phase > 1) {
      floatText(u.pos, phase === 2 ? 'Фаза 2: Хвіст!' : 'Фаза 3: Вогняний дощ!', 'boss', 6);
      w.toast(u.name + ' лютує — фаза ' + phase, 'boss'); w.shake(0.5); sfx('roar');
      if (phase === 3) u.stats.as *= 1.3;
    }
  }
  if (!u.canAct()) return;
  u.skillT = (u.skillT === undefined ? 4 : u.skillT) - dt;
  // ціль: найближчий ворог біля лігва
  if (!u.target || u.target.dead || Math.hypot(u.target.pos.x - home.x, u.target.pos.z - home.z) > 20) {
    let best = null, bd = 18;
    for (const o of w.units) {
      if (o.team === 'neutral' || !u.enemyOf(o) || !w.attackable(o)) continue;
      const d = Math.hypot(o.pos.x - home.x, o.pos.z - home.z);
      if (d < bd) { bd = d; best = o; }
    }
    u.target = best;
  }
  const t = u.target;
  if (!t) {
    const m = stepTo(u, home.x, home.z, dt, w);
    if (!m) u.heal(u.stats.hp * 0.02 * dt, true);
    animMove(u, m); return;
  }
  if (u.casting > 0) { u.casting -= dt; return; }
  // вміння з попередженням
  if (u.skillT <= 0) {
    u.skillT = phase === 1 ? 7 : phase === 2 ? 5.5 : 4.5;
    const roll = Math.random();
    if (phase >= 2 && roll < 0.5) {
      // удар хвостом навколо себе
      u.casting = 1.1;
      circleFx(u.pos, 6.5, 0xff2020, 1.0, { grow: true });
      u.anim && u.anim.play('attack2', { once: true, restart: true, speed: 0.9, lock: true, force: true });
      w.later(1.0, () => {
        if (u.dead) return;
        burstFx(u.pos, 0x806040, 30, 6, 0.8, 0.1); w.shake(0.6);
        for (const o of w.units) if (u.enemyOf(o) && o.team !== 'neutral' && u.distTo(o) < 6.5 + o.radius) { u.dealDamage(o, u.stats.ad * 2, 'phys'); o.applyEffect({ id: 'knockup', dur: 0.7 }, u); }
      });
    } else if (phase === 3 && roll < 0.9) {
      // вогняний дощ
      u.casting = 0.6;
      const pts = [{ x: t.pos.x, z: t.pos.z }];
      for (let i = 0; i < 4; i++) pts.push({ x: home.x + (Math.random() - 0.5) * 22, z: home.z + (Math.random() - 0.5) * 18 });
      for (const p of pts) {
        circleFx(p, 3, 0xff4010, 1.2, { grow: true });
        w.later(1.2, () => {
          burstFx(p, 0xff7a20, 18, 5, 0.7, 0.1);
          for (const o of w.units) if (u.enemyOf(o) && o.team !== 'neutral' && Math.hypot(o.pos.x - p.x, o.pos.z - p.z) < 3 + o.radius) { u.dealDamage(o, u.stats.ad * 1.6, 'magic'); o.applyEffect({ id: 'burn', dur: 3, dmg: 15 }, u); }
        });
      }
      u.anim && u.anim.play('attack', { once: true, restart: true, lock: true, force: true });
    } else {
      // вогняне дихання конусом
      u.casting = 1.2;
      const ang = Math.atan2(t.pos.x - u.pos.x, t.pos.z - u.pos.z);
      u.facing = ang;
      coneFx(u.pos, ang, 10, 60, 0xff2020, 1.0, { opacity: 0.4 });
      u.anim && u.anim.play('attack', { once: true, restart: true, speed: 0.8, lock: true, force: true });
      w.later(1.0, () => {
        if (u.dead) return;
        coneFx(u.pos, ang, 10, 60, 0xff8020, 0.5, { opacity: 0.7 });
        for (const o of w.units) {
          if (!u.enemyOf(o) || o.team === 'neutral' || u.distTo(o) > 10 + o.radius) continue;
          let d = Math.atan2(o.pos.x - u.pos.x, o.pos.z - u.pos.z) - ang; d = Math.atan2(Math.sin(d), Math.cos(d));
          if (Math.abs(d) < 0.55) { u.dealDamage(o, u.stats.ad * 1.8, 'magic'); o.applyEffect({ id: 'burn', dur: 3, dmg: 12 }, u); }
        }
      });
    }
    return;
  }
  chaseAndHit(u, t, dt, w);
}
