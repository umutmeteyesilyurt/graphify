import * as THREE from 'three';
import type { HitZone, Team } from './types';
import { Gun } from '../weapons/Gun';
import { CharacterModel, type AgentLook } from '../agents/CharacterModel';
import { rayCylinderY, raySphere } from './math';
import { weapon } from '../weapons/WeaponDefs';

export type Slot = 'primary' | 'secondary' | 'melee' | 'spike';

export interface CombatStats {
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  headshots: number;
  bodyshots: number;
  legshots: number;
  firstBloods: number;
  plants: number;
  defuses: number;
  score: number; // combat score
  creditsHistory: number[];
  roundKills: number;
}

export interface StatusEffects {
  flash: number; // seconds remaining of blind
  flashMax: number;
  slow: number; // seconds
  slowMul: number;
  concuss: number;
  nearsight: number;
  revealed: number; // seconds visible to enemies (on minimap / through walls)
  stun: number;
  suppress: number; // cannot use abilities
  disarm: number; // cannot fire
  empower: number; // ult buffs
  heal: number; // heal-over-time remaining hp
  healRate: number;
  speedBoost: number;
  speedMul: number;
  damageReduce: number;
  vulnerable: number;
  dash: number; // seconds of forced dash velocity
  slide: number; // sliding (accuracy kept)
  hunt: number; // crimson hunt
  frost: number; // winter guard (shots slow)
}

let nextId = 1;

export const PLAYER_RADIUS = 0.36;
export const STAND_HEIGHT = 1.8;
export const CROUCH_HEIGHT = 1.28;
export const STAND_EYE = 1.62;
export const CROUCH_EYE = 1.14;

/** A player or bot participating in the simulation. */
export class Combatant {
  id = nextId++;
  name: string;
  team: Team;
  isBot: boolean;
  agentId = '';
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  crouch = false;
  crouchT = 0;
  grounded = true;
  walking = false;
  hp = 100;
  maxHp = 100;
  armor = 0;
  armorMax = 0;
  alive = true;
  credits = 800;
  primary: Gun | null = null;
  secondary: Gun | null = null;
  melee: Gun;
  slot: Slot = 'secondary';
  lastSlot: Slot = 'secondary';
  hasSpike = false;
  model: CharacterModel;
  look: AgentLook;
  stats: CombatStats = { kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, bodyshots: 0, legshots: 0, firstBloods: 0, plants: 0, defuses: 0, score: 0, creditsHistory: [], roundKills: 0 };
  status: StatusEffects = {
    flash: 0, flashMax: 1, slow: 0, slowMul: 1, concuss: 0, nearsight: 0, revealed: 0, stun: 0, suppress: 0, disarm: 0, empower: 0,
    heal: 0, healRate: 0, speedBoost: 0, speedMul: 1, damageReduce: 0, vulnerable: 0, dash: 0, slide: 0, hunt: 0, frost: 0,
  };
  dashVel = new THREE.Vector3();
  /** Ability usage cooldown so bots/players can't spam. */
  abilityLock = 0;
  /** damage dealt to this combatant this life, by attacker id (for assists). */
  damageFrom = new Map<number, number>();
  lastDamageTime = -10;
  /** Last known positions (for bots / minimap reveals). */
  spottedUntil = 0;
  firing = false;
  planting = false;
  defusing = false;
  knifeStyle = 0;
  /** Ability & ult state (filled by agent system). */
  ult = 0;
  charges: Record<'C' | 'Q' | 'E' | 'X', number> = { C: 0, Q: 0, E: 0, X: 0 };
  footstepT = 0;
  isDummy = false;
  /** 0 = local player's squad, 1 = enemy squad (stays the same across halves). */
  squad: 0 | 1 = 0;
  /** Purchases made this buy phase (for refunds). */
  purchases: Array<{ kind: 'weapon' | 'armor' | 'ability'; id: string; cost: number; prev?: unknown; forId?: number }> = [];
  /** Bot reference (set by the AI layer). */
  brain: unknown = null;
  invulnerable = false;
  deadTime = 0;
  /** Gun lying on the ground after death etc. handled by sim. */
  killedBy: Combatant | null = null;

  constructor(name: string, team: Team, isBot: boolean, look: AgentLook) {
    this.name = name;
    this.team = team;
    this.isBot = isBot;
    this.look = look;
    this.model = new CharacterModel(look);
    this.melee = new Gun(weapon('knife'));
    this.secondary = new Gun(weapon('spark'));
  }

  get gun(): Gun {
    if (this.slot === 'primary' && this.primary) return this.primary;
    if (this.slot === 'secondary' && this.secondary) return this.secondary;
    return this.melee;
  }

  get height(): number {
    return STAND_HEIGHT + (CROUCH_HEIGHT - STAND_HEIGHT) * this.crouchT;
  }

  get eyeHeight(): number {
    return STAND_EYE + (CROUCH_EYE - STAND_EYE) * this.crouchT;
  }

  eye(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
  }

  forward(out = new THREE.Vector3()): THREE.Vector3 {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }

  /** Head centre in world space (matches the character model proportions). */
  headPos(out = new THREE.Vector3()): THREE.Vector3 {
    const h = this.eyeHeight + 0.05;
    return out.set(this.pos.x, this.pos.y + h, this.pos.z);
  }

  chestPos(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.pos.x, this.pos.y + this.height * 0.68, this.pos.z);
  }

  /** Ray test against head sphere, body and leg cylinders. */
  hitTest(o: THREE.Vector3, d: THREE.Vector3, maxDist: number): { dist: number; zone: HitZone } | null {
    if (!this.alive) return null;
    const h = this.height;
    const scale = h / STAND_HEIGHT;
    const head = this.headPos(_hp);
    let best: { dist: number; zone: HitZone } | null = null;
    const th = raySphere(o, d, head, 0.135);
    if (th >= 0 && th <= maxDist) best = { dist: th, zone: 'head' };
    const bodyTop = this.pos.y + h - 0.32 * scale;
    const bodyBot = this.pos.y + 0.95 * scale;
    const tb = rayCylinderY(o, d, this.pos.x, this.pos.z, 0.26, bodyBot, bodyTop);
    if (tb >= 0 && tb <= maxDist && (!best || tb < best.dist - 0.02)) best = { dist: tb, zone: 'body' };
    const tl = rayCylinderY(o, d, this.pos.x, this.pos.z, 0.22, this.pos.y, bodyBot);
    if (tl >= 0 && tl <= maxDist && (!best || tl < best.dist - 0.02)) best = { dist: tl, zone: 'legs' };
    return best;
  }

  resetForRound() {
    this.hp = this.maxHp = 100;
    this.alive = true;
    this.vel.set(0, 0, 0);
    this.crouch = false;
    this.crouchT = 0;
    this.damageFrom.clear();
    this.planting = this.defusing = false;
    this.killedBy = null;
    for (const k of Object.keys(this.status) as Array<keyof StatusEffects>) {
      (this.status as any)[k] = k === 'slowMul' || k === 'speedMul' || k === 'flashMax' ? 1 : 0;
    }
    this.stats.roundKills = 0;
    this.model.revive();
    for (const g of [this.primary, this.secondary]) if (g) g.refill();
  }

  speedMultiplier(): number {
    let m = this.gun.def.moveMul;
    if (this.status.slow > 0) m *= this.status.slowMul;
    if (this.status.speedBoost > 0) m *= this.status.speedMul;
    if (this.status.stun > 0) m *= 0.45;
    if (this.planting || this.defusing) m = 0;
    return m;
  }
}

const _hp = new THREE.Vector3();
