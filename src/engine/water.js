// Birleşik Adem Su Shader'ı — uWaterY ve su renkleri canlı olarak değişebilir!
import * as THREE from 'three';
import { HALF, shaderMat } from './shared.js';
import { WAVES } from './waves.js';

const f1 = (v) => v.toFixed(5);
const WAVE = `
vec3 oWaves(vec2 p, float at){ float y=0.0; vec2 g=vec2(0.0); float ph,c; ${WAVES.map(([x, z, L, a]) => {
  const k = 6.28318 / L;
  return `ph=${f1(k)}*dot(vec2(${f1(x)},${f1(z)}),p)-${f1(Math.sqrt(9.8 * k) * 0.62)}*uTime; y+=${f1(a)}*sin(ph); c=${f1(a * k)}*cos(ph); g+=vec2(${f1(x)},${f1(z)})*c;`;
}).join(' ')} float m=at*(0.50+0.45*uWind); return vec3(y,g)*m; }
float oBedAt(vec2 p){ return max(abs(p.x),abs(p.y))<${HALF}.0 ? hAt(p) : -6.0; }
float oWaveAt(float dep){ return 0.18 + 0.82*smoothstep(0.4, 5.5, dep); }`;

export function makeUnifiedWater(scene) {
  const P = [], I = [], R = 100, A = 128;
  P.push(0, 0, 0);
  for (let r = 1; r <= R; r++) {
    const d = r < 24 ? r * 1.1 : 26.4 * Math.pow(1.076, r - 24);
    for (let a = 0; a < A; a++) {
      const t = ((a + (r % 2) * 0.5) / A) * Math.PI * 2;
      P.push(Math.cos(t) * d, 0, Math.sin(t) * d);
    }
  }
  for (let a = 0; a < A; a++) I.push(0, 1 + ((a + 1) % A), 1 + a);
  for (let r = 1; r < R; r++) {
    for (let a = 0; a < A; a++) {
      const p = 1 + (r - 1) * A, q = p + A, b = (a + 1) % A;
      I.push(p + a, p + b, q + a, p + b, q + b, q + a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);

  const m = shaderMat({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: WAVE + `
      varying vec3 vP; varying float vF;
      void main(){
        vec2 p = position.xz + floor(cameraPosition.xz * 0.5) * 2.0;
        float dep = max(0.0, uWaterY - oBedAt(p));
        float d = distance(p, cameraPosition.xz);
        vF = 1.0 - smoothstep(220.0, 950.0, d);
        float y = uWaterY + oWaves(p, oWaveAt(dep) * vF * 0.65).x;
        vP = vec3(p.x, y, p.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: WAVE + `
      varying vec3 vP; varying float vF;
      vec3 seaLight(){ return uSunCol*(1.0-uNight)*0.5*smoothstep(-0.05,0.25,uSunDir.y)+uZenith*0.55+vec3(0.004,0.007,0.014); }
      void main(){
        float under = step(cameraPosition.y, vP.y);
        vec2 p = vP.xz;
        float dist = length(vP - cameraPosition), t = uTime;
        float gh = oBedAt(p);
        float dep = max(0.0, uWaterY - gh);
        if (dep < 0.02) discard;

        vec3 w = oWaves(p, oWaveAt(dep) * vF * 0.55);
        vec2 a = texture(tNoise, p*0.039 + t*vec2(0.005,-0.013)).rg - 0.5;
        vec2 b = texture(tNoise, p*0.112 + t*vec2(-0.012,-0.019) + 0.4).gr - 0.5;
        vec2 c0 = texture(tNoise, p*0.31 + t*vec2(0.027,-0.022)).gr - 0.5;
        vec2 e = texture(tNoise, p*0.008 + t*vec2(0.001,-0.002)).rg - 0.5;
        float nr = 1.0 - smoothstep(20.0, 180.0, dist);
        vec2 gr = w.yz + (a*0.15 + b*0.16 + c0*0.14*nr + e*0.09) * mix(1.0, 0.42, smoothstep(80.0, 950.0, dist));
        vec3 n = normalize(vec3(-gr.x, 1.0, -gr.y));
        if (under > 0.5) n = -n;

        vec3 body = mix(uWaterShal, mix(uWaterMid, uWaterDeep, 1.0 - exp(-dep * 0.14)), 1.0 - exp(-dep * 0.48));
        body *= seaLight() * 1.52;

        float ca = 1.0 - abs(texture(tNoise, p*0.15 + t*0.012).r + texture(tNoise, p*0.18 - t*0.015 + 0.3).r - 1.0);
        body += uSunCol * pow(ca, 14.0) * 0.14 * exp(-dep * 0.48) * (1.0 - uNight) * (1.0 - uFog.w);

        vec3 vd = normalize(vP - cameraPosition);
        float nv = max(dot(-vd, n), 0.0);
        float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
        vec3 r = reflect(vd, n); r.y = abs(r.y); r = normalize(r);
        vec3 sky = skyBase(r);
        sky = mix(sky, uCloudLit * 0.8, 0.18 * uCover);
        float cs = cloudShadow(p);
        body *= mix(0.68, 1.0, cs);
        vec3 col = mix(body, sky, clamp(fres * 0.88, 0.0, 0.85));
        float sp = pow(max(dot(r, uLightDir), 0.0), 280.0) + 0.10 * pow(max(dot(r, uLightDir), 0.0), 36.0);
        col += mix(uSunCol * smoothstep(-0.03, 0.05, uSunDir.y), vec3(0.5, 0.6, 0.9), uNight) * sp * 3.6 * cs * (1.0 - 0.85 * uFog.w);

        float n1 = texture(tNoise, p*0.05 + vec2(0.0, t*0.01)).r;
        float n2 = texture(tNoise, p*0.21 - vec2(0.0, t*0.03)).g;
        float n3 = texture(tNoise, p*0.55).r;
        float ph = dep * 2.5 + t * 0.58 + n1 * 3.0;
        float cr = fract(ph / 6.2832);
        float line = smoothstep(0.0, 0.10, cr) * smoothstep(0.55, 0.10, cr);
        float zone = smoothstep(2.6, 0.45, dep) * smoothstep(0.02, 0.08, dep);
        float lace = smoothstep(0.42, 0.72, n2*0.6 + n3*0.4 + line*0.18 - 0.05);
        float foam = line * zone * lace * 0.95 + smoothstep(0.40, 0.0, dep + (n2 - 0.5) * 0.30) * (0.40 + 0.40 * n3);
        vec3 fc = (uSunCol * 0.62 * (1.0 - uNight) * (1.0 - 0.5 * uFog.w) * mix(0.5, 1.0, cs) + uHorizon * 0.45) * 0.96;
        col = mix(col, fc, clamp(foam, 0.0, 0.88));

        float path = dep / max(0.15, -vd.y + 0.12);
        float al = clamp(1.0 - exp(-path * 0.68) + fres * 0.55 + foam * 0.75, 0.0, 1.0) * smoothstep(0.0, 0.12, dep);
        if (under > 0.5) {
          col = mix(uZenith, uHorizon, 0.4) * 0.75 + vec3(0.0, 0.10, 0.10) * (1.0 - uNight);
          al = 0.82;
          gl_FragColor = vec4(col, al);
          return;
        }
        col = applyFog(col, cameraPosition, vP);
        gl_FragColor = vec4(col, al);
      }`,
  });

  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  scene.add(mesh);
  return mesh;
}
