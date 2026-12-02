import * as THREE from 'three';
import { Settings } from '../core/Settings';
import { impulseResponse, SR } from './Synth';
import { genAbility, genGun, hasSound, registerSound, render, type AbilitySoundSpec, type GunSoundSpec } from './SoundBank';

export interface Play3DOpts {
  volume?: number;
  rate?: number;
  ref?: number; // reference distance
  max?: number;
  occluded?: boolean;
  reverb?: number; // send amount
  bus?: 'sfx' | 'voice' | 'ui';
}

export interface LoopHandle {
  setPosition(p: THREE.Vector3): void;
  setVolume(v: number): void;
  setRate(r: number): void;
  stop(fade?: number): void;
}

type OcclusionFn = (from: THREE.Vector3, to: THREE.Vector3) => boolean;

/**
 * Web Audio engine. All buffers are synthesised procedurally (see SoundBank).
 * 3D sounds use HRTF panning so direction can be heard on headphones.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private ui!: GainNode;
  private voice!: GainNode;
  private music!: GainNode;
  private reverb!: ConvolverNode;
  private reverbIn!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private listenerPos = new THREE.Vector3();
  occlusion: OcclusionFn | null = null;
  private musicSrc: AudioBufferSourceNode | null = null;
  private musicGain: GainNode | null = null;
  private active = 0;
  maxVoices = 48;

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const ctx = this.ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.ui = ctx.createGain();
    this.voice = ctx.createGain();
    this.music = ctx.createGain();
    for (const g of [this.sfx, this.ui, this.voice, this.music]) g.connect(this.master);
    this.reverb = ctx.createConvolver();
    this.reverbIn = ctx.createGain();
    this.reverbIn.gain.value = 0.25;
    this.reverbIn.connect(this.reverb);
    this.reverb.connect(this.sfx);
    this.setRoom(1.6, 3, 0.5);
    this.applyVolumes();
    Settings.onChange(() => this.applyVolumes());
  }

  get ready() {
    return !!this.ctx;
  }

  applyVolumes() {
    if (!this.ctx) return;
    const a = Settings.a;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(a.master, t, 0.02);
    this.sfx.gain.setTargetAtTime(a.sfx, t, 0.02);
    this.ui.gain.setTargetAtTime(a.ui, t, 0.02);
    this.voice.gain.setTargetAtTime(a.voice, t, 0.02);
    this.music.gain.setTargetAtTime(a.music, t, 0.02);
  }

  /** Configure reverb impulse (per map: big open = long, indoors = short). */
  setRoom(seconds: number, decay: number, brightness: number, send = 0.25) {
    if (!this.ctx) return;
    const [L, R] = impulseResponse(seconds, decay, brightness);
    const buf = this.ctx.createBuffer(2, L.length, SR);
    buf.copyToChannel(L as Float32Array<ArrayBuffer>, 0);
    buf.copyToChannel(R as Float32Array<ArrayBuffer>, 1);
    this.reverb.buffer = buf;
    this.reverbIn.gain.value = send;
  }

  registerGun(id: string, spec: GunSoundSpec) {
    const name = 'gun_' + id;
    if (!hasSound(name)) registerSound(name, () => genGun(spec));
    return name;
  }

  registerAbility(name: string, spec: AbilitySoundSpec) {
    if (!hasSound(name)) registerSound(name, () => genAbility(spec));
    return name;
  }

  buffer(name: string): AudioBuffer | null {
    if (!this.ctx) return null;
    let b = this.buffers.get(name);
    if (b) return b;
    const r = render(name);
    if (!r) return null;
    b = this.ctx.createBuffer(1, r.length, SR);
    b.copyToChannel(r.data as Float32Array<ArrayBuffer>, 0);
    this.buffers.set(name, b);
    return b;
  }

  /** Pre-generate buffers to avoid hitches mid-game. */
  warm(names: string[]) {
    for (const n of names) this.buffer(n);
  }

  play(name: string, volume = 1, rate = 1, bus: 'sfx' | 'ui' | 'voice' | 'music' = 'ui'): AudioBufferSourceNode | null {
    if (!this.ctx) return null;
    const buf = this.buffer(name);
    if (!buf) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this[bus]);
    src.start();
    return src;
  }

  play3D(name: string, pos: THREE.Vector3, o: Play3DOpts = {}) {
    if (!this.ctx) return;
    const dist = pos.distanceTo(this.listenerPos);
    const max = o.max ?? 70;
    if (dist > max * 1.3) return;
    if (this.active > this.maxVoices) return;
    const buf = this.buffer(name);
    if (!buf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const pan = ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'inverse';
    pan.refDistance = o.ref ?? 2.5;
    pan.maxDistance = max;
    pan.rolloffFactor = 1.1;
    pan.positionX.value = pos.x;
    pan.positionY.value = pos.y;
    pan.positionZ.value = pos.z;
    const g = ctx.createGain();
    g.gain.value = o.volume ?? 1;
    const occluded = o.occluded ?? (this.occlusion ? this.occlusion(this.listenerPos, pos) : false);
    // distance + occlusion lowpass (far / behind walls = muffled)
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    const farCut = 18000 * Math.exp(-dist / 45);
    lp.frequency.value = Math.max(600, occluded ? Math.min(farCut, 1100) : farCut);
    if (occluded) g.gain.value *= 0.55;
    src.connect(lp);
    lp.connect(g);
    g.connect(pan);
    pan.connect(this[o.bus ?? 'sfx']);
    const send = o.reverb ?? 0.35;
    if (send > 0) {
      const sg = ctx.createGain();
      sg.gain.value = send * Math.min(1, 0.3 + dist / 30);
      g.connect(sg);
      sg.connect(this.reverbIn);
    }
    this.active++;
    src.onended = () => {
      this.active--;
      src.disconnect();
      pan.disconnect();
    };
    src.start();
  }

  loop3D(name: string, pos: THREE.Vector3, volume = 1, ref = 3): LoopHandle | null {
    if (!this.ctx) return null;
    const buf = this.buffer(name);
    if (!buf) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const pan = ctx.createPanner();
    pan.panningModel = 'HRTF';
    pan.distanceModel = 'inverse';
    pan.refDistance = ref;
    pan.maxDistance = 80;
    pan.positionX.value = pos.x;
    pan.positionY.value = pos.y;
    pan.positionZ.value = pos.z;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(pan);
    pan.connect(this.sfx);
    src.start();
    let stopped = false;
    return {
      setPosition: (p) => {
        const t = ctx.currentTime;
        pan.positionX.setTargetAtTime(p.x, t, 0.03);
        pan.positionY.setTargetAtTime(p.y, t, 0.03);
        pan.positionZ.setTargetAtTime(p.z, t, 0.03);
      },
      setVolume: (v) => g.gain.setTargetAtTime(v, ctx.currentTime, 0.05),
      setRate: (r) => src.playbackRate.setTargetAtTime(r, ctx.currentTime, 0.05),
      stop: (fade = 0.1) => {
        if (stopped) return;
        stopped = true;
        g.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
        src.stop(ctx.currentTime + fade + 0.05);
      },
    };
  }

  loop2D(name: string, volume = 1, bus: 'sfx' | 'ui' | 'music' = 'sfx'): LoopHandle | null {
    if (!this.ctx) return null;
    const buf = this.buffer(name);
    if (!buf) return null;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this[bus]);
    src.start();
    let stopped = false;
    return {
      setPosition: () => {},
      setVolume: (v) => g.gain.setTargetAtTime(v, ctx.currentTime, 0.05),
      setRate: (r) => src.playbackRate.setTargetAtTime(r, ctx.currentTime, 0.05),
      stop: (fade = 0.1) => {
        if (stopped) return;
        stopped = true;
        g.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
        src.stop(ctx.currentTime + fade + 0.05);
      },
    };
  }

  playMusic(name: string, volume = 1) {
    if (!this.ctx) return;
    this.stopMusic();
    const buf = this.buffer(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.8);
    src.connect(g);
    g.connect(this.music);
    src.start();
    this.musicSrc = src;
    this.musicGain = g;
  }

  stopMusic() {
    if (!this.ctx || !this.musicSrc || !this.musicGain) return;
    const t = this.ctx.currentTime;
    this.musicGain.gain.setTargetAtTime(0, t, 0.3);
    this.musicSrc.stop(t + 1.2);
    this.musicSrc = null;
    this.musicGain = null;
  }

  updateListener(pos: THREE.Vector3, forward: THREE.Vector3, up: THREE.Vector3) {
    this.listenerPos.copy(pos);
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(pos.x, t, 0.01);
      l.positionY.setTargetAtTime(pos.y, t, 0.01);
      l.positionZ.setTargetAtTime(pos.z, t, 0.01);
      l.forwardX.setTargetAtTime(forward.x, t, 0.01);
      l.forwardY.setTargetAtTime(forward.y, t, 0.01);
      l.forwardZ.setTargetAtTime(forward.z, t, 0.01);
      l.upX.setTargetAtTime(up.x, t, 0.01);
      l.upY.setTargetAtTime(up.y, t, 0.01);
      l.upZ.setTargetAtTime(up.z, t, 0.01);
    } else {
      (l as any).setPosition(pos.x, pos.y, pos.z);
      (l as any).setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }
  }

  /** Character voice line via the browser speech engine (no audio files). */
  speak(text: string, pitch = 1, rate = 1) {
    try {
      const synth = window.speechSynthesis;
      if (!synth) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const voices = synth.getVoices();
      const tr = voices.find((v) => v.lang?.toLowerCase().startsWith('tr'));
      if (tr) u.voice = tr;
      u.lang = 'tr-TR';
      u.pitch = pitch;
      u.rate = rate;
      u.volume = Settings.a.voice * Settings.a.master;
      synth.speak(u);
    } catch {
      /* speech unavailable */
    }
  }
}

export const audio = new AudioEngine();
