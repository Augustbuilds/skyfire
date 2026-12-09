// Engine exhaust: layered additive plume with shock diamonds, nozzle glow and heat light.
import * as THREE from 'three';
import { makeGlowTexture } from '../utils/textures.js';

let glowTex = null;
const plumeVS = /* glsl */`
  varying float vT; varying float vRim;
  void main(){
    vT = uv.y; // 0 at nozzle, 1 at tip
    vec3 n = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vRim = abs(dot(n, normalize(-mv.xyz)));
    gl_Position = projectionMatrix * mv;
  }`;
const plumeFS = /* glsl */`
  uniform float uPower, uAB, uTime, uSeed;
  varying float vT; varying float vRim;
  void main(){
    float t = vT;
    float core = pow(vRim, 2.2) * 0.8;
    // shock diamonds (mach disks) along the plume
    float diamonds = pow(0.5 + 0.5 * cos(t * 6.2831 * 4.5 - 0.6), 6.0) * uAB * (1.0 - t);
    float flick = 0.88 + 0.12 * sin(uTime * 60.0 + uSeed * 7.0 + t * 20.0);
    float fade = pow(1.0 - t, 2.2) * (0.75 + 0.25 * sin(t * 23.0 - uTime * 40.0 + uSeed * 9.0));
    vec3 hot = mix(vec3(1.0, 0.5, 0.16), vec3(1.0, 0.62, 0.32), uAB);
    vec3 blue = vec3(0.35, 0.55, 1.0);
    vec3 col = mix(hot, blue, smoothstep(0.15, 0.8, t) * 0.55 * uAB);
    col += vec3(1.0, 0.92, 0.75) * diamonds * 2.4;
    float a = core * fade * flick * uPower;
    gl_FragColor = vec4(col * a * (0.75 + 0.85 * uAB), a);
  }`;

export class Afterburner {
  constructor(parent, cfg, { light = false } = {}) {
    if (!glowTex) glowTex = makeGlowTexture(128, [[0, 'rgba(255,240,220,1)'], [0.2, 'rgba(255,170,80,0.7)'], [0.5, 'rgba(255,90,30,0.15)'], [1, 'rgba(0,0,0,0)']]);
    this.group = new THREE.Group();
    this.uniforms = { uPower: { value: 0 }, uAB: { value: 0 }, uTime: { value: 0 }, uSeed: { value: Math.random() } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: plumeVS, fragmentShader: plumeFS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.plumes = []; this.glows = [];
    const r = cfg.nozzleRadius;
    for (const n of cfg.nozzles) {
      // cone: radius r at the nozzle tapering to 0.25r at the tip, length 1 (scaled at runtime)
      const g = new THREE.CylinderGeometry(r * 0.92, r * 0.3, 1, 24, 8, true);
      g.translate(0, -0.5, 0); g.rotateX(Math.PI / 2); // now spans z in [-1, 0]
      // remap uv.y so 0 = nozzle
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      const inner = new THREE.Mesh(g, mat);
      inner.position.set(n[0], n[1], n[2]);
      inner.renderOrder = 5; inner.frustumCulled = false;
      this.group.add(inner); this.plumes.push(inner);
      const sm = new THREE.SpriteMaterial({ map: glowTex, color: 0xffa060, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
      const s = new THREE.Sprite(sm); s.position.set(n[0], n[1], n[2] - 0.15); s.scale.setScalar(r * 4); s.renderOrder = 6;
      this.group.add(s); this.glows.push(s);
    }
    if (light) {
      this.light = new THREE.PointLight(0xff9040, 0, 40, 2);
      const c = cfg.nozzles.reduce((a, n) => a.add(new THREE.Vector3(...n)), new THREE.Vector3()).multiplyScalar(1 / cfg.nozzles.length);
      this.light.position.copy(c).add(new THREE.Vector3(0, 0, -2.5));
      this.group.add(this.light);
    }
    parent.add(this.group);
  }
  update(dt, throttle, ab) {
    this.uniforms.uTime.value += dt;
    const power = 0.12 + throttle * 0.35 + ab * 0.5;
    this.uniforms.uPower.value = power;
    this.uniforms.uAB.value = ab;
    const len = 1.0 + throttle * 1.6 + ab * 3.8 + Math.random() * ab * 0.4;
    for (const p of this.plumes) { p.scale.set(1 + ab * 0.12, 1 + ab * 0.12, len); }
    for (const s of this.glows) { s.material.opacity = 0.25 + throttle * 0.35 + ab * 0.9; s.scale.setScalar((0.9 + ab * 1.2) * 2.4 * (this.plumes[0].geometry.parameters.radiusTop)); }
    if (this.light) this.light.intensity = ab * 900 + throttle * 60;
  }
}
