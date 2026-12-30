// Spline (Eğri) Yöneticisi:
// Kıvrımlı toprak/taş yol, eğimli akan nehir şeridi (shader flow mesh) ve eğri boyunca obje/sur dizme!
import * as THREE from 'three';
import { SIZE, HALF, N, shaderMat } from '../engine/shared.js';
import { escHtml } from './dom.js';
import { t } from './i18n.js';

export const SPLINE_TYPES = [
  { id: 'road',   label: '🛤 Toprak Yol',    color: '#d8a65c' },
  { id: 'cobble', label: '🧱 Taş Yol',       color: '#b8b2a8' },
  { id: 'river',  label: '🌊 Eğimli Nehir',  color: '#34b8ff' },
  { id: 'wall',   label: '🏰 Sur / Obje Diz', color: '#e0825a' },
];

export class SplineManager {
  constructor(world, scene, terrain, trees, brush, objectManager) {
    this.world = world;
    this.scene = scene;
    this.terrain = terrain;
    this.trees = trees;
    this.brush = brush;
    this.objectManager = objectManager;

    this.group = new THREE.Group();
    scene.add(this.group);
    this.riverMeshes = new Map();

    // Aktif çizim önizlemesi
    this.draftPoints = [];
    this.draftLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffcf6a, depthTest: false, transparent: true, opacity: 0.95 }),
    );
    this.draftLine.renderOrder = 998;
    this.draftDots = new THREE.Group();
    this.group.add(this.draftLine, this.draftDots);

    this.dotGeo = new THREE.SphereGeometry(1.35, 10, 10);
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xffcf6a, depthTest: false });
    this.dotSelMat = new THREE.MeshBasicMaterial({ color: 0x45ff98, depthTest: false });
    this.selectedPointIdx = -1;
    this.editingSplineId = null;

    this.riverMat = shaderMat({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec3 vP; varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vP = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        varying vec3 vP; varying vec2 vUv;
        void main() {
          vec2 uv = vUv;
          float flow = uTime * (0.42 + 0.35 * uWind);
          float n1 = texture(tNoise, vec2(uv.x * 2.5, uv.y * 0.45 - flow * 0.35)).r;
          float n2 = texture(tNoise, vec2(uv.x * 4.5 + 0.3, uv.y * 0.9 - flow * 0.62)).g;
          float edge = smoothstep(0.0, 0.22, uv.x) * smoothstep(1.0, 0.78, uv.x);
          float foamEdge = (1.0 - smoothstep(0.0, 0.16, uv.x)) + (1.0 - smoothstep(0.84, 1.0, uv.x));
          float ripples = smoothstep(0.54, 0.85, n1 * 0.55 + n2 * 0.45);
          vec3 col = mix(uWaterMid, uWaterShal, 0.55 + 0.45 * edge);
          vec3 light = uSunCol * (1.0 - uNight) * 0.48 + uZenith * 0.52 + vec3(0.02);
          col *= light * 1.45;
          vec3 foamCol = uSunCol * 0.55 * (1.0 - uNight) + uHorizon * 0.45;
          col = mix(col, foamCol, clamp(foamEdge * 0.55 + ripples * 0.28, 0.0, 0.85));
          col = applyFog(col, cameraPosition, vP);
          gl_FragColor = vec4(col, clamp(0.76 * edge + foamEdge * 0.35, 0.0, 0.92));
        }`,
    });

    this.settings = {
      type: 'road',
      width: 9,
      depth: 2.6,
      spacing: 16,
      wallType: 'sur_duvari',
      closed: false,
      clearTrees: true,
    };
    this.nextId = 1;
    this.rebuildFromWorld();
  }

  addPoint(x, y, z) {
    this.draftPoints.push([x, y, z]);
    this.selectedPointIdx = this.draftPoints.length - 1;
    this._refreshDraftVisual();
  }

  popPoint() {
    this.draftPoints.pop();
    this.selectedPointIdx = Math.min(this.selectedPointIdx, this.draftPoints.length - 1);
    this._refreshDraftVisual();
  }

  clearDraft() {
    this.draftPoints.length = 0;
    this.selectedPointIdx = -1;
    this.editingSplineId = null;
    this._refreshDraftVisual();
  }

  loadSplineForEdit(id) {
    const sp = this.world.splines.find((s) => s.id === id);
    if (!sp) return null;
    this.editingSplineId = sp.id;
    this.settings.type = sp.type;
    this.settings.width = sp.width || 9;
    this.settings.depth = sp.depth || 2.6;
    this.settings.spacing = sp.spacing || 16;
    this.settings.wallType = sp.wallType || 'sur_duvari';
    this.settings.closed = !!sp.closed;
    this.draftPoints = (sp.points || []).map((p) => [p[0], p[1], p[2]]);
    this.selectedPointIdx = this.draftPoints.length ? 0 : -1;
    this._refreshDraftVisual();
    return sp;
  }

  pickControlPoint(clientX, clientY, cam, canvas) {
    if (!this.draftDots.children.length) return -1;
    const rect = canvas.getBoundingClientRect();
    const ptr = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ptr, cam);
    const hits = rc.intersectObjects(this.draftDots.children, false);
    if (!hits.length) return -1;
    return hits[0].object.userData.ptIdx ?? -1;
  }

  moveControlPoint(idx, x, y, z) {
    if (idx < 0 || idx >= this.draftPoints.length) return;
    this.draftPoints[idx] = [x, y, z];
    this.selectedPointIdx = idx;
    this._refreshDraftVisual();
  }

  insertMidPoint() {
    if (this.draftPoints.length < 2) return false;
    const i = this.selectedPointIdx >= 0 && this.selectedPointIdx < this.draftPoints.length - 1
      ? this.selectedPointIdx
      : this.draftPoints.length - 2;
    const a = this.draftPoints[i];
    const b = this.draftPoints[i + 1];
    const mx = (a[0] + b[0]) * 0.5;
    const mz = (a[2] + b[2]) * 0.5;
    const my = this.world.heightAt(mx, mz);
    this.draftPoints.splice(i + 1, 0, [mx, my, mz]);
    this.selectedPointIdx = i + 1;
    this._refreshDraftVisual();
    return true;
  }

  deleteSelectedPoint() {
    if (this.selectedPointIdx < 0 || this.selectedPointIdx >= this.draftPoints.length) return false;
    this.draftPoints.splice(this.selectedPointIdx, 1);
    this.selectedPointIdx = Math.min(this.selectedPointIdx, this.draftPoints.length - 1);
    this._refreshDraftVisual();
    return true;
  }

  _sampleCurve(pts, closed = false, stepDist = 2.0) {
    if (pts.length < 2) return [];
    const vecs = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(vecs, closed, 'catmullrom', 0.45);
    const len = Math.max(1, curve.getLength());
    const count = Math.max(8, Math.min(800, Math.ceil(len / stepDist)));
    return { curve, len, samples: curve.getPoints(count) };
  }

  _refreshDraftVisual() {
    while (this.draftDots.children.length) this.draftDots.remove(this.draftDots.children[0]);
    this.draftPoints.forEach((p, idx) => {
      const m = new THREE.Mesh(this.dotGeo, idx === this.selectedPointIdx ? this.dotSelMat : this.dotMat);
      m.position.set(p[0], Math.max(p[1], this.world.heightAt(p[0], p[2])) + 1.4, p[2]);
      m.userData.ptIdx = idx;
      m.renderOrder = 999;
      this.draftDots.add(m);
    });
    const sampled = this._sampleCurve(this.draftPoints, this.settings.closed, 3.0);
    if (!sampled.samples || !sampled.samples.length) {
      this.draftLine.geometry.dispose();
      this.draftLine.geometry = new THREE.BufferGeometry();
      return;
    }
    const lifted = sampled.samples.map((v) => new THREE.Vector3(v.x, this.world.heightAt(v.x, v.z) + 1.25, v.z));
    this.draftLine.geometry.dispose();
    this.draftLine.geometry = new THREE.BufferGeometry().setFromPoints(lifted);
    const col = SPLINE_TYPES.find((t) => t.id === this.settings.type)?.color || '#ffcf6a';
    this.draftLine.material.color.set(col);
  }

  _buildRiverMesh(sp) {
    const sampled = this._sampleCurve(sp.points, sp.closed, 3.5);
    if (!sampled.samples || sampled.samples.length < 2) return null;
    const pts = sampled.samples;
    const hw = Math.max(1.5, (sp.width || 9) * 0.52);
    const pos = [], uvs = [], ix = [];
    let accLen = 0;

    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      if (i > 0) accLen += cur.distanceTo(prev);
      const tan = new THREE.Vector3().subVectors(next, prev);
      tan.y = 0;
      if (tan.lengthSq() < 1e-6) tan.set(1, 0, 0);
      tan.normalize();
      const perp = new THREE.Vector3(-tan.z, 0, tan.x);
      // Eğimli nehir su yüzeyi: kontrol noktası yüksekliği ile araziyi dengeler
      const wy = Math.max(this.world.waterY + 0.12, cur.y - 0.35);
      pos.push(
        cur.x - perp.x * hw, wy, cur.z - perp.z * hw,
        cur.x + perp.x * hw, wy, cur.z + perp.z * hw,
      );
      const vCoord = accLen / Math.max(4, hw * 2);
      uvs.push(0, vCoord, 1, vCoord);
      if (i < pts.length - 1) {
        const a = i * 2;
        ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(ix);
    const mesh = new THREE.Mesh(geo, this.riverMat);
    mesh.renderOrder = 4;
    this.group.add(mesh);
    return mesh;
  }

  _removeRiverMesh(id) {
    const m = this.riverMeshes.get(id);
    if (!m) return;
    this.group.remove(m);
    m.geometry.dispose();
    this.riverMeshes.delete(id);
  }

  rebuildFromWorld() {
    for (const id of [...this.riverMeshes.keys()]) this._removeRiverMesh(id);
    let maxN = 0;
    for (const sp of this.world.splines || []) {
      const m = /^sp_(\d+)$/.exec(String(sp.id || ''));
      if (m) maxN = Math.max(maxN, parseInt(m[1], 10));
      if (sp.type === 'river' && Array.isArray(sp.points) && sp.points.length >= 2) {
        const mesh = this._buildRiverMesh(sp);
        if (mesh) this.riverMeshes.set(sp.id, mesh);
      }
    }
    this.nextId = maxN + 1;
    this.renderList();
  }

  async applyDraft() {
    if (this.draftPoints.length < 2) return null;
    const type = this.settings.type;
    const id = this.editingSplineId || `sp_${this.nextId++}`;
    const existingIdx = this.editingSplineId ? this.world.splines.findIndex((s) => s.id === this.editingSplineId) : -1;
    const sp = {
      id,
      name: existingIdx >= 0 ? this.world.splines[existingIdx].name : `${t('spline.defaultName.' + type)} ${this.world.splines.length + 1}`,
      type,
      width: this.settings.width,
      depth: this.settings.depth,
      spacing: this.settings.spacing,
      wallType: this.settings.wallType,
      closed: !!this.settings.closed,
      points: this.draftPoints.map((p) => [p[0], this.world.heightAt(p[0], p[2]), p[2]]),
    };
    if (existingIdx >= 0) {
      this._removeRiverMesh(id);
      this.world.splines[existingIdx] = sp;
    }

    if (type === 'wall') {
      const sampled = this._sampleCurve(sp.points, sp.closed, Math.max(2, sp.spacing));
      const step = Math.max(2, sp.spacing);
      const nCount = Math.max(2, Math.floor(sampled.len / step));
      const vecs = sp.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const curve = new THREE.CatmullRomCurve3(vecs, sp.closed);
      for (let i = 0; i <= nCount; i++) {
        const u = Math.min(1, i / nCount);
        const pt = curve.getPointAt(u);
        const tan = curve.getTangentAt(u);
        const ryDeg = (Math.atan2(tan.x, tan.z) * 180) / Math.PI + 90;
        await this.objectManager.spawn(sp.wallType, [pt.x, null, pt.z], {
          ry: ryDeg, groundSnap: true, recordUndo: false, selectIt: false,
        });
      }
      this.world.splines.push(sp);
      this.clearDraft();
      this.renderList();
      return sp;
    }

    // Araziye yol veya nehir yatağı uygula (tek Undo adımı!)
    const sampled = this._sampleCurve(sp.points, sp.closed, Math.max(1.5, sp.width * 0.22));
    const st = this.brush.createEmptyStroke('sculpt');
    const H = this.world.heights, W = this.world.water;
    const SA = this.world.surfA, SB = this.world.surfB;
    const wy = this.world.waterY;
    const hw = sp.width * 0.5;
    const pad = hw + 3.5;

    let minI = N, maxI = 0, minJ = N, maxJ = 0;
    const touched = new Map(); // k -> [targetY, blend]

    for (const pt of sampled.samples) {
      const i0 = Math.max(1, Math.floor(pt.x - pad + HALF));
      const i1 = Math.min(N - 2, Math.ceil(pt.x + pad + HALF));
      const j0 = Math.max(1, Math.floor(pt.z - pad + HALF));
      const j1 = Math.min(N - 2, Math.ceil(pt.z + pad + HALF));
      const targetH = type === 'river' ? pt.y - sp.depth : pt.y;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const d = Math.hypot(i - HALF - pt.x, j - HALF - pt.z);
          if (d > pad) continue;
          const b = d <= hw ? 1.0 : 1 - (d - hw) / (pad - hw);
          const bs = b * b * (3 - 2 * b);
          const k = j * N + i;
          const prev = touched.get(k);
          if (!prev || bs > prev[1]) touched.set(k, [targetH, bs]);
          if (i < minI) minI = i; if (i > maxI) maxI = i;
          if (j < minJ) minJ = j; if (j > maxJ) maxJ = j;
        }
      }
      if (this.settings.clearTrees) {
        const rem = this.trees.removeInRadius(pt.x, pt.z, hw + 1.5);
        if (rem.length) st.treeRemoved.push(...rem);
      }
    }

    for (const [k, [targetY, bs]] of touched.entries()) {
      const oldH = H[k], oldW = W[k];
      const newH = oldH + (targetY - oldH) * bs * (type === 'river' ? 0.92 : 0.72);
      const newW = newH < wy ? wy : -999;
      if (Math.abs(newH - oldH) > 0.001) {
        st.h.set(k, [oldH, oldW, newH, newW]);
        H[k] = newH;
        W[k] = newW;
      }
      const i = k % N, j = (k / N) | 0;
      if (i < SIZE && j < SIZE) {
        const sIdx = j * SIZE + i, o = sIdx * 4;
        const oA = [SA[o], SA[o + 1], SA[o + 2], SA[o + 3]];
        const oB = [SB[o], SB[o + 1], SB[o + 2], SB[o + 3]];
        if (type === 'road') {
          SA[o] = Math.max(SA[o], Math.round(bs * 245));
        } else if (type === 'cobble') {
          SA[o] = Math.max(SA[o], Math.round(bs * 245));
          SB[o + 1] = Math.max(SB[o + 1], Math.round(bs * 235));
        } else if (type === 'river') {
          SB[o + 2] = Math.max(SB[o + 2], Math.round(bs * 240));
        }
        if (oA[0] !== SA[o] || oA[1] !== SA[o + 1] || oA[2] !== SA[o + 2] || oA[3] !== SA[o + 3]) {
          st.sA.set(sIdx, [...oA, SA[o], SA[o + 1], SA[o + 2], SA[o + 3]]);
        }
        if (oB[0] !== SB[o] || oB[1] !== SB[o + 1] || oB[2] !== SB[o + 2] || oB[3] !== SB[o + 3]) {
          st.sB.set(sIdx, [...oB, SB[o], SB[o + 1], SB[o + 2], SB[o + 3]]);
        }
      }
    }

    if (maxI >= minI) {
      this.brush._markTerrain(minI, minJ, maxI, maxJ);
      this.brush.dirtySurfaces = true;
      this.trees.syncHeightsInBox(minI - HALF - 2, minJ - HALF - 2, maxI - HALF + 2, maxJ - HALF + 2);
      if (this.brush.settings.autoSnapObjects && this.brush.onTerrainChanged) {
        this.brush.onTerrainChanged(minI - HALF - 2, minJ - HALF - 2, maxI - HALF + 2, maxJ - HALF + 2);
      }
      this.brush.flushGpu(false);
      this.terrain.onStrokeEnd();
      this.brush.commitExternalStroke(st);
    }

    if (existingIdx < 0) this.world.splines.push(sp);
    if (type === 'river') {
      const mesh = this._buildRiverMesh(sp);
      if (mesh) this.riverMeshes.set(sp.id, mesh);
    }
    this.clearDraft();
    this.renderList();
    return sp;
  }

  deleteSpline(id) {
    const idx = this.world.splines.findIndex((s) => s.id === id);
    if (idx < 0) return false;
    this.world.splines.splice(idx, 1);
    this._removeRiverMesh(id);
    this.renderList();
    return true;
  }

  renderList() {
    const box = document.querySelector('#spline-list');
    if (!box) return;
    box.innerHTML = '';
    if (!this.world.splines.length) {
      box.innerHTML = `<div class="mini">${escHtml(t('spline.empty'))}</div>`;
      return;
    }
    for (const sp of this.world.splines) {
      const meta = SPLINE_TYPES.find((tp) => tp.id === sp.type);
      const row = document.createElement('div');
      row.className = 'reg-item';
      row.innerHTML = `<span class="reg-dot" style="background:${meta?.color || '#fff'}"></span><b>${escHtml(sp.name)}</b><small>${escHtml(t('common.pts', { n: sp.points?.length || 0 }))}</small><button class="out-act" data-act="edit" title="${escHtml(t('common.edit'))}">✎</button><button class="out-act" data-act="del" title="${escHtml(t('common.delete'))}">✕</button>`;
      row.querySelector('[data-act="edit"]').onclick = (e) => {
        e.stopPropagation();
        this.loadSplineForEdit(sp.id);
        if (typeof this.onEditLoaded === 'function') this.onEditLoaded(sp);
      };
      row.querySelector('[data-act="del"]').onclick = (e) => {
        e.stopPropagation();
        this.deleteSpline(sp.id);
      };
      box.appendChild(row);
    }
  }
}
