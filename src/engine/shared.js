// Tüm malzemelerin paylaştığı ışık, sis, kar, su seviyesi, biyom ve bölge uniform'ları.
import * as THREE from 'three';

export const SIZE = 1536;
export const HALF = SIZE / 2;
export const N = SIZE + 1;
export const MAP_RES = 512;

const C = (h) => new THREE.Color(h);

export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
  uSunCol: { value: C('#fff0d2') },
  uLightDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
  uZenith: { value: C('#2f74c8') },
  uHorizon: { value: C('#b4d4ea') },
  uGlow: { value: C('#fff0d0') },
  uCloudLit: { value: C('#ffffff') },
  uCloudDark: { value: C('#98a4bc') },
  uFog: { value: new THREE.Vector4(0.0005, 0.02, 0, 0) },
  uNight: { value: 0 },
  uCover: { value: 0.45 },
  uWind: { value: 1 },
  uSnow: { value: 0 },
  uWet: { value: 0 },
  uLeaf: { value: 1 },
  uSpring: { value: 0 },
  uAutumn: { value: 0 },
  uGrassA: { value: C('#66913a') },
  uGrassB: { value: C('#8aa34a') },
  uGrassDry: { value: C('#bba95e') },
  uWheat: { value: C('#dba63c') },
  uCropCol: { value: C('#4f8030') },
  uWheatH: { value: 1 },

  // Canlı editör uniform'ları
  uWaterY: { value: 10.0 },
  uWaterShal: { value: C('#186c65') },
  uWaterMid: { value: C('#053744') },
  uWaterDeep: { value: C('#021826') },
  uRegionOverlay: { value: new THREE.Vector3(0.0, 1.0, 0.0) }, // x=dolgu opaklığı, y=sınır açık, z=seçili id/255
  uBrush: { value: new THREE.Vector4(0, 0, 0, 0.4) }, // x,y=dünya cx,cz, z=yarıçap (<=0 gizli), w=falloff oranı
  uBrushCol: { value: C('#62e88c') },
  uSlopeOverlay: { value: new THREE.Vector2(0.0, 0.788) }, // x=opaklık, y=cos(maxSlopeDeg)
  uUnderwater: { value: 0.0 },

  tHeight: { value: null },
  tNormal: { value: null },
  tSurfA: { value: null },
  tSurfB: { value: null },
  tBiomeA: { value: null },
  tBiomeB: { value: null },
  tRegion: { value: null },
  tRegionPal: { value: null },
  tNoise: { value: null },
  tGrass: { value: null },
  tDirt: { value: null },
  tCobble: { value: null },
  tRock: { value: null },
};

export function makeNoiseTexture(size = 512) {
  const data = new Uint8Array(size * size * 4);
  const lat = (p, s) => {
    const a = new Float32Array(p * p);
    let r = s;
    for (let i = 0; i < a.length; i++) {
      r = (Math.imul(r, 1664525) + 1013904223) | 0;
      a[i] = (r >>> 8) / 16777216;
    }
    return a;
  };
  const layer = (p, s) => {
    const a = lat(p, s);
    return (x, y) => {
      const fx = x * p, fy = y * p, i = Math.floor(fx), j = Math.floor(fy);
      let u = fx - i, v = fy - j;
      u = u * u * (3 - 2 * u);
      v = v * v * (3 - 2 * v);
      const g = (a1, b1) => a[(b1 % p) * p + (a1 % p)];
      return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
    };
  };
  const fbm = (p, o, s, gain = 0.5) => {
    const L = [];
    for (let k = 0; k < o; k++) L.push(layer(p << k, s + k * 77));
    return (x, y) => {
      let v = 0, a = 1, t = 0;
      for (const l of L) { v += a * l(x, y); t += a; a *= gain; }
      return v / t;
    };
  };
  const A = fbm(4, 6, 11), B = fbm(16, 5, 91), D = fbm(5, 6, 301, 0.55);
  const pts = lat(24, 5), pts2 = lat(24, 9);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i / size, y = j / size, o = (j * size + i) * 4;
    const cx = Math.floor(x * 24), cy = Math.floor(y * 24);
    let m = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const q = ((cy + b + 24) % 24) * 24 + ((cx + a + 24) % 24);
      const dx = cx + a + pts[q] - x * 24, dy = cy + b + pts2[q] - y * 24;
      m = Math.min(m, dx * dx + dy * dy);
    }
    const st = (v) => 255 * Math.min(1, Math.max(0, (v - 0.5) * 1.9 + 0.5));
    data[o] = st(A(x, y));
    data[o + 1] = st(B(x, y));
    data[o + 2] = 255 * Math.min(1, Math.sqrt(m));
    data[o + 3] = st(D(x, y));
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export const GLSL_COMMON = /* glsl */ `
uniform float uTime, uNight, uCover, uWind, uSnow, uWet, uLeaf, uSpring, uAutumn, uWheatH, uWaterY;
uniform vec3 uSunDir, uSunCol, uLightDir, uZenith, uHorizon, uGlow, uCloudLit, uCloudDark;
uniform vec3 uWaterShal, uWaterMid, uWaterDeep, uRegionOverlay, uBrushCol;
uniform vec4 uFog, uBrush;
uniform vec2 uSlopeOverlay;
uniform sampler2D tNoise, tNormal, tSurfA, tSurfB, tBiomeA, tBiomeB, tRegion, tRegionPal;
uniform highp sampler2D tHeight;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec3 skyBase(vec3 d){
  float h=max(d.y,0.0);
  vec3 c=mix(uHorizon,uZenith,1.0-exp(-h*4.2));
  float s=max(dot(d,uSunDir),0.0);
  c+=uGlow*(pow(s,5.0)*0.22+pow(s,40.0)*0.35)*(1.0-smoothstep(0.0,0.9,h)*0.6);
  return c;
}
float fogAmount(vec3 cam, vec3 p){
  vec3 v=p-cam; float dist=length(v), b=uFog.y, dy=v.y;
  float k=abs(dy*b)<1e-3?1.0:(1.0-exp(-dy*b))/(dy*b);
  float a=uFog.x*exp(-max(cam.y,0.0)*b)*k*dist;
  float haze=dist*0.00014;
  return 1.0-exp(-(a+haze)*smoothstep(4.0,70.0,dist));
}
vec3 applyFog(vec3 col, vec3 cam, vec3 p){
  vec3 d=normalize(p-cam); d.y=max(d.y,0.0)*0.35+0.02; d=normalize(d);
  return mix(col,skyBase(d),clamp(fogAmount(cam,p),0.0,1.0));
}
float cloudShadow(vec2 xz){
  float n=texture(tNoise,xz*0.00085+uTime*vec2(0.0011,0.0004)).a;
  return mix(1.0,0.44,smoothstep(1.02-uCover,1.22-uCover,n));
}
vec2 wuv(vec2 xz){ return (xz+${HALF}.0)/${SIZE}.0; }
float hAt(vec2 xz){
  vec2 f=clamp(xz+${HALF}.0,vec2(0.0),vec2(${SIZE}.0-0.01));
  ivec2 i=ivec2(f); f-=vec2(i);
  float a=texelFetch(tHeight,i,0).r,b=texelFetch(tHeight,i+ivec2(1,0),0).r,c=texelFetch(tHeight,i+ivec2(0,1),0).r,d=texelFetch(tHeight,i+ivec2(1,1),0).r;
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
vec4 nAt(vec2 xz){
  vec4 t=texture(tNormal,wuv(xz));
  vec2 n=t.xy*2.0-1.0;
  return vec4(n.x,sqrt(max(0.02,1.0-dot(n,n))),n.y,t.z);
}
`;

export const GLSL_GROUND = /* glsl */ `
uniform vec3 uGrassA,uGrassB,uGrassDry,uWheat,uCropCol;
vec3 grassTone(vec2 p, float y){
  vec4 a=texture(tNoise,p*0.0031), b=texture(tNoise,p*0.021+0.37);
  vec3 c=mix(uGrassA,uGrassB,smoothstep(0.25,0.8,a.r*0.65+b.g*0.35));
  c=mix(c,uGrassDry,smoothstep(0.62,0.95,a.g*0.55+b.r*0.5)*0.55+smoothstep(uWaterY+68.0,uWaterY+150.0,y)*0.35);
  return c;
}
`;

const VS_PARS = 'varying vec3 vWPos;\n';
const shadowed = (translucent, custom) => `
  #include <lights_fragment_begin>
  { float cs_=cloudShadow(vWPos.xz); reflectedLight.directDiffuse*=cs_;
    ${translucent ? `float bl_=pow(max(dot(normalize(vWPos-cameraPosition),uLightDir),0.0),3.0);
    reflectedLight.directDiffuse+=directLight.color*diffuseColor.rgb*vec3(0.95,1.05,0.6)*(${translucent}*(0.25+bl_))*cs_;` : ''}
    ${custom || ''}
  }
`;

export function patch(mat, opts = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, opts.uniforms || {});
    mat.userData.shader = sh;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VS_PARS + GLSL_COMMON + (opts.ground ? GLSL_GROUND : '') + (opts.vpars || ''))
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + (opts.vnormal || ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (opts.vert || ''))
      .replace('#include <fog_vertex>', `vec4 wp_=vec4(transformed,1.0);
        #ifdef USE_INSTANCING
        wp_=instanceMatrix*wp_;
        #endif
        vWPos=(modelMatrix*wp_).xyz;`);
    let f = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + VS_PARS + GLSL_COMMON + (opts.ground ? GLSL_GROUND : ''))
      .replace('#include <normal_pars_fragment>', '#include <normal_pars_fragment>\n' + (opts.pars || ''))
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb=applyFog(gl_FragColor.rgb,cameraPosition,vWPos);')
      .replace('#include <lights_fragment_begin>', shadowed(opts.translucent, opts.light));
    if (opts.normal) f = f.replace('#include <normal_fragment_begin>', opts.normal);
    if (opts.emissive) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + opts.emissive);
    const snow = opts.snow === false ? '' : `{ vec3 wn_=normalize((vec4(normalize(vNormal),0.0)*viewMatrix).xyz); float sn_=uSnow*smoothstep(0.28,0.56,wn_.y+(texture(tNoise,vWPos.xz*0.11).g-0.5)*0.22)*${opts.snowMul || '1.0'}; diffuseColor.rgb=mix(diffuseColor.rgb*(1.0-uWet*0.32),vec3(0.82,0.87,0.95),sn_); }`;
    f = f.replace('#include <color_fragment>', '#include <color_fragment>\n' + (opts.frag || '') + snow);
    sh.fragmentShader = f;
  };
  const key = opts.key || JSON.stringify([opts.vert, opts.frag, opts.normal, opts.pars, opts.vpars, opts.translucent, opts.snow, opts.snowMul, opts.ground, opts.emissive]);
  mat.customProgramCacheKey = () => key;
  mat.fog = false;
  return mat;
}

export function shaderMat(o) {
  return new THREE.ShaderMaterial({
    ...o,
    uniforms: { ...U, ...(o.uniforms || {}) },
    vertexShader: GLSL_COMMON + o.vertexShader,
    fragmentShader: GLSL_COMMON + o.fragmentShader,
  });
}
