import * as THREE from 'three';
import type { AbilityImpl } from './common';
import { abilitySound, aimPoint, enemiesInRadius, flashAt, orbMesh, revealAround, throwOrigin, throwVelocity } from './common';
import { Entity, Projectile, TimedEntity } from '../Entities';
import { rand } from '../../core/math';
import type { Sim } from '../../core/Sim';
import type { Combatant } from '../../core/Combatant';

/** Hovering mechanical owl that reveals enemies in its line of sight. */
class OwlScanner extends Entity {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  age = 0;
  scanT = 0;
  private wings: THREE.Mesh[] = [];
  private cone: THREE.Mesh;
  constructor(owner: Combatant, from: THREE.Vector3, to: THREE.Vector3, color: string, sim: Sim) {
    super(owner);
    this.pos = from.clone();
    this.target = to.clone();
    this.isDevice = true;
    this.label = 'Baykuş';
    this.hp = 1;
    this.hitbox = { pos: this.pos, radius: 0.35 };
    const g = new THREE.Group();
    const bronze = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, metalness: 0.9, roughness: 0.3 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), bronze);
    body.scale.set(1, 1.2, 0.9);
    g.add(body);
    const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3) });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), eyeMat);
      eye.position.set(s * 0.06, 0.06, 0.13);
      g.add(eye);
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.015, 0.14), bronze);
      w.geometry.translate(s * 0.17, 0, 0);
      w.position.set(s * 0.1, 0.02, 0);
      this.wings.push(w);
      g.add(w);
    }
    this.cone = new THREE.Mesh(new THREE.ConeGeometry(2.5, 6, 24, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.cone.geometry.translate(0, -3, 0);
    this.cone.rotation.x = -Math.PI / 2 - 0.3;
    g.add(this.cone);
    this.object = g;
    sim.app.renderer.scene.add(g);
  }
  update(dt: number, sim: Sim) {
    this.age += dt;
    const fly = Math.min(1, this.age / 0.6);
    const p = this.pos.clone().lerp(this.target, fly * 0.25 + (fly >= 1 ? 1 : 0) * 0.75);
    if (fly < 1) this.pos.lerp(this.target, Math.min(1, dt * 6));
    else this.pos.copy(this.target).add(new THREE.Vector3(0, Math.sin(this.age * 3) * 0.08, 0));
    void p;
    this.hitbox!.pos = this.pos;
    const g = this.object!;
    g.position.copy(this.pos);
    g.rotation.y += dt * 1.6;
    for (const w of this.wings) w.rotation.z = Math.sin(this.age * 22) * 0.6 * Math.sign(w.position.x);
    this.scanT -= dt;
    if (this.scanT <= 0 && fly >= 1) {
      this.scanT = 0.3;
      revealAround(sim, this.pos, 25, this.team, 1.2, true);
    }
    if (this.age > 5.6) this.destroy(sim);
  }
}

export const INITIATOR: Record<string, AbilityImpl> = {
  // ------------------------------------------------------------- MARA
  spiritBird: {
    cast(sim, c, def, aim) {
      const col = new THREE.Color(def.color);
      const g = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(2.5), side: THREE.DoubleSide, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
      const wings: THREE.Mesh[] = [];
      for (const s of [-1, 1]) {
        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(s * 0.55, 0.12);
        shape.lineTo(s * 0.45, -0.05);
        shape.lineTo(0, -0.12);
        const w = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
        w.rotation.x = -Math.PI / 2;
        wings.push(w);
        g.add(w);
      }
      g.add(orbMesh(def.color, 0.07, 2));
      const dir = aim.dir.clone().normalize();
      const p = new Projectile(c, {
        pos: throwOrigin(c, dir), vel: dir.clone().multiplyScalar(13), gravity: 0, maxDist: 30, mesh: g, trail: def.color, trailSize: 0.1,
        onHit: (pr) => pr.detonate(sim),
        onTick: (pr, s, dt) => {
          wings.forEach((w, i) => (w.rotation.y = Math.sin(pr.age * 16) * 0.7 * (i ? -1 : 1)));
          g.lookAt(pr.pos.clone().add(pr.vel));
          pr.data.scan = (pr.data.scan ?? 0) - dt;
          if (pr.data.scan <= 0) {
            pr.data.scan = 0.15;
            revealAround(s, pr.pos, 7, c.team, 4, false);
          }
        },
        onDetonate: (pr, s) => {
          s.effects.burst(pr.pos, def.color, 30, 3, 0.8, 0.08);
          abilitySound(s, def, pr.pos, null, 0.5, '_end', 1.5);
        },
      }, sim);
      sim.addEntity(p);
      abilitySound(sim, def, c.eye(), c, 0.8);
      return true;
    },
  },
  quakeWave: {
    cast(sim, c, def, aim) {
      const dir = new THREE.Vector3(aim.dir.x, 0, aim.dir.z).normalize();
      const start = c.pos.clone();
      const hitSet = new Set<Combatant>();
      const col = new THREE.Color(def.color);
      sim.addEntity(new TimedEntity(c, start, 1.3, (e, s) => {
        const d = e.age * 16;
        const front = start.clone().addScaledVector(dir, d + 1);
        // stop at walls
        if (!s.world.visible(start.clone().add(new THREE.Vector3(0, 0.5, 0)), front.clone().add(new THREE.Vector3(0, 0.5, 0)))) {
          e.age = e.duration;
          return;
        }
        const perp = new THREE.Vector3(-dir.z, 0, dir.x);
        for (let i = 0; i < 6; i++) {
          const o = (i / 5 - 0.5) * 5;
          const p = front.clone().addScaledVector(perp, o);
          s.effects.smoke.spawn({ x: p.x, y: p.y + 0.1, z: p.z, vy: rand(0.5, 1.5), life: 0.7, size0: 0.25, size1: 0.9, r: 0.55, g: 0.5, b: 0.42, a: 0.5, a1: 0, drag: 2 });
          s.effects.add.spawn({ x: p.x, y: p.y + 0.15, z: p.z, vy: rand(1, 3), life: 0.35, size0: 0.12, size1: 0, r: col.r * 3, g: col.g * 3, b: col.b * 3, a: 1, a1: 0 });
        }
        for (const t of enemiesInRadius(s, c, front, 3)) {
          if (hitSet.has(t) || Math.abs(t.pos.y - front.y) > 2) continue;
          hitSet.add(t);
          t.status.concuss = Math.max(t.status.concuss, 3);
          s.effects.hitGlow(t.chestPos(), new THREE.Vector3(0, 1, 0), def.color, false);
        }
      }));
      sim.effects.ring(c.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 2.5, def.color, 0.4);
      abilitySound(sim, def, c.pos, c, 1);
      return true;
    },
  },
  echoArrow: {
    cast(sim, c, def, aim) {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.7, 6), new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.6 }));
      shaft.rotation.x = Math.PI / 2;
      g.add(shaft);
      const tip = orbMesh(def.color, 0.04, 2.5);
      tip.position.z = -0.38;
      g.add(tip);
      const dir = aim.dir.clone().normalize();
      const pulse = (pos: THREE.Vector3, s: Sim) => {
        s.effects.sphereFlash(pos, 14, def.color, 1.2, true);
        s.effects.ring(pos, 14, def.color, 1.0, undefined, true);
        revealAround(s, pos, 14, c.team, 2.5, false);
        abilitySound(s, def, pos, null, 0.9);
      };
      const p = new Projectile(c, {
        pos: throwOrigin(c, dir), vel: dir.clone().multiplyScalar(42), gravity: 7, stick: true, restFuse: 3.4, mesh: g, trail: def.color, trailSize: 0.06,
        onHit: (pr) => {
          sim.schedule(0.5, () => pulse(pr.pos.clone(), sim));
          sim.schedule(2.3, () => pulse(pr.pos.clone(), sim));
          sim.audio.play3D('impact_wood', pr.pos, { volume: 0.6 });
        },
        onTick: (pr) => {
          if (!pr.stuck) g.lookAt(pr.pos.clone().sub(pr.vel));
        },
        onDetonate: () => {},
      }, sim);
      sim.addEntity(p);
      abilitySound(sim, def, c.eye(), c, 0.4, '_shot', 2);
      sim.playAt('knife_swing', c.eye(), c, 0.5, { rate: 1.6 });
      return true;
    },
  },
  condorSky: {
    cast(sim, c, def) {
      const sky = c.pos.clone().add(new THREE.Vector3(0, 25, 0));
      for (let i = 0; i < 3; i++) {
        sim.schedule(i * 1.5, () => {
          if (!c.alive && i > 0) return;
          for (const t of sim.combatants) if (t.alive && t.team !== c.team) t.status.revealed = Math.max(t.status.revealed, 1.8);
          sim.effects.ring(new THREE.Vector3(c.pos.x, c.pos.y + 0.1, c.pos.z), 90, def.color, 1.4, undefined, true);
          sim.effects.sphereFlash(sky, 8, def.color, 0.8, true);
          abilitySound(sim, def, c.pos, c, 0.8, '_pulse', 1.4);
          sim.events.emit('reveal', { by: c.team, targets: sim.combatants.filter((t) => t.team !== c.team && t.alive), pos: c.pos.clone() } as any);
        });
      }
      // giant condor silhouette circling overhead
      const bird = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(2), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false });
      for (const s of [-1, 1]) {
        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        shape.lineTo(s * 6, 1.5);
        shape.lineTo(s * 5, -0.8);
        shape.lineTo(0, -1.5);
        const w = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
        w.rotation.x = -Math.PI / 2;
        bird.add(w);
      }
      sim.effects.addMeshFx(new THREE.Mesh(new THREE.BufferGeometry(), mat), 4.5, (t) => {
        const a = t * Math.PI * 2;
        bird.position.set(c.pos.x + Math.cos(a) * 18, c.pos.y + 22, c.pos.z + Math.sin(a) * 18);
        bird.rotation.y = -a;
        mat.opacity = Math.sin(t * Math.PI) * 0.6;
      }, () => {
        sim.app.renderer.scene.remove(bird);
        bird.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      });
      sim.app.renderer.scene.add(bird);
      abilitySound(sim, def, c.pos, c, 1);
      return true;
    },
  },
  // ------------------------------------------------------------- TALOS
  magPulse: {
    cast(sim, c, def, aim) {
      const mesh = orbMesh(def.color, 0.07, 2.2);
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 15, 0.25), gravity: 15, bounce: 0.5, fuse: 1.2, mesh, trail: def.color, trailSize: 0.07,
        onTick: (pr, s) => {
          if (Math.random() < 0.3) s.effects.sparks.spawn({ x: pr.pos.x, y: pr.pos.y, z: pr.pos.z, vx: rand(-3, 3), vy: rand(-3, 3), vz: rand(-3, 3), life: 0.15, size0: 0.02, size1: 0, r: 5, g: 4.5, b: 1.5, a: 1, a1: 0, stretch: 0.15 });
        },
        onDetonate: (pr, s) => {
          const pos = pr.pos.clone().add(new THREE.Vector3(0, 0.3, 0));
          s.effects.sphereFlash(pos, 6, def.color, 0.4, true);
          s.effects.flashLight(pos, def.color, 30, 14, 0.4);
          for (let i = 0; i < 10; i++) {
            const e = pos.clone().add(new THREE.Vector3(rand(-6, 6), rand(-0.5, 2), rand(-6, 6)));
            s.effects.beam(pos, e, def.color, 0.25, 0.02);
          }
          for (const t of enemiesInRadius(s, c, pos, 6)) {
            if (!s.world.visible(pos, t.chestPos())) continue;
            t.status.stun = Math.max(t.status.stun, 2.5);
            s.effects.hitGlow(t.chestPos(), new THREE.Vector3(0, 1, 0), def.color, false);
          }
          for (const e of s.entities) if (e.isDevice && e.team !== c.team && e.hitbox && e.hitbox.pos.distanceTo(pos) < 6.5) e.destroy(s);
          abilitySound(s, def, pos, null, 1);
        },
      }, sim);
      sim.addEntity(p);
      return true;
    },
  },
  flashDisc: {
    cast(sim, c, def, aim) {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.025, 20), new THREE.MeshStandardMaterial({ color: 0xc48a2c, metalness: 1, roughness: 0.25, emissive: 0xffd36b, emissiveIntensity: 0.8 }));
      const dir = aim.dir.clone().normalize();
      const p = new Projectile(c, {
        pos: throwOrigin(c, dir), vel: dir.clone().multiplyScalar(22).add(new THREE.Vector3(0, 1, 0)), gravity: 2, bounce: 0.95, maxBounces: 3, fuse: 0.9, mesh: disc, trail: def.color, trailSize: 0.09,
        onTick: (pr, _s, dt) => {
          disc.rotation.y += dt * 30;
          void pr;
        },
        onDetonate: (pr, s) => {
          flashAt(s, pr.pos, 1.5, c, 0xfff2c4);
          abilitySound(s, def, pr.pos, null, 1, '_pop', 1.3);
        },
      }, sim);
      sim.addEntity(p);
      abilitySound(sim, def, c.eye(), c, 0.4);
      return true;
    },
  },
  owlScanner: {
    cast(sim, c, def, aim) {
      const ap = aimPoint(sim, aim, 20);
      const to = ap.point.clone().addScaledVector(aim.dir, ap.hit ? -1 : 0);
      to.y = Math.max(to.y, c.pos.y + 1.2);
      const owl = new OwlScanner(c, throwOrigin(c, aim.dir), to, def.color, sim);
      sim.addEntity(owl);
      abilitySound(sim, def, c.eye(), c, 0.8);
      return true;
    },
  },
  panopticon: {
    cast(sim, c, def) {
      const origin = c.pos.clone().add(new THREE.Vector3(0, 1, 0));
      const baseYaw = c.yaw;
      // vertical scanning "light wall" anchored at the caster, sweeping horizontally
      const plane = new THREE.PlaneGeometry(60, 9);
      plane.translate(30, 2.5, 0);
      const fan = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(1.6), transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      const edge = new THREE.Mesh(new THREE.BoxGeometry(60, 0.06, 0.06).translate(30, 0, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(4) }));
      const holder = new THREE.Group();
      holder.add(fan, edge);
      holder.position.copy(origin);
      const tagged = new Set<Combatant>();
      sim.addEntity(new TimedEntity(c, origin, 3.2, (e, s) => {
        const t = Math.min(1, e.age / 3);
        const ang = (-50 + 100 * t) * (Math.PI / 180);
        const yaw = baseYaw + ang;
        holder.rotation.y = yaw + Math.PI / 2;
        edge.position.y = 2.5 + Math.sin(e.age * 6) * 3;
        (fan.material as THREE.MeshBasicMaterial).opacity = 0.2 * Math.sin(Math.min(1, e.age / 3.2) * Math.PI);
        const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
        for (const tt of s.combatants) {
          if (!tt.alive || tt.team === c.team || tagged.has(tt)) continue;
          const to = tt.pos.clone().sub(origin).setY(0);
          const d = to.length();
          if (d > 60) continue;
          to.normalize();
          if (to.dot(fwd) > Math.cos((7 * Math.PI) / 180)) {
            tagged.add(tt);
            tt.status.revealed = Math.max(tt.status.revealed, 5);
            s.effects.hitGlow(tt.chestPos(), new THREE.Vector3(0, 1, 0), def.color, false);
          }
        }
      }, holder, sim));
      if (c !== sim.player) sim.effects.sphereFlash(origin, 2, def.color, 0.5, true);
      abilitySound(sim, def, origin, c, 1);
      return true;
    },
  },
};

export { OwlScanner };
