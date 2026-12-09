// Game orchestrator: renderer, world, entities, systems, rules, main loop.
import * as THREE from 'three';
import { Atmosphere } from '../world/Atmosphere.js';
import { Terrain, WORLD_SIZE } from '../world/Terrain.js';
import { Ocean } from '../world/Ocean.js';
import { Clouds } from '../world/Clouds.js';
import { ModelLibrary } from '../aircraft/ModelLibrary.js';
import { Aircraft } from '../aircraft/Aircraft.js';
import { EnemyAI } from '../ai/EnemyAI.js';
import { Weapons } from '../weapons/Weapons.js';
import { Effects } from '../effects/Effects.js';
import { CameraRig } from '../camera/CameraRig.js';
import { HUD } from '../ui/HUD.js';
import { AudioSystem } from '../audio/AudioSystem.js';
import { PostFX } from '../render/PostFX.js';
import { Input } from './Input.js';
import { clamp, rand } from '../utils/math.js';

const CALLSIGNS = ['BANDIT', 'VIPER', 'COBRA', 'RAVEN', 'GHOST', 'KNIFE', 'TALON', 'SABRE'];
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

function supportsClipControl() {
  try { const gl = document.createElement('canvas').getContext('webgl2'); return !!gl?.getExtension('EXT_clip_control'); } catch { return false; }
}

export class Game {
  constructor(settings, container, hudCanvas) {
    this.settings = settings;
    const reversed = supportsClipControl();
    const renderer = new THREE.WebGLRenderer({
      antialias: false, powerPreference: 'high-performance', stencil: false,
      reversedDepthBuffer: reversed, logarithmicDepthBuffer: !reversed, preserveDrawingBuffer: !!window.__TEST__,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.q.pixelRatio));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = settings.q.shadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.depthMode = reversed ? 'reversed-z' : 'logarithmic';

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.5, 260000);
    this.scene.add(this.camera);
    this.input = new Input(renderer.domElement, settings);
    this.rig = new CameraRig(this.camera, renderer.domElement);
    this.hud = new HUD(hudCanvas);
    this.audio = new AudioSystem(this.camera, settings);
    this.clock = new THREE.Clock(false);
    this.aircraft = []; this.enemies = []; this.ais = new Map();
    this.score = 0; this.kills = 0; this.wave = 0;
    this.paused = true; this.started = false;
    this.enemyFireAllowed = true;
    this.lock = { target: null, progress: 0, state: 0 };
    this.autopilot = false;
    window.addEventListener('resize', () => this.resize());
  }

  async load(progress) {
    const p = (k, a) => progress && progress(k, a);
    this.atmosphere = new Atmosphere(this.renderer, this.scene);
    await this.atmosphere.load('hdr/kloofendal_48d_partly_cloudy_puresky_2k.hdr', (f) => p('Sky', f * 0.25));
    this.atmosphere.sun.shadow.mapSize.set(this.settings.q.shadowMap, this.settings.q.shadowMap);
    p('Terrain', 0.3);
    const texLoader = new THREE.TextureLoader();
    const tl = (u, srgb) => texLoader.loadAsync(u).then((t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; });
    const names = ['grass', 'rock', 'snow', 'sand', 'dirt'];
    const texPromise = Promise.all(names.flatMap((n) => [tl(`textures/terrain/${n}_color.jpg`, true), tl(`textures/terrain/${n}_normal.jpg`, false)]));
    const waterN = tl('textures/water/waternormals.jpg', false);
    this.models = new ModelLibrary(this.renderer);
    const modelPromise = this.models.load(['f14', 'f22', 'mig29'], (f) => p('Aircraft', 0.3 + f * 0.2));
    this.terrain = new Terrain(this.scene, this.settings);
    await this.terrain.generate(this.atmosphere.sunDir);
    p('Terrain', 0.65);
    const texArr = await texPromise;
    const tex = {};
    names.forEach((n, i) => { tex[n] = texArr[i * 2]; tex[n + 'N'] = texArr[i * 2 + 1]; });
    this.terrain.buildMesh(tex, this.renderer.capabilities.getMaxAnisotropy());
    this.ocean = new Ocean(this.scene, this.atmosphere, this.terrain, await waterN, this.settings);
    p('Clouds', 0.8);
    this.clouds = new Clouds(this.scene, this.atmosphere, this.settings, WORLD_SIZE);
    await modelPromise;
    this.effects = new Effects(this.scene, this.atmosphere, this.settings);
    this.weapons = new Weapons(this);
    this.post = new PostFX(this.renderer, this.scene, this.camera, this.settings);
    p('Shaders', 0.92);
    // spawn the player so shaders compile with the full scene
    this.spawnPlayer(this.settings.plane);
    this.rig.update(0.016, this.player);
    this.atmosphere.update(this.camera, this.player.position);
    await this.renderer.compileAsync(this.scene, this.camera);
    p('Ready', 1);
  }

  // ----------------------------------------------------------------------- spawning
  spawnPlayer(key) {
    if (this.player) { this.player.dispose(); this.aircraft = this.aircraft.filter((a) => a !== this.player); }
    const ac = new Aircraft(this, key, { team: 'blue', isPlayer: true, callsign: 'MAVERICK' });
    this.player = ac; this.aircraft.push(ac);
    this._respawnPlayer();
    if (this.audio.ready) { this.audio.removeVoice(this.playerVoice); this.playerVoice = this.audio.createEngineVoice(ac); }
  }
  _respawnPlayer() {
    const ac = this.player;
    const pos = new THREE.Vector3(-2500, 1350, -17500);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.12, 0));
    ac.spawn(pos, q, 230);
    ac.controls.throttle = 0.8;
    this.throttleSet = 0.8;
  }

  spawnWave() {
    this.wave++;
    const n = Math.min(this.settings.enemies, 1 + this.wave);
    if (this.settings.enemies <= 0) return;
    const p = this.player.position, f = this.player.forward(new THREE.Vector3()); f.y = 0; f.normalize();
    for (let i = 0; i < n; i++) {
      const pos = _v.copy(p).addScaledVector(f, rand(5000, 8000)).add(_w.set(rand(-2500, 2500), 0, rand(-1500, 1500)));
      pos.y = Math.max(this.terrain.surfaceAt(pos.x, pos.z) + 900, rand(1400, 2600));
      const yaw = Math.atan2(p.x - pos.x, p.z - pos.z) + rand(-0.5, 0.5);
      this.spawnEnemy(pos.clone(), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)));
    }
    this.hud.message(`WAVE ${this.wave}  —  ${n} BANDIT${n > 1 ? 'S' : ''}`, '#ffb020', 3, true);
  }
  spawnEnemy(pos, quat) {
    const ac = new Aircraft(this, 'mig29', { team: 'red', callsign: CALLSIGNS[this.enemies.length % CALLSIGNS.length] });
    ac.spawn(pos, quat, 220);
    this.aircraft.push(ac); this.enemies.push(ac);
    const ai = new EnemyAI(ac, this, clamp(0.55 + this.wave * 0.06, 0.5, 0.95));
    this.ais.set(ac, ai);
    if (this.audio.ready) ac.voice = this.audio.createEngineVoice(ac);
    return ac;
  }

  async start() {
    await this.audio.init().catch((e) => console.warn('audio init failed', e));
    if (this.audio.ready) {
      this.playerVoice = this.audio.createEngineVoice(this.player);
      for (const e of this.enemies) if (!e.voice) e.voice = this.audio.createEngineVoice(e);
    }
    if (!this.started) { this.started = true; this.spawnWave(); this.hud.message('WEAPONS FREE', '#46ff9a', 2.5, true); }
    this.paused = false; this.clock.start();
    if (!this._raf) this._loop();
  }

  // ----------------------------------------------------------------------- events
  onHit(target, by, killed, pos, missile) {
    if (by === this.player && !killed) { this.audio.hit(pos, false); if (!missile) this.hud.hitMarker = 0.12; }
    if (target === this.player) {
      this.audio.hit(pos, true); this.damageFlash = 1; this.rig.addShake(missile ? 2.5 : 0.6);
    }
  }
  onAircraftDestroyed(ac, by) {
    this.effects.explosion(ac.position, ac.velocity, 1.25);
    this.audio.explosion(ac.position, 1.3);
    this.rig.addShake(clamp(3000 / Math.max(200, ac.position.distanceTo(this.camera.position)), 0, 3));
    if (ac.voice) { this.audio.removeVoice(ac.voice); ac.voice = null; }
    if (ac === this.player) {
      if (this.playerVoice) { this.audio.removeVoice(this.playerVoice); this.playerVoice = null; }
      this.hud.message('YOU WERE SHOT DOWN', '#ff4a3a', 3.5, true);
      this.respawnT = 4;
    } else {
      if (by === this.player) { this.score += 100; this.kills++; this.hud.message('SPLASH ONE!  +100', '#46ff9a', 2.4, true); }
      setTimeout(() => this._removeEnemy(ac), 50);
    }
  }
  _removeEnemy(ac) {
    ac.dispose();
    this.aircraft = this.aircraft.filter((a) => a !== ac); this.enemies = this.enemies.filter((a) => a !== ac); this.ais.delete(ac);
    if (this.lock.target === ac) { this.lock.target = null; this.lock.state = 0; }
    if (this.enemies.length === 0 && this.settings.enemies > 0) setTimeout(() => this.spawnWave(), 4500);
  }
  onMissileLaunchedAtPlayer() { this.hud.message('MISSILE LAUNCH', '#ff4a3a', 1.5); }

  crash(ac) {
    if (!ac.alive) return;
    ac.health = 0; ac.alive = false; ac.root.visible = false;
    const water = this.terrain.heightAt(ac.position.x, ac.position.z) <= 0;
    if (water) this.effects.bigSplash(ac.position);
    this.onAircraftDestroyed(ac, null);
  }

  // ----------------------------------------------------------------------- per-frame logic
  _playerControls(dt) {
    const inp = this.input, ac = this.player, c = ac.controls;
    if (this.autopilot) {
      if (!this.pilotAI) { this.pilotAI = new EnemyAI(ac, this, 0.95); this.pilotAI.noBreak = true; this.pilotAI.fireAllowed = true; }
      this.pilotAI.getTarget = () => this._nearestEnemy();
      this.pilotAI.update(dt);
      this.throttleSet = c.throttle;
    } else {
      c.pitch = inp.axes.pitch; c.roll = inp.axes.roll; c.yaw = inp.axes.yaw;
      if (inp.throttleUp) this.throttleSet = Math.min(1, this.throttleSet + dt * 0.6);
      if (inp.throttleDown) this.throttleSet = Math.max(0, this.throttleSet - dt * 0.6);
      c.throttle = this.throttleSet;
      c.ab = inp.afterburner || (inp.throttleUp && this.throttleSet >= 1);
      c.fire = inp.firing;
      c.missile = inp.hit('KeyF') || inp.hit('MouseRight');
      c.flare = inp.hit('KeyX');
    }
  }
  _nearestEnemy() {
    let best = null, bd = Infinity;
    for (const e of this.enemies) { if (!e.alive) continue; const d = e.position.distanceToSquared(this.player.position); if (d < bd) { bd = d; best = e; } }
    return best;
  }
  _updateLock(dt) {
    const ac = this.player, L = this.lock;
    if (!ac.alive) { L.state = 0; L.target = null; return; }
    const fwd = ac.forward(_v);
    let best = null, bestDot = Math.cos(0.42);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const to = _w.subVectors(e.position, ac.position); const d = to.length();
      if (d > 7000) continue;
      const dot = to.multiplyScalar(1 / d).dot(fwd);
      if (dot > bestDot) { bestDot = dot; best = e; }
    }
    if (best !== L.target) { L.target = best; L.progress = 0; }
    if (L.target) { L.progress = Math.min(1, L.progress + dt / 1.1); L.state = L.progress >= 1 ? 2 : 1; } else L.state = 0;
  }

  update(dt) {
    const inp = this.input;
    inp.update(dt);
    // global keys
    if (inp.hit('KeyC')) { this.rig.cycle(); this.hud.message(`CAMERA: ${this.rig.mode.toUpperCase()}`, '#46ff9a', 1.2); }
    if (inp.hit('KeyV')) { if (this.rig.mode !== 'cinematic') this.rig.setMode('cinematic'); else this.rig.nextShot(); }
    if (inp.hit('Digit1')) this.rig.setMode('chase');
    if (inp.hit('Digit2')) this.rig.setMode('cockpit');
    if (inp.hit('Digit3')) this.rig.setMode('cinematic');
    if (inp.hit('Digit4')) this.rig.setMode('orbit');
    if (inp.hit('KeyH')) this.hud.toggle();
    if (inp.hit('KeyM')) { this.settings.set('muted', !this.settings.muted); this.audio.applyVolume(); this.hud.message(this.settings.muted ? 'MUTED' : 'SOUND ON', '#46ff9a', 1.2); }
    if (inp.hit('KeyO')) { this.autopilot = !this.autopilot; this.hud.message(this.autopilot ? 'AUTOPILOT (AI FLYING) ON' : 'AUTOPILOT OFF', '#ffb020', 1.6); }
    if (inp.hit('KeyB')) this.slowmo = !this.slowmo;

    const sdt = this.slowmo ? dt * 0.3 : dt;
    const ac = this.player;
    if (ac.alive) {
      this._playerControls(sdt);
      this._updateLock(sdt);
    } else {
      this.respawnT -= dt;
      if (this.respawnT <= 0) { this._respawnPlayer(); this.playerVoice = this.audio.ready ? this.audio.createEngineVoice(ac) : null; this.hud.message('BACK IN THE FIGHT', '#46ff9a', 2); }
    }
    for (const [e, ai] of this.ais) ai.update(sdt);
    // aircraft physics + weapons usage
    for (const a of this.aircraft) {
      if (!a.alive) continue;
      a.update(sdt);
      if (a.controls.fire) {
        const shots = this.weapons.fireGun(a, sdt);
        if (!a.isPlayer && shots && (!a._gunSnd || a._gunSnd <= 0)) { this.audio.enemyGun(a.position); a._gunSnd = 0.9; }
        if (a.isPlayer && shots) this.rig.addShake(0.12);
      }
      a._gunSnd = (a._gunSnd || 0) - sdt;
      if (a.controls.missile) {
        const tgt = a.isPlayer ? (this.lock.state === 2 ? this.lock.target : null) : this.ais.get(a)?.currentTarget;
        const m = this.weapons.fireMissile(a, a.isPlayer ? (this.autopilot ? this._nearestEnemy() : tgt) : tgt);
        if (m && a.isPlayer) this.hud.message(tgt ? 'FOX TWO!' : 'FOX TWO (NO LOCK)', '#46ff9a', 1.2);
        a.controls.missile = false;
      }
      if (a.controls.flare) { this.weapons.dropFlares(a); a.controls.flare = false; }
      // ground / sea collision
      const gy = this.terrain.surfaceAt(a.position.x, a.position.z);
      if (a.position.y < gy + 3) this.crash(a);
      // soft world boundary for player
      if (a.isPlayer && Math.hypot(a.position.x, a.position.z) > 60000) { this.hud.message('RETURN TO COMBAT AREA', '#ffb020', 1); }
    }
    this.weapons.update(sdt);
    for (const m of this.weapons.missiles) this.audio.updateMissileSound(m);
    this.effects.update(sdt, this.camera, this.terrain);
    this.ocean.update(sdt, this.camera);

    // camera
    const nearest = this._nearestEnemy();
    const speedFov = clamp((ac.fm.speed - 200) / 250, 0, 1) * 7 + ac.fm.ab * 3;
    this.rig.update(dt, ac, { enemy: nearest, speedFov, input: inp });
    if (ac.alive && ac.fm.ab > 0.5 && this.rig.mode !== 'cinematic') this.rig.addShake(dt * 0.6);
    this.atmosphere.update(this.camera, ac.position);
    this.clouds.update(this.camera);

    // audio
    const incoming = ac.alive ? this.weapons.incomingFor(ac) : [];
    this.missileWarning = incoming.some((m) => m.pos.distanceTo(ac.position) < 6000);
    this.audio.update(dt, { player: ac, camMode: this.rig.mode, firing: ac.alive && ac.controls.fire && !!this.weapons.b.n, lockState: this.lock.state, missileWarning: this.missileWarning });

    // HUD
    const ground = this.terrain.surfaceAt(ac.position.x, ac.position.z);
    const sinkRate = -ac.velocity.y;
    const pullUp = ac.alive && (ac.position.y - ground < 250 && sinkRate > 20 || (ac.position.y - ground) / Math.max(sinkRate, 1) < 4.5 && sinkRate > 30);
    this.hud.draw(dt, {
      player: ac, camera: this.camera, enemies: this.enemies, missiles: this.weapons.missiles, ground,
      lockState: this.lock.state, lockTarget: this.lock.target, lockProgress: this.lock.progress,
      score: this.score, kills: this.kills, wave: this.wave, missileWarning: this.missileWarning, pullUp,
    });
    this.damageFlash = Math.max(0, (this.damageFlash || 0) - dt * 2);
    inp.endFrame();
  }

  render(dt) {
    const sp = this.rig.mode === 'chase' || this.rig.mode === 'cockpit' ? clamp((this.player.fm.speed - 250) / 250, 0, 1) : 0;
    this.post.render(dt, { speed: sp, damage: this.damageFlash || 0 });
  }

  _loop() {
    this._raf = requestAnimationFrame(() => this._loop());
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    if (!this.paused) this.update(dt);
    this.render(this.paused ? 0 : dt);
    this.onFrame?.(dt);
  }

  setQuality(q) {
    this.settings.set('quality', q);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.settings.q.pixelRatio));
    this.renderer.shadowMap.enabled = this.settings.q.shadows;
    this.atmosphere.sun.shadow.mapSize.set(this.settings.q.shadowMap, this.settings.q.shadowMap);
    this.atmosphere.sun.shadow.map?.dispose(); this.atmosphere.sun.shadow.map = null;
    this.scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
    this.post.build();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.post?.resize();
  }
}
