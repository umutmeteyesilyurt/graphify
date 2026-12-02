import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { registerMaterial, unregisterMaterial } from '../render/Materials';
import { clamp, damp, dampAngle } from '../core/math';
import { buildKnifeModel, buildWeaponModel, type WeaponModel } from '../weapons/WeaponModels';
import type { WeaponDef } from '../weapons/types';

export interface AgentLook {
  primary: string; // suit
  secondary: string;
  skin: string;
  accent: string; // emissive
  hairColor: string;
  hair: 'none' | 'short' | 'long' | 'mohawk' | 'bun' | 'spiky' | 'braid';
  headgear: 'none' | 'hood' | 'helmet' | 'visor' | 'cap' | 'mask' | 'horns' | 'goggles' | 'halo';
  shoulder: 'none' | 'pads' | 'cape' | 'scarf' | 'armor';
  back: 'none' | 'pack' | 'tank' | 'wings' | 'quiver' | 'antenna' | 'orb';
  coat: boolean;
  build: number; // 0.92..1.08
  bodyType: 'slim' | 'regular' | 'heavy';
}

export const DEFAULT_LOOK: AgentLook = {
  primary: '#3a4658', secondary: '#20262f', skin: '#c99a7a', accent: '#3dffb0', hairColor: '#2a1d14',
  hair: 'short', headgear: 'none', shoulder: 'pads', back: 'none', coat: false, build: 1, bodyType: 'regular',
};

const geoCache = new Map<string, THREE.BufferGeometry>();
let _revealMat: THREE.MeshBasicMaterial | null = null;
function revealMat() {
  _revealMat ??= new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.15, 0.25).multiplyScalar(2), transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
  return _revealMat;
}
function rbox(w: number, h: number, d: number, r = 0.03): THREE.BufferGeometry {
  const k = `rb${w.toFixed(3)}_${h.toFixed(3)}_${d.toFixed(3)}_${r}`;
  let g = geoCache.get(k);
  if (!g) {
    g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
    g.userData.lo = new THREE.BoxGeometry(w, h, d);
    geoCache.set(k, g);
  }
  return g;
}
function cyl(rt: number, rb: number, h: number, seg = 10): THREE.BufferGeometry {
  const k = `cy${rt}_${rb}_${h}_${seg}`;
  let g = geoCache.get(k);
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg);
    g.userData.lo = seg > 6 ? new THREE.CylinderGeometry(rt, rb, h, 6) : g;
    geoCache.set(k, g);
  }
  return g;
}
function sph(r: number, ws = 14, hs = 10): THREE.BufferGeometry {
  const k = `sp${r}_${ws}_${hs}`;
  let g = geoCache.get(k);
  if (!g) {
    g = new THREE.SphereGeometry(r, ws, hs);
    g.userData.lo = new THREE.SphereGeometry(r, 8, 6);
    geoCache.set(k, g);
  }
  return g;
}

export interface CharAnimState {
  speed: number; // horizontal speed m/s
  moveYaw: number; // movement direction relative to facing (radians)
  grounded: boolean;
  crouch: boolean;
  pitch: number; // aim pitch
  firing: boolean;
  planting: boolean;
  alive: boolean;
  walking: boolean;
}

/**
 * Procedural stylised humanoid built from rounded primitives, with a pivot
 * hierarchy for procedural animation (locomotion, crouch, aim, death).
 */
export class CharacterModel {
  root = new THREE.Group();
  body = new THREE.Bone(); // root bone (death fall etc.)
  private pelvis = new THREE.Bone();
  private spine = new THREE.Bone();
  private chest = new THREE.Bone();
  private neck = new THREE.Bone();
  head = new THREE.Bone();
  private lThigh = new THREE.Bone();
  private rThigh = new THREE.Bone();
  private lShin = new THREE.Bone();
  private rShin = new THREE.Bone();
  private lUpper = new THREE.Bone();
  private rUpper = new THREE.Bone();
  private lFore = new THREE.Bone();
  private rFore = new THREE.Bone();
  rHand = new THREE.Bone();
  private pending: Array<{ bone: THREE.Object3D; geo: THREE.BufferGeometry; mat: string; m: THREE.Matrix4 }> = [];
  private meshes: THREE.SkinnedMesh[] = [];
  private revealMeshes: THREE.SkinnedMesh[] = [];
  private revealed = false;
  private mats: Record<'primary' | 'secondary' | 'skin' | 'accent' | 'hair' | 'metal' | 'visor', THREE.MeshStandardMaterial>;
  private phase = 0;
  private crouchT = 0;
  private aimPitch = 0;
  private deathT = -1;
  private fireKick = 0;
  private plantT = 0;
  private walkAmp = 0;
  private airT = 0;
  weapon: WeaponModel | null = null;
  private weaponId = '';
  look: AgentLook;
  dissolve = 0;
  private yaw = 0;
  private outline: THREE.Mesh[] = [];

  constructor(look: AgentLook = DEFAULT_LOOK) {
    this.look = look;
    const mk = (c: string, rough = 0.6, metal = 0.05, extra: THREE.MeshStandardMaterialParameters = {}) =>
      registerMaterial(new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, ...extra }));
    this.mats = {
      primary: mk(look.primary, 0.62, 0.1),
      secondary: mk(look.secondary, 0.5, 0.25),
      skin: mk(look.skin, 0.55, 0),
      accent: mk(look.accent, 0.3, 0.1, { emissive: new THREE.Color(look.accent), emissiveIntensity: 0.85 }),
      hair: mk(look.hairColor, 0.75, 0),
      metal: mk('#9aa3ad', 0.3, 0.9),
      visor: mk('#0b0f18', 0.08, 0.6, { emissive: new THREE.Color(look.accent), emissiveIntensity: 0.35 }),
    };
    this.mats.primary.color.set('#ffffff');
    this.mats.primary.vertexColors = true;
    this.build();
    this.finalizeSkin();
  }

  /** Queue a rigid part bound to `parent` bone (merged into a skinned mesh after build). */
  private part(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: keyof CharacterModel['mats'], x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    this.pending.push({ bone: parent, geo, mat, m });
  }

  /** Merge all queued parts into two skinned meshes (opaque vertex-coloured + emissive accent). */
  private finalizeSkin() {
    const bones: THREE.Bone[] = [];
    this.body.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone);
    });
    this.root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const colorOf: Record<string, THREE.Color> = {
      primary: new THREE.Color(this.look.primary), secondary: new THREE.Color(this.look.secondary), skin: new THREE.Color(this.look.skin),
      hair: new THREE.Color(this.look.hairColor), metal: new THREE.Color('#9aa3ad'), visor: new THREE.Color('#0b0f18'), accent: new THREE.Color(this.look.accent),
    };
    const buildGroups = (lod: boolean) => {
      const groups: Record<'base' | 'accent', THREE.BufferGeometry[]> = { base: [], accent: [] };
      for (const p of this.pending) {
        const src = lod ? ((p.geo.userData.lo as THREE.BufferGeometry | undefined) ?? p.geo) : p.geo;
        const g = src.index ? src.toNonIndexed() : src.clone();
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
        const mw = new THREE.Matrix4().multiplyMatrices(rootInv, p.bone.matrixWorld).multiply(p.m);
        g.applyMatrix4(mw);
        const n = g.getAttribute('position').count;
        const bi = bones.indexOf(p.bone as THREE.Bone);
        const col = colorOf[p.mat] ?? colorOf.primary;
        const colors = new Float32Array(n * 3);
        const si = new Uint16Array(n * 4);
        const sw = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
          si[i * 4] = Math.max(0, bi);
          sw[i * 4] = 1;
        }
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
        groups[p.mat === 'accent' ? 'accent' : 'base'].push(g);
      }
      return groups;
    };
    const hi = buildGroups(false);
    const lo = buildGroups(true);
    this.pending.length = 0;
    const skeleton = new THREE.Skeleton(bones);
    this.root.add(this.body);
    // conservative bounds in root space so characters can be frustum culled (also per shadow cascade)
    const bounds = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.7);
    const makeMesh = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
      const merged = mergeGeometries(geos, false)!;
      geos.forEach((g) => g.dispose());
      const mesh = new THREE.SkinnedMesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.root.add(mesh);
      mesh.bind(skeleton);
      mesh.boundingSphere = bounds.clone();
      return mesh;
    };
    for (const key of ['base', 'accent'] as const) {
      if (!hi[key].length) continue;
      const mat = key === 'base' ? this.mats.primary : this.mats.accent;
      const mesh = makeMesh(hi[key], mat);
      this.meshes.push(mesh);
      const lm = makeMesh(lo[key], mat);
      lm.visible = false;
      this.lodMeshes.push(lm);
      // through-wall reveal silhouette (shares the low-detail geometry & skeleton)
      const rv = new THREE.SkinnedMesh(lm.geometry, revealMat());
      rv.bind(skeleton);
      rv.frustumCulled = false;
      rv.renderOrder = 50;
      rv.visible = false;
      this.root.add(rv);
      this.revealMeshes.push(rv);
    }
  }

  /** Camera position used for level-of-detail selection (set by the renderer each frame). */
  static lodRef = new THREE.Vector3(0, -9999, 0);
  static lodDistance = 24;
  private lodFar = false;
  private lodMeshes: THREE.SkinnedMesh[] = [];

  private updateLod() {
    const far = this.root.position.distanceToSquared(CharacterModel.lodRef) > CharacterModel.lodDistance * CharacterModel.lodDistance;
    if (far === this.lodFar) return;
    this.lodFar = far;
    for (const m of this.meshes) m.visible = !far;
    for (const m of this.lodMeshes) m.visible = far;
  }

  setRevealed(on: boolean) {
    if (on === this.revealed) return;
    this.revealed = on;
    for (const m of this.revealMeshes) m.visible = on;
  }

  private build() {
    const L = this.look;
    const bw = L.bodyType === 'heavy' ? 1.18 : L.bodyType === 'slim' ? 0.9 : 1;
    this.body.add(this.pelvis);
    this.pelvis.position.y = 0.95;
    // pelvis / hips
    this.part(this.pelvis, rbox(0.34 * bw, 0.2, 0.22, 0.05), 'secondary', 0, 0, 0);
    this.part(this.pelvis, rbox(0.36 * bw, 0.05, 0.24, 0.02), 'accent', 0, 0.08, 0);
    // legs
    for (const [thigh, shin, side] of [[this.lThigh, this.lShin, 1], [this.rThigh, this.rShin, -1]] as const) {
      thigh.position.set(side * 0.1 * bw, -0.06, 0);
      this.pelvis.add(thigh);
      this.part(thigh, rbox(0.16 * bw, 0.44, 0.17, 0.05), 'primary', 0, -0.22, 0);
      this.part(thigh, rbox(0.17 * bw, 0.08, 0.18, 0.02), 'secondary', 0, -0.06, 0.005);
      shin.position.set(0, -0.44, 0);
      thigh.add(shin);
      this.part(shin, rbox(0.14 * bw, 0.42, 0.15, 0.04), 'primary', 0, -0.2, 0);
      this.part(shin, rbox(0.15 * bw, 0.12, 0.1, 0.03), 'secondary', 0, -0.04, 0.05); // knee pad
      this.part(shin, rbox(0.15 * bw, 0.13, 0.27, 0.04), 'secondary', 0, -0.42, 0.04); // boot
      this.part(shin, rbox(0.155 * bw, 0.02, 0.2, 0.01), 'accent', 0, -0.36, 0.04);
    }
    // spine / torso
    this.pelvis.add(this.spine);
    this.spine.position.y = 0.1;
    this.part(this.spine, rbox(0.3 * bw, 0.22, 0.2, 0.06), 'primary', 0, 0.11, 0);
    this.spine.add(this.chest);
    this.chest.position.y = 0.22;
    this.part(this.chest, rbox(0.42 * bw, 0.32, 0.25, 0.08), 'primary', 0, 0.14, 0);
    this.part(this.chest, rbox(0.36 * bw, 0.22, 0.06, 0.03), 'secondary', 0, 0.15, 0.12); // chest plate
    this.part(this.chest, rbox(0.06, 0.18, 0.02, 0.01), 'accent', 0, 0.15, 0.155);
    if (L.coat) {
      this.part(this.pelvis, rbox(0.4 * bw, 0.5, 0.06, 0.02), 'secondary', 0, -0.2, -0.12, 0.08);
      this.part(this.pelvis, rbox(0.12 * bw, 0.45, 0.05, 0.02), 'secondary', -0.15 * bw, -0.18, 0.1, -0.06);
      this.part(this.pelvis, rbox(0.12 * bw, 0.45, 0.05, 0.02), 'secondary', 0.15 * bw, -0.18, 0.1, -0.06);
    }
    // shoulders accessories
    if (L.shoulder === 'pads' || L.shoulder === 'armor') {
      const s = L.shoulder === 'armor' ? 1.35 : 1;
      this.part(this.chest, rbox(0.15 * s, 0.09 * s, 0.17 * s, 0.04), 'secondary', -0.25 * bw, 0.27, 0, 0, 0, 0.25);
      this.part(this.chest, rbox(0.15 * s, 0.09 * s, 0.17 * s, 0.04), 'secondary', 0.25 * bw, 0.27, 0, 0, 0, -0.25);
    } else if (L.shoulder === 'cape') {
      this.part(this.chest, rbox(0.46 * bw, 0.85, 0.03, 0.01), 'secondary', 0, -0.12, -0.15, 0.12);
      this.part(this.chest, rbox(0.47 * bw, 0.03, 0.04, 0.01), 'accent', 0, -0.53, -0.2, 0.12);
    } else if (L.shoulder === 'scarf') {
      this.part(this.chest, cyl(0.12, 0.14, 0.08, 12), 'accent', 0, 0.32, 0, 0, 0, 0, 1.2, 1, 1);
      this.part(this.chest, rbox(0.08, 0.35, 0.03, 0.01), 'secondary', 0.08, 0.12, -0.14, 0.1);
    }
    // back accessories
    switch (L.back) {
      case 'pack':
        this.part(this.chest, rbox(0.3, 0.34, 0.14, 0.05), 'secondary', 0, 0.1, -0.18);
        this.part(this.chest, rbox(0.2, 0.03, 0.02, 0.01), 'accent', 0, 0.2, -0.26);
        break;
      case 'tank':
        this.part(this.chest, cyl(0.07, 0.07, 0.4, 12), 'metal', -0.08, 0.1, -0.2);
        this.part(this.chest, cyl(0.07, 0.07, 0.4, 12), 'metal', 0.08, 0.1, -0.2);
        this.part(this.chest, cyl(0.072, 0.072, 0.03, 12), 'accent', -0.08, 0.2, -0.2);
        break;
      case 'wings':
        for (const s of [-1, 1]) {
          this.part(this.chest, rbox(0.04, 0.5, 0.18, 0.02), 'accent', s * 0.18, 0.15, -0.2, 0.2, 0, s * 0.6);
          this.part(this.chest, rbox(0.03, 0.4, 0.14, 0.02), 'secondary', s * 0.28, 0.05, -0.22, 0.3, 0, s * 0.9);
        }
        break;
      case 'quiver':
        this.part(this.chest, cyl(0.06, 0.05, 0.5, 10), 'secondary', 0.08, 0.1, -0.17, 0, 0, 0.35);
        for (let i = 0; i < 3; i++) this.part(this.chest, cyl(0.008, 0.008, 0.2, 5), 'accent', 0.16 + i * 0.02, 0.4, -0.17 + (i - 1) * 0.02, 0, 0, 0.35);
        break;
      case 'antenna':
        this.part(this.chest, rbox(0.22, 0.25, 0.1, 0.03), 'secondary', 0, 0.12, -0.17);
        this.part(this.chest, cyl(0.006, 0.006, 0.5, 5), 'metal', 0.08, 0.45, -0.19);
        this.part(this.chest, sph(0.025), 'accent', 0.08, 0.7, -0.19);
        break;
      case 'orb':
        this.part(this.chest, sph(0.09, 16, 12), 'accent', 0, 0.2, -0.3);
        this.part(this.chest, new THREE.TorusGeometry(0.13, 0.012, 6, 20), 'metal', 0, 0.2, -0.3, 0.3, 0, 0);
        break;
      default:
        break;
    }
    // neck & head
    this.chest.add(this.neck);
    this.neck.position.y = 0.3;
    this.part(this.neck, cyl(0.055, 0.065, 0.1), 'skin', 0, 0.04, 0);
    this.neck.add(this.head);
    this.head.position.y = 0.1;
    this.part(this.head, sph(0.12, 18, 14), 'skin', 0, 0.09, 0, 0, 0, 0, 0.92, 1.08, 1);
    // face details: eyes glow strip / nose
    this.part(this.head, rbox(0.11, 0.02, 0.02, 0.008), 'visor', 0, 0.11, 0.105);
    this.part(this.head, rbox(0.025, 0.04, 0.03, 0.01), 'skin', 0, 0.075, 0.115);
    // hair
    switch (L.hair) {
      case 'short':
        this.part(this.head, sph(0.125, 16, 10), 'hair', 0, 0.12, -0.01, -0.2, 0, 0, 0.95, 0.78, 1);
        break;
      case 'long':
        this.part(this.head, sph(0.128, 16, 10), 'hair', 0, 0.12, -0.012, -0.2, 0, 0, 0.97, 0.82, 1);
        this.part(this.head, rbox(0.22, 0.32, 0.08, 0.03), 'hair', 0, -0.03, -0.09);
        break;
      case 'mohawk':
        this.part(this.head, rbox(0.04, 0.09, 0.24, 0.02), 'hair', 0, 0.21, -0.01);
        break;
      case 'bun':
        this.part(this.head, sph(0.124, 16, 10), 'hair', 0, 0.12, -0.012, -0.2, 0, 0, 0.95, 0.8, 1);
        this.part(this.head, sph(0.06), 'hair', 0, 0.2, -0.1);
        break;
      case 'spiky':
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          this.part(this.head, new THREE.ConeGeometry(0.03, 0.12, 5), 'hair', Math.cos(a) * 0.07, 0.2, Math.sin(a) * 0.07 - 0.02, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
        }
        break;
      case 'braid':
        this.part(this.head, sph(0.126, 16, 10), 'hair', 0, 0.12, -0.012, -0.2, 0, 0, 0.96, 0.8, 1);
        for (let i = 0; i < 4; i++) this.part(this.head, sph(0.035), 'hair', 0, 0.02 - i * 0.07, -0.12 - i * 0.01);
        break;
      default:
        break;
    }
    switch (L.headgear) {
      case 'hood':
        this.part(this.head, sph(0.15, 16, 12, ), 'secondary', 0, 0.1, -0.02, 0, 0, 0, 1, 1.05, 1.08);
        this.part(this.head, rbox(0.2, 0.05, 0.05, 0.02), 'accent', 0, 0.2, 0.08);
        break;
      case 'helmet':
        this.part(this.head, sph(0.14, 16, 12), 'secondary', 0, 0.13, 0, 0, 0, 0, 1, 0.9, 1.05);
        this.part(this.head, rbox(0.22, 0.05, 0.08, 0.02), 'visor', 0, 0.1, 0.1);
        break;
      case 'visor':
        this.part(this.head, rbox(0.25, 0.06, 0.12, 0.03), 'visor', 0, 0.11, 0.07);
        this.part(this.head, rbox(0.27, 0.015, 0.13, 0.005), 'accent', 0, 0.145, 0.07);
        break;
      case 'cap':
        this.part(this.head, sph(0.128, 16, 8), 'secondary', 0, 0.14, 0, 0, 0, 0, 1, 0.6, 1);
        this.part(this.head, rbox(0.18, 0.015, 0.1, 0.005), 'secondary', 0, 0.16, 0.12);
        break;
      case 'mask':
        this.part(this.head, rbox(0.2, 0.09, 0.08, 0.03), 'secondary', 0, 0.04, 0.085);
        this.part(this.head, rbox(0.02, 0.05, 0.02, 0.005), 'accent', 0.07, 0.04, 0.125);
        this.part(this.head, rbox(0.02, 0.05, 0.02, 0.005), 'accent', -0.07, 0.04, 0.125);
        break;
      case 'horns':
        this.part(this.head, new THREE.ConeGeometry(0.025, 0.15, 6), 'accent', 0.08, 0.24, 0, 0, 0, -0.5);
        this.part(this.head, new THREE.ConeGeometry(0.025, 0.15, 6), 'accent', -0.08, 0.24, 0, 0, 0, 0.5);
        break;
      case 'goggles':
        this.part(this.head, cyl(0.035, 0.035, 0.03, 12), 'visor', 0.045, 0.12, 0.11, Math.PI / 2);
        this.part(this.head, cyl(0.035, 0.035, 0.03, 12), 'visor', -0.045, 0.12, 0.11, Math.PI / 2);
        this.part(this.head, rbox(0.25, 0.025, 0.2, 0.01), 'secondary', 0, 0.12, 0.01);
        break;
      case 'halo':
        this.part(this.head, new THREE.TorusGeometry(0.13, 0.01, 6, 28), 'accent', 0, 0.3, 0, Math.PI / 2);
        break;
      default:
        break;
    }
    // arms
    for (const [upper, fore, side] of [[this.lUpper, this.lFore, 1], [this.rUpper, this.rFore, -1]] as const) {
      upper.position.set(side * 0.27 * bw, 0.25, 0);
      this.chest.add(upper);
      this.part(upper, rbox(0.12 * bw, 0.3, 0.12, 0.04), 'primary', 0, -0.15, 0);
      fore.position.set(0, -0.3, 0);
      upper.add(fore);
      this.part(fore, rbox(0.1 * bw, 0.27, 0.1, 0.035), 'secondary', 0, -0.13, 0);
      this.part(fore, rbox(0.105 * bw, 0.03, 0.105, 0.01), 'accent', 0, -0.2, 0);
      this.part(fore, rbox(0.085, 0.1, 0.09, 0.03), 'skin', 0, -0.31, 0); // hand
    }
    this.rFore.add(this.rHand);
    this.rHand.position.set(0, -0.32, 0.02);
    this.root.scale.setScalar(L.build);
  }

  /** Attach a third-person weapon model to the right hand. */
  setWeapon(def: WeaponDef | null, skin = 0, knifeStyle = 0) {
    const id = def ? def.id + ':' + skin : '';
    if (id === this.weaponId) return;
    this.weaponId = id;
    if (this.weapon) {
      this.rHand.remove(this.weapon.group);
      this.weapon.dispose();
      this.weapon = null;
    }
    if (!def) return;
    this.weapon = def.category === 'melee' ? buildKnifeModel(knifeStyle, this.look.accent, true) : buildWeaponModel(def.model, skin, true);
    // hand points down along -Y of forearm; rotate gun so barrel points forward (-Z body space is facing +Z of model?)
    this.weapon.group.rotation.set(Math.PI / 2, Math.PI, 0);
    this.weapon.group.position.set(0, -0.02, 0);
    this.rHand.add(this.weapon.group);
  }

  get headWorld(): THREE.Vector3 {
    return this.head.getWorldPosition(new THREE.Vector3());
  }

  muzzleWorld(out: THREE.Vector3): THREE.Vector3 {
    if (this.weapon) return this.weapon.muzzle.getWorldPosition(out);
    return this.rHand.getWorldPosition(out);
  }

  playFire() {
    this.fireKick = 1;
  }

  die() {
    if (this.deathT < 0) this.deathT = 0;
  }

  revive() {
    this.deathT = -1;
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.root.visible = true;
  }

  get isDeadAnimDone() {
    return this.deathT >= 1;
  }

  setPose(pos: THREE.Vector3, yaw: number, dt: number, s: CharAnimState) {
    this.root.position.copy(pos);
    this.updateLod();
    this.yaw = dampAngle(this.yaw, yaw, 25, dt);
    // model faces +Z by construction; game yaw 0 faces -Z → add PI
    this.root.rotation.y = this.yaw + Math.PI;
    this.animate(dt, s);
  }

  private animate(dt: number, s: CharAnimState) {
    const crouchTarget = s.crouch ? 1 : 0;
    this.crouchT = damp(this.crouchT, crouchTarget, 12, dt);
    this.aimPitch = damp(this.aimPitch, clamp(s.pitch, -1.2, 1.2), 15, dt);
    this.fireKick = damp(this.fireKick, 0, 18, dt);
    this.plantT = damp(this.plantT, s.planting ? 1 : 0, 6, dt);
    const speed01 = clamp(s.speed / 6.75, 0, 1.2);
    this.walkAmp = damp(this.walkAmp, s.grounded ? speed01 : 0, 10, dt);
    this.airT = damp(this.airT, s.grounded ? 0 : 1, 8, dt);
    this.phase += dt * (5 + speed01 * 6) * (s.walking ? 0.8 : 1);

    if (this.deathT >= 0) {
      this.deathT = Math.min(1, this.deathT + dt / 0.75);
      const t = this.deathT;
      const e = 1 - Math.pow(1 - t, 3);
      this.body.rotation.x = -e * 1.45;
      this.body.position.y = -e * 0.15;
      this.body.position.z = -e * 0.35;
      this.pelvis.position.y = 0.95 - e * 0.5;
      this.lThigh.rotation.x = -e * 0.9;
      this.rThigh.rotation.x = -e * 0.5;
      this.lShin.rotation.x = e * 1.2;
      this.rShin.rotation.x = e * 0.8;
      this.lUpper.rotation.set(-e * 2.5, 0, e * 0.6);
      this.rUpper.rotation.set(-e * 2.2, 0, -e * 0.6);
      this.head.rotation.x = e * 0.4;
      return;
    }

    const c = this.crouchT;
    const p = this.phase;
    const a = this.walkAmp * (1 - c * 0.5);
    // moving direction: legs swing in that direction (strafe adds sideways component)
    const fwd = Math.cos(s.moveYaw);
    const side = Math.sin(s.moveYaw);
    const swing = Math.sin(p) * 0.65 * a;
    const kneeL = Math.max(0, Math.sin(p + 1.3)) * 1.1 * a;
    const kneeR = Math.max(0, Math.sin(p + Math.PI + 1.3)) * 1.1 * a;
    // crouch posture
    this.pelvis.position.y = 0.95 - c * 0.38 - Math.abs(Math.cos(p)) * 0.035 * a + this.airT * 0.05 - this.plantT * 0.35;
    this.lThigh.rotation.set(swing * fwd - c * 1.1 - this.airT * 0.5 - this.plantT * 1.3, 0, -swing * side * 0.6 + 0.04);
    this.rThigh.rotation.set(-swing * fwd - c * 0.7 - this.airT * 0.2 - this.plantT * 0.2, 0, swing * side * 0.6 - 0.04);
    this.lShin.rotation.x = kneeL + c * 1.9 + this.airT * 0.8 + this.plantT * 2.2;
    this.rShin.rotation.x = kneeR + c * 1.2 + this.airT * 0.3 + this.plantT * 1.6;
    this.spine.rotation.set(c * 0.25 + a * 0.08 + this.plantT * 0.4, 0, Math.sin(p) * 0.03 * a);
    // upper body aims: chest pitch follows aim
    this.chest.rotation.set(-this.aimPitch * 0.45, -0.18, 0);
    this.neck.rotation.set(-this.aimPitch * 0.35, 0.18, 0);
    // arms hold weapon (rifle pose)
    const kick = this.fireKick * 0.15;
    this.rUpper.rotation.set(-1.15 - this.aimPitch * 0.4 + kick, 0, 0.22);
    this.rFore.rotation.set(-0.5 - kick * 0.5, 0, 0.15);
    this.lUpper.rotation.set(-1.25 - this.aimPitch * 0.4 + kick, 0, -0.62);
    this.lFore.rotation.set(-0.45, 0, -0.55);
    if (this.plantT > 0.5) {
      this.rUpper.rotation.x = -0.6;
      this.lUpper.rotation.x = -0.7;
    }
    this.body.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
  }

  setVisible(v: boolean) {
    this.root.visible = v;
  }

  /** Temporarily tint (e.g. revealed enemies, hit flash). */
  setHighlight(on: boolean, color: THREE.ColorRepresentation = 0xff3355) {
    this.mats.primary.emissive.set(on ? color : 0x000000);
    this.mats.primary.emissiveIntensity = on ? 0.6 : 0;
  }

  dispose() {
    this.weapon?.dispose();
    for (const m of [...this.meshes, ...this.lodMeshes]) m.geometry.dispose();
    for (const m of Object.values(this.mats)) {
      unregisterMaterial(m);
      m.dispose();
    }
    void this.outline;
  }
}
