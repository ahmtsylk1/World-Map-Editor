// RPG Fantasy / Parşömen Dünya Haritası Çıktısı (2048px PNG):
// Yaşlandırılmış parşömen + mürekkep kıyılar + dağ/ağaç sembolleri + yol/nehir + bölge adları + POI ikonları + Pusula Gülü!
import { SIZE, HALF, MAP_RES } from '../engine/shared.js';
import { t } from './i18n.js';

const hexToRgb = (hex) => {
  const s = String(hex || '#997744').replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((c) => c + c).join('') : s, 16) || 0x997744;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

function drawCompassRose(ctx, cx, cy, r) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#3b2816';
  ctx.fillStyle = '#3b2816';
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.lineWidth = 1.2; ctx.stroke();

  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    const len = i % 2 === 0 ? r : r * 0.62;
    const w = i % 2 === 0 ? r * 0.17 : r * 0.10;
    ctx.beginPath();
    ctx.moveTo(0, -len); ctx.lineTo(w, 0); ctx.lineTo(0, 0); ctx.closePath();
    ctx.fillStyle = '#3b2816'; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -len); ctx.lineTo(-w, 0); ctx.lineTo(0, 0); ctx.closePath();
    ctx.fillStyle = '#e7d2a4'; ctx.fill();
    ctx.strokeStyle = '#3b2816'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
  }

  ctx.font = `bold ${Math.round(r * 0.34)}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2d1c0e';
  ctx.fillText(t('parch.n'), 0, -r * 1.18);
  ctx.fillText(t('parch.s'), 0, r * 1.18);
  ctx.fillText(t('parch.e'), r * 1.18, 0);
  ctx.fillText(t('parch.w'), -r * 1.18, 0);
  ctx.restore();
}

export function exportFantasyMapPNG(world, res = 2048) {
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const ctx = c.getContext('2d');

  // 1. Parşömen taban + deniz / kara + mürekkep kıyılar
  const mapRes = 512;
  const off = document.createElement('canvas');
  off.width = off.height = mapRes;
  const octx = off.getContext('2d');
  const idata = octx.createImageData(mapRes, mapRes);
  const d = idata.data;
  const wy = world.waterY;
  const regPal = new Map(world.regions.map((r) => [r.id, hexToRgb(r.color)]));

  for (let y = 0; y < mapRes; y++) {
    const wz = ((y + 0.5) / mapRes) * SIZE - HALF;
    const mz = Math.min(MAP_RES - 1, Math.floor((y / mapRes) * MAP_RES));
    for (let x = 0; x < mapRes; x++) {
      const wx = ((x + 0.5) / mapRes) * SIZE - HALF;
      const mx = Math.min(MAP_RES - 1, Math.floor((x / mapRes) * MAP_RES));
      const h = world.heightAt(wx, wz);
      const hE = world.heightAt(wx + 8, wz);
      const hS = world.heightAt(wx, wz + 8);
      const hW = world.heightAt(wx - 8, wz);
      const hN = world.heightAt(wx, wz - 8);
      const p = (y * mapRes + x) * 4;
      const grain = (Math.sin(x * 0.71 + y * 0.43) * Math.cos(y * 0.67 - x * 0.29)) * 7;

      let r, g, b;
      const isWater = h < wy;
      const nearCoast = (hE < wy) !== isWater || (hS < wy) !== isWater || (hW < wy) !== isWater || (hN < wy) !== isWater;

      if (nearCoast) {
        r = 62; g = 42; b = 26;
      } else if (isWater) {
        const dep = Math.min(1, (wy - h) / 14);
        const ripple = dep < 0.35 && Math.sin(dep * 48) > 0.65 ? -16 : 0;
        r = 166 - dep * 46 + grain + ripple;
        g = 178 - dep * 36 + grain + ripple;
        b = 158 - dep * 20 + grain + ripple;
      } else {
        const shade = Math.max(0.84, Math.min(1.16, 1.0 + (h - hE) * 0.012));
        r = (224 + grain) * shade;
        g = (198 + grain) * shade;
        b = (146 + grain) * shade;

        const rid = world.regionMap[mz * MAP_RES + mx];
        const rc = regPal.get(rid);
        if (rc) {
          r = r * 0.78 + rc[0] * 0.22;
          g = g * 0.78 + rc[1] * 0.22;
          b = b * 0.78 + rc[2] * 0.22;
        }
        // Kesikli bölge sınırı
        const rR = world.regionMap[mz * MAP_RES + Math.min(MAP_RES - 1, mx + 1)];
        const rD = world.regionMap[Math.min(MAP_RES - 1, mz + 1) * MAP_RES + mx];
        if (rid !== rR || rid !== rD) {
          if ((x + y) % 6 < 3) { r = 82; g = 48; b = 28; }
        }
      }
      d[p] = Math.max(0, Math.min(255, r));
      d[p + 1] = Math.max(0, Math.min(255, g));
      d[p + 2] = Math.max(0, Math.min(255, b));
      d[p + 3] = 255;
    }
  }
  octx.putImageData(idata, 0, 0);
  ctx.drawImage(off, 0, 0, res, res);

  const toPx = (wx, wz) => [((wx + HALF) / SIZE) * res, ((wz + HALF) / SIZE) * res];

  // 2. El çizimi dağ sembolleri
  ctx.strokeStyle = 'rgba(68, 46, 26, 0.72)';
  ctx.fillStyle = 'rgba(204, 178, 132, 0.65)';
  ctx.lineWidth = Math.max(1.5, res * 0.0014);
  for (let z = -HALF + 60; z < HALF - 60; z += 56) {
    for (let x = -HALF + 60; x < HALF - 60; x += 56) {
      const h = world.heightAt(x, z);
      if (h < wy + 44) continue;
      const [px, pz] = toPx(x, z);
      const sz = 10 + Math.min(22, (h - wy - 44) * 0.24);
      ctx.beginPath();
      ctx.moveTo(px - sz, pz + sz * 0.55);
      ctx.lineTo(px, pz - sz * 0.7);
      ctx.lineTo(px + sz, pz + sz * 0.55);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px, pz - sz * 0.7);
      ctx.lineTo(px + sz * 0.28, pz + sz * 0.55);
      ctx.stroke();
    }
  }

  // 3. Orman kümeleri (seyrek küçük ağaç sembolleri)
  ctx.fillStyle = 'rgba(62, 86, 44, 0.42)';
  for (let i = 0; i < world.trees.length; i += 9) {
    const t = world.trees[i];
    if (!t.alive || t.y < wy) continue;
    const [px, pz] = toPx(t.x, t.z);
    ctx.beginPath();
    ctx.arc(px, pz, Math.max(2.5, res * 0.0032), 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Nehir & Yol spline'ları
  for (const sp of world.splines || []) {
    const pts = sp.points || [];
    if (pts.length < 2) continue;
    ctx.save();
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      const [px, pz] = toPx(pt[0], pt[2]);
      if (idx === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
    });
    if (sp.closed) ctx.closePath();
    if (sp.type === 'river') {
      ctx.strokeStyle = 'rgba(56, 98, 118, 0.85)';
      ctx.lineWidth = Math.max(4, res * 0.0042);
    } else if (sp.type === 'wall') {
      ctx.strokeStyle = 'rgba(58, 38, 24, 0.85)';
      ctx.lineWidth = Math.max(3, res * 0.003);
      ctx.setLineDash([8, 4]);
    } else {
      ctx.strokeStyle = 'rgba(98, 60, 32, 0.82)';
      ctx.lineWidth = Math.max(2.6, res * 0.0024);
      ctx.setLineDash([12, 8]);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 4b. Şehirler (mürekkep sur çizgileri ve kiremit çatı kümeleri)
  for (const city of world.cities || []) {
    const ox = city.cx || 0, oz = city.cz || 0;
    ctx.fillStyle = 'rgba(138, 66, 42, 0.82)';
    for (const b of city.buildings || []) {
      if (!b.pts?.length) continue;
      ctx.beginPath();
      b.pts.forEach((p, idx) => {
        const [px, pz] = toPx(ox + p[0], oz + p[1]);
        if (idx === 0) ctx.moveTo(px, pz); else ctx.lineTo(px, pz);
      });
      ctx.closePath();
      ctx.fill();
    }
    if (city.walls?.length) {
      ctx.strokeStyle = '#2d1b0d';
      ctx.lineWidth = Math.max(3, res * 0.0024);
      ctx.beginPath();
      for (const [a, b] of city.walls) {
        const [ax, az] = toPx(ox + a[0], oz + a[1]);
        const [bx, bz] = toPx(ox + b[0], oz + b[1]);
        ctx.moveTo(ax, az); ctx.lineTo(bx, bz);
      }
      ctx.stroke();
    }
  }

  // 5. Bölge isimleri (Merkezlerine büyük serif etiket)
  const regSums = new Map();
  for (let mz = 0; mz < MAP_RES; mz += 4) {
    for (let mx = 0; mx < MAP_RES; mx += 4) {
      const rid = world.regionMap[mz * MAP_RES + mx];
      if (!rid) continue;
      let s = regSums.get(rid);
      if (!s) regSums.set(rid, (s = { sx: 0, sz: 0, n: 0 }));
      s.sx += ((mx + 0.5) / MAP_RES) * res;
      s.sz += ((mz + 0.5) / MAP_RES) * res;
      s.n++;
    }
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const r of world.regions) {
    const s = regSums.get(r.id);
    if (!s || s.n < 30) continue;
    const cx = s.sx / s.n, cz = s.sz / s.n;
    ctx.font = `bold ${Math.round(res * 0.022)}px Georgia, serif`;
    ctx.strokeStyle = 'rgba(242, 226, 188, 0.9)';
    ctx.lineWidth = 6;
    ctx.strokeText(r.name.toUpperCase(), cx, cz);
    ctx.fillStyle = '#2c1b0e';
    ctx.fillText(r.name.toUpperCase(), cx, cz);
    ctx.font = `italic ${Math.round(res * 0.013)}px Georgia, serif`;
    ctx.strokeText(`${t('common.lvlShort')} ${r.minLvl}–${r.maxLvl}${r.pvp ? ' • PvP' : ''}`, cx, cz + res * 0.024);
    ctx.fillStyle = '#5a3a22';
    ctx.fillText(`${t('common.lvlShort')} ${r.minLvl}–${r.maxLvl}${r.pvp ? ' • PvP' : ''}`, cx, cz + res * 0.024);
  }

  // 6. POI İkonları & İsimleri
  for (const p of world.pois || []) {
    const [px, pz] = toPx(p.x, p.z);
    ctx.fillStyle = p.type === 'boss' ? '#8c1d18' : p.type === 'dungeon' ? '#4a2b68' : '#2d1c0e';
    ctx.strokeStyle = '#f2e0ba';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(px, pz, res * 0.0065, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.font = `bold ${Math.round(res * 0.013)}px Georgia, serif`;
    ctx.strokeStyle = 'rgba(242, 226, 188, 0.95)';
    ctx.lineWidth = 4;
    ctx.strokeText(p.name, px, pz - res * 0.014);
    ctx.fillStyle = '#241409';
    ctx.fillText(p.name, px, pz - res * 0.014);
  }

  // 7. Sıcak parşömen vinyeti + çift çerçeve
  const vig = ctx.createRadialGradient(res / 2, res / 2, res * 0.34, res / 2, res / 2, res * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(42,24,10,0.48)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, res, res);

  ctx.strokeStyle = '#332011';
  ctx.lineWidth = 10; ctx.strokeRect(26, 26, res - 52, res - 52);
  ctx.lineWidth = 3; ctx.strokeRect(42, 42, res - 84, res - 84);

  // Başlık kartuşu
  ctx.fillStyle = 'rgba(232, 210, 166, 0.92)';
  ctx.strokeStyle = '#3b2615';
  ctx.lineWidth = 4;
  ctx.fillRect(68, 68, 520, 108);
  ctx.strokeRect(68, 68, 520, 108);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2b190d';
  ctx.font = `bold ${Math.round(res * 0.023)}px Georgia, serif`;
  ctx.fillText(t('parch.title'), 94, 110);
  ctx.font = `italic ${Math.round(res * 0.014)}px Georgia, serif`;
  ctx.fillStyle = '#5a3b20';
  ctx.fillText(t('parch.sub', { preset: world.preset.toUpperCase(), seed: world.seed, size: SIZE }), 94, 148);

  // Ölçek çubuğu
  const scalePx = (250 / SIZE) * res;
  ctx.strokeStyle = '#2b190d'; ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(80, res - 84); ctx.lineTo(80 + scalePx, res - 84);
  ctx.moveTo(80, res - 96); ctx.lineTo(80, res - 72);
  ctx.moveTo(80 + scalePx, res - 96); ctx.lineTo(80 + scalePx, res - 72);
  ctx.stroke();
  ctx.font = `bold ${Math.round(res * 0.013)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#2b190d';
  ctx.fillText('250 m', 80 + scalePx / 2, res - 104);

  // Pusula gülü
  drawCompassRose(ctx, res - 165, res - 165, 92);

  const a = document.createElement('a');
  a.href = c.toDataURL('image/png');
  a.download = `fantasy-harita-${world.preset}-${world.seed}.png`;
  a.click();
}
