// Gerçekçi Hidrolik/Termal Erozyon ve Damga (Stamp) Fırça Motoru
import { N, HALF } from '../engine/shared.js';
import { makeRng, makeNoise, clamp, smooth } from '../engine/rng.js';

export const STAMP_DEFS = [
  { id: 'volcano', label: '🌋 Volkan', desc: 'Konik dağ ve krater çukuru' },
  { id: 'mesa',    label: '🏜 Kanyon Platosu', desc: 'Düz tepeli kademeli mesa' },
  { id: 'crater',  label: '☄ Krater', desc: 'Çukur ve yükseltilmiş halka kenar' },
  { id: 'ridge',   label: '⛰ Sıradağ', desc: 'Keskin uzayan sıradağ hattı' },
  { id: 'island',  label: '🏝 Ada', desc: 'Doğal koylu yüksek ada' },
  { id: 'canyon',  label: '⩚ Kanyon Yarığı', desc: 'Kıvrımlı derin kanyon yarığı' },
];

const _stampNoise = makeNoise(9137);

export function sampleStamp(id, u, v) {
  const r = Math.hypot(u, v);
  if (r >= 1.0) return 0;
  const fall = 1 - smooth(0.55, 1.0, r);
  const nz = _stampNoise.fbm(u * 2.8 + 3.1, v * 2.8 - 1.7, 3);
  const rg = _stampNoise.ridged(u * 3.1 - 2.2, v * 3.1 + 4.4, 3);

  switch (id) {
    case 'volcano': {
      const cone = Math.pow(Math.max(0, 1 - r), 1.35);
      const crater = smooth(0.28, 0.04, r) * 0.52;
      const ribs = 0.8 + 0.32 * rg;
      return Math.max(-0.4, (cone * 1.15 * ribs - crater) * fall);
    }
    case 'mesa': {
      const d = r + nz * 0.14;
      const tier1 = 1 - smooth(0.62, 0.78, d);
      const tier2 = 1 - smooth(0.32, 0.45, d);
      return (tier1 * 0.55 + tier2 * 0.45 + nz * 0.06) * fall;
    }
    case 'crater': {
      const bowl = smooth(0.45, 0.08, r) * -0.78;
      const rim = Math.exp(-Math.pow((r - 0.52) / 0.14, 2)) * (0.48 + 0.16 * nz);
      return (bowl + rim) * (1 - smooth(0.75, 1.0, r));
    }
    case 'ridge': {
      const across = Math.abs(v + nz * 0.16);
      const along = 1 - smooth(0.55, 0.98, Math.abs(u));
      const spine = Math.pow(Math.max(0, 1 - across * 1.45), 1.5);
      return spine * along * (0.55 + 0.68 * rg) * fall;
    }
    case 'island': {
      const d = r + nz * 0.18;
      const base = 1 - smooth(0.32, 0.88, d);
      const peaks = Math.pow(base, 1.6) * (0.45 + 0.7 * rg);
      return (base * 0.65 + peaks * 0.5) * fall;
    }
    case 'canyon': {
      const bend = Math.sin(u * 2.7) * 0.18 + nz * 0.08;
      const across = Math.abs(v - bend);
      const along = 1 - smooth(0.65, 1.0, Math.abs(u));
      const cut = 1 - smooth(0.10, 0.34, across);
      const ledge = 1 - smooth(0.24, 0.52, across);
      return -(cut * 0.68 + ledge * 0.32) * along;
    }
    default:
      return 0;
  }
}

function recordHeight(st, H, W, k, oldH, oldW, newH, wy) {
  const newW = newH < wy ? wy : -999;
  if (Math.abs(newH - oldH) < 0.0005) return false;
  if (st) {
    const prev = st.h.get(k);
    if (!prev) st.h.set(k, [oldH, oldW, newH, newW]);
    else { prev[2] = newH; prev[3] = newW; }
  }
  H[k] = newH;
  W[k] = newW;
  return true;
}

export function erodeHydraulic(world, opts = {}, stroke = null) {
  const H = world.heights;
  const W = world.water;
  const wy = world.waterY;
  const globalMode = !(opts.radius > 0);
  const cx = opts.cx ?? 0;
  const cz = opts.cz ?? 0;
  const rad = globalMode ? HALF - 2 : opts.radius;
  const droplets = opts.droplets ?? (globalMode ? 32000 : 180);
  const inertia = opts.inertia ?? 0.08;
  const capacityMul = opts.capacity ?? 4.2;
  const erodeSpeed = opts.erodeSpeed ?? 0.32;
  const depositSpeed = opts.depositSpeed ?? 0.28;
  const evaporate = opts.evaporate ?? 0.015;
  const minSlope = 0.012;
  const gravity = 4.0;
  const maxLife = globalMode ? 38 : 24;
  const rng = makeRng((opts.seed ?? 7331) >>> 0);

  const i0 = Math.max(2, Math.floor(cx - rad + HALF));
  const i1 = Math.min(N - 3, Math.ceil(cx + rad + HALF));
  const j0 = Math.max(2, Math.floor(cz - rad + HALF));
  const j1 = Math.min(N - 3, Math.ceil(cz + rad + HALF));
  const spanX = Math.max(1, i1 - i0);
  const spanZ = Math.max(1, j1 - j0);

  let bx0 = N, bz0 = N, bx1 = 0, bz1 = 0;
  let any = false;
  const mark = (ix, iz) => {
    if (ix < bx0) bx0 = ix;
    if (ix > bx1) bx1 = ix;
    if (iz < bz0) bz0 = iz;
    if (iz > bz1) bz1 = iz;
    any = true;
  };

  for (let d = 0; d < droplets; d++) {
    let px, pz;
    if (globalMode) {
      px = i0 + rng() * spanX;
      pz = j0 + rng() * spanZ;
    } else {
      const ang = rng() * Math.PI * 2;
      const rr = Math.sqrt(rng()) * rad * 0.92;
      px = clamp(cx + Math.cos(ang) * rr + HALF, i0, i1);
      pz = clamp(cz + Math.sin(ang) * rr + HALF, j0, j1);
    }

    let dx = 0, dz = 0, speed = 1.0, water = 1.0, sediment = 0.0;
    for (let step = 0; step < maxLife; step++) {
      const nx = px | 0, nz = pz | 0;
      if (nx < 2 || nz < 2 || nx >= N - 3 || nz >= N - 3) break;
      const fx = px - nx, fz = pz - nz;
      const k = nz * N + nx;
      const hNW = H[k], hNE = H[k + 1], hSW = H[k + N], hSE = H[k + N + 1];
      const gx = (hNE - hNW) * (1 - fz) + (hSE - hSW) * fz;
      const gz = (hSW - hNW) * (1 - fx) + (hSE - hNE) * fx;
      const hOld = (hNW * (1 - fx) + hNE * fx) * (1 - fz) + (hSW * (1 - fx) + hSE * fx) * fz;

      if (hOld < wy - 0.5) break;
      if (!globalMode && Math.hypot(px - HALF - cx, pz - HALF - cz) > rad) break;

      dx = dx * inertia - gx * (1 - inertia);
      dz = dz * inertia - gz * (1 - inertia);
      const len = Math.hypot(dx, dz);
      if (len < 1e-5) {
        const a = rng() * Math.PI * 2;
        dx = Math.cos(a); dz = Math.sin(a);
      } else {
        dx /= len; dz /= len;
      }

      const npx = px + dx, npz = pz + dz;
      const nnx = npx | 0, nnz = npz | 0;
      if (nnx < 2 || nnz < 2 || nnx >= N - 3 || nnz >= N - 3) break;
      const nfx = npx - nnx, nfz = npz - nnz;
      const nk = nnz * N + nnx;
      const hNew = (H[nk] * (1 - nfx) + H[nk + 1] * nfx) * (1 - nfz) + (H[nk + N] * (1 - nfx) + H[nk + N + 1] * nfx) * nfz;

      const dh = hNew - hOld;
      const cap = Math.max(-dh, minSlope) * speed * water * capacityMul;

      if (sediment > cap || dh > 0) {
        const dep = dh > 0 ? Math.min(dh, sediment) : (sediment - cap) * depositSpeed;
        sediment -= dep;
        const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
        const ids = [[k, w00, nx, nz], [k + 1, w10, nx + 1, nz], [k + N, w01, nx, nz + 1], [k + N + 1, w11, nx + 1, nz + 1]];
        for (const [idx, wt, ix, iz] of ids) {
          const nv = Math.min(350, H[idx] + dep * wt);
          if (recordHeight(stroke, H, W, idx, H[idx], W[idx], nv, wy)) mark(ix, iz);
        }
      } else {
        const ero = Math.min((cap - sediment) * erodeSpeed, -dh, 2.2);
        sediment += ero;
        const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
        const ids = [[k, w00, nx, nz], [k + 1, w10, nx + 1, nz], [k + N, w01, nx, nz + 1], [k + N + 1, w11, nx + 1, nz + 1]];
        for (const [idx, wt, ix, iz] of ids) {
          const nv = Math.max(-18, H[idx] - ero * wt);
          if (recordHeight(stroke, H, W, idx, H[idx], W[idx], nv, wy)) mark(ix, iz);
        }
      }

      speed = Math.sqrt(Math.max(0.02, speed * speed - dh * gravity));
      water *= (1 - evaporate);
      px = npx; pz = npz;
      if (water < 0.05) break;
    }
  }

  return any ? { x0: Math.max(0, bx0 - 1), z0: Math.max(0, bz0 - 1), x1: Math.min(N - 1, bx1 + 1), z1: Math.min(N - 1, bz1 + 1) } : null;
}

export function erodeThermal(world, opts = {}, stroke = null) {
  const H = world.heights;
  const W = world.water;
  const wy = world.waterY;
  const globalMode = !(opts.radius > 0);
  const cx = opts.cx ?? 0;
  const cz = opts.cz ?? 0;
  const rad = globalMode ? HALF - 2 : opts.radius;
  const iterations = opts.iterations ?? (globalMode ? 3 : 2);
  const talus = opts.talus ?? 0.52;
  const rate = opts.rate ?? 0.42;

  const i0 = Math.max(1, Math.floor(cx - rad + HALF));
  const i1 = Math.min(N - 2, Math.ceil(cx + rad + HALF));
  const j0 = Math.max(1, Math.floor(cz - rad + HALF));
  const j1 = Math.min(N - 2, Math.ceil(cz + rad + HALF));
  const bw = i1 - i0 + 1;
  const bh = j1 - j0 + 1;
  const delta = new Float32Array(bw * bh);

  let bx0 = N, bz0 = N, bx1 = 0, bz1 = 0;
  let any = false;
  const nOff = [-1, 1, -N, N, -N - 1, -N + 1, N - 1, N + 1];
  const nDist = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];
  const nDi = [-1, 1, 0, 0, -1, 1, -1, 1];
  const nDj = [0, 0, -1, 1, -1, -1, 1, 1];

  for (let it = 0; it < iterations; it++) {
    delta.fill(0);
    for (let j = j0; j <= j1; j++) {
      const dz = j - HALF - cz;
      for (let i = i0; i <= i1; i++) {
        const dx = i - HALF - cx;
        if (!globalMode && Math.hypot(dx, dz) > rad) continue;
        const k = j * N + i;
        const hc = H[k];
        if (hc < wy - 2) continue;
        let maxDiff = 0, totalExcess = 0;
        const diffs = new Float32Array(8);
        for (let m = 0; m < 8; m++) {
          const diff = (hc - H[k + nOff[m]]) / nDist[m];
          if (diff > talus) {
            const ex = diff - talus;
            diffs[m] = ex;
            totalExcess += ex;
            if (ex > maxDiff) maxDiff = ex;
          }
        }
        if (totalExcess <= 0.001) continue;
        const move = maxDiff * rate * 0.5;
        delta[(j - j0) * bw + (i - i0)] -= move;
        for (let m = 0; m < 8; m++) {
          if (diffs[m] <= 0) continue;
          const ni = i + nDi[m], nj = j + nDj[m];
          if (ni < i0 || ni > i1 || nj < j0 || nj > j1) continue;
          delta[(nj - j0) * bw + (ni - i0)] += move * (diffs[m] / totalExcess);
        }
      }
    }

    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const dv = delta[(j - j0) * bw + (i - i0)];
        if (Math.abs(dv) < 0.0008) continue;
        const k = j * N + i;
        const nv = clamp(H[k] + dv, -18, 355);
        if (recordHeight(stroke, H, W, k, H[k], W[k], nv, wy)) {
          if (i < bx0) bx0 = i;
          if (i > bx1) bx1 = i;
          if (j < bz0) bz0 = j;
          if (j > bz1) bz1 = j;
          any = true;
        }
      }
    }
  }

  return any ? { x0: Math.max(0, bx0 - 1), z0: Math.max(0, bz0 - 1), x1: Math.min(N - 1, bx1 + 1), z1: Math.min(N - 1, bz1 + 1) } : null;
}
