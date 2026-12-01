import * as THREE from 'three';

export interface SkyConfig {
  top: THREE.ColorRepresentation;
  horizon: THREE.ColorRepresentation;
  bottom: THREE.ColorRepresentation;
  sunDir: THREE.Vector3; // direction TOWARDS the sun
  sunColor: THREE.ColorRepresentation;
  sunSize: number; // 0..1
  stars: number; // 0..1
  clouds: number; // 0..1
  cloudColor: THREE.ColorRepresentation;
  aurora?: number;
  planet?: boolean; // space backdrop
}

const vert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = normalize((modelMatrix * vec4(position,0.0)).xyz);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0);
  gl_Position = p.xyww;
}`;

const frag = /* glsl */ `
uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunSize;
uniform float uStars; uniform float uClouds; uniform vec3 uCloudColor;
uniform float uTime; uniform float uAurora; uniform float uPlanet;
varying vec3 vDir;
float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(hash(i+vec3(0,0,0)),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5;} return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0 ? mix(uHorizon, uTop, pow(clamp(h,0.0,1.0), 0.55)) : mix(uHorizon, uBottom, pow(clamp(-h,0.0,1.0),0.4));
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * pow(sd, 8.0) * 0.25;
  col += uSunColor * pow(sd, 120.0) * 0.6;
  col += uSunColor * smoothstep(1.0 - uSunSize*0.004, 1.0 - uSunSize*0.003, sd) * 8.0;
  if (uStars > 0.0 && h > -0.05) {
    vec3 sp = d * 420.0;
    float s = hash(floor(sp));
    float tw = 0.6 + 0.4*sin(uTime*2.0 + s*50.0);
    col += vec3(pow(s, 120.0) * 6.0 * tw) * uStars * smoothstep(-0.05, 0.25, h);
    // milky band
    float band = exp(-pow(dot(d, normalize(vec3(0.4,0.6,0.7)))*3.0, 2.0));
    col += vec3(0.25,0.22,0.35) * band * fbm(d*6.0) * uStars * 0.5;
  }
  if (uAurora > 0.0 && h > 0.0) {
    float a = fbm(vec3(d.x*3.0, d.z*3.0, uTime*0.05));
    float curtain = smoothstep(0.45, 0.8, a) * smoothstep(0.05,0.35,h) * (1.0 - smoothstep(0.5,0.9,h));
    col += mix(vec3(0.1,1.0,0.6), vec3(0.6,0.2,1.0), a) * curtain * uAurora;
  }
  if (uClouds > 0.0 && h > 0.0) {
    vec2 uv = d.xz / (h + 0.15);
    float c = fbm(vec3(uv*1.4 + vec2(uTime*0.01, 0.0), uTime*0.005));
    c = smoothstep(0.55 - uClouds*0.3, 0.9, c);
    vec3 cc = mix(uCloudColor, uSunColor, pow(sd, 6.0)*0.5);
    col = mix(col, cc, c * smoothstep(0.0, 0.25, h) * 0.9);
  }
  if (uPlanet > 0.0) {
    vec3 pc = normalize(vec3(-0.6, 0.25, -0.75));
    float pd = dot(d, pc);
    if (pd > 0.965) {
      vec3 n = normalize(d - pc * 0.965);
      float l = clamp(dot(n, normalize(uSunDir)) * 0.8 + 0.25, 0.0, 1.0);
      float bands = fbm(vec3(d.y*30.0, 0.0, d.x*3.0));
      col = mix(col, mix(vec3(0.2,0.25,0.5), vec3(0.75,0.45,0.35), bands) * l, smoothstep(0.965, 0.967, pd));
    }
    col += vec3(0.25,0.35,0.8) * smoothstep(0.955, 0.966, pd) * (1.0 - smoothstep(0.966, 0.968, pd)) * 1.5;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uBottom: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uSunSize: { value: 1 },
        uStars: { value: 0 },
        uClouds: { value: 0 },
        uCloudColor: { value: new THREE.Color() },
        uTime: { value: 0 },
        uAurora: { value: 0 },
        uPlanet: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
  }

  configure(c: SkyConfig) {
    const u = this.material.uniforms;
    u.uTop.value.set(c.top);
    u.uHorizon.value.set(c.horizon);
    u.uBottom.value.set(c.bottom);
    u.uSunDir.value.copy(c.sunDir).normalize();
    u.uSunColor.value.set(c.sunColor);
    u.uSunSize.value = c.sunSize;
    u.uStars.value = c.stars;
    u.uClouds.value = c.clouds;
    u.uCloudColor.value.set(c.cloudColor);
    u.uAurora.value = c.aurora ?? 0;
    u.uPlanet.value = c.planet ? 1 : 0;
  }

  update(time: number, camPos: THREE.Vector3) {
    this.material.uniforms.uTime.value = time;
    this.mesh.position.copy(camPos);
  }

  /** Render the sky into a PMREM environment map for image-based lighting. */
  bakeEnvironment(renderer: THREE.WebGLRenderer, extra?: (scene: THREE.Scene) => void): THREE.Texture {
    const scene = new THREE.Scene();
    const m = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), this.material.clone());
    m.material.uniforms = THREE.UniformsUtils.clone(this.material.uniforms);
    scene.add(m);
    extra?.(scene);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(scene, 0.02, 0.1, 100);
    pm.dispose();
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
    return rt.texture;
  }
}
