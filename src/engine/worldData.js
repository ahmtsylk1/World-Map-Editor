// WorldData: Arazi yüksekliği, su seviyesi, yüzey detayları, 10 boyanabilir biyom/iklim,
// bölge haritası, ağaçlar, objeler, 5 hazır şablon ve ikili (.wmap) paketleme.
import { SIZE, HALF, N, MAP_RES } from './shared.js';
import { makeNoise, makeRng, clamp, smooth } from './rng.js';

export { SIZE, HALF, N, MAP_RES };

export const BIOME_DEFS = [
  { id: 'meadow',   label: 'Çayır',         color: '#6ca13d', desc: 'Yeşil çayır ve otlak (biyom temizler)' },
  { id: 'forest',   label: 'Orman Zemini',  color: '#3f6e2d', desc: 'Koyu toprak ve yaprak örtüsü' },
  { id: 'desert',   label: 'Çöl / Kum',     color: '#d8b464', desc: 'Dalgalı altın kumullar' },
  { id: 'snow',     label: 'Kar / Buzul',   color: '#dce9f8', desc: 'Kalıcı kar ve buz örtüsü' },
  { id: 'volcanic', label: 'Volkanik Kül',  color: '#3c3638', desc: 'Koyu bazalt ve kül tabakası' },
  { id: 'swamp',    label: 'Bataklık',      color: '#4c593c', desc: 'Islak yosunlu çamur ve sazlık' },
  { id: 'mesa',     label: 'Kızıl Kanyon',  color: '#b86843', desc: 'Kızıl toprak ve kuru bozkır' },
  { id: 'sakura',   label: 'Sakura Korusu', color: '#d88fa1', desc: 'Pembe/altın yaprak halısı' },
  { id: 'cliff',    label: 'Kayalık',       color: '#7f7c78', desc: 'Düz alanda bile taş/kaya dokusu' },
  { id: 'lava',     label: 'Akan Lav',      color: '#f25c1d', desc: 'Parlayan magma damarları' },
];

export const SURFACE_DEFS = [
  { id: 'road',       label: 'Toprak Yol',       color: '#b88c58' },
  { id: 'cobble',     label: 'Arnavut Kaldırım', color: '#9c968d' },
  { id: 'wheat',      label: 'Buğday Tarlası',   color: '#dfb043' },
  { id: 'crop',       label: 'Sebze Tarlası',    color: '#5b8a39' },
  { id: 'pebble',     label: 'Nehir Çakılı',     color: '#6e6d68' },
  { id: 'surf_erase', label: 'Yüzey Sil',        color: '#e06060' },
];

export const WATER_STYLES = {
  tropik:   { label: 'Tropik Turkuaz', shal: '#186c65', mid: '#053744', deep: '#021826' },
  okyanus:  { label: 'Derin Okyanus',  shal: '#15546e', mid: '#08294a', deep: '#031024' },
  bataklik: { label: 'Bataklık Suyu',  shal: '#344729', mid: '#1f2b1a', deep: '#0e140c' },
  volkanik: { label: 'Kül / Volkanik', shal: '#2d3b42', mid: '#161e24', deep: '#090c10' },
  buzul:    { label: 'Buzul Denizi',   shal: '#2b6e7d', mid: '#103e52', deep: '#051c29' },
};

export const PRESET_DEFS = [
  { id: 'ada',      label: 'Doğal Ada',     desc: 'Kuzeyi karlı, batısı kül dağlı, ortası yeşil ada' },
  { id: 'kita',     label: 'Geniş Kıta',    desc: 'Kar, orman, çöl, kanyon ve volkanlı dev kıta' },
  { id: 'takimada', label: 'Takımada',      desc: 'Boğazlarla ayrılmış 6 farklı ada' },
  { id: 'vadi',     label: 'Vadi & Göl',    desc: 'Sarp dağlarla çevrili büyük dağ gölü' },
  { id: 'duz',      label: 'Düz Ova',       desc: 'Sıfırdan tasarım için temiz düz tuval' },
];

export const defaultClimate = () => ({
  hour: 15.2,
  season: 1,
  weatherMode: 0,       // 0 açık, 1 bulutlu, 2 yağış
  snowOverride: -1,     // -1 mevsimden, 0..1 manuel
  wetOverride: -1,      // -1 hava durumundan, 0..1 manuel
  fogMul: 1.0,
  windMul: 1.0,
  cloudCover: -1,       // -1 hava durumundan, 0..1 manuel
  exposureMul: 1.0,
  bloomMul: 1.0,
  waterStyle: 'tropik',
  autoZoneClimate: false,
  dayCycle: false,
});

export const defaultRegions = () => [
  { id: 1, name: 'Merkez Vadisi', color: '#5ec96f', minLvl: 1, maxLvl: 10, pvp: false, biome: 'meadow', weatherMode: 0, fogMul: 0.7, windMul: 0.8, notes: 'Başlangıç bölgesi' },
  { id: 2, name: 'Karanlık Orman', color: '#2f8a4e', minLvl: 10, maxLvl: 22, pvp: false, biome: 'forest', weatherMode: 1, fogMul: 1.4, windMul: 1.0, notes: 'Yoğun orman ve kamplar' },
  { id: 3, name: 'Altın Çöl', color: '#e0b44c', minLvl: 20, maxLvl: 32, pvp: true, biome: 'desert', weatherMode: 0, fogMul: 0.8, windMul: 1.5, notes: 'Kum fırtınalı açık alan' },
  { id: 4, name: 'Buzul Zirvesi', color: '#7cc4fa', minLvl: 32, maxLvl: 45, pvp: true, biome: 'snow', weatherMode: 2, fogMul: 1.3, windMul: 1.8, notes: 'Yüksek dağ ve tapınak' },
  { id: 5, name: 'Kül Volkanı', color: '#e85d35', minLvl: 45, maxLvl: 60, pvp: true, biome: 'volcanic', weatherMode: 1, fogMul: 1.6, windMul: 1.4, notes: 'Elit & Dünya Boss alanı' },
];

export class WorldData {
  constructor() {
    this.heights = new Float32Array(N * N);
    this.water = new Float32Array(N * N);
    this.surfA = new Uint8Array(SIZE * SIZE * 4);
    this.surfB = new Uint8Array(SIZE * SIZE * 4);
    this.biomeA = new Uint8Array(MAP_RES * MAP_RES * 4);
    this.biomeB = new Uint8Array(MAP_RES * MAP_RES * 4);
    this.regionMap = new Uint8Array(MAP_RES * MAP_RES);
    this.waterY = 10.0;
    this.seed = 1071;
    this.preset = 'ada';
    this.climate = defaultClimate();
    this.regions = defaultRegions();
    this.trees = [];
    this.objects = [];
    this.splines = [];
    this.pois = [];
    this.cities = [];
    this.macro = { natural: () => -6 };
  }

  worldToMap(x, z) {
    const mx = Math.max(0, Math.min(MAP_RES - 1, Math.floor(((x + HALF) / SIZE) * MAP_RES)));
    const mz = Math.max(0, Math.min(MAP_RES - 1, Math.floor(((z + HALF) / SIZE) * MAP_RES)));
    return [mx, mz];
  }

  heightAt(x, z) {
    if (Math.abs(x) > HALF || Math.abs(z) > HALF) return this.macro.natural(x, z);
    const fx = clamp(x + HALF, 0, SIZE - 0.001);
    const fz = clamp(z + HALF, 0, SIZE - 0.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * N + i;
    const H = this.heights;
    return (H[k] * (1 - u) + H[k + 1] * u) * (1 - v) + (H[k + N] * (1 - u) + H[k + N + 1] * u) * v;
  }

  waterAt(x, z) {
    if (Math.abs(x) > HALF || Math.abs(z) > HALF) {
      return this.macro.natural(x, z) < this.waterY ? this.waterY : -999;
    }
    return this.water[Math.round(z + HALF) * N + Math.round(x + HALF)];
  }

  setWaterLevel(y) {
    this.waterY = y;
    const H = this.heights, W = this.water;
    for (let k = 0; k < H.length; k++) {
      W[k] = H[k] < y ? y : -999;
    }
  }

  regionAt(x, z) {
    if (Math.abs(x) > HALF || Math.abs(z) > HALF) return 0;
    const [mx, mz] = this.worldToMap(x, z);
    return this.regionMap[mz * MAP_RES + mx];
  }

  biomeAt(x, z) {
    if (Math.abs(x) > HALF || Math.abs(z) > HALF) return 'meadow';
    const [mx, mz] = this.worldToMap(x, z);
    const o = (mz * MAP_RES + mx) * 4;
    const A = this.biomeA, B = this.biomeB;
    const vals = [
      ['desert', A[o]],
      ['snow', A[o + 1]],
      ['volcanic', A[o + 2]],
      ['swamp', A[o + 3]],
      ['mesa', B[o]],
      ['sakura', B[o + 1]],
      ['cliff', B[o + 2]],
      ['lava', B[o + 3]],
    ];
    let best = 'meadow', bv = 72;
    for (const [id, v] of vals) if (v > bv) { bv = v; best = id; }
    if (best === 'meadow') {
      const si = Math.min(SIZE - 1, Math.max(0, Math.round(z + HALF))) * SIZE + Math.min(SIZE - 1, Math.max(0, Math.round(x + HALF)));
      if (this.surfA[si * 4 + 3] > 110) return 'forest';
    }
    return best;
  }

  slopeAt(x, z) {
    const hL = this.heightAt(x - 2, z), hR = this.heightAt(x + 2, z);
    const hU = this.heightAt(x, z - 2), hD = this.heightAt(x, z + 2);
    const nx = (hL - hR) / 4, nz = (hU - hD) / 4;
    return 1 / Math.hypot(nx, 1, nz);
  }

  generate(preset = 'ada', seed = 1071, waterY = 10.0) {
    this.preset = preset;
    this.seed = seed | 0;
    this.waterY = waterY;
    this.surfA.fill(0);
    this.surfB.fill(0);
    this.biomeA.fill(0);
    this.biomeB.fill(0);
    this.regionMap.fill(0);
    this.trees = [];
    this.objects = [];
    this.splines = [];
    this.pois = [];
    this.cities = [];
    this.regions = defaultRegions();

    const nz = makeNoise(this.seed);
    const nz2 = makeNoise(this.seed + 777);
    const rng = makeRng(this.seed + 99);
    const H = this.heights;

    const samplePreset = (x, z) => {
      const rx = x / HALF, rz = z / HALF;
      const dist = Math.hypot(rx, rz);
      if (preset === 'duz') {
        const edge = smooth(0.84, 0.98, Math.max(Math.abs(rx), Math.abs(rz)));
        return 18.0 * (1 - edge) + 2.0 * edge;
      }
      if (preset === 'takimada') {
        const islands = [
          [0.0, 0.0, 0.34, 42],
          [-0.48, -0.34, 0.28, 72],
          [0.46, -0.30, 0.26, 62],
          [-0.42, 0.38, 0.25, 34],
          [0.44, 0.38, 0.29, 38],
          [0.0, -0.58, 0.22, 92],
        ];
        let h = -8;
        for (const [ix, iz, rad, peak] of islands) {
          const d = Math.hypot(rx - ix, rz - iz) / rad;
          const m = Math.max(0, 1 - d * d);
          const f = nz.fbm(x * 0.0028, z * 0.0028, 5);
          const r = nz.ridged(x * 0.0032 + 12, z * 0.0032, 4);
          const ih = -8 + (24 + peak * Math.pow(m, 1.35) * (0.45 + 0.55 * r)) * Math.pow(m, 0.6) + f * 9 * m;
          h = Math.max(h, ih);
        }
        return h;
      }
      if (preset === 'vadi') {
        const n = nz.fbm(x * 0.0022, z * 0.0022, 5);
        const r = nz.ridged(x * 0.0025, z * 0.0025, 5);
        const bowl = smooth(0.18, 0.55, dist);
        const outer = smooth(0.98, 0.72, dist);
        const lake = smooth(0.28, 0.14, dist + n * 0.08);
        let h = 19 + n * 16 + bowl * (22 + r * 95) * outer;
        h -= lake * 20;
        if (dist > 0.90) h -= smooth(0.90, 1.04, dist) * 28;
        return h;
      }
      if (preset === 'kita') {
        const warp = nz2.fbm(x * 0.0018, z * 0.0018, 4) * 0.14;
        const mask = smooth(0.98, 0.68, dist + warp);
        const f = nz.fbm(x * 0.002, z * 0.002, 5);
        const r = nz.ridged(x * 0.0026 + 5, z * 0.0026 + 9, 5);
        let h = 1.5 + mask * (16 + f * 18);
        // Kuzey karlı sıradağlar
        const north = smooth(0.1, -0.68, rz) * mask;
        h += north * (r * 98 + 18);
        // Doğu volkan konisi
        const dv = Math.hypot(x - 360, z - 40);
        const cone = smooth(250, 38, dv);
        h += cone * 88 - smooth(52, 8, dv) * 44;
        // Orta nehir vadisi
        const rxCurve = Math.sin(rz * 3.1) * 140;
        const rd = Math.abs(x - rxCurve);
        h -= smooth(48, 8, rd) * 16 * smooth(0.96, 0.7, dist);
        return h;
      }
      // Varsayılan: 'ada' (Doğal Ada)
      const warp = nz2.fbm(x * 0.0021, z * 0.0021, 4) * 0.16;
      const mask = smooth(0.92, 0.56, dist + warp);
      const f = nz.fbm(x * 0.0024, z * 0.0024, 5);
      const r = nz.ridged(x * 0.0031, z * 0.0031, 4);
      let h = -2 + mask * (20 + f * 16);
      // Kuzeyde hafif sıradağ
      h += smooth(-0.15, -0.68, rz) * mask * (r * 78 + 10);
      // Kuzeybatıda volkan konisi
      const dv = Math.hypot(x + 310, z + 210);
      h += smooth(220, 34, dv) * 76 - smooth(48, 8, dv) * 38;
      // Doğuda küçük koy
      const bay = smooth(220, 35, Math.hypot(x - 460, z - 120));
      h -= bay * 20;
      return h;
    };

    for (let j = 0; j < N; j++) {
      const z = j - HALF;
      for (let i = 0; i < N; i++) {
        const x = i - HALF;
        const h = samplePreset(x, z);
        H[j * N + i] = h;
      }
    }
    this.setWaterLevel(waterY);
    this.macro = { natural: (x, z) => -6 + nz.fbm(x * 0.001, z * 0.001, 2) * 2.5 };

    // Şablona göre başlangıç biyomları ve örnek bölgeler boya
    if (preset !== 'duz') {
      const A = this.biomeA, B = this.biomeB, RG = this.regionMap;
      for (let mz = 0; mz < MAP_RES; mz++) {
        const z = (mz / MAP_RES) * SIZE - HALF;
        for (let mx = 0; mx < MAP_RES; mx++) {
          const x = (mx / MAP_RES) * SIZE - HALF;
          const h = this.heightAt(x, z);
          const n = nz2.fbm(x * 0.0035, z * 0.0035, 3) * 0.5;
          const idx = mz * MAP_RES + mx, o = idx * 4;
          if (h < waterY - 1.5) continue;

          if (preset === 'ada') {
            const dv = Math.hypot(x + 310, z + 210) + n * 110;
            const ds = smooth(240, 125, dv);
            if (ds > 0.02) { A[o + 2] = Math.min(255, Math.round(ds * 235)); RG[idx] = 5; }
            const dl = smooth(34, 8, Math.hypot(x + 310, z + 210));
            if (dl > 0.05) B[o + 3] = Math.min(255, Math.round(dl * 255));
            const sn = smooth(waterY + 46, waterY + 76, h + n * 24) * smooth(120, -180, z);
            if (sn > 0.02) { A[o + 1] = Math.min(255, Math.round(sn * 240)); if (sn > 0.45) RG[idx] = 4; }
            const desert = smooth(180, 420, z + n * 180) * smooth(120, 320, x + n * 100);
            if (desert > 0.02) { A[o] = Math.min(255, Math.round(desert * 225)); if (desert > 0.45) RG[idx] = 3; }
            const sakura = smooth(180, 60, Math.hypot(x - 210, z + 190) + n * 80);
            if (sakura > 0.02) B[o + 1] = Math.min(255, Math.round(sakura * 200));
            if (RG[idx] === 0 && h > waterY + 2) {
              if (x < -80 && z > 80) RG[idx] = 2;
              else if (Math.hypot(x, z) < 260) RG[idx] = 1;
            }
          } else if (preset === 'kita') {
            const sn = smooth(-120, -340, z + n * 160);
            if (sn > 0.02) { A[o + 1] = Math.min(255, Math.round(sn * 245)); if (sn > 0.45) RG[idx] = 4; }
            const des = smooth(140, 380, z + n * 160) * smooth(260, -180, x);
            if (des > 0.02) { A[o] = Math.min(255, Math.round(des * 240)); if (des > 0.45) RG[idx] = 3; }
            const mesa = smooth(180, 430, z + n * 140) * smooth(80, 320, x);
            if (mesa > 0.02) B[o] = Math.min(255, Math.round(mesa * 225));
            const dv = Math.hypot(x - 360, z - 40) + n * 120;
            const volc = smooth(250, 125, dv);
            if (volc > 0.02) { A[o + 2] = Math.min(255, Math.round(volc * 240)); if (volc > 0.45) RG[idx] = 5; }
            const lava = smooth(38, 10, Math.hypot(x - 360, z - 40));
            if (lava > 0.05) B[o + 3] = Math.min(255, Math.round(lava * 255));
            if (RG[idx] === 0 && h > waterY + 2) RG[idx] = x < -140 ? 2 : 1;
          } else if (preset === 'takimada') {
            if (z < -300 && h > waterY + 25) { A[o + 1] = 220; RG[idx] = 4; }
            else if (x < -180 && z < 0) { A[o + 2] = 200; RG[idx] = 5; }
            else if (x > 180 && z > 80) { A[o] = 220; RG[idx] = 3; }
            else if (x < -160 && z > 100) { A[o + 3] = 200; RG[idx] = 2; }
            else { RG[idx] = 1; if (x > 180 && z < 0) B[o + 1] = 180; }
          } else if (preset === 'vadi') {
            const sn = smooth(waterY + 52, waterY + 95, h + n * 25);
            if (sn > 0.02) { A[o + 1] = Math.min(255, Math.round(sn * 245)); if (sn > 0.4) RG[idx] = 4; }
            else if (h > waterY + 2) RG[idx] = Math.hypot(x, z) < 330 ? 1 : 2;
          }
        }
      }

      // Orman altı dokusunu ve başlangıç ağaçlarını doğal biçimde serpiştir
      const SA = this.surfA;
      const targetTrees = preset === 'vadi' ? 1400 : 1800;
      let tid = 0;
      for (let attempt = 0; attempt < targetTrees * 7 && this.trees.length < targetTrees; attempt++) {
        const x = rng.range(-HALF + 32, HALF - 32);
        const z = rng.range(-HALF + 32, HALF - 32);
        const h = this.heightAt(x, z);
        if (h < waterY + 2.2 || h > waterY + 72) continue;
        if (this.slopeAt(x, z) < 0.78) continue;
        const b = this.biomeAt(x, z);
        if (b === 'desert' || b === 'volcanic' || b === 'lava' || b === 'cliff' || b === 'mesa') continue;
        const clump = nz.fbm(x * 0.0085 + 12, z * 0.0085, 3);
        if (clump < -0.14 && rng() > 0.25) continue;
        let sp = 0;
        if (b === 'snow' || h > waterY + 34) sp = 2;
        else if (b === 'sakura') sp = rng() < 0.75 ? 4 : 3;
        else if (b === 'swamp') sp = rng() < 0.5 ? 5 : 1;
        else {
          const r = rng();
          sp = r < 0.36 ? 0 : r < 0.58 ? 2 : r < 0.74 ? 1 : r < 0.84 ? 3 : r < 0.91 ? 4 : 5;
        }
        this.trees.push({ id: tid++, x, y: h - 0.12, z, sp, s: rng.range(0.75, 1.32), rot: rng() * 6.283, alive: true });
        // Ağaç dibine hafif orman altı (surfA.a)
        const si = Math.round(z + HALF), sj = Math.round(x + HALF);
        for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
          const xx = sj + dx, zz = si + dz;
          if (xx < 0 || zz < 0 || xx >= SIZE || zz >= SIZE) continue;
          const d = Math.hypot(dx, dz);
          if (d < 5) {
            const k = (zz * SIZE + xx) * 4 + 3;
            SA[k] = Math.max(SA[k], Math.round((1 - d / 5) * 165));
          }
        }
      }
    }
    return this;
  }

  computeWalkableGrid(maxSlopeDeg = 38) {
    const out = new Uint8Array(MAP_RES * MAP_RES);
    const minCos = Math.cos((maxSlopeDeg * Math.PI) / 180);
    const wy = this.waterY;
    for (let mz = 0; mz < MAP_RES; mz++) {
      const z = ((mz + 0.5) / MAP_RES) * SIZE - HALF;
      for (let mx = 0; mx < MAP_RES; mx++) {
        const x = ((mx + 0.5) / MAP_RES) * SIZE - HALF;
        const h = this.heightAt(x, z);
        if (h >= wy + 0.25 && this.slopeAt(x, z) >= minCos) {
          out[mz * MAP_RES + mx] = 1;
        }
      }
    }
    return out;
  }

  exportHeightmap16(minH = -20, maxH = 360) {
    const H = this.heights;
    const out = new Uint16Array(N * N);
    const inv = 1 / Math.max(0.001, maxH - minH);
    for (let i = 0; i < H.length; i++) {
      const t = clamp((H[i] - minH) * inv, 0, 1);
      out[i] = Math.round(t * 65535);
    }
    return out;
  }

  importHeightmap16(raw16, w, h, minH = -20, maxH = 360) {
    if (!raw16 || w < 2 || h < 2) throw new Error('Geçersiz heightmap boyutu');
    const H = this.heights;
    const span = maxH - minH;
    for (let j = 0; j < N; j++) {
      const fy = (j / (N - 1)) * (h - 1);
      const y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), v = fy - y0;
      for (let i = 0; i < N; i++) {
        const fx = (i / (N - 1)) * (w - 1);
        const x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), u = fx - x0;
        const s00 = raw16[y0 * w + x0] / 65535;
        const s10 = raw16[y0 * w + x1] / 65535;
        const s01 = raw16[y1 * w + x0] / 65535;
        const s11 = raw16[y1 * w + x1] / 65535;
        const val = (s00 * (1 - u) + s10 * u) * (1 - v) + (s01 * (1 - u) + s11 * u) * v;
        H[j * N + i] = minH + val * span;
      }
    }
    this.setWaterLevel(this.waterY);
  }

  importHeightmapImageData(imgData, w, h, minH = -20, maxH = 360) {
    const raw16 = new Uint16Array(w * h);
    const d = imgData.data || imgData;
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      // Grayscale PNG/JPG luminance -> 16-bit range
      const lum = (d[o] * 0.299 + d[o + 1] * 0.587 + d[o + 2] * 0.114) / 255;
      raw16[i] = Math.round(lum * 65535);
    }
    this.importHeightmap16(raw16, w, h, minH, maxH);
  }

  exportTerrainOBJ(step = 6) {
    const st = Math.max(2, Math.min(32, Math.round(step)));
    const xs = [];
    for (let i = 0; i < N; i += st) xs.push(i);
    if (xs[xs.length - 1] !== N - 1) xs.push(N - 1);
    const m = xs.length;
    const lines = ['# Worldmap Editor - Adem Terrain OBJ', `# Size: ${SIZE}x${SIZE}, Grid: ${m}x${m}`];
    const H = this.heights;
    for (let j = 0; j < m; j++) {
      const gz = xs[j];
      const wz = gz - HALF;
      const v = gz / SIZE;
      for (let i = 0; i < m; i++) {
        const gx = xs[i];
        const wx = gx - HALF;
        const u = gx / SIZE;
        const wy = H[gz * N + gx];
        lines.push(`v ${wx.toFixed(2)} ${wy.toFixed(2)} ${wz.toFixed(2)}`);
        lines.push(`vt ${u.toFixed(5)} ${(1 - v).toFixed(5)}`);
      }
    }
    for (let j = 0; j < m - 1; j++) {
      for (let i = 0; i < m - 1; i++) {
        const a = j * m + i + 1;
        const b = a + 1;
        const c = (j + 1) * m + i + 1;
        const d = c + 1;
        lines.push(`f ${a}/${a} ${c}/${c} ${b}/${b}`);
        lines.push(`f ${b}/${b} ${c}/${c} ${d}/${d}`);
      }
    }
    return lines.join('\n');
  }

  packBinary() {
    const meta = {
      version: 2,
      size: SIZE,
      n: N,
      mapRes: MAP_RES,
      seed: this.seed,
      preset: this.preset,
      waterY: this.waterY,
      climate: this.climate,
      regions: this.regions.map((r) => ({
        ...r,
        notes: typeof r.notes === 'string' ? r.notes : '',
      })),
      trees: this.trees.filter((t) => t.alive).map((t) => [
        Number(t.x.toFixed(1)), Number(t.z.toFixed(1)), t.sp, Number(t.s.toFixed(2)), Number(t.rot.toFixed(2)),
      ]),
      objects: this.objects.map((o) => ({
        id: o.id,
        type: o.type,
        label: o.label,
        p: [Number(o.p[0].toFixed(2)), Number(o.p[1].toFixed(2)), Number(o.p[2].toFixed(2))],
        ry: Number((o.ry || 0).toFixed(2)),
        rx: Number((o.rx || 0).toFixed(2)),
        rz: Number((o.rz || 0).toFixed(2)),
        s: [Number(o.s[0].toFixed(3)), Number(o.s[1].toFixed(3)), Number(o.s[2].toFixed(3))],
        locked: !!o.locked,
        visible: o.visible !== false,
        groundSnap: o.groundSnap !== false,
      })),
      splines: this.splines.map((sp) => ({
        id: sp.id,
        name: sp.name,
        type: sp.type,
        width: Number((sp.width || 8).toFixed(2)),
        depth: Number((sp.depth || 2.5).toFixed(2)),
        spacing: Number((sp.spacing || 16).toFixed(2)),
        wallType: sp.wallType || 'sur_duvari',
        closed: !!sp.closed,
        points: (sp.points || []).map((pt) => [
          Number(pt[0].toFixed(2)), Number(pt[1].toFixed(2)), Number(pt[2].toFixed(2)),
        ]),
      })),
      pois: this.pois.map((p) => ({
        id: p.id,
        name: p.name,
        type: p.type,
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        radius: Number((p.radius || 18).toFixed(1)),
        minLvl: p.minLvl ?? 1,
        maxLvl: p.maxLvl ?? 10,
        density: p.density ?? 1,
        notes: typeof p.notes === 'string' ? p.notes : '',
      })),
      cities: this.cities || [],
    };
    const enc = new TextEncoder().encode(JSON.stringify(meta));
    const total = 12 + enc.byteLength
      + this.heights.byteLength
      + this.surfA.byteLength
      + this.surfB.byteLength
      + this.biomeA.byteLength
      + this.biomeB.byteLength
      + this.regionMap.byteLength;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    out[0] = 0x57; out[1] = 0x4d; out[2] = 0x41; out[3] = 0x50; // WMAP
    dv.setUint32(4, 2, true);
    dv.setUint32(8, enc.byteLength, true);
    let off = 12;
    out.set(enc, off); off += enc.byteLength;
    out.set(new Uint8Array(this.heights.buffer, this.heights.byteOffset, this.heights.byteLength), off); off += this.heights.byteLength;
    out.set(this.surfA, off); off += this.surfA.byteLength;
    out.set(this.surfB, off); off += this.surfB.byteLength;
    out.set(this.biomeA, off); off += this.biomeA.byteLength;
    out.set(this.biomeB, off); off += this.biomeB.byteLength;
    out.set(this.regionMap, off);
    return out;
  }

  unpackBinary(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'WMAP') {
      throw new Error('Geçersiz WMAP dosyası');
    }
    const metaLen = dv.getUint32(8, true);
    const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + metaLen)));
    let off = 12 + metaLen;
    const copy = (target) => {
      const dst = new Uint8Array(target.buffer, target.byteOffset, target.byteLength);
      dst.set(bytes.subarray(off, off + target.byteLength));
      off += target.byteLength;
    };
    copy(this.heights);
    copy(this.surfA);
    copy(this.surfB);
    copy(this.biomeA);
    copy(this.biomeB);
    copy(this.regionMap);

    this.seed = meta.seed || 1071;
    this.preset = meta.preset || 'ada';
    this.climate = { ...defaultClimate(), ...(meta.climate || {}) };
    this.regions = (Array.isArray(meta.regions) && meta.regions.length ? meta.regions : defaultRegions())
      .map((r) => ({ ...r, notes: typeof r.notes === 'string' ? r.notes : '' }));
    this.setWaterLevel(typeof meta.waterY === 'number' ? meta.waterY : 10.0);
    const nz = makeNoise(this.seed);
    this.macro = { natural: (x, z) => -6 + nz.fbm(x * 0.001, z * 0.001, 2) * 2.5 };
    this.trees = (meta.trees || []).map((t, id) => ({
      id, x: t[0], z: t[1], y: this.heightAt(t[0], t[1]) - 0.12, sp: t[2], s: t[3], rot: t[4], alive: true,
    }));
    this.objects = Array.isArray(meta.objects)
      ? meta.objects.map((o) => ({
        ...o,
        rx: o.rx || 0,
        rz: o.rz || 0,
        ry: o.ry || 0,
        locked: !!o.locked,
        visible: o.visible !== false,
        groundSnap: o.groundSnap !== false,
      }))
      : [];
    this.splines = Array.isArray(meta.splines) ? meta.splines : [];
    this.pois = Array.isArray(meta.pois) ? meta.pois : [];
    this.cities = Array.isArray(meta.cities) ? meta.cities : [];
    return meta;
  }
}

export async function packBinaryGzip(world) {
  const raw = world.packBinary();
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    writer.write(raw);
    writer.close();
    const ab = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(ab);
  }
  return raw;
}

export async function unpackBinaryAuto(world, arrayBuffer) {
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Tarayıcı gzip açmayı desteklemiyor');
    }
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const ab = await new Response(ds.readable).arrayBuffer();
    return world.unpackBinary(ab);
  }
  return world.unpackBinary(bytes);
}
