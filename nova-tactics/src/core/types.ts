export type SurfaceType = 'concrete' | 'metal' | 'wood' | 'snow' | 'sand' | 'glass' | 'water' | 'tile' | 'fabric' | 'energy' | 'flesh';

export type Team = 'atk' | 'def';
export const otherTeam = (t: Team): Team => (t === 'atk' ? 'def' : 'atk');

export type HitZone = 'head' | 'body' | 'legs';

export type Role = 'duelist' | 'initiator' | 'controller' | 'sentinel';

export const ROLE_LABEL: Record<Role, string> = {
  duelist: 'Düellocu',
  initiator: 'Öncü',
  controller: 'Kontrolcü',
  sentinel: 'Gözcü',
};

export const SURFACE_PEN: Record<SurfaceType, number> = {
  // relative resistance multiplier against penetration
  concrete: 1.0, metal: 1.4, wood: 0.5, snow: 0.3, sand: 0.8, glass: 0.15, water: 0.2, tile: 0.9, fabric: 0.1, energy: 2, flesh: 0.5,
};
