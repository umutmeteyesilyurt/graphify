import * as THREE from 'three';
import type { Combatant } from '../core/Combatant';
import { CROUCH_HEIGHT, PLAYER_RADIUS, STAND_HEIGHT } from '../core/Combatant';
import type { World } from '../maps/World';
import type { SurfaceType } from '../core/types';

/** Tunables chosen to feel close to a modern tactical shooter. */
export const MOVE = {
  run: 6.75,
  walk: 3.3,
  crouch: 2.55,
  accel: 62, // ground acceleration (m/s²)
  decel: 52, // ground friction deceleration (m/s²)
  airAccel: 9,
  airMax: 6.9,
  gravity: 19.5,
  jump: 6.15,
  stepInterval: 0.36,
};

export interface MoveInput {
  wish: THREE.Vector3; // desired horizontal direction (normalised or zero), world space
  jump: boolean;
  crouch: boolean;
  walk: boolean;
}

export interface MoveEvents {
  jumped: boolean;
  landed: number; // landing impact speed (0 if none)
  footstep: SurfaceType | null;
}

const _v = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

/** Integrate one movement step for a combatant (player and bots share this). */
export function stepMovement(c: Combatant, inp: MoveInput, world: World, dt: number): MoveEvents {
  const ev: MoveEvents = { jumped: false, landed: 0, footstep: null };
  const wasGrounded = c.grounded;
  // crouch handling with ceiling check on uncrouch
  if (inp.crouch && !c.crouch) {
    c.crouch = true;
    if (!c.grounded) {
      // crouch-jump: tuck legs (feet go up, head stays)
      c.pos.y += (STAND_HEIGHT - CROUCH_HEIGHT) * 0.85;
      c.crouchT = 1;
    }
  } else if (!inp.crouch && c.crouch) {
    // can we stand?
    _v.set(c.pos.x, c.pos.y + CROUCH_HEIGHT - 0.1, c.pos.z);
    const hit = world.raycast(_v, new THREE.Vector3(0, 1, 0), STAND_HEIGHT - CROUCH_HEIGHT + 0.12);
    if (!hit) c.crouch = false;
  }
  const crouchTarget = c.crouch ? 1 : 0;
  c.crouchT += (crouchTarget - c.crouchT) * Math.min(1, dt * 14);
  c.walking = inp.walk && !c.crouch;

  const mul = c.speedMultiplier();
  const maxSpeed = (c.crouch ? MOVE.crouch : inp.walk ? MOVE.walk : MOVE.run) * mul;
  const hv = _v.set(c.vel.x, 0, c.vel.z);
  if (c.status.dash > 0) {
    c.vel.x = c.dashVel.x;
    c.vel.z = c.dashVel.z;
    if (c.vel.y > 0) c.vel.y *= 0.5;
  } else if (c.grounded) {
    const target = inp.wish.clone().multiplyScalar(maxSpeed);
    // friction / acceleration towards target velocity (separately so counter-strafing stops fast)
    const diff = target.sub(hv);
    const dl = diff.length();
    if (dl > 1e-5) {
      const accelerating = inp.wish.lengthSq() > 0 && hv.dot(inp.wish) >= -0.1;
      const rate = (accelerating ? MOVE.accel : MOVE.decel) * dt;
      const k = Math.min(1, rate / dl);
      c.vel.x += diff.x * k;
      c.vel.z += diff.z * k;
    }
    if (inp.jump && c.status.stun <= 0) {
      c.vel.y = MOVE.jump;
      c.grounded = false;
      ev.jumped = true;
    }
  } else {
    if (inp.wish.lengthSq() > 0) {
      c.vel.x += inp.wish.x * MOVE.airAccel * dt;
      c.vel.z += inp.wish.z * MOVE.airAccel * dt;
      const sp = Math.hypot(c.vel.x, c.vel.z);
      const cap = Math.max(MOVE.airMax * mul, Math.hypot(hv.x, hv.z));
      if (sp > cap) {
        c.vel.x *= cap / sp;
        c.vel.z *= cap / sp;
      }
    }
  }
  c.vel.y -= MOVE.gravity * dt;
  c.vel.y = Math.max(c.vel.y, -40);
  // integrate with sub-steps to avoid tunnelling
  const steps = Math.max(1, Math.ceil((Math.hypot(c.vel.x, c.vel.y, c.vel.z) * dt) / 0.18));
  const h = dt / steps;
  let grounded = false;
  let landingSpeed = 0;
  for (let i = 0; i < steps; i++) {
    const vyBefore = c.vel.y;
    c.pos.addScaledVector(c.vel, h);
    const res = world.resolveCapsule(c.pos, PLAYER_RADIUS, c.height, c.team);
    if (res.grounded) {
      grounded = true;
      if (c.vel.y < 0) {
        landingSpeed = Math.max(landingSpeed, -vyBefore);
        c.vel.y = 0;
      }
    }
    if (res.hitCeiling && c.vel.y > 0) c.vel.y = 0;
    // remove velocity into walls
    if (res.pushed.lengthSq() > 1e-8) {
      const n = res.pushed.clone().setY(0);
      if (n.lengthSq() > 1e-8) {
        n.normalize();
        const into = c.vel.x * n.x + c.vel.z * n.z;
        if (into < 0) {
          c.vel.x -= n.x * into;
          c.vel.z -= n.z * into;
        }
      }
    }
  }
  // ground snap when walking down slopes/steps
  if (!grounded && wasGrounded && c.vel.y <= 0 && !ev.jumped) {
    _v.set(c.pos.x, c.pos.y + 0.3, c.pos.z);
    const hit = world.raycast(_v, _down, 0.75);
    if (hit && hit.normal.y > 0.6) {
      c.pos.y = hit.point.y;
      grounded = true;
      c.vel.y = 0;
    }
  }
  c.grounded = grounded;
  if (grounded && !wasGrounded && landingSpeed > 3) ev.landed = landingSpeed;

  // footsteps only when running (walking/crouching is silent)
  const speed = Math.hypot(c.vel.x, c.vel.z);
  if (grounded && speed > MOVE.walk + 0.4 && !c.crouch && !inp.walk) {
    c.footstepT -= dt * (speed / MOVE.run);
    if (c.footstepT <= 0) {
      c.footstepT = MOVE.stepInterval;
      _v.set(c.pos.x, c.pos.y + 0.3, c.pos.z);
      const hit = world.raycast(_v, _down, 1);
      ev.footstep = hit ? hit.surface : 'concrete';
    }
  } else c.footstepT = Math.min(c.footstepT, 0.12);
  // fall out of world
  if (c.pos.y < world.bounds.min.y - 30) {
    c.pos.y = world.bounds.max.y + 2;
    c.vel.set(0, 0, 0);
  }
  return ev;
}
