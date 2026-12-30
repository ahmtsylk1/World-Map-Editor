// Adem Terrain: LOD parçaları + 10 boyanabilir biyom/iklim + parlayan lav + canlı bölge sınırı/overlay!
import * as THREE from 'three';
import { SIZE, HALF, N, MAP_RES, U, patch } from './shared.js';

const CH = 96;
const NC = SIZE / CH;

export class Terrain {
  constructor(world, scene, renderer = null) {
    this.world = world;
    this.scene = scene;
    this.renderer = renderer;
    this.group = new THREE.Group();
    scene.add(this.group);
    this._pendingSurfBox = null;
    this._pendingNormalBox = null;

    this.hTex = new THREE.DataTexture(world.heights, N, N, THREE.RedFormat, THREE.FloatType);
    this.hTex.needsUpdate = true;

    this.nData = new Uint8Array(N * N * 4);
    this.recomputeBlur();
    this.normals(0, 0, N - 1, N - 1);
    this.nTex = new THREE.DataTexture(this.nData, N, N);
    this.nTex.minFilter = THREE.LinearMipmapLinearFilter;
    this.nTex.magFilter = THREE.LinearFilter;
    this.nTex.generateMipmaps = true;
    this.nTex.anisotropy = 4;
    this.nTex.needsUpdate = true;

    const mkSurf = (d) => {
      const t = new THREE.DataTexture(d, SIZE, SIZE);
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 8;
      t.needsUpdate = true;
      return t;
    };
    const mkBiome = (d) => {
      const t = new THREE.DataTexture(d, MAP_RES, MAP_RES);
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      t.needsUpdate = true;
      return t;
    };
    const regTex = new THREE.DataTexture(world.regionMap, MAP_RES, MAP_RES, THREE.RedFormat, THREE.UnsignedByteType);
    regTex.minFilter = THREE.NearestFilter;
    regTex.magFilter = THREE.NearestFilter;
    regTex.wrapS = regTex.wrapT = THREE.ClampToEdgeWrapping;
    regTex.needsUpdate = true;

    this.regionPalData = new Uint8Array(256 * 4);
    this.regionPalTex = new THREE.DataTexture(this.regionPalData, 256, 1);
    this.regionPalTex.minFilter = THREE.NearestFilter;
    this.regionPalTex.magFilter = THREE.NearestFilter;
    this.regionPalTex.needsUpdate = true;

    this.sA = mkSurf(world.surfA);
    this.sB = mkSurf(world.surfB);
    this.bA = mkBiome(world.biomeA);
    this.bB = mkBiome(world.biomeB);
    this.rTex = regTex;

    U.tHeight.value = this.hTex;
    U.tNormal.value = this.nTex;
    U.tSurfA.value = this.sA;
    U.tSurfB.value = this.sB;
    U.tBiomeA.value = this.bA;
    U.tBiomeB.value = this.bB;
    U.tRegion.value = this.rTex;
    U.tRegionPal.value = this.regionPalTex;

    this.mat = this.material(false);
    this.farMat = this.material(true);
    this.farMat.side = THREE.DoubleSide;
    this.chunks = [];
    this.index = {};

    for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) {
      const m = new THREE.Mesh(undefined, this.mat);
      m.receiveShadow = true;
      m.castShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      this.chunks.push({ i, j, x: (i + 0.5) * CH - HALF, z: (j + 0.5) * CH - HALF, mesh: m, lod: -1, geo: {} });
    }
    this.far(scene);
  }

  recomputeBlur() {
    const H = this.world.heights;
    const st = 8, M = SIZE / st + 1;
    const lo = new Float32Array(M * M);
    const bl = new Float32Array(M * M);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) lo[j * M + i] = H[j * st * N + i * st];
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      let s = 0, c = 0;
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
        const x = i + a, y = j + b;
        if (x >= 0 && y >= 0 && x < M && y < M) { s += lo[y * M + x]; c++; }
      }
      bl[j * M + i] = s / c;
    }
    this.blur = bl;
    this.blurM = M;
  }

  normals(x0, z0, x1, z1) {
    const H = this.world.heights, D = this.nData, M = this.blurM;
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const k = j * N + i;
      const l = H[i ? k - 1 : k], r = H[i < N - 1 ? k + 1 : k];
      const u = H[j ? k - N : k], d = H[j < N - 1 ? k + N : k];
      const nx = (l - r) / 2, nz = (u - d) / 2, q = 1 / Math.hypot(nx, 1, nz), o = k * 4;
      D[o] = (nx * q * 0.5 + 0.5) * 255;
      D[o + 1] = (nz * q * 0.5 + 0.5) * 255;
      const b = this.blur[Math.min(M - 1, Math.round(j / 8)) * M + Math.min(M - 1, Math.round(i / 8))];
      D[o + 2] = Math.max(0, Math.min(255, 128 + (H[k] - b) * 9));
      D[o + 3] = 255;
    }
  }

  _subUpload(tex, data, fullW, x0, z0, x1, z1, channels, isFloat) {
    const R = this.renderer;
    if (!R || !tex) {
      if (tex) tex.needsUpdate = true;
      return false;
    }
    const props = R.properties.get(tex);
    const webglTex = props?.__webglTexture;
    if (!webglTex) {
      tex.needsUpdate = true;
      return false;
    }
    const ix0 = Math.max(0, Math.min(fullW - 1, x0 | 0));
    const iz0 = Math.max(0, Math.min(fullW - 1, z0 | 0));
    const ix1 = Math.max(ix0, Math.min(fullW - 1, x1 | 0));
    const iz1 = Math.max(iz0, Math.min(fullW - 1, z1 | 0));
    const w = ix1 - ix0 + 1;
    const h = iz1 - iz0 + 1;
    // Çok büyük dikdörtgenlerde doğrudan tam yükleme daha ucuzdur
    if (w * h > fullW * fullW * 0.4) {
      tex.needsUpdate = true;
      return false;
    }
    const gl = R.getContext();
    const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D);
    const prevAlign = gl.getParameter(gl.UNPACK_ALIGNMENT);
    const prevFlip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
    const fmt = channels === 1 ? gl.RED : gl.RGBA;
    const type = isFloat ? gl.FLOAT : gl.UNSIGNED_BYTE;
    const rowLen = w * channels;
    const sub = isFloat ? new Float32Array(rowLen * h) : new Uint8Array(rowLen * h);
    for (let j = 0; j < h; j++) {
      const srcOff = ((iz0 + j) * fullW + ix0) * channels;
      sub.set(data.subarray(srcOff, srcOff + rowLen), j * rowLen);
    }
    try {
      gl.bindTexture(gl.TEXTURE_2D, webglTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, ix0, iz0, w, h, fmt, type, sub);
    } catch {
      tex.needsUpdate = true;
      gl.bindTexture(gl.TEXTURE_2D, prevTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, prevAlign);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, prevFlip);
      return false;
    }
    gl.bindTexture(gl.TEXTURE_2D, prevTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, prevAlign);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, prevFlip);
    return true;
  }

  _updateChunkHeightsInPlace(c) {
    const g = c.geo[c.lod];
    if (!g) return false;
    const st = [1, 2, 4, 8, 16][c.lod];
    const n = CH / st + 1;
    const H = this.world.heights;
    const pos = g.attributes.position;
    const arr = pos.array;
    let p = 0;
    for (let b = 0; b < n; b++) {
      const j = c.j * CH + b * st;
      for (let a = 0; a < n; a++) {
        const i = c.i * CH + a * st;
        arr[p + 1] = H[j * N + i];
        p += 3;
      }
    }
    const sk = st * 2.5 + 2;
    for (let a = 0; a < n; a++) { arr[p + 1] = H[c.j * CH * N + (c.i * CH + a * st)] - sk; p += 3; }
    for (let a = 0; a < n; a++) { arr[p + 1] = H[(c.j * CH + (n - 1) * st) * N + (c.i * CH + a * st)] - sk; p += 3; }
    for (let b = 0; b < n; b++) { arr[p + 1] = H[(c.j * CH + b * st) * N + c.i * CH] - sk; p += 3; }
    for (let b = 0; b < n; b++) { arr[p + 1] = H[(c.j * CH + b * st) * N + (c.i * CH + (n - 1) * st)] - sk; p += 3; }
    pos.needsUpdate = true;
    g.computeBoundingSphere();
    return true;
  }

  _expandBox(target, e) {
    if (!target) return { x0: e.x0, z0: e.z0, x1: e.x1, z1: e.z1 };
    target.x0 = Math.min(target.x0, e.x0);
    target.z0 = Math.min(target.z0, e.z0);
    target.x1 = Math.max(target.x1, e.x1);
    target.z1 = Math.max(target.z1, e.z1);
    return target;
  }

  dirty(e, fast = false) {
    const x0 = Math.max(0, e.x0 - 1), z0 = Math.max(0, e.z0 - 1);
    const x1 = Math.min(N - 1, e.x1 + 1), z1 = Math.min(N - 1, e.z1 + 1);
    this.normals(x0, z0, x1, z1);
    this._pendingNormalBox = this._expandBox(this._pendingNormalBox, { x0, z0, x1, z1 });
    if (fast) {
      this._subUpload(this.hTex, this.world.heights, N, x0, z0, x1, z1, 1, true);
      this._subUpload(this.nTex, this.nData, N, x0, z0, x1, z1, 4, false);
      for (const c of this.chunks) {
        if (c.i * CH <= x1 && (c.i + 1) * CH >= x0 && c.j * CH <= z1 && (c.j + 1) * CH >= z0) {
          const kept = c.lod >= 0 && this._updateChunkHeightsInPlace(c);
          for (const [lodKey, g] of Object.entries(c.geo)) {
            if (kept && Number(lodKey) === c.lod) continue;
            g.dispose();
            delete c.geo[lodKey];
          }
          if (!kept) c.lod = -1;
        }
      }
      return;
    }
    this.hTex.needsUpdate = this.nTex.needsUpdate = true;
    for (const c of this.chunks) {
      if (c.i * CH <= x1 && (c.i + 1) * CH >= x0 && c.j * CH <= z1 && (c.j + 1) * CH >= z0) {
        for (const g of Object.values(c.geo)) g.dispose();
        c.geo = {};
        c.lod = -1;
      }
    }
  }

  dirtySurfacesBox(box, fast = false) {
    if (!box) return this.markSurfacesDirty();
    this._pendingSurfBox = this._expandBox(this._pendingSurfBox, box);
    if (fast) {
      this._subUpload(this.sA, this.world.surfA, SIZE, box.x0, box.z0, box.x1, box.z1, 4, false);
      this._subUpload(this.sB, this.world.surfB, SIZE, box.x0, box.z0, box.x1, box.z1, 4, false);
    } else {
      this.sA.needsUpdate = this.sB.needsUpdate = true;
    }
  }

  onStrokeEnd() {
    if (this._pendingNormalBox) {
      const b = this._pendingNormalBox;
      this.recomputeBlur();
      const pad = 28;
      this.normals(
        Math.max(0, b.x0 - pad),
        Math.max(0, b.z0 - pad),
        Math.min(N - 1, b.x1 + pad),
        Math.min(N - 1, b.z1 + pad),
      );
      this.hTex.needsUpdate = true;
      this.nTex.needsUpdate = true;
      this._pendingNormalBox = null;
    }
    if (this._pendingSurfBox) {
      this.sA.needsUpdate = true;
      this.sB.needsUpdate = true;
      this._pendingSurfBox = null;
    }
  }

  markSurfacesDirty() { this.sA.needsUpdate = this.sB.needsUpdate = true; }
  markBiomesDirty() { this.bA.needsUpdate = this.bB.needsUpdate = true; }
  markRegionsDirty() { this.rTex.needsUpdate = true; }
  markRegionPaletteDirty() { this.regionPalTex.needsUpdate = true; }

  rebuildAll() {
    this.recomputeBlur();
    this.dirty({ x0: 0, z0: 0, x1: N - 1, z1: N - 1 });
    this.markSurfacesDirty();
    this.markBiomesDirty();
    this.markRegionsDirty();
    if (this.farMesh) { this.scene.remove(this.farMesh); this.farMesh.geometry.dispose(); }
    if (this.edge) { this.scene.remove(this.edge); this.edge.geometry.dispose(); }
    this.far(this.scene);
  }

  build(c, lod) {
    const st = [1, 2, 4, 8, 16][lod], n = CH / st + 1, H = this.world.heights;
    const V = n * n + n * 4, pos = new Float32Array(V * 3);
    let p = 0;
    const at = (a, b, dy) => {
      const i = c.i * CH + a * st, j = c.j * CH + b * st;
      pos[p++] = i - HALF;
      pos[p++] = H[j * N + i] - dy;
      pos[p++] = j - HALF;
    };
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) at(a, b, 0);
    const sk = st * 2.5 + 2;
    for (let a = 0; a < n; a++) at(a, 0, sk);
    for (let a = 0; a < n; a++) at(a, n - 1, sk);
    for (let b = 0; b < n; b++) at(0, b, sk);
    for (let b = 0; b < n; b++) at(n - 1, b, sk);
    if (!this.index[lod]) {
      const ix = [], q = (a, b, cc, d) => ix.push(a, b, cc, b, d, cc), s = n * n;
      for (let b = 0; b < n - 1; b++) for (let a = 0; a < n - 1; a++) { const k = b * n + a; q(k, k + n, k + 1, k + n + 1); }
      for (let a = 0; a < n - 1; a++) {
        q(s + a, a, s + a + 1, a + 1);
        q((n - 1) * n + a, s + n + a, (n - 1) * n + a + 1, s + n + a + 1);
        q(a * n, s + 2 * n + a, (a + 1) * n, s + 2 * n + a + 1);
        q(s + 3 * n + a, a * n + n - 1, s + 3 * n + a + 1, (a + 1) * n + n - 1);
      }
      this.index[lod] = new THREE.BufferAttribute(new Uint16Array(ix), 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(this.index[lod]);
    const nr = new Int8Array(V * 3);
    for (let i = 1; i < nr.length; i += 3) nr[i] = 127;
    g.setAttribute('normal', new THREE.BufferAttribute(nr, 3, true));
    g.computeBoundingSphere();
    return g;
  }

  update(cam, q, budget = 4) {
    for (const c of this.chunks) {
      const d = Math.max(0, Math.hypot(cam.x - c.x, cam.z - c.z) - CH * 0.6), k = d / q;
      const lod = k < 70 ? 0 : k < 190 ? 1 : k < 420 ? 2 : 3;
      if (lod === c.lod) continue;
      if (!c.geo[lod]) { if (c.lod >= 0 && budget-- <= 0) continue; c.geo[lod] = this.build(c, lod); }
      c.mesh.geometry = c.geo[lod];
      c.lod = lod;
      c.mesh.castShadow = lod < 2;
      for (const l of [0, 1]) if (c.geo[l] && l < lod - 1) { c.geo[l].dispose(); delete c.geo[l]; }
    }
  }

  far(scene) {
    const w = this.world, OUT = HALF + 144, xs = [], half = [];
    for (let v = HALF; v < 1920; v += 48) half.push(v);
    for (let v = 1920; v < 4800; v += 120) half.push(v);
    for (const v of [...half].reverse()) xs.push(-v);
    for (let v = -HALF + 48; v < HALF; v += 48) xs.push(v);
    xs.push(...half);
    const n = xs.length, F = new Float32Array(n * n), pos = [], ix = [];
    xs.forEach((z, j) => xs.forEach((x, i) => { F[j * n + i] = w.macro.natural(x, z); pos.push(x, F[j * n + i], z); }));
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      if (xs[i] >= -OUT && xs[i + 1] <= OUT && xs[j] >= -OUT && xs[j + 1] <= OUT) continue;
      const k = j * n + i;
      ix.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
    }
    const mesh = (p, q) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setIndex(q);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, this.farMat);
      scene.add(m);
      return m;
    };
    this.farMesh = mesh(pos, ix);

    const base = xs.indexOf(-OUT);
    const farH = (x, z) => {
      const a = Math.min(n - 2, Math.max(0, Math.floor((x + OUT) / 48) + base));
      const b = Math.min(n - 2, Math.max(0, Math.floor((z + OUT) / 48) + base));
      const u = (x - xs[a]) / 48, v = (z - xs[b]) / 48, k = b * n + a;
      return (F[k] * (1 - u) + F[k + 1] * u) * (1 - v) + (F[k + n] * (1 - u) + F[k + n + 1] * u) * v;
    };
    const L = [];
    for (const d of [144, 112, 84, 60, 42, 28, 18, 10, 4]) L.push(-HALF - d);
    for (let v = -HALF; v <= HALF; v += 4) L.push(v);
    for (const d of [4, 10, 18, 28, 42, 60, 84, 112, 144]) L.push(HALF + d);
    const P = [], I = [], id = new Map();
    const cl = (v) => Math.max(-HALF, Math.min(HALF, v));
    const S = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const vert = (i, j) => {
      const key = j * 1024 + i;
      let q = id.get(key);
      if (q !== undefined) return q;
      const x = L[i], z = L[j], d = Math.max(Math.abs(x), Math.abs(z)) - HALF;
      let h;
      if (d <= 0) h = w.heights[(z + HALF) * N + x + HALF];
      else {
        const cx = cl(x), cz = cl(z), nat = w.macro.natural(x, z);
        const dl = w.heights[Math.round(cz + HALF) * N + Math.round(cx + HALF)] - w.macro.natural(cx, cz);
        h = nat + dl * (1 - S(0, 90, d));
        h += (farH(x, z) - h) * S(50, 144, d);
      }
      q = P.length / 3;
      P.push(x, h, z);
      id.set(key, q);
      return q;
    };
    for (let j = 0; j < L.length - 1; j++) for (let i = 0; i < L.length - 1; i++) {
      if (L[i] >= -HALF && L[i + 1] <= HALF && L[j] >= -HALF && L[j + 1] <= HALF) continue;
      const a = vert(i, j), b = vert(i, j + 1), c = vert(i + 1, j), d = vert(i + 1, j + 1);
      I.push(a, b, c, c, b, d);
    }
    const wall = (e, dir) => {
      const lo = L.indexOf(-e), hi = L.indexOf(e);
      for (let k = lo; k < hi; k++) {
        for (const [a, b] of [[vert(k, lo), vert(k + 1, lo)], [vert(k, hi), vert(k + 1, hi)], [vert(lo, k), vert(lo, k + 1)], [vert(hi, k), vert(hi, k + 1)]]) {
          const q = P.length / 3;
          for (const v of [a, b]) P.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
          for (const v of [a, b]) P.push(P[v * 3], P[v * 3 + 1] - dir, P[v * 3 + 2]);
          I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
        }
      }
    };
    wall(HALF, 14);
    wall(OUT, 14);
    this.edge = mesh(P, I);
    const nn = this.edge.geometry.attributes.normal;
    for (let k = 0; k < nn.count; k++) if (nn.getY(k) < 0.2) nn.setXYZ(k, 0, 1, 0);
  }

  material(far) {
    const m = new THREE.MeshLambertMaterial();
    return patch(m, {
      key: far ? 'wme-terrain-far-v1' : 'wme-terrain-v1',
      ground: true,
      snow: false,
      pars: /* glsl */ `
        uniform sampler2D tGrass,tDirt,tCobble,tRock;
        vec3 gN_; float gAO_; vec3 gEm_;
        vec3 tri(sampler2D t, vec3 p, vec3 n, float s){
          vec3 w=pow(abs(n),vec3(5.0)); w/=w.x+w.y+w.z;
          return texture(t,p.zy*s).rgb*w.x+texture(t,p.xz*s).rgb*w.y+texture(t,p.xy*s).rgb*w.z;
        }
        vec3 bumpN(vec3 n, vec3 p, float h, float k){
          vec3 dx=dFdx(p),dy=dFdy(p); vec3 r1=cross(dy,n),r2=cross(n,dx);
          float det=dot(dx,r1); float ad=max(abs(det),1e-6);
          vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2)*k;
          float gl=length(g); float mg=ad*0.32; if(gl>mg) g*=mg/gl;
          return normalize(ad*n-g);
        }
        vec3 ground(){
          gEm_ = vec3(0.0);
          vec2 p=vWPos.xz; float y=vWPos.y, dist=length(vWPos-cameraPosition), near=1.0-smoothstep(60.0,170.0,dist);
          ${far
            ? 'vec3 n=normalize((vec4(normalize(vNormal),0.0)*viewMatrix).xyz); float ao=0.5; vec4 A=vec4(0.0),B=vec4(0.0); vec4 bA=vec4(0.0),bB=vec4(0.0);'
            : 'vec4 nn=nAt(p); vec3 n=nn.xyz; float ao=nn.w; vec2 uv0=wuv(p); vec4 A=texture(tSurfA,uv0), B=texture(tSurfB,uv0); vec2 bWarp=(texture(tNoise,p*0.008).rg-0.5)*0.025; vec4 bA=texture(tBiomeA,clamp(uv0+bWarp,0.0,1.0)); vec4 bB=texture(tBiomeB,clamp(uv0+bWarp,0.0,1.0));'}
          vec4 f=texture(tNoise,p*0.083), m=texture(tNoise,p*0.013+0.2);
          vec3 det=texture(tGrass,p*0.21).rgb; float gl=dot(det,vec3(0.333));
          vec3 dirt=texture(tDirt,p*0.16).rgb;
          vec3 c=grassTone(p,y); c*=mix(1.0,0.62+gl*1.15,0.35+0.55*near); c*=0.9+0.2*m.g;
          float bump=gl*0.05;

          // Orman altı
          vec3 litter=mix(vec3(0.085,0.062,0.032),vec3(0.13,0.12,0.045),f.g);
          litter=mix(litter,mix(vec3(0.36,0.14,0.03),vec3(0.42,0.26,0.05),f.r),uAutumn*0.75);
          litter*=0.55+dirt.r*2.2;
          c=mix(c,litter,A.a*0.78);

          // Boyanabilir Biyomlar: Çöl (bA.r), Kar (bA.g), Volkanik (bA.b), Bataklık (bA.a)
          if (bA.r > 0.01) {
            float ripple = 0.5 + 0.5 * sin(p.x * 0.42 + p.y * 0.24 + m.r * 9.0 + f.g * 2.5);
            vec3 desertCol = mix(vec3(0.72, 0.55, 0.29), vec3(0.84, 0.67, 0.37), ripple * 0.7 + f.r * 0.3) * (0.85 + dirt.r * 0.6);
            c = mix(c, desertCol, smoothstep(0.05, 0.65, bA.r));
            bump += ripple * 0.06 * bA.r * near;
          }
          if (bA.b > 0.01) {
            float lum = dot(c, vec3(0.3, 0.52, 0.18));
            vec3 ash = vec3(lum * 0.35 + 0.042, lum * 0.32 + 0.037, lum * 0.30 + 0.035) * (0.72 + f.b * 0.65);
            c = mix(c, ash, smoothstep(0.05, 0.62, bA.b));
            bump += f.b * 0.07 * bA.b;
          }
          if (bA.a > 0.01) {
            vec3 swampCol = mix(vec3(0.095, 0.115, 0.062), vec3(0.145, 0.125, 0.075), f.g) * (0.65 + dirt.r * 1.4);
            c = mix(c, swampCol, smoothstep(0.05, 0.65, bA.a) * 0.92);
          }

          // Boyanabilir Biyomlar: Kızıl Kanyon (bB.r), Sakura (bB.g), Kayalık (bB.b), Lav (bB.a)
          if (bB.r > 0.01) {
            float strata = 0.5 + 0.5 * sin(y * 0.38 + m.r * 5.0);
            vec3 mesaCol = mix(vec3(0.46, 0.18, 0.09), vec3(0.68, 0.35, 0.17), strata * 0.65 + f.r * 0.35) * (0.75 + dirt.r * 0.7);
            c = mix(c, mesaCol, smoothstep(0.05, 0.62, bB.r));
            bump += strata * 0.08 * bB.r;
          }
          if (bB.g > 0.01) {
            vec3 petal = mix(vec3(0.68, 0.40, 0.46), vec3(0.86, 0.58, 0.65), f.r * 0.7 + m.g * 0.3);
            c = mix(c, mix(c * vec3(1.12, 0.96, 0.98), petal, 0.62 + 0.25 * f.g), smoothstep(0.05, 0.65, bB.g));
          }

          // Tarlalar
          float an=B.a*3.14159265; vec2 q=vec2(p.x*cos(an)-p.y*sin(an),p.x*sin(an)+p.y*cos(an));
          float row=0.5+0.5*sin(q.y*6.2831/0.95);
          vec3 soil=vec3(0.19,0.115,0.062)*(0.55+dirt.r*2.4);
          vec3 wh=mix(soil,uWheat*(0.72+0.4*f.g),0.35+0.6*uWheatH);
          c=mix(c,wh*(0.86+0.14*row),A.g);
          c=mix(c,mix(soil*(0.7+0.5*row),uCropCol*(0.7+0.5*f.g),smoothstep(0.5,0.9,row)*step(0.02,uWheatH)*0.85),A.b);
          bump+=row*0.09*(A.b+0.4*A.g)*near;

          // Kıyı kumu ve nehir çakılı (uWaterY'ye göre dinamik!)
          vec3 sand=mix(vec3(0.60,0.50,0.33),vec3(0.52,0.42,0.27),f.g);
          float beach=smoothstep(uWaterY+2.6,uWaterY+0.9,y+(m.g-0.5)*1.3)*(1.0-bA.b*0.85);
          vec3 peb=vec3(0.30,0.29,0.26)*(0.55+0.9*(1.0-f.b));
          c=mix(c,peb,B.b*0.85*smoothstep(0.2,0.7,B.b+f.g*0.5));
          bump+=(1.0-f.b)*0.05*B.b;
          c=mix(c,sand*(0.85+0.3*f.r),beach*(1.0-B.b*0.8));

          // Kaya & eğim + manuel Kayalık biyomu (bB.b)
          float rk=smoothstep(0.80,0.63,n.y+(m.g-0.5)*0.16);
          rk=max(rk,smoothstep(0.70,0.56,n.y));
          { vec3 g0=normalize(cross(dFdx(vWPos),dFdy(vWPos))); rk=max(rk,smoothstep(0.60,0.45,abs(g0.y))); }
          rk=max(rk,smoothstep(0.08,0.62,bB.b));
          vec3 rt=tri(tRock,vWPos,n,0.045)*0.6+tri(tRock,vWPos,n,0.19)*0.4;
          vec3 r0=tri(tRock,vWPos+vec3(0.0,m.g*14.0,0.0),n,0.0125);
          float rl=r0.r;
          float band=texture(tNoise,vec2(y*0.017+m.r*0.22,0.31)).r;
          float thin=texture(tNoise,vec2(y*0.085+m.r*0.5,0.67)).r;
          vec3 rock=rt*mix(vec3(0.56,0.55,0.56),vec3(0.84,0.72,0.58),smoothstep(0.35,0.7,band))*(0.55+rl*1.15)*(0.72+0.36*thin);
          rock=mix(rock,rock*vec3(0.45,0.40,0.40),bA.b*0.85);
          rock=mix(rock,rock*vec3(1.12,0.68,0.44),bB.r*0.65);
          c=mix(c,rock,rk); bump+=rt.r*0.5*rk;
          float bigB=(rl*7.0+rt.r*1.5+thin*0.8)*rk, farK=1.0-smoothstep(500.0,1700.0,dist);

          // Yol & arnavut kaldırımı
          vec3 path=mix(vec3(0.36,0.25,0.145),vec3(0.47,0.35,0.21),f.r)*(0.62+dirt.r*1.7);
          vec4 cb=vec4(texture(tCobble,p*0.46).rgb,1.0);
          float cobA=B.g;
          path=mix(path,cb.rgb*vec3(1.12,0.97,0.76)*(0.86+0.28*m.g),cobA);
          float ra=smoothstep(0.35,0.62,A.r+(f.g-0.5)*0.35);
          c=mix(c,path,ra); bump+=ra*mix((1.0-f.b)*0.03,cb.r*0.032,cobA);

          // Kalıcı yüksek dağ karı + boyanmış Kar biyomu (bA.g) + mevsim karı
          float altSn=smoothstep(uWaterY+130.0,uWaterY+190.0,y+(m.r-0.5)*50.0)*smoothstep(0.58,0.78,n.y+(rl-0.45)*0.35);
          float paintSn=smoothstep(0.06,0.58,bA.g)*smoothstep(0.35,0.65,n.y+(f.g-0.5)*0.25);
          float wSn=uSnow*smoothstep(0.45,0.70,n.y+(f.g-0.5)*0.2)*(1.0-0.62*ra*smoothstep(0.3,0.6,f.r))*smoothstep(uWaterY+0.25,uWaterY+0.9,y+0.3)*(1.0-bA.r*0.85)*(1.0-bB.a*0.95);
          float sn=max(max(altSn,paintSn),wSn);
          c*=1.0-uWet*0.34*(1.0-sn);
          c=mix(c,vec3(0.82,0.88,0.96),sn);

          // Parlayan Akan Lav (bB.a)
          if (bB.a > 0.02) {
            float lMask = smoothstep(0.08, 0.55, bB.a);
            float lv1 = texture(tNoise, p * 0.028 + vec2(uTime * 0.018, -uTime * 0.012)).r;
            float lv2 = texture(tNoise, p * 0.072 - vec2(uTime * 0.025, uTime * 0.021)).g;
            float cracks = smoothstep(0.34, 0.72, lv1 * 0.6 + lv2 * 0.4);
            float pulse = 0.85 + 0.25 * sin(uTime * 2.2 + lv1 * 8.0);
            vec3 crust = vec3(0.055, 0.04, 0.038);
            vec3 magma = mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.82, 0.18), cracks) * (1.75 * pulse);
            c = mix(c, crust, lMask);
            gEm_ = magma * lMask * (0.35 + 0.85 * cracks);
          }

          c*=mix(0.74,1.12,smoothstep(0.15,0.85,ao))*(1.0-A.a*0.18);

          // Canlı Bölge (Region) Renk Kaplaması & Sınır Çizgileri
          ${far ? '' : `
          if (uRegionOverlay.x > 0.001 || uRegionOverlay.y > 0.5) {
            vec2 ruv = wuv(p);
            float rid = texture(tRegion, ruv).r;
            if (rid > 0.002) {
              vec4 rcol = texture(tRegionPal, vec2((floor(rid * 255.0 + 0.5) + 0.5) / 256.0, 0.5));
              float isSel = step(abs(rid - uRegionOverlay.z), 0.002) * step(0.002, uRegionOverlay.z);
              float fillA = uRegionOverlay.x * (isSel > 0.5 ? (1.15 + 0.25 * sin(uTime * 4.0)) : 0.82);
              c = mix(c, rcol.rgb, clamp(fillA, 0.0, 0.82));
              if (uRegionOverlay.y > 0.5) {
                float e = 1.0 / ${MAP_RES}.0;
                float rL = texture(tRegion, ruv + vec2(-e, 0.0)).r;
                float rR = texture(tRegion, ruv + vec2(e, 0.0)).r;
                float rU = texture(tRegion, ruv + vec2(0.0, -e)).r;
                float rD = texture(tRegion, ruv + vec2(0.0, e)).r;
                float edge = step(0.002, max(max(abs(rid-rL),abs(rid-rR)),max(abs(rid-rU),abs(rid-rD))));
                if (edge > 0.5) {
                  c = mix(c, rcol.rgb * 1.45 + vec3(0.12), isSel > 0.5 ? 0.95 : 0.78);
                  gEm_ += rcol.rgb * (isSel > 0.5 ? 0.45 : 0.14);
                }
              }
            }
          }

          // Yürünebilirlik / NavMesh (Slope) Önizlemesi
          if (uSlopeOverlay.x > 0.01) {
            float walkable = step(uWaterY + 0.25, y) * step(uSlopeOverlay.y, n.y);
            vec3 slopeCol = mix(vec3(0.95, 0.24, 0.18), vec3(0.18, 0.85, 0.42), walkable);
            if (y < uWaterY + 0.25) slopeCol = vec3(0.16, 0.48, 0.92);
            c = mix(c, slopeCol, uSlopeOverlay.x);
          }

          // Araziye Yapışan Shader Fırça Halkası
          if (uBrush.z > 0.01) {
            float bd = distance(p, uBrush.xy);
            float px = max(0.35, dist * 0.0045);
            float outer = 1.0 - smoothstep(px * 0.45, px * 1.35, abs(bd - uBrush.z));
            float inner = (1.0 - smoothstep(px * 0.30, px * 1.0, abs(bd - uBrush.z * uBrush.w))) * step(0.05, uBrush.w);
            if (outer > 0.01) {
              c = mix(c, uBrushCol, outer * 0.92);
              gEm_ += uBrushCol * outer * 0.55;
            }
            if (inner > 0.01) {
              c = mix(c, vec3(1.0), inner * 0.55);
              gEm_ += vec3(0.22) * inner;
            }
          }`}

          gN_=near>0.0?normalize(mix(n,bumpN(n,vWPos,bump*(1.0-sn*0.8),1.0),near*0.9)):n;
          gN_=normalize(mix(gN_,bumpN(gN_,vWPos,bigB*(1.0-sn*0.75),0.8),farK*rk));
          gAO_=ao;
          return c;
        }`,
      normal: 'float faceDirection=1.0; vec3 normal=normalize((viewMatrix*vec4(gN_,0.0)).xyz); vec3 nonPerturbedNormal=normal;',
      frag: 'diffuseColor.rgb=ground();',
      emissive: 'totalEmissiveRadiance += gEm_;',
    });
  }
}
