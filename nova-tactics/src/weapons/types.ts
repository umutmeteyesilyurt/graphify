import type { GunSoundSpec } from '../audio/SoundBank';

export type WeaponCategory = 'sidearm' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'heavy' | 'melee';
export type WeaponSlot = 'primary' | 'secondary' | 'melee';

export const CATEGORY_LABEL: Record<WeaponCategory, string> = {
  sidearm: 'Tabanca', smg: 'Hafif Makineli', shotgun: 'Pompalı', rifle: 'Tüfek', sniper: 'Keskin Nişancı', heavy: 'Ağır Makineli', melee: 'Yakın Dövüş',
};

export interface DamageBand {
  range: number; // up to this distance (m)
  head: number;
  body: number;
  legs: number;
}

export interface ModelSpec {
  kind: 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper' | 'lmg';
  bodyLen: number;
  bodyH: number;
  bodyW: number;
  barrelLen: number;
  barrelR: number;
  muzzle: 'none' | 'brake' | 'suppressor' | 'flash' | 'wide' | 'shroud';
  mag: { type: 'straight' | 'curved' | 'drum' | 'box' | 'tube' | 'cylinder' | 'none'; len: number; angle?: number; at?: number };
  stock: 'none' | 'solid' | 'skeleton' | 'folding' | 'thumbhole' | 'bullpup';
  scope: 'none' | 'reddot' | 'holo' | 'x2' | 'sniper';
  handguard: 'none' | 'rail' | 'slim' | 'heavy' | 'pump' | 'vented';
  extras?: Array<'bipod' | 'carry' | 'heatsink' | 'spin' | 'fins' | 'laser' | 'coil' | 'shell' | 'drumguard' | 'twinbarrel'>;
  slide?: boolean; // pistol slide that moves on fire
}

export interface RecoilSpec {
  /** Per-shot view kick pattern in degrees [yaw(+right), pitch(+up)]; repeats the tail when exceeded. */
  pattern: Array<[number, number]>;
  recovery: number; // degrees/sec return when not firing
  resetTime: number; // seconds without firing to reset pattern index
  randomness: number; // extra random yaw jitter (deg)
  viewFollow: number; // portion of kick applied to camera (rest is crosshair/bullet only)
}

export interface SpreadSpec {
  base: number; // degrees, standing still, first shot
  perShot: number; // added per shot while spraying
  max: number;
  move: number; // added when running at full speed
  walk: number; // added when walking (shift)
  air: number; // added when airborne
  crouchMul: number;
  adsMul: number; // multiplier while aiming down sights / zoomed
}

export interface WeaponDef {
  id: string;
  name: string;
  category: WeaponCategory;
  slot: WeaponSlot;
  price: number;
  desc: string;
  damage: DamageBand[];
  fireRate: number; // rounds per second
  auto: boolean;
  burst?: { count: number; interval: number; altOnly?: boolean };
  alt: 'ads' | 'zoom' | 'zoom2' | 'burst' | 'heavy' | 'none' | 'spin';
  zoom: number[]; // FOV divisors for alt fire levels
  magSize: number;
  reserve: number;
  reloadTime: number;
  equipTime: number;
  pellets?: number;
  pelletSpread?: number; // degrees
  spread: SpreadSpec;
  recoil: RecoilSpec;
  penetration: number; // meters of concrete equivalent the bullet can pass
  moveMul: number; // movement speed multiplier while holding
  tracer: [number, number, number];
  sound: GunSoundSpec;
  model: ModelSpec;
  /** Spin-up mechanic: fire rate ramps from fireRate to maxFireRate over `spinTime`. */
  spinUp?: { maxFireRate: number; spinTime: number };
  silenced?: boolean;
  knife?: { light: number; lightBack: number; heavy: number; heavyBack: number; range: number };
}
