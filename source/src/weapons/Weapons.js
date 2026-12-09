// Guns (instanced HDR tracers, swept-sphere hits) and IR missiles (lead pursuit, flares, proximity fuse).
import * as THREE from 'three';
import { rand, clamp } from '../utils/math.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const BULLET_SPEED = 1050, BULLET_LIFE = 2.2, MAX_BULLETS = 1500;

function segPointDist2(p0, p1, c) {
  _a.subVectors(p1, p0); _b.subVectors(c, p0);
  const t = clamp(_b.dot(_a) / Math.max(_a.lengthSq(), 1e-6), 0, 1);
  _c.copy(p0).addScaledVector(_a, t);
  return { d2: _c.distanceToSquared(c), t };
}

function buildMissileMesh() {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.45, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.5, metalness: 0.3 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 2.9, 12), white); body.rotation.x = Math.PI / 2; g.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.35, 12), dark); nose.rotation.x = Math.PI / 2; nose.position.z = 1.62; g.add(nose);
  const finG = new THREE.BoxGeometry(0.42, 0.012, 0.26);
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(finG, dark); f.rotation.z = (i * Math.PI) / 2; f.position.z = -1.3; g.add(f);
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.01, 0.12), white); c.rotation.z = (i * Math.PI) / 2 + Math.PI / 4; c.position.z = 1.1; g.add(c);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export class Weapons {
  constructor(game) {
    this.game = game;
    // --- bullets
    this.b = { pos: new Float32Array(MAX_BULLETS * 3), vel: new Float32Array(MAX_BULLETS * 3), life: new Float32Array(MAX_BULLETS), owner: new Array(MAX_BULLETS), n: 0 };
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1); quad.translate(0, -0.5, 0);
    geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
    this.tPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BULLETS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.tDir = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BULLETS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.tPos); geo.setAttribute('iDir', this.tDir); geo.instanceCount = 0;
    this.tracerMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec3 iPos; attribute vec4 iDir; varying vec2 vUv; varying float vK;
        void main(){
          vUv = uv; vK = iDir.w;
          vec3 dir = iDir.xyz;
          vec3 toCam = normalize(cameraPosition - iPos);
          vec3 side = normalize(cross(dir, toCam));
          float dist = length(cameraPosition - iPos);
          float w = 0.3 + dist * 0.003;               // keep tracers visible at range
          float len = 28.0;
          vec3 p = iPos + dir * position.y * len + side * position.x * w * 2.0;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying float vK;
        void main(){
          float x = abs(vUv.x - 0.5) * 2.0;
          float core = pow(1.0 - x, 2.0) * smoothstep(0.0, 0.25, vUv.y);
          vec3 col = mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.92, 0.7), pow(1.0 - x, 6.0));
          gl_FragColor = vec4(col * core * 6.0 * vK, core);
        }`,
    });
    this.tracers = new THREE.Mesh(geo, this.tracerMat); this.tracers.frustumCulled = false; this.tracers.renderOrder = 6;
    game.scene.add(this.tracers);
    // --- missiles
    this.missiles = [];
    this.missileProto = buildMissileMesh();
    this.flares = []; // decoys {pos, vel, life}
  }

  fireGun(ac, dt) {
    if (ac.gunCooldown > 0) return 0;
    const rate = 1 / 75; // ~4500 rpm (visual), each tracer is one round
    let shots = 0;
    ac.gunAccum = (ac.gunAccum || 0) + dt;
    const fwd = ac.forward(_d);
    const muzzle = ac.worldPoint(ac.cfg.gun, _b.clone());
    while (ac.gunAccum >= rate && this.b.n < MAX_BULLETS) {
      ac.gunAccum -= rate; shots++;
      const i = this.b.n++;
      const spread = 0.0035;
      const dir = _c.copy(fwd).add(new THREE.Vector3(rand(-spread, spread), rand(-spread, spread), rand(-spread, spread))).normalize();
      const lead = Math.random() * dt; // spread spawn along the frame for continuous streams
      this.b.pos[i * 3] = muzzle.x + ac.velocity.x * lead; this.b.pos[i * 3 + 1] = muzzle.y + ac.velocity.y * lead; this.b.pos[i * 3 + 2] = muzzle.z + ac.velocity.z * lead;
      this.b.vel[i * 3] = ac.velocity.x + dir.x * BULLET_SPEED; this.b.vel[i * 3 + 1] = ac.velocity.y + dir.y * BULLET_SPEED; this.b.vel[i * 3 + 2] = ac.velocity.z + dir.z * BULLET_SPEED;
      this.b.life[i] = 0; this.b.owner[i] = ac;
    }
    if (ac.gunAccum > rate * 4) ac.gunAccum = 0;
    if (shots) this.game.effects.muzzle(muzzle, ac.velocity);
    ac.gunHeat = Math.min(1, ac.gunHeat + dt * 0.12);
    return shots;
  }

  fireMissile(ac, target) {
    if (ac.missiles <= 0 || ac.missileCooldown > 0) return null;
    ac.missiles--; ac.missileCooldown = 0.9;
    const side = (ac.missiles % 2 ? 1 : -1);
    const pos = ac.worldPoint([side * 2.2, -1.1, 0.5]);
    const mesh = this.missileProto.clone(); mesh.position.copy(pos); mesh.quaternion.copy(ac.quaternion);
    this.game.scene.add(mesh);
    const m = { pos, vel: ac.velocity.clone().addScaledVector(ac.up ? ac.up() : _a.set(0, 1, 0).applyQuaternion(ac.quaternion), -8), target, owner: ac, life: 0, mesh, motor: 3.2, alive: true, dropT: 0.35, decoyed: false };
    this.missiles.push(m);
    this.game.audio?.missileLaunch(pos, ac.isPlayer);
    if (target && target.isPlayer) this.game.onMissileLaunchedAtPlayer?.(m);
    return m;
  }

  dropFlares(ac) {
    if (ac.flares <= 0 || ac.flareCooldown > 0) return false;
    ac.flares -= 2; ac.flareCooldown = 0.5;
    for (let s = -1; s <= 1; s += 2) {
      const pos = ac.worldPoint([s * 1.2, -1.2, -4]);
      const vel = ac.velocity.clone().multiplyScalar(0.7).add(_a.set(s * 30, -15, 0).applyQuaternion(ac.quaternion));
      this.flares.push({ pos, vel, life: 0, isDecoy: true, team: ac.team });
      this.game.effects.flare(pos, vel);
    }
    // decoy incoming missiles
    for (const m of this.missiles) {
      if (m.target === ac && !m.decoyed && m.pos.distanceTo(ac.position) > 120 && Math.random() < 0.55) { m.decoyed = true; m.target = this.flares[this.flares.length - 1]; }
    }
    this.game.audio?.flare(ac.position, ac.isPlayer);
    return true;
  }

  update(dt) {
    const game = this.game, B = this.b, craft = game.aircraft, terrain = game.terrain;
    // ---- bullets
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
    for (let i = 0; i < B.n; i++) {
      B.life[i] += dt;
      p0.fromArray(B.pos, i * 3);
      B.vel[i * 3 + 1] -= 9.81 * dt;
      p1.set(p0.x + B.vel[i * 3] * dt, p0.y + B.vel[i * 3 + 1] * dt, p0.z + B.vel[i * 3 + 2] * dt);
      let dead = B.life[i] > BULLET_LIFE;
      if (!dead) {
        for (const ac of craft) {
          if (!ac.alive || ac === B.owner[i] || ac.team === B.owner[i].team) continue;
          const r = ac.cfg.hitRadius * 0.75;
          // cheap reject
          if (Math.abs(ac.position.x - p0.x) > 120 || Math.abs(ac.position.z - p0.z) > 120) continue;
          const { d2, t } = segPointDist2(p0, p1, ac.position);
          if (d2 < r * r) {
            dead = true;
            const hp = _c.clone();
            game.effects.hitSparks(hp, ac.velocity);
            const killed = ac.damage(B.owner[i].isPlayer ? 3.2 : 1.6, B.owner[i]);
            game.onHit?.(ac, B.owner[i], killed, hp);
            break;
          }
        }
      }
      if (!dead) {
        const gy = terrain.surfaceAt(p1.x, p1.z);
        if (p1.y < gy) { dead = true; if (Math.random() < 0.35) game.effects.impact(p1.set(p1.x, gy, p1.z), gy <= 0.01); }
      }
      if (dead) {
        const j = --B.n;
        if (i !== j) { B.pos.copyWithin(i * 3, j * 3, j * 3 + 3); B.vel.copyWithin(i * 3, j * 3, j * 3 + 3); B.life[i] = B.life[j]; B.owner[i] = B.owner[j]; }
        i--; continue;
      }
      B.pos[i * 3] = p1.x; B.pos[i * 3 + 1] = p1.y; B.pos[i * 3 + 2] = p1.z;
    }
    const tp = this.tPos.array, td = this.tDir.array;
    for (let i = 0; i < B.n; i++) {
      tp[i * 3] = B.pos[i * 3]; tp[i * 3 + 1] = B.pos[i * 3 + 1]; tp[i * 3 + 2] = B.pos[i * 3 + 2];
      const vx = B.vel[i * 3], vy = B.vel[i * 3 + 1], vz = B.vel[i * 3 + 2]; const l = Math.hypot(vx, vy, vz) || 1;
      td[i * 4] = vx / l; td[i * 4 + 1] = vy / l; td[i * 4 + 2] = vz / l; td[i * 4 + 3] = 1 - B.life[i] / BULLET_LIFE * 0.6;
    }
    this.tracers.geometry.instanceCount = B.n;
    this.tPos.needsUpdate = this.tDir.needsUpdate = true;

    // ---- flares (decoys)
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i]; f.life += dt; f.vel.y -= 9.81 * dt; f.vel.multiplyScalar(Math.exp(-0.7 * dt)); f.pos.addScaledVector(f.vel, dt);
      if (Math.random() < dt * 25) game.effects.flareTrail(f.pos);
      if (f.life > 3.5) this.flares.splice(i, 1);
    }

    // ---- missiles
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life += dt;
      const speed = m.vel.length();
      if (m.life < m.dropT) {
        m.vel.y -= 9.81 * dt; // rail drop before motor ignition
      } else {
        if (m.life - dt < m.dropT) game.audio?.missileIgnite(m);
        const thrust = m.life < m.motor ? 260 : 0;
        const tgt = m.target;
        const fwd = _a.copy(m.vel).normalize();
        if (tgt && (tgt.alive !== false) && (tgt.isDecoy ? tgt.life < 3.5 : true)) {
          const tpos = tgt.position || tgt.pos, tvel = tgt.velocity || tgt.vel;
          const dist = tpos.distanceTo(m.pos);
          const closing = Math.max(150, speed - tvel.dot(fwd) * 0.5);
          const tgo = dist / closing;
          const aim = _b.copy(tpos).addScaledVector(tvel, tgo * 0.9).sub(m.pos).normalize();
          // seeker gimbal limit
          if (fwd.dot(aim) > Math.cos(1.2)) {
            const maxTurn = (32 * 9.81) / Math.max(speed, 100) * dt;
            const ang = Math.acos(clamp(fwd.dot(aim), -1, 1));
            if (ang > 1e-4) { _c.crossVectors(fwd, aim).normalize(); _q.setFromAxisAngle(_c, Math.min(ang, maxTurn)); m.vel.applyQuaternion(_q); }
          } else if (!tgt.isDecoy) m.target = null;
          // proximity fuse
          if (!tgt.isDecoy && dist < 22) { this._detonate(m, tgt); this.missiles.splice(i, 1); continue; }
          if (tgt.isDecoy && dist < 12) { this._detonate(m, null); this.missiles.splice(i, 1); continue; }
        }
        const sp = m.vel.length();
        const acc = thrust - 1.6e-4 * sp * sp * Math.exp(-Math.max(0, m.pos.y) / 9500) * 6;
        m.vel.setLength(Math.max(80, sp + acc * dt));
        m.vel.y -= 9.81 * dt * 0.3;
        if (m.life < m.motor) game.effects.missileSmoke(_d.copy(m.pos).addScaledVector(fwd, -1.6), m.vel, dt);
      }
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.quaternion.setFromUnitVectors(_a.set(0, 0, 1), _b.copy(m.vel).normalize());
      // ground / timeout
      const gy = terrain.surfaceAt(m.pos.x, m.pos.z);
      if (m.pos.y < gy || m.life > 14) {
        if (m.pos.y < gy) { m.pos.y = gy + 2; this._detonate(m, null); if (gy <= 0.01) game.effects.bigSplash(m.pos); }
        else this._detonate(m, null);
        this.missiles.splice(i, 1); continue;
      }
      // direct hit on any other aircraft
      for (const ac of craft) {
        if (!ac.alive || ac === m.owner || ac.team === m.owner.team) continue;
        if (ac.position.distanceToSquared(m.pos) < 14 * 14) { this._detonate(m, ac); this.missiles.splice(i, 1); break; }
      }
    }
  }

  _detonate(m, target) {
    const game = this.game;
    game.scene.remove(m.mesh);
    game.audio?.stopMissileSound(m);
    game.effects.explosion(m.pos, m.vel.clone().multiplyScalar(0.2), 0.55, { debris: false });
    game.audio?.explosion(m.pos, 0.6);
    // splash damage
    for (const ac of game.aircraft) {
      if (!ac.alive || ac.team === m.owner.team) continue;
      const d = ac.position.distanceTo(m.pos);
      if (d < 40) {
        const dmg = (ac === target ? 115 : 0) + Math.max(0, 60 * (1 - d / 40));
        const killed = ac.damage(ac.isPlayer ? dmg * 0.55 : dmg, m.owner);
        game.onHit?.(ac, m.owner, killed, m.pos, true);
      }
    }
  }

  incomingFor(ac) { return this.missiles.filter((m) => m.target === ac); }
}
