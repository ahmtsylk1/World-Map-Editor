// Büyük Dünya (Çoklu Karo / Streaming) Yöneticisi:
// 2×2 (3×3 km) veya 3×3 (4.5×4.5 km) komşu harita karoları + küresel gürültü devamlılığı + 24m kenar dikişi (seam stitching)!
import { N, SIZE } from '../engine/shared.js';
import { unpackBinaryAuto, packBinaryGzip, WorldData } from '../engine/worldData.js';
import { generateSmartWorld } from '../engine/worldGen.js';
import { t } from './i18n.js';

export function stitchEdge(world, side, neighborHeights, band = 24) {
  const H = world.heights;
  const B = Math.max(2, Math.min(80, Math.round(band)));
  const smoothstep = (t) => t * t * (3 - 2 * t);

  if (side === 'north') {
    // Bu karonun z=0 kenarı <-> kuzey komşunun z=N-1 kenarı
    for (let i = 0; i < N; i++) {
      const target = neighborHeights[(N - 1) * N + i];
      const delta = target - H[i];
      for (let d = 0; d < B; d++) {
        const w = 1 - smoothstep(d / B);
        H[d * N + i] += delta * w;
      }
    }
  } else if (side === 'south') {
    for (let i = 0; i < N; i++) {
      const target = neighborHeights[i];
      const delta = target - H[(N - 1) * N + i];
      for (let d = 0; d < B; d++) {
        const w = 1 - smoothstep(d / B);
        H[(N - 1 - d) * N + i] += delta * w;
      }
    }
  } else if (side === 'west') {
    for (let j = 0; j < N; j++) {
      const target = neighborHeights[j * N + (N - 1)];
      const delta = target - H[j * N];
      for (let d = 0; d < B; d++) {
        const w = 1 - smoothstep(d / B);
        H[j * N + d] += delta * w;
      }
    }
  } else if (side === 'east') {
    for (let j = 0; j < N; j++) {
      const target = neighborHeights[j * N];
      const delta = target - H[j * N + (N - 1)];
      for (let d = 0; d < B; d++) {
        const w = 1 - smoothstep(d / B);
        H[j * N + (N - 1 - d)] += delta * w;
      }
    }
  }
  world.setWaterLevel(world.waterY);
}

export class WorldTileManager {
  constructor(world, onAfterTileLoad, onToast) {
    this.world = world;
    this.onAfterTileLoad = onAfterTileLoad;
    this.onToast = onToast || (() => {});
    this.active = null; // { name, cols, rows, seed, preset, waterY, tiles: [] }
    this.tx = 0;
    this.tz = 0;
  }

  async listWorlds() {
    const res = await (await fetch('/api/worlds')).json();
    return res.worlds || [];
  }

  async initWorld(name, cols = 2, rows = 2, seed = 1071) {
    const url = `/api/world/init?name=${encodeURIComponent(name)}&cols=${cols}&rows=${rows}&seed=${seed}`;
    const res = await (await fetch(url, { method: 'POST' })).json();
    if (!res.ok) throw new Error(res.error || 'Dünya oluşturulamadı');
    this.active = res.grid;
    this.tx = 0; this.tz = 0;
    await this.saveCurrentTile();
    this.renderGridUI();
    return this.active;
  }

  async openWorld(grid) {
    this.active = grid;
    this.tx = 0; this.tz = 0;
    await this.switchTile(0, 0, false);
    this.renderGridUI();
  }

  async saveCurrentTile() {
    if (!this.active) return false;
    const gz = await packBinaryGzip(this.world);
    const url = `/api/world/tile?name=${encodeURIComponent(this.active.name)}&tx=${this.tx}&tz=${this.tz}`;
    const res = await (await fetch(url, { method: 'POST', body: gz })).json();
    if (res.ok && res.tiles) this.active.tiles = res.tiles;
    this.renderGridUI();
    return res.ok;
  }

  async _fetchNeighborHeights(ntx, ntz) {
    if (!this.active) return null;
    if (ntx < 0 || ntz < 0 || ntx >= this.active.cols || ntz >= this.active.rows) return null;
    const key = `${ntx}_${ntz}`;
    if (!this.active.tiles?.includes(key)) return null;
    try {
      const resp = await fetch(`/api/world/tile?name=${encodeURIComponent(this.active.name)}&tx=${ntx}&tz=${ntz}`);
      if (!resp.ok) return null;
      const ab = await resp.arrayBuffer();
      const tmp = new WorldData();
      await unpackBinaryAuto(tmp, ab);
      return tmp.heights;
    } catch { return null; }
  }

  async stitchWithNeighbors() {
    if (!this.active) return 0;
    let stitched = 0;
    const dirs = [
      ['north', this.tx, this.tz - 1],
      ['south', this.tx, this.tz + 1],
      ['west', this.tx - 1, this.tz],
      ['east', this.tx + 1, this.tz],
    ];
    for (const [side, nx, nz] of dirs) {
      const nh = await this._fetchNeighborHeights(nx, nz);
      if (nh) { stitchEdge(this.world, side, nh, 24); stitched++; }
    }
    if (stitched) await this.onAfterTileLoad();
    return stitched;
  }

  async switchTile(ntx, ntz, savePrev = true) {
    if (!this.active) return;
    if (ntx < 0 || ntz < 0 || ntx >= this.active.cols || ntz >= this.active.rows) return;
    if (savePrev) await this.saveCurrentTile();
    this.tx = ntx; this.tz = ntz;
    const url = `/api/world/tile?name=${encodeURIComponent(this.active.name)}&tx=${ntx}&tz=${ntz}`;
    const resp = await fetch(url);
    if (resp.ok) {
      const ab = await resp.arrayBuffer();
      await unpackBinaryAuto(this.world, ab);
      this.onToast(t('world.loaded', { tx: ntx, tz: ntz }));
    } else {
      generateSmartWorld(this.world, {
        preset: 'kita',
        seed: this.active.seed || 1071,
        waterY: this.world.waterY,
        tileOffset: [ntx * SIZE, ntz * SIZE],
        riverCount: 2,
        settlementCount: 2,
        autoErode: false,
      });
      await this.stitchWithNeighbors();
      await this.saveCurrentTile();
      this.onToast(t('world.created', { tx: ntx, tz: ntz }));
    }
    await this.onAfterTileLoad();
    this.renderGridUI();
  }

  renderGridUI() {
    const box = document.querySelector('#tile-grid');
    const lbl = document.querySelector('#tile-active-info');
    const badge = document.querySelector('#tile-badge');
    if (badge) {
      if (this.active) {
        badge.textContent = t('common.tileBadge', { x: this.tx, z: this.tz });
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
    if (!box) return;
    box.innerHTML = '';
    if (!this.active) {
      if (lbl) lbl.textContent = t('world.none');
      return;
    }
    if (lbl) {
      const kmW = ((this.active.cols * SIZE) / 1000).toFixed(1);
      const kmH = ((this.active.rows * SIZE) / 1000).toFixed(1);
      lbl.textContent = t('world.info', { name: this.active.name, cols: this.active.cols, rows: this.active.rows, kmW, kmH, tx: this.tx, tz: this.tz });
    }
    box.style.gridTemplateColumns = `repeat(${this.active.cols}, 1fr)`;
    for (let z = 0; z < this.active.rows; z++) {
      for (let x = 0; x < this.active.cols; x++) {
        const key = `${x}_${z}`;
        const saved = this.active.tiles?.includes(key);
        const isCur = x === this.tx && z === this.tz;
        const b = document.createElement('button');
        b.className = `tile-btn ${isCur ? 'aktif' : saved ? 'success' : ''}`;
        b.textContent = `[${x},${z}]${saved ? ' ●' : ''}`;
        b.onclick = () => this.switchTile(x, z, true);
        box.appendChild(b);
      }
    }
  }
}
