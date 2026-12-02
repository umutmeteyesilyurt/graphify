import * as THREE from 'three';
import type { Sim } from '../core/Sim';
import type { Combatant } from '../core/Combatant';
import type { RayHit } from '../maps/World';

/** Something an ability leaves in the world (projectile, area, device). */
export abstract class Entity {
  alive = true;
  owner: Combatant;
  team: string;
  object: THREE.Object3D | null = null;
  /** If set, bullets can hit and damage this entity. */
  hitbox: { pos: THREE.Vector3; radius: number } | null = null;
  hp = 1;
  /** Destroyed by enemy EMP (Talos) etc. */
  isDevice = false;
  label = '';

  constructor(owner: Combatant) {
    this.owner = owner;
    this.team = owner.team;
  }

  abstract update(dt: number, sim: Sim): void;

  damage(amount: number, sim: Sim) {
    if (!this.hitbox) return;
    this.hp -= amount;
    if (this.hp <= 0) this.destroy(sim);
  }

  destroy(sim: Sim) {
    if (!this.alive) return;
    this.alive = false;
    if (this.hitbox) {
      sim.effects.burst(this.hitbox.pos, 0xffffff, 20, 4, 0.5, 0.06, 6);
      sim.effects.impact(this.hitbox.pos, new THREE.Vector3(0, 1, 0), 'metal', 1.5, false);
      sim.audio.play3D('impact_metal', this.hitbox.pos, { volume: 0.8 });
    }
  }

  dispose(sim: Sim) {
    if (this.object) {
      sim.app.renderer.scene.remove(this.object);
      this.object.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          for (const mm of mats) mm.dispose();
        }
      });
    }
  }
}

export interface ProjectileOpts {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  gravity?: number;
  bounce?: number; // restitution 0..1
  maxBounces?: number;
  stick?: boolean; // stick to first surface hit
  fuse?: number; // explode after N seconds of flight
  restFuse?: number; // explode N seconds after coming to rest
  passWalls?: boolean; // travels through geometry
  maxDist?: number;
  drag?: number;
  trail?: THREE.ColorRepresentation;
  trailSize?: number;
  smokyTrail?: boolean;
  mesh?: THREE.Object3D;
  spin?: number;
  onHit?: (p: Projectile, hit: RayHit) => void;
  onDetonate: (p: Projectile, sim: Sim) => void;
  onTick?: (p: Projectile, sim: Sim, dt: number) => void;
}

/** Ballistic projectile with bouncing/sticking and fuse timers. */
export class Projectile extends Entity {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  o: ProjectileOpts;
  age = 0;
  bounces = 0;
  resting = false;
  restAge = 0;
  stuck = false;
  normal = new THREE.Vector3(0, 1, 0);
  travelled = 0;
  data: Record<string, any> = {};
  private trailT = 0;

  constructor(owner: Combatant, o: ProjectileOpts, sim: Sim) {
    super(owner);
    this.o = o;
    this.pos = o.pos.clone();
    this.vel = o.vel.clone();
    if (o.mesh) {
      this.object = o.mesh;
      o.mesh.position.copy(this.pos);
      sim.app.renderer.scene.add(o.mesh);
    }
  }

  update(dt: number, sim: Sim) {
    this.age += dt;
    const o = this.o;
    if (!this.resting && !this.stuck) {
      this.vel.y -= (o.gravity ?? 14) * dt;
      if (o.drag) this.vel.multiplyScalar(Math.exp(-o.drag * dt));
      const step = this.vel.clone().multiplyScalar(dt);
      const len = step.length();
      if (!o.passWalls && len > 1e-6) {
        const hit = sim.world.sweep(this.pos, this.pos.clone().add(step));
        if (hit) {
          this.pos.copy(hit.point).addScaledVector(hit.normal, 0.05);
          o.onHit?.(this, hit);
          if (o.stick) {
            this.stuck = true;
            this.normal.copy(hit.normal);
            this.vel.set(0, 0, 0);
          } else {
            const vn = this.vel.dot(hit.normal);
            this.vel.addScaledVector(hit.normal, -(1 + (o.bounce ?? 0.4)) * vn);
            this.vel.multiplyScalar(0.75);
            this.bounces++;
            sim.audio.play3D('impact_soft', this.pos, { volume: 0.25, rate: 1.4, max: 25 });
            if (hit.normal.y > 0.7 && this.vel.length() < 1.6) {
              this.resting = true;
              this.normal.copy(hit.normal);
              this.vel.set(0, 0, 0);
            }
            if (o.maxBounces !== undefined && this.bounces > o.maxBounces) {
              this.resting = true;
              this.vel.set(0, 0, 0);
            }
          }
        } else this.pos.add(step);
      } else this.pos.add(step);
      this.travelled += len;
      if (o.maxDist && this.travelled > o.maxDist) {
        this.detonate(sim);
        return;
      }
    } else this.restAge += dt;
    if (o.trail) {
      this.trailT -= dt;
      if (this.trailT <= 0 && !this.resting && !this.stuck) {
        this.trailT = 0.016;
        sim.effects.trail(this.pos, o.trail, o.trailSize ?? 0.12, 0.35, o.smokyTrail);
      }
    }
    if (this.object) {
      this.object.position.copy(this.pos);
      if (o.spin && !this.resting && !this.stuck) {
        this.object.rotation.x += o.spin * dt;
        this.object.rotation.y += o.spin * 0.7 * dt;
      }
    }
    o.onTick?.(this, sim, dt);
    if (o.fuse !== undefined && this.age >= o.fuse) this.detonate(sim);
    else if (o.restFuse !== undefined && (this.resting || this.stuck) && this.restAge >= o.restFuse) this.detonate(sim);
    if (this.pos.y < sim.world.bounds.min.y - 10) this.alive = false;
  }

  detonate(sim: Sim) {
    if (!this.alive) return;
    this.alive = false;
    this.o.onDetonate(this, sim);
  }
}

/** Generic timed entity with a per-frame callback (areas, devices, effects). */
export class TimedEntity extends Entity {
  age = 0;
  duration: number;
  pos: THREE.Vector3;
  tick: (e: TimedEntity, sim: Sim, dt: number) => void;
  onEnd?: (e: TimedEntity, sim: Sim) => void;
  data: Record<string, any> = {};

  constructor(owner: Combatant, pos: THREE.Vector3, duration: number, tick: TimedEntity['tick'], object?: THREE.Object3D, sim?: Sim) {
    super(owner);
    this.pos = pos.clone();
    this.duration = duration;
    this.tick = tick;
    if (object && sim) {
      this.object = object;
      sim.app.renderer.scene.add(object);
    }
  }

  update(dt: number, sim: Sim) {
    this.age += dt;
    this.tick(this, sim, dt);
    if (this.age >= this.duration) {
      this.alive = false;
      this.onEnd?.(this, sim);
    }
  }
}
