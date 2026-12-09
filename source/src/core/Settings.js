// Persistent user settings + quality presets.
const KEY = 'skyfire.settings.v1';

export const QUALITY = {
  low:    { pixelRatio: 1.0, shadows: false, shadowMap: 1024, bloom: false, smaa: false, fxaa: true,  clouds: 45,  terrainRes: 512,  particlesMax: 3000, waterDetail: 0 },
  medium: { pixelRatio: 1.0, shadows: true,  shadowMap: 2048, bloom: true,  smaa: false, fxaa: true,  clouds: 70,  terrainRes: 768,  particlesMax: 5000, waterDetail: 1 },
  high:   { pixelRatio: 1.5, shadows: true,  shadowMap: 2048, bloom: true,  smaa: true,  fxaa: false, clouds: 95,  terrainRes: 1024, particlesMax: 8000, waterDetail: 1 },
  ultra:  { pixelRatio: 2.0, shadows: true,  shadowMap: 4096, bloom: true,  smaa: true,  fxaa: false, clouds: 130, terrainRes: 1024, particlesMax: 12000, waterDetail: 2 },
};

const DEFAULTS = { quality: 'high', volume: 0.8, muted: false, invertPitch: false, mouseFlight: false, showFps: false, plane: 'f14', enemies: 4 };

export class Settings {
  constructor() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }
    Object.assign(this, DEFAULTS, saved);
    const q = new URLSearchParams(location.search);
    for (const k of ['quality', 'plane']) if (q.get(k)) this[k] = q.get(k);
    if (q.get('enemies')) this.enemies = +q.get('enemies');
    this.listeners = [];
  }
  get q() { return QUALITY[this.quality] || QUALITY.high; }
  set(k, v) { this[k] = v; this.save(); this.listeners.forEach((f) => f(k, v)); }
  onChange(f) { this.listeners.push(f); }
  save() {
    const o = {}; for (const k of Object.keys(DEFAULTS)) o[k] = this[k];
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* ignore */ }
  }
}
