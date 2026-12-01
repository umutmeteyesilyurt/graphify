import type { WeaponDef } from './types';
import { clamp, rand } from '../core/math';

export interface SpreadContext {
  speed01: number; // horizontal speed / run speed
  walking: boolean;
  crouched: boolean;
  airborne: boolean;
  zoomed: boolean;
}

/** Runtime state of one carried weapon. Shared by the player and bots. */
export class Gun {
  def: WeaponDef;
  ammo: number;
  reserve: number;
  skin: number;
  nextFire = 0;
  burstLeft = 0;
  burstNext = 0;
  sprayIndex = 0;
  lastShot = -10;
  /** Accumulated pattern recoil (degrees): x = yaw (+right), y = pitch (+up). */
  recoilX = 0;
  recoilY = 0;
  reloading = false;
  reloadEnd = 0;
  reloadStart = 0;
  spin = 0; // 0..1 spin-up (heavy MG)
  zoom = 0; // 0 none, 1, 2
  /** Who bought this gun (for "ısmarlama" bookkeeping). */
  boughtBy: number | null = null;
  shotsThisSpray = 0;

  constructor(def: WeaponDef, skin = 0) {
    this.def = def;
    this.ammo = def.magSize;
    this.reserve = def.reserve;
    this.skin = skin;
  }

  get isMelee() {
    return this.def.category === 'melee';
  }

  /** Effective fire interval taking spin-up into account. */
  interval(): number {
    const d = this.def;
    if (d.spinUp) return 1 / (d.fireRate + (d.spinUp.maxFireRate - d.fireRate) * this.spin);
    return 1 / d.fireRate;
  }

  /** Spread cone half-angle in degrees for the next shot. */
  spread(ctx: SpreadContext): number {
    const s = this.def.spread;
    // accuracy part (scaled by ADS/scope)
    let v = s.base + Math.min(s.max, s.perShot * Math.max(0, this.shotsThisSpray - 1));
    if (ctx.zoomed) v *= s.adsMul;
    if (ctx.crouched && !ctx.airborne) v *= s.crouchMul;
    // movement penalties are NOT removed by aiming
    let m = 0;
    const sp = clamp(ctx.speed01, 0, 1);
    if (ctx.airborne) m += s.air;
    else if (sp > 0.05) {
      const k = clamp((sp - 0.05) / 0.95, 0, 1);
      m += (ctx.walking ? s.walk : s.move) * (ctx.walking ? Math.min(1, k * 1.8) : k * k * 0.6 + k * 0.4);
    }
    if (ctx.zoomed) m *= 0.85;
    return v + m;
  }

  /** Called when a shot is fired: advances the spray pattern. Returns the pattern delta applied. */
  advancePattern(now: number): [number, number] {
    const r = this.def.recoil;
    if (now - this.lastShot > r.resetTime) {
      this.sprayIndex = 0;
      this.shotsThisSpray = 0;
    }
    this.lastShot = now;
    this.shotsThisSpray++;
    const pat = r.pattern;
    let dx = 0, dy = 0;
    if (pat.length) {
      const idx = this.sprayIndex < pat.length ? this.sprayIndex : pat.length - 4 + ((this.sprayIndex - pat.length) % 4);
      const p = pat[Math.max(0, Math.min(pat.length - 1, idx))];
      dx = p[0] + rand(-r.randomness, r.randomness);
      dy = p[1] + rand(-r.randomness, r.randomness) * 0.3;
      // first shot never kicks before it leaves
      if (this.sprayIndex === 0) {
        dx *= 0.4;
        dy *= 0.6;
      }
    }
    this.sprayIndex++;
    this.recoilX += dx;
    this.recoilY += dy;
    return [dx, dy];
  }

  /** Recover recoil while not firing. Returns the amount recovered (deg) for camera follow. */
  recover(dt: number, now: number): [number, number] {
    const r = this.def.recoil;
    const since = now - this.lastShot;
    if (since < Math.min(0.12, this.interval() * 1.2)) return [0, 0];
    const mag = Math.hypot(this.recoilX, this.recoilY);
    if (mag < 1e-4) {
      this.recoilX = this.recoilY = 0;
      if (since > r.resetTime) this.shotsThisSpray = 0;
      return [0, 0];
    }
    const step = Math.min(mag, r.recovery * dt * (1 + mag * 0.15));
    const k = step / mag;
    const rx = this.recoilX * k, ry = this.recoilY * k;
    this.recoilX -= rx;
    this.recoilY -= ry;
    if (since > r.resetTime && mag < 0.2) this.shotsThisSpray = 0;
    return [rx, ry];
  }

  startReload(now: number) {
    if (this.reloading || this.isMelee || this.ammo >= this.def.magSize || this.reserve <= 0) return false;
    this.reloading = true;
    this.reloadStart = now;
    this.reloadEnd = now + this.def.reloadTime;
    this.burstLeft = 0;
    return true;
  }

  cancelReload() {
    this.reloading = false;
  }

  updateReload(now: number): boolean {
    if (this.reloading && now >= this.reloadEnd) {
      const need = this.def.magSize - this.ammo;
      const take = Math.min(need, this.reserve);
      this.ammo += take;
      this.reserve -= take;
      this.reloading = false;
      return true;
    }
    return false;
  }

  refill() {
    this.ammo = this.def.magSize;
    this.reserve = this.def.reserve;
    this.reloading = false;
  }

  /** Damage for a zone at distance using range bands. */
  damageAt(dist: number, zone: 'head' | 'body' | 'legs'): number {
    const bands = this.def.damage;
    let b = bands[bands.length - 1];
    for (const band of bands) if (dist <= band.range) {
      b = band;
      break;
    }
    return b[zone];
  }
}
