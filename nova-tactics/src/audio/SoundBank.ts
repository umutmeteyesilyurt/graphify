import { Buf, SR, adsr, biquad, drive, echo, expDecay, fadeOut, mix, noise, normalize, osc, rnd, srand, sweepLP } from './Synth';
import type { SurfaceType } from '../core/types';

/** Parameters describing a procedurally synthesised gunshot. */
export interface GunSoundSpec {
  body: number; // thump base frequency (Hz)
  crack: number; // 0..1 supersonic crack amount
  boom: number; // 0..1 low boom
  tail: number; // reflection tail length (s)
  mech: number; // 0..1 mechanical click/bolt
  pitch: number; // overall brightness multiplier
  suppressed?: boolean;
  energy?: boolean; // sci-fi zap layer
  pellets?: boolean; // shotgun spread rattle
  seed: number;
}

type Recipe = () => Buf;
const recipes = new Map<string, Recipe>();
export function registerSound(name: string, r: Recipe) {
  recipes.set(name, r);
}
export function hasSound(name: string) {
  return recipes.has(name);
}

export function genGun(spec: GunSoundSpec): Buf {
  srand(spec.seed);
  const len = Math.max(0.35, spec.tail + 0.25);
  const b = new Buf(len);
  const p = spec.pitch;
  if (!spec.suppressed) {
    // supersonic crack
    const c = new Buf(0.05);
    noise(c, expDecay(0.006), 1.0);
    biquad(c.data, 'hp', 1800 * p);
    biquad(c.data, 'peak', 4500 * p, 1.2, 6);
    mix(b, c, 0.9 * spec.crack);
    // body blast
    const body = new Buf(0.3);
    noise(body, expDecay(0.035 + spec.boom * 0.03), 1.0);
    biquad(body.data, 'lp', 1400 * p + 600);
    biquad(body.data, 'peak', spec.body * 3, 1.0, 5);
    drive(body.data, 2.5);
    mix(b, body, 0.85);
    // low thump
    const th = new Buf(0.35);
    osc(th, 'sine', (t) => spec.body * (1 + 2.5 * Math.exp(-t * 60)), expDecay(0.05 + spec.boom * 0.09), 1.0);
    drive(th.data, 1.8);
    mix(b, th, 0.75 + spec.boom * 0.4);
    // tail / outdoor slap
    const tail = new Buf(spec.tail + 0.1);
    noise(tail, (t) => (t < 0.02 ? t / 0.02 : Math.exp(-(t - 0.02) / (spec.tail * 0.35))), 0.35);
    biquad(tail.data, 'lp', 900 * p);
    biquad(tail.data, 'lp', 1400 * p);
    echo(tail, 0.09, 0.35, 0.4, 1500);
    mix(b, tail, 0.6, 0.012);
  } else {
    // suppressed: soft pfft + click
    const s = new Buf(0.2);
    noise(s, expDecay(0.025), 1);
    biquad(s.data, 'bp', 900 * p, 0.9);
    biquad(s.data, 'lp', 2400);
    mix(b, s, 1.0);
    const th = new Buf(0.15);
    osc(th, 'sine', (t) => spec.body * (1 + Math.exp(-t * 80)), expDecay(0.03), 0.6);
    mix(b, th, 0.7);
    const tail = new Buf(0.3);
    noise(tail, expDecay(0.08), 0.12);
    biquad(tail.data, 'lp', 700);
    mix(b, tail, 0.5, 0.01);
  }
  if (spec.mech > 0) {
    const m = new Buf(0.08);
    noise(m, expDecay(0.004), 1);
    biquad(m.data, 'bp', 3200, 4);
    mix(b, m, 0.35 * spec.mech, 0.035);
    const m2 = new Buf(0.05);
    noise(m2, expDecay(0.003), 1);
    biquad(m2.data, 'bp', 2100, 5);
    mix(b, m2, 0.25 * spec.mech, 0.07);
  }
  if (spec.energy) {
    const z = new Buf(0.25);
    osc(z, 'saw', (t) => 1800 * Math.exp(-t * 18) + 120, expDecay(0.05), 0.4);
    biquad(z.data, 'lp', 5000);
    mix(b, z, 0.5);
  }
  if (spec.pellets) {
    for (let i = 0; i < 6; i++) {
      const r = new Buf(0.03);
      noise(r, expDecay(0.004), 1);
      biquad(r.data, 'hp', 2500);
      mix(b, r, 0.15, 0.01 + Math.abs(rnd()) * 0.04);
    }
  }
  biquad(b.data, 'hp', 35);
  fadeOut(b, 0.05);
  normalize(b, 0.95);
  return b;
}

// ----------------------------------------------------------------- footsteps
const STEP: Record<SurfaceType, (b: Buf) => void> = {
  concrete: (b) => {
    noise(b, expDecay(0.012), 0.8);
    biquad(b.data, 'lp', 2600);
    biquad(b.data, 'peak', 180, 1.2, 8);
    osc(b, 'sine', (t) => 90 - t * 200, expDecay(0.02), 0.4);
  },
  tile: (b) => {
    noise(b, expDecay(0.008), 0.9);
    biquad(b.data, 'bp', 2400, 1.5);
    osc(b, 'sine', () => 140, expDecay(0.015), 0.3);
  },
  metal: (b) => {
    noise(b, expDecay(0.01), 0.7);
    biquad(b.data, 'lp', 4000);
    const r = new Buf(b.seconds);
    noise(r, expDecay(0.09), 0.6);
    biquad(r.data, 'bp', 1150 + rnd() * 200, 18);
    biquad(r.data, 'bp', 2300, 10);
    mix(b, r, 2.5);
    osc(b, 'sine', () => 420 + rnd() * 30, expDecay(0.06), 0.15);
  },
  wood: (b) => {
    noise(b, expDecay(0.02), 0.8);
    biquad(b.data, 'lp', 1500);
    biquad(b.data, 'peak', 240, 3, 12);
    osc(b, 'sine', () => 120, expDecay(0.04), 0.3);
  },
  snow: (b) => {
    for (let i = 0; i < 9; i++) noise(b, expDecay(0.006), 0.5, 0.005 + i * 0.012, 0.03);
    biquad(b.data, 'bp', 1800, 0.8);
    biquad(b.data, 'lp', 5000);
  },
  sand: (b) => {
    noise(b, adsr(0.01, 0.04, 0.3, 0.02, 0.05), 0.6);
    biquad(b.data, 'bp', 3000, 0.6);
  },
  glass: (b) => {
    noise(b, expDecay(0.008), 0.7);
    biquad(b.data, 'hp', 3000);
    osc(b, 'sine', () => 3200, expDecay(0.05), 0.08);
  },
  water: (b) => {
    noise(b, adsr(0.005, 0.06, 0.3, 0.03, 0.08), 0.8);
    sweepLP(b.data, (t) => 4000 - t * 20000);
    biquad(b.data, 'hp', 400);
  },
  fabric: (b) => {
    noise(b, expDecay(0.03), 0.4);
    biquad(b.data, 'lp', 900);
  },
  energy: (b) => {
    noise(b, expDecay(0.01), 0.5);
    biquad(b.data, 'lp', 3000);
    osc(b, 'sine', (t) => 600 - t * 2000, expDecay(0.03), 0.25);
  },
  flesh: (b) => {
    noise(b, expDecay(0.02), 0.4);
    biquad(b.data, 'lp', 600);
  },
};

for (const s of Object.keys(STEP) as SurfaceType[]) {
  for (let v = 0; v < 4; v++) {
    registerSound(`step_${s}_${v}`, () => {
      srand(1000 + v * 31 + s.length * 7);
      const b = new Buf(0.25);
      STEP[s](b);
      fadeOut(b, 0.03);
      normalize(b, 0.8);
      return b;
    });
  }
}

// --------------------------------------------------------------- generic fx
registerSound('land', () => {
  const b = new Buf(0.3);
  noise(b, expDecay(0.03), 1);
  biquad(b.data, 'lp', 700);
  osc(b, 'sine', (t) => 80 - t * 100, expDecay(0.06), 0.8);
  normalize(b, 0.8);
  return b;
});
registerSound('jump', () => {
  const b = new Buf(0.2);
  noise(b, adsr(0.01, 0.05, 0.2, 0.02, 0.06), 0.6);
  biquad(b.data, 'bp', 600, 0.8);
  normalize(b, 0.4);
  return b;
});
registerSound('cloth', () => {
  const b = new Buf(0.3);
  noise(b, adsr(0.05, 0.1, 0.4, 0.05, 0.1), 0.5);
  biquad(b.data, 'bp', 1200, 0.6);
  normalize(b, 0.4);
  return b;
});
const impactSurf = (name: string, f: number, q: number, ring: number) =>
  registerSound(name, () => {
    srand(name.length * 17);
    const b = new Buf(0.25);
    noise(b, expDecay(0.01), 1);
    biquad(b.data, 'bp', f, q);
    if (ring) osc(b, 'sine', () => f * 0.7, expDecay(ring), 0.3);
    normalize(b, 0.7);
    return b;
  });
impactSurf('impact_concrete', 1800, 1, 0);
impactSurf('impact_metal', 2600, 3, 0.08);
impactSurf('impact_wood', 700, 2, 0.02);
impactSurf('impact_soft', 900, 0.7, 0);
impactSurf('impact_glass', 4200, 2, 0.05);
registerSound('ricochet', () => {
  srand(9);
  const b = new Buf(0.4);
  osc(b, 'sine', (t) => 3200 - t * 4500 + Math.sin(t * 90) * 200, expDecay(0.12), 0.5);
  noise(b, expDecay(0.01), 0.3);
  biquad(b.data, 'hp', 800);
  normalize(b, 0.5);
  return b;
});
registerSound('flyby', () => {
  srand(10);
  const b = new Buf(0.25);
  noise(b, (t) => Math.sin(Math.min(1, t / 0.25) * Math.PI) ** 2, 1);
  biquad(b.data, 'bp', 2400, 1.5);
  normalize(b, 0.5);
  return b;
});
registerSound('hit_body', () => {
  srand(11);
  const b = new Buf(0.15);
  noise(b, expDecay(0.015), 0.8);
  biquad(b.data, 'lp', 1200);
  osc(b, 'sine', (t) => 220 - t * 600, expDecay(0.03), 0.6);
  normalize(b, 0.7);
  return b;
});
registerSound('hit_head', () => {
  srand(12);
  const b = new Buf(0.4);
  osc(b, 'sine', () => 1760, expDecay(0.12), 0.5);
  osc(b, 'sine', () => 2637, expDecay(0.09), 0.3);
  noise(b, expDecay(0.008), 0.4);
  biquad(b.data, 'hp', 600);
  normalize(b, 0.7);
  return b;
});
registerSound('hit_armor', () => {
  srand(13);
  const b = new Buf(0.2);
  noise(b, expDecay(0.01), 0.8);
  biquad(b.data, 'bp', 3000, 3);
  osc(b, 'sine', () => 1300, expDecay(0.04), 0.2);
  normalize(b, 0.6);
  return b;
});
registerSound('kill', () => {
  const b = new Buf(0.5);
  osc(b, 'tri', () => 880, expDecay(0.1), 0.4, 0, 0.2);
  osc(b, 'tri', () => 1320, expDecay(0.15), 0.4, 0.07, 0.3);
  normalize(b, 0.6);
  return b;
});
registerSound('kill_head', () => {
  const b = new Buf(0.6);
  osc(b, 'tri', () => 990, expDecay(0.1), 0.4, 0, 0.2);
  osc(b, 'tri', () => 1480, expDecay(0.12), 0.4, 0.06, 0.25);
  osc(b, 'sine', () => 1980, expDecay(0.2), 0.35, 0.12, 0.4);
  normalize(b, 0.65);
  return b;
});
registerSound('death', () => {
  const b = new Buf(1.2);
  osc(b, 'sine', (t) => 300 - t * 200, expDecay(0.4), 0.5);
  osc(b, 'sine', (t) => 200 - t * 120, expDecay(0.5), 0.4);
  noise(b, expDecay(0.2), 0.2);
  biquad(b.data, 'lp', 1500);
  normalize(b, 0.6);
  return b;
});
registerSound('dry_fire', () => {
  const b = new Buf(0.1);
  noise(b, expDecay(0.004), 1);
  biquad(b.data, 'bp', 2800, 4);
  normalize(b, 0.5);
  return b;
});
const mechSound = (name: string, clicks: Array<[number, number, number]>, dur: number) =>
  registerSound(name, () => {
    srand(name.length * 31);
    const b = new Buf(dur);
    for (const [at, f, a] of clicks) {
      const c = new Buf(0.06);
      noise(c, expDecay(0.006), 1);
      biquad(c.data, 'bp', f, 3);
      mix(b, c, a, at);
    }
    normalize(b, 0.55);
    return b;
  });
mechSound('mag_out', [[0, 1800, 1], [0.04, 900, 0.6]], 0.3);
mechSound('mag_in', [[0, 1400, 1], [0.05, 2600, 0.8], [0.09, 700, 0.5]], 0.3);
mechSound('bolt', [[0, 2200, 1], [0.08, 1600, 1], [0.12, 3000, 0.6]], 0.3);
mechSound('pump', [[0, 900, 1], [0.12, 1300, 1]], 0.35);
mechSound('shell_in', [[0, 2400, 0.8], [0.03, 1200, 0.5]], 0.15);
mechSound('equip', [[0, 1500, 0.7], [0.1, 2500, 0.5], [0.18, 1100, 0.4]], 0.3);
mechSound('inspect', [[0, 1200, 0.4], [0.3, 1600, 0.3]], 0.6);
registerSound('knife_swing', () => {
  const b = new Buf(0.3);
  noise(b, (t) => Math.sin(Math.min(1, t / 0.22) * Math.PI) ** 2, 0.8);
  sweepLP(b.data, (t) => 800 + t * 9000);
  biquad(b.data, 'hp', 500);
  normalize(b, 0.6);
  return b;
});
registerSound('knife_hit', () => {
  const b = new Buf(0.3);
  noise(b, expDecay(0.02), 1);
  biquad(b.data, 'lp', 1500);
  osc(b, 'sine', () => 2500, expDecay(0.06), 0.2);
  normalize(b, 0.7);
  return b;
});
registerSound('shell_casing', () => {
  srand(14);
  const b = new Buf(0.35);
  for (let i = 0; i < 3; i++) {
    const c = new Buf(0.12);
    osc(c, 'sine', () => 4200 + i * 400, expDecay(0.02), 0.3);
    osc(c, 'sine', () => 6100 + i * 300, expDecay(0.015), 0.2);
    mix(b, c, 1 / (i + 1), i * 0.08);
  }
  normalize(b, 0.3);
  return b;
});

// ------------------------------------------------------------------ explosions & spike
registerSound('explosion', () => {
  srand(20);
  const b = new Buf(2.5);
  noise(b, expDecay(0.35), 1);
  sweepLP(b.data, (t) => 2500 * Math.exp(-t * 3) + 120);
  osc(b, 'sine', (t) => 55 + 60 * Math.exp(-t * 6), expDecay(0.5), 1.2);
  drive(b.data, 2);
  echo(b, 0.18, 0.4, 0.35, 900);
  normalize(b, 0.95);
  return b;
});
registerSound('spike_explosion', () => {
  srand(21);
  const b = new Buf(5);
  // charge-up implosion
  const pre = new Buf(0.6);
  osc(pre, 'saw', (t) => 80 + t * 1500, (t) => t / 0.6, 0.4);
  biquad(pre.data, 'lp', 3000);
  mix(b, pre, 0.6);
  const boom = new Buf(4.4);
  noise(boom, expDecay(0.8), 1);
  sweepLP(boom.data, (t) => 3000 * Math.exp(-t * 2) + 80);
  osc(boom, 'sine', (t) => 40 + 50 * Math.exp(-t * 3), expDecay(1.2), 1.5);
  drive(boom.data, 2.5);
  echo(boom, 0.25, 0.5, 0.5, 700);
  mix(b, boom, 1, 0.6);
  normalize(b, 0.98);
  return b;
});
registerSound('spike_beep', () => {
  const b = new Buf(0.12);
  osc(b, 'sine', () => 2093, adsr(0.002, 0.02, 0.6, 0.04, 0.04), 0.6);
  osc(b, 'sine', () => 4186, adsr(0.002, 0.02, 0.3, 0.04, 0.04), 0.2);
  normalize(b, 0.7);
  return b;
});
registerSound('spike_plant_loop', () => {
  const b = new Buf(4);
  for (let i = 0; i < 16; i++) osc(b, 'square', () => 600 + i * 40, adsr(0.005, 0.03, 0.3, 0.05, 0.05), 0.12, i * 0.25, 0.15);
  osc(b, 'sine', (t) => 120 + t * 30, (t) => Math.min(1, t), 0.2);
  biquad(b.data, 'lp', 3000);
  normalize(b, 0.6);
  return b;
});
registerSound('spike_planted', () => {
  const b = new Buf(1.6);
  osc(b, 'saw', (t) => 200 + t * 400, expDecay(0.4), 0.4);
  osc(b, 'sine', () => 880, adsr(0.01, 0.1, 0.6, 0.6, 0.6), 0.4, 0.2);
  osc(b, 'sine', () => 1320, adsr(0.01, 0.1, 0.6, 0.6, 0.6), 0.3, 0.35);
  biquad(b.data, 'lp', 4000);
  normalize(b, 0.8);
  return b;
});
registerSound('spike_defuse_loop', () => {
  const b = new Buf(7.5);
  for (let i = 0; i < 30; i++) {
    const c = new Buf(0.1);
    noise(c, expDecay(0.01), 1);
    biquad(c.data, 'bp', 1500 + (i % 3) * 700, 6);
    mix(b, c, 0.4, i * 0.25);
  }
  osc(b, 'sine', (t) => 300 + Math.sin(t * 4) * 20, (t) => Math.min(1, t * 2) * 0.5, 0.25);
  normalize(b, 0.6);
  return b;
});
registerSound('spike_defused', () => {
  const b = new Buf(1.2);
  osc(b, 'sine', (t) => 1200 - t * 900, expDecay(0.4), 0.5);
  osc(b, 'tri', () => 600, expDecay(0.3), 0.3, 0.1);
  normalize(b, 0.7);
  return b;
});
registerSound('spike_half', () => {
  const b = new Buf(0.4);
  osc(b, 'sine', () => 1400, expDecay(0.1), 0.5);
  osc(b, 'sine', () => 1870, expDecay(0.1), 0.4, 0.1);
  normalize(b, 0.6);
  return b;
});

// ------------------------------------------------------------------ UI
registerSound('ui_hover', () => {
  const b = new Buf(0.06);
  osc(b, 'sine', () => 2200, expDecay(0.012), 0.4);
  normalize(b, 0.3);
  return b;
});
registerSound('ui_click', () => {
  const b = new Buf(0.12);
  osc(b, 'sine', (t) => 1400 - t * 4000, expDecay(0.02), 0.6);
  noise(b, expDecay(0.003), 0.2);
  normalize(b, 0.5);
  return b;
});
registerSound('ui_back', () => {
  const b = new Buf(0.15);
  osc(b, 'sine', (t) => 900 - t * 2000, expDecay(0.03), 0.6);
  normalize(b, 0.45);
  return b;
});
registerSound('ui_buy', () => {
  const b = new Buf(0.3);
  osc(b, 'tri', () => 1046, expDecay(0.05), 0.5, 0, 0.1);
  osc(b, 'tri', () => 1568, expDecay(0.08), 0.5, 0.06, 0.2);
  noise(b, expDecay(0.01), 0.1, 0.06);
  normalize(b, 0.55);
  return b;
});
registerSound('ui_error', () => {
  const b = new Buf(0.25);
  osc(b, 'square', () => 180, adsr(0.005, 0.05, 0.6, 0.08, 0.05), 0.4);
  biquad(b.data, 'lp', 1500);
  normalize(b, 0.45);
  return b;
});
registerSound('ui_select', () => {
  const b = new Buf(0.6);
  osc(b, 'sine', () => 523, expDecay(0.2), 0.4);
  osc(b, 'sine', () => 784, expDecay(0.2), 0.35, 0.05);
  osc(b, 'sine', () => 1046, expDecay(0.3), 0.3, 0.1);
  normalize(b, 0.55);
  return b;
});
registerSound('ui_lockin', () => {
  const b = new Buf(1.2);
  osc(b, 'saw', (t) => 100 + t * 300, expDecay(0.3), 0.3);
  biquad(b.data, 'lp', 2000);
  osc(b, 'sine', () => 659, expDecay(0.4), 0.4, 0.1);
  osc(b, 'sine', () => 988, expDecay(0.5), 0.35, 0.18);
  noise(b, expDecay(0.05), 0.15, 0.1);
  normalize(b, 0.7);
  return b;
});
registerSound('round_start', () => {
  const b = new Buf(1.5);
  osc(b, 'saw', () => 220, adsr(0.02, 0.2, 0.5, 0.5, 0.6), 0.25);
  osc(b, 'saw', () => 330, adsr(0.02, 0.2, 0.5, 0.5, 0.6), 0.2);
  osc(b, 'sine', () => 110, adsr(0.02, 0.3, 0.6, 0.4, 0.6), 0.5);
  biquad(b.data, 'lp', 2200);
  normalize(b, 0.6);
  return b;
});
registerSound('round_win', () => {
  const b = new Buf(2.0);
  const notes = [523, 659, 784, 1046];
  notes.forEach((f, i) => osc(b, 'tri', () => f, adsr(0.01, 0.2, 0.5, 0.6, 0.8), 0.3, i * 0.12));
  osc(b, 'sine', () => 130, adsr(0.05, 0.3, 0.6, 0.8, 0.6), 0.4);
  normalize(b, 0.65);
  return b;
});
registerSound('round_lose', () => {
  const b = new Buf(2.0);
  const notes = [440, 415, 349, 330];
  notes.forEach((f, i) => osc(b, 'tri', () => f, adsr(0.01, 0.2, 0.5, 0.5, 0.8), 0.3, i * 0.15));
  osc(b, 'sine', () => 110, adsr(0.05, 0.3, 0.6, 0.8, 0.6), 0.4);
  biquad(b.data, 'lp', 2500);
  normalize(b, 0.6);
  return b;
});
registerSound('barrier_down', () => {
  const b = new Buf(1.2);
  osc(b, 'saw', (t) => 400 - t * 300, expDecay(0.3), 0.3);
  noise(b, expDecay(0.2), 0.3);
  sweepLP(b.data, (t) => 4000 - t * 3000);
  normalize(b, 0.6);
  return b;
});
registerSound('ult_ready', () => {
  const b = new Buf(1.0);
  [660, 880, 1320].forEach((f, i) => osc(b, 'sine', () => f, expDecay(0.3), 0.3, i * 0.08));
  normalize(b, 0.6);
  return b;
});
registerSound('ult_point', () => {
  const b = new Buf(0.4);
  osc(b, 'sine', () => 1200, expDecay(0.1), 0.4);
  osc(b, 'sine', () => 1800, expDecay(0.1), 0.3, 0.05);
  normalize(b, 0.4);
  return b;
});
registerSound('heartbeat', () => {
  const b = new Buf(0.8);
  osc(b, 'sine', () => 55, expDecay(0.05), 1, 0, 0.2);
  osc(b, 'sine', () => 50, expDecay(0.06), 0.8, 0.18, 0.2);
  biquad(b.data, 'lp', 200);
  normalize(b, 0.7);
  return b;
});
registerSound('pickup', () => {
  const b = new Buf(0.25);
  osc(b, 'sine', () => 900, expDecay(0.05), 0.4);
  noise(b, expDecay(0.01), 0.3);
  biquad(b.data, 'bp', 2000, 1);
  normalize(b, 0.5);
  return b;
});
registerSound('scope_in', () => {
  const b = new Buf(0.2);
  noise(b, expDecay(0.03), 0.5);
  biquad(b.data, 'bp', 1600, 2);
  osc(b, 'sine', (t) => 400 + t * 800, expDecay(0.05), 0.2);
  normalize(b, 0.4);
  return b;
});
registerSound('teleport', () => {
  const b = new Buf(0.9);
  osc(b, 'sine', (t) => 200 + t * 2400, expDecay(0.3), 0.5);
  osc(b, 'sine', (t) => 300 + t * 3600, expDecay(0.25), 0.3);
  noise(b, expDecay(0.2), 0.2);
  biquad(b.data, 'bp', 2000, 0.6);
  normalize(b, 0.7);
  return b;
});
registerSound('door', () => {
  const b = new Buf(1.4);
  osc(b, 'saw', () => 60, adsr(0.05, 0.2, 0.7, 0.8, 0.3), 0.4);
  noise(b, adsr(0.05, 0.2, 0.5, 0.8, 0.3), 0.3);
  biquad(b.data, 'lp', 600);
  const clunk = new Buf(0.3);
  noise(clunk, expDecay(0.04), 1);
  biquad(clunk.data, 'lp', 800);
  mix(b, clunk, 0.8, 1.05);
  normalize(b, 0.7);
  return b;
});

// ------------------------------------------------------------- ability recipes
export type AbilitySoundKind =
  | 'whoosh' | 'zap' | 'boom' | 'pop' | 'hiss' | 'shimmer' | 'deploy' | 'pulse' | 'drone' | 'heal'
  | 'ice' | 'fire' | 'thunder' | 'alarm' | 'wind' | 'void' | 'chime' | 'gong' | 'electric' | 'sonar' | 'crystal';

export interface AbilitySoundSpec {
  kind: AbilitySoundKind;
  pitch: number; // multiplier
  dur: number;
  seed: number;
}

export function genAbility(s: AbilitySoundSpec): Buf {
  srand(s.seed);
  const b = new Buf(s.dur);
  const p = s.pitch;
  const D = s.dur;
  switch (s.kind) {
    case 'whoosh':
      noise(b, (t) => Math.sin(Math.min(1, t / D) * Math.PI) ** 1.5, 1);
      sweepLP(b.data, (t) => 400 * p + (t / D) * 6000 * p);
      biquad(b.data, 'hp', 200);
      break;
    case 'zap':
      osc(b, 'saw', (t) => 2400 * p * Math.exp(-t * 10) + 200 * p, expDecay(D * 0.4), 0.6);
      noise(b, expDecay(D * 0.15), 0.4);
      biquad(b.data, 'bp', 2200 * p, 0.7);
      drive(b.data, 3);
      break;
    case 'boom':
      noise(b, expDecay(D * 0.3), 1);
      sweepLP(b.data, (t) => 3000 * p * Math.exp(-t * 4) + 100);
      osc(b, 'sine', (t) => 60 * p + 80 * Math.exp(-t * 8), expDecay(D * 0.35), 1);
      drive(b.data, 2);
      break;
    case 'pop':
      osc(b, 'sine', (t) => 900 * p * Math.exp(-t * 20) + 300, expDecay(0.04), 1);
      noise(b, expDecay(0.02), 0.7);
      biquad(b.data, 'hp', 300);
      {
        const ring = new Buf(D);
        osc(ring, 'sine', () => 3000 * p, expDecay(D * 0.4), 0.25);
        osc(ring, 'sine', () => 4500 * p, expDecay(D * 0.3), 0.15);
        mix(b, ring, 1, 0.02);
      }
      break;
    case 'hiss':
      noise(b, adsr(0.05, 0.2, 0.6, D - 0.6, 0.35), 0.8);
      biquad(b.data, 'bp', 2500 * p, 0.5);
      biquad(b.data, 'lp', 6000);
      break;
    case 'shimmer':
      for (let i = 0; i < 6; i++) osc(b, 'sine', () => 800 * p * (1 + i * 0.5) + Math.sin(i) * 20, expDecay(D * 0.4), 0.2, i * 0.03);
      noise(b, expDecay(D * 0.2), 0.1);
      biquad(b.data, 'hp', 500);
      break;
    case 'deploy':
      for (let i = 0; i < 3; i++) {
        const c = new Buf(0.1);
        noise(c, expDecay(0.01), 1);
        biquad(c.data, 'bp', 1500 * p + i * 400, 3);
        mix(b, c, 0.7, i * 0.07);
      }
      osc(b, 'square', (t) => 300 * p + t * 600, adsr(0.01, 0.05, 0.4, D * 0.3, 0.1), 0.15, 0.15);
      biquad(b.data, 'lp', 4000);
      break;
    case 'pulse':
      osc(b, 'sine', (t) => 180 * p + Math.sin(t * 30) * 20, expDecay(D * 0.35), 0.8);
      osc(b, 'sine', (t) => 720 * p - t * 300, expDecay(D * 0.2), 0.3);
      noise(b, expDecay(D * 0.15), 0.2);
      biquad(b.data, 'lp', 3000);
      break;
    case 'drone':
      osc(b, 'saw', (t) => 140 * p + Math.sin(t * 40) * 6, adsr(0.05, 0.1, 0.8, D - 0.3, 0.15), 0.3);
      osc(b, 'saw', (t) => 141.5 * p + Math.sin(t * 41) * 6, adsr(0.05, 0.1, 0.8, D - 0.3, 0.15), 0.3);
      noise(b, adsr(0.05, 0.1, 0.5, D - 0.3, 0.15), 0.15);
      biquad(b.data, 'lp', 1800 * p);
      break;
    case 'heal':
      [1, 1.25, 1.5, 2].forEach((m, i) => osc(b, 'sine', () => 440 * p * m, adsr(0.02, 0.2, 0.5, D * 0.3, D * 0.3), 0.25, i * 0.08));
      noise(b, adsr(0.1, 0.2, 0.3, D * 0.3, 0.2), 0.05);
      biquad(b.data, 'hp', 300);
      break;
    case 'ice':
      for (let i = 0; i < 10; i++) {
        const c = new Buf(0.2);
        osc(c, 'sine', () => (2500 + Math.abs(rnd()) * 3000) * p, expDecay(0.05), 0.3);
        mix(b, c, 0.6, Math.abs(rnd()) * D * 0.6);
      }
      noise(b, expDecay(D * 0.3), 0.4);
      biquad(b.data, 'hp', 1500);
      break;
    case 'fire':
      noise(b, adsr(0.05, 0.1, 0.7, D - 0.4, 0.25), 1);
      biquad(b.data, 'lp', 1500 * p);
      for (let i = 0; i < 20; i++) {
        const c = new Buf(0.03);
        noise(c, expDecay(0.004), 1);
        biquad(c.data, 'bp', 2500, 2);
        mix(b, c, 0.3, Math.abs(rnd()) * (D - 0.05));
      }
      break;
    case 'thunder':
      noise(b, expDecay(D * 0.25), 1);
      sweepLP(b.data, (t) => 5000 * p * Math.exp(-t * 6) + 150);
      osc(b, 'saw', (t) => 90 * p * Math.exp(-t * 3) + 30, expDecay(D * 0.3), 0.5);
      drive(b.data, 3);
      break;
    case 'alarm':
      for (let i = 0; i < Math.floor(D / 0.2); i++) osc(b, 'square', () => (i % 2 ? 1400 : 1000) * p, adsr(0.005, 0.03, 0.6, 0.1, 0.03), 0.2, i * 0.2, 0.18);
      biquad(b.data, 'lp', 4000);
      break;
    case 'wind':
      noise(b, adsr(0.2, 0.3, 0.7, D - 0.8, 0.3), 1);
      sweepLP(b.data, (t) => 500 * p + Math.sin(t * 3) * 300 + 400);
      biquad(b.data, 'hp', 150);
      break;
    case 'void':
      osc(b, 'sine', (t) => 70 * p - t * 20, adsr(0.1, 0.3, 0.8, D - 0.7, 0.3), 0.7);
      osc(b, 'saw', (t) => 35 * p, adsr(0.1, 0.3, 0.6, D - 0.7, 0.3), 0.3);
      noise(b, adsr(0.2, 0.3, 0.4, D - 0.8, 0.3), 0.3);
      sweepLP(b.data, (t) => 1200 - (t / D) * 900);
      echo(b, 0.21, 0.5, 0.5, 800);
      break;
    case 'chime':
      [1, 1.5, 2.01, 3.03].forEach((m, i) => osc(b, 'sine', () => 660 * p * m, expDecay(D * 0.5 / (i + 1)), 0.3 / (i + 1), i * 0.01));
      break;
    case 'gong':
      [1, 2.32, 3.1, 4.7].forEach((m, i) => osc(b, 'sine', () => 120 * p * m, expDecay(D * 0.6 / (1 + i * 0.4)), 0.4 / (i + 1)));
      noise(b, expDecay(0.02), 0.3);
      biquad(b.data, 'lp', 3000);
      break;
    case 'electric':
      for (let i = 0; i < 30; i++) {
        const c = new Buf(0.04);
        noise(c, expDecay(0.006), 1);
        biquad(c.data, 'hp', 2000 * p);
        mix(b, c, 0.4, Math.abs(rnd()) * (D - 0.05));
      }
      osc(b, 'saw', () => 120 * p, adsr(0.02, 0.1, 0.6, D - 0.3, 0.15), 0.2);
      biquad(b.data, 'lp', 6000);
      break;
    case 'sonar':
      osc(b, 'sine', () => 1500 * p, expDecay(D * 0.3), 0.6);
      osc(b, 'sine', () => 1500 * p * 1.01, expDecay(D * 0.3), 0.3);
      echo(b, 0.15, 0.4, 0.5, 4000);
      break;
    case 'crystal':
      for (let i = 0; i < 8; i++) osc(b, 'tri', () => (1200 + i * 330) * p, expDecay(D * 0.3), 0.15, i * 0.02);
      noise(b, expDecay(0.03), 0.3);
      biquad(b.data, 'hp', 800);
      break;
  }
  fadeOut(b, 0.04);
  normalize(b, 0.85);
  return b;
}

/** Ambient menu music loop (procedural pad + pulse). */
registerSound('music_menu', () => {
  srand(77);
  const D = 16;
  const b = new Buf(D);
  const chords = [
    [110, 164.8, 220, 261.6],
    [98, 146.8, 196, 246.9],
    [87.3, 130.8, 174.6, 220],
    [98, 146.8, 196, 233.1],
  ];
  chords.forEach((ch, ci) => {
    for (const f of ch) {
      osc(b, 'saw', (t) => f * (1 + Math.sin(t * 0.7) * 0.002), adsr(1.2, 0.8, 0.7, 1.2, 1.2), 0.08, ci * 4, 4.4);
      osc(b, 'saw', (t) => f * 1.004, adsr(1.2, 0.8, 0.7, 1.2, 1.2), 0.06, ci * 4, 4.4);
    }
    for (let k = 0; k < 16; k++) osc(b, 'sine', () => ch[0] * 4 * (k % 4 === 0 ? 1.5 : 1), expDecay(0.08), 0.05, ci * 4 + k * 0.25, 0.25);
  });
  sweepLP(b.data, (t) => 900 + Math.sin((t / D) * Math.PI * 2) * 500);
  echo(b, 0.375, 0.45, 0.35, 2500);
  for (let i = 0; i < 4; i++) osc(b, 'sine', () => 55, (t) => (t % 1 < 0.15 ? Math.exp(-(t % 1) * 20) : 0), 0.18, i * 4, 4);
  normalize(b, 0.7);
  return b;
});

export function render(name: string): Buf | null {
  const r = recipes.get(name);
  return r ? r() : null;
}

export { SR };
