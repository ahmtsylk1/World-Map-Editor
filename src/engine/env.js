// Gökyüzü, bulutlar, yağmur/kar, rüzgar ve manuel iklim geçersiz kılma destekli Adem ortam motoru.
import * as THREE from 'three';
import { U, shaderMat } from './shared.js';
import { makeRng } from './rng.js';

const C = (h) => new THREE.Color(h);
const KEYS = [
  [-0.30, '#060c1f', '#101c38', '#8fb0ff', 0.85, '#000000', '#4a6bb0', '#1c2434', 1.0, '#26324f', '#0d1326', 1.35],
  [-0.10, '#132246', '#3a3f66', '#8fb0ff', 0.35, '#5a2c30', '#5a74b8', '#2a2a38', 1.0, '#5c506e', '#1c2340', 1.30],
  [-0.01, '#2d4a80', '#c98a68', '#ff8a4a', 0.55, '#ff7a35', '#8094c4', '#3a2c2a', 0.85, '#ffab7a', '#5a4f70', 1.18],
  [0.10, '#3f70b0', '#efc08a', '#ffa858', 3.1, '#ffa050', '#b4bcd8', '#7a6246', 1.0, '#ffdcae', '#8a7c92', 1.06],
  [0.28, '#3c7cc8', '#e2d6b8', '#ffd090', 4.3, '#ffcf90', '#b8c8e6', '#8a7650', 1.15, '#fff0d4', '#98a4bc', 1.0],
  [0.60, '#2f74c8', '#b4d4ea', '#fff0d2', 4.7, '#fff0d0', '#b4cdf0', '#8a8458', 1.25, '#ffffff', '#a6b8d0', 0.95],
].map((k) => k.map((v) => (typeof v === 'string' ? C(v) : v)));

export class Sky {
  constructor(scene, q, im) {
    this.scene = scene;
    this.sun = new THREE.DirectionalLight('#fff', 4);
    this.sun.castShadow = true;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight('#abc', '#654', 1);
    scene.add(this.hemi);
    this.exposure = 1;
    this.v = KEYS[5].map((x) => (x.clone ? x.clone() : x));

    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), shaderMat({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position*1000.0,1.0); gl_Position=p.xyww; }',
      fragmentShader: /* glsl */ `varying vec3 vD;
        float cl(vec2 p){ vec2 w=uTime*vec2(0.0011,0.0004); float a=texture(tNoise,p*0.055+w).a; float b=texture(tNoise,p*0.21+w*2.3+0.31).r; float c=texture(tNoise,p*0.62+w*3.0).g; return a*0.70+b*0.22+c*0.10; }
        void main(){ vec3 d=normalize(vD); vec3 c=skyBase(d); float s=max(dot(d,uSunDir),0.0);
          float vis=smoothstep(-0.12,0.0,uSunDir.y);
          if(uNight>0.02&&d.y>0.0){
            vec2 g=vec2(atan(d.z,d.x)*60.0,asin(d.y)*76.0); vec2 id=floor(g); float r=h21(id);
            vec2 o=fract(g)-0.5-0.35*(vec2(h21(id+3.1),h21(id+7.7))-0.5);
            float st=step(0.955,r)*smoothstep(0.11,0.0,length(o*vec2(cos(asin(d.y)),1.0)))*(0.6+0.4*sin(uTime*2.0+r*90.0));
            c+=vec3(0.8,0.9,1.1)*st*uNight*smoothstep(0.02,0.25,d.y)*1.5;
            float m=dot(d,uLightDir); float moon=smoothstep(0.99955,0.9997,m);
            c+=uNight*(vec3(1.5,1.6,1.8)*moon*(0.75+0.25*texture(tNoise,d.xz*9.0).r)+vec3(0.25,0.35,0.6)*pow(max(m,0.0),180.0)*0.8);
          }
          if(d.y>0.01){
            vec2 p=d.xz/(d.y+0.16), t=uTime*vec2(0.0009,0.0003);
            vec2 wq=vec2(p.x*0.86+p.y*0.5,p.y*0.86-p.x*0.5); wq+=0.25*(texture(tNoise,wq*0.07).rg-0.5);
            float w1=texture(tNoise,vec2(wq.x*0.028,wq.y*0.15)+t).a, w2=texture(tNoise,vec2(wq.x*0.10,wq.y*0.62)+t*2.0+0.3).r, w3=texture(tNoise,wq*0.021+0.6).a;
            float wa=smoothstep(0.50,0.95,w1*0.62+w2*0.42)*smoothstep(0.35,0.65,w3)*smoothstep(0.06,0.32,d.y)*0.42;
            c=mix(c,mix(uCloudLit,skyBase(d),0.25)+uGlow*pow(s,10.0)*0.4*vis,wa);
            float k=smoothstep(0.58,0.93,uCover);
            if(k>0.0){
              float n=cl(p*1.15), n2=cl(p*1.15+normalize(uLightDir.xz+1e-4)*0.16);
              float a=k*smoothstep(0.62-k*0.62,1.02-k*0.60,n)*smoothstep(0.01,0.16,d.y);
              c=mix(c,mix(uCloudDark,uCloudLit,clamp(0.42+(n-n2)*2.4-(n-0.5)*0.5,0.0,0.9)),a*0.95);
              vis*=1.0-a*0.95;
            }
          }
          c+=vis*(uSunCol*smoothstep(0.99955,0.99975,s)*9.0+uGlow*pow(s,350.0)*1.4);
          gl_FragColor=vec4(c,1.0);
        }`,
    }));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);
    this.clouds(scene, im);
    this.setQuality(q);
  }

  clouds(scene, im) {
    const t = new THREE.Texture(im.clouds);
    Object.assign(t, { format: THREE.RedFormat, flipY: false, anisotropy: 4, unpackAlignment: 1, needsUpdate: true });
    const r = makeRng(20), L = [];
    const ring = (n, d0, d1, s0, s1) => {
      for (let i = 0; i < n; i++) L.push({ a: ((i + r.range(0.1, 0.9)) / n) * 6.28319, d: r.range(d0, d1), s: r.range(s0, s1), c: r.int(0, 7), f: r() < 0.5 ? -1 : 1, t: ((i * 0.618) % 1) * 0.72 + r() * 0.05 });
    };
    ring(22, 8, 11, 2.4, 3.8);
    ring(14, 4.4, 6.5, 1.6, 2.6);
    ring(8, 2.9, 3.9, 1.1, 1.8);
    L.sort((a, b) => b.d - a.d);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(L.flatMap((o) => [o.a, o.d, o.s, o.c])), 4));
    g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(L.flatMap((o) => [o.f, o.t])), 2));
    g.instanceCount = L.length;
    const m = shaderMat({
      uniforms: { tC: { value: t } }, transparent: true, depthWrite: false, side: 2,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 iA; attribute vec2 iB; varying vec2 vQ; varying vec3 vD,vW; varying vec4 vK; void main(){ float az=iA.x+uTime*0.0011/iA.y*(0.5+0.5*uWind), el=atan(0.92/iA.y)-0.035; vec3 c=vec3(cos(az)*cos(el),sin(el),sin(az)*cos(el)), r=vec3(-sin(az),0.0,cos(az)), u=cross(r,c); u*=sign(u.y); float w=iA.z/iA.y; vec3 d=c+r*position.x*w+u*position.y*w;
        vD=d; vQ=vec2(position.x*0.5+0.5,position.y); vec3 l=uLightDir; vW=vec3(dot(l,r),dot(l,u),dot(l,c)); vK=vec4(iA.w,iB.x,smoothstep(iB.y,iB.y+0.10,uCover),smoothstep(2.0,11.0,iA.y)); vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(d*1000.0,1.0); gl_Position=vK.z<0.004?vec4(2.0,2.0,2.0,1.0):p.xyww; }`,
      fragmentShader: `varying vec2 vQ; varying vec3 vD,vW; varying vec4 vK; uniform sampler2D tC;
        float layer(vec2 q, float m){ float k=floor(vK.x+0.5), row=floor(k*0.25+0.01); return texture(tC,vec2((k-row*4.0+q.x)*0.25,(m*2.0+row+1.0-q.y)*0.1)).r; }
        void main(){ vec2 q=vQ; q+=(texture(tNoise,q*vec2(0.55,0.28)+vK.x*0.17+uTime*0.0009).rg-0.5)*0.022; q=clamp(q,vec2(0.004),vec2(0.996)); if(vK.y<0.0) q.x=1.0-q.x; float a=layer(q,0.0); if(a<0.004) discard;
          float R=layer(q,1.0),T=layer(q,2.0),L=layer(q,3.0),F=layer(q,4.0); float lx=vW.x*vK.y; vec3 w=vec3(lx,vW.y,vW.z); w*=w; float bk=max(w.z*sign(vW.z),0.0), fr=w.z-bk;
          float li=(lx>0.0?R:L)*w.x+(vW.y>0.0?T:T*0.3)*w.y+F*fr+(T*0.35+F*0.10+0.10*a)*bk; li=li*1.25+0.05*a; float amb=0.48*a+0.52*T; vec3 d=normalize(vD); float s=max(dot(d,uSunDir),0.0), vis=smoothstep(-0.12,0.0,uSunDir.y);
          vec3 c=uCloudDark*amb*0.86+(uCloudLit*1.08-uCloudDark*0.55)*li; c+=uGlow*(pow(s,14.0)*a*(1.0-a)*3.0+pow(s,5.0)*(0.10*a+0.16*li))*vis; c=mix(c,skyBase(d)*a,0.10+0.38*vK.w); c*=1.0-0.30*smoothstep(0.70,0.95,uCover); gl_FragColor=vec4(max(c,0.0),a)*vK.z; }`,
    });
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    o.renderOrder = -9;
    scene.add(o);
    this.cloudMesh = o;
  }

  setQuality(q) {
    const s = this.sun.shadow;
    this.r = q.shadowR;
    s.mapSize.set(q.shadow, q.shadow);
    if (s.map) { s.map.dispose(); s.map = null; }
    Object.assign(s.camera, { left: -this.r, right: this.r, top: this.r, bottom: -this.r, near: 1, far: 760 });
    s.camera.updateProjectionMatrix();
    s.bias = -0.0008;
    s.normalBias = 0.12 + (this.r / q.shadow) * 1.1;
    s.radius = 2.0;
    this.sun.castShadow = q.shadow > 0;
  }

  update(clock, cam, dir, weather, opts = {}) {
    const fogMul = opts.fogMul ?? 1.0;
    const expMul = opts.exposureMul ?? 1.0;
    const sd = new THREE.Vector3(...clock.sunDirection()).normalize();
    const e = sd.y, ek = e < -0.01 ? -0.01 + (e + 0.01) * 0.5 : e;
    let i = 0;
    while (i < KEYS.length - 2 && ek > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1], t = Math.min(1, Math.max(0, (ek - a[0]) / (b[0] - a[0]))), v = this.v;
    for (let k = 1; k < a.length; k++) if (a[k].isColor) v[k].copy(a[k]).lerp(b[k], t); else v[k] = a[k] + (b[k] - a[k]) * t;

    const g = weather.gloom;
    const grey = (c, amt, br) => {
      const l = c.r * 0.3 + c.g * 0.55 + c.b * 0.15;
      c.lerp(new THREE.Color(l * 0.94, l, l * 1.08).multiplyScalar(br), amt * g);
    };
    grey(v[1], 0.85, 0.95); grey(v[2], 0.85, 0.72); grey(v[9], 0.85, 0.62); grey(v[10], 0.8, 0.55); grey(v[6], 0.6, 0.95);

    const night = 1 - Math.min(1, Math.max(0, (e + 0.2) / 0.27));
    U.uNight.value = night * night * (3 - 2 * night);
    U.uZenith.value.copy(v[1]); U.uHorizon.value.copy(v[2]); U.uSunDir.value.copy(sd);
    U.uGlow.value.copy(v[5]).multiplyScalar(1 - g * 0.85);
    U.uCloudLit.value.copy(v[9]); U.uCloudDark.value.copy(v[10]); U.uSunCol.value.copy(v[3]);

    const useMoon = e < -0.05;
    const ld = useMoon ? new THREE.Vector3(-sd.x * 0.8 - 0.2, Math.max(0.35, -sd.y), 0.35).normalize() : sd.clone().setY(Math.max(sd.y, 0.035)).normalize();
    U.uLightDir.value.copy(ld);
    const dip = Math.min(1, Math.abs(e + 0.05) / 0.045);
    this.sun.color.copy(v[3]);
    this.sun.intensity = v[4] * dip * (1 - g * 0.8);
    this.hemi.color.copy(v[6]);
    this.hemi.groundColor.copy(v[7]);
    this.hemi.intensity = v[8] * (1 + g * 0.15) * 1.95;
    this.exposure = v[11] * expMul;

    const h = clock.hour;
    const mist = Math.exp(-(((h - 6.6) / 1.5) ** 2)) + 0.35 * Math.exp(-(((h - 19.5) / 1.6) ** 2));
    const baseFog = Math.min(0.00028, 0.0006 + 0.0028 * mist + g * 0.0018 + night * 0.0003);
    U.uFog.value.set(baseFog * fogMul, 0.02 + 0.02 * mist, mist, g);

    const S = this.r, tx = (2 * S) / this.sun.shadow.mapSize.x;
    const c = new THREE.Vector3(cam.x + dir.x * S * 0.55, cam.y - Math.min(35, cam.y * 0.32), cam.z + dir.z * S * 0.55);
    const z = ld, x = new THREE.Vector3(z.z, 0, -z.x).normalize(), y = new THREE.Vector3().crossVectors(z, x);
    const px = Math.round(c.dot(x) / tx) * tx, py = Math.round(c.dot(y) / tx) * tx, pz = c.dot(z);
    c.set(0, 0, 0).addScaledVector(x, px).addScaledVector(y, py).addScaledVector(z, pz);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(z, 340);
    this.sun.target.updateMatrixWorld();
  }
}

export class Weather {
  constructor(scene) {
    this.gloom = 0; this.rain = 0; this.snow = 0;
    this.u = { uAmt: { value: 0 }, uAmtS: { value: 0 } };
    const N = 5000;
    const mk = (vs, fs, amt, n = N) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const a = new Float32Array(n * 4);
      for (let i = 0; i < a.length; i++) a[i] = Math.random();
      g.setAttribute('iS', new THREE.InstancedBufferAttribute(a, 4));
      g.instanceCount = n;
      const m = new THREE.Mesh(g, shaderMat({
        transparent: true, depthWrite: false, side: 2, uniforms: { uAmt: amt },
        vertexShader: 'attribute vec4 iS; uniform float uAmt; varying vec2 vU; varying float vA; vec3 wrap(vec3 s, vec3 b, vec3 v){ vec3 p=s*b+v; return mod(p-cameraPosition,b)-b*0.5+cameraPosition; } ' + vs,
        fragmentShader: 'varying vec2 vU; varying float vA; uniform float uAmt; ' + fs,
      }));
      m.frustumCulled = false;
      m.renderOrder = 7;
      scene.add(m);
      return m;
    };
    this.mR = mk('void main(){ vU=position.xy; vec3 p=wrap(iS.xyz,vec3(56.0,32.0,56.0),vec3(uTime*2.0,-uTime*24.0,0.0)); vec3 d=normalize(vec3(-0.085,1.0,0.0)); vec3 v=normalize(p-cameraPosition), r=normalize(cross(v,d)); vA=step(iS.w,uAmt)*smoothstep(1.0,3.0,distance(p,cameraPosition)); p+=d*position.y*0.8+r*position.x*0.018; if(p.y<hAt(p.xz)) vA=0.0; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0); }', 'void main(){ if(vA<=0.0) discard; gl_FragColor=vec4(uHorizon*0.8+0.12,0.34*vA*(1.0-abs(vU.x)*1.6)); }', this.u.uAmt);
    this.mS = mk('void main(){ vU=position.xy*2.0-vec2(0.0,1.0); vec3 p=wrap(iS.xyz,vec3(56.0,32.0,56.0),vec3(uTime*0.8+sin(uTime*0.7+iS.w*30.0)*0.8,-uTime*(1.3+iS.w),cos(uTime*0.6+iS.x*30.0)*0.8)); vA=step(iS.w,uAmt)*smoothstep(0.6,2.0,distance(p,cameraPosition)); if(p.y<hAt(p.xz)) vA=0.0; vec4 mv=viewMatrix*vec4(p,1.0); mv.xy+=(position.xy-vec2(0.0,0.5))*(0.055+0.05*iS.x); gl_Position=projectionMatrix*mv; }', 'void main(){ float a=smoothstep(1.0,0.35,length(vU))*vA; if(a<0.02) discard; gl_FragColor=vec4(vec3(0.88,0.92,1.0)*(0.3+0.7*(1.0-uNight)),a*0.9); }', this.u.uAmtS);
  }
  update(dt, mode, season, opts = {}) {
    const k = Math.min(1, dt * 1.4), to = (a, b) => a + (b - a) * k;
    const win = season === 3 || (opts.snowOverride >= 0.55);
    this.gloom = to(this.gloom, [0, 0.45, 0.88][mode] || 0);
    this.rain = to(this.rain, mode === 2 && !win ? 1 : 0);
    this.snow = to(this.snow, mode === 2 && win ? 1 : 0);
    this.u.uAmt.value = this.rain;
    this.u.uAmtS.value = this.snow;
    this.mR.visible = this.rain > 0.02;
    this.mS.visible = this.snow > 0.02;
    const targetWet = opts.wetOverride >= 0 ? opts.wetOverride : this.rain;
    const targetCover = opts.cloudCover >= 0 ? opts.cloudCover : [0.47, 0.74, 0.95][mode];
    const targetWind = ([0.8, 1.1, 1.6][mode] || 1.0) * (opts.windMul ?? 1.0);
    U.uWet.value = to(U.uWet.value, targetWet);
    U.uCover.value = to(U.uCover.value, targetCover);
    U.uWind.value = to(U.uWind.value, targetWind);
  }
}

export class Birds {
  constructor(scene, world) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.22, 0, 0, -0.25, -0.75, 0, -0.08, 0, 0, 0.22, 0.75, 0, -0.08, 0, 0, -0.25], 3));
    const n = 36, a = new Float32Array(n * 4);
    const anchors = [[0, 0], [-200, -160], [220, -120], [100, 220]];
    for (let i = 0; i < n; i++) {
      const s = anchors[i % anchors.length];
      a.set([s[0] + Math.random() * 40, Math.max(world.waterY + 32, world.heightAt(s[0], s[1]) + 28) + Math.random() * 24, s[1] + Math.random() * 40, Math.random()], i * 4);
    }
    g.setAttribute('iB', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = n;
    const m = new THREE.Mesh(g, shaderMat({
      side: 2,
      vertexShader: 'attribute vec4 iB; varying vec3 vP; void main(){ float t=uTime*(0.16+iB.w*0.07)+iB.w*40.0, R=35.0+iB.w*80.0; vec3 c=iB.xyz+vec3(cos(t)*R,sin(t*2.3)*3.0,sin(t*0.93)*R); vec3 f=normalize(vec3(-sin(t),0.0,cos(t*0.93))), r=vec3(f.z,0.0,-f.x); float fl=sin(uTime*9.0+iB.w*60.0)*smoothstep(-0.2,0.5,sin(uTime*0.8+iB.w*20.0)); vec3 p=c+f*position.z+r*position.x+vec3(0.0,abs(position.x)*(0.25+fl*0.7),0.0); vP=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0); }',
      fragmentShader: 'varying vec3 vP; void main(){ if(uNight>0.6) discard; gl_FragColor=vec4(applyFog(vec3(0.05,0.045,0.05),cameraPosition,vP),1.0); }',
    }));
    m.frustumCulled = false;
    scene.add(m);
  }
}
