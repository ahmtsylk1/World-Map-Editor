import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { U, HALF, N, makeNoiseTexture } from './engine/shared.js';
import { loadAll, tex, cobbleTexture, rockTexture } from './engine/textures.js';
import { Clock } from './engine/clock.js';
import {
  WorldData, BIOME_DEFS, SURFACE_DEFS, WATER_STYLES, PRESET_DEFS,
  packBinaryGzip, unpackBinaryAuto,
} from './engine/worldData.js';
import { Terrain } from './engine/terrain.js';
import { makeUnifiedWater } from './engine/water.js';
import { Trees, TREE_SPECIES } from './engine/trees.js';
import { Grass } from './engine/grass.js';
import { Sky, Weather, Birds } from './engine/env.js';
import { Post } from './engine/post.js';
import { PROP_CATALOG, PROP_PREFABS, createPropMaterials, LightPool } from './engine/props.js';
import { AmbientParticles } from './engine/particles.js';
import { SoundEngine } from './engine/audio.js';
import { generateSmartWorld } from './engine/worldGen.js';

import { BrushEngine, SCULPT_TOOLS, BIOME_COLOR_MAP } from './editor/brushes.js';
import { STAMP_DEFS } from './editor/erosion.js';
import { RegionManager } from './editor/regions.js';
import { Minimap } from './editor/minimap.js';
import { ObjectManager } from './editor/objectManager.js';
import { SplineManager } from './editor/splines.js';
import { PoiManager, POI_TYPES, poiTypeLabel } from './editor/pois.js';
import { WalkMode } from './editor/walkMode.js';
import { exportSceneGLB } from './editor/exporters.js';
import { exportFantasyMapPNG } from './editor/fantasyMap.js';
import { WorldTileManager } from './editor/worldTiles.js';
import { CityManager } from './editor/cityManager.js';
import { parseWatabouJSON } from './editor/cityGen.js';
import { escHtml } from './editor/dom.js';
import { t, getLang, toggleLang, applyI18nDOM, onLangChange } from './editor/i18n.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const tick = () => new Promise((r) => setTimeout(r, 0));

const SCULPT_ICONS = {
  raise: '▲', lower: '▼', flatten: '═', smooth: '~', mountain: '⛰',
  river: '≈', terrace: '▤', noise: '✦', erode: '💧', stamp: '🏔',
};

const SEA = [
  ['#6fa62f', '#96bf3f', '#b3b352', '#8fb340', '#6d9c35', 0.4, 0.93, 1, 0, 0],
  ['#66913a', '#8aa34a', '#bba95e', '#dba63c', '#4f8030', 1, 1, 0, 0, 0],
  ['#85893a', '#a0913f', '#b08a45', '#a88a4c', '#8a7a35', 0.12, 0.74, 0, 1, 0],
  ['#767a4c', '#87804f', '#8a7a52', '#8a7850', '#6e6a45', 0, -1, 0, 0, 1],
].map((s) => s.map((v) => (typeof v === 'string' ? new THREE.Color(v) : v)));

const QUALITY_PRESETS = {
  low:   { px: 1.0,  msaa: 0, ao: 0, bloom: 0, shadow: 1024, shadowR: 150, tree0: 28, tree1: 95,  cap0: 140, cap1: 650,  grass: 12000, grassR: 38, view: 1.05 },
  med:   { px: 1.0,  msaa: 0, ao: 0, bloom: 1, shadow: 2048, shadowR: 200, tree0: 42, tree1: 135, cap0: 260, cap1: 1200, grass: 36000, grassR: 54, view: 1.35 },
  high:  { px: 1.25, msaa: 0, ao: 0, bloom: 1, shadow: 2048, shadowR: 250, tree0: 62, tree1: 190, cap0: 380, cap1: 1800, grass: 64000, grassR: 72, view: 1.65 },
  ultra: { px: 1.5,  msaa: 4, ao: 0, bloom: 1, shadow: 4096, shadowR: 300, tree0: 84, tree1: 240, cap0: 520, cap1: 2400, grass: 90000, grassR: 88, view: 2.0  },
};

let Q = { ...QUALITY_PRESETS.med };
let currentQualityKey = 'med';

let toastTimer = null;
function toast(msg, ms = 2400) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

const fmtHour = (h) => {
  const hh = Math.floor(((h % 24) + 24) % 24);
  const mm = Math.floor((((h % 1) + 1) % 1) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

const syncLangPill = () => {
  const lang = getLang();
  const enEl = document.querySelector('#btn-lang .l-en');
  const trEl = document.querySelector('#btn-lang .l-tr');
  if (enEl) enEl.classList.toggle('aktif', lang === 'en');
  if (trEl) trEl.classList.toggle('aktif', lang === 'tr');
};

async function start() {
  applyI18nDOM();
  syncLangPill();

  const step = async (key, pct) => {
    $('#yuk-txt').textContent = t(key);
    const bar = $('#yuk-bar');
    if (bar) bar.style.width = `${pct}%`;
    await tick();
  };

  const canvas = $('#c');
  const R = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  R.toneMapping = THREE.NoToneMapping;
  R.outputColorSpace = THREE.LinearSRGBColorSpace;
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFShadowMap;

  await step('load.world', 22);
  const world = new WorldData().generate('ada', 1071, 10.0);

  await step('load.textures', 52);
  const im = await loadAll();
  U.tNoise.value = makeNoiseTexture();
  U.tGrass.value = tex(im.grass);
  U.tDirt.value = tex(im.dirt);
  U.tCobble.value = cobbleTexture();
  U.tRock.value = rockTexture();
  U.uWaterY.value = world.waterY;

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.5, 9500);
  cam.position.set(0, 520, 740);
  const controls = new OrbitControls(cam, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 12;
  controls.maxDistance = 2100;
  controls.target.set(0, 22, -20);

  const clock = new Clock({ hour: world.climate.hour, season: world.climate.season });
  clock.running = world.climate.dayCycle;

  await step('load.scene', 80);
  const terrain = new Terrain(world, scene, R);
  makeUnifiedWater(scene);
  const trees = new Trees(world, scene, im, R, Q);
  const grass = new Grass(scene);
  grass.setQuality(Q);
  const sky = new Sky(scene, Q, im);
  const weather = new Weather(scene);
  new Birds(scene, world);
  const post = new Post(R);

  const propMats = createPropMaterials(im);
  const lightPool = new LightPool(scene, 6);
  const particles = new AmbientParticles(scene, world);
  const sound = new SoundEngine();

  let dirtyForAutosave = false;
  let camGoal = null;
  const focusCam = (pos, target) => { camGoal = { p: pos, t: target, f: 0 }; };

  let objMgr = null;
  let poiMgr = null;
  let cityMgr = null;
  const brush = new BrushEngine(world, terrain, trees, (x0, z0, x1, z1) => {
    if (objMgr) objMgr.syncGroundInBox(x0, z0, x1, z1);
    if (poiMgr) poiMgr.syncGroundInBox(x0, z0, x1, z1);
    if (cityMgr) cityMgr.syncGroundInBox(x0, z0, x1, z1);
  });

  const regions = new RegionManager(world, terrain, $('#region-labels'));

  objMgr = new ObjectManager(world, scene, cam, canvas, controls, propMats, brush, {
    onFocus: focusCam,
    onToast: toast,
    onChanged: () => { dirtyForAutosave = true; },
  });
  await objMgr.loadCustomModelsList();

  const splines = new SplineManager(world, scene, terrain, trees, brush, objMgr);
  poiMgr = new PoiManager(world, scene, $('#poi-labels'), brush, {
    onFocus: focusCam,
    onChanged: () => { dirtyForAutosave = true; },
  });
  cityMgr = new CityManager(world, scene, terrain, trees, brush, poiMgr, propMats, {
    onFocus: focusCam,
    onChanged: () => { dirtyForAutosave = true; minimap.bake(); },
    onToast: toast,
  });
  const walkMode = new WalkMode(world, cam, canvas, controls, regions);
  walkMode.setSoundEngine(sound);

  const applyWaterStyle = (id) => {
    const st = WATER_STYLES[id] || WATER_STYLES.tropik;
    world.climate.waterStyle = id;
    U.uWaterShal.value.set(st.shal);
    U.uWaterMid.value.set(st.mid);
    U.uWaterDeep.value.set(st.deep);
  };
  applyWaterStyle(world.climate.waterStyle);

  // Adaptive raycast ground picker
  const pickRC = new THREE.Raycaster(), ptr = new THREE.Vector2(), tmpP = new THREE.Vector3();
  const pickGround = (clientX, clientY, ignoreWater = false) => {
    const r = canvas.getBoundingClientRect();
    ptr.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    pickRC.setFromCamera(ptr, cam);
    const ray = pickRC.ray;
    const hFn = (x, z) => (ignoreWater ? world.heightAt(x, z) : Math.max(world.heightAt(x, z), world.waterY));
    let prevT = 0;
    for (let t = 4; t <= 2600;) {
      const stepT = t < 240 ? 3 : t < 750 ? 6 : 10;
      tmpP.copy(ray.origin).addScaledVector(ray.direction, t);
      if (Math.abs(tmpP.x) <= HALF && Math.abs(tmpP.z) <= HALF) {
        const gY = hFn(tmpP.x, tmpP.z);
        if (tmpP.y <= gY) {
          let lo = prevT, hi = t;
          for (let k = 0; k < 7; k++) {
            const mid = (lo + hi) * 0.5;
            tmpP.copy(ray.origin).addScaledVector(ray.direction, mid);
            if (tmpP.y > hFn(tmpP.x, tmpP.z)) lo = mid; else hi = mid;
          }
          tmpP.copy(ray.origin).addScaledVector(ray.direction, (lo + hi) * 0.5);
          return { x: tmpP.x, y: hFn(tmpP.x, tmpP.z), z: tmpP.z };
        }
      }
      prevT = t;
      t += stepT;
    }
    return null;
  };

  // Minimap
  const minimap = new Minimap($('#minimap'), world, (wx, wz) => {
    if (walkMode.active) return;
    const gy = Math.max(world.waterY, world.heightAt(wx, wz));
    const offset = cam.position.clone().sub(controls.target);
    controls.target.set(wx, gy, wz);
    cam.position.set(wx + offset.x, gy + Math.max(25, offset.y), wz + offset.z);
    camGoal = null;
  });

  // Mode & Brush state
  let mode = 'orbit';
  let painting = false;
  let lastHit = null;
  let regOverlayAlpha = 0.38;
  let regBorders = true;
  let slopeVisOn = false;
  let maxSlopeDeg = 38;
  let chosenPreset = 'ada';

  const isBrushMode = (m) => m === 'sculpt' || m === 'biome' || m === 'surface' || m === 'region' || m === 'tree';
  const showsBrushRing = () => {
    if (walkMode.active) return false;
    if (isBrushMode(mode) || mode === 'city') return true;
    if (mode === 'object' && (objMgr.subMode === 'place' || objMgr.subMode === 'scatter' || objMgr.subMode === 'prefab')) return true;
    return false;
  };

  const updateSlopeOverlay = () => {
    const c = Math.cos((maxSlopeDeg * Math.PI) / 180);
    U.uSlopeOverlay.value.set(slopeVisOn ? 0.55 : 0.0, c);
    minimap.maxSlopeDeg = maxSlopeDeg;
    walkMode.maxSlopeDeg = maxSlopeDeg;
    if (minimap.mode === 'walk') minimap.bake();
  };

  const updateBrushVisual = () => {
    let hex = '#ffffff';
    let rad = brush.settings.radius;
    if (mode === 'sculpt') {
      hex = SCULPT_TOOLS.find((tp) => tp.id === brush.settings.sculptTool)?.color || '#ffffff';
      if (brush.settings.sculptTool === 'stamp') rad = Math.max(8, brush.settings.radius * 1.4);
    } else if (mode === 'biome') hex = BIOME_COLOR_MAP[brush.settings.biome] || '#6ca13d';
    else if (mode === 'surface') hex = SURFACE_DEFS.find((s) => s.id === brush.settings.surface)?.color || '#d8b464';
    else if (mode === 'region') hex = regions.getById(brush.settings.regionId)?.color || '#ff6b6b';
    else if (mode === 'tree') hex = brush.settings.treeErase ? '#ff6b6b' : '#4ee07a';
    else if (mode === 'city') { hex = '#f2bc57'; rad = cityMgr.getPreviewRadius(); }
    else if (mode === 'object') {
      hex = objMgr.subMode === 'scatter' ? '#62e8ff' : '#ffcf6a';
      rad = objMgr.subMode === 'scatter' ? brush.settings.radius : objMgr.subMode === 'prefab' ? 14 : 6;
    }

    U.uBrushCol.value.set(hex);
    const fallK = brush.settings.falloff === 'sharp' ? 0.86 : brush.settings.falloff === 'medium' ? 0.62 : 0.40;
    if (showsBrushRing() && lastHit) U.uBrush.value.set(lastHit.x, lastHit.z, rad, isBrushMode(mode) ? fallK : 0.0);
    else U.uBrush.value.set(0, 0, 0, fallK);
  };

  const updateReadoutHint = () => {
    const leftAction = isBrushMode(mode) || mode === 'spline' || mode === 'poi' || mode === 'city'
      || (mode === 'object' && (objMgr.subMode === 'place' || objMgr.subMode === 'scatter' || objMgr.subMode === 'prefab'));
    $('#ro-hint').textContent = mode === 'spline'
      ? t('ro.hintSpline')
      : mode === 'poi'
        ? t('ro.hintPoi')
        : mode === 'city'
          ? t('ro.hintCity')
          : leftAction ? t('ro.hintBrush') : t('ro.hintOrbit');
  };

  const setMode = (m) => {
    if (m === 'walk') {
      if (walkMode.active) {
        walkMode.exit();
        $('#btn-walk').classList.remove('aktif');
        setMode('orbit');
      } else {
        mode = 'walk';
        $$('[data-mode]').forEach((b) => b.classList.remove('aktif'));
        $('#btn-walk').classList.add('aktif');
        $('#drawer').classList.add('hidden');
        objMgr.syncGizmoVisibility('walk');
        U.uBrush.value.set(0, 0, 0, 0.4);
        walkMode.enter();
        toast(t('toast.walkEnter'), 3000);
      }
      return;
    }
    if (walkMode.active) {
      walkMode.exit();
      $('#btn-walk').classList.remove('aktif');
    }

    mode = m;
    $$('[data-mode]').forEach((b) => b.classList.toggle('aktif', b.dataset.mode === m));

    const showDrawer = m !== 'orbit';
    $('#drawer').classList.toggle('hidden', !showDrawer);
    $('#drawer-title').textContent = t(`drawer.${m}`);
    $('#brush-common').classList.toggle('hidden', !(isBrushMode(m) || (m === 'object' && objMgr.subMode === 'scatter')));
    $$('.tool-sec').forEach((el) => el.classList.add('hidden'));
    const sec = $(`#sec-${m}`);
    if (sec) sec.classList.remove('hidden');

    if (m === 'region') regions.setOverlay(Math.max(0.28, regOverlayAlpha), true, brush.settings.regionId || regions.selectedId);
    else if (regions.keepVisible) regions.setOverlay(regOverlayAlpha * 0.55, regBorders, 0);
    else regions.setOverlay(0.0, false, 0);

    objMgr.syncGizmoVisibility(m);

    const leftAction = isBrushMode(m) || m === 'spline' || m === 'poi' || m === 'city'
      || (m === 'object' && (objMgr.subMode === 'place' || objMgr.subMode === 'scatter' || objMgr.subMode === 'prefab'));
    controls.mouseButtons.LEFT = leftAction ? null : THREE.MOUSE.ROTATE;
    controls.mouseButtons.RIGHT = leftAction ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
    if (!leftAction) painting = false;
    updateBrushVisual();
    updateReadoutHint();
  };

  // =========================================================================
  // DYNAMIC UI RENDERERS (re-invoked seamlessly on language switch!)
  // =========================================================================
  const renderSculptGrid = () => {
    const grid = $('#sculpt-grid');
    grid.innerHTML = '';
    SCULPT_TOOLS.forEach((tp, idx) => {
      const keyLabel = idx === 9 ? '0' : String(idx + 1);
      const b = document.createElement('button');
      b.dataset.sculpt = tp.id;
      b.className = tp.id === brush.settings.sculptTool ? 'aktif' : '';
      b.innerHTML = `<span>${SCULPT_ICONS[tp.id] || '•'} ${escHtml(t('sculpt.' + tp.id))}</span><kbd>${keyLabel}</kbd>`;
      b.onclick = () => {
        brush.settings.sculptTool = tp.id;
        $$('[data-sculpt]').forEach((x) => x.classList.toggle('aktif', x === b));
        $('#flatten-opts').classList.toggle('hidden', tp.id !== 'flatten');
        $('#terrace-opts').classList.toggle('hidden', tp.id !== 'terrace');
        $('#stamp-opts').classList.toggle('hidden', tp.id !== 'stamp');
        updateBrushVisual();
      };
      grid.appendChild(b);
    });
  };

  const renderStampSelect = () => {
    const sel = $('#stamp-id');
    const prev = sel.value || brush.settings.stampId;
    sel.innerHTML = '';
    STAMP_DEFS.forEach((s) => {
      const o = document.createElement('option');
      o.value = s.id;
      o.textContent = t(`stamp.${s.id}`);
      sel.appendChild(o);
    });
    sel.value = prev;
  };

  const renderBiomeGrid = () => {
    const grid = $('#biome-grid');
    grid.innerHTML = '';
    BIOME_DEFS.forEach((b) => {
      const btn = document.createElement('button');
      btn.dataset.biome = b.id;
      btn.className = b.id === brush.settings.biome ? 'aktif' : '';
      btn.innerHTML = `<span class="swatch-dot" style="background:${b.color}"></span>${escHtml(t('biome.' + b.id))}`;
      btn.title = t(`biome.${b.id}.desc`);
      btn.onclick = () => {
        brush.settings.biome = b.id;
        $$('[data-biome]').forEach((x) => x.classList.toggle('aktif', x === btn));
        $('#biome-desc').textContent = t(`biome.${b.id}.desc`);
        updateBrushVisual();
      };
      grid.appendChild(btn);
    });
    $('#biome-desc').textContent = t(`biome.${brush.settings.biome}.desc`);
  };

  const renderSurfaceGrid = () => {
    const grid = $('#surface-grid');
    grid.innerHTML = '';
    SURFACE_DEFS.forEach((s) => {
      const btn = document.createElement('button');
      btn.dataset.surf = s.id;
      btn.className = s.id === brush.settings.surface ? 'aktif' : '';
      btn.innerHTML = `<span class="swatch-dot" style="background:${s.color}"></span>${escHtml(t('surf.' + s.id))}`;
      btn.onclick = () => {
        brush.settings.surface = s.id;
        $$('[data-surf]').forEach((x) => x.classList.toggle('aktif', x === btn));
        updateBrushVisual();
      };
      grid.appendChild(btn);
    });
  };

  const renderSplineWallTypes = () => {
    const sel = $('#sp-wall-type');
    const prev = sel.value || splines.settings.wallType || 'sur_duvari';
    sel.innerHTML = '';
    PROP_CATALOG.forEach((c) => {
      const o = document.createElement('option');
      o.value = c.id;
      o.textContent = t(`prop.${c.id}`);
      sel.appendChild(o);
    });
    sel.value = prev;
  };

  const renderRegionList = () => {
    const list = $('#region-list');
    list.innerHTML = '';
    const er = document.createElement('div');
    er.className = `reg-item ${brush.settings.regionId === 0 ? 'aktif' : ''}`;
    er.innerHTML = `<span class="reg-dot" style="background:#555"></span><b>${escHtml(t('region.eraser'))}</b><small>${escHtml(t('region.eraserSub'))}</small>`;
    er.onclick = () => {
      brush.settings.regionId = 0;
      renderRegionList(); renderRegionEditor(); updateBrushVisual();
    };
    list.appendChild(er);

    for (const r of world.regions) {
      const it = document.createElement('div');
      it.className = `reg-item ${brush.settings.regionId === r.id ? 'aktif' : ''}`;
      it.innerHTML = `<span class="reg-dot" style="background:${escHtml(r.color)}"></span><b>${escHtml(r.name)}</b><small>${escHtml(t('common.lvlShort'))}${r.minLvl}-${r.maxLvl}</small>`;
      it.onclick = () => {
        brush.settings.regionId = r.id;
        regions.selectedId = r.id;
        if (mode === 'region') regions.setOverlay(regOverlayAlpha, regBorders, r.id);
        renderRegionList(); renderRegionEditor(); updateBrushVisual();
      };
      list.appendChild(it);
    }
  };

  const renderRegionEditor = () => {
    const box = $('#region-editor');
    const r = regions.getById(brush.settings.regionId);
    if (!r) {
      box.innerHTML = `<div class="mini">${escHtml(t('region.eraserDesc'))}</div>`;
      return;
    }
    const biomeOpts = BIOME_DEFS.map((b) => `<option value="${b.id}" ${b.id === r.biome ? 'selected' : ''}>${escHtml(t('biome.' + b.id))}</option>`).join('');
    box.innerHTML = `
      <div class="row-between">
        <input id="re-name" type="text" value="${escHtml(r.name)}" placeholder="${escHtml(t('region.namePh'))}">
        <input id="re-col" type="color" value="${escHtml(r.color)}">
      </div>
      <div class="row-2">
        <div class="num-f"><label>${escHtml(t('region.minLvl'))}</label><input id="re-min" type="number" min="1" max="100" value="${r.minLvl}"></div>
        <div class="num-f"><label>${escHtml(t('region.maxLvl'))}</label><input id="re-max" type="number" min="1" max="100" value="${r.maxLvl}"></div>
      </div>
      <div class="num-f"><label>${escHtml(t('region.climate'))}</label><select id="re-biome">${biomeOpts}</select></div>
      <div class="row-2">
        <div class="num-f"><label>${escHtml(t('region.weather'))}</label>
          <select id="re-w">
            <option value="0" ${r.weatherMode === 0 ? 'selected' : ''}>${escHtml(t('at.clear'))}</option>
            <option value="1" ${r.weatherMode === 1 ? 'selected' : ''}>${escHtml(t('at.cloudy'))}</option>
            <option value="2" ${r.weatherMode === 2 ? 'selected' : ''}>${escHtml(t('at.rain'))}</option>
          </select>
        </div>
        <div class="num-f"><label>${escHtml(t('region.fogMul'))}</label><input id="re-fog" type="number" step="0.1" min="0" max="3" value="${r.fogMul}"></div>
      </div>
      <div class="num-f"><label>${escHtml(t('region.notes'))}</label><textarea id="re-notes" rows="2" placeholder="${escHtml(t('region.notesPh'))}">${escHtml(r.notes || '')}</textarea></div>
      <label class="chk"><input id="re-pvp" type="checkbox" ${r.pvp ? 'checked' : ''}> ${escHtml(t('region.pvp'))}</label>
      <div class="row-2">
        <button id="re-focus">${escHtml(t('common.focus'))}</button>
        <button id="re-del" class="danger">${escHtml(t('region.delBtn'))}</button>
      </div>
    `;
    $('#re-name').oninput = (e) => { r.name = e.target.value; regions._syncLabelElements(); renderRegionList(); dirtyForAutosave = true; };
    $('#re-col').oninput = (e) => { r.color = e.target.value; regions.syncPalette(); regions._syncLabelElements(); minimap.bake(); renderRegionList(); updateBrushVisual(); dirtyForAutosave = true; };
    $('#re-min').oninput = (e) => { r.minLvl = +e.target.value || 1; regions._syncLabelElements(); renderRegionList(); dirtyForAutosave = true; };
    $('#re-max').oninput = (e) => { r.maxLvl = +e.target.value || 10; regions._syncLabelElements(); renderRegionList(); dirtyForAutosave = true; };
    $('#re-biome').onchange = (e) => { r.biome = e.target.value; dirtyForAutosave = true; };
    $('#re-w').onchange = (e) => { r.weatherMode = +e.target.value; dirtyForAutosave = true; };
    $('#re-fog').oninput = (e) => { r.fogMul = parseFloat(e.target.value) || 1; dirtyForAutosave = true; };
    $('#re-notes').oninput = (e) => { r.notes = e.target.value; dirtyForAutosave = true; };
    $('#re-pvp').onchange = (e) => { r.pvp = e.target.checked; regions._syncLabelElements(); dirtyForAutosave = true; };
    $('#re-focus').onclick = () => {
      const c = regions.centroids.get(r.id);
      if (!c) return toast(t('region.noPaint'));
      focusCam(new THREE.Vector3(c.x + 120, c.y + 180, c.z + 180), new THREE.Vector3(c.x, c.y - 10, c.z));
    };
    $('#re-del').onclick = () => {
      if (!confirm(t('region.confirmDel', { name: r.name }))) return;
      regions.deleteRegion(r.id);
      brush.settings.regionId = world.regions[0]?.id || 0;
      minimap.bake(); renderRegionList(); renderRegionEditor(); dirtyForAutosave = true;
      toast(t('toast.regDeleted'));
    };
  };

  const renderPoiTypes = () => {
    const sel = $('#poi-type');
    const prev = sel.value || poiMgr.defaultType;
    sel.innerHTML = '';
    POI_TYPES.forEach((p) => {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = poiTypeLabel(p.id);
      sel.appendChild(o);
    });
    sel.value = prev;
  };

  const renderTreeSpecies = () => {
    const sel = $('#tree-sp');
    const prev = sel.value || String(brush.settings.treeSpecies);
    sel.innerHTML = '';
    TREE_SPECIES.forEach((sp) => {
      const o = document.createElement('option');
      o.value = String(sp.id);
      o.textContent = t(`tree.sp.${sp.id}`);
      sel.appendChild(o);
    });
    sel.value = prev;
  };

  const updateTreeCount = () => { $('#tree-count').textContent = t('common.countTrees', { n: trees.aliveCount() }); };

  const populateObjCatalog = () => {
    const sel = $('#obj-type');
    const prev = sel.value;
    sel.innerHTML = '';
    const groups = new Map();
    for (const item of PROP_CATALOG) {
      if (!groups.has(item.cat)) {
        const og = document.createElement('optgroup');
        og.label = t(`cat.${item.cat}`);
        groups.set(item.cat, og);
        sel.appendChild(og);
      }
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = t(`prop.${item.id}`);
      groups.get(item.cat).appendChild(opt);
    }
    if (objMgr.customModels.length) {
      const og = document.createElement('optgroup');
      og.label = t('cat.Özel Modeller (.glb)');
      for (const m of objMgr.customModels) {
        const opt = document.createElement('option');
        opt.value = `glb:${m.file}`;
        opt.textContent = m.label;
        og.appendChild(opt);
      }
      sel.appendChild(og);
    }
    if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
    objMgr.scatterOpts.type = sel.value;
  };

  const renderPrefabs = () => {
    const sel = $('#obj-prefab-sel');
    const prev = sel.value || objMgr.prefabId;
    sel.innerHTML = '';
    PROP_PREFABS.forEach((pf) => {
      const o = document.createElement('option');
      o.value = pf.id;
      o.textContent = t('obj.prefabParts', { label: t('prefab.' + pf.id), n: pf.items.length });
      sel.appendChild(o);
    });
    sel.value = prev;
  };

  const renderWaterStyles = () => {
    const sel = $('#at-wstyle');
    const prev = sel.value || world.climate.waterStyle;
    sel.innerHTML = '';
    Object.keys(WATER_STYLES).forEach((id) => {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = t(`water.${id}`);
      sel.appendChild(o);
    });
    sel.value = prev;
  };

  const renderPresets = () => {
    const list = $('#preset-list');
    list.innerHTML = '';
    PRESET_DEFS.forEach((p) => {
      const b = document.createElement('button');
      b.className = `preset-btn ${p.id === chosenPreset ? 'aktif' : ''}`;
      b.innerHTML = `<b>${escHtml(t('preset.' + p.id))}</b><small>${escHtml(t('preset.' + p.id + '.desc'))}</small>`;
      b.onclick = () => {
        chosenPreset = p.id;
        $$('.preset-btn').forEach((x) => x.classList.toggle('aktif', x === b));
      };
      list.appendChild(b);
    });
  };

  const syncAtmosUI = () => {
    const cl = world.climate;
    $('#at-hour').value = cl.hour; $('#at-hour-txt').textContent = fmtHour(cl.hour);
    $('#at-cycle').checked = !!cl.dayCycle;
    $$('[data-mev]').forEach((b) => b.classList.toggle('aktif', +b.dataset.mev === cl.season));
    $$('[data-w]').forEach((b) => b.classList.toggle('aktif', +b.dataset.w === cl.weatherMode));
    $('#at-auto-zone').checked = !!cl.autoZoneClimate;
    $('#at-fog').value = cl.fogMul; $('#at-fog-txt').textContent = `${cl.fogMul.toFixed(2)}×`;
    $('#at-wind').value = cl.windMul; $('#at-wind-txt').textContent = `${cl.windMul.toFixed(1)}×`;
    $('#at-cloud').value = cl.cloudCover; $('#at-cloud-txt').textContent = cl.cloudCover < 0 ? t('common.auto') : `${Math.round(cl.cloudCover * 100)}%`;
    $('#at-snow').value = cl.snowOverride; $('#at-snow-txt').textContent = cl.snowOverride < 0 ? t('common.auto') : `${Math.round(cl.snowOverride * 100)}%`;
    $('#at-wet').value = cl.wetOverride; $('#at-wet-txt').textContent = cl.wetOverride < 0 ? t('common.auto') : `${Math.round(cl.wetOverride * 100)}%`;
    $('#at-exp').value = cl.exposureMul; $('#at-exp-txt').textContent = `${cl.exposureMul.toFixed(2)}×`;
    $('#at-bloom').value = cl.bloomMul; $('#at-bloom-txt').textContent = `${cl.bloomMul.toFixed(2)}×`;
    $('#at-wy').value = world.waterY; $('#at-wy-txt').textContent = `${world.waterY.toFixed(1)} m`;
    $('#at-wstyle').value = cl.waterStyle;
  };

  // Initial population
  renderSculptGrid();
  renderStampSelect();
  renderBiomeGrid();
  renderSurfaceGrid();
  renderSplineWallTypes();
  renderRegionList();
  renderRegionEditor();
  renderPoiTypes();
  renderTreeSpecies();
  updateTreeCount();
  populateObjCatalog();
  renderPrefabs();
  renderWaterStyles();
  renderPresets();
  syncAtmosUI();
  objMgr.renderOutliner();

  // =========================================================================
  // EVENT WIRING
  // =========================================================================
  $('#flat-lock').onchange = (e) => { brush.settings.flattenLocked = e.target.checked; };
  $('#flat-y').oninput = (e) => { brush.settings.flattenY = parseFloat(e.target.value) || 0; };
  $('#flat-pick').onclick = () => {
    const v = Math.round(world.waterY + 2);
    brush.settings.flattenY = v;
    brush.settings.flattenLocked = true;
    $('#flat-lock').checked = true;
    $('#flat-y').value = v;
    toast(t('toast.flattenPick', { v }));
  };
  $('#ter-step').oninput = (e) => { brush.settings.terraceStep = +e.target.value; $('#ter-txt').textContent = `${brush.settings.terraceStep} m`; };

  $('#stamp-id').onchange = (e) => { brush.settings.stampId = e.target.value; };
  $('#stamp-rot').oninput = (e) => { brush.settings.stampRot = +e.target.value; $('#stamp-rot-txt').textContent = `${e.target.value}°`; };
  $('#stamp-inv').onchange = (e) => { brush.settings.stampInvert = e.target.checked; };

  $('#btn-erode-hyd').onclick = async () => {
    toast(t('toast.erodeHydRun'));
    await tick();
    const changed = brush.runGlobalErosion('hydraulic', 1.0);
    minimap.bake(); dirtyForAutosave = true;
    toast(t('toast.erodeHydDone', { n: changed }));
  };
  $('#btn-erode-thm').onclick = async () => {
    toast(t('toast.erodeThmRun'));
    await tick();
    const changed = brush.runGlobalErosion('thermal', 1.0);
    minimap.bake(); dirtyForAutosave = true;
    toast(t('toast.erodeThmDone', { n: changed }));
  };
  $('#sc-underwater').onchange = (e) => { brush.settings.underwaterPick = e.target.checked; };
  $('#sc-auto-snap').onchange = (e) => { brush.settings.autoSnapObjects = e.target.checked; };
  $('#sc-slope-vis').onchange = (e) => { slopeVisOn = e.target.checked; updateSlopeOverlay(); };
  $('#sc-slope-deg').oninput = (e) => { maxSlopeDeg = +e.target.value; $('#sc-slope-txt').textContent = `${maxSlopeDeg}°`; updateSlopeOverlay(); };

  const syncSplineUI = () => {
    const tp = $('#sp-type').value;
    splines.settings.type = tp;
    $('#sp-river-opts').classList.toggle('hidden', tp !== 'river');
    $('#sp-wall-opts').classList.toggle('hidden', tp !== 'wall');
    splines._refreshDraftVisual();
  };
  $('#sp-type').onchange = syncSplineUI;
  $('#sp-width').oninput = (e) => { splines.settings.width = +e.target.value; $('#sp-w-txt').textContent = `${e.target.value} m`; };
  $('#sp-depth').oninput = (e) => { splines.settings.depth = +e.target.value; $('#sp-d-txt').textContent = `${e.target.value} m`; };
  $('#sp-wall-type').onchange = (e) => { splines.settings.wallType = e.target.value; };
  $('#sp-spacing').oninput = (e) => { splines.settings.spacing = +e.target.value; $('#sp-sp-txt').textContent = `${e.target.value} m`; };
  $('#sp-closed').onchange = (e) => { splines.settings.closed = e.target.checked; splines._refreshDraftVisual(); };
  $('#sp-clear-trees').onchange = (e) => { splines.settings.clearTrees = e.target.checked; };
  $('#sp-pop').onclick = () => splines.popPoint();
  $('#sp-insert').onclick = () => { if (!splines.insertMidPoint()) toast(t('toast.splineNeedPts')); };
  $('#sp-del-pt').onclick = () => { if (!splines.deleteSelectedPoint()) toast(t('toast.splineNoPt')); };
  $('#sp-clear').onclick = () => splines.clearDraft();
  splines.onEditLoaded = (sp) => {
    $('#sp-type').value = sp.type;
    $('#sp-width').value = sp.width || 9; $('#sp-w-txt').textContent = `${sp.width || 9} m`;
    $('#sp-depth').value = sp.depth || 2.6; $('#sp-d-txt').textContent = `${sp.depth || 2.6} m`;
    $('#sp-spacing').value = sp.spacing || 16; $('#sp-sp-txt').textContent = `${sp.spacing || 16} m`;
    $('#sp-wall-type').value = sp.wallType || 'sur_duvari';
    $('#sp-closed').checked = !!sp.closed;
    syncSplineUI();
    toast(t('toast.splineEdit', { name: sp.name }));
  };
  $('#sp-apply').onclick = async () => {
    if (splines.draftPoints.length < 2) return toast(t('toast.splineNeedPts'));
    const sp = await splines.applyDraft();
    if (sp) { updateTreeCount(); minimap.bake(); dirtyForAutosave = true; toast(t('toast.splineApplied', { name: sp.name })); }
  };
  syncSplineUI();

  $('#reg-add').onclick = () => {
    const r = regions.addRegion();
    brush.settings.regionId = r.id;
    renderRegionList(); renderRegionEditor(); updateBrushVisual(); dirtyForAutosave = true;
    toast(t('toast.regAdded', { name: r.name }));
  };
  $('#reg-ov').oninput = (e) => {
    regOverlayAlpha = +e.target.value;
    $('#reg-ov-txt').textContent = `${Math.round(regOverlayAlpha * 100)}%`;
    if (mode === 'region') regions.setOverlay(regOverlayAlpha, regBorders, brush.settings.regionId || regions.selectedId);
    else if (regions.keepVisible) regions.setOverlay(regOverlayAlpha * 0.55, regBorders, 0);
  };
  $('#reg-borders').onchange = (e) => {
    regBorders = e.target.checked;
    if (mode === 'region') regions.setOverlay(regOverlayAlpha, regBorders, brush.settings.regionId || regions.selectedId);
    else if (regions.keepVisible) regions.setOverlay(regOverlayAlpha * 0.55, regBorders, 0);
  };
  $('#reg-labels').onchange = (e) => { regions.showLabels = e.target.checked; };
  $('#reg-keep-vis').onchange = (e) => { regions.keepVisible = e.target.checked; };
  $('#reg-paint-biome').onchange = (e) => { brush.settings.paintRegionBiome = e.target.checked; };

  $('#poi-type').onchange = (e) => { poiMgr.defaultType = e.target.value; };
  $('#poi-show-markers').onchange = (e) => { poiMgr.setShowMarkers(e.target.checked); };
  $('#poi-show-labels').onchange = (e) => { poiMgr.showLabels = e.target.checked; };

  $('#tree-mode-paint').onclick = () => { brush.settings.treeErase = false; $('#tree-mode-paint').classList.add('aktif'); $('#tree-mode-erase').classList.remove('aktif'); updateBrushVisual(); };
  $('#tree-mode-erase').onclick = () => { brush.settings.treeErase = true; $('#tree-mode-erase').classList.add('aktif'); $('#tree-mode-paint').classList.remove('aktif'); updateBrushVisual(); };
  $('#tree-sp').onchange = (e) => { brush.settings.treeSpecies = e.target.value === 'mixed' ? 'mixed' : +e.target.value; };
  $('#tree-den').oninput = (e) => { brush.settings.treeDensity = +e.target.value; $('#tree-den-txt').textContent = brush.settings.treeDensity.toFixed(2); };
  $('#tree-gap').oninput = (e) => { brush.settings.treeSpacing = +e.target.value; $('#tree-gap-txt').textContent = `${brush.settings.treeSpacing} m`; };
  const syncScaleTxt = () => {
    brush.settings.treeMinScale = Math.max(0.3, +$('#tree-sc-min').value || 0.75);
    brush.settings.treeMaxScale = Math.max(brush.settings.treeMinScale, +$('#tree-sc-max').value || 1.3);
    $('#tree-sc-txt').textContent = `${brush.settings.treeMinScale.toFixed(2)}–${brush.settings.treeMaxScale.toFixed(2)}×`;
  };
  $('#tree-sc-min').oninput = syncScaleTxt;
  $('#tree-sc-max').oninput = syncScaleTxt;
  $('#tree-autoforest').onclick = () => {
    const n = brush.autoForest(1100);
    updateTreeCount(); dirtyForAutosave = true;
    toast(t('toast.treesAdded', { n }));
  };
  $('#tree-clear').onclick = () => {
    if (!confirm(t('tree.confirmClear'))) return;
    world.trees = []; trees.rebuildFromWorld(); updateTreeCount(); dirtyForAutosave = true;
    toast(t('toast.treesCleared'));
  };

  $('#obj-prefab-sel').onchange = (e) => { objMgr.prefabId = e.target.value; };
  $('#obj-type').onchange = (e) => { objMgr.scatterOpts.type = e.target.value; };
  $$('[data-osub]').forEach((b) => {
    b.onclick = () => {
      objMgr.subMode = b.dataset.osub;
      $$('[data-osub]').forEach((x) => x.classList.toggle('aktif', x === b));
      $('#obj-scatter-box').classList.toggle('hidden', objMgr.subMode !== 'scatter');
      $('#obj-prefab-box').classList.toggle('hidden', objMgr.subMode !== 'prefab');
      $('#obj-catalog-box').classList.toggle('hidden', objMgr.subMode === 'prefab');
      setMode('object');
    };
  });
  $('#os-den').oninput = (e) => { objMgr.scatterOpts.density = +e.target.value; $('#os-den-txt').textContent = (+e.target.value).toFixed(2); };
  $('#os-gap').oninput = (e) => { objMgr.scatterOpts.spacing = +e.target.value; $('#os-gap-txt').textContent = `${e.target.value} m`; };
  $('#os-align').onchange = (e) => { objMgr.scatterOpts.alignNormal = e.target.checked; };
  $('#obj-grid-snap').onchange = (e) => objMgr.setGridSnap(+e.target.value);
  $('#obj-ang-snap').onchange = (e) => objMgr.setAngleSnap(+e.target.value);
  $$('[data-ogiz]').forEach((b) => {
    b.onclick = () => { objMgr.setGizmoMode(b.dataset.ogiz); $$('[data-ogiz]').forEach((x) => x.classList.toggle('aktif', x === b)); };
  });
  $('#obj-add-center').onclick = async () => {
    const tr = controls.target;
    const rec = await objMgr.spawn($('#obj-type').value, [tr.x, null, tr.z], { recordUndo: true, selectIt: true });
    if (rec) toast(t('toast.objAdded', { name: objMgr.getLabelForType(rec.type) }));
  };
  const onObjPosInput = () => {
    const r = objMgr.getActive(); if (!r || objMgr._syncingUI) return;
    const x = parseFloat($('#obj-px').value), y = parseFloat($('#obj-py').value), z = parseFloat($('#obj-pz').value);
    if (Number.isFinite(x)) r.mesh.position.x = x;
    if (Number.isFinite(y)) r.mesh.position.y = y;
    if (Number.isFinite(z)) r.mesh.position.z = z;
    objMgr.syncWorldMeta(); objMgr.updateSelectionHelper(true); dirtyForAutosave = true;
  };
  $('#obj-px').oninput = $('#obj-py').oninput = $('#obj-pz').oninput = onObjPosInput;
  $('#obj-snap').onclick = () => {
    const r = objMgr.getActive(); if (!r) return;
    r.mesh.position.y = Math.max(world.heightAt(r.mesh.position.x, r.mesh.position.z), world.waterY);
    objMgr.syncUI(); objMgr.syncWorldMeta(); dirtyForAutosave = true;
  };
  $('#obj-align-n').onclick = () => {
    const r = objMgr.getActive(); if (!r) return;
    objMgr.alignMeshToNormal(r.mesh); objMgr.syncUI(); objMgr.syncWorldMeta(); dirtyForAutosave = true;
  };
  $('#obj-ground-snap').onchange = (e) => { const r = objMgr.getActive(); if (!r) return; r.groundSnap = e.target.checked; objMgr.syncWorldMeta(); };
  $('#obj-ry').oninput = (e) => {
    const r = objMgr.getActive(); if (!r || objMgr._syncingUI) return;
    r.mesh.rotation.y = (+e.target.value * Math.PI) / 180; $('#obj-ry-txt').textContent = `${e.target.value}°`;
    objMgr.syncWorldMeta(); objMgr.updateSelectionHelper(true);
  };
  $('#obj-su').oninput = (e) => {
    const r = objMgr.getActive(); if (!r || objMgr._syncingUI) return;
    const v = +e.target.value; r.mesh.scale.set(v, v, v); $('#obj-su-txt').textContent = `${v.toFixed(2)}×`;
    objMgr.syncWorldMeta(); objMgr.updateSelectionHelper(true);
  };
  $('#obj-focus').onclick = () => { if (objMgr.activeId) objMgr.select(objMgr.activeId, false, true); };
  $('#obj-dup').onclick = async () => { if (!objMgr.selectedIds.size) return; objMgr.copySelected(); await objMgr.pasteClipboard(10); };
  $('#obj-del').onclick = () => { const n = objMgr.deleteSelected(); if (n) toast(t('toast.objDeleted', { n })); };
  $('#obj-glb-upload').onchange = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    toast(t('toast.glbUploading', { name: f.name }));
    const res = await fetch(`/api/models?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f });
    const data = await res.json();
    if (!data.ok) return toast(t('toast.glbFail'));
    await objMgr.loadCustomModelsList();
    populateObjCatalog();
    $('#obj-type').value = `glb:${data.file}`;
    toast(t('toast.glbAdded', { name: data.file }));
  };
  $('#obj-search').oninput = (e) => { objMgr.searchQuery = e.target.value; objMgr.renderOutliner(); };
  $('#obj-cat-filter').onchange = (e) => { objMgr.categoryFilter = e.target.value; objMgr.renderOutliner(); };

  // City Generator & Watabou JSON Importer wiring
  const syncWatabouStatus = () => {
    const stEl = $('#ct-watabou-status');
    const clrBtn = $('#ct-watabou-clear');
    if (cityMgr.watabouDraft) {
      stEl.textContent = t('city.watabouLoaded', { name: cityMgr.watabouName, n: cityMgr.watabouDraft.buildings.length });
      clrBtn.classList.remove('hidden');
    } else {
      stEl.textContent = t('city.watabouNone');
      clrBtn.classList.add('hidden');
    }
  };
  $$('[data-csize]').forEach((b) => {
    b.onclick = () => {
      cityMgr.settings.size = b.dataset.csize;
      $$('[data-csize]').forEach((x) => x.classList.toggle('aktif', x === b));
      updateBrushVisual();
    };
  });
  $$('[data-cstyle]').forEach((b) => {
    b.onclick = () => {
      cityMgr.settings.style = b.dataset.cstyle;
      if (cityMgr.watabouDraft) cityMgr.watabouDraft.style = b.dataset.cstyle;
      $$('[data-cstyle]').forEach((x) => x.classList.toggle('aktif', x === b));
    };
  });
  $('#ct-seed').oninput = (e) => { cityMgr.settings.seed = parseInt(e.target.value, 10) || 1; };
  $('#ct-rand').onclick = () => {
    const s = Math.floor(Math.random() * 999999);
    cityMgr.settings.seed = s;
    $('#ct-seed').value = s;
  };
  $('#ct-scale').oninput = (e) => { cityMgr.settings.scale = +e.target.value; $('#ct-scale-txt').textContent = `${cityMgr.settings.scale.toFixed(2)}×`; updateBrushVisual(); };
  $('#ct-rot').oninput = (e) => { cityMgr.settings.rotDeg = +e.target.value; $('#ct-rot-txt').textContent = `${e.target.value}°`; };
  $('#ct-walled').onchange = (e) => { cityMgr.settings.walled = e.target.checked; };
  $('#ct-citadel').onchange = (e) => { cityMgr.settings.citadel = e.target.checked; };
  $('#ct-farms').onchange = (e) => { cityMgr.settings.farms = e.target.checked; updateBrushVisual(); };
  $('#ct-flatten').onchange = (e) => { cityMgr.settings.flatten = e.target.checked; };
  $('#ct-poi').onchange = (e) => { cityMgr.settings.addPoi = e.target.checked; };
  $('#ct-watabou-diam').oninput = (e) => {
    cityMgr.settings.watabouDiam = +e.target.value;
    $('#ct-wd-txt').textContent = `${e.target.value} m`;
  };
  let lastWatabouRaw = null;
  $('#ct-watabou-file').onchange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      lastWatabouRaw = JSON.parse(txt);
      cityMgr.watabouDraft = parseWatabouJSON(lastWatabouRaw, cityMgr.settings.watabouDiam, cityMgr.settings.style);
      cityMgr.watabouName = f.name.replace(/\.json$/i, '');
      syncWatabouStatus();
      updateBrushVisual();
      toast(t('city.toastWatabouOk', { n: cityMgr.watabouDraft.buildings.length }), 3200);
    } catch (err) {
      toast(t('city.toastWatabouErr', { msg: err.message }), 3800);
    }
    e.target.value = '';
  };
  $('#ct-watabou-clear').onclick = () => {
    cityMgr.watabouDraft = null;
    cityMgr.watabouName = '';
    lastWatabouRaw = null;
    syncWatabouStatus();
    updateBrushVisual();
    toast(t('city.toastWatabouCleared'));
  };
  $('#ct-gen-center').onclick = () => {
    const tr = controls.target;
    const layout = lastWatabouRaw
      ? parseWatabouJSON(lastWatabouRaw, cityMgr.settings.watabouDiam, cityMgr.settings.style)
      : null;
    const city = cityMgr.placeCity(tr.x, tr.z, layout);
    updateTreeCount();
    minimap.bake();
    dirtyForAutosave = true;
    toast(t('city.toastPlaced', { name: city.name, n: city.buildings.length }), 3000);
  };

  const applyQuality = (key) => {
    const p = QUALITY_PRESETS[key] || QUALITY_PRESETS.med;
    currentQualityKey = key;
    Q = { ...p };
    $$('[data-q]').forEach((b) => b.classList.toggle('aktif', b.dataset.q === key));
    sky.setQuality(Q); trees.setQuality(Q); grass.setQuality(Q); resize();
    toast(t('toast.quality', { q: t('at.q' + key[0].toUpperCase() + key.slice(1)) }));
  };
  $$('[data-q]').forEach((b) => { b.onclick = () => applyQuality(b.dataset.q); });

  $('#at-hour').oninput = (e) => { world.climate.hour = clock.hour = +e.target.value; $('#at-hour-txt').textContent = fmtHour(clock.hour); };
  $$('[data-saat]').forEach((b) => { b.onclick = () => { world.climate.hour = clock.hour = +b.dataset.saat; syncAtmosUI(); }; });
  $('#at-cycle').onchange = (e) => { world.climate.dayCycle = clock.running = e.target.checked; };
  $$('[data-mev]').forEach((b) => { b.onclick = () => { world.climate.season = clock.season = +b.dataset.mev; syncAtmosUI(); }; });
  $$('[data-w]').forEach((b) => { b.onclick = () => { world.climate.weatherMode = +b.dataset.w; syncAtmosUI(); }; });
  $('#at-auto-zone').onchange = (e) => { world.climate.autoZoneClimate = e.target.checked; };
  $('#at-fog').oninput = (e) => { world.climate.fogMul = +e.target.value; $('#at-fog-txt').textContent = `${world.climate.fogMul.toFixed(2)}×`; };
  $('#at-wind').oninput = (e) => { world.climate.windMul = +e.target.value; $('#at-wind-txt').textContent = `${world.climate.windMul.toFixed(1)}×`; };
  $('#at-cloud').oninput = (e) => { const v = +e.target.value; world.climate.cloudCover = v < 0 ? -1 : v; $('#at-cloud-txt').textContent = v < 0 ? t('common.auto') : `${Math.round(v * 100)}%`; };
  $('#at-snow').oninput = (e) => { const v = +e.target.value; world.climate.snowOverride = v < 0 ? -1 : v; $('#at-snow-txt').textContent = v < 0 ? t('common.auto') : `${Math.round(v * 100)}%`; };
  $('#at-wet').oninput = (e) => { const v = +e.target.value; world.climate.wetOverride = v < 0 ? -1 : v; $('#at-wet-txt').textContent = v < 0 ? t('common.auto') : `${Math.round(v * 100)}%`; };
  $('#at-exp').oninput = (e) => { world.climate.exposureMul = +e.target.value; $('#at-exp-txt').textContent = `${world.climate.exposureMul.toFixed(2)}×`; };
  $('#at-bloom').oninput = (e) => { world.climate.bloomMul = +e.target.value; $('#at-bloom-txt').textContent = `${world.climate.bloomMul.toFixed(2)}×`; };
  $('#at-wy').oninput = (e) => {
    const wy = +e.target.value; world.setWaterLevel(wy); U.uWaterY.value = wy;
    $('#at-wy-txt').textContent = `${wy.toFixed(1)} m`; trees.syncWaterLevel(); brush.minimapDirty = true; dirtyForAutosave = true;
  };
  $('#at-wstyle').onchange = (e) => applyWaterStyle(e.target.value);

  $('#br-r').oninput = (e) => { brush.settings.radius = +e.target.value; $('#br-r-txt').textContent = `${brush.settings.radius} m`; updateBrushVisual(); };
  $('#br-s').oninput = (e) => { brush.settings.strength = +e.target.value; $('#br-s-txt').textContent = `${brush.settings.strength.toFixed(1)}×`; };
  $$('[data-fall]').forEach((b) => {
    b.onclick = () => { brush.settings.falloff = b.dataset.fall; $$('[data-fall]').forEach((x) => x.classList.toggle('aktif', x === b)); updateBrushVisual(); };
  });

  // Rail, Topbar & Actions
  $$('[data-mode]').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
  $('#btn-walk').onclick = () => setMode('walk');
  $('#walk-exit').onclick = () => setMode('orbit');
  $('#drawer-close').onclick = () => setMode('orbit');

  const doUndo = () => {
    if (brush.undo()) { regions.recomputeCentroids(); updateTreeCount(); minimap.bake(); toast(t('toast.undoOk')); }
    else toast(t('toast.undoNone'));
  };
  const doRedo = () => {
    if (brush.redo()) { regions.recomputeCentroids(); updateTreeCount(); minimap.bake(); toast(t('toast.redoOk')); }
    else toast(t('toast.redoNone'));
  };
  $('#btn-undo').onclick = $('#tb-undo').onclick = doUndo;
  $('#btn-redo').onclick = $('#tb-redo').onclick = doRedo;

  $('#btn-audio').onclick = async () => {
    const on = await sound.setEnabled(!sound.enabled);
    $('#btn-audio').innerHTML = `${on ? '🔊' : '🔇'} <span data-i18n="${on ? 'btn.soundOn' : 'btn.soundOff'}">${escHtml(t(on ? 'btn.soundOn' : 'btn.soundOff'))}</span>`;
    $('#btn-audio').classList.toggle('aktif', on);
    toast(t(on ? 'toast.audioOn' : 'toast.audioOff'));
  };

  $('#btn-lang').onclick = () => {
    toggleLang();
    toast(t('toast.lang'), 1600);
  };

  // Minimap
  $$('[data-mm]').forEach((b) => {
    b.onclick = () => { minimap.setMode(b.dataset.mm); $$('[data-mm]').forEach((x) => x.classList.toggle('aktif', x === b)); };
  });
  $('#mm-parchment').onclick = () => { exportFantasyMapPNG(world, 2048); toast(t('toast.dlParchment')); };
  $('#mm-png').onclick = () => { minimap.exportPng(); toast(t('toast.dlPng')); };
  $('#mm-toggle').onclick = () => {
    const collapsed = document.body.classList.toggle('mm-collapsed');
    $('#mm-toggle').textContent = collapsed ? '▴' : '▾';
  };

  // Modals
  const openModal = (id) => $(`#${id}`).classList.remove('hidden');
  const closeModal = (id) => $(`#${id}`).classList.add('hidden');
  $$('[data-close]').forEach((b) => { b.onclick = () => closeModal(b.dataset.close); });
  $('#btn-help').onclick = () => {
    const m = $('#modal-help');
    m.classList.toggle('hidden');
  };

  const afterWorldReplaced = async () => {
    U.uWaterY.value = world.waterY;
    clock.hour = world.climate.hour;
    clock.season = world.climate.season;
    clock.running = !!world.climate.dayCycle;
    applyWaterStyle(world.climate.waterStyle);
    terrain.rebuildAll();
    trees.rebuildFromWorld();
    await objMgr.rebuildFromWorld();
    splines.rebuildFromWorld();
    poiMgr.rebuildFromWorld();
    cityMgr.rebuildFromWorld();
    regions.syncPalette();
    regions.recomputeCentroids();
    renderRegionList();
    renderRegionEditor();
    updateTreeCount();
    syncAtmosUI();
    minimap.bake();
    brush.undoStack.length = 0;
    brush.redoStack.length = 0;
    dirtyForAutosave = false;
  };

  $('#nw-mountain').oninput = (e) => { $('#nw-m-txt').textContent = `${(+e.target.value).toFixed(1)}×`; };
  $('#nw-temp').oninput = (e) => { $('#nw-t-txt').textContent = (+e.target.value).toFixed(1); };
  $('#nw-moist').oninput = (e) => { $('#nw-h-txt').textContent = (+e.target.value).toFixed(1); };
  $('#btn-new').onclick = () => openModal('modal-new');
  $('#new-rand').onclick = () => { $('#new-seed').value = Math.floor(Math.random() * 999999); };
  $('#new-apply').onclick = async () => {
    const seed = parseInt($('#new-seed').value, 10) || 1071;
    const wy = parseFloat($('#new-wy').value);
    closeModal('modal-new');
    toast(t('toast.worldGenRun'));
    await tick();
    generateSmartWorld(world, {
      preset: chosenPreset,
      seed,
      waterY: Number.isFinite(wy) ? wy : 10.0,
      mountainMul: +$('#nw-mountain').value || 1.0,
      tempBias: +$('#nw-temp').value || 0,
      moistureBias: +$('#nw-moist').value || 0,
      riverCount: parseInt($('#nw-rivers').value, 10) || 0,
      settlementCount: parseInt($('#nw-towns').value, 10) || 0,
      autoErode: $('#nw-erode').checked,
    });
    await afterWorldReplaced();
    toast(t('toast.worldGenDone', { preset: t('preset.' + chosenPreset), seed, splines: world.splines.length }), 3500);
  };

  const tileMgr = new WorldTileManager(world, afterWorldReplaced, toast);
  const refreshWorldList = async () => {
    const box = $('#world-list');
    box.innerHTML = `<div class="mini">${escHtml(t('common.loading'))}</div>`;
    try {
      const worlds = await tileMgr.listWorlds();
      box.innerHTML = '';
      if (!worlds.length) { box.innerHTML = `<div class="mini">${escHtml(t('world.empty'))}</div>`; return; }
      for (const g of worlds) {
        const row = document.createElement('div');
        row.className = 'save-item';
        row.innerHTML = `<div class="si-info"><b>${escHtml(g.name)}</b><small>${g.cols}×${g.rows} • ${(g.tiles || []).length}</small></div><button class="mini-btn success">${escHtml(t('save.open'))}</button>`;
        row.querySelector('button').onclick = async () => { await tileMgr.openWorld(g); };
        box.appendChild(row);
      }
    } catch { box.innerHTML = `<div class="mini">${escHtml(t('world.noServer'))}</div>`; }
  };
  $('#btn-world').onclick = () => { openModal('modal-world'); tileMgr.renderGridUI(); refreshWorldList(); };
  $('#w-create').onclick = async () => {
    const name = ($('#w-name').value || 'grand-continent').trim();
    const sz = parseInt($('#w-size').value, 10) || 2;
    try {
      await tileMgr.initWorld(name, sz, sz, world.seed);
      refreshWorldList();
      toast(t('toast.worldInit', { name, sz }));
    } catch (e) { toast(t('load.error', { msg: e.message })); }
  };
  $('#w-save-tile').onclick = async () => {
    if (!tileMgr.active) return toast(t('world.needActive'));
    await tileMgr.saveCurrentTile();
    toast(t('world.saved', { tx: tileMgr.tx, tz: tileMgr.tz }));
  };
  $('#w-stitch').onclick = async () => {
    if (!tileMgr.active) return toast(t('world.needActive'));
    const n = await tileMgr.stitchWithNeighbors();
    toast(n ? t('world.stitched', { n }) : t('world.noStitch'));
  };

  const refreshSaveList = async () => {
    const box = $('#save-list');
    box.innerHTML = `<div class="mini">${escHtml(t('common.loading'))}</div>`;
    try {
      const res = await (await fetch('/api/saves')).json();
      box.innerHTML = '';
      if (!res.saves?.length) { box.innerHTML = `<div class="mini">${escHtml(t('save.empty'))}</div>`; return; }
      for (const s of res.saves) {
        const mb = (s.size / (1024 * 1024)).toFixed(2);
        const dt = new Date(s.mtime).toLocaleString(getLang() === 'tr' ? 'tr-TR' : 'en-US');
        const row = document.createElement('div');
        row.className = 'save-item';
        row.innerHTML = `<div class="si-info"><b>${escHtml(s.name)}</b><small>${mb} MB • ${dt}</small></div><button class="mini-btn success">${escHtml(t('save.open'))}</button><button class="mini-btn danger">${escHtml(t('common.delete'))}</button>`;
        const [btnLoad, btnDel] = row.querySelectorAll('button');
        btnLoad.onclick = async () => {
          const ab = await (await fetch(`/api/load?name=${encodeURIComponent(s.name)}`)).arrayBuffer();
          await unpackBinaryAuto(world, ab);
          await afterWorldReplaced();
          closeModal('modal-save');
          toast(t('toast.wmapOpened', { name: s.name }));
        };
        btnDel.onclick = async () => {
          if (!confirm(t('save.confirmDel', { name: s.name }))) return;
          await fetch(`/api/save?name=${encodeURIComponent(s.name)}`, { method: 'DELETE' });
          refreshSaveList();
        };
        box.appendChild(row);
      }
    } catch { box.innerHTML = `<div class="mini">${escHtml(t('save.noServer'))}</div>`; }
  };

  $('#btn-save-modal').onclick = () => { openModal('modal-save'); refreshSaveList(); };
  $('#do-save').onclick = async () => {
    const name = ($('#save-name').value || 'map').trim();
    toast(t('toast.saving'));
    const gz = await packBinaryGzip(world);
    const res = await fetch(`/api/save?name=${encodeURIComponent(name)}`, { method: 'POST', body: gz });
    const data = await res.json();
    if (!data.ok) return toast(t('toast.saveFail'));
    dirtyForAutosave = false; refreshSaveList();
    toast(t('toast.saved', { name: data.name, mb: (data.savedBytes / 1048576).toFixed(2) }));
  };
  $('#do-export').onclick = async () => {
    const name = ($('#save-name').value || 'map').trim();
    toast(t('toast.exportRun'));
    const gz = await packBinaryGzip(world);
    const res = await fetch(`/api/export?name=${encodeURIComponent(name)}`, { method: 'POST', body: gz });
    const data = await res.json();
    if (!data.ok) return toast(t('toast.exportFail'));
    toast(t('toast.exported', { name: data.name }), 3500);
  };
  $('#do-dl').onclick = async () => {
    const name = ($('#save-name').value || 'map').trim();
    const gz = await packBinaryGzip(world);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([gz], { type: 'application/octet-stream' }));
    a.download = `${name}.wmap`;
    a.click();
    toast(t('toast.dlWmap'));
  };
  $('#do-dl-hm').onclick = () => {
    const minH = parseFloat($('#hm-min').value) ?? -20;
    const maxH = parseFloat($('#hm-max').value) ?? 360;
    const raw16 = world.exportHeightmap16(minH, maxH);
    const fname = `heightmap-${N}x${N}-16bit.raw`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([raw16.buffer], { type: 'application/octet-stream' }));
    a.download = fname;
    a.click();
    toast(t('toast.dlHm', { name: fname }));
  };
  $('#do-dl-obj').onclick = () => {
    const objTxt = world.exportTerrainOBJ(6);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([objTxt], { type: 'text/plain;charset=utf-8' }));
    a.download = `terrain-${world.preset}.obj`;
    a.click();
    toast(t('toast.dlObj'));
  };
  $('#do-dl-glb').onclick = async () => {
    try {
      const sz = await exportSceneGLB(world, objMgr, splines, cityMgr, 8);
      toast(t('toast.dlGlb', { mb: (sz / 1048576).toFixed(2) }));
    } catch (err) { toast(t('load.error', { msg: err.message })); }
  };
  $('#do-import-hm').onchange = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    const minH = Number.isFinite(parseFloat($('#hm-min').value)) ? parseFloat($('#hm-min').value) : -20;
    const maxH = Number.isFinite(parseFloat($('#hm-max').value)) ? parseFloat($('#hm-max').value) : 360;
    const oldHeights = new Float32Array(world.heights);
    try {
      if (/\.(raw|r16)$/i.test(f.name)) {
        const ab = await f.arrayBuffer();
        const u16 = new Uint16Array(ab);
        const side = Math.round(Math.sqrt(u16.length));
        if (side * side !== u16.length) throw new Error('RAW file must be a square 16-bit grid');
        world.importHeightmap16(u16, side, side, minH, maxH);
      } else {
        const url = URL.createObjectURL(f);
        const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
        URL.revokeObjectURL(url);
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        world.importHeightmapImageData(ctx.getImageData(0, 0, img.width, img.height), img.width, img.height, minH, maxH);
      }
      const newHeights = new Float32Array(world.heights);
      const applyH = (src) => {
        world.heights.set(src); world.setWaterLevel(world.waterY);
        terrain.rebuildAll(); trees.rebuildFromWorld();
        objMgr.syncGroundInBox(-HALF, -HALF, HALF, HALF);
        poiMgr.syncGroundInBox(-HALF, -HALF, HALF, HALF);
        minimap.bake();
      };
      applyH(newHeights);
      brush.pushCustomAction({ label: 'Import Heightmap', undo: () => applyH(oldHeights), redo: () => applyH(newHeights) });
      closeModal('modal-save');
      toast(t('toast.hmImported', { name: f.name }));
    } catch (err) { toast(t('load.error', { msg: err.message })); }
    e.target.value = '';
  };
  $('#do-upload-wmap').onchange = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    try {
      await unpackBinaryAuto(world, await f.arrayBuffer());
      await afterWorldReplaced(); closeModal('modal-save');
      toast(t('toast.wmapOpened', { name: f.name }));
    } catch (err) { toast(t('load.error', { msg: err.message })); }
    e.target.value = '';
  };

  // Live language change hook — refreshes every single dynamic UI component instantaneously!
  onLangChange(() => {
    syncLangPill();
    $('#drawer-title').textContent = t(`drawer.${mode}`);
    renderSculptGrid();
    renderStampSelect();
    renderBiomeGrid();
    renderSurfaceGrid();
    renderSplineWallTypes();
    splines.renderList();
    renderRegionList();
    renderRegionEditor();
    regions._syncLabelElements();
    renderPoiTypes();
    poiMgr.renderList();
    poiMgr.renderEditor();
    for (const poi of world.pois || []) {
      const el = poiMgr.labelEls.get(poi.id);
      if (el) poiMgr._updateLabelText(el, poi);
    }
    renderTreeSpecies();
    updateTreeCount();
    populateObjCatalog();
    renderPrefabs();
    objMgr.renderOutliner();
    cityMgr.renderList();
    syncWatabouStatus();
    renderWaterStyles();
    renderPresets();
    syncAtmosUI();
    tileMgr.renderGridUI();
    updateReadoutHint();
    if (lastHit) updateReadout(lastHit);
    else {
      $('#ro-biome').textContent = t('ro.biome', { name: t('biome.meadow') });
      $('#ro-region').textContent = t('ro.region', { name: '—' });
    }
    resize();
  });

  // Autosave (3 min)
  setInterval(async () => {
    if (!$('#chk-autosave').checked || !dirtyForAutosave) return;
    try {
      const gz = await packBinaryGzip(world);
      const res = await fetch('/api/save?name=_autosave', { method: 'POST', body: gz });
      const data = await res.json();
      if (data.ok) { dirtyForAutosave = false; toast(t('toast.autosaved'), 1800); }
    } catch { /* ignore */ }
  }, 180000);

  // Pointer & Keyboard
  const updateReadout = (hit) => {
    if (!hit) return;
    $('#ro-xyz').textContent = `X: ${hit.x.toFixed(0)}  Y: ${hit.y.toFixed(1)}  Z: ${hit.z.toFixed(0)}`;
    const bId = world.biomeAt(hit.x, hit.z);
    $('#ro-biome').textContent = t('ro.biome', { name: t('biome.' + bId) });
    const reg = regions.getById(world.regionAt(hit.x, hit.z));
    $('#ro-region').textContent = t('ro.region', { name: reg ? `${reg.name} (${t('common.lvlShort')}${reg.minLvl}-${reg.maxLvl})` : '—' });
  };

  let obDownPt = null;
  let draggingSplinePt = -1;
  canvas.addEventListener('pointermove', (e) => {
    if (walkMode.active) return;
    const ignoreW = mode === 'sculpt' && brush.settings.underwaterPick;
    lastHit = pickGround(e.clientX, e.clientY, ignoreW);
    if (mode === 'spline' && draggingSplinePt >= 0 && lastHit) {
      splines.moveControlPoint(draggingSplinePt, lastHit.x, lastHit.y, lastHit.z);
      dirtyForAutosave = true;
      return;
    }
    if (lastHit) updateReadout(lastHit);
    updateBrushVisual();
  });

  canvas.addEventListener('pointerdown', async (e) => {
    if (walkMode.active || e.button !== 0) return;
    const ignoreW = mode === 'sculpt' && brush.settings.underwaterPick;
    lastHit = pickGround(e.clientX, e.clientY, ignoreW);

    if (mode === 'spline') {
      const hitPt = splines.pickControlPoint(e.clientX, e.clientY, cam, canvas);
      if (hitPt >= 0) {
        splines.selectedPointIdx = hitPt;
        splines._refreshDraftVisual();
        draggingSplinePt = hitPt;
        controls.enabled = false;
        return;
      }
      if (lastHit) { splines.addPoint(lastHit.x, lastHit.y, lastHit.z); dirtyForAutosave = true; }
      return;
    }
    if (mode === 'poi') {
      if (lastHit) {
        const poi = poiMgr.addPoi(lastHit.x, lastHit.z, poiMgr.defaultType);
        toast(t('toast.poiAdded', { name: poi.name }));
      }
      return;
    }
    if (mode === 'city') {
      if (lastHit) {
        const layout = lastWatabouRaw
          ? parseWatabouJSON(lastWatabouRaw, cityMgr.settings.watabouDiam, cityMgr.settings.style)
          : null;
        const city = cityMgr.placeCity(lastHit.x, lastHit.z, layout);
        updateTreeCount();
        minimap.bake();
        dirtyForAutosave = true;
        toast(t('city.toastPlaced', { name: city.name, n: city.buildings.length }), 3000);
      }
      return;
    }
    if (mode === 'object') {
      obDownPt = [e.clientX, e.clientY];
      if (objMgr.subMode === 'scatter' && lastHit) { painting = true; objMgr.beginScatterStroke(); }
      return;
    }
    if (!isBrushMode(mode) || !lastHit) return;

    if (mode === 'sculpt' && brush.settings.sculptTool === 'stamp') {
      if (brush.applyStamp(lastHit.x, lastHit.z)) { minimap.bake(); dirtyForAutosave = true; toast(t('toast.stampDone'), 1400); }
      return;
    }

    painting = true;
    dirtyForAutosave = true;
    brush.beginStroke(mode, lastHit.x, lastHit.z);
    brush.apply(mode, lastHit.x, lastHit.z, 0.05);
    brush.flushGpu(true);
  });

  addEventListener('pointerup', async (e) => {
    if (draggingSplinePt >= 0) { draggingSplinePt = -1; controls.enabled = true; }
    if (painting) {
      painting = false;
      if (isBrushMode(mode)) {
        brush.endStroke(); brush.flushGpu(false);
        if (mode === 'region') regions.recomputeCentroids();
        if (mode === 'tree') updateTreeCount();
        if (brush.minimapDirty) { minimap.bake(); brush.minimapDirty = false; }
      } else if (mode === 'object' && objMgr.subMode === 'scatter') {
        const n = objMgr.endScatterStroke();
        if (n) toast(t('toast.scattered', { n }), 1600);
      }
    }
    if (mode === 'object' && obDownPt && e.button === 0) {
      const dist = Math.hypot(e.clientX - obDownPt[0], e.clientY - obDownPt[1]);
      obDownPt = null;
      if (dist > 6 || objMgr.tc.dragging) return;
      if (objMgr.subMode === 'place') {
        const hit = pickGround(e.clientX, e.clientY, false);
        if (!hit) return;
        const rec = await objMgr.spawn($('#obj-type').value, [hit.x, hit.y, hit.z], { recordUndo: true, selectIt: false });
        if (rec) toast(t('toast.objAdded', { name: objMgr.getLabelForType(rec.type) }));
        return;
      }
      if (objMgr.subMode === 'prefab') {
        const hit = pickGround(e.clientX, e.clientY, false);
        if (!hit) return;
        await objMgr.spawnPrefab(objMgr.prefabId, hit.x, hit.z);
        return;
      }
      if (objMgr.subMode === 'select') {
        const oid = objMgr.pickObject(e.clientX, e.clientY);
        if (oid) objMgr.select(oid, e.ctrlKey || e.metaKey, false);
      }
    }
  });

  canvas.addEventListener('wheel', (e) => {
    if (!e.altKey || walkMode.active) return;
    e.preventDefault();
    brush.settings.radius = Math.max(4, Math.min(160, brush.settings.radius + (e.deltaY < 0 ? 4 : -4)));
    $('#br-r').value = brush.settings.radius; $('#br-r-txt').textContent = `${brush.settings.radius} m`;
    updateBrushVisual();
  }, { passive: false });

  const keys = {};
  addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,select,textarea')) return;
    if (e.key === '?' || e.code === 'F1') { e.preventDefault(); $('#modal-help').classList.toggle('hidden'); return; }
    if (e.code === 'Escape') {
      if (walkMode.active) { setMode('orbit'); return; }
      $$('.modal:not(.hidden)').forEach((m) => m.classList.add('hidden'));
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyY' || (e.shiftKey && e.code === 'KeyZ'))) { e.preventDefault(); doRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') { e.preventDefault(); $('#do-save').click(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyD' && mode === 'object') { e.preventDefault(); $('#obj-dup').click(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC' && mode === 'object') { e.preventDefault(); objMgr.copySelected(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV' && mode === 'object') { e.preventDefault(); objMgr.pasteClipboard(10); return; }
    if (e.code === 'KeyF') { setMode('walk'); return; }
    if (!walkMode.active) {
      if (mode === 'object' && (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3')) {
        const map = { Digit1: 'translate', Digit2: 'rotate', Digit3: 'scale' };
        document.querySelector(`[data-ogiz="${map[e.code]}"]`)?.click();
        return;
      }
      if (e.code === 'KeyV') { setMode('orbit'); return; }
      if (e.code === 'KeyB') { setMode(mode === 'sculpt' ? 'orbit' : 'sculpt'); return; }
      if (e.code === 'KeyG') { setMode(mode === 'biome' ? 'orbit' : 'biome'); return; }
      if (e.code === 'KeyY') { setMode(mode === 'surface' ? 'orbit' : 'surface'); return; }
      if (e.code === 'KeyP') { setMode(mode === 'spline' ? 'orbit' : 'spline'); return; }
      if (e.code === 'KeyR') { setMode(mode === 'region' ? 'orbit' : 'region'); return; }
      if (e.code === 'KeyM') { setMode(mode === 'poi' ? 'orbit' : 'poi'); return; }
      if (e.code === 'KeyT') { setMode(mode === 'tree' ? 'orbit' : 'tree'); return; }
      if (e.code === 'KeyO') { setMode(mode === 'object' ? 'orbit' : 'object'); return; }
      if (e.code === 'KeyK') { setMode(mode === 'city' ? 'orbit' : 'city'); return; }
      if (e.code === 'KeyC') { setMode(mode === 'atmos' ? 'orbit' : 'atmos'); return; }
      if (e.code === 'BracketLeft') { brush.settings.radius = Math.max(4, brush.settings.radius - 4); $('#br-r').value = brush.settings.radius; $('#br-r-txt').textContent = `${brush.settings.radius} m`; updateBrushVisual(); return; }
      if (e.code === 'BracketRight') { brush.settings.radius = Math.min(160, brush.settings.radius + 4); $('#br-r').value = brush.settings.radius; $('#br-r-txt').textContent = `${brush.settings.radius} m`; updateBrushVisual(); return; }
      if (mode === 'sculpt' && /^Digit[0-9]$/.test(e.code)) {
        const d = +e.code[5];
        const idx = d === 0 ? 9 : d - 1;
        const tool = SCULPT_TOOLS[idx];
        if (tool) document.querySelector(`[data-sculpt="${tool.id}"]`)?.click();
        return;
      }
      if (mode === 'object' && (e.code === 'Delete' || e.code === 'Backspace') && objMgr.selectedIds.size) { e.preventDefault(); $('#obj-del').click(); return; }
    }
    keys[e.code] = 1;
  });
  addEventListener('keyup', (e) => { keys[e.code] = 0; });

  const resize = () => {
    const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio || 1, Q.px || 1.5);
    R.setPixelRatio(pr);
    R.setSize(w, h, false);
    post.size(Math.round(w * pr), Math.round(h * pr), Q);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const tb = $('#topbar');
    if (tb) document.documentElement.style.setProperty('--topbar-bottom', `${Math.ceil(tb.getBoundingClientRect().bottom)}px`);
  };
  addEventListener('resize', resize);
  resize();

  let sw = [0, 1, 0, 0];
  const applySeason = (dt, snowOverride = -1) => {
    const k = Math.min(1, dt * 2.2);
    let total = 0;
    for (let i = 0; i < 4; i++) { sw[i] += ((i === clock.season ? 1 : 0) - sw[i]) * k; total += sw[i]; }
    const mixC = (u, j) => {
      u.value.setRGB(0, 0, 0);
      for (let i = 0; i < 4; i++) { const c = SEA[i][j], a = sw[i] / total; u.value.r += c.r * a; u.value.g += c.g * a; u.value.b += c.b * a; }
    };
    const mixN = (u, j) => { u.value = 0; for (let i = 0; i < 4; i++) u.value += (SEA[i][j] * sw[i]) / total; };
    mixC(U.uGrassA, 0); mixC(U.uGrassB, 1); mixC(U.uGrassDry, 2); mixC(U.uWheat, 3); mixC(U.uCropCol, 4);
    mixN(U.uWheatH, 5); mixN(U.uLeaf, 6); mixN(U.uSpring, 7); mixN(U.uAutumn, 8); mixN(U.uSnow, 9);
    if (snowOverride >= 0) U.uSnow.value = snowOverride;
    trees.season(sw.map((v) => v / total));
  };

  for (let i = 0; i < 12; i++) { applySeason(1, world.climate.snowOverride); weather.update(1, world.climate.weatherMode, clock.season, world.climate); }
  for (let i = 0; i < 60; i++) terrain.update(cam.position, Q.view, 16);

  const bar = $('#yuk-bar');
  if (bar) bar.style.width = '100%';
  $('#yuk').classList.add('gizli');
  updateReadoutHint();
  $('#ro-biome').textContent = t('ro.biome', { name: t('biome.meadow') });
  $('#ro-region').textContent = t('ro.region', { name: '—' });
  toast(t('toast.ready'), 3800);

  const dir = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), mv = new THREE.Vector3();
  let last = performance.now(), frames = 0, ft = 0, mmTimer = 0;

  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frames++; ft += dt;
    if (ft >= 0.7) { $('#fps').textContent = `${Math.round(frames / ft)} FPS`; frames = 0; ft = 0; }

    if (walkMode.active) {
      walkMode.update(dt, keys);
    } else {
      if (camGoal) {
        camGoal.f += dt * 1.4;
        cam.position.lerp(camGoal.p, 0.085);
        controls.target.lerp(camGoal.t, 0.085);
        if (camGoal.f >= 1 || cam.position.distanceTo(camGoal.p) < 2) camGoal = null;
      }
      const spd = (keys.ShiftLeft ? 280 : 120) * dt;
      cam.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
      right.crossVectors(fwd, THREE.Object3D.DEFAULT_UP).normalize();
      mv.set(0, 0, 0);
      if (keys.KeyW || keys.ArrowUp) mv.add(fwd);
      if (keys.KeyS || keys.ArrowDown) mv.sub(fwd);
      if (keys.KeyD || keys.ArrowRight) mv.add(right);
      if (keys.KeyA || keys.ArrowLeft) mv.sub(right);
      if (mv.lengthSq() > 0) { mv.normalize().multiplyScalar(spd); cam.position.add(mv); controls.target.add(mv); camGoal = null; }
      controls.update();
      const minY = Math.max(world.heightAt(cam.position.x, cam.position.z), world.waterY) + 2.5;
      if (cam.position.y < minY) cam.position.y = minY;
    }

    if (painting && lastHit && !walkMode.active) {
      if (isBrushMode(mode)) {
        brush.apply(mode, lastHit.x, lastHit.z, dt);
        brush.flushGpu(true);
        mmTimer += dt;
        if (mmTimer > 0.16 && brush.minimapDirty) { minimap.bake(); brush.minimapDirty = false; mmTimer = 0; }
      } else if (mode === 'object' && objMgr.subMode === 'scatter') {
        objMgr.scatterAt(lastHit.x, lastHit.z, brush.settings.radius, dt);
      }
    }

    let effWeather = world.climate.weatherMode;
    let effFog = world.climate.fogMul;
    let effWind = world.climate.windMul;
    if (world.climate.autoZoneClimate) {
      const rx = walkMode.active ? cam.position.x : controls.target.x;
      const rz = walkMode.active ? cam.position.z : controls.target.z;
      const zReg = regions.getById(world.regionAt(rx, rz));
      if (zReg) {
        effWeather = zReg.weatherMode ?? effWeather;
        effFog = zReg.fogMul ?? effFog;
        effWind = zReg.windMul ?? effWind;
      }
    }

    clock.tick(dt);
    if (clock.running) {
      world.climate.hour = clock.hour;
      $('#at-hour').value = clock.hour;
      $('#at-hour-txt').textContent = fmtHour(clock.hour);
    }

    U.uTime.value += dt;
    applySeason(dt, world.climate.snowOverride);
    weather.update(dt, effWeather, clock.season, {
      snowOverride: world.climate.snowOverride,
      wetOverride: world.climate.wetOverride,
      cloudCover: world.climate.cloudCover,
      windMul: effWind,
    });

    cam.getWorldDirection(dir);
    U.uUnderwater.value = cam.position.y < world.waterY - 0.15 ? 1.0 : 0.0;
    sky.update(clock, cam.position, dir, weather, { fogMul: effFog, exposureMul: world.climate.exposureMul });
    terrain.update(cam.position, Q.view, 4);
    trees.update(cam.position);
    grass.update(cam.position, dir, Math.max(world.waterY, world.heightAt(cam.position.x, cam.position.z)));
    objMgr.rebuildBatches();
    lightPool.update(cam.position, objMgr.records, U.uTime.value, U.uNight.value);
    particles.update(dt, cam.position, objMgr.records, effWind);
    if (sound.enabled) {
      let nearFire = 999;
      for (const r of objMgr.records) {
        if (r.type !== 'ates') continue;
        const d = cam.position.distanceTo(r.mesh.position);
        if (d < nearFire) nearFire = d;
      }
      sound.update(dt, { windMul: effWind, rainAmt: weather.rain, camAboveWater: cam.position.y - world.waterY, nearFireDist: nearFire });
    }
    regions.updateLabels(cam, innerWidth, innerHeight);
    poiMgr.updateLabels(cam, innerWidth, innerHeight);
    minimap.render(cam.position, dir, lastHit, brush.settings.radius, showsBrushRing());

    post.render(scene, cam, sky.exposure, world.climate.bloomMul);
  }
  requestAnimationFrame(loop);
}

start().catch((e) => {
  console.error(e);
  $('#yuk-txt').textContent = t('load.error', { msg: e.message });
});
