import * as THREE from 'three';
import { U } from './shared.js';

const VS = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.0,1.0); }';
export class Post {
  constructor(R) {
    this.R = R;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.sc = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.sc.add(this.quad);
    const m = (u, f, d = {}) => new THREE.ShaderMaterial({ uniforms: u, vertexShader: VS, fragmentShader: 'varying vec2 v;\n' + f, depthTest: false, depthWrite: false, defines: d });
    const T = () => ({ value: null });
    this.down = m({ t: T(), e: { value: new THREE.Vector2() }, k: { value: 0 } }, 'uniform sampler2D t; uniform vec2 e; uniform float k; void main(){ vec3 c=vec3(0.0); c+=texture2D(t,v+e*vec2(1,1)).rgb+texture2D(t,v+e*vec2(-1,1)).rgb+texture2D(t,v+e*vec2(1,-1)).rgb+texture2D(t,v+e*vec2(-1,-1)).rgb; c*=0.25; c=min(c,vec3(14.0)); if(k>0.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(0.75,2.0,l); } gl_FragColor=vec4(c,1.0); }');
    this.up = m({ t: T(), e: { value: new THREE.Vector2() } }, 'uniform sampler2D t; uniform vec2 e; void main(){ vec3 c=texture2D(t,v).rgb*4.0; c+=(texture2D(t,v+vec2(e.x,0)).rgb+texture2D(t,v-vec2(e.x,0)).rgb+texture2D(t,v+vec2(0,e.y)).rgb+texture2D(t,v-vec2(0,e.y)).rgb)*2.0; c+=texture2D(t,v+e).rgb+texture2D(t,v-e).rgb+texture2D(t,v+vec2(e.x,-e.y)).rgb+texture2D(t,v+vec2(-e.x,e.y)).rgb; gl_FragColor=vec4(c/16.0,1.0); }');
    this.up.blending = THREE.AdditiveBlending;
    this.up.transparent = true;
    this.fin = m({
      t: T(), tB: T(), ex: { value: 1 }, bloomAmt: { value: 0.085 }, on: { value: new THREE.Vector4() }, night: U.uNight, asp: { value: 1 }, under: U.uUnderwater, time: U.uTime,
    }, /* glsl */ `uniform sampler2D t,tB; uniform float ex,bloomAmt,night,asp,under,time; uniform vec4 on;
      vec3 aces(vec3 x){ return clamp((x*(2.35*x+0.03))/(x*(2.25*x+0.62)+0.14),0.0,1.0); }
      void main(){ vec2 uv = v; if (under > 0.01) { uv.x += sin(uv.y * 34.0 + time * 3.1) * 0.0028 * under; uv.y += cos(uv.x * 28.0 + time * 2.4) * 0.0022 * under; }
        vec3 c=texture2D(t,clamp(uv,0.001,0.999)).rgb; if(on.y>0.5) c+=texture2D(tB,uv).rgb*bloomAmt; c*=ex; c=aces(c*0.94);
        if (under > 0.01) { c = mix(c, c * vec3(0.45, 0.82, 0.92) + vec3(0.0, 0.035, 0.055), under * 0.74); }
        float l=dot(c,vec3(0.2126,0.7152,0.0722)); c=mix(vec3(l),c,1.08); c=mix(c,c*c*(3.0-2.0*c),0.10);
        c*=mix(vec3(0.985,0.99,1.04),vec3(1.035,1.005,0.955),smoothstep(0.05,0.75,l));
        vec2 q=(v-0.5)*vec2(asp,1.0)*0.72; c*=1.0-dot(q,q)*(0.30 + under*0.32);
        c=pow(max(c,0.0),vec3(1.0/2.2)); c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-0.5)/255.0; gl_FragColor=vec4(c,1.0); }`);
  }
  size(w, h, q) {
    this.main?.dispose();
    this.bl?.forEach((b) => b.dispose());
    this.w = w; this.h = h; this.q = q;
    const H = THREE.HalfFloatType;
    this.main = new THREE.WebGLRenderTarget(w, h, { type: H, samples: q.msaa || 0 });
    const a = { type: H, minFilter: THREE.LinearFilter, depthBuffer: false };
    this.bl = [];
    if (q.bloom) for (let i = 1; i <= 6; i++) this.bl.push(new THREE.WebGLRenderTarget(Math.max(2, w >> i), Math.max(2, h >> i), a));
  }
  pass(m, rt) { this.quad.material = m; this.R.setRenderTarget(rt); this.R.render(this.sc, this.cam); }
  render(scene, cam, ex, bloomMul = 1.0) {
    const R = this.R, q = this.q, ac = R.shadowMap.autoUpdate;
    R.setRenderTarget(this.main); R.clear(); R.render(scene, cam);
    this.stats = { calls: R.info.render.calls, tris: R.info.render.triangles };
    R.shadowMap.autoUpdate = false;
    const F = this.fin.uniforms;
    const useBloom = q.bloom && bloomMul > 0.01 && this.bl.length > 0;
    if (useBloom) {
      let src = this.main;
      const d = this.down.uniforms;
      this.bl.forEach((b, i) => { d.t.value = src.texture; d.e.value.set(0.5 / src.width, 0.5 / src.height); d.k.value = i ? 0 : 1; this.pass(this.down, b); src = b; });
      R.autoClear = false;
      const u = this.up.uniforms;
      for (let i = this.bl.length - 1; i > 0; i--) { u.t.value = this.bl[i].texture; u.e.value.set(1 / this.bl[i].width, 1 / this.bl[i].height); this.pass(this.up, this.bl[i - 1]); }
      R.autoClear = true;
      F.tB.value = this.bl[0].texture;
    }
    F.t.value = this.main.texture;
    F.ex.value = ex;
    F.bloomAmt.value = 0.085 * bloomMul;
    F.on.value.set(0, useBloom ? 1 : 0, 0, 0);
    F.asp.value = this.w / this.h;
    this.pass(this.fin, null);
    R.shadowMap.autoUpdate = ac;
  }
}
