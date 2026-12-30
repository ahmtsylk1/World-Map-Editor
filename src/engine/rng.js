// Tohumlu rastgelelik: aynı tohum her bilgisayarda aynı dünyayı verir.
export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function makeRng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => Math.floor(r.range(lo, hi + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  return r;
}
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export function makeNoise(seed) {
  const rng = makeRng(seed);
  const p = new Uint8Array(512), gx = new Float64Array(256), gy = new Float64Array(256);
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  for (let i = 0; i < 256; i++) { const a = rng() * 6.283185; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const n = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const X = xi & 255, Y = yi & 255;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = p[p[X] + Y], b = p[p[X + 1] + Y], c = p[p[X] + Y + 1], d = p[p[X + 1] + Y + 1];
    const n00 = gx[a] * fx + gy[a] * fy, n10 = gx[b] * (fx - 1) + gy[b] * fy;
    const n01 = gx[c] * fx + gy[c] * (fy - 1), n11 = gx[d] * (fx - 1) + gy[d] * (fy - 1);
    return 1.45 * (n00 + (n10 - n00) * u + (n01 + (n11 - n01) * u - n00 - (n10 - n00) * u) * v);
  };
  const fbm = (x, y, oct, gain = 0.5) => {
    let s = 0, a = 1, t = 0;
    for (let i = 0; i < oct; i++) { s += a * n(x, y); t += a; a *= gain; const q = x * 1.62 - y * 1.18; y = x * 1.18 + y * 1.62; x = q + 17.3; }
    return s / t;
  };
  const ridged = (x, y, oct) => {
    let s = 0, a = 1, t = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(n(x, y)); v *= v;
      s += a * v * w; t += a; w = clamp(v * 1.4); a *= 0.5;
      const q = x * 1.62 - y * 1.18; y = x * 1.18 + y * 1.62; x = q + 9.7;
    }
    return s / t;
  };
  return { n, fbm, ridged };
}
