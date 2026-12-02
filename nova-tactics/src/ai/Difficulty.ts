export interface Difficulty {
  id: 'easy' | 'normal' | 'hard' | 'expert';
  label: string;
  reaction: number; // seconds before reacting to a newly seen enemy
  turnSpeed: number; // degrees per second
  aimError: number; // initial aim error (degrees)
  errorDecay: number; // how fast aim error shrinks while tracking (1/s)
  headChance: number; // probability of aiming for the head
  sprayControl: number; // 0..1 recoil compensation
  fov: number; // vision cone (degrees)
  perceive: number; // perception interval (s)
  utility: number; // 0..1 likelihood of using abilities when sensible
  counterStrafe: boolean;
  hearing: number; // hearing range multiplier
  burstDiscipline: number; // 0..1 tapping at range
}

export const DIFFICULTIES: Record<Difficulty['id'], Difficulty> = {
  easy: { id: 'easy', label: 'Kolay', reaction: 0.7, turnSpeed: 200, aimError: 5.5, errorDecay: 1.2, headChance: 0.08, sprayControl: 0.15, fov: 90, perceive: 0.32, utility: 0.3, counterStrafe: false, hearing: 0.6, burstDiscipline: 0.2 },
  normal: { id: 'normal', label: 'Normal', reaction: 0.45, turnSpeed: 340, aimError: 3.6, errorDecay: 2.2, headChance: 0.25, sprayControl: 0.45, fov: 100, perceive: 0.22, utility: 0.6, counterStrafe: true, hearing: 0.85, burstDiscipline: 0.5 },
  hard: { id: 'hard', label: 'Zor', reaction: 0.3, turnSpeed: 480, aimError: 2.4, errorDecay: 3.2, headChance: 0.45, sprayControl: 0.7, fov: 110, perceive: 0.16, utility: 0.85, counterStrafe: true, hearing: 1.0, burstDiscipline: 0.75 },
  expert: { id: 'expert', label: 'Uzman', reaction: 0.2, turnSpeed: 650, aimError: 1.5, errorDecay: 4.5, headChance: 0.7, sprayControl: 0.85, fov: 120, perceive: 0.12, utility: 1, counterStrafe: true, hearing: 1.15, burstDiscipline: 0.9 },
};
