// Завантаження й підготовка 3D-асетів: GLTF (KayKit), FBX (персонажі, монстри), інстансинг, іконки.
/* global THREE */
const gltfLoader = new THREE.GLTFLoader();
const fbxLoader = new THREE.FBXLoader();
const cache = new Map();          // path -> Promise<{ scene, animations, ... }>
export const DATA = {};           // JSON-дані гри

const ROOT = 'assets/';

export async function loadData() {
  const names = ['heroes', 'mobs', 'items', 'loot', 'map_bridge'];
  await Promise.all(names.map(async n => { DATA[n] = await (await fetch('data/' + n + '.json?v=0.3.0-mxfzpg41')).json(); }));
  // зручні індекси
  DATA.summoners = DATA.heroes.summoners; delete DATA.heroes.summoners; delete DATA.heroes._comment; delete DATA.mobs._comment;
  for (const id in DATA.heroes) DATA.heroes[id].id = id;
  DATA.mat = Object.fromEntries(DATA.items.materials.map(m => [m.id, m]));
  DATA.base = Object.fromEntries(DATA.items.bases.map(b => [b.id, b]));
  DATA.rarity = Object.fromEntries(DATA.items.rarities.map((r, i) => [r.id, { ...r, index: i }]));
  DATA.cons = Object.fromEntries(DATA.items.consumables.map(c => [c.id, c]));
}

function isFbx(path) { return /^(chars|mobs)\//.test(path); }
const isGlb = path => /\.glb$/.test(path);
export const isSkinned = path => isFbx(path) || isGlb(path);

export function load(path) {
  if (cache.has(path)) return cache.get(path);
  const p = isFbx(path)
    ? fbxLoader.loadAsync(ROOT + path + '.fbx').then(o => prepFbx(o, path))
    : isGlb(path)
      ? Promise.all([gltfLoader.loadAsync(ROOT + path), loadRig()]).then(([g, rig]) => prepGlbChar(g, path, rig))
      : gltfLoader.loadAsync(ROOT + path + '.gltf').then(g => prepGltf(g));
  cache.set(path, p);
  return p;
}

// Спільні анімації KayKit (Rig_Medium): одні кліпи для всіх скелетів і пригодників
let rigP = null;
export function loadRig() {
  if (!rigP) rigP = Promise.all(['General', 'MovementBasic'].map(n => gltfLoader.loadAsync(ROOT + 'kk/rig/Rig_Medium_' + n + '.glb'))).then(gs => {
    const clips = {};
    for (const g of gs) for (const a of g.animations) {
      // корінь не рухаємо: прибираємо зміщення root/hips по XZ, щоб юніт не «їхав» з анімацією
      a.tracks = a.tracks.filter(t => !/^root\.position/.test(t.name));
      clips[a.name.toLowerCase()] = a;
    }
    return clips;
  });
  return rigP;
}

function prepGlbChar(g, path, rigClips) {
  const scene = g.scene;
  scene.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
      const m = o.material;
      if (m && m.isMeshStandardMaterial) { m.metalness = 0; m.roughness = 1; }
    }
  });
  const box = new THREE.Box3().setFromObject(scene);
  return { scene, animations: g.animations, clips: rigClips, box, height: box.max.y - box.min.y, minY: box.min.y, path, rig: 'kk' };
}

export function loadMany(paths, onProgress) {
  let done = 0;
  return Promise.all(paths.map(p => load(p).catch(e => { console.warn('asset fail', p, e); return null; })
    .then(r => { done++; onProgress && onProgress(done / paths.length, p); return r; })));
}

function prepGltf(g) {
  const scene = g.scene;
  scene.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true;
      if (o.material) { o.material.side = THREE.FrontSide; }
    }
  });
  return { scene, animations: g.animations || [] };
}

// FBXLoader робить окрему групу на кожен шматок граней одного матеріалу (сотні груп = сотні викликів малювання).
// Переставляємо трикутники так, щоб на кожен матеріал була рівно одна група.
function mergeGroups(geo) {
  const groups = geo.groups;
  if (!groups || groups.length <= 1) return;
  const mats = [...new Set(groups.map(g => g.materialIndex))].sort((a, b) => a - b);
  if (mats.length === groups.length) return;
  if (geo.index) return; // FBX-геометрія неіндексована; індексовану просто пропускаємо
  const order = [];
  for (const m of mats) for (const g of groups) if (g.materialIndex === m) for (let v = g.start; v < g.start + g.count; v++) order.push(v);
  for (const name in geo.attributes) {
    const a = geo.attributes[name], is = a.itemSize, src = a.array;
    const dst = new src.constructor(order.length * is);
    for (let i = 0; i < order.length; i++) for (let k = 0; k < is; k++) dst[i * is + k] = src[order[i] * is + k];
    geo.setAttribute(name, new THREE.BufferAttribute(dst, is, a.normalized));
  }
  geo.clearGroups();
  let start = 0;
  for (const m of mats) {
    let n = 0; for (const g of groups) if (g.materialIndex === m) n += g.count;
    geo.addGroup(start, n, m); start += n;
  }
}

function prepFbx(o, path) {
  o.traverse(c => {
    if (c.isMesh) {
      mergeGroups(c.geometry);
      c.castShadow = true; c.receiveShadow = false;
      const mats = [].concat(c.material).map(m => {
        // Phong з FBX блищить як пластик — робимо м'якше
        const n = new THREE.MeshLambertMaterial({ color: m.color, name: m.name, skinning: !!c.isSkinnedMesh, vertexColors: m.vertexColors });
        return n;
      });
      c.material = mats.length === 1 ? mats[0] : mats;
      c.frustumCulled = false;
    }
  });
  const box = new THREE.Box3().setFromObject(o);
  // кліпи: "SkeletonArmature|Skeleton_Attack" -> "attack"
  const clips = {};
  for (const a of o.animations) {
    let n = a.name.split('|').pop();
    n = n.replace(/^(Skeleton|Bat|Dragon|Slime|Frog|Rat|Snake|Spider|Wasp|Alien)_/, '');
    clips[n.toLowerCase()] = a;
  }
  return { scene: o, animations: o.animations, clips, box, height: box.max.y - box.min.y, minY: box.min.y, path };
}

// Клон статичної моделі (спільні геометрія й матеріали)
export async function instance(path, opt = {}) {
  const a = await load(path);
  const o = a.scene.clone(true);
  applyOpts(o, opt);
  return o;
}
export function instanceSync(asset, opt = {}) {
  const o = asset.scene.clone(true);
  applyOpts(o, opt);
  return o;
}
function applyOpts(o, opt) {
  if (opt.scale) o.scale.setScalar(opt.scale);
  if (opt.x !== undefined) o.position.set(opt.x, opt.y || 0, opt.z || 0);
  if (opt.ry) o.rotation.y = opt.ry;
  if (opt.tint) tint(o, opt.tint, opt.emissive);
  if (opt.noShadow) o.traverse(c => { if (c.isMesh) c.castShadow = false; });
}

// Перефарбувати (матеріали клонуються, щоб не зачепити інші копії)
export function tint(o, color, emissive) {
  const c = new THREE.Color(color);
  o.traverse(m => {
    if (!m.isMesh) return;
    const arr = [].concat(m.material).map(mt => {
      const n = mt.clone();
      if (n.map) { n.color = c.clone(); } else n.color.multiply(c).lerp(c, 0.35);
      if (emissive && n.emissive) n.emissive = new THREE.Color(emissive);
      return n;
    });
    m.material = Array.isArray(m.material) ? arr : arr[0];
  });
}

// Анімований персонаж: клон скелета + нормалізація висоти. Повертає { root, model, mixer, clips, scale }
export function character(asset, height) {
  const model = THREE.SkeletonUtils.clone(asset.scene);
  const s = height / asset.height;
  model.scale.setScalar(s);
  model.position.y = -asset.minY * s;
  const root = new THREE.Group();
  root.add(model);
  const mixer = new THREE.AnimationMixer(model);
  return { root, model, mixer, clips: asset.clips, scale: s };
}

// Інстансинг: багато копій однієї GLTF-моделі одним викликом малювання на меш.
// list: [{x,y,z,ry,s,sy}]
export function instanced(asset, list, opt = {}) {
  const group = new THREE.Group();
  if (!list.length) return group;
  asset.scene.updateMatrixWorld(true);
  const tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  asset.scene.traverse(m => {
    if (!m.isMesh) return;
    const im = new THREE.InstancedMesh(m.geometry, opt.material || m.material, list.length);
    im.castShadow = opt.castShadow !== undefined ? opt.castShadow : true;
    im.receiveShadow = true;
    im.frustumCulled = false; // r128: інстанси далеко від (0,0,0) інакше зникають
    list.forEach((t, i) => {
      e.set(0, t.ry || 0, 0); q.setFromEuler(e);
      const s = t.s || 1;
      sc.set(s, (t.sy || 1) * s, s);
      v.set(t.x, t.y || 0, t.z);
      tmp.compose(v, q, sc).multiply(m.matrixWorld);
      im.setMatrixAt(i, tmp);
    });
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
  });
  return group;
}

// ---------- 3D-іконки для інвентаря ----------
let iconRenderer = null, iconScene, iconCam;
const iconCache = new Map();
export async function icon(path, opt = {}) {
  const key = path + '|' + (opt.tint || '') + '|' + (opt.rot || '') + '|' + (opt.crop || '') + '|' + (opt.pose || '');
  if (iconCache.has(key)) return iconCache.get(key);
  if (!iconRenderer) {
    iconRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    iconRenderer.setSize(128, 128);
    iconRenderer.outputEncoding = THREE.sRGBEncoding;
    iconScene = new THREE.Scene();
    iconScene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
    const d = new THREE.DirectionalLight(0xffffff, 0.9); d.position.set(2, 3, 4); iconScene.add(d);
    iconCam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
  }
  const a = await load(path);
  const o = isSkinned(path) ? THREE.SkeletonUtils.clone(a.scene) : a.scene.clone(true);
  if (opt.tint) tint(o, opt.tint, opt.emissive);
  if (opt.pose && a.clips && a.clips[opt.pose]) { const mx = new THREE.AnimationMixer(o); mx.clipAction(a.clips[opt.pose]).play(); mx.update(opt.poseT || 0.3); }
  o.rotation.set(opt.rx || -0.35, opt.ry !== undefined ? opt.ry : 0.7, opt.rz || 0);
  const pivot = new THREE.Group(); pivot.add(o); iconScene.add(pivot);
  pivot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(pivot);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
  o.position.sub(c);
  if (opt.crop) o.position.y -= box.getSize(new THREE.Vector3()).y * opt.crop; // портрет: камера на голову
  iconCam.position.set(0, 0, size * (opt.dist || 1.9)); iconCam.lookAt(0, 0, 0);
  iconCam.near = size * 0.05; iconCam.far = size * 10; iconCam.updateProjectionMatrix();
  iconRenderer.render(iconScene, iconCam);
  const url = iconRenderer.domElement.toDataURL('image/png');
  iconScene.remove(pivot);
  iconCache.set(key, url);
  return url;
}
