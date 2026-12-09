// Procedural island heightfield (runs inside a Web Worker, but is plain JS so it can run anywhere).
import { Simplex2 } from '../utils/noise.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function heightFunction(seed) {
  const n = new Simplex2(seed), n2 = new Simplex2(seed + 17), n3 = new Simplex2(seed + 91);
  return (x, z, half) => {
    // domain warp for natural, non-grid-like shapes
    const wx = x + n2.fbm(x / 9000, z / 9000, 3) * 2600;
    const wz = z + n2.fbm(x / 9000 + 31.7, z / 9000 - 12.3, 3) * 2600;
    const d = Math.sqrt(x * x + z * z) / half;
    const coast = d + n3.fbm(wx / 6000, wz / 6000, 4) * 0.2;
    const island = smooth(0.97, 0.6, coast);              // 1 on land, 0 at sea
    const inland = smooth(0.9, 0.35, coast);              // mountains stay away from the shore
    const hills = (n.fbm(wx / 5200, wz / 5200, 4, 2.0, 0.45) * 0.5 + 0.5) * 360;
    const rangeMask = smooth(-0.25, 0.35, n3.fbm(wx / 16000 + 5, wz / 16000 - 3, 2));
    const r = n.ridged(wx / 12500, wz / 12500, 5, 2.0, 0.42);
    const mountains = Math.pow(r, 1.25) * 3000 * rangeMask * inland;
    let h = hills + mountains;
    h = h * island + (island - 1) * 700 + 6 * island;       // sea floor below the coastline
    if (h > -8 && h < 30) h = h * 0.6 + 4;                   // gentle beaches
    return h;
  };
}

// Builds heights, normals, and baked lighting (sun shadow + ambient occlusion).
export function generateTerrain({ size, res, seed, sunDir }) {
  const half = size / 2, N = res + 1, step = size / res;
  const H = new Float32Array(N * N);
  const hf = heightFunction(seed);
  for (let j = 0; j < N; j++) {
    const z = -half + j * step;
    for (let i = 0; i < N; i++) H[j * N + i] = hf(-half + i * step, z, half);
  }
  // two passes of 3x3 smoothing: removes grid-scale spikes ("needles")
  for (let pass = 0; pass < 2; pass++) {
    const T = new Float32Array(H);
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const k = j * N + i;
      T[k] = (H[k] * 4 + H[k - 1] * 2 + H[k + 1] * 2 + H[k - N] * 2 + H[k + N] * 2 + H[k - N - 1] + H[k - N + 1] + H[k + N - 1] + H[k + N + 1]) / 16;
    }
    H.set(T);
  }
  const at = (i, j) => H[Math.min(N - 1, Math.max(0, j)) * N + Math.min(N - 1, Math.max(0, i))];
  const sample = (x, z) => {
    const fx = (x + half) / step, fz = (z + half) / step;
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  };
  // normals
  const NRM = new Float32Array(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step), dz = (at(i, j + 1) - at(i, j - 1)) / (2 * step);
    let nx = -dx, ny = 1, nz = -dz; const l = Math.hypot(nx, ny, nz);
    const k = (j * N + i) * 3; NRM[k] = nx / l; NRM[k + 1] = ny / l; NRM[k + 2] = nz / l;
  }
  // baked soft sun shadow (ray-march toward sun) + horizon-based AO
  const BAKE = new Float32Array(N * N * 2);
  const sx = sunDir.x, sy = sunDir.y, sz = sunDir.z, sh = Math.hypot(sx, sz) || 1;
  const slope = sy / sh; // rise per horizontal metre along the sun ray
  const dirs = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -half + i * step, z = -half + j * step, h0 = at(i, j);
    let light = 1;
    if (h0 > -5) {
      let t = step * 0.8;
      for (let s = 0; s < 72 && light > 0.02; s++) {
        const px = x + (sx / sh) * t, pz = z + (sz / sh) * t;
        if (Math.abs(px) > half || Math.abs(pz) > half) break;
        const ray = h0 + 2 + slope * t; const ter = sample(px, pz);
        const pen = (ray - ter) / (t * 0.06 + 4); // soft penumbra widening with distance
        light = Math.min(light, Math.max(0, Math.min(1, pen * 0.5 + 0.5)));
        t *= 1.07; t += step * 0.35;
        if (ray > 4200) break;
      }
    }
    // AO: average elevation angle of horizon in 8 directions
    let occ = 0;
    if (h0 > -20) {
      for (const [dx, dz] of dirs) {
        let maxS = 0;
        for (const r of [60, 160, 380, 800]) {
          const s = (sample(x + dx * r, z + dz * r) - h0) / r; if (s > maxS) maxS = s;
        }
        occ += Math.atan(maxS) / (Math.PI / 2);
      }
      occ /= dirs.length;
    }
    const k = (j * N + i) * 2; BAKE[k] = light; BAKE[k + 1] = 1 - Math.min(1, occ * 1.6);
  }
  return { H, NRM, BAKE, N, step, half };
}
