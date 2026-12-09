// High-throughput CPU particle system rendered as one instanced draw call per blend mode.
import * as THREE from 'three';

export class ParticleSystem {
  /**
   * @param {'alpha'|'additive'} mode
   */
  constructor(scene, { max = 6000, texture, mode = 'alpha', lit = true, sunDir, sunColor, ambient }) {
    this.max = max; this.count = 0;
    // SoA storage
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.size0 = new Float32Array(max); this.size1 = new Float32Array(max);
    this.rot = new Float32Array(max); this.rotV = new Float32Array(max);
    this.col0 = new Float32Array(max * 4); this.col1 = new Float32Array(max * 4);
    this.drag = new Float32Array(max); this.buoy = new Float32Array(max);

    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index; geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); // xyz + size
    this.iCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iRot = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.iPos); geo.setAttribute('iCol', this.iCol); geo.setAttribute('iRot', this.iRot);
    geo.instanceCount = 0;
    const additive = mode === 'additive';
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      tMap: { value: null }, uSunDir: { value: sunDir || new THREE.Vector3(0, 1, 0) },
      uSun: { value: (sunColor || new THREE.Color(1, 1, 1)).clone() }, uAmb: { value: (ambient || new THREE.Color(0.5, 0.6, 0.7)).clone() },
    }]);
    uniforms.tMap.value = texture;
    this.material = new THREE.ShaderMaterial({
      uniforms, fog: true, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      defines: { LIT: lit && !additive ? 1 : 0, ADDITIVE: additive ? 1 : 0 },
      vertexShader: /* glsl */`
        #include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 iPos; attribute vec4 iCol; attribute float iRot;
        varying vec2 vUv; varying vec4 vCol; varying vec2 vQ;
        void main(){
          vUv = uv; vCol = iCol;
          vec4 mvPosition = viewMatrix * vec4(iPos.xyz, 1.0);
          float c = cos(iRot), s = sin(iRot);
          vQ = position.xy;
          mvPosition.xy += mat2(c, -s, s, c) * position.xy * iPos.w;
          gl_Position = projectionMatrix * mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        uniform sampler2D tMap; uniform vec3 uSunDir, uSun, uAmb;
        varying vec2 vUv; varying vec4 vCol; varying vec2 vQ;
        void main(){
          #include <logdepthbuf_fragment>
          vec4 t = texture2D(tMap, vUv);
          float a = t.a * vCol.a;
          if (a < 0.004) discard;
          vec3 col = vCol.rgb * t.rgb;
          #if LIT
            // fake sphere normal from quad coords -> soft directional lighting of smoke
            vec3 vn = normalize(vec3(vQ * 1.6, 0.6));
            vec3 ldir = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
            float d = clamp(dot(vn, ldir) * 0.5 + 0.5, 0.0, 1.0);
            col *= uAmb * 0.9 + uSun * d * 1.1;
          #endif
          #if ADDITIVE
            float fogK = 1.0;
            #ifdef USE_FOG
              fogK = applyAtmosphere(vec3(1.0), vFogWorldPos).r - applyAtmosphere(vec3(0.0), vFogWorldPos).r;
            #endif
            gl_FragColor = vec4(col * a * fogK, a);
          #else
            gl_FragColor = vec4(col, a);
            #include <fog_fragment>
          #endif
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 4 : 3;
    scene.add(this.mesh);
  }

  emit(p, v, { life = 2, size0 = 1, size1 = 4, color0 = [1, 1, 1, 1], color1 = [1, 1, 1, 0], drag = 0.5, buoy = 0, rot = Math.random() * 6.28, rotV = (Math.random() - 0.5) } = {}) {
    if (this.count >= this.max) return;
    const i = this.count++;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    this.life[i] = 0; this.maxLife[i] = life; this.size0[i] = size0; this.size1[i] = size1;
    this.rot[i] = rot; this.rotV[i] = rotV; this.drag[i] = drag; this.buoy[i] = buoy;
    this.col0.set(color0, i * 4); this.col1.set(color1, i * 4);
  }

  _kill(i) {
    const j = --this.count; if (i === j) return;
    this.pos.copyWithin(i * 3, j * 3, j * 3 + 3); this.vel.copyWithin(i * 3, j * 3, j * 3 + 3);
    this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j]; this.size0[i] = this.size0[j]; this.size1[i] = this.size1[j];
    this.rot[i] = this.rot[j]; this.rotV[i] = this.rotV[j]; this.drag[i] = this.drag[j]; this.buoy[i] = this.buoy[j];
    this.col0.copyWithin(i * 4, j * 4, j * 4 + 4); this.col1.copyWithin(i * 4, j * 4, j * 4 + 4);
  }

  update(dt, camPos) {
    const P = this.pos, V = this.vel;
    for (let i = 0; i < this.count; i++) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) { this._kill(i); i--; continue; }
      const k = Math.exp(-this.drag[i] * dt);
      V[i * 3] *= k; V[i * 3 + 1] = V[i * 3 + 1] * k + this.buoy[i] * dt; V[i * 3 + 2] *= k;
      P[i * 3] += V[i * 3] * dt; P[i * 3 + 1] += V[i * 3 + 1] * dt; P[i * 3 + 2] += V[i * 3 + 2] * dt;
      this.rot[i] += this.rotV[i] * dt;
    }
    // write GPU buffers (back-to-front sorting is skipped: soft smoke reads fine unsorted)
    const ip = this.iPos.array, ic = this.iCol.array, ir = this.iRot.array;
    for (let i = 0; i < this.count; i++) {
      const t = this.life[i] / this.maxLife[i];
      const e = 1 - (1 - t) * (1 - t); // ease-out growth
      ip[i * 4] = P[i * 3]; ip[i * 4 + 1] = P[i * 3 + 1]; ip[i * 4 + 2] = P[i * 3 + 2];
      ip[i * 4 + 3] = this.size0[i] + (this.size1[i] - this.size0[i]) * e;
      for (let c = 0; c < 4; c++) ic[i * 4 + c] = this.col0[i * 4 + c] + (this.col1[i * 4 + c] - this.col0[i * 4 + c]) * t;
      // fade-in for the first 8% to avoid popping
      ic[i * 4 + 3] *= Math.min(1, t * 12.5);
      ir[i] = this.rot[i];
    }
    this.mesh.geometry.instanceCount = this.count;
    this.iPos.addUpdateRange(0, this.count * 4); this.iCol.addUpdateRange(0, this.count * 4); this.iRot.addUpdateRange(0, this.count);
    this.iPos.needsUpdate = this.iCol.needsUpdate = this.iRot.needsUpdate = true;
  }
}
