import * as THREE from 'three';
import { buildKnifeModel, buildWeaponModel, type WeaponModel } from '../weapons/WeaponModels';
import type { WeaponDef } from '../weapons/types';
import { clamp, damp, rand, smoothstep } from '../core/math';
import { canvasTexture } from '../render/Textures';
import { Settings } from '../core/Settings';

class Spring {
  x = 0;
  v = 0;
  constructor(public k = 160, public c = 18) {}
  update(dt: number, target = 0) {
    const steps = Math.ceil(dt / 0.008);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const a = -this.k * (this.x - target) - this.c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  kick(v: number) {
    this.v += v;
  }
}

let flashTex: THREE.Texture | null = null;
function muzzleFlashTexture() {
  if (flashTex) return flashTex;
  flashTex = canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,240,1)');
    g.addColorStop(0.2, 'rgba(255,220,140,0.9)');
    g.addColorStop(0.5, 'rgba(255,140,40,0.35)');
    g.addColorStop(1, 'rgba(255,80,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(w / 2, h / 2);
    for (let i = 0; i < 7; i++) {
      ctx.rotate((Math.PI * 2) / 7 + Math.random() * 0.3);
      const lg = ctx.createLinearGradient(0, 0, w * 0.48, 0);
      lg.addColorStop(0, 'rgba(255,240,200,0.9)');
      lg.addColorStop(1, 'rgba(255,120,20,0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(w * 0.48, 0);
      ctx.lineTo(0, 4);
      ctx.fill();
    }
  });
  return flashTex;
}

export interface ViewmodelState {
  speed01: number; // horizontal speed / run speed
  grounded: boolean;
  crouch: boolean;
  aiming: boolean;
  lookDX: number;
  lookDY: number;
  walking: boolean;
  spin: number; // barrel spin speed (0..1)
}

export interface HandColors {
  glove: THREE.ColorRepresentation;
  sleeve: THREE.ColorRepresentation;
  accent: THREE.ColorRepresentation;
}

/**
 * First-person weapon presentation with procedural animation: idle sway, walk
 * bob, recoil springs, reload choreography, inspect and knife swings.
 */
export class Viewmodel {
  root = new THREE.Group();
  private sway = new THREE.Group();
  private bobG = new THREE.Group();
  private kickG = new THREE.Group();
  private animG = new THREE.Group();
  private gunHolder = new THREE.Group();
  model: WeaponModel | null = null;
  def: WeaponDef | null = null;
  private rightArm: THREE.Group;
  private leftArm: THREE.Group;
  private flash: THREE.Group;
  private flashMats: THREE.MeshBasicMaterial[] = [];
  private flashT = 0;
  vmLight: THREE.PointLight;
  private kickZ = new Spring(220, 22);
  private kickPitch = new Spring(180, 16);
  private kickYaw = new Spring(150, 14);
  private kickRoll = new Spring(140, 12);
  private landY = new Spring(120, 14);
  private swayX = 0;
  private swayY = 0;
  private bobPhase = 0;
  private bobAmp = 0;
  private adsT = 0;
  private crouchT = 0;
  equipT = 1;
  private equipDur = 0.8;
  reloadT = -1;
  private reloadDur = 2;
  inspectT = -1;
  private inspectDur = 4.6;
  private knifeT = -1;
  private knifeDur = 0.5;
  private knifeHeavy = false;
  private knifeSide = 1;
  private slideKick = 0;
  private pumpT = -1;
  private spinAngle = 0;
  private time = 0;
  visible = true;
  private magBase = new THREE.Vector3();
  private leftHandTarget = new THREE.Vector3();
  private leftHandCur = new THREE.Vector3();
  private handMats: { glove: THREE.MeshStandardMaterial; sleeve: THREE.MeshStandardMaterial; accent: THREE.MeshStandardMaterial };

  constructor(parent: THREE.Object3D) {
    parent.add(this.root);
    this.root.add(this.sway);
    this.sway.add(this.bobG);
    this.bobG.add(this.kickG);
    this.kickG.add(this.animG);
    this.animG.add(this.gunHolder);
    this.handMats = {
      glove: new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.7 }),
      sleeve: new THREE.MeshStandardMaterial({ color: 0x334455, roughness: 0.8 }),
      accent: new THREE.MeshStandardMaterial({ color: 0x55ffee, emissive: 0x55ffee, emissiveIntensity: 1.2 }),
    };
    this.rightArm = this.buildArm(true);
    this.leftArm = this.buildArm(false);
    this.animG.add(this.rightArm);
    this.root.add(this.leftArm); // left arm positioned in root space each frame
    // muzzle flash
    this.flash = new THREE.Group();
    const tex = muzzleFlashTexture();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, color: 0xffffff });
      this.flashMats.push(m);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
      if (i === 0) p.rotation.set(0, 0, 0);
      else if (i === 1) p.rotation.set(0, Math.PI / 2, 0);
      else p.rotation.set(Math.PI / 2, 0, 0);
      if (i > 0) p.scale.set(0.6, 1, 1);
      this.flash.add(p);
    }
    this.flash.visible = false;
    this.vmLight = new THREE.PointLight(0xffaa55, 0, 2.5, 2);
    parent.add(this.vmLight);
    this.root.position.set(0.17, -0.17, -0.34);
  }

  setHandColors(c: HandColors) {
    this.handMats.glove.color.set(c.glove);
    this.handMats.sleeve.color.set(c.sleeve).multiplyScalar(0.75);
    this.handMats.accent.color.set(c.accent);
    this.handMats.accent.emissive.set(c.accent);
  }

  private buildArm(right: boolean): THREE.Group {
    const g = new THREE.Group();
    const hand = new THREE.Group();
    hand.name = 'hand';
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.08), this.handMats.glove);
    palm.position.set(0, 0, 0.0);
    hand.add(palm);
    const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.047, 0.03, 0.05), this.handMats.glove);
    fingers.position.set(right ? -0.025 : 0.025, -0.015, -0.02);
    fingers.rotation.set(0, 0, right ? -0.5 : 0.5);
    hand.add(fingers);
    const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.045), this.handMats.glove);
    thumb.position.set(right ? 0.028 : -0.028, 0.012, -0.03);
    hand.add(thumb);
    const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.008, 0.03), this.handMats.accent);
    knuckle.position.set(0, 0.028, 0.0);
    hand.add(knuckle);
    g.add(hand);
    const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 0.38, 10), this.handMats.sleeve);
    fore.name = 'fore';
    fore.geometry.translate(0, 0.19, 0);
    fore.geometry.rotateX(Math.PI / 2);
    g.add(fore);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.03, 10), this.handMats.accent);
    cuff.geometry.translate(0, 0.03, 0);
    cuff.geometry.rotateX(Math.PI / 2);
    cuff.name = 'cuff';
    g.add(cuff);
    return g;
  }

  private placeArm(arm: THREE.Group, handPos: THREE.Vector3, elbowDir: THREE.Vector3) {
    const hand = arm.getObjectByName('hand')!;
    const fore = arm.getObjectByName('fore')!;
    const cuff = arm.getObjectByName('cuff')!;
    hand.position.copy(handPos);
    fore.position.copy(handPos).add(new THREE.Vector3(0, -0.01, 0.03));
    const target = fore.position.clone().add(elbowDir);
    fore.lookAt(target);
    cuff.position.copy(fore.position);
    cuff.quaternion.copy(fore.quaternion);
  }

  setWeapon(def: WeaponDef, skin: number, knifeStyle = 0, knifeColor: THREE.ColorRepresentation = 0x55ffee) {
    if (this.model) {
      this.gunHolder.remove(this.model.group);
      this.model.dispose();
    }
    this.def = def;
    this.model = def.category === 'melee' ? buildKnifeModel(knifeStyle, knifeColor) : buildWeaponModel(def.model, skin);
    this.model.group.traverse((o) => {
      o.castShadow = false;
    });
    this.gunHolder.add(this.model.group);
    // weapon placement: right hand at origin of holder
    this.gunHolder.position.set(0, 0, 0);
    this.model.muzzle.add(this.flash);
    if (this.model.mag) this.magBase.copy(this.model.mag.position);
    const isPistol = def.category === 'sidearm';
    const isKnife = def.category === 'melee';
    this.root.position.set(isKnife ? 0.2 : isPistol ? 0.16 : 0.2, isKnife ? -0.2 : isPistol ? -0.17 : -0.2, isKnife ? -0.32 : isPistol ? -0.38 : -0.4);
    this.root.rotation.set(0.04, isKnife ? 0 : isPistol ? 0.06 : 0.1, isKnife ? 0 : -0.16);
    this.equipT = 0;
    this.equipDur = def.equipTime;
    this.reloadT = -1;
    this.inspectT = -1;
    this.knifeT = -1;
    this.pumpT = -1;
    const fs = def.category === 'shotgun' ? 0.32 : def.category === 'sniper' ? 0.3 : def.category === 'heavy' ? 0.3 : isPistol ? 0.16 : 0.22;
    this.flash.scale.setScalar(def.silenced ? fs * 0.35 : fs);
    this.leftHandCur.copy(this.model.leftHand);
  }

  fire(strength = 1) {
    if (!this.def) return;
    const cat = this.def.category;
    const heavy = cat === 'sniper' || cat === 'shotgun';
    this.kickZ.kick(0.9 * strength * (heavy ? 1.8 : 1));
    this.kickPitch.kick(6 * strength * (heavy ? 2.2 : 1));
    this.kickYaw.kick(rand(-1.5, 1.5) * strength);
    this.kickRoll.kick(rand(-3, 3) * strength);
    this.slideKick = 1;
    this.flashT = this.def.silenced ? 0.03 : 0.05;
    this.flash.visible = true;
    this.flash.rotation.z = Math.random() * Math.PI;
    const s = 0.8 + Math.random() * 0.5;
    this.flash.children[0].scale.set(s, s, s);
    this.vmLight.intensity = this.def.silenced ? 0.6 : 3.5;
    this.inspectT = -1;
    if (cat === 'sniper' || (cat === 'shotgun' && this.def.model.handguard === 'pump')) this.pumpT = 0;
  }

  reload(duration: number) {
    this.reloadT = 0;
    this.reloadDur = duration;
    this.inspectT = -1;
  }

  cancelReload() {
    this.reloadT = -1;
  }

  inspect() {
    if (this.reloadT >= 0 || this.equipT < 1) return;
    this.inspectT = 0;
  }

  knife(heavy: boolean) {
    this.knifeT = 0;
    this.knifeHeavy = heavy;
    this.knifeDur = heavy ? 0.85 : 0.42;
    this.knifeSide *= -1;
    this.inspectT = -1;
  }

  get isEquipping() {
    return this.equipT < 1;
  }

  /** World-space muzzle position estimated from viewmodel muzzle mapped through the main camera. */
  muzzleWorld(mainCam: THREE.Camera, vmCam: THREE.Camera, out: THREE.Vector3) {
    if (!this.model) return out.setFromMatrixPosition(mainCam.matrixWorld);
    this.model.muzzle.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(this.model.muzzle.matrixWorld);
    // to vm camera local space
    vmCam.worldToLocal(out);
    out.multiplyScalar(1.6); // compensate FOV difference roughly
    return mainCam.localToWorld(out);
  }

  update(dt: number, s: ViewmodelState) {
    this.time += dt;
    const def = this.def;
    if (!def || !this.model) return;
    this.root.visible = this.visible;
    const bobScale = Settings.p.viewBob;
    // equip
    if (this.equipT < 1) this.equipT = Math.min(1, this.equipT + dt / this.equipDur);
    const eq = 1 - smoothstep(0, 1, this.equipT);

    // ADS
    const canAds = def.alt === 'ads' || def.alt === 'zoom' || def.alt === 'zoom2';
    this.adsT = damp(this.adsT, s.aiming && canAds && this.reloadT < 0 ? 1 : 0, 18, dt);
    this.crouchT = damp(this.crouchT, s.crouch ? 1 : 0, 10, dt);

    // sway from mouse
    this.swayX = damp(this.swayX, clamp(-s.lookDX * 0.0018, -0.06, 0.06), 10, dt);
    this.swayY = damp(this.swayY, clamp(s.lookDY * 0.0018, -0.05, 0.05), 10, dt);
    const swayK = 1 - this.adsT * 0.85;
    this.sway.rotation.set(this.swayY * swayK, this.swayX * swayK, this.swayX * 0.8 * swayK);
    this.sway.position.set(this.swayX * 0.06 * swayK, -this.swayY * 0.05 * swayK, 0);

    // bob
    const moving = s.grounded ? s.speed01 : 0;
    this.bobAmp = damp(this.bobAmp, moving, 8, dt);
    this.bobPhase += dt * (s.walking ? 7 : 10.5) * Math.max(0.2, s.speed01);
    const amp = this.bobAmp * (s.walking ? 0.5 : 1) * (1 - this.adsT * 0.9) * bobScale;
    const breath = Math.sin(this.time * 1.6) * 0.0018 * (1 - this.adsT * 0.7);
    this.bobG.position.set(Math.sin(this.bobPhase) * 0.012 * amp, -Math.abs(Math.cos(this.bobPhase)) * 0.011 * amp + breath + this.landY.update(dt), 0);
    this.bobG.rotation.set(0, 0, Math.sin(this.bobPhase) * 0.02 * amp);

    // recoil springs
    const kz = this.kickZ.update(dt);
    const kp = this.kickPitch.update(dt);
    const ky = this.kickYaw.update(dt);
    const kr = this.kickRoll.update(dt);
    const adsKick = 1 - this.adsT * 0.6;
    this.kickG.position.set(0, kp * 0.0012 * adsKick, kz * 0.045 * adsKick);
    this.kickG.rotation.set((kp * Math.PI) / 180 * 0.9 * adsKick, (ky * Math.PI) / 180, (kr * Math.PI) / 180 * adsKick);

    // flash
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }
    this.vmLight.intensity = damp(this.vmLight.intensity, 0, 30, dt);
    if (this.model.muzzle) {
      this.model.muzzle.updateWorldMatrix(true, false);
      this.vmLight.position.setFromMatrixPosition(this.model.muzzle.matrixWorld);
    }

    // slide / bolt
    this.slideKick = damp(this.slideKick, 0, 22, dt);
    if (this.model.slide && def.model.handguard !== 'pump') this.model.slide.position.z = this.slideKick * (def.category === 'sidearm' ? 0.03 : 0.012);

    // pump/bolt cycle for shotguns/snipers
    let pumpOffset = 0;
    let boltRot = 0;
    if (this.pumpT >= 0) {
      this.pumpT += dt / (def.category === 'sniper' ? Math.min(0.9, 1 / def.fireRate) : Math.min(0.6, 1 / def.fireRate));
      const t = this.pumpT;
      const k = t < 0.25 ? 0 : t < 0.55 ? (t - 0.25) / 0.3 : t < 0.85 ? 1 - (t - 0.55) / 0.3 : 0;
      pumpOffset = Math.sin(k * Math.PI * 0.5);
      boltRot = pumpOffset;
      if (this.pumpT >= 1) this.pumpT = -1;
    }
    if (this.model.slide && def.model.handguard === 'pump') this.model.slide.position.z = pumpOffset * 0.07;

    // barrel spin
    if (this.model.spin) {
      this.spinAngle += dt * s.spin * 40;
      this.model.spin.rotation.z = this.spinAngle;
    }

    // ----- action animations (anim group)
    const a = this.animG;
    a.position.set(0, 0, 0);
    a.rotation.set(0, 0, 0);
    const lh = this.leftHandTarget.copy(this.model.leftHand);

    // equip: rise from below with twist
    a.position.y -= eq * 0.25;
    a.rotation.x -= eq * 0.9;
    a.rotation.z += eq * 0.4;

    // reload choreography
    if (this.reloadT >= 0) {
      this.reloadT += dt / this.reloadDur;
      const t = Math.min(1, this.reloadT);
      const tilt = smoothstep(0, 0.15, t) * (1 - smoothstep(0.82, 1, t));
      a.rotation.z += tilt * 0.6;
      a.rotation.x += tilt * 0.25;
      a.rotation.y += tilt * 0.15;
      a.position.y += tilt * 0.04;
      a.position.x -= tilt * 0.05;
      const mag = this.model.mag;
      const shellReload = def.model.mag.type === 'tube' || def.model.mag.type === 'cylinder';
      if (mag && !shellReload) {
        // mag out (0.15-0.35), new mag in (0.45-0.7), slap (0.7-0.75)
        const out = smoothstep(0.15, 0.32, t);
        const back = smoothstep(0.45, 0.68, t);
        const drop = out * (1 - back);
        mag.position.set(this.magBase.x, this.magBase.y - drop * 0.25, this.magBase.z + drop * 0.05);
        mag.rotation.x = drop * 0.4;
        mag.visible = !(t > 0.33 && t < 0.42);
        // left hand goes to mag
        const handToMag = smoothstep(0.08, 0.2, t) * (1 - smoothstep(0.74, 0.86, t));
        const magWorld = new THREE.Vector3(this.magBase.x, this.magBase.y - 0.06 - drop * 0.25, this.magBase.z);
        if (t > 0.33 && t < 0.45) magWorld.y -= 0.2 * (1 - smoothstep(0.33, 0.45, t)) + 0.05;
        lh.lerp(magWorld, handToMag);
        const slap = smoothstep(0.68, 0.72, t) * (1 - smoothstep(0.72, 0.8, t));
        a.position.y += slap * 0.012;
        // charge handle pull
        const charge = smoothstep(0.82, 0.88, t) * (1 - smoothstep(0.88, 0.95, t));
        if (this.model.slide) this.model.slide.position.z = Math.max(this.model.slide.position.z, charge * (def.category === 'sidearm' ? 0.035 : 0.04));
      } else if (shellReload) {
        // shell-by-shell: hand bobs to loading port repeatedly
        const cycles = 4;
        const c = (t * cycles) % 1;
        const port = new THREE.Vector3(0.0, -0.04, -0.12);
        lh.lerp(port, smoothstep(0.05, 0.15, t) * (1 - smoothstep(0.85, 0.95, t)));
        lh.y -= Math.sin(c * Math.PI) * 0.05;
        a.rotation.z += Math.sin(c * Math.PI) * 0.03;
      }
      if (this.reloadT >= 1) {
        this.reloadT = -1;
        if (mag) {
          mag.position.copy(this.magBase);
          mag.rotation.set(0, 0, 0);
          mag.visible = true;
        }
      }
    }

    // inspect
    if (this.inspectT >= 0) {
      this.inspectT += dt / this.inspectDur;
      const t = this.inspectT;
      const p1 = smoothstep(0, 0.18, t) * (1 - smoothstep(0.45, 0.6, t)); // turn to show left side
      const p2 = smoothstep(0.5, 0.65, t) * (1 - smoothstep(0.85, 1, t)); // flip to show right side / top
      a.rotation.y += p1 * 1.1 - p2 * 0.6;
      a.rotation.z += p1 * 0.5 - p2 * 0.9;
      a.rotation.x += p2 * 0.35;
      a.position.x -= p1 * 0.09 + p2 * 0.05;
      a.position.y += p1 * 0.04 + p2 * 0.05;
      a.position.z += p1 * 0.03;
      lh.add(new THREE.Vector3(-0.05 * p1, -0.05 * (p1 + p2), 0.05));
      if (def.category === 'melee') {
        // knife flip trick
        const flip = smoothstep(0.3, 0.55, t) * (1 - smoothstep(0.55, 0.8, t));
        this.gunHolder.rotation.z = flip * Math.PI * 2;
      }
      if (this.inspectT >= 1) {
        this.inspectT = -1;
        this.gunHolder.rotation.z = 0;
      }
    }

    // knife swing
    if (this.knifeT >= 0) {
      this.knifeT += dt / this.knifeDur;
      const t = Math.min(1, this.knifeT);
      if (this.knifeHeavy) {
        const wind = smoothstep(0, 0.3, t) * (1 - smoothstep(0.3, 0.45, t));
        const stab = smoothstep(0.3, 0.45, t) * (1 - smoothstep(0.6, 1, t));
        a.position.z += wind * 0.08 - stab * 0.22;
        a.position.x -= stab * 0.12;
        a.position.y += wind * 0.04 + stab * 0.06;
        a.rotation.x += wind * 0.6 - stab * 0.5;
      } else {
        const sw = Math.sin(smoothstep(0, 1, t) * Math.PI);
        const side = this.knifeSide;
        a.position.x -= side * (smoothstep(0, 0.5, t) - 0.5) * 0.3 * sw;
        a.position.z -= sw * 0.12;
        a.position.y += sw * 0.04;
        a.rotation.y += side * (t - 0.5) * 1.6 * sw;
        a.rotation.z += side * sw * 0.9;
      }
      if (this.knifeT >= 1) this.knifeT = -1;
    }

    // ADS & crouch offsets
    const adsTargetX = -this.root.position.x;
    const adsTargetY = -this.root.position.y - this.model.sightHeight - 0.002;
    a.position.x += adsTargetX * this.adsT;
    a.position.y += adsTargetY * this.adsT;
    a.position.z += 0.06 * this.adsT;
    a.position.y -= this.crouchT * 0.01;
    a.rotation.z += this.crouchT * 0.06 * (1 - this.adsT);
    // bolt animation shifts left hand
    if (def.category === 'sniper' && boltRot > 0) {
      lh.set(0.04, 0.05, 0.12);
      a.rotation.z += boltRot * 0.15;
    }
    if (def.model.handguard === 'pump') lh.z += pumpOffset * 0.07;

    // arms
    this.leftHandCur.lerp(lh, 1 - Math.exp(-dt * 30));
    this.placeArm(this.rightArm, this.model.rightHand, new THREE.Vector3(0.12, -0.22, 0.32));
    // left arm lives in root space: transform from animG space
    const lhRoot = this.leftHandCur.clone();
    this.animG.updateMatrixWorld();
    lhRoot.applyMatrix4(this.animG.matrixWorld);
    this.root.updateMatrixWorld();
    this.root.worldToLocal(lhRoot);
    const isKnife = def.category === 'melee';
    this.leftArm.visible = !isKnife;
    this.placeArm(this.leftArm, lhRoot, new THREE.Vector3(-0.2, -0.24, 0.3));
  }

  landImpact(strength: number) {
    this.landY.kick(-strength * 0.5);
  }
}
