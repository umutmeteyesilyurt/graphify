import * as THREE from 'three';
import type { AbilityImpl, PlacePreview } from './common';
import { abilitySound, abilitySoundSpec, aimPoint, enemiesInRadius, groundBelow, groundDisc, orbMesh, throwOrigin, throwVelocity } from './common';
import { Projectile, TimedEntity } from '../Entities';
import { rand } from '../../core/math';
import type { Sim } from '../../core/Sim';
import type { Combatant } from '../../core/Combatant';

/** Smoke dropped from the sky onto a map-selected point. */
function skySmoke(sim: Sim, c: Combatant, point: THREE.Vector3, color: string, rim: string, duration: number, radius: number, sound: string, embers = false) {
  const g = groundBelow(sim, point, 3) ?? point.clone();
  const target = g.clone().add(new THREE.Vector3(0, radius * 0.45, 0));
  const start = target.clone().add(new THREE.Vector3(0, 18, 0));
  const orb = orbMesh(rim, 0.12, 2.5);
  sim.effects.addMeshFx(orb as unknown as THREE.Mesh, 0.55, (t) => {
    orb.position.lerpVectors(start, target, t * t);
    sim.effects.trail(orb.position, rim, 0.2, 0.3);
  }, () => {
    const h = sim.effects.smokeVolume(target, radius, color, duration, rim);
    h.team = c.team;
    sim.effects.burst(target, rim, 30, 4, 0.6, 0.1);
    abilitySoundSpec(sim, sound, 'hiss', 0.9, 1.4, target, null, 0.9);
    if (embers) {
      sim.addEntity(new TimedEntity(c, target, duration, (e, s) => {
        if (Math.random() < 0.3) {
          const a = Math.random() * Math.PI * 2, r = Math.random() * radius;
          s.effects.add.spawn({ x: target.x + Math.cos(a) * r, y: target.y + rand(-radius * 0.4, radius * 0.6), z: target.z + Math.sin(a) * r, vy: rand(0.2, 0.8), life: rand(0.8, 1.6), size0: 0.05, size1: 0, r: 4, g: 1.4, b: 0.3, a: 1, a1: 0 });
        }
        if (!h.alive) e.age = e.duration;
      }));
    }
  });
}

/** Slowing / damaging area attached to a ground point. */
function areaEntity(sim: Sim, c: Combatant, pos: THREE.Vector3, radius: number, duration: number, visual: THREE.Object3D, tick: (e: TimedEntity, s: Sim, dt: number) => void) {
  visual.position.copy(pos);
  const e = new TimedEntity(c, pos, duration, tick, visual, sim);
  sim.addEntity(e);
  return e;
}

export const CONTROLLER: Record<string, AbilityImpl> = {
  // ------------------------------------------------------------- SELIN
  silenceSeal: {
    cast(sim, c, def, aim) {
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 13, 0.3), gravity: 15, bounce: 0.3, restFuse: 0.5, fuse: 3,
        mesh: orbMesh(def.color, 0.07), trail: def.color, trailSize: 0.08,
        onDetonate: (pr, s) => {
          const pos = groundBelow(s, pr.pos, 0.6) ?? pr.pos.clone();
          const disc = groundDisc(6, def.color, 0.9);
          const glyph = new THREE.Group();
          glyph.add(disc);
          areaEntity(s, c, pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 6, 1.6, glyph, (e, ss) => {
            disc.rotation.z += 1 / 60;
            (disc.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - e.age / e.duration);
            if (Math.random() < 0.8) {
              const a = Math.random() * Math.PI * 2, r = Math.random() * 6;
              ss.effects.add.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + 0.1, z: pos.z + Math.sin(a) * r, vy: rand(1, 3), life: 0.8, size0: 0.08, size1: 0, r: 2.4, g: 1.8, b: 4, a: 1, a1: 0 });
            }
          });
          for (const t of enemiesInRadius(s, c, pos, 6)) {
            t.status.suppress = Math.max(t.status.suppress, 6);
            s.effects.hitGlow(t.headPos(), new THREE.Vector3(0, 1, 0), def.color, false);
          }
          s.effects.ring(pos.clone().add(new THREE.Vector3(0, 0.1, 0)), 6, def.color, 0.5);
          abilitySound(s, def, pos, null, 1);
        },
      }, sim);
      sim.addEntity(p);
      return true;
    },
  },
  eclipseOrb: {
    cast(sim, c, def, aim) {
      const dir = aim.dir.clone().normalize();
      const hit = new Set<Combatant>();
      const orb = orbMesh('#2a0b66', 0.22, 2.2);
      const p = new Projectile(c, {
        pos: throwOrigin(c, dir), vel: dir.clone().multiplyScalar(14), gravity: 0, passWalls: true, maxDist: 24, mesh: orb,
        onTick: (pr, s) => {
          s.effects.smoke.spawn({ x: pr.pos.x + rand(-0.2, 0.2), y: pr.pos.y + rand(-0.2, 0.2), z: pr.pos.z + rand(-0.2, 0.2), vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), vz: rand(-0.5, 0.5), life: 0.8, size0: 0.35, size1: 0.1, r: 0.15, g: 0.05, b: 0.35, a: 0.8, a1: 0 });
          s.effects.add.spawn({ x: pr.pos.x, y: pr.pos.y, z: pr.pos.z, vx: rand(-1, 1), vy: rand(-1, 1), vz: rand(-1, 1), life: 0.4, size0: 0.1, size1: 0, r: 1.6, g: 0.8, b: 4, a: 1, a1: 0 });
          for (const t of enemiesInRadius(s, c, pr.pos.clone().setY(pr.pos.y - 1), 2.3)) {
            if (hit.has(t)) continue;
            hit.add(t);
            t.status.nearsight = Math.max(t.status.nearsight, 3.5);
            s.effects.hitGlow(t.headPos(), dir, def.color, false);
          }
        },
        onDetonate: (pr, s) => s.effects.burst(pr.pos, def.color, 20, 2, 0.6, 0.1),
      }, sim);
      sim.addEntity(p);
      abilitySound(sim, def, c.eye(), c, 0.9);
      return true;
    },
  },
  mapSmokes: {
    mapPoints: 2,
    mapRange: 70,
    cast(sim, c, def, aim) {
      if (!aim.points?.length) return false;
      skySmoke(sim, c, aim.points[0], '#8b85a6', '#d9cfff', 15, 4.3, 'ab_mapSmokes_land');
      abilitySound(sim, def, c.pos, c, 0.6, '_cast', 1.4);
      return true;
    },
  },
  darkNight: {
    cast(sim, c, def) {
      for (const t of sim.combatants) if (t.alive && t.team !== c.team) t.status.nearsight = Math.max(t.status.nearsight, 7);
      sim.events.emit('mapDarkness', { team: c.team, duration: 7 } as any);
      if (c !== sim.player) sim.effects.sphereFlash(c.chestPos(), 6, def.color, 0.8);
      sim.effects.ring(c.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 90, def.color, 2.0, undefined, true);
      abilitySound(sim, def, c.pos, null, 1.2);
      return true;
    },
  },
  // ------------------------------------------------------------- HALDOR
  snowCloud: {
    cast(sim, c, def, aim) {
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 15, 0.25), gravity: 15, bounce: 0.25, restFuse: 0.25, fuse: 4,
        mesh: orbMesh('#ffffff', 0.08, 1.8), trail: def.color, trailSize: 0.09, smokyTrail: true,
        onDetonate: (pr, s) => {
          const pos = pr.pos.clone().add(new THREE.Vector3(0, 1.4, 0));
          const h = s.effects.smokeVolume(pos, 4.0, '#d2dbe5', 13, '#ffffff');
          h.team = c.team;
          s.addEntity(new TimedEntity(c, pos, 13, (e, ss) => {
            if (!h.alive) e.age = e.duration;
            for (let i = 0; i < 2; i++) {
              const a = Math.random() * Math.PI * 2, r = Math.random() * 3.8;
              ss.effects.add.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(-1.5, 2), z: pos.z + Math.sin(a) * r, vx: rand(-0.3, 0.3), vy: -0.6, vz: rand(-0.3, 0.3), life: 1.5, size0: 0.04, size1: 0.04, r: 1.5, g: 1.5, b: 1.6, a: 0.9, a1: 0 });
            }
          }));
          abilitySound(s, def, pos, null, 1);
        },
      }, sim);
      sim.addEntity(p);
      return true;
    },
  },
  frostField: {
    cast(sim, c, def, aim) {
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 14, 0.25), gravity: 15, bounce: 0.2, restFuse: 0.05, fuse: 4,
        mesh: orbMesh(def.color, 0.07), trail: def.color, trailSize: 0.08,
        onDetonate: (pr, s) => {
          const pos = (groundBelow(s, pr.pos, 0.6) ?? pr.pos.clone()).add(new THREE.Vector3(0, 0.04, 0));
          const vis = new THREE.Group();
          const disc = groundDisc(5, '#9fd8ff', 0.6);
          vis.add(disc);
          const iceMat = new THREE.MeshStandardMaterial({ color: 0xcfefff, emissive: 0x5fb8ff, emissiveIntensity: 0.6, transparent: true, opacity: 0.85, roughness: 0.05 });
          for (let i = 0; i < 18; i++) {
            const sp = new THREE.Mesh(new THREE.ConeGeometry(0.12, rand(0.3, 0.8), 5), iceMat);
            const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 4.6;
            sp.position.set(Math.cos(a) * r, 0.15, Math.sin(a) * r);
            sp.rotation.set(rand(-0.4, 0.4), 0, rand(-0.4, 0.4));
            vis.add(sp);
          }
          areaEntity(s, c, pos, 5, 7, vis, (e, ss) => {
            const k = Math.min(1, e.age / 0.3) * (e.age > e.duration - 0.6 ? (e.duration - e.age) / 0.6 : 1);
            vis.scale.setScalar(Math.max(0.01, k));
            if (Math.random() < 0.5) ss.effects.smoke.spawn({ x: pos.x + rand(-4, 4), y: pos.y + 0.2, z: pos.z + rand(-4, 4), vy: 0.2, life: 1.5, size0: 0.3, size1: 1.2, r: 0.85, g: 0.95, b: 1, a: 0.25, a1: 0 });
            for (const t of ss.combatants) {
              if (!t.alive || t.team === c.team) continue;
              if (t.pos.distanceTo(pos) < 5 && Math.abs(t.pos.y - pos.y) < 1.5) {
                t.status.slow = Math.max(t.status.slow, 0.3);
                t.status.slowMul = 0.55;
              }
            }
          });
          abilitySound(s, def, pos, null, 1);
        },
      }, sim);
      sim.addEntity(p);
      return true;
    },
  },
  stormWall: {
    preview(sim, c, _def, aim): PlacePreview {
      const dir = new THREE.Vector3(aim.dir.x, 0, aim.dir.z).normalize();
      const start = c.pos.clone().addScaledVector(dir, 1.2);
      const end = start.clone().addScaledVector(dir, 18);
      return { ok: true, point: start, end, normal: new THREE.Vector3(0, 1, 0), yaw: Math.atan2(-dir.x, -dir.z) };
    },
    cast(sim, c, def, aim) {
      const dir = new THREE.Vector3(aim.dir.x, 0, aim.dir.z).normalize();
      let prev = c.pos.clone().add(new THREE.Vector3(0, 1, 0));
      const n = 12;
      for (let i = 0; i < n; i++) {
        const p = c.pos.clone().addScaledVector(dir, 1.6 + i * 1.5);
        p.y += 1;
        if (!sim.world.visible(prev, p)) break;
        prev = p;
        const g = groundBelow(sim, p, 1.5) ?? p.clone().setY(c.pos.y);
        sim.schedule(i * 0.06, () => {
          const h = sim.effects.smokeVolume(g.clone().add(new THREE.Vector3(0, 1.7, 0)), 1.9, '#c3d3e1', 12, '#f3f9ff', 0.94);
          h.team = c.team;
          for (let k = 0; k < 6; k++) sim.effects.smoke.spawn({ x: g.x, y: g.y + rand(0, 3), z: g.z, vx: -dir.z * rand(1, 3), vy: rand(0, 0.5), vz: dir.x * rand(1, 3), life: 1.2, size0: 0.4, size1: 1.4, r: 0.9, g: 0.95, b: 1, a: 0.35, a1: 0 });
        });
      }
      abilitySound(sim, def, c.pos, c, 1);
      return true;
    },
  },
  polarVortex: {
    mapPoints: 1,
    mapRange: 80,
    cast(sim, c, def, aim) {
      const pt = aim.points?.[0];
      if (!pt) return false;
      const pos = groundBelow(sim, pt, 4) ?? pt.clone();
      const vis = new THREE.Group();
      vis.add(groundDisc(13, '#dff3ff', 0.35));
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 14, 48, 1, true), new THREE.MeshBasicMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
      cyl.position.y = 7;
      vis.add(cyl);
      areaEntity(sim, c, pos, 13, 10, vis, (e, s) => {
        cyl.rotation.y += 0.05;
        (cyl.material as THREE.MeshBasicMaterial).opacity = 0.12 * Math.min(1, e.age) * Math.min(1, (e.duration - e.age) * 2);
        for (let i = 0; i < 8 * s.effects.density; i++) {
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 13;
          s.effects.add.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(0, 8), z: pos.z + Math.sin(a) * r, vx: -Math.sin(a) * 6, vy: -1.5, vz: Math.cos(a) * 6, life: 1.2, size0: 0.05, size1: 0.05, r: 1.5, g: 1.6, b: 1.8, a: 0.9, a1: 0, stretch: 0.3 });
        }
        if (Math.random() < 0.3) s.effects.smoke.spawn({ x: pos.x + rand(-12, 12), y: pos.y + rand(0, 4), z: pos.z + rand(-12, 12), vx: rand(-3, 3), vz: rand(-3, 3), life: 2.5, size0: 1.5, size1: 3, r: 0.9, g: 0.95, b: 1, a: 0.25, a1: 0 });
        for (const t of s.combatants) {
          if (!t.alive || t.team === c.team) continue;
          if (t.pos.distanceTo(pos) < 13) {
            t.status.slow = Math.max(t.status.slow, 0.3);
            t.status.slowMul = 0.7;
            t.status.nearsight = Math.max(t.status.nearsight, 0.35);
          }
        }
      });
      abilitySound(sim, def, pos, null, 1.2);
      return true;
    },
  },
  // ------------------------------------------------------------- TEZCA
  lavaPool: {
    cast(sim, c, def, aim) {
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 14, 0.25), gravity: 15, bounce: 0.15, restFuse: 0.02, fuse: 4,
        mesh: orbMesh('#1a0f0c', 0.08, 1.4), trail: def.color, trailSize: 0.08, smokyTrail: true,
        onDetonate: (pr, s) => {
          const pos = (groundBelow(s, pr.pos, 0.6) ?? pr.pos.clone()).add(new THREE.Vector3(0, 0.04, 0));
          const vis = new THREE.Group();
          const lava = new THREE.Mesh(new THREE.CircleGeometry(4.5, 40), new THREE.MeshStandardMaterial({ color: 0x2a0a00, emissive: 0xff4a00, emissiveIntensity: 2.2, roughness: 0.4, transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -6 }));
          lava.rotation.x = -Math.PI / 2;
          vis.add(lava);
          const light = new THREE.PointLight(0xff5a1a, 0, 10, 2);
          void light;
          let dmgT = 0;
          areaEntity(s, c, pos, 4.5, 6, vis, (e, ss, dt) => {
            const k = Math.min(1, e.age / 0.25) * Math.min(1, (e.duration - e.age) / 0.5);
            vis.scale.setScalar(Math.max(0.01, k));
            (lava.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.8 + Math.sin(e.age * 6) * 0.4;
            for (let i = 0; i < 4 * ss.effects.density; i++) {
              const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 4.3;
              ss.effects.add.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + 0.1, z: pos.z + Math.sin(a) * r, vy: rand(1, 3), life: rand(0.3, 0.7), size0: rand(0.15, 0.35), size1: 0, r: 4, g: 1.2, b: 0.2, a: 1, a1: 0 });
            }
            if (Math.random() < 0.3) ss.effects.smoke.spawn({ x: pos.x + rand(-3, 3), y: pos.y + 0.4, z: pos.z + rand(-3, 3), vy: 1, life: 2, size0: 0.5, size1: 1.8, r: 0.2, g: 0.15, b: 0.13, a: 0.4, a1: 0 });
            dmgT -= dt;
            if (dmgT <= 0) {
              dmgT = 0.25;
              for (const t of ss.combatants) {
                if (!t.alive || (t.team === c.team && t !== c)) continue;
                if (t.pos.distanceTo(pos) < 4.5 && Math.abs(t.pos.y - pos.y) < 1.2) ss.applyDamage(t, t === c ? 4 : 8.75, c, 'ability', def.id, t.pos.clone().add(new THREE.Vector3(0, 0.3, 0)));
              }
            }
          });
          s.effects.explosion(pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 1.2, 0xff6a2a, 0.5);
          abilitySound(s, def, pos, null, 1);
        },
      }, sim);
      sim.addEntity(p);
      return true;
    },
  },
  gravityWell: {
    cast(sim, c, def, aim) {
      const p = new Projectile(c, {
        pos: throwOrigin(c, aim.dir), vel: throwVelocity(c, aim.dir, 14, 0.25), gravity: 15, bounce: 0.2, restFuse: 0.1, fuse: 4,
        mesh: orbMesh(def.color, 0.08), trail: def.color, trailSize: 0.08,
        onDetonate: (pr, s) => {
          const pos = (groundBelow(s, pr.pos, 0.6) ?? pr.pos.clone()).add(new THREE.Vector3(0, 0.05, 0));
          const vis = new THREE.Group();
          const disc = groundDisc(6, '#ff5a1a', 0.8);
          vis.add(disc);
          const core = orbMesh('#ff3d00', 0.25, 2.5);
          core.position.y = 1;
          vis.add(core);
          areaEntity(s, c, pos, 6, 5, vis, (e, ss, dt) => {
            disc.rotation.z -= dt * 4;
            core.scale.setScalar(1 + Math.sin(e.age * 10) * 0.15);
            for (let i = 0; i < 3; i++) {
              const a = Math.random() * Math.PI * 2;
              const r = 6;
              ss.effects.add.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(0.1, 1.5), z: pos.z + Math.sin(a) * r, vx: -Math.cos(a) * 6 - Math.sin(a) * 3, vy: 0.3, vz: -Math.sin(a) * 6 + Math.cos(a) * 3, life: 0.9, size0: 0.1, size1: 0.02, r: 3.5, g: 1.2, b: 0.4, a: 1, a1: 0 });
            }
            for (const t of ss.combatants) {
              if (!t.alive || t.team === c.team) continue;
              const to = pos.clone().sub(t.pos).setY(0);
              const d = to.length();
              if (d < 6 && d > 0.4 && Math.abs(t.pos.y - pos.y) < 2) {
                to.normalize();
                t.vel.x += to.x * 22 * dt;
                t.vel.z += to.z * 22 * dt;
                t.status.slow = Math.max(t.status.slow, 0.3);
                t.status.slowMul = 0.6;
              }
            }
          });
          abilitySound(s, def, pos, null, 1);
        },
      }, sim);
      sim.addEntity(p);
      return true;
    },
  },
  ashClouds: {
    mapPoints: 3,
    mapRange: 70,
    cast(sim, c, def, aim) {
      if (!aim.points?.length) return false;
      skySmoke(sim, c, aim.points[0], '#5a504c', '#b88a70', 14, 4.2, 'ab_ashClouds_land', true);
      abilitySound(sim, def, c.pos, c, 0.6, '_cast', 1.2);
      return true;
    },
  },
  volcanoHeart: {
    mapPoints: 1,
    mapRange: 80,
    cast(sim, c, def, aim) {
      const pt = aim.points?.[0];
      if (!pt) return false;
      const pos = (groundBelow(sim, pt, 4) ?? pt.clone()).add(new THREE.Vector3(0, 0.05, 0));
      const warn = groundDisc(8, '#ff3d00', 0.7);
      areaEntity(sim, c, pos, 8, 2.5, warn, (e, s) => {
        (warn.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.5 * Math.abs(Math.sin(e.age * (4 + e.age * 4)));
        if (Math.random() < 0.6) s.effects.smoke.spawn({ x: pos.x + rand(-7, 7), y: pos.y + 0.1, z: pos.z + rand(-7, 7), vy: rand(0.5, 2), life: 1, size0: 0.4, size1: 1, r: 0.3, g: 0.2, b: 0.15, a: 0.5, a1: 0 });
      });
      abilitySoundSpec(sim, 'ab_volcano_rumble', 'void', 0.5, 2.5, pos, null, 1.2);
      sim.schedule(2.5, () => {
        sim.effects.explosion(pos.clone().add(new THREE.Vector3(0, 0.5, 0)), 5, 0xff4a00, 2);
        for (let i = 0; i < 60; i++) sim.effects.add.spawn({ x: pos.x + rand(-1, 1), y: pos.y + 0.5, z: pos.z + rand(-1, 1), vx: rand(-4, 4), vy: rand(8, 22), vz: rand(-4, 4), life: rand(1, 2), size0: rand(0.2, 0.5), size1: 0.05, r: 4, g: 1.5, b: 0.3, a: 1, a1: 0, gravity: 14 });
        for (const t of sim.combatants) {
          if (!t.alive || t.team === c.team) continue;
          const d = t.pos.distanceTo(pos);
          if (d < 8) sim.applyDamage(t, 150 - (d / 8) * 90, c, 'ability', def.id, t.chestPos());
        }
        abilitySound(sim, def, pos, null, 1.3);
        // lingering fire
        const lava = groundDisc(5, '#ff5a1a', 0.7);
        let dmgT = 0;
        areaEntity(sim, c, pos, 5, 4, lava, (e, s, dt) => {
          for (let i = 0; i < 3; i++) s.effects.add.spawn({ x: pos.x + rand(-4.5, 4.5), y: pos.y + 0.1, z: pos.z + rand(-4.5, 4.5), vy: rand(1, 3), life: 0.5, size0: 0.3, size1: 0, r: 4, g: 1.3, b: 0.2, a: 1, a1: 0 });
          dmgT -= dt;
          if (dmgT <= 0) {
            dmgT = 0.25;
            for (const t of s.combatants) if (t.alive && t.team !== c.team && t.pos.distanceTo(pos) < 5) s.applyDamage(t, 5, c, 'ability', def.id, t.pos.clone());
          }
          (lava.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - e.age / e.duration);
        });
      });
      return true;
    },
  },
};

export { aimPoint };
