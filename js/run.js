// Забіг «Похід на міст» (PvE, Фаза 1): карта, будівлі, хвилі, табори, лут, фінали.
/* global THREE */
import { E, newScene, burstFx, circleFx, floatText, glowTex } from './engine.js?v=0.3.0-mxfzpg41';
import { DATA, load, instanced, instanceSync, tint } from './assets.js?v=0.3.0-mxfzpg41';
import { World, rollLoot } from './world.js?v=0.3.0-mxfzpg41';
import { Unit } from './units.js?v=0.3.0-mxfzpg41';
import { createHero } from './hero.js?v=0.3.0-mxfzpg41';
import { laneAI, campAI, towerAI, bossAI, provoke, alertCamp } from './ai.js?v=0.3.0-mxfzpg41';
import { P, startBag, bagAddMat, bagAddItem, randomItem, endBag, saveProfile } from './profile.js?v=0.3.0-mxfzpg41';
import { sfx, toast, announce } from './ui.js?v=0.3.0-mxfzpg41';

export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export const RUN_ASSETS = [
  'hex/hex_grass', 'hex/hex_water', 'dungeon/floor_tile_large', 'dungeon/floor_tile_large_rocks', 'dungeon/floor_dirt_large',
  'dungeon/barrier_column', 'dungeon/barrier', 'dungeon/pillar', 'dungeon/banner_patternA_blue', 'dungeon/banner_patternA_red', 'dungeon/torch_lit',
  'hex/building_castle_blue', 'hex/building_castle_red', 'hex/building_tower_A_blue', 'hex/building_tower_A_red', 'hex/building_tower_B_blue', 'hex/building_tower_B_red',
  'hex/building_tower_base_blue', 'hex/building_tower_base_red', 'hex/wall_straight', 'hex/flag_blue', 'hex/flag_red', 'hex/tent', 'hex/building_barracks_blue', 'hex/building_barracks_red',
  'hex/mountain_A_grass_trees', 'hex/mountain_B_grass_trees', 'hex/mountain_C_grass', 'hex/hills_A_trees', 'hex/hills_B_trees', 'hex/building_destroyed',
  'forest/Tree_1_A_Color1', 'forest/Tree_2_A_Color1', 'forest/Tree_3_A_Color1', 'forest/Tree_4_A_Color1', 'forest/Tree_1_B_Color1', 'forest/Tree_2_C_Color1', 'forest/Tree_Bare_1_A_Color1',
  'forest/Bush_1_A_Color1', 'forest/Bush_2_A_Color1', 'forest/Bush_3_A_Color1', 'forest/Bush_4_A_Color1',
  'forest/Rock_1_A_Color1', 'forest/Rock_2_A_Color1', 'forest/Rock_3_A_Color1', 'forest/Grass_1_A_Color1', 'forest/Grass_2_A_Color1',
  'dungeon/bottle_A_green', 'dungeon/coin_stack_small', 'dungeon/chest_gold'
];

const TEAM_X = { blue: -1, red: 1 };

// Режими: campaign — похід на Обеліск; survival — оборона ядра від нескінченних хвиль; practice — тренування
export const MODES = {
  campaign: { name: 'Похід на міст', short: 'Похід' },
  survival: { name: 'Оборона мосту', short: 'Оборона' },
  practice: { name: 'Тренування', short: 'Тренування' }
};

export class RunWorld extends World {
  constructor(opt) {
    super(newScene({ sky: 0x9cc8e6, fogNear: 70, fogFar: 150 }));
    if (typeof opt !== 'object') opt = { diff: opt };
    this.mode = opt.mode || 'campaign';
    const diff = this.mode === 'practice' ? 1 : (opt.diff || 1);
    this.diff = diff;
    this.dmult = DATA.items.difficulty[diff - 1].mult;
    this.map = DATA.map_bridge;
    this.bounds = { x: this.map.bounds.x, z: this.map.bounds.z };
    E.cam.bounds = { x: this.bounds.x - 8, z: this.bounds.z - 10 };
    this.wave = 0;
    this.waveT = this.mode === 'survival' ? this.map.survival.first : this.map.waves.first;
    this.practice = { waves: true, noCd: false, god: false };
    this.spawnPoint = this.map.spawn;
    this.maxDeaths = this.mode === 'practice' ? Infinity : 3;
    this.camps = []; this.relics = []; this.structs = {};
    this.allyCoreX = -88; this.enemyCoreX = 88;
    this.ended = false;
    this.stats = { kills: 0, campKills: 0, towers: 0, gold: 0 };
    this.rng = mulberry32(1337);
  }

  async build(onProgress) {
    await this.buildTerrain();
    onProgress && onProgress(0.4);
    await this.buildStructures();
    onProgress && onProgress(0.6);
    await this.buildCamps();
    this.buildRelics();
    this.buildPortal();
    this.buildFountain();
    this.buildNav();
    onProgress && onProgress(0.8);
    startBag();
    const sp = this.map.spawn;
    this.hero = await createHero(this, sp.x, sp.z, P.hero);
    this.hero.facing = Math.PI / 2;
    this.add(this.hero);
    E.cam.target.set(sp.x, 0, sp.z);
    onProgress && onProgress(1);
    // прогрів шейдерів, щоб не підвисало на першому ударі
    E.renderer.compile(this.scene, E.camera);
  }

  // ---------------- рельєф ----------------
  async buildTerrain() {
    const A = {}; for (const p of RUN_ASSETS) A[p] = await load(p);
    const s = this.scene, rnd = this.rng, R = this.map.river.halfWidth, LW = this.map.lane.halfWidth;
    // гекси трави й води (pointy-top, масштаб 4 → 8 м)
    const HS = 4, dx = 2 * HS, dz = 2.31 * HS * 0.75;
    const grass = [], water = [];
    for (let row = -9; row <= 9; row++) for (let col = -16; col <= 16; col++) {
      const x = col * dx + (row & 1 ? dx / 2 : 0), z = row * dz;
      const inRiver = Math.abs(x) < R && Math.abs(z) > 0;
      (inRiver ? water : grass).push({ x, y: 0, z, s: HS, ry: 0 });
    }
    s.add(instanced(A['hex/hex_grass'], grass, { castShadow: false }));
    s.add(instanced(A['hex/hex_water'], water, { castShadow: false }));
    // вода внизу, щоб під мостом не було дірок
    const wplane = new THREE.Mesh(new THREE.PlaneGeometry(2 * R + 8, 140), new THREE.MeshLambertMaterial({ color: 0x3b8fc4 }));
    wplane.rotation.x = -Math.PI / 2; wplane.position.y = -1.6; s.add(wplane);

    // лінія: кам'яні плити по центру, земля по краях
    const tiles = [], rocks = [], dirt = [];
    for (let x = this.map.lane.from + 2; x <= this.map.lane.to - 2; x += 4) for (let z = -8; z <= 8; z += 4) {
      const t = { x, y: 0.02, z, ry: Math.floor(rnd() * 4) * Math.PI / 2 };
      if (Math.abs(z) === 8 && Math.abs(x) > R + 2) dirt.push(t);
      else (rnd() < 0.1 ? rocks : tiles).push(t);
    }
    greenify(A['hex/hex_grass']);
    s.add(instanced(A['dungeon/floor_tile_large'], tiles, { castShadow: false }));
    s.add(instanced(A['dungeon/floor_tile_large_rocks'], rocks, { castShadow: false }));
    s.add(instanced(A['dungeon/floor_dirt_large'], dirt, { castShadow: false }));
    // міст: поручні й опори
    const rails = [], pillars = [];
    for (let x = -R - 2; x <= R + 2; x += 4) for (const z of [-LW, LW]) rails.push({ x, z, ry: 0 });
    for (const x of [-R + 1, 0, R - 1]) for (const z of [-LW + 1, LW - 1]) pillars.push({ x, y: -4.2, z, s: 1.05 });
    s.add(instanced(A['dungeon/barrier_column'], rails));
    s.add(instanced(A['dungeon/pillar'], pillars));
    const torches = [];
    for (const x of [-R - 2, R + 2]) for (const z of [-LW - 0.4, LW + 0.4]) torches.push({ x, y: 1.4, z });
    s.add(instanced(A['dungeon/torch_lit'], torches));

    // ліс у джунглях (поза лінією, поза таборами й рікою)
    const camps = this.map.camps;
    const freeOf = (x, z, pad) => camps.every(c => Math.hypot(c.x - x, c.z - z) > 9 + pad);
    const trees = { 'forest/Tree_1_A_Color1': [], 'forest/Tree_2_A_Color1': [], 'forest/Tree_3_A_Color1': [], 'forest/Tree_4_A_Color1': [], 'forest/Tree_1_B_Color1': [], 'forest/Tree_2_C_Color1': [] };
    const tkeys = Object.keys(trees);
    const B = this.bounds;
    // густий край карти
    for (let i = 0; i < 1100; i++) {
      const x = (rnd() * 2 - 1) * (B.x + 10), z = (rnd() * 2 - 1) * (B.z + 10);
      const edge = Math.abs(z) > B.z - 5 || Math.abs(x) > B.x - 4;
      const jungle = Math.abs(z) > LW + 5 && Math.abs(x) > R + 3 && Math.abs(x) < B.x - 4;
      if (!edge && !(jungle && rnd() < 0.3)) continue;
      if (!freeOf(x, z, 0)) continue;
      if (Math.abs(x) > 74 && Math.abs(z) < 20) continue; // бази
      if (Math.abs(x) < R + 1) continue;
      const k = tkeys[Math.floor(rnd() * tkeys.length)];
      const sc = 1.1 + rnd() * 0.6;
      trees[k].push({ x, z, ry: rnd() * 6.28, s: sc });
      if (!edge) this.addStatic(x, z, 0.7 * sc);
    }
    for (const k of tkeys) s.add(instanced(A[k], trees[k]));
    // кущі вздовж лінії з проходами
    const bushes = { 'forest/Bush_1_A_Color1': [], 'forest/Bush_2_A_Color1': [], 'forest/Bush_3_A_Color1': [], 'forest/Bush_4_A_Color1': [] };
    const bkeys = Object.keys(bushes);
    for (let x = -94; x <= 94; x += 2.2) {
      if (Math.abs(x) < R + 2 || Math.abs(x) > 70) continue;
      const gap = Math.abs(((x + 200) % 34) - 17) < 4; // проходи в джунглі
      if (gap) continue;
      for (const zs of [-1, 1]) bushes[bkeys[Math.floor(rnd() * 4)]].push({ x: x + rnd(), z: zs * (LW + 1.2 + rnd() * 0.8), ry: rnd() * 6, s: 3 + rnd() * 1.5 });
    }
    // кущі в джунглях
    for (let i = 0; i < 140; i++) {
      const x = (rnd() * 2 - 1) * B.x, z = (rnd() * 2 - 1) * B.z;
      if (Math.abs(z) < LW + 3 || Math.abs(x) < R + 1) continue;
      bushes[bkeys[Math.floor(rnd() * 4)]].push({ x, z, ry: rnd() * 6, s: 2.5 + rnd() * 2 });
    }
    for (const k of bkeys) s.add(instanced(A[k], bushes[k], { castShadow: false }));
    // каміння й трава
    const rocksL = { 'forest/Rock_1_A_Color1': [], 'forest/Rock_2_A_Color1': [], 'forest/Rock_3_A_Color1': [] };
    const rk = Object.keys(rocksL);
    for (let i = 0; i < 60; i++) {
      const x = (rnd() * 2 - 1) * B.x, z = (rnd() * 2 - 1) * B.z;
      if (Math.abs(z) < LW + 2 || Math.abs(x) < R + 1 || !freeOf(x, z, -3)) continue;
      const sc = 1.2 + rnd() * 1.8;
      rocksL[rk[Math.floor(rnd() * 3)]].push({ x, z, ry: rnd() * 6, s: sc });
      if (sc > 2) this.addStatic(x, z, 0.45 * sc);
    }
    for (const k of rk) s.add(instanced(A[k], rocksL[k]));
    const grassL = { 'forest/Grass_1_A_Color1': [], 'forest/Grass_2_A_Color1': [] };
    for (let i = 0; i < 700; i++) {
      const x = (rnd() * 2 - 1) * B.x, z = (rnd() * 2 - 1) * (B.z + 4);
      if (Math.abs(z) < LW + 0.5 || Math.abs(x) < R) continue;
      grassL[rnd() < 0.5 ? 'forest/Grass_1_A_Color1' : 'forest/Grass_2_A_Color1'].push({ x, z, ry: rnd() * 6, s: 2 + rnd() * 1.5 });
    }
    for (const k in grassL) s.add(instanced(A[k], grassL[k], { castShadow: false }));
    // гори по периметру
    const mts = { 'hex/mountain_A_grass_trees': [], 'hex/mountain_B_grass_trees': [], 'hex/mountain_C_grass': [], 'hex/hills_A_trees': [], 'hex/hills_B_trees': [] };
    const mk = Object.keys(mts);
    for (let x = -130; x <= 130; x += 11) for (const zs of [-1, 1]) {
      mts[mk[Math.floor(rnd() * mk.length)]].push({ x: x + rnd() * 4, z: zs * (B.z + 14 + rnd() * 6), ry: rnd() * 6, s: 7 + rnd() * 4 });
    }
    for (let z = -60; z <= 60; z += 11) for (const xs of [-1, 1]) mts[mk[Math.floor(rnd() * 3)]].push({ x: xs * (B.x + 14 + rnd() * 4), z, ry: rnd() * 6, s: 8 + rnd() * 3 });
    for (const k of mk) s.add(instanced(A[k], mts[k], { castShadow: false }));
  }

  // ---------------- будівлі ----------------
  async buildStructures() {
    for (const st of this.map.structures) {
      for (const team of ['blue', 'red']) {
        if (team === 'red' && this.mode === 'survival') continue; // в обороні ворожої бази немає
        const sx = TEAM_X[team], x = st.x * -sx, z = st.z;
        const id = team + ':' + st.id;
        let model, scale, radius, shotY = 0;
        if (st.type === 'tower') { model = (st.id.startsWith('core') ? 'hex/building_tower_B_' : 'hex/building_tower_A_') + team; scale = 3.1; radius = 1.5; shotY = st.id.startsWith('core') ? 7 : 6.3; }
        else if (st.type === 'seal') { model = 'hex/building_tower_base_' + team; scale = 2.8; radius = 1.4; }
        else { model = 'hex/building_castle_' + team; scale = 3.3; radius = 3.3; }
        const name = st.type === 'core' && team === 'red' ? this.map.enemyCoreName : st.name;
        const u = new Unit(this, { name, team, kind: st.type === 'tower' ? 'tower' : 'structure', x, z, radius,
          stats: { hp: st.hp * (team === 'red' ? this.dmult : 1), armor: st.armor, mr: st.armor, ad: (st.ad || 0) * (team === 'red' ? this.dmult : 1), range: st.range || 0, as: 1 },
          def: { ad: st.ad, type: st.type }, barY: st.type === 'core' ? 14 : st.type === 'tower' ? 8 : 5.6, barClass: 'big' });
        u.sid = st.id; u.requires = st.requires; u.shotY = shotY;
        const a = await load(model);
        const o = instanceSync(a, { scale });
        u.root.add(o); u.mesh = o;
        if (st.type === 'seal' || st.type === 'core') {
          // магічний кристал
          const col = team === 'blue' ? 0x63c6ff : 0xff3d5a;
          const cr = new THREE.Mesh(new THREE.OctahedronGeometry(st.type === 'core' ? 1.5 : 1.1), new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.7 }));
          cr.position.y = st.type === 'core' ? 15.5 : 5.6; u.root.add(cr); u.crystal = cr;
          const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
          gl.scale.setScalar(st.type === 'core' ? 7 : 5); cr.add(gl);
        }
        if (st.type === 'tower') {
          const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
          u.aimLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
          u.aimLine.frustumCulled = false; u.aimLine.visible = false;
          this.scene.add(u.aimLine);
          // коло дальності (видно, коли герой поруч)
          u.rangeRing = circleRing(st.range, team === 'blue' ? 0x6fc3ff : 0xff5040);
          u.rangeRing.position.set(x, 0.06, z); this.scene.add(u.rangeRing);
        }
        this.add(u);
        this.structs[id] = u;
        this.addStatic(x, z, radius);
      }
    }
    // прикраси баз
    const A = k => load(k);
    for (const team of ['blue', 'red']) {
      const sx = -TEAM_X[team];
      const deco = [];
      for (let z = -24; z <= 24; z += 8) if (Math.abs(z) > 10) deco.push(['hex/wall_straight', 96 * -sx, z, Math.PI / 2, 4]);
      for (const z of [-14, 14]) deco.push(['hex/building_barracks_' + team, 92 * -sx, z, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 4]);
      for (const z of [-10.5, 10.5]) for (const x of [70, 58]) deco.push(['hex/flag_' + team, x * -sx, z, 0, 5]);
      deco.push(['hex/tent', 84 * -sx, -16, 0.4, 4], ['hex/tent', 80 * -sx, 17, -0.3, 4]);
      for (const [m, x, z, ry, s] of deco) {
        const o = instanceSync(await A(m), { x, z, ry, scale: s });
        this.scene.add(o);
        if (/wall|barracks|tent/.test(m)) this.addStatic(x, z, /wall/.test(m) ? 3 : 3);
      }
    }
    this.updateProtection();
  }

  // Ріка: вода там, де найближчий центр гекса лежить у руслі (рух ковзає вздовж берега)
  isWater(x, z) {
    if (Math.abs(z) < this.map.lane.halfWidth - 0.5) return false;
    const dx = 8, dz = 2.31 * 4 * 0.75;
    const r0 = Math.floor(z / dz);
    let best = 1e9, bx = 0;
    for (let r = r0 - 1; r <= r0 + 2; r++) {
      const off = r & 1 ? dx / 2 : 0, c = Math.round((x - off) / dx), cx = c * dx + off, cz = r * dz;
      const d = (x - cx) ** 2 + (z - cz) ** 2;
      if (d < best) { best = d; bx = cx; }
    }
    return Math.abs(bx) < this.map.river.halfWidth;
  }
  blocked(u) {
    const p = u.pos;
    if (u.prevX === undefined || !this.isWater(p.x, p.z)) return;
    if (!this.isWater(u.prevX, p.z)) p.x = u.prevX;
    else if (!this.isWater(p.x, u.prevZ)) p.z = u.prevZ;
    else { p.x = u.prevX; p.z = u.prevZ; }
  }

  // Вежа уразлива лише коли впала попередня
  updateProtection() {
    for (const id in this.structs) {
      const u = this.structs[id]; if (u.dead) continue;
      const team = id.split(':')[0];
      const req = [].concat(u.requires || []);
      let prot = req.some(r => { const q = this.structs[team + ':' + r]; return q && !q.dead; });
      if (team === 'red' && u.sid === 'core' && this.boss && !this.boss.dead) prot = true;
      u.invuln = prot;
      u.protectedBy = prot;
      if (u.bar) u.bar.el.classList.toggle('protected', prot);
    }
  }

  // ---------------- табори ----------------
  async buildCamps() {
    for (const c of this.map.camps) {
      const camp = { ...c, units: [], respawnT: 0, cleared: false };
      this.camps.push(camp);
      await this.spawnCamp(camp);
    }
  }
  async spawnCamp(camp) {
    camp.units = []; camp.cleared = false;
    const minute = Math.floor(this.time / 60);
    for (const [mobId, ox, oz] of camp.mobs) {
      const u = await this.spawnMob(mobId, 'neutral', camp.x + ox, camp.z + oz, { scale: this.dmult * (1 + 0.05 * minute) });
      u.home = { x: camp.x + ox, z: camp.z + oz }; u.camp = camp; u.state = 'idle';
      u.facing = Math.atan2(-camp.x, -camp.z);
      camp.units.push(u);
    }
  }

  async spawnMob(id, team, x, z, opt = {}) {
    const d = DATA.mobs[id];
    const k = opt.scale || 1;
    const u = new Unit(this, { name: d.name, team, kind: 'mob', x, z, radius: d.radius, def: d, fly: d.fly || 0,
      stats: { hp: d.hp * k, ad: d.ad * (1 + (k - 1) * 0.7), armor: d.armor, mr: d.mr, as: d.as, range: d.range, ms: d.ms },
      barY: d.height + 0.5, hitY: (d.fly || 0) + d.height * 0.5, barClass: d.boss ? 'boss' : (d.aura || d.name.includes('матка') || d.name.includes('аспид')) ? 'elite' : '' });
    u.mobId = id;
    await u.setModel(d.model, d.height, { tint: d.tint, emissive: d.emissive, spawnAnim: team === 'red', weapons: d.weapons });
    if (team !== 'neutral' && !d.boss) { u.ai = laneAI; u.laneZ = THREE.MathUtils.clamp(z, -7, 7); }
    else if (d.boss) u.ai = bossAI;
    else u.ai = campAI;
    u.onDamaged = (src) => {
      if (u.team === 'neutral' && src && src.team !== 'neutral' && u.state !== 'return') alertCamp(this, u, src);
      else if (src) provoke(this, u, src);
    };
    this.add(u);
    return u;
  }

  // ---------------- реліквії, портал ----------------
  buildRelics() {
    for (const r of this.map.relics) {
      const g = new THREE.Group(); g.position.set(r.x, 0, r.z);
      load('dungeon/bottle_A_green').then(a => { const o = instanceSync(a, { scale: 0.9 }); o.position.y = 0.8; g.add(o); g.userData.bottle = o; });
      const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0x6dff8a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      gl.scale.setScalar(2.5); gl.position.y = 1.2; g.add(gl);
      const ring = circleRing(1.3, 0x6dff8a); ring.position.y = 0.06; g.add(ring);
      this.scene.add(g);
      this.relics.push({ ...r, g, ready: true, t: 0 });
    }
  }
  buildPortal() {
    const p = this.map.portal;
    this.portal = makePortal(this.scene, p.x, p.z, 0x63c6ff);
    this.addStatic(p.x, p.z - 0.2, 0.3);
  }
  // Фонтан на базі: швидко лікує героя (як у LoL)
  buildFountain() {
    const f = this.map.fountain;
    const ring = circleRing(f.r, 0x63c6ff); ring.position.set(f.x, 0.16, f.z); this.scene.add(ring);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(f.r, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x63c6ff, transparent: true, opacity: 0.12, depthWrite: false }));
    disc.position.set(f.x, 0.15, f.z); this.scene.add(disc);
    this.fountainFx = disc;
  }

  // ---------------- хвилі ----------------
  async spawnWave() {
    this.wave++;
    const W = this.map.waves, n = this.wave;
    const surv = this.mode === 'survival';
    const per = surv ? this.map.survival.scalePerWave : W.scalePerWave;
    const scale = this.dmult * (1 + per * (n - 1));
    const list = [];
    for (const g of W.enemy) for (let i = 0; i < g.n + (surv ? Math.floor(n / 4) : 0); i++) list.push(g.mob);
    for (const x of W.enemyExtra) {
      if (n < (x.from || 1) || n % x.every !== 0) continue;
      for (let i = 0; i < x.n + (surv ? Math.floor(n / 6) : 0); i++) list.push(x.mob);
      if (x.announce) toast('Хвиля ' + n + ': ' + x.announce, 'boss');
    }
    list.forEach((m, i) => this.later(i * 0.55, () => this.spawnMob(m, 'red', 80, (i % 3 - 1) * 3.5, { scale })));
    if (surv && n % this.map.survival.bossEvery === 0) this.later(2, () => this.spawnBoss(true));
    if (surv) return; // в обороні союзних хвиль немає — тримаєш лінію сам
    const allies = [];
    for (const g of W.ally) for (let i = 0; i < g.n; i++) allies.push(g.mob);
    for (const x of W.allyExtra) if (n % x.every === 0) for (let i = 0; i < x.n; i++) allies.push(x.mob);
    allies.forEach((m, k) => this.later(k * 0.55, () => this.spawnMob(m, 'blue', -80, (k % 3 - 1) * 3.5, { scale: 1 + W.scalePerWave * (n - 1) * 0.8 })));
  }

  // ---------------- смерть і лут ----------------
  onDeath(u, killer) {
    const hero = this.hero;
    if (u === hero) {
      hero.deaths++;
      hero.respawnT = this.mode === 'practice' ? 3 : 5 + hero.level * 1.2;
      hero.cmd = null; hero.path = null; hero.recall = null;
      sfx('death');
      if (hero.deaths > this.maxDeaths) { this.later(2, () => this.finish(this.mode === 'survival' ? 'survival' : 'lose')); toast('Відродження вичерпано', 'boss'); }
      else toast('Ти впав! Відродження через ' + Math.ceil(hero.respawnT) + ' с' + (this.maxDeaths < 99 ? ' · залишилось відроджень: ' + (this.maxDeaths - hero.deaths + 1) : ''), 'boss');
      return;
    }
    if (killer === hero && u.def.cs) hero.cs++;
    if (u.kind === 'tower' || u.kind === 'structure') {
      this.destroyStructure(u);
      return;
    }
    const near = hero && !hero.dead && hero.distTo(u) < 16;
    if (u.team !== 'blue' && near) hero.gainXp(u.def.xp || 0);
    const heroKill = killer === hero || u.heroDamaged;
    if (u.team !== 'blue' && (heroKill || (u.team === 'neutral' && near))) {
      if (killer === hero) { this.stats.kills++; P.stats.kills++; }
      if (u.team === 'neutral') this.stats.campKills++;
      const drop = rollLoot(u.def.loot, this.diff, randomItem);
      this.spawnLoot(u.pos.x, u.pos.z, drop);
    }
    if (u.def.boss) {
      toast(this.mode === 'survival' ? 'Страж Обеліска повалений!' : 'Страж Обеліска повалений! Обеліск відкритий.', 'gold');
      announce('Бос переможений!', 'gold');
      this.shake(1); sfx('roar');
      this.spawnLoot(u.pos.x, u.pos.z, rollLoot('dragon', this.diff, randomItem));
      this.updateProtection();
    }
    this.later(u.def.boss ? 6 : 3.5, () => this.remove(u));
  }

  destroyStructure(u) {
    const team = u.team;
    burstFx(u.pos, 0x9a8a70, 50, 8, 1.4, 2); this.shake(0.9); sfx('crumble');
    if (u.aimLine) { this.scene.remove(u.aimLine); }
    if (u.rangeRing) this.scene.remove(u.rangeRing);
    // руїни
    load('hex/building_destroyed').then(a => { const o = instanceSync(a, { scale: 3.5 }); o.position.set(u.pos.x, 0, u.pos.z); this.scene.add(o); });
    const st = this.statics.find(s => s.x === u.pos.x && s.z === u.pos.z);
    u.mesh.visible = false; if (u.crystal) u.crystal.visible = false;
    if (team === 'red') {
      this.stats.towers++;
      if (u.sid !== 'core') {
        const drop = rollLoot(u.sid === 'seal' ? 'seal' : 'tower', this.diff, randomItem);
        this.spawnLoot(u.pos.x - 3, u.pos.z + 2, drop);
        toast(u.name + ' ворога зруйновано!', 'gold');
        announce(u.sid === 'seal' ? 'Печатку зламано!' : 'Вежу знищено!', 'gold');
      }
      if (u.sid === 'seal') this.spawnBoss();
      if (u.sid === 'core') this.finish('win');
    } else {
      toast('Наша будівля впала: ' + u.name, 'boss');
      announce(u.sid === 'core' ? 'Ядро знищено' : 'Нашу вежу втрачено', 'red');
      if (u.sid === 'core') this.finish(this.mode === 'survival' ? 'survival' : 'lose');
    }
    if (st) { st.r = 1.2; this.nav && this.nav.build(); }
    this.updateProtection();
  }

  async spawnBoss(marching) {
    toast(marching ? 'Страж Обеліска йде на міст!' : 'Печатку зламано! Страж Обеліска прокинувся…', 'boss');
    announce('Страж Обеліска!', 'red');
    sfx('roar'); this.shake(0.8);
    const k = marching ? this.dmult * (1 + 0.5 * (this.wave / this.map.survival.bossEvery - 1)) : this.dmult;
    const b = await this.spawnMob('dragon', 'red', 72, 0, { scale: k });
    b.home = { x: 72, z: 0 }; b.facing = -Math.PI / 2; b.untargetable = false; b.marching = !!marching;
    this.boss = b;
    circleFx(b.pos, 6, 0xff3040, 1.5, { expand: 1 });
    this.updateProtection();
  }

  // ---------------- взаємодія (Enter) ----------------
  interact() {
    const h = this.hero; if (!h || h.dead || this.ended) return;
    // портал
    const p = this.map.portal;
    if (Math.hypot(h.pos.x - p.x, h.pos.z - p.z) < 3.5) { this.onPortal && this.onPortal(); return; }
    const pile = this.nearLoot; if (!pile) return;
    // підібрати купку (і всі сусідні в радіусі 2.5 м)
    const piles = this.loot.filter(q => Math.hypot(q.x - pile.x, q.z - pile.z) < 2.5);
    let full = false;
    for (const q of piles) {
      const d = q.drop;
      if (d.gold) { P.bag.gold += d.gold; this.stats.gold += d.gold; floatText(h.pos, '+' + d.gold + ' зол.', 'gold', 2.6); d.gold = 0; }
      for (const id in d.mats) { bagAddMat(id, d.mats[id]); floatText(h.pos, '+' + d.mats[id] + ' ' + DATA.mat[id].name, 'mat', 3.0); }
      d.mats = {};
      d.items = d.items.filter(it => { if (bagAddItem(it)) { floatText(h.pos, it.name, 'item r-' + it.rarity, 3.4); return false; } full = true; return true; });
      if (!d.items.length) this.removeLoot(q);
      else q.label.textContent = d.items.map(i => i.name).join(' · ');
    }
    if (full) toast('Рюкзак повний!', 'boss');
    sfx('pickup');
    this.onBagChange && this.onBagChange();
  }

  finish(result) {
    if (this.ended) return;
    this.ended = true;
    if (result === 'win') {
      // перемога: усе, що лежить на землі, теж забираємо
      for (const q of this.loot) {
        P.bag.gold += q.drop.gold;
        for (const id in q.drop.mats) bagAddMat(id, q.drop.mats[id]);
        for (const it of q.drop.items) bagAddItem(it);
      }
      const chest = rollLoot('victoryChest', this.diff, randomItem);
      P.bag.gold += chest.gold;
      for (const id in chest.mats) bagAddMat(id, chest.mats[id]);
      for (const it of chest.items) P.bag.items.push(it);
      if (P.unlocked < 3 && this.diff >= P.unlocked) P.unlocked = this.diff + 1;
      sfx('victory');
    } else if (result === 'lose') sfx('defeat');
    else if (result === 'survival') { sfx('victory'); P.stats.bestWave = Math.max(P.stats.bestWave || 0, this.wave); }
    // досвід героя (постійний рівень); тренування нічого не дає
    const heroXp = this.mode === 'practice' ? 0 : Math.round(this.hero.level * 40 + this.stats.kills * 2 + (result === 'win' ? 300 : 0) + (result === 'survival' ? this.wave * 25 : 0));
    P.heroXp += heroXp;
    while (P.heroXp >= P.heroLevel * 500) { P.heroXp -= P.heroLevel * 500; P.heroLevel++; }
    const rep = endBag(this.mode === 'practice' ? 'practice' : result === 'survival' ? 'exit' : result);
    rep.result = result; rep.mode = this.mode; rep.wave = this.wave; rep.cs = this.hero.cs; rep.deaths = this.hero.deaths; rep.hero = this.hero.heroId;
    rep.heroXp = heroXp; rep.time = this.time; rep.stats = this.stats; rep.level = this.hero.level; rep.diff = this.diff;
    saveProfile();
    this.onFinish && this.onFinish(rep);
  }

  // ---------------- кадр ----------------
  update(dt) {
    if (this.ended) return;
    this.time += dt;
    const h = this.hero;
    this.updateTimers(dt);
    this.updateMissiles(dt);
    // хвилі
    if (this.mode !== 'practice' || this.practice.waves) {
      this.waveT -= dt;
      if (this.waveT <= 0) { this.waveT = this.mode === 'survival' ? this.map.survival.interval : this.map.waves.interval; this.spawnWave(); }
    }
    // тренування: без перезарядок / безсмертя
    if (this.mode === 'practice') {
      if (this.practice.noCd) { for (const k in h.cds) h.cds[k] = 0; h.mana = h.stats.mana; }
      if (this.practice.god && !h.dead) h.hp = h.stats.hp;
    }
    // фонтан
    const fo = this.map.fountain;
    if (!h.dead && Math.hypot(h.pos.x - fo.x, h.pos.z - fo.z) < fo.r) {
      if (h.hp < h.stats.hp || h.mana < h.stats.mana) { h.hp = Math.min(h.stats.hp, h.hp + h.stats.hp * 0.1 * dt); h.mana = Math.min(h.stats.mana, h.mana + h.stats.mana * 0.1 * dt); }
    }
    if (this.fountainFx) this.fountainFx.material.opacity = 0.1 + Math.sin(this.time * 2) * 0.04;
    // бос в обороні йде мостом до нашої бази
    if (this.boss && this.boss.marching && !this.boss.dead) this.boss.home.x = Math.max(-70, this.boss.home.x - 2.2 * dt);
    // аури елітів
    for (const u of this.units) u.auraBuff = 0;
    for (const u of this.units) if (!u.dead && u.def.aura) for (const o of this.units) if (o.team === u.team && o !== u && u.distTo(o) < u.def.aura.radius) o.auraBuff = u.def.aura.dmgPct;
    for (const u of this.units) { u.prevX = u.pos.x; u.prevZ = u.pos.z; }
    // AI
    for (const u of this.units) {
      if (u === h) continue;
      if (u.kind === 'tower') towerAI(u, dt, this);
      else if (u.ai) u.ai(u, dt, this);
    }
    h.update(dt);
    // відродження
    if (h.dead && h.respawnT <= 0 && h.deaths <= this.maxDeaths) this.respawnHero();
    this.separate();
    for (const u of this.units) u.baseUpdate(dt);
    // кола дальності веж, коли герой поруч
    for (const id in this.structs) { const u = this.structs[id]; if (u.rangeRing) u.rangeRing.visible = !u.dead && !h.dead && u.team === 'red' && h.distTo(u) < u.stats.range + 6; }
    if (this.boss) this.updateProtection();
    // реліквії
    for (const r of this.relics) {
      if (!r.ready) { r.t -= dt; if (r.t <= 0) { r.ready = true; r.g.visible = true; } continue; }
      r.g.rotation.y += dt; if (r.g.userData.bottle) r.g.userData.bottle.position.y = 0.8 + Math.sin(this.time * 2) * 0.2;
      if (!h.dead && Math.hypot(h.pos.x - r.x, h.pos.z - r.z) < 1.8) {
        r.ready = false; r.t = this.map.relicRespawn; r.g.visible = false;
        h.heal(h.stats.hp * 0.2); h.mana = Math.min(h.stats.mana, h.mana + h.stats.mana * 0.15);
        burstFx(h.pos, 0x6dff8a, 20, 4, 0.8, 0.3); sfx('potion');
      }
    }
    // табори: відродження
    for (const c of this.camps) {
      if (!c.cleared && c.units.length && c.units.every(u => u.dead)) { c.cleared = true; c.respawnT = c.respawn; }
      if (c.cleared) { c.respawnT -= dt; if (c.respawnT <= 0) { c.cleared = false; c.units = []; this.spawnCamp(c); } }
    }
    // портал
    this.portal.update(dt);
    // кристали
    for (const id in this.structs) { const u = this.structs[id]; if (u.crystal) { u.crystal.rotation.y += dt; u.crystal.position.y += Math.sin(this.time * 2) * 0.005; } }
    this.updateLoot(dt, h);
  }

  respawnHero() {
    const h = this.hero, sp = this.map.spawn;
    h.dead = false; h.deadT = 0; h.cmd = null; h.path = null; h.target = null;
    h.pos.set(sp.x, 0, sp.z); h.root.rotation.z = 0;
    h.recalc(); h.hp = h.stats.hp; h.mana = h.stats.mana;
    h.anim.curName = ''; h.anim.lockUntil = 0; h.anim.play('idle', { force: true });
    if (h.bar) h.bar.el.style.display = '';
    circleFx(h.pos, 2, 0x63c6ff, 1, { expand: 0.5 });
    E.cam.target.set(sp.x, 0, sp.z);
  }
}

// Трава гексів у текстурі KayKit дуже жовта — приглушуємо в зелень
export function greenify(asset) {
  asset.scene.traverse(o => { if (o.isMesh && !o.material.userData.green) { o.material.color.set(0x74b058); o.material.userData.green = true; } });
}

export function circleRing(r, color) {
  const g = new THREE.RingGeometry(r - 0.12, r, 64); g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }));
}

// Портал: кільце, що світиться, із вихором
export function makePortal(scene, x, z, color) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.22, 12, 40), new THREE.MeshLambertMaterial({ color: 0x8a8f9e }));
  ring.position.y = 1.9; g.add(ring);
  const inner = new THREE.Mesh(new THREE.CircleGeometry(1.45, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  inner.position.y = 1.9; g.add(inner);
  const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  gl.scale.setScalar(5); gl.position.y = 1.9; g.add(gl);
  const base = circleRing(2.2, color); base.position.y = 0.06; g.add(base);
  for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.6), ring.material); p.position.set(sx * 1.5, 0.25, 0); g.add(p); }
  scene.add(g);
  let t = 0;
  return { g, update(dt) { t += dt; inner.rotation.z += dt * 2; inner.material.opacity = 0.45 + Math.sin(t * 3) * 0.15; gl.material.opacity = 0.7 + Math.sin(t * 2) * 0.2; } };
}
