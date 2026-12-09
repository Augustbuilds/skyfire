// Ocean: multi-octave scrolling normals, HDRI sky reflection with Fresnel, sun glitter,
// depth-aware shallow-water colour and animated shoreline surf. Cheap: no extra scene render.
import * as THREE from 'three';
import { WORLD_SIZE } from './Terrain.js';

export class Ocean {
  constructor(scene, atmosphere, terrain, normals, settings) {
    const geo = new THREE.PlaneGeometry(400000, 400000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
    normals.anisotropy = 8;
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 },
      tNormal: { value: null },
      tSky: { value: null },
      tHeight: { value: null },
      uSunDir: { value: atmosphere.sunDir.clone() },
      uSunColor: { value: atmosphere.sunColor.clone().multiplyScalar(3.4) },
      uHorizon: { value: atmosphere.horizonColor.clone() },
      uWorld: { value: WORLD_SIZE },
      uDetail: { value: settings.q.waterDetail },
    }]);
    this.uniforms.tNormal.value = normals;
    this.uniforms.tSky.value = atmosphere.hdr;
    this.uniforms.tHeight.value = terrain.heightTexture;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, fog: true,
      vertexShader: /* glsl */`
        #include <common>
        #include <fog_pars_vertex>
        #include <logdepthbuf_pars_vertex>
        varying vec3 vW;
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <logdepthbuf_vertex>
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        #include <logdepthbuf_pars_fragment>
        uniform float uTime, uWorld, uDetail;
        uniform sampler2D tNormal, tSky, tHeight;
        uniform vec3 uSunDir, uSunColor, uHorizon;
        varying vec3 vW;
        vec3 nmap(vec2 uv){ return texture2D(tNormal, uv).rgb * 2.0 - 1.0; }
        vec3 sky(vec3 d){
          d.y = max(d.y, 0.02);
          vec2 uv = vec2(atan(d.z, d.x) * RECIPROCAL_PI2 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * RECIPROCAL_PI + 0.5);
          return texture2D(tSky, uv).rgb;
        }
        void main(){
          #include <logdepthbuf_fragment>
          vec2 p = vW.xz;
          float t = uTime;
          vec3 V = normalize(cameraPosition - vW);
          float dist = length(cameraPosition - vW);
          // layered wave normals
          vec3 n = nmap(p / 61.0 + vec2(t * 0.011, t * 0.007));
          n += nmap(p / 23.0 + vec2(-t * 0.017, t * 0.013)) * 0.8;
          n += nmap(p / 233.0 + vec2(t * 0.004, -t * 0.006)) * 1.2;
          if (uDetail > 0.5) n += nmap(p / 7.3 + vec2(t * 0.03, -t * 0.021)) * 0.5;
          n = normalize(vec3(n.x, n.z * 2.2, n.y));
          // flatten with distance (fights aliasing, gives glassy horizon)
          float far = smoothstep(2000.0, 40000.0, dist);
          n = normalize(mix(n, vec3(0.0, 1.0, 0.0), far * 0.75));
          // water depth from terrain heightfield
          vec2 huv = (p + uWorld * 0.5) / uWorld;
          float ground = -800.0;
          if (huv.x > 0.0 && huv.x < 1.0 && huv.y > 0.0 && huv.y < 1.0) ground = texture2D(tHeight, huv).r;
          float depth = max(-ground, 0.0);
          float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
          vec3 R = reflect(-V, n);
          vec3 refl = sky(R);
          float sunDot = max(dot(R, uSunDir), 0.0);
          vec3 spec = uSunColor * (pow(sunDot, 900.0) * 9.0 + pow(sunDot, 90.0) * 0.25);
          // body colour: deep blue -> turquoise shallows, lit by sky
          vec3 deep = vec3(0.004, 0.024, 0.042);
          vec3 shallow = vec3(0.03, 0.20, 0.20);
          vec3 body = mix(shallow, deep, smoothstep(1.0, 38.0, depth));
          float lit = 0.35 + 0.65 * max(uSunDir.y, 0.0);
          body *= uHorizon * 1.6 * lit + 0.25;
          // subsurface glow on wave flanks facing the sun
          body += vec3(0.0, 0.05, 0.05) * pow(max(dot(V, -uSunDir) * 0.5 + 0.5, 0.0), 3.0) * (n.y - 0.6);
          vec3 col = mix(body, refl, fres) + spec;
          // shoreline surf
          float shore = 1.0 - smoothstep(0.0, 6.0, depth);
          float wave = sin(depth * 1.6 - t * 1.4 + n.x * 3.0) * 0.5 + 0.5;
          float foam = shore * smoothstep(0.55, 0.95, wave + n.z * 0.5) + (1.0 - smoothstep(0.0, 1.2, depth)) * 0.6;
          col = mix(col, vec3(0.9, 0.93, 0.95) * (uHorizon * 1.4 + 0.4), clamp(foam, 0.0, 1.0) * 0.7);
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'ocean';
    this.mesh.renderOrder = -1;
    scene.add(this.mesh);
  }
  update(dt, camera) {
    this.uniforms.uTime.value += dt;
    // keep the (finite) ocean centred under the camera
    this.mesh.position.x = Math.round(camera.position.x / 1000) * 1000;
    this.mesh.position.z = Math.round(camera.position.z / 1000) * 1000;
  }
}
