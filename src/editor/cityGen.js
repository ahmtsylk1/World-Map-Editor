// Watabou-style Procedural 3D City Generator + Watabou MFCG JSON Importer (Pure JS, MIT)
// Generates merged multi-material BufferGeometry meshes (up to 12 buckets, ~10-12 draw calls for 250+ buildings)
// with outward-facing framed multi-story glowing windows, street-facing wooden doors, 6 archetypes,
// varied wall/roof materials, chimneys, central plaza well/market stalls, and landmark clock tower/pagoda.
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

function scalePoly(pts, factor) {
  const [cx, cz] = polyCentroid(pts);
  return pts.map(([x, z]) => [cx + (x - cx) * factor, cz + (z - cz) * factor]);
}

function hashInt(n) {
  let h = (n | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// =========================================================================
// MERGED GEOMETRY BUILDER (fast low-draw-call cities, outward Y-up winding)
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
    const cs = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => {
      const [rx, rz] = rotPt(x, z, ry);
      return [cx + rx, cz + rz];
    });
    const uW = Math.max(0.5, w / uvTile), uD = Math.max(0.5, d / uvTile), vH = Math.max(0.5, h / uvTile);
    for (let i = 0; i < 4; i++) {
      const a = cs[i], b = cs[(i + 1) % 4];
      this.addQuad(b[0], y0, b[1], a[0], y0, a[1], a[0], y1, a[1], b[0], y1, b[1], i % 2 === 0 ? uW : uD, vH);
    }
    this.addQuad(cs[0][0], y1, cs[0][1], cs[3][0], y1, cs[3][1], cs[2][0], y1, cs[2][1], cs[1][0], y1, cs[1][1], uW, uD);
    // Bottom face optional/skipped for buildings, add for floating beams/awnings via addBoxClosed
  }

  addBoxClosed(cx, y0, cz, w, h, d, ry = 0, uvTile = 6) {
    this.addBox(cx, y0, cz, w, h, d, ry, uvTile);
    const hw = w * 0.5, hd = d * 0.5;
    const cs = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => {
      const [rx, rz] = rotPt(x, z, ry);
      return [cx + rx, cz + rz];
    });
    // Bottom face facing -Y
    this.addQuad(cs[0][0], y0, cs[0][1], cs[1][0], y0, cs[1][1], cs[2][0], y0, cs[2][1], cs[3][0], y0, cs[3][1], 1, 1);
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

  addPolyRoof(rawPts, yBase, ridgeH, style = 'medieval', roofKind = 'hip') {
    const pts = ensureCCW(rawPts);
    if (pts.length < 3) return;
    const [cx, cz] = polyCentroid(pts);
    const overhang = style === 'asian' ? 1.2 : 1.09;
    const eaveY = style === 'asian' ? yBase - 0.18 : yBase - 0.08;
    const roofPts = pts.map(([x, z]) => [cx + (x - cx) * overhang, cz + (z - cz) * overhang]);

    if (roofPts.length === 4) {
      const e0 = Math.hypot(roofPts[1][0] - roofPts[0][0], roofPts[1][1] - roofPts[0][1]);
      const e1 = Math.hypot(roofPts[2][0] - roofPts[1][0], roofPts[2][1] - roofPts[1][1]);
      const i0 = e0 >= e1 ? 0 : 1;
      const a = roofPts[i0], b = roofPts[(i0 + 1) % 4], c = roofPts[(i0 + 2) % 4], d = roofPts[(i0 + 3) % 4];
      const mAD = [(a[0] + d[0]) * 0.5, (a[1] + d[1]) * 0.5];
      const mBC = [(b[0] + c[0]) * 0.5, (b[1] + c[1]) * 0.5];
      const ridgeInset = roofKind === 'gable' ? 0.02 : 0.2;
      const rA = [mAD[0] + (mBC[0] - mAD[0]) * ridgeInset, mAD[1] + (mBC[1] - mAD[1]) * ridgeInset];
      const rB = [mBC[0] + (mAD[0] - mBC[0]) * ridgeInset, mBC[1] + (mAD[1] - mBC[1]) * ridgeInset];
      const ry = yBase + ridgeH;
      this.addQuad(b[0], eaveY, b[1], a[0], eaveY, a[1], rA[0], ry, rA[1], rB[0], ry, rB[1], 1.6, 1.1);
      this.addQuad(d[0], eaveY, d[1], c[0], eaveY, c[1], rB[0], ry, rB[1], rA[0], ry, rA[1], 1.6, 1.1);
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
        this.addTri(b[0], eaveY, b[1], a[0], eaveY, a[1], cx, ry, cz, 0, 0, 1, 0, 0.5, 1);
      }
    } else {
      const tris = triangulate2D(roofPts);
      const ry = yBase + ridgeH * 0.28;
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
// ARCHETYPE & MATERIAL ASSIGNMENT (shared by procedural & Watabou JSON)
// =========================================================================
function assignBuildingAppearance(b, idx, seed, distNorm, style) {
  const h = hashInt(seed * 31 + idx * 977 + Math.round((b.h || 5) * 17));
  const r1 = (h & 0xff) / 255;
  const r2 = ((h >>> 8) & 0xff) / 255;
  const r3 = ((h >>> 16) & 0xff) / 255;

  let archetype = b.archetype;
  if (!archetype) {
    if (b.kind === 'farm') archetype = 'farm';
    else if (b.kind === 'landmark') archetype = 'landmark';
    else if (distNorm < 0.42) {
      archetype = r1 < 0.22 ? 'tavern' : r1 < 0.72 ? 'townhouse' : 'l_house';
    } else if (distNorm < 0.74) {
      archetype = r1 < 0.34 ? 'l_house' : r1 < 0.72 ? 'townhouse' : 'cottage';
    } else {
      archetype = r1 < 0.68 ? 'cottage' : 'l_house';
    }
  }

  let wallMat = b.wallMat;
  if (!wallMat) {
    if (style === 'asian') {
      wallMat = archetype === 'landmark' ? 'plaster' : r2 < 0.56 ? 'plaster' : r2 < 0.85 ? 'wood' : 'stone';
    } else if (archetype === 'landmark') {
      wallMat = 'stone';
    } else if (archetype === 'farm' || archetype === 'cottage') {
      wallMat = r2 < 0.48 ? 'wood' : r2 < 0.85 ? 'plaster' : 'stone';
    } else if (archetype === 'tavern') {
      wallMat = r2 < 0.55 ? 'plaster' : 'brick';
    } else if (archetype === 'townhouse') {
      wallMat = r2 < 0.44 ? 'plaster' : r2 < 0.74 ? 'brick' : 'stone';
    } else {
      wallMat = r2 < 0.46 ? 'plaster' : r2 < 0.72 ? 'brick' : r2 < 0.88 ? 'stone' : 'wood';
    }
  }

  let roofMat = b.roofMat;
  if (!roofMat) {
    if (style === 'asian') {
      roofMat = r3 < 0.72 ? 'slate' : 'red';
    } else if (archetype === 'landmark') {
      roofMat = 'slate';
    } else if (archetype === 'farm') {
      roofMat = r3 < 0.82 ? 'thatch' : 'red';
    } else if (archetype === 'cottage') {
      roofMat = r3 < 0.62 ? 'thatch' : r3 < 0.88 ? 'red' : 'slate';
    } else if (archetype === 'tavern') {
      roofMat = r3 < 0.65 ? 'slate' : 'red';
    } else {
      roofMat = r3 < 0.58 ? 'red' : r3 < 0.9 ? 'slate' : 'thatch';
    }
  }

  const hasChimney = b.hasChimney !== undefined
    ? b.hasChimney
    : (archetype !== 'landmark' && ((h >>> 24) & 0xff) < (archetype === 'tavern' ? 235 : 168));

  return { archetype, wallMat, roofMat, hasChimney };
}

// =========================================================================
// OUTWARD-FACING FACADE DETAILS: DOORS, FRAMED WINDOWS, TIMBER BELTS, CHIMNEYS
// =========================================================================
function addOutwardQuad(builder, mx, mz, ux, uz, nx, nz, halfW, y0, y1, off, uS = 1, vS = 1) {
  const ox0 = mx - ux * halfW + nx * off;
  const oz0 = mz - uz * halfW + nz * off;
  const ox1 = mx + ux * halfW + nx * off;
  const oz1 = mz + uz * halfW + nz * off;
  // Matches addPolyWall winding (from b-side toward a-side along u): outward normal = (nx, 0, nz)
  builder.addQuad(ox0, y0, oz0, ox1, y0, oz1, ox1, y1, oz1, ox0, y1, oz0, uS, vS);
}

function addWallBox(builder, cx, cz, nx, nz, ang, w, h, d, y0, offStart = 0, uvTile = 4) {
  const cOff = offStart + d * 0.5;
  builder.addBoxClosed(cx + nx * cOff, y0, cz + nz * cOff, w, h, d, ang, uvTile);
}

function addFramedWindow(bWood, bWin, cx, cz, ux, uz, nx, nz, ang, y0, winW, winH, offBase = 0) {
  const hw = winW * 0.5;
  // Dark wood backing / frame behind the glass pane (front at offBase + 0.10)
  addWallBox(bWood, cx, cz, nx, nz, ang, winW + 0.24, winH + 0.24, 0.10, y0 - 0.12, offBase, 3);
  // Warm glowing window glass quad cleanly in front of frame (offBase + 0.14) — zero z-fighting
  addOutwardQuad(bWin, cx, cz, ux, uz, nx, nz, hw, y0, y0 + winH, offBase + 0.14, 1, 1);
  // Projecting window sill (bottom)
  addWallBox(bWood, cx, cz, nx, nz, ang, winW + 0.36, 0.14, 0.22, y0 - 0.18, offBase, 3);
  // Crisp thin cross-mullions in front of glass
  addWallBox(bWood, cx, cz, nx, nz, ang, 0.08, winH + 0.06, 0.05, y0 - 0.03, offBase + 0.14, 2);
  addWallBox(bWood, cx, cz, nx, nz, ang, winW + 0.06, 0.08, 0.05, y0 + winH * 0.48 - 0.04, offBase + 0.14, 2);
}

function addStreetDoor(bDoorLeaf, bWood, bStone, bWin, cx, cz, ux, uz, nx, nz, ang, yBase, doorW, doorH) {
  const hw = doorW * 0.5;
  // Stone doorstep
  addWallBox(bStone, cx, cz, nx, nz, ang, doorW + 0.62, 0.34, 0.58, yBase - 0.1, 0, 3);
  // Warm wood door leaf (contrasts cleanly with dark wood frame)
  addOutwardQuad(bDoorLeaf, cx, cz, ux, uz, nx, nz, hw, yBase + 0.22, yBase + 0.22 + doorH, 0.09, 1, 1.5);
  // Left & right dark wood jambs + heavy lintel
  addWallBox(bWood, cx - ux * (hw + 0.09), cz - uz * (hw + 0.09), nx, nz, ang, 0.18, doorH + 0.12, 0.18, yBase + 0.18, 0, 3);
  addWallBox(bWood, cx + ux * (hw + 0.09), cz + uz * (hw + 0.09), nx, nz, ang, 0.18, doorH + 0.12, 0.18, yBase + 0.18, 0, 3);
  addWallBox(bWood, cx, cz, nx, nz, ang, doorW + 0.42, 0.22, 0.24, yBase + 0.22 + doorH, 0, 3);
  // Small projecting timber awning over door
  addWallBox(bWood, cx, cz, nx, nz, ang, doorW + 0.88, 0.16, 0.72, yBase + 0.42 + doorH, 0, 3);
  // Warm glowing tiny sconce lantern beside door
  const lx = cx + ux * (hw + 0.48), lz = cz + uz * (hw + 0.48);
  addWallBox(bWood, lx, lz, nx, nz, ang, 0.18, 0.08, 0.24, yBase + doorH * 0.86, 0, 2);
  addOutwardQuad(bWin, lx, lz, ux, uz, nx, nz, 0.11, yBase + doorH * 0.72, yBase + doorH * 0.88, 0.20, 1, 1);
}

function addFacadeDetails(pts, baseY, wallH, opts, buckets) {
  const wPts = ensureCCW(pts);
  const n = wPts.length;
  if (n < 3 || wallH < 2.8) return;

  const { archetype, doorEdgeIdx = 0, skipPoly = null, hasBelt = false, upperOverhang = false, hasWallAt = 0 } = opts;
  const { bWood, bStone, bWin, bDoorLeaf } = buckets;
  const floorStartY = baseY + 0.5;
  const usableH = wallH - 0.65;
  const floors = clamp(Math.floor((usableH + 0.4) / 2.9), 1, 3);

  // Pick valid door edge
  let chosenDoor = -1;
  if (doorEdgeIdx >= 0) {
    let bestScore = -Infinity;
    for (let i = 0; i < n; i++) {
      const a = wPts[i], b = wPts[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 3.0) continue;
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      if (skipPoly && pointInPoly(mx, mz, skipPoly)) continue;
      const score = (i === doorEdgeIdx ? 1000 : 0) + len;
      if (score > bestScore) { bestScore = score; chosenDoor = i; }
    }
  }

  for (let i = 0; i < n; i++) {
    const a = wPts[i], b = wPts[(i + 1) % n];
    // For CCW polygon: edge vector from b -> a gives outward normal (-uz, ux)
    const dx = a[0] - b[0], dz = a[1] - b[1];
    const len = Math.hypot(dx, dz);
    if (len < 2.6) continue;
    const ux = dx / len, uz = dz / len;
    const nx = -uz, nz = ux;
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    if (skipPoly && pointInPoly(mx, mz, skipPoly)) continue;

    const ang = Math.atan2(uz, ux);

    // Street-facing door on chosen edge
    const hasDoor = i === chosenDoor && len >= 3.0;
    if (hasDoor) {
      const doorW = archetype === 'tavern' ? 1.48 : 1.18;
      const doorH = Math.min(2.15, usableH * 0.72);
      addStreetDoor(bDoorLeaf, bWood, bStone, bWin, mx, mz, ux, uz, nx, nz, ang, baseY, doorW, doorH);
    }

    // Half-timber belt / corner posts for townhouse & tavern
    if (hasBelt && floors >= 2) {
      const beltY = floorStartY + usableH * (floors === 3 ? 0.36 : 0.48);
      addWallBox(bWood, mx, mz, nx, nz, ang, len + 0.16, 0.22, upperOverhang ? 0.32 : 0.18, beltY - 0.11, 0, 4);
    }
    if (archetype === 'townhouse' || archetype === 'tavern' || archetype === 'l_house') {
      // Dark wood corner posts
      addWallBox(bWood, a[0], a[1], nx, nz, ang, 0.22, wallH - 0.45, 0.22, floorStartY, -0.05, 4);
    }

    // Multi-story framed glowing windows
    const cols = clamp(Math.floor((len - 1.1) / 2.45), 1, 4);
    const span = cols > 1 ? len - 2.3 : 0;
    for (let fl = 0; fl < floors; fl++) {
      const fBot = floorStartY + (usableH * fl) / floors;
      const fH = usableH / floors;
      const winH = Math.min(1.08, Math.max(0.68, fH * 0.46));
      const winW = Math.min(0.92, Math.max(0.66, (len / cols) * 0.32));
      const wy = fBot + Math.max(0.75, (fH - winH) * 0.56);
      if (wy + winH > baseY + wallH - 0.28) continue;
      // If upper floor has slight jetty overhang, shift window frame outward to sit flush on upper wall!
      const offBase = (upperOverhang && fl >= 1) ? hasWallAt : 0;
      for (let c = 0; c < cols; c++) {
        const t = cols === 1 ? 0 : (c / (cols - 1) - 0.5) * span;
        // Skip ground-floor center window on door edge so door & window never overlap
        if (hasDoor && fl === 0 && Math.abs(t) < 1.35) continue;
        const wx = mx + ux * t, wz = mz + uz * t;
        addFramedWindow(bWood, bWin, wx, wz, ux, uz, nx, nz, ang, wy, winW, winH, offBase);
      }
    }
  }
}

function addChimney(bStone, pts, baseY, wallH, ridgeH, rngVal = 0.35) {
  const wPts = ensureCCW(pts);
  if (wPts.length < 4) return;
  const [cx, cz] = polyCentroid(wPts);
  const a = wPts[0], b = wPts[1];
  const vx = (a[0] + b[0]) * 0.5 - cx;
  const vz = (a[1] + b[1]) * 0.5 - cz;
  const chx = cx + vx * (0.38 + rngVal * 0.25);
  const chz = cz + vz * (0.38 + rngVal * 0.25);
  const chH = ridgeH + 1.45;
  bStone.addBox(chx, baseY + wallH - 0.3, chz, 0.78, chH, 0.78, 0, 3);
  bStone.addBoxClosed(chx, baseY + wallH - 0.3 + chH, chz, 0.96, 0.22, 0.96, 0, 3);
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
    village: { baseR: 48, sides: 10, gates: 3, targetBld: 48, ringFrac: 0.55, fields: 4, stalls: 4 },
    town:    { baseR: 78, sides: 12, gates: 4, targetBld: 130, ringFrac: 0.56, fields: 7, stalls: 6 },
    capital: { baseR: 112, sides: 14, gates: 5, targetBld: 245, ringFrac: 0.52, fields: 10, stalls: 7 },
  }[size] || { baseR: 78, sides: 12, gates: 4, targetBld: 130, ringFrac: 0.56, fields: 7, stalls: 6 };

  const baseR = presetCfg.baseR * scale;

  // 1. Organic wall hull polygon
  const hullPts = [];
  for (let i = 0; i < presetCfg.sides; i++) {
    const a = (i / presetCfg.sides) * Math.PI * 2 + rotRad;
    const wob = 0.86 + rng() * 0.24;
    hullPts.push([Math.cos(a) * baseR * wob, Math.sin(a) * baseR * wob]);
  }

  // 2. Central irregular plaza
  const plazaR = (size === 'village' ? 12 : size === 'capital' ? 20 : 16) * scale;
  const plazaPts = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rotRad + rng() * 0.2;
    const rr = plazaR * (0.88 + rng() * 0.25);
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

  // 5b. Colorful Market Stalls around the central plaza
  const stalls = [];
  const stallTries = presetCfg.stalls * 6;
  for (let s = 0; s < stallTries && stalls.length < presetCfg.stalls; s++) {
    const sa = (s / stallTries) * Math.PI * 2 + rotRad + 0.35;
    const sr = plazaR * (size === 'village' ? 0.68 : 0.62);
    const sx = Math.cos(sa) * sr, sz = Math.sin(sa) * sr;
    // Avoid blocking main radial road exits
    let hitsRoad = false;
    for (const r of roads) {
      if (r.kind !== 'main') continue;
      for (let i = 0; i < Math.min(2, r.pts.length - 1); i++) {
        if (distToSegSq(sx, sz, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]) < (r.width * 0.56 + 1.2 * scale) ** 2) {
          hitsRoad = true;
        }
      }
    }
    if (hitsRoad) continue;
    if (stalls.some((o) => Math.hypot(o.x - sx, o.z - sz) < 4.5 * scale)) continue;
    stalls.push({
      x: sx, z: sz,
      w: (size === 'village' ? 3.0 : 3.4) * scale,
      d: (size === 'village' ? 2.1 : 2.3) * scale,
      ang: sa + Math.PI * 0.5,
      color: stalls.length % 2 === 0 ? 'red' : 'cream',
    });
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

  // Pick door edge whose outward normal faces closest to target point (tx, tz)
  const pickFacingEdge = (poly, tx, tz) => {
    const ccw = ensureCCW(poly);
    let best = 0, bestDot = -Infinity;
    for (let i = 0; i < ccw.length; i++) {
      const a = ccw[i], b = ccw[(i + 1) % ccw.length];
      const dx = a[0] - b[0], dz = a[1] - b[1];
      const len = Math.hypot(dx, dz);
      if (len < 3.0) continue;
      const nx = -dz / len, nz = dx / len;
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      const dot = nx * (tx - mx) + nz * (tz - mz);
      if (dot > bestDot) { bestDot = dot; best = i; }
    }
    return best;
  };

  // 5c. Place 1–2 Landmark buildings right beside the central plaza (clock/bell tower or pagoda)
  const landmarkCount = size === 'capital' ? 2 : 1;
  for (let lm = 0; lm < landmarkCount; lm++) {
    let placed = false;
    for (const rOff of [7.6, 6.2, 9.6, 11.4]) {
      for (let tries = 0; tries < 24 && !placed; tries++) {
        const a = rotRad + (lm * Math.PI) + 0.55 + tries * 0.28;
        const rr = plazaR + rOff * scale;
        const lx = Math.cos(a) * rr, lz = Math.sin(a) * rr;
        if (roadBlocked(lx, lz, (size === 'village' ? 2.4 : 3.4) * scale)) continue;
        if (bldCenters.some((c) => Math.hypot(c[0] - lx, c[1] - lz) < 12 * scale)) continue;
        const ang = a + Math.PI * 0.5;
        const lw = (style === 'asian' ? 9.5 : 10.2) * (size === 'village' ? 0.82 : 1) * scale;
        const ld = (style === 'asian' ? 9.5 : 7.8) * (size === 'village' ? 0.82 : 1) * scale;
        const lh = (style === 'asian' ? 14.5 : 8.2) * scale;
        const poly = makeRectPoly(lx, lz, lw, ld, ang);
        buildings.push({
          pts: poly,
          h: lh,
          roofH: (style === 'asian' ? 4.2 : 4.4) * scale,
          kind: 'landmark',
          archetype: 'landmark',
          wallMat: style === 'asian' ? 'plaster' : 'stone',
          roofMat: 'slate',
          hasChimney: false,
          doorEdgeIdx: pickFacingEdge(poly, 0, 0),
          towerPos: { x: lx + Math.cos(ang) * (lw * 0.48), z: lz + Math.sin(ang) * (lw * 0.48), ang },
        });
        bldCenters.push([lx, lz]);
        placed = true;
      }
      if (placed) break;
    }
  }

  const tryPlaceHouse = (bx, bz, ang, minD = 7.2 * scale, facePt = null) => {
    if (!pointInPoly(bx, bz, hullPts)) return false;
    if (Math.hypot(bx, bz) < plazaR + 4.8 * scale) return false;
    if (citadelKeep && Math.hypot(bx - citadelKeep.x, bz - citadelKeep.z) < Math.max(citadelKeep.w, citadelKeep.d) * 1.15) return false;
    if (roadBlocked(bx, bz, 3.2 * scale)) return false;
    const md2 = minD * minD;
    for (const c of bldCenters) {
      const dx = c[0] - bx, dz = c[1] - bz;
      if (dx * dx + dz * dz < md2) return false;
    }

    const distNorm = clamp(Math.hypot(bx, bz) / baseR, 0, 1);
    const distK = 1 - distNorm;
    const idx = buildings.length;
    const prelim = { kind: 'house', h: 6 };
    const { archetype, wallMat, roofMat, hasChimney } = assignBuildingAppearance(prelim, idx, seed, distNorm, style);

    let w, d, h, roofH;
    if (archetype === 'tavern') {
      w = rng.range(8.2, 10.6) * scale;
      d = rng.range(5.8, 7.6) * scale;
      h = rng.range(6.8, 9.4 + distK * 1.8) * scale;
      roofH = rng.range(3.2, 4.4) * scale;
    } else if (archetype === 'townhouse') {
      w = rng.range(5.6, 8.2) * scale;
      d = rng.range(4.8, 6.8) * scale;
      h = rng.range(6.2, 8.8 + distK * (size === 'capital' ? 4.4 : 2.5)) * scale;
      roofH = rng.range(2.6, 3.9) * scale;
    } else if (archetype === 'cottage') {
      w = rng.range(4.8, 6.8) * scale;
      d = rng.range(4.0, 5.4) * scale;
      h = rng.range(3.6, 4.8) * scale;
      roofH = rng.range(2.2, 3.2) * scale;
    } else {
      // l_house
      w = rng.range(6.0, 8.2) * scale;
      d = rng.range(4.4, 5.6) * scale;
      h = rng.range(4.8, 7.0 + distK * 2.2) * scale;
      roofH = rng.range(2.4, 3.5) * scale;
    }

    const poly = makeRectPoly(bx, bz, w, d, ang);
    const doorEdgeIdx = facePt ? pickFacingEdge(poly, facePt[0], facePt[1]) : pickFacingEdge(poly, 0, 0);

    let wing = null;
    if (archetype === 'l_house') {
      const side = idx % 2 === 0 ? 1 : -1;
      const ww = w * rng.range(0.46, 0.58);
      const wd = d * rng.range(0.68, 0.92);
      const [oxL, ozL] = rotPt(side * (w * 0.5 - ww * 0.5), d * 0.5 + wd * 0.36, ang);
      const wx = bx + oxL, wz = bz + ozL;
      // Ensure wing doesn't spill into road
      if (!roadBlocked(wx, wz, 1.8 * scale) && pointInPoly(wx, wz, hullPts)) {
        wing = {
          pts: makeRectPoly(wx, wz, ww, wd, ang),
          h: h * rng.range(0.76, 0.92),
          roofH: roofH * 0.85,
        };
      }
    }

    buildings.push({
      pts: poly,
      h,
      roofH,
      kind: 'house',
      archetype: wing ? 'l_house' : (archetype === 'l_house' ? 'townhouse' : archetype),
      wallMat,
      roofMat,
      hasChimney,
      doorEdgeIdx,
      wing,
    });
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
      const steps = Math.max(1, Math.floor(segLen / (8.6 * scale)));
      for (let s = 0; s <= steps; s++) {
        if (buildings.length >= presetCfg.targetBld) break;
        const t = (s + 0.5) / (steps + 1);
        const sx = a[0] + (b[0] - a[0]) * t;
        const sz = a[1] + (b[1] - a[1]) * t;
        const offset = r.width * 0.5 + 5.8 * scale;
        tryPlaceHouse(sx + nx * offset, sz + nz * offset, ang, 7.2 * scale, [sx, sz]);
        tryPlaceHouse(sx - nx * offset, sz - nz * offset, ang, 7.2 * scale, [sx, sz]);
      }
    }
  }

  // Fill remaining interior parcels organically
  for (let attempt = 0; attempt < presetCfg.targetBld * 9 && buildings.length < presetCfg.targetBld; attempt++) {
    const a = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * baseR * 0.9;
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr;
    tryPlaceHouse(bx, bz, a + (rng() < 0.5 ? 0 : Math.PI * 0.5) + rng.range(-0.18, 0.18), 6.9 * scale, [0, 0]);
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
        buildings.push({
          pts: hp,
          h: 3.7 * scale,
          roofH: 2.3 * scale,
          kind: 'farm',
          archetype: 'farm',
          wallMat: f % 4 === 0 ? 'wood' : 'plaster',
          roofMat: 'thatch',
          hasChimney: true,
          doorEdgeIdx: pickFacingEdge(hp, 0, 0),
        });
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
    stalls,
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

  const wallRadius = targetDiameter * 0.48;
  const buildings = rawBuildings.map((b, i) => {
    const pts = b.pts.map(xform);
    const area = Math.abs(polyArea2(pts));
    const [bx, bz] = polyCentroid(pts);
    const distNorm = clamp(Math.hypot(bx, bz) / wallRadius, 0, 1);
    const h = clamp(4.2 + Math.sqrt(Math.max(1, area)) * 0.45 + (i % 3) * 0.9, 4.0, 13.0);
    const look = assignBuildingAppearance({ h, kind: 'house' }, i, 1337, distNorm, style);
    return {
      pts,
      h,
      roofH: clamp(h * 0.42, 1.9, 4.4),
      kind: 'house',
      archetype: look.archetype === 'landmark' ? 'townhouse' : look.archetype,
      wallMat: look.wallMat,
      roofMat: look.roofMat,
      hasChimney: look.hasChimney,
    };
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

  // Auto-generate a few stalls inside the first plaza if present
  const stalls = [];
  if (plazas.length && plazas[0].length >= 3) {
    const [px, pz] = polyCentroid(plazas[0]);
    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2 + 0.4;
      stalls.push({ x: px + Math.cos(a) * 5.2, z: pz + Math.sin(a) * 5.2, w: 3.1, d: 2.1, ang: a + Math.PI * 0.5, color: s % 2 === 0 ? 'red' : 'cream' });
    }
  }

  return {
    source: 'watabou',
    seed: 1337,
    size: buildings.length > 180 ? 'capital' : buildings.length > 80 ? 'town' : 'village',
    style,
    radius: targetDiameter * 0.56,
    wallRadius,
    wallHull: [],
    buildings,
    walls,
    towers,
    gates: [],
    roads,
    plazas,
    fields,
    stalls,
    citadelKeep: null,
  };
}

// =========================================================================
// 3D MERGED MESH BUILDER (up to 12 material buckets using patched propMats)
// =========================================================================
export function buildCity3D(city, world, propMats) {
  const bWallPlaster = new MeshBuilder();
  const bWallBrick = new MeshBuilder();
  const bWallStone = new MeshBuilder();
  const bWallWood = new MeshBuilder();
  const bRoofRed = new MeshBuilder();
  const bRoofSlate = new MeshBuilder();
  const bRoofThatch = new MeshBuilder();
  const bStone = new MeshBuilder();
  const bWood = new MeshBuilder();
  const bWin = new MeshBuilder();
  const bClothRed = new MeshBuilder();
  const bClothCream = new MeshBuilder();

  const wallBuckets = {
    plaster: bWallPlaster,
    brick: bWallBrick,
    stone: bWallStone,
    wood: bWallWood,
  };
  const roofBuckets = {
    red: bRoofRed,
    slate: bRoofSlate,
    thatch: bRoofThatch,
  };
  const facadeBuckets = { bWood, bStone, bWin, bDoorLeaf: bWallWood };

  const ox = city.cx || 0;
  const oz = city.cz || 0;
  const style = city.style || 'medieval';
  const rWall = city.wallRadius || city.radius || 75;
  const seed = city.seed || 4201;

  const toW = (p) => [ox + p[0], oz + p[1]];
  const hAt = (wx, wz) => world.heightAt(wx, wz);

  // 1. Buildings + foundations + varied archetypes + doors + framed glowing windows + chimneys
  for (let i = 0; i < (city.buildings || []).length; i++) {
    const b = city.buildings[i];
    const wPts = b.pts.map(toW);
    const [cx, cz] = polyCentroid(wPts);
    let minY = hAt(cx, cz);
    for (const p of wPts) minY = Math.min(minY, hAt(p[0], p[1]));
    const baseY = minY - 0.15;
    const foundY = minY - 2.6;

    const distNorm = clamp(Math.hypot(cx - ox, cz - oz) / rWall, 0, 1);
    const look = assignBuildingAppearance(b, i, seed, distNorm, style);
    const bWall = wallBuckets[look.wallMat] || bWallPlaster;
    const bRoof = roofBuckets[look.roofMat] || (style === 'asian' ? bRoofSlate : bRoofRed);
    const roofKind = (i % 3 === 0 || look.archetype === 'cottage' || look.archetype === 'farm') ? 'gable' : 'hip';

    // Asian multi-tier Landmark Pagoda
    if (look.archetype === 'landmark' && style === 'asian') {
      bStone.addPolyWall(wPts, foundY, baseY + 1.4, 4.5);
      let tierY = baseY + 1.4;
      let curScale = 1.0;
      const tierHs = [4.4, 3.8, 3.3];
      for (let t = 0; t < 3; t++) {
        const tPts = scalePoly(wPts, curScale);
        bWall.addPolyWall(tPts, tierY, tierY + tierHs[t], 5.0);
        addFacadeDetails(tPts, tierY - 0.4, tierHs[t] + 0.35, {
          archetype: 'landmark',
          doorEdgeIdx: t === 0 ? (b.doorEdgeIdx ?? 0) : -1,
        }, facadeBuckets);
        bRoofSlate.addPolyRoof(tPts, tierY + tierHs[t], 1.8, 'asian', 'hip');
        tierY += tierHs[t] + 0.9;
        curScale *= 0.72;
      }
      bStone.addCyl(cx, tierY, cz, 0.16, 0.42, 4.2, 6, 3);
      continue;
    }

    // Medieval Landmark Hall + Tall Clock/Bell Tower
    if (look.archetype === 'landmark') {
      bStone.addPolyWall(wPts, foundY, baseY + 0.85, 4.5);
      bWall.addPolyWall(wPts, baseY + 0.8, baseY + b.h, 5.2);
      bRoof.addPolyRoof(wPts, baseY + b.h, b.roofH || 4.4, style, 'gable');
      addFacadeDetails(wPts, baseY + 0.2, b.h, {
        archetype: 'landmark',
        doorEdgeIdx: b.doorEdgeIdx ?? 0,
        hasBelt: true,
      }, facadeBuckets);

      const tp = b.towerPos ? toW([b.towerPos.x, b.towerPos.z]) : [cx, cz];
      const tAng = b.towerPos ? b.towerPos.ang : 0;
      const tSize = 4.4;
      const tH = 19.5;
      const tGy = hAt(tp[0], tp[1]);
      const tPoly = makeRectPoly(tp[0], tp[1], tSize, tSize, tAng);
      bStone.addBox(tp[0], tGy - 2.6, tp[1], tSize, tH + 2.6, tSize, tAng, 5);
      bWood.addBoxClosed(tp[0], tGy + tH - 3.6, tp[1], tSize + 0.55, 0.35, tSize + 0.55, tAng, 4);
      // Glowing clock faces / tall belfry windows on all 4 sides
      addFacadeDetails(tPoly, tGy + tH - 3.9, 3.8, { archetype: 'cottage', doorEdgeIdx: -1 }, facadeBuckets);
      bRoofSlate.addConeRoof(tp[0], tGy + tH, tp[1], tSize * 0.78, 7.6, 4);
      continue;
    }

    // Standard House / Cottage / Townhouse / Tavern / Farm / L-House
    bStone.addPolyWall(wPts, foundY, baseY + 0.55, 4.5);

    const hasJetty = (look.archetype === 'townhouse' || look.archetype === 'tavern') && b.h >= 6.2;
    let upperPts = wPts;
    if (hasJetty) {
      const splitY = baseY + b.h * 0.48;
      bWall.addPolyWall(wPts, baseY + 0.5, splitY, 5.2);
      upperPts = scalePoly(wPts, 1.06);
      bWall.addPolyWall(upperPts, splitY, baseY + b.h, 5.2);
      bRoof.addPolyRoof(upperPts, baseY + b.h, b.roofH || 2.9, style, roofKind);
    } else {
      bWall.addPolyWall(wPts, baseY + 0.5, baseY + b.h, 5.2);
      bRoof.addPolyRoof(wPts, baseY + b.h, b.roofH || 2.8, style, roofKind);
    }

    // Measure actual jetty offset so upper windows never float or bury
    let jettyOff = 0;
    if (hasJetty) {
      const [c0x, c0z] = polyCentroid(wPts);
      const avgR = wPts.reduce((s, p) => s + Math.hypot(p[0] - c0x, p[1] - c0z), 0) / wPts.length;
      jettyOff = avgR * 0.055;
    }

    addFacadeDetails(wPts, baseY, b.h, {
      archetype: look.archetype,
      doorEdgeIdx: b.doorEdgeIdx ?? 0,
      skipPoly: b.wing ? b.wing.pts.map(toW) : null,
      hasBelt: look.archetype === 'townhouse' || look.archetype === 'tavern',
      upperOverhang: hasJetty,
      hasWallAt: jettyOff,
    }, facadeBuckets);

    // Optional L-shape perpendicular wing
    if (b.wing && b.wing.pts?.length >= 3) {
      const wwPts = b.wing.pts.map(toW);
      bStone.addPolyWall(wwPts, foundY, baseY + 0.55, 4.5);
      bWall.addPolyWall(wwPts, baseY + 0.5, baseY + (b.wing.h || b.h * 0.85), 5.2);
      bRoof.addPolyRoof(wwPts, baseY + (b.wing.h || b.h * 0.85), b.wing.roofH || 2.3, style, roofKind);
      addFacadeDetails(wwPts, baseY, b.wing.h || b.h * 0.85, {
        archetype: 'cottage',
        doorEdgeIdx: -1,
        skipPoly: wPts,
      }, facadeBuckets);
    }

    // Stone Chimney
    if (look.hasChimney) {
      addChimney(bStone, wPts, baseY, b.h, b.roofH || 2.8, ((i * 37) % 10) / 10);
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
    bWood.addBox(mx, minY + wallH - 0.15, mz, len + 0.6, 0.35, 3.2, ang, 5);
  }

  // 3. Towers (with slit glowing watch windows)
  for (const tw of city.towers || []) {
    const wx = ox + tw.x, wz = oz + tw.z;
    const gy = hAt(wx, wz);
    const r = tw.r || 3.0, h = tw.h || 11;
    bStone.addCyl(wx, gy - 2.6, wz, r * 0.94, r * 1.06, h + 2.6, 8, 5);
    const twRoof = style === 'asian' ? bRoofSlate : bRoofRed;
    twRoof.addConeRoof(wx, gy + h, wz, r * 1.18, r * 1.35, 8);
    // Warm beacon window slits near top of tower
    for (let k = 0; k < 2; k++) {
      const a = k * Math.PI + 0.4;
      const nx = Math.cos(a), nz = Math.sin(a);
      const ux = -nz, uz = nx;
      addOutwardQuad(bWin, wx + nx * (r * 0.96), wz + nz * (r * 0.96), ux, uz, nx, nz, 0.24, gy + h - 2.1, gy + h - 1.15, 0.08, 1, 1);
    }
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
    bRoofSlate.addBox(wx, gy + 9.4, wz, 12.2, 1.8, 5.6, ang, 5);
    bWood.addBox(wx, gy + 0.2, wz, 5.2, 5.2, 0.8, ang, 4);
  }

  // 5. Inner Citadel Keep (with framed windows on upper levels)
  if (city.citadelKeep) {
    const ck = city.citadelKeep;
    const wx = ox + ck.x, wz = oz + ck.z;
    const gy = hAt(wx, wz);
    const ang = ck.ang;
    bStone.addBox(wx, gy - 3.0, wz, ck.w, ck.h + 3.0, ck.d, ang, 6);
    const keepPoly = makeRectPoly(wx, wz, ck.w, ck.d, ang);
    addFacadeDetails(keepPoly, gy + ck.h * 0.45, ck.h * 0.52, { archetype: 'townhouse', doorEdgeIdx: -1 }, facadeBuckets);
    const topPts = makeRectPoly(wx, wz, ck.w * 1.08, ck.d * 1.08, ck.ang);
    bRoofSlate.addPolyRoof(topPts, gy + ck.h, style === 'asian' ? 7.5 : 5.8, style, 'hip');
    for (let i = 0; i < ck.outer.length; i++) {
      const pa = toW(ck.outer[i]), pb = toW(ck.outer[(i + 1) % ck.outer.length]);
      const tLen = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      const tAng = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]);
      const tMx = (pa[0] + pb[0]) * 0.5, tMz = (pa[1] + pb[1]) * 0.5;
      const tMinY = Math.min(hAt(pa[0], pa[1]), hAt(pb[0], pb[1]), hAt(tMx, tMz));
      bStone.addBox(tMx, tMinY - 2.6, tMz, tLen + 0.4, 9.2 + 2.6, 2.2, tAng, 5);
      const ty = hAt(pa[0], pa[1]);
      bStone.addCyl(pa[0], ty - 2.6, pa[1], 2.5, 2.8, 12.5, 8, 5);
      bRoofSlate.addConeRoof(pa[0], ty + 9.9, pa[1], 3.2, 4.2, 8);
    }
  }

  // 6. Central Plaza Stone Well + Colorful Market Stalls
  if ((city.plazas || []).length > 0 && city.plazas[0].length >= 3) {
    const [plx, plz] = polyCentroid(city.plazas[0].map(toW));
    const py = hAt(plx, plz);
    bStone.addCyl(plx, py - 0.6, plz, 1.85, 2.0, 1.45, 10, 3);
    // Two timber posts + peaked roof over the well
    bWood.addBox(plx - 1.55, py + 0.8, plz, 0.24, 2.6, 0.24, 0, 2);
    bWood.addBox(plx + 1.55, py + 0.8, plz, 0.24, 2.6, 0.24, 0, 2);
    bRoofRed.addPolyRoof(makeRectPoly(plx, plz, 3.8, 2.4, 0), py + 3.2, 1.1, style, 'gable');
  }

  for (const st of city.stalls || []) {
    const sx = ox + st.x, sz = oz + st.z;
    const sy = hAt(sx, sz);
    const w = st.w || 3.4, d = st.d || 2.3, ang = st.ang || 0;
    const corners = [[-w * 0.46, -d * 0.44], [w * 0.46, -d * 0.44], [w * 0.46, d * 0.44], [-w * 0.46, d * 0.44]];
    for (const [lx, lz] of corners) {
      const [rx, rz] = rotPt(lx, lz, ang);
      bWood.addBox(sx + rx, sy - 0.3, sz + rz, 0.18, 2.75, 0.18, ang, 2);
    }
    // Wooden counter table
    bWallWood.addBox(sx, sy - 0.1, sz, w * 0.9, 1.0, d * 0.72, ang, 3);
    // Colorful fabric awning (DoubleSide cloth)
    const cloth = st.color === 'cream' ? bClothCream : bClothRed;
    cloth.addPolyRoof(makeRectPoly(sx, sz, w * 1.06, d * 1.08, ang), sy + 2.35, 0.75, 'medieval', 'gable');
  }

  const group = new THREE.Group();
  group.name = `City_${city.id || 'gen'}`;
  const addPart = (name, builder, mat, castShadow = true) => {
    const geo = builder.toGeometry();
    if (!geo) return;
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = castShadow;
    m.receiveShadow = name !== 'Windows';
    group.add(m);
  };

  addPart('WallPlaster', bWallPlaster, propMats.plaster);
  addPart('WallBrick', bWallBrick, propMats.brickRed);
  addPart('WallStone', bWallStone, propMats.stoneLight);
  addPart('WallWood', bWallWood, propMats.woodWarm);
  addPart('RoofRed', bRoofRed, propMats.tileRed);
  addPart('RoofSlate', bRoofSlate, propMats.tileSlate);
  addPart('RoofThatch', bRoofThatch, propMats.thatch);
  addPart('Stone', bStone, propMats.brick);
  addPart('Wood', bWood, propMats.woodDark);
  addPart('Windows', bWin, propMats.lanternGlow, false);
  addPart('ClothRed', bClothRed, propMats.clothRed);
  addPart('ClothCream', bClothCream, propMats.clothCream);
  return group;
}
