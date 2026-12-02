import * as THREE from 'three';
import type { Sim } from './Sim';
import type { Combatant } from './Combatant';
import type { GameMap, SiteInfo } from '../maps/MapBuilder';
import type { LoopHandle } from '../audio/Audio';

export const PLANT_TIME = 4;
export const DEFUSE_TIME = 7;
export const SPIKE_TIMER = 45;
export const BLAST_RADIUS = 22;

export type SpikeState = 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';

export interface SpikeEvents {
  onPlanted?: (by: Combatant, site: SiteInfo) => void;
  onDefused?: (by: Combatant) => void;
  onExploded?: () => void;
  /** Gate: planting / defusing only allowed in the right match phase (not during round end). */
  allowPlant?: () => boolean;
  allowDefuse?: () => boolean;
  onDropped?: (pos: THREE.Vector3) => void;
  onPickup?: (by: Combatant) => void;
}

/** Builds the spike device mesh (procedural). */
function spikeMesh(): { root: THREE.Group; core: THREE.Mesh; ring: THREE.Mesh; light: THREE.MeshBasicMaterial } {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.32, 6), new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.8, roughness: 0.35 }));
  body.position.y = 0.16;
  body.castShadow = true;
  root.add(body);
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.4, 0.5) });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), light);
  core.position.y = 0.42;
  root.add(core);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.025, 6, 24), light);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.3;
  root.add(ring);
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 0.1), new THREE.MeshStandardMaterial({ color: 0x8a96a8, metalness: 0.9, roughness: 0.3 }));
    const a = (i / 3) * Math.PI * 2;
    fin.position.set(Math.cos(a) * 0.26, 0.18, Math.sin(a) * 0.26);
    fin.rotation.y = -a;
    root.add(fin);
  }
  return { root, core, ring, light };
}

/** The bomb: carrying, dropping, planting (4 s), ticking (45 s), defusing (7 s, half checkpoint). */
export class Spike {
  sim: Sim;
  map: GameMap;
  state: SpikeState = 'carried';
  carrier: Combatant | null = null;
  pos = new THREE.Vector3();
  site: SiteInfo | null = null;
  timer = SPIKE_TIMER;
  plantProgress = 0;
  planter: Combatant | null = null;
  defuseProgress = 0;
  defuser: Combatant | null = null;
  halfReached = false;
  ev: SpikeEvents;
  private mesh = spikeMesh();
  private beepT = 0;
  private plantLoop: LoopHandle | null = null;
  private defuseLoop: LoopHandle | null = null;
  private dome: THREE.Mesh;

  constructor(sim: Sim, map: GameMap, ev: SpikeEvents = {}) {
    this.sim = sim;
    this.map = map;
    this.ev = ev;
    this.mesh.root.visible = false;
    sim.app.renderer.scene.add(this.mesh.root);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.2, 0.3), transparent: true, opacity: 0.0, side: THREE.BackSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dome.visible = false;
    sim.app.renderer.scene.add(this.dome);
  }

  give(c: Combatant) {
    if (this.carrier) this.carrier.hasSpike = false;
    this.carrier = c;
    c.hasSpike = true;
    this.state = 'carried';
    this.mesh.root.visible = false;
  }

  drop(at: THREE.Vector3) {
    if (this.carrier) this.carrier.hasSpike = false;
    this.carrier = null;
    this.state = 'dropped';
    const g = this.sim.world.groundAt(at.x, at.z, at.y + 1.5);
    this.pos.set(at.x, g ?? at.y, at.z);
    this.mesh.root.visible = true;
    this.mesh.root.position.copy(this.pos);
    this.ev.onDropped?.(this.pos.clone());
  }

  /** Spike carried by `c` may be planted here? */
  canPlant(c: Combatant): SiteInfo | null {
    if (this.state !== 'carried' || this.carrier !== c || !c.grounded) return null;
    return this.map.siteAt(c.pos);
  }

  /** Called every frame while the carrier holds the plant input. */
  plantTick(c: Combatant, dt: number, holding: boolean) {
    const site = this.canPlant(c);
    if (!holding || !site || !c.alive || (this.ev.allowPlant && !this.ev.allowPlant())) {
      if (this.planter === c) this.cancelPlant();
      return;
    }
    if (this.planter !== c) {
      this.planter = c;
      this.plantProgress = 0;
      this.plantLoop?.stop(0.05);
      this.plantLoop = this.sim.audio.loop3D('spike_plant_loop', c.pos, 0.8, 5);
      this.sim.emitSound(c.pos, 30, 'spike', c);
    }
    c.planting = true;
    this.plantProgress += dt;
    if (this.plantProgress >= PLANT_TIME) this.plant(c, site);
  }

  cancelPlant() {
    if (this.planter) this.planter.planting = false;
    this.planter = null;
    this.plantProgress = 0;
    this.plantLoop?.stop(0.1);
    this.plantLoop = null;
  }

  plant(c: Combatant, site: SiteInfo) {
    this.cancelPlant();
    c.hasSpike = false;
    this.carrier = null;
    this.state = 'planted';
    this.site = site;
    this.timer = SPIKE_TIMER;
    this.pos.copy(c.pos);
    this.mesh.root.visible = true;
    this.mesh.root.position.copy(this.pos);
    c.stats.plants++;
    c.stats.score += 50;
    this.sim.playAt('spike_planted', this.pos, null, 1, { ref: 8, max: 120 });
    this.sim.emitSound(this.pos, 80, 'spike', c);
    this.sim.effects.ring(this.pos.clone().add(new THREE.Vector3(0, 0.05, 0)), 3, 0xff3355, 0.6);
    this.ev.onPlanted?.(c, site);
  }

  /** Called every frame while a defender holds the defuse input near the spike. */
  defuseTick(c: Combatant, dt: number, holding: boolean) {
    const near = this.state === 'planted' && c.alive && c.pos.distanceTo(this.pos) < 2.2 && c.grounded;
    if (!holding || !near || (this.ev.allowDefuse && !this.ev.allowDefuse())) {
      if (this.defuser === c) this.cancelDefuse();
      return;
    }
    if (this.defuser && this.defuser !== c) return;
    if (this.defuser !== c) {
      this.defuser = c;
      // resume from the half checkpoint if reached earlier
      this.defuseProgress = this.halfReached ? DEFUSE_TIME / 2 : 0;
      this.defuseLoop = this.sim.audio.loop3D('spike_defuse_loop', this.pos, 0.8, 5);
      this.sim.emitSound(this.pos, 30, 'spike', c);
    }
    c.defusing = true;
    this.defuseProgress += dt;
    if (!this.halfReached && this.defuseProgress >= DEFUSE_TIME / 2) {
      this.halfReached = true;
      this.sim.playAt('spike_half', this.pos, null, 0.9);
    }
    if (this.defuseProgress >= DEFUSE_TIME) this.defuse(c);
  }

  cancelDefuse() {
    if (this.defuser) this.defuser.defusing = false;
    this.defuser = null;
    this.defuseLoop?.stop(0.1);
    this.defuseLoop = null;
  }

  defuse(c: Combatant) {
    this.cancelDefuse();
    this.state = 'defused';
    c.stats.defuses++;
    c.stats.score += 50;
    this.sim.playAt('spike_defused', this.pos, null, 1, { ref: 8, max: 120 });
    this.mesh.light.color.setRGB(0.3, 1.5, 3);
    this.ev.onDefused?.(c);
  }

  explode() {
    this.state = 'exploded';
    this.cancelDefuse();
    const p = this.pos.clone().add(new THREE.Vector3(0, 0.5, 0));
    this.sim.effects.explosion(p, 7, 0xff5533, 3);
    this.sim.effects.sphereFlash(p, BLAST_RADIUS, 0xffb070, 0.9);
    this.sim.effects.ring(this.pos.clone().add(new THREE.Vector3(0, 0.2, 0)), BLAST_RADIUS, 0xff5533, 1.0, undefined, true);
    this.sim.audio.play('spike_explosion', 1, 1, 'sfx');
    for (const c of this.sim.combatants) {
      if (!c.alive) continue;
      const d = c.pos.distanceTo(this.pos);
      if (d < BLAST_RADIUS) {
        const dmg = d < BLAST_RADIUS * 0.6 ? 500 : 500 * (1 - (d - BLAST_RADIUS * 0.6) / (BLAST_RADIUS * 0.4));
        this.sim.applyDamage(c, dmg, null, 'spike', 'spike', c.chestPos());
      }
    }
    this.mesh.root.visible = false;
    this.dome.visible = false;
    this.ev.onExploded?.();
  }

  /** Beep interval shortens as the timer runs out. */
  private beepInterval() {
    const t = this.timer;
    return t > 20 ? 1.0 : t > 10 ? 0.5 : t > 5 ? 0.25 : 0.12;
  }

  update(dt: number) {
    const m = this.mesh;
    if (this.state === 'dropped') {
      m.root.rotation.y += dt;
      m.core.position.y = 0.42 + Math.sin(this.sim.time * 3) * 0.04;
      // auto pickup by attackers walking over it
      for (const c of this.sim.combatants) {
        if (c.alive && c.team === 'atk' && c.pos.distanceTo(this.pos) < 1.2) {
          this.give(c);
          this.sim.playAt('pickup', this.pos, c, 0.8);
          this.ev.onPickup?.(c);
          break;
        }
      }
    }
    if (this.state === 'carried' && this.carrier && !this.carrier.alive) this.drop(this.carrier.pos.clone());
    if (this.state === 'planted') {
      this.timer -= dt;
      this.beepT -= dt;
      const urgent = this.timer < 10;
      m.ring.rotation.z += dt * (urgent ? 8 : 2);
      if (this.beepT <= 0) {
        this.beepT = this.beepInterval();
        this.sim.audio.play3D('spike_beep', this.pos, { volume: 0.9, ref: 6, max: 110, rate: urgent ? 1.15 : 1 });
        m.light.color.setRGB(5, 0.5, 0.6);
        this.sim.effects.flashLight(this.pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 0xff3355, 4, 6, 0.15);
      } else m.light.color.lerp(new THREE.Color(1.2, 0.15, 0.2), Math.min(1, dt * 6));
      // blast radius dome in the last seconds
      if (this.timer < 6) {
        this.dome.visible = true;
        this.dome.position.copy(this.pos);
        this.dome.scale.setScalar(BLAST_RADIUS);
        (this.dome.material as THREE.MeshBasicMaterial).opacity = 0.06 + 0.04 * Math.sin(this.sim.time * 10);
      }
      if (this.timer <= 0) this.explode();
    }
    if (this.planter && this.plantLoop) this.plantLoop.setPosition(this.planter.pos);
  }

  /** Reset for a new round (removes the device from the world). */
  reset() {
    this.cancelPlant();
    this.cancelDefuse();
    if (this.carrier) this.carrier.hasSpike = false;
    this.carrier = null;
    this.state = 'carried';
    this.halfReached = false;
    this.defuseProgress = 0;
    this.plantProgress = 0;
    this.timer = SPIKE_TIMER;
    this.site = null;
    this.mesh.root.visible = false;
    this.dome.visible = false;
    this.mesh.light.color.setRGB(3, 0.4, 0.5);
  }

  /** Practice helper: place a planted spike at a site immediately. */
  forcePlant(at: THREE.Vector3, site: SiteInfo, timer = SPIKE_TIMER) {
    this.reset();
    this.state = 'planted';
    this.site = site;
    this.pos.copy(at);
    this.timer = timer;
    this.mesh.root.visible = true;
    this.mesh.root.position.copy(at);
    this.sim.playAt('spike_planted', at, null, 1);
  }

  dispose() {
    this.cancelPlant();
    this.cancelDefuse();
    this.sim.app.renderer.scene.remove(this.mesh.root, this.dome);
  }
}
