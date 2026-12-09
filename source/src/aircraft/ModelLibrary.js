// Loads airframe GLBs once, upgrades their materials for PBR realism and hands out clones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { AIRCRAFT } from './AircraftTypes.js';

export class ModelLibrary {
  constructor(renderer) {
    this.loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    this.maxAniso = renderer.capabilities.getMaxAnisotropy();
    this.cache = new Map();
  }
  async load(keys, onProgress) {
    let done = 0;
    await Promise.all(keys.map(async (k) => {
      const gltf = await this.loader.loadAsync(AIRCRAFT[k].file);
      this._prepare(gltf.scene, k);
      this.cache.set(k, gltf.scene);
      onProgress && onProgress(++done / keys.length);
    }));
  }
  _prepare(root, key) {
    const wing = { left: new THREE.Vector3(), right: new THREE.Vector3() };
    let maxX = -1e9, minX = 1e9;
    const v = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const out = mats.map((m) => this._upgrade(m));
      o.material = Array.isArray(o.material) ? out : out[0];
      // find wingtips (extreme lateral vertices) for vortex trails
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i += 1) {
        v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
        if (v.x > maxX) { maxX = v.x; wing.left.copy(v); }
        if (v.x < minX) { minX = v.x; wing.right.copy(v); }
      }
    });
    root.userData.wingtips = wing;
    root.userData.key = key;
  }
  _upgrade(m) {
    if (m.userData.upgraded) return m;
    const name = (m.name || '').toLowerCase();
    const glass = m.transparent || m.opacity < 0.99 || /glas|canopy|cabin|kabin|fonar|steklo|translucent/.test(name);
    let nm;
    if (glass) {
      nm = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0.08, 0.1, 0.12), metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.55,
        envMapIntensity: 1.6, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false,
      });
      if (m.map) { nm.map = m.map; nm.color.set(0.5, 0.55, 0.6); }
    } else {
      nm = new THREE.MeshPhysicalMaterial({
        color: m.color ? m.color.clone() : new THREE.Color(1, 1, 1), map: m.map || null, normalMap: m.normalMap || null,
        roughness: 0.48, metalness: 0.32, envMapIntensity: 1.0, clearcoat: 0.25, clearcoatRoughness: 0.35,
        side: m.side, alphaTest: m.alphaTest, emissive: m.emissive?.clone() || new THREE.Color(0), emissiveMap: m.emissiveMap || null,
      });
      if (m.roughnessMap) { nm.roughnessMap = m.roughnessMap; nm.roughness = 1; }
      if (m.metalnessMap) { nm.metalnessMap = m.metalnessMap; nm.metalness = 1; }
      if (m.aoMap) nm.aoMap = m.aoMap;
    }
    for (const t of [nm.map, nm.normalMap, nm.roughnessMap, nm.emissiveMap]) if (t) t.anisotropy = this.maxAniso;
    nm.name = m.name; nm.userData.upgraded = true;
    return nm;
  }
  instance(key) {
    const src = this.cache.get(key);
    const c = src.clone(true);
    c.userData = { ...src.userData };
    return c;
  }
}
