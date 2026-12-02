import * as THREE from 'three';
import type { App } from '../core/App';
import type { Sim } from '../core/Sim';
import type { Combatant, Slot } from '../core/Combatant';
import { Viewmodel } from './Viewmodel';
import { stepMovement, MOVE } from './Movement';
import { Settings } from '../core/Settings';
import { DEG, clamp, damp, rand } from '../core/math';
import type { Gun } from '../weapons/Gun';

const _v = new THREE.Vector3();

/** Local player: input → movement, look, weapons, camera and screen effects. */
export class PlayerController {
  app: App;
  sim: Sim;
  c: Combatant;
  vm: Viewmodel;
  aimYaw = 0;
  aimPitch = 0;
  enabled = true;
  /** Blocks only weapon actions (e.g. while placing an ability). */
  weaponsLocked = false;
  spreadNow = 0;
  private trauma = 0;
  private shake = new THREE.Vector2();
  private semiQueued = 0;
  altHeld = false;
  zoomLevel = 0;
  private fovCur = 103;
  private damagePulse = 0;
  private landDip = 0;
  private equipEnd = 0;
  private lastSlotGun: Gun | null = null;
  onSlotChange: ((slot: Slot) => void) | null = null;
  /** Externally driven: spike/plant handling may request locking movement. */
  moveLocked = false;
  scoped = false;
  private smokeT = 0;

  constructor(app: App, sim: Sim, c: Combatant) {
    this.app = app;
    this.sim = sim;
    this.c = c;
    this.vm = new Viewmodel(app.renderer.vmCamera);
    this.vm.setHandColors({ glove: '#1b1d22', sleeve: c.look.primary, accent: c.look.accent });
    sim.player = c;
    sim.playerMuzzle = (out) => this.vm.muzzleWorld(app.renderer.camera, app.renderer.vmCamera, out);
    this.aimYaw = c.yaw;
    this.aimPitch = c.pitch;
    sim.events.on('damage', (e) => {
      if (e.target === this.c) {
        this.damagePulse = Math.min(1, this.damagePulse + e.amount / 60);
        this.trauma = Math.min(1, this.trauma + e.amount / 150);
      }
    });
    this.equip(c.slot, true);
  }

  setAim(yaw: number, pitch: number) {
    this.aimYaw = yaw;
    this.aimPitch = pitch;
  }

  addTrauma(t: number) {
    this.trauma = Math.min(1, this.trauma + t);
  }

  /** Equip a slot (with equip animation). */
  equip(slot: Slot, force = false) {
    const c = this.c;
    if (slot === 'primary' && !c.primary) return;
    if (slot === 'secondary' && !c.secondary) return;
    if (slot === 'spike' && !c.hasSpike) return;
    if (!force && slot === c.slot) return;
    // transfer outstanding recoil into the aim so the camera doesn't snap
    const old = c.gun;
    this.aimYaw -= old.recoilX * old.def.recoil.viewFollow * DEG;
    this.aimPitch += old.recoilY * old.def.recoil.viewFollow * DEG;
    old.recoilX = old.recoilY = 0;
    old.cancelReload();
    old.burstLeft = 0;
    if (c.slot !== slot) c.lastSlot = c.slot;
    c.slot = slot;
    this.zoomLevel = 0;
    const g = c.gun;
    if (slot === 'spike') {
      this.vm.visible = false;
    } else {
      this.vm.visible = true;
      this.vm.setWeapon(g.def, g.skin, c.knifeStyle, c.look.accent);
    }
    this.equipEnd = this.sim.time + (slot === 'spike' ? 0.4 : g.def.equipTime);
    c.model.setWeapon(slot === 'spike' ? null : g.def, g.skin, c.knifeStyle);
    this.app.audio.play('equip', 0.5, 1, 'sfx');
    this.lastSlotGun = g;
    this.onSlotChange?.(slot);
  }

  /** Refresh viewmodel when the gun in the current slot changed (bought/picked up). */
  refreshWeapon() {
    if (this.lastSlotGun !== this.c.gun) this.equip(this.c.slot, true);
  }

  get canAct(): boolean {
    return this.enabled && this.c.alive;
  }

  private spreadCtx() {
    const c = this.c;
    return {
      speed01: c.status.slide > 0 ? 0 : Math.hypot(c.vel.x, c.vel.z) / MOVE.run,
      walking: c.walking,
      crouched: c.crouchT > 0.5,
      airborne: !c.grounded,
      zoomed: this.zoomLevel > 0,
    };
  }

  update(dt: number) {
    const c = this.c;
    const inp = this.app.input;
    const r = this.app.renderer;
    const now = this.sim.time;
    const active = this.canAct;

    // ----- look
    if (active) {
      const zoomMul = this.zoomLevel > 0 ? Settings.p.scopedSensitivity / (c.gun.def.zoom[this.zoomLevel - 1] ?? 1) : 1;
      const sens = 0.0022 * Settings.p.sensitivity * zoomMul;
      const conc = c.status.concuss > 0 ? 0.6 : 1;
      this.aimYaw -= inp.mouseDX * sens * conc;
      this.aimPitch -= inp.mouseDY * sens * conc * (Settings.p.invertY ? -1 : 1);
      this.aimPitch = clamp(this.aimPitch, -1.5, 1.5);
    }

    // ----- movement
    const wish = new THREE.Vector3();
    let jump = false, crouch = false, walk = false;
    if (active && !this.moveLocked) {
      const f = _v.set(-Math.sin(this.aimYaw), 0, -Math.cos(this.aimYaw));
      const rgt = new THREE.Vector3(-f.z, 0, f.x);
      if (inp.held('forward')) wish.add(f);
      if (inp.held('back')) wish.sub(f);
      if (inp.held('right')) wish.add(rgt);
      if (inp.held('left')) wish.sub(rgt);
      if (wish.lengthSq() > 0) wish.normalize();
      jump = inp.pressed('jump');
      crouch = inp.held('crouch');
      walk = inp.held('walk');
    }
    if (c.alive) {
      const ev = stepMovement(c, { wish, jump, crouch, walk }, this.sim.world, dt);
      if (ev.jumped) {
        this.app.audio.play('jump', 0.35, rand(0.9, 1.1), 'sfx');
        this.sim.emitSound(c.pos, 10, 'land', c);
      }
      if (ev.landed > 0) {
        const k = clamp((ev.landed - 3) / 8, 0, 1);
        this.vm.landImpact(0.3 + k);
        this.landDip = 0.05 + k * 0.1;
        this.app.audio.play('land', 0.3 + k * 0.4, 1, 'sfx');
        this.sim.emitSound(c.pos, 14 + k * 10, 'land', c);
        if (ev.landed > 14) this.sim.applyDamage(c, (ev.landed - 14) * 6, null, 'fall', 'fall', c.pos.clone());
      }
      if (ev.footstep) {
        const v = Math.floor(Math.random() * 4);
        this.app.audio.play(`step_${ev.footstep}_${v}`, 0.32, rand(0.92, 1.08), 'sfx');
        this.sim.emitSound(c.pos, 24, 'step', c);
        if (ev.footstep === 'snow' || ev.footstep === 'sand') this.app.effects.dust(c.pos, ev.footstep === 'snow' ? [0.95, 0.97, 1] : [0.8, 0.7, 0.5], 0.4);
      }
    }

    // ----- weapons
    const g = c.gun;
    if (g.updateReload(now)) this.app.audio.play('mag_in', 0.4, 1.1, 'sfx');
    const weaponsActive = active && !this.weaponsLocked;
    if (weaponsActive) this.handleWeapons(dt, now);
    else {
      c.firing = false;
      if (g.def.spinUp) g.spin = Math.max(0, g.spin - dt / 1.5);
    }
    const [rx, ry] = g.recover(dt, now);
    void rx;
    void ry;

    // ----- camera
    const vf = g.def.recoil.viewFollow;
    const camYaw = this.aimYaw - g.recoilX * vf * DEG;
    const camPitch = clamp(this.aimPitch + g.recoilY * vf * DEG, -1.55, 1.55);
    c.yaw = camYaw;
    c.pitch = camPitch;
    this.trauma = Math.max(0, this.trauma - dt * 1.2);
    const tr = this.trauma * this.trauma + (c.status.concuss > 0 ? 0.08 : 0);
    this.shake.set((Math.random() - 0.5) * tr * 0.06, (Math.random() - 0.5) * tr * 0.06);
    this.landDip = damp(this.landDip, 0, 10, dt);
    const eye = c.eye(_v);
    r.camera.position.set(eye.x, eye.y - this.landDip, eye.z);
    if (!c.alive) r.camera.position.y = c.pos.y + 0.4;
    r.camera.rotation.set(camPitch + this.shake.y, camYaw + this.shake.x, this.shake.x * 0.5, 'YXZ');
    r.camera.updateMatrixWorld();
    // FOV & zoom
    const zoom = this.zoomLevel > 0 ? g.def.zoom[this.zoomLevel - 1] ?? 1 : 1;
    this.fovCur = damp(this.fovCur, Settings.p.fov / zoom, 22, dt);
    r.setFov(this.fovCur);
    this.scoped = this.zoomLevel > 0 && (g.def.alt === 'zoom' || g.def.alt === 'zoom2') && zoom >= 2.4;
    this.vm.root.visible = this.vm.visible && !this.scoped && c.alive && c.slot !== 'spike';

    // viewmodel
    const hs = Math.hypot(c.vel.x, c.vel.z);
    this.vm.update(dt, {
      speed01: hs / MOVE.run, grounded: c.grounded, crouch: c.crouch, aiming: this.zoomLevel > 0, lookDX: active ? inp.mouseDX : 0, lookDY: active ? inp.mouseDY : 0,
      walking: c.walking, spin: g.spin,
    });
    this.spreadNow = c.gun.isMelee ? 0 : c.gun.spread(this.spreadCtx()) + this.statusSpread();

    // screen effects
    const u = r.post.u;
    const s = c.status;
    const flash = s.flash > 0 ? Math.min(1, (s.flash / Math.max(0.3, s.flashMax)) * 1.6) : 0;
    u.uFlash.value = flash;
    u.uConcuss.value = damp(u.uConcuss.value, s.concuss > 0 ? 1 : 0, 6, dt);
    u.uNearsight.value = damp(u.uNearsight.value, s.nearsight > 0 ? 1 : 0, 5, dt);
    this.damagePulse = Math.max(0, this.damagePulse - dt * 1.4);
    const lowHp = c.alive && c.hp < 30 ? 0.25 + Math.sin(now * 6) * 0.1 : 0;
    u.uDamage.value = Math.max(this.damagePulse, lowHp);
    u.uDesat.value = damp(u.uDesat.value, c.alive || this.sim.time - c.deadTime > 1.8 ? 0 : 0.85, 3, dt);
    u.uChroma.value = damp(u.uChroma.value, s.stun > 0 ? 1 : 0, 6, dt);
    // inside a smoke volume: heavy uniform fog overlay
    let inSmoke = 0;
    const camPos = r.camera.position;
    for (const sm of this.app.effects.smokes) {
      if (!sm.alive) continue;
      const d = camPos.distanceTo(sm.pos) / sm.radius;
      if (d < 1) inSmoke = Math.max(inSmoke, Math.min(1, (1 - d) * 4) * Math.min(1, sm.remaining / 0.8));
    }
    this.smokeT = damp(this.smokeT, inSmoke, 10, dt);
    const ov = u.uOverlay.value as THREE.Vector4;
    ov.set(0.62, 0.64, 0.68, this.smokeT * 0.97);
    // listener
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(r.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(r.camera.quaternion);
    this.app.audio.updateListener(r.camera.position, fwd, up);
  }

  private handleWeapons(dt: number, now: number) {
    const c = this.c;
    const inp = this.app.input;
    // slot switching
    if (inp.pressed('primary')) this.equip('primary');
    if (inp.pressed('secondary')) this.equip('secondary');
    if (inp.pressed('melee')) this.equip('melee');
    if (inp.pressed('spike')) this.equip('spike');
    if (inp.wheel !== 0) {
      const order: Slot[] = ['primary', 'secondary', 'melee'];
      const avail = order.filter((s) => (s === 'primary' ? !!c.primary : s === 'secondary' ? !!c.secondary : true));
      const i = avail.indexOf(c.slot as Slot);
      const n = avail[(i + (inp.wheel > 0 ? 1 : -1) + avail.length) % avail.length];
      if (n) this.equip(n);
    }
    if (c.slot === 'spike') {
      c.firing = false;
      return;
    }
    const g = c.gun;
    const def = g.def;
    const equipping = now < this.equipEnd;
    if (inp.pressed('inspect') && !g.reloading) this.vm.inspect();
    if (inp.pressed('reload') && g.startReload(now)) {
      this.vm.reload(def.reloadTime);
      this.zoomLevel = 0;
      this.app.audio.play('mag_out', 0.45, 1, 'sfx');
      this.sim.emitSound(c.pos, 8, 'reload', c);
    }
    // alt fire
    const altPressed = inp.altPressed;
    const altHeld = inp.alt;
    if (def.alt === 'ads') this.zoomLevel = altHeld && !g.reloading && !equipping ? 1 : 0;
    else if ((def.alt === 'zoom' || def.alt === 'zoom2') && altPressed && !g.reloading) {
      const maxZ = def.zoom.length;
      this.zoomLevel = (this.zoomLevel + 1) % (maxZ + 1);
      this.app.audio.play('scope_in', 0.4, this.zoomLevel ? 1 : 0.8, 'sfx');
    }
    this.altHeld = altHeld;

    if (g.isMelee) {
      c.firing = false;
      if (now >= g.nextFire && !equipping) {
        if (inp.fire) {
          this.vm.knife(false);
          this.sim.knifeAttack(c, false);
          g.nextFire = now + 1 / def.fireRate;
        } else if (altHeld) {
          this.vm.knife(true);
          this.sim.schedule(0.3, () => {
            if (this.c.alive && this.c.slot === 'melee') this.sim.knifeAttack(this.c, true);
          });
          g.nextFire = now + 1.0;
        }
      }
      return;
    }

    // spin up (heavy MG)
    if (def.spinUp) {
      if (inp.fire && g.ammo > 0 && !g.reloading) g.spin = Math.min(1, g.spin + dt / def.spinUp.spinTime);
      else g.spin = Math.max(0, g.spin - dt / 1.2);
    }

    if (inp.firePressed) this.semiQueued = now + 0.12;
    const disarmed = c.status.disarm > 0;
    // burst in progress
    if (g.burstLeft > 0) {
      if (now >= g.burstNext && g.ammo > 0) {
        this.shoot(g, now);
        g.burstLeft--;
        g.burstNext = now + def.burst!.interval;
      } else if (g.ammo <= 0) g.burstLeft = 0;
      c.firing = true;
      return;
    }
    const wantsAltBurst = def.alt === 'burst' && def.burst && altPressed;
    const triggerHeld = def.auto ? inp.fire : now <= this.semiQueued;
    c.firing = inp.fire;
    if ((triggerHeld || wantsAltBurst) && now >= g.nextFire && !equipping && !disarmed) {
      if (g.reloading) {
        if (g.ammo > 0 && (def.model.mag.type === 'tube' || def.category === 'shotgun')) {
          g.cancelReload();
          this.vm.cancelReload();
        } else return;
      }
      if (g.ammo <= 0) {
        if (inp.firePressed) this.app.audio.play('dry_fire', 0.5, 1, 'sfx');
        if (g.reserve > 0 && g.startReload(now)) {
          this.vm.reload(def.reloadTime);
          this.app.audio.play('mag_out', 0.45, 1, 'sfx');
        }
        this.semiQueued = 0;
        return;
      }
      const burst = def.burst && (wantsAltBurst || !def.burst.altOnly);
      if (burst && def.burst) {
        this.shoot(g, now);
        g.burstLeft = def.burst.count - 1;
        g.burstNext = now + def.burst.interval;
        g.nextFire = now + def.burst.interval * def.burst.count + 1 / def.fireRate;
      } else {
        this.shoot(g, now);
        g.nextFire = now + g.interval();
      }
      this.semiQueued = 0;
      if (def.category === 'sniper') this.zoomLevel = 0;
    }
  }

  private statusSpread() {
    const s = this.c.status;
    return (s.stun > 0 ? 3 : 0) + (s.concuss > 0 ? 2 : 0);
  }

  private shoot(g: Gun, now: number) {
    const c = this.c;
    g.ammo--;
    const spread = g.spread(this.spreadCtx()) + this.statusSpread();
    g.advancePattern(now);
    const vf = g.def.recoil.viewFollow;
    // bullet direction: aim + full pattern recoil (camera only follows part of it)
    const yaw = this.aimYaw - g.recoilX * DEG;
    const pitch = this.aimPitch + g.recoilY * DEG;
    void vf;
    const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    this.sim.fireGun(c, g, dir, spread);
    const cat = g.def.category;
    this.vm.fire(cat === 'sniper' ? 1.6 : cat === 'shotgun' ? 1.4 : cat === 'sidearm' ? 0.8 : 1);
    this.addTrauma(cat === 'sniper' ? 0.25 : cat === 'shotgun' ? 0.2 : 0.04);
    if (g.def.category === 'shotgun' && g.def.model.handguard === 'pump') this.sim.schedule(0.18, () => this.app.audio.play('pump', 0.4, 1, 'sfx'));
    if (g.def.category === 'sniper') this.sim.schedule(0.25, () => this.app.audio.play('bolt', 0.45, 1, 'sfx'));
    if (Math.random() < 0.3) this.sim.schedule(0.35, () => this.app.audio.play('shell_casing', 0.15, rand(0.9, 1.2), 'sfx'));
    if (g.ammo === 0 && g.reserve > 0) {
      this.sim.schedule(0.25, () => {
        if (this.c.gun === g && g.ammo === 0 && g.startReload(this.sim.time)) {
          this.vm.reload(g.def.reloadTime);
          this.app.audio.play('mag_out', 0.45, 1, 'sfx');
        }
      });
    }
  }
}
