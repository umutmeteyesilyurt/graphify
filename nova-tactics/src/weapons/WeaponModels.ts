import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ModelSpec } from './types';
import { weaponMaterials, SKINS, type WeaponMaterials } from './Skins';
import { worldUV } from '../render/geom';
import { registerMaterial, unregisterMaterial } from '../render/Materials';

export interface WeaponModel {
  group: THREE.Group;
  mag: THREE.Object3D | null;
  slide: THREE.Object3D | null;
  spin: THREE.Object3D | null;
  muzzle: THREE.Object3D;
  leftHand: THREE.Vector3;
  rightHand: THREE.Vector3;
  sightHeight: number; // y of the sight line (for ADS alignment)
  length: number;
  dispose(): void;
}

type MatKey = keyof WeaponMaterials;
type Cat = 'static' | 'mag' | 'slide' | 'spin';

class PartCollector {
  parts: Record<Cat, Map<MatKey, THREE.BufferGeometry[]>> = { static: new Map(), mag: new Map(), slide: new Map(), spin: new Map() };
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  add(cat: Cat, mat: MatKey, geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(1, 1, 1));
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    g.applyMatrix4(this.m);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    worldUV(g, 3.5);
    let list = this.parts[cat].get(mat);
    if (!list) this.parts[cat].set(mat, (list = []));
    list.push(g);
  }

  box(cat: Cat, mat: MatKey, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, r = 0.004) {
    const rad = Math.min(r, sx / 2.01, sy / 2.01, sz / 2.01);
    const g = rad > 0.0005 ? new RoundedBoxGeometry(sx, sy, sz, 2, rad) : new THREE.BoxGeometry(sx, sy, sz);
    this.add(cat, mat, g, x, y, z, rx, ry, rz);
  }

  /** Cylinder along Z axis. */
  cylZ(cat: Cat, mat: MatKey, r0: number, r1: number, len: number, x: number, y: number, z: number, seg = 14) {
    const g = new THREE.CylinderGeometry(r0, r1, len, seg);
    g.rotateX(Math.PI / 2);
    this.add(cat, mat, g, x, y, z);
  }

  build(mats: WeaponMaterials, cat: Cat): THREE.Group | null {
    const map = this.parts[cat];
    if (map.size === 0) return null;
    const g = new THREE.Group();
    for (const [k, list] of map) {
      const merged = mergeGeometries(list, false);
      list.forEach((x) => x.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mats[k]);
      mesh.castShadow = true;
      g.add(mesh);
    }
    return g;
  }
}

/** Builds a weapon model procedurally from a spec. Barrel points to -Z, origin at the trigger hand. */
export function buildWeaponModel(spec: ModelSpec, skinIndex = 0, world = false): WeaponModel {
  const mats = weaponMaterials(skinIndex, world);
  const P = new PartCollector();
  const L = spec.bodyLen, H = spec.bodyH, W = spec.bodyW;
  const front = -L * 0.62;
  const rear = L * 0.38;
  const cz = (front + rear) / 2;
  const bodyY = H * 0.35;
  let sightHeight = bodyY + H * 0.5 + 0.012;
  const leftHand = new THREE.Vector3(0, -0.01, front + 0.04);
  const ex = new Set(spec.extras ?? []);

  if (spec.kind === 'pistol') {
    // frame
    P.box('static', 'body2', W * 0.92, H * 0.45, L * 0.85, 0, bodyY - H * 0.3, cz - L * 0.05, 0, 0, 0, 0.006);
    // slide (moves)
    P.box('slide', 'body', W, H * 0.55, L, 0, bodyY + H * 0.12, cz, 0, 0, 0, 0.007);
    for (let i = 0; i < 5; i++) P.box('slide', 'metal', W * 1.02, H * 0.35, 0.004, 0, bodyY + H * 0.12, rear - 0.012 - i * 0.008);
    P.box('slide', 'accent', W * 0.2, 0.004, L * 0.55, 0, bodyY + H * 0.4, cz - L * 0.1);
    // sights
    P.box('slide', 'metal', 0.006, 0.01, 0.006, 0, bodyY + H * 0.43, front + 0.012);
    P.box('slide', 'metal', W * 0.8, 0.01, 0.008, 0, bodyY + H * 0.43, rear - 0.01);
    sightHeight = bodyY + H * 0.43 + 0.006;
    // barrel tip
    P.cylZ('static', 'metal', spec.barrelR, spec.barrelR, spec.barrelLen + 0.01, 0, bodyY + H * 0.1, front - spec.barrelLen / 2 + 0.005);
    // trigger guard
    P.box('static', 'body2', W * 0.5, 0.008, 0.05, 0, bodyY - H * 0.75, -0.035);
    P.box('static', 'body2', W * 0.5, H * 0.35, 0.008, 0, bodyY - H * 0.6, -0.06);
    P.box('static', 'metal', 0.006, 0.022, 0.008, 0, bodyY - H * 0.55, -0.03, 0.3);
    // grip
    P.box('static', 'grip', W * 0.95, 0.105, 0.05, 0, bodyY - H * 0.55 - 0.05, 0.012, -0.22);
    for (let i = 0; i < 4; i++) P.box('static', 'body2', W * 0.97, 0.004, 0.051, 0, bodyY - H * 0.55 - 0.02 - i * 0.022, 0.012 + i * 0.005, -0.22);
    // mag base (moves with mag)
    P.box('mag', 'metal', W * 0.85, 0.11, 0.038, 0, bodyY - H * 0.55 - 0.06, 0.015, -0.22);
    P.box('mag', 'body2', W * 1.05, 0.012, 0.055, 0, bodyY - H * 0.55 - 0.115, 0.03, -0.22);
    leftHand.set(-0.01, bodyY - H * 0.55 - 0.05, 0.012);
  } else {
    // receiver
    P.box('static', 'body', W, H, L, 0, bodyY, cz, 0, 0, 0, 0.008);
    P.box('static', 'body2', W * 1.04, H * 0.3, L * 0.7, 0, bodyY - H * 0.45, cz + L * 0.05, 0, 0, 0, 0.005);
    // top rail
    if (spec.scope !== 'none' || spec.kind !== 'shotgun') {
      P.box('static', 'metal', W * 0.55, 0.01, L * 0.6, 0, bodyY + H * 0.5 + 0.005, cz - L * 0.05, 0, 0, 0, 0.002);
      for (let i = 0; i < 10; i++) P.box('static', 'metal', W * 0.6, 0.006, 0.006, 0, bodyY + H * 0.5 + 0.012, cz + L * 0.22 - i * L * 0.06, 0, 0, 0, 0.001);
    }
    // ejection port + charging handle
    P.box('static', 'metal', 0.004, H * 0.35, L * 0.18, W / 2 + 0.002, bodyY + H * 0.1, cz + L * 0.05);
    P.box('slide', 'metal', 0.03, 0.012, 0.018, W / 2 + 0.015, bodyY + H * 0.2, cz + L * 0.12, 0, 0, 0, 0.003);
    // accent glow strips (placement varies by weapon class for distinct silhouettes)
    const stripLen = spec.kind === 'smg' ? L * 0.3 : spec.kind === 'lmg' ? L * 0.25 : L * 0.38;
    const stripZ = spec.kind === 'smg' ? cz - L * 0.2 : spec.kind === 'sniper' ? cz + L * 0.15 : cz + L * 0.05;
    const stripY = spec.kind === 'shotgun' ? bodyY + H * 0.25 : bodyY - H * 0.15;
    P.box('static', 'accent', 0.003, 0.005, stripLen, W / 2 + 0.0015, stripY, stripZ);
    P.box('static', 'accent', 0.003, 0.005, stripLen, -W / 2 - 0.0015, stripY, stripZ);
    // lower receiver / magwell + trigger guard
    const magZ0 = -(spec.mag.at ?? 0.16) * L - 0.02;
    if (spec.mag.type !== 'tube' && spec.mag.type !== 'none') P.box('static', 'body2', W * 1.06, H * 0.4, 0.075, 0, bodyY - H * 0.55, magZ0, 0, 0, 0, 0.006);
    P.box('static', 'body2', W * 0.5, 0.008, 0.065, 0, bodyY - H * 0.95, -0.025);
    P.box('static', 'body2', W * 0.5, H * 0.45, 0.008, 0, bodyY - H * 0.75, -0.06);
    // panel lines on the receiver
    for (let i = 0; i < 3; i++) P.box('static', 'body2', W * 1.01, 0.003, 0.003, 0, bodyY + H * (0.3 - i * 0.18), cz - L * 0.3);
    switch (spec.kind) {
      case 'rifle':
        P.cylZ('static', 'metal', 0.007, 0.007, 0.03, W / 2 + 0.006, bodyY + H * 0.15, cz + L * 0.2, 10); // forward assist
        P.box('static', 'body2', W * 0.3, H * 0.25, L * 0.25, -W / 2 - 0.004, bodyY + H * 0.05, cz, 0, 0, 0, 0.004); // side plate
        break;
      case 'smg': {
        const fz = front - spec.barrelLen * 0.3;
        P.box('static', 'grip', W * 0.7, 0.075, 0.032, 0, bodyY - H * 0.5 - 0.035, fz, 0.15, 0, 0, 0.008); // vertical foregrip
        P.box('static', 'body2', W * 1.1, H * 0.2, L * 0.4, 0, bodyY + H * 0.45, cz, 0, 0, 0, 0.006); // top shroud
        break;
      }
      case 'shotgun':
        P.box('static', 'grip', 0.004, H * 0.35, L * 0.22, W / 2 + 0.002, bodyY - H * 0.1, cz + L * 0.05); // shell port
        for (let i = 0; i < 6; i++) P.box('static', 'body2', W * 0.6, 0.012, 0.025, 0, bodyY + H * 0.12 + spec.barrelR + 0.006, front - 0.04 - i * spec.barrelLen * 0.14, 0, 0, 0, 0.003); // heat shield
        break;
      case 'sniper':
        P.box('static', 'metal', 0.05, 0.008, 0.008, W / 2 + 0.025, bodyY + H * 0.25, cz + L * 0.22, 0, 0, -0.5, 0.003); // bolt handle
        P.box('static', 'accent', 0.016, 0.016, 0.016, W / 2 + 0.048, bodyY + H * 0.12, cz + L * 0.22, 0, 0, 0, 0.007); // bolt knob
        P.box('static', 'body2', W * 0.8, 0.025, 0.14, 0, bodyY + H * 0.4, rear + 0.1, 0, 0, 0, 0.008); // cheek riser
        break;
      case 'lmg':
        P.box('static', 'body2', W * 1.15, H * 0.3, L * 0.4, 0, bodyY + H * 0.55, cz + L * 0.05, 0, 0, 0, 0.008); // feed cover
        P.cylZ('static', 'metal', 0.008, 0.008, W * 1.2, 0, bodyY + H * 0.55, cz + L * 0.25, 8); // hinge
        for (let i = 0; i < 5; i++) P.box('static', 'accent', 0.012, 0.016, 0.008, -W / 2 - 0.008, bodyY + H * 0.2, cz - L * 0.05 + i * 0.012); // belt rounds
        break;
      default:
        break;
    }

    // barrel
    const barrelY = bodyY + H * 0.12;
    const bz = front - spec.barrelLen / 2;
    if (ex.has('twinbarrel')) {
      P.cylZ('static', 'metal', spec.barrelR, spec.barrelR, spec.barrelLen, 0, barrelY + spec.barrelR * 1.1, bz);
      P.cylZ('static', 'metal', spec.barrelR, spec.barrelR, spec.barrelLen, 0, barrelY - spec.barrelR * 1.1, bz);
    } else if (ex.has('spin')) {
      // rotating barrel cluster
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        P.cylZ('spin', 'metal', spec.barrelR * 0.55, spec.barrelR * 0.55, spec.barrelLen, Math.cos(a) * spec.barrelR * 1.6, Math.sin(a) * spec.barrelR * 1.6, bz);
      }
      P.cylZ('spin', 'body2', spec.barrelR * 2.6, spec.barrelR * 2.6, 0.02, 0, 0, front - spec.barrelLen * 0.3);
      P.cylZ('spin', 'body2', spec.barrelR * 2.6, spec.barrelR * 2.6, 0.02, 0, 0, front - spec.barrelLen * 0.85);
      P.cylZ('spin', 'accent', spec.barrelR * 2.65, spec.barrelR * 2.65, 0.006, 0, 0, front - spec.barrelLen * 0.6);
    } else {
      P.cylZ('static', 'metal', spec.barrelR, spec.barrelR, spec.barrelLen, 0, barrelY, bz);
    }

    // handguard
    const hgLen = spec.barrelLen * (spec.kind === 'smg' ? 0.55 : 0.62);
    const hgZ = front - hgLen / 2 + 0.01;
    switch (spec.handguard) {
      case 'rail':
        P.box('static', 'body2', W * 0.95, H * 0.75, hgLen, 0, barrelY - 0.004, hgZ, 0, 0, 0, 0.006);
        for (let i = 0; i < 6; i++) {
          P.box('static', 'metal', W * 1.0, 0.004, hgLen * 0.9, 0, barrelY - H * 0.36 + i * H * 0.14, hgZ);
        }
        break;
      case 'slim':
        P.box('static', 'body', W * 0.8, H * 0.6, hgLen, 0, barrelY, hgZ, 0, 0, 0, 0.01);
        break;
      case 'heavy':
        P.box('static', 'body2', W * 1.2, H * 0.95, hgLen, 0, barrelY - 0.005, hgZ, 0, 0, 0, 0.01);
        for (let i = 0; i < 5; i++) P.box('static', 'accent', W * 1.22, 0.004, 0.01, 0, barrelY + H * 0.2, hgZ - hgLen * 0.4 + i * hgLen * 0.2);
        break;
      case 'pump':
        P.box('slide', 'grip', W * 1.05, H * 0.6, hgLen * 0.55, 0, barrelY - H * 0.35, hgZ, 0, 0, 0, 0.012);
        for (let i = 0; i < 6; i++) P.box('slide', 'body2', W * 1.08, H * 0.62, 0.006, 0, barrelY - H * 0.35, hgZ - hgLen * 0.22 + i * hgLen * 0.09);
        break;
      case 'vented':
        P.cylZ('static', 'body2', spec.barrelR * 2.4, spec.barrelR * 2.4, hgLen, 0, barrelY, hgZ, 10);
        for (let i = 0; i < 7; i++) P.box('static', 'metal', W * 1.05, 0.012, 0.012, 0, barrelY, hgZ - hgLen * 0.42 + i * hgLen * 0.14);
        break;
      default:
        break;
    }
    leftHand.set(0, barrelY - H * 0.55, hgZ + (spec.handguard === 'pump' ? 0 : hgLen * 0.1));
    if (spec.kind === 'lmg') leftHand.set(0, barrelY - H * 0.6, front + 0.02);

    // muzzle device
    const mz = front - spec.barrelLen;
    switch (spec.muzzle) {
      case 'brake':
        P.box('static', 'metal', spec.barrelR * 3, spec.barrelR * 2.6, 0.05, 0, barrelY, mz - 0.02, 0, 0, 0, 0.004);
        P.box('static', 'body2', spec.barrelR * 3.2, 0.004, 0.01, 0, barrelY + spec.barrelR * 0.6, mz - 0.02);
        break;
      case 'suppressor':
        P.cylZ('static', 'body2', spec.barrelR * 2.4, spec.barrelR * 2.4, 0.16, 0, barrelY, mz - 0.075, 16);
        P.cylZ('static', 'accent', spec.barrelR * 2.45, spec.barrelR * 2.45, 0.006, 0, barrelY, mz - 0.03, 16);
        P.cylZ('static', 'accent', spec.barrelR * 2.45, spec.barrelR * 2.45, 0.006, 0, barrelY, mz - 0.12, 16);
        break;
      case 'flash':
        P.cylZ('static', 'metal', spec.barrelR * 1.6, spec.barrelR * 1.3, 0.05, 0, barrelY, mz - 0.02, 6);
        break;
      case 'wide':
        P.cylZ('static', 'metal', spec.barrelR * 1.5, spec.barrelR * 1.25, 0.04, 0, barrelY, mz - 0.01, 12);
        break;
      case 'shroud':
        P.cylZ('static', 'body2', spec.barrelR * 3, spec.barrelR * 3, spec.barrelLen * 0.4, 0, barrelY, front - spec.barrelLen * 0.75, 8);
        break;
      default:
        break;
    }

    // pistol grip
    P.box('static', 'grip', W * 0.85, 0.1, 0.042, 0, bodyY - H * 0.55 - 0.04, 0.02, -0.3, 0, 0, 0.008);
    P.box('static', 'body2', W * 0.45, 0.006, 0.06, 0, bodyY - H * 0.62, -0.03);
    P.box('static', 'metal', 0.006, 0.02, 0.006, 0, bodyY - H * 0.55, -0.025, 0.3);

    // magazine
    const magZ = -(spec.mag.at ?? 0.16) * L * 1.0 - 0.02;
    const magTop = bodyY - H * 0.5;
    switch (spec.mag.type) {
      case 'straight':
        P.box('mag', 'metal', W * 0.7, spec.mag.len, 0.035, 0, magTop - spec.mag.len / 2, magZ, spec.mag.angle ?? 0.05, 0, 0, 0.004);
        P.box('mag', 'accent', W * 0.72, 0.004, 0.02, 0, magTop - spec.mag.len * 0.7, magZ);
        break;
      case 'curved': {
        const segs = 4;
        for (let i = 0; i < segs; i++) {
          const a = (spec.mag.angle ?? 0.25) * (i / segs);
          const y = magTop - (spec.mag.len / segs) * (i + 0.5);
          const z = magZ - Math.sin(a) * (spec.mag.len / segs) * (i + 0.5) * 1.2;
          P.box('mag', i % 2 ? 'body2' : 'metal', W * 0.72, spec.mag.len / segs + 0.003, 0.042, 0, y, z, a, 0, 0, 0.004);
        }
        break;
      }
      case 'drum':
        P.cylZ('mag', 'body2', spec.mag.len, spec.mag.len, W * 1.6, 0, magTop - spec.mag.len * 0.9, magZ, 20);
        P.add('mag', 'accent', new THREE.TorusGeometry(spec.mag.len * 0.7, 0.003, 6, 24), 0, magTop - spec.mag.len * 0.9, magZ);
        P.box('mag', 'metal', W * 0.6, 0.04, 0.04, 0, magTop - 0.015, magZ);
        break;
      case 'box':
        P.box('mag', 'body2', W * 1.8, spec.mag.len, 0.09, -W * 0.3, magTop - spec.mag.len / 2, magZ, 0, 0, 0, 0.008);
        P.box('mag', 'accent', W * 1.82, 0.006, 0.07, -W * 0.3, magTop - spec.mag.len * 0.5, magZ);
        break;
      case 'tube':
        P.cylZ('mag', 'metal', spec.barrelR * 1.3, spec.barrelR * 1.3, spec.barrelLen * 0.7, 0, barrelY - spec.barrelR * 2.8, front - spec.barrelLen * 0.35);
        break;
      case 'cylinder':
        P.cylZ('mag', 'metal', 0.028, 0.028, 0.05, 0, bodyY, front + 0.04, 8);
        break;
      default:
        break;
    }

    // stock
    switch (spec.stock) {
      case 'solid':
        P.box('static', 'body', W * 0.9, H * 1.1, 0.22, 0, bodyY - H * 0.15, rear + 0.1, 0.06, 0, 0, 0.012);
        P.box('static', 'grip', W * 1.0, H * 1.25, 0.02, 0, bodyY - H * 0.2, rear + 0.215, 0.06, 0, 0, 0.006);
        break;
      case 'skeleton':
        P.box('static', 'metal', W * 0.5, 0.012, 0.22, 0, bodyY + H * 0.2, rear + 0.1);
        P.box('static', 'metal', W * 0.5, 0.012, 0.24, 0, bodyY - H * 0.45, rear + 0.1, -0.12);
        P.box('static', 'grip', W * 0.9, H * 1.2, 0.02, 0, bodyY - H * 0.15, rear + 0.215, 0, 0, 0, 0.005);
        break;
      case 'folding':
        P.box('static', 'metal', W * 0.4, 0.01, 0.16, 0, bodyY, rear + 0.07);
        P.box('static', 'grip', W * 0.8, H * 0.8, 0.015, 0, bodyY - H * 0.1, rear + 0.15, 0, 0, 0, 0.004);
        break;
      case 'thumbhole':
        P.box('static', 'body', W * 0.9, H * 0.4, 0.26, 0, bodyY + H * 0.25, rear + 0.12, 0, 0, 0, 0.01);
        P.box('static', 'body', W * 0.9, H * 0.4, 0.26, 0, bodyY - H * 0.65, rear + 0.12, -0.1, 0, 0, 0.01);
        P.box('static', 'grip', W * 1.0, H * 1.5, 0.025, 0, bodyY - H * 0.2, rear + 0.25, 0, 0, 0, 0.006);
        break;
      case 'bullpup':
        P.box('static', 'body', W * 1.0, H * 1.2, 0.18, 0, bodyY - H * 0.1, rear + 0.08, 0, 0, 0, 0.012);
        P.box('static', 'grip', W * 1.05, H * 1.3, 0.02, 0, bodyY - H * 0.1, rear + 0.175, 0, 0, 0, 0.006);
        break;
      default:
        break;
    }

    // optics
    const topY = bodyY + H * 0.5 + 0.012;
    switch (spec.scope) {
      case 'reddot':
        P.box('static', 'metal', W * 0.7, 0.012, 0.04, 0, topY + 0.006, cz - L * 0.05, 0, 0, 0, 0.002);
        P.box('static', 'body2', W * 0.8, 0.035, 0.008, 0, topY + 0.03, cz - L * 0.05 - 0.016, 0, 0, 0, 0.003);
        P.box('static', 'body2', W * 0.8, 0.035, 0.008, 0, topY + 0.03, cz - L * 0.05 + 0.016, 0, 0, 0, 0.003);
        P.box('static', 'lens', W * 0.65, 0.028, 0.002, 0, topY + 0.03, cz - L * 0.05 - 0.016);
        sightHeight = topY + 0.03;
        break;
      case 'holo':
        P.box('static', 'body2', W * 1.1, 0.03, 0.07, 0, topY + 0.012, cz - L * 0.02, 0, 0, 0, 0.005);
        P.box('static', 'body2', 0.006, 0.045, 0.06, W * 0.52, topY + 0.045, cz - L * 0.02);
        P.box('static', 'body2', 0.006, 0.045, 0.06, -W * 0.52, topY + 0.045, cz - L * 0.02);
        P.box('static', 'body2', W * 1.1, 0.006, 0.06, 0, topY + 0.07, cz - L * 0.02);
        P.box('static', 'lens', W * 0.98, 0.04, 0.002, 0, topY + 0.046, cz - L * 0.02 - 0.025);
        sightHeight = topY + 0.046;
        break;
      case 'x2':
        P.cylZ('static', 'body2', 0.018, 0.018, 0.13, 0, topY + 0.035, cz - L * 0.02, 16);
        P.cylZ('static', 'metal', 0.022, 0.02, 0.03, 0, topY + 0.035, cz - L * 0.02 - 0.07, 16);
        P.box('static', 'metal', 0.012, 0.03, 0.02, 0, topY + 0.012, cz - L * 0.02 + 0.04);
        P.box('static', 'metal', 0.012, 0.03, 0.02, 0, topY + 0.012, cz - L * 0.02 - 0.04);
        P.box('static', 'accent', 0.002, 0.006, 0.08, 0.019, topY + 0.035, cz - L * 0.02);
        sightHeight = topY + 0.035;
        break;
      case 'sniper':
        P.cylZ('static', 'body2', 0.022, 0.022, 0.26, 0, topY + 0.045, cz - L * 0.02, 18);
        P.cylZ('static', 'metal', 0.032, 0.024, 0.07, 0, topY + 0.045, cz - L * 0.02 - 0.15, 18);
        P.cylZ('static', 'metal', 0.026, 0.022, 0.05, 0, topY + 0.045, cz - L * 0.02 + 0.14, 18);
        P.box('static', 'metal', 0.02, 0.02, 0.02, 0.025, topY + 0.045, cz - L * 0.02);
        P.box('static', 'metal', 0.02, 0.02, 0.02, 0, topY + 0.07, cz - L * 0.02);
        P.box('static', 'metal', 0.014, 0.04, 0.025, 0, topY + 0.015, cz - L * 0.02 + 0.07);
        P.box('static', 'metal', 0.014, 0.04, 0.025, 0, topY + 0.015, cz - L * 0.02 - 0.07);
        P.cylZ('static', 'accent', 0.0225, 0.0225, 0.005, 0, topY + 0.045, cz - L * 0.02 + 0.05, 18);
        sightHeight = topY + 0.045;
        break;
      default:
        P.box('static', 'metal', 0.006, 0.02, 0.006, 0, topY + 0.008, front - spec.barrelLen * 0.9);
        P.box('static', 'metal', W * 0.6, 0.016, 0.008, 0, topY + 0.006, rear - 0.03);
        sightHeight = topY + 0.014;
        break;
    }

    // extras
    if (ex.has('bipod')) {
      P.box('static', 'metal', 0.008, 0.16, 0.008, 0.02, barrelY - 0.09, front - spec.barrelLen * 0.8, 0.5, 0, 0.15);
      P.box('static', 'metal', 0.008, 0.16, 0.008, -0.02, barrelY - 0.09, front - spec.barrelLen * 0.8, 0.5, 0, -0.15);
    }
    if (ex.has('carry')) {
      P.box('static', 'body2', W * 0.5, 0.012, L * 0.4, 0, topY + 0.045, cz, 0, 0, 0, 0.004);
      P.box('static', 'body2', W * 0.5, 0.045, 0.012, 0, topY + 0.022, cz - L * 0.18);
      P.box('static', 'body2', W * 0.5, 0.045, 0.012, 0, topY + 0.022, cz + L * 0.18);
    }
    if (ex.has('heatsink')) {
      for (let i = 0; i < 8; i++) P.box('static', 'metal', W * 1.3, H * 0.9, 0.005, 0, bodyY, front + 0.02 + i * 0.012);
      P.box('static', 'accent', W * 1.32, 0.006, 0.1, 0, bodyY + H * 0.3, front + 0.06);
    }
    if (ex.has('fins')) {
      for (let i = 0; i < 4; i++) P.box('static', 'body2', 0.003, H * 0.5, 0.05, W / 2 + 0.002, bodyY - H * 0.05, cz - L * 0.25 + i * 0.016);
    }
    if (ex.has('laser')) {
      P.box('static', 'body2', 0.02, 0.02, 0.05, W * 0.6 + 0.01, barrelY - 0.01, front - 0.04, 0, 0, 0, 0.004);
      P.box('static', 'accent', 0.006, 0.006, 0.002, W * 0.6 + 0.01, barrelY - 0.01, front - 0.066);
    }
    if (ex.has('coil')) {
      for (let i = 0; i < 6; i++) {
        P.add('static', 'accent', new THREE.TorusGeometry(spec.barrelR * 2.2, 0.0025, 6, 16), 0, barrelY, front - spec.barrelLen * 0.2 - i * spec.barrelLen * 0.1);
      }
    }
    if (ex.has('shell')) {
      for (let i = 0; i < 4; i++) P.cylZ('static', 'accent', 0.008, 0.008, 0.04, W / 2 + 0.01, bodyY - 0.01 - i * 0.017, rear - 0.05, 8);
    }
    if (ex.has('drumguard')) {
      P.box('static', 'metal', W * 1.9, 0.01, 0.1, -W * 0.3, bodyY - H * 0.55, -(spec.mag.at ?? 0.16) * L - 0.02);
    }
  }

  const group = new THREE.Group();
  const stat = P.build(mats, 'static')!;
  group.add(stat);
  if (world) {
    // third-person: flatten everything into 2 draw calls (vertex-coloured base + emissive accent)
    for (const cat of ['mag', 'slide', 'spin'] as const) {
      const g2 = P.build(mats, cat);
      if (g2) stat.add(...g2.children);
    }
    const flat = flattenWorld(stat, skinIndex);
    group.remove(stat);
    group.add(flat);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, H * 0.35 + H * 0.12, front - spec.barrelLen - 0.05);
    group.add(muzzle);
    return {
      group, mag: null, slide: null, spin: null, muzzle, leftHand, rightHand: new THREE.Vector3(), sightHeight, length: L + spec.barrelLen,
      dispose() {
        flat.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
        });
      },
    };
  }
  const magG = P.build(mats, 'mag');
  const slideG = P.build(mats, 'slide');
  const spinG = P.build(mats, 'spin');
  let spinPivot: THREE.Object3D | null = null;
  if (magG) group.add(magG);
  if (slideG) group.add(slideG);
  if (spinG) {
    spinPivot = new THREE.Group();
    const barrelY = H * 0.35 + H * 0.12;
    spinPivot.position.set(0, barrelY, 0);
    spinG.position.set(0, 0, 0);
    spinPivot.add(spinG);
    group.add(spinPivot);
  }
  const muzzle = new THREE.Object3D();
  const muzzleZ = spec.kind === 'pistol' ? front - spec.barrelLen - 0.01 : front - spec.barrelLen - (spec.muzzle === 'suppressor' ? 0.16 : spec.muzzle === 'brake' ? 0.05 : 0.02);
  muzzle.position.set(0, H * 0.35 + H * (spec.kind === 'pistol' ? 0.1 : 0.12), muzzleZ);
  group.add(muzzle);
  return {
    group,
    mag: magG,
    slide: slideG,
    spin: spinPivot,
    muzzle,
    leftHand,
    rightHand: new THREE.Vector3(0, bodyY - H * 0.55 - 0.03, 0.025),
    sightHeight,
    length: L + spec.barrelLen,
    dispose() {
      group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
      });
    },
  };
}

const worldMats = new Map<number, { base: THREE.MeshStandardMaterial; accent: THREE.MeshStandardMaterial }>();
function flattenWorld(src: THREE.Object3D, skinIndex: number): THREE.Group {
  let wm = worldMats.get(skinIndex);
  if (!wm) {
    const m = weaponMaterials(skinIndex, true);
    wm = {
      base: registerMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.45 })),
      accent: m.accent,
    };
    worldMats.set(skinIndex, wm);
  }
  const base: THREE.BufferGeometry[] = [];
  const acc: THREE.BufferGeometry[] = [];
  src.updateMatrixWorld(true);
  src.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (mat === wm!.accent) {
      acc.push(g);
      return;
    }
    const c = mat.map ? new THREE.Color(SKINS[skinIndex]?.body ?? '#444').lerp(new THREE.Color(SKINS[skinIndex]?.body2 ?? '#444'), 0.4) : mat.color;
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    base.push(g);
    mesh.geometry.dispose();
  });
  const out = new THREE.Group();
  if (base.length) {
    const m = new THREE.Mesh(mergeGeometries(base, false)!, wm.base);
    m.castShadow = true;
    out.add(m);
  }
  if (acc.length) {
    const m = new THREE.Mesh(mergeGeometries(acc, false)!, wm.accent);
    out.add(m);
  }
  base.forEach((g) => g.dispose());
  acc.forEach((g) => g.dispose());
  return out;
}

/** Knife models: one distinct blade design per agent (selected by `style`). */
export function buildKnifeModel(style: number, color: THREE.ColorRepresentation, world = false): WeaponModel {
  const mats = weaponMaterials(0, world);
  const accent = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.3 });
  const blade = new THREE.MeshStandardMaterial({ color: 0xcfd6de, roughness: 0.18, metalness: 1 });
  if (world) {
    registerMaterial(accent);
    registerMaterial(blade);
  }
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    group.add(m);
    return m;
  };
  const bladeShape = (pts: Array<[number, number]>, thick = 0.006) => {
    const s = new THREE.Shape();
    s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 });
    g.translate(0, 0, -thick / 2);
    g.rotateY(Math.PI / 2); // blade along -Z
    return g;
  };
  const designs: Array<() => void> = [
    () => { // 0: tanto
      add(bladeShape([[0, 0], [0.17, 0], [0.2, 0.025], [0.2, 0.035], [0, 0.035]]), blade, 0, 0.01, -0.03);
      add(new THREE.BoxGeometry(0.022, 0.03, 0.1), mats.grip, 0, 0.02, 0.04);
      add(new THREE.BoxGeometry(0.03, 0.045, 0.01), accent, 0, 0.025, -0.012);
    },
    () => { // 1: curved karambit-like hook
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 10; i++) { const a = (i / 10) * 1.6; pts.push([Math.sin(a) * 0.14, 0.02 + (1 - Math.cos(a)) * 0.08]); }
      for (let i = 10; i >= 0; i--) { const a = (i / 10) * 1.6; pts.push([Math.sin(a) * 0.115, 0.04 + (1 - Math.cos(a)) * 0.07]); }
      add(bladeShape(pts), blade, 0, -0.01, -0.02);
      add(new THREE.CylinderGeometry(0.014, 0.014, 0.1, 10).rotateX(Math.PI / 2), mats.grip, 0, 0.02, 0.04);
      add(new THREE.TorusGeometry(0.02, 0.005, 8, 20).rotateY(Math.PI / 2), accent, 0, 0.02, 0.1);
    },
    () => { // 2: energy blade
      add(new THREE.BoxGeometry(0.004, 0.03, 0.22), accent, 0, 0.02, -0.12);
      add(new THREE.BoxGeometry(0.02, 0.04, 0.03), mats.metal, 0, 0.02, -0.005);
      add(new THREE.CylinderGeometry(0.015, 0.013, 0.11, 8).rotateX(Math.PI / 2), mats.grip, 0, 0.02, 0.05);
    },
    () => { // 3: wide cleaver
      add(bladeShape([[0, 0], [0.18, 0], [0.19, 0.06], [0, 0.065]], 0.005), blade, 0, -0.01, -0.03);
      add(new THREE.BoxGeometry(0.02, 0.028, 0.1), mats.body, 0, 0.015, 0.04);
      add(new THREE.BoxGeometry(0.006, 0.01, 0.15), accent, 0.004, 0.048, -0.1);
    },
    () => { // 4: dual-edged dagger
      add(bladeShape([[0, 0.0], [0.17, 0.02], [0.21, 0.025], [0.17, 0.03], [0, 0.05]]), blade, 0, -0.005, -0.03);
      add(new THREE.BoxGeometry(0.06, 0.012, 0.012), accent, 0, 0.02, -0.025);
      add(new THREE.CylinderGeometry(0.012, 0.014, 0.1, 8).rotateX(Math.PI / 2), mats.grip, 0, 0.02, 0.03);
      add(new THREE.SphereGeometry(0.016, 10, 8), mats.metal, 0, 0.02, 0.085);
    },
    () => { // 5: crystal shard
      add(new THREE.OctahedronGeometry(0.06, 0).scale(0.25, 0.5, 2.4), accent, 0, 0.02, -0.12);
      add(new THREE.CylinderGeometry(0.014, 0.012, 0.1, 6).rotateX(Math.PI / 2), mats.grip, 0, 0.02, 0.03);
    },
    () => { // 6: serrated survival knife
      const pts: Array<[number, number]> = [[0, 0]];
      for (let i = 0; i < 8; i++) { pts.push([0.02 * i + 0.01, i % 2 ? 0.004 : 0]); }
      pts.push([0.19, 0.012], [0.2, 0.03], [0, 0.038]);
      add(bladeShape(pts), blade, 0, 0, -0.03);
      add(new THREE.BoxGeometry(0.024, 0.032, 0.11), mats.grip, 0, 0.02, 0.045);
      add(new THREE.BoxGeometry(0.004, 0.034, 0.11), accent, 0.012, 0.02, 0.045);
    },
    () => { // 7: fan / folding blade
      add(bladeShape([[0, 0], [0.15, 0.01], [0.17, 0.035], [0.02, 0.04]]), blade, 0, 0, -0.03);
      add(new THREE.BoxGeometry(0.018, 0.03, 0.1), mats.metal, 0, 0.018, 0.04);
      for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(0.004, 0.004, 0.022, 6).rotateZ(Math.PI / 2), accent, 0, 0.018, 0.01 + i * 0.03);
    },
    () => { // 8: needle stiletto
      add(new THREE.ConeGeometry(0.008, 0.24, 6).rotateX(-Math.PI / 2), blade, 0, 0.02, -0.14);
      add(new THREE.CylinderGeometry(0.01, 0.01, 0.1, 8).rotateX(Math.PI / 2), mats.grip, 0, 0.02, 0.03);
      add(new THREE.TorusGeometry(0.014, 0.004, 6, 16), accent, 0, 0.02, -0.02);
    },
    () => { // 9: hooked kukri-like
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push([t * 0.2, Math.sin(t * Math.PI) * 0.03 - t * 0.02]); }
      for (let i = 12; i >= 0; i--) { const t = i / 12; pts.push([t * 0.2, Math.sin(t * Math.PI) * 0.03 - t * 0.02 + 0.03 + Math.sin(t * Math.PI) * 0.02]); }
      add(bladeShape(pts), blade, 0, 0, -0.03);
      add(new THREE.BoxGeometry(0.022, 0.03, 0.1), mats.grip, 0, 0.02, 0.045);
      add(new THREE.BoxGeometry(0.03, 0.04, 0.008), accent, 0, 0.022, -0.008);
    },
  ];
  designs[((style % designs.length) + designs.length) % designs.length]();
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, -0.2);
  group.add(muzzle);
  return {
    group, mag: null, slide: null, spin: null, muzzle,
    leftHand: new THREE.Vector3(-0.1, -0.05, 0.05), rightHand: new THREE.Vector3(0, 0, 0.04),
    sightHeight: 0.02, length: 0.3,
    dispose() {
      group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
      unregisterMaterial(accent);
      unregisterMaterial(blade);
      accent.dispose();
      blade.dispose();
    },
  };
}
