import * as THREE from 'three';
import { ParticleLayer } from './Particles';
import { DecalLayer, makeGlowDecalLayer, makeHoleLayer } from './Decals';
import { smokeAtlas, softSprite } from './Textures';
import { rand } from '../core/math';
import type { SurfaceType } from '../core/types';
import { Settings } from '../core/Settings';

const SURFACE_FX: Record<SurfaceType, { spark: number; dust: [number, number, number]; hole: boolean; sparkColor: [number, number, number] }> = {
  concrete: { spark: 6, dust: [0.6, 0.58, 0.55], hole: true, sparkColor: [1, 0.75, 0.4] },
  metal: { spark: 14, dust: [0.5, 0.5, 0.52], hole: true, sparkColor: [1, 0.85, 0.5] },
  wood: { spark: 2, dust: [0.5, 0.38, 0.25], hole: true, sparkColor: [1, 0.7, 0.3] },
  snow: { spark: 0, dust: [0.95, 0.97, 1], hole: false, sparkColor: [1, 1, 1] },
  sand: { spark: 1, dust: [0.85, 0.72, 0.5], hole: true, sparkColor: [1, 0.8, 0.5] },
  glass: { spark: 4, dust: [0.8, 0.9, 1], hole: true, sparkColor: [0.8, 0.95, 1] },
  water: { spark: 0, dust: [0.7, 0.8, 0.9], hole: false, sparkColor: [1, 1, 1] },
  tile: { spark: 5, dust: [0.75, 0.72, 0.7], hole: true, sparkColor: [1, 0.8, 0.5] },
  fabric: { spark: 0, dust: [0.6, 0.3, 0.3], hole: false, sparkColor: [1, 1, 1] },
  energy: { spark: 10, dust: [0.4, 0.8, 1], hole: false, sparkColor: [0.4, 0.9, 1] },
  flesh: { spark: 0, dust: [1, 1, 1], hole: false, sparkColor: [1, 1, 1] },
};

interface LightSlot {
  light: THREE.PointLight;
  life: number;
  age: number;
  peak: number;
}

interface MeshFx {
  mesh: THREE.Mesh;
  age: number;
  life: number;
  update: (fx: MeshFx, t: number, dt: number) => void;
  onEnd?: () => void;
}

const smokeVert = /* glsl */ `
uniform float uTime; uniform float uGrow; varying vec3 vN; varying vec3 vW; varying float vNoise;
float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){
  vec3 p = position;
  float n = noise(p*1.6 + vec3(0.0, uTime*0.25, uTime*0.1))*0.6 + noise(p*3.5 - uTime*0.2)*0.3;
  vNoise = n;
  p *= (0.86 + n*0.24) * uGrow;
  vec4 w = modelMatrix * vec4(p,1.0);
  vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const smokeFrag = /* glsl */ `
uniform vec3 uColor; uniform vec3 uRim; uniform float uOpacity; uniform float uTime; varying vec3 vN; varying vec3 vW; varying float vNoise;
float h3(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float n3(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
void main(){
  vec3 v = normalize(cameraPosition - vW);
  vec3 n = normalize(vN);
  float f = abs(dot(n, v));
  float nn = n3(vW * 0.9 + vec3(0.0, uTime * 0.15, 0.0)) * 0.6 + n3(vW * 2.3 - uTime * 0.1) * 0.4;
  float edge = smoothstep(0.02, 0.55, f + (nn - 0.5) * 0.25);
  float light = 0.72 + 0.38 * clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 base = uColor * light * (0.82 + nn * 0.36);
  vec3 c = mix(base, uRim, (1.0 - edge) * 0.45);
  float a = uOpacity * edge * (0.88 + nn * 0.12);
  gl_FragColor = vec4(c, a);
}`;

export interface SmokeHandle {
  pos: THREE.Vector3;
  radius: number;
  alive: boolean;
  remaining: number;
  team?: string;
  kill(): void;
}

/** High level visual effects API used by weapons, abilities and the world. */
export class Effects {
  add: ParticleLayer;
  sparks: ParticleLayer;
  smoke: ParticleLayer;
  holes: DecalLayer;
  glowDecals: DecalLayer;
  group = new THREE.Group();
  private lights: LightSlot[] = [];
  private meshFx: MeshFx[] = [];
  smokes: SmokeHandle[] = [];
  private ringGeo = new THREE.RingGeometry(0.85, 1, 64);
  private sphereGeo = new THREE.IcosahedronGeometry(1, 4);
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.add = new ParticleLayer(3000, softSprite(), true);
    this.sparks = new ParticleLayer(1500, softSprite(), true);
    this.smoke = new ParticleLayer(1400, smokeAtlas(), false, true);
    this.holes = makeHoleLayer();
    this.glowDecals = makeGlowDecalLayer();
    this.group.add(this.smoke.mesh, this.add.mesh, this.sparks.mesh, this.holes.mesh, this.glowDecals.mesh);
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 8, 2);
      l.castShadow = false;
      this.group.add(l);
      this.lights.push({ light: l, life: 0, age: 1, peak: 0 });
    }
    scene.add(this.group);
    this.applyQuality();
  }

  attach(scene: THREE.Scene) {
    this.scene = scene;
    scene.add(this.group);
  }

  applyQuality() {
    const q = Settings.g.particles;
    const b = q === 'low' ? 0.35 : q === 'medium' ? 0.65 : 1;
    this.add.budget = this.sparks.budget = this.smoke.budget = b;
  }

  get density() {
    const q = Settings.g.particles;
    return q === 'low' ? 0.4 : q === 'medium' ? 0.7 : 1;
  }

  flashLight(pos: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, range: number, life: number) {
    let slot = this.lights[0];
    for (const s of this.lights) if (s.age / Math.max(s.life, 1e-3) > slot.age / Math.max(slot.life, 1e-3)) slot = s;
    slot.light.position.copy(pos);
    slot.light.color.set(color);
    slot.light.distance = range;
    slot.peak = intensity;
    slot.light.intensity = intensity;
    slot.life = life;
    slot.age = 0;
  }

  /** World muzzle flash (third person / remote shooters). */
  muzzle(pos: THREE.Vector3, dir: THREE.Vector3, scale = 1, color: [number, number, number] = [1, 0.75, 0.4], light = true) {
    const d = this.density;
    for (let i = 0; i < 5 * d + 1; i++) {
      const sp = rand(1, 6);
      this.add.spawn({
        x: pos.x, y: pos.y, z: pos.z,
        vx: dir.x * sp + rand(-0.6, 0.6), vy: dir.y * sp + rand(-0.6, 0.6), vz: dir.z * sp + rand(-0.6, 0.6),
        life: rand(0.04, 0.08), size0: 0.35 * scale, size1: 0.1, r: color[0] * 3, g: color[1] * 3, b: color[2] * 3, a: 1, a1: 0,
      });
    }
    this.smoke.spawn({
      x: pos.x + dir.x * 0.2, y: pos.y + dir.y * 0.2, z: pos.z + dir.z * 0.2,
      vx: dir.x * 0.8, vy: 0.4, vz: dir.z * 0.8, life: 0.9, size0: 0.15 * scale, size1: 0.7 * scale,
      r: 0.7, g: 0.7, b: 0.7, a: 0.16, a1: 0, drag: 2, rotSpeed: rand(-1, 1),
    });
    if (light) this.flashLight(pos, new THREE.Color(color[0], color[1], color[2]), 6 * scale, 7, 0.06);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, color: [number, number, number] = [1, 0.85, 0.55], speed = 320, width = 0.035) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const dist = dir.length();
    if (dist < 1.5) return;
    dir.divideScalar(dist);
    const len = Math.min(dist * 0.5, 5);
    const start = from.clone().addScaledVector(dir, Math.min(1.2, dist * 0.3));
    this.sparks.spawn({
      x: start.x, y: start.y, z: start.z, vx: dir.x * speed, vy: dir.y * speed, vz: dir.z * speed,
      life: Math.max(0.02, (dist - 1.2) / speed), size0: width, size1: width, r: color[0] * 4, g: color[1] * 4, b: color[2] * 4, a: 0.9, a1: 0.7,
      stretch: len,
    });
  }

  impact(pos: THREE.Vector3, normal: THREE.Vector3, surface: SurfaceType, power = 1, decal = true) {
    const fx = SURFACE_FX[surface] ?? SURFACE_FX.concrete;
    const d = this.density;
    const n = Math.round(fx.spark * d * power);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).add(normal.clone().multiplyScalar(1.6)).normalize().multiplyScalar(rand(3, 9));
      this.sparks.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y + 1, vz: v.z, life: rand(0.15, 0.45),
        size0: 0.025, size1: 0.01, r: fx.sparkColor[0] * 5, g: fx.sparkColor[1] * 5, b: fx.sparkColor[2] * 5, a: 1, a1: 0.3,
        gravity: 14, drag: 1.5, stretch: 0.12,
      });
    }
    const puffs = Math.ceil(3 * d * power);
    for (let i = 0; i < puffs; i++) {
      const v = normal.clone().multiplyScalar(rand(0.6, 2)).add(new THREE.Vector3(rand(-0.5, 0.5), rand(-0.2, 0.6), rand(-0.5, 0.5)));
      this.smoke.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z, life: rand(0.6, 1.2),
        size0: 0.08, size1: rand(0.4, 0.7) * power, r: fx.dust[0], g: fx.dust[1], b: fx.dust[2], a: 0.5, a1: 0, drag: 3, gravity: -0.2, rotSpeed: rand(-2, 2),
      });
    }
    // debris chips
    for (let i = 0; i < 3 * d; i++) {
      const v = normal.clone().multiplyScalar(rand(2, 4)).add(new THREE.Vector3(rand(-2, 2), rand(0, 2), rand(-2, 2)));
      this.add.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z, life: rand(0.3, 0.6), size0: 0.03, size1: 0.02,
        r: fx.dust[0] * 0.5, g: fx.dust[1] * 0.5, b: fx.dust[2] * 0.5, a: 0.8, a1: 0.5, gravity: 12,
      });
    }
    if (decal && fx.hole) this.holes.add(pos, normal, rand(0.07, 0.1) * Math.sqrt(power));
    if (decal) this.glowDecals.add(pos, normal, 0.18 * power, new THREE.Color(fx.sparkColor[0] * 0.8, fx.sparkColor[1] * 0.4, fx.sparkColor[2] * 0.15));
  }

  /** Stylised glowing hit effect on characters (no blood). */
  hitGlow(pos: THREE.Vector3, dir: THREE.Vector3, color: THREE.ColorRepresentation, headshot: boolean, kill = false) {
    const c = new THREE.Color(color);
    const d = this.density;
    const count = Math.round((headshot ? 22 : 12) * d) + (kill ? 14 : 0);
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(1.5, headshot ? 6 : 4)).addScaledVector(dir, 2);
      this.sparks.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z, life: rand(0.2, 0.5), size0: 0.035, size1: 0.005,
        r: c.r * 5, g: c.g * 5, b: c.b * 5, a: 1, a1: 0, drag: 4, gravity: 3, stretch: 0.1,
      });
    }
    // core flash
    this.add.spawn({ x: pos.x, y: pos.y, z: pos.z, life: 0.12, size0: headshot ? 0.6 : 0.4, size1: 0.9, r: c.r * 4, g: c.g * 4, b: c.b * 4, a: 1, a1: 0 });
    // hexagon shards
    for (let i = 0; i < (headshot ? 6 : 3); i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0, 1.5), rand(-1, 1)).multiplyScalar(2).addScaledVector(dir, 1.5);
      this.add.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z, life: rand(0.4, 0.8), size0: 0.08, size1: 0.02,
        r: c.r * 2, g: c.g * 2, b: c.b * 2, a: 1, a1: 0, gravity: 6, rotSpeed: rand(-8, 8),
      });
    }
    if (headshot) this.ring(pos, 0.5, c, 0.25, dir);
  }

  explosion(pos: THREE.Vector3, radius: number, color: THREE.ColorRepresentation = 0xff8833, smokeAmount = 1) {
    const c = new THREE.Color(color);
    const d = this.density;
    this.flashLight(pos, c, 40, radius * 4, 0.35);
    for (let i = 0; i < 40 * d; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).normalize().multiplyScalar(rand(radius * 0.8, radius * 3));
      this.add.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z, life: rand(0.25, 0.6), size0: radius * 0.5, size1: radius * 0.1,
        r: c.r * 4, g: c.g * 3, b: c.b * 2, a: 1, a1: 0, drag: 3,
      });
    }
    for (let i = 0; i < 50 * d; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-0.2, 1.2), rand(-1, 1)).normalize().multiplyScalar(rand(6, 22));
      this.sparks.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z, life: rand(0.4, 1.2), size0: 0.05, size1: 0.01,
        r: 5, g: 3.5, b: 1.5, a: 1, a1: 0, gravity: 10, drag: 1, stretch: 0.25,
      });
    }
    for (let i = 0; i < 18 * d * smokeAmount; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(0, 1), rand(-1, 1)).normalize().multiplyScalar(rand(1, radius));
      this.smoke.spawn({
        x: pos.x + v.x * 0.3, y: pos.y + 0.3, z: pos.z + v.z * 0.3, vx: v.x, vy: v.y + 0.6, vz: v.z, life: rand(2, 4),
        size0: radius * 0.5, size1: radius * 1.4, r: 0.25, g: 0.23, b: 0.22, a: 0.55, a1: 0, drag: 1.2, rotSpeed: rand(-0.5, 0.5),
      });
    }
    this.ring(pos.clone().add(new THREE.Vector3(0, 0.05, 0)), radius * 1.4, c, 0.5);
    this.sphereFlash(pos, radius, c, 0.3);
  }

  /** Expanding ring (shockwave / pulse). Flat on ground unless a normal is given. */
  ring(pos: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, life = 0.6, normal?: THREE.Vector3, thick = false) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const geo = thick ? new THREE.RingGeometry(0.6, 1, 64) : this.ringGeo;
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos);
    if (normal) m.lookAt(pos.clone().add(normal));
    else m.rotation.x = -Math.PI / 2;
    this.group.add(m);
    this.meshFx.push({
      mesh: m, age: 0, life,
      update: (fx, t) => {
        const s = 0.1 + radius * (1 - Math.pow(1 - t, 3));
        fx.mesh.scale.set(s, s, s);
        mat.opacity = 1 - t;
      },
      onEnd: () => {
        mat.dispose();
        if (thick) geo.dispose();
      },
    });
  }

  sphereFlash(pos: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, life = 0.3, wire = false) {
    if (radius >= 8 && !wire) return this.shockDome(pos, radius, color, life);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: wire });
    const m = new THREE.Mesh(this.sphereGeo, mat);
    m.position.copy(pos);
    this.group.add(m);
    this.meshFx.push({
      mesh: m, age: 0, life,
      update: (fx, t) => {
        const s = radius * (0.3 + 0.7 * Math.sqrt(t));
        fx.mesh.scale.setScalar(s);
        mat.opacity = (1 - t) * 0.8;
      },
      onEnd: () => mat.dispose(),
    });
  }

  /**
   * Large blast: a rim-lit (fresnel) expanding dome. Unlike a solid additive sphere it never
   * whites out the whole screen when it fills the view, the centre stays see-through.
   */
  shockDome(pos: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, life = 0.6) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color).multiplyScalar(2.2) }, uOpacity: { value: 1 } },
      vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vV;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uOpacity; varying vec3 vN; varying vec3 vV;
        void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float a = (pow(f, 3.0) * 0.9 + 0.04) * uOpacity; gl_FragColor = vec4(uColor * a, a); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(this.sphereGeo, mat);
    m.position.copy(pos);
    this.group.add(m);
    this.meshFx.push({
      mesh: m, age: 0, life,
      update: (fx, t) => {
        fx.mesh.scale.setScalar(radius * (0.2 + 0.8 * Math.sqrt(t)));
        mat.uniforms.uOpacity.value = (1 - t) * (1 - t);
      },
      onEnd: () => mat.dispose(),
    });
  }

  /** Energy beam between two points that fades out. */
  beam(from: THREE.Vector3, to: THREE.Vector3, color: THREE.ColorRepresentation, life = 0.25, width = 0.06) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(width, width, len, 6, 1, true);
    geo.translate(0, len / 2, 0);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(from);
    m.lookAt(to);
    this.group.add(m);
    this.meshFx.push({
      mesh: m, age: 0, life,
      update: (fx, t) => {
        mat.opacity = 1 - t;
        fx.mesh.scale.set(1 - t * 0.8, 1 - t * 0.8, 1);
      },
      onEnd: () => {
        geo.dispose();
        mat.dispose();
      },
    });
  }

  /** Burst of glowing particles (generic ability effect). */
  burst(pos: THREE.Vector3, color: THREE.ColorRepresentation, count = 30, speed = 4, life = 0.6, size = 0.08, gravity = 0) {
    const c = new THREE.Color(color);
    const n = Math.round(count * this.density);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(speed * 0.3, speed));
      this.add.spawn({
        x: pos.x, y: pos.y, z: pos.z, vx: v.x, vy: v.y, vz: v.z, life: rand(life * 0.5, life), size0: size, size1: size * 0.2,
        r: c.r * 3, g: c.g * 3, b: c.b * 3, a: 1, a1: 0, drag: 2, gravity,
      });
    }
  }

  /** Continuous trail sample (call each frame on moving projectiles). */
  trail(pos: THREE.Vector3, color: THREE.ColorRepresentation, size = 0.15, life = 0.4, smoky = false) {
    const c = new THREE.Color(color);
    this.add.spawn({ x: pos.x, y: pos.y, z: pos.z, life, size0: size, size1: 0, r: c.r * 2.5, g: c.g * 2.5, b: c.b * 2.5, a: 0.9, a1: 0 });
    if (smoky && Math.random() < this.density)
      this.smoke.spawn({ x: pos.x, y: pos.y, z: pos.z, vy: 0.3, life: life * 2, size0: size, size1: size * 3, r: c.r * 0.5 + 0.4, g: c.g * 0.5 + 0.4, b: c.b * 0.5 + 0.4, a: 0.25, a1: 0, drag: 1 });
  }

  /** Ground dust puff (landing, footsteps on snow/sand). */
  dust(pos: THREE.Vector3, color: [number, number, number], amount = 1) {
    for (let i = 0; i < 4 * amount * this.density; i++) {
      this.smoke.spawn({
        x: pos.x + rand(-0.2, 0.2), y: pos.y + 0.05, z: pos.z + rand(-0.2, 0.2), vx: rand(-0.8, 0.8), vy: rand(0.2, 0.8), vz: rand(-0.8, 0.8),
        life: rand(0.5, 1), size0: 0.1, size1: 0.5, r: color[0], g: color[1], b: color[2], a: 0.35, a1: 0, drag: 3,
      });
    }
  }

  /** Spawn a volumetric-looking smoke sphere that lasts `duration` seconds. */
  smokeVolume(pos: THREE.Vector3, radius: number, color: THREE.ColorRepresentation, duration: number, rim: THREE.ColorRepresentation = 0xffffff, opacity = 0.97): SmokeHandle {
    const mat = new THREE.ShaderMaterial({
      vertexShader: smokeVert,
      fragmentShader: smokeFrag,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: Math.random() * 10 },
        uGrow: { value: 0.1 },
        uColor: { value: new THREE.Color(color) },
        uRim: { value: new THREE.Color(rim) },
        uOpacity: { value: opacity },
      },
    });
    const m = new THREE.Mesh(this.sphereGeo, mat);
    m.position.copy(pos);
    m.scale.setScalar(radius);
    m.renderOrder = 8;
    this.group.add(m);
    const handle: SmokeHandle = {
      pos: pos.clone(), radius, alive: true, remaining: duration,
      kill: () => {
        handle.remaining = Math.min(handle.remaining, 0.8);
      },
    };
    this.smokes.push(handle);
    const c = new THREE.Color(color);
    let puffT = 0;
    this.meshFx.push({
      mesh: m, age: 0, life: duration,
      update: (fx, _t, dt) => {
        handle.remaining -= dt;
        if (handle.remaining <= 0) fx.age = fx.life;
        const grow = Math.min(1, fx.age / 0.9);
        const out = handle.remaining < 0.8 ? Math.max(0, handle.remaining / 0.8) : 1;
        mat.uniforms.uGrow.value = 0.1 + 0.9 * (1 - Math.pow(1 - grow, 3));
        mat.uniforms.uOpacity.value = opacity * out;
        mat.uniforms.uTime.value += dt;
        puffT -= dt;
        if (puffT <= 0 && out > 0.3) {
          puffT = 0.12 / this.density;
          const a = Math.random() * Math.PI * 2;
          const y = rand(-0.2, 0.9);
          const rr = radius * Math.sqrt(1 - Math.min(0.95, y * y)) * rand(0.85, 1.05);
          this.smoke.spawn({
            x: pos.x + Math.cos(a) * rr, y: pos.y + y * radius, z: pos.z + Math.sin(a) * rr, vx: Math.cos(a) * 0.15, vy: 0.08, vz: Math.sin(a) * 0.15,
            life: 2.2, size0: radius * 0.5, size1: radius * 0.8, r: c.r, g: c.g, b: c.b, a: 0.5 * out, a1: 0, fadeIn: 0.25, rotSpeed: rand(-0.3, 0.3),
          });
        }
      },
      onEnd: () => {
        handle.alive = false;
        mat.dispose();
        const i = this.smokes.indexOf(handle);
        if (i >= 0) this.smokes.splice(i, 1);
      },
    });
    return handle;
  }

  /** Generic mesh-based effect that animates over its lifetime. */
  addMeshFx(mesh: THREE.Mesh, life: number, update: (t: number, dt: number) => void, onEnd?: () => void) {
    this.group.add(mesh);
    this.meshFx.push({ mesh, age: 0, life, update: (_fx, t, dt) => update(t, dt), onEnd });
  }

  update(dt: number) {
    const fog = this.scene.fog as THREE.FogExp2 | null;
    this.add.update(dt, fog);
    this.sparks.update(dt, fog);
    this.smoke.update(dt, fog);
    this.glowDecals.update(dt);
    for (const s of this.lights) {
      if (s.age >= s.life) {
        s.light.intensity = 0;
        continue;
      }
      s.age += dt;
      const k = Math.max(0, 1 - s.age / s.life);
      s.light.intensity = s.peak * k * k;
    }
    for (let i = this.meshFx.length - 1; i >= 0; i--) {
      const f = this.meshFx[i];
      f.age += dt;
      const t = Math.min(1, f.age / f.life);
      f.update(f, t, dt);
      if (f.age >= f.life) {
        this.group.remove(f.mesh);
        f.onEnd?.();
        this.meshFx.splice(i, 1);
      }
    }
  }

  clear() {
    this.add.clear();
    this.sparks.clear();
    this.smoke.clear();
    this.holes.clear();
    this.glowDecals.clear();
    for (const f of this.meshFx) {
      this.group.remove(f.mesh);
      f.onEnd?.();
    }
    this.meshFx.length = 0;
    this.smokes.length = 0;
    for (const s of this.lights) {
      s.light.intensity = 0;
      s.age = s.life = 1;
    }
  }
}
