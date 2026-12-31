// City Manager — places, flattens, paints cobble/roads/fields, clears trees,
// manages merged 3D groups, supports Undo/Redo, and syncs with terrain sculpting!
import * as THREE from 'three';
import { SIZE, HALF, N } from '../engine/shared.js';
import { buildCity3D, generateCityLayout } from './cityGen.js';
import { escHtml } from './dom.js';
import { t } from './i18n.js';

function pointInPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], zi = pts[i][1];
    const xj = pts[j][0], zj = pts[j][1];
    const hit = ((zi > z) !== (zj > z)) && (x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

export class CityManager {
  constructor(world, scene, terrain, trees, brush, poiMgr, propMats, callbacks = {}) {
    this.world = world;
    this.scene = scene;
    this.terrain = terrain;
    this.trees = trees;
    this.brush = brush;
    this.poiMgr = poiMgr;
    this.propMats = propMats;
    this.onFocus = callbacks.onFocus || (() => {});
    this.onChanged = callbacks.onChanged || (() => {});
    this.onToast = callbacks.onToast || (() => {});

    this.group = new THREE.Group();
    this.group.name = 'CitiesRoot';
    scene.add(this.group);
    this.meshes = new Map(); // id -> THREE.Group
    this.nextId = 1;
    this.watabouDraft = null; // parsed layout ready for placement
    this.watabouName = '';

    this.settings = {
      size: 'town',
      style: 'medieval',
      seed: 4201,
      scale: 1.0,
      rotDeg: 0,
      walled: true,
      citadel: true,
      farms: true,
      flatten: true,
      addPoi: true,
      watabouDiam: 150,
    };

    this.rebuildFromWorld();
  }

  getPreviewRadius() {
    if (this.watabouDraft) return this.watabouDraft.radius || 75;
    const base = { village: 48, town: 78, capital: 112 }[this.settings.size] || 78;
    return base * this.settings.scale * (this.settings.farms ? 1.25 : 1.05);
  }

  _disposeGroup(g) {
    if (!g) return;
    g.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
  }

  _addMesh(city) {
    const old = this.meshes.get(city.id);
    if (old) { this.group.remove(old); this._disposeGroup(old); }
    const g = buildCity3D(city, this.world, this.propMats);
    this.group.add(g);
    this.meshes.set(city.id, g);
  }

  _paintPolySurface(pts, ox, oz, kind, st) {
    const SA = this.world.surfA, SB = this.world.surfB;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const wPts = pts.map(([x, z]) => {
      const wx = ox + x, wz = oz + z;
      if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
      return [wx, wz];
    });
    const i0 = Math.max(0, Math.floor(minX + HALF)), i1 = Math.min(SIZE - 1, Math.ceil(maxX + HALF));
    const j0 = Math.max(0, Math.floor(minZ + HALF)), j1 = Math.min(SIZE - 1, Math.ceil(maxZ + HALF));
    for (let j = j0; j <= j1; j++) {
      const wz = j - HALF;
      for (let i = i0; i <= i1; i++) {
        const wx = i - HALF;
        if (!pointInPoly(wx, wz, wPts)) continue;
        const sIdx = j * SIZE + i, o = sIdx * 4;
        const oA = [SA[o], SA[o + 1], SA[o + 2], SA[o + 3]];
        const oB = [SB[o], SB[o + 1], SB[o + 2], SB[o + 3]];
        if (kind === 'cobble') {
          SA[o] = Math.max(SA[o], 240);
          SB[o + 1] = Math.max(SB[o + 1], 235);
        } else if (kind === 'road') {
          SA[o] = Math.max(SA[o], 225);
        } else if (kind === 'wheat') {
          SA[o + 1] = Math.max(SA[o + 1], 235);
          SB[o + 3] = 48;
        } else if (kind === 'crop') {
          SA[o + 2] = Math.max(SA[o + 2], 235);
          SB[o + 3] = 128;
        }
        if (st && (oA[0] !== SA[o] || oA[1] !== SA[o + 1] || oA[2] !== SA[o + 2] || oA[3] !== SA[o + 3])) {
          if (!st.sA.has(sIdx)) st.sA.set(sIdx, [...oA, SA[o], SA[o + 1], SA[o + 2], SA[o + 3]]);
        }
        if (st && (oB[0] !== SB[o] || oB[1] !== SB[o + 1] || oB[2] !== SB[o + 2] || oB[3] !== SB[o + 3])) {
          if (!st.sB.has(sIdx)) st.sB.set(sIdx, [...oB, SB[o], SB[o + 1], SB[o + 2], SB[o + 3]]);
        }
      }
    }
    if (i1 >= i0) this.brush._markSurf(i0, j0, i1, j1);
  }

  _paintRoad(pts, ox, oz, width, kind, st) {
    const SA = this.world.surfA, SB = this.world.surfB;
    const hw = width * 0.5;
    for (let k = 0; k < pts.length - 1; k++) {
      const ax = ox + pts[k][0], az = oz + pts[k][1];
      const bx = ox + pts[k + 1][0], bz = oz + pts[k + 1][1];
      const segLen = Math.hypot(bx - ax, bz - az);
      const steps = Math.max(1, Math.ceil(segLen / 2.2));
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const px = ax + (bx - ax) * u, pz = az + (bz - az) * u;
        const i0 = Math.max(0, Math.floor(px - hw + HALF)), i1 = Math.min(SIZE - 1, Math.ceil(px + hw + HALF));
        const j0 = Math.max(0, Math.floor(pz - hw + HALF)), j1 = Math.min(SIZE - 1, Math.ceil(pz + hw + HALF));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const d = Math.hypot(i - HALF - px, j - HALF - pz);
            if (d > hw) continue;
            const sIdx = j * SIZE + i, o = sIdx * 4;
            const oA = [SA[o], SA[o + 1], SA[o + 2], SA[o + 3]];
            const oB = [SB[o], SB[o + 1], SB[o + 2], SB[o + 3]];
            if (kind === 'main') {
              SA[o] = Math.max(SA[o], 235);
              SB[o + 1] = Math.max(SB[o + 1], 210);
            } else {
              SA[o] = Math.max(SA[o], 210);
            }
            if (st && (oA[0] !== SA[o] || oA[1] !== SA[o + 1])) {
              if (!st.sA.has(sIdx)) st.sA.set(sIdx, [...oA, SA[o], SA[o + 1], SA[o + 2], SA[o + 3]]);
            }
            if (st && (oB[1] !== SB[o + 1])) {
              if (!st.sB.has(sIdx)) st.sB.set(sIdx, [...oB, SB[o], SB[o + 1], SB[o + 2], SB[o + 3]]);
            }
          }
        }
        this.brush._markSurf(i0, j0, i1, j1);
      }
    }
  }

  placeCity(cx, cz, customLayout = null) {
    const baseLayout = customLayout
      ? JSON.parse(JSON.stringify(customLayout))
      : generateCityLayout({
        seed: this.settings.seed,
        size: this.settings.size,
        style: this.settings.style,
        walled: this.settings.walled,
        citadel: this.settings.citadel,
        farms: this.settings.farms,
        scale: this.settings.scale,
        rotDeg: this.settings.rotDeg,
      });

    const id = `ct_${this.nextId++}`;
    const name = customLayout && this.watabouName
      ? this.watabouName
      : t('city.defaultName', { n: (this.world.cities || []).length + 1 });

    const city = {
      ...baseLayout,
      id,
      name,
      cx,
      cz,
    };

    const st = this.brush.createEmptyStroke('sculpt');
    const rWall = city.wallRadius || city.radius || 75;

    // 1. Soft terrain flattening inside city walls (preserves natural surroundings)
    if (this.settings.flatten) {
      const targetY = Math.max(this.world.waterY + 1.8, this.world.heightAt(cx, cz));
      const pad = rWall * 1.25;
      const i0 = Math.max(1, Math.floor(cx - pad + HALF));
      const i1 = Math.min(N - 2, Math.ceil(cx + pad + HALF));
      const j0 = Math.max(1, Math.floor(cz - pad + HALF));
      const j1 = Math.min(N - 2, Math.ceil(cz + pad + HALF));
      const H = this.world.heights, W = this.world.water, wy = this.world.waterY;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot(i - HALF - cx, j - HALF - cz);
          if (d > pad) continue;
          const b = d <= rWall * 0.85 ? 1 : 1 - (d - rWall * 0.85) / (pad - rWall * 0.85);
          const bs = b * b * (3 - 2 * b) * 0.72;
          const k = j * N + i;
          const oldH = H[k], oldW = W[k];
          const newH = oldH + (targetY - oldH) * bs;
          const newW = newH < wy ? wy : -999;
          if (Math.abs(newH - oldH) > 0.001) {
            st.h.set(k, [oldH, oldW, newH, newW]);
            H[k] = newH;
            W[k] = newW;
          }
        }
      }
      this.brush._markTerrain(i0, j0, i1, j1);
    }

    // 2. Paint cobble plazas, roads, and outer farm fields
    for (const pl of city.plazas || []) this._paintPolySurface(pl, cx, cz, 'cobble', st);
    for (const rd of city.roads || []) this._paintRoad(rd.pts, cx, cz, rd.width || 5.2, rd.kind || 'main', st);
    for (const fl of city.fields || []) this._paintPolySurface(fl.pts, cx, cz, fl.crop || 'wheat', st);

    // 3. Clear trees inside the city wall footprint
    const remTrees = this.trees.removeInRadius(cx, cz, rWall * 1.08);
    if (remTrees.length) st.treeRemoved.push(...remTrees);

    this.brush.flushGpu(false);
    this.terrain.onStrokeEnd();
    this.trees.syncHeightsInBox(cx - rWall * 1.3, cz - rWall * 1.3, cx + rWall * 1.3, cz + rWall * 1.3);

    // 4. Add city record & 3D mesh
    if (!Array.isArray(this.world.cities)) this.world.cities = [];
    this.world.cities.push(city);
    this._addMesh(city);

    // 5. Optional city POI marker
    let poiId = null;
    if (this.settings.addPoi && this.poiMgr) {
      const poi = this.poiMgr.addPoi(cx, cz, 'city', { name, radius: Math.min(22, Math.round(rWall * 0.24)), silent: true });
      poiId = poi.id;
      city.poiId = poiId;
    }

    // Register combined Undo/Redo action
    this.brush.pushCustomAction({
      label: `City (${name})`,
      undo: () => {
        this._removeCityInternal(city.id);
        this.brush._applyDelta(st, false);
        if (poiId && this.poiMgr) this.poiMgr._removeInternal(poiId);
        this.renderList();
        this.onChanged();
      },
      redo: () => {
        this.brush._applyDelta(st, true);
        if (!this.world.cities.some((c) => c.id === city.id)) this.world.cities.push(city);
        this._addMesh(city);
        this.renderList();
        this.onChanged();
      },
    });

    this.renderList();
    this.onChanged();
    return city;
  }

  _removeCityInternal(id) {
    const idx = (this.world.cities || []).findIndex((c) => c.id === id);
    if (idx >= 0) this.world.cities.splice(idx, 1);
    const m = this.meshes.get(id);
    if (m) {
      this.group.remove(m);
      this._disposeGroup(m);
      this.meshes.delete(id);
    }
  }

  deleteCity(id) {
    const city = (this.world.cities || []).find((c) => c.id === id);
    if (!city) return false;
    const snap = JSON.parse(JSON.stringify(city));
    this._removeCityInternal(id);
    if (city.poiId && this.poiMgr) this.poiMgr._removeInternal(city.poiId);
    this.brush.pushCustomAction({
      label: `Delete City (${snap.name})`,
      undo: () => {
        this.world.cities.push(snap);
        this._addMesh(snap);
        this.renderList(); this.onChanged();
      },
      redo: () => {
        this._removeCityInternal(snap.id);
        this.renderList(); this.onChanged();
      },
    });
    this.renderList();
    this.onChanged();
    return true;
  }

  syncGroundInBox(wx0, wz0, wx1, wz1) {
    for (const city of this.world.cities || []) {
      const r = city.radius || 80;
      if (city.cx + r < wx0 || city.cx - r > wx1 || city.cz + r < wz0 || city.cz - r > wz1) continue;
      this._addMesh(city);
    }
  }

  rebuildFromWorld() {
    for (const m of this.meshes.values()) {
      this.group.remove(m);
      this._disposeGroup(m);
    }
    this.meshes.clear();

    let maxN = 0;
    for (const city of this.world.cities || []) {
      const match = /^ct_(\d+)$/.exec(String(city.id || ''));
      if (match) maxN = Math.max(maxN, parseInt(match[1], 10));
      this._addMesh(city);
    }
    this.nextId = maxN + 1;
    this.renderList();
  }

  renderList() {
    const box = document.querySelector('#city-list');
    if (!box) return;
    box.innerHTML = '';
    const list = this.world.cities || [];
    if (!list.length) {
      box.innerHTML = `<div class="mini">${escHtml(t('city.empty'))}</div>`;
      return;
    }
    for (const c of list) {
      const row = document.createElement('div');
      row.className = 'reg-item';
      row.innerHTML = `<span class="reg-dot" style="background:#f2bc57"></span><b>${escHtml(c.name)}</b><small>${escHtml(t('city.buildingsCount', { n: (c.buildings || []).length }))}</small><button class="out-act" data-act="focus" title="${escHtml(t('common.focus'))}">◎</button><button class="out-act" data-act="del" title="${escHtml(t('common.delete'))}">✕</button>`;
      row.querySelector('[data-act="focus"]').onclick = (e) => {
        e.stopPropagation();
        const gy = Math.max(this.world.waterY, this.world.heightAt(c.cx, c.cz));
        const d = Math.max(90, (c.wallRadius || 70) * 1.65);
        this.onFocus(new THREE.Vector3(c.cx + d * 0.72, gy + d * 0.78, c.cz + d * 0.85), new THREE.Vector3(c.cx, gy + 4, c.cz));
      };
      row.querySelector('[data-act="del"]').onclick = (e) => {
        e.stopPropagation();
        this.deleteCity(c.id);
        this.onToast(t('city.toastDeleted'));
      };
      box.appendChild(row);
    }
  }
}
