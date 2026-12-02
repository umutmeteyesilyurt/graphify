import * as THREE from 'three';
import type { App } from '../core/App';
import { buildMap, type GameMap } from './MapBuilder';
import { World } from './World';
import { Weather } from '../render/Weather';
import { Sim } from '../core/Sim';
import { Mechanics } from './Mechanics';
import type { LoopHandle } from '../audio/Audio';
import { Settings } from '../core/Settings';

/** Everything needed to play on a map: geometry, physics, sim, weather, mechanics, ambience. */
export class MapRuntime {
  app: App;
  map: GameMap;
  world: World;
  sim: Sim;
  weather: Weather;
  mech: Mechanics;
  private ambient: LoopHandle | null = null;
  private time = 0;
  private lightningT = 8;
  private unsub: () => void;

  constructor(app: App, mapId: string) {
    this.app = app;
    this.map = buildMap(mapId);
    const r = app.renderer;
    r.scene.add(this.map.visual);
    r.setLighting(this.map.lighting);
    this.world = new World(this.map.collision);
    this.sim = new Sim(app, this.world, this.map.visual);
    this.weather = new Weather(this.map.theme.weather, r.scene);
    this.mech = new Mechanics(this.sim, this.map);
    const [s, d, b] = this.map.theme.room;
    app.audio.setRoom(s, d, b, 0.3);
    const amb = this.map.theme.ambient;
    const name = 'amb_' + this.map.theme.id;
    app.audio.registerAbility(name, { kind: amb.kind, pitch: amb.pitch, dur: 6, seed: name.length * 77 });
    this.ambient = app.audio.loop2D(name, amb.vol, 'sfx');
    this.unsub = Settings.onChange(() => this.weather.applyQuality());
  }

  update(dt: number) {
    this.time += dt;
    for (const a of this.map.animators) a(dt, this.time);
    this.mech.update(dt);
    const cam = this.app.renderer.camera.position;
    this.weather.update(dt, cam, this.time, (p) => {
      const y = (this.sim.player?.pos.y ?? cam.y - 1.6) + 0.05;
      this.app.effects.add.spawn({ x: p.x, y, z: p.z, vx: (Math.random() - 0.5) * 1.5, vy: 1.5 + Math.random(), vz: (Math.random() - 0.5) * 1.5, life: 0.25, size0: 0.05, size1: 0.01, r: 0.8, g: 0.85, b: 0.9, a: 0.6, a1: 0, gravity: 10 });
    });
    // occasional lightning in the storm harbour
    if (this.map.theme.weather === 'rain') {
      this.lightningT -= dt;
      if (this.lightningT <= 0) {
        this.lightningT = 10 + Math.random() * 14;
        const r = this.app.renderer;
        const base = r.hemi.intensity;
        r.hemi.intensity = base * 4;
        setTimeout(() => (r.hemi.intensity = base * 1.5), 80);
        setTimeout(() => (r.hemi.intensity = base * 3), 160);
        setTimeout(() => (r.hemi.intensity = base), 300);
        this.app.audio.registerAbility('amb_thunder', { kind: 'thunder', pitch: 0.5, dur: 3.5, seed: 4 });
        setTimeout(() => this.app.audio.play('amb_thunder', 0.5, 0.8 + Math.random() * 0.3, 'sfx'), 600 + Math.random() * 1500);
      }
    }
  }

  dispose() {
    this.unsub();
    this.ambient?.stop(0.5);
    this.mech.dispose();
    this.weather.dispose();
    this.sim.dispose();
  }
}

export { THREE };
