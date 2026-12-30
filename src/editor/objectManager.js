// Obje & Özel .glb Yöneticisi:
// Çoklu seçim, Outliner (arama/kategori/gizle/kilit), Grid & Açı Snap, Eğime Hizalama,
// Arazi Senkronizasyonu, Prefab Setleri, Scatter (Saçma) Fırçası, Kopyala/Yapıştır ve Undo/Redo!
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { PROP_CATALOG, PROP_PREFABS, BATCHABLE_PROP_TYPES, getBatchableGeoAndMat, createPropObject, disposeObject3D } from '../engine/props.js';
import { makeRng } from '../engine/rng.js';
import { escHtml } from './dom.js';
import { t } from './i18n.js';

const normDeg = (rad) => {
  let d = ((rad * 180) / Math.PI) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
};

export class ObjectManager {
  constructor(world, scene, cam, canvas, controls, propMats, brush, callbacks = {}) {
    this.world = world;
    this.scene = scene;
    this.cam = cam;
    this.canvas = canvas;
    this.controls = controls;
    this.propMats = propMats;
    this.brush = brush;
    this.onFocus = callbacks.onFocus || (() => {});
    this.onToast = callbacks.onToast || (() => {});
    this.onChanged = callbacks.onChanged || (() => {});

    this.group = new THREE.Group();
    scene.add(this.group);
    this.batchGroup = new THREE.Group();
    scene.add(this.batchGroup);
    this._batchMeshes = new Map(); // type -> { mesh, ids }
    this._batchesDirty = true;
    this._scatterAddedSnaps = [];
    this._scatterActive = false;
    this._dragStartSnaps = null;
    this._lastActivePos = new THREE.Vector3();
    this.records = [];
    this.customModels = [];
    this.selectedIds = new Set();
    this.activeId = null;
    this.gizmoMode = 'translate';
    this.subMode = 'select'; // 'select' | 'place' | 'scatter' | 'prefab'
    this.gridSnap = 0;       // 0 | 1 | 2 | 5
    this.angleSnap = 0;      // 0 | 15 | 45
    this.nextObjId = 1;
    this.clipboard = [];
    this.searchQuery = '';
    this.categoryFilter = 'all';
    this.rng = makeRng(8842);
    this._syncingUI = false;
    this._dragStartSnap = null;
    this._scatterCd = 0;

    // Scatter ayarları
    this.scatterOpts = {
      type: 'kaya',
      density: 0.65,
      spacing: 8,
      minScale: 0.7,
      maxScale: 1.45,
      alignNormal: true,
    };
    this.prefabId = PROP_PREFABS[0].id;

    // TransformControls
    this.tc = new TransformControls(cam, canvas);
    this.tc.setSize(0.95);
    this.tc.setSpace('local');
    this.tcHelper = this.tc.getHelper();
    this.tcHelper.visible = false;
    scene.add(this.tcHelper);

    this.tc.addEventListener('dragging-changed', (e) => {
      this.controls.enabled = !e.value;
      const r = this.getActive();
      if (e.value && r) {
        this._lastActivePos.copy(r.mesh.position);
        const ids = this.selectedIds.size ? [...this.selectedIds] : [r.id];
        this._dragStartSnaps = ids
          .map((id) => this.records.find((x) => x.id === id))
          .filter(Boolean)
          .map((x) => this._snapshotRec(x));
      } else if (!e.value && this._dragStartSnaps) {
        const before = this._dragStartSnaps;
        this._dragStartSnaps = null;
        const after = before
          .map((sn) => this.records.find((x) => x.id === sn.id))
          .filter(Boolean)
          .map((x) => this._snapshotRec(x));
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          this.brush.pushCustomAction({
            label: before.length > 1 ? `Toplu Taşı (${before.length})` : `Obje Dönüştür (${before[0].label})`,
            undo: () => {
              before.forEach((s) => this._applySnapshot(s));
              this._batchesDirty = true;
              this.syncWorldMeta(); this.syncUI();
            },
            redo: () => {
              after.forEach((s) => this._applySnapshot(s));
              this._batchesDirty = true;
              this.syncWorldMeta(); this.syncUI();
            },
          });
        }
        this._batchesDirty = true;
        this.syncWorldMeta();
        this.onChanged();
      }
    });

    this.tc.addEventListener('objectChange', () => {
      const r = this.getActive();
      if (!r || r.locked) return;
      if (this.gridSnap > 0 && this.gizmoMode === 'translate') {
        r.mesh.position.x = Math.round(r.mesh.position.x / this.gridSnap) * this.gridSnap;
        r.mesh.position.z = Math.round(r.mesh.position.z / this.gridSnap) * this.gridSnap;
      }
      if (this.angleSnap > 0 && this.gizmoMode === 'rotate') {
        const step = (this.angleSnap * Math.PI) / 180;
        r.mesh.rotation.y = Math.round(r.mesh.rotation.y / step) * step;
      }
      if (this.gizmoMode === 'translate' && this.selectedIds.size > 1) {
        const dx = r.mesh.position.x - this._lastActivePos.x;
        const dy = r.mesh.position.y - this._lastActivePos.y;
        const dz = r.mesh.position.z - this._lastActivePos.z;
        if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1e-6) {
          for (const id of this.selectedIds) {
            if (id === r.id) continue;
            const other = this.records.find((x) => x.id === id);
            if (!other || other.locked) continue;
            other.mesh.position.x += dx;
            other.mesh.position.y += dy;
            other.mesh.position.z += dz;
          }
          this._batchesDirty = true;
        }
        this._lastActivePos.copy(r.mesh.position);
      }
      this.syncUI();
      this.syncWorldMeta();
    });

    // Seçim vurgusu (sarı wireframe BoxHelper)
    this.selBox = new THREE.BoxHelper(new THREE.Object3D(), 0xffcf6a);
    this.selBox.visible = false;
    scene.add(this.selBox);
  }

  _snapshotRec(r) {
    return {
      id: r.id,
      type: r.type,
      label: r.label,
      p: [r.mesh.position.x, r.mesh.position.y, r.mesh.position.z],
      rx: normDeg(r.mesh.rotation.x),
      ry: normDeg(r.mesh.rotation.y),
      rz: normDeg(r.mesh.rotation.z),
      s: [r.mesh.scale.x, r.mesh.scale.y, r.mesh.scale.z],
      locked: !!r.locked,
      visible: r.mesh.visible !== false,
      groundSnap: r.groundSnap !== false,
    };
  }

  _applySnapshot(sn) {
    const r = this.records.find((x) => x.id === sn.id);
    if (!r) return;
    r.mesh.position.set(sn.p[0], sn.p[1], sn.p[2]);
    r.mesh.rotation.set((sn.rx || 0) * Math.PI / 180, (sn.ry || 0) * Math.PI / 180, (sn.rz || 0) * Math.PI / 180);
    r.mesh.scale.set(sn.s[0], sn.s[1], sn.s[2]);
    r.locked = !!sn.locked;
    r.mesh.visible = sn.visible !== false;
    r.groundSnap = sn.groundSnap !== false;
    this._batchesDirty = true;
    this.updateSelectionHelper();
  }

  rebuildBatches(force = false) {
    if (!force && !this._batchesDirty) return;
    this._batchesDirty = false;
    while (this.batchGroup.children.length) {
      const m = this.batchGroup.children[0];
      this.batchGroup.remove(m);
      m.dispose();
    }
    this._batchMeshes.clear();

    const buckets = new Map();
    for (const r of this.records) {
      const canBatch = BATCHABLE_PROP_TYPES.has(r.type) && !this.selectedIds.has(r.id) && r.visible !== false;
      if (canBatch) {
        r._batched = true;
        r.mesh.visible = false;
        let arr = buckets.get(r.type);
        if (!arr) buckets.set(r.type, (arr = []));
        arr.push(r);
      } else {
        if (r._batched) {
          r._batched = false;
          r.mesh.visible = r.visible !== false;
        }
      }
    }

    const tmpMat = new THREE.Matrix4();
    const tmpOff = new THREE.Matrix4();
    for (const [type, list] of buckets.entries()) {
      const spec = getBatchableGeoAndMat(type, this.propMats);
      if (!spec || !list.length) continue;
      const im = new THREE.InstancedMesh(spec.geo, spec.mat, list.length);
      im.castShadow = im.receiveShadow = true;
      im.userData.batchType = type;
      const ids = [];
      tmpOff.makeTranslation(0, spec.yOff, 0);
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        r.mesh.updateMatrix();
        tmpMat.copy(r.mesh.matrix).multiply(tmpOff);
        im.setMatrixAt(i, tmpMat);
        ids.push(r.id);
      }
      im.instanceMatrix.needsUpdate = true;
      this.batchGroup.add(im);
      this._batchMeshes.set(type, { mesh: im, ids });
    }
  }

  getActive() {
    if (!this.activeId) return null;
    return this.records.find((r) => r.id === this.activeId) || null;
  }

  getCategoryForType(type) {
    if (type.startsWith('glb:')) return 'Özel Modeller (.glb)';
    return PROP_CATALOG.find((c) => c.id === type)?.cat || 'Diğer';
  }

  getLabelForType(type) {
    if (type.startsWith('glb:')) {
      return this.customModels.find((m) => m.file === type.slice(4))?.label || type.slice(4);
    }
    const key = `prop.${type}`;
    const localized = t(key);
    if (localized !== key) return localized;
    return PROP_CATALOG.find((c) => c.id === type)?.label || type;
  }

  setGridSnap(val) {
    this.gridSnap = Number(val) || 0;
    this.tc.setTranslationSnap(this.gridSnap > 0 ? this.gridSnap : null);
  }

  setAngleSnap(val) {
    this.angleSnap = Number(val) || 0;
    this.tc.setRotationSnap(this.angleSnap > 0 ? (this.angleSnap * Math.PI) / 180 : null);
  }

  setGizmoMode(gm) {
    this.gizmoMode = gm;
    this.tc.setMode(gm);
    this.tc.showX = true;
    this.tc.showY = true;
    this.tc.showZ = true;
  }

  syncGizmoVisibility(editorMode) {
    const r = this.getActive();
    const show = editorMode === 'object' && this.subMode === 'select' && r && !r.locked && r.mesh.visible;
    if (show) {
      this.tc.attach(r.mesh);
      this.tcHelper.visible = true;
    } else {
      this.tc.detach();
      this.tcHelper.visible = false;
    }
    this.updateSelectionHelper(editorMode === 'object');
  }

  updateSelectionHelper(show = true) {
    const r = this.getActive();
    if (show && r && r.mesh.visible) {
      this.selBox.setFromObject(r.mesh);
      this.selBox.visible = true;
    } else {
      this.selBox.visible = false;
    }
  }

  async loadCustomModelsList() {
    try {
      const res = await (await fetch('/api/models')).json();
      this.customModels = res.models || [];
    } catch {
      this.customModels = [];
    }
    return this.customModels;
  }

  syncWorldMeta() {
    this.world.objects = this.records.map((r) => this._snapshotRec(r));
  }

  _bumpNextId(oid) {
    const m = /^o_(\d+)$/.exec(String(oid || ''));
    if (m) {
      const n = parseInt(m[1], 10);
      if (n >= this.nextObjId) this.nextObjId = n + 1;
    }
  }

  async spawn(type, pos, opts = {}) {
    const mesh = await createPropObject(type, this.propMats, this.customModels);
    if (!mesh) return null;
    const x = pos[0], z = pos[2];
    const gy = Math.max(this.world.heightAt(x, z), this.world.waterY);
    mesh.position.set(x, pos[1] ?? gy, z);
    mesh.rotation.set(
      ((opts.rx || 0) * Math.PI) / 180,
      ((opts.ry || 0) * Math.PI) / 180,
      ((opts.rz || 0) * Math.PI) / 180,
    );
    if (Array.isArray(opts.s)) mesh.scale.set(opts.s[0], opts.s[1], opts.s[2]);
    else if (typeof opts.s === 'number') mesh.scale.setScalar(opts.s);
    if (opts.alignNormal) this.alignMeshToNormal(mesh);

    const oid = opts.id || `o_${this.nextObjId++}`;
    this._bumpNextId(oid);
    mesh.userData.oid = oid;
    mesh.visible = opts.visible !== false;
    this.group.add(mesh);
    const rec = {
      id: oid,
      type,
      label: opts.label || this.getLabelForType(type),
      mesh,
      locked: !!opts.locked,
      visible: opts.visible !== false,
      groundSnap: opts.groundSnap !== false,
      _batched: false,
    };
    this.records.push(rec);
    this._batchesDirty = true;
    this.syncWorldMeta();

    if (opts.recordUndo) {
      const snap = this._snapshotRec(rec);
      this.brush.pushCustomAction({
        label: `Obje Ekle (${rec.label})`,
        undo: () => { this._removeInternal([snap.id]); this.syncWorldMeta(); this.renderOutliner(); this.syncUI(); },
        redo: () => { this.spawn(snap.type, snap.p, { ...snap, recordUndo: false, selectIt: true }); },
      });
    }
    if (opts.selectIt) this.select(rec.id, false, false);
    else this.renderOutliner();
    this.onChanged();
    return rec;
  }

  _removeInternal(ids) {
    const idSet = new Set(ids);
    for (let i = this.records.length - 1; i >= 0; i--) {
      const r = this.records[i];
      if (!idSet.has(r.id)) continue;
      if (this.tc.object === r.mesh) { this.tc.detach(); this.tcHelper.visible = false; }
      this.group.remove(r.mesh);
      disposeObject3D(r.mesh);
      this.records.splice(i, 1);
      this.selectedIds.delete(r.id);
      if (this.activeId === r.id) this.activeId = null;
    }
    if (!this.activeId && this.selectedIds.size) {
      this.activeId = [...this.selectedIds][0];
    }
    this._batchesDirty = true;
    this.updateSelectionHelper(false);
  }

  deleteSelected() {
    const ids = [...this.selectedIds];
    if (!ids.length) return 0;
    const snaps = ids.map((id) => this.records.find((r) => r.id === id)).filter(Boolean).map((r) => this._snapshotRec(r));
    if (!snaps.length) return 0;
    this._removeInternal(ids);
    this.syncWorldMeta();
    this.renderOutliner();
    this.syncUI();
    this.brush.pushCustomAction({
      label: `Obje Sil (${snaps.length})`,
      undo: async () => {
        for (const sn of snaps) await this.spawn(sn.type, sn.p, { ...sn, recordUndo: false, selectIt: false });
        if (snaps[0]) this.select(snaps[0].id, false, false);
        this.renderOutliner(); this.syncUI();
      },
      redo: () => {
        this._removeInternal(snaps.map((s) => s.id));
        this.syncWorldMeta(); this.renderOutliner(); this.syncUI();
      },
    });
    this.onChanged();
    return snaps.length;
  }

  copySelected() {
    const snaps = [...this.selectedIds]
      .map((id) => this.records.find((r) => r.id === id))
      .filter(Boolean)
      .map((r) => this._snapshotRec(r));
    if (!snaps.length) return 0;
    this.clipboard = snaps;
    this.onToast(t('toast.objCopied', { n: snaps.length }));
    return snaps.length;
  }

  async pasteClipboard(offset = 10) {
    if (!this.clipboard.length) return 0;
    const created = [];
    this.selectedIds.clear();
    for (const sn of this.clipboard) {
      const rec = await this.spawn(sn.type, [sn.p[0] + offset, null, sn.p[2] + offset], {
        rx: sn.rx, ry: sn.ry, rz: sn.rz, s: sn.s, groundSnap: sn.groundSnap, recordUndo: false, selectIt: false,
      });
      if (rec) {
        created.push(this._snapshotRec(rec));
        this.selectedIds.add(rec.id);
        this.activeId = rec.id;
      }
    }
    if (created.length) {
      this.brush.pushCustomAction({
        label: `Yapıştır (${created.length})`,
        undo: () => { this._removeInternal(created.map((c) => c.id)); this.syncWorldMeta(); this.renderOutliner(); this.syncUI(); },
        redo: async () => { for (const c of created) await this.spawn(c.type, c.p, { ...c, recordUndo: false }); this.renderOutliner(); this.syncUI(); },
      });
      this.renderOutliner();
      this.syncUI();
      this.onToast(t('toast.objPasted', { n: created.length }));
    }
    return created.length;
  }

  async spawnPrefab(prefabId, cx, cz) {
    const pf = PROP_PREFABS.find((p) => p.id === prefabId) || PROP_PREFABS[0];
    if (!pf) return 0;
    const created = [];
    this.selectedIds.clear();
    for (const it of pf.items) {
      const wx = cx + it.dx, wz = cz + it.dz;
      const rec = await this.spawn(it.type, [wx, null, wz], {
        ry: it.ry || 0,
        s: it.s || 1,
        groundSnap: true,
        recordUndo: false,
        selectIt: false,
      });
      if (rec) {
        created.push(this._snapshotRec(rec));
        this.selectedIds.add(rec.id);
        this.activeId = rec.id;
      }
    }
    if (created.length) {
      this.brush.pushCustomAction({
        label: `Prefab (${pf.label})`,
        undo: () => { this._removeInternal(created.map((c) => c.id)); this.syncWorldMeta(); this.renderOutliner(); this.syncUI(); },
        redo: async () => { for (const c of created) await this.spawn(c.type, c.p, { ...c, recordUndo: false }); this.renderOutliner(); this.syncUI(); },
      });
      this.renderOutliner();
      this.syncUI();
      this.onToast(t('toast.prefabPlaced', { label: t('prefab.' + pf.id), n: created.length }));
    }
    return created.length;
  }

  beginScatterStroke() {
    this._scatterActive = true;
    this._scatterAddedSnaps = [];
  }

  endScatterStroke() {
    this._scatterActive = false;
    const snaps = this._scatterAddedSnaps;
    this._scatterAddedSnaps = [];
    if (!snaps.length) return 0;
    this.brush.pushCustomAction({
      label: `Saçma (${snaps.length} obje)`,
      undo: () => {
        this._removeInternal(snaps.map((s) => s.id));
        this._batchesDirty = true;
        this.syncWorldMeta(); this.renderOutliner(); this.syncUI();
      },
      redo: async () => {
        for (const s of snaps) await this.spawn(s.type, s.p, { ...s, recordUndo: false, selectIt: false });
        this._batchesDirty = true;
        this.renderOutliner(); this.syncUI();
      },
    });
    this._batchesDirty = true;
    return snaps.length;
  }

  async scatterAt(cx, cz, radius, dt) {
    this._scatterCd -= dt;
    if (this._scatterCd > 0) return 0;
    this._scatterCd = Math.max(0.06, 0.18 / Math.max(0.25, this.scatterOpts.density));
    const attempts = Math.max(1, Math.round(2 * this.scatterOpts.density));
    const minD2 = this.scatterOpts.spacing * this.scatterOpts.spacing;
    let added = 0;

    for (let i = 0; i < attempts; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * radius;
      const wx = cx + Math.cos(a) * r;
      const wz = cz + Math.sin(a) * r;
      const h = this.world.heightAt(wx, wz);
      if (h < this.world.waterY + 0.25) continue;
      let tooClose = false;
      for (const rec of this.records) {
        if (rec.type !== this.scatterOpts.type) continue;
        const dx = rec.mesh.position.x - wx, dz = rec.mesh.position.z - wz;
        if (dx * dx + dz * dz < minD2) { tooClose = true; break; }
      }
      if (tooClose) continue;
      const sc = this.scatterOpts.minScale + this.rng() * Math.max(0.05, this.scatterOpts.maxScale - this.scatterOpts.minScale);
      const rec = await this.spawn(this.scatterOpts.type, [wx, h - 0.15, wz], {
        ry: this.rng() * 360 - 180,
        s: sc,
        alignNormal: this.scatterOpts.alignNormal,
        groundSnap: true,
        recordUndo: false,
        selectIt: false,
      });
      if (rec && this._scatterActive) this._scatterAddedSnaps.push(this._snapshotRec(rec));
      added++;
    }
    return added;
  }

  alignMeshToNormal(mesh) {
    const x = mesh.position.x, z = mesh.position.z;
    const hL = this.world.heightAt(x - 1.5, z), hR = this.world.heightAt(x + 1.5, z);
    const hU = this.world.heightAt(x, z - 1.5), hD = this.world.heightAt(x, z + 1.5);
    const n = new THREE.Vector3((hL - hR) / 3, 1, (hU - hD) / 3).normalize();
    const ry = mesh.rotation.y;
    const qTilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    mesh.quaternion.copy(qTilt).multiply(qYaw);
  }

  syncGroundInBox(wx0, wz0, wx1, wz1) {
    let any = false;
    for (const r of this.records) {
      if (!r.groundSnap) continue;
      const p = r.mesh.position;
      if (p.x < wx0 || p.x > wx1 || p.z < wz0 || p.z > wz1) continue;
      p.y = Math.max(this.world.heightAt(p.x, p.z), this.world.waterY);
      any = true;
    }
    if (any) {
      this._batchesDirty = true;
      this.syncWorldMeta();
      this.updateSelectionHelper(this.tcHelper.visible);
    }
  }

  select(id, additive = false, focus = false) {
    if (!id) {
      this.selectedIds.clear();
      this.activeId = null;
      this._batchesDirty = true;
      this.tc.detach();
      this.tcHelper.visible = false;
      this.selBox.visible = false;
      this.renderOutliner();
      this.syncUI();
      return;
    }
    if (additive) {
      if (this.selectedIds.has(id)) {
        this.selectedIds.delete(id);
        this.activeId = [...this.selectedIds].pop() || null;
      } else {
        this.selectedIds.add(id);
        this.activeId = id;
      }
    } else {
      this.selectedIds.clear();
      this.selectedIds.add(id);
      this.activeId = id;
    }
    this._batchesDirty = true;
    this.rebuildBatches(true);
    this.renderOutliner();
    this.syncUI();
    const r = this.getActive();
    if (r) {
      this.syncGizmoVisibility('object');
      if (focus) {
        const p = r.mesh.position;
        this.onFocus(new THREE.Vector3(p.x + 28, p.y + 22, p.z + 36), new THREE.Vector3(p.x, p.y + 3, p.z));
      }
    }
  }

  pickObject(clientX, clientY) {
    if (!this.records.length) return null;
    const rect = this.canvas.getBoundingClientRect();
    const ptr = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ptr, this.cam);

    const hits = rc.intersectObjects([...this.group.children, ...this.batchGroup.children], true);
    if (!hits.length) return null;
    const h = hits[0];
    if (h.instanceId !== undefined && h.object.userData?.batchType) {
      const entry = this._batchMeshes.get(h.object.userData.batchType);
      return entry?.ids[h.instanceId] || null;
    }
    let cur = h.object;
    while (cur && !cur.userData.oid) cur = cur.parent;
    return cur?.userData?.oid || null;
  }

  async rebuildFromWorld() {
    this.tc.detach();
    this.tcHelper.visible = false;
    this.selBox.visible = false;
    while (this.group.children.length) {
      const ch = this.group.children[0];
      this.group.remove(ch);
      disposeObject3D(ch);
    }
    this.records.length = 0;
    this.selectedIds.clear();
    this.activeId = null;
    this.nextObjId = 1;

    for (const s of this.world.objects || []) {
      if (s?.type && Array.isArray(s.p)) {
        await this.spawn(s.type, s.p, {
          id: s.id,
          label: s.label,
          rx: s.rx || 0,
          ry: s.ry || 0,
          rz: s.rz || 0,
          s: s.s || [1, 1, 1],
          locked: !!s.locked,
          visible: s.visible !== false,
          groundSnap: s.groundSnap !== false,
          recordUndo: false,
          selectIt: false,
        });
      }
    }
    this.renderOutliner();
    this.syncUI();
  }

  renderOutliner() {
    const list = document.querySelector('#obj-outliner');
    const countEl = document.querySelector('#obj-count');
    if (countEl) countEl.textContent = t('common.countItems', { n: this.records.length });
    if (!list) return;
    list.innerHTML = '';

    const q = this.searchQuery.trim().toLowerCase();
    const cat = this.categoryFilter;
    const filtered = this.records.filter((r) => {
      if (cat !== 'all' && this.getCategoryForType(r.type) !== cat) return false;
      const lbl = this.getLabelForType(r.type);
      if (q && !lbl.toLowerCase().includes(q) && !r.type.toLowerCase().includes(q)) return false;
      return true;
    });

    if (!filtered.length) {
      list.innerHTML = `<div class="mini">${escHtml(this.records.length ? t('obj.noMatch') : t('obj.empty'))}</div>`;
      return;
    }

    for (const r of filtered) {
      const dispLabel = this.getLabelForType(r.type);
      const row = document.createElement('div');
      row.className = `out-item ${this.selectedIds.has(r.id) ? 'aktif' : ''} ${r.mesh.visible ? '' : 'is-hidden'}`;
      row.innerHTML = `
        <span class="out-lbl" title="${escHtml(dispLabel)}">${escHtml(dispLabel)}</span>
        <button class="out-act" data-act="vis" title="${escHtml(t('obj.showHide'))}">${r.mesh.visible ? '👁' : '🚫'}</button>
        <button class="out-act" data-act="lock" title="${escHtml(t('obj.lockUnlock'))}">${r.locked ? '🔒' : '🔓'}</button>
      `;
      row.addEventListener('click', (e) => {
        if (e.target.closest('.out-act')) return;
        this.select(r.id, e.ctrlKey || e.metaKey, false);
      });
      row.querySelector('[data-act="vis"]').onclick = (e) => {
        e.stopPropagation();
        r.visible = !r.visible;
        r.mesh.visible = r.visible;
        this._batchesDirty = true;
        this.syncWorldMeta();
        this.renderOutliner();
        this.syncGizmoVisibility('object');
      };
      row.querySelector('[data-act="lock"]').onclick = (e) => {
        e.stopPropagation();
        r.locked = !r.locked;
        this.syncWorldMeta();
        this.renderOutliner();
        this.syncGizmoVisibility('object');
      };
      list.appendChild(row);
    }
  }

  syncUI() {
    const r = this.getActive();
    const px = document.querySelector('#obj-px');
    const py = document.querySelector('#obj-py');
    const pz = document.querySelector('#obj-pz');
    const ry = document.querySelector('#obj-ry');
    const ryTxt = document.querySelector('#obj-ry-txt');
    const su = document.querySelector('#obj-su');
    const suTxt = document.querySelector('#obj-su-txt');
    const gs = document.querySelector('#obj-ground-snap');
    if (!px) return;
    if (!r) {
      px.value = py.value = pz.value = '';
      ryTxt.textContent = '0°';
      suTxt.textContent = '1.00×';
      if (gs) gs.checked = true;
      return;
    }
    this._syncingUI = true;
    px.value = r.mesh.position.x.toFixed(1);
    py.value = r.mesh.position.y.toFixed(2);
    pz.value = r.mesh.position.z.toFixed(1);
    const deg = normDeg(r.mesh.rotation.y);
    ry.value = deg.toFixed(0);
    ryTxt.textContent = `${deg.toFixed(0)}°`;
    const avg = (r.mesh.scale.x + r.mesh.scale.y + r.mesh.scale.z) / 3;
    su.value = Math.max(0.2, Math.min(4, avg)).toFixed(2);
    suTxt.textContent = `${avg.toFixed(2)}×`;
    if (gs) gs.checked = r.groundSnap !== false;
    this._syncingUI = false;
    this.updateSelectionHelper(this.tcHelper.visible);
  }
}
