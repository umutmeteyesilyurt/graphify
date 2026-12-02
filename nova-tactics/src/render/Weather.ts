import * as THREE from 'three';
import type { WeatherKind } from '../maps/Themes';
import { softSprite } from './Textures';
import { Settings } from '../core/Settings';

/**
 * GPU-animated weather. Particles live in a box that wraps around the camera,
 * so the effect costs one draw call and zero CPU per frame.
 */
const vert = /* glsl */ `
attribute vec3 seed;
uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uVel; uniform float uSway; uniform float uSize; uniform float uStretch;
varying float vAlpha; varying float vStreak;
void main(){
  vec3 p = seed * uBox + uVel * uTime;
  p.x += sin(uTime * 0.7 + seed.y * 40.0) * uSway;
  p.z += cos(uTime * 0.6 + seed.x * 40.0) * uSway;
  // wrap into a box centred on the camera
  p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = -mv.z;
  vAlpha = smoothstep(uBox.x * 0.5, uBox.x * 0.15, length(p.xz - uCam.xz)) * smoothstep(0.3, 1.5, d);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (300.0 / max(d, 0.5));
  vStreak = uStretch;
}`;
const frag = /* glsl */ `
uniform sampler2D uTex; uniform vec3 uColor; uniform float uOpacity;
varying float vAlpha; varying float vStreak;
void main(){
  vec2 uv = gl_PointCoord;
  if (vStreak > 0.0) { uv.x = (uv.x - 0.5) * (1.0 + vStreak * 6.0) + 0.5; }
  vec4 t = texture2D(uTex, uv);
  float a = t.a * vAlpha * uOpacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`;

interface WeatherCfg {
  count: number;
  box: [number, number, number];
  vel: [number, number, number];
  sway: number;
  size: number;
  color: THREE.ColorRepresentation;
  opacity: number;
  stretch: number;
  additive: boolean;
}

const CFG: Record<Exclude<WeatherKind, 'none'>, WeatherCfg> = {
  snow: { count: 5000, box: [44, 22, 44], vel: [0.8, -1.6, 0.3], sway: 0.6, size: 0.09, color: 0xffffff, opacity: 0.85, stretch: 0, additive: false },
  drizzle: { count: 3500, box: [40, 22, 40], vel: [0.5, -9, 0.2], sway: 0.05, size: 0.05, color: 0xb8c8ff, opacity: 0.35, stretch: 1, additive: true },
  rain: { count: 9000, box: [40, 22, 40], vel: [1.5, -16, 0.6], sway: 0.02, size: 0.06, color: 0xc8d6e6, opacity: 0.4, stretch: 1, additive: true },
  sand: { count: 3500, box: [50, 14, 50], vel: [7, 0.2, 2.5], sway: 1.2, size: 0.06, color: 0xe8cf9f, opacity: 0.55, stretch: 0.3, additive: false },
  dust: { count: 1500, box: [36, 14, 36], vel: [0.1, 0.05, 0.05], sway: 0.8, size: 0.05, color: 0x9fd8ff, opacity: 0.6, stretch: 0, additive: true },
  motes: { count: 1600, box: [36, 12, 36], vel: [0.25, 0.05, 0.1], sway: 0.9, size: 0.05, color: 0xffd9a0, opacity: 0.55, stretch: 0, additive: true },
};

export class Weather {
  points: THREE.Points | null = null;
  kind: WeatherKind;
  private mat: THREE.ShaderMaterial | null = null;
  private splashT = 0;

  constructor(kind: WeatherKind, scene: THREE.Scene) {
    this.kind = kind;
    if (kind === 'none') return;
    const c = CFG[kind];
    const geo = new THREE.BufferGeometry();
    const n = c.count;
    const seeds = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) seeds[i] = Math.random();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 3));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: c.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...c.box) }, uVel: { value: new THREE.Vector3(...c.vel) },
        uSway: { value: c.sway }, uSize: { value: c.size }, uStretch: { value: c.stretch }, uTex: { value: softSprite() },
        uColor: { value: new THREE.Color(c.color) }, uOpacity: { value: c.opacity },
      },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 30;
    scene.add(this.points);
    this.applyQuality();
  }

  applyQuality() {
    if (!this.points) return;
    const on = Settings.g.weather;
    this.points.visible = on;
    const c = CFG[this.kind as Exclude<WeatherKind, 'none'>];
    const q = Settings.g.particles;
    this.points.geometry.setDrawRange(0, Math.floor(c.count * (q === 'low' ? 0.35 : q === 'medium' ? 0.65 : 1)));
  }

  update(dt: number, cam: THREE.Vector3, time: number, splash?: (p: THREE.Vector3) => void) {
    if (!this.mat || !this.points?.visible) return;
    this.mat.uniforms.uTime.value = time;
    this.mat.uniforms.uCam.value.copy(cam);
    // rain splashes near the player
    if ((this.kind === 'rain' || this.kind === 'drizzle') && splash) {
      this.splashT -= dt;
      if (this.splashT <= 0) {
        this.splashT = this.kind === 'rain' ? 0.02 : 0.06;
        const p = cam.clone().add(new THREE.Vector3((Math.random() - 0.5) * 16, 0, (Math.random() - 0.5) * 16));
        splash(p);
      }
    }
  }

  dispose() {
    if (this.points) {
      this.points.parent?.remove(this.points);
      this.points.geometry.dispose();
      this.mat?.dispose();
    }
  }
}
