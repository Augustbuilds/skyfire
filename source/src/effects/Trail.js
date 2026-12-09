// Camera-facing ribbon trail (wingtip vortices, contrails). Points age out over `life` seconds.
import * as THREE from 'three';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export class Trail {
  constructor(scene, { maxPoints = 90, life = 1.6, width = 0.5, color = new THREE.Color(1, 1, 1), opacity = 0.5, additive = false } = {}) {
    this.max = maxPoints; this.life = life; this.width = width; this.opacity = opacity;
    this.pts = []; // {p:Vector3, t, k}
    const g = new THREE.BufferGeometry();
    this.posArr = new Float32Array(maxPoints * 2 * 3); this.alphaArr = new Float32Array(maxPoints * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alphaArr, 1).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < maxPoints - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: color } }]);
    this.mat = new THREE.ShaderMaterial({
      uniforms, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */`
        #include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        attribute float alpha; varying float vA;
        void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vA = alpha * smoothstep(6.0, 45.0, -mvPosition.z); // fade ribbons that sweep past the lens
          gl_Position = projectionMatrix * mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        uniform vec3 uColor; varying float vA;
        void main(){
          #include <logdepthbuf_fragment>
          gl_FragColor = vec4(uColor, vA);
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3;
    scene.add(this.mesh);
    this.time = 0;
  }
  // k = intensity 0..1 for this new point
  update(dt, p, k, camPos) {
    this.time += dt;
    const pts = this.pts;
    while (pts.length && this.time - pts[0].t > this.life) pts.shift();
    if (k > 0.01 || (pts.length && pts[pts.length - 1].k > 0.01)) {
      if (pts.length >= this.max) pts.shift();
      pts.push({ p: p.clone(), t: this.time, k });
    }
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const cur = pts[i].p;
      const prev = pts[Math.max(0, i - 1)].p, next = pts[Math.min(n - 1, i + 1)].p;
      _a.subVectors(next, prev); if (_a.lengthSq() < 1e-6) _a.set(0, 0, 1);
      _b.subVectors(camPos, cur);
      _c.crossVectors(_a, _b).normalize();
      const age = (this.time - pts[i].t) / this.life;
      const w = this.width * (1 + age * 2.5);
      this.posArr.set([cur.x + _c.x * w, cur.y + _c.y * w, cur.z + _c.z * w, cur.x - _c.x * w, cur.y - _c.y * w, cur.z - _c.z * w], i * 6);
      const a = pts[i].k * (1 - age) * (1 - age) * this.opacity * Math.min(1, i / 3);
      this.alphaArr[i * 2] = a; this.alphaArr[i * 2 + 1] = a;
    }
    this.mesh.geometry.setDrawRange(0, Math.max(0, (n - 1) * 6));
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.alpha.needsUpdate = true;
    this.mesh.visible = n > 1;
  }
  reset() { this.pts.length = 0; this.mesh.visible = false; }
  dispose() { this.mesh.parent?.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}
