// A flyable airframe: model + flight model + engines + vortices + damage state.
import * as THREE from 'three';
import { FlightModel } from './FlightModel.js';
import { AIRCRAFT } from './AircraftTypes.js';
import { Afterburner } from '../effects/Afterburner.js';
import { Trail } from '../effects/Trail.js';
import { clamp, smoothstep } from '../utils/math.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
let nextId = 1;

export class Aircraft {
  constructor(game, key, { team = 'blue', isPlayer = false, callsign = '' } = {}) {
    this.id = nextId++;
    this.game = game; this.key = key; this.cfg = AIRCRAFT[key];
    this.team = team; this.isPlayer = isPlayer; this.callsign = callsign;
    this.root = new THREE.Group();
    this.model = game.models.instance(key);
    this.root.add(this.model);
    game.scene.add(this.root);
    this.fm = new FlightModel(this.cfg);
    this.engines = new Afterburner(this.root, this.cfg, { light: isPlayer });
    const wt = this.model.userData.wingtips;
    this.wingtips = [wt.left.clone(), wt.right.clone()];
    this.vortices = this.wingtips.map(() => new Trail(game.scene, { maxPoints: 70, life: 1.3, width: 0.22, opacity: 0.55 }));
    this.contrails = this.cfg.nozzles.map(() => new Trail(game.scene, { maxPoints: 140, life: 6, width: 1.1, opacity: 0.35, color: new THREE.Color(1, 1, 1) }));
    this.maxHealth = isPlayer ? 160 : 100;
    this.health = this.maxHealth;
    this.alive = true;
    this.missiles = isPlayer ? 8 : 2;
    this.flares = isPlayer ? 30 : 8;
    this.gunHeat = 0; this.gunCooldown = 0; this.missileCooldown = 0; this.flareCooldown = 0;
    this.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0.75, ab: false, fire: false, missile: false, flare: false };
    this.lastHitBy = null; this.respawnTimer = 0; this.invuln = 0;
  }

  get position() { return this.fm.position; }
  get velocity() { return this.fm.velocity; }
  get quaternion() { return this.fm.quaternion; }
  forward(v) { return this.fm.forward(v); }
  worldPoint(local, out = new THREE.Vector3()) { return out.set(local[0] ?? local.x, local[1] ?? local.y, local[2] ?? local.z).applyQuaternion(this.fm.quaternion).add(this.fm.position); }

  spawn(pos, quat, speed) {
    this.fm.reset(pos, quat, speed);
    this.health = this.maxHealth; this.alive = true; this.root.visible = true;
    this.missiles = this.isPlayer ? 8 : 2; this.flares = this.isPlayer ? 30 : 8; this.invuln = 3;
    for (const t of [...this.vortices, ...this.contrails]) t.reset();
    this.sync();
  }

  sync() { this.root.position.copy(this.fm.position); this.root.quaternion.copy(this.fm.quaternion); }

  damage(amount, from) {
    if (!this.alive || this.invuln > 0) return false;
    this.health -= amount; this.lastHitBy = from;
    if (this.health <= 0) { this.destroy(from); return true; }
    return false;
  }

  destroy(by) {
    if (!this.alive) return;
    this.alive = false; this.root.visible = false;
    this.game.onAircraftDestroyed(this, by);
  }

  update(dt) {
    if (!this.alive) return;
    this.invuln = Math.max(0, this.invuln - dt);
    const c = this.controls;
    this.fm.step(dt, c);
    this.sync();
    this.engines.update(dt, this.fm.throttle, this.fm.ab);
    const cam = this.game.camera.position;
    // wingtip vortices appear under high G / high AoA, contrails at high altitude or in humid low passes at high speed
    const vk = smoothstep(3.2, 7.5, this.fm.gLoad) * smoothstep(90, 180, this.fm.speed);
    for (let i = 0; i < 2; i++) this.vortices[i].update(dt, this.worldPoint(this.wingtips[i], _v), vk, cam);
    const ck = Math.max(smoothstep(3800, 5200, this.fm.position.y), 0) * 0.9;
    for (let i = 0; i < this.contrails.length; i++) {
      const n = this.cfg.nozzles[i];
      this.contrails[i].update(dt, this.worldPoint([n[0], n[1], n[2] - 6], _v), ck, cam);
    }
    // damage smoke / fire from the engine area
    const sev = 1 - this.health / this.maxHealth;
    if (sev > 0.35) {
      const n = this.cfg.nozzles[0];
      this.game.effects.damageSmoke(this.worldPoint([n[0] * 0.5, n[1] + 0.5, n[2] + 2], _w), this.fm.velocity, sev, dt);
    }
    this.gunCooldown = Math.max(0, this.gunCooldown - dt);
    this.missileCooldown = Math.max(0, this.missileCooldown - dt);
    this.flareCooldown = Math.max(0, this.flareCooldown - dt);
    this.gunHeat = Math.max(0, this.gunHeat - dt * 0.25);
  }

  dispose() {
    this.game.scene.remove(this.root);
    for (const t of [...this.vortices, ...this.contrails]) t.dispose();
  }
}
