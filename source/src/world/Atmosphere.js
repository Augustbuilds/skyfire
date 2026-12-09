// HDRI sky + image-based lighting + sun extraction + physically-motivated height fog.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { Lensflare, LensflareElement } from 'three/addons/objects/Lensflare.js';

export const FOG_HEIGHT_FALLOFF = 1 / 2400; // fog thins out with altitude (1/m)

// Replace three's fog with height-based exponential fog + sun in-scattering (aerial perspective).
function installFogChunks(sunDir, sunTint) {
  const v = (x) => x.toFixed(5);
  THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying vec3 vFogWorldPos;
#endif`;
  THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogWorldPos = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);
#endif`;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying vec3 vFogWorldPos;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
  vec3 applyAtmosphere(vec3 col, vec3 worldPos) {
    vec3 ray = worldPos - cameraPosition;
    float dist = length(ray);
    vec3 dir = ray / max(dist, 1e-3);
    const float k = ${v(FOG_HEIGHT_FALLOFF)};
    float h0 = max(cameraPosition.y, -50.0);
    float dy = ray.y;
    float integ = abs(dy) > 0.5 ? (1.0 - exp(-k * dy)) / (k * dy) : 1.0;
    #ifdef FOG_EXP2
      float dens = fogDensity;
    #else
      float dens = 1.0 / max(fogFar, 1.0);
    #endif
    float amt = dens * exp(-k * h0) * dist * integ;
    float f = 1.0 - exp(-amt);
    float sunAmt = pow(max(dot(dir, vec3(${v(sunDir.x)}, ${v(sunDir.y)}, ${v(sunDir.z)})), 0.0), 6.0);
    vec3 fc = fogColor + vec3(${v(sunTint.r)}, ${v(sunTint.g)}, ${v(sunTint.b)}) * sunAmt;
    return mix(col, fc, f);
  }
#endif`;
  THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
  gl_FragColor.rgb = applyAtmosphere(gl_FragColor.rgb, vFogWorldPos);
#endif`;
}

function makeFlareTexture(size, fn) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); fn(g, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Atmosphere {
  constructor(renderer, scene) { this.renderer = renderer; this.scene = scene; }

  async load(url, onProgress) {
    const tex = await new HDRLoader().loadAsync(url, (e) => onProgress && e.total && onProgress(e.loaded / e.total));
    tex.mapping = THREE.EquirectangularReflectionMapping;
    this.hdr = tex;
    this._analyse(tex);
    installFogChunks(this.sunDir, this.sunScatter);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromEquirectangular(tex).texture;
    pmrem.dispose();
    const scene = this.scene;
    scene.background = null;
    this._buildSkyDome(tex);
    scene.environment = this.envMap;
    scene.environmentIntensity = 0.85;
    scene.fog = new THREE.FogExp2(this.horizonColor.clone(), 1 / 34000);

    // Sun: directional light aligned with the HDRI sun.
    const sun = new THREE.DirectionalLight(this.sunColor, 3.4);
    sun.position.copy(this.sunDir).multiplyScalar(3000);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.05;
    const sc = sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 6000;
    scene.add(sun); scene.add(sun.target);
    this.sun = sun;

    // Subtle cinematic lens flare at the sun position.
    const glow = makeFlareTexture(256, (g, s) => {
      const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      r.addColorStop(0, 'rgba(255,250,235,1)'); r.addColorStop(0.15, 'rgba(255,230,190,0.55)'); r.addColorStop(0.45, 'rgba(255,190,120,0.08)'); r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r; g.fillRect(0, 0, s, s);
    });
    const ring = makeFlareTexture(128, (g, s) => {
      const r = g.createRadialGradient(s / 2, s / 2, s * 0.32, s / 2, s / 2, s / 2);
      r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(0.6, 'rgba(160,200,255,0.25)'); r.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = r; g.fillRect(0, 0, s, s);
    });
    const disc = makeFlareTexture(64, (g, s) => {
      const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      r.addColorStop(0, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, s, s);
    });
    const flare = new Lensflare();
    flare.addElement(new LensflareElement(glow, 700, 0, new THREE.Color(1, 0.95, 0.85)));
    flare.addElement(new LensflareElement(disc, 60, 0.6, new THREE.Color(0.6, 0.8, 1)));
    flare.addElement(new LensflareElement(ring, 120, 0.7, new THREE.Color(1, 1, 1)));
    flare.addElement(new LensflareElement(disc, 90, 0.9, new THREE.Color(1, 0.8, 0.6)));
    flare.addElement(new LensflareElement(ring, 200, 1.0, new THREE.Color(0.7, 1, 0.8)));
    const flareLight = new THREE.Object3D();
    flareLight.add(flare);
    scene.add(flareLight);
    this.flare = flareLight;
  }

  // Sky dome sampling the HDRI directly (depth-independent, works with reversed-Z and log depth),
  // with horizon haze matched to the fog so terrain and sky blend seamlessly.
  _buildSkyDome(tex) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { tSky: { value: tex }, uHaze: { value: this.horizonColor }, uIntensity: { value: 1.0 } },
      depthWrite: false, depthTest: false, side: THREE.BackSide,
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        #include <common>
        uniform sampler2D tSky; uniform vec3 uHaze; uniform float uIntensity; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          vec3 s = d; s.y = max(s.y, 0.004); s = normalize(s);
          vec2 uv = vec2(atan(s.z, s.x) * RECIPROCAL_PI2 + 0.5, asin(clamp(s.y, -1.0, 1.0)) * RECIPROCAL_PI + 0.5);
          vec3 col = texture2D(tSky, uv).rgb * uIntensity;
          float haze = 1.0 - smoothstep(-0.02, 0.10, d.y);
          col = mix(col, uHaze, haze * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(120000, 64, 32), mat);
    dome.frustumCulled = false; dome.renderOrder = -1000; dome.name = 'sky';
    this.scene.add(dome);
    this.dome = dome;
  }

  // Locate the sun (brightest region) and average horizon colour in the HDRI.
  _analyse(tex) {
    const { width: w, height: h, data } = tex.image;
    const half = data instanceof Uint16Array;
    const rd = (i) => (half ? THREE.DataUtils.fromHalfFloat(data[i]) : data[i]);
    let best = -1, bi = 0, bj = 0;
    for (let j = 0; j < h; j += 2) for (let i = 0; i < w; i += 2) {
      const k = (j * w + i) * 4; const L = rd(k) * 0.2126 + rd(k + 1) * 0.7152 + rd(k + 2) * 0.0722;
      if (L > best) { best = L; bi = i; bj = j; }
    }
    // three.js equirect: u = atan(z,x)/(2PI)+0.5, v = asin(y)/PI+0.5 ; with flipY row 0 is the top
    const u = (bi + 0.5) / w; let vv = (bj + 0.5) / h;
    if (tex.flipY) vv = 1 - vv;
    const phi = (u - 0.5) * 2 * Math.PI; const lat = (vv - 0.5) * Math.PI;
    let dir = new THREE.Vector3(Math.cos(lat) * Math.cos(phi), Math.sin(lat), Math.cos(lat) * Math.sin(phi));
    if (dir.y < 0.05) dir.y = Math.abs(dir.y) + 0.25; // safety: keep the sun above the horizon
    this.sunDir = dir.normalize();
    // sun colour: average of the core pixels, normalised
    const k = (bj * w + bi) * 4; const sc = new THREE.Color(rd(k), rd(k + 1), rd(k + 2));
    const m = Math.max(sc.r, sc.g, sc.b); sc.multiplyScalar(1 / m);
    this.sunColor = new THREE.Color(1, 0.97, 0.9).lerp(sc, 0.5);
    // horizon colour (2-4 degrees above horizon), averaged around the full circle
    const hc = new THREE.Color(0, 0, 0); let n = 0;
    for (const deg of [2, 3, 4]) {
      let v2 = 0.5 + (deg * Math.PI / 180) / Math.PI; if (tex.flipY) v2 = 1 - v2;
      const j = Math.floor(v2 * h);
      for (let i = 0; i < w; i += 4) { const q = (j * w + i) * 4; hc.r += rd(q); hc.g += rd(q + 1); hc.b += rd(q + 2); n++; }
    }
    hc.multiplyScalar(1 / n);
    this.horizonColor = hc;
    this.sunScatter = new THREE.Color(0.55, 0.42, 0.25).multiplyScalar(Math.max(hc.r, hc.g, hc.b));
    this.zenithInfo = { sunElevationDeg: Math.asin(this.sunDir.y) * 180 / Math.PI };
  }

  update(camera, focus) {
    // keep the shadow frustum centred on the focus aircraft
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 3000);
    this.flare.position.copy(camera.position).addScaledVector(this.sunDir, 50000);
    this.dome.position.copy(camera.position);
  }
}
