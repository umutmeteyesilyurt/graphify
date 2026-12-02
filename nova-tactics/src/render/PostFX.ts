import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import type { GraphicsSettings } from '../core/Settings';

/** Colour grading + vignette + gameplay screen effects (flash, damage, nearsight, concussion). */
const GradeShader = {
  name: 'NovaGrade',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uGrade: { value: 1 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.08 },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uVignette: { value: 0.28 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Vector3(1, 1, 1) },
    uDamage: { value: 0 },
    uDamageColor: { value: new THREE.Vector3(1, 0.15, 0.2) },
    uNearsight: { value: 0 },
    uConcuss: { value: 0 },
    uChroma: { value: 0 },
    uTime: { value: 0 },
    uDesat: { value: 0 },
    uAspect: { value: 1.77 },
    uOverlay: { value: new THREE.Vector4(0, 0, 0, 0) },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; varying vec2 vUv;
    uniform float uGrade, uContrast, uSaturation, uVignette, uFlash, uDamage, uNearsight, uConcuss, uChroma, uTime, uDesat, uAspect;
    uniform vec3 uLift, uGain, uTint, uFlashColor, uDamageColor; uniform vec4 uOverlay;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      if (uConcuss > 0.0) {
        uv += vec2(sin(uv.y*12.0 + uTime*7.0), cos(uv.x*10.0 + uTime*5.0)) * 0.006 * uConcuss;
      }
      vec2 cc = uv - 0.5;
      float r2 = dot(cc*vec2(uAspect,1.0), cc*vec2(uAspect,1.0));
      vec3 col;
      float ca = uChroma * 0.006 + uConcuss * 0.004;
      if (ca > 0.0) {
        col.r = texture2D(tDiffuse, uv + cc*ca).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - cc*ca).b;
      } else col = texture2D(tDiffuse, uv).rgb;
      if (uGrade > 0.5) {
        col = col * uGain + uLift * (1.0 - col);
        col *= uTint;
        float l = dot(col, vec3(0.2126,0.7152,0.0722));
        col = mix(vec3(l), col, uSaturation);
        col = (col - 0.5) * uContrast + 0.5;
      }
      if (uDesat > 0.0) { float l2 = dot(col, vec3(0.299,0.587,0.114)); col = mix(col, vec3(l2)*vec3(0.85,0.9,1.0), uDesat); }
      // vignette
      col *= 1.0 - uVignette * smoothstep(0.15, 1.1, r2);
      // nearsight: heavy darkness closing in
      if (uNearsight > 0.0) {
        float n = smoothstep(0.02, 0.35, r2);
        col = mix(col, col*0.04, n * uNearsight);
        col = mix(col, vec3(0.02,0.0,0.04), uNearsight*0.35);
      }
      // damage edge pulse
      if (uDamage > 0.0) col = mix(col, uDamageColor, smoothstep(0.25, 1.2, r2) * uDamage * 0.7);
      // custom overlay tint (ult screen tint etc)
      col = mix(col, uOverlay.rgb, uOverlay.a * mix(1.0, smoothstep(0.0, 0.8, r2), 0.15));
      // flash: white-out
      col = mix(col, uFlashColor, clamp(uFlash, 0.0, 1.0));
      // subtle film grain to break banding
      col += (hash(uv * 1000.0 + uTime) - 0.5) * 0.012;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};

/**
 * GTAO at reduced resolution. Its normal/depth pre-pass renders the scene with an override
 * material, which would draw GPU-driven meshes (particles, decals, smoke, energy fields) as their
 * raw geometry at the origin. Only opaque, depth-writing meshes contribute to AO.
 */
class ScaledGTAO extends GTAOPass {
  scale = 0.5;
  constructor(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number) {
    super(scene, camera, w, h);
    const self = this as unknown as { _visibilityCache: THREE.Object3D[]; _overrideVisibility: () => void };
    self._overrideVisibility = () => {
      const cache = self._visibilityCache;
      scene.traverse((o) => {
        if (!o.visible) return;
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        const mat = Array.isArray(m) ? m[0] : m;
        const skip = (o as THREE.Points).isPoints || (o as THREE.Line).isLine || o.userData.noAO ||
          (mat && (mat.transparent || !mat.depthWrite || (mat as THREE.ShaderMaterial).isShaderMaterial));
        if (skip) {
          o.visible = false;
          cache.push(o);
        }
      });
    };
  }
  setSize(w: number, h: number) {
    super.setSize(Math.max(1, Math.floor(w * this.scale)), Math.max(1, Math.floor(h * this.scale)));
  }
}

export class PostFX {
  composer: EffectComposer;
  renderPass: RenderPass;
  vmPass: RenderPass;
  gtao: ScaledGTAO;
  bloom: UnrealBloomPass;
  output: OutputPass;
  grade: ShaderPass;
  smaa: SMAAPass;
  fxaa: FXAAPass;
  private renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, vmScene: THREE.Scene, vmCamera: THREE.Camera) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.gtao = new ScaledGTAO(scene, camera, size.x, size.y);
    this.gtao.blendIntensity = 1.0;
    this.gtao.updateGtaoMaterial({ radius: 1.0, distanceExponent: 1.2, thickness: 1.5, scale: 2.2, samples: 12, distanceFallOff: 1 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 8 });
    this.vmPass = new RenderPass(vmScene, vmCamera);
    this.vmPass.clear = false;
    this.vmPass.clearDepth = true;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.55, 0.45, 0.82);
    this.output = new OutputPass();
    this.grade = new ShaderPass(GradeShader);
    this.smaa = new SMAAPass();
    this.fxaa = new FXAAPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.gtao);
    this.composer.addPass(this.vmPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    this.composer.addPass(this.grade);
    this.composer.addPass(this.smaa);
    this.composer.addPass(this.fxaa);
  }

  get u() {
    return this.grade.material.uniforms;
  }

  apply(g: GraphicsSettings) {
    this.gtao.enabled = g.ssao;
    this.gtao.scale = g.shadows === 'ultra' ? 0.75 : 0.5;
    this.bloom.enabled = g.bloom;
    this.u.uGrade.value = g.colorGrading ? 1 : 0;
    this.u.uVignette.value = g.vignette ? this.baseVignette : 0;
    this.smaa.enabled = g.aa === 'smaa';
    this.fxaa.enabled = g.aa === 'fxaa';
    this.setSize();
  }

  baseVignette = 0.28;

  setGrade(o: { contrast?: number; saturation?: number; lift?: THREE.Vector3Like; gain?: THREE.Vector3Like; tint?: THREE.Vector3Like; vignette?: number; bloom?: number; bloomThreshold?: number; bloomRadius?: number }) {
    if (o.contrast !== undefined) this.u.uContrast.value = o.contrast;
    if (o.saturation !== undefined) this.u.uSaturation.value = o.saturation;
    if (o.lift) this.u.uLift.value.copy(o.lift);
    if (o.gain) this.u.uGain.value.copy(o.gain);
    if (o.tint) this.u.uTint.value.copy(o.tint);
    if (o.vignette !== undefined) {
      this.baseVignette = o.vignette;
      if (this.u.uVignette.value > 0) this.u.uVignette.value = o.vignette;
    }
    if (o.bloom !== undefined) this.bloom.strength = o.bloom;
    if (o.bloomThreshold !== undefined) this.bloom.threshold = o.bloomThreshold;
    if (o.bloomRadius !== undefined) this.bloom.radius = o.bloomRadius;
  }

  setSize() {
    const size = this.renderer.getSize(new THREE.Vector2());
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(size.x, size.y);
    this.u.uAspect.value = size.x / Math.max(1, size.y);
  }

  render(dt: number) {
    this.composer.render(dt);
  }
}
