import * as THREE from 'three';
import type { App, Screen } from './App';
import { buildShowcase } from '../maps/ShowcaseMap';
import { World } from '../maps/World';
import { Viewmodel } from '../player/Viewmodel';
import { weapon } from '../weapons/WeaponDefs';
import type { WeaponDef } from '../weapons/types';
import { Settings, type QualityPreset } from './Settings';
import { rand } from './math';

/** Stage-1 graphics test area: walk around, shoot, explode and smoke. */
export class ShowcaseScreen implements Screen {
  private app!: App;
  private world!: World;
  private vm!: Viewmodel;
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;
  private grounded = false;
  private cool = 0;
  private def!: WeaponDef;
  private ammo = 30;
  private hud!: HTMLElement;
  private level: THREE.Object3D | null = null;

  enter(app: App) {
    this.app = app;
    const r = app.renderer;
    const m = buildShowcase();
    this.level = m.visual;
    r.scene.add(m.visual);
    r.setLighting(m.lighting);
    this.world = new World(m.collision);
    this.pos.copy(m.spawn);
    this.vm = new Viewmodel(r.vmCamera);
    this.vm.setHandColors({ glove: 0x1d1f24, sleeve: 0x2b3a55, accent: 0x3dffb0 });
    this.equip('lancer');
    app.audio.occlusion = (a, b) => !this.world.visible(a, b);
    this.hud = document.createElement('div');
    this.hud.className = 'dev-hud';
    app.ui.appendChild(this.hud);
    const help = document.createElement('div');
    help.className = 'dev-help';
    help.innerHTML = `<b>NOVA TACTICS – Grafik Test Alanı</b><br>Tıkla: fareyi kilitle · WASD/Boşluk: hareket · Sol tık: ateş · Sağ tık: nişan<br>
      R: şarjör · F: incele · 1/2/3: tüfek/tabanca/bıçak · G: patlama · T: duman · Y: parlayan isabet · V: kalite ön ayarı`;
    app.ui.appendChild(help);
    app.renderer.gl.domElement.addEventListener('click', () => app.input.requestLock());
  }

  exit() {
    if (this.level) this.app.renderer.scene.remove(this.level);
    this.hud.remove();
  }

  private equip(id: string) {
    this.def = weapon(id);
    this.vm.setWeapon(this.def, Settings.data.skins[id] ?? 0, 2, 0x3dffb0);
    this.ammo = this.def.magSize;
    this.app.audio.play('equip', 0.6, 1, 'sfx');
  }

  private aimRay() {
    const cam = this.app.renderer.camera;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    return { origin: cam.position.clone(), dir };
  }

  update(dt: number) {
    const inp = this.app.input;
    const r = this.app.renderer;
    // look
    const sens = 0.0022 * Settings.p.sensitivity;
    this.yaw -= inp.mouseDX * sens;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - inp.mouseDY * sens));
    // move
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const rgt = new THREE.Vector3(-f.z, 0, f.x);
    const wish = new THREE.Vector3();
    if (inp.held('forward')) wish.add(f);
    if (inp.held('back')) wish.sub(f);
    if (inp.held('right')) wish.add(rgt);
    if (inp.held('left')) wish.sub(rgt);
    const speed = inp.held('walk') ? 3 : 6.75;
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);
    this.vel.x += (wish.x - this.vel.x) * Math.min(1, dt * (this.grounded ? 12 : 2));
    this.vel.z += (wish.z - this.vel.z) * Math.min(1, dt * (this.grounded ? 12 : 2));
    this.vel.y -= 19 * dt;
    if (this.grounded && inp.pressed('jump')) {
      this.vel.y = 6.2;
      this.app.audio.play('jump', 0.4, 1, 'sfx');
    }
    this.pos.addScaledVector(this.vel, dt);
    const wasGrounded = this.grounded;
    const res = this.world.resolveCapsule(this.pos, 0.38, 1.8);
    this.grounded = res.grounded;
    if (res.grounded && this.vel.y < 0) {
      if (!wasGrounded && this.vel.y < -4) {
        this.vm.landImpact(Math.min(1, -this.vel.y / 10));
        this.app.audio.play('land', 0.5, 1, 'sfx');
      }
      this.vel.y = 0;
    }
    if (res.hitCeiling && this.vel.y > 0) this.vel.y = 0;
    if (this.pos.y < -20) this.pos.set(0, 1, 18);
    r.camera.position.set(this.pos.x, this.pos.y + 1.62, this.pos.z);
    r.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    r.camera.updateMatrixWorld();
    const zoom = inp.alt && this.def.alt === 'ads' ? 1.25 : 1;
    r.setFov(Settings.p.fov / zoom);

    // weapon actions
    if (inp.keyPressed('Digit1')) this.equip('lancer');
    if (inp.keyPressed('Digit2')) this.equip('spark');
    if (inp.keyPressed('Digit3')) this.equip('knife');
    if (inp.pressed('inspect')) this.vm.inspect();
    if (inp.pressed('reload') && this.def.magSize && this.ammo < this.def.magSize && this.vm.reloadT < 0) {
      this.vm.reload(this.def.reloadTime);
      this.app.audio.play('mag_out', 0.6, 1, 'sfx');
      setTimeout(() => this.app.audio.play('mag_in', 0.6, 1, 'sfx'), this.def.reloadTime * 600);
      setTimeout(() => (this.ammo = this.def.magSize), this.def.reloadTime * 1000);
    }
    this.cool -= dt;
    const wantFire = this.def.auto ? inp.fire : inp.firePressed;
    if (wantFire && this.cool <= 0 && this.vm.reloadT < 0 && !this.vm.isEquipping) this.fire();

    const { origin, dir } = this.aimRay();
    if (inp.keyPressed('KeyG')) {
      const h = this.world.raycast(origin, dir, 60);
      if (h) {
        this.app.effects.explosion(h.point.clone().addScaledVector(h.normal, 0.3), 2.5);
        this.app.audio.play3D('explosion', h.point, { volume: 1, ref: 6 });
      }
    }
    if (inp.keyPressed('KeyT')) {
      const h = this.world.raycast(origin, dir, 60);
      if (h) this.app.effects.smokeVolume(h.point.clone().setY(h.point.y + 1.2), 4, 0x9aa7b8, 15, 0xdfe8ff);
    }
    if (inp.keyPressed('KeyY')) {
      const h = this.world.raycast(origin, dir, 60);
      if (h) this.app.effects.hitGlow(h.point, dir.clone().negate(), 0xff4466, true, true);
    }
    if (inp.keyPressed('KeyV')) {
      const order: QualityPreset[] = ['low', 'medium', 'high', 'ultra'];
      const cur = order.indexOf(Settings.g.preset as QualityPreset);
      Settings.applyPreset(order[(cur + 1) % 4]);
    }

    const hspeed = Math.hypot(this.vel.x, this.vel.z);
    this.vm.update(dt, {
      speed01: hspeed / 6.75, grounded: this.grounded, crouch: false, aiming: inp.alt, lookDX: inp.mouseDX, lookDY: inp.mouseDY,
      walking: inp.held('walk'), spin: 0,
    });
    const fwd = dir;
    this.app.audio.updateListener(r.camera.position, fwd, new THREE.Vector3(0, 1, 0).applyQuaternion(r.camera.quaternion));
    this.hud.textContent = `FPS ${this.app.fps.toFixed(0)} · çizim ${r.stats.calls} · üçgen ${(r.stats.triangles / 1000).toFixed(0)}k · kalite ${Settings.g.preset.toUpperCase()} · cephane ${this.ammo}/${this.def.magSize}`;
  }

  private fire() {
    const def = this.def;
    if (def.category === 'melee') {
      this.vm.knife(false);
      this.cool = 1 / def.fireRate;
      this.app.audio.play('knife_swing', 0.6, rand(0.9, 1.1), 'sfx');
      return;
    }
    if (this.ammo <= 0) {
      this.app.audio.play('dry_fire', 0.5, 1, 'sfx');
      this.cool = 0.25;
      return;
    }
    this.ammo--;
    this.cool = 1 / def.fireRate;
    this.vm.fire(1);
    const r = this.app.renderer;
    const { origin, dir } = this.aimRay();
    dir.x += rand(-0.004, 0.004);
    dir.y += rand(-0.004, 0.004);
    dir.normalize();
    const muzzle = this.vm.muzzleWorld(r.camera, r.vmCamera, new THREE.Vector3());
    const h = this.world.raycast(origin, dir, 200, { bullets: true });
    const end = h ? h.point : origin.clone().addScaledVector(dir, 200);
    this.app.effects.tracer(muzzle, end, def.tracer);
    if (h) {
      this.app.effects.impact(h.point, h.normal, h.surface, 1);
      this.app.audio.play3D(h.surface === 'metal' ? 'impact_metal' : h.surface === 'wood' ? 'impact_wood' : 'impact_concrete', h.point, { volume: 0.5 });
    }
    const name = this.app.audio.registerGun(def.id, def.sound);
    this.app.audio.play(name, 0.8, rand(0.97, 1.03), 'sfx');
    this.pitch += 0.004;
  }
}
