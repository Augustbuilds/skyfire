// Camera modes: chase (spring-damped), cockpit/nose, cinematic director (flyby/orbit/tracking/
// over-the-shoulder shots, auto-cuts) and free orbit (mouse drag + wheel).
import * as THREE from 'three';
import { clamp, damp, lerp, rand } from '../utils/math.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _up = new THREE.Vector3();
export const CAMERA_MODES = ['chase', 'cockpit', 'cinematic', 'orbit'];

export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.mode = 'chase';
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.camQuat = new THREE.Quaternion();
    this.shot = 0; this.shotT = 0; this.shotLen = 7;
    this.anchor = new THREE.Vector3(); this.shotData = {};
    this.orbit = { yaw: 2.6, pitch: 0.18, dist: 38, drag: false, lx: 0, ly: 0 };
    this.baseFov = 50; this.fov = 50;
    this.shakeAmt = 0;
    dom.addEventListener('pointerdown', (e) => { if (this.mode === 'orbit' && e.button === 0) { this.orbit.drag = true; this.orbit.lx = e.clientX; this.orbit.ly = e.clientY; } });
    window.addEventListener('pointerup', () => { this.orbit.drag = false; });
    window.addEventListener('pointermove', (e) => {
      if (!this.orbit.drag) return;
      this.orbit.yaw -= (e.clientX - this.orbit.lx) * 0.006; this.orbit.pitch = clamp(this.orbit.pitch + (e.clientY - this.orbit.ly) * 0.005, -1.3, 1.4);
      this.orbit.lx = e.clientX; this.orbit.ly = e.clientY;
    });
    dom.addEventListener('wheel', (e) => { if (this.mode === 'orbit') this.orbit.dist = clamp(this.orbit.dist * (1 + Math.sign(e.deltaY) * 0.1), 14, 400); }, { passive: true });
  }

  cycle() { this.setMode(CAMERA_MODES[(CAMERA_MODES.indexOf(this.mode) + 1) % CAMERA_MODES.length]); }
  setMode(m) { this.mode = m; this.snap = true; if (m === 'cinematic') this.newShot(null, true); }
  nextShot() { this.shotT = this.shotLen; }

  newShot(target, first = false) {
    this.shot = first ? 0 : (this.shot + 1) % 5;
    this.shotT = 0; this.shotLen = [6.5, 8, 6, 7, 7][this.shot];
    this.needsSetup = true;
  }

  _setupShot(ac, enemy) {
    const fwd = ac.forward(new THREE.Vector3());
    const up = _up.set(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const speed = Math.max(ac.velocity.length(), 120);
    this.shotData = { enemy };
    switch (this.shot) {
      case 0: { // flyby: camera placed ahead, offset to the side; plane screams past
        const lead = speed * 2.6;
        this.anchor.copy(ac.position).addScaledVector(ac.velocity, 2.6).addScaledVector(right, rand(25, 45) * (Math.random() < 0.5 ? -1 : 1)).add(_v.set(0, rand(-8, 14), 0));
        this.shotData.fov = 48; this.shotData.lead = lead; break;
      }
      case 1: // slow orbit around the aircraft
        this.shotData.yaw = rand(0, Math.PI * 2); this.shotData.fov = 50; break;
      case 2: // long-lens side tracking
        this.shotData.side = Math.random() < 0.5 ? -1 : 1; this.shotData.fov = 22; break;
      case 3: // over-the-shoulder onto the enemy (or low chase if none)
        this.shotData.fov = 55; break;
      case 4: // low front 3/4 tracking ("hero shot")
        this.shotData.side = Math.random() < 0.5 ? -1 : 1; this.shotData.fov = 40; break;
    }
  }

  update(dt, ac, { enemy = null, speedFov = 0, input } = {}) {
    const cam = this.camera;
    if (!ac) return;
    const q = ac.quaternion;
    const fwd = ac.forward(new THREE.Vector3());
    const upv = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    let wantFov = this.baseFov;
    switch (this.mode) {
      case 'chase': {
        // spring-damped follow, slightly lagging rotation for a weighty feel
        const k = this.snap ? 1 : damp(7.5, dt);
        this.camQuat.slerp(q, this.snap ? 1 : damp(5.0, dt));
        const off = _v.set(0, 4.4, -23).applyQuaternion(this.camQuat);
        const target = _w.copy(ac.position).add(off);
        this.pos.lerp(target, k);
        // never lag too far behind at high speed
        const maxLag = 6; const d = this.pos.distanceTo(target); if (d > maxLag) this.pos.lerp(target, 1 - maxLag / d);
        cam.position.copy(this.pos);
        const lookAt = _w.copy(ac.position).addScaledVector(fwd, 30).addScaledVector(upv, 2.2);
        _m.lookAt(cam.position, lookAt, _up.set(0, 1, 0).applyQuaternion(this.camQuat));
        cam.quaternion.setFromRotationMatrix(_m);
        wantFov = this.baseFov + speedFov;
        break;
      }
      case 'cockpit': {
        const c = ac.cfg.cockpit;
        cam.position.copy(ac.worldPoint(c));
        cam.quaternion.copy(q).multiply(_q.setFromAxisAngle(_v.set(0, 1, 0), Math.PI)); // camera looks -Z
        wantFov = 66 + speedFov * 0.5;
        break;
      }
      case 'orbit': {
        const o = this.orbit;
        if (!o.drag) o.yaw += dt * 0.05;
        const off = _v.set(Math.sin(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), Math.cos(o.yaw) * Math.cos(o.pitch)).multiplyScalar(o.dist);
        cam.position.copy(ac.position).add(off);
        cam.up.set(0, 1, 0); cam.lookAt(ac.position);
        wantFov = 50;
        break;
      }
      case 'cinematic': {
        this.shotT += dt;
        if (this.shotT >= this.shotLen) this.newShot();
        if (this.needsSetup) { this._setupShot(ac, enemy); this.needsSetup = false; this.snap = true; }
        const sd = this.shotData; const t = this.shotT;
        const right = _w.crossVectors(fwd, _up.set(0, 1, 0)).normalize();
        cam.up.set(0, 1, 0);
        if (this.shot === 0) {
          cam.position.copy(this.anchor);
          cam.lookAt(ac.position);
          // zoom in as it approaches / passes
          const d = cam.position.distanceTo(ac.position);
          wantFov = clamp(10 + d * 0.06, 24, 60);
          if (t > 4.5 && d > 1200) this.newShot();
        } else if (this.shot === 1) {
          const a = sd.yaw + t * 0.32;
          const off = _v.set(Math.sin(a), 0.22 + Math.sin(t * 0.4) * 0.12, Math.cos(a)).normalize().multiplyScalar(30);
          cam.position.copy(ac.position).add(off);
          cam.lookAt(ac.position);
          wantFov = sd.fov;
        } else if (this.shot === 2) {
          const off = _v.copy(right).multiplyScalar(sd.side * 190).add(_up.set(0, 18, 0)).addScaledVector(fwd, 30 - t * 6);
          this.pos.copy(ac.position).add(off);
          cam.position.lerp(this.pos, this.snap ? 1 : damp(4, dt));
          cam.lookAt(ac.position);
          wantFov = sd.fov;
        } else if (this.shot === 3) {
          const tgt = sd.enemy && sd.enemy.alive ? sd.enemy.position : _v.copy(ac.position).addScaledVector(fwd, 500);
          const dir = _w.copy(tgt).sub(ac.position).normalize();
          const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
          this.pos.copy(ac.position).addScaledVector(dir, -26).addScaledVector(side, 7).add(new THREE.Vector3(0, 5, 0));
          cam.position.lerp(this.pos, this.snap ? 1 : damp(5, dt));
          cam.lookAt(_v.copy(ac.position).lerp(tgt, 0.08));
          wantFov = sd.fov;
        } else {
          const off = _v.copy(fwd).multiplyScalar(34 - t * 2).addScaledVector(right, sd.side * 16).add(_up.set(0, -4, 0));
          this.pos.copy(ac.position).add(off);
          cam.position.lerp(this.pos, this.snap ? 1 : damp(6, dt));
          cam.lookAt(_v.copy(ac.position).addScaledVector(fwd, -4));
          wantFov = sd.fov;
        }
        break;
      }
    }
    this.snap = false;
    // camera shake (guns, explosions, afterburner rumble)
    if (this.shakeAmt > 0.001) {
      const s = this.shakeAmt;
      cam.rotateX((Math.random() - 0.5) * 0.004 * s); cam.rotateY((Math.random() - 0.5) * 0.004 * s);
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 3);
    }
    this.fov = lerp(this.fov, wantFov, damp(this.mode === 'cinematic' ? 3 : 4, dt));
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
  }
  addShake(a) { this.shakeAmt = Math.min(3, this.shakeAmt + a); }
}
