import * as THREE from 'three';
import type { Bot } from './Bot';
import { agent, type AbilityDef, type AbilityKey } from '../agents/AgentDefs';
import { canUse, castAbility, previewAbility, ultReady } from '../agents/AbilitySystem';
import type { AbilityAim } from '../agents/abilities/common';

/** Aim direction that lobs a projectile from `origin` towards `p`. */
function lobDir(origin: THREE.Vector3, p: THREE.Vector3, arc = 0.012): THREE.Vector3 {
  const d = p.clone().sub(origin);
  const dist = Math.hypot(d.x, d.z);
  d.normalize();
  d.y += Math.min(0.6, dist * arc);
  return d.normalize();
}

/**
 * Decides when a bot uses its agent's abilities, based on each ability's
 * `botUse` hint and the tactical situation (execute, retake, defence...).
 */
export class BotAbilities {
  bot: Bot;
  private cd = 2 + Math.random() * 2;
  private placedTraps = false;
  private smokedThisRound = false;
  private reconThisRound = false;

  constructor(bot: Bot) {
    this.bot = bot;
  }

  onRoundStart() {
    this.cd = 1.5 + Math.random() * 2;
    this.placedTraps = false;
    this.smokedThisRound = false;
    this.reconThisRound = false;
  }

  private abilities(): AbilityDef[] {
    return agent(this.bot.c.agentId).abilities;
  }

  private ready(key: AbilityKey) {
    return canUse(this.bot.c, key).ok && this.bot.c.abilityLock <= 0;
  }

  private cast(key: AbilityKey, aim: Partial<AbilityAim>): boolean {
    const c = this.bot.c;
    const full: AbilityAim = { origin: c.eye(new THREE.Vector3()), dir: aim.dir ?? c.forward(new THREE.Vector3()), points: aim.points, target: aim.target };
    // face the cast direction (looks natural and makes 'place' previews match)
    c.yaw = Math.atan2(-full.dir.x, -full.dir.z);
    c.pitch = Math.asin(Math.max(-1, Math.min(1, full.dir.y)));
    const ok = castAbility(this.bot.sim, c, key, full);
    if (ok) this.cd = 2.5 + Math.random() * 3;
    return ok;
  }

  update(dt: number) {
    this.cd -= dt;
    const b = this.bot;
    const c = b.c;
    if (this.cd > 0 || !c.alive || Math.random() > b.diff.utility * 0.9 + 0.1) {
      if (this.cd <= 0) this.cd = 1.2;
      return;
    }
    const m = b.match;
    if (m.phase !== 'live' && m.phase !== 'planted' && m.phase !== 'buy') return;
    const eye = c.eye(new THREE.Vector3());
    const now = b.sim.time;
    const intel = b.team.recentIntel(now, 3);
    const nearestIntel = intel.sort((a, z) => a.pos.distanceTo(c.pos) - z.pos.distanceTo(c.pos))[0];
    const attacking = c.team === 'atk';
    const site = attacking ? b.team.targetSite : b.assignment?.site ?? null;
    const distToSite = site ? c.pos.distanceTo(site.center) : 99;
    const executing = attacking && b.team.executing && distToSite < 30;
    const visibleEnemy = b.target && b.targetVisible;

    for (const ab of this.abilities()) {
      if (!this.ready(ab.key)) continue;
      if (ab.key === 'X' && !ultReady(c)) continue;
      switch (ab.botUse) {
        case 'flash': {
          const p = nearestIntel && nearestIntel.pos.distanceTo(c.pos) < 22 && !visibleEnemy ? nearestIntel.pos : executing && distToSite < 18 && site ? site.center : null;
          if (p && Math.random() < 0.6) {
            if (this.cast(ab.key, { dir: lobDir(eye, p.clone().add(new THREE.Vector3(0, 1.5, 0)), 0.008) })) {
              b.pushAfterUtility = 0.4;
              return;
            }
          }
          break;
        }
        case 'smoke': {
          if (this.smokedThisRound && ab.targeting !== 'map') break;
          const pts = attacking && executing && site ? b.manager.smokePoints(site, 'atk') : !attacking && site && intel.some((i) => i.pos.distanceTo(site.center) < 25) ? b.manager.smokePoints(site, 'def') : null;
          if (pts && pts.length) {
            const p = pts[Math.floor(Math.random() * pts.length)];
            if (ab.targeting === 'map') {
              if (this.cast(ab.key, { points: [p] })) {
                this.smokedThisRound = c.charges[ab.key] <= 0;
                return;
              }
            } else if (p.distanceTo(c.pos) < 26 && this.cast(ab.key, { dir: lobDir(eye, p) })) {
              this.smokedThisRound = true;
              return;
            }
          }
          break;
        }
        case 'recon': {
          if (this.reconThisRound) break;
          const p = executing && site ? site.center : !attacking && nearestIntel ? nearestIntel.pos : null;
          if (p) {
            const dir = ab.id === 'spiritBird' || ab.id === 'echoArrow' ? lobDir(eye, p.clone().add(new THREE.Vector3(0, 2, 0)), 0.004) : lobDir(eye, p);
            if (this.cast(ab.key, { dir })) {
              this.reconThisRound = true;
              return;
            }
          }
          break;
        }
        case 'heal': {
          if (ab.id === 'healingSpring') {
            const hurt = b.sim.combatants.find((o) => o.alive && o.team === c.team && o.hp < 60 && o.pos.distanceTo(c.pos) < 14);
            if (hurt && !visibleEnemy && this.cast(ab.key, { dir: hurt.chestPos().sub(eye).normalize(), target: hurt })) return;
          } else if (c.hp < 55 && !visibleEnemy && this.cast(ab.key, {})) return;
          break;
        }
        case 'mobility': {
          if (!b.target || !b.targetVisible) break;
          const d = b.target.pos.distanceTo(c.pos);
          const role = agent(c.agentId).role;
          if (role === 'duelist' && d < 14 && d > 4 && Math.random() < 0.5) {
            if (ab.id === 'shadowStep') {
              const pv = previewAbility(b.sim, c, ab.key, { origin: eye, dir: b.target.pos.clone().sub(eye).normalize() });
              if (pv?.ok && this.cast(ab.key, { dir: b.target.pos.clone().sub(eye).normalize() })) return;
            } else if (this.cast(ab.key, { dir: b.target.pos.clone().sub(c.pos).setY(0).normalize() })) return;
          }
          break;
        }
        case 'damage':
        case 'slow':
        case 'debuff': {
          let p: THREE.Vector3 | null = null;
          if (attacking && m.spike.state === 'planted' && m.spike.defuser) p = m.spike.pos;
          else if (nearestIntel && nearestIntel.pos.distanceTo(c.pos) < 24) p = nearestIntel.pos;
          else if (!attacking && executing === false && site && intel.some((i) => i.pos.distanceTo(site.center) < 12)) p = site.center;
          if (p && Math.random() < 0.7) {
            const dir = ab.id === 'quakeWave' || ab.id === 'eclipseOrb' ? p.clone().sub(eye).setY(0).normalize() : lobDir(eye, p);
            if (this.cast(ab.key, { dir })) return;
          }
          break;
        }
        case 'trap': {
          if (attacking || this.placedTraps || !b.atHold) break;
          if (this.placeTrap(ab)) {
            this.placedTraps = !(['C', 'Q', 'E'] as AbilityKey[]).some((k) => k !== ab.key && this.ready(k) && this.abilities().find((x) => x.key === k)?.botUse === 'trap');
            return;
          }
          break;
        }
        case 'wall': {
          const target = attacking && executing && site ? site.center : !attacking && nearestIntel && nearestIntel.pos.distanceTo(c.pos) < 15 ? nearestIntel.pos : null;
          if (target) {
            const dir = target.clone().sub(eye).setY(-0.25).normalize();
            const pv = previewAbility(b.sim, c, ab.key, { origin: eye, dir });
            if ((!pv || pv.ok) && this.cast(ab.key, { dir })) return;
          }
          break;
        }
        case 'buff':
          if (visibleEnemy || (executing && distToSite < 15)) if (this.cast(ab.key, {})) return;
          break;
        case 'ult-recon':
          if ((executing && distToSite < 35) || (!attacking && m.roundTime > 30 && intel.length === 0)) if (this.cast(ab.key, {})) return;
          break;
        case 'ult-zone': {
          let p: THREE.Vector3 | null = null;
          if (attacking && executing && site) p = site.center;
          else if (!attacking && m.spike.state === 'planted') p = m.spike.pos;
          else if (nearestIntel && intel.length >= 2) p = nearestIntel.pos;
          if (!p) break;
          if (ab.targeting === 'map') {
            if (this.cast(ab.key, { points: [p] })) return;
          } else if (ab.targeting === 'place') {
            const dir = c.pos.clone().add(new THREE.Vector3(0, 0, 0)).sub(eye).add(p.clone().sub(c.pos).normalize().multiplyScalar(4)).normalize();
            if (this.cast(ab.key, { dir })) return;
          } else if (this.cast(ab.key, {})) return;
          break;
        }
        case 'revive': {
          const dead = b.sim.combatants.find((o) => !o.alive && o.team === c.team && o.pos.distanceTo(c.pos) < 9);
          if (dead && !visibleEnemy && this.cast(ab.key, { target: dead, dir: dead.pos.clone().sub(eye).normalize() })) return;
          break;
        }
      }
    }
    this.cd = 0.8 + Math.random();
  }

  /** Place a trap/device near the bot's hold position facing the attackers' approach. */
  private placeTrap(ab: AbilityDef): boolean {
    const b = this.bot;
    const c = b.c;
    const eye = c.eye(new THREE.Vector3());
    const look = b.assignment?.look ?? c.pos.clone().add(new THREE.Vector3(0, 0, 10));
    if (ab.id === 'laserWire') {
      // find a corridor wall nearby: probe 8 directions for a wall with another wall behind it
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const dir = new THREE.Vector3(Math.cos(a), -0.05, Math.sin(a)).normalize();
        const pv = previewAbility(b.sim, c, ab.key, { origin: eye, dir });
        if (pv?.ok) return this.cast(ab.key, { dir });
      }
      return false;
    }
    if (ab.id === 'watcherCam') {
      const dir = look.clone().sub(eye).normalize();
      dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 1.2);
      dir.y = 0.15;
      const pv = previewAbility(b.sim, c, ab.key, { origin: eye, dir: dir.normalize() });
      return !!pv?.ok && this.cast(ab.key, { dir });
    }
    // turret / lanterns: towards the approach, slightly down
    const dir = look.clone().sub(eye).normalize();
    dir.y = ab.id === 'lanterns' ? 0.05 : -0.35;
    dir.normalize();
    const pv = previewAbility(b.sim, c, ab.key, { origin: eye, dir });
    if (pv && !pv.ok) return false;
    return this.cast(ab.key, { dir });
  }
}
