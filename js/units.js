// Юніти: анімації, характеристики, урон (формула GDD C4), ефекти, смуги здоров'я.
/* global THREE */
import { E, toScreen, floatText, burstFx } from './engine.js?v=0.3.0-mxfzpg41';
import { character, load, tint as tintObj } from './assets.js?v=0.3.0-mxfzpg41';

// ---------------- анімації ----------------
const CANDIDATES = {
  idle: ['idle', 'flying'],
  move: ['run', 'running', 'walk', 'flying', 'jump'],
  attack: ['attack'],
  attack2: ['attack2', 'attack'],
  death: ['death'],
  hit: ['hit'],
  spawn: ['spawn']
};

// Для лицаря: удар стоячи = ноги з Idle + корпус з Run_swordAttack
const LOWER = /^(Bone|Body|PoleTarget|UpperLeg|LowerLeg|Foot)/;
const composite = new WeakMap();
function knightClips(clips) {
  if (composite.has(clips)) return composite.get(clips);
  const mix = (legsClip, upperClip, name) => {
    const tracks = [];
    for (const t of upperClip.tracks) if (!LOWER.test(t.name)) tracks.push(t);
    for (const t of legsClip.tracks) if (LOWER.test(t.name)) tracks.push(t);
    return new THREE.AnimationClip(name, upperClip.duration, tracks);
  };
  const out = { ...clips };
  out.attack_stand = mix(clips.idle_swordright || clips.idle, clips.run_swordattack, 'attack_stand');
  composite.set(clips, out);
  return out;
}

// Логічні дії → кліпи для кожного типу скелета
const RIG_MAPS = {
  knight: a => ({ idle: a ? 'idle_swordright' : 'idle', move: a ? 'run_swordright' : 'run', attack: 'attack_stand', attackMove: 'run_swordattack',
    death: 'death', roll: a ? 'roll_sword' : 'roll', slam: 'swordattackjump', cast: 'jump', walk: 'walking', recall: 'idle' }),
  alien: a => ({ idle: a ? 'idlehold' : 'idle', move: a ? 'runhold' : 'run', attack: 'punch', attackMove: 'punch', cast: 'swordslash',
    slam: 'swordslash', roll: 'runningjump', blink: 'jump', death: 'death', walk: 'walk', recall: 'clapping' }),
  kk: () => ({ idle: 'idle_a', move: 'running_a', attack: 'throw', attack2: 'throw', attackMove: 'throw', cast: 'throw', death: 'death_a',
    hit: 'hit_a', spawn: 'spawn_ground', walk: 'walking_a', recall: 'interact' })
};

export class AnimCtl {
  constructor(ch, rig) {
    this.mixer = ch.mixer;
    this.rig = rig;
    this.clips = rig === 'knight' ? knightClips(ch.clips) : ch.clips;
    this.isKnight = rig === 'knight';
    this.armed = true;
    this.actions = {};
    this.cur = null; this.curName = ''; this.lockUntil = 0;
  }
  clipFor(logical) {
    const map = RIG_MAPS[this.rig];
    if (map) {
      const m = map(this.armed)[logical];
      return this.clips[m] || this.clips[logical] || (logical === 'attackMove' ? this.clipFor('attack') : null);
    }
    if (this.clips[logical]) return this.clips[logical];
    for (const c of CANDIDATES[logical] || []) if (this.clips[c]) return this.clips[c];
    return null;
  }
  has(logical) { return !!this.clipFor(logical); }
  // once: програти один раз і повернутися (lock — не перебивати до кінця)
  play(logical, opt = {}) {
    const clip = this.clipFor(logical);
    if (!clip) return 0;
    const key = clip.name + (opt.once ? '#1' : '');
    if (this.curName === key && !opt.restart) { if (opt.speed && this.cur) this.cur.timeScale = opt.speed; return clip.duration; }
    if (E.time < this.lockUntil && !opt.force) return 0;
    let act = this.actions[key];
    if (!act) { act = this.mixer.clipAction(clip); this.actions[key] = act; }
    act.reset();
    act.setLoop(opt.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    act.clampWhenFinished = !!opt.once;
    act.timeScale = opt.speed || 1;
    act.enabled = true; act.setEffectiveWeight(1);
    if (this.cur && this.cur !== act) act.crossFadeFrom(this.cur, opt.fade !== undefined ? opt.fade : 0.15, false);
    act.play();
    this.cur = act; this.curName = key;
    const dur = clip.duration / (opt.speed || 1);
    if (opt.lock) this.lockUntil = E.time + dur * (opt.lockFrac || 1);
    return dur;
  }
  update(dt) { this.mixer.update(dt); }
}

// ---------------- урон ----------------
export function armorMult(R) { return R >= 0 ? 100 / (100 + R) : 2 - 100 / (100 - R); }

const DMG_COLORS = { phys: 'dmg-phys', magic: 'dmg-magic', true: 'dmg-true' };

let UID = 1;
export class Unit {
  constructor(world, o) {
    this.id = UID++;
    this.world = world;
    this.name = o.name || '';
    this.team = o.team;             // 'blue' | 'red' | 'neutral'
    this.kind = o.kind || 'mob';    // hero | mob | tower | structure
    this.def = o.def || {};
    this.pos = new THREE.Vector3(o.x || 0, 0, o.z || 0);
    this.radius = o.radius || 0.5;
    this.facing = o.facing || 0;
    this.base = { hp: 100, mana: 0, ad: 10, armor: 0, mr: 0, as: 0.7, range: 1.5, ms: 3.5, hpRegen: 0, manaRegen: 0, crit: 0, ah: 0, lifesteal: 0, ...o.stats };
    this.stats = { ...this.base };
    this.hp = this.stats.hp; this.mana = this.stats.mana;
    this.shields = [];
    this.fx = {};                   // активні ефекти: bleed, burn, poison, slow, stun, knockup, armorBuff
    this.atkCd = 0; this.atkCount = 0;
    this.target = null;
    this.dead = false; this.deadT = 0;
    this.lastHitBy = null; this.heroDamaged = false;
    this.hitY = o.hitY || 1.0;
    this.fly = o.fly || 0;
    this.barY = o.barY || 2.3;
    this.invuln = false;
    this.root = new THREE.Group();
    this.root.position.copy(this.pos);
    this.anim = null;
    this.bar = null;
    this.vel = new THREE.Vector3();
    this.moving = false;
    this.knockY = 0;
    if (o.bar !== false) this.makeBar(o.barClass || '');
  }

  // Завантажити анімовану модель
  async setModel(path, height, opt = {}) {
    const asset = await load(path);
    const ch = character(asset, height);
    if (opt.tint) tintObj(ch.model, opt.tint, opt.emissive);
    if (this.ch) this.root.remove(this.ch.root);
    this.model = ch.model;
    this.ch = ch;
    this.root.add(ch.root);
    ch.root.position.y = this.fly;
    const rig = opt.rig || (/KnightCharacter/.test(path) ? 'knight' : /Alien/.test(path) ? 'alien' : asset.rig || 'generic');
    this.anim = new AnimCtl(ch, rig);
    // зброя KayKit у слотах рук
    if (opt.weapons) for (const [wp, hand] of opt.weapons) {
      const wa = await load(wp); const wo = wa.scene.clone(true);
      if (opt.tint) tintObj(wo, opt.tint);
      let slot = null; ch.model.traverse(o => { if (o.isBone && o.name === 'handslot' + hand) slot = o; });
      if (slot) slot.add(wo);
    }
    if (opt.spawnAnim && this.anim.has('spawn')) this.anim.play('spawn', { once: true, lock: true, lockFrac: 0.7, fade: 0 });
    else this.anim.play('idle', { fade: 0 });
    return ch;
  }

  // ---------- смуга здоров'я ----------
  makeBar(cls) {
    const el = document.createElement('div');
    el.className = 'hpbar team-' + this.team + ' ' + cls;
    el.innerHTML = '<div class="hp-shield"></div><div class="hp-fill"></div><div class="hp-lag"></div>' + (cls.includes('hero') ? '<div class="hp-lvl"></div>' : '');
    E.overlay.appendChild(el);
    this.bar = { el, fill: el.querySelector('.hp-fill'), lag: el.querySelector('.hp-lag'), sh: el.querySelector('.hp-shield'), lvl: el.querySelector('.hp-lvl'), lagV: 1 };
  }
  updateBar(dt) {
    if (!this.bar) return;
    const b = this.bar;
    const show = !this.dead && (this.hp < this.stats.hp || this.kind !== 'mob' || this.team !== 'neutral' || this.target);
    const s = toScreen(this.pos, this.barY + this.fly);
    if (!show || !s.vis || s.x < -50 || s.x > innerWidth + 50 || s.y < -50 || s.y > innerHeight + 50) { b.el.style.display = 'none'; return; }
    b.el.style.display = '';
    b.el.style.transform = `translate(${s.x}px, ${s.y}px)`;
    const k = Math.max(0, this.hp / this.stats.hp);
    const sh = this.shieldAmt();
    const tot = Math.max(this.stats.hp, this.hp + sh);
    b.fill.style.width = (this.hp / tot * 100) + '%';
    b.sh.style.left = (this.hp / tot * 100) + '%'; b.sh.style.width = (sh / tot * 100) + '%';
    b.lagV = b.lagV > k ? Math.max(k, b.lagV - dt * 0.6) : k;
    b.lag.style.width = (b.lagV * 100) + '%';
    if (b.lvl && this.level) b.lvl.textContent = this.level;
  }

  shieldAmt() { let s = 0; for (const x of this.shields) s += x.amt; return s; }
  addShield(amt, dur) { this.shields.push({ amt, t: dur }); }

  get alive() { return !this.dead; }
  canAct() { return !this.dead && !this.fx.stun && !this.fx.knockup; }
  moveSpeed() {
    let ms = this.stats.ms;
    if (this.fx.slow) ms *= 1 - this.fx.slow.pct;
    if (this.fx.haste) ms *= 1 + this.fx.haste.pct;
    return ms;
  }
  attackSpeed() {
    let as = this.stats.as;
    return Math.min(2.5, as);
  }
  enemyOf(u) {
    if (!u || u === this || u.dead) return false;
    if (this.team === 'neutral' || u.team === 'neutral') return this.team !== u.team;
    return this.team !== u.team;
  }
  distTo(u) { return Math.hypot(u.pos.x - this.pos.x, u.pos.z - this.pos.z); }
  edgeDist(u) { return this.distTo(u) - this.radius - u.radius; }
  faceTo(x, z) { this.facing = Math.atan2(x - this.pos.x, z - this.pos.z); }

  // ---------- ефекти ----------
  applyEffect(e, src) {
    const f = this.fx;
    if (this.dead || this.invuln) return;
    switch (e.id) {
      case 'bleed': {
        const ad = src ? src.stats.ad : 20;
        const cur = f.bleed || { stacks: 0, tick: 0 };
        cur.stacks = Math.min(e.maxStacks || 5, cur.stacks + 1); cur.t = e.dur; cur.per = ad * (e.dmgPctAd || 0.04); cur.src = src;
        f.bleed = cur; break;
      }
      case 'burn': f.burn = { t: e.dur || 3, tick: 0, per: e.dmg || 6, src }; break;
      case 'poison': f.poison = { t: e.dur || 3, tick: 0, per: e.dmg || 5, src }; break;
      case 'slow': if (!f.slow || f.slow.pct <= e.pct) f.slow = { t: e.dur, pct: e.pct }; break;
      case 'stun': if (this.kind === 'tower' || this.kind === 'structure') break;
        f.stun = { t: Math.max(e.dur, f.stun ? f.stun.t : 0) }; floatText(this.pos, 'Оглушено', 'status'); break;
      case 'knockup': if (this.kind === 'tower' || this.kind === 'structure' || this.def.boss) break;
        f.knockup = { t: e.dur, max: e.dur }; break;
      case 'armorBuff': f.armorBuff = { t: e.dur, v: e.v }; break;
      case 'haste': f.haste = { t: e.dur, pct: e.pct }; break;
    }
  }

  tickEffects(dt) {
    const f = this.fx;
    for (const k in f) {
      const e = f[k];
      e.t -= dt;
      if (e.per !== undefined) {
        e.tick -= dt;
        if (e.tick <= 0) {
          e.tick += 0.5;
          const n = k === 'bleed' ? e.per * e.stacks : e.per;
          this.takeDamage(n, k === 'bleed' ? 'phys' : 'magic', e.src, { dot: true });
        }
      }
      if (e.t <= 0) delete f[k];
    }
    // підкидання
    if (f.knockup) { const p = 1 - f.knockup.t / f.knockup.max; this.knockY = Math.sin(p * Math.PI) * 1.4; }
    else this.knockY = Math.max(0, this.knockY - dt * 6);
    for (let i = this.shields.length - 1; i >= 0; i--) { this.shields[i].t -= dt; if (this.shields[i].t <= 0 || this.shields[i].amt <= 0) this.shields.splice(i, 1); }
  }

  // ---------- урон ----------
  // Порядок як у GDD C4: сирий → крит → множники атакувальника → захист → множники цілі → щит → HP → тригери
  dealDamage(tgt, raw, type, opt = {}) {
    if (!tgt || tgt.dead || tgt.invuln) return 0;
    let dmg = raw, crit = false;
    if (opt.isAttack && this.stats.crit > 0 && Math.random() < this.stats.crit) { dmg *= this.stats.critMult || 1.75; crit = true; }
    // множники атакувальника
    let mult = 1;
    if (this.auraBuff) mult += this.auraBuff;
    if (this.mods && this.mods.execute && tgt.hp / tgt.stats.hp < 0.35) mult += this.mods.execute / 100;
    if (opt.siege && (tgt.kind === 'tower' || tgt.kind === 'structure')) mult *= opt.siege;
    dmg *= mult;
    const real = tgt.takeDamage(dmg, type, this, { crit, isAttack: opt.isAttack, silent: opt.silent });
    // тригери після удару
    if (real > 0 && opt.isAttack && this.stats.lifesteal > 0) this.heal(real * this.stats.lifesteal, true);
    return real;
  }

  takeDamage(dmg, type, src, opt = {}) {
    if (this.dead || this.invuln) return 0;
    let R = 0;
    if (type === 'phys') R = this.stats.armor + (this.fx.armorBuff ? this.fx.armorBuff.v : 0);
    else if (type === 'magic') R = this.stats.mr;
    let d = type === 'true' ? dmg : dmg * armorMult(R);
    if (this.dmgTakenMult) d *= this.dmgTakenMult;
    d = Math.max(0, d);
    // щит
    let left = d;
    for (const s of this.shields) { const a = Math.min(s.amt, left); s.amt -= a; left -= a; if (left <= 0) break; }
    this.hp -= left;
    if (src) { this.lastHitBy = src; if (src.kind === 'hero') this.heroDamaged = true; }
    // шипи
    if (this.mods && this.mods.thorns && src && type === 'phys' && !opt.dot && src !== this && !src.dead && opt.isAttack)
      src.takeDamage(d * this.mods.thorns / 100, 'magic', this, { silent: false, dot: true });
    if (!opt.silent && d >= 1) {
      const heroInvolved = (src && src.kind === 'hero') || this.kind === 'hero';
      if (heroInvolved) floatText(this.pos, Math.round(d) + (opt.crit ? '!' : ''), (this.kind === 'hero' ? 'dmg-taken' : DMG_COLORS[type] || '') + (opt.crit ? ' crit' : '') + (opt.dot ? ' dot' : ''), this.barY + this.fly - 0.2);
    }
    this.onDamaged && this.onDamaged(src, d);
    if (this.hp <= 0) { this.hp = 0; this.die(src); }
    return d;
  }

  heal(n, silent) {
    if (this.dead) return;
    if (this.fx.poison) n *= 0.6; // отрута: −40% лікування
    const before = this.hp;
    this.hp = Math.min(this.stats.hp, this.hp + n);
    if (!silent && this.hp - before >= 5) floatText(this.pos, '+' + Math.round(this.hp - before), 'heal', this.barY + this.fly - 0.2);
  }

  die(killer) {
    if (this.dead) return;
    this.dead = true; this.deadT = 0;
    this.fx = {}; this.shields = [];
    if (this.anim && this.anim.has('death')) this.anim.play('death', { once: true, force: true, fade: 0.1 });
    if (this.bar) this.bar.el.style.display = 'none';
    this.world.onDeath && this.world.onDeath(this, killer);
  }

  dispose() {
    if (this.bar) this.bar.el.remove();
    this.bar = null;
    if (this.root.parent) this.root.parent.remove(this.root);
  }

  // базовий апдейт: ефекти, регенерація, модель
  baseUpdate(dt) {
    if (!this.dead) {
      this.tickEffects(dt);
      if (this.stats.hpRegen) this.hp = Math.min(this.stats.hp, this.hp + this.stats.hpRegen * dt);
      if (this.stats.manaRegen) this.mana = Math.min(this.stats.mana, this.mana + this.stats.manaRegen * dt);
      this.atkCd = Math.max(0, this.atkCd - dt);
    } else {
      this.deadT += dt;
    }
    this.root.position.set(this.pos.x, this.knockY, this.pos.z);
    // плавний поворот
    const cur = this.root.rotation.y;
    let d = this.facing - cur; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.root.rotation.y = cur + d * Math.min(1, dt * 14);
    if (this.dead && this.deadT > 1.6) {
      if (!this.anim || !this.anim.has('death')) this.root.rotation.z = Math.min(Math.PI / 2, (this.deadT - 1.6) * 4);
      this.root.position.y -= (this.deadT - 1.6) * 1.2;
    }
    if (this.dead && !this.anim?.has('death') && this.deadT < 1.6) { this.root.rotation.z = Math.min(Math.PI / 2, this.deadT * 5); }
    this.anim && this.anim.update(dt);
    this.updateBar(dt);
  }

  // Автоатака (ближня — миттєва після замаху, дальня — снаряд). Повертає true, якщо атака почалась
  tryAttack(tgt, onHitExtra) {
    if (!this.canAct() || this.atkCd > 0 || !tgt || tgt.dead) return false;
    if (this.edgeDist(tgt) > this.stats.range + 0.15) return false;
    const as = this.attackSpeed();
    this.atkCd = 1 / as;
    this.faceTo(tgt.pos.x, tgt.pos.z);
    this.attacking = 0.3 / Math.max(0.7, as);
    const which = (this.atkCount++ % 2 && this.anim && this.anim.has('attack2') && this.def.boss) ? 'attack2' : 'attack';
    if (this.anim) {
      const clip = this.anim.clipFor(this.kind === 'hero' && this.moving ? 'attackMove' : which);
      const speed = clip ? Math.max(1, clip.duration * as * 1.05) : 1;
      this.anim.play(this.kind === 'hero' && this.moving ? 'attackMove' : which, { once: true, restart: true, speed, lock: true, lockFrac: 0.85, force: true, fade: 0.06 });
    }
    const windup = Math.min(0.35, 0.3 / as);
    const tok = this.atkToken || 0;
    this.world.later(windup, () => {
      if (this.dead || tgt.dead || (this.atkToken || 0) !== tok) return;
      const hit = () => {
        const raw = this.stats.ad;
        this.dealDamage(tgt, raw, 'phys', { isAttack: true, siege: this.def.siegeMult });
        if (this.def.onHit) for (const e of this.def.onHit) tgt.applyEffect(e, this);
        onHitExtra && onHitExtra(tgt);
      };
      if (this.def.projectile) this.world.projectile(this, tgt, this.def.projectile, hit);
      else hit();
    });
    return true;
  }
}
