// Bölge (Region) Yöneticisi: CRUD + Palet Texture + 3B yüzen bölge etiketleri + bölge iklim önizlemesi!
import * as THREE from 'three';
import { SIZE, HALF, MAP_RES, U } from '../engine/shared.js';
import { escHtml } from './dom.js';
import { t } from './i18n.js';

const PALETTE = [
  '#5ec96f', '#2f8a4e', '#e0b44c', '#7cc4fa', '#e85d35',
  '#b678f5', '#f071a8', '#38d1c7', '#ff9f45', '#a3c957',
  '#f05a5a', '#6b8aff',
];

function hexToRgb(hex) {
  const clean = String(hex || '#888888').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16) || 0x888888;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export class RegionManager {
  constructor(world, terrain, labelContainer) {
    this.world = world;
    this.terrain = terrain;
    this.labelContainer = labelContainer;
    this.centroids = new Map();
    this.labelEls = new Map();
    this.showLabels = true;
    this.keepVisible = false;
    this.selectedId = world.regions[0]?.id || 1;
    this._projV = new THREE.Vector3();
    this.syncPalette();
    this.recomputeCentroids();
  }

  getById(id) {
    return this.world.regions.find((r) => r.id === id) || null;
  }

  addRegion() {
    let maxId = 0;
    for (const r of this.world.regions) if (r.id > maxId) maxId = r.id;
    const id = Math.min(254, maxId + 1);
    const color = PALETTE[(id - 1) % PALETTE.length];
    const reg = {
      id,
      name: t('region.newName', { id }),
      color,
      minLvl: 1,
      maxLvl: 10,
      pvp: false,
      biome: 'meadow',
      weatherMode: 0,
      fogMul: 1.0,
      windMul: 1.0,
      notes: '',
    };
    this.world.regions.push(reg);
    this.selectedId = id;
    this.syncPalette();
    this.recomputeCentroids();
    return reg;
  }

  deleteRegion(id) {
    const idx = this.world.regions.findIndex((r) => r.id === id);
    if (idx < 0) return false;
    this.world.regions.splice(idx, 1);
    const RG = this.world.regionMap;
    for (let i = 0; i < RG.length; i++) if (RG[i] === id) RG[i] = 0;
    this.terrain.markRegionsDirty();
    if (this.selectedId === id) this.selectedId = this.world.regions[0]?.id || 0;
    this.syncPalette();
    this.recomputeCentroids();
    return true;
  }

  syncPalette() {
    const d = this.terrain.regionPalData;
    d.fill(0);
    for (const r of this.world.regions) {
      const [rr, gg, bb] = hexToRgb(r.color);
      const o = r.id * 4;
      d[o] = rr; d[o + 1] = gg; d[o + 2] = bb; d[o + 3] = 255;
    }
    this.terrain.markRegionPaletteDirty();
  }

  setOverlay(fillAlpha, showBorders, selectedId = this.selectedId) {
    this.selectedId = selectedId;
    U.uRegionOverlay.value.set(fillAlpha, showBorders ? 1.0 : 0.0, selectedId > 0 ? selectedId / 255.0 : 0.0);
  }

  recomputeCentroids() {
    const RG = this.world.regionMap;
    const stats = new Map();
    for (let mz = 0; mz < MAP_RES; mz += 2) {
      for (let mx = 0; mx < MAP_RES; mx += 2) {
        const rid = RG[mz * MAP_RES + mx];
        if (!rid) continue;
        let s = stats.get(rid);
        if (!s) stats.set(rid, (s = { sx: 0, sz: 0, count: 0 }));
        s.sx += ((mx + 0.5) / MAP_RES) * SIZE - HALF;
        s.sz += ((mz + 0.5) / MAP_RES) * SIZE - HALF;
        s.count++;
      }
    }
    this.centroids.clear();
    for (const [rid, s] of stats.entries()) {
      const x = s.sx / s.count, z = s.sz / s.count;
      const y = Math.max(this.world.waterY, this.world.heightAt(x, z)) + 16;
      this.centroids.set(rid, { x, y, z, count: s.count * 4 });
    }
    this._syncLabelElements();
  }

  _syncLabelElements() {
    const alive = new Set();
    for (const r of this.world.regions) {
      const c = this.centroids.get(r.id);
      if (!c || c.count < 80) continue;
      alive.add(r.id);
      let el = this.labelEls.get(r.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'reg-label';
        this.labelContainer.appendChild(el);
        this.labelEls.set(r.id, el);
      }
      el.style.borderColor = r.color;
      el.innerHTML = `<span class="reg-dot" style="background:${escHtml(r.color)}"></span><b>${escHtml(r.name)}</b><small>${escHtml(t('common.lvlShort'))}${r.minLvl}–${r.maxLvl}${r.pvp ? ' • PvP' : ''}</small>`;
    }
    for (const [id, el] of this.labelEls.entries()) {
      if (!alive.has(id)) {
        el.remove();
        this.labelEls.delete(id);
      }
    }
  }

  updateLabels(cam, width, height) {
    if (!this.showLabels) {
      this.labelContainer.style.display = 'none';
      return;
    }
    this.labelContainer.style.display = 'block';
    const v = this._projV;
    for (const [id, el] of this.labelEls.entries()) {
      const c = this.centroids.get(id);
      if (!c) { el.style.opacity = '0'; continue; }
      v.set(c.x, c.y, c.z).project(cam);
      if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.15) {
        el.style.opacity = '0';
        continue;
      }
      const sx = (v.x * 0.5 + 0.5) * width;
      const sy = (-v.y * 0.5 + 0.5) * height;
      el.style.opacity = id === this.selectedId ? '1' : '0.86';
      el.style.transform = `translate(-50%, -50%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    }
  }
}
