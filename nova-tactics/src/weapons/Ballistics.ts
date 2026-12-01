import * as THREE from 'three';
import type { World, WallSegment } from '../maps/World';
import type { Combatant } from '../core/Combatant';
import type { HitZone, SurfaceType } from '../core/types';
import { SURFACE_PEN } from '../core/types';
import type { SmokeHandle } from '../render/Effects';
import type { Entity } from '../agents/Entities';
import { raySphere } from '../core/math';

export interface Impact {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  surface: SurfaceType;
  exit: boolean;
}

export interface BulletResult {
  end: THREE.Vector3;
  impacts: Impact[];
  hit: { target: Combatant; zone: HitZone; dist: number; damageMul: number; point: THREE.Vector3; penetrated: boolean } | null;
  wallsPassed: number;
  entityHit?: Entity | null;
}

/**
 * Hitscan bullet trace with wall penetration. Walls consume the weapon's
 * penetration budget (thickness × surface resistance) and reduce damage.
 */
export function traceBullet(
  world: World,
  combatants: Combatant[],
  shooter: Combatant | null,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  penetration: number,
  maxDist = 220,
  entities: Entity[] = [],
  wallDamage = 30,
): BulletResult {
  const segs: WallSegment[] = world.wallSegments(origin, dir, maxDist);
  // combatant hits
  let bestHit: { target: Combatant; zone: HitZone; dist: number } | null = null;
  for (const c of combatants) {
    if (c === shooter || !c.alive) continue;
    const r = c.hitTest(origin, dir, maxDist);
    if (r && (!bestHit || r.dist < bestHit.dist)) bestHit = { target: c, zone: r.zone, dist: r.dist };
  }
  // ability devices block the bullet if closer than any combatant
  let entityHit: Entity | null = null;
  let entityDist = Infinity;
  for (const e of entities) {
    if (!e.alive || !e.hitbox || (shooter && e.team === shooter.team)) continue;
    const t = raySphere(origin, dir, e.hitbox.pos, e.hitbox.radius);
    if (t >= 0 && t < entityDist && t < maxDist) {
      entityDist = t;
      entityHit = e;
    }
  }
  if (entityHit && (!bestHit || entityDist < bestHit.dist)) {
    bestHit = null;
    maxDist = entityDist;
  } else entityHit = null;
  const impacts: Impact[] = [];
  let budget = penetration;
  let damageMul = 1;
  let walls = 0;
  let endDist = maxDist;
  for (const s of segs) {
    if (bestHit && s.enter > bestHit.dist) break;
    // entry impact
    impacts.push({ point: origin.clone().addScaledVector(dir, s.enter), normal: s.normal.clone(), surface: s.surface, exit: false });
    const thickness = Math.max(0.01, s.exit - s.enter);
    const cost = thickness * (SURFACE_PEN[s.surface] ?? 1);
    if ((s as any).dynamic?.onHit) (s as any).dynamic.onHit(wallDamage * damageMul);
    if (cost > budget || s.exit >= maxDist - 0.01 || (entityHit && s.enter < entityDist)) {
      if (entityHit && s.enter < entityDist) entityHit = null;
      endDist = s.enter;
      bestHit = bestHit && bestHit.dist < s.enter ? bestHit : null;
      return finish();
    }
    budget -= cost;
    walls++;
    damageMul *= Math.max(0.25, 1 - 0.3 - (cost / Math.max(penetration, 0.01)) * 0.35);
    impacts.push({ point: origin.clone().addScaledVector(dir, s.exit), normal: s.exitNormal.clone(), surface: s.surface, exit: true });
  }
  if (bestHit) endDist = bestHit.dist;
  return finish();

  function finish(): BulletResult {
    const end = origin.clone().addScaledVector(dir, endDist);
    return {
      end,
      impacts,
      hit: bestHit ? { ...bestHit, damageMul, point: origin.clone().addScaledVector(dir, bestHit.dist), penetrated: walls > 0 } : null,
      wallsPassed: walls,
      entityHit,
    };
  }
}

/** Does a smoke volume block the segment a→b? */
export function smokeBlocks(smokes: SmokeHandle[], a: THREE.Vector3, b: THREE.Vector3): boolean {
  for (const s of smokes) {
    if (!s.alive || s.remaining < 0.5) continue;
    const r = s.radius * 0.95;
    // segment-sphere distance
    const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    const apx = s.pos.x - a.x, apy = s.pos.y - a.y, apz = s.pos.z - a.z;
    const len2 = abx * abx + aby * aby + abz * abz;
    const t = len2 > 0 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / len2)) : 0;
    const dx = a.x + abx * t - s.pos.x, dy = a.y + aby * t - s.pos.y, dz = a.z + abz * t - s.pos.z;
    if (dx * dx + dy * dy + dz * dz < r * r) return true;
  }
  return false;
}
