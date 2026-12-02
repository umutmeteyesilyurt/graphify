import * as THREE from 'three';
import type { Combatant } from '../core/Combatant';
import type { Sim, SoundEvent } from '../core/Sim';
import type { Match } from '../core/Match';
import type { NavMesh } from './NavMesh';
import type { TeamAI } from './TeamAI';
import type { Difficulty } from './Difficulty';
import type { BotManager } from './BotManager';
import type { SiteInfo } from '../maps/MapBuilder';
import { BotAbilities } from './BotAbilities';
import { stepMovement, MOVE } from '../player/Movement';
import { DEG, clamp, rand, wrapAngle } from '../core/math';
import type { Gun } from '../weapons/Gun';
import { smokeBlocks } from '../weapons/Ballistics';

type State = 'idle' | 'move' | 'hold' | 'engage' | 'plant' | 'defuse' | 'retreat' | 'investigate' | 'pickup' | 'postplant';

interface Memory {
  pos: THREE.Vector3;
  time: number;
  c: Combatant;
}

const _v = new THREE.Vector3();

/**
 * Per-bot brain: perception (vision cone, LOS, smokes, flashes, hearing),
 * decision state machine, navmesh movement, human-like aim and shooting,
 * spike handling and ability usage.
 */
export class Bot {
  c: Combatant;
  sim: Sim;
  match: Match;
  nav: NavMesh;
  team: TeamAI;
  diff: Difficulty;
  manager: BotManager;
  abilities: BotAbilities;
  state: State = 'idle';
  target: Combatant | null = null;
  targetVisible = false;
  private seenSince = 0;
  private retakeStage: THREE.Vector3 | null = null;
  private retakeFor = -1;
  private preAimed = false;
  private lastVisibleAt = -10;
  private memory = new Map<number, Memory>();
  private path: THREE.Vector3[] = [];
  private pathIdx = 0;
  private goal: THREE.Vector3 | null = null;
  private repathT = 0;
  private perceiveT = Math.random() * 0.2;
  private aimYaw = 0;
  private aimPitch = 0;
  private errYaw = 0;
  private errPitch = 0;
  private aimHead = false;
  private strafeT = 0;
  private strafeDir = 1;
  private stuckT = 0;
  private lastPos = new THREE.Vector3();
  private lookAt: THREE.Vector3 | null = null;
  private investigate: THREE.Vector3 | null = null;
  private soundCursor = 0;
  private walking = false;
  private crouching = false;
  private holdT = 0;
  assignment: { site: SiteInfo | null; spot: THREE.Vector3; look: THREE.Vector3 } | null = null;
  atHold = false;
  pushAfterUtility = 0;
  private personalSpot: THREE.Vector3 | null = null;
  private burstPause = 0;
  private wantJump = false;
  private stuckCount = 0;
  private sideStep = 0;

  constructor(c: Combatant, sim: Sim, match: Match, nav: NavMesh, team: TeamAI, diff: Difficulty, manager: BotManager) {
    this.c = c;
    this.sim = sim;
    this.match = match;
    this.nav = nav;
    this.team = team;
    this.diff = diff;
    this.manager = manager;
    this.abilities = new BotAbilities(this);
    this.aimYaw = c.yaw;
    c.brain = this;
    sim.events.on('damage', (e) => {
      if (e.target === this.c && e.attacker && e.attacker.team !== this.c.team) {
        // shot at: remember the shooter's position and turn towards it
        this.remember(e.attacker, e.attacker.pos);
        if (!this.target) this.lookAt = e.attacker.eye(new THREE.Vector3());
      }
    });
  }

  onRoundStart() {
    this.state = 'idle';
    this.target = null;
    this.targetVisible = false;
    this.memory.clear();
    this.path = [];
    this.goal = null;
    this.investigate = null;
    this.lookAt = null;
    this.atHold = false;
    this.personalSpot = null;
    this.aimYaw = this.c.yaw;
    this.aimPitch = 0;
    this.soundCursor = this.sim.time;
    this.abilities.onRoundStart();
  }

  private remember(c: Combatant, pos: THREE.Vector3) {
    this.memory.set(c.id, { pos: pos.clone(), time: this.sim.time, c });
    this.team.report(c, pos, this.sim.time);
  }

  // ------------------------------------------------------------ perception
  private canSeeEnemy(e: Combatant, eye: THREE.Vector3): THREE.Vector3 | null {
    const s = this.c.status;
    if (s.flash > 0.25) return null;
    const maxDist = s.nearsight > 0 ? 7 : 75; // matches the radius the player still sees under nearsight
    const head = e.headPos(new THREE.Vector3());
    const chest = e.chestPos(new THREE.Vector3());
    const d = eye.distanceTo(chest);
    if (d > maxDist) return null;
    // vision cone (close enemies are noticed even at the edge)
    const fwd = new THREE.Vector3(-Math.sin(this.c.yaw), 0, -Math.cos(this.c.yaw));
    const to = chest.clone().sub(eye).setY(0).normalize();
    const cone = Math.cos((this.diff.fov / 2) * DEG);
    if (to.dot(fwd) < cone && d > 4) return null;
    for (const p of [head, chest, e.pos.clone().add(new THREE.Vector3(0, 0.5, 0))]) {
      if (smokeBlocks(this.sim.effects.smokes, eye, p)) continue;
      if (this.sim.world.visible(eye, p)) return p;
    }
    return null;
  }

  private perceive() {
    const c = this.c;
    const eye = c.eye(new THREE.Vector3());
    let best: Combatant | null = null;
    let bestScore = Infinity;
    let bestVisible = false;
    for (const e of this.sim.combatants) {
      if (!e.alive || e.team === c.team) continue;
      const seen = this.canSeeEnemy(e, eye);
      if (seen) this.remember(e, e.pos);
      const revealed = e.status.revealed > 0;
      if (revealed) this.remember(e, e.pos);
      if (!seen) continue;
      const d = e.pos.distanceTo(c.pos);
      // prefer close enemies and the current target
      const score = d - (e === this.target ? 6 : 0) - (e.planting || e.defusing ? 10 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
        bestVisible = true;
      }
    }
    if (best !== this.target) {
      if (best) {
        this.seenSince = this.sim.time;
        this.aimHead = Math.random() < this.diff.headChance;
        // holding an angle pays off: an enemy appearing where we already aim is shot sooner and cleaner
        const to = best.chestPos(new THREE.Vector3()).sub(c.eye(new THREE.Vector3()));
        const dYaw = wrapAngle(Math.atan2(-to.x, -to.z) - this.aimYaw);
        const dPitch = Math.atan2(to.y, Math.hypot(to.x, to.z)) - this.aimPitch;
        this.preAimed = Math.hypot(dYaw, dPitch) < 0.2 && c.vel.lengthSq() < 4;
        // fresh aim error when acquiring a new target
        const err = this.diff.aimError * (0.6 + Math.random() * 0.8) * (c.status.concuss > 0 ? 2 : 1) * (this.preAimed ? 0.8 : 1);
        const a = Math.random() * Math.PI * 2;
        this.errYaw = Math.cos(a) * err;
        this.errPitch = Math.sin(a) * err * 0.6;
      }
      this.target = best;
    }
    this.targetVisible = bestVisible;
    if (bestVisible) this.lastVisibleAt = this.sim.time;
    // hearing
    for (const s of this.sim.sounds) {
      if (s.time <= this.soundCursor) continue;
      this.hear(s);
    }
    this.soundCursor = this.sim.time;
  }

  private hear(s: SoundEvent) {
    if (!s.source || s.source.team === this.c.team || !s.source.alive) return;
    const d = s.pos.distanceTo(this.c.pos);
    if (d > s.radius * this.diff.hearing) return;
    // rough position (sound isn't precise)
    const p = s.pos.clone().add(new THREE.Vector3(rand(-2, 2), 0, rand(-2, 2)));
    this.remember(s.source, p);
    if (!this.target) {
      this.lookAt = p.clone().setY(p.y + 1.4);
      if (this.state === 'hold' || this.state === 'idle') this.investigate = d < 22 && Math.random() < 0.4 ? p : null;
    }
  }

  // ------------------------------------------------------------ navigation
  private setGoal(p: THREE.Vector3, force = false) {
    if (!force && this.goal && this.goal.distanceTo(p) < 1.5 && this.path.length) return;
    this.goal = p.clone();
    const path = this.nav.findPath(this.c.pos, p);
    this.path = path ?? [p.clone()];
    this.pathIdx = 0;
    this.repathT = 3 + Math.random();
  }

  /** Steering towards the current path. Returns wish direction (or zero when arrived). */
  private followPath(dt: number): THREE.Vector3 {
    const wish = new THREE.Vector3();
    if (!this.goal || !this.path.length) return wish;
    this.repathT -= dt;
    if (this.repathT <= 0) this.setGoal(this.goal, true);
    while (this.pathIdx < this.path.length) {
      const p = this.path[this.pathIdx];
      const dx = p.x - this.c.pos.x, dz = p.z - this.c.pos.z;
      const d = Math.hypot(dx, dz);
      const last = this.pathIdx === this.path.length - 1;
      const dy = Math.abs(p.y - this.c.pos.y);
      if (d < (last ? 0.6 : 0.5) && (dy < 1.3 || last)) {
        this.pathIdx++;
        this.stuckCount = 0;
        continue;
      }
      wish.set(dx / d, 0, dz / d);
      break;
    }
    // stuck detection with escalating recovery
    const moved = this.c.pos.distanceTo(this.lastPos);
    this.lastPos.copy(this.c.pos);
    if (wish.lengthSq() > 0 && moved < 0.5 * dt) {
      this.stuckT += dt;
      if (this.stuckT > 0.8) {
        this.stuckT = 0;
        this.stuckCount++;
        this.wantJump = true;
        if (this.stuckCount === 2 && this.pathIdx < this.path.length - 1) this.pathIdx++;
        else if (this.stuckCount >= 4 && this.goal) {
          // detour through a nearby open spot, then resume
          const spots = this.nav.coverSpots(this.c.pos, 7);
          const detour = spots[Math.floor(Math.random() * spots.length)];
          const final = this.goal.clone();
          if (detour) {
            const p1 = this.nav.findPath(this.c.pos, detour) ?? [];
            const p2 = this.nav.findPath(detour, final) ?? [final];
            this.path = [...p1, ...p2];
            this.pathIdx = 0;
          }
          this.stuckCount = 0;
        } else if (this.goal) this.setGoal(this.goal, true);
        this.sideStep = (Math.random() < 0.5 ? 1 : -1) * 0.35;
      }
    } else this.stuckT = 0;
    if (this.sideStep !== 0 && wish.lengthSq() > 0) {
      wish.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.sideStep * 3);
      this.sideStep *= 0.9;
      if (Math.abs(this.sideStep) < 0.02) this.sideStep = 0;
    }
    return wish;
  }

  private arrived() {
    return !this.goal || this.pathIdx >= this.path.length;
  }

  // ------------------------------------------------------------ decisions
  private decide() {
    const c = this.c;
    const m = this.match;
    const spike = m.spike;
    const attacking = c.team === 'atk';
    if (m.phase === 'buy') {
      this.state = 'idle';
      return;
    }
    if (this.target && (this.targetVisible || this.sim.time - this.lastVisibleAt < 1.2)) {
      // retreat when weak and not committed
      if (c.hp < 30 && !this.targetVisible && Math.random() < 0.3) this.state = 'retreat';
      else this.state = 'engage';
      return;
    }
    if (this.state === 'engage') this.state = 'idle';
    // spike duties
    if (attacking) {
      if (spike.state === 'dropped' && this.manager.closestTo(spike.pos, c.squad) === c) {
        this.state = 'pickup';
        this.setGoal(spike.pos);
        return;
      }
      if (spike.state === 'carried' && spike.carrier === c && (this.team.executing || this.team.strategy === 'rush')) {
        const site = this.team.targetSite;
        if (site && m.rt.map.siteAt(c.pos) === site) {
          this.state = 'plant';
          return;
        }
        if (site) {
          this.state = 'move';
          // the staging spot from the waiting phase is not on the site: pick a plant spot
          if (!this.personalSpot || m.rt.map.siteAt(this.personalSpot) !== site) this.personalSpot = this.plantSpot(site);
          this.setGoal(this.personalSpot);
          this.walking = false;
          return;
        }
      }
      if (spike.state === 'planted') {
        this.decidePostPlant();
        return;
      }
    } else if (spike.state === 'planted') {
      const nearSpike = c.pos.distanceTo(spike.pos);
      const urgent = spike.timer < 12;
      const closest = this.manager.closestTo(spike.pos, c.squad) === c;
      // don't tap the spike alone into a crossfire unless time forces it
      const mates = this.match.alive(c.team).filter((o) => o !== c);
      const covered = mates.length === 0 || spike.timer < 20 || mates.some((o) => o.pos.distanceTo(spike.pos) < 16);
      if ((closest || urgent) && ((!this.recentEnemyNear(spike.pos, 14) && covered) || urgent || spike.timer < 9)) {
        if (nearSpike < 1.8) {
          this.state = 'defuse';
          return;
        }
        this.state = 'move';
        this.setGoal(spike.pos);
        return;
      }
    }
    if (this.investigate && this.state !== 'move') {
      this.state = 'investigate';
      this.setGoal(this.investigate);
      if (this.arrived() || this.c.pos.distanceTo(this.investigate) < 2) this.investigate = null;
      return;
    }
    if (attacking) this.decideAttack();
    else this.decideDefense();
  }

  private postPlantFor = -1;
  private watchPoints: THREE.Vector3[] = [];
  private watchT = 0;

  /**
   * After the plant: take a covered spot 5-13 m from the spike that still sees it, then hold the
   * retake approaches (crossfire). Snap to the spike as soon as someone starts defusing.
   */
  private decidePostPlant() {
    const spike = this.match.spike;
    const c = this.c;
    if (this.postPlantFor !== this.match.round) {
      this.postPlantFor = this.match.round;
      const sp = spike.pos.clone().setY(spike.pos.y + 0.4);
      const taken = this.match.all.filter((o) => o !== c && o.squad === c.squad && o.alive && o.brain).map((o) => (o.brain as Bot).personalSpot).filter(Boolean) as THREE.Vector3[];
      const spots = this.nav.coverSpots(spike.pos, 13).filter((p) => {
        const d = p.distanceTo(spike.pos);
        return d > 4.5 && this.sim.world.visible(p.clone().setY(p.y + 1.2), sp) && taken.every((t) => t.distanceTo(p) > 4);
      });
      this.personalSpot = spots.length ? spots.sort((a, b) => a.distanceTo(c.pos) - b.distanceTo(c.pos))[Math.min(spots.length - 1, Math.floor(Math.random() * 2))] : spike.pos.clone();
      this.watchPoints = this.team.retakeApproaches(spike.pos);
      this.watchT = 0;
    }
    this.setGoal(this.personalSpot!);
    const arrived = this.arrived() || c.pos.distanceTo(this.personalSpot!) < 1.2;
    this.state = arrived ? 'hold' : 'postplant';
    this.walking = arrived;
    if (spike.defuser || spike.timer < 6) {
      this.lookAt = spike.pos.clone().add(new THREE.Vector3(0, 0.6, 0));
      return;
    }
    // cycle between the approaches, mostly the one closest to the defenders' spawn
    this.watchT -= this.diff.perceive;
    if (this.watchT <= 0 || !this.lookAt) {
      this.watchT = 3 + Math.random() * 3;
      const i = Math.random() < 0.6 ? 0 : Math.floor(Math.random() * this.watchPoints.length);
      const w = this.watchPoints[i] ?? spike.pos;
      this.lookAt = w.clone().setY(w.y + 1.4);
    }
  }

  private recentEnemyNear(p: THREE.Vector3, r: number) {
    for (const mm of this.memory.values()) if (this.sim.time - mm.time < 3 && mm.pos.distanceTo(p) < r && mm.c.alive) return true;
    return false;
  }

  private plantSpot(site: SiteInfo): THREE.Vector3 {
    const spots = this.nav.coverSpots(site.center, 6).filter((p) => this.match.rt.map.siteAt(p) === site);
    return spots.length ? spots[Math.floor(Math.random() * spots.length)] : site.center.clone();
  }

  private decideAttack() {
    const t = this.team;
    const site = t.targetSite;
    if (!site) return;
    const isLurker = t.lurker === this.c;
    if (!t.executing && !isLurker) {
      // move to staging, spread slightly, wait
      const idx = t.strategy === 'split' ? this.manager.indexIn(this.c) % t.staging.length : 0;
      const st = t.staging[idx] ?? site.center;
      this.personalSpot ??= this.nav.snap(st.clone().add(new THREE.Vector3(rand(-3, 3), 0, rand(-3, 3))));
      this.state = this.arrived() && this.goal ? 'hold' : 'move';
      this.setGoal(this.personalSpot);
      this.walking = this.c.pos.distanceTo(this.personalSpot) < 14 && this.diff.id !== 'easy';
      this.lookAt = site.center.clone().add(new THREE.Vector3(0, 1.4, 0));
      return;
    }
    // execute: push into the site, take spots
    if (this.pushAfterUtility > 0) return;
    if (!this.personalSpot || this.match.rt.map.siteAt(this.personalSpot) !== site) {
      const spots = this.nav.coverSpots(site.center, 9);
      this.personalSpot = spots.length ? spots[Math.floor(Math.random() * spots.length)] : site.center.clone();
    }
    this.walking = isLurker && this.diff.id !== 'easy';
    this.state = this.arrived() && this.goal ? 'hold' : 'move';
    this.setGoal(this.personalSpot);
    this.lookAt = null;
  }

  private decideDefense() {
    const t = this.team;
    this.assignment = t.assignments.get(this.c.id) ?? this.assignment;
    let spot = this.assignment?.spot;
    let look = this.assignment?.look;
    if (t.rotateTo && this.assignment?.site !== t.rotateTo) {
      // rotate (not everyone: keep one anchor on other sites)
      if (!this.personalSpot || this.match.rt.map.siteAt(this.personalSpot) !== t.rotateTo) {
        const spots = this.nav.coverSpots(t.rotateTo.center, 12);
        this.personalSpot = spots.length ? spots[Math.floor(Math.random() * spots.length)] : t.rotateTo.center.clone();
      }
      spot = this.personalSpot;
      look = t.rotateTo.center.clone();
    }
    if (!spot) return;
    // retake: rotators gather on their approach ~15 m out and push together
    const spike = this.match.spike;
    if (spike.state === 'planted' && this.c.pos.distanceTo(spike.pos) > 17) {
      const mates = this.match.alive(this.c.team).filter((o) => o !== this.c);
      const ready = mates.filter((o) => o.pos.distanceTo(spike.pos) < 19).length;
      const go = spike.timer < 22 || mates.length === 0 || ready >= 1;
      if (!go) {
        if (!this.retakeStage || this.retakeFor !== this.match.round) {
          this.retakeFor = this.match.round;
          this.retakeStage = this.nav.snap(this.team.pathPointAlong(spike.pos, this.c.pos, 15));
        }
        spot = this.retakeStage;
        look = spike.pos.clone();
      }
    }
    this.setGoal(spot);
    this.atHold = this.arrived() || this.c.pos.distanceTo(spot) < 1.2;
    this.state = this.atHold ? 'hold' : 'move';
    if (this.atHold && look) this.lookAt = look.clone().setY(look.y + 1.4);
    else if (spike.state === 'planted' && this.c.pos.distanceTo(spike.pos) < 28) this.lookAt = spike.pos.clone().setY(spike.pos.y + 1.2); // check the post-plant area while pushing
    else this.lookAt = null;
    this.walking = this.atHold;
  }

  // ------------------------------------------------------------ combat
  private gun(): Gun {
    const c = this.c;
    if (c.slot === 'spike' && this.state !== 'plant') {
      c.slot = c.primary ? 'primary' : 'secondary';
      c.model.setWeapon(c.gun.def, c.gun.skin, c.knifeStyle);
    }
    return c.gun;
  }

  private ensureWeapon() {
    const c = this.c;
    const want = c.primary && (c.primary.ammo > 0 || c.primary.reserve > 0) ? 'primary' : c.secondary ? 'secondary' : 'melee';
    if (c.slot !== want && this.state !== 'plant') {
      c.slot = want;
      c.model.setWeapon(c.gun.def, c.gun.skin, c.knifeStyle);
      c.gun.nextFire = Math.max(c.gun.nextFire, this.sim.time + c.gun.def.equipTime * 0.6);
    }
  }

  private aimAndShoot(dt: number, moving: boolean) {
    const c = this.c;
    const t = this.target;
    const g = this.gun();
    const now = this.sim.time;
    if (!t) return;
    const eye = c.eye(new THREE.Vector3());
    const aimPoint = this.aimHead ? t.headPos(new THREE.Vector3()) : t.chestPos(new THREE.Vector3());
    if (!this.targetVisible) {
      // pre-aim last known position
      const mem = this.memory.get(t.id);
      if (mem) aimPoint.copy(mem.pos).setY(mem.pos.y + 1.4);
    }
    const to = aimPoint.clone().sub(eye);
    const dist = to.length();
    const desiredYaw = Math.atan2(-to.x, -to.z);
    const desiredPitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    // error shrinks while tracking
    const k = Math.exp(-this.diff.errorDecay * dt * (moving ? 0.6 : 1));
    this.errYaw *= k;
    this.errPitch *= k;
    const tYaw = desiredYaw + this.errYaw * DEG;
    const tPitch = desiredPitch + this.errPitch * DEG;
    const maxTurn = this.diff.turnSpeed * DEG * dt * (c.status.flash > 0 ? 0.2 : 1);
    const dy = wrapAngle(tYaw - this.aimYaw);
    this.aimYaw += clamp(dy, -maxTurn, maxTurn) * (Math.abs(dy) < 0.05 ? 0.6 : 1);
    this.aimPitch += clamp(tPitch - this.aimPitch, -maxTurn, maxTurn);
    c.yaw = this.aimYaw;
    c.pitch = this.aimPitch;
    // fire decision
    if (!this.targetVisible || c.status.disarm > 0 || c.status.flash > 0.3) {
      c.firing = false;
      return;
    }
    if (now - this.seenSince < this.diff.reaction * (c.status.concuss > 0 ? 1.6 : 1) * (this.preAimed ? 0.8 : 1)) return;
    const angErr = Math.hypot(wrapAngle(desiredYaw - this.aimYaw), desiredPitch - this.aimPitch);
    const tolerance = Math.atan2(this.aimHead ? 0.16 : 0.3, dist) * 1.4 + 0.004;
    if (angErr > tolerance * 2.2) return;
    this.tryFire(g, now, dist, eye);
  }

  private tryFire(g: Gun, now: number, dist: number, _eye: THREE.Vector3) {
    const c = this.c;
    const def = g.def;
    if (g.isMelee) {
      if (dist < 2.2 && now >= g.nextFire) {
        this.sim.knifeAttack(c, Math.random() < 0.3);
        g.nextFire = now + 1 / def.fireRate;
      }
      return;
    }
    g.updateReload(now);
    if (g.reloading) return;
    if (g.ammo <= 0) {
      if (g.reserve > 0) {
        g.startReload(now);
        this.sim.playAt('mag_out', c.pos, c, 0.6);
      } else this.ensureWeapon();
      return;
    }
    if (now < g.nextFire) return;
    // tap at long range for discipline, spray up close
    const longRange = dist > 22 && def.category !== 'sniper' && def.category !== 'shotgun';
    if (this.burstPause > 0) {
      this.burstPause -= 1 / 60;
      return;
    }
    if (longRange && g.shotsThisSpray >= (Math.random() < this.diff.burstDiscipline ? 2 : 6)) {
      this.burstPause = def.recoil.resetTime * (0.8 + Math.random() * 0.4);
      return;
    }
    if (def.category === 'shotgun' && dist > 18) return;
    if (def.spinUp) g.spin = Math.min(1, g.spin + 1 / 60 / def.spinUp.spinTime);
    g.ammo--;
    const sp = g.spread({ speed01: Math.hypot(c.vel.x, c.vel.z) / MOVE.run, walking: this.walking, crouched: c.crouchT > 0.5, airborne: !c.grounded, zoomed: def.alt === 'ads' && dist > 15 }) + (c.status.stun > 0 ? 3 : 0);
    g.advancePattern(now);
    const comp = this.diff.sprayControl;
    const yaw = this.aimYaw - g.recoilX * (1 - comp) * DEG;
    const pitch = this.aimPitch + g.recoilY * (1 - comp) * DEG;
    const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    c.firing = true;
    this.sim.fireGun(c, g, dir, def.category === 'sniper' && dist > 6 ? sp * 0.05 : sp);
    if (def.burst && !def.burst.altOnly) {
      for (let i = 1; i < def.burst.count && g.ammo > 0; i++) {
        this.sim.schedule(def.burst.interval * i, () => {
          if (!c.alive || g.ammo <= 0) return;
          g.ammo--;
          g.advancePattern(this.sim.time);
          const y2 = this.aimYaw - g.recoilX * (1 - comp) * DEG;
          const p2 = this.aimPitch + g.recoilY * (1 - comp) * DEG;
          this.sim.fireGun(c, g, new THREE.Vector3(-Math.sin(y2) * Math.cos(p2), Math.sin(p2), -Math.cos(y2) * Math.cos(p2)), sp);
        });
      }
      g.nextFire = now + def.burst.interval * def.burst.count + 1 / def.fireRate;
    } else g.nextFire = now + g.interval();
  }

  // ------------------------------------------------------------ main update
  update(dt: number) {
    const c = this.c;
    if (!c.alive) return;
    const m = this.match;
    this.perceiveT -= dt;
    if (this.perceiveT <= 0) {
      this.perceiveT = this.diff.perceive * (0.8 + Math.random() * 0.4);
      this.perceive();
      this.decide();
    }
    if (this.pushAfterUtility > 0) this.pushAfterUtility -= dt;
    this.abilities.update(dt);
    this.ensureWeapon();
    const g = c.gun;
    g.updateReload(this.sim.time);
    if (!g.def.spinUp || !c.firing) g.spin = Math.max(0, g.spin - dt / 1.2);
    g.recover(dt, this.sim.time);

    let wish = new THREE.Vector3();
    let jump = false;
    const spike = m.spike;
    switch (this.state) {
      case 'idle':
        break;
      case 'move':
      case 'investigate':
      case 'pickup':
      case 'retreat':
      case 'postplant':
        wish = this.followPath(dt);
        if (this.state === 'retreat') {
          const t = this.target;
          if (t) {
            const away = c.pos.clone().sub(t.pos).setY(0).normalize();
            const spots = this.nav.coverSpots(c.pos, 9).filter((p) => !this.sim.world.visible(p.clone().setY(p.y + 1.4), t.eye(new THREE.Vector3())));
            const sp = spots.sort((a, b) => a.distanceTo(c.pos) - b.distanceTo(c.pos))[0];
            if (sp) this.setGoal(sp);
            else wish.copy(away);
          }
        }
        break;
      case 'hold': {
        this.holdT += dt;
        // occasional small reposition / crouch while holding an angle
        if (this.holdT > 4 + Math.random() * 6) {
          this.holdT = 0;
          this.crouching = Math.random() < 0.3 && this.diff.id !== 'easy';
        }
        break;
      }
      case 'engage': {
        // strafe while fighting (or stop to shoot accurately)
        this.strafeT -= dt;
        if (this.strafeT <= 0) {
          this.strafeT = rand(0.3, 0.9);
          this.strafeDir = Math.random() < 0.5 ? -1 : 1;
        }
        const t = this.target!;
        const dist = t.pos.distanceTo(c.pos);
        const fwd = new THREE.Vector3(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const shootingSoon = this.targetVisible && this.sim.time >= g.nextFire - 0.05;
        const stop = this.diff.counterStrafe && shootingSoon && g.def.category !== 'smg' && g.def.category !== 'shotgun';
        if (!stop) wish.copy(right).multiplyScalar(this.strafeDir * 0.8);
        if (g.def.category === 'shotgun' && dist > 8) wish.add(fwd);
        if (!this.targetVisible) {
          // chase last known position carefully
          const mem = this.memory.get(t.id);
          if (mem) {
            this.setGoal(mem.pos);
            wish = this.followPath(dt);
            this.walking = true;
          }
        }
        if (g.reloading && this.targetVisible && dist < 20) {
          const away = c.pos.clone().sub(t.pos).setY(0).normalize();
          wish.copy(away);
        }
        this.crouching = !this.diff.counterStrafe ? false : dist > 25 && this.targetVisible && Math.random() < 0.02 ? !this.crouching : this.crouching;
        break;
      }
      case 'plant': {
        if (c.slot !== 'spike') {
          c.slot = 'spike';
          c.model.setWeapon(null);
        }
        spike.plantTick(c, dt, true);
        if (spike.state !== 'carried') this.state = 'postplant';
        break;
      }
      case 'defuse': {
        spike.defuseTick(c, dt, true);
        if (spike.state !== 'planted') this.state = 'idle';
        break;
      }
    }
    if (this.wantJump) {
      jump = true;
      this.wantJump = false;
    }
    if (this.state !== 'plant' && spike.planter === c) spike.cancelPlant();
    if (this.state !== 'defuse' && spike.defuser === c) spike.cancelDefuse();

    // look direction when not fighting
    if (this.state !== 'engage') {
      let lookP: THREE.Vector3 | null = this.lookAt;
      if (!lookP && wish.lengthSq() > 0) lookP = c.eye(new THREE.Vector3()).add(wish.clone().multiplyScalar(5));
      if (lookP) {
        const to = lookP.clone().sub(c.eye(_v));
        const yaw = Math.atan2(-to.x, -to.z);
        const pitch = clamp(Math.atan2(to.y, Math.hypot(to.x, to.z)), -0.5, 0.5);
        const maxTurn = this.diff.turnSpeed * 0.6 * DEG * dt;
        this.aimYaw += clamp(wrapAngle(yaw - this.aimYaw), -maxTurn, maxTurn);
        this.aimPitch += clamp(pitch - this.aimPitch, -maxTurn, maxTurn);
      }
      c.yaw = this.aimYaw;
      c.pitch = this.aimPitch;
      c.firing = false;
    }
    if (this.state === 'engage' || (this.target && this.targetVisible)) this.aimAndShoot(dt, wish.lengthSq() > 0);

    if (m.phase === 'buy') wish.set(0, 0, 0);
    const ev = stepMovement(c, { wish: wish.lengthSq() > 0 ? wish.normalize() : wish, jump, crouch: this.crouching && this.state !== 'move', walk: this.walking && this.state !== 'engage' }, this.sim.world, dt);
    if (ev.footstep) {
      const v = Math.floor(Math.random() * 4);
      this.sim.audio.play3D(`step_${ev.footstep}_${v}`, c.pos, { volume: 0.9, ref: 3, max: 45, rate: rand(0.92, 1.08) });
      this.sim.emitSound(c.pos, 24, 'step', c);
    }
    if (ev.landed > 0) this.sim.emitSound(c.pos, 14, 'land', c);
  }
}
