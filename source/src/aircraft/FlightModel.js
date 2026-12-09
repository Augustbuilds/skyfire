// Arcade-realistic 6DOF flight model: thrust, quadratic + induced drag, lift via velocity alignment,
// G-limited pitch, energy bleed in turns, stall/weathervaning at low speed, density with altitude.
import * as THREE from 'three';
import { clamp, damp } from '../utils/math.js';

const _fwd = new THREE.Vector3(), _up = new THREE.Vector3(), _right = new THREE.Vector3();
const _vPar = new THREE.Vector3(), _vPerp = new THREE.Vector3(), _old = new THREE.Vector3(), _acc = new THREE.Vector3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _vdir = new THREE.Vector3(), _axis = new THREE.Vector3();

export const G = 9.81;

export class FlightModel {
  constructor(cfg) {
    this.cfg = cfg;
    this.position = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.velocity = new THREE.Vector3();
    this.rates = new THREE.Vector3(); // pitch, yaw, roll (rad/s, body)
    this.throttle = 0.75; this.ab = 0;
    this.gLoad = 1; this.aoa = 0; this.speed = 0; this.mach = 0;
  }
  reset(pos, quat, speed) {
    this.position.copy(pos); this.quaternion.copy(quat);
    this.velocity.set(0, 0, 1).applyQuaternion(quat).multiplyScalar(speed);
    this.rates.set(0, 0, 0); this.gLoad = 1;
  }
  forward(v = new THREE.Vector3()) { return v.set(0, 0, 1).applyQuaternion(this.quaternion); }
  up(v = new THREE.Vector3()) { return v.set(0, 1, 0).applyQuaternion(this.quaternion); }

  step(dt, c) {
    const n = Math.ceil(dt / (1 / 120));
    const h = dt / n;
    for (let i = 0; i < n; i++) this._sub(h, c);
  }

  _sub(dt, c) {
    const cfg = this.cfg;
    const alt = this.position.y;
    const rho = Math.exp(-Math.max(0, alt) / 9500);
    const speed = this.velocity.length();
    this.speed = speed; this.mach = speed / (340 - Math.min(alt, 11000) * 0.004);
    _fwd.set(0, 0, 1).applyQuaternion(this.quaternion);
    _up.set(0, 1, 0).applyQuaternion(this.quaternion);

    // --- control authority grows with dynamic pressure
    const eff = clamp((speed * Math.sqrt(rho)) / 150, 0.18, 1.0);
    const gLimit = 9.5;
    const maxPitch = Math.min(cfg.pitchRate, (gLimit * G) / Math.max(speed, 60));
    const tp = clamp(c.pitch, -1, 1) * maxPitch * eff * (c.pitch < 0 ? 0.6 : 1); // push is weaker than pull
    const tr = clamp(c.roll, -1, 1) * cfg.rollRate * eff;
    const ty = clamp(c.yaw, -1, 1) * cfg.yawRate * eff;
    this.rates.x += (tp - this.rates.x) * damp(5.5, dt);
    this.rates.y += (ty - this.rates.y) * damp(3.5, dt);
    this.rates.z += (tr - this.rates.z) * damp(7.0, dt);
    // body rotation: nose-up = -X, yaw right = -Y, roll right = +Z
    _e.set(-this.rates.x * dt, -this.rates.y * dt, this.rates.z * dt, 'YXZ');
    _q.setFromEuler(_e); this.quaternion.multiply(_q).normalize();

    // weathervane: nose drifts toward the velocity vector (stronger when slow -> stall behaviour)
    if (speed > 1) {
      _vdir.copy(this.velocity).multiplyScalar(1 / speed);
      _fwd.set(0, 0, 1).applyQuaternion(this.quaternion);
      const ang = Math.acos(clamp(_fwd.dot(_vdir), -1, 1));
      if (ang > 1e-4) {
        _axis.crossVectors(_fwd, _vdir).normalize();
        const k = (speed < 95 ? 1.4 : 0.35) * dt;
        _q.setFromAxisAngle(_axis, Math.min(ang, ang * k)); this.quaternion.premultiply(_q).normalize();
      }
    }

    // --- throttle & afterburner spool
    this.throttle += (clamp(c.throttle, 0, 1) - this.throttle) * damp(1.4, dt);
    const wantAB = c.ab && this.throttle > 0.85 ? 1 : 0;
    this.ab += (wantAB - this.ab) * damp(wantAB ? 2.5 : 4, dt);

    _old.copy(this.velocity);
    _fwd.set(0, 0, 1).applyQuaternion(this.quaternion);
    _up.set(0, 1, 0).applyQuaternion(this.quaternion);

    // thrust
    const thrust = (cfg.maxThrust * this.throttle + (cfg.abThrust - cfg.maxThrust) * this.ab) * (0.55 + 0.45 * rho);
    this.velocity.addScaledVector(_fwd, thrust * dt);
    // gravity
    this.velocity.y -= G * dt;
    // lift: rotate velocity toward the nose (keeps |v|)
    const sp = this.velocity.length();
    const par = this.velocity.dot(_fwd);
    _vPar.copy(_fwd).multiplyScalar(par);
    _vPerp.copy(this.velocity).sub(_vPar);
    const liftEff = clamp((sp - 60) / 110, 0, 1.25) * Math.sqrt(rho);
    const decay = Math.exp(-3.2 * liftEff * dt);
    _vPerp.multiplyScalar(decay);
    this.velocity.copy(_vPar).add(_vPerp);
    if (this.velocity.lengthSq() > 1e-6) this.velocity.setLength(sp);
    // drag: parasitic (quadratic) + induced (grows with G)
    const parasitic = 1.15e-4 * rho * sp * sp * (1 + (c.airbrake ? 2.5 : 0));
    const induced = 0.32 * Math.pow(Math.max(0, this.gLoad - 1), 1.5);
    const dragA = parasitic + induced;
    if (sp > 0) this.velocity.addScaledVector(this.velocity, -Math.min(dragA * dt / sp, 0.5));

    // G-load measurement (along the lift axis)
    _acc.subVectors(this.velocity, _old).multiplyScalar(1 / dt); _acc.y += G;
    const gNow = _acc.dot(_up) / G;
    this.gLoad += (gNow - this.gLoad) * damp(6, dt);
    this.aoa = Math.atan2(-this.velocity.dot(_up), Math.max(1, par));

    this.position.addScaledVector(this.velocity, dt);
  }
}
