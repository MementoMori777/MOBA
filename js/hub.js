// Хаб — містечко найманців: Таверна, Кузня, Гільдія, Скриня, Портал.
/* global THREE */
import { E, newScene, toScreen, glowTex } from './engine.js?v=0.3.0-mxfzpg41';
import { DATA, load, instanced, instanceSync } from './assets.js?v=0.3.0-mxfzpg41';
import { World } from './world.js?v=0.3.0-mxfzpg41';
import { Unit } from './units.js?v=0.3.0-mxfzpg41';
import { createHero } from './hero.js?v=0.3.0-mxfzpg41';
import { mulberry32, makePortal, greenify } from './run.js?v=0.3.0-mxfzpg41';
import { P } from './profile.js?v=0.3.0-mxfzpg41';

export const HUB_ASSETS = [
  'hex/hex_grass', 'hex/hex_road_A', 'dungeon/floor_tile_large', 'dungeon/floor_dirt_large',
  'hex/building_tavern_blue', 'hex/building_blacksmith_blue', 'hex/building_barracks_blue', 'hex/building_market_blue',
  'hex/building_home_A_blue', 'hex/building_home_B_blue', 'hex/building_well_blue', 'hex/building_windmill_blue', 'hex/building_church_blue',
  'hex/fence_wood_straight', 'hex/barrel', 'hex/crate_A_big', 'hex/crate_B_small', 'hex/sack', 'hex/weaponrack', 'hex/flag_blue', 'hex/target', 'hex/wheelbarrow', 'hex/resource_lumber',
  'hex/mountain_A_grass_trees', 'hex/mountain_B_grass_trees', 'hex/hills_A_trees',
  'forest/Tree_1_A_Color1', 'forest/Tree_2_A_Color1', 'forest/Tree_3_A_Color1', 'forest/Tree_4_A_Color1', 'forest/Bush_2_A_Color1', 'forest/Bush_4_A_Color1', 'forest/Grass_1_A_Color1', 'forest/Rock_1_A_Color1',
  'dungeon/chest_gold', 'dungeon/torch_lit', 'dungeon/banner_patternA_blue', 'dungeon/keg_decorated', 'dungeon/table_long_decorated_A', 'dungeon/sword_shield_gold'
];

export class HubWorld extends World {
  constructor() {
    super(newScene({ sky: 0xa9d2ef, fogNear: 50, fogFar: 110 }));
    this.bounds = { x: 34, z: 26 };
    E.cam.bounds = { x: 26, z: 18 };
    this.npcs = [];
    this.rng = mulberry32(77);
  }

  async build() {
    const A = {}; for (const p of HUB_ASSETS) A[p] = await load(p);
    const s = this.scene, rnd = this.rng;
    // земля
    const HS = 4, dx = 8, dz = 2.31 * HS * 0.75, grass = [];
    for (let row = -7; row <= 7; row++) for (let col = -8; col <= 8; col++) grass.push({ x: col * dx + (row & 1 ? dx / 2 : 0), z: row * dz, s: HS });
    greenify(A['hex/hex_grass']);
    s.add(instanced(A['hex/hex_grass'], grass, { castShadow: false }));
    // площа
    const plaza = [];
    for (let x = -14; x <= 14; x += 4) for (let z = -6; z <= 10; z += 4) plaza.push({ x, y: 0.02, z, ry: Math.floor(rnd() * 4) * Math.PI / 2 });
    s.add(instanced(A['dungeon/floor_tile_large'], plaza, { castShadow: false }));
    const path = [];
    for (let x = 18; x <= 30; x += 4) path.push({ x, y: 0.02, z: 6, ry: 0 });
    for (let z = -18; z <= -10; z += 4) path.push({ x: 0, y: 0.02, z, ry: 0 });
    s.add(instanced(A['dungeon/floor_dirt_large'], path, { castShadow: false }));

    // будівлі: [модель, x, z, ry, масштаб, радіус колізії]
    const B = [
      ['hex/building_tavern_blue', -16, -14, 0.25, 6, 4.2],
      ['hex/building_blacksmith_blue', 16, -14, -0.3, 6, 4.2],
      ['hex/building_barracks_blue', 0, -22, 0, 5.5, 4.5],
      ['hex/building_market_blue', -24, 6, Math.PI / 2, 5, 4],
      ['hex/building_home_A_blue', -28, -6, 0.5, 5, 2.5],
      ['hex/building_home_B_blue', 26, -4, -0.6, 5, 2.5],
      ['hex/building_home_A_blue', 24, 18, 2.5, 5, 2.5],
      ['hex/building_windmill_blue', -26, 18, 0.3, 5, 3.5],
      ['hex/building_church_blue', 8, 22, Math.PI, 5, 3.5],
      ['hex/building_well_blue', 0, 2, 0, 4.5, 1.6]
    ];
    for (const [m, x, z, ry, sc, r] of B) { s.add(instanceSync(A[m], { x, z, ry, scale: sc })); this.addStatic(x, z, r); }
    // дрібниці
    const props = [
      ['hex/barrel', -11, -8, 0, 4], ['hex/barrel', -9.8, -8.6, 1, 4], ['hex/crate_A_big', 11, -8, 0.3, 4], ['hex/weaponrack', 13, -8.5, 0, 6],
      ['hex/sack', -21, 2, 0, 4], ['hex/crate_B_small', -21, 10, 0.5, 4], ['hex/wheelbarrow', 20, 10, 1, 4], ['hex/resource_lumber', 20, -9, 0, 4],
      ['hex/target', 6, -18, 0, 5], ['hex/flag_blue', -4, -17, 0, 6], ['hex/flag_blue', 4, -17, 0, 6],
      ['dungeon/keg_decorated', -13, -6.5, 0.3, 0.7], ['dungeon/table_long_decorated_A', -8, -4, 0, 0.7], ['dungeon/sword_shield_gold', 16, -8.2, 0, 0.6]
    ];
    for (const [m, x, z, ry, sc] of props) { s.add(instanceSync(A[m], { x, z, ry, scale: sc })); this.addStatic(x, z, 0.6); }
    // паркани
    const fences = [];
    for (let x = -32; x <= 32; x += 2.3) for (const z of [-28, 28]) if (Math.abs(x) > 3) fences.push({ x, z, ry: Math.PI / 2, s: 2 });
    s.add(instanced(A['hex/fence_wood_straight'], fences));
    // смолоскипи
    const torches = [[-6, -6], [6, -6], [-6, 10], [6, 10]].map(([x, z]) => ({ x, y: 1.2, z }));
    s.add(instanced(A['dungeon/torch_lit'], torches));
    // дерева довкола
    const trees = { 'forest/Tree_1_A_Color1': [], 'forest/Tree_2_A_Color1': [], 'forest/Tree_3_A_Color1': [], 'forest/Tree_4_A_Color1': [] };
    const tk = Object.keys(trees);
    for (let i = 0; i < 160; i++) {
      const x = (rnd() * 2 - 1) * 60, z = (rnd() * 2 - 1) * 45;
      if (Math.abs(x) < 33 && Math.abs(z) < 29) { if (rnd() < 0.92) continue; if (Math.abs(x) < 20 && Math.abs(z) < 14) continue; if (B.some(b => Math.hypot(b[1] - x, b[2] - z) < b[5] + 3)) continue; this.addStatic(x, z, 0.8); }
      trees[tk[Math.floor(rnd() * 4)]].push({ x, z, ry: rnd() * 6, s: 1.2 + rnd() * 0.5 });
    }
    for (const k of tk) s.add(instanced(A[k], trees[k]));
    const bushes = [], grassL = [];
    for (let i = 0; i < 60; i++) { const x = (rnd() * 2 - 1) * 32, z = (rnd() * 2 - 1) * 27; if (Math.abs(x) < 16 && Math.abs(z) < 12) continue; bushes.push({ x, z, s: 2.5 + rnd() * 2, ry: rnd() * 6 }); }
    for (let i = 0; i < 260; i++) { const x = (rnd() * 2 - 1) * 40, z = (rnd() * 2 - 1) * 32; if (Math.abs(x) < 15 && Math.abs(z) < 11) continue; grassL.push({ x, z, s: 2 + rnd(), ry: rnd() * 6 }); }
    s.add(instanced(A['forest/Bush_2_A_Color1'], bushes, { castShadow: false }));
    s.add(instanced(A['forest/Grass_1_A_Color1'], grassL, { castShadow: false }));
    const mts = [];
    for (let x = -70; x <= 70; x += 12) mts.push({ x, z: -50 - rnd() * 6, s: 8 + rnd() * 4, ry: rnd() * 6 });
    s.add(instanced(A['hex/mountain_A_grass_trees'], mts, { castShadow: false }));

    // скриня-склад
    const chest = instanceSync(A['dungeon/chest_gold'], { x: -6, z: 4, ry: 0.4, scale: 0.9 });
    s.add(chest); this.addStatic(-6, 4, 1);
    // портал
    this.portal = makePortal(s, 30, 6, 0xb46cff);
    this.addStatic(30, 6, 0.4);

    // NPC — пригодники KayKit
    const npcDefs = [
      { id: 'tavern', name: 'Корчмар', place: 'Таверна', x: -12, z: -9, model: 'kk/adv/Rogue.glb', face: 0.4 },
      { id: 'forge', name: 'Коваль', place: 'Кузня', x: 12, z: -9, model: 'kk/adv/Barbarian.glb', weapons: [['kk/adv/axe_1handed', 'r']], face: -0.4 },
      { id: 'guild', name: 'Майстер гільдії', place: 'Гільдія · режими', x: 0, z: -16, model: 'kk/adv/Knight.glb', weapons: [['kk/adv/sword_1handed', 'r'], ['kk/adv/shield_badge_color', 'l']], face: 0 },
      { id: 'heroes', name: 'Провидиця', place: 'Зала героїв', x: -9, z: 9, model: 'kk/adv/Mage.glb', weapons: [['kk/adv/staff', 'r']], face: 2.4 },
      { id: 'stash', name: '', place: 'Скриня', x: -6, z: 4, noModel: true },
      { id: 'portal', name: '', place: 'Портал у похід', x: 30, z: 6, noModel: true }
    ];
    for (const d of npcDefs) {
      const n = { ...d };
      if (!d.noModel) {
        const u = new Unit(this, { name: d.name, team: 'blue', kind: 'npc', x: d.x, z: d.z, radius: 0.5, bar: false });
        await u.setModel(d.model, 1.7, { weapons: d.weapons });
        u.facing = d.face; u.root.rotation.y = d.face; u.npcId = d.id;
        this.add(u); n.unit = u; this.addStatic(d.x, d.z, 0.6);
      }
      const el = document.createElement('div');
      el.className = 'npc-label';
      el.innerHTML = (d.name ? '<b>' + d.name + '</b>' : '') + '<span>' + d.place + '</span><i>E</i>';
      E.overlay.appendChild(el);
      n.el = el;
      this.npcs.push(n);
    }

    this.buildNav();
    this.hero = await createHero(this, 0, 8, P.hero);
    this.hero.facing = Math.PI;
    this.add(this.hero);
    E.cam.target.set(0, 0, 8);
    E.renderer.compile(this.scene, E.camera);
  }

  attackable() { return false; }

  interact(n = this.nearNpc) {
    if (!n) return;
    this.onInteract && this.onInteract(n.id);
  }
  // NPC/місце під курсором (для ПКМ: підійти й заговорити)
  npcAt(mx, my, ground) {
    const u = this.pickUnitScreen(mx, my, o => !!o.npcId);
    if (u) return this.npcs.find(n => n.id === u.npcId);
    return this.npcs.find(n => n.noModel && Math.hypot(n.x - ground.x, n.z - ground.z) < 2.2) || null;
  }
  // замінити героя (вибір у Залі героїв)
  async swapHero() {
    const old = this.hero, p = old.pos.clone();
    this.remove(old);
    this.hero = await createHero(this, p.x, p.z, P.hero);
    this.hero.facing = old.facing;
    this.add(this.hero);
  }

  update(dt) {
    this.time += dt;
    this.updateTimers(dt);
    const h = this.hero;
    h.update(dt);
    for (const u of this.units) if (u !== h && u.anim) u.anim.play('idle');
    this.separate();
    for (const u of this.units) u.baseUpdate(dt);
    this.portal.update(dt);
    // найближчий NPC
    let near = null, nd = 3.6;
    for (const n of this.npcs) {
      const d = Math.hypot(h.pos.x - n.x, h.pos.z - n.z);
      if (d < nd) { nd = d; near = n; }
      const s = toScreen({ x: n.x, y: 0, z: n.z }, n.noModel ? 2.6 : 2.5);
      n.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      n.el.style.display = s.vis ? '' : 'none';
    }
    for (const n of this.npcs) n.el.classList.toggle('near', n === near);
    // NPC дивиться на героя
    if (near && near.unit) near.unit.faceTo(h.pos.x, h.pos.z);
    this.nearNpc = near;
  }

  disposeAll() { super.disposeAll(); for (const n of this.npcs) n.el.remove(); }
}
