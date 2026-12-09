// Large island terrain: worker-generated heightfield, baked lighting, PBR splat-mapped shader.
import * as THREE from 'three';

export const WORLD_SIZE = 44000;     // metres across the heightfield
const GEN_RES = 1024;                // heightfield resolution used for collision + bake

export class Terrain {
  constructor(scene, settings) { this.scene = scene; this.settings = settings; }

  async generate(sunDir, seed = 7) {
    const params = { size: WORLD_SIZE, res: GEN_RES, seed, sunDir: { x: sunDir.x, y: sunDir.y, z: sunDir.z } };
    let data;
    try {
      data = await new Promise((resolve, reject) => {
        const w = new Worker(new URL('./terrain.worker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => { resolve(e.data); w.terminate(); };
        w.onerror = (e) => { reject(e); w.terminate(); };
        w.postMessage(params);
      });
    } catch (e) {
      console.warn('Terrain worker failed, generating on main thread', e);
      const { generateTerrain } = await import('./terrainGen.js');
      data = generateTerrain(params);
    }
    Object.assign(this, data);
    return this;
  }

  heightAt(x, z) {
    const { N, step, half, H } = this;
    const fx = (x + half) / step, fz = (z + half) / step;
    if (fx < 0 || fz < 0 || fx >= N - 1 || fz >= N - 1) return -700;
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  // ground or sea surface
  surfaceAt(x, z) { return Math.max(0, this.heightAt(x, z)); }

  _bilinear(arr, comps, c, fx, fz) {
    const N = this.N; const i = Math.min(N - 2, Math.floor(fx)), j = Math.min(N - 2, Math.floor(fz)); const tx = fx - i, tz = fz - j;
    const g = (ii, jj) => arr[(jj * N + ii) * comps + c];
    return (g(i, j) * (1 - tx) + g(i + 1, j) * tx) * (1 - tz) + (g(i, j + 1) * (1 - tx) + g(i + 1, j + 1) * tx) * tz;
  }

  buildMesh(textures, maxAniso) {
    const res = this.settings.q.terrainRes;
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, res, res);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position; const cnt = pos.count;
    const nrm = geo.attributes.normal; const bake = new Float32Array(cnt * 2);
    const sc = (this.N - 1) / res;
    for (let v = 0; v < cnt; v++) {
      const ix = v % (res + 1), iz = Math.floor(v / (res + 1));
      const fx = ix * sc, fz = iz * sc;
      pos.setY(v, this._bilinear(this.H, 1, 0, fx, fz));
      const nx = this._bilinear(this.NRM, 3, 0, fx, fz), ny = this._bilinear(this.NRM, 3, 1, fx, fz), nz = this._bilinear(this.NRM, 3, 2, fx, fz);
      const l = Math.hypot(nx, ny, nz); nrm.setXYZ(v, nx / l, ny / l, nz / l);
      bake[v * 2] = this._bilinear(this.BAKE, 2, 0, fx, fz); bake[v * 2 + 1] = this._bilinear(this.BAKE, 2, 1, fx, fz);
    }
    geo.setAttribute('aBake', new THREE.BufferAttribute(bake, 2));
    geo.computeBoundingSphere(); geo.computeBoundingBox();

    for (const t of Object.values(textures)) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; }
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.0 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, {
        tGrass: { value: textures.grass }, tGrassN: { value: textures.grassN },
        tRock: { value: textures.rock }, tRockN: { value: textures.rockN },
        tSnow: { value: textures.snow }, tSnowN: { value: textures.snowN },
        tSand: { value: textures.sand }, tSandN: { value: textures.sandN },
        tDirt: { value: textures.dirt }, tDirtN: { value: textures.dirtN },
      });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aBake;\nvarying vec2 vBake;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBake = aBake;\nvWPos = (modelMatrix * vec4(position,1.0)).xyz;\nvWNrm = normal;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D tGrass, tGrassN, tRock, tRockN, tSnow, tSnowN, tSand, tSandN, tDirt, tDirtN;
varying vec2 vBake; varying vec3 vWPos; varying vec3 vWNrm;
vec3 gTerrainN; float gRough;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x), mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x), f.y); }
float fbm2(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=0.5;} return s; }
// two-scale sampling hides tiling repetition
vec3 tex2s(sampler2D t, vec2 p){ return mix(texture2D(t, p / 38.0).rgb, texture2D(t, p / 211.0).rgb, 0.45); }
vec3 nrm2s(sampler2D t, vec2 p){ return normalize(texture2D(t, p / 38.0).rgb * 2.0 - 1.0 + (texture2D(t, p / 211.0).rgb * 2.0 - 1.0) * 0.6); }
`)
        .replace('#include <map_fragment>', `
{
  vec3 N = normalize(vWNrm);
  float slope = 1.0 - N.y;
  float h = vWPos.y;
  vec2 p = vWPos.xz;
  float macro = fbm2(p / 1400.0);
  float micro = fbm2(p / 90.0);
  float wSand = 1.0 - smoothstep(14.0, 34.0, h + (macro - 0.5) * 30.0);
  float wRock = smoothstep(0.26, 0.42, slope + (micro - 0.5) * 0.12);
  wRock = max(wRock, smoothstep(2300.0, 2900.0, h + macro * 400.0) * 0.85);
  float wSnow = smoothstep(1950.0, 2250.0, h + (macro - 0.5) * 700.0 + (1.0 - slope) * 160.0) * (1.0 - smoothstep(0.5, 0.75, slope));
  float wDirt = smoothstep(0.5, 0.8, macro + (micro - 0.5) * 0.35) * 0.55 + smoothstep(1100.0, 1800.0, h) * 0.45;
  wDirt = clamp(wDirt, 0.0, 1.0);
  // forests: patchy, on gentle-to-moderate slopes, below the tree line
  float forestN = fbm2(p / 650.0 + 17.0) * 0.7 + fbm2(p / 160.0) * 0.3;
  float wForest = smoothstep(0.48, 0.58, forestN) * (1.0 - smoothstep(0.28, 0.45, slope)) * (1.0 - smoothstep(1300.0, 1700.0, h + macro * 300.0)) * smoothstep(30.0, 70.0, h);
  // layer colours
  vec3 cGrass = tex2s(tGrass, p) * mix(vec3(0.50, 0.60, 0.36), vec3(0.66, 0.66, 0.44), macro);
  vec3 cForest = (texture2D(tGrass, p / 9.0).rgb * 0.5 + 0.5) * vec3(0.085, 0.125, 0.06) * (0.75 + micro * 0.5);
  vec3 cDirt = tex2s(tDirt, p) * vec3(0.72, 0.68, 0.56);
  // triplanar rock for cliffs
  vec3 an = abs(N); an = an / (an.x + an.y + an.z);
  vec3 cRock = (texture2D(tRock, vWPos.zy / 90.0).rgb * an.x + texture2D(tRock, p / 90.0).rgb * an.y + texture2D(tRock, vWPos.xy / 90.0).rgb * an.z);
  cRock = mix(cRock, texture2D(tRock, p / 520.0).rgb, 0.35) * vec3(0.55, 0.52, 0.48) * (0.8 + macro * 0.4);
  vec3 cSnow = tex2s(tSnow, p) * 1.0;
  vec3 cSand = tex2s(tSand, p) * vec3(0.92, 0.86, 0.74);
  vec3 col = mix(cGrass, cDirt, wDirt);
  col = mix(col, cForest, wForest);
  col = mix(col, cSand, wSand);
  col = mix(col, cRock, wRock);
  col = mix(col, cSnow, wSnow);
  // wet sand darkening near the waterline
  col *= mix(1.0, 0.62, 1.0 - smoothstep(1.0, 8.0, h));
  diffuseColor.rgb = col;
  gRough = mix(mix(mix(mix(0.95, 0.9, wDirt), 1.0, wForest), 0.88, wSand), 0.8, wRock);
  gRough = mix(gRough, 0.55, wSnow);
  // detail normals (world space, UDN blend), faded with distance to avoid shimmer
  float dfade = 1.0 - smoothstep(1500.0, 5000.0, length(vWPos - cameraPosition));
  vec3 dn = nrm2s(tGrassN, p);
  dn = mix(dn, nrm2s(tDirtN, p), wDirt);
  dn = mix(dn, nrm2s(tSandN, p), wSand);
  dn = mix(dn, texture2D(tRockN, p / 70.0).rgb * 2.0 - 1.0, wRock);
  dn = mix(dn, nrm2s(tSnowN, p), wSnow);
  // procedural mid-scale relief (gullies, ridges) from noise gradients; visible from altitude
  float e = 6.0;
  vec2 q = p / 420.0;
  float r0 = fbm2(q), rx = fbm2(q + vec2(e / 420.0, 0.0)), rz = fbm2(q + vec2(0.0, e / 420.0));
  vec2 q2 = p / 95.0;
  float s0 = fbm2(q2), sx = fbm2(q2 + vec2(e / 95.0, 0.0)), sz = fbm2(q2 + vec2(0.0, e / 95.0));
  float reliefK = 0.35 + wRock * 0.9;
  vec2 grad = vec2(rx - r0, rz - r0) * 140.0 * reliefK + vec2(sx - s0, sz - s0) * 45.0 * reliefK * (1.0 - smoothstep(4000.0, 9000.0, length(vWPos - cameraPosition)));
  vec3 wn = normalize(vec3(N.x + dn.x * 0.9 * dfade - grad.x * 0.5, N.y, N.z + dn.y * 0.9 * dfade - grad.y * 0.5));
  gTerrainN = wn;
}
`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gTerrainN, 0.0)).xyz);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.directDiffuse *= vBake.x;
  reflectedLight.directSpecular *= vBake.x;
  reflectedLight.indirectDiffuse *= mix(0.45, 1.0, vBake.y);
  reflectedLight.indirectSpecular *= mix(0.3, 1.0, vBake.y);`);
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    this.scene.add(mesh);
    this.mesh = mesh;

    // Height texture for the ocean shader (shallow-water colour, surf).
    const hres = 512; const hd = new Uint16Array(hres * hres);
    const k = (this.N - 1) / (hres - 1);
    for (let j = 0; j < hres; j++) for (let i = 0; i < hres; i++) hd[j * hres + i] = THREE.DataUtils.toHalfFloat(this._bilinear(this.H, 1, 0, i * k, j * k));
    const ht = new THREE.DataTexture(hd, hres, hres, THREE.RedFormat, THREE.HalfFloatType);
    ht.minFilter = ht.magFilter = THREE.LinearFilter; ht.needsUpdate = true;
    this.heightTexture = ht;
    return mesh;
  }
}
