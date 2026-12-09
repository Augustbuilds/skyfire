// Central VFX manager: smoke/fire/spark particle pools, explosions, debris, flashes, splashes.
import * as THREE from 'three';
import { ParticleSystem } from './Particles.js';
import { makePuffTexture, makeGlowTexture, makeFireTexture } from '../utils/textures.js';
import { rand } from '../utils/math.js';

const _v = new THREE.Vector3(), _p = new THREE.Vector3();

export class Effects {
  constructor(scene, atmosphere, settings) {
    this.scene = scene;
    const max = settings.q.particlesMax;
    const amb = atmosphere.horizonColor.clone().multiplyScalar(1.2);
    this.smoke = new ParticleSystem(scene, { max, texture: makePuffTexture(128, 9), mode: 'alpha', lit: true, sunDir: atmosphere.sunDir, sunColor: atmosphere.sunColor, ambient: amb });
    this.fire = new ParticleSystem(scene, { max: Math.floor(max / 2), texture: makeFireTexture(128), mode: 'additive', lit: false });
    this.glow = new ParticleSystem(scene, { max: Math.floor(max / 3), texture: makeGlowTexture(64), mode: 'additive', lit: false });
    // pooled flash lights for explosions
    this.lights = [];
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffa050, 0, 900, 1.6); scene.add(l); this.lights.push({ l, t: 0, dur: 1 }); }
    // debris chunks
    this.debris = [];
    this.debrisGeo = new THREE.TetrahedronGeometry(1, 0);
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.8, metalness: 0.4 });
    this.shake = 0;
  }

  flash(pos, intensity = 1, dur = 0.6) {
    const s = this.lights.reduce((a, b) => (a.t / a.dur > b.t / b.dur ? a : b));
    s.l.position.copy(pos); s.t = 0; s.dur = dur; s.peak = 4500 * intensity; s.l.intensity = s.peak;
  }

  explosion(pos, vel, scale = 1, { debris = true } = {}) {
    const inh = _v.copy(vel || new THREE.Vector3()).multiplyScalar(0.35);
    // fireball core
    for (let i = 0; i < 40 * scale; i++) {
      const d = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(10, 70) * scale);
      const h = rand(0, 1);
      this.fire.emit(_p.copy(pos).addScaledVector(d, 0.06), d.add(inh), { life: rand(0.45, 1.3), size0: rand(5, 10) * scale, size1: rand(16, 30) * scale, color0: [1, 0.55 + h * 0.25, 0.18 + h * 0.15, 0.6], color1: [0.7, 0.12, 0.02, 0], drag: 2.6, buoy: 6 });
    }
    // white-hot flash sprite
    this.glow.emit(pos, inh, { life: 0.28, size0: 20 * scale, size1: 55 * scale, color0: [1, 0.85, 0.6, 0.7], color1: [1, 0.5, 0.2, 0], drag: 1 });
    // billowing smoke
    for (let i = 0; i < 34 * scale; i++) {
      const d = new THREE.Vector3(rand(-1, 1), rand(-0.6, 1), rand(-1, 1)).normalize().multiplyScalar(rand(5, 35) * scale);
      const g = rand(0.06, 0.18);
      this.smoke.emit(_p.copy(pos).addScaledVector(d, 0.1), d.add(inh), { life: rand(4, 9), size0: rand(8, 16) * scale, size1: rand(45, 90) * scale, color0: [g, g * 0.92, g * 0.85, 0.92], color1: [g * 1.6, g * 1.6, g * 1.6, 0], drag: 1.2, buoy: 2.5 });
    }
    // sparks
    for (let i = 0; i < 40 * scale; i++) {
      const d = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(60, 180));
      this.glow.emit(pos, d.add(inh), { life: rand(0.4, 1.2), size0: 1.6, size1: 0.4, color0: [1, 0.8, 0.4, 1], color1: [1, 0.3, 0.05, 0], drag: 1.5, buoy: -9 });
    }
    if (debris) for (let i = 0; i < 10 * scale; i++) this._spawnDebris(pos, inh);
    this.flash(pos, scale, 0.9);
  }

  _spawnDebris(pos, inh) {
    let d = this.debris.find((x) => !x.alive);
    if (!d) { if (this.debris.length > 60) return; d = { mesh: new THREE.Mesh(this.debrisGeo, this.debrisMat) }; d.mesh.castShadow = true; this.scene.add(d.mesh); this.debris.push(d); }
    d.alive = true; d.t = 0; d.life = rand(3, 6);
    d.mesh.visible = true; d.mesh.position.copy(pos); d.mesh.scale.set(rand(0.4, 1.6), rand(0.2, 0.8), rand(0.6, 2.2));
    d.vel = new THREE.Vector3(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize().multiplyScalar(rand(30, 110)).add(inh);
    d.spin = new THREE.Vector3(rand(-8, 8), rand(-8, 8), rand(-8, 8));
  }

  // continuous emitters ------------------------------------------------------
  missileSmoke(pos, vel, dt) {
    const n = Math.max(1, Math.round(dt * 70));
    for (let i = 0; i < n; i++) {
      _p.copy(pos).addScaledVector(vel, -dt * (i / n));
      const g = rand(0.78, 0.92);
      this.smoke.emit(_p, _v.set(rand(-2, 2), rand(-1, 2), rand(-2, 2)), { life: rand(3.5, 6), size0: 1.6, size1: rand(9, 15), color0: [g, g, g, 0.55], color1: [g, g, g, 0], drag: 0.8, buoy: 0.6 });
    }
    this.fire.emit(pos, _v.copy(vel).multiplyScalar(0.9), { life: 0.06, size0: 3.2, size1: 1.5, color0: [1, 0.8, 0.5, 1], color1: [1, 0.4, 0.1, 0], drag: 0 });
  }
  damageSmoke(pos, vel, severity, dt) {
    if (Math.random() > dt * 40 * severity) return;
    const g = 0.12 + (1 - severity) * 0.25;
    this.smoke.emit(pos, _v.copy(vel).multiplyScalar(0.2), { life: rand(2.5, 4.5), size0: 3, size1: rand(14, 24), color0: [g, g, g, 0.7], color1: [g * 1.5, g * 1.5, g * 1.5, 0], drag: 1.5, buoy: 1.5 });
    if (severity > 0.65) this.fire.emit(pos, _v.copy(vel).multiplyScalar(0.6), { life: 0.25, size0: 3, size1: 6, color0: [1, 0.6, 0.25, 1], color1: [1, 0.25, 0.05, 0], drag: 2 });
  }
  hitSparks(pos, vel) {
    for (let i = 0; i < 6; i++) this.glow.emit(pos, _v.set(rand(-40, 40), rand(-40, 40), rand(-40, 40)).addScaledVector(vel, 0.8), { life: rand(0.15, 0.4), size0: 2.2, size1: 0.5, color0: [1, 0.85, 0.5, 1], color1: [1, 0.4, 0.1, 0], drag: 2 });
    this.smoke.emit(pos, _v.copy(vel).multiplyScalar(0.7), { life: 1.2, size0: 1.5, size1: 6, color0: [0.2, 0.2, 0.2, 0.6], color1: [0.3, 0.3, 0.3, 0], drag: 2 });
  }
  impact(pos, water) {
    if (water) {
      for (let i = 0; i < 4; i++) this.smoke.emit(pos, _v.set(rand(-3, 3), rand(12, 28), rand(-3, 3)), { life: rand(0.8, 1.4), size0: 2, size1: 7, color0: [0.95, 0.97, 1, 0.8], color1: [1, 1, 1, 0], drag: 2, buoy: -18 });
    } else {
      this.smoke.emit(pos, _v.set(rand(-3, 3), rand(4, 10), rand(-3, 3)), { life: rand(1, 2), size0: 2, size1: 8, color0: [0.45, 0.38, 0.3, 0.7], color1: [0.5, 0.45, 0.4, 0], drag: 2 });
    }
  }
  bigSplash(pos) {
    for (let i = 0; i < 40; i++) this.smoke.emit(pos, _v.set(rand(-25, 25), rand(30, 90), rand(-25, 25)), { life: rand(2, 4), size0: 6, size1: 30, color0: [0.95, 0.97, 1, 0.9], color1: [1, 1, 1, 0], drag: 1.2, buoy: -20 });
  }
  flare(pos, vel) {
    this.glow.emit(pos, vel, { life: 2.6, size0: 9, size1: 4, color0: [1, 0.95, 0.85, 1], color1: [1, 0.5, 0.2, 0], drag: 0.6, buoy: -6 });
  }
  flareTrail(pos) {
    this.smoke.emit(pos, _v.set(0, 1, 0), { life: 2.5, size0: 1.5, size1: 7, color0: [0.9, 0.9, 0.9, 0.45], color1: [1, 1, 1, 0], drag: 1 });
    this.glow.emit(pos, _v.set(0, 0, 0), { life: 0.12, size0: 7, size1: 3, color0: [1, 0.9, 0.7, 1], color1: [1, 0.5, 0.2, 0], drag: 0 });
  }
  muzzle(pos, vel) {
    this.glow.emit(pos, vel, { life: 0.05, size0: 2.6, size1: 1.2, color0: [1, 0.85, 0.5, 1], color1: [1, 0.5, 0.2, 0], drag: 0 });
  }

  update(dt, camera, terrain) {
    this.smoke.update(dt); this.fire.update(dt); this.glow.update(dt);
    for (const s of this.lights) {
      if (s.l.intensity <= 0) continue;
      s.t += dt; const k = Math.max(0, 1 - s.t / s.dur); s.l.intensity = (s.peak || 0) * k * k;
    }
    for (const d of this.debris) {
      if (!d.alive) continue;
      d.t += dt; d.vel.y -= 9.81 * dt; d.vel.multiplyScalar(Math.exp(-0.3 * dt));
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt; d.mesh.rotation.z += d.spin.z * dt;
      if (Math.random() < dt * 30) this.smoke.emit(d.mesh.position, _v.set(0, 1, 0), { life: rand(1.5, 2.5), size0: 1.5, size1: 7, color0: [0.15, 0.15, 0.15, 0.6], color1: [0.3, 0.3, 0.3, 0], drag: 1 });
      if (Math.random() < dt * 20) this.fire.emit(d.mesh.position, _v.set(0, 0, 0), { life: 0.3, size0: 2.5, size1: 1, color0: [1, 0.6, 0.2, 1], color1: [1, 0.2, 0, 0], drag: 0 });
      const gy = terrain.surfaceAt(d.mesh.position.x, d.mesh.position.z);
      if (d.t > d.life || d.mesh.position.y < gy) { d.alive = false; d.mesh.visible = false; }
    }
    this.shake = Math.max(0, this.shake - dt * 1.8);
  }
}
