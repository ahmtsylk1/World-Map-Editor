// Birleşik Fırça Motoru + Evrensel Undo/Redo (Arazi, Biyom, Yüzey, Bölge, Ağaç + Özel İşlem Hook'ları):
// Hidrolik/Termal Erozyon, Damga (Stamp) Fırçaları, Kısmi GPU Yükleme ve Obje Yükseklik Senkronu!
import { SIZE, HALF, N, MAP_RES } from '../engine/shared.js';
import { makeRng, makeNoise } from '../engine/rng.js';
import { erodeHydraulic, erodeThermal, sampleStamp } from './erosion.js';

const MAX_UNDO = 40;

export const SCULPT_TOOLS = [
  { id: 'raise',    label: '▲ Yükselt',      color: '#62e88c' },
  { id: 'lower',    label: '▼ Alçalt',       color: '#ffb357' },
  { id: 'flatten',  label: '═ Düzleştir',    color: '#ffffff' },
  { id: 'smooth',   label: '~ Yumuşat',      color: '#9ad0ff' },
  { id: 'mountain', label: '⛰ Dağ',          color: '#c58bff' },
  { id: 'river',    label: '≈ Su / Nehir',   color: '#2ec4ff' },
  { id: 'terrace',  label: '▤ Terasla',      color: '#e5cf70' },
  { id: 'noise',    label: '✦ Pürüz',        color: '#ff90b3' },
  { id: 'erode',    label: '💧 Erozyon',     color: '#52b8ff' },
  { id: 'stamp',    label: '🏔 Damga',       color: '#ffcf6a' },
];

export const BIOME_COLOR_MAP = {
  meadow: '#6ca13d', forest: '#3f6e2d', desert: '#d8b464', snow: '#dce9f8',
  volcanic: '#5c5558', swamp: '#697a52', mesa: '#b86843', sakura: '#d88fa1',
  cliff: '#9e9b96', lava: '#f25c1d',
};

const BIOME_CHANNEL = {
  desert:   ['A', 0],
  snow:     ['A', 1],
  volcanic: ['A', 2],
  swamp:    ['A', 3],
  mesa:     ['B', 0],
  sakura:   ['B', 1],
  cliff:    ['B', 2],
  lava:     ['B', 3],
};

function computeFalloff(t, mode) {
  if (mode === 'sharp') return Math.pow(t, 0.45);
  if (mode === 'medium') return t;
  return t * t * (3 - 2 * t);
}

export class BrushEngine {
  constructor(world, terrain, trees, onTerrainChanged = null) {
    this.world = world;
    this.terrain = terrain;
    this.trees = trees;
    this.onTerrainChanged = onTerrainChanged;
    this.undoStack = [];
    this.redoStack = [];
    this.activeStroke = null;
    this.dirtyTerrainBox = null;
    this.dirtySurfBox = null;
    this.dirtySurfaces = false;
    this.dirtyBiomes = false;
    this.dirtyRegions = false;
    this.minimapDirty = false;
    this.rng = makeRng(4242);
    this.noise = makeNoise(1071);
    this._erodeTick = 0;

    this.settings = {
      radius: 36,
      strength: 1.0,
      falloff: 'soft',
      sculptTool: 'raise',
      terraceStep: 8,
      flattenLocked: false,
      flattenY: 22,
      stampId: 'volcano',
      stampRot: 0,
      stampInvert: false,
      underwaterPick: true,
      autoSnapObjects: true,
      biome: 'desert',
      surface: 'road',
      regionId: 1,
      paintRegionBiome: true,
      treeSpecies: 'mixed',
      treeErase: false,
      treeDensity: 0.75,
      treeMinScale: 0.75,
      treeMaxScale: 1.32,
      treeSpacing: 6.0,
    };
  }

  _markTerrain(x0, z0, x1, z1) {
    if (!this.dirtyTerrainBox) this.dirtyTerrainBox = { x0, z0, x1, z1 };
    else {
      this.dirtyTerrainBox.x0 = Math.min(this.dirtyTerrainBox.x0, x0);
      this.dirtyTerrainBox.z0 = Math.min(this.dirtyTerrainBox.z0, z0);
      this.dirtyTerrainBox.x1 = Math.max(this.dirtyTerrainBox.x1, x1);
      this.dirtyTerrainBox.z1 = Math.max(this.dirtyTerrainBox.z1, z1);
    }
    this.minimapDirty = true;
  }

  _markSurf(x0, z0, x1, z1) {
    this.dirtySurfaces = true;
    this.minimapDirty = true;
    if (!this.dirtySurfBox) this.dirtySurfBox = { x0, z0, x1, z1 };
    else {
      this.dirtySurfBox.x0 = Math.min(this.dirtySurfBox.x0, x0);
      this.dirtySurfBox.z0 = Math.min(this.dirtySurfBox.z0, z0);
      this.dirtySurfBox.x1 = Math.max(this.dirtySurfBox.x1, x1);
      this.dirtySurfBox.z1 = Math.max(this.dirtySurfBox.z1, z1);
    }
  }

  pushCustomAction(action) {
    if (!action || typeof action.undo !== 'function' || typeof action.redo !== 'function') return;
    this.undoStack.push({ custom: true, label: action.label || 'İşlem', undo: action.undo, redo: action.redo });
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  createEmptyStroke(mode = 'sculpt') {
    return {
      mode,
      h: new Map(),
      sA: new Map(),
      sB: new Map(),
      bA: new Map(),
      bB: new Map(),
      reg: new Map(),
      treeAdded: [],
      treeRemoved: [],
    };
  }

  commitExternalStroke(st) {
    if (!st) return false;
    const hasChanges = st.h.size || st.sA.size || st.sB.size || st.bA.size || st.bB.size || st.reg.size || st.treeAdded.length || st.treeRemoved.length;
    if (!hasChanges) return false;
    this.undoStack.push(st);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack.length = 0;
    return true;
  }

  beginStroke(mode, cx, cz) {
    this.activeStroke = this.createEmptyStroke(mode);
    if (mode === 'sculpt' && this.settings.sculptTool === 'flatten' && !this.settings.flattenLocked) {
      this.settings.flattenY = this.world.heightAt(cx, cz);
    }
  }

  endStroke() {
    const st = this.activeStroke;
    this.activeStroke = null;
    this.terrain.onStrokeEnd();
    if (!st) return false;
    return this.commitExternalStroke(st);
  }

  apply(mode, cx, cz, dt) {
    if (mode === 'sculpt') this._applySculpt(cx, cz, dt);
    else if (mode === 'biome') this._applyBiome(cx, cz, dt, this.settings.biome);
    else if (mode === 'surface') this._applySurface(cx, cz, dt);
    else if (mode === 'region') this._applyRegion(cx, cz, dt);
    else if (mode === 'tree') this._applyTree(cx, cz, dt);
  }

  applyStamp(cx, cz) {
    const H = this.world.heights, W = this.world.water;
    const wy = this.world.waterY;
    const rad = Math.max(8, this.settings.radius * 1.4);
    const amp = 42 * this.settings.strength * (this.settings.stampInvert ? -1 : 1);
    const ang = (this.settings.stampRot * Math.PI) / 180;
    const c = Math.cos(ang), s = Math.sin(ang);
    const i0 = Math.max(1, Math.floor(cx - rad + HALF));
    const i1 = Math.min(N - 2, Math.ceil(cx + rad + HALF));
    const j0 = Math.max(1, Math.floor(cz - rad + HALF));
    const j1 = Math.min(N - 2, Math.ceil(cz + rad + HALF));
    const st = this.createEmptyStroke('sculpt');
    let any = false;

    for (let j = j0; j <= j1; j++) {
      const dz = j - HALF - cz;
      for (let i = i0; i <= i1; i++) {
        const dx = i - HALF - cx;
        if (dx * dx + dz * dz > rad * rad) continue;
        const u = (dx * c - dz * s) / rad;
        const v = (dx * s + dz * c) / rad;
        const val = sampleStamp(this.settings.stampId, u, v);
        if (Math.abs(val) < 0.0005) continue;
        const k = j * N + i;
        const oldH = H[k], oldW = W[k];
        const newH = Math.max(-18, Math.min(355, oldH + val * amp));
        const newW = newH < wy ? wy : -999;
        if (Math.abs(newH - oldH) > 0.0005) {
          st.h.set(k, [oldH, oldW, newH, newW]);
          H[k] = newH;
          W[k] = newW;
          any = true;
        }
      }
    }
    if (any) {
      this._markTerrain(i0, j0, i1, j1);
      this.trees.syncHeightsInBox(i0 - HALF - 2, j0 - HALF - 2, i1 - HALF + 2, j1 - HALF + 2);
      if (this.settings.autoSnapObjects && this.onTerrainChanged) {
        this.onTerrainChanged(i0 - HALF - 2, j0 - HALF - 2, i1 - HALF + 2, j1 - HALF + 2);
      }
      this.flushGpu(false);
      this.terrain.onStrokeEnd();
      this.commitExternalStroke(st);
      return true;
    }
    return false;
  }

  runGlobalErosion(type = 'hydraulic', amount = 1.0) {
    const st = this.createEmptyStroke('sculpt');
    const box = type === 'thermal'
      ? erodeThermal(this.world, { radius: 0, iterations: Math.max(1, Math.round(3 * amount)), talus: 0.52, rate: 0.42 }, st)
      : erodeHydraulic(this.world, { radius: 0, droplets: Math.round(32000 * amount), seed: (this.world.seed + Math.floor(Math.random() * 9999)) >>> 0 }, st);
    if (box) {
      this._markTerrain(box.x0, box.z0, box.x1, box.z1);
      this.trees.syncHeightsInBox(-HALF, -HALF, HALF, HALF);
      if (this.settings.autoSnapObjects && this.onTerrainChanged) {
        this.onTerrainChanged(-HALF, -HALF, HALF, HALF);
      }
      this.flushGpu(false);
      this.terrain.onStrokeEnd();
      this.commitExternalStroke(st);
      return st.h.size;
    }
    return 0;
  }

  _applySculpt(cx, cz, dt) {
    const H = this.world.heights, W = this.world.water, SB = this.world.surfB;
    const tool = this.settings.sculptTool;
    if (tool === 'stamp') return; // Stamp tek tıkla uygulanır

    const rad = this.settings.radius;
    const str = this.settings.strength;
    const st = this.activeStroke;

    if (tool === 'erode') {
      this._erodeTick++;
      const droplets = Math.max(40, Math.round(180 * str * Math.min(2, dt * 35)));
      const box = erodeHydraulic(this.world, {
        cx, cz, radius: rad, droplets, seed: 5000 + this._erodeTick * 97,
      }, st);
      if (box) {
        this._markTerrain(box.x0, box.z0, box.x1, box.z1);
        this.trees.syncHeightsInBox(box.x0 - HALF - 2, box.z0 - HALF - 2, box.x1 - HALF + 2, box.z1 - HALF + 2);
        if (this.settings.autoSnapObjects && this.onTerrainChanged) {
          this.onTerrainChanged(box.x0 - HALF - 2, box.z0 - HALF - 2, box.x1 - HALF + 2, box.z1 - HALF + 2);
        }
      }
      return;
    }

    const fallMode = this.settings.falloff;
    const i0 = Math.max(1, Math.floor(cx - rad + HALF));
    const i1 = Math.min(N - 2, Math.ceil(cx + rad + HALF));
    const j0 = Math.max(1, Math.floor(cz - rad + HALF));
    const j1 = Math.min(N - 2, Math.ceil(cz + rad + HALF));
    const step = Math.min(1, dt * 13) * str;
    const wy = this.world.waterY;

    let smoothBuf = null;
    const bw = i1 - i0 + 1;
    if (tool === 'smooth') {
      smoothBuf = new Float32Array(bw * (j1 - j0 + 1));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        let s = 0, c = 0;
        for (let dy = -2; dy <= 2; dy += 2) for (let dx = -2; dx <= 2; dx += 2) {
          const xx = Math.min(N - 1, Math.max(0, i + dx));
          const zz = Math.min(N - 1, Math.max(0, j + dy));
          s += H[zz * N + xx]; c++;
        }
        smoothBuf[(j - j0) * bw + (i - i0)] = s / c;
      }
    }

    const flatTarget = this.settings.flattenY;
    const tStep = Math.max(2, this.settings.terraceStep);
    let any = false;
    let sMinX = SIZE, sMinZ = SIZE, sMaxX = 0, sMaxZ = 0, sAny = false;

    for (let j = j0; j <= j1; j++) {
      const dz = j - HALF - cz;
      for (let i = i0; i <= i1; i++) {
        const dx = i - HALF - cx;
        const d = Math.hypot(dx, dz);
        if (d > rad) continue;
        const t = 1 - d / rad;
        const f = computeFalloff(t, fallMode);
        const k = j * N + i;
        const oldH = H[k], oldW = W[k];
        let newH = oldH;

        if (tool === 'raise') newH = Math.min(340, oldH + f * step * 10.0);
        else if (tool === 'lower') newH = Math.max(-18, oldH - f * step * 10.0);
        else if (tool === 'flatten') newH = oldH + (flatTarget - oldH) * Math.min(1, f * step * 0.8);
        else if (tool === 'smooth') newH = oldH + (smoothBuf[(j - j0) * bw + (i - i0)] - oldH) * Math.min(1, f * step * 0.72);
        else if (tool === 'mountain') {
          const wx = i - HALF, wz = j - HALF;
          const ridge = 0.25 + 0.95 * this.noise.ridged(wx * 0.011 + 4.1, wz * 0.011 - 2.3, 4);
          newH = Math.min(355, oldH + Math.pow(t, 1.2) * step * 17.5 * ridge);
        } else if (tool === 'river') {
          const target = wy - 5.2;
          newH = oldH + (target - oldH) * Math.min(1, f * step * 0.9);
          if (j < SIZE && i < SIZE) {
            const sIdx = j * SIZE + i;
            const o = sIdx * 4 + 2;
            const oldP = SB[o];
            const newP = Math.min(255, Math.max(oldP, Math.round(f * 235)));
            if (newP !== oldP) {
              if (st) {
                const prev = st.sB.get(sIdx);
                if (!prev) st.sB.set(sIdx, [SB[sIdx * 4], SB[sIdx * 4 + 1], oldP, SB[sIdx * 4 + 3], SB[sIdx * 4], SB[sIdx * 4 + 1], newP, SB[sIdx * 4 + 3]]);
                else prev[6] = newP;
              }
              SB[o] = newP;
              if (i < sMinX) sMinX = i; if (i > sMaxX) sMaxX = i;
              if (j < sMinZ) sMinZ = j; if (j > sMaxZ) sMaxZ = j;
              sAny = true;
            }
          }
        } else if (tool === 'terrace') {
          const stepped = Math.round(oldH / tStep) * tStep;
          newH = oldH + (stepped - oldH) * Math.min(1, f * step * 0.65);
        } else if (tool === 'noise') {
          const wx = i - HALF, wz = j - HALF;
          const n = this.noise.fbm(wx * 0.025, wz * 0.025, 4);
          newH = Math.max(-18, Math.min(340, oldH + n * f * step * 5.2));
        }

        const newW = newH < wy ? wy : -999;
        if (Math.abs(newH - oldH) > 0.0005) {
          if (st) {
            const rec = st.h.get(k);
            if (!rec) st.h.set(k, [oldH, oldW, newH, newW]);
            else { rec[2] = newH; rec[3] = newW; }
          }
          H[k] = newH;
          W[k] = newW;
          any = true;
        }
      }
    }
    if (sAny) this._markSurf(sMinX, sMinZ, sMaxX, sMaxZ);
    if (any) {
      this._markTerrain(i0, j0, i1, j1);
      this.trees.syncHeightsInBox(i0 - HALF - 2, j0 - HALF - 2, i1 - HALF + 2, j1 - HALF + 2);
      if (this.settings.autoSnapObjects && this.onTerrainChanged) {
        this.onTerrainChanged(i0 - HALF - 2, j0 - HALF - 2, i1 - HALF + 2, j1 - HALF + 2);
      }
    }
  }

  _applyBiome(cx, cz, dt, biomeId) {
    const A = this.world.biomeA, B = this.world.biomeB, SA = this.world.surfA;
    const st = this.activeStroke;
    const rad = this.settings.radius;
    const rate = Math.min(1, dt * 6.5 * this.settings.strength);
    const mRad = Math.max(1, Math.ceil((rad / SIZE) * MAP_RES));
    const cmx = Math.floor(((cx + HALF) / SIZE) * MAP_RES);
    const cmz = Math.floor(((cz + HALF) / SIZE) * MAP_RES);
    const x0 = Math.max(0, cmx - mRad), x1 = Math.min(MAP_RES - 1, cmx + mRad);
    const z0 = Math.max(0, cmz - mRad), z1 = Math.min(MAP_RES - 1, cmz + mRad);
    const ch = BIOME_CHANNEL[biomeId] || null;
    let changed = false;

    for (let mz = z0; mz <= z1; mz++) {
      const wz = ((mz + 0.5) / MAP_RES) * SIZE - HALF;
      for (let mx = x0; mx <= x1; mx++) {
        const wx = ((mx + 0.5) / MAP_RES) * SIZE - HALF;
        const d = Math.hypot(wx - cx, wz - cz);
        if (d > rad) continue;
        const f = computeFalloff(1 - d / rad, this.settings.falloff) * rate;
        if (f < 0.004) continue;
        const idx = mz * MAP_RES + mx, o = idx * 4;
        const oldA = [A[o], A[o + 1], A[o + 2], A[o + 3]];
        const oldB = [B[o], B[o + 1], B[o + 2], B[o + 3]];

        const keep = 1 - f;
        for (let c = 0; c < 4; c++) {
          A[o + c] = Math.round(A[o + c] * keep);
          B[o + c] = Math.round(B[o + c] * keep);
        }
        if (ch) {
          const arr = ch[0] === 'A' ? A : B;
          arr[o + ch[1]] = Math.min(255, Math.round(arr[o + ch[1]] + f * 255));
        }

        if (st) {
          const ra = st.bA.get(idx);
          if (!ra) st.bA.set(idx, [...oldA, A[o], A[o + 1], A[o + 2], A[o + 3]]);
          else { ra[4] = A[o]; ra[5] = A[o + 1]; ra[6] = A[o + 2]; ra[7] = A[o + 3]; }
          const rb = st.bB.get(idx);
          if (!rb) st.bB.set(idx, [...oldB, B[o], B[o + 1], B[o + 2], B[o + 3]]);
          else { rb[4] = B[o]; rb[5] = B[o + 1]; rb[6] = B[o + 2]; rb[7] = B[o + 3]; }
        }
        changed = true;
      }
    }

    if (biomeId === 'forest' || biomeId === 'meadow' || biomeId === 'desert' || biomeId === 'snow' || biomeId === 'lava') {
      const si0 = Math.max(0, Math.floor(cx - rad + HALF)), si1 = Math.min(SIZE - 1, Math.ceil(cx + rad + HALF));
      const sj0 = Math.max(0, Math.floor(cz - rad + HALF)), sj1 = Math.min(SIZE - 1, Math.ceil(cz + rad + HALF));
      const target = biomeId === 'forest' ? 230 : 0;
      const step = Math.min(1, dt * 8 * this.settings.strength);
      let sAny = false;
      for (let j = sj0; j <= sj1; j += 2) for (let i = si0; i <= si1; i += 2) {
        const d = Math.hypot(i - HALF - cx, j - HALF - cz);
        if (d > rad) continue;
        const f = computeFalloff(1 - d / rad, this.settings.falloff) * step;
        for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) {
          const xx = Math.min(SIZE - 1, i + di), zz = Math.min(SIZE - 1, j + dj);
          const sIdx = zz * SIZE + xx, oo = sIdx * 4 + 3;
          const nv = Math.round(SA[oo] + (target - SA[oo]) * f);
          if (nv !== SA[oo]) {
            if (st) {
              const prev = st.sA.get(sIdx);
              if (!prev) st.sA.set(sIdx, [SA[sIdx * 4], SA[sIdx * 4 + 1], SA[sIdx * 4 + 2], SA[oo], SA[sIdx * 4], SA[sIdx * 4 + 1], SA[sIdx * 4 + 2], nv]);
              else prev[7] = nv;
            }
            SA[oo] = nv;
            sAny = true;
          }
        }
      }
      if (sAny) this._markSurf(si0, sj0, si1, sj1);
    }

    if (changed) { this.dirtyBiomes = true; this.minimapDirty = true; }
  }

  _applySurface(cx, cz, dt) {
    const SA = this.world.surfA, SB = this.world.surfB;
    const surf = this.settings.surface;
    const rad = this.settings.radius;
    const step = Math.min(1, dt * 10 * this.settings.strength);
    const i0 = Math.max(0, Math.floor(cx - rad + HALF)), i1 = Math.min(SIZE - 1, Math.ceil(cx + rad + HALF));
    const j0 = Math.max(0, Math.floor(cz - rad + HALF)), j1 = Math.min(SIZE - 1, Math.ceil(cz + rad + HALF));
    const st = this.activeStroke;
    let changed = false;

    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(i - HALF - cx, j - HALF - cz);
      if (d > rad) continue;
      const f = computeFalloff(1 - d / rad, this.settings.falloff) * step;
      const sIdx = j * SIZE + i, o = sIdx * 4;
      const oA = [SA[o], SA[o + 1], SA[o + 2], SA[o + 3]];
      const oB = [SB[o], SB[o + 1], SB[o + 2], SB[o + 3]];

      if (surf === 'road') SA[o] = Math.min(255, Math.round(SA[o] + (255 - SA[o]) * f));
      else if (surf === 'cobble') {
        SA[o] = Math.min(255, Math.round(SA[o] + (255 - SA[o]) * f));
        SB[o + 1] = Math.min(255, Math.round(SB[o + 1] + (255 - SB[o + 1]) * f));
      } else if (surf === 'wheat') {
        SA[o + 1] = Math.min(255, Math.round(SA[o + 1] + (255 - SA[o + 1]) * f));
        SB[o + 3] = 64;
      } else if (surf === 'crop') {
        SA[o + 2] = Math.min(255, Math.round(SA[o + 2] + (255 - SA[o + 2]) * f));
        SB[o + 3] = 128;
      } else if (surf === 'pebble') {
        SB[o + 2] = Math.min(255, Math.round(SB[o + 2] + (255 - SB[o + 2]) * f));
      } else if (surf === 'surf_erase') {
        const keep = 1 - f;
        SA[o] = Math.round(SA[o] * keep);
        SA[o + 1] = Math.round(SA[o + 1] * keep);
        SA[o + 2] = Math.round(SA[o + 2] * keep);
        SB[o + 1] = Math.round(SB[o + 1] * keep);
        SB[o + 2] = Math.round(SB[o + 2] * keep);
      }

      if (st && (oA[0] !== SA[o] || oA[1] !== SA[o + 1] || oA[2] !== SA[o + 2] || oA[3] !== SA[o + 3])) {
        const ra = st.sA.get(sIdx);
        if (!ra) st.sA.set(sIdx, [...oA, SA[o], SA[o + 1], SA[o + 2], SA[o + 3]]);
        else { ra[4] = SA[o]; ra[5] = SA[o + 1]; ra[6] = SA[o + 2]; ra[7] = SA[o + 3]; }
      }
      if (st && (oB[0] !== SB[o] || oB[1] !== SB[o + 1] || oB[2] !== SB[o + 2] || oB[3] !== SB[o + 3])) {
        const rb = st.sB.get(sIdx);
        if (!rb) st.sB.set(sIdx, [...oB, SB[o], SB[o + 1], SB[o + 2], SB[o + 3]]);
        else { rb[4] = SB[o]; rb[5] = SB[o + 1]; rb[6] = SB[o + 2]; rb[7] = SB[o + 3]; }
      }
      changed = true;
    }
    if (changed) this._markSurf(i0, j0, i1, j1);
  }

  _applyRegion(cx, cz, dt) {
    const RG = this.world.regionMap;
    const rid = this.settings.regionId;
    const rad = this.settings.radius;
    const mRad = Math.max(1, Math.ceil((rad / SIZE) * MAP_RES));
    const cmx = Math.floor(((cx + HALF) / SIZE) * MAP_RES);
    const cmz = Math.floor(((cz + HALF) / SIZE) * MAP_RES);
    const x0 = Math.max(0, cmx - mRad), x1 = Math.min(MAP_RES - 1, cmx + mRad);
    const z0 = Math.max(0, cmz - mRad), z1 = Math.min(MAP_RES - 1, cmz + mRad);
    const st = this.activeStroke;
    let changed = false;

    for (let mz = z0; mz <= z1; mz++) {
      const wz = ((mz + 0.5) / MAP_RES) * SIZE - HALF;
      for (let mx = x0; mx <= x1; mx++) {
        const wx = ((mx + 0.5) / MAP_RES) * SIZE - HALF;
        if (Math.hypot(wx - cx, wz - cz) > rad) continue;
        const idx = mz * MAP_RES + mx;
        const oldR = RG[idx];
        if (oldR === rid) continue;
        if (st) {
          const prev = st.reg.get(idx);
          if (!prev) st.reg.set(idx, [oldR, rid]);
          else prev[1] = rid;
        }
        RG[idx] = rid;
        changed = true;
      }
    }
    if (changed) { this.dirtyRegions = true; this.minimapDirty = true; }

    if (rid > 0 && this.settings.paintRegionBiome) {
      const reg = this.world.regions.find((r) => r.id === rid);
      if (reg?.biome) this._applyBiome(cx, cz, dt, reg.biome);
    }
  }

  _applyTree(cx, cz, dt) {
    const rad = this.settings.radius;
    const st = this.activeStroke;
    if (this.settings.treeErase) {
      const removed = this.trees.removeInRadius(cx, cz, rad);
      if (removed.length && st) st.treeRemoved.push(...removed);
      return;
    }

    const attempts = Math.max(1, Math.round(dt * 32 * this.settings.treeDensity * Math.max(0.5, rad / 28)));
    for (let i = 0; i < attempts; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * rad;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (Math.abs(x) > HALF - 16 || Math.abs(z) > HALF - 16) continue;
      if (this.world.heightAt(x, z) < this.world.waterY + 0.8) continue;
      if (this.world.slopeAt(x, z) < 0.72) continue;
      if (this.trees.hasNear(x, z, this.settings.treeSpacing)) continue;

      let sp = this.settings.treeSpecies;
      if (sp === 'mixed') {
        const b = this.world.biomeAt(x, z);
        if (b === 'snow') sp = 2;
        else if (b === 'sakura') sp = this.rng() < 0.75 ? 4 : 3;
        else if (b === 'swamp') sp = this.rng() < 0.55 ? 5 : 1;
        else {
          const rv = this.rng();
          sp = rv < 0.35 ? 0 : rv < 0.55 ? 2 : rv < 0.72 ? 1 : rv < 0.84 ? 3 : rv < 0.92 ? 4 : 5;
        }
      }
      const sc = this.settings.treeMinScale + this.rng() * Math.max(0.05, this.settings.treeMaxScale - this.settings.treeMinScale);
      const t = this.trees.addTree(x, z, Number(sp), sc, this.rng() * Math.PI * 2);
      if (t && st) st.treeAdded.push(t.id);
    }
  }

  autoForest(count = 1400) {
    let added = 0;
    const addedIds = [];
    for (let i = 0; i < count * 8 && added < count; i++) {
      const x = this.rng.range(-HALF + 28, HALF - 28);
      const z = this.rng.range(-HALF + 28, HALF - 28);
      const h = this.world.heightAt(x, z);
      if (h < this.world.waterY + 2.0 || h > this.world.waterY + 82) continue;
      if (this.world.slopeAt(x, z) < 0.76) continue;
      const b = this.world.biomeAt(x, z);
      if (b === 'desert' || b === 'volcanic' || b === 'lava' || b === 'cliff' || b === 'mesa') continue;
      if (this.trees.hasNear(x, z, 7.2)) continue;
      let sp = 0;
      if (b === 'snow' || h > this.world.waterY + 38) sp = 2;
      else if (b === 'sakura') sp = this.rng() < 0.75 ? 4 : 3;
      else if (b === 'swamp') sp = this.rng() < 0.5 ? 5 : 1;
      else {
        const rv = this.rng();
        sp = rv < 0.36 ? 0 : rv < 0.58 ? 2 : rv < 0.74 ? 1 : rv < 0.84 ? 3 : rv < 0.91 ? 4 : 5;
      }
      const t = this.trees.addTree(x, z, sp, this.rng.range(0.76, 1.32), this.rng() * 6.283);
      if (t) { addedIds.push(t.id); added++; }
    }
    if (addedIds.length) {
      const st = this.createEmptyStroke('tree');
      st.treeAdded = addedIds;
      this.commitExternalStroke(st);
    }
    return added;
  }

  flushGpu(fast = true) {
    if (this.dirtyTerrainBox) {
      this.terrain.dirty(this.dirtyTerrainBox, fast);
      this.dirtyTerrainBox = null;
    }
    if (this.dirtySurfaces) {
      this.terrain.dirtySurfacesBox(this.dirtySurfBox, fast);
      this.dirtySurfBox = null;
      this.dirtySurfaces = false;
    }
    if (this.dirtyBiomes) {
      this.terrain.markBiomesDirty();
      this.dirtyBiomes = false;
    }
    if (this.dirtyRegions) {
      this.terrain.markRegionsDirty();
      this.dirtyRegions = false;
    }
  }

  _applyDelta(st, forward) {
    const H = this.world.heights, W = this.world.water;
    const SA = this.world.surfA, SB = this.world.surfB;
    const BA = this.world.biomeA, BB = this.world.biomeB;
    const RG = this.world.regionMap;
    const off = forward ? 2 : 0;
    const cOff = forward ? 4 : 0;

    if (st.h.size) {
      let x0 = N, z0 = N, x1 = 0, z1 = 0;
      for (const [k, v] of st.h.entries()) {
        H[k] = v[off]; W[k] = v[off + 1];
        const i = k % N, j = (k / N) | 0;
        if (i < x0) x0 = i; if (i > x1) x1 = i;
        if (j < z0) z0 = j; if (j > z1) z1 = j;
      }
      this._markTerrain(x0, z0, x1, z1);
      this.trees.syncHeightsInBox(x0 - HALF - 2, z0 - HALF - 2, x1 - HALF + 2, z1 - HALF + 2);
      if (this.settings.autoSnapObjects && this.onTerrainChanged) {
        this.onTerrainChanged(x0 - HALF - 2, z0 - HALF - 2, x1 - HALF + 2, z1 - HALF + 2);
      }
    }
    if (st.sA.size) {
      for (const [k, v] of st.sA.entries()) { const o = k * 4; SA[o] = v[cOff]; SA[o + 1] = v[cOff + 1]; SA[o + 2] = v[cOff + 2]; SA[o + 3] = v[cOff + 3]; }
      this.dirtySurfaces = true;
    }
    if (st.sB.size) {
      for (const [k, v] of st.sB.entries()) { const o = k * 4; SB[o] = v[cOff]; SB[o + 1] = v[cOff + 1]; SB[o + 2] = v[cOff + 2]; SB[o + 3] = v[cOff + 3]; }
      this.dirtySurfaces = true;
    }
    if (st.bA.size) {
      for (const [k, v] of st.bA.entries()) { const o = k * 4; BA[o] = v[cOff]; BA[o + 1] = v[cOff + 1]; BA[o + 2] = v[cOff + 2]; BA[o + 3] = v[cOff + 3]; }
      this.dirtyBiomes = true;
    }
    if (st.bB.size) {
      for (const [k, v] of st.bB.entries()) { const o = k * 4; BB[o] = v[cOff]; BB[o + 1] = v[cOff + 1]; BB[o + 2] = v[cOff + 2]; BB[o + 3] = v[cOff + 3]; }
      this.dirtyBiomes = true;
    }
    if (st.reg.size) {
      for (const [k, v] of st.reg.entries()) RG[k] = v[forward ? 1 : 0];
      this.dirtyRegions = true;
    }
    if (st.treeAdded.length) {
      if (forward) this.trees.restoreTrees(st.treeAdded);
      else this.trees.hideTrees(st.treeAdded);
    }
    if (st.treeRemoved.length) {
      if (forward) this.trees.hideTrees(st.treeRemoved);
      else this.trees.restoreTrees(st.treeRemoved);
    }
    this.minimapDirty = true;
    this.flushGpu(false);
    this.terrain.onStrokeEnd();
  }

  undo() {
    const st = this.undoStack.pop();
    if (!st) return false;
    if (st.custom) st.undo();
    else this._applyDelta(st, false);
    this.redoStack.push(st);
    return true;
  }

  redo() {
    const st = this.redoStack.pop();
    if (!st) return false;
    if (st.custom) st.redo();
    else this._applyDelta(st, true);
    this.undoStack.push(st);
    return true;
  }
}
