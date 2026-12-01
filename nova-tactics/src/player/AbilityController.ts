import * as THREE from 'three';
import type { App } from '../core/App';
import type { Sim } from '../core/Sim';
import type { PlayerController } from './PlayerController';
import type { AbilityKey } from '../agents/AgentDefs';
import { ABILITY_IMPL, abilityDef, aimOf, canUse, castAbility, previewAbility } from '../agents/AbilitySystem';
import { TacticalMap } from '../ui/TacticalMap';
import { WatcherCam } from '../agents/abilities/sentinel';
import { revealAround } from '../agents/abilities/common';

type Mode = { kind: 'idle' } | { kind: 'place'; key: AbilityKey } | { kind: 'map'; key: AbilityKey; map: TacticalMap } | { kind: 'cam'; cam: WatcherCam };

/** Local player ability input: instant casts, placement previews, tactical map and camera view. */
export class AbilityController {
  app: App;
  sim: Sim;
  pc: PlayerController;
  mode: Mode = { kind: 'idle' };
  private ghost: THREE.Group;
  private ghostRing: THREE.Mesh;
  private ghostLine: THREE.Mesh;
  private camTagT = 0;
  onMessage: ((text: string) => void) | null = null;
  private savedAim = { yaw: 0, pitch: 0 };

  constructor(app: App, sim: Sim, pc: PlayerController) {
    this.app = app;
    this.sim = sim;
    this.pc = pc;
    this.ghost = new THREE.Group();
    this.ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.65, 40), new THREE.MeshBasicMaterial({ color: 0x3dffb0, transparent: true, opacity: 0.8, depthTest: false, side: THREE.DoubleSide }));
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostLine = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.5, 1), new THREE.MeshBasicMaterial({ color: 0x3dffb0, transparent: true, opacity: 0.25, depthWrite: false }));
    this.ghost.add(this.ghostRing, this.ghostLine);
    this.ghost.visible = false;
    this.ghost.renderOrder = 100;
    app.renderer.scene.add(this.ghost);
  }

  dispose() {
    this.cancel();
    this.app.renderer.scene.remove(this.ghost);
  }

  get busy() {
    return this.mode.kind !== 'idle';
  }

  cancel() {
    if (this.mode.kind === 'map') this.mode.map.cancel();
    if (this.mode.kind === 'cam') this.exitCam();
    this.mode = { kind: 'idle' };
    this.ghost.visible = false;
    this.pc.weaponsLocked = false;
  }

  private say(t: string) {
    this.onMessage?.(t);
    this.app.audio.play('ui_error', 0.4);
  }

  private cast(key: AbilityKey, extra: Partial<ReturnType<typeof aimOf>> = {}) {
    const c = this.pc.c;
    const aim = { ...aimOf(c), ...extra };
    const ok = castAbility(this.sim, c, key, aim);
    if (ok) {
      this.pc.vm.equipT = Math.min(this.pc.vm.equipT, 0.55);
    } else this.say('Burada kullanılamaz');
    return ok;
  }

  private press(key: AbilityKey) {
    const c = this.pc.c;
    const def = abilityDef(c, key);
    if (!def) return;
    // re-activation (watcher camera)
    const impl = ABILITY_IMPL[def.id];
    if (def.id === 'watcherCam') {
      const cam = this.sim.entities.find((e) => e instanceof WatcherCam && e.owner === c && e.alive) as WatcherCam | undefined;
      if (cam && (c.charges.Q <= 0 || this.mode.kind === 'cam')) {
        if (this.mode.kind === 'cam') this.exitCam();
        else this.enterCam(cam);
        return;
      }
    }
    if (this.mode.kind === 'place' && this.mode.key === key) {
      this.cancel();
      return;
    }
    const u = canUse(c, key);
    if (!u.ok) {
      this.say(u.reason ?? '');
      return;
    }
    if (c.abilityLock > 0) return;
    switch (def.targeting) {
      case 'instant':
      case 'throw':
      case 'ally':
        this.cast(key);
        break;
      case 'place':
        this.mode = { kind: 'place', key };
        this.pc.weaponsLocked = true;
        break;
      case 'map': {
        const avail = key === 'X' ? 1 : c.charges[key];
        const max = Math.min(impl.mapPoints ?? 1, avail);
        this.pc.enabled = false;
        const map = new TacticalMap(this.app, this.sim, {
          title: def.name, hint: 'Sol tık: nokta seç · Sağ tık: geri al · Enter: onayla', maxPoints: max, range: impl.mapRange ?? 70,
          origin: c.pos.clone(), radius: def.id === 'volcanoHeart' ? 8 : def.id === 'polarVortex' ? 13 : 4.3, color: def.color,
          onConfirm: (pts) => {
            this.pc.enabled = true;
            this.mode = { kind: 'idle' };
            for (const p of pts) castAbility(this.sim, c, key, { ...aimOf(c), points: [p] });
          },
          onCancel: () => {
            this.pc.enabled = true;
            this.mode = { kind: 'idle' };
          },
        });
        this.mode = { kind: 'map', key, map };
        break;
      }
    }
  }

  private enterCam(cam: WatcherCam) {
    this.mode = { kind: 'cam', cam };
    this.savedAim = { yaw: this.pc.aimYaw, pitch: this.pc.aimPitch };
    this.pc.enabled = false;
    this.app.audio.play('scope_in', 0.5);
  }

  private exitCam() {
    this.pc.enabled = true;
    this.pc.setAim(this.savedAim.yaw, this.savedAim.pitch);
    this.app.renderer.setViewCamera(null);
    this.mode = { kind: 'idle' };
  }

  private camObj: THREE.PerspectiveCamera | null = null;

  update(dt: number) {
    const inp = this.app.input;
    const c = this.pc.c;
    if (!c.alive && this.mode.kind !== 'idle') this.cancel();
    if (this.mode.kind === 'map') return;
    if (this.mode.kind === 'cam') {
      const cam = this.mode.cam;
      if (!cam.alive || inp.keyPressed('Escape') || inp.pressed('abilityQ') || !c.alive) {
        this.exitCam();
        return;
      }
      cam.viewYaw -= inp.mouseDX * 0.002;
      cam.viewPitch = Math.max(-1.2, Math.min(1.2, cam.viewPitch - inp.mouseDY * 0.002));
      if (!this.camObj) this.camObj = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.05, 300);
      this.camObj.aspect = window.innerWidth / window.innerHeight;
      this.camObj.updateProjectionMatrix();
      this.camObj.position.copy(cam.pos);
      this.camObj.rotation.set(cam.viewPitch, cam.viewYaw, 0, 'YXZ');
      this.camObj.updateMatrixWorld();
      this.app.renderer.setViewCamera(this.camObj);
      this.camTagT -= dt;
      if (inp.firePressed && this.camTagT <= 0) {
        this.camTagT = 2;
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camObj.quaternion);
        for (const t of this.sim.combatants) {
          if (!t.alive || t.team === c.team) continue;
          const to = t.chestPos().sub(cam.pos);
          if (to.length() < 40 && to.normalize().dot(dir) > 0.97 && this.sim.canSee(cam.pos, t.chestPos())) {
            t.status.revealed = Math.max(t.status.revealed, 4);
            this.sim.effects.beam(cam.pos, t.chestPos(), 0xb6e34a, 0.4, 0.02);
            this.app.audio.play('ult_point', 0.5);
          }
        }
        revealAround(this.sim, cam.pos, 0, c.team, 0, true);
      }
      return;
    }
    if (!this.pc.enabled || !c.alive) return;
    const keys: Array<[AbilityKey, 'abilityC' | 'abilityQ' | 'abilityE' | 'abilityX']> = [['C', 'abilityC'], ['Q', 'abilityQ'], ['E', 'abilityE'], ['X', 'abilityX']];
    for (const [k, a] of keys) if (inp.pressed(a)) this.press(k);
    if (this.mode.kind === 'place') {
      const key = this.mode.key;
      const pv = previewAbility(this.sim, c, key, aimOf(c));
      const def = abilityDef(c, key)!;
      if (pv) {
        this.ghost.visible = true;
        const col = pv.ok ? new THREE.Color(def.color) : new THREE.Color(0xff3355);
        (this.ghostRing.material as THREE.MeshBasicMaterial).color.copy(col);
        (this.ghostLine.material as THREE.MeshBasicMaterial).color.copy(col);
        this.ghostRing.position.copy(pv.point).add(new THREE.Vector3(0, 0.05, 0));
        if (pv.end) {
          const mid = pv.point.clone().lerp(pv.end, 0.5);
          const len = pv.point.distanceTo(pv.end);
          this.ghostLine.visible = true;
          this.ghostLine.position.copy(mid).add(new THREE.Vector3(0, def.id === 'stormWall' ? 1.25 : 0, 0));
          this.ghostLine.scale.set(1, def.id === 'stormWall' ? 1 : 0.02, len);
          this.ghostLine.lookAt(pv.end.clone().add(new THREE.Vector3(0, def.id === 'stormWall' ? 1.25 : 0, 0)));
        } else if (def.id === 'barrierCrystal') {
          this.ghostLine.visible = true;
          this.ghostLine.position.copy(pv.point).add(new THREE.Vector3(0, 1.25, 0));
          this.ghostLine.scale.set(1, 1, 5);
          this.ghostLine.rotation.set(0, pv.yaw + Math.PI / 2, 0);
        } else this.ghostLine.visible = false;
      } else this.ghost.visible = false;
      if (inp.firePressed) {
        if (pv && !pv.ok) this.say(pv.reason ?? 'Geçersiz konum');
        else if (this.cast(key)) this.cancel();
      } else if (inp.altPressed || inp.keyPressed('Escape')) this.cancel();
    }
  }
}
