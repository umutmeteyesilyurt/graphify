export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';
export type AAMode = 'off' | 'fxaa' | 'smaa';

export interface GraphicsSettings {
  preset: QualityPreset | 'custom';
  renderScale: number; // 0.5 - 1
  shadows: 'off' | 'low' | 'medium' | 'high' | 'ultra';
  ssao: boolean;
  bloom: boolean;
  colorGrading: boolean;
  vignette: boolean;
  aa: AAMode;
  particles: 'low' | 'medium' | 'high';
  weather: boolean;
  maxFps: number; // 0 = unlimited (vsync)
  showFps: boolean;
}

export interface CrosshairSettings {
  color: string;
  thickness: number;
  length: number;
  gap: number;
  outline: boolean;
  outlineThickness: number;
  outlineOpacity: number;
  dot: boolean;
  dotSize: number;
  opacity: number;
  innerLines: boolean;
  dynamic: boolean; // spread with movement/firing
}

export interface AudioSettings {
  master: number;
  sfx: number;
  ui: number;
  voice: number;
  music: number;
}

export type ActionName =
  | 'forward' | 'back' | 'left' | 'right' | 'jump' | 'crouch' | 'walk'
  | 'reload' | 'inspect' | 'use' | 'drop'
  | 'primary' | 'secondary' | 'melee' | 'spike'
  | 'abilityC' | 'abilityQ' | 'abilityE' | 'abilityX'
  | 'buy' | 'scoreboard' | 'map';

export const ACTION_LABELS: Record<ActionName, string> = {
  forward: 'İleri', back: 'Geri', left: 'Sol', right: 'Sağ', jump: 'Zıpla', crouch: 'Çömel', walk: 'Yürü (sessiz)',
  reload: 'Şarjör değiştir', inspect: 'Silahı incele', use: 'Kullan / İmha et', drop: 'Silahı bırak',
  primary: 'Ana silah', secondary: 'Tabanca', melee: 'Bıçak', spike: 'Bomba',
  abilityC: 'Yetenek C', abilityQ: 'Yetenek Q', abilityE: 'İmza yetenek E', abilityX: 'Ulti X',
  buy: 'Satın alma menüsü', scoreboard: 'Skor tablosu', map: 'Büyük harita',
};

export const DEFAULT_KEYS: Record<ActionName, string> = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', crouch: 'ControlLeft', walk: 'ShiftLeft',
  reload: 'KeyR', inspect: 'KeyF', use: 'KeyG', drop: 'KeyH',
  primary: 'Digit1', secondary: 'Digit2', melee: 'Digit3', spike: 'Digit4',
  abilityC: 'KeyC', abilityQ: 'KeyQ', abilityE: 'KeyE', abilityX: 'KeyX',
  buy: 'KeyB', scoreboard: 'Tab', map: 'KeyM',
};

export interface GameplaySettings {
  sensitivity: number;
  scopedSensitivity: number;
  invertY: boolean;
  fov: number;
  damageNumbers: boolean;
  hitMarkers: boolean;
  botDifficulty: 'easy' | 'normal' | 'hard' | 'expert';
  showBloodlessHits: boolean;
  viewBob: number; // 0..1
  showMinimapRotate: boolean;
}

export interface SettingsData {
  version: number;
  playerName: string;
  graphics: GraphicsSettings;
  crosshair: CrosshairSettings;
  audio: AudioSettings;
  gameplay: GameplaySettings;
  keys: Record<ActionName, string>;
  skins: Record<string, number>; // weaponId -> skin index
  lastAgent: string;
  lastMap: string;
}

export const PRESETS: Record<QualityPreset, Omit<GraphicsSettings, 'preset' | 'maxFps' | 'showFps'>> = {
  low: { renderScale: 0.75, shadows: 'low', ssao: false, bloom: false, colorGrading: true, vignette: false, aa: 'fxaa', particles: 'low', weather: false },
  medium: { renderScale: 0.9, shadows: 'medium', ssao: false, bloom: true, colorGrading: true, vignette: true, aa: 'fxaa', particles: 'medium', weather: true },
  high: { renderScale: 1, shadows: 'high', ssao: true, bloom: true, colorGrading: true, vignette: true, aa: 'smaa', particles: 'high', weather: true },
  ultra: { renderScale: 1, shadows: 'ultra', ssao: true, bloom: true, colorGrading: true, vignette: true, aa: 'smaa', particles: 'high', weather: true },
};

const DEFAULTS: SettingsData = {
  version: 3,
  playerName: 'Oyuncu',
  graphics: { preset: 'high', ...PRESETS.high, maxFps: 0, showFps: true },
  crosshair: {
    color: '#3dffb0', thickness: 2, length: 6, gap: 4, outline: true, outlineThickness: 1, outlineOpacity: 0.6,
    dot: false, dotSize: 2, opacity: 1, innerLines: true, dynamic: true,
  },
  audio: { master: 0.8, sfx: 0.9, ui: 0.7, voice: 0.8, music: 0.4 },
  gameplay: {
    sensitivity: 1.0, scopedSensitivity: 1.0, invertY: false, fov: 103, damageNumbers: true, hitMarkers: true,
    botDifficulty: 'normal', showBloodlessHits: true, viewBob: 1, showMinimapRotate: true,
  },
  keys: { ...DEFAULT_KEYS },
  skins: {},
  lastAgent: 'kora',
  lastMap: 'frostpeak',
};

const KEY = 'nova-tactics-settings';

function deepMerge<T>(base: T, over: any): T {
  if (!over || typeof over !== 'object') return base;
  const out: any = Array.isArray(base) ? [...(base as any)] : { ...(base as any) };
  for (const k of Object.keys(over)) {
    const bv = (base as any)[k];
    const ov = over[k];
    if (bv && typeof bv === 'object' && !Array.isArray(bv) && ov && typeof ov === 'object') out[k] = deepMerge(bv, ov);
    else if (ov !== undefined && (bv === undefined || typeof bv === typeof ov)) out[k] = ov;
  }
  return out;
}

type Listener = (s: SettingsData) => void;

class SettingsStore {
  data: SettingsData;
  private listeners = new Set<Listener>();

  constructor() {
    this.data = structuredClone(DEFAULTS);
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = deepMerge(structuredClone(DEFAULTS), JSON.parse(raw));
    } catch {
      /* storage may be unavailable */
    }
  }

  get g() { return this.data.graphics; }
  get c() { return this.data.crosshair; }
  get a() { return this.data.audio; }
  get p() { return this.data.gameplay; }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* ignore */
    }
    for (const l of this.listeners) l(this.data);
  }

  applyPreset(p: QualityPreset): void {
    Object.assign(this.data.graphics, PRESETS[p], { preset: p });
    this.save();
  }

  resetKeys(): void {
    this.data.keys = { ...DEFAULT_KEYS };
    this.save();
  }

  resetCrosshair(): void {
    this.data.crosshair = structuredClone(DEFAULTS.crosshair);
    this.save();
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const Settings = new SettingsStore();
