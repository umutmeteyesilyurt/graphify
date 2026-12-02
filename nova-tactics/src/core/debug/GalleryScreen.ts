import * as THREE from 'three';
import type { App, Screen } from '../App';
import { WEAPONS } from '../../weapons/WeaponDefs';
import { buildKnifeModel, buildWeaponModel } from '../../weapons/WeaponModels';
import { stdMat } from '../../render/Materials';

/** Developer gallery: all weapon models laid out for visual inspection (#gallery). */
export class GalleryScreen implements Screen {
  private app!: App;
  private group = new THREE.Group();
  skin = 0;
  enter(app: App) {
    this.app = app;
    const r = app.renderer;
    r.setLighting({
      sky: { top: 0x1b2433, horizon: 0x3a4a60, bottom: 0x111111, sunDir: new THREE.Vector3(0.3, 0.8, 0.5), sunColor: 0xffffff, sunSize: 0, stars: 0, clouds: 0, cloudColor: 0xffffff },
      sunIntensity: 2.6, hemiSky: 0xbfd0ff, hemiGround: 0x303030, hemiIntensity: 0.8, envIntensity: 1, fogColor: 0, fogDensity: 0, exposure: 1.1,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), stdMat({ tex: 'gridFloor', repeat: 2, color: 0x445566 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.build();
    r.scene.add(this.group);
    r.camera.position.set(0, 3.2, 3.6);
    r.camera.lookAt(0, 0.6, 0);
    r.setFov(70);
  }
  build() {
    for (const c of [...this.group.children]) if ((c as any).isGroup) this.group.remove(c);
    const list = WEAPONS;
    list.forEach((w, i) => {
      const m = w.category === 'melee' ? buildKnifeModel(i % 10, 0x55ffee, true) : buildWeaponModel(w.model, this.skin, false);
      const col = i % 3, row = Math.floor(i / 3);
      m.group.position.set((col - 1) * 1.45, 0.4, -row * 0.55 + 1.2);
      m.group.rotation.y = Math.PI / 2;
      m.group.scale.setScalar(1.3);
      m.group.traverse((o) => { o.castShadow = true; });
      this.group.add(m.group);
    });
  }
  exit() {
    this.app.renderer.scene.remove(this.group);
  }
  update() {}
}
