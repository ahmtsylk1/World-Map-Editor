// Tek Dosya .GLB Sahne İhracı:
// Vertex-color'lı arazi + nehir şeritleri + yerleştirilmiş objeleri temiz glTF uyumlu materyallerle paketler!
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { SIZE, HALF, N } from '../engine/shared.js';

function biomeVertexColor(world, x, y, z) {
  const wy = world.waterY;
  if (y < wy - 0.1) return [0.10, 0.34, 0.42];
  if (y < wy + 2.0) return [0.70, 0.60, 0.41];
  const b = world.biomeAt(x, z);
  const sl = world.slopeAt(x, z);
  if (sl < 0.72) return [0.48, 0.47, 0.45];
  switch (b) {
    case 'desert': return [0.84, 0.70, 0.38];
    case 'snow': return [0.88, 0.92, 0.98];
    case 'volcanic': return [0.26, 0.23, 0.24];
    case 'swamp': return [0.29, 0.34, 0.22];
    case 'mesa': return [0.70, 0.38, 0.24];
    case 'sakura': return [0.82, 0.56, 0.62];
    case 'cliff': return [0.50, 0.49, 0.47];
    case 'lava': return [0.95, 0.36, 0.10];
    case 'forest': return [0.24, 0.42, 0.17];
    default: return [0.40, 0.58, 0.24];
  }
}

export async function exportSceneGLB(world, objMgr, splines, cityMgr = null, step = 8) {
  const exportScene = new THREE.Scene();
  exportScene.name = `Worldmap_${world.preset}_${world.seed}`;

  // 1. Vertex-color'lı arazi mesh'i
  const st = Math.max(4, Math.min(24, Math.round(step)));
  const xs = [];
  for (let i = 0; i < N; i += st) xs.push(i);
  if (xs[xs.length - 1] !== N - 1) xs.push(N - 1);
  const m = xs.length;
  const pos = new Float32Array(m * m * 3);
  const uv = new Float32Array(m * m * 2);
  const col = new Float32Array(m * m * 3);
  const ix = [];

  for (let j = 0; j < m; j++) {
    const gz = xs[j];
    const wz = gz - HALF;
    for (let i = 0; i < m; i++) {
      const gx = xs[i];
      const wx = gx - HALF;
      const wy = world.heights[gz * N + gx];
      const idx = j * m + i;
      pos[idx * 3] = wx; pos[idx * 3 + 1] = wy; pos[idx * 3 + 2] = wz;
      uv[idx * 2] = gx / SIZE; uv[idx * 2 + 1] = 1 - gz / SIZE;
      const [cr, cg, cb] = biomeVertexColor(world, wx, wy, wz);
      col[idx * 3] = cr; col[idx * 3 + 1] = cg; col[idx * 3 + 2] = cb;
    }
  }
  for (let j = 0; j < m - 1; j++) {
    for (let i = 0; i < m - 1; i++) {
      const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
      ix.push(a, c, b, b, c, d);
    }
  }
  const tGeo = new THREE.BufferGeometry();
  tGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  tGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  tGeo.setIndex(ix);
  tGeo.computeVertexNormals();
  const tMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.0 });
  const tMesh = new THREE.Mesh(tGeo, tMat);
  tMesh.name = 'Terrain';
  exportScene.add(tMesh);

  // 2. Su düzlemi
  const wGeo = new THREE.PlaneGeometry(SIZE, SIZE);
  wGeo.rotateX(-Math.PI / 2);
  const wMat = new THREE.MeshStandardMaterial({ color: '#1b6d7c', transparent: true, opacity: 0.72, roughness: 0.15 });
  const wMesh = new THREE.Mesh(wGeo, wMat);
  wMesh.position.y = world.waterY;
  wMesh.name = 'WaterPlane';
  exportScene.add(wMesh);

  // 3. Eğimli nehir şeritleri
  const rMat = new THREE.MeshStandardMaterial({ color: '#2b95b5', transparent: true, opacity: 0.82, roughness: 0.2, side: THREE.DoubleSide });
  if (splines?.riverMeshes) {
    let ri = 0;
    for (const [id, rm] of splines.riverMeshes.entries()) {
      const msh = new THREE.Mesh(rm.geometry.clone(), rMat);
      msh.name = `River_${id || ri++}`;
      exportScene.add(msh);
    }
  }

  // 4. Yerleştirilmiş objeler (custom patch shader'ları temiz Standart Materyale dönüştür)
  if (objMgr?.records?.length) {
    const objRoot = new THREE.Group();
    objRoot.name = 'PlacedObjects';
    const matMap = new Map();
    const cleanMat = (src) => {
      if (!src) return new THREE.MeshStandardMaterial({ color: '#cccccc' });
      const key = src.uuid;
      if (!matMap.has(key)) {
        const cm = new THREE.MeshStandardMaterial({
          color: src.color ? src.color.clone() : new THREE.Color('#ffffff'),
          roughness: 0.82,
          metalness: 0.05,
          side: src.side ?? THREE.FrontSide,
        });
        if (src.emissive) {
          cm.emissive = src.emissive.clone();
          cm.emissiveIntensity = src.emissiveIntensity ?? 1.0;
        }
        matMap.set(key, cm);
      }
      return matMap.get(key);
    };

    for (const r of objMgr.records) {
      if (r.visible === false) continue;
      const clone = r.mesh.clone(true);
      clone.visible = true;
      clone.name = `${r.type}_${r.id}`;
      clone.traverse((o) => {
        if (o.isMesh) {
          o.material = Array.isArray(o.material) ? o.material.map(cleanMat) : cleanMat(o.material);
        }
      });
      objRoot.add(clone);
    }
    exportScene.add(objRoot);
  }

  // 5. Prosedürel & Watabou 3B şehirler
  if (cityMgr?.group?.children?.length) {
    const cRoot = new THREE.Group();
    cRoot.name = 'Cities';
    const cMatMap = new Map();
    const cleanCityMat = (src) => {
      if (!src) return new THREE.MeshStandardMaterial({ color: '#cccccc' });
      if (!cMatMap.has(src.uuid)) {
        const cm = new THREE.MeshStandardMaterial({
          color: src.color ? src.color.clone() : new THREE.Color('#dddddd'),
          roughness: 0.85,
          metalness: 0.04,
        });
        if (src.emissive) {
          cm.emissive = src.emissive.clone();
          cm.emissiveIntensity = src.emissiveIntensity ?? 1.0;
        }
        cMatMap.set(src.uuid, cm);
      }
      return cMatMap.get(src.uuid);
    };
    for (const cg of cityMgr.group.children) {
      const clone = cg.clone(true);
      clone.traverse((o) => {
        if (o.isMesh) o.material = cleanCityMat(o.material);
      });
      cRoot.add(clone);
    }
    exportScene.add(cRoot);
  }

  const exporter = new GLTFExporter();
  const glb = await exporter.parseAsync(exportScene, { binary: true });

  // Geçici bellek temizliği
  tGeo.dispose(); tMat.dispose(); wGeo.dispose(); wMat.dispose(); rMat.dispose();

  const blob = new Blob([glb], { type: 'model/gltf-binary' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `worldmap-${world.preset}-${world.seed}.glb`;
  a.click();
  return blob.size;
}
