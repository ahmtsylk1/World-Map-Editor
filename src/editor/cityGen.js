// Watabou-style Procedural 3D City Generator + Watabou MFCG JSON Importer (Pure JS, MIT)
// Generates merged 5-material BufferGeometry meshes so even 250+ building capitals cost ~5 draw calls!
import * as THREE from 'three';
import { makeRng, clamp } from '../engine/rng.js';

// =========================================================================
// 2D GEOMETRY & EAR-CLIPPING TRIANGULATION (handles concave Watabou polygons)
// =========================================================================
function polyArea2(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a * 0.5;
}

function ensureCCW(pts) {
  const clean = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 0.05) clean.push([p[0], p[1]]);
  }
  if (clean.length > 2 && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) < 0.05) {
    clean.pop();
  }
  if (clean.length < 3) return [];
  return polyArea2(clean) < 0 ? clean.reverse() : clean;
}

function polyCentroid(pts) {
  let sx = 0, sz = 0;
  for (const p of pts) { sx += p[0]; sz += p[1]; }
  return [sx / pts.length, sz / pts.length];
}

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

function distToSegSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  if (l2 < 1e-8) return (px - ax) ** 2 + (pz - az) ** 2;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1);
  return (px - (ax + t * dx)) ** 2 + (pz - (az + t * dz)) ** 2;
}

function ptInTri(px, py, ax, ay, bx, by, cx, cy) {
  const v0x = cx - ax, v0y = cy - ay;
  const v1x = bx - ax, v1y = by - ay;
  const v2x = px - ax, v2y = py - ay;
  const dot00 = v0x * v0x + v0y * v0y;
  const dot01 = v0x * v1x + v0y * v1y;
  const dot02 = v0x * v2x + v0y * v2y;
  const dot11 = v1x * v1x + v1y * v1y;
  const dot12 = v1x * v2x + v1y * v2y;
  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-10) return false;
  const inv = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= -1e-5 && v >= -1e-5 && u + v <= 1 + 1e-5;
}

function triangulate2D(rawPts) {
  const pts = ensureCCW(rawPts);
  const n = pts.length;
  if (n < 3) return [];
  if (n === 3) return [[0, 1, 2]];
  const idx = Array.from({ length: n }, (_, i) => i);
  const tris = [];
  let guard = n * n + 8;

  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    const m = idx.length;
    for (let i = 0; i < m; i++) {
      const i0 = idx[(i + m - 1) % m];
      const i1 = idx[i];
      const i2 = idx[(i + 1) % m];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (cross <= 1e-5) continue;
      let contains = false;
      for (let j = 0; j < m; j++) {
        const k = idx[j];
        if (k === i0 || k === i1 || k === i2) continue;
        if (ptInTri(pts[k][0], pts[k][1], a[0], a[1], b[0], b[1], c[0], c[1])) {
          contains = true; break;
        }
      }
      if (!contains) {
        tris.push([i0, i1, i2]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}

function rotPt(x, z, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [x * c - z * s, x * s + z * c];
}

function makeRectPoly(cx, cz, w, d, ry = 0) {
  const hw = w * 0.5, hd = d * 0.5;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => {
    const [rx, rz] = rotPt(x, z, ry);
    return [cx + rx, cz + rz];
  });
}

// =========================================================================
// MERGED GEOMETRY BUILDER (fast low-draw-call cities)
// =========================================================================
class MeshBuilder {
  constructor() {
    this.pos = [];
    this.uv = [];
    this.ix = [];
  }

  addTri(ax, ay, az, bx, by, bz, cx, cy, cz, au = 0, av = 0, bu = 1, bv = 0, cu = 0.5, cv = 1) {
    const base = this.pos.length / 3;
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.uv.push(au, av, bu, bv, cu, cv);
    this.ix.push(base, base + 1, base + 2);
  }

  addQuad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, uScale = 1, vScale = 1) {
    const base = this.pos.length / 3;
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz);
    this.uv.push(0, 0, uScale, 0, uScale, vScale, 0, vScale);
    this.ix.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  addBox(cx, y0, cz, w, h, d, ry = 0, uvTile = 6) {
    const hw = w * 0.5, hd = d * 0.5, y1 = y0 + h;
    // CCW in (x, z) right-handed math: (-hw,-hd) -> (-hw,+hd) -> (+hw,+hd) -> (+hw,-hd)
    // Outward normal of edge a->b points RIGHT when viewed from +Y up!
    const cs = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => {
      const [rx, rz] = rotPt(x, z, ry);
      return [cx + rx, cz + rz];
    });
    const uW = Math.max(0.5, w / uvTile), uD = Math.max(0.5, d / uvTile), vH = Math.max(0.5, h / uvTile);
    for (let i = 0; i < 4; i++) {
      const a = cs[i], b = cs[(i + 1) % 4];
      // Outward facing wall quad: b -> a -> aTop -> bTop
      this.addQuad(b[0], y0, b[1], a[0], y0, a[1], a[0], y1, a[1], b[0], y1, b[1], i % 2 === 0 ? uW : uD, vH);
    }
    // Top face facing +Y: a -> d -> c -> b (for CCW-from-bottom order)
    this.addQuad(cs[0][0], y1, cs[0][1], cs[3][0], y1, cs[3][1], cs[2][0], y1, cs[2][1], cs[1][0], y1, cs[1][1], uW, uD);
  }

  addCyl(cx, y0, cz, rt, rb, h, seg = 8, uvTile = 5) {
    const y1 = y0 + h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const uS = Math.max(0.5, (Math.PI * 2 * Math.max(rt, rb)) / (seg * uvTile));
      const vS = Math.max(0.5, h / uvTile);
      // Outward-facing cylinder side in Y-up right-handed space
      this.addQuad(
        cx + c1 * rb, y0, cz + s1 * rb,
        cx + c0 * rb, y0, cz + s0 * rb,
        cx + c0 * rt, y1, cz + s0 * rt,
        cx + c1 * rt, y1, cz + s1 * rt,
        uS, vS,
      );
      if (rt > 0.05) {
        this.addTri(cx, y1, cz, cx + c1 * rt, y1, cz + s1 * rt, cx + c0 * rt, y1, cz + s0 * rt, 0.5, 0.5, 1, 0, 0, 1);
      }
    }
  }

  addConeRoof(cx, y0, cz, r, h, seg = 8) {
    const y1 = y0 + h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      // Outward/upward facing cone face
      this.addTri(
        cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r,
        cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r,
        cx, y1, cz,
        0, 0, 1, 0, 0.5, 1,
      );
    }
  }

  addPolyWall(rawPts, yBot, yTop, uvTile = 5.5) {
    const pts = ensureCCW(rawPts);
    if (pts.length < 3) return;
    const vS = Math.max(0.5, (yTop - yBot) / uvTile);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) continue;
      // Outward-facing wall for CCW polygon in Three.js Y-up (x,z)
      this.addQuad(b[0], yBot, b[1], a[0], yBot, a[1], a[0], yTop, a[1], b[0], yTop, b[1], Math.max(0.5, len / uvTile), vS);
    }
  }

  addPolyRoof(rawPts, yBase, ridgeH, style = 'medieval') {
    const pts = ensureCCW(rawPts);
    if (pts.length < 3) return;
    const [cx, cz] = polyCentroid(pts);
    const overhang = style === 'asian' ? 1.18 : 1.07;
    const eaveY = style === 'asian' ? yBase - 0.15 : yBase;
    const roofPts = pts.map(([x, z]) => [cx + (x - cx) * overhang, cz + (z - cz) * overhang]);

    if (roofPts.length === 4) {
      const e0 = Math.hypot(roofPts[1][0] - roofPts[0][0], roofPts[1][1] - roofPts[0][1]);
      const e1 = Math.hypot(roofPts[2][0] - roofPts[1][0], roofPts[2][1] - roofPts[1][1]);
      const i0 = e0 >= e1 ? 0 : 1;
      const a = roofPts[i0], b = roofPts[(i0 + 1) % 4], c = roofPts[(i0 + 2) % 4], d = roofPts[(i0 + 3) % 4];
      const mAD = [(a[0] + d[0]) * 0.5, (a[1] + d[1]) * 0.5];
      const mBC = [(b[0] + c[0]) * 0.5, (b[1] + c[1]) * 0.5];
      const rA = [mAD[0] + (mBC[0] - mAD[0]) * 0.2, mAD[1] + (mBC[1] - mAD[1]) * 0.2];
      const rB = [mBC[0] + (mAD[0] - mBC[0]) * 0.2, mBC[1] + (mAD[1] - mBC[1]) * 0.2];
      const ry = yBase + ridgeH;
      // Outward/upward facing hipped roof faces
      this.addQuad(b[0], eaveY, b[1], a[0], eaveY, a[1], rA[0], ry, rA[1], rB[0], ry, rB[1], 1.5, 1.0);
      this.addQuad(d[0], eaveY, d[1], c[0], eaveY, c[1], rB[0], ry, rB[1], rA[0], ry, rA[1], 1.5, 1.0);
      this.addTri(c[0], eaveY, c[1], b[0], eaveY, b[1], rB[0], ry, rB[1], 0, 0, 1, 0, 0.5, 1);
      this.addTri(a[0], eaveY, a[1], d[0], eaveY, d[1], rA[0], ry, rA[1], 0, 0, 1, 0, 0.5, 1);
      return;
    }

    let isConvex = true;
    for (let i = 0; i < roofPts.length; i++) {
      const a = roofPts[i], b = roofPts[(i + 1) % roofPts.length], c = roofPts[(i + 2) % roofPts.length];
      if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < -0.01) { isConvex = false; break; }
    }
    if (isConvex && roofPts.length <= 8) {
      const ry = yBase + ridgeH;
      for (let i = 0; i < roofPts.length; i++) {
        const a = roofPts[i], b = roofPts[(i + 1) % roofPts.length];
        // Outward/upward facing tent roof triangle
        this.addTri(b[0], eaveY, b[1], a[0], eaveY, a[1], cx, ry, cz, 0, 0, 1, 0, 0.5, 1);
      }
    } else {
      const tris = triangulate2D(roofPts);
      const ry = yBase + ridgeH * 0.25;
      for (const [i0, i1, i2] of tris) {
        const a = roofPts[i0], b = roofPts[i1], c = roofPts[i2];
        this.addTri(a[0], ry, a[1], c[0], ry, c[1], b[0], ry, b[1], a[0] * 0.2, a[1] * 0.2, c[0] * 0.2, c[1] * 0.2, b[0] * 0.2, b[1] * 0.2);
      }
      this.addPolyWall(roofPts, eaveY, ry, 4);
    }
  }

  toGeometry() {
    if (!this.ix.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.ix);
    g.computeVertexNormals();
    return g;
  }
}

// =========================================================================
// WATABOU-STYLE PROCEDURAL CITY LAYOUT GENERATOR (100% original MIT code)
// =========================================================================
export function generateCityLayout(opts = {}) {
  const seed = (opts.seed ?? 4201) | 0;
  const size = opts.size || 'town'; // 'village' | 'town' | 'capital'
  const style = opts.style || 'medieval';
  const walled = opts.walled !== false && size !== 'village';
  const citadel = opts.citadel !== false && size !== 'village';
  const farms = opts.farms !== false;
  const scale = clamp(Number(opts.scale) || 1.0, 0.55, 2.0);
  const rotRad = ((Number(opts.rotDeg) || 0) * Math.PI) / 180;
  const rng = makeRng(seed);

  const presetCfg = {
    village: { baseR: 48, sides: 10, gates: 3, targetBld: 48, ringFrac: 0.55, fields: 4 },
    town:    { baseR: 78, sides: 12, gates: 4, targetBld: 130, ringFrac: 0.56, fields: 7 },
    capital: { baseR: 112, sides: 14, gates: 5, targetBld: 245, ringFrac: 0.52, fields: 10 },
  }[size] || { baseR: 78, sides: 12, gates: 4, targetBld: 130, ringFrac: 0.56, fields: 7 };

  const baseR = presetCfg.baseR * scale;

  // 1. Organic wall hull polygon
  const hullPts = [];
  for (let i = 0; i < presetCfg.sides; i++) {
    const a = (i / presetCfg.sides) * Math.PI * 2 + rotRad;
    const wob = 0.86 + rng() * 0.24;
    hullPts.push([Math.cos(a) * baseR * wob, Math.sin(a) * baseR * wob]);
  }

  // 2. Central irregular plaza
  const plazaR = (size === 'village' ? 10 : size === 'capital' ? 18 : 14) * scale;
  const plazaPts = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rotRad + rng() * 0.2;
    const rr = plazaR * (0.85 + rng() * 0.3);
    plazaPts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }

  // 3. Gates + Radial Arterial Roads + Ring Street
  const gates = [];
  const roads = [];
  const gateIndices = [];
  for (let g = 0; g < presetCfg.gates; g++) {
    const idx = Math.floor((g * presetCfg.sides) / presetCfg.gates) % presetCfg.sides;
    gateIndices.push(idx);
    const gp = hullPts[idx];
    const ang = Math.atan2(gp[1], gp[0]);
    const roadPts = [
      [0, 0],
      [gp[0] * 0.35 + rng.range(-5, 5), gp[1] * 0.35 + rng.range(-5, 5)],
      [gp[0] * 0.68 + rng.range(-4, 4), gp[1] * 0.68 + rng.range(-4, 4)],
      [gp[0], gp[1]],
      [gp[0] + Math.cos(ang) * baseR * 0.42, gp[1] + Math.sin(ang) * baseR * 0.42],
    ];
    roads.push({ width: (size === 'capital' ? 7.2 : 5.6) * scale, kind: 'main', pts: roadPts });
    if (walled) gates.push({ x: gp[0], z: gp[1], ang, w: 8.5 * scale });
  }

  // Ring road(s)
  const ringFracs = size === 'capital' ? [0.42, 0.72] : [presetCfg.ringFrac];
  for (const rf of ringFracs) {
    const rPts = [];
    for (let i = 0; i <= hullPts.length; i++) {
      const p = hullPts[i % hullPts.length];
      rPts.push([p[0] * rf, p[1] * rf]);
    }
    roads.push({ width: 4.5 * scale, kind: 'street', pts: rPts });
  }

  // 4. Walls & Towers
  const walls = [];
  const towers = [];
  if (walled) {
    for (let i = 0; i < hullPts.length; i++) {
      const a = hullPts[i], b = hullPts[(i + 1) % hullPts.length];
      walls.push([a, b]);
      towers.push({ x: a[0], z: a[1], r: 3.1 * scale, h: (size === 'capital' ? 13 : 10.5) * scale });
    }
  }

  // 5. Inner Citadel / Keep
  let citadelKeep = null;
  const citadelPoly = [];
  if (citadel) {
    const cAng = rotRad + rng.range(-0.3, 0.3) + (gateIndices.length ? Math.PI / presetCfg.sides : 0);
    const cDist = baseR * 0.62;
    const cx = Math.cos(cAng) * cDist;
    const cz = Math.sin(cAng) * cDist;
    const cw = (size === 'capital' ? 28 : 22) * scale;
    const cd = (size === 'capital' ? 24 : 18) * scale;
    citadelPoly.push(...makeRectPoly(cx, cz, cw, cd, cAng));
    citadelKeep = {
      x: cx, z: cz, w: cw * 0.52, d: cd * 0.52,
      h: (size === 'capital' ? 21 : 16.5) * scale,
      ang: cAng,
      outer: citadelPoly,
    };
  }

  // Collision check helper
  const buildings = [];
  const bldCenters = [];
  const roadBlocked = (x, z, clearance) => {
    const c2 = clearance * clearance;
    for (const r of roads) {
      const wAdd = r.width * 0.5 + clearance;
      const wa2 = wAdd * wAdd;
      for (let i = 0; i < r.pts.length - 1; i++) {
        if (distToSegSq(x, z, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]) < wa2) return true;
      }
    }
    if (walled) {
      for (const [a, b] of walls) {
        if (distToSegSq(x, z, a[0], a[1], b[0], b[1]) < c2 * 1.4) return true;
      }
    }
    return false;
  };

  const tryPlaceHouse = (bx, bz, ang, minD = 7.2 * scale) => {
    if (!pointInPoly(bx, bz, hullPts)) return false;
    if (Math.hypot(bx, bz) < plazaR + 4.5 * scale) return false;
    if (citadelKeep && Math.hypot(bx - citadelKeep.x, bz - citadelKeep.z) < Math.max(citadelKeep.w, citadelKeep.d) * 1.15) return false;
    if (roadBlocked(bx, bz, 3.2 * scale)) return false;
    const md2 = minD * minD;
    for (const c of bldCenters) {
      const dx = c[0] - bx, dz = c[1] - bz;
      if (dx * dx + dz * dz < md2) return false;
    }
    const distK = 1 - clamp(Math.hypot(bx, bz) / baseR, 0, 1);
    const w = rng.range(5.2, 8.8) * scale;
    const d = rng.range(4.2, 7.2) * scale;
    const h = rng.range(4.2, 7.2 + distK * (size === 'capital' ? 5.8 : 3.4)) * scale;
    const poly = makeRectPoly(bx, bz, w, d, ang);
    buildings.push({ pts: poly, h, roofH: rng.range(2.2, 3.8) * scale, kind: 'house' });
    bldCenters.push([bx, bz]);
    return true;
  };

  // 6. Populate houses neatly aligned along radial & ring streets (Watabou look!)
  for (const r of roads) {
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 8) continue;
      const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const nx = -Math.sin(ang), nz = Math.cos(ang);
      const steps = Math.max(1, Math.floor(segLen / (8.4 * scale)));
      for (let s = 0; s <= steps; s++) {
        if (buildings.length >= presetCfg.targetBld) break;
        const t = (s + 0.5) / (steps + 1);
        const sx = a[0] + (b[0] - a[0]) * t;
        const sz = a[1] + (b[1] - a[1]) * t;
        const offset = r.width * 0.5 + 5.6 * scale;
        tryPlaceHouse(sx + nx * offset, sz + nz * offset, ang);
        tryPlaceHouse(sx - nx * offset, sz - nz * offset, ang);
      }
    }
  }

  // Fill remaining interior parcels organically
  for (let attempt = 0; attempt < presetCfg.targetBld * 9 && buildings.length < presetCfg.targetBld; attempt++) {
    const a = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * baseR * 0.9;
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr;
    tryPlaceHouse(bx, bz, a + (rng() < 0.5 ? 0 : Math.PI * 0.5) + rng.range(-0.18, 0.18), 6.8 * scale);
  }

  // 7. Outer farm fields outside the walls
  const fields = [];
  if (farms) {
    for (let f = 0; f < presetCfg.fields; f++) {
      const a = (f / presetCfg.fields) * Math.PI * 2 + rotRad + rng.range(-0.2, 0.2);
      const fd = baseR * rng.range(1.18, 1.48);
      const fx = Math.cos(a) * fd, fz = Math.sin(a) * fd;
      const fw = rng.range(18, 32) * scale;
      const fh = rng.range(14, 24) * scale;
      fields.push({ pts: makeRectPoly(fx, fz, fw, fh, a + rng.range(-0.3, 0.3)), crop: f % 3 === 0 ? 'crop' : 'wheat' });
      if (f % 2 === 0) {
        const hp = makeRectPoly(fx + Math.cos(a) * (fw * 0.55), fz + Math.sin(a) * (fw * 0.55), 5.6 * scale, 4.4 * scale, a);
        buildings.push({ pts: hp, h: 3.6 * scale, roofH: 2.2 * scale, kind: 'farm' });
      }
    }
  }

  return {
    source: 'procedural',
    seed,
    size,
    style,
    radius: baseR * (farms ? 1.5 : 1.12),
    wallRadius: baseR,
    wallHull: walled ? hullPts : [],
    buildings,
    walls,
    towers,
    gates,
    roads,
    plazas: [plazaPts],
    fields,
    citadelKeep,
  };
}

// =========================================================================
// REAL WATABOU MEDIEVAL FANTASY CITY GENERATOR (.json) IMPORTER
// =========================================================================
export function parseWatabouJSON(json, targetDiameter = 150, style = 'medieval') {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  const features = Array.isArray(data?.features) ? data.features : [];
  if (!features.length) throw new Error('No GeoJSON features found');

  const rawBuildings = [];
  const rawRoads = [];
  const rawWalls = [];
  const rawTowers = [];
  const rawPlazas = [];
  const rawFields = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;

  const track = (p) => {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  };

  const extractGeoms = (geom, id) => {
    if (!geom) return;
    if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      geom.geometries.forEach((g) => extractGeoms(g, id));
      return;
    }
    const pushPoly = (ring) => {
      if (!Array.isArray(ring) || ring.length < 3) return;
      const pts = ring.map((c) => { const p = [Number(c[0]) || 0, Number(c[1]) || 0]; track(p); return p; });
      if (id === 'buildings' || id === 'prisms') rawBuildings.push({ pts });
      else if (id === 'squares' || id === 'plazas') rawPlazas.push(pts);
      else if (id === 'fields') rawFields.push({ pts, crop: rawFields.length % 3 === 0 ? 'crop' : 'wheat' });
      else if (id === 'walls' || id === 'citadel') {
        for (let i = 0; i < pts.length; i++) rawWalls.push([pts[i], pts[(i + 1) % pts.length]]);
        pts.forEach((p) => rawTowers.push({ x: p[0], z: p[1] }));
      }
    };
    const pushLine = (coords, width) => {
      if (!Array.isArray(coords) || coords.length < 2) return;
      const pts = coords.map((c) => { const p = [Number(c[0]) || 0, Number(c[1]) || 0]; track(p); return p; });
      if (id === 'walls') {
        for (let i = 0; i < pts.length - 1; i++) rawWalls.push([pts[i], pts[i + 1]]);
        pts.forEach((p) => rawTowers.push({ x: p[0], z: p[1] }));
      } else if (id === 'roads' || id === 'planks') {
        rawRoads.push({ pts, width: width || 5.2, kind: 'main' });
      }
    };

    if (geom.type === 'Polygon') pushPoly(geom.coordinates?.[0]);
    else if (geom.type === 'MultiPolygon') (geom.coordinates || []).forEach((poly) => pushPoly(poly?.[0]));
    else if (geom.type === 'LineString') pushLine(geom.coordinates, geom.width);
    else if (geom.type === 'MultiLineString') (geom.coordinates || []).forEach((ln) => pushLine(ln, geom.width));
  };

  for (const f of features) {
    const id = String(f.id || f.properties?.id || '').toLowerCase();
    extractGeoms(f.geometry, id);
  }

  if (!rawBuildings.length && !rawRoads.length && !rawWalls.length) {
    throw new Error('No buildings, roads, or walls found in Watabou JSON');
  }

  const cx0 = (minX + maxX) * 0.5;
  const cz0 = (minZ + maxZ) * 0.5;
  const span = Math.max(maxX - minX, maxZ - minZ, 1);
  const k = targetDiameter / span;
  const xform = (p) => [(p[0] - cx0) * k, (p[1] - cz0) * k];

  const buildings = rawBuildings.map((b, i) => {
    const pts = b.pts.map(xform);
    const area = Math.abs(polyArea2(pts));
    const h = clamp(4.2 + Math.sqrt(Math.max(1, area)) * 0.45 + (i % 3) * 0.9, 4.0, 14.0);
    return { pts, h, roofH: clamp(h * 0.42, 1.8, 4.5), kind: 'house' };
  });

  const roads = rawRoads.map((r) => ({ ...r, width: clamp((r.width || 4.8) * Math.max(0.65, Math.min(1.4, k * 2.5)), 3.5, 8.5), pts: r.pts.map(xform) }));
  const walls = rawWalls.map(([a, b]) => [xform(a), xform(b)]);
  const towers = [];
  for (const tw of rawTowers) {
    const p = xform([tw.x, tw.z]);
    if (!towers.some((o) => Math.hypot(o.x - p[0], o.z - p[1]) < 8)) {
      towers.push({ x: p[0], z: p[1], r: 3.0, h: 11.5 });
    }
  }
  const plazas = rawPlazas.map((pl) => pl.map(xform));
  const fields = rawFields.map((fl) => ({ pts: fl.pts.map(xform), crop: fl.crop }));

  return {
    source: 'watabou',
    seed: 0,
    size: buildings.length > 180 ? 'capital' : buildings.length > 80 ? 'town' : 'village',
    style,
    radius: targetDiameter * 0.56,
    wallRadius: targetDiameter * 0.48,
    wallHull: [],
    buildings,
    walls,
    towers,
    gates: [],
    roads,
    plazas,
    fields,
    citadelKeep: null,
  };
}

// =========================================================================
// 3D MERGED MESH BUILDER (uses existing patched propMats!)
// =========================================================================
export function buildCity3D(city, world, propMats) {
  const bWall = new MeshBuilder();
  const bRoof = new MeshBuilder();
  const bStone = new MeshBuilder();
  const bWood = new MeshBuilder();
  const bWin = new MeshBuilder();
  const ox = city.cx || 0;
  const oz = city.cz || 0;
  const style = city.style || 'medieval';

  const toW = (p) => [ox + p[0], oz + p[1]];
  const hAt = (wx, wz) => world.heightAt(wx, wz);

  // 1. Buildings + foundations + glowing window accents
  for (let i = 0; i < (city.buildings || []).length; i++) {
    const b = city.buildings[i];
    const wPts = b.pts.map(toW);
    const [cx, cz] = polyCentroid(wPts);
    let minY = hAt(cx, cz);
    for (const p of wPts) minY = Math.min(minY, hAt(p[0], p[1]));
    const baseY = minY - 0.15;
    const foundY = minY - 2.6;

    // Stone foundation skirt (eliminates floating on slopes)
    bStone.addPolyWall(wPts, foundY, baseY + 0.55, 4.5);
    // Main walls
    bWall.addPolyWall(wPts, baseY + 0.5, baseY + b.h, 5.2);
    // Roof
    bRoof.addPolyRoof(wPts, baseY + b.h, b.roofH || 2.8, style);

    // Subtle timber cornice & warm window patch on select sides
    if (wPts.length >= 4 && b.h >= 3.8) {
      const a = wPts[0], c = wPts[1];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (len > 3.2) {
        const dx = (c[0] - a[0]) / len, dz = (c[1] - a[1]) / len;
        const nx = dz, nz = -dx; // slight outward push
        const mx = (a[0] + c[0]) * 0.5 + nx * 0.08;
        const mz = (a[1] + c[1]) * 0.5 + nz * 0.08;
        const wy0 = baseY + b.h * 0.45;
        const hw = Math.min(0.45, len * 0.14);
        bWin.addQuad(
          mx - dx * hw, wy0, mz - dz * hw,
          mx + dx * hw, wy0, mz + dz * hw,
          mx + dx * hw, wy0 + 0.72, mz + dz * hw,
          mx - dx * hw, wy0 + 0.72, mz - dz * hw,
        );
      }
    }
  }

  // 2. City Walls
  for (const [pa, pb] of city.walls || []) {
    const a = toW(pa), b = toW(pb);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.5) continue;
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    const minY = Math.min(hAt(a[0], a[1]), hAt(b[0], b[1]), hAt(mx, mz));
    const wallH = 7.8;
    bStone.addBox(mx, minY - 2.6, mz, len + 0.6, wallH + 2.6, 2.8, ang, 6);
    // Battlement walkway trim
    bWood.addBox(mx, minY + wallH - 0.15, mz, len + 0.6, 0.35, 3.2, ang, 5);
  }

  // 3. Towers
  for (const tw of city.towers || []) {
    const wx = ox + tw.x, wz = oz + tw.z;
    const gy = hAt(wx, wz);
    const r = tw.r || 3.0, h = tw.h || 11;
    bStone.addCyl(wx, gy - 2.6, wz, r * 0.94, r * 1.06, h + 2.6, 8, 5);
    bRoof.addConeRoof(wx, gy + h, wz, r * 1.18, r * 1.35, 8);
  }

  // 4. Gatehouses
  for (const gt of city.gates || []) {
    const wx = ox + gt.x, wz = oz + gt.z;
    const gy = hAt(wx, wz);
    const ang = gt.ang + Math.PI * 0.5;
    const nx = Math.cos(gt.ang + Math.PI * 0.5), nz = Math.sin(gt.ang + Math.PI * 0.5);
    bStone.addBox(wx + nx * 4.2, gy - 2.6, wz + nz * 4.2, 4.4, 13.5, 5.2, ang, 5);
    bStone.addBox(wx - nx * 4.2, gy - 2.6, wz - nz * 4.2, 4.4, 13.5, 5.2, ang, 5);
    bStone.addBox(wx, gy + 5.8, wz, 11.4, 3.6, 5.0, ang, 5);
    bRoof.addBox(wx, gy + 9.4, wz, 12.2, 1.8, 5.6, ang, 5);
    bWood.addBox(wx, gy + 0.2, wz, 5.2, 5.2, 0.8, ang, 4);
  }

  // 5. Inner Citadel Keep
  if (city.citadelKeep) {
    const ck = city.citadelKeep;
    const wx = ox + ck.x, wz = oz + ck.z;
    const gy = hAt(wx, wz);
    const ang = ck.ang;
    bStone.addBox(wx, gy - 3.0, wz, ck.w, ck.h + 3.0, ck.d, ang, 6);
    const topPts = makeRectPoly(wx, wz, ck.w * 1.08, ck.d * 1.08, ck.ang);
    bRoof.addPolyRoof(topPts, gy + ck.h, style === 'asian' ? 7.5 : 5.8, style);
    // 4 Corner turrets + citadel perimeter walls
    for (let i = 0; i < ck.outer.length; i++) {
      const pa = toW(ck.outer[i]), pb = toW(ck.outer[(i + 1) % ck.outer.length]);
      const tLen = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      const tAng = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]);
      const tMx = (pa[0] + pb[0]) * 0.5, tMz = (pa[1] + pb[1]) * 0.5;
      const tMinY = Math.min(hAt(pa[0], pa[1]), hAt(pb[0], pb[1]), hAt(tMx, tMz));
      bStone.addBox(tMx, tMinY - 2.6, tMz, tLen + 0.4, 9.2 + 2.6, 2.2, tAng, 5);
      const ty = hAt(pa[0], pa[1]);
      bStone.addCyl(pa[0], ty - 2.6, pa[1], 2.5, 2.8, 12.5, 8, 5);
      bRoof.addConeRoof(pa[0], ty + 9.9, pa[1], 3.2, 4.2, 8);
    }
  }

  const group = new THREE.Group();
  group.name = `City_${city.id || 'gen'}`;
  const addPart = (name, builder, mat) => {
    const geo = builder.toGeometry();
    if (!geo) return;
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = m.receiveShadow = name !== 'Windows';
    group.add(m);
  };

  addPart('Walls', bWall, style === 'asian' ? propMats.plaster : propMats.plaster);
  addPart('Roofs', bRoof, style === 'asian' ? propMats.tileSlate : propMats.tileRed);
  addPart('Stone', bStone, propMats.brick);
  addPart('Wood', bWood, propMats.woodDark);
  addPart('Windows', bWin, propMats.lanternGlow);
  return group;
}
