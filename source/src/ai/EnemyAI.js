// Fighter AI: patrol -> engage (lead pursuit, bank-and-yank) -> defend/break, with terrain avoidance,
// gun discipline (only fires with a firing solution) and occasional missile shots.
import * as THREE from 'three';
import { clamp, rand } from '../utils/math.js';

const _toT = new THREE.Vector3(), _loc = new THREE.Vector3(), _inv = new THREE.Quaternion(), _fwd = new THREE.Vector3(), _tf = new THREE.Vector3(), _v = new THREE.Vector3();

export class EnemyAI {
  constructor(ac, game, skill = 0.7) {
    this.ac = ac; this.game = game; this.skill = skill;
    this.state = 'patrol'; this.stateT = 0;
    this.waypoint = new THREE.Vector3();
    this.jink = new THREE.Vector3(); this.jinkT = 0;
    this.missileT = rand(8, 16);
    this._newWaypoint();
  }
  _newWaypoint() {
    const p = this.game.player?.position || new THREE.Vector3();
    this.waypoint.set(p.x + rand(-6000, 6000), rand(1200, 3200), p.z + rand(-6000, 6000));
  }

  // steer so that world-space direction `dir` ends up on the nose (bank-to-turn)
  _steer(dir, c, aggr = 1) {
    const ac = this.ac;
    _inv.copy(ac.quaternion).invert();
    _loc.copy(dir).normalize().applyQuaternion(_inv); // local: x left(+)/right(-), y up, z fwd
    const offAxis = Math.acos(clamp(_loc.z, -1, 1));
    // roll so the target sits "above" the canopy, then pull
    const desiredRoll = Math.atan2(-_loc.x, Math.max(_loc.y, -0.2 + 0.0));
    let roll = clamp(desiredRoll * 1.8, -1, 1);
    if (offAxis < 0.08) roll = clamp(-_loc.x * 6, -1, 1); // fine tracking: small corrections
    const pull = clamp(_loc.y * 4 + (offAxis > 0.3 ? 0.6 : 0), -0.4, 1) * aggr;
    c.roll = roll; c.pitch = Math.abs(desiredRoll) < 1.2 || offAxis < 0.3 ? pull : pull * 0.3;
    c.yaw = clamp(-_loc.x * 3, -1, 1) * (offAxis < 0.2 ? 1 : 0.2);
    return offAxis;
  }

  update(dt) {
    const ac = this.ac, game = this.game, c = ac.controls;
    if (!ac.alive) return;
    const player = this.getTarget ? this.getTarget() : game.player;
    this.stateT += dt;
    c.fire = false; c.missile = false; c.flare = false;
    const pos = ac.position;
    const tgt = player && player.alive ? player : null;
    this.currentTarget = tgt;
    let dist = Infinity;
    if (tgt) { _toT.subVectors(tgt.position, pos); dist = _toT.length(); }

    // threat assessment
    const incoming = game.weapons.incomingFor(ac);
    const playerBehind = !this.noBreak && tgt && dist < 1500 && tgt.forward(_tf).dot(_v.copy(pos).sub(tgt.position).normalize()) > 0.93;
    if (incoming.length && incoming[0].pos.distanceTo(pos) < 2500) { if (this.state !== 'defend') { this.state = 'defend'; this.stateT = 0; } }
    else if (this.state === 'defend' && this.stateT > 4) this.state = tgt ? 'engage' : 'patrol';
    else if (this.state === 'patrol' && tgt && dist < 9000) { this.state = 'engage'; this.stateT = 0; }
    else if (this.state === 'engage' && playerBehind && Math.random() < dt * 0.6 * this.skill) { this.state = 'break'; this.stateT = 0; this.jink.set(rand(-1, 1), rand(-0.3, 0.6), 0); }
    else if (this.state === 'break' && this.stateT > rand(2.5, 4)) this.state = 'engage';

    let dir = _v;
    let aggr = 1;
    c.throttle = 0.85; c.ab = false;
    switch (this.state) {
      case 'patrol': {
        dir = _v.subVectors(this.waypoint, pos);
        if (dir.length() < 800) this._newWaypoint();
        aggr = 0.5; c.throttle = 0.7;
        break;
      }
      case 'engage': {
        // lead pursuit
        const tof = clamp(dist / 1000, 0, 1.5);
        dir = _v.copy(tgt.position).addScaledVector(tgt.velocity, tof * (dist < 1500 ? 1 : 0.4)).sub(pos);
        aggr = 1;
        c.throttle = 1; c.ab = dist > 2500 || ac.fm.speed < 170;
        // separate when too close head-on
        break;
      }
      case 'break': {
        // hard break turn + jinks
        _fwd.set(this.jink.x > 0 ? 1 : -1, this.jink.y, 0.25).applyQuaternion(ac.quaternion);
        dir = _v.copy(_fwd);
        c.throttle = 1; c.ab = true; aggr = 1;
        if (Math.random() < dt * 0.5) c.flare = true;
        break;
      }
      case 'defend': {
        const m = incoming[0];
        if (m) {
          // beam the missile: turn perpendicular to its line of sight, dive a bit, pop flares
          const los = _toT.subVectors(pos, m.pos).normalize();
          const side = _fwd.crossVectors(los, new THREE.Vector3(0, 1, 0)).normalize();
          if (side.dot(ac.forward(_tf)) < 0) side.negate();
          dir = _v.copy(side).add(new THREE.Vector3(0, -0.25, 0));
          if (m.pos.distanceTo(pos) < 1600 && Math.random() < dt * 2.5) c.flare = true;
        } else dir = _v.copy(ac.forward(_tf));
        c.throttle = 1; c.ab = true;
        break;
      }
    }
    // terrain avoidance (look-ahead)
    const look = _tf.copy(ac.velocity).multiplyScalar(4).add(pos);
    const ground = Math.max(game.terrain.surfaceAt(look.x, look.z), game.terrain.surfaceAt(pos.x, pos.z));
    const clearance = Math.min(pos.y, look.y) - ground;
    if (clearance < 450) { dir.normalize(); dir.y = Math.max(dir.y, 0.6 + (450 - clearance) / 300); this.state = this.state === 'break' ? 'engage' : this.state; }
    if (pos.y > 7000) dir.y = Math.min(dir.y, -0.2);
    // world bounds
    const R = Math.hypot(pos.x, pos.z);
    if (R > 26000) dir.add(_fwd.set(-pos.x, 0, -pos.z).normalize().multiplyScalar(2));

    const off = this._steer(dir, c, aggr);

    // weapons
    if (tgt && this.state === 'engage') {
      // firing solution: target within cone, in range
      const aimDir = _toT.copy(tgt.position).addScaledVector(tgt.velocity, dist / 1100).sub(pos).normalize();
      const dot = ac.forward(_fwd).dot(aimDir);
      if (dist < 1300 && dot > 0.9975 - (1 - this.skill) * 0.004 && (this.fireAllowed ?? game.enemyFireAllowed)) c.fire = true;
      this.missileT -= dt;
      if (this.missileT <= 0 && dist < 4500 && dist > 900 && dot > 0.92 && ac.missiles > 0 && (this.fireAllowed ?? game.enemyFireAllowed)) { c.missile = true; this.missileT = rand(14, 26); }
    }
    return off;
  }
}
