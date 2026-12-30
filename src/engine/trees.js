// Adem Ağaç Sistemi: EZ-Tree + 8 yönlü impostorlar + CANLI fırça ekleme/silme/yükseklik senkronu!
import * as THREE from 'three';
import { Tree } from '../../node_modules/@dgreenheck/ez-tree/src/lib/index.js';
import { U, HALF, patch, GLSL_COMMON } from './shared.js';
import { treeAtlas } from './textures.js';
import { makeRng } from './rng.js';

export const TREE_SPECIES = [
  { id: 'mixed', label: 'Karışık Doğa' },
  { id: 0, label: 'Meşe' },
  { id: 1, label: 'Huş' },
  { id: 2, label: 'Çam' },
  { id: 3, label: 'Kavak' },
  { id: 4, label: 'Sakura / Meyve' },
  { id: 5, label: 'Çalı' },
];

const KINDS = [
  { sp: 0, p: 'Oak Medium', seed: 11, h: 12.5, card: 2.0, keep: 0.33, at: 'oak' },
  { sp: 0, p: 'Oak Medium', seed: 77, h: 14, card: 2.0, keep: 0.33, at: 'oak' },
  { sp: 1, p: 'Aspen Medium', seed: 5, h: 13, card: 1.9, keep: 0.4, at: 'birch' },
  { sp: 2, p: 'Pine Medium', seed: 3, h: 16, card: 1.55, keep: 0.6, at: 'pine' },
  { sp: 2, p: 'Pine Medium', seed: 21, h: 19, card: 1.55, keep: 0.6, at: 'pine' },
  { sp: 3, p: 'Aspen Medium', seed: 9, h: 17, card: 1.9, keep: 0.4, at: 'poplar', squeeze: 0.42 },
  { sp: 4, p: 'Ash Small', seed: 4, h: 6.5, card: 1.9, keep: 0.4, at: 'fruit' },
  { sp: 5, p: 'Bush 1', seed: 2, h: 2.1, card: 1.7, keep: 0.5, at: 'bush' },
];

const PAL = {
  oak: ['#8fb53a', '#5f8f2c', '#c9702a', '#d99a35'],
  birch: ['#9dbb4c', '#789a40', '#e6b434', '#efcf52'],
  pine: ['#44713a', '#3c6a38', '#3f6636', '#476b35'],
  poplar: ['#97b24e', '#6f943e', '#e2b93a', '#d6cf4c'],
  fruit: ['#f08ba4', '#d87c9a', '#d8622c', '#e59a3a'],
  bush: ['#8db046', '#648f34', '#b5552c', '#c79a3c'],
};
const ATL = [8, 2];
const MAX_PER_KIND = 4096;

const VERT_PARS = `attribute vec4 aL; varying vec4 vL; varying vec2 vT; varying float vH; varying float vFade; varying vec3 vEw; uniform vec4 uRange;`;
const VERT = `vL=aL; vT=uv; { vec3 ip=(modelMatrix*instanceMatrix[3]).xyz; vH=h21(floor(ip.xz*7.0)); float ds=distance(ip.xz,uCam.xz);
  vFade=smoothstep(uRange.x,uRange.y,ds)*(1.0-smoothstep(uRange.z,uRange.w,ds)); if(uRange.y<=0.0) vFade=1.0-smoothstep(uRange.z,uRange.w,ds);
  float ph=ip.x*0.31+ip.z*0.27; float gust=0.5+0.5*sin(uTime*0.7+ip.x*0.03+ip.z*0.02); vec2 sw=vec2(sin(uTime*1.1+ph),cos(uTime*0.9+ph*1.3))*0.012*position.y*(0.4+gust); transformed.xz+=sw*uWind*smoothstep(0.0,6.0,position.y);
  transformed+=vec3(sin(uTime*3.1+position.y*2.0+aL.y*20.0),sin(uTime*2.6+position.x*2.0+aL.y*9.0),cos(uTime*2.9+position.z*2.0))*0.05*aL.z*uWind*(0.5+gust); if(vFade<=0.0) transformed=vec3(0.0,-1e4,0.0); vEw=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz-uCam; }`;
const FRAG_PARS = `varying vec4 vL; varying vec2 vT; varying float vH; varying float vFade; varying vec3 vEw; uniform sampler2D tAt,tAl; uniform vec3 uTA,uTB; uniform vec2 uEver;
  float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }
  void leafCut(){ if(vFade<0.999&&ign(gl_FragCoord.xy)>vFade) discard; if(vL.x>0.5){ if(vL.y>max(uLeaf,uEver.x)) discard; vec2 q=vT*512.0; float lod=max(0.0,0.5*log2(max(dot(dFdx(q),dFdx(q)),dot(dFdy(q),dFdy(q))))); float a=texture(tAl,vT).r*(1.0+lod*0.22)*(1.0-smoothstep(0.47,0.6,length(vT*vec2(2.0,1.0)-0.5))); if(a<0.42) discard; } }
  vec3 leafTint(float h, float r){ vec3 c=mix(uTA,uTB,clamp(h*0.8+r*0.35-0.1,0.0,1.0)); return c*(0.86+0.28*h); }`;

function geoFor(k) {
  const t = new Tree();
  t.loadPreset(k.p);
  t.options.seed = k.seed * 1013;
  const o = t.options;
  o.leaves.count = Math.max(1, Math.round(o.leaves.count * k.keep));
  o.leaves.size *= k.card;
  t.generate();
  const mk = (lg, bg, bKeep, lStep, lScale) => {
    const lp = lg.attributes.position.array, bp = bg.attributes.position.array, bi = bg.index.array;
    const box = new THREE.Box3().setFromBufferAttribute(lg.attributes.position);
    const top = box.max.y, S = k.h / top, sq = k.squeeze || 1;
    const c = box.getCenter(new THREE.Vector3()).multiplyScalar(S);
    const ext = box.getSize(new THREE.Vector3()).multiplyScalar(S / 2);
    c.x *= sq; c.z *= sq; ext.x *= sq; ext.z *= sq;
    const P = [], NN = [], T = [], L = [], I = [], map = new Map();
    const nb = Math.floor((bi.length / 3) * bKeep) * 3;
    const bn = bg.attributes.normal.array, bu = bg.attributes.uv.array;
    for (let i = 0; i < nb; i++) {
      const v = bi[i];
      let q = map.get(v);
      if (q === undefined) {
        q = P.length / 3;
        map.set(v, q);
        const y = bp[v * 3 + 1] * S;
        P.push(bp[v * 3] * S * sq, y, bp[v * 3 + 2] * S * sq);
        NN.push(bn[v * 3] * 127, bn[v * 3 + 1] * 127, bn[v * 3 + 2] * 127);
        T.push(0.502 + bu[v * 2] * 0.496, 0.004 + bu[v * 2 + 1] * 0.99);
        L.push(0, 0, 0, 0.55 + 0.45 * Math.min(1, Math.max(0, 1 - (y - c.y + ext.y) / ext.y)));
      }
      I.push(q);
    }
    const nq = lp.length / 12;
    for (let q = 0; q < nq; q++) {
      const card = Math.floor(q / 2);
      if (card % lStep !== 0) continue;
      const rd = makeRng(card * 31 + 7)(), base = P.length / 3;
      let mx = 0, my = 0, mz = 0;
      for (let v = 0; v < 4; v++) {
        mx += lp[q * 12 + v * 3] / 4;
        my += lp[q * 12 + v * 3 + 1] / 4;
        mz += lp[q * 12 + v * 3 + 2] / 4;
      }
      for (let v = 0; v < 4; v++) {
        const yc = my * S, tp = k.sp === 2 ? 1.32 - 1.05 * Math.min(1, Math.max(0, yc / k.h)) : 1;
        let x = (mx + (lp[q * 12 + v * 3] - mx) * lScale) * S;
        let y = (my + (lp[q * 12 + v * 3 + 1] - my) * lScale) * S;
        let z = (mz + (lp[q * 12 + v * 3 + 2] - mz) * lScale) * S;
        x *= tp; z *= tp;
        P.push(x * sq, y, z * sq);
        const nx = (x * sq - c.x) / ext.x, ny = (y - c.y) / ext.y + (k.sp === 2 ? 0.35 : 0.3), nz = (z * sq - c.z) / ext.z;
        const rr = Math.hypot(nx, ny - 0.3, nz), l = Math.hypot(nx, ny, nz) || 1;
        NN.push((nx / l) * 127, (ny / l) * 127, (nz / l) * 127);
        T.push([0.003, 0.003, 0.497, 0.497][v], [0.005, 0.995, 0.995, 0.005][v]);
        L.push(1, rd, 1, Math.min(1, 0.36 + 0.55 * rr + (0.18 * (y - c.y)) / ext.y));
      }
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(NN), 3, true));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
    g.setAttribute('aL', new THREE.Float32BufferAttribute(L, 4));
    g.setIndex(I);
    return g;
  };
  const lg = t.leavesMesh.geometry, bg = t.branchesMesh.geometry;
  const nc = lg.attributes.position.count / 8, nt = bg.index.count / 3;
  const lod = (cards, tris) => {
    const st = Math.max(1, Math.round(nc / cards));
    return mk(lg, bg, Math.min(1, tris / nt), st, Math.min(2.6, Math.pow(st, 0.42)));
  };
  return [lod(2600, 4800), lod(380, 620)];
}

export class Trees {
  static cam = { value: new THREE.Vector3() };

  constructor(world, scene, im, renderer, q) {
    this.world = world;
    this.scene = scene;
    this.q = q;
    this.last = new THREE.Vector3(1e9, 0, 0);
    this.cell = 48;
    this.grid = new Map();
    this.kinds = [];
    this.kindIndicesBySp = new Map();
    KINDS.forEach((k, i) => {
      if (!this.kindIndicesBySp.has(k.sp)) this.kindIndicesBySp.set(k.sp, []);
      this.kindIndicesBySp.get(k.sp).push(i);
    });

    const at = {
      oak: treeAtlas(im.leaf_oak, im.bark_oak, 11, 0.9),
      birch: treeAtlas(im.leaf_aspen, im.bark_birch, 13, 1.0),
      pine: treeAtlas(im.leaf_pine, im.bark_pine, 7, 0.75, 0.52),
      fruit: treeAtlas(im.leaf_ash, im.bark_oak, 14, 0.95),
    };
    at.poplar = at.birch;
    at.bush = at.fruit;

    this.pal = {};
    for (const k in PAL) {
      this.pal[k] = {
        uTA: { value: new THREE.Color() },
        uTB: { value: new THREE.Color() },
        cols: PAL[k].map((c) => new THREE.Color(c).multiplyScalar(k === 'pine' ? 2.1 : 2.2)),
      };
    }

    KINDS.forEach((k) => {
      const geo = geoFor(k), P = this.pal[k.at];
      const uni = {
        tAt: { value: at[k.at].color },
        tAl: { value: at[k.at].alpha },
        uTA: P.uTA,
        uTB: P.uTB,
        uEver: { value: new THREE.Vector2(k.sp === 2 ? 1 : 0, k.sp === 4 ? 1 : 0) },
        uCam: Trees.cam,
      };
      const o = { kind: k, geo, uni, list: [], near: [], cap: MAX_PER_KIND };
      for (let l = 0; l < 2; l++) {
        const range = { value: new THREE.Vector4() }, u = { ...uni, uRange: range };
        const m = patch(new THREE.MeshLambertMaterial({ side: 2 }), {
          key: 'wme-tree',
          uniforms: u,
          translucent: 0.55,
          snowMul: '(vL.x>0.5?0.7*uEver.x:0.5)',
          vpars: 'uniform vec3 uCam;' + VERT_PARS,
          vert: VERT,
          pars: FRAG_PARS,
          frag: `leafCut(); vec4 tx=texture(tAt,vT); if(vL.x>0.5){ diffuseColor.rgb=leafTint(vH,vL.y)*tx.r*vL.w; } else diffuseColor.rgb=tx.rgb*vL.w*0.9;`,
          normal: 'float faceDirection=1.0; vec3 normal=normalize(vNormal); if(vL.x<0.5&&!gl_FrontFacing) normal=-normal; vec3 nonPerturbedNormal=normal;',
        });
        const dm = new THREE.MeshDepthMaterial({ side: 2 });
        dm.onBeforeCompile = (s) => {
          Object.assign(s.uniforms, U, u);
          s.vertexShader = s.vertexShader
            .replace('#include <common>', '#include <common>\n' + GLSL_COMMON + 'uniform vec3 uCam;' + VERT_PARS)
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 normal=vec3(0.0);' + VERT);
          s.fragmentShader = s.fragmentShader
            .replace('#include <common>', '#include <common>\n' + GLSL_COMMON + FRAG_PARS)
            .replace('#include <map_fragment>', 'leafCut();');
        };
        dm.customProgramCacheKey = () => 'wme-treeD';
        o.near.push({ range, m, dm, mesh: null });
      }
      this.kinds.push(o);
    });

    this.bake(renderer);
    this.initImpostors(scene);
    this.setQuality(q);
    this.rebuildFromWorld();
  }

  _gridKey(x, z) { return Math.floor(x / this.cell) * 10000 + Math.floor(z / this.cell); }

  _pickKindIndex(sp, id) {
    const arr = this.kindIndicesBySp.get(sp) || this.kindIndicesBySp.get(0);
    return arr[Math.abs(id) % arr.length];
  }

  _writeImpostorSlot(o, slot, t) {
    const iP = o.imp.geometry.attributes.iP;
    const iR = o.imp.geometry.attributes.iR;
    const visibleScale = t.alive && t.y >= this.world.waterY - 0.1 ? t.s : 0;
    iP.setXYZW(slot, t.x, t.y, t.z, visibleScale);
    iR.setX(slot, t.rot);
  }

  rebuildFromWorld() {
    this.grid.clear();
    for (const o of this.kinds) o.list.length = 0;

    for (let i = 0; i < this.world.trees.length; i++) {
      const t = this.world.trees[i];
      if (t.id === undefined) t.id = i;
      t.y = this.world.heightAt(t.x, t.z) - 0.12;
      t.k = this._pickKindIndex(t.sp, t.id);
      const o = this.kinds[t.k];
      if (o.list.length >= MAX_PER_KIND) continue;
      t._slot = o.list.length;
      o.list.push(t);
      const gk = this._gridKey(t.x, t.z);
      let bucket = this.grid.get(gk);
      if (!bucket) this.grid.set(gk, (bucket = []));
      bucket.push(t);
    }
    for (const o of this.kinds) {
      for (let i = 0; i < o.list.length; i++) this._writeImpostorSlot(o, i, o.list[i]);
      o.imp.geometry.instanceCount = o.list.length;
      o.imp.geometry.attributes.iP.needsUpdate = true;
      o.imp.geometry.attributes.iR.needsUpdate = true;
    }
    this.last.set(1e9, 0, 0);
  }

  addTree(x, z, sp, scale = 1.0, rot = 0) {
    const h = this.world.heightAt(x, z);
    if (h < this.world.waterY + 0.35) return null;
    const id = this.world.trees.length;
    const k = this._pickKindIndex(sp, id);
    const o = this.kinds[k];
    if (o.list.length >= MAX_PER_KIND) return null;
    const t = { id, x, y: h - 0.12, z, sp, s: scale, rot, alive: true, k, _slot: o.list.length };
    this.world.trees.push(t);
    o.list.push(t);
    const gk = this._gridKey(x, z);
    let bucket = this.grid.get(gk);
    if (!bucket) this.grid.set(gk, (bucket = []));
    bucket.push(t);
    this._writeImpostorSlot(o, t._slot, t);
    o.imp.geometry.instanceCount = o.list.length;
    o.imp.geometry.attributes.iP.needsUpdate = true;
    o.imp.geometry.attributes.iR.needsUpdate = true;
    this.last.set(1e9, 0, 0);
    return t;
  }

  hasNear(x, z, minDist) {
    const r = minDist, c = this.cell, md2 = r * r;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) {
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const list = this.grid.get(i * 10000 + j);
        if (!list) continue;
        for (const t of list) {
          if (!t.alive) continue;
          const dx = t.x - x, dz = t.z - z;
          if (dx * dx + dz * dz < md2) return true;
        }
      }
    }
    return false;
  }

  removeInRadius(cx, cz, radius) {
    const r2 = radius * radius, c = this.cell, removedIds = [];
    const dirtyKinds = new Set();
    for (let i = Math.floor((cx - radius) / c); i <= Math.floor((cx + radius) / c); i++) {
      for (let j = Math.floor((cz - radius) / c); j <= Math.floor((cz + radius) / c); j++) {
        const list = this.grid.get(i * 10000 + j);
        if (!list) continue;
        for (const t of list) {
          if (!t.alive) continue;
          const dx = t.x - cx, dz = t.z - cz;
          if (dx * dx + dz * dz <= r2) {
            t.alive = false;
            removedIds.push(t.id);
            const o = this.kinds[t.k];
            this._writeImpostorSlot(o, t._slot, t);
            dirtyKinds.add(o);
          }
        }
      }
    }
    if (dirtyKinds.size) {
      for (const o of dirtyKinds) o.imp.geometry.attributes.iP.needsUpdate = true;
      this.last.set(1e9, 0, 0);
    }
    return removedIds;
  }

  restoreTrees(ids) {
    const dirtyKinds = new Set();
    for (const id of ids) {
      const t = this.world.trees[id];
      if (!t || t._slot === undefined) continue;
      t.alive = true;
      t.y = this.world.heightAt(t.x, t.z) - 0.12;
      const o = this.kinds[t.k];
      this._writeImpostorSlot(o, t._slot, t);
      dirtyKinds.add(o);
    }
    for (const o of dirtyKinds) o.imp.geometry.attributes.iP.needsUpdate = true;
    this.last.set(1e9, 0, 0);
  }

  hideTrees(ids) {
    const dirtyKinds = new Set();
    for (const id of ids) {
      const t = this.world.trees[id];
      if (!t || t._slot === undefined) continue;
      t.alive = false;
      const o = this.kinds[t.k];
      this._writeImpostorSlot(o, t._slot, t);
      dirtyKinds.add(o);
    }
    for (const o of dirtyKinds) o.imp.geometry.attributes.iP.needsUpdate = true;
    this.last.set(1e9, 0, 0);
  }

  syncHeightsInBox(wx0, wz0, wx1, wz1) {
    const c = this.cell, dirtyKinds = new Set();
    for (let i = Math.floor(wx0 / c); i <= Math.floor(wx1 / c); i++) {
      for (let j = Math.floor(wz0 / c); j <= Math.floor(wz1 / c); j++) {
        const list = this.grid.get(i * 10000 + j);
        if (!list) continue;
        for (const t of list) {
          if (t.x < wx0 || t.x > wx1 || t.z < wz0 || t.z > wz1) continue;
          t.y = this.world.heightAt(t.x, t.z) - 0.12;
          const o = this.kinds[t.k];
          this._writeImpostorSlot(o, t._slot, t);
          dirtyKinds.add(o);
        }
      }
    }
    if (dirtyKinds.size) {
      for (const o of dirtyKinds) o.imp.geometry.attributes.iP.needsUpdate = true;
      this.last.set(1e9, 0, 0);
    }
  }

  syncWaterLevel() {
    for (const o of this.kinds) {
      for (let i = 0; i < o.list.length; i++) this._writeImpostorSlot(o, i, o.list[i]);
      o.imp.geometry.attributes.iP.needsUpdate = true;
    }
    this.last.set(1e9, 0, 0);
  }

  aliveCount() {
    let n = 0;
    for (const t of this.world.trees) if (t.alive && t.y >= this.world.waterY - 0.1) n++;
    return n;
  }

  setQuality(q) {
    this.d0 = q.tree0;
    this.d1 = q.tree1;
    const caps = [q.cap0, q.cap1];
    for (const o of this.kinds) {
      o.near.forEach((n, l) => {
        if (n.mesh) { this.scene.remove(n.mesh); n.mesh.dispose(); }
        const c = caps[l];
        n.mesh = new THREE.InstancedMesh(o.geo[l], n.m, c);
        n.mesh.customDepthMaterial = n.dm;
        n.mesh.castShadow = l === 0 || q.shadow > 1024;
        n.mesh.receiveShadow = true;
        n.mesh.frustumCulled = false;
        n.mesh.count = 0;
        n.cap = c;
        this.scene.add(n.mesh);
        n.range.value.set(l ? this.d0 - 6 : -1, l ? this.d0 : 0, l ? this.d1 - 14 : this.d0 - 6, l ? this.d1 : this.d0);
      });
      o.iu.uRange.value.set(this.d1 - 14, this.d1, 1e6, 2e6);
    }
    this.last.set(1e9, 0, 0);
  }

  bake(R) {
    const N = 144, [az, el] = ATL;
    for (const o of this.kinds) {
      const g = o.geo[0];
      g.computeBoundingBox();
      const b = g.boundingBox, hy = Math.max(b.max.y, 0.1);
      const rad = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z) * 1.02;
      o.size = [rad * 2, hy * 1.04];
      const rt = new THREE.WebGLRenderTarget(N * az, N * el, {
        count: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4,
      });
      const m = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, side: 2,
        uniforms: { tAt: o.uni.tAt, tAl: o.uni.tAl },
        vertexShader: 'in vec4 aL; out vec4 vL; out vec2 vT; out vec3 vN; void main(){ vL=aL; vT=uv; vN=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }',
        fragmentShader: 'layout(location=0) out vec4 a; layout(location=1) out vec4 b; in vec4 vL; in vec2 vT; in vec3 vN; uniform sampler2D tAt,tAl; void main(){ if(vL.x>0.5&&texture(tAl,vT).r<0.35) discard; vec4 t=texture(tAt,vT); float l=vL.x>0.5?t.r:dot(t.rgb,vec3(0.333)); a=vec4(sqrt(l),vL.w,vL.x,1.0); b=vec4(normalize(vN)*0.5+0.5,vL.x>0.5?vL.y:0.0); }',
      });
      const s = new THREE.Scene();
      const msh = new THREE.Mesh(g, m);
      msh.frustumCulled = false;
      s.add(msh);
      const cam = new THREE.OrthographicCamera(-rad, rad, hy * 0.52, -hy * 0.52, 0.1, 400);
      const cc = new THREE.Color();
      R.getClearColor(cc);
      const ca = R.getClearAlpha();
      R.setClearColor(0x556b2f, 0);
      R.setRenderTarget(rt);
      R.clear();
      R.autoClear = false;
      for (let e = 0; e < el; e++) for (let i = 0; i < az; i++) {
        const a = (i / az) * 6.283185, E = e ? 0.7 : 0.05;
        cam.position.set(Math.sin(a) * Math.cos(E) * 100, hy / 2 + Math.sin(E) * 100, Math.cos(a) * Math.cos(E) * 100);
        cam.lookAt(0, hy / 2, 0);
        rt.viewport.set(i * N, e * N, N, N);
        rt.scissor.set(i * N, e * N, N, N);
        rt.scissorTest = true;
        R.setRenderTarget(rt);
        R.render(s, cam);
      }
      R.autoClear = true;
      R.setRenderTarget(null);
      R.setClearColor(cc, ca);
      o.rt = rt;
      m.dispose();
    }
  }

  initImpostors(scene) {
    for (const o of this.kinds) {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute('iP', new THREE.InstancedBufferAttribute(new Float32Array(MAX_PER_KIND * 4), 4));
      g.setAttribute('iR', new THREE.InstancedBufferAttribute(new Float32Array(MAX_PER_KIND), 1));
      g.instanceCount = 0;
      o.iu = { ...o.uni, uRange: { value: new THREE.Vector4() }, tA: { value: o.rt.textures[0] }, tB: { value: o.rt.textures[1] }, uSize: { value: new THREE.Vector2(...o.size) } };
      const m = patch(new THREE.MeshLambertMaterial({ side: 2 }), {
        key: 'wme-imp',
        uniforms: o.iu,
        translucent: 0.4,
        snow: false,
        vpars: 'uniform vec3 uCam; uniform vec2 uSize; uniform vec4 uRange; attribute vec4 iP; attribute float iR; varying vec2 vI; varying float vH,vFade,vRo;',
        vert: `{ float ds=distance(iP.xz,uCam.xz); vFade=smoothstep(uRange.x,uRange.y,ds); vH=h21(floor(iP.xz*7.0)); vRo=iR; vec3 c=iP.xyz+vec3(0.0,uSize.y*0.5*iP.w,0.0); vec3 v=normalize(uCam-c); vec3 rt=normalize(vec3(v.z,0.0,-v.x)+vec3(1e-5,0.0,0.0)); float el=v.y>0.38?1.0:0.0; vec3 up=normalize(cross(v,rt)); if(el<0.5) up=normalize(mix(vec3(0.0,1.0,0.0),up,0.3));
          transformed=c+(rt*position.x*uSize.x+up*position.y*uSize.y)*iP.w; float az=atan(v.x,v.z)-iR; float k=mod(floor(az/6.283185*8.0+0.5)+16.0,8.0); vI=vec2((k+0.5+position.x*0.985)/8.0,(el+0.5+position.y*0.985)/2.0); if(vFade<=0.0||iP.w<=0.0) transformed=vec3(0.0,-1e4,0.0); }`,
        pars: 'varying vec2 vI; varying float vH,vFade,vRo; uniform sampler2D tA,tB; uniform vec3 uTA,uTB; uniform vec2 uEver; vec4 iB_; float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715)))); }',
        frag: `if(vFade<0.999&&ign(gl_FragCoord.xy)<1.0-vFade) discard; vec4 A=texture(tA,vI); iB_=texture(tB,vI); if(A.a<0.42) discard; A.rgb/=A.a; iB_.rgb/=A.a; iB_.a/=A.a; if(A.b>0.5&&iB_.a>max(uLeaf,uEver.x)) discard; float l=A.r*A.r; vec3 lf=mix(uTA,uTB,clamp(vH*0.8+iB_.a*0.35-0.1,0.0,1.0))*(0.86+0.28*vH)*l*A.g; diffuseColor.rgb=mix(vec3(l)*vec3(0.9,0.78,0.62)*A.g,lf,step(0.5,A.b)); { vec3 n0=iB_.rgb*2.0-1.0; diffuseColor.rgb=mix(diffuseColor.rgb*(1.0-uWet*0.3),vec3(0.82,0.87,0.95),uSnow*0.5*smoothstep(0.35,0.8,n0.y)); }`,
        normal: 'float faceDirection=1.0; vec3 n0_=normalize(iB_.rgb*2.0-1.0); float cR=cos(vRo),sR=sin(vRo); vec3 normal=normalize((viewMatrix*vec4(n0_.x*cR+n0_.z*sR,n0_.y,-n0_.x*sR+n0_.z*cR,0.0)).xyz); vec3 nonPerturbedNormal=normal;',
      });
      o.imp = new THREE.Mesh(g, m);
      o.imp.frustumCulled = false;
      scene.add(o.imp);
    }
  }

  season(s) {
    for (const p of Object.values(this.pal)) {
      const c = p.cols;
      p.uTA.value.setRGB(0, 0, 0);
      p.uTB.value.setRGB(0, 0, 0);
      const add = (t, a, w) => { t.r += a.r * w; t.g += a.g * w; t.b += a.b * w; };
      add(p.uTA.value, c[0], s[0]);
      add(p.uTA.value, c[1], s[1]);
      add(p.uTA.value, c[2], s[2] + s[3]);
      add(p.uTB.value, c[0], s[0] * 1.12);
      add(p.uTB.value, c[1], s[1] * 1.28);
      add(p.uTB.value, c[3], s[2] + s[3]);
    }
  }

  update(cam) {
    Trees.cam.value.copy(cam);
    if (this.last.distanceToSquared(cam) < 25) return;
    this.last.copy(cam);
    const R = this.d1 + 8, c = this.cell;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    const S = new THREE.Vector3(), P = new THREE.Vector3();
    for (const o of this.kinds) for (const n of o.near) n.mesh.count = 0;

    const found = [];
    for (let i = Math.floor((cam.x - R) / c); i <= Math.floor((cam.x + R) / c); i++) {
      for (let j = Math.floor((cam.z - R) / c); j <= Math.floor((cam.z + R) / c); j++) {
        const list = this.grid.get(i * 10000 + j);
        if (!list) continue;
        for (const t of list) {
          if (!t.alive || t.y < this.world.waterY - 0.1) continue;
          const d = Math.hypot(t.x - cam.x, t.z - cam.z);
          if (d < R) found.push([d, t]);
        }
      }
    }
    found.sort((a, b) => a[0] - b[0]);
    for (const [d, t] of found) {
      const o = this.kinds[t.k];
      M.compose(P.set(t.x, t.y, t.z), Q.setFromAxisAngle(Y, t.rot), S.setScalar(t.s));
      if (d < this.d0 + 6 && o.near[0].mesh.count < o.near[0].cap) o.near[0].mesh.setMatrixAt(o.near[0].mesh.count++, M);
      if (d > this.d0 - 13 && o.near[1].mesh.count < o.near[1].cap) o.near[1].mesh.setMatrixAt(o.near[1].mesh.count++, M);
    }
    for (const o of this.kinds) for (const n of o.near) {
      n.mesh.visible = n.mesh.count > 0;
      n.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
