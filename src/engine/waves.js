export const WAVES = [
  [0.15, -0.99, 41, 0.2],
  [-0.38, -0.92, 24, 0.13],
  [0.62, -0.78, 13, 0.065],
  [-0.78, -0.62, 7.3, 0.035],
];
export function seaWave(x, z, t, depth = 9, wind = 1) {
  let y = 0;
  for (const [dx, dz, L, a] of WAVES) {
    const k = 6.28318 / L;
    y += a * Math.sin(k * (dx * x + dz * z) - Math.sqrt(9.8 * k) * 0.62 * t);
  }
  const s = Math.max(0, Math.min(1, (depth - 0.1) / 4));
  return y * (0.3 + 0.7 * s * s * (3 - 2 * s)) * (0.55 + 0.45 * wind);
}
