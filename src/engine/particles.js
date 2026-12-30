// Biyom & Obje Ortam Parçacıkları:
// Kamp ateşi kıvılcımları, Lav koru, Sakura yaprakları ve Nehir/Şelale spreyi!
import * as THREE from 'three';

function makePoints(count, size, colorHex, additive = true) {
  const pos = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3 + 1] = -9999;
    life[i] = Math.random();
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uSize: { value: size },
    },
    vertexShader: `
      attribute float aLife;
      attribute float aSeed;
      varying float vLife;
      uniform float uSize;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float s = uSize * (0.65 + 0.65 * aSeed) * (1.0 - aLife * 0.45);
        gl_PointSize = clamp(s * (260.0 / max(1.0, -mv.z)), 1.5, 28.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vLife;
      uniform vec3 uColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float alpha = (1.0 - d * d) * sin(clamp(vLife, 0.0, 1.0) * 3.14159);
        gl_FragColor = vec4(uColor, alpha * 0.85);
      }`,
  });

  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 8;
  return { pts, pos, life, seed, count };
}

export class AmbientParticles {
  constructor(scene, world) {
    this.world = world;
    this.fire = makePoints(140, 0.9, '#ff942e', true);
    this.ember = makePoints(120, 0.85, '#ff4d1a', true);
    this.sakura = makePoints(150, 1.0, '#f5a8bc', false);
    this.spray = makePoints(120, 1.5, '#d8f0ff', false);
    scene.add(this.fire.pts, this.ember.pts, this.sakura.pts, this.spray.pts);
    this._t = 0;
    this._fires = [];
    this._riverPts = [];
  }

  _collectSources(camPos, objRecords) {
    this._fires.length = 0;
    for (let i = 0; i < objRecords.length; i++) {
      const r = objRecords[i];
      if (!r.mesh.visible || r.type !== 'ates') continue;
      const p = r.mesh.position;
      const dx = p.x - camPos.x, dz = p.z - camPos.z;
      if (dx * dx + dz * dz < 160 * 160) this._fires.push(p);
    }
    this._riverPts.length = 0;
    for (const sp of this.world.splines || []) {
      if (sp.type !== 'river' || !sp.points?.length) continue;
      for (let i = 1; i < sp.points.length; i++) {
        const a = sp.points[i - 1], b = sp.points[i];
        const slope = Math.abs(a[1] - b[1]);
        const d2 = (b[0] - camPos.x) ** 2 + (b[2] - camPos.z) ** 2;
        if (d2 < 200 * 200 && slope >= 0.4) {
          this._riverPts.push([b[0], Math.max(this.world.waterY, b[1]), b[2]]);
        }
      }
    }
  }

  update(dt, camPos, objRecords, windMul = 1.0) {
    this._t += dt;
    if (Math.floor(this._t * 2) !== Math.floor((this._t - dt) * 2)) {
      this._collectSources(camPos, objRecords);
    }

    // 1. Kamp ateşi kıvılcımları
    {
      const { pos, life, seed, count, pts } = this.fire;
      const hasF = this._fires.length > 0;
      pts.visible = hasF;
      if (hasF) {
        for (let i = 0; i < count; i++) {
          life[i] += dt * (0.55 + seed[i] * 0.65);
          if (life[i] >= 1.0) {
            life[i] = 0;
            const src = this._fires[i % this._fires.length];
            pos[i * 3] = src.x + (Math.random() - 0.5) * 1.4;
            pos[i * 3 + 1] = src.y + 1.4 + Math.random() * 0.8;
            pos[i * 3 + 2] = src.z + (Math.random() - 0.5) * 1.4;
          } else {
            pos[i * 3] += (Math.sin(this._t * 3 + i) * 0.6 + windMul * 0.5) * dt;
            pos[i * 3 + 1] += (2.4 + seed[i] * 2.5) * dt;
            pos[i * 3 + 2] += Math.cos(this._t * 2.6 + i) * 0.6 * dt;
          }
        }
        pts.geometry.attributes.position.needsUpdate = true;
        pts.geometry.attributes.aLife.needsUpdate = true;
      }
    }

    // Kamera çevresindeki biyom
    const biome = this.world.biomeAt(camPos.x, camPos.z);

    // 2. Lav / Volkanik kor
    {
      const { pos, life, seed, count, pts } = this.ember;
      const active = biome === 'lava' || biome === 'volcanic';
      pts.visible = active;
      if (active) {
        for (let i = 0; i < count; i++) {
          life[i] += dt * (0.28 + seed[i] * 0.28);
          if (life[i] >= 1.0) {
            life[i] = 0;
            const wx = camPos.x + (Math.random() - 0.5) * 75;
            const wz = camPos.z + (Math.random() - 0.5) * 75;
            pos[i * 3] = wx;
            pos[i * 3 + 1] = Math.max(this.world.waterY, this.world.heightAt(wx, wz)) + 0.5;
            pos[i * 3 + 2] = wz;
          } else {
            pos[i * 3] += (Math.sin(this._t * 1.7 + i) * 1.2 + windMul * 1.4) * dt;
            pos[i * 3 + 1] += (2.2 + seed[i] * 3.0) * dt;
            pos[i * 3 + 2] += Math.cos(this._t * 1.5 + i) * 1.2 * dt;
          }
        }
        pts.geometry.attributes.position.needsUpdate = true;
        pts.geometry.attributes.aLife.needsUpdate = true;
      }
    }

    // 3. Sakura yaprakları
    {
      const { pos, life, seed, count, pts } = this.sakura;
      const active = biome === 'sakura';
      pts.visible = active;
      if (active) {
        for (let i = 0; i < count; i++) {
          life[i] += dt * (0.16 + seed[i] * 0.14);
          if (life[i] >= 1.0) {
            life[i] = 0;
            const wx = camPos.x + (Math.random() - 0.5) * 68;
            const wz = camPos.z + (Math.random() - 0.5) * 68;
            pos[i * 3] = wx;
            pos[i * 3 + 1] = Math.max(this.world.waterY, this.world.heightAt(wx, wz)) + 8 + Math.random() * 14;
            pos[i * 3 + 2] = wz;
          } else {
            pos[i * 3] += (1.9 * windMul + Math.sin(this._t * 2.2 + i) * 1.4) * dt;
            pos[i * 3 + 1] -= (0.9 + seed[i] * 0.7) * dt;
            pos[i * 3 + 2] += (0.8 * windMul + Math.cos(this._t * 1.8 + i) * 1.1) * dt;
          }
        }
        pts.geometry.attributes.position.needsUpdate = true;
        pts.geometry.attributes.aLife.needsUpdate = true;
      }
    }

    // 4. Nehir spreyi / şelale buharı
    {
      const { pos, life, seed, count, pts } = this.spray;
      const active = this._riverPts.length > 0;
      pts.visible = active;
      if (active) {
        for (let i = 0; i < count; i++) {
          life[i] += dt * (0.45 + seed[i] * 0.4);
          if (life[i] >= 1.0) {
            life[i] = 0;
            const src = this._riverPts[i % this._riverPts.length];
            pos[i * 3] = src[0] + (Math.random() - 0.5) * 5.0;
            pos[i * 3 + 1] = src[1] + 0.2;
            pos[i * 3 + 2] = src[2] + (Math.random() - 0.5) * 5.0;
          } else {
            pos[i * 3] += (Math.random() - 0.5) * 1.1 * dt;
            pos[i * 3 + 1] += (1.1 + seed[i] * 1.5) * dt;
            pos[i * 3 + 2] += (Math.random() - 0.5) * 1.1 * dt;
          }
        }
        pts.geometry.attributes.position.needsUpdate = true;
        pts.geometry.attributes.aLife.needsUpdate = true;
      }
    }
  }
}
