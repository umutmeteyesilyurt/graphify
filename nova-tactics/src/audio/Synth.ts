/**
 * Offline DSP toolkit: renders procedural sounds directly into Float32Arrays.
 * No sample files are used anywhere in the game.
 */
export const SR = 44100;

export class Buf {
  data: Float32Array;
  constructor(public seconds: number) {
    this.data = new Float32Array(Math.max(1, Math.floor(seconds * SR)));
  }
  get length() {
    return this.data.length;
  }
}

let seed = 12345;
export function srand(s: number) {
  seed = s >>> 0 || 1;
}
export function rnd(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return ((seed >>> 0) / 4294967296) * 2 - 1;
}

export type Env = (t: number) => number;
export const expDecay = (tau: number, attack = 0.0005): Env => (t) => (t < attack ? t / attack : Math.exp(-(t - attack) / tau));
export const adsr = (a: number, d: number, s: number, hold: number, r: number): Env => (t) => {
  if (t < a) return t / a;
  if (t < a + d) return 1 - (1 - s) * ((t - a) / d);
  if (t < a + d + hold) return s;
  const k = (t - a - d - hold) / r;
  return k >= 1 ? 0 : s * (1 - k);
};

/** Add white noise shaped by envelope. */
export function noise(b: Buf, env: Env, amp = 1, start = 0, dur = b.seconds) {
  const s0 = Math.floor(start * SR);
  const n = Math.min(b.length - s0, Math.floor(dur * SR));
  for (let i = 0; i < n; i++) b.data[s0 + i] += rnd() * env(i / SR) * amp;
}

export type Wave = 'sine' | 'saw' | 'square' | 'tri';
/** Oscillator with frequency function over time. */
export function osc(b: Buf, wave: Wave, freq: (t: number) => number, env: Env, amp = 1, start = 0, dur = b.seconds, phase0 = 0) {
  const s0 = Math.floor(start * SR);
  const n = Math.min(b.length - s0, Math.floor(dur * SR));
  let ph = phase0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += freq(t) / SR;
    const p = ph - Math.floor(ph);
    let v: number;
    switch (wave) {
      case 'sine': v = Math.sin(p * Math.PI * 2); break;
      case 'saw': v = p * 2 - 1; break;
      case 'square': v = p < 0.5 ? 1 : -1; break;
      default: v = 1 - 4 * Math.abs(p - 0.5); break;
    }
    b.data[s0 + i] += v * env(t) * amp;
  }
}

/** In-place RBJ biquad filter. */
export function biquad(data: Float32Array, type: 'lp' | 'hp' | 'bp' | 'peak', f: number, q = 0.707, gainDb = 0, from = 0, to = data.length) {
  const w0 = (2 * Math.PI * Math.min(f, SR * 0.49)) / SR;
  const cs = Math.cos(w0), sn = Math.sin(w0);
  const alpha = sn / (2 * q);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  const A = Math.pow(10, gainDb / 40);
  switch (type) {
    case 'lp': b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
    case 'hp': b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
    case 'bp': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break;
    default: b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A; break;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = from; i < to; i++) {
    const x = data[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    data[i] = y;
  }
}

/** Time-varying one-pole lowpass (for sweeps). */
export function sweepLP(data: Float32Array, cutoff: (t: number) => number) {
  let y = 0;
  for (let i = 0; i < data.length; i++) {
    const fc = cutoff(i / SR);
    const a = 1 - Math.exp((-2 * Math.PI * fc) / SR);
    y += a * (data[i] - y);
    data[i] = y;
  }
}

export function drive(data: Float32Array, amount: number) {
  const k = Math.tanh(amount);
  for (let i = 0; i < data.length; i++) data[i] = Math.tanh(data[i] * amount) / k;
}

/** Render a separate buffer and mix it in. */
export function mix(dst: Buf, src: Buf, gain = 1, at = 0) {
  const s0 = Math.floor(at * SR);
  const n = Math.min(src.length, dst.length - s0);
  for (let i = 0; i < n; i++) dst.data[s0 + i] += src.data[i] * gain;
}

/** Simple feedback delay echoes. */
export function echo(b: Buf, delay: number, feedback: number, wet: number, damp = 3000) {
  const d = Math.floor(delay * SR);
  const tmp = new Float32Array(b.length);
  let lp = 0;
  const a = 1 - Math.exp((-2 * Math.PI * damp) / SR);
  for (let i = 0; i < b.length; i++) {
    const delayed = i >= d ? tmp[i - d] : 0;
    lp += a * (delayed - lp);
    tmp[i] = b.data[i] + lp * feedback;
    b.data[i] += lp * wet;
  }
}

export function normalize(b: Buf, peak = 0.95) {
  let m = 0;
  for (let i = 0; i < b.length; i++) m = Math.max(m, Math.abs(b.data[i]));
  if (m > 0) {
    const k = peak / m;
    for (let i = 0; i < b.length; i++) b.data[i] *= k;
  }
}

export function fadeOut(b: Buf, dur = 0.02) {
  const n = Math.min(b.length, Math.floor(dur * SR));
  for (let i = 0; i < n; i++) b.data[b.length - 1 - i] *= i / n;
}

/** Algorithmic room impulse response for the convolution reverb bus. */
export function impulseResponse(seconds: number, decay: number, brightness = 0.5): [Float32Array, Float32Array] {
  const n = Math.floor(seconds * SR);
  const L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const e = Math.pow(1 - t / seconds, decay) * (t < 0.004 ? 0 : 1);
    L[i] = rnd() * e;
    R[i] = rnd() * e;
  }
  biquad(L, 'lp', 2000 + brightness * 8000);
  biquad(R, 'lp', 2000 + brightness * 8000);
  return [L, R];
}
