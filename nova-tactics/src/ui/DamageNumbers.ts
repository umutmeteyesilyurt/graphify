import * as THREE from 'three';
import { Settings } from '../core/Settings';

interface Num {
  el: HTMLDivElement;
  pos: THREE.Vector3;
  age: number;
  vx: number;
}

/** Floating damage numbers projected from world space (toggleable in settings). */
export class DamageNumbers {
  private root: HTMLDivElement;
  private nums: Num[] = [];
  private v = new THREE.Vector3();

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'dmg-layer passthrough';
    parent.appendChild(this.root);
  }

  add(pos: THREE.Vector3, amount: number, zone: string, kill: boolean) {
    if (!Settings.p.damageNumbers || amount <= 0) return;
    const el = document.createElement('div');
    el.className = `dmg-num ${zone === 'head' ? 'head' : ''} ${kill ? 'kill' : ''}`;
    el.textContent = String(Math.round(amount));
    this.root.appendChild(el);
    this.nums.push({ el, pos: pos.clone(), age: 0, vx: (Math.random() - 0.5) * 40 });
    if (this.nums.length > 30) this.nums.shift()!.el.remove();
  }

  update(dt: number, camera: THREE.Camera) {
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i];
      n.age += dt;
      if (n.age > 1.1) {
        n.el.remove();
        this.nums.splice(i, 1);
        continue;
      }
      this.v.copy(n.pos).project(camera);
      if (this.v.z > 1) {
        n.el.style.display = 'none';
        continue;
      }
      n.el.style.display = 'block';
      const x = (this.v.x * 0.5 + 0.5) * w + n.vx * n.age;
      const y = (-this.v.y * 0.5 + 0.5) * h - n.age * 60;
      n.el.style.transform = `translate(${x}px, ${y}px) scale(${1 + Math.max(0, 0.3 - n.age)})`;
      n.el.style.opacity = String(Math.min(1, (1.1 - n.age) * 3));
    }
  }

  dispose() {
    this.root.remove();
  }
}
