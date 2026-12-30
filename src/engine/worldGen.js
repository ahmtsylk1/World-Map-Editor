// Akıllı Prosedürel Dünya Üretici v2:
// Sıcaklık × Nem Biyom Matrisi + Küresel Karo Koordinatı (tileOffset) + Otomatik Erozyon +
// En Dik İniş Nehir Ağı + A* Yol Ağı + Otomatik Yerleşim & Köprü Yerleştirme!
import { SIZE, HALF, N, MAP_RES } from './shared.js';
import { makeNoise, makeRng, smooth, clamp } from './rng.js';
import { defaultRegions } from './worldData.js';
import { erodeHydraulic } from '../editor/erosion.js';

// Küçük ikili öncelik kuyruğu (Min-Heap) — A* yol bulucu için
class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(v) {
    const a = this.a;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      const t = a[p]; a[p] = a[i]; a[i] = t; i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      const n = a.length;
      while (true) {
        let s = i, l = i * 2 + 1, r = l + 1;
        if (l < n && a[l][0] < a[s][0]) s = l;
        if (r < n && a[r][0] < a[s][0]) s = r;
        if (s === i) break;
        const t = a[s]; a[s] = a[i]; a[i] = t; i = s;
      }
    }
    return top;
  }
}

function findAStarRoad(world, startX, startZ, endX, endZ, res = 96) {
  const toCell = (wx, wz) => [
    clamp(Math.floor(((wx + HALF) / SIZE) * res), 1, res - 2),
    clamp(Math.floor(((wz + HALF) / SIZE) * res), 1, res - 2),
  ];
  const toWorld = (cx, cz) => [((cx + 0.5) / res) * SIZE - HALF, ((cz + 0.5) / res) * SIZE - HALF];
  const [sx, sz] = toCell(startX, startZ);
  const [ex, ez] = toCell(endX, endZ);
  const total = res * res;
  const gScore = new Float32Array(total).fill(1e12);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const heap = new MinHeap();
  const sIdx = sz * res + sx, eIdx = ez * res + ex;
  gScore[sIdx] = 0;
  heap.push([Math.hypot(ex - sx, ez - sz), sIdx]);

  const dirs = [[-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [-1, -1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [1, 1, 1.414]];
  const wy = world.waterY;

  let it = 0;
  while (heap.size && it++ < 18000) {
    const [, cur] = heap.pop();
    if (cur === eIdx) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % res, cz = (cur / res) | 0;
    const [wx0, wz0] = toWorld(cx, cz);
    const h0 = world.heightAt(wx0, wz0);

    for (const [dx, dz, step] of dirs) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 1 || nz < 1 || nx >= res - 1 || nz >= res - 1) continue;
      const ni = nz * res + nx;
      if (closed[ni]) continue;
      const [wx1, wz1] = toWorld(nx, nz);
      const h1 = world.heightAt(wx1, wz1);
      const dh = Math.abs(h1 - h0);
      let cost = step * (1 + dh * 0.45 + Math.pow(dh * 0.14, 2) * 3.5);
      if (h1 < wy) {
        const dep = wy - h1;
        cost += dep < 4.5 ? 6.5 + dep * 2.5 : 42.0; // Sığ nehir geçişi mümkün (köprü kurulabilir)
      }
      const ng = gScore[cur] + cost;
      if (ng < gScore[ni]) {
        gScore[ni] = ng;
        cameFrom[ni] = cur;
        heap.push([ng + Math.hypot(ex - nx, ez - nz) * 0.95, ni]);
      }
    }
  }

  if (cameFrom[eIdx] < 0) return [];
  const raw = [];
  let cur = eIdx;
  while (cur >= 0 && raw.length < 400) {
    const cx = cur % res, cz = (cur / res) | 0;
    const [wx, wz] = toWorld(cx, cz);
    raw.push([wx, world.heightAt(wx, wz), wz]);
    if (cur === sIdx) break;
    cur = cameFrom[cur];
  }
  raw.reverse();
  // Seyrelt (spline için temiz kontrol noktaları)
  const out = [];
  for (let i = 0; i < raw.length; i++) {
    if (i === 0 || i === raw.length - 1 || i % 4 === 0) out.push(raw[i]);
  }
  return out;
}

function carveRiverAlong(world, pts, width, depth) {
  const H = world.heights, W = world.water, SB = world.surfB;
  const wy = world.waterY;
  const hw = width * 0.5, pad = hw + 4.5;
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    const i0 = Math.max(1, Math.floor(pt[0] - pad + HALF));
    const i1 = Math.min(N - 2, Math.ceil(pt[0] + pad + HALF));
    const j0 = Math.max(1, Math.floor(pt[2] - pad + HALF));
    const j1 = Math.min(N - 2, Math.ceil(pt[2] + pad + HALF));
    const targetY = pt[1] - depth;
    for (let j = j0; j <= j1; j++) {
      for (let ii = i0; ii <= i1; ii++) {
        const d = Math.hypot(ii - HALF - pt[0], j - HALF - pt[2]);
        if (d > pad) continue;
        const b = d <= hw ? 1 : 1 - (d - hw) / (pad - hw);
        const bs = b * b * (3 - 2 * b);
        const k = j * N + ii;
        const nh = H[k] + (targetY - H[k]) * bs * 0.85;
        if (nh < H[k]) {
          H[k] = nh;
          W[k] = nh < wy ? wy : -999;
        }
        if (ii < SIZE && j < SIZE) {
          const s = (j * SIZE + ii) * 4 + 2;
          SB[s] = Math.max(SB[s], Math.round(bs * 225));
        }
      }
    }
  }
}

function paintRoadAlong(world, pts, width) {
  const H = world.heights, SA = world.surfA;
  const hw = width * 0.5, pad = hw + 3.0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 4));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = a[0] + (b[0] - a[0]) * t;
      const pz = a[2] + (b[2] - a[2]) * t;
      const py = Math.max(world.waterY + 0.5, world.heightAt(px, pz));
      const i0 = Math.max(1, Math.floor(px - pad + HALF));
      const i1 = Math.min(N - 2, Math.ceil(px + pad + HALF));
      const j0 = Math.max(1, Math.floor(pz - pad + HALF));
      const j1 = Math.min(N - 2, Math.ceil(pz + pad + HALF));
      for (let j = j0; j <= j1; j++) {
        for (let ii = i0; ii <= i1; ii++) {
          const d = Math.hypot(ii - HALF - px, j - HALF - pz);
          if (d > pad) continue;
          const b0 = d <= hw ? 1 : 1 - (d - hw) / (pad - hw);
          const bs = b0 * b0 * (3 - 2 * b0);
          const k = j * N + ii;
          if (H[k] > world.waterY + 0.3) {
            H[k] = H[k] + (py - H[k]) * bs * 0.32;
          }
          if (ii < SIZE && j < SIZE) {
            const o = (j * SIZE + ii) * 4;
            SA[o] = Math.max(SA[o], Math.round(bs * 238));
          }
        }
      }
    }
  }
}

export function generateSmartWorld(world, opts = {}) {
  const preset = opts.preset || 'ada';
  const seed = (opts.seed ?? 1071) | 0;
  const waterY = Number.isFinite(opts.waterY) ? opts.waterY : 10.0;
  const mountainMul = clamp(opts.mountainMul ?? 1.0, 0.3, 2.2);
  const tempBias = clamp(opts.tempBias ?? 0.0, -1.0, 1.0);
  const moistureBias = clamp(opts.moistureBias ?? 0.0, -1.0, 1.0);
  const riverCount = clamp(Math.round(opts.riverCount ?? 3), 0, 6);
  const settlementCount = clamp(Math.round(opts.settlementCount ?? 3), 0, 5);
  const autoErode = opts.autoErode !== false;
  const tileOffset = Array.isArray(opts.tileOffset) ? opts.tileOffset : [0, 0];
  const offX = tileOffset[0] || 0, offZ = tileOffset[1] || 0;
  const isTiled = offX !== 0 || offZ !== 0;

  world.preset = preset;
  world.seed = seed;
  world.waterY = waterY;
  world.surfA.fill(0);
  world.surfB.fill(0);
  world.biomeA.fill(0);
  world.biomeB.fill(0);
  world.regionMap.fill(0);
  world.trees = [];
  world.objects = [];
  world.splines = [];
  world.pois = [];
  world.regions = defaultRegions();

  const nz = makeNoise(seed);
  const nz2 = makeNoise(seed + 777);
  const rng = makeRng(seed + 131 + Math.abs(Math.round(offX + offZ)));
  const H = world.heights;

  const sampleH = (lx, lz) => {
    const x = lx + offX;
    const z = lz + offZ;
    const rx = lx / HALF, rz = lz / HALF;
    const dist = Math.hypot(rx, rz);

    if (preset === 'duz') {
      if (isTiled) return 18.0 + nz.fbm(x * 0.002, z * 0.002, 3) * 6 * mountainMul;
      const edge = smooth(0.84, 0.98, Math.max(Math.abs(rx), Math.abs(rz)));
      return 18.0 * (1 - edge) + 2.0 * edge;
    }
    if (isTiled) {
      // Küresel kesintisiz gürültü (büyük dünya karoları için)
      const cont = nz.fbm(x * 0.0009, z * 0.0009, 4);
      const hills = nz2.fbm(x * 0.0025, z * 0.0025, 4) * 18 * mountainMul;
      const ridge = nz.ridged(x * 0.0028 + 11, z * 0.0028 - 7, 4);
      const mMask = smooth(0.05, 0.65, cont);
      return -2 + smooth(-0.32, 0.25, cont) * 24 + hills + mMask * ridge * 78 * mountainMul;
    }
    if (preset === 'takimada') {
      const islands = [
        [0.0, 0.0, 0.34, 42], [-0.48, -0.34, 0.28, 72], [0.46, -0.30, 0.26, 62],
        [-0.42, 0.38, 0.25, 34], [0.44, 0.38, 0.29, 38], [0.0, -0.58, 0.22, 92],
      ];
      let h = -8;
      for (const [ix, iz, rad, peak] of islands) {
        const d = Math.hypot(rx - ix, rz - iz) / rad;
        const m = Math.max(0, 1 - d * d);
        const f = nz.fbm(x * 0.0028, z * 0.0028, 5);
        const r = nz.ridged(x * 0.0032 + 12, z * 0.0032, 4);
        const ih = -8 + (24 + peak * mountainMul * Math.pow(m, 1.35) * (0.45 + 0.55 * r)) * Math.pow(m, 0.6) + f * 9 * m;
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
      let h = 19 + n * 16 + bowl * (22 + r * 95 * mountainMul) * outer;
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
      h += smooth(0.1, -0.68, rz) * mask * (r * 98 * mountainMul + 18);
      const dv = Math.hypot(lx - 360, lz - 40);
      h += smooth(250, 38, dv) * 88 * mountainMul - smooth(52, 8, dv) * 44;
      return h;
    }
    // Varsayılan 'ada'
    const warp = nz2.fbm(x * 0.0021, z * 0.0021, 4) * 0.16;
    const mask = smooth(0.92, 0.56, dist + warp);
    const f = nz.fbm(x * 0.0024, z * 0.0024, 5);
    const r = nz.ridged(x * 0.0031, z * 0.0031, 4);
    let h = -2 + mask * (20 + f * 16);
    h += smooth(-0.15, -0.68, rz) * mask * (r * 82 * mountainMul + 10);
    const dv = Math.hypot(lx + 310, lz + 210);
    h += smooth(220, 34, dv) * 76 * mountainMul - smooth(48, 8, dv) * 38;
    h -= smooth(220, 35, Math.hypot(lx - 460, lz - 120)) * 20;
    return h;
  };

  for (let j = 0; j < N; j++) {
    const lz = j - HALF;
    for (let i = 0; i < N; i++) {
      H[j * N + i] = sampleH(i - HALF, lz);
    }
  }
  world.setWaterLevel(waterY);
  world.macro = { natural: (x, z) => -6 + nz.fbm((x + offX) * 0.001, (z + offZ) * 0.001, 2) * 2.5 };

  // Hızlı hidrolik erozyon (doğal vadi ve sırtlar)
  if (autoErode && preset !== 'duz') {
    erodeHydraulic(world, { radius: 0, droplets: 16000, seed: seed + 55 }, null);
  }

  // Sıcaklık × Nem Biyom Matrisi
  if (preset !== 'duz') {
    const A = world.biomeA, B = world.biomeB, RG = world.regionMap;
    for (let mz = 0; mz < MAP_RES; mz++) {
      const lz = (mz / MAP_RES) * SIZE - HALF;
      const z = lz + offZ;
      for (let mx = 0; mx < MAP_RES; mx++) {
        const lx = (mx / MAP_RES) * SIZE - HALF;
        const x = lx + offX;
        const h = world.heightAt(lx, lz);
        if (h < waterY - 1.5) continue;

        const idx = mz * MAP_RES + mx, o = idx * 4;
        const elev = clamp((h - waterY) / 115, 0, 1);
        const lat = isTiled ? nz.fbm(x * 0.0007, z * 0.0007, 2) : lz / HALF;
        const temp = clamp(0.52 + lat * 0.36 - elev * 0.72 + nz2.fbm(x * 0.0018, z * 0.0018, 3) * 0.25 + tempBias * 0.45, 0, 1);
        const moist = clamp(0.5 + nz.fbm(x * 0.002 + 9.4, z * 0.002 - 4.1, 3) * 0.45 + moistureBias * 0.45, 0, 1);

        // Volkanik koni bölgesi (ada & kita şablonlarında)
        const vDist = preset === 'kita' ? Math.hypot(lx - 360, lz - 40) : preset === 'ada' ? Math.hypot(lx + 310, lz + 210) : 9999;
        if (!isTiled && vDist < 210) {
          const vs = smooth(210, 105, vDist);
          A[o + 2] = Math.round(vs * 240);
          if (vDist < 38) B[o + 3] = Math.round(smooth(38, 10, vDist) * 255);
          if (vs > 0.45) RG[idx] = 5;
        }

        if (temp < 0.28 || elev > 0.72) {
          const sn = clamp((0.34 - temp) * 4.0 + (elev - 0.65) * 3.0, 0, 1);
          A[o + 1] = Math.max(A[o + 1], Math.round(sn * 245));
          if (!RG[idx] && sn > 0.45) RG[idx] = 4;
        } else if (temp > 0.64 && moist < 0.42) {
          const des = clamp((temp - 0.58) * 3.2 * (0.5 - moist) * 3.2, 0, 1);
          A[o] = Math.round(des * 240);
          if (temp > 0.75 && moist < 0.28) B[o] = Math.round(des * 200);
          if (!RG[idx] && des > 0.42) RG[idx] = 3;
        } else if (temp > 0.55 && moist > 0.68 && h < waterY + 18) {
          const sw = clamp((moist - 0.62) * 3.4, 0, 1);
          A[o + 3] = Math.round(sw * 225);
          if (!RG[idx] && sw > 0.4) RG[idx] = 2;
        } else if (temp > 0.40 && temp < 0.65 && moist > 0.58 && nz2.n(x * 0.004, z * 0.004) > 0.26) {
          B[o + 1] = Math.round(smooth(0.26, 0.58, nz2.n(x * 0.004, z * 0.004)) * 210);
          if (!RG[idx]) RG[idx] = 1;
        }

        if (!RG[idx]) RG[idx] = moist > 0.54 ? 2 : 1;
      }
    }
  }

  // Otomatik Nehir Ağı (Steepest Descent)
  const riverPaths = [];
  if (riverCount > 0 && preset !== 'duz') {
    const peaks = [];
    for (let i = 0; i < 450; i++) {
      const px = rng.range(-HALF + 160, HALF - 160);
      const pz = rng.range(-HALF + 160, HALF - 160);
      const ph = world.heightAt(px, pz);
      if (ph > waterY + 34 && ph < waterY + 125) peaks.push([ph, px, pz]);
    }
    peaks.sort((a, b) => b[0] - a[0]);

    for (const [, sx, sz] of peaks) {
      if (riverPaths.length >= riverCount) break;
      if (riverPaths.some((rp) => Math.hypot(rp[0][0] - sx, rp[0][2] - sz) < 220)) continue;
      let cx = sx, cz = sz;
      const pts = [[cx, world.heightAt(cx, cz), cz]];
      let dirX = 0, dirZ = 0;
      for (let step = 0; step < 95; step++) {
        let bestX = cx, bestZ = cz, bestH = world.heightAt(cx, cz);
        for (let a = 0; a < 12; a++) {
          const ang = (a / 12) * Math.PI * 2;
          const tx = cx + Math.cos(ang) * 14;
          const tz = cz + Math.sin(ang) * 14;
          if (Math.abs(tx) > HALF - 20 || Math.abs(tz) > HALF - 20) continue;
          const th = world.heightAt(tx, tz);
          if (th < bestH) { bestH = th; bestX = tx; bestZ = tz; }
        }
        if (bestX === cx && bestZ === cz) {
          if (Math.hypot(dirX, dirZ) < 0.1) break;
          bestX = cx + dirX * 14;
          bestZ = cz + dirZ * 14;
        } else {
          dirX = dirX * 0.55 + ((bestX - cx) / 14) * 0.45;
          dirZ = dirZ * 0.55 + ((bestZ - cz) / 14) * 0.45;
          const dl = Math.hypot(dirX, dirZ) || 1;
          dirX /= dl; dirZ /= dl;
        }
        cx = bestX; cz = bestZ;
        const ch = world.heightAt(cx, cz);
        pts.push([cx, ch, cz]);
        if (ch <= waterY - 1.0) break;
      }
      if (pts.length >= 10) {
        const riverPts = pts.filter((_, idx) => idx === 0 || idx === pts.length - 1 || idx % 2 === 0);
        carveRiverAlong(world, riverPts, 8.5, 2.4);
        const sp = {
          id: `sp_r${riverPaths.length + 1}`,
          name: `Akarsu ${riverPaths.length + 1}`,
          type: 'river',
          width: 9,
          depth: 2.4,
          spacing: 16,
          wallType: 'sur_duvari',
          closed: false,
          points: riverPts.map((p) => [p[0], Math.max(waterY + 0.25, p[1] - 0.1), p[2]]),
        };
        world.splines.push(sp);
        riverPaths.push(riverPts);
      }
    }
  }

  // Otomatik Yerleşimler, A* Yol Ağı & Köprüler
  const settlements = [];
  if (settlementCount > 0 && preset !== 'duz') {
    for (let i = 0; i < 600 && settlements.length < settlementCount; i++) {
      const px = rng.range(-HALF + 140, HALF - 140);
      const pz = rng.range(-HALF + 140, HALF - 140);
      const h = world.heightAt(px, pz);
      if (h < waterY + 3.0 || h > waterY + 42) continue;
      if (world.slopeAt(px, pz) < 0.88) continue;
      const b = world.biomeAt(px, pz);
      if (b === 'lava' || b === 'volcanic') continue;
      if (settlements.some((s) => Math.hypot(s.x - px, s.z - pz) < 250)) continue;
      settlements.push({ x: px, z: pz, y: h, idx: settlements.length + 1 });
    }

    const cityNames = ['Akvadi Köyü', 'Demirgeçit', 'Altın Liman', 'Çamlıbel', 'Kızılhisar'];
    for (const st of settlements) {
      const nm = cityNames[(st.idx - 1) % cityNames.length];
      world.pois.push({
        id: `poi_c${st.idx}`,
        name: nm,
        type: 'city',
        x: st.x, y: st.y, z: st.z,
        radius: 38, minLvl: 1, maxLvl: 12 + st.idx * 5, density: 1,
        notes: 'Prosedürel yerleşim',
      });
      // Köye birkaç ev + taş fener koy
      const houseTypes = ['asya_evi', 'koy_evi', 'koy_evi', 'tas_fener'];
      houseTypes.forEach((ht, hi) => {
        const ang = (hi / houseTypes.length) * Math.PI * 2 + rng() * 0.4;
        const rad = hi === 3 ? 6 : 16 + rng() * 8;
        const hx = st.x + Math.cos(ang) * rad;
        const hz = st.z + Math.sin(ang) * rad;
        const hy = Math.max(world.waterY, world.heightAt(hx, hz));
        world.objects.push({
          id: `o_gen_${st.idx}_${hi}`,
          type: ht,
          label: ht === 'asya_evi' ? 'Asya Evi' : ht === 'koy_evi' ? 'Saz Çatılı Köy Evi' : 'Taş Fener',
          p: [hx, hy, hz],
          ry: Math.round((ang * 180) / Math.PI),
          rx: 0, rz: 0, s: [1, 1, 1],
          locked: false, visible: true, groundSnap: true,
        });
      });
    }

    // Yerleşimleri birbirine bağlayan A* Yollar + Otomatik Köprüler
    let roadIdx = 0;
    let bridgeIdx = 0;
    for (let i = 0; i < settlements.length - 1; i++) {
      const a = settlements[i], b = settlements[i + 1];
      const roadPts = findAStarRoad(world, a.x, a.z, b.x, b.z, 96);
      if (roadPts.length < 3) continue;
      roadIdx++;
      paintRoadAlong(world, roadPts, 7.5);
      world.splines.push({
        id: `sp_road_${roadIdx}`,
        name: `Ana Yol ${roadIdx}`,
        type: 'road',
        width: 7.5,
        depth: 0,
        spacing: 12,
        wallType: 'sur_duvari',
        closed: false,
        points: roadPts.map((p) => [p[0], world.heightAt(p[0], p[2]), p[2]]),
      });

      // Yol - Nehir kesişimlerine otomatik köprü koy
      const placedBridges = [];
      for (let k = 1; k < roadPts.length - 1; k++) {
        const pt = roadPts[k];
        const nearRiver = riverPaths.some((rp) => rp.some((r) => Math.hypot(r[0] - pt[0], r[2] - pt[2]) < 14));
        const inShallow = world.heightAt(pt[0], pt[2]) < world.waterY + 0.4;
        if (!nearRiver && !inShallow) continue;
        if (placedBridges.some((bp) => Math.hypot(bp[0] - pt[0], bp[1] - pt[2]) < 45)) continue;
        const prev = roadPts[k - 1], next = roadPts[k + 1];
        const ryDeg = (Math.atan2(next[0] - prev[0], next[2] - prev[2]) * 180) / Math.PI + 90;
        bridgeIdx++;
        placedBridges.push([pt[0], pt[2]]);
        world.objects.push({
          id: `o_br_${bridgeIdx}`,
          type: bridgeIdx % 2 === 0 ? 'kopru_tas' : 'kopru_ahsap',
          label: bridgeIdx % 2 === 0 ? 'Taş Kemer Köprü' : 'Ahşap Köprü',
          p: [pt[0], Math.max(world.waterY + 0.1, world.heightAt(pt[0], pt[2])), pt[2]],
          ry: ryDeg, rx: 0, rz: 0, s: [1, 1, 1],
          locked: false, visible: true, groundSnap: false,
        });
      }
    }
  }

  // Biyoma özel kaktüs / sazlık + ağaçlar
  if (preset !== 'duz') {
    const SA = world.surfA;
    let floraIdx = 0;
    for (let i = 0; i < 400 && floraIdx < 48; i++) {
      const x = rng.range(-HALF + 40, HALF - 40);
      const z = rng.range(-HALF + 40, HALF - 40);
      const h = world.heightAt(x, z);
      if (h < waterY + 0.6) continue;
      const b = world.biomeAt(x, z);
      if (b === 'desert') {
        floraIdx++;
        world.objects.push({
          id: `o_fl_${floraIdx}`, type: 'kaktus', label: 'Çöl Kaktüsü',
          p: [x, h, z], ry: rng() * 360 - 180, rx: 0, rz: 0, s: [0.9 + rng() * 0.4, 0.9 + rng() * 0.4, 0.9 + rng() * 0.4],
          locked: false, visible: true, groundSnap: true,
        });
      } else if (b === 'swamp' && h < waterY + 8) {
        floraIdx++;
        world.objects.push({
          id: `o_fl_${floraIdx}`, type: 'sazlik', label: 'Bataklık Sazlığı',
          p: [x, h, z], ry: rng() * 360 - 180, rx: 0, rz: 0, s: [1 + rng() * 0.35, 1 + rng() * 0.35, 1 + rng() * 0.35],
          locked: false, visible: true, groundSnap: true,
        });
      }
    }

    const targetTrees = preset === 'vadi' ? 1300 : 1700;
    let tid = 0;
    for (let attempt = 0; attempt < targetTrees * 7 && world.trees.length < targetTrees; attempt++) {
      const x = rng.range(-HALF + 32, HALF - 32);
      const z = rng.range(-HALF + 32, HALF - 32);
      const h = world.heightAt(x, z);
      if (h < waterY + 2.2 || h > waterY + 72) continue;
      if (world.slopeAt(x, z) < 0.78) continue;
      // Yol üstüne ağaç dikme
      const si = Math.min(SIZE - 1, Math.max(0, Math.round(z + HALF))) * SIZE + Math.min(SIZE - 1, Math.max(0, Math.round(x + HALF)));
      if (SA[si * 4] > 90) continue;
      const b = world.biomeAt(x, z);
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
      world.trees.push({ id: tid++, x, y: h - 0.12, z, sp, s: rng.range(0.75, 1.32), rot: rng() * 6.283, alive: true });
      const sj = Math.round(x + HALF), szi = Math.round(z + HALF);
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
        const xx = sj + dx, zz = szi + dz;
        if (xx < 0 || zz < 0 || xx >= SIZE || zz >= SIZE) continue;
        const d = Math.hypot(dx, dz);
        if (d < 4) {
          const k = (zz * SIZE + xx) * 4 + 3;
          SA[k] = Math.max(SA[k], Math.round((1 - d / 4) * 160));
        }
      }
    }
  }

  return world;
}
