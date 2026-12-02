import * as THREE from 'three';
import type { Sim } from '../core/Sim';
import type { Combatant } from '../core/Combatant';
import type { GameMap } from './MapBuilder';
import type { DynamicBox } from './World';
import { rand } from '../core/math';
import { stdMat } from '../render/Materials';

const barrierVert = /* glsl */ `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const barrierFrag = /* glsl */ `
uniform vec3 uColor; uniform float uTime; uniform float uOpacity; varying vec2 vUv; varying vec3 vW;
void main(){
  float hex = abs(sin(vW.x * 3.0 + vW.y * 1.7) * sin(vW.z * 3.0 - vW.y * 1.7));
  float lines = smoothstep(0.92, 1.0, hex);
  float scan = smoothstep(0.0, 0.08, abs(fract(vW.y * 0.25 - uTime * 0.4) - 0.5));
  float edge = smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.95, vUv.y);
  float a = (0.18 + lines * 0.5 + (1.0 - scan) * 0.25) * edge * uOpacity;
  gl_FragColor = vec4(uColor * (1.2 + lines * 2.0), a);
}`;

function energyMaterial(color: THREE.ColorRepresentation) {
  return new THREE.ShaderMaterial({
    vertexShader: barrierVert, fragmentShader: barrierFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uOpacity: { value: 1 } },
  });
}

interface Door {
  box: DynamicBox;
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  open: boolean;
  t: number; // 0 closed .. 1 open
  cooldown: number;
  cells: Array<[number, number]>;
}

interface Tele {
  a: THREE.Vector3;
  b: THREE.Vector3;
  pads: THREE.Object3D[];
}

/**
 * Runtime map mechanics: spawn barriers, closable doors, teleporters and
 * one-way membranes. Also exposes nav blockers for the AI.
 */
export class Mechanics {
  sim: Sim;
  map: GameMap;
  group = new THREE.Group();
  barriers: Array<{ box: DynamicBox; mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];
  doors: Door[] = [];
  teles: Tele[] = [];
  private teleCooldown = new Map<number, number>();
  private teleCharge = new Map<number, number>();
  private mats: THREE.ShaderMaterial[] = [];
  onPrompt: ((text: string | null) => void) | null = null;

  constructor(sim: Sim, map: GameMap) {
    this.sim = sim;
    this.map = map;
    sim.app.renderer.scene.add(this.group);
    // spawn barriers
    for (const b of map.barriers) {
      const mat = energyMaterial(b.team === 'atk' ? 0xff5a6e : 0x4ad7ff);
      this.mats.push(mat);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.half.x * 2, b.half.y * 2, b.half.z * 2), mat);
      mesh.position.copy(b.center);
      this.group.add(mesh);
      const box = sim.world.addDynamic({ center: b.center.clone(), half: b.half.clone(), yaw: 0, surface: 'energy', enabled: true, blocksBullets: false, blocksTeam: b.team });
      this.barriers.push({ box, mesh, mat });
    }
    // doors
    const doorMat = stdMat({ tex: 'metalPanel', repeat: 1.5, color: 0x8a96a8, metalness: 0.8 });
    for (const d of map.doors) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(d.half.x * 2, d.half.y * 2, d.half.z * 2), doorMat);
      mesh.position.copy(d.center);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      // hazard stripe frame
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(d.half.x * 2 + 0.05, 0.2, d.half.z * 2 + 0.05), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 1.6, 0.2) }));
      stripe.position.y = -d.half.y + 0.3;
      mesh.add(stripe);
      const box = sim.world.addDynamic({ center: d.center.clone(), half: d.half.clone(), yaw: 0, surface: 'metal', enabled: false, blocksBullets: true, blocksTeam: 'all' });
      this.doors.push({ box, mesh, center: d.center.clone(), open: true, t: 1, cooldown: 0, cells: d.cells });
    }
    // teleporters
    for (const t of map.teleporters) {
      const pads: THREE.Object3D[] = [];
      for (const p of [t.a, t.b]) {
        const g = new THREE.Group();
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.08, 8, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.5, 2.2) }));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.06;
        const disc = new THREE.Mesh(new THREE.CircleGeometry(1.05, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.2, 1.1), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 0.05;
        const col = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 3, 32, 1, true), energyMaterial(0x3dffd0));
        this.mats.push(col.material as THREE.ShaderMaterial);
        col.position.y = 1.5;
        g.add(ring, disc, col);
        g.position.copy(p);
        this.group.add(g);
        pads.push(g);
      }
      this.teles.push({ a: t.a.clone(), b: t.b.clone(), pads });
    }
    // one-way membranes
    for (const o of map.oneWays) {
      const mat = energyMaterial(0xff7aff);
      this.mats.push(mat);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(o.half.x * 2, o.half.y * 2, o.half.z * 2), mat);
      mesh.position.copy(o.center);
      this.group.add(mesh);
      // direction arrows on the floor
      for (let i = -1; i <= 1; i += 2) {
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.8, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.8, 2.5) }));
        arrow.rotation.z = -Math.atan2(o.dir.z, o.dir.x) - Math.PI / 2;
        arrow.rotation.x = Math.PI / 2;
        const yaw = Math.atan2(o.dir.x, o.dir.z);
        arrow.rotation.set(Math.PI / 2, 0, -yaw);
        arrow.position.copy(o.center).add(new THREE.Vector3(o.dir.x * 1.2, -o.half.y + 0.05, o.dir.z * 1.2)).add(new THREE.Vector3(o.dir.z * i, 0, o.dir.x * i));
        this.group.add(arrow);
      }
      sim.world.addDynamic({ center: o.center.clone(), half: o.half.clone(), yaw: 0, surface: 'energy', enabled: true, blocksBullets: false, blocksTeam: 'all', oneWayDir: o.dir.clone() });
    }
  }

  setBarriers(on: boolean) {
    for (const b of this.barriers) {
      b.box.enabled = on;
      b.mesh.visible = on;
    }
  }

  /** Nav helper: is this cell currently blocked by a closed door? */
  cellBlocked(x: number, z: number): boolean {
    for (const d of this.doors) if (!d.open && d.cells.some((c) => c[0] === x && c[1] === z)) return true;
    return false;
  }

  /** Try to toggle a door near the combatant. Returns true if a door was toggled. */
  use(c: Combatant): boolean {
    for (const d of this.doors) {
      if (d.cooldown > 0) continue;
      if (c.pos.distanceTo(d.center) > 4.2) continue;
      d.open = !d.open;
      d.cooldown = 2.5;
      this.sim.playAt('door', d.center, null, 1, { ref: 6 });
      this.sim.emitSound(d.center, 30, 'ability', c);
      return true;
    }
    return false;
  }

  nearestDoor(p: THREE.Vector3, r = 4.2) {
    return this.doors.find((d) => d.center.distanceTo(p) < r) ?? null;
  }

  update(dt: number) {
    const t = this.sim.time;
    for (const m of this.mats) m.uniforms.uTime.value = t;
    for (const d of this.doors) {
      d.cooldown = Math.max(0, d.cooldown - dt);
      const target = d.open ? 1 : 0;
      d.t += Math.sign(target - d.t) * Math.min(Math.abs(target - d.t), dt / 1.4);
      const hh = d.box.half.y * 2;
      d.mesh.position.y = d.center.y + d.t * (hh - 0.2);
      d.box.center.y = d.mesh.position.y;
      d.box.enabled = d.t < 0.6;
    }
    // prompt for local player near a door
    const pl = this.sim.player;
    if (pl && this.onPrompt) {
      const d = pl.alive ? this.nearestDoor(pl.pos) : null;
      this.onPrompt(d ? (d.open ? 'Kapıyı KAPAT [G]' : 'Kapıyı AÇ [G]') : null);
    }
    // teleporters
    for (const tp of this.teles) {
      for (const pad of tp.pads) pad.children[0].rotation.z += dt * 2;
      for (const c of this.sim.combatants) {
        if (!c.alive) continue;
        const cd = this.teleCooldown.get(c.id) ?? 0;
        if (t < cd) continue;
        for (const [from, to] of [[tp.a, tp.b], [tp.b, tp.a]] as const) {
          const dx = c.pos.x - from.x, dz = c.pos.z - from.z;
          if (dx * dx + dz * dz < 1.0 && Math.abs(c.pos.y - from.y) < 1.2) {
            const ch = (this.teleCharge.get(c.id) ?? 0) + dt;
            this.teleCharge.set(c.id, ch);
            if (Math.random() < 0.4) this.sim.effects.add.spawn({ x: c.pos.x + rand(-0.6, 0.6), y: c.pos.y + rand(0, 2), z: c.pos.z + rand(-0.6, 0.6), vy: 2, life: 0.4, size0: 0.08, size1: 0, r: 0.5, g: 3, b: 2.6, a: 1, a1: 0 });
            if (ch > 0.45) {
              this.teleCharge.set(c.id, 0);
              this.teleCooldown.set(c.id, t + 3);
              this.sim.effects.burst(c.chestPos(), 0x3dffd0, 30, 4, 0.5, 0.08);
              c.pos.set(to.x, to.y + 0.05, to.z);
              c.vel.set(0, 0, 0);
              this.sim.effects.burst(c.chestPos(), 0x3dffd0, 30, 4, 0.5, 0.08);
              this.sim.effects.ring(to.clone().add(new THREE.Vector3(0, 0.1, 0)), 2, 0x3dffd0, 0.4);
              this.sim.playAt('teleport', from, c, 0.8);
              this.sim.playAt('teleport', to, null, 0.8);
              this.sim.emitSound(to, 25, 'ability', c);
            }
          }
        }
      }
    }
  }

  dispose() {
    this.sim.app.renderer.scene.remove(this.group);
    for (const m of this.mats) m.dispose();
  }
}
