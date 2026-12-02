import * as THREE from 'three';
import type { Sim } from '../../core/Sim';
import type { Combatant } from '../../core/Combatant';
import type { AbilityDef } from '../AgentDefs';
import { smokeBlocks } from '../../weapons/Ballistics';

export interface AbilityAim {
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  points?: THREE.Vector3[];
  target?: Combatant | null;
}

export interface PlacePreview {
  ok: boolean;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  yaw: number;
  /** For line placements (walls/wires): end point. */
  end?: THREE.Vector3;
  reason?: string;
}

export interface AbilityImpl {
  cast(sim: Sim, c: Combatant, def: AbilityDef, aim: AbilityAim): boolean;
  preview?(sim: Sim, c: Combatant, def: AbilityDef, aim: AbilityAim): PlacePreview | null;
  /** For 'map' abilities: max points and min spacing. */
  mapPoints?: number;
  mapRange?: number;
  /** Re-press behaviour (e.g. view camera). Returns true if handled. */
  reactivate?(sim: Sim, c: Combatant): boolean;
}

export const _v = new THREE.Vector3();

export function abilitySound(sim: Sim, def: AbilityDef, pos: THREE.Vector3, caster: Combatant | null, volume = 1, suffix = '', pitchMul = 1) {
  const name = 'ab_' + def.id + suffix;
  sim.audio.registerAbility(name, { kind: def.sound.kind, pitch: def.sound.pitch * pitchMul, dur: def.sound.dur, seed: name.length * 97 + def.id.charCodeAt(0) });
  sim.playAt(name, pos, caster, volume, { ref: 4, max: 70 });
  sim.emitSound(pos, 30, 'ability', caster);
}

export function abilitySoundSpec(sim: Sim, name: string, kind: AbilityDef['sound']['kind'], pitch: number, dur: number, pos: THREE.Vector3, caster: Combatant | null, volume = 1) {
  sim.audio.registerAbility(name, { kind, pitch, dur, seed: name.length * 131 + name.charCodeAt(3) });
  sim.playAt(name, pos, caster, volume, { ref: 4, max: 70 });
}

/** Glowing orb mesh (additive halo + bright core). */
export function orbMesh(color: THREE.ColorRepresentation, r = 0.12, halo = 2.2): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3) }));
  const h = new THREE.Mesh(new THREE.SphereGeometry(r * halo, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.5), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  g.add(core, h);
  return g;
}

export function throwVelocity(c: Combatant, dir: THREE.Vector3, speed: number, upBias = 0.15): THREE.Vector3 {
  return dir.clone().normalize().add(new THREE.Vector3(0, upBias, 0)).normalize().multiplyScalar(speed).add(new THREE.Vector3(c.vel.x * 0.4, 0, c.vel.z * 0.4));
}

export function throwOrigin(c: Combatant, dir: THREE.Vector3): THREE.Vector3 {
  return c.eye(new THREE.Vector3()).addScaledVector(dir, 0.6).add(new THREE.Vector3(0, -0.15, 0));
}

/** Raycast from eye along aim, returns hit point (or point at max range). */
export function aimPoint(sim: Sim, aim: AbilityAim, maxDist: number) {
  const h = sim.world.raycast(aim.origin, aim.dir, maxDist);
  if (h) return { point: h.point.clone(), normal: h.normal.clone(), hit: true, dist: h.distance };
  return { point: aim.origin.clone().addScaledVector(aim.dir, maxDist), normal: new THREE.Vector3(0, 1, 0), hit: false, dist: maxDist };
}

/** Ground point beneath a position. */
export function groundBelow(sim: Sim, p: THREE.Vector3, up = 1.5): THREE.Vector3 | null {
  const h = sim.world.raycast(new THREE.Vector3(p.x, p.y + up, p.z), new THREE.Vector3(0, -1, 0), 30);
  return h ? h.point.clone() : null;
}

/** Blind everyone who can see the flash point; facing away reduces the effect. */
export function flashAt(sim: Sim, pos: THREE.Vector3, maxBlind: number, owner: Combatant, color: THREE.ColorRepresentation = 0xffffff) {
  sim.effects.flashLight(pos, color, 60, 30, 0.4);
  sim.effects.sphereFlash(pos, 1.6, color, 0.35);
  sim.effects.burst(pos, color, 40, 7, 0.6, 0.1);
  for (const t of sim.combatants) {
    if (!t.alive) continue;
    const eye = t.eye(new THREE.Vector3());
    const d = eye.distanceTo(pos);
    if (d > 45) continue;
    if (!sim.world.visible(eye, pos)) continue;
    if (smokeBlocks(sim.effects.smokes, eye, pos)) continue;
    const to = pos.clone().sub(eye).normalize();
    const f = t.forward(new THREE.Vector3()).dot(to);
    let k = f > 0.7 ? 1 : f > 0.2 ? 0.65 : f > -0.2 ? 0.3 : 0.1;
    if (d > 25) k *= 0.6;
    if (t === owner) k *= 0.6;
    const dur = maxBlind * k;
    if (dur > 0.15 && dur > t.status.flash) {
      t.status.flash = dur;
      t.status.flashMax = dur;
    }
  }
}

/** Reveal enemies of `byTeam` in radius (optionally requires line of sight from pos). */
export function revealAround(sim: Sim, pos: THREE.Vector3, radius: number, byTeam: string, seconds: number, needLos: boolean): Combatant[] {
  const found: Combatant[] = [];
  for (const t of sim.combatants) {
    if (!t.alive || t.team === byTeam) continue;
    const cp = t.chestPos(new THREE.Vector3());
    if (cp.distanceTo(pos) > radius) continue;
    if (needLos && !sim.canSee(pos, cp)) continue;
    t.status.revealed = Math.max(t.status.revealed, seconds);
    found.push(t);
  }
  if (found.length) sim.events.emit('reveal', { by: byTeam, targets: found, pos: pos.clone() } as any);
  return found;
}

export function enemiesInRadius(sim: Sim, c: Combatant, pos: THREE.Vector3, r: number): Combatant[] {
  return sim.combatants.filter((t) => t.alive && t.team !== c.team && t.pos.distanceTo(pos) <= r + 0.3);
}

export function alliesInRadius(sim: Sim, c: Combatant, pos: THREE.Vector3, r: number): Combatant[] {
  return sim.combatants.filter((t) => t.alive && t.team === c.team && t.pos.distanceTo(pos) <= r);
}

/** A flat glowing disc decal-like mesh on the ground. */
export function groundDisc(radius: number, color: THREE.ColorRepresentation, opacity = 0.5, additive = true): THREE.Mesh {
  const tex = discTexture();
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color), map: tex, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, polygonOffset: true, polygonOffsetFactor: -6 }),
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 6;
  return m;
}

let _disc: THREE.Texture | null = null;
function discTexture(): THREE.Texture {
  if (_disc) return _disc;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,0.35)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.93, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  for (let r = 30; r < 120; r += 22) {
    ctx.beginPath();
    ctx.arc(128, 128, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  _disc = new THREE.CanvasTexture(c);
  return _disc;
}

/** Find a free spot on the ground at the aim point for placing devices. */
export function placeOnGround(sim: Sim, aim: AbilityAim, maxDist: number): PlacePreview {
  const ap = aimPoint(sim, aim, maxDist);
  let p = ap.point;
  let ok = ap.hit;
  if (ap.normal.y < 0.6) {
    // hit a wall: step back and drop to ground
    p = p.clone().addScaledVector(ap.normal, 0.4);
    const g = groundBelow(sim, p, 0.5);
    if (g) p = g;
    else ok = false;
  }
  return { ok, point: p, normal: new THREE.Vector3(0, 1, 0), yaw: Math.atan2(-aim.dir.x, -aim.dir.z) };
}

export function placeOnWall(sim: Sim, aim: AbilityAim, maxDist: number): PlacePreview {
  const ap = aimPoint(sim, aim, maxDist);
  return { ok: ap.hit, point: ap.point, normal: ap.normal, yaw: Math.atan2(ap.normal.x, ap.normal.z) };
}
