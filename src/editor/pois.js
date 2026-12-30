// RPG POI, Waypoint, Zindan & Mob/Boss Spawn Yöneticisi:
// 3B zemin yarıçap halkaları + dikey işaretçi çubukları + yüzen HTML etiketler!
import * as THREE from 'three';
import { escHtml } from './dom.js';
import { t } from './i18n.js';

export const POI_TYPES = [
  { id: 'city',     icon: '🏰', color: '#ffcf6a' },
  { id: 'dungeon',  icon: '🕳', color: '#b678f5' },
  { id: 'waypoint', icon: '✦',  color: '#45d4ff' },
  { id: 'spawn',    icon: '⚔',  color: '#ff784a' },
  { id: 'boss',     icon: '💀', color: '#ff3b5c' },
  { id: 'resource', icon: '⛏',  color: '#55e08a' },
];

export const poiTypeLabel = (id) => {
  const meta = POI_TYPES.find((x) => x.id === id) || POI_TYPES[0];
  return `${meta.icon} ${t('poi.type.' + id)}`;
};

export class PoiManager {
  constructor(world, scene, labelContainer, brush, callbacks = {}) {
    this.world = world;
    this.scene = scene;
    this.labelContainer = labelContainer;
    this.brush = brush;
    this.onFocus = callbacks.onFocus || (() => {});
    this.onChanged = callbacks.onChanged || (() => {});

    this.group = new THREE.Group();
    scene.add(this.group);
    this.markers = new Map();
    this.labelEls = new Map();
    this.selectedId = null;
    this.showMarkers = true;
    this.showLabels = true;
    this.defaultType = 'spawn';
    this.nextId = 1;
    this._projV = new THREE.Vector3();

    this._ringGeo = new THREE.RingGeometry(0.92, 1.0, 48);
    this._ringGeo.rotateX(-Math.PI / 2);
    this._poleGeo = new THREE.CylinderGeometry(0.28, 0.28, 16, 8);
    this._orbGeo = new THREE.OctahedronGeometry(1.5, 0);

    this.rebuildFromWorld();
  }

  getById(id) {
    return (this.world.pois || []).find((p) => p.id === id) || null;
  }

  _metaFor(type) {
    return POI_TYPES.find((t) => t.id === type) || POI_TYPES[0];
  }

  addPoi(x, z, type = this.defaultType, opts = {}) {
    const meta = this._metaFor(type);
    const id = opts.id || `poi_${this.nextId++}`;
    const y = Math.max(this.world.waterY, this.world.heightAt(x, z));
    const poi = {
      id,
      name: opts.name || `${t('poi.type.' + type)} ${this.world.pois.length + 1}`,
      type,
      x, y, z,
      radius: opts.radius ?? (type === 'city' ? 40 : type === 'boss' ? 28 : 18),
      minLvl: opts.minLvl ?? 1,
      maxLvl: opts.maxLvl ?? 10,
      density: opts.density ?? 1,
      notes: opts.notes || '',
    };
    this.world.pois.push(poi);
    this._createVisual(poi);
    this.selectedId = id;
    if (!opts.silent) {
      this.brush.pushCustomAction({
        label: `POI Ekle (${poi.name})`,
        undo: () => { this._removeInternal(poi.id); this.renderList(); this.renderEditor(); this.onChanged(); },
        redo: () => { this.world.pois.push(poi); this._createVisual(poi); this.selectedId = poi.id; this.renderList(); this.renderEditor(); this.onChanged(); },
      });
    }
    this.renderList();
    this.renderEditor();
    this.onChanged();
    return poi;
  }

  _createVisual(poi) {
    const meta = this._metaFor(poi.type);
    const g = new THREE.Group();
    const y = Math.max(this.world.waterY, this.world.heightAt(poi.x, poi.z));
    poi.y = y;
    g.position.set(poi.x, y, poi.z);

    const ringMat = new THREE.MeshBasicMaterial({ color: meta.color, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthTest: false });
    const ring = new THREE.Mesh(this._ringGeo, ringMat);
    ring.scale.setScalar(poi.radius);
    ring.position.y = 0.6;
    ring.renderOrder = 10;

    const poleMat = new THREE.MeshBasicMaterial({ color: meta.color, transparent: true, opacity: 0.5 });
    const pole = new THREE.Mesh(this._poleGeo, poleMat);
    pole.position.y = 8;

    const orbMat = new THREE.MeshBasicMaterial({ color: meta.color });
    const orb = new THREE.Mesh(this._orbGeo, orbMat);
    orb.position.y = 17;

    g.add(ring, pole, orb);
    g.visible = this.showMarkers;
    this.group.add(g);
    this.markers.set(poi.id, { group: g, ring, pole, orb, ringMat, poleMat, orbMat });

    const el = document.createElement('div');
    el.className = 'poi-label';
    el.style.borderColor = meta.color;
    this._updateLabelText(el, poi);
    this.labelContainer.appendChild(el);
    this.labelEls.set(poi.id, el);
  }

  _updateLabelText(el, poi) {
    const meta = this._metaFor(poi.type);
    el.style.borderColor = meta.color;
    const lvl = (poi.type === 'spawn' || poi.type === 'boss' || poi.type === 'dungeon')
      ? ` <small>${escHtml(t('common.lvlShort'))}${poi.minLvl}-${poi.maxLvl}</small>` : '';
    el.innerHTML = `<span>${escHtml(meta.icon)}</span> <b>${escHtml(poi.name)}</b>${lvl}`;
  }

  _syncVisual(poi) {
    const v = this.markers.get(poi.id);
    if (!v) return;
    const meta = this._metaFor(poi.type);
    const y = Math.max(this.world.waterY, this.world.heightAt(poi.x, poi.z));
    poi.y = y;
    v.group.position.set(poi.x, y, poi.z);
    v.ring.scale.setScalar(poi.radius);
    v.ringMat.color.set(meta.color);
    v.poleMat.color.set(meta.color);
    v.orbMat.color.set(meta.color);
    const el = this.labelEls.get(poi.id);
    if (el) this._updateLabelText(el, poi);
  }

  _removeInternal(id) {
    const idx = this.world.pois.findIndex((p) => p.id === id);
    if (idx >= 0) this.world.pois.splice(idx, 1);
    const v = this.markers.get(id);
    if (v) {
      this.group.remove(v.group);
      v.ringMat.dispose(); v.poleMat.dispose(); v.orbMat.dispose();
      this.markers.delete(id);
    }
    const el = this.labelEls.get(id);
    if (el) { el.remove(); this.labelEls.delete(id); }
    if (this.selectedId === id) this.selectedId = this.world.pois[0]?.id || null;
  }

  deletePoi(id) {
    const poi = this.getById(id);
    if (!poi) return false;
    const snap = { ...poi };
    this._removeInternal(id);
    this.brush.pushCustomAction({
      label: `POI Sil (${snap.name})`,
      undo: () => { this.world.pois.push(snap); this._createVisual(snap); this.selectedId = snap.id; this.renderList(); this.renderEditor(); this.onChanged(); },
      redo: () => { this._removeInternal(snap.id); this.renderList(); this.renderEditor(); this.onChanged(); },
    });
    this.renderList();
    this.renderEditor();
    this.onChanged();
    return true;
  }

  syncGroundInBox(wx0, wz0, wx1, wz1) {
    for (const poi of this.world.pois || []) {
      if (poi.x < wx0 || poi.x > wx1 || poi.z < wz0 || poi.z > wz1) continue;
      this._syncVisual(poi);
    }
  }

  setShowMarkers(on) {
    this.showMarkers = on;
    for (const v of this.markers.values()) v.group.visible = on;
  }

  rebuildFromWorld() {
    for (const id of [...this.markers.keys()]) {
      const v = this.markers.get(id);
      this.group.remove(v.group);
      v.ringMat.dispose(); v.poleMat.dispose(); v.orbMat.dispose();
    }
    this.markers.clear();
    for (const el of this.labelEls.values()) el.remove();
    this.labelEls.clear();

    let maxN = 0;
    for (const poi of this.world.pois || []) {
      const m = /^poi_(\d+)$/.exec(String(poi.id || ''));
      if (m) maxN = Math.max(maxN, parseInt(m[1], 10));
      this._createVisual(poi);
    }
    this.nextId = maxN + 1;
    this.selectedId = this.world.pois[0]?.id || null;
    this.renderList();
    this.renderEditor();
  }

  updateLabels(cam, width, height) {
    if (!this.showLabels) {
      this.labelContainer.style.display = 'none';
      return;
    }
    this.labelContainer.style.display = 'block';
    const v = this._projV;
    for (const poi of this.world.pois || []) {
      const el = this.labelEls.get(poi.id);
      if (!el) continue;
      v.set(poi.x, poi.y + 20, poi.z).project(cam);
      if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.15) {
        el.style.opacity = '0';
        continue;
      }
      const sx = (v.x * 0.5 + 0.5) * width;
      const sy = (-v.y * 0.5 + 0.5) * height;
      el.style.opacity = poi.id === this.selectedId ? '1' : '0.86';
      el.style.transform = `translate(-50%, -50%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    }
  }

  renderList() {
    const list = document.querySelector('#poi-list');
    if (!list) return;
    list.innerHTML = '';
    if (!this.world.pois.length) {
      list.innerHTML = `<div class="mini">${escHtml(t('poi.empty'))}</div>`;
      return;
    }
    for (const p of this.world.pois) {
      const meta = this._metaFor(p.type);
      const row = document.createElement('div');
      row.className = `reg-item ${p.id === this.selectedId ? 'aktif' : ''}`;
      row.innerHTML = `<span class="reg-dot" style="background:${meta.color}"></span><b>${escHtml(p.name)}</b><small>${p.radius}m</small>`;
      row.onclick = () => {
        this.selectedId = p.id;
        this.renderList();
        this.renderEditor();
      };
      list.appendChild(row);
    }
  }

  renderEditor() {
    const box = document.querySelector('#poi-editor');
    if (!box) return;
    const p = this.getById(this.selectedId);
    if (!p) {
      box.innerHTML = `<div class="mini">${escHtml(t('poi.selectTip'))}</div>`;
      return;
    }
    const opts = POI_TYPES.map((tp) => `<option value="${tp.id}" ${tp.id === p.type ? 'selected' : ''}>${escHtml(poiTypeLabel(tp.id))}</option>`).join('');
    box.innerHTML = `
      <div class="num-f"><label>${escHtml(t('poi.name'))}</label><input id="pe-name" type="text" value="${escHtml(p.name)}"></div>
      <div class="num-f"><label>${escHtml(t('poi.kind'))}</label><select id="pe-type">${opts}</select></div>
      <div class="row-3">
        <div class="num-f"><label>${escHtml(t('poi.radius'))}</label><input id="pe-rad" type="number" min="4" max="200" value="${p.radius}"></div>
        <div class="num-f"><label>${escHtml(t('poi.minLvl'))}</label><input id="pe-min" type="number" min="1" max="100" value="${p.minLvl}"></div>
        <div class="num-f"><label>${escHtml(t('poi.maxLvl'))}</label><input id="pe-max" type="number" min="1" max="100" value="${p.maxLvl}"></div>
      </div>
      <div class="num-f"><label>${escHtml(t('poi.density'))}</label><input id="pe-den" type="number" min="0" max="100" step="0.5" value="${p.density}"></div>
      <div class="num-f"><label>${escHtml(t('poi.notes'))}</label><textarea id="pe-notes" rows="2" placeholder="${escHtml(t('poi.notesPh'))}">${escHtml(p.notes || '')}</textarea></div>
      <div class="row-2">
        <button id="pe-focus">${escHtml(t('common.focus'))}</button>
        <button id="pe-del" class="danger">${escHtml(t('common.delete'))}</button>
      </div>
    `;
    box.querySelector('#pe-name').oninput = (e) => { p.name = e.target.value; this._syncVisual(p); this.renderList(); this.onChanged(); };
    box.querySelector('#pe-type').onchange = (e) => { p.type = e.target.value; this._syncVisual(p); this.renderList(); this.onChanged(); };
    box.querySelector('#pe-rad').oninput = (e) => { p.radius = Math.max(4, +e.target.value || 18); this._syncVisual(p); this.renderList(); this.onChanged(); };
    box.querySelector('#pe-min').oninput = (e) => { p.minLvl = +e.target.value || 1; this._syncVisual(p); };
    box.querySelector('#pe-max').oninput = (e) => { p.maxLvl = +e.target.value || 10; this._syncVisual(p); };
    box.querySelector('#pe-den').oninput = (e) => { p.density = Math.max(0, +e.target.value || 1); };
    box.querySelector('#pe-notes').oninput = (e) => { p.notes = e.target.value; };
    box.querySelector('#pe-focus').onclick = () => {
      this.onFocus(new THREE.Vector3(p.x + 42, p.y + 34, p.z + 48), new THREE.Vector3(p.x, p.y + 4, p.z));
    };
    box.querySelector('#pe-del').onclick = () => this.deletePoi(p.id);
  }
}
