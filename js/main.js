// Точка входу: завантаження, головне меню, хаб ↔ забіг, керування як у LoL, головний цикл.
/* global THREE */
import { E, initEngine, onKey, onMouse, clickMarker, updateCamera, updateFx, render } from './engine.js?v=0.3.0-mxfzpg41';
import { DATA, loadData, loadMany } from './assets.js?v=0.3.0-mxfzpg41';
import { P, loadProfile, saveProfile, makeItem } from './profile.js?v=0.3.0-mxfzpg41';
import { RunWorld, RUN_ASSETS } from './run.js?v=0.3.0-mxfzpg41';
import { HubWorld, HUB_ASSETS } from './hub.js?v=0.3.0-mxfzpg41';
import { castAbility, castSummoner, usePotion, heroCommand, startRecall, ATTACH } from './hero.js?v=0.3.0-mxfzpg41';
import * as UI from './ui.js?v=0.3.0-mxfzpg41';

const G = {
  mode: 'loading', world: null, busy: false, heldKey: null,
  usePotion: id => G.world && G.world.hero && usePotion(G.world.hero, id),
  startRun: opt => switchTo('run', opt),
  toHub: () => switchTo('hub'),
  toMenu: () => switchTo('hub').then(() => UI.openMainMenu()),
  recall: () => G.mode === 'run' && G.world.hero && startRecall(G.world.hero),
  minimapMove: (x, z) => { const h = G.world && G.world.hero; if (h && !h.dead) { heroCommand(h, { type: 'move', x, z }); clickMarker(x, z); } },
  onHeroChanged: async () => {
    if (G.mode !== 'hub' || G.busy) return;
    G.busy = true;
    await G.world.swapHero();
    G.busy = false;
    UI.buildHud('hub');
    UI.refreshMainMenuHero();
  }
};
window.G = G; window.E = E; // для налагодження з консолі
window.DBG = { P, makeItem, ATTACH, DATA };

const loadEl = document.getElementById('loading');
function setLoad(k, text) {
  loadEl.querySelector('.lbar i').style.width = Math.round(k * 100) + '%';
  if (text) loadEl.querySelector('.ltext').textContent = text;
}

async function boot() {
  initEngine();
  UI.initUI(G);
  setLoad(0.02, 'Читаю дані…');
  await loadData();
  await loadProfile();
  const heroes = Object.values(DATA.heroes).flatMap(d => [d.model, d.helmetModel].filter(Boolean));
  const gear = DATA.items.bases.filter(b => b.model).map(b => b.model);
  const mobs = Object.values(DATA.mobs).flatMap(m => [m.model, ...(m.weapons || []).map(w => w[0])]).filter(Boolean);
  const mats = [...DATA.items.materials.map(m => m.model), ...DATA.items.consumables.map(c => c.model)];
  const all = [...new Set([...heroes, ...gear, ...mobs, ...mats, ...HUB_ASSETS, ...RUN_ASSETS, 'hex/building_destroyed'])];
  await loadMany(all, (k, p) => setLoad(0.05 + k * 0.8, 'Завантажую ' + p.split('/').pop() + '…'));
  setLoad(0.88, 'Малюю іконки…');
  await UI.buildIcons();
  setLoad(0.95, 'Будую містечко…');
  await switchTo('hub');
  loadEl.classList.add('hide');
  setTimeout(() => loadEl.remove(), 800);
  UI.openMainMenu();
  requestAnimationFrame(loop);
}

async function switchTo(mode, opt) {
  if (G.busy) return;
  G.busy = true;
  const fade = document.getElementById('fade');
  fade.classList.add('on');
  await new Promise(r => setTimeout(r, 350));
  UI.closeWindows(); UI.closeMainMenu(); UI.toggleRunStats(false); clearIndicator(); setAmove(false);
  if (G.world) G.world.disposeAll();
  document.getElementById('overlay').innerHTML = '';
  E.cam.locked = E.settings.camLock;
  let w;
  if (mode === 'run') {
    w = new RunWorld(opt || { mode: 'campaign', diff: 1 });
    w.onFinish = rep => setTimeout(() => UI.showResults(rep), rep.result === 'exit' ? 100 : 1800);
    w.onPortal = () => { if (confirm('Вийти через портал? Весь рюкзак буде збережено, скриня боса — ні.')) w.finish('exit'); };
    w.onBagChange = () => UI.markInvDirty();
    w.onLevel = () => UI.markInvDirty();
    await w.build();
  } else {
    w = new HubWorld();
    w.onInteract = id => {
      if (id === 'tavern') UI.openTavern();
      else if (id === 'forge') UI.openForge();
      else if (id === 'guild' || id === 'portal') UI.openPlay();
      else if (id === 'heroes') UI.openHeroes();
      else if (id === 'stash') UI.toggleInventory();
    };
    await w.build();
    saveProfile();
  }
  G.world = w; G.mode = mode;
  UI.buildHud(mode);
  if (mode === 'run') {
    const msg = { campaign: 'Похід почався! Знищ Обеліск на сході. Перша хвиля за ' + Math.ceil(w.waveT) + ' с.', survival: 'Оборона! Тримай ядро на заході. Перша хвиля за ' + Math.ceil(w.waveT) + ' с.', practice: 'Тренування: панель праворуч керує хвилями й читами.' }[w.mode];
    UI.toast(msg, 'gold');
    UI.announce({ campaign: 'Похід на міст', survival: 'Оборона мосту', practice: 'Тренування' }[w.mode]);
    if (!localStorage.getItem('mb_help2')) { localStorage.setItem('mb_help2', '1'); setTimeout(() => UI.openHelp(), 600); }
  }
  fade.classList.remove('on');
  G.busy = false;
}

const blocking = () => E.uiBlocking || UI.mainMenuOpen();

// ---------------- атака-рух (A) і курсор ----------------
let amove = false;
function setAmove(on) { amove = on; document.body.classList.toggle('cur-amove', on); }

// ---------------- миша: ПКМ — рух/атака, ЛКМ — вибір / атака-рух ----------------
let rmbHold = 0, rmbMove = false;
onMouse((e, type) => {
  if (G.mode === 'loading' || G.busy || !G.world) return;
  if (type === 'up') { if (e.button === 2) rmbMove = false; return; }
  if (blocking()) return;
  const w = G.world, h = w.hero; if (!h) return;
  updateHover();
  const g = E.mouse.ground;
  if (e.button === 2) {
    if (held) { clearIndicator(); return true; } // ПКМ скасовує прицілювання
    setAmove(false);
    if (G.mode === 'hub') {
      const n = w.npcAt(e.clientX, e.clientY, g);
      if (n) { heroCommand(h, { type: 'interact', x: n.x, z: n.z + (n.noModel ? 0 : 1.2), fn: () => w.interact(n), reach: 2.6 }); clickMarker(n.x, n.z, 0x60d0ff); return true; }
    }
    const tgt = w.hovered;
    if (tgt && h.enemyOf(tgt) && w.attackable(tgt)) {
      heroCommand(h, { type: 'attack', target: tgt });
      clickMarker(tgt.pos.x, tgt.pos.z, 0xff4040);
      w.selected = tgt; rmbMove = false;
    } else {
      heroCommand(h, { type: 'move', x: g.x, z: g.z });
      clickMarker(g.x, g.z);
      rmbMove = true; rmbHold = 0.18;
    }
    return true;
  }
  if (e.button === 0) {
    if (held) { const k = held; finishCast(k); return true; } // ЛКМ підтверджує вміння
    if (amove) {
      setAmove(false);
      const tgt = w.hovered && h.enemyOf(w.hovered) && w.attackable(w.hovered) ? w.hovered : null;
      if (tgt) heroCommand(h, { type: 'attack', target: tgt });
      else heroCommand(h, { type: 'amove', x: g.x, z: g.z });
      clickMarker(g.x, g.z, 0xff4040);
      return true;
    }
    w.selected = w.hovered && w.hovered !== h ? w.hovered : null;
    return true;
  }
});

// ---------------- індикатори вмінь (поки клавішу затиснуто) ----------------
let held = null, heldAbil = null, indicator = null;
function clearIndicator() {
  if (indicator) { E.scene && E.scene.remove(indicator); indicator.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
  indicator = null; held = null; heldAbil = null; G.heldKey = null;
}
const indMat = (op = 0.25) => new THREE.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide });
function ring(r, op = 0.55, w = 0.12) { const g = new THREE.RingGeometry(Math.max(0.01, r - w), r, 64); g.rotateX(-Math.PI / 2); return new THREE.Mesh(g, indMat(op)); }
function disc(r, op = 0.14) { return new THREE.Mesh(new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2), indMat(op)); }
function makeIndicator(a) {
  const g = new THREE.Group();
  g.userData.type = a.type;
  const aim = new THREE.Group(); g.add(aim); g.userData.aim = aim;      // обертається до курсора
  const spot = new THREE.Group(); g.add(spot); g.userData.spot = spot;  // точка на землі
  if (a.type === 'cone') {
    const geo = new THREE.CircleGeometry(a.range, 32, -Math.PI / 2 - THREE.MathUtils.degToRad(a.angle) / 2, THREE.MathUtils.degToRad(a.angle));
    geo.rotateX(-Math.PI / 2);
    aim.add(new THREE.Mesh(geo, indMat(0.28)));
  } else if (a.type === 'dash' || a.type === 'skillshot') {
    const wd = a.type === 'dash' ? 1.2 : a.width * 2;
    const geo = new THREE.PlaneGeometry(wd, a.range); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, a.range / 2);
    aim.add(new THREE.Mesh(geo, indMat(0.28)));
    if (a.type === 'dash') g.add(ring(a.range, 0.25, 0.08));
  } else if (a.type === 'ground') {
    g.add(ring(a.range, 0.3, 0.08));
    spot.add(ring(a.radius, 0.7)); spot.add(disc(a.radius));
  } else if (a.type === 'blink' || a.type === 'flash') {
    g.add(ring(a.range, 0.3, 0.08));
    spot.add(ring(0.7, 0.8, 0.15));
  } else { // circle / self
    g.add(ring(a.radius, 0.6)); g.add(disc(a.radius));
  }
  return g;
}
function updateIndicator() {
  if (!held || !indicator) return;
  const h = G.world.hero; if (!h || h.dead) { clearIndicator(); return; }
  const g = E.mouse.ground, a = heldAbil;
  indicator.position.set(h.pos.x, 0.09, h.pos.z);
  let ang = Math.atan2(g.x - h.pos.x, g.z - h.pos.z);
  // ривок лицаря: до ворога під курсором, або в бік руху
  if (a.type === 'dash') {
    const t = G.world.hovered;
    if (t && h.enemyOf(t) && G.world.attackable(t)) ang = Math.atan2(t.pos.x - h.pos.x, t.pos.z - h.pos.z);
    else if (h.moving || h.cmd) ang = Math.atan2(h.moveDir.x, h.moveDir.z);
  }
  indicator.userData.aim.rotation.y = ang;
  const dx = g.x - h.pos.x, dz = g.z - h.pos.z, L = Math.hypot(dx, dz), k = Math.min(1, (a.range || 0) / Math.max(0.01, L));
  indicator.userData.spot.position.set(dx * k, 0.01, dz * k);
}

const ABIL_KEYS = { KeyQ: 'Q', KeyW: 'W', KeyE: 'E', KeyR: 'R' };
const SUMM_KEYS = { KeyD: 'D', KeyF: 'F' };

function beginCast(code, key) {
  const hero = G.world.hero;
  const a = hero.def.abilities.find(x => x.key === key);
  if (!a) return;
  if (hero.ranks[a.id] <= 0 || hero.cds[a.id] > 0 || hero.mana < a.cost || a.type === 'self' || E.settings.quickCast) { castAbility(hero, key); return; }
  clearIndicator();
  held = code; heldAbil = a; G.heldKey = key;
  indicator = makeIndicator(a); E.scene.add(indicator); updateIndicator();
}
function finishCast(code) {
  const key = ABIL_KEYS[code];
  clearIndicator();
  if (G.mode === 'run' && G.world.hero && key) castAbility(G.world.hero, key);
}

onKey(e => {
  if (G.mode === 'loading' || G.busy) return;
  const w = G.world, hero = w && w.hero;
  const code = e.code;
  if (code === 'Escape') {
    if (held) { clearIndicator(); return true; }
    if (amove) { setAmove(false); return true; }
    if (UI.closeWindows()) return true;
    if (UI.mainMenuOpen()) { if (G.mode === 'hub') UI.closeMainMenu(); return true; }
    if (G.mode === 'hub') UI.openMainMenu(); else UI.openMenu();
    return true;
  }
  if (UI.mainMenuOpen()) return;
  if (code === 'KeyK') { UI.toggleInventory(); return true; }
  if (code === 'KeyH') { if (!UI.closeWindows()) UI.openHelp(); return true; }
  if (code === 'KeyY') { E.cam.locked = !E.cam.locked; UI.toast('Камера ' + (E.cam.locked ? 'закріплена на герої' : 'вільна (край екрана / стрілки, пробіл — до героя)')); return true; }
  if (blocking()) return;
  if (code === 'KeyS') { heroCommand(hero, { type: 'stop' }); setAmove(false); return true; }
  if (code === 'KeyA' && !e.ctrlKey) { setAmove(true); return true; }
  if (code === 'Digit1') { G.usePotion('hp_potion'); return true; }
  if (code === 'Digit2') { G.usePotion('mana_potion'); return true; }
  if (G.mode === 'hub') {
    if (code === 'KeyE' || code === 'Enter') { w.interact(); return true; }
    return;
  }
  // ---- забіг ----
  if (code === 'Enter') { w.interact(); return true; }
  if (code === 'Tab') { UI.toggleRunStats(true); return true; }
  if (code === 'KeyB') { startRecall(hero); return true; }
  if (SUMM_KEYS[code]) { castSummoner(hero, SUMM_KEYS[code]); return true; }
  const k = ABIL_KEYS[code];
  if (k) {
    if (e.ctrlKey) { hero.levelUp(k); UI.markInvDirty(); return true; }
    if (!held) beginCast(code, k);
    return true;
  }
});
addEventListener('keyup', e => {
  if (e.code === 'Tab') UI.toggleRunStats(false);
  if (held && e.code === held) finishCast(held);
});

// ---------------- наведення: кільце, курсор атаки ----------------
function updateHover() {
  const w = G.world, h = w.hero;
  if (blocking() || !h || document.elementFromPoint(E.mouse.x, E.mouse.y) !== E.renderer.domElement) {
    w.hovered = null; w.setHover(null);
  } else {
    const u = w.pickUnitScreen(E.mouse.x, E.mouse.y, G.mode === 'hub' ? (o => !!o.npcId) : (o => o !== h && o.kind !== 'npc'));
    w.hovered = u;
    w.setHover(u, u && h.enemyOf(u));
  }
  if (w.selected && w.selected.dead) w.selected = null;
  w.setSelected(w.selected);
  document.body.classList.toggle('cur-attack', !!(w.hovered && h && h.enemyOf(w.hovered) && w.attackable(w.hovered)));
  document.body.classList.toggle('cur-talk', G.mode === 'hub' && !!w.hovered);
}

// ---------------- цикл ----------------
let frames = 0, fpsT = 0;
function loop() {
  requestAnimationFrame(loop);
  frame(Math.min(0.05, E.clock.getDelta()));
}
// налагодження: прогнати n кадрів симуляції вручну
window.__step = (n = 60, dt = 1 / 30) => { for (let i = 0; i < n; i++) frame(dt); return G.world && G.world.time; };
function frame(dt) {
  E.time += dt; E.dt = dt;
  const w = G.world;
  if (w && !G.busy) {
    const paused = G.mode === 'run' && w.mode !== 'practice' && ['menu', 'help', 'results', 'settings'].includes(UI.isOpen());
    updateHover();
    // утримання ПКМ — герой іде за курсором
    if (rmbMove && E.mouse.down[2] && !blocking() && w.hero && !w.hero.dead) {
      rmbHold -= dt;
      if (rmbHold <= 0) {
        rmbHold = 0.15;
        const g = E.mouse.ground, c = w.hero.cmd;
        if (!c || c.type !== 'move' || Math.hypot(c.x - g.x, c.z - g.z) > 0.6) heroCommand(w.hero, { type: 'move', x: g.x, z: g.z });
      }
    }
    if (!paused) w.update(dt);
    updateCamera(dt, w.hero && !w.hero.dead ? w.hero.pos : null);
    updateIndicator();
    updateFx(dt);
    UI.updateHud();
    render();
  }
  frames++; fpsT += dt;
  if (fpsT > 1) { window.__fps = frames / fpsT; frames = 0; fpsT = 0; }
}

boot().catch(e => { console.error(e); setLoad(1, 'Помилка: ' + e.message); });
