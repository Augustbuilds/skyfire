// Post-processing: HDR render -> bloom -> cinematic grade (vignette, speed blur, chromatic fringe,
// grain) -> ACES tone mapping + sRGB (OutputPass) -> SMAA / FXAA.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uSpeed: { value: 0 }, uVignette: { value: 0.32 }, uAspect: { value: 16 / 9 }, uDamage: { value: 0 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uSpeed, uVignette, uAspect, uDamage; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r = length(c * vec2(uAspect, 1.0));
      // radial speed blur, only towards the frame edges
      vec3 col = vec3(0.0);
      float blur = uSpeed * 0.022 * smoothstep(0.25, 0.9, r);
      const int N = 6;
      for (int i = 0; i < N; i++) {
        float k = float(i) / float(N - 1);
        vec2 uv = 0.5 + c * (1.0 - blur * k);
        // subtle chromatic fringe at the edges
        float ca = 0.0012 * r * r * 2.0;
        col.r += texture2D(tDiffuse, uv + c * ca).r;
        col.g += texture2D(tDiffuse, uv).g;
        col.b += texture2D(tDiffuse, uv - c * ca).b;
      }
      col /= float(N);
      // vignette
      col *= mix(1.0, smoothstep(1.05, 0.25, r), uVignette);
      // damage red pulse at edges
      col = mix(col, col * vec3(1.6, 0.4, 0.35), uDamage * smoothstep(0.35, 0.95, r));
      // fine film grain (in linear HDR, scaled with brightness)
      float g = hash(vUv * 1000.0 + fract(uTime) * 100.0) - 0.5;
      col += col * g * 0.035;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class PostFX {
  constructor(renderer, scene, camera, settings) {
    this.renderer = renderer; this.scene = scene; this.camera = camera; this.settings = settings;
    this.build();
  }
  build() {
    const q = this.settings.q, r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q.smaa ? 0 : 0 });
    this.composer?.dispose();
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    if (q.bloom) {
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.42, 0.55, 0.92);
      this.composer.addPass(this.bloom);
    } else this.bloom = null;
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    if (q.smaa) this.composer.addPass(new SMAAPass());
    else if (q.fxaa) this.composer.addPass(new FXAAPass());
    this.resize();
  }
  resize() {
    const r = this.renderer; const w = window.innerWidth, h = window.innerHeight;
    this.composer.setPixelRatio(r.getPixelRatio());
    this.composer.setSize(w, h);
    this.grade.uniforms.uAspect.value = w / h;
  }
  render(dt, { speed = 0, damage = 0 } = {}) {
    const u = this.grade.uniforms;
    u.uTime.value += dt; u.uSpeed.value = speed; u.uDamage.value = damage;
    this.composer.render(dt);
  }
}
