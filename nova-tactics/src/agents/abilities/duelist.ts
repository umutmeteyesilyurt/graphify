import * as THREE from 'three';
import type { AbilityImpl } from './common';
import { abilitySound, aimPoint, flashAt, groundBelow, orbMesh, throwOrigin, throwVelocity, revealAround } from './common';
import { Projectile, TimedEntity } from '../Entities';
import { rand } from '../../core/math';
import { PLAYER_RADIUS, STAND_HEIGHT } from '../../core/Combatant';

/** Particles that follow a combatant for a duration (auras). */
function aura(sim: import('../../core/Sim').Sim, c: import('../../core/Combatant').Combatant, color: THREE.ColorRepresentation, duration: number, rate = 0.04, ring = false) {
  const col = new THREE.Color(color);
  let t = 0;
  let ringMesh: THREE.Mesh | null = null;
  if (ring) {
    ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.025, 8, 40), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(3), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    ringMesh.rotation.x = Math.PI / 2;
  }
  const e = new TimedEntity(c, c.pos, duration, (en, s, dt) => {
    if (!c.alive) {
      en.age = en.duration;
      return;
    }
    t -= dt;
    if (ringMesh) {
      ringMesh.position.set(c.pos.x, c.pos.y + 0.15 + Math.sin(en.age * 4) * 0.08, c.pos.z);
      ringMesh.rotation.z += dt * 2;
    }
    if (t <= 0) {
      t = rate;
      const a = Math.random() * Math.PI * 2;
      const r = rand(0.3, 0.6);
      if (c === s.player && Math.random() < 0.6) return; // fewer in first person
      s.effects.add.spawn({
        x: c.pos.x + Math.cos(a) * r, y: c.pos.y + rand(0.1, 1.7), z: c.pos.z + Math.sin(a) * r, vy: rand(0.5, 1.5), life: rand(0.5, 1),
        size0: 0.09, size1: 0, r: col.r * 3, g: col.g * 3, b: col.b * 3, a: 1, a1: 0,
      });
    }
  }, ringMesh ?? undefined, sim);
  sim.addEntity(e);
  return e;
}

export const DUELIST: Record<string, AbilityImpl> = {
  // ------------------------------------------------------------- KORA
  emberHeal: {
    cast(sim, c, def) {
      if (c.hp >= c.maxHp) return false;
      c.status.heal = Math.max(c.status.heal, 50);
      c.status.healRate = 12.5;
      aura(sim, c, def.color, 4, 0.03);
      sim.effects.ring(c.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 1.6, def.color, 0.6);
      abilitySound(sim, def, c.pos, c, 0.7);
      return true;
    },
  },
  solarFlare: {
    cast(sim, c, def, aim) {
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 15, 0.05), gravity: -4, bounce: 0.3, fuse: 0.55,
        trail: def.color, trailSize: 0.16, mesh: orbMesh(def.color, 0.08, 2.5),
        onDetonate: (pr, s) => {
          flashAt(s, pr.pos, 1.7, c, 0xfff1c0);
          abilitySound(s, def, pr.pos, null, 1);
        },
      }, sim);
      sim.addEntity(p);
      abilitySound(sim, def, c.eye(), c, 0.4, '_throw', 1.8);
      return true;
    },
  },
  lightDash: {
    cast(sim, c, def, aim) {
      const wish = new THREE.Vector3(c.vel.x, 0, c.vel.z);
      if (wish.lengthSq() < 0.5) wish.set(aim.dir.x, 0, aim.dir.z);
      wish.normalize();
      c.dashVel.copy(wish).multiplyScalar(44);
      c.status.dash = 0.18;
      const col = new THREE.Color(def.color);
      const start = c.pos.clone();
      sim.addEntity(new TimedEntity(c, c.pos, 0.35, (_e, s) => {
        for (let i = 0; i < 4; i++) {
          s.effects.add.spawn({
            x: c.pos.x + rand(-0.3, 0.3), y: c.pos.y + rand(0.2, 1.6), z: c.pos.z + rand(-0.3, 0.3), vx: -wish.x * 4, vz: -wish.z * 4,
            life: 0.35, size0: 0.12, size1: 0, r: col.r * 3, g: col.g * 3, b: col.b * 2, a: 1, a1: 0, stretch: 0.6,
          });
        }
      }));
      sim.effects.ring(start.clone().add(new THREE.Vector3(0, 0.05, 0)), 1.4, def.color, 0.35);
      abilitySound(sim, def, c.pos, c, 0.8);
      return true;
    },
  },
  supernova: {
    cast(sim, c, def) {
      c.status.empower = 10;
      c.status.speedBoost = 10;
      c.status.speedMul = 1.12;
      c.status.heal = Math.max(c.status.heal, 50);
      c.status.healRate = 5;
      aura(sim, c, def.color, 10, 0.02, true);
      if (c !== sim.player) sim.effects.sphereFlash(c.chestPos(), 3, def.color, 0.6);
      sim.effects.ring(c.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 6, def.color, 0.8);
      sim.effects.flashLight(c.chestPos(), def.color, 25, 12, 0.8);
      abilitySound(sim, def, c.pos, c, 1);
      return true;
    },
  },
  // ------------------------------------------------------------- VESNA
  crystalShell: {
    cast(sim, c, def) {
      if (c.armor >= 75) return false;
      c.armor = Math.min(75, c.armor + 50);
      c.armorMax = Math.max(c.armorMax, c.armor);
      const cp = c.chestPos();
      for (let i = 0; i < 14; i++) {
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), new THREE.MeshStandardMaterial({ color: 0xcff6ff, emissive: 0x6fd6ff, emissiveIntensity: 1.5, transparent: true, opacity: 0.85, roughness: 0.1, metalness: 0.2 }));
        const a = (i / 14) * Math.PI * 2;
        const h = rand(-0.8, 0.6);
        sim.effects.addMeshFx(m, 0.9, (t) => {
          const rr = 0.9 - t * 0.6;
          m.position.set(c.pos.x + Math.cos(a + t * 3) * rr, cp.y + h * (1 - t), c.pos.z + Math.sin(a + t * 3) * rr);
          m.scale.setScalar(1 - t * 0.7);
          (m.material as THREE.MeshStandardMaterial).opacity = 1 - t;
        }, () => {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        });
      }
      if (c !== sim.player) sim.effects.sphereFlash(cp, 1.1, def.color, 0.5, true);
      abilitySound(sim, def, cp, c, 0.8);
      return true;
    },
  },
  snowblind: {
    cast(sim, c, def, aim) {
      const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), new THREE.MeshStandardMaterial({ color: 0xe6fbff, emissive: 0x9fe8ff, emissiveIntensity: 2, roughness: 0.05 }));
      mesh.scale.set(0.7, 1.6, 0.7);
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 16, 0.2), gravity: 16, bounce: 0.55, restFuse: 0.6, fuse: 2.2,
        trail: '#cdf6ff', trailSize: 0.08, mesh, spin: 14,
        onDetonate: (pr, s) => {
          flashAt(s, pr.pos.clone().add(new THREE.Vector3(0, 0.4, 0)), 1.5, c, 0xeefcff);
          for (let i = 0; i < 30; i++) {
            s.effects.smoke.spawn({ x: pr.pos.x, y: pr.pos.y + 0.3, z: pr.pos.z, vx: rand(-3, 3), vy: rand(0, 3), vz: rand(-3, 3), life: rand(0.8, 1.5), size0: 0.2, size1: 1.0, r: 0.95, g: 0.98, b: 1, a: 0.5, a1: 0, drag: 2 });
          }
          s.effects.burst(pr.pos, 0xcff6ff, 40, 6, 0.8, 0.06, 6);
          abilitySound(s, def, pr.pos, null, 1);
        },
      }, sim);
      sim.addEntity(p);
      abilitySound(sim, def, c.eye(), c, 0.3, '_throw', 1.6);
      return true;
    },
  },
  iceSlide: {
    cast(sim, c, def, aim) {
      const dir = new THREE.Vector3(c.vel.x, 0, c.vel.z);
      if (dir.lengthSq() < 0.5) dir.set(aim.dir.x, 0, aim.dir.z);
      dir.normalize();
      c.dashVel.copy(dir).multiplyScalar(25);
      c.status.dash = 0.36;
      c.status.slide = 0.5;
      c.crouch = true;
      sim.addEntity(new TimedEntity(c, c.pos, 0.5, (_e, s) => {
        const g = groundBelow(s, c.pos, 0.5);
        if (g && Math.random() < 0.6) s.effects.glowDecals.add(g.clone(), new THREE.Vector3(0, 1, 0), rand(0.5, 0.9), new THREE.Color(0.25, 0.6, 0.9));
        s.effects.smoke.spawn({ x: c.pos.x, y: c.pos.y + 0.15, z: c.pos.z, vx: rand(-0.5, 0.5), vy: 0.4, vz: rand(-0.5, 0.5), life: 0.9, size0: 0.2, size1: 0.8, r: 0.85, g: 0.95, b: 1, a: 0.4, a1: 0 });
      }));
      abilitySound(sim, def, c.pos, c, 0.8);
      return true;
    },
  },
  winterGuard: {
    cast(sim, c, def) {
      c.status.damageReduce = 12;
      c.status.frost = 12;
      const cp = c.chestPos();
      const shards: THREE.Mesh[] = [];
      const grp = new THREE.Group();
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), new THREE.MeshStandardMaterial({ color: 0xdff8ff, emissive: 0x7fdcff, emissiveIntensity: 2 }));
        m.scale.set(0.6, 1.8, 0.6);
        shards.push(m);
        grp.add(m);
      }
      sim.addEntity(new TimedEntity(c, c.pos, 12, (e) => {
        if (!c.alive) e.age = e.duration;
        grp.position.set(c.pos.x, c.pos.y + 1.0, c.pos.z);
        shards.forEach((m, i) => {
          const a = e.age * 2.2 + (i / 6) * Math.PI * 2;
          m.position.set(Math.cos(a) * 0.75, Math.sin(e.age * 3 + i) * 0.35, Math.sin(a) * 0.75);
          m.rotation.y = a;
        });
        grp.visible = c !== sim.player;
      }, grp, sim));
      aura(sim, c, def.color, 12, 0.05);
      if (c !== sim.player) sim.effects.sphereFlash(cp, 2.4, def.color, 0.6, true);
      sim.effects.ring(c.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 5, def.color, 0.7);
      abilitySound(sim, def, cp, c, 1);
      return true;
    },
  },
  // ------------------------------------------------------------- DEMIR
  adrenaline: {
    cast(sim, c, def) {
      sim.heal(c, 40);
      c.status.speedBoost = 4;
      c.status.speedMul = 1.15;
      for (let i = 0; i < 3; i++) sim.schedule(i * 0.22, () => sim.effects.ring(c.pos.clone().add(new THREE.Vector3(0, 0.9, 0)), 2.2, def.color, 0.45, new THREE.Vector3(0, 1, 0)));
      aura(sim, c, def.color, 3, 0.05);
      abilitySound(sim, def, c.pos, c, 0.8);
      sim.playAt('heartbeat', c.pos, c, 0.6);
      return true;
    },
  },
  mirrorFlash: {
    cast(sim, c, def, aim) {
      const ap = aimPoint(sim, aim, 12);
      const target = ap.point.clone().addScaledVector(aim.dir, ap.hit ? -0.8 : 0);
      const start = throwOrigin(c, aim.dir);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.22), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.02, emissive: 0xff8899, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
      const dist = start.distanceTo(target);
      const travel = Math.max(0.15, dist / 40);
      sim.effects.addMeshFx(mesh, travel + 0.35, (t, dt) => {
        const tt = Math.min(1, (t * (travel + 0.35)) / travel);
        mesh.position.lerpVectors(start, target, tt);
        mesh.rotation.y += dt * 18;
        mesh.rotation.x += dt * 7;
      }, () => {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        flashAt(sim, target, 1.4, c, 0xffe6ea);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          sim.effects.beam(target, target.clone().add(new THREE.Vector3(Math.cos(a) * 3, Math.sin(a) * 3, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), c.yaw)), def.color, 0.3, 0.03);
        }
        abilitySound(sim, def, target, null, 1);
      });
      abilitySound(sim, def, start, c, 0.3, '_throw', 2);
      return true;
    },
  },
  shadowStep: {
    preview(sim, c, _def, aim) {
      const ap = aimPoint(sim, aim, 14);
      let p = ap.point.clone();
      if (ap.normal.y < 0.6) p.addScaledVector(ap.normal, 0.5);
      const g = groundBelow(sim, p, 0.6);
      if (!g) return { ok: false, point: p, normal: new THREE.Vector3(0, 1, 0), yaw: 0, reason: 'Zemin yok' };
      p = g;
      // capsule fits?
      const test = p.clone();
      const res = sim.world.resolveCapsule(test, PLAYER_RADIUS, STAND_HEIGHT);
      const ok = res.pushed.length() < 0.3 && p.distanceTo(c.pos) <= 15 && sim.world.visible(c.eye(), p.clone().add(new THREE.Vector3(0, 1, 0)));
      return { ok, point: p, normal: new THREE.Vector3(0, 1, 0), yaw: 0, reason: ok ? undefined : 'Geçersiz konum' };
    },
    cast(sim, c, def, aim) {
      const pv = DUELIST.shadowStep.preview!(sim, c, def, aim);
      if (!pv || !pv.ok) return false;
      const dest = pv.point.clone();
      const spawnDark = (p: THREE.Vector3) => {
        for (let i = 0; i < 26; i++) {
          sim.effects.smoke.spawn({ x: p.x + rand(-0.4, 0.4), y: p.y + rand(0, 1.8), z: p.z + rand(-0.4, 0.4), vy: rand(0.2, 1), life: rand(0.6, 1.2), size0: 0.3, size1: 0.9, r: 0.12, g: 0.02, b: 0.05, a: 0.7, a1: 0, drag: 1 });
        }
        sim.effects.burst(p.clone().add(new THREE.Vector3(0, 1, 0)), def.color, 25, 3, 0.6, 0.07);
      };
      spawnDark(c.pos.clone());
      spawnDark(dest);
      sim.effects.ring(dest.clone().add(new THREE.Vector3(0, 0.05, 0)), 1.5, def.color, 0.5);
      abilitySound(sim, def, c.pos, c, 0.8);
      sim.schedule(0.5, () => {
        if (!c.alive) return;
        c.pos.copy(dest);
        c.vel.set(0, 0, 0);
        spawnDark(dest);
        sim.playAt('teleport', dest, c, 0.7);
      });
      return true;
    },
  },
  crimsonHunt: {
    cast(sim, c, def) {
      c.status.hunt = 10;
      c.status.speedBoost = 10;
      c.status.speedMul = 1.1;
      aura(sim, c, def.color, 10, 0.03, true);
      sim.effects.ring(c.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 35, def.color, 1.2);
      sim.addEntity(new TimedEntity(c, c.pos, 30, (e, s) => {
        if (!c.alive || c.status.hunt <= 0) {
          e.age = e.duration;
          return;
        }
        e.data.t = (e.data.t ?? 0) - 1 / 60;
        if (e.data.t <= 0) {
          e.data.t = 0.25;
          revealAround(s, c.pos, 35, c.team, 0.5, false);
        }
      }));
      abilitySound(sim, def, c.pos, c, 1);
      return true;
    },
  },
};
