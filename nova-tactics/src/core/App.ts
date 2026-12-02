import * as THREE from 'three';
import { Renderer } from '../render/Renderer';
import { Effects } from '../render/Effects';
import { Input } from './Input';
import { audio } from '../audio/Audio';
import { Settings } from './Settings';
import { CharacterModel } from '../agents/CharacterModel';

export interface Screen {
  enter(app: App): void;
  exit(): void;
  update(dt: number): void;
  /** Called after update, before render. */
  lateUpdate?(dt: number): void;
}

/** Top-level application: owns renderer, input, audio and the active screen. */
export class App {
  renderer: Renderer;
  input: Input;
  effects: Effects;
  audio = audio;
  ui: HTMLElement;
  screen: Screen | null = null;
  private last = performance.now();
  private acc = 0;
  fps = 60;
  private fpsAcc = 0;
  private fpsFrames = 0;
  frame = 0;
  paused = false;
  /** Fixed dt mode for automated tests. */
  fixedDt = 0;
  /** Skip GPU rendering (automated logic tests). */
  skipRender = false;

  constructor() {
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    this.ui = document.getElementById('ui')!;
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.effects = new Effects(this.renderer.scene);
    Settings.onChange(() => {
      this.renderer.applyGraphics(Settings.g);
      this.effects.applyQuality();
    });
    const unlock = () => {
      audio.init();
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    (window as any).__nova = this;
    (window as any).__THREE = THREE;
    (window as any).__setPreset = (p: 'low' | 'medium' | 'high' | 'ultra') => Settings.applyPreset(p);
    requestAnimationFrame(this.tick);
  }

  setScreen(s: Screen) {
    this.screen?.exit();
    this.screen = s;
    s.enter(this);
  }

  private tick = (now: number) => {
    requestAnimationFrame(this.tick);
    if (this.paused) {
      this.last = now;
      return;
    }
    let dt = (now - this.last) / 1000;
    const maxFps = Settings.g.maxFps;
    if (maxFps > 0) {
      this.acc += dt;
      this.last = now;
      if (this.acc < 1 / maxFps - 0.002) return;
      dt = this.acc;
      this.acc = 0;
    } else this.last = now;
    if (this.fixedDt > 0) dt = this.fixedDt;
    dt = Math.min(dt, 1 / 20);
    this.step(dt);
  };

  step(dt: number) {
    this.frame++;
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc > 0.5) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    if (this.screen) {
      CharacterModel.lodRef.copy((this.renderer.viewCamera ?? this.renderer.camera).position);
      this.screen.update(dt);
      this.screen.lateUpdate?.(dt);
    }
    this.effects.update(dt);
    this.renderer.update(dt);
    if (!this.skipRender) this.renderer.render(dt);
    this.input.endFrame();
  }
}
