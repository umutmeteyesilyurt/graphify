import * as THREE from 'three';

/**
 * CPU-simulated, GPU-instanced billboard particles. Supports camera facing
 * quads, velocity-stretched streaks (sparks/tracers), atlas frames, colour and
 * size over lifetime. One draw call per layer.
 */
export interface ParticleSpawn {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  life: number;
  size0: number; size1?: number;
  r?: number; g?: number; b?: number; a?: number;
  r1?: number; g1?: number; b1?: number; a1?: number;
  gravity?: number;
  drag?: number;
  rot?: number; rotSpeed?: number;
  stretch?: number; // world length of streak along velocity (0 = billboard)
  frame?: number; // atlas frame 0..3
  fadeIn?: number; // fraction of life used for fade in
  /** Follow a parent position (e.g. ability attached to entity). */
  follow?: THREE.Vector3;
}

const vert = /* glsl */ `
attribute vec3 iPos; attribute vec4 iColor; attribute vec3 iVel; attribute vec3 iData; // size, rot, stretch
attribute float iFrame;
varying vec2 vUv; varying vec4 vColor; varying float vFog;
uniform float uAtlas; uniform float uFogDensity;
void main(){
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float size = iData.x; float rot = iData.y; float stretch = iData.z;
  vec2 corner = position.xy; // -0.5..0.5
  vec3 offset;
  if (stretch > 0.0) {
    vec3 v = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
    vec2 dir = length(v.xy) > 1e-5 ? normalize(v.xy) : vec2(0.0, 1.0);
    vec2 perp = vec2(-dir.y, dir.x);
    // streak extends backwards from the head
    float persp = clamp(length(v.xy) / max(length(v), 1e-5), 0.15, 1.0);
    offset = vec3(perp * corner.x * size + dir * (corner.y - 0.5) * stretch * persp, 0.0);
  } else {
    float c = cos(rot), s = sin(rot);
    offset = vec3(mat2(c, -s, s, c) * corner * size, 0.0);
  }
  mv.xyz += offset;
  gl_Position = projectionMatrix * mv;
  vec2 uv = position.xy + 0.5;
  if (uAtlas > 0.5) { float f = iFrame; uv = uv * 0.5 + vec2(mod(f, 2.0), floor(f / 2.0)) * 0.5; }
  vUv = uv; vColor = iColor;
  float d = -mv.z; vFog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
}`;

const frag = /* glsl */ `
uniform sampler2D uTex; uniform vec3 uFogColor; uniform float uAdditive;
varying vec2 vUv; varying vec4 vColor; varying float vFog;
void main(){
  vec4 t = texture2D(uTex, vUv);
  vec4 c = vColor * t;
  if (uAdditive > 0.5) { c.rgb *= c.a * (1.0 - vFog); gl_FragColor = vec4(c.rgb, 1.0); }
  else { c.rgb = mix(c.rgb, uFogColor, vFog); if (c.a < 0.004) discard; gl_FragColor = c; }
}`;

interface P {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  age: number; life: number; s0: number; s1: number;
  r0: number; g0: number; b0: number; a0: number; r1: number; g1: number; b1: number; a1: number;
  grav: number; drag: number; rot: number; rs: number; stretch: number; frame: number; fadeIn: number;
  follow?: THREE.Vector3; fx: number; fy: number; fz: number;
}

export class ParticleLayer {
  mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private data: Float32Array;
  private frame: Float32Array;
  private ps: P[] = [];
  private pool: P[] = [];
  max: number;
  budget = 1;
  material: THREE.ShaderMaterial;

  constructor(max: number, tex: THREE.Texture, additive: boolean, atlas = false) {
    this.max = max;
    this.geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.vel = new Float32Array(max * 3);
    this.data = new Float32Array(max * 3);
    this.frame = new Float32Array(max);
    const mk = (arr: Float32Array, n: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.geo.setAttribute('iPos', mk(this.pos, 3));
    this.geo.setAttribute('iColor', mk(this.col, 4));
    this.geo.setAttribute('iVel', mk(this.vel, 3));
    this.geo.setAttribute('iData', mk(this.data, 3));
    this.geo.setAttribute('iFrame', mk(this.frame, 1));
    this.geo.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTex: { value: tex },
        uAtlas: { value: atlas ? 1 : 0 },
        uAdditive: { value: additive ? 1 : 0 },
        uFogColor: { value: new THREE.Color(0x000000) },
        uFogDensity: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 20 : 10;
  }

  get count() {
    return this.ps.length;
  }

  spawn(s: ParticleSpawn) {
    if (this.ps.length >= this.max * this.budget) {
      // recycle oldest
      const old = this.ps.shift();
      if (old) this.pool.push(old);
    }
    const p: P = this.pool.pop() ?? ({} as P);
    p.x = s.x; p.y = s.y; p.z = s.z;
    p.vx = s.vx ?? 0; p.vy = s.vy ?? 0; p.vz = s.vz ?? 0;
    p.age = 0; p.life = s.life;
    p.s0 = s.size0; p.s1 = s.size1 ?? s.size0;
    p.r0 = s.r ?? 1; p.g0 = s.g ?? 1; p.b0 = s.b ?? 1; p.a0 = s.a ?? 1;
    p.r1 = s.r1 ?? p.r0; p.g1 = s.g1 ?? p.g0; p.b1 = s.b1 ?? p.b0; p.a1 = s.a1 ?? 0;
    p.grav = s.gravity ?? 0; p.drag = s.drag ?? 0;
    p.rot = s.rot ?? Math.random() * Math.PI * 2; p.rs = s.rotSpeed ?? 0;
    p.stretch = s.stretch ?? 0; p.frame = s.frame ?? Math.floor(Math.random() * 4);
    p.fadeIn = s.fadeIn ?? 0;
    p.follow = s.follow;
    if (s.follow) {
      p.fx = s.follow.x; p.fy = s.follow.y; p.fz = s.follow.z;
    }
    this.ps.push(p);
  }

  update(dt: number, fog: THREE.FogExp2 | null) {
    const ps = this.ps;
    let w = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.pool.push(p);
        continue;
      }
      if (p.drag > 0) {
        const k = Math.exp(-p.drag * dt);
        p.vx *= k; p.vy *= k; p.vz *= k;
      }
      p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.follow) {
        p.x += p.follow.x - p.fx; p.y += p.follow.y - p.fy; p.z += p.follow.z - p.fz;
        p.fx = p.follow.x; p.fy = p.follow.y; p.fz = p.follow.z;
      }
      p.rot += p.rs * dt;
      ps[w++] = p;
    }
    ps.length = w;
    const n = Math.min(w, this.max);
    for (let i = 0; i < n; i++) {
      const p = ps[i];
      const t = p.age / p.life;
      const fade = p.fadeIn > 0 && t < p.fadeIn ? t / p.fadeIn : 1;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 4] = p.r0 + (p.r1 - p.r0) * t;
      this.col[i * 4 + 1] = p.g0 + (p.g1 - p.g0) * t;
      this.col[i * 4 + 2] = p.b0 + (p.b1 - p.b0) * t;
      this.col[i * 4 + 3] = (p.a0 + (p.a1 - p.a0) * t) * fade;
      this.vel[i * 3] = p.vx; this.vel[i * 3 + 1] = p.vy; this.vel[i * 3 + 2] = p.vz;
      this.data[i * 3] = p.s0 + (p.s1 - p.s0) * t;
      this.data[i * 3 + 1] = p.rot;
      this.data[i * 3 + 2] = p.stretch;
      this.frame[i] = p.frame;
    }
    this.geo.instanceCount = n;
    if (n > 0) {
      for (const name of ['iPos', 'iColor', 'iVel', 'iData', 'iFrame']) {
        const a = this.geo.getAttribute(name) as THREE.InstancedBufferAttribute;
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    }
    const u = this.material.uniforms;
    if (fog) {
      u.uFogColor.value.copy(fog.color);
      u.uFogDensity.value = fog.density;
    } else u.uFogDensity.value = 0;
  }

  clear() {
    for (const p of this.ps) this.pool.push(p);
    this.ps.length = 0;
    this.geo.instanceCount = 0;
  }
}
