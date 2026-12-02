import * as THREE from 'three';
import type { App } from './App';
import { Emitter } from './Events';
import type { Combatant } from './Combatant';
import type { World } from '../maps/World';
import type { Gun } from '../weapons/Gun';
import { smokeBlocks, traceBullet } from '../weapons/Ballistics';
import type { HitZone, SurfaceType, Team } from './types';
import { rand } from './math';
import { MOVE } from '../player/Movement';
import type { Entity } from '../agents/Entities';

export interface DamageEvent {
  target: Combatant;
  attacker: Combatant | null;
  amount: number;
  zone: HitZone | 'ability' | 'fall' | 'spike';
  weaponId: string;
  pos: THREE.Vector3;
  penetrated: boolean;
  killed: boolean;
  armorHit: boolean;
}

export interface KillEvent {
  victim: Combatant;
  killer: Combatant | null;
  weaponId: string;
  headshot: boolean;
  penetrated: boolean;
  assisters: Combatant[];
}

export interface SoundEvent {
  pos: THREE.Vector3;
  radius: number; // audible radius for AI
  kind: 'step' | 'shot' | 'ability' | 'spike' | 'land' | 'reload';
  source: Combatant | null;
  time: number;
}

export interface SimEvents extends Record<string, unknown> {
  damage: DamageEvent;
  kill: KillEvent;
  shot: { shooter: Combatant; weaponId: string; pos: THREE.Vector3; silenced: boolean };
  sound: SoundEvent;
  heal: { target: Combatant; amount: number };
  reveal: { by: string; targets: Combatant[]; pos: THREE.Vector3 };
  revive: { target: Combatant; by: Combatant };
  mapDarkness: { team: string; duration: number };
  ability: { caster: Combatant; key: string; abilityId: string };
}

const SURFACE_SOUND: Partial<Record<SurfaceType, string>> = {
  metal: 'impact_metal', wood: 'impact_wood', glass: 'impact_glass', snow: 'impact_soft', sand: 'impact_soft', fabric: 'impact_soft', water: 'impact_soft',
};

/**
 * Core gameplay simulation shared by the training range and matches:
 * combatants, shooting, damage, line of sight and AI-audible sound events.
 */
export class Sim {
  app: App;
  world: World;
  combatants: Combatant[] = [];
  player: Combatant | null = null;
  time = 0;
  events = new Emitter<SimEvents>();
  sounds: SoundEvent[] = [];
  /** Optional muzzle provider for the local player (viewmodel). */
  playerMuzzle: ((out: THREE.Vector3) => THREE.Vector3) | null = null;
  friendlyFire = false;
  damageScale = 1;
  levelRoot: THREE.Object3D;
  entities: Entity[] = [];

  constructor(app: App, world: World, levelRoot: THREE.Object3D) {
    this.app = app;
    this.world = world;
    this.levelRoot = levelRoot;
    app.audio.occlusion = (a, b) => !this.world.visible(a, b);
  }

  get effects() {
    return this.app.effects;
  }
  get audio() {
    return this.app.audio;
  }

  add(c: Combatant) {
    this.combatants.push(c);
    this.app.renderer.scene.add(c.model.root);
    if (!c.isBot && !c.isDummy) c.model.setVisible(false);
  }

  remove(c: Combatant) {
    const i = this.combatants.indexOf(c);
    if (i >= 0) this.combatants.splice(i, 1);
    this.app.renderer.scene.remove(c.model.root);
    c.model.dispose();
  }

  enemiesOf(team: Team) {
    return this.combatants.filter((c) => c.team !== team && c.alive);
  }

  alliesOf(c: Combatant) {
    return this.combatants.filter((o) => o.team === c.team && o.alive && o !== c);
  }

  /** Line of sight considering world geometry and smoke volumes. */
  canSee(a: THREE.Vector3, b: THREE.Vector3, ignoreSmoke = false): boolean {
    if (!ignoreSmoke && smokeBlocks(this.effects.smokes, a, b)) return false;
    return this.world.visible(a, b);
  }

  emitSound(pos: THREE.Vector3, radius: number, kind: SoundEvent['kind'], source: Combatant | null) {
    const e: SoundEvent = { pos: pos.clone(), radius, kind, source, time: this.time };
    this.sounds.push(e);
    if (this.sounds.length > 64) this.sounds.shift();
    this.events.emit('sound', e);
  }

  isLocal(c: Combatant | null) {
    return !!c && c === this.player;
  }

  playAt(name: string, pos: THREE.Vector3, src: Combatant | null, volume = 1, opts: { ref?: number; max?: number; rate?: number } = {}) {
    if (src && this.isLocal(src)) this.audio.play(name, volume, opts.rate ?? 1, 'sfx');
    else this.audio.play3D(name, pos, { volume, ref: opts.ref, max: opts.max, rate: opts.rate });
  }

  /**
   * Fire the combatant's current gun along aimDir. Handles spread, spray
   * pattern, pellets, penetration, effects, sound and damage.
   * `spreadDeg` is computed by the caller from movement state.
   */
  fireGun(c: Combatant, gun: Gun, aimDir: THREE.Vector3, spreadDeg: number, muzzle?: THREE.Vector3) {
    const def = gun.def;
    const origin = c.eye(new THREE.Vector3());
    const pellets = def.pellets ?? 1;
    const mz = muzzle ?? (this.isLocal(c) && this.playerMuzzle ? this.playerMuzzle(new THREE.Vector3()) : c.model.muzzleWorld(new THREE.Vector3()));
    // basis for spread
    const fwd = aimDir.clone().normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const hitTargets = new Map<Combatant, { dmg: number; zone: HitZone; point: THREE.Vector3; pen: boolean }>();
    for (let p = 0; p < pellets; p++) {
      let sp = spreadDeg;
      if (pellets > 1) sp = Math.max(spreadDeg * 0.5, 0) + (def.pelletSpread ?? 3);
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * Math.tan((sp * Math.PI) / 180);
      const dir = fwd.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
      const res = traceBullet(this.world, this.combatants, c, origin, dir, def.penetration, pellets > 1 ? 60 : 220, this.entities, gun.damageAt(10, 'body'));
      if (res.entityHit) {
        res.entityHit.damage(gun.damageAt(10, 'body'), this);
        this.effects.impact(res.end, dir.clone().negate(), 'metal', 0.6, false);
      }
      // visuals
      if (p === 0 || Math.random() < 0.5) this.effects.tracer(mz, res.end, def.tracer, pellets > 1 ? 280 : 360, pellets > 1 ? 0.02 : 0.03);
      let decals = 0;
      for (const imp of res.impacts) {
        this.effects.impact(imp.point, imp.normal, imp.surface, imp.exit ? 0.6 : pellets > 1 ? 0.5 : 1, decals++ < 3);
      }
      if (res.impacts.length && (p === 0 || Math.random() < 0.3)) {
        const first = res.impacts[0];
        this.audio.play3D(SURFACE_SOUND[first.surface] ?? 'impact_concrete', first.point, { volume: 0.45, rate: rand(0.9, 1.15), max: 40 });
        if (first.surface === 'metal' && Math.random() < 0.25) this.audio.play3D('ricochet', first.point, { volume: 0.35, max: 35 });
      }
      if (res.hit) {
        const t = res.hit.target;
        let dmg = gun.damageAt(res.hit.dist, res.hit.zone) * res.hit.damageMul;
        if (c.status.empower > 0) dmg *= 1.15;
        const prev = hitTargets.get(t);
        if (prev) {
          prev.dmg += dmg;
          if (res.hit.zone === 'head') prev.zone = 'head';
        } else hitTargets.set(t, { dmg, zone: res.hit.zone, point: res.hit.point, pen: res.hit.penetrated });
      }
      // flyby sound for local player
      if (this.player && this.player !== c && this.player.alive && Math.random() < 0.5) {
        const pe = this.player.eye(new THREE.Vector3());
        const toP = pe.clone().sub(origin);
        const along = toP.dot(dir);
        if (along > 2) {
          const closest = origin.clone().addScaledVector(dir, along);
          const miss = closest.distanceTo(pe);
          if (miss < 1.5 && miss > 0.2) this.audio.play3D('flyby', closest, { volume: 0.6, ref: 1, max: 10 });
        }
      }
    }
    for (const [t, h] of hitTargets) {
      this.applyDamage(t, h.dmg, c, h.zone, def.id, h.point, h.pen, fwd);
    }
    // muzzle flash (world, for others)
    if (!this.isLocal(c)) this.effects.muzzle(mz, fwd, def.category === 'shotgun' ? 1.5 : def.category === 'sidearm' ? 0.7 : 1, [1, 0.75, 0.4], !def.silenced);
    // sound
    const gname = this.audio.registerGun(def.id, def.sound);
    if (this.isLocal(c)) this.audio.play(gname, 0.75, rand(0.97, 1.03), 'sfx');
    else this.audio.play3D(gname, mz, { volume: def.silenced ? 0.5 : 1, ref: def.silenced ? 3 : 7, max: def.silenced ? 35 : 110, rate: rand(0.97, 1.03), reverb: 0.5 });
    this.emitSound(origin, def.silenced ? 14 : 55, 'shot', c);
    this.events.emit('shot', { shooter: c, weaponId: def.id, pos: origin, silenced: !!def.silenced });
    c.model.playFire();
  }

  /** Melee attack in front of the attacker. */
  knifeAttack(c: Combatant, heavy: boolean) {
    const k = c.melee.def.knife!;
    const origin = c.eye(new THREE.Vector3());
    const dir = c.forward(new THREE.Vector3());
    let best: { t: Combatant; d: number; zone: HitZone } | null = null;
    for (const o of this.combatants) {
      if (o === c || !o.alive) continue;
      // slightly fat ray: test a few offsets
      for (const off of [0, -0.12, 0.12]) {
        const d2 = dir.clone();
        d2.x += Math.cos(c.yaw) * off;
        d2.z -= Math.sin(c.yaw) * off;
        d2.normalize();
        const r = o.hitTest(origin, d2, k.range);
        if (r && (!best || r.dist < best.d)) best = { t: o, d: r.dist, zone: r.zone };
      }
    }
    const wall = this.world.raycast(origin, dir, k.range);
    if (best && (!wall || wall.distance > best.d)) {
      // backstab check
      const toAtt = new THREE.Vector3().subVectors(c.pos, best.t.pos).setY(0).normalize();
      const tf = new THREE.Vector3(-Math.sin(best.t.yaw), 0, -Math.cos(best.t.yaw));
      const back = tf.dot(toAtt) < -0.3;
      const dmg = heavy ? (back ? k.heavyBack : k.heavy) : back ? k.lightBack : k.light;
      const p = origin.clone().addScaledVector(dir, best.d);
      this.applyDamage(best.t, dmg, c, best.zone, 'knife', p, false, dir);
      this.playAt('knife_hit', p, c, 0.8);
    } else if (wall) {
      this.effects.impact(wall.point, wall.normal, wall.surface, 0.5, true);
      this.playAt('impact_concrete', wall.point, c, 0.5);
    }
    this.playAt('knife_swing', origin, c, 0.6, { rate: heavy ? 0.8 : rand(0.95, 1.1) });
    this.emitSound(origin, 8, 'shot', c);
  }

  applyDamage(target: Combatant, amount: number, attacker: Combatant | null, zone: DamageEvent['zone'], weaponId: string, pos: THREE.Vector3, penetrated = false, dir?: THREE.Vector3) {
    if (!target.alive || target.invulnerable) return;
    if (attacker && attacker !== target && attacker.team === target.team && !this.friendlyFire && zone !== 'spike') return;
    amount *= this.damageScale;
    if (target.status.damageReduce > 0) amount *= 0.6;
    if (target.status.vulnerable > 0) amount *= 1.25;
    let armorHit = false;
    if (target.armor > 0 && zone !== 'fall' && zone !== 'spike') {
      const absorb = Math.min(target.armor, amount * 0.66);
      target.armor -= absorb;
      amount -= absorb;
      armorHit = true;
      if (target.armor <= 0.01) target.armor = 0;
    }
    const before = target.hp;
    target.hp = Math.max(0, target.hp - amount);
    const dealt = before - target.hp + (armorHit ? 0 : 0);
    target.lastDamageTime = this.time;
    if (attacker && attacker !== target) {
      target.damageFrom.set(attacker.id, (target.damageFrom.get(attacker.id) ?? 0) + dealt);
      attacker.stats.damage += Math.round(dealt);
      if (zone === 'head') attacker.stats.headshots++;
      else if (zone === 'body') attacker.stats.bodyshots++;
      else if (zone === 'legs') attacker.stats.legshots++;
    }
    const killed = target.hp <= 0;
    if (attacker && attacker.status.frost > 0 && zone !== 'ability' && attacker !== target) {
      target.status.slow = Math.max(target.status.slow, 1.5);
      target.status.slowMul = Math.min(target.status.slowMul, 0.7);
    }
    // visuals: stylised glow burst (no blood)
    const col = target.team === 'atk' ? 0xff5a6e : 0x4ad7ff;
    if (zone !== 'fall' && zone !== 'spike') this.effects.hitGlow(pos, dir ? dir.clone().negate() : new THREE.Vector3(0, 1, 0), killed ? 0xffffff : col, zone === 'head', killed);
    if (attacker && this.isLocal(attacker) && target !== attacker) {
      this.audio.play(zone === 'head' ? 'hit_head' : armorHit ? 'hit_armor' : 'hit_body', 0.55, 1, 'ui');
    } else if (this.isLocal(target)) {
      this.audio.play('hit_body', 0.5, 0.8, 'sfx');
    } else this.audio.play3D(zone === 'head' ? 'hit_head' : 'hit_body', pos, { volume: 0.5, max: 30 });
    this.events.emit('damage', { target, attacker, amount: Math.round(Math.max(dealt, 0) + (armorHit ? 0 : 0)), zone, weaponId, pos: pos.clone(), penetrated, killed, armorHit });
    if (killed) this.kill(target, attacker, weaponId, zone === 'head', penetrated);
  }

  heal(target: Combatant, amount: number, overheal = false) {
    if (!target.alive) return;
    const cap = overheal ? target.maxHp + 50 : target.maxHp;
    const before = target.hp;
    target.hp = Math.min(cap, target.hp + amount);
    if (target.hp > before) this.events.emit('heal', { target, amount: target.hp - before });
  }

  kill(victim: Combatant, killer: Combatant | null, weaponId: string, headshot: boolean, penetrated: boolean) {
    if (!victim.alive && victim.hp > 0) return;
    victim.alive = false;
    victim.hp = 0;
    victim.killedBy = killer;
    victim.deadTime = this.time;
    victim.stats.deaths++;
    victim.planting = victim.defusing = false;
    victim.model.die();
    if (victim.isDummy) victim.model.setVisible(true);
    const assisters: Combatant[] = [];
    if (killer && killer !== victim && killer.team !== victim.team) {
      killer.stats.kills++;
      killer.stats.roundKills++;
      killer.stats.score += 150 + (headshot ? 30 : 0);
      if (killer.status.hunt > 0) killer.status.hunt += 3;
    }
    for (const [id, dmg] of victim.damageFrom) {
      if (killer && id === killer.id) continue;
      const a = this.combatants.find((c) => c.id === id);
      if (a && a.team !== victim.team && dmg >= 25) {
        a.stats.assists++;
        a.stats.score += 50;
        assisters.push(a);
      }
    }
    this.playAt('death', victim.chestPos(new THREE.Vector3()), victim, 0.6);
    this.events.emit('kill', { victim, killer, weaponId, headshot, penetrated, assisters });
  }

  /** Keep combatants from overlapping (simple circle separation in XZ). */
  private separate() {
    const cs = this.combatants;
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i];
      if (!a.alive || a.isDummy) continue;
      for (let j = i + 1; j < cs.length; j++) {
        const b = cs[j];
        if (!b.alive || b.isDummy || Math.abs(a.pos.y - b.pos.y) > 1.6) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        const min = 0.7;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (min - d) * 0.5;
          const nx = dx / d, nz = dz / d;
          a.pos.x -= nx * push; a.pos.z -= nz * push;
          b.pos.x += nx * push; b.pos.z += nz * push;
        }
      }
    }
  }

  /** Per-frame status effect timers, heal over time and model animation. */
  updateCombatants(dt: number) {
    this.separate();
    for (const c of this.combatants) {
      const s = c.status;
      for (const k of ['flash', 'slow', 'concuss', 'nearsight', 'revealed', 'stun', 'suppress', 'disarm', 'empower', 'speedBoost', 'damageReduce', 'vulnerable', 'dash', 'slide', 'hunt', 'frost'] as const) {
        if (s[k] > 0) s[k] = Math.max(0, s[k] - dt);
      }
      if (s.slow <= 0) s.slowMul = 1;
      if (s.speedBoost <= 0) s.speedMul = 1;
      if (c.abilityLock > 0) c.abilityLock -= dt;
      c.model.setRevealed(s.revealed > 0 && !!this.player && c.team !== this.player.team && c.alive);
      if (s.heal > 0 && c.alive) {
        const h = Math.min(s.heal, s.healRate * dt);
        s.heal -= h;
        this.heal(c, h);
      }
      const hs = Math.hypot(c.vel.x, c.vel.z);
      const moveYaw = hs > 0.2 ? Math.atan2(-c.vel.x, -c.vel.z) - c.yaw : 0;
      c.model.setPose(c.pos, c.yaw, dt, {
        speed: hs, moveYaw, grounded: c.grounded, crouch: c.crouch, pitch: c.pitch, firing: c.firing,
        planting: c.planting || c.defusing, alive: c.alive, walking: c.walking || hs < MOVE.walk + 0.3,
      });
    }
  }

  private timers: Array<{ at: number; fn: () => void }> = [];

  addEntity(e: Entity) {
    this.entities.push(e);
  }

  clearEntities() {
    for (const e of this.entities) {
      e.alive = false;
      e.dispose(this);
    }
    this.entities.length = 0;
    for (const b of [...this.world.dynamics]) if (b.owner) this.world.removeDynamic(b);
  }

  private updateEntities(dt: number) {
    for (const e of this.entities) if (e.alive) e.update(dt, this);
    if (this.entities.some((e) => !e.alive)) {
      const keep: Entity[] = [];
      for (const e of this.entities) {
        if (e.alive) keep.push(e);
        else e.dispose(this);
      }
      this.entities = keep;
    }
  }

  /** Run a callback after `delay` seconds of simulation time. */
  schedule(delay: number, fn: () => void) {
    this.timers.push({ at: this.time + delay, fn });
  }

  update(dt: number) {
    this.time += dt;
    if (this.timers.length) {
      const due = this.timers.filter((t) => t.at <= this.time);
      if (due.length) {
        this.timers = this.timers.filter((t) => t.at > this.time);
        for (const t of due) t.fn();
      }
    }
    this.updateEntities(dt);
    this.updateCombatants(dt);
  }

  dispose() {
    this.clearEntities();
    for (const c of [...this.combatants]) this.remove(c);
    this.app.renderer.scene.remove(this.levelRoot);
    this.effects.clear();
  }
}
