// Adem Çimen: boyanabilir biyomları ve uWaterY seviyesini otomatik tanır.
import * as THREE from 'three';
import { HALF, patch } from './shared.js';
import { makeRng } from './rng.js';

export class Grass {
  constructor(scene) {
    this.scene = scene;
    this.u = { uC: { value: new THREE.Vector3() }, uL: { value: 100 } };
    this.mat = this.material();
  }
  setQuality(q) {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    if (!q.grass) return;
    const P = [], I = [], B = [], r = makeRng(3);
    for (let b = 0; b < 5; b++) {
      const a = r() * 6.28, d = r() * 0.17, x = Math.cos(a) * d, z = Math.sin(a) * d;
      const f = r() * 6.28, w = 0.026 + r() * 0.016, h = 0.65 + r() * 0.5, k = P.length / 3;
      for (let s = 0; s < 2; s++) {
        const t = s / 2;
        for (const e of [-1, 1]) {
          P.push(x + Math.cos(f) * w * e * (1 - t * 0.55), t, z + Math.sin(f) * w * e * (1 - t * 0.55));
          B.push(h, f, b / 5);
        }
      }
      P.push(x, 1, z); B.push(h, f, b / 5);
      I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 3));
    g.setIndex(I);
    const s = Math.ceil(Math.sqrt(q.grass)), o = new Float32Array(s * s * 4);
    let c = 0;
    for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
      o[c++] = (i + r()) / s; o[c++] = (j + r()) / s; o[c++] = r(); o[c++] = r();
    }
    g.setAttribute('iO', new THREE.InstancedBufferAttribute(o, 4));
    g.instanceCount = s * s;
    this.u.uL.value = q.grassR * 2;
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.scene.add(this.mesh);
  }
  update(cam, dir, groundY = 10) {
    const L = this.u.uL.value;
    this.u.uC.value.set(cam.x + dir.x * L * 0.33, cam.y, cam.z + dir.z * L * 0.33);
    if (this.mesh) this.mesh.visible = cam.y - groundY < 75;
  }
  material() {
    return patch(new THREE.MeshLambertMaterial({ side: 2 }), {
      key: 'wme-grass-v1',
      ground: true,
      snow: false,
      uniforms: this.u,
      translucent: 0.2,
      vpars: 'attribute vec3 aB; attribute vec4 iO; uniform vec3 uC; uniform float uL; varying vec3 vCol; varying vec4 vX; vec3 gn_;',
      vnormal: `vec2 g_=(iO.xy)*uL; g_=mod(g_-uC.xz,uL)-uL*0.5+uC.xz; vec2 gUV_=wuv(g_); vec4 gA_=textureLod(tSurfA,gUV_,0.0),gB_=textureLod(tSurfB,gUV_,0.0); vec4 gN4_=textureLod(tNormal,gUV_,0.0); vec2 gq_=gN4_.xy*2.0-1.0; gn_=vec3(gq_.x,sqrt(max(0.02,1.0-dot(gq_,gq_))),gq_.y); objectNormal=normalize(gn_+vec3(0.0,0.35,0.0));`,
      vert: `{ float y=hAt(g_); vec4 n1=textureLod(tNoise,g_*0.021+0.37,0.0), n2=textureLod(tNoise,g_*0.09,0.0); float d=distance(g_,cameraPosition.xz); float R=uL*0.62;
        vec4 biA=textureLod(tBiomeA,gUV_,0.0); vec4 biB=textureLod(tBiomeB,gUV_,0.0);
        float blockBiome = max(biA.g, max(biA.b, max(biB.b, biB.a)));
        float desertMask = smoothstep(0.25, 0.72, biA.r);
        float swampMask = smoothstep(0.25, 0.72, biA.a);
        float wheat=step(0.45,gA_.g)*step(0.05,uWheatH), crop=gA_.b;
        float dens=(1.0-smoothstep(0.12,0.4,gA_.r))*(1.0-smoothstep(0.25,0.72,blockBiome));
        dens*=mix(1.0, 0.14, desertMask);
        dens*=1.0-smoothstep(0.35,0.95,gA_.a)*0.62*(1.0-wheat);
        dens*=smoothstep(uWaterY+0.6,uWaterY+1.9,y+(n2.g-0.5))*(1.0-gB_.b*0.9)*smoothstep(0.70,0.82,gn_.y);
        dens*=1.0-smoothstep(0.1,0.5,crop); dens=max(dens,wheat);
        float keep=step(iO.z,dens);
        float tall=mix(0.30+0.62*smoothstep(0.35,0.8,n1.g)*smoothstep(0.2,0.7,n2.r),1.05*uWheatH,wheat);
        tall*=mix(1.0, 1.48, swampMask);
        tall*=0.72+0.56*iO.w; tall*=1.0-uSnow*0.55*(1.0-wheat);
        float fade=1.0-smoothstep(R*0.62,R,d);
        float h=tall*aB.x*keep*fade*step(abs(g_.x),${HALF - 2}.0)*step(abs(g_.y),${HALF - 2}.0);
        float t=position.y;
        float fl=(1.0-wheat)*step(0.93,fract(iO.w*7.31+iO.z*3.7))*step(0.38,n1.r)*step(aB.z,0.25)*(1.0-uAutumn)*(1.0-uSnow)*(1.0-biA.a); fl*=max(uSpring,0.6);
        float a=iO.w*6.283; mat2 ro=mat2(cos(a),-sin(a),sin(a),cos(a));
        vec2 lp=ro*position.xz*mix(1.0,0.8,wheat)*(1.0+smoothstep(20.0,60.0,d)*1.7);
        if(fl>0.5){ h*=1.25; }
        float wv=textureLod(tNoise,g_*0.006-uTime*vec2(0.035,0.014),0.0).r;
        float bend=(0.18+0.55*wv)*uWind+0.16; vec2 wd=vec2(0.93,0.37);
        vec2 b=wd*bend*t*t*h*0.8+vec2(cos(aB.y*3.0+a),sin(aB.y*3.0+a))*t*t*h*0.32;
        b+=vec2(sin(uTime*2.8+g_.x*1.7+aB.y),cos(uTime*2.3+g_.y*1.9))*0.035*t*t*uWind;
        transformed=vec3(g_.x+lp.x+b.x,y+t*h*(1.0-0.25*dot(b,b))-0.03,g_.y+lp.y+b.y);
        if(fl>0.5&&h>0.05){ b=wd*bend*h*0.5+vec2(cos(a),sin(a))*(0.1+aB.z); int vi=gl_VertexID%5; float pa=vi==0?-2.2:vi==1?-0.94:vi==2?2.83:vi==3?0.31:1.57; pa+=a; float pr=0.032+0.026*iO.w; transformed=vec3(g_.x+b.x+cos(pa)*pr,y+h*0.8+sin(pa)*pr*0.45,g_.y+b.y+sin(pa)*pr); }
        if(h<0.03) transformed=vec3(0.0,-1e4,0.0);
        vec3 c=grassTone(g_,y);
        c=mix(c,vec3(0.66,0.56,0.28),desertMask*0.88);
        c=mix(c,vec3(0.45,0.36,0.16),biB.r*0.75);
        c=mix(c,vec3(0.22,0.26,0.12),biA.a*0.88);
        c=mix(c,vec3(0.72,0.48,0.45),biB.g*0.6);
        vec3 tip=c*1.32+vec3(0.02,0.022,0.004);
        vCol=mix(c*mix(0.5,0.72,smoothstep(8.0,45.0,d)),tip,smoothstep(0.0,1.0,t))*(0.85+0.3*iO.z);
        vCol=mix(vCol,mix(uWheat*0.55,uWheat*1.35,t)*(0.85+0.3*iO.w),wheat);
        vCol*=1.0-gA_.a*0.35;
        vCol=mix(vCol,vec3(0.80,0.86,0.95),uSnow*mix(0.35,0.95,t)*(1.0-wheat));
        vX=vec4(t,fl,fract(iO.w*31.7),wheat); }`,
      pars: 'varying vec3 vCol; varying vec4 vX;',
      frag: 'diffuseColor.rgb=vCol*(1.0-uWet*0.25); if(vX.y>0.5){ vec3 fc=vX.z<0.35?vec3(0.95,0.92,0.86):vX.z<0.6?vec3(0.95,0.72,0.12):vX.z<0.8?vec3(0.75,0.09,0.07):vec3(0.42,0.33,0.85); diffuseColor.rgb=fc; }',
      normal: 'float faceDirection=1.0; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;',
    });
  }
}
