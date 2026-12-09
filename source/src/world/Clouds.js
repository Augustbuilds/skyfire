// Volumetric-looking cumulus clouds built from lit, depth-sorted, soft billboard puffs.
import * as THREE from 'three';
import { makePuffTexture } from '../utils/textures.js';
import { mulberry32 } from '../utils/noise.js';

export class Clouds {
  constructor(scene, atmosphere, settings, worldSize) {
    const rnd = mulberry32(42);
    const count = settings.q.clouds;
    const puffs = [];
    for (let c = 0; c < count; c++) {
      const cx = (rnd() - 0.5) * worldSize * 1.5, cz = (rnd() - 0.5) * worldSize * 1.5;
      const base = 1700 + rnd() * 1300;
      const big = 0.6 + rnd() * 1.1;
      const w = (900 + rnd() * 1600) * big, d = (700 + rnd() * 1300) * big, hgt = (500 + rnd() * 900) * big;
      const n = Math.floor(14 + rnd() * 22 * big);
      for (let i = 0; i < n; i++) {
        // flat base, rounded towering top
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
        const x = Math.cos(a) * r * w * 0.5, z = Math.sin(a) * r * d * 0.5;
        const top = (1 - r * r) * hgt;
        const y = rnd() * top * 0.9;
        const size = (380 + rnd() * 520) * (0.6 + 0.6 * (1 - r)) * big;
        puffs.push({ x: cx + x, y: base + y + size * 0.25, z: cz + z, size, shade: Math.min(1, y / (hgt * 0.75 + 1)), rot: rnd() * 6.28 });
      }
    }
    this.puffs = puffs;
    const N = puffs.length; this.N = N;
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); // size, shade, rot
    this.aPos.setUsage(THREE.DynamicDrawUsage); this.aData.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.aPos); geo.setAttribute('iData', this.aData);
    geo.instanceCount = N;
    this.order = new Uint32Array(N).map((_, i) => i);
    this.depth = new Float32Array(N);

    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      tPuff: { value: null }, uSunDir: { value: atmosphere.sunDir }, uSun: { value: atmosphere.sunColor.clone().multiplyScalar(1.9) },
      uAmb: { value: atmosphere.horizonColor.clone().multiplyScalar(1.15) },
    }]);
    uniforms.tPuff.value = makePuffTexture(256, 5);
    this.material = new THREE.ShaderMaterial({
      uniforms, fog: true, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        #include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        attribute vec3 iPos; attribute vec3 iData;
        varying vec2 vUv; varying float vShade; varying float vFade; varying vec3 vDir;
        void main(){
          vUv = uv; vShade = iData.y;
          vec4 mvPosition = viewMatrix * vec4(iPos, 1.0);
          float c = cos(iData.z), s = sin(iData.z);
          vec2 q = mat2(c, -s, s, c) * position.xy * iData.x;
          mvPosition.xy += q;
          float dist = -mvPosition.z;
          vFade = smoothstep(iData.x * 0.35, iData.x * 1.4, dist);  // fade when flying through
          vDir = normalize(iPos - cameraPosition);
          gl_Position = projectionMatrix * mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D tPuff; uniform vec3 uSunDir, uSun, uAmb;
        varying vec2 vUv; varying float vShade; varying float vFade; varying vec3 vDir;
        void main(){
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(tPuff, vUv);
          float a = t.a * vFade * 0.82;
          if (a < 0.01) discard;
          // light: bright sunlit tops, grey-blue bellies, forward-scatter silver lining
          float up = clamp(vShade * 0.8 + 0.15, 0.0, 1.0);
          float phase = pow(max(dot(vDir, uSunDir), 0.0), 6.0);
          vec3 col = mix(uAmb * vec3(0.62, 0.68, 0.78), uSun, up * 0.85) * t.rgb;
          col += uSun * phase * (1.0 - t.a) * 1.6;
          gl_FragColor = vec4(col, a);
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this._frame = 0;
    this.sort(new THREE.Vector3());
  }
  sort(camPos) {
    const P = this.puffs, D = this.depth;
    for (let i = 0; i < this.N; i++) { const p = P[i]; const dx = p.x - camPos.x, dy = p.y - camPos.y, dz = p.z - camPos.z; D[i] = dx * dx + dy * dy + dz * dz; }
    const order = Array.from(this.order).sort((a, b) => D[b] - D[a]);
    const ap = this.aPos.array, ad = this.aData.array;
    for (let k = 0; k < this.N; k++) { const p = P[order[k]]; ap[k * 3] = p.x; ap[k * 3 + 1] = p.y; ap[k * 3 + 2] = p.z; ad[k * 3] = p.size; ad[k * 3 + 1] = p.shade; ad[k * 3 + 2] = p.rot; }
    this.aPos.needsUpdate = true; this.aData.needsUpdate = true;
  }
  update(camera) {
    if ((this._frame++ & 3) === 0) this.sort(camera.position);
  }
}
