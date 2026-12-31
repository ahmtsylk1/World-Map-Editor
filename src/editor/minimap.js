// Canlı 2B Minimap (Biyom / Bölge / Yükseklik görünüm modları + tıklayarak uçuş + PNG dışa aktarım)
import { SIZE, HALF, MAP_RES } from '../engine/shared.js';

const hexRgb = (hex) => {
  const s = String(hex || '#888888').replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16) || 0x888888;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export class Minimap {
  constructor(canvas, world, onJump) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.world = world;
    this.onJump = onJump;
    this.mode = 'biome'; // 'biome' | 'region' | 'height' | 'walk'
    this.maxSlopeDeg = 38;
    this.imgRes = 256;
    this.off = document.createElement('canvas');
    this.off.width = this.off.height = this.imgRes;
    this.offCtx = this.off.getContext('2d');
    this.imgData = this.offCtx.createImageData(this.imgRes, this.imgRes);

    let dragging = false;
    const jump = (e) => {
      const r = canvas.getBoundingClientRect();
      const u = (e.clientX - r.left) / r.width;
      const v = (e.clientY - r.top) / r.height;
      const wx = Math.max(-HALF + 20, Math.min(HALF - 20, u * SIZE - HALF));
      const wz = Math.max(-HALF + 20, Math.min(HALF - 20, v * SIZE - HALF));
      this.onJump(wx, wz);
    };
    canvas.addEventListener('pointerdown', (e) => { if (e.button === 0) { dragging = true; jump(e); } });
    addEventListener('pointermove', (e) => { if (dragging) jump(e); });
    addEventListener('pointerup', () => { dragging = false; });
    this.bake();
  }

  setMode(m) {
    this.mode = m;
    this.bake();
  }

  _paintToImageData(imgData, res) {
    const w = this.world;
    const d = imgData.data;
    const pal = new Map();
    for (const r of w.regions) pal.set(r.id, hexRgb(r.color));
    const BA = w.biomeA, BB = w.biomeB, RG = w.regionMap, wy = w.waterY;

    for (let y = 0; y < res; y++) {
      const wz = ((y + 0.5) / res) * SIZE - HALF;
      const mz = Math.min(MAP_RES - 1, Math.floor((y / res) * MAP_RES));
      for (let x = 0; x < res; x++) {
        const wx = ((x + 0.5) / res) * SIZE - HALF;
        const mx = Math.min(MAP_RES - 1, Math.floor((x / res) * MAP_RES));
        const h = w.heightAt(wx, wz);
        const hE = w.heightAt(wx + 6, wz);
        const shade = Math.max(0.55, Math.min(1.28, 0.92 + (h - hE) * 0.045));
        const idx = mz * MAP_RES + mx, o4 = idx * 4;
        const p = (y * res + x) * 4;

        let r = 82, g = 132, b = 54;
        if (h < wy) {
          const dep = wy - h;
          const k = Math.min(1, dep / 18);
          r = 24 * (1 - k) + 8 * k;
          g = 112 * (1 - k) + 36 * k;
          b = 122 * (1 - k) + 64 * k;
        } else if (this.mode === 'walk') {
          const sl = w.slopeAt(wx, wz);
          const minCos = Math.cos((this.maxSlopeDeg * Math.PI) / 180);
          if (sl >= minCos) { r = 46; g = 212; b = 108; }
          else { r = 228; g = 66; b = 52; }
        } else if (this.mode === 'height') {
          const t = Math.max(0, Math.min(1, (h - wy) / 140));
          r = 55 + t * 195;
          g = 120 + (t < 0.5 ? t * 180 : 180 - (t - 0.5) * 60);
          b = 55 + t * 185;
        } else {
          // Biyom rengi
          if (h < wy + 2.2) { r = 178; g = 152; b = 104; }
          else { r = 92; g = 138; b = 60; }
          const mix = (tr, tg, tb, a) => {
            if (a <= 0) return;
            r = r * (1 - a) + tr * a;
            g = g * (1 - a) + tg * a;
            b = b * (1 - a) + tb * a;
          };
          mix(210, 174, 96, BA[o4] / 255);      // desert
          mix(222, 234, 248, BA[o4 + 1] / 255); // snow
          mix(68, 62, 66, BA[o4 + 2] / 255);    // volcanic
          mix(74, 88, 56, BA[o4 + 3] / 255);    // swamp
          mix(178, 96, 62, BB[o4] / 255);       // mesa
          mix(214, 138, 158, BB[o4 + 1] / 255); // sakura
          mix(130, 128, 124, BB[o4 + 2] / 255); // cliff
          mix(245, 96, 26, BB[o4 + 3] / 255);   // lava
          const si = Math.min(SIZE - 1, Math.max(0, Math.round(wz + HALF))) * SIZE + Math.min(SIZE - 1, Math.max(0, Math.round(wx + HALF)));
          if (w.surfA[si * 4] > 110) mix(156, 124, 82, 0.72);
          if (w.surfA[si * 4 + 3] > 110) mix(58, 96, 40, 0.45);
        }

        if (this.mode === 'region' && h >= wy) {
          const rid = RG[idx];
          const rc = pal.get(rid);
          if (rc) {
            r = r * 0.35 + rc[0] * 0.65;
            g = g * 0.35 + rc[1] * 0.65;
            b = b * 0.35 + rc[2] * 0.65;
          }
          // İnce sınır
          const rR = RG[mz * MAP_RES + Math.min(MAP_RES - 1, mx + 1)];
          const rD = RG[Math.min(MAP_RES - 1, mz + 1) * MAP_RES + mx];
          if (rid !== rR || rid !== rD) { r = Math.min(255, r + 90); g = Math.min(255, g + 90); b = Math.min(255, b + 90); }
        }

        const mul = h < wy ? 1 : shade;
        d[p] = Math.max(0, Math.min(255, r * mul));
        d[p + 1] = Math.max(0, Math.min(255, g * mul));
        d[p + 2] = Math.max(0, Math.min(255, b * mul));
        d[p + 3] = 255;
      }
    }
  }

  bake() {
    this._paintToImageData(this.imgData, this.imgRes);
    this.offCtx.putImageData(this.imgData, 0, 0);
  }

  render(camPos, camDir, brushHit, brushRadius, showBrush) {
    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.drawImage(this.off, 0, 0, W, H);

    const toPx = (wx, wz) => [((wx + HALF) / SIZE) * W, ((wz + HALF) / SIZE) * H];

    // Kayıtlı Spline çizgileri
    const splines = this.world.splines || [];
    for (const sp of splines) {
      const pts = sp.points || [];
      if (pts.length < 2) continue;
      ctx.strokeStyle = sp.type === 'river' ? 'rgba(72, 198, 255, 0.85)'
        : sp.type === 'wall' ? 'rgba(232, 130, 88, 0.85)'
          : sp.type === 'cobble' ? 'rgba(220, 215, 200, 0.82)'
            : 'rgba(235, 190, 110, 0.82)';
      ctx.lineWidth = sp.type === 'river' ? 2.2 : 1.5;
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const [sx, sz] = toPx(p[0], p[2]);
        if (idx === 0) ctx.moveTo(sx, sz); else ctx.lineTo(sx, sz);
      });
      if (sp.closed) ctx.closePath();
      ctx.stroke();
    }

    // Kayıtlı Şehirler (surlar ve bina blokları)
    for (const c of this.world.cities || []) {
      const ox = c.cx || 0, oz = c.cz || 0;
      if (c.walls?.length) {
        ctx.strokeStyle = 'rgba(242, 224, 180, 0.9)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (const [a, b] of c.walls) {
          const [ax, az] = toPx(ox + a[0], oz + a[1]);
          const [bx, bz] = toPx(ox + b[0], oz + b[1]);
          ctx.moveTo(ax, az); ctx.lineTo(bx, bz);
        }
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(218, 128, 78, 0.85)';
      for (const b of c.buildings || []) {
        if (!b.pts?.length) continue;
        const [bx, bz] = toPx(ox + b.pts[0][0], oz + b.pts[0][1]);
        ctx.fillRect(bx - 1, bz - 1, 2, 2);
      }
    }

    // RPG POI / Spawn noktaları
    const poiColors = {
      city: '#ffcf6a', dungeon: '#b678f5', waypoint: '#45d4ff',
      spawn: '#ff784a', boss: '#ff3b5c', resource: '#55e08a',
    };
    for (const p of this.world.pois || []) {
      const [px, pz] = toPx(p.x, p.z);
      const pr = Math.max(2.5, ((p.radius || 18) / SIZE) * W);
      const col = poiColors[p.type] || '#ffcf6a';
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(px, pz, pr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, pz, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    if (showBrush && brushHit) {
      const [bx, bz] = toPx(brushHit.x, brushHit.z);
      const pr = Math.max(2, (brushRadius / SIZE) * W);
      ctx.strokeStyle = 'rgba(255, 224, 130, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bx, bz, pr, 0, Math.PI * 2);
      ctx.stroke();
    }

    const [cx, cz] = toPx(camPos.x, camPos.z);
    const ang = Math.atan2(camDir.z, camDir.x);
    ctx.fillStyle = 'rgba(255, 215, 110, 0.25)';
    ctx.beginPath();
    ctx.moveTo(cx, cz);
    ctx.arc(cx, cz, 22, ang - 0.5, ang + 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#ffcf6a';
    ctx.strokeStyle = '#141722';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cz, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  exportPng() {
    const res = 1024;
    const c = document.createElement('canvas');
    c.width = c.height = res;
    const ctx = c.getContext('2d');
    const data = ctx.createImageData(res, res);
    this._paintToImageData(data, res);
    ctx.putImageData(data, 0, 0);
    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `worldmap-${this.world.preset}-${Date.now()}.png`;
    a.click();
  }
}
