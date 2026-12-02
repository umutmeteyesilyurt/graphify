import * as THREE from 'three';
import type { AbilityImpl, PlacePreview } from './common';
import { abilitySound, abilitySoundSpec, aimPoint, alliesInRadius, groundBelow, orbMesh, placeOnGround, placeOnWall, revealAround, throwOrigin, throwVelocity } from './common';
import { Entity, Projectile, TimedEntity } from '../Entities';
import { rand, segmentPointDist } from '../../core/math';
import type { Sim } from '../../core/Sim';
import type { Combatant } from '../../core/Combatant';
import type { DynamicBox } from '../../maps/World';

/** Crystal barrier wall: a destructible dynamic collision box. */
class BarrierCrystal extends Entity {
  box: DynamicBox;
  age = 0;
  pos: THREE.Vector3;
  private crystals: THREE.Mesh[] = [];
  constructor(owner: Combatant, pos: THREE.Vector3, yaw: number, color: string, sim: Sim) {
    super(owner);
    this.pos = pos.clone();
    this.hp = 650;
    this.isDevice = false;
    this.box = sim.world.addDynamic({
      center: pos.clone().add(new THREE.Vector3(0, 1.4, 0)), half: new THREE.Vector3(2.5, 1.4, 0.35), yaw, surface: 'energy', enabled: true, blocksBullets: true, blocksTeam: 'all', owner: this,
      onHit: (d) => this.damage(d, sim),
    });
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xc8fff7, emissive: new THREE.Color(color), emissiveIntensity: 0.6, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.82 });
    for (let i = 0; i < 9; i++) {
      const h = rand(2.2, 3.0);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.45, h, 6), mat);
      m.geometry.translate(0, h / 2, 0);
      m.position.set(-2.2 + i * 0.55, 0, rand(-0.12, 0.12));
      m.rotation.z = rand(-0.12, 0.12);
      m.scale.y = 0.01;
      this.crystals.push(m);
      g.add(m);
    }
    g.position.copy(pos);
    g.rotation.y = yaw;
    this.object = g;
    sim.app.renderer.scene.add(g);
  }
  damage(amount: number, sim: Sim) {
    this.hp -= amount;
    sim.effects.burst(this.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), 0xbffff6, 4, 2, 0.4, 0.05, 4);
    if (this.hp <= 0) this.destroy(sim);
  }
  destroy(sim: Sim) {
    if (!this.alive) return;
    this.alive = false;
    sim.world.removeDynamic(this.box);
    for (let i = 0; i < 40; i++) sim.effects.add.spawn({ x: this.pos.x + rand(-2.5, 2.5), y: this.pos.y + rand(0, 2.8), z: this.pos.z + rand(-0.3, 0.3), vx: rand(-3, 3), vy: rand(0, 4), vz: rand(-3, 3), life: 1, size0: 0.12, size1: 0, r: 2, g: 4, b: 3.6, a: 1, a1: 0, gravity: 9 });
    abilitySoundSpec(sim, 'ab_barrier_break', 'crystal', 0.6, 1.2, this.pos, null, 1);
  }
  update(dt: number, sim: Sim) {
    this.age += dt;
    const grow = Math.min(1, this.age / 1.0);
    this.crystals.forEach((m, i) => (m.scale.y = Math.max(0.01, Math.min(1, grow * 1.4 - i * 0.04))));
    if (this.age > 25) this.destroy(sim);
  }
}

/** Automatic sentry turret. */
class Turret extends Entity {
  pos: THREE.Vector3;
  yaw: number;
  aimYaw: number;
  head: THREE.Group;
  fireT = 0;
  constructor(owner: Combatant, pos: THREE.Vector3, yaw: number, color: string, sim: Sim) {
    super(owner);
    this.pos = pos.clone();
    this.yaw = this.aimYaw = yaw;
    this.hp = 120;
    this.isDevice = true;
    this.label = 'Taret';
    this.hitbox = { pos: pos.clone().add(new THREE.Vector3(0, 0.55, 0)), radius: 0.4 };
    const g = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x4a5a3a, metalness: 0.7, roughness: 0.4 });
    const accent = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5) });
    for (let i = 0; i < 3; i++) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6), metal);
      const a = (i / 3) * Math.PI * 2;
      leg.position.set(Math.cos(a) * 0.2, 0.25, Math.sin(a) * 0.2);
      leg.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      g.add(leg);
    }
    this.head = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.42), metal);
    this.head.add(body);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.4, 8), metal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, -0.35);
    this.head.add(barrel);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.02), accent);
    eye.position.set(0, 0.06, -0.22);
    this.head.add(eye);
    this.head.position.y = 0.62;
    g.add(this.head);
    g.position.copy(pos);
    this.object = g;
    sim.app.renderer.scene.add(g);
  }
  update(dt: number, sim: Sim) {
    const eye = this.pos.clone().add(new THREE.Vector3(0, 0.62, 0));
    let target: Combatant | null = null;
    let best = 30;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    for (const t of sim.combatants) {
      if (!t.alive || t.team === this.team) continue;
      const cp = t.chestPos();
      const to = cp.clone().sub(eye);
      const d = to.length();
      if (d > best) continue;
      to.y = 0;
      to.normalize();
      if (to.dot(fwd) < Math.cos((32 * Math.PI) / 180)) continue;
      if (!sim.canSee(eye, cp)) continue;
      best = d;
      target = t;
    }
    if (target) {
      const cp = target.chestPos();
      const desired = Math.atan2(-(cp.x - eye.x), -(cp.z - eye.z));
      let dy = desired - this.aimYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      this.aimYaw += Math.sign(dy) * Math.min(Math.abs(dy), dt * 4);
      this.fireT -= dt;
      if (this.fireT <= 0 && Math.abs(dy) < 0.1) {
        this.fireT = 0.2;
        const dir = cp.clone().sub(eye).normalize();
        dir.x += rand(-0.03, 0.03);
        dir.y += rand(-0.03, 0.03);
        dir.normalize();
        const mz = eye.clone().addScaledVector(dir, 0.5);
        const hit = target.hitTest(eye, dir, 40);
        const wall = sim.world.raycast(eye, dir, 40, { bullets: true });
        if (hit && (!wall || wall.distance > hit.dist)) {
          sim.applyDamage(target, hit.zone === 'head' ? 18 : 9, this.owner, hit.zone, 'turret', eye.clone().addScaledVector(dir, hit.dist), false, dir);
          sim.effects.tracer(mz, eye.clone().addScaledVector(dir, hit.dist), [0.8, 1, 0.4]);
        } else if (wall) {
          sim.effects.tracer(mz, wall.point, [0.8, 1, 0.4]);
          sim.effects.impact(wall.point, wall.normal, wall.surface, 0.5, false);
        }
        sim.effects.muzzle(mz, dir, 0.5, [0.8, 1, 0.4]);
        sim.audio.registerGun('turret', { body: 200, crack: 0.4, boom: 0.1, tail: 0.3, mech: 0.3, pitch: 1.4, energy: true, seed: 999 });
        sim.audio.play3D('gun_turret', mz, { volume: 0.7, ref: 4 });
        if (!target.isBot && Math.random() < 0.3) target.status.slow = Math.max(target.status.slow, 0.4);
        target.status.slowMul = Math.min(target.status.slowMul, 0.85);
      }
    } else {
      this.aimYaw += Math.sin(sim.time * 0.8) * dt * 0.3;
    }
    this.head.rotation.y = this.aimYaw - this.yaw;
    if (this.object) this.object.rotation.y = this.yaw;
  }
}

/** Wall-mounted camera; the owner can look through it. */
export class WatcherCam extends Entity {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  viewYaw: number;
  viewPitch = 0;
  scanT = 0;
  constructor(owner: Combatant, pos: THREE.Vector3, normal: THREE.Vector3, color: string, sim: Sim) {
    super(owner);
    this.pos = pos.clone().addScaledVector(normal, 0.12);
    this.normal = normal.clone();
    this.viewYaw = Math.atan2(-normal.x, -normal.z) + Math.PI;
    this.hp = 1;
    this.isDevice = true;
    this.label = 'Kamera';
    this.hitbox = { pos: this.pos, radius: 0.22 };
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), new THREE.MeshStandardMaterial({ color: 0x2a3320, metalness: 0.6, roughness: 0.4 }));
    g.add(body);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3) }));
    lens.position.z = 0.135;
    g.add(lens);
    g.position.copy(this.pos);
    g.lookAt(this.pos.clone().add(normal));
    this.object = g;
    sim.app.renderer.scene.add(g);
  }
  update(dt: number, sim: Sim) {
    // bot-owned cameras passively scan
    if (this.owner.isBot) {
      this.scanT -= dt;
      if (this.scanT <= 0) {
        this.scanT = 2;
        revealAround(sim, this.pos, 16, this.team, 1.0, true);
      }
    }
  }
}

/** Laser tripwire between two wall points. */
class LaserWire extends Entity {
  a: THREE.Vector3;
  b: THREE.Vector3;
  constructor(owner: Combatant, a: THREE.Vector3, b: THREE.Vector3, color: string, sim: Sim) {
    super(owner);
    this.a = a.clone();
    this.b = b.clone();
    this.hp = 1;
    this.isDevice = true;
    this.label = 'Tel';
    this.hitbox = { pos: a.clone(), radius: 0.2 };
    const g = new THREE.Group();
    const len = a.distanceTo(b);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, len, 4), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.geometry.translate(0, len / 2, 0);
    beam.geometry.rotateX(Math.PI / 2);
    beam.position.copy(a);
    beam.lookAt(b);
    g.add(beam);
    for (const p of [a, b]) {
      const n = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.06), new THREE.MeshStandardMaterial({ color: 0x3b4a2a, emissive: new THREE.Color(color), emissiveIntensity: 0.8 }));
      n.position.copy(p);
      g.add(n);
    }
    this.object = g;
    sim.app.renderer.scene.add(g);
  }
  update(_dt: number, sim: Sim) {
    for (const t of sim.combatants) {
      if (!t.alive || t.team === this.team) continue;
      const d1 = segmentPointDist(this.a, this.b, t.chestPos());
      const d2 = segmentPointDist(this.a, this.b, t.pos.clone().add(new THREE.Vector3(0, 0.4, 0)));
      if (Math.min(d1, d2) < 0.4) {
        t.status.revealed = Math.max(t.status.revealed, 3);
        t.status.slow = Math.max(t.status.slow, 3);
        t.status.slowMul = 0.35;
        sim.effects.beam(this.a, t.chestPos(), 0xd6ff5a, 0.6, 0.02);
        sim.effects.beam(this.b, t.chestPos(), 0xd6ff5a, 0.6, 0.02);
        abilitySoundSpec(sim, 'ab_wire_trip', 'alarm', 1.4, 1.2, t.pos, null, 1);
        sim.events.emit('reveal', { by: this.team, targets: [t], pos: t.pos.clone() } as any);
        this.destroy(sim);
        return;
      }
    }
  }
}

function findAlly(sim: Sim, c: Combatant, aimDir: THREE.Vector3, range: number, dead: boolean): Combatant | null {
  const eye = c.eye();
  let best: Combatant | null = null;
  let bestScore = -1;
  for (const t of sim.combatants) {
    if (t === c || t.team !== c.team || t.alive === dead) continue;
    const p = dead ? t.pos.clone().add(new THREE.Vector3(0, 0.3, 0)) : t.chestPos();
    const to = p.clone().sub(eye);
    const d = to.length();
    if (d > range) continue;
    const score = to.normalize().dot(aimDir);
    if (score > 0.9 && score > bestScore && (dead || sim.world.visible(eye, p))) {
      best = t;
      bestScore = score;
    }
  }
  if (!best && dead) {
    // nearest dead ally within range
    let bd = range;
    for (const t of sim.combatants) {
      if (t.team !== c.team || t.alive || t === c) continue;
      const d = t.pos.distanceTo(c.pos);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
  }
  return best;
}

export const SENTINEL: Record<string, AbilityImpl> = {
  // ------------------------------------------------------------- AMARA
  barrierCrystal: {
    preview(sim, c, _def, aim): PlacePreview {
      const pv = placeOnGround(sim, aim, 12);
      pv.yaw = Math.atan2(-aim.dir.x, -aim.dir.z);
      if (pv.point.distanceTo(c.pos) < 1.5) pv.ok = false;
      return pv;
    },
    cast(sim, c, def, aim) {
      const pv = SENTINEL.barrierCrystal.preview!(sim, c, def, aim)!;
      if (!pv.ok) return false;
      sim.addEntity(new BarrierCrystal(c, pv.point, pv.yaw, def.color, sim));
      abilitySound(sim, def, pv.point, null, 1);
      return true;
    },
  },
  lanterns: {
    cast(sim, c, def, aim) {
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 15, 0.15), gravity: 14, stick: true, mesh: orbMesh(def.color, 0.09, 2), trail: def.color, trailSize: 0.06,
        onHit: (pr, hit) => {
          pr.alive = false;
          const lantern = new TimedEntity(c, hit.point.clone().addScaledVector(hit.normal, 0.15), 45, (e, s) => {
            if (!lantern.alive) return;
            light.position.y = Math.sin(e.age * 2) * 0.03;
            for (const t of s.combatants) {
              if (!t.alive || t.team === c.team) continue;
              const cp = t.chestPos();
              if (cp.distanceTo(e.pos) < 6 && s.world.visible(e.pos, cp)) {
                t.status.revealed = Math.max(t.status.revealed, 3);
                t.status.slow = Math.max(t.status.slow, 3);
                t.status.slowMul = 0.72;
                s.effects.sphereFlash(e.pos, 6, def.color, 0.5, true);
                s.effects.beam(e.pos, cp, def.color, 0.5, 0.025);
                abilitySound(s, def, e.pos, null, 1, '_trip', 1.6);
                s.events.emit('reveal', { by: c.team, targets: [t], pos: t.pos.clone() } as any);
                lantern.destroy(s);
                e.age = e.duration;
                return;
              }
            }
          }, undefined, sim);
          const light = orbMesh(def.color, 0.08, 2.4);
          const holder = new THREE.Group();
          holder.add(light);
          const cage = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), new THREE.MeshStandardMaterial({ color: 0xe8f6f4, wireframe: true }));
          holder.add(cage);
          holder.position.copy(lantern.pos);
          lantern.object = holder;
          sim.app.renderer.scene.add(holder);
          lantern.hitbox = { pos: lantern.pos, radius: 0.25 };
          lantern.isDevice = true;
          lantern.label = 'Fener';
          lantern.hp = 1;
          sim.addEntity(lantern);
          abilitySound(sim, def, hit.point, null, 0.6);
        },
        onDetonate: () => {},
      }, sim);
      sim.addEntity(p);
      return true;
    },
  },
  healingSpring: {
    cast(sim, c, def, aim) {
      let target = aim.target ?? findAlly(sim, c, aim.dir, 15, false);
      if (!target) target = c;
      if (target.hp >= target.maxHp) {
        if (target !== c && c.hp < c.maxHp) target = c;
        else return false;
      }
      target.status.heal = Math.max(target.status.heal, 70);
      target.status.healRate = 17.5;
      if (target !== c) sim.effects.beam(c.chestPos(), target.chestPos(), def.color, 0.6, 0.05);
      const col = new THREE.Color(def.color);
      const tt = target;
      sim.addEntity(new TimedEntity(c, tt.pos, 4, (e, s) => {
        if (!tt.alive) e.age = e.duration;
        if (Math.random() < 0.7) {
          const a = Math.random() * Math.PI * 2;
          s.effects.add.spawn({ x: tt.pos.x + Math.cos(a) * 0.45, y: tt.pos.y + 0.1, z: tt.pos.z + Math.sin(a) * 0.45, vy: rand(1, 2), life: 1, size0: 0.1, size1: 0, r: col.r * 3, g: col.g * 3, b: col.b * 3, a: 1, a1: 0 });
        }
      }));
      sim.effects.ring(tt.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 1.5, def.color, 0.6);
      abilitySound(sim, def, tt.pos, c, 0.9);
      return true;
    },
  },
  rebirth: {
    cast(sim, c, def, aim) {
      const target = aim.target && !aim.target.alive ? aim.target : findAlly(sim, c, aim.dir, 10, true);
      if (!target || target.alive) return false;
      const pos = target.pos.clone();
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 12, 24, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(2), transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      pillar.position.copy(pos).add(new THREE.Vector3(0, 6, 0));
      sim.effects.addMeshFx(pillar, 2.2, (t) => {
        (pillar.material as THREE.MeshBasicMaterial).opacity = Math.sin(t * Math.PI) * 0.6;
        pillar.scale.set(1 - t * 0.5, 1, 1 - t * 0.5);
      }, () => {
        pillar.geometry.dispose();
        (pillar.material as THREE.Material).dispose();
      });
      abilitySound(sim, def, pos, null, 1);
      sim.schedule(1.2, () => {
        if (target.alive) return;
        target.alive = true;
        target.hp = target.maxHp;
        target.model.revive();
        target.vel.set(0, 0, 0);
        sim.effects.sphereFlash(pos.clone().add(new THREE.Vector3(0, 1, 0)), 2.5, def.color, 0.6);
        sim.effects.burst(pos.clone().add(new THREE.Vector3(0, 1, 0)), def.color, 60, 6, 1, 0.1);
        sim.events.emit('revive', { target, by: c } as any);
      });
      return true;
    },
  },
  // ------------------------------------------------------------- KAAN
  laserWire: {
    preview(sim, _c, _def, aim): PlacePreview {
      const pv = placeOnWall(sim, aim, 10);
      if (!pv.ok || Math.abs(pv.normal.y) > 0.4) return { ...pv, ok: false, reason: 'Bir duvara nişan al' };
      const a = pv.point.clone().addScaledVector(pv.normal, 0.05);
      a.y = Math.max(a.y, (groundBelow(sim, a, 0.2)?.y ?? a.y) + 0.35);
      const hit = sim.world.raycast(a, pv.normal, 11);
      if (!hit || hit.distance < 1) return { ...pv, ok: false, reason: 'Karşı duvar çok uzak' };
      return { ...pv, point: a, end: hit.point.clone().addScaledVector(hit.normal, 0.05) };
    },
    cast(sim, c, def, aim) {
      const pv = SENTINEL.laserWire.preview!(sim, c, def, aim)!;
      if (!pv.ok || !pv.end) return false;
      sim.addEntity(new LaserWire(c, pv.point, pv.end, def.color, sim));
      abilitySound(sim, def, pv.point, c, 0.6);
      return true;
    },
  },
  watcherCam: {
    preview(sim, _c, _def, aim) {
      const pv = placeOnWall(sim, aim, 30);
      if (pv.ok && pv.normal.y > 0.7) pv.ok = false;
      return pv;
    },
    cast(sim, c, def, aim) {
      const pv = SENTINEL.watcherCam.preview!(sim, c, def, aim)!;
      if (!pv.ok) return false;
      // one camera at a time
      for (const e of sim.entities) if (e instanceof WatcherCam && e.owner === c) e.destroy(sim);
      sim.addEntity(new WatcherCam(c, pv.point, pv.normal, def.color, sim));
      abilitySound(sim, def, pv.point, c, 0.7);
      return true;
    },
  },
  sentryTurret: {
    preview(sim, c, _def, aim) {
      const pv = placeOnGround(sim, aim, 9);
      pv.yaw = Math.atan2(-aim.dir.x, -aim.dir.z);
      if (pv.point.distanceTo(c.pos) < 0.8) pv.ok = false;
      return pv;
    },
    cast(sim, c, def, aim) {
      const pv = SENTINEL.sentryTurret.preview!(sim, c, def, aim)!;
      if (!pv.ok) return false;
      for (const e of sim.entities) if (e instanceof Turret && e.owner === c) e.destroy(sim);
      sim.addEntity(new Turret(c, pv.point, pv.yaw, def.color, sim));
      abilitySound(sim, def, pv.point, c, 0.8);
      return true;
    },
  },
  quarantine: {
    preview(sim, _c, _def, aim) {
      return placeOnGround(sim, aim, 10);
    },
    cast(sim, c, def, aim) {
      const pv = placeOnGround(sim, aim, 10);
      if (!pv.ok) return false;
      const pos = pv.point.clone();
      const dev = new THREE.Group();
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x3b4a2a, metalness: 0.7, roughness: 0.3, emissive: new THREE.Color(def.color), emissiveIntensity: 0.4 }));
      core.position.y = 0.25;
      dev.add(core);
      const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(1.5), wireframe: true, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
      dev.add(dome);
      const ent = new TimedEntity(c, pos, 3.5 + 7.5, (e, s) => {
        if (e.age < 3.5) {
          const k = e.age / 3.5;
          dome.scale.setScalar(0.5 + k * 1.5);
          core.rotation.y += 0.1 + k * 0.4;
          if (Math.random() < 0.2) s.effects.add.spawn({ x: pos.x, y: pos.y + 0.6, z: pos.z, vx: rand(-2, 2), vy: rand(1, 3), vz: rand(-2, 2), life: 0.5, size0: 0.08, size1: 0, r: 2.5, g: 3.5, b: 1, a: 1, a1: 0 });
        } else if (!e.data.fired) {
          e.data.fired = true;
          s.effects.sphereFlash(pos.clone().add(new THREE.Vector3(0, 1, 0)), 24, def.color, 1.2, true);
          s.effects.ring(pos.clone().add(new THREE.Vector3(0, 0.1, 0)), 24, def.color, 1.0, undefined, true);
          for (const t of s.combatants) {
            if (!t.alive || t.team === c.team || t.pos.distanceTo(pos) > 24) continue;
            t.status.disarm = Math.max(t.status.disarm, 7);
            t.status.slow = Math.max(t.status.slow, 7);
            t.status.slowMul = 0.75;
            s.effects.hitGlow(t.chestPos(), new THREE.Vector3(0, 1, 0), def.color, false);
          }
          abilitySoundSpec(s, 'ab_quarantine_fire', 'gong', 0.8, 2, pos, null, 1.2);
          dome.scale.setScalar(24);
        } else {
          (dome.material as THREE.MeshBasicMaterial).opacity = 0.2 * (1 - (e.age - 3.5) / 7.5);
          dome.rotation.y += 0.004;
        }
      }, dev, sim);
      dev.position.copy(pos);
      ent.hitbox = { pos: pos.clone().add(new THREE.Vector3(0, 0.3, 0)), radius: 0.4 };
      ent.hp = 200;
      ent.isDevice = true;
      ent.label = 'Karantina';
      sim.addEntity(ent);
      abilitySound(sim, def, pos, null, 1);
      return true;
    },
  },
};

export { aimPoint, alliesInRadius, findAlly };
