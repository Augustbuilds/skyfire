// Fully procedural audio (WebAudio): every sound is synthesised at startup - no sample files.
//  - live engine voices per aircraft (turbine whine, roar, afterburner crackle) with 3D panning,
//    rear-facing directivity cone and simulated Doppler
//  - wind/airflow that rises with speed, G-induced buffet
//  - pre-rendered one-shots: M61 gun loop, explosions (with speed-of-sound delay), missile launch,
//    in-flight missile hiss, hits, flares
//  - cockpit tones: missile seeker growl / lock tone, missile launch warning
import * as THREE from 'three';
import { clamp } from '../utils/math.js';

const SR = 44100;
const _p = new THREE.Vector3(), _v = new THREE.Vector3(), _f = new THREE.Vector3();

function makeBuffer(ctx, seconds, fill, channels = 1) {
  const len = Math.floor(seconds * SR);
  const buf = ctx.createBuffer(channels, len, SR);
  for (let c = 0; c < channels; c++) fill(buf.getChannelData(c), len, c);
  return buf;
}
const white = (d, n) => { for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; };
const brown = (d, n) => { let l = 0; for (let i = 0; i < n; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; } };
const pink = (d, n) => {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
  }
};
// make loop seamless by cross-fading the tail into the head
function loopify(d, n, fade = 2000) { for (let i = 0; i < fade; i++) { const t = i / fade; d[i] = d[i] * t + d[n - fade + i] * (1 - t); } }

function onePoleLP(d, n, cutoffAt) {
  let y = 0;
  for (let i = 0; i < n; i++) { const fc = cutoffAt(i / SR); const a = 1 - Math.exp(-2 * Math.PI * fc / SR); y += a * (d[i] - y); d[i] = y; }
}

export class AudioSystem {
  constructor(camera, settings) {
    this.listenerPos = new THREE.Vector3();
    this.camera = camera; this.settings = settings;
    this.ready = false; this.voices = new Set(); this.tones = {};
  }

  // must be called from a user gesture
  async init() {
    if (this.ready) return;
    this.listener = new THREE.AudioListener();
    this.camera.add(this.listener);
    const ctx = this.ctx = this.listener.context;
    if (ctx.state !== 'running') await ctx.resume();
    // master chain: listener gain -> compressor -> destination (via listener filter)
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
    this.listener.setFilter(comp);
    this.out = this.listener.getInput();
    this.applyVolume();

    // base noise loops
    this.bWhite = makeBuffer(ctx, 3, (d, n) => { white(d, n); loopify(d, n); });
    this.bBrown = makeBuffer(ctx, 3, (d, n) => { brown(d, n); loopify(d, n); });
    this.bPink = makeBuffer(ctx, 3, (d, n) => { pink(d, n); loopify(d, n); });
    this._renderOneShots();
    this._buildPlayerBus();
    this.ready = true;
  }

  applyVolume() {
    if (!this.listener) return;
    this.listener.setMasterVolume(this.settings.muted ? 0 : this.settings.volume);
  }

  _renderOneShots() {
    const ctx = this.ctx;
    // M61 Vulcan "BRRRT": 75 rounds/s, sharp cracks + chest-thumping body, saturated
    this.bGun = makeBuffer(ctx, 1.0, (d, n) => {
      const rps = 75, per = SR / rps; let ph = 0;
      for (let i = 0; i < n; i++) {
        const k = (i % per) / SR;
        const crack = (Math.random() * 2 - 1) * Math.exp(-k / 0.0045);
        const body = Math.sin(2 * Math.PI * 95 * k) * Math.exp(-k / 0.016);
        ph += 75 / SR; const saw = (ph % 1) * 2 - 1;
        d[i] = crack * 0.9 + body * 1.1 + saw * 0.18;
      }
      onePoleLP(d, n, () => 3200);
      for (let i = 0; i < n; i++) d[i] = Math.tanh(d[i] * 2.2) * 0.8;
    });
    // explosion: impact crack, sub boom (pitch dropping), rumble tail, debris crackle
    this.bExplosion = makeBuffer(ctx, 5.0, (d, n) => {
      let b = 0, ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        b = (b + 0.03 * (Math.random() * 2 - 1)) / 1.03;
        const env = (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.75);
        const tail = Math.exp(-t / 1.9) * 0.35;
        const f = 28 + 55 * Math.exp(-t / 0.25); ph += f / SR;
        const boom = Math.sin(2 * Math.PI * ph) * Math.exp(-t / 0.9);
        const crackle = Math.random() < 0.004 * Math.exp(-t / 0.8) ? (Math.random() * 2 - 1) * 2.5 : 0;
        d[i] = b * 7 * (env + tail) + boom * 1.2 + crackle + (Math.random() * 2 - 1) * Math.exp(-t / 0.03) * 0.9;
      }
      onePoleLP(d, n, (t) => 300 + 4200 * Math.exp(-t / 0.35));
      for (let i = 0; i < n; i++) d[i] = Math.tanh(d[i] * 1.6) * 0.95;
    }, 2);
    // missile launch: ignition thump + roaring whoosh that recedes
    this.bLaunch = makeBuffer(ctx, 3.2, (d, n) => {
      let b = 0;
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        b = (b + 0.04 * (Math.random() * 2 - 1)) / 1.04;
        const w = Math.random() * 2 - 1;
        const env = (1 - Math.exp(-t / 0.03)) * Math.exp(-t / 1.1);
        d[i] = (b * 5 + w * 0.6) * env + Math.sin(2 * Math.PI * 55 * t) * Math.exp(-t / 0.08) * 0.8;
      }
      onePoleLP(d, n, (t) => 900 + 5000 * Math.exp(-t / 0.6));
      for (let i = 0; i < n; i++) d[i] = Math.tanh(d[i] * 1.4);
    });
    // rocket motor loop (for in-flight missiles)
    this.bRocket = makeBuffer(ctx, 2.0, (d, n) => {
      let b = 0; for (let i = 0; i < n; i++) { b = (b + 0.05 * (Math.random() * 2 - 1)) / 1.05; d[i] = b * 3 + (Math.random() * 2 - 1) * 0.35; }
      onePoleLP(d, n, () => 2600); loopify(d, n);
    });
    // metallic hit
    this.bHit = makeBuffer(ctx, 0.35, (d, n) => {
      const fs = [740, 1190, 1870, 2730, 3910];
      for (let i = 0; i < n; i++) {
        const t = i / SR; let s = 0;
        for (let k = 0; k < fs.length; k++) s += Math.sin(2 * Math.PI * fs[k] * t + k) * Math.exp(-t / (0.05 + k * 0.01)) / (k + 1);
        d[i] = s * 0.8 + (Math.random() * 2 - 1) * Math.exp(-t / 0.008) * 0.9;
      }
    });
    // heavy thud (player taking hits)
    this.bThud = makeBuffer(ctx, 0.4, (d, n) => {
      for (let i = 0; i < n; i++) { const t = i / SR; d[i] = Math.sin(2 * Math.PI * (60 + 80 * Math.exp(-t / 0.03)) * t) * Math.exp(-t / 0.09) + (Math.random() * 2 - 1) * Math.exp(-t / 0.012) * 0.7; }
    });
    // flare pop + sizzle
    this.bFlare = makeBuffer(ctx, 0.9, (d, n) => {
      for (let i = 0; i < n; i++) { const t = i / SR; d[i] = (Math.random() * 2 - 1) * (Math.exp(-t / 0.01) * 1.0 + Math.exp(-t / 0.35) * 0.25); }
      onePoleLP(d, n, (t) => 6000 - 3000 * t);
    });
  }

  // ---------------------------------------------------------------- player-only bus (wind, gun, tones)
  _buildPlayerBus() {
    const ctx = this.ctx;
    const loop = (buf, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(ctx.currentTime + Math.random() * 0.1, Math.random() * buf.duration); return s; };
    // wind / airflow
    const wSrc = loop(this.bPink);
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'bandpass'; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    wSrc.connect(this.windFilter).connect(this.windGain).connect(this.out);
    // buffet (high-G / high-AoA rumble)
    const bSrc = loop(this.bBrown, 0.6);
    this.buffetGain = ctx.createGain(); this.buffetGain.gain.value = 0;
    const bLP = ctx.createBiquadFilter(); bLP.type = 'lowpass'; bLP.frequency.value = 160;
    bSrc.connect(bLP).connect(this.buffetGain).connect(this.out);
    // gun loop
    const gSrc = loop(this.bGun);
    this.gunGain = ctx.createGain(); this.gunGain.gain.value = 0;
    gSrc.connect(this.gunGain).connect(this.out);
    // seeker / lock tones
    const tone = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = 0; o.connect(g).connect(this.out); o.start(); return { o, g }; };
    this.tones.seek = tone('sine', 420);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 22; const lg = ctx.createGain(); lg.gain.value = 120; lfo.connect(lg).connect(this.tones.seek.o.frequency); lfo.start();
    this.tones.lock = tone('sine', 1150);
    this.tones.warn = tone('square', 1000);
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 2500;
    this.tones.warn.g.disconnect(); this.tones.warn.g.connect(wf).connect(this.out);
  }

  _panner(pos, ref = 60) {
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = 1.1; p.maxDistance = 30000;
    p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
    p.connect(this.out);
    return p;
  }

  // ---------------------------------------------------------------- engine voices
  createEngineVoice(aircraft) {
    if (!this.ready) return null;
    const ctx = this.ctx;
    const isP = aircraft.isPlayer;
    const loop = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(ctx.currentTime, Math.random() * buf.duration); return s; };
    const out = ctx.createGain(); out.gain.value = 0;
    const muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 18000;
    out.connect(muffle);
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF'; panner.distanceModel = 'inverse';
    panner.refDistance = isP ? 28 : 55; panner.rolloffFactor = isP ? 0.9 : 1.0; panner.maxDistance = 40000;
    // directivity: jets are loudest behind (exhaust)
    panner.coneInnerAngle = 140; panner.coneOuterAngle = 300; panner.coneOuterGain = 0.35;
    muffle.connect(panner).connect(this.out);

    const rumble = loop(this.bBrown); const rLP = ctx.createBiquadFilter(); rLP.type = 'lowpass'; const rG = ctx.createGain();
    rumble.connect(rLP).connect(rG).connect(out);
    const roar = loop(this.bWhite); const roBP = ctx.createBiquadFilter(); roBP.type = 'bandpass'; roBP.Q.value = 0.7; const roG = ctx.createGain();
    roar.connect(roBP).connect(roG).connect(out);
    const w1 = ctx.createOscillator(); w1.type = 'sine'; const w2 = ctx.createOscillator(); w2.type = 'triangle';
    const wG = ctx.createGain(); w1.connect(wG); w2.connect(wG); wG.connect(out); w1.start(); w2.start();
    const ab = loop(this.bBrown); const abLP = ctx.createBiquadFilter(); abLP.type = 'lowpass'; abLP.frequency.value = 650;
    const abG = ctx.createGain(); abG.gain.value = 0;
    const abShape = ctx.createWaveShaper(); const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 3); } abShape.curve = curve;
    ab.connect(abLP).connect(abShape).connect(abG).connect(out);
    // afterburner crackle: slow noise modulating AB gain
    const crk = ctx.createBufferSource(); crk.buffer = this.bWhite; crk.loop = true; crk.playbackRate.value = 0.004; crk.start();
    const crkG = ctx.createGain(); crkG.gain.value = 0; crk.connect(crkG).connect(abG.gain);
    const v = { aircraft, out, panner, muffle, rLP, rG, roBP, roG, w1, w2, wG, abG, abLP, crkG, nodes: [rumble, roar, w1, w2, ab, crk], prevDist: null };
    this.voices.add(v);
    return v;
  }
  removeVoice(v) {
    if (!v) return;
    const t = this.ctx.currentTime;
    v.out.gain.setTargetAtTime(0, t, 0.05);
    setTimeout(() => { for (const n of v.nodes) { try { n.stop(); } catch { /* */ } } v.panner.disconnect(); }, 400);
    this.voices.delete(v);
  }

  _updateVoice(v, dt, camMode) {
    const ac = v.aircraft, ctx = this.ctx, t = ctx.currentTime;
    const alive = ac.alive;
    const lp = this.listenerPos;
    // place sound behind the aircraft (exhaust)
    _p.set(0, 0, -6).applyQuaternion(ac.quaternion).add(ac.position);
    v.panner.positionX.setTargetAtTime(_p.x, t, 0.015); v.panner.positionY.setTargetAtTime(_p.y, t, 0.015); v.panner.positionZ.setTargetAtTime(_p.z, t, 0.015);
    _f.set(0, 0, -1).applyQuaternion(ac.quaternion);
    v.panner.orientationX.value = _f.x; v.panner.orientationY.value = _f.y; v.panner.orientationZ.value = _f.z;
    // Doppler (WebAudio removed native doppler): pitch factor from radial velocity
    const dist = _p.distanceTo(lp);
    let dop = 1;
    if (v.prevDist !== null && dt > 0 && !(ac.isPlayer && camMode !== 'cinematic' && camMode !== 'orbit')) {
      const vr = (dist - v.prevDist) / dt; // + receding
      dop = clamp(343 / (343 + clamp(vr, -300, 600)), 0.45, 2.2);
    }
    v.prevDist = dist;
    v.dop = (v.dop || 1) + (dop - (v.dop || 1)) * Math.min(1, dt * 8);
    const D = v.dop;
    const thr = ac.fm.throttle, ab = ac.fm.ab;
    const level = alive ? 1 : 0;
    v.out.gain.setTargetAtTime(level * (ac.isPlayer ? 0.9 : 1.0), t, 0.08);
    v.rLP.frequency.setTargetAtTime((120 + thr * 380 + ab * 300) * D, t, 0.05);
    v.rG.gain.setTargetAtTime(0.5 + thr * 0.7 + ab * 0.4, t, 0.05);
    v.roBP.frequency.setTargetAtTime((700 + thr * 1500 + ab * 600) * D, t, 0.05);
    v.roG.gain.setTargetAtTime(0.12 + thr * 0.3 + ab * 0.25, t, 0.05);
    const whine = (1700 + thr * 2600) * D;
    v.w1.frequency.setTargetAtTime(whine, t, 0.08); v.w2.frequency.setTargetAtTime(whine * 1.497, t, 0.08);
    v.wG.gain.setTargetAtTime((0.01 + thr * 0.025) * (ac.isPlayer && camMode === 'cockpit' ? 0.5 : 1), t, 0.08);
    v.abG.gain.setTargetAtTime(ab * 0.55, t, 0.06);
    v.crkG.gain.setTargetAtTime(ab * 0.45, t, 0.06);
    v.abLP.frequency.setTargetAtTime((520 + ab * 380) * D, t, 0.05);
    v.muffle.frequency.setTargetAtTime(ac.isPlayer && camMode === 'cockpit' ? 1400 : 18000, t, 0.1);
  }

  // ---------------------------------------------------------------- one-shots
  _play(buf, pos, { gain = 1, rate = 1, ref = 60, delay = 0, lowpass = 0 } = {}) {
    if (!this.ready) return null;
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = gain;
    let node = s;
    if (lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lowpass; node.connect(f); node = f; }
    node.connect(g);
    if (pos) g.connect(this._panner(pos, ref)); else g.connect(this.out);
    s.start(ctx.currentTime + delay);
    return { s, g };
  }
  explosion(pos, size = 1) {
    if (!this.ready) return;
    const d = pos.distanceTo(this.listenerPos);
    const delay = Math.min(d / 343, 2.5); // speed of sound
    const lp = d > 3000 ? 600 : d > 1000 ? 1600 : 0; // air absorbs highs at range
    this._play(this.bExplosion, pos, { gain: 2.2 * size, rate: 0.9 + Math.random() * 0.2 - (size > 0.9 ? 0.1 : 0), ref: 160, delay, lowpass: lp });
  }
  missileLaunch(pos, isPlayer) {
    this._play(this.bLaunch, isPlayer ? null : pos, { gain: isPlayer ? 0.9 : 1.6, rate: 0.95 + Math.random() * 0.1, ref: 80 });
  }
  missileIgnite(m) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this.bRocket; s.loop = true;
    const g = ctx.createGain(); g.gain.value = 0.9;
    const p = this._panner(m.pos, 45);
    s.connect(g).connect(p); s.start();
    m.sound = { s, g, p };
  }
  updateMissileSound(m) {
    if (!m.sound) return;
    const t = this.ctx.currentTime;
    m.sound.p.positionX.setTargetAtTime(m.pos.x, t, 0.02); m.sound.p.positionY.setTargetAtTime(m.pos.y, t, 0.02); m.sound.p.positionZ.setTargetAtTime(m.pos.z, t, 0.02);
    if (m.life > m.motor) m.sound.g.gain.setTargetAtTime(0, t, 0.3);
  }
  stopMissileSound(m) { if (m.sound) { m.sound.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); const s = m.sound.s; setTimeout(() => { try { s.stop(); } catch { /* */ } }, 300); m.sound = null; } }
  hit(pos, onPlayer) {
    if (onPlayer) this._play(this.bThud, null, { gain: 0.9, rate: 0.9 + Math.random() * 0.3 });
    else this._play(this.bHit, pos, { gain: 1.3, rate: 0.85 + Math.random() * 0.3, ref: 120 });
  }
  flare(pos, isPlayer) { this._play(this.bFlare, isPlayer ? null : pos, { gain: 0.6, ref: 60 }); }
  enemyGun(pos) { this._play(this.bGun, pos, { gain: 1.2, ref: 90 }); }

  // ---------------------------------------------------------------- per-frame
  update(dt, { player, camMode, firing, lockState, missileWarning, cameraMoving }) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    this.camera.getWorldPosition(this.listenerPos);
    for (const v of this.voices) this._updateVoice(v, dt, camMode);
    const near = player && player.alive && (camMode === 'chase' || camMode === 'cockpit');
    const sp = player ? player.fm.speed : 0;
    // airflow
    const wk = near ? clamp(sp / 420, 0, 1.2) : 0;
    this.windGain.gain.setTargetAtTime(wk * wk * (camMode === 'cockpit' ? 0.55 : 0.4), t, 0.1);
    this.windFilter.frequency.setTargetAtTime(250 + sp * 4, t, 0.1);
    const buffet = near ? clamp((player.fm.gLoad - 5) / 4, 0, 1) + (sp < 100 ? 0.4 : 0) : 0;
    this.buffetGain.gain.setTargetAtTime(buffet * 0.9, t, 0.08);
    // gun
    this.gunGain.gain.setTargetAtTime(firing ? (camMode === 'cockpit' ? 1.1 : 0.85) : 0, t, firing ? 0.008 : 0.04);
    // seeker tones
    this.tones.seek.g.gain.setTargetAtTime(lockState === 1 ? 0.06 : 0, t, 0.03);
    this.tones.lock.g.gain.setTargetAtTime(lockState === 2 ? 0.07 : 0, t, 0.03);
    // missile warning: fast two-tone beeps
    if (missileWarning) {
      const ph = (t * 6) % 1;
      this.tones.warn.o.frequency.setValueAtTime(Math.floor(t * 3) % 2 ? 1400 : 1000, t);
      this.tones.warn.g.gain.setTargetAtTime(ph < 0.55 ? 0.08 : 0, t, 0.005);
    } else this.tones.warn.g.gain.setTargetAtTime(0, t, 0.01);
  }
}
