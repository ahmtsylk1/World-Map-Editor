import * as THREE from 'three';
import * as IMG from './images.js';

export const load = (src) => new Promise((ok, no) => {
  const i = new Image();
  i.onload = () => ok(i);
  i.onerror = () => no(new Error('Resim yüklenemedi'));
  i.src = src;
});
export const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function tex(src, { srgb = true, repeat = true, aniso = 8, flip = false } = {}) {
  const t = new THREE.Texture(src);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.flipY = flip;
  t.needsUpdate = true;
  return t;
}
let sd = 7;
const rnd = () => { sd = (Math.imul(sd, 48271) >>> 0) % 2147483647; return sd / 2147483647; };
const rr = (a, b) => a + (b - a) * rnd();

function cluster(img, n, spread, s0 = 0.46) {
  const S = 512, c = canvas(S), g = c.getContext('2d');
  for (let i = 0; i < n; i++) {
    const t = i / n, a = i * 2.39996 + rr(-0.3, 0.3), r = spread * S * Math.sqrt(t) * 0.5, sz = S * rr(s0 * 0.85, s0 * 1.15);
    g.save();
    g.translate(S / 2 + Math.cos(a) * r * 0.55, S / 2 + Math.sin(a) * r * 0.55);
    g.rotate(a + Math.PI / 2 + rr(-0.35, 0.35));
    g.filter = `brightness(${0.62 + 0.5 * (i / n)})`;
    g.drawImage(img, -sz / 2, -sz * 0.95, sz, sz);
    g.restore();
  }
  return c;
}
export function treeAtlas(leaf, bark, n, spread, s0) {
  const c = canvas(1024, 512), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(cluster(leaf, n, spread, s0), 0, 0);
  const d = g.getImageData(0, 0, 512, 512), p = d.data;
  let sum = 0, cnt = 0;
  for (let i = 0; i < p.length; i += 4) if (p[i + 3] > 128) { sum += 0.3 * p[i] + 0.6 * p[i + 1] + 0.1 * p[i + 2]; cnt++; }
  const k = cnt ? 150 / (sum / cnt) : 1;
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3];
    const l = a > 8 ? Math.min(255, (0.3 * p[i] + 0.6 * p[i + 1] + 0.1 * p[i + 2]) * k) : 130;
    p[i] = p[i + 1] = p[i + 2] = l;
  }
  g.putImageData(d, 0, 0);
  g.drawImage(bark, 512, 0, 512, 512);
  const al = canvas(512, 512), ag = al.getContext('2d'), ad = ag.createImageData(512, 512);
  for (let i = 0; i < p.length; i += 4) { ad.data[i] = ad.data[i + 1] = ad.data[i + 2] = p[i + 3]; ad.data[i + 3] = 255; p[i + 3] = 255; }
  ag.putImageData(ad, 0, 0);
  g.putImageData(d, 0, 0);
  return { color: tex(c, { repeat: false, aniso: 4 }), alpha: tex(al, { srgb: false, repeat: false, aniso: 4 }) };
}
export function cobbleTexture() {
  const S = 512, n = 9, d = new Uint8Array(S * S * 4), P = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) P.push([i + (j % 2) * 0.5 + rr(0.22, 0.78), j + rr(0.25, 0.75), rnd(), rnd()]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x / S) * n, v = (y / S) * n, cx = Math.floor(u), cy = Math.floor(v);
    let a = 9, b = 9, id = null;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const q = P[((cy + j + n) % n) * n + ((cx + i + n) % n)];
      const X = cx + i + (q[0] - ((cx + i + n) % n)), Y = cy + j + (q[1] - ((cy + j + n) % n));
      const D = Math.hypot((X - u) * 0.92, (Y - v) * 1.12);
      if (D < a) { b = a; a = D; id = q; } else if (D < b) b = D;
    }
    const e = b - a, t = Math.min(1, Math.max(0, (e - 0.06) / 0.26)), dome = Math.sqrt(t);
    const tone = 0.74 + id[2] * 0.36, gr = (rnd() - 0.5) * 0.05, hue = id[3], o = (y * S + x) * 4;
    const edge = t > 0.02 && t < 0.4 ? 0.10 : 0, L = 0.34 + dome * 0.36 * tone + edge + gr;
    d[o] = 255 * Math.min(1, L * (1.02 + hue * 0.12));
    d[o + 1] = 255 * Math.min(1, L * (0.97 + (t < 0.15 ? 0.04 : 0)));
    d[o + 2] = 255 * Math.min(1, L * (0.93 - hue * 0.12 - (t < 0.15 ? 0.14 : 0)));
    d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, S, S);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
export function rockTexture() {
  const S = 512, c = canvas(S), g = c.getContext('2d');
  g.fillStyle = '#8d8a86';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 420; i++) {
    const x = rnd() * S, y = rnd() * S, r = rr(16, 78) * (1 - i / 800), l = rr(98, 178) | 0;
    g.fillStyle = `rgba(${l + 5},${l + 1},${l - 5},${rr(0.25, 0.6)})`;
    const pts = [];
    const k = 4 + (rnd() * 3 | 0), a0 = rnd() * 6;
    for (let j = 0; j < k; j++) { const a = a0 + (j / k) * 6.283; pts.push([Math.cos(a) * r * rr(0.6, 1.2), Math.sin(a) * r * rr(0.35, 0.8)]); }
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      if (x + ox < -90 || x + ox > S + 90 || y + oy < -90 || y + oy > S + 90) continue;
      g.beginPath();
      pts.forEach((p, j) => g[j ? 'lineTo' : 'moveTo'](x + ox + p[0], y + oy + p[1]));
      g.closePath();
      g.fill();
    }
  }
  return tex(c);
}
export function thatchTexture() {
  const S = 512, c = canvas(S), g = c.getContext('2d');
  g.fillStyle = '#8f7446';
  g.fillRect(0, 0, S, S);
  for (let row = 0; row < 6; row++) {
    const y0 = (row * S) / 6;
    for (let i = 0; i < 2400; i++) {
      const x = rnd() * S, y = y0 + rr(-20, S / 6 - 8), l = rr(25, 80), v = rnd();
      g.strokeStyle = v < 0.2 ? `rgba(70,52,28,${rr(0.2, 0.5)})` : v < 0.75 ? `rgba(${rr(150, 186) | 0},${rr(122, 150) | 0},${rr(74, 96) | 0},${rr(0.25, 0.6)})` : `rgba(222,196,138,${rr(0.2, 0.55)})`;
      g.lineWidth = rr(1, 2.2);
      for (const oy of [0, -S]) { g.beginPath(); g.moveTo(x, y + oy); g.lineTo(x + rr(-5, 5), y + l + oy); g.stroke(); }
    }
    const gr = g.createLinearGradient(0, y0, 0, y0 + 28);
    gr.addColorStop(0, 'rgba(40,28,14,0.55)');
    gr.addColorStop(1, 'rgba(40,28,14,0)');
    g.fillStyle = gr;
    g.fillRect(0, y0, S, 28);
  }
  return tex(c, { flip: true });
}
export function puffTexture() {
  const S = 128, c = canvas(S), g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const a = rnd() * 6.3, r = rnd() * S * 0.24, x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r, R = rr(14, 34);
    const q = g.createRadialGradient(x, y, 0, x, y, R);
    q.addColorStop(0, 'rgba(255,255,255,0.16)');
    q.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = q;
    g.fillRect(0, 0, S, S);
  }
  return tex(c, { srgb: false, repeat: false });
}
export async function loadAll() {
  const e = Object.entries(IMG), im = {};
  await Promise.all(e.map(async ([k, v]) => { im[k] = await load(v); }));
  return im;
}
