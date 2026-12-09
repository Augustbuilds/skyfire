// Procedurally generated sprite textures (no external files needed).
import * as THREE from 'three';
import { Simplex2 } from './noise.js';

function canvasTex(size, draw, srgb = false) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Soft billowy puff (alpha in A, slight self-shadow in RGB) for smoke & clouds.
export function makePuffTexture(size = 256, seed = 3, billow = 1.0) {
  const n = new Simplex2(seed);
  return canvasTex(size, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const u = (x / s) * 2 - 1, v = (y / s) * 2 - 1; const r = Math.sqrt(u * u + v * v);
      const f = n.fbm(u * 2.2 + 10, v * 2.2 - 3, 5) * 0.5 + 0.5;
      const b = 1 - Math.abs(n.noise(u * 4.5, v * 4.5)) * 0.35 * billow;
      let a = Math.max(0, 1 - r * (1.05 - (f - 0.5) * 0.9));
      a = Math.pow(a, 1.3) * b;
      const shade = Math.min(1, 0.72 + 0.28 * (1 - v) * 0.5 + (f - 0.5) * 0.35);
      const i = (y * s + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(255 * shade);
      img.data[i + 3] = Math.round(255 * Math.min(1, a * 1.25));
    }
    g.putImageData(img, 0, 0);
  });
}

export function makeGlowTexture(size = 128, stops = [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]) {
  return canvasTex(size, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    for (const [o, c] of stops) r.addColorStop(o, c);
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
}

// Fire texture: turbulent hot core
export function makeFireTexture(size = 128, seed = 11) {
  const n = new Simplex2(seed);
  return canvasTex(size, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const u = (x / s) * 2 - 1, v = (y / s) * 2 - 1; const r = Math.sqrt(u * u + v * v);
      const f = n.fbm(u * 3 + 4, v * 3, 4) * 0.5 + 0.5;
      const a = Math.max(0, 1 - r * (1.1 - f * 0.5)); const k = Math.pow(a, 1.2);
      const i = (y * s + x) * 4;
      img.data[i] = 255; img.data[i + 1] = Math.round(255 * Math.min(1, k * 1.2)); img.data[i + 2] = Math.round(255 * Math.pow(k, 2.5));
      img.data[i + 3] = Math.round(255 * k);
    }
    g.putImageData(img, 0, 0);
  });
}
