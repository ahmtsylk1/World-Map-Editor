// Prosedürel Adem Objeleri + Normal Map & Atmosfer Patch + Prefab Setleri + Işık Havuzu + Özel .glb yükleyici
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { tex, thatchTexture, rockTexture } from './textures.js';
import { patch } from './shared.js';

export const PROP_CATALOG = [
  { id: 'asya_evi',      cat: 'Yapılar',          label: 'Asya Evi' },
  { id: 'koy_evi',       cat: 'Yapılar',          label: 'Saz Çatılı Köy Evi' },
  { id: 'pagoda',        cat: 'Yapılar',          label: 'Pagoda Kulesi' },
  { id: 'gozcu_kulesi',  cat: 'Yapılar',          label: 'Gözcü Kulesi' },
  { id: 'sur_duvari',    cat: 'Yapılar',          label: 'Taş Sur Duvarı' },
  { id: 'sur_kapisi',    cat: 'Yapılar',          label: 'Sur Kapı Kulesi' },
  { id: 'stupa',         cat: 'Yapılar',          label: 'Taş Stupa' },
  { id: 'harabe_sutun',  cat: 'Yapılar',          label: 'Harabe Taş Sütun' },
  { id: 'torii',         cat: 'Yapılar',          label: 'Torii Kapısı' },

  { id: 'cadir',         cat: 'Kamp & Yerleşim',  label: 'Kamp Çadırı' },
  { id: 'cadir_kirmizi', cat: 'Kamp & Yerleşim',  label: 'Kırmızı Çadır' },
  { id: 'barikat',       cat: 'Kamp & Yerleşim',  label: 'Kazık Barikat' },
  { id: 'ates',          cat: 'Kamp & Yerleşim',  label: 'Kamp Ateşi' },
  { id: 'sancak',        cat: 'Kamp & Yerleşim',  label: 'Kırmızı Sancak' },
  { id: 'iskele',        cat: 'Kamp & Yerleşim',  label: 'Ahşap İskele' },

  { id: 'kaya',          cat: 'Doğa & Dekor',     label: 'Doğal Kaya' },
  { id: 'kaya_volkan',   cat: 'Doğa & Dekor',     label: 'Volkanik Kaya' },
  { id: 'kaya_yosun',    cat: 'Doğa & Dekor',     label: 'Yosunlu Kaya' },
  { id: 'kaktus',        cat: 'Doğa & Dekor',     label: 'Çöl Kaktüsü' },
  { id: 'sazlik',        cat: 'Doğa & Dekor',     label: 'Bataklık Sazlığı' },
  { id: 'kristal',       cat: 'Doğa & Dekor',     label: 'Kristal Kümesi' },
  { id: 'tas_fener',     cat: 'Doğa & Dekor',     label: 'Taş Fener' },
  { id: 'kopru_ahsap',   cat: 'Yapılar',          label: 'Ahşap Köprü' },
  { id: 'kopru_tas',     cat: 'Yapılar',          label: 'Taş Kemer Köprü' },

  { id: 'gemi_yelken',   cat: 'Deniz',            label: 'Yelkenli Gemi' },
  { id: 'kayik',         cat: 'Deniz',            label: 'Kayık' },
];

export const PROP_PREFABS = [
  {
    id: 'prefab_kamp',
    label: 'Savaşçı Kampı',
    items: [
      { type: 'ates', dx: 0, dz: 0, ry: 0, s: 1 },
      { type: 'cadir', dx: -8, dz: -5, ry: 35, s: 1 },
      { type: 'cadir_kirmizi', dx: 7, dz: -6, ry: -40, s: 1.05 },
      { type: 'cadir', dx: 0, dz: -11, ry: 0, s: 0.95 },
      { type: 'barikat', dx: -9, dz: 7, ry: 25, s: 1 },
      { type: 'barikat', dx: 9, dz: 7, ry: -25, s: 1 },
      { type: 'sancak', dx: -4, dz: -10, ry: 15, s: 1 },
    ],
  },
  {
    id: 'prefab_koy',
    label: 'Küçük Köy',
    items: [
      { type: 'asya_evi', dx: 0, dz: -8, ry: 0, s: 1 },
      { type: 'koy_evi', dx: -14, dz: 4, ry: 65, s: 1 },
      { type: 'koy_evi', dx: 14, dz: 5, ry: -70, s: 0.95 },
      { type: 'tas_fener', dx: -4, dz: 2, ry: 0, s: 1 },
      { type: 'tas_fener', dx: 4, dz: 2, ry: 0, s: 1 },
      { type: 'sancak', dx: 0, dz: 10, ry: 0, s: 1 },
    ],
  },
  {
    id: 'prefab_tapinak',
    label: 'Tapınak Girişi',
    items: [
      { type: 'torii', dx: 0, dz: 12, ry: 0, s: 1.05 },
      { type: 'stupa', dx: 0, dz: -8, ry: 0, s: 1.15 },
      { type: 'tas_fener', dx: -5, dz: 4, ry: 0, s: 1 },
      { type: 'tas_fener', dx: 5, dz: 4, ry: 0, s: 1 },
      { type: 'harabe_sutun', dx: -10, dz: -3, ry: 0, s: 1 },
      { type: 'harabe_sutun', dx: 10, dz: -3, ry: 0, s: 1 },
    ],
  },
  {
    id: 'prefab_liman',
    label: 'Ahşap Liman',
    items: [
      { type: 'iskele', dx: 0, dz: 0, ry: 0, s: 1 },
      { type: 'gemi_yelken', dx: 9, dz: 4, ry: 12, s: 1 },
      { type: 'kayik', dx: -7, dz: 5, ry: -35, s: 1 },
      { type: 'tas_fener', dx: -2, dz: -7, ry: 0, s: 1 },
    ],
  },
];

export function createPropMaterials(im) {
  const mk = (name, img, normalImg, color = '#ffffff', opts = {}) => {
    const map = img ? tex(img, { flip: true }) : null;
    if (map && (opts.repX || opts.repY)) map.repeat.set(opts.repX || 1, opts.repY || 1);
    const nMap = normalImg ? tex(normalImg, { srgb: false, flip: true }) : null;
    if (nMap && (opts.repX || opts.repY)) nMap.repeat.set(opts.repX || 1, opts.repY || 1);
    const matOpts = { color, map, ...(nMap ? { normalMap: nMap, normalScale: new THREE.Vector2(opts.nScale ?? 0.85, opts.nScale ?? 0.85) } : {}), ...opts.mat };
    return patch(new THREE.MeshLambertMaterial(matOpts), {
      key: `wme-prop-${name}`,
      snow: opts.snow !== false,
      emissive: opts.emissive || null,
    });
  };

  const thatchTex = thatchTexture();
  const rockTex = rockTexture();

  const patchPlain = (name, m, opts = {}) => patch(m, {
    key: `wme-prop-${name}`,
    snow: opts.snow !== false,
    emissive: opts.emissive || null,
  });

  return {
    plaster: mk('plaster', im.Plaster, im.Plaster_N, '#efe6d6'),
    brick: mk('brick', im.UnevenBrick, im.UnevenBrick_N, '#a8a299'),
    brickRed: mk('brickRed', im.Brick, im.Brick_N, '#b88a78'),
    stoneLight: mk('stoneLight', im.RockTrim, im.RockTrim_N, '#c8c2b7'),
    stoneDark: mk('stoneDark', im.UnevenBrick, im.UnevenBrick_N, '#5d5857'),
    stoneVolc: patchPlain('stoneVolc', new THREE.MeshLambertMaterial({ color: '#3b3636', map: rockTex })),
    stoneMoss: patchPlain('stoneMoss', new THREE.MeshLambertMaterial({ color: '#6b7760', map: rockTex })),
    woodDark: mk('woodDark', im.WoodTrim, im.WoodTrim_N, '#5a3a26'),
    woodWarm: mk('woodWarm', im.WoodTrim, im.WoodTrim_N, '#8f623d'),
    tileSlate: mk('tileSlate', im.RoundTiles, im.RoundTiles_N, '#4f5761'),
    tileRed: mk('tileRed', im.RoundTiles, im.RoundTiles_N, '#8c3a2c'),
    thatch: patchPlain('thatch', new THREE.MeshLambertMaterial({ color: '#d4be8d', map: thatchTex })),
    metal: mk('metal', im.MetalOrnaments, null, '#d9c38c', { nScale: 0.6 }),
    vine: patchPlain('vine', new THREE.MeshLambertMaterial({
      map: tex(im.Vine, { flip: true }),
      alphaTest: 0.4,
      side: THREE.DoubleSide,
      color: '#9db87b',
    }), { snow: false }),
    toriiRed: patchPlain('toriiRed', new THREE.MeshLambertMaterial({ color: '#9c2620' })),
    clothCream: patchPlain('clothCream', new THREE.MeshLambertMaterial({ color: '#dfd3b7', side: THREE.DoubleSide })),
    clothRed: patchPlain('clothRed', new THREE.MeshLambertMaterial({ color: '#8f2924', side: THREE.DoubleSide })),
    sail: patchPlain('sail', new THREE.MeshLambertMaterial({ color: '#efe6d2', side: THREE.DoubleSide })),
    cactus: patchPlain('cactus', new THREE.MeshLambertMaterial({ color: '#4b7a38' }), { snow: false }),
    reed: patchPlain('reed', new THREE.MeshLambertMaterial({ color: '#5c6e32', side: THREE.DoubleSide }), { snow: false }),
    fire: patchPlain('fire', new THREE.MeshLambertMaterial({
      color: '#ff9630',
      emissive: '#ff6e14',
      emissiveIntensity: 1.5,
    }), { snow: false }),
    lanternGlow: patchPlain('lanternGlow', new THREE.MeshLambertMaterial({
      color: '#ffe4a0',
      emissive: '#ffc055',
      emissiveIntensity: 1.25,
    }), { snow: false }),
    crystal: patchPlain('crystal', new THREE.MeshStandardMaterial({
      color: '#45d4ff',
      emissive: '#1078a8',
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }), { snow: false }),
  };
}

// Paylaşılan geometri önbelleği — aynı tip yüzlerce objede bellek ve kurulum tasarrufu
const _geoCache = new Map();
function sharedBox(w, h, d) {
  const k = `b:${w}:${h}:${d}`;
  let g = _geoCache.get(k);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    g.userData.sharedGeo = true;
    _geoCache.set(k, g);
  }
  return g;
}
function sharedCyl(rt, rb, h, seg) {
  const k = `c:${rt}:${rb}:${h}:${seg}`;
  let g = _geoCache.get(k);
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.userData.sharedGeo = true;
    _geoCache.set(k, g);
  }
  return g;
}
function sharedCone(r, h, seg) {
  const k = `k:${r}:${h}:${seg}`;
  let g = _geoCache.get(k);
  if (!g) {
    g = new THREE.ConeGeometry(r, h, seg);
    g.userData.sharedGeo = true;
    _geoCache.set(k, g);
  }
  return g;
}

const addBox = (g, w, h, d, x, y, z, mat, rx = 0, ry = 0, rz = 0) => {
  const m = new THREE.Mesh(sharedBox(w, h, d), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
};

const addCyl = (g, rt, rb, h, seg, x, y, z, mat) => {
  const m = new THREE.Mesh(sharedCyl(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
};

const addCone = (g, r, h, seg, x, y, z, mat, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(sharedCone(r, h, seg), mat);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  if (sx !== 1 || sy !== 1 || sz !== 1) m.scale.set(sx, sy, sz);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
};

const addRock = (g, rad, x, y, z, mat, seed = 1) => {
  const k = `r:${rad}:${seed}`;
  let geo = _geoCache.get(k);
  if (!geo) {
    geo = new THREE.DodecahedronGeometry(rad, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = 0.78 + 0.34 * Math.sin(i * 1.9 + seed * 3.1);
      p.setXYZ(i, p.getX(i) * s * 1.18, p.getY(i) * s * 0.82, p.getZ(i) * s);
    }
    geo.computeVertexNormals();
    geo.userData.sharedGeo = true;
    _geoCache.set(k, geo);
  }
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
};

export const BATCHABLE_PROP_TYPES = new Set(['kaya', 'kaya_volkan', 'kaya_yosun']);

export function getBatchableGeoAndMat(type, mats) {
  let rad = 5.5, mat = mats.stoneLight, seed = 1, yOff = 2.6;
  if (type === 'kaya_volkan') { rad = 6.2; mat = mats.stoneVolc; seed = 4; yOff = 2.8; }
  else if (type === 'kaya_yosun') { rad = 4.6; mat = mats.stoneMoss; seed = 7; yOff = 2.1; }
  else if (type !== 'kaya') return null;

  const k = `r:${rad}:${seed}`;
  let geo = _geoCache.get(k);
  if (!geo) {
    geo = new THREE.DodecahedronGeometry(rad, 1);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = 0.78 + 0.34 * Math.sin(i * 1.9 + seed * 3.1);
      p.setXYZ(i, p.getX(i) * s * 1.18, p.getY(i) * s * 0.82, p.getZ(i) * s);
    }
    geo.computeVertexNormals();
    geo.userData.sharedGeo = true;
    _geoCache.set(k, geo);
  }
  return { geo, mat, yOff };
}

export function disposeObject3D(root) {
  if (!root) return;
  root.traverse((o) => {
    if (o.isMesh && o.geometry && !o.geometry.userData?.sharedGeo) {
      o.geometry.dispose();
    }
  });
}

// Sabit boyutlu PointLight havuzu — 100 kamp ateşi / fener eklense bile yalnızca 6 ışık çalışır!
export class LightPool {
  constructor(scene, maxLights = 6) {
    this.maxLights = maxLights;
    this.lights = [];
    for (let i = 0; i < maxLights; i++) {
      const pl = new THREE.PointLight('#ff9a40', 0, 40, 1.6);
      pl.visible = false;
      scene.add(pl);
      this.lights.push(pl);
    }
    this._cand = [];
  }

  update(camPos, objRecords, uTime, uNight) {
    const cands = this._cand;
    cands.length = 0;
    for (let i = 0; i < objRecords.length; i++) {
      const r = objRecords[i];
      if (!r.mesh.visible) continue;
      const em = r.mesh.userData.lightEmitter;
      if (!em) continue;
      if (em.nightOnly && uNight < 0.08) continue;
      const dx = r.mesh.position.x - camPos.x;
      const dy = r.mesh.position.y - camPos.y;
      const dz = r.mesh.position.z - camPos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 260 * 260) continue;
      cands.push({ r, em, d2 });
    }
    if (cands.length > this.maxLights) {
      cands.sort((a, b) => a.d2 - b.d2);
    }
    for (let i = 0; i < this.maxLights; i++) {
      const pl = this.lights[i];
      if (i < cands.length) {
        const { r, em } = cands[i];
        const p = r.mesh.position;
        const sc = r.mesh.scale.y || 1;
        pl.position.set(p.x, p.y + em.offsetY * sc, p.z);
        pl.color.setHex(em.color);
        const flicker = em.type === 'fire'
          ? 0.86 + 0.16 * Math.sin(uTime * 11.3 + p.x) + 0.08 * Math.sin(uTime * 21.7 + p.z)
          : Math.min(1, uNight * 1.35);
        pl.intensity = em.intensity * flicker;
        pl.distance = em.distance * Math.max(0.7, sc);
        pl.visible = true;
      } else {
        pl.visible = false;
      }
    }
  }
}

const gltfLoader = new GLTFLoader();
const customCache = new Map();

export async function createPropObject(type, mats, customModels = []) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  g.userData.propType = type;

  // Özel .glb modeli kontrolü
  if (type.startsWith('glb:')) {
    const file = type.slice(4);
    const meta = customModels.find((m) => m.file === file);
    if (!meta) return null;
    if (!customCache.has(meta.url)) {
      customCache.set(meta.url, gltfLoader.loadAsync(meta.url));
    }
    const gltf = await customCache.get(meta.url);
    const clone = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const sz = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(sz.x, sz.y, sz.z, 0.01);
    const scale = maxDim > 25 || maxDim < 1.5 ? 10 / maxDim : 1;
    clone.scale.setScalar(scale);
    box.setFromObject(clone);
    clone.position.y -= box.min.y;
    clone.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = o.receiveShadow = true;
        if (o.geometry) o.geometry.userData.sharedGeo = true; // gltf cache'i koru
      }
    });
    g.add(clone);
    return g;
  }

  switch (type) {
    case 'asya_evi': {
      addBox(g, 11, 1.2, 8.2, 0, 0.6, 0, mats.brick);
      addBox(g, 10.4, 4.6, 7.6, 0, 3.5, 0, mats.plaster);
      addBox(g, 10.8, 0.4, 8.0, 0, 5.8, 0, mats.woodDark);
      addCone(g, 8.5, 3.8, 4, 0, 7.7, 0, mats.tileSlate, 0, Math.PI / 4, 0, 1.18, 1, 0.92);
      addBox(g, 2.1, 2.8, 0.25, 0, 2.6, 3.85, mats.woodDark);
      addBox(g, 1.1, 0.35, 0.12, 0, 4.2, 3.9, mats.metal);
      break;
    }
    case 'koy_evi': {
      addBox(g, 9.2, 0.8, 6.4, 0, 0.4, 0, mats.stoneLight);
      addBox(g, 8.6, 3.6, 5.8, 0, 2.6, 0, mats.plaster);
      addCone(g, 7.2, 4.2, 4, 0, 6.3, 0, mats.thatch, 0, Math.PI / 4, 0, 1.15, 1, 0.86);
      addBox(g, 1.6, 2.2, 0.2, 0, 1.9, 2.95, mats.woodDark);
      break;
    }
    case 'pagoda': {
      addBox(g, 9.2, 1.6, 9.2, 0, 0.8, 0, mats.brickRed);
      let y = 1.6;
      for (let i = 0; i < 4; i++) {
        const w = 7.4 - i * 1.25;
        const h = 4.2 - i * 0.35;
        addBox(g, w, h, w, 0, y + h / 2, 0, i % 2 ? mats.toriiRed : mats.plaster);
        addCone(g, w * 0.98, 2.1, 4, 0, y + h + 0.65, 0, mats.tileSlate, 0, Math.PI / 4, 0);
        addBox(g, w * 1.02, 0.22, w * 1.02, 0, y + h - 0.1, 0, mats.metal);
        y += h + 0.9;
      }
      addCyl(g, 0.12, 0.32, 4.2, 8, 0, y + 2.4, 0, mats.metal);
      break;
    }
    case 'gozcu_kulesi': {
      for (const sx of [-2.4, 2.4]) for (const sz of [-2.4, 2.4]) addBox(g, 0.65, 11.5, 0.65, sx, 5.75, sz, mats.woodDark);
      addBox(g, 6.4, 0.6, 6.4, 0, 8.2, 0, mats.woodWarm);
      addBox(g, 6.4, 1.2, 0.4, 0, 9.1, 3.0, mats.woodDark);
      addBox(g, 6.4, 1.2, 0.4, 0, 9.1, -3.0, mats.woodDark);
      addBox(g, 0.4, 1.2, 6.4, 3.0, 9.1, 0, mats.woodDark);
      addBox(g, 0.4, 1.2, 6.4, -3.0, 9.1, 0, mats.woodDark);
      addCone(g, 5.6, 2.8, 4, 0, 12.6, 0, mats.tileRed, 0, Math.PI / 4, 0);
      break;
    }
    case 'sur_duvari': {
      addBox(g, 20, 8.5, 3.8, 0, 4.25, 0, mats.brick);
      addBox(g, 20.4, 0.9, 4.5, 0, 8.75, 0, mats.stoneLight);
      for (let x = -8; x <= 8; x += 4) addBox(g, 2.2, 1.4, 0.8, x, 9.9, 1.85, mats.stoneLight);
      break;
    }
    case 'sur_kapisi': {
      addBox(g, 6.5, 9.2, 7.2, -6.5, 4.6, 0, mats.brick);
      addBox(g, 6.5, 9.2, 7.2, 6.5, 4.6, 0, mats.brick);
      addBox(g, 19.5, 3.6, 7.4, 0, 8.2, 0, mats.brickRed);
      addBox(g, 14.5, 4.0, 5.8, 0, 11.8, 0, mats.toriiRed);
      addBox(g, 4.0, 1.1, 0.25, 0, 8.2, 3.82, mats.metal);
      addCone(g, 12.5, 3.8, 4, 0, 15.2, 0, mats.tileRed, 0, Math.PI / 4, 0, 1.2, 1, 0.68);
      break;
    }
    case 'stupa': {
      addBox(g, 5.4, 3.6, 5.4, 0, 1.8, 0, mats.stoneLight);
      addBox(g, 3.8, 4.8, 3.8, 0, 5.8, 0, mats.stoneLight);
      addBox(g, 4.1, 0.3, 4.1, 0, 3.7, 0, mats.metal);
      addCone(g, 2.8, 6.8, 4, 0, 11.4, 0, mats.stoneLight, 0, Math.PI / 4, 0);
      break;
    }
    case 'harabe_sutun': {
      addBox(g, 3.2, 1.0, 3.2, 0, 0.5, 0, mats.stoneLight);
      addCyl(g, 0.95, 1.15, 8.8, 10, 0, 5.2, 0, mats.brick);
      addBox(g, 3.0, 0.85, 3.0, 0, 9.8, 0, mats.stoneLight);
      // Sarmaşık şeridi
      addBox(g, 2.25, 4.2, 0.06, 0.2, 4.6, 1.08, mats.vine, 0, 0.15, 0);
      addBox(g, 0.06, 3.6, 2.25, 1.08, 3.2, -0.1, mats.vine, 0, 0.1, 0);
      break;
    }
    case 'torii': {
      addCyl(g, 0.48, 0.58, 9.2, 10, -4.0, 4.6, 0, mats.toriiRed);
      addCyl(g, 0.48, 0.58, 9.2, 10, 4.0, 4.6, 0, mats.toriiRed);
      addCyl(g, 0.62, 0.68, 0.9, 10, -4.0, 0.45, 0, mats.stoneDark);
      addCyl(g, 0.62, 0.68, 0.9, 10, 4.0, 0.45, 0, mats.stoneDark);
      addBox(g, 11.6, 0.85, 0.95, 0, 9.0, 0, mats.toriiRed);
      addBox(g, 13.0, 0.55, 1.25, 0, 9.65, 0, mats.woodDark);
      addBox(g, 10.2, 0.65, 0.55, 0, 7.2, 0, mats.toriiRed);
      addBox(g, 1.1, 1.35, 0.35, 0, 8.1, 0, mats.metal);
      break;
    }
    case 'cadir':
    case 'cadir_kirmizi': {
      const m = type === 'cadir_kirmizi' ? mats.clothRed : mats.clothCream;
      addCone(g, 4.2, 4.4, 4, 0, 2.2, 0, m, 0, Math.PI / 4, 0);
      addBox(g, 0.25, 4.8, 0.25, 0, 2.4, 0, mats.woodDark);
      break;
    }
    case 'barikat': {
      for (let x = -4.5; x <= 4.5; x += 0.9) {
        const s = addCone(g, 0.28, 3.4, 6, x, 1.4, (x % 2 ? 0.15 : -0.15), mats.woodDark, 0.22, 0, 0);
        s.castShadow = true;
      }
      addBox(g, 10.0, 0.4, 0.35, 0, 1.1, 0, mats.woodWarm);
      break;
    }
    case 'ates': {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        addRock(g, 0.45, Math.cos(a) * 1.4, 0.25, Math.sin(a) * 1.4, mats.stoneDark, i);
      }
      addBox(g, 2.2, 0.32, 0.32, 0, 0.3, 0, mats.woodDark, 0, 0.5, 0.2);
      addBox(g, 2.2, 0.32, 0.32, 0, 0.3, 0, mats.woodDark, 0, -0.5, -0.2);
      addCone(g, 0.95, 2.2, 7, 0, 1.25, 0, mats.fire);
      g.userData.lightEmitter = { type: 'fire', offsetY: 2.2, color: 0xff7b24, intensity: 85, distance: 46, nightOnly: false };
      break;
    }
    case 'sancak': {
      addCyl(g, 0.12, 0.16, 8.2, 8, 0, 4.1, 0, mats.woodDark);
      addBox(g, 2.2, 0.15, 0.15, 1.0, 7.6, 0, mats.metal);
      addBox(g, 1.9, 3.8, 0.08, 1.0, 5.65, 0, mats.clothRed);
      break;
    }
    case 'iskele': {
      addBox(g, 4.6, 0.4, 18, 0, 1.4, 0, mats.woodWarm);
      for (const sx of [-1.9, 1.9]) for (let z = -8; z <= 8; z += 4) addCyl(g, 0.22, 0.25, 6.2, 8, sx, -0.6, z, mats.woodDark);
      break;
    }
    case 'kaya': addRock(g, 5.5, 0, 2.6, 0, mats.stoneLight, 1); break;
    case 'kaya_volkan': addRock(g, 6.2, 0, 2.8, 0, mats.stoneVolc, 4); break;
    case 'kaya_yosun': addRock(g, 4.6, 0, 2.1, 0, mats.stoneMoss, 7); break;
    case 'kaktus': {
      addCyl(g, 0.38, 0.45, 4.6, 8, 0, 2.3, 0, mats.cactus);
      addCyl(g, 0.28, 0.32, 1.8, 8, 0.95, 2.9, 0, mats.cactus);
      addBox(g, 1.0, 0.48, 0.48, 0.52, 2.15, 0, mats.cactus);
      addCyl(g, 0.24, 0.28, 1.4, 8, -0.88, 2.5, 0, mats.cactus);
      addBox(g, 0.9, 0.44, 0.44, -0.46, 1.95, 0, mats.cactus);
      break;
    }
    case 'sazlik': {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const h = 2.1 + (i % 3) * 0.65;
        const stalk = addCyl(g, 0.04, 0.06, h, 5, Math.cos(a) * 0.65, h * 0.48, Math.sin(a) * 0.65, mats.reed);
        stalk.rotation.set((i % 2 ? 0.14 : -0.1), a, (i % 3 ? -0.12 : 0.12));
        if (i % 2 === 0) {
          const tip = addCyl(g, 0.09, 0.09, 0.42, 6, Math.cos(a) * 0.72, h * 0.92, Math.sin(a) * 0.72, mats.woodDark);
          tip.castShadow = false;
        }
      }
      break;
    }
    case 'kopru_ahsap': {
      addBox(g, 18.5, 0.55, 5.4, 0, 2.2, 0, mats.woodWarm);
      addBox(g, 18.5, 0.28, 0.28, 0, 3.25, 2.55, mats.woodDark);
      addBox(g, 18.5, 0.28, 0.28, 0, 3.25, -2.55, mats.woodDark);
      for (const x of [-8.2, -4.1, 0, 4.1, 8.2]) {
        for (const z of [-2.45, 2.45]) {
          addCyl(g, 0.22, 0.26, 4.8, 8, x, 0.95, z, mats.woodDark);
        }
      }
      addBox(g, 4.2, 0.35, 5.4, -10.8, 1.35, 0, mats.woodWarm, 0, 0, 0.34);
      addBox(g, 4.2, 0.35, 5.4, 10.8, 1.35, 0, mats.woodWarm, 0, 0, -0.34);
      break;
    }
    case 'kopru_tas': {
      addBox(g, 20.0, 1.1, 6.2, 0, 2.8, 0, mats.stoneLight);
      addBox(g, 20.0, 1.25, 0.65, 0, 3.85, 2.85, mats.brick);
      addBox(g, 20.0, 1.25, 0.65, 0, 3.85, -2.85, mats.brick);
      addBox(g, 4.2, 4.4, 6.4, -7.8, 0.85, 0, mats.brick);
      addBox(g, 4.2, 4.4, 6.4, 7.8, 0.85, 0, mats.brick);
      addBox(g, 4.8, 0.65, 6.2, -11.8, 1.85, 0, mats.stoneLight, 0, 0, 0.36);
      addBox(g, 4.8, 0.65, 6.2, 11.8, 1.85, 0, mats.stoneLight, 0, 0, -0.36);
      break;
    }
    case 'kristal': {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const h = 3.5 + (i % 3) * 1.8;
        addCone(g, 0.65 + (i % 2) * 0.25, h, 5, Math.cos(a) * 1.1, h * 0.45, Math.sin(a) * 1.1, mats.crystal, (i % 2 ? 0.2 : -0.18), a, (i % 3 ? 0.14 : -0.18));
      }
      break;
    }
    case 'tas_fener': {
      addBox(g, 1.6, 0.4, 1.6, 0, 0.2, 0, mats.stoneLight);
      addCyl(g, 0.36, 0.45, 2.4, 6, 0, 1.6, 0, mats.stoneLight);
      addBox(g, 1.0, 0.9, 1.0, 0, 3.2, 0, mats.lanternGlow);
      addCone(g, 1.5, 1.0, 4, 0, 4.15, 0, mats.stoneDark, 0, Math.PI / 4, 0);
      g.userData.lightEmitter = { type: 'lantern', offsetY: 3.3, color: 0xffc86b, intensity: 40, distance: 26, nightOnly: true };
      break;
    }
    case 'gemi_yelken': {
      addBox(g, 4.4, 2.4, 13.5, 0, 0.8, 0, mats.woodDark);
      addCone(g, 3.1, 4.2, 4, 0, 0.9, 8.2, mats.woodDark, Math.PI / 2, Math.PI / 4, 0, 1, 1, 0.55);
      addCyl(g, 0.2, 0.28, 12.5, 8, 0, 6.8, 0.6, mats.woodDark);
      addBox(g, 7.6, 6.2, 0.14, 0, 8.2, 0.9, mats.sail);
      break;
    }
    case 'kayik': {
      addBox(g, 2.1, 0.85, 5.8, 0, 0.2, 0, mats.woodWarm);
      addBox(g, 1.9, 0.16, 0.45, 0, 0.55, 0.4, mats.woodDark);
      addBox(g, 1.9, 0.16, 0.45, 0, 0.55, -0.6, mats.woodDark);
      break;
    }
    default: return null;
  }
  return g;
}
