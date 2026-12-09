// Рендер, камера в стилі LoL, ввід, візуальні ефекти й HTML-оверлеї над 3D.
/* global THREE */
export const E = {
  renderer: null, scene: null, camera: null, clock: new THREE.Clock(),
  time: 0, dt: 0,
  keys: new Set(), mouse: { x: 0, y: 0, nx: 0, ny: 0, ground: new THREE.Vector3(), down: [false, false, false] },
  cam: { target: new THREE.Vector3(), locked: true, zoom: 1, pitch: 56 * Math.PI / 180, dist: 27, shake: 0 },
  overlay: null, fx: [], keyHandlers: [], mouseHandlers: [], sun: null, paused: false, uiBlocking: false,
  settings: { volume: 0.8, music: 0.5, dmgNumbers: true, shadows: true, camLock: true, edgePan: 1, quickCast: false }
};
try { Object.assign(E.settings, JSON.parse(localStorage.getItem('mb_settings') || '{}')); } catch (e) { /* */ }
export function saveSettings() { localStorage.setItem('mb_settings', JSON.stringify(E.settings)); applySettings(); }
export function applySettings() {
  if (!E.renderer) return;
  E.renderer.shadowMap.enabled = !!E.settings.shadows;
  if (E.sun) E.sun.castShadow = !!E.settings.shadows;
  if (E.scene) E.scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
}

const ray = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

export function initEngine() {
  const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  r.setSize(innerWidth, innerHeight);
  r.outputEncoding = THREE.sRGBEncoding;
  r.shadowMap.enabled = !!E.settings.shadows;
  E.cam.locked = !!E.settings.camLock;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  document.getElementById('game').appendChild(r.domElement);
  E.renderer = r;
  E.camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 400);
  E.overlay = document.getElementById('overlay');
  addEventListener('resize', () => {
    r.setSize(innerWidth, innerHeight);
    E.camera.aspect = innerWidth / innerHeight; E.camera.updateProjectionMatrix();
  });
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (['Tab', 'Space', 'Enter'].includes(e.code) || (e.ctrlKey && ['KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyW', 'KeyS', 'KeyD'].includes(e.code))) e.preventDefault();
    if (!e.repeat) for (const h of E.keyHandlers) if (h(e) === true) break;
    E.keys.add(e.code);
  });
  addEventListener('keyup', e => E.keys.delete(e.code));
  addEventListener('blur', () => { E.keys.clear(); E.mouse.down = [false, false, false]; });
  const cv = r.domElement;
  cv.addEventListener('mousemove', e => { E.mouse.x = e.clientX; E.mouse.y = e.clientY; });
  addEventListener('mousemove', e => { E.mouse.x = e.clientX; E.mouse.y = e.clientY; });
  cv.addEventListener('mousedown', e => {
    E.mouse.down[e.button] = true; E.mouse.x = e.clientX; E.mouse.y = e.clientY;
    updateMouseGround();
    for (const h of E.mouseHandlers) if (h(e, 'down') === true) break;
  });
  addEventListener('mouseup', e => { E.mouse.down[e.button] = false; for (const h of E.mouseHandlers) h(e, 'up'); });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => {
    E.cam.zoom = THREE.MathUtils.clamp(E.cam.zoom + Math.sign(e.deltaY) * 0.05, 0.8, 1.0);
  }, { passive: true });
}

export function onKey(fn) { E.keyHandlers.push(fn); }
export function onMouse(fn) { E.mouseHandlers.push(fn); }

// Маркер кліку на землі (як у LoL: зелений — рух, червоний — атака)
export function clickMarker(x, z, color = 0x5dff7a) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(decalGeo.ring, decalMat(color, 0.95));
  g.add(ring);
  for (let i = 0; i < 4; i++) {
    const tri = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.38, 3), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    tri.rotation.x = Math.PI / 2; const a = i * Math.PI / 2;
    const p = new THREE.Group(); p.rotation.y = a; tri.position.set(0, 0.05, 0.9); tri.rotation.set(-Math.PI / 2, 0, 0); p.add(tri); g.add(p);
  }
  g.position.set(x, 0.08, z); E.scene.add(g);
  const f = { t: 0, update(dt) {
    this.t += dt; const k = this.t / 0.45;
    g.scale.setScalar(0.9 * (1 - k * 0.65));
    g.traverse(o => { if (o.material) o.material.opacity = 1 - k; });
    return this.t < 0.45;
  }, dispose() { E.scene.remove(g); g.traverse(o => { if (o.material) o.material.dispose(); if (o.geometry && o.geometry !== decalGeo.ring) o.geometry.dispose(); }); } };
  E.fx.push(f);
}

// Нова сцена з небом, світлом і туманом
export function newScene(opt = {}) {
  const s = new THREE.Scene();
  const sky = new THREE.Color(opt.sky || 0x8fc4e8);
  s.background = sky;
  s.fog = new THREE.Fog(opt.fog || sky, opt.fogNear || 60, opt.fogFar || 140);
  const hemi = new THREE.HemisphereLight(0xdfefff, 0x3a4a3a, 0.55);
  s.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 0.8);
  sun.position.set(-30, 50, 25);
  sun.castShadow = !!E.settings.shadows;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 160;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  s.add(sun); s.add(sun.target);
  E.sun = sun;
  E.scene = s;
  // прибрати старі ефекти й оверлеї
  E.fx.forEach(f => f.el && f.el.remove()); E.fx = [];
  return s;
}

export function updateCamera(dt, follow) {
  const c = E.cam;
  if ((c.locked || E.keys.has('Space')) && follow) c.target.lerp(follow, 1 - Math.pow(0.0001, dt));
  else if (!c.locked && !E.uiBlocking) {
    // вільна камера: рух від краю екрана або стрілками
    const m = 18, sp = 30 * dt * (E.settings.edgePan || 1); let dx = 0, dz = 0;
    if (E.mouse.x < m || E.keys.has('ArrowLeft')) dx -= sp;
    if (E.mouse.x > innerWidth - m || E.keys.has('ArrowRight')) dx += sp;
    if (E.mouse.y < m || E.keys.has('ArrowUp')) dz -= sp;
    if (E.mouse.y > innerHeight - m || E.keys.has('ArrowDown')) dz += sp;
    c.target.x += dx; c.target.z += dz;
  }
  if (c.bounds) {
    c.target.x = THREE.MathUtils.clamp(c.target.x, -c.bounds.x, c.bounds.x);
    c.target.z = THREE.MathUtils.clamp(c.target.z, -c.bounds.z, c.bounds.z);
  }
  const d = c.dist * c.zoom;
  E.camera.position.set(c.target.x, c.target.y + Math.sin(c.pitch) * d, c.target.z + Math.cos(c.pitch) * d);
  if (c.shake > 0) {
    c.shake = Math.max(0, c.shake - dt * 2.5);
    E.camera.position.x += (Math.random() - 0.5) * c.shake; E.camera.position.y += (Math.random() - 0.5) * c.shake;
  }
  E.camera.lookAt(c.target);
  // тінь іде за камерою
  if (E.sun) {
    E.sun.target.position.copy(c.target);
    E.sun.position.set(c.target.x - 30, 50, c.target.z + 25);
  }
  updateMouseGround();
}
// точка під курсором на землі
export function updateMouseGround() {
  if (!E.camera) return;
  E.mouse.nx = (E.mouse.x / innerWidth) * 2 - 1;
  E.mouse.ny = -(E.mouse.y / innerHeight) * 2 + 1;
  E.camera.updateMatrixWorld();
  ray.setFromCamera({ x: E.mouse.nx, y: E.mouse.ny }, E.camera);
  ray.ray.intersectPlane(groundPlane, E.mouse.ground);
}

// ---------- проєкція 3D -> екран ----------
const pv = new THREE.Vector3();
export function toScreen(v, yOff = 0) {
  pv.set(v.x, v.y + yOff, v.z).project(E.camera);
  return { x: (pv.x + 1) / 2 * innerWidth, y: (1 - pv.y) / 2 * innerHeight, vis: pv.z < 1 && pv.z > -1 };
}

// ---------- ефекти ----------
const decalGeo = {
  ring: new THREE.RingGeometry(0.86, 1, 48),
  disc: new THREE.CircleGeometry(1, 48)
};
decalGeo.ring.rotateX(-Math.PI / 2); decalGeo.disc.rotateX(-Math.PI / 2);

function decalMat(color, opacity) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: false });
}

// Кругла зона на землі. grow — зона заповнюється до моменту удару (попередження)
export function circleFx(pos, radius, color, dur, opt = {}) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(decalGeo.ring, decalMat(color, 0.9));
  const disc = new THREE.Mesh(decalGeo.disc, decalMat(color, opt.fill || 0.25));
  g.add(ring, disc); g.scale.setScalar(radius); g.position.set(pos.x, 0.07, pos.z);
  E.scene.add(g);
  const f = { t: 0, dur, update(dt) {
    this.t += dt; const k = this.t / dur;
    if (opt.grow) { disc.scale.setScalar(Math.min(1, k)); disc.material.opacity = 0.35; }
    else { ring.material.opacity = 0.9 * (1 - k); disc.material.opacity = (opt.fill || 0.25) * (1 - k); g.scale.setScalar(radius * (1 + k * (opt.expand || 0))); }
    return this.t < dur;
  }, dispose() { E.scene.remove(g); ring.material.dispose(); disc.material.dispose(); } };
  E.fx.push(f); return f;
}

// Конус (сектор) на землі
export function coneFx(pos, dirAngle, radius, angleDeg, color, dur, opt = {}) {
  const a = THREE.MathUtils.degToRad(angleDeg);
  const geo = new THREE.CircleGeometry(radius, 32, -a / 2, a);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, decalMat(color, opt.opacity || 0.45));
  m.position.set(pos.x, 0.08, pos.z);
  m.rotation.y = dirAngle - Math.PI / 2;
  E.scene.add(m);
  const f = { t: 0, update(dt) { this.t += dt; m.material.opacity = (opt.opacity || 0.45) * (1 - this.t / dur); return this.t < dur; },
    dispose() { E.scene.remove(m); geo.dispose(); m.material.dispose(); } };
  E.fx.push(f); return f;
}

// Дуга удару мечем
export function slashFx(pos, angle, radius, color = 0xffffff) {
  const geo = new THREE.RingGeometry(radius * 0.55, radius, 24, 1, -0.9, 1.8);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  m.position.set(pos.x, 0.9, pos.z); m.rotation.y = angle - Math.PI / 2;
  E.scene.add(m);
  const f = { t: 0, update(dt) { this.t += dt; m.material.opacity = 0.8 * (1 - this.t / 0.25); m.rotation.y += dt * 4; return this.t < 0.25; },
    dispose() { E.scene.remove(m); geo.dispose(); m.material.dispose(); } };
  E.fx.push(f);
}

// Частинки-вибух
const partGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
export function burstFx(pos, color, n = 12, speed = 4, life = 0.7, y = 0.8) {
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
  const ps = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(partGeo, mat);
    m.position.set(pos.x, (pos.y || 0) + y, pos.z);
    const a = Math.random() * Math.PI * 2, u = Math.random();
    m.userData.v = new THREE.Vector3(Math.cos(a) * speed * (0.4 + u), speed * (0.5 + Math.random()), Math.sin(a) * speed * (0.4 + u));
    E.scene.add(m); ps.push(m);
  }
  const f = { t: 0, update(dt) {
    this.t += dt;
    for (const m of ps) { m.userData.v.y -= 12 * dt; m.position.addScaledVector(m.userData.v, dt); if (m.position.y < 0.05) { m.position.y = 0.05; m.userData.v.multiplyScalar(0.5); } m.rotation.x += dt * 5; }
    mat.opacity = 1 - this.t / life; return this.t < life;
  }, dispose() { ps.forEach(m => E.scene.remove(m)); mat.dispose(); } };
  E.fx.push(f);
}

// Снаряд, що летить до цілі (unit або точка). onHit викликається при влучанні
const projGeo = new THREE.SphereGeometry(0.18, 10, 8);
export function projectileFx(from, target, color, speed, onHit, size = 1) {
  const mat = new THREE.MeshBasicMaterial({ color });
  const m = new THREE.Mesh(projGeo, mat); m.scale.setScalar(size);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.setScalar(1.2 * size); m.add(glow);
  m.position.copy(from);
  E.scene.add(m);
  const f = { update(dt) {
    const tp = target.pos ? target.pos : target;
    const ty = target.pos ? (target.hitY || 0.9) : 0.3;
    const d = new THREE.Vector3(tp.x - m.position.x, ty - m.position.y, tp.z - m.position.z);
    const L = d.length();
    if (L < speed * dt + 0.2 || (target.dead && target.pos)) { if (!target.dead) onHit && onHit(); burstFx(m.position, color, 6, 2, 0.35, 0); return false; }
    m.position.addScaledVector(d, speed * dt / L);
    return true;
  }, dispose() { E.scene.remove(m); mat.dispose(); glow.material.dispose(); } };
  E.fx.push(f);
}

let _glow = null;
export function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  _glow = new THREE.CanvasTexture(c); return _glow;
}

// Плаваючий текст (цифри урону, +золото)
export function floatText(pos, text, cls = '', yOff = 2.0) {
  if (!E.settings.dmgNumbers && /dmg/.test(cls)) return;
  const el = document.createElement('div');
  el.className = 'ftext ' + cls; el.textContent = text;
  E.overlay.appendChild(el);
  const jitter = (Math.random() - 0.5) * 30;
  const f = { t: 0, el, update(dt) {
    this.t += dt; const s = toScreen(pos, yOff);
    el.style.transform = `translate(${s.x + jitter}px, ${s.y - this.t * 60}px) translate(-50%,-50%) scale(${this.t < 0.1 ? 1.3 : 1})`;
    el.style.opacity = this.t > 0.6 ? 1 - (this.t - 0.6) / 0.5 : 1;
    return this.t < 1.1;
  }, dispose() { el.remove(); } };
  E.fx.push(f);
}

export function updateFx(dt) {
  for (let i = E.fx.length - 1; i >= 0; i--) {
    const f = E.fx[i];
    if (!f.update(dt)) { f.dispose(); E.fx.splice(i, 1); }
  }
}

export function render() { E.renderer.render(E.scene, E.camera); }
