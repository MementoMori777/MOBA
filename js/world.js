// Базовий світ: юніти, колізії, таймери, снаряди, лут на землі.
/* global THREE */
import { E, projectileFx, toScreen, burstFx, glowTex, floatText } from './engine.js?v=0.3.0-mxfzpg41';
import { DATA, load, instanceSync, tint } from './assets.js?v=0.3.0-mxfzpg41';
import { toast as uiToast, sfx } from './ui.js?v=0.3.0-mxfzpg41';
import { NavGrid } from './nav.js?v=0.3.0-mxfzpg41';

export class World {
  constructor(scene) {
    this.scene = scene;
    this.units = [];
    this.statics = [];       // { x, z, r } — дерева, будівлі, каміння
    this.timers = [];
    this.loot = [];          // купки луту на землі
    this.bounds = { x: 100, z: 50 };
    this.time = 0;
    this.mouseOverUi = false;
    this.missiles = [];      // скілшоти
    this.nav = null;
    // кільце під юнітом, на якого наведено мишку
    const rg = new THREE.RingGeometry(0.85, 1, 40); rg.rotateX(-Math.PI / 2);
    this.hoverRing = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.85, depthWrite: false }));
    this.hoverRing.visible = false; this.hoverRing.renderOrder = 2;
    this.selRing = this.hoverRing.clone(); this.selRing.material = this.hoverRing.material.clone(); this.selRing.material.opacity = 0.5;
    scene.add(this.hoverRing); scene.add(this.selRing);
  }

  buildNav() { this.nav = new NavGrid(this, 1, 0.45); }

  // Юніт під курсором — у координатах екрана (точніше за промінь у землю для високих/літаючих)
  pickUnitScreen(mx, my, filter) {
    let best = null, bd = 1e9;
    for (const u of this.units) {
      if (u.dead || u.kind === 'npc' && !filter) continue;
      if (filter && !filter(u)) continue;
      const h = (u.barY || 2) * 0.55 + (u.fly || 0);
      const s = toScreen(u.pos, h); if (!s.vis) continue;
      const g = toScreen(u.pos, 0);
      const rad = Math.max(22, Math.abs(g.y - s.y) * 0.9, u.radius * 34);
      const d = Math.hypot(s.x - mx, s.y - my);
      if (d < rad && d < bd) { bd = d; best = u; }
    }
    return best;
  }
  setHover(u, enemy) {
    const r = this.hoverRing;
    r.visible = !!u;
    if (!u) return;
    r.position.set(u.pos.x, 0.07, u.pos.z);
    r.scale.setScalar(u.radius + 0.35);
    r.material.color.set(enemy ? 0xff4040 : u.team === 'neutral' ? 0xffc040 : 0x60d0ff);
  }
  setSelected(u) {
    const r = this.selRing;
    r.visible = !!u && !u.dead;
    if (!r.visible) return;
    r.position.set(u.pos.x, 0.06, u.pos.z); r.scale.setScalar(u.radius + 0.5);
    r.material.color.set(u.team === 'red' ? 0xff4040 : u.team === 'neutral' ? 0xffc040 : 0x60d0ff);
  }

  // ---------------- скілшоти (летять по прямій, б'ють першого ворога) ----------------
  skillshot(o) {
    const g = new THREE.Group();
    const col = new THREE.Color(o.color || '#7dffea');
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.28 * (o.size || 1), 12, 10), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(2.2 * (o.size || 1));
    g.add(core); g.add(glow);
    g.position.set(o.x, 1.1, o.z);
    this.scene.add(g);
    this.missiles.push({ ...o, g, left: o.range, trail: 0, col });
  }
  updateMissiles(dt) {
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      const step = m.speed * dt;
      m.x += m.dir.x * step; m.z += m.dir.z * step; m.left -= step;
      m.g.position.set(m.x, 1.1, m.z);
      m.trail -= dt;
      if (m.trail <= 0) { m.trail = 0.03; burstFx({ x: m.x, y: 1.1, z: m.z }, m.col.getHex(), 2, 0.6, 0.35, 0); }
      let hit = null;
      for (const u of this.units) {
        if (!m.src.enemyOf(u) || !this.attackable(u)) continue;
        if (Math.hypot(u.pos.x - m.x, u.pos.z - m.z) < u.radius + m.width / 2) { hit = u; break; }
      }
      if (hit || m.left <= 0) {
        this.scene.remove(m.g);
        m.g.traverse(o => { if (o.geometry) o.geometry.dispose(); });
        this.missiles.splice(i, 1);
        if (hit) m.onHit(hit, m); else m.onEnd && m.onEnd(m);
      }
    }
  }

  add(u) { this.units.push(u); this.scene.add(u.root); return u; }
  remove(u) { u.dispose(); const i = this.units.indexOf(u); if (i >= 0) this.units.splice(i, 1); }
  later(t, fn) { this.timers.push({ t, fn }); }
  toast(msg, cls) { uiToast(msg, cls); }
  shake(v) { E.cam.shake = Math.max(E.cam.shake, v); }
  addStatic(x, z, r) { this.statics.push({ x, z, r }); }

  // за замовчуванням можна бити все живе й уразливе
  attackable(u) { return !u.dead && !u.invuln && !u.untargetable; }
  blocked() { return false; } // перевизначає карта (ріка тощо)

  // Виштовхнути юніт зі статичних перешкод і за межі карти
  collide(u) {
    const p = u.pos;
    for (const s of this.statics) {
      const dx = p.x - s.x, dz = p.z - s.z, rr = s.r + u.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-6) { const d = Math.sqrt(d2); p.x = s.x + dx / d * rr; p.z = s.z + dz / d * rr; }
    }
    this.blocked(u);
    p.x = THREE.MathUtils.clamp(p.x, -this.bounds.x, this.bounds.x);
    p.z = THREE.MathUtils.clamp(p.z, -this.bounds.z, this.bounds.z);
  }

  // Юніти розходяться, щоб не стояти один в одному
  separate() {
    const us = this.units;
    for (let i = 0; i < us.length; i++) {
      const a = us[i]; if (a.dead || a.kind === 'tower' || a.kind === 'structure') continue;
      for (let j = i + 1; j < us.length; j++) {
        const b = us[j]; if (b.dead) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, rr = a.radius + b.radius;
        if (Math.abs(dx) > rr || Math.abs(dz) > rr) continue;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (rr - d);
        const nx = dx / d, nz = dz / d;
        const fixedB = b.kind === 'tower' || b.kind === 'structure';
        const wa = fixedB ? 1 : (a.kind === 'hero' ? 0.3 : 0.5);
        a.pos.x -= nx * push * wa; a.pos.z -= nz * push * wa;
        if (!fixedB) { b.pos.x += nx * push * (1 - wa); b.pos.z += nz * push * (1 - wa); }
      }
    }
  }

  // Ворог під курсором (для героя): найближчий до точки на землі
  pickEnemy(g, hero) {
    let best = null, bd = 2.2;
    for (const u of this.units) {
      if (!hero.enemyOf(u) || !this.attackable(u)) continue;
      const d = Math.hypot(u.pos.x - g.x, u.pos.z - g.z) - u.radius;
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  }
  hoverUnit(g) {
    let best = null, bd = 1.5;
    for (const u of this.units) { if (u.dead) continue; const d = Math.hypot(u.pos.x - g.x, u.pos.z - g.z) - u.radius; if (d < bd) { bd = d; best = u; } }
    return best;
  }

  projectile(src, tgt, p, onHit) {
    const from = new THREE.Vector3(src.pos.x + Math.sin(src.facing) * src.radius, (src.fly || 0) + (src.kind === 'tower' ? src.shotY || 6 : 1.0), src.pos.z + Math.cos(src.facing) * src.radius);
    projectileFx(from, tgt, new THREE.Color(p.color), p.speed, onHit, p.size || 1);
  }

  lightning(a, b) {
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.pos.x, 1, a.pos.z), new THREE.Vector3(b.pos.x, 1, b.pos.z)]);
    const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x9fe0ff }));
    this.scene.add(l);
    E.fx.push({ t: 0, update(dt) { this.t += dt; return this.t < 0.15; }, dispose: () => { this.scene.remove(l); geo.dispose(); } });
  }

  updateTimers(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i]; t.t -= dt;
      if (t.t <= 0) { this.timers.splice(i, 1); t.fn(); }
    }
  }

  // ---------------- лут на землі ----------------
  // drop: { gold, mats:{id:n}, items:[item] }
  async spawnLoot(x, z, drop) {
    if (!drop.gold && !Object.keys(drop.mats).length && !drop.items.length) return;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const parts = [];
    if (drop.gold) parts.push({ path: 'dungeon/coin_stack_small', s: 0.45 });
    for (const id in drop.mats) { const m = DATA.mat[id]; parts.push({ path: m.model, s: /Textiles|Wood|Stone/.test(m.model) ? 0.45 : 1.3, tint: m.tint }); }
    for (const it of drop.items) { const b = DATA.base[it.base]; parts.push({ path: b.model || 'dungeon/chest', s: b.model ? 0.0032 : 0.3, item: true, lay: !!b.model }); }
    let best = 0;
    for (const it of drop.items) best = Math.max(best, DATA.rarity[it.rarity].index);
    for (const id in drop.mats) best = Math.max(best, DATA.rarity[DATA.mat[id].rarity].index);
    const color = new THREE.Color(DATA.items.rarities[best].color);
    parts.slice(0, 6).forEach(async (p, i) => {
      const a = await load(p.path);
      const o = a.scene.clone(true);
      if (p.tint) tint(o, p.tint, p.tint);
      o.scale.setScalar(p.s);
      const ang = i * 2.1, r = i ? 0.55 : 0;
      o.position.set(Math.cos(ang) * r, p.lay ? 0.15 : 0.05, Math.sin(ang) * r);
      if (p.lay) o.rotation.set(Math.PI / 2, 0, ang);
      else o.rotation.y = ang;
      g.add(o);
    });
    // промінь рідкості
    const beamMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, best >= 2 ? 6 : 2.5, 8, 1, true), beamMat);
    beam.position.y = best >= 2 ? 3 : 1.25;
    g.add(beam);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(2.2); glow.position.y = 0.3; g.add(glow);
    this.scene.add(g);
    const label = document.createElement('div');
    label.className = 'loot-label';
    label.style.color = DATA.items.rarities[best].color;
    label.textContent = lootTitle(drop);
    E.overlay.appendChild(label);
    const pile = { x, z, drop, g, label, beam, t: 0, best };
    this.loot.push(pile);
    if (best >= 2) sfx('rare');
    return pile;
  }

  updateLoot(dt, hero) {
    let near = null, nd = 3.2;
    for (const p of this.loot) {
      p.t += dt;
      p.beam.material.opacity = 0.25 + Math.sin(p.t * 3) * 0.1;
      const s = toScreen(p.g.position, 1.1);
      p.label.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      p.label.style.display = s.vis ? '' : 'none';
      p.label.classList.remove('near');
      if (hero && !hero.dead) { const d = Math.hypot(hero.pos.x - p.x, hero.pos.z - p.z); if (d < nd) { nd = d; near = p; } }
    }
    if (near) near.label.classList.add('near');
    this.nearLoot = near;
    return near;
  }

  removeLoot(p) {
    this.scene.remove(p.g); p.label.remove();
    p.g.traverse(o => { if (o.isMesh && o.geometry.type === 'CylinderGeometry') o.geometry.dispose(); });
    const i = this.loot.indexOf(p); if (i >= 0) this.loot.splice(i, 1);
  }

  disposeAll() {
    for (const u of this.units) u.dispose();
    for (const p of this.loot) p.label.remove();
    this.units = []; this.loot = []; this.timers = []; this.missiles = [];
  }
}

export function lootTitle(drop) {
  const parts = [];
  for (const it of drop.items) parts.push(it.name);
  for (const id in drop.mats) parts.push(DATA.mat[id].name + (drop.mats[id] > 1 ? ' ×' + drop.mats[id] : ''));
  if (drop.gold) parts.push(drop.gold + ' зол.');
  return parts.slice(0, 3).join(' · ') + (parts.length > 3 ? ' …' : '');
}

// Кинути лут за таблицею
export function rollLoot(tableId, diff, randomItemFn) {
  const t = DATA.loot[tableId]; const drop = { gold: 0, mats: {}, items: [] };
  if (!t) return drop;
  const mult = DATA.items.difficulty[diff - 1].mult;
  drop.gold = Math.round((t.gold[0] + Math.random() * (t.gold[1] - t.gold[0])) * (1 + (mult - 1) * 0.5));
  for (const d of t.drops) {
    if (d.id === 'obelisk_heart' && diff < 3) continue; // GDD: лише на складності III+
    if (Math.random() < d.chance) drop.mats[d.id] = (drop.mats[d.id] || 0) + d.n[0] + Math.floor(Math.random() * (d.n[1] - d.n[0] + 1));
  }
  const nItems = t.items || 1;
  for (let i = 0; i < nItems; i++) if (Math.random() < t.item) drop.items.push(randomItemFn(diff, t.minRarity));
  return drop;
}
