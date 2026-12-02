import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { PostFX } from './PostFX';
import { Sky, type SkyConfig } from './Sky';
import { allMaterials, applyHooks, setMaterialRegisterHook } from './Materials';
import { setTextureAnisotropy } from './Textures';
import { Settings, type GraphicsSettings } from '../core/Settings';

export interface LightingConfig {
  sky: SkyConfig;
  sunIntensity: number;
  hemiSky: THREE.ColorRepresentation;
  hemiGround: THREE.ColorRepresentation;
  hemiIntensity: number;
  envIntensity: number;
  fogColor: THREE.ColorRepresentation;
  fogDensity: number;
  exposure: number;
  grade?: Parameters<PostFX['setGrade']>[0];
}

const SHADOW_CFG = {
  off: null,
  low: { cascades: 1, size: 1024, far: 45 },
  medium: { cascades: 2, size: 1024, far: 80 },
  high: { cascades: 3, size: 2048, far: 110 },
  ultra: { cascades: 4, size: 2048, far: 140 },
} as const;

/**
 * Owns the WebGL renderer, world scene, first-person viewmodel scene, lighting
 * rig (cascaded shadow maps + hemisphere + PMREM environment) and post FX.
 */
export class Renderer {
  gl: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  vmScene = new THREE.Scene();
  vmCamera: THREE.PerspectiveCamera;
  post: PostFX;
  sky = new Sky();
  csm: CSM | null = null;
  sun: THREE.DirectionalLight; // used when shadows are off (and for viewmodel)
  vmSun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  vmHemi: THREE.HemisphereLight;
  envMap: THREE.Texture | null = null;
  lighting: LightingConfig | null = null;
  sunDir = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
  time = 0;
  stats = { calls: 0, triangles: 0, frameMs: 0 };
  private shadowMode: GraphicsSettings['shadows'] = 'off';
  /** Brightness factor for viewmodel lighting based on shadowing at the camera. */
  vmLightFactor = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.0;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.info.autoReset = false;
    setTextureAnisotropy(Math.min(8, this.gl.capabilities.getMaxAnisotropy()));

    this.camera = new THREE.PerspectiveCamera(70, 1, 0.03, 600);
    this.vmCamera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
    this.scene.add(this.camera);
    this.scene.add(this.sky.mesh);

    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x403830, 0.6);
    this.scene.add(this.hemi);

    this.vmSun = new THREE.DirectionalLight(0xffffff, 2);
    this.vmHemi = new THREE.HemisphereLight(0xbfd9ff, 0x403830, 0.6);
    const fill = new THREE.DirectionalLight(0xdde8ff, 0.9);
    fill.position.set(-0.4, 0.6, 1);
    this.vmScene.add(this.vmSun, this.vmSun.target, this.vmHemi, this.vmCamera, fill);

    this.post = new PostFX(this.gl, this.scene, this.camera, this.vmScene, this.vmCamera);

    setMaterialRegisterHook((m) => this.setupMaterialShadows(m));
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.applyGraphics(Settings.g);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2) * Settings.g.renderScale;
    this.gl.setPixelRatio(pr);
    this.gl.setSize(w, h, false);
    this.gl.domElement.style.width = w + 'px';
    this.gl.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h;
    this.vmCamera.updateProjectionMatrix();
    this.post.setSize();
    this.csm?.updateFrustums();
  }

  setFov(fovHorizontalDeg: number) {
    // Settings FOV is horizontal (like most tactical shooters); convert to vertical.
    const aspect = this.camera.aspect;
    const vfov = (2 * Math.atan(Math.tan((fovHorizontalDeg * Math.PI) / 360) / aspect) * 180) / Math.PI;
    if (Math.abs(this.camera.fov - vfov) > 0.01) {
      this.camera.fov = vfov;
      this.camera.updateProjectionMatrix();
      this.csm?.updateFrustums();
    }
  }

  applyGraphics(g: GraphicsSettings) {
    this.resize();
    this.post.apply(g);
    if (g.shadows !== this.shadowMode) this.rebuildShadows(g.shadows);
  }

  private shadowGen = 0;

  private setupMaterialShadows(m: THREE.Material) {
    if (!(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
    m.userData.shadowGen = this.shadowGen;
    if (this.csm) {
      this.csm.setupMaterial(m);
      applyHooks(m, m.onBeforeCompile as any);
    } else {
      if (m.defines) {
        delete m.defines.USE_CSM;
        delete m.defines.CSM_CASCADES;
        delete m.defines.CSM_FADE;
      }
      applyHooks(m, null);
    }
  }

  rebuildShadows(mode: GraphicsSettings['shadows']) {
    this.shadowMode = mode;
    this.shadowGen++;
    if (this.csm) {
      this.csm.remove();
      for (const l of this.csm.lights) l.shadow.map?.dispose();
      this.csm.shaders.clear();
      this.csm = null;
    }
    const cfg = SHADOW_CFG[mode];
    if (cfg) {
      this.csm = new CSM({
        camera: this.camera,
        parent: this.scene,
        cascades: cfg.cascades,
        maxFar: cfg.far,
        mode: 'practical',
        shadowMapSize: cfg.size,
        shadowBias: -0.0002,
        lightDirection: this.sunDir.clone().negate(),
        lightIntensity: this.lighting?.sunIntensity ?? 2,
        lightMargin: 60,
        lightFar: 400,
      });
      this.csm.fade = cfg.cascades > 1;
      for (const l of this.csm.lights) {
        l.shadow.normalBias = 0.03;
        l.shadow.radius = mode === 'ultra' ? 2 : 1;
        if (this.lighting) l.color.set(this.lighting.sky.sunColor);
      }
      this.sun.visible = false;
    } else {
      this.sun.visible = true;
      this.sun.castShadow = false;
    }
    for (const m of allMaterials()) this.setupMaterialShadows(m);
    this.csm?.updateFrustums();
  }

  /** Configure sky, sun, ambient, fog and environment lighting for a map/scene. */
  setLighting(cfg: LightingConfig) {
    this.lighting = cfg;
    this.sunDir.copy(cfg.sky.sunDir).normalize();
    this.sky.configure(cfg.sky);
    this.sun.color.set(cfg.sky.sunColor);
    this.sun.intensity = cfg.sunIntensity;
    this.sun.position.copy(this.sunDir).multiplyScalar(100);
    this.vmSun.color.set(cfg.sky.sunColor);
    this.vmSun.position.copy(this.sunDir).multiplyScalar(10);
    this.hemi.color.set(cfg.hemiSky);
    this.hemi.groundColor.set(cfg.hemiGround);
    this.hemi.intensity = cfg.hemiIntensity;
    this.vmHemi.color.set(cfg.hemiSky);
    this.vmHemi.groundColor.set(cfg.hemiGround);
    this.vmHemi.intensity = cfg.hemiIntensity;
    this.scene.fog = cfg.fogDensity > 0 ? new THREE.FogExp2(cfg.fogColor, cfg.fogDensity) : null;
    this.gl.toneMappingExposure = cfg.exposure;
    if (this.envMap) this.envMap.dispose();
    this.envMap = this.sky.bakeEnvironment(this.gl);
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = cfg.envIntensity;
    this.vmScene.environment = this.envMap;
    this.vmScene.environmentIntensity = cfg.envIntensity * 1.1;
    if (cfg.grade) this.post.setGrade(cfg.grade);
    if (this.csm) {
      this.csm.lightDirection.copy(this.sunDir).negate();
      for (const l of this.csm.lights) {
        l.color.set(cfg.sky.sunColor);
        l.intensity = cfg.sunIntensity;
      }
    }
  }

  update(dt: number) {
    this.time += dt;
    this.sky.update(this.time, (this.viewCamera ?? this.camera).position);
    if (this.csm) this.csm.update();
    else {
      this.sun.position.copy(this.camera.position).addScaledVector(this.sunDir, 100);
      this.sun.target.position.copy(this.camera.position);
    }
    // viewmodel lighting follows camera orientation (light dir expressed in camera space)
    const sunIntensity = this.lighting?.sunIntensity ?? 2;
    this.vmSun.intensity = sunIntensity * this.vmLightFactor;
    const inv = this.camera.quaternion.clone().invert();
    this.vmSun.position.copy(this.sunDir).applyQuaternion(inv).multiplyScalar(10);
    this.vmSun.target.position.set(0, 0, 0);
    this.vmHemi.position.set(0, 1, 0).applyQuaternion(inv);
    this.post.u.uTime.value = this.time;
  }

  render(dt: number) {
    const t0 = performance.now();
    this.gl.info.reset();
    this.post.render(dt);
    this.stats.calls = this.gl.info.render.calls;
    this.stats.triangles = this.gl.info.render.triangles;
    this.stats.frameMs = performance.now() - t0;
  }

  viewCamera: THREE.Camera | null = null;
  private gtaoWasEnabled = false;
  private savedFog: THREE.Fog | THREE.FogExp2 | null = null;

  /** Render from an alternative camera (tactical map, security camera). null = normal. */
  setViewCamera(cam: THREE.Camera | null, hideViewmodel = true) {
    const p = this.post;
    if (cam && !this.viewCamera) {
      this.gtaoWasEnabled = p.gtao.enabled;
      this.savedFog = this.scene.fog;
    }
    if ((cam as THREE.OrthographicCamera)?.isOrthographicCamera) this.scene.fog = null;
    else if (!cam && this.savedFog) {
      this.scene.fog = this.savedFog;
      this.savedFog = null;
    }
    this.viewCamera = cam;
    p.renderPass.camera = cam ?? this.camera;
    if (cam) {
      p.gtao.enabled = false;
      p.vmPass.enabled = !hideViewmodel;
    } else {
      p.gtao.enabled = this.gtaoWasEnabled && Settings.g.ssao;
      p.vmPass.enabled = true;
    }
  }

  /** Clears world content (keeps camera, sky and lights). */
  clearWorld() {
    const keep = new Set<THREE.Object3D>([this.camera, this.sky.mesh, this.sun, this.sun.target, this.hemi]);
    if (this.csm) for (const l of this.csm.lights) {
      keep.add(l);
      keep.add(l.target);
    }
    for (const c of [...this.scene.children]) if (!keep.has(c)) this.scene.remove(c);
  }
}
