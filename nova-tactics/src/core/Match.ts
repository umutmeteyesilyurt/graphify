import * as THREE from 'three';
import type { Combatant } from './Combatant';
import type { MapRuntime } from '../maps/MapRuntime';
import type { Team } from './types';
import { Emitter } from './Events';
import { Spike } from './Spike';
import { ECON, addCredits, lossBonus } from './Economy';
import { Gun } from '../weapons/Gun';
import { weapon } from '../weapons/WeaponDefs';
import { addUltPoint, refreshRoundCharges } from '../agents/AbilitySystem';
import type { KillEvent } from './Sim';

export type Phase = 'buy' | 'live' | 'planted' | 'end' | 'half' | 'over';
export type EndReason = 'elim' | 'defuse' | 'boom' | 'time';

export const REASON_TEXT: Record<EndReason, string> = {
  elim: 'Tüm rakipler etkisiz hale getirildi',
  defuse: 'Bomba imha edildi',
  boom: 'Bomba patladı',
  time: 'Süre doldu',
};

export interface RoundRecord {
  round: number;
  winner: 0 | 1;
  reason: EndReason;
  atkSquad: 0 | 1;
}

export interface MatchEvents extends Record<string, unknown> {
  roundStart: { round: number; atkSquad: 0 | 1; overtime: boolean };
  buyEnd: { round: number };
  roundEnd: RoundRecord;
  halftime: { round: number };
  matchEnd: { winner: 0 | 1; score: [number, number] };
  planted: { by: Combatant; site: string };
  defused: { by: Combatant };
  killfeed: KillEvent;
  credits: { c: Combatant; amount: number; reason: string };
}

/** Round/economy/side logic for a 5v5 spike match. */
export class Match {
  rt: MapRuntime;
  all: Combatant[];
  spike: Spike;
  events = new Emitter<MatchEvents>();
  phase: Phase = 'buy';
  phaseT = ECON.buyTime;
  round = 0;
  score: [number, number] = [0, 0];
  atkSquad: 0 | 1 = 0;
  lossStreak: [number, number] = [0, 0];
  history: RoundRecord[] = [];
  lastResult: RoundRecord | null = null;
  firstBlood = false;
  roundTime = 0;
  /** Credits snapshot per round per combatant id (economy graph). */
  econHistory: Array<Record<number, number>> = [];
  teamBank: Array<[number, number]> = [];
  plantedThisRound = false;
  private unsub: Array<() => void> = [];

  constructor(rt: MapRuntime, all: Combatant[]) {
    this.rt = rt;
    this.all = all;
    this.spike = new Spike(rt.sim, rt.map, {
      onPlanted: (by, site) => {
        this.phase = 'planted';
        this.plantedThisRound = true;
        addUltPoint(by, rt.sim);
        // every attacker earns the plant bonus
        for (const c of this.all) if (c.team === 'atk') this.give(c, ECON.plant, 'Bomba kuruldu');
        this.events.emit('planted', { by, site: site.name });
      },
      onDefused: (by) => {
        addUltPoint(by, rt.sim);
        this.events.emit('defused', { by });
        this.endRound(this.squadOf('def'), 'defuse');
      },
      onExploded: () => this.endRound(this.atkSquad, 'boom'),
      allowPlant: () => this.phase === 'live',
      allowDefuse: () => this.phase === 'planted',
    });
    this.unsub.push(
      rt.sim.events.on('kill', (e) => {
        if (this.phase === 'over') return;
        this.events.emit('killfeed', e);
        if (e.killer && e.killer !== e.victim && e.killer.team !== e.victim.team) {
          this.give(e.killer, ECON.kill, 'Öldürme');
          addUltPoint(e.killer, rt.sim);
          if (!this.firstBlood) {
            this.firstBlood = true;
            e.killer.stats.firstBloods++;
            e.killer.stats.score += 30;
          }
        }
        addUltPoint(e.victim, rt.sim);
        for (const a of e.assisters) a.stats.score += 0;
      }),
    );
  }

  get overtime() {
    return this.round > ECON.halfAt * 2;
  }

  squadOf(team: Team): 0 | 1 {
    return team === 'atk' ? this.atkSquad : ((1 - this.atkSquad) as 0 | 1);
  }

  teamOf(squad: 0 | 1): Team {
    return squad === this.atkSquad ? 'atk' : 'def';
  }

  private give(c: Combatant, amount: number, reason: string) {
    addCredits(c, amount);
    this.events.emit('credits', { c, amount, reason });
  }

  alive(team: Team) {
    return this.all.filter((c) => c.team === team && c.alive);
  }

  /** Begin the first round. */
  start() {
    for (const c of this.all) c.credits = ECON.start;
    this.startRound();
  }

  private spawnPositions(team: Team, n: number): THREE.Vector3[] {
    // farthest-point sampling over spawn cells so nobody spawns inside a teammate
    const cells = this.rt.map.spawns[team];
    const out: THREE.Vector3[] = [cells[Math.floor(Math.random() * cells.length)].clone()];
    while (out.length < n) {
      let best = cells[0], bd = -1;
      for (const c of cells) {
        let d = Infinity;
        for (const o of out) d = Math.min(d, c.distanceTo(o));
        if (d > bd) {
          bd = d;
          best = c;
        }
      }
      out.push(best.clone());
    }
    return out;
  }

  private resetLoadout(c: Combatant) {
    c.primary = null;
    c.secondary = new Gun(weapon('spark'));
    c.armor = 0;
    c.armorMax = 0;
    c.charges.C = 0;
    c.charges.Q = 0;
    c.slot = 'secondary';
  }

  startRound() {
    const sim = this.rt.sim;
    this.round++;
    const firstOfHalf = this.round === 1 || this.round === ECON.halfAt + 1;
    // overtime: sides swap every round, everyone gets fixed credits
    if (this.overtime && this.round > ECON.halfAt * 2 + 1) this.atkSquad = (1 - this.atkSquad) as 0 | 1;
    for (const c of this.all) c.team = this.teamOf(c.squad);
    sim.clearEntities();
    sim.app.effects.clear();
    this.spike.reset();
    this.rt.mech.setBarriers(true);
    for (const d of this.rt.mech.doors) {
      d.open = true;
      d.t = 1;
    }
    for (const team of ['atk', 'def'] as Team[]) {
      const members = this.all.filter((c) => c.team === team);
      const spots = this.spawnPositions(team, members.length);
      members.forEach((c, i) => {
        const died = !c.alive;
        if (firstOfHalf || died) this.resetLoadout(c);
        if (firstOfHalf) c.credits = ECON.start;
        if (this.overtime) c.credits = Math.max(c.credits, ECON.overtime);
        c.resetForRound();
        c.purchases = [];
        c.pos.copy(spots[i]).add(new THREE.Vector3(0, 0.05, 0));
        c.yaw = team === 'atk' ? 0 : Math.PI;
        c.pitch = 0;
        c.slot = c.primary ? 'primary' : 'secondary';
        c.hasSpike = false;
        c.stats.creditsHistory.push(c.credits);
        refreshRoundCharges(c);
      });
    }
    // give the spike to a random attacker
    const atk = this.all.filter((c) => c.team === 'atk');
    if (atk.length) this.spike.give(atk[Math.floor(Math.random() * atk.length)]);
    this.econHistory.push(Object.fromEntries(this.all.map((c) => [c.id, c.credits])));
    this.phase = 'buy';
    this.phaseT = ECON.buyTime;
    this.firstBlood = false;
    this.plantedThisRound = false;
    this.roundTime = 0;
    sim.app.audio.play('round_start', 0.6, 1, 'ui');
    this.events.emit('roundStart', { round: this.round, atkSquad: this.atkSquad, overtime: this.overtime });
  }

  endRound(winner: 0 | 1, reason: EndReason) {
    if (this.phase === 'end' || this.phase === 'over' || this.phase === 'half') return;
    this.spike.cancelPlant();
    this.spike.cancelDefuse();
    this.score[winner]++;
    const loser = (1 - winner) as 0 | 1;
    this.lossStreak[winner] = 0;
    this.lossStreak[loser]++;
    for (const c of this.all) {
      if (c.squad === winner) this.give(c, ECON.win, 'Raunt galibiyeti');
      else this.give(c, lossBonus(this.lossStreak[loser]), 'Raunt kaybı');
    }
    const rec: RoundRecord = { round: this.round, winner, reason, atkSquad: this.atkSquad };
    this.history.push(rec);
    this.lastResult = rec;
    this.teamBank.push(([0, 1] as const).map((s) => this.all.filter((c) => c.squad === s).reduce((a, c) => a + c.credits, 0)) as [number, number]);
    this.phase = 'end';
    this.phaseT = ECON.endTime;
    const won = winner === 0;
    this.rt.sim.app.audio.play(won ? 'round_win' : 'round_lose', 0.7, 1, 'ui');
    // round MVP style score bonus
    this.events.emit('roundEnd', rec);
  }

  private matchWinner(): 0 | 1 | null {
    const [a, b] = this.score;
    if (this.round < ECON.halfAt * 2) {
      if (a >= ECON.roundsToWin) return 0;
      if (b >= ECON.roundsToWin) return 1;
      return null;
    }
    // overtime: win by two
    if (a >= ECON.roundsToWin && a - b >= 2) return 0;
    if (b >= ECON.roundsToWin && b - a >= 2) return 1;
    return null;
  }

  update(dt: number) {
    const sim = this.rt.sim;
    this.phaseT -= dt;
    switch (this.phase) {
      case 'buy':
        if (this.phaseT <= 0) {
          this.phase = 'live';
          this.phaseT = ECON.roundTime;
          this.rt.mech.setBarriers(false);
          sim.app.audio.play('barrier_down', 0.6, 1, 'ui');
          for (const c of this.all) c.purchases = [];
          this.events.emit('buyEnd', { round: this.round });
        }
        break;
      case 'live': {
        this.roundTime += dt;
        const atk = this.alive('atk').length, def = this.alive('def').length;
        if (atk === 0) this.endRound(this.squadOf('def'), 'elim');
        else if (def === 0) this.endRound(this.atkSquad, 'elim');
        else if (this.phaseT <= 0) this.endRound(this.squadOf('def'), 'time');
        break;
      }
      case 'planted':
        this.roundTime += dt;
        this.phaseT = this.spike.timer;
        if (this.alive('def').length === 0 && this.spike.state === 'planted') this.endRound(this.atkSquad, 'elim');
        break;
      case 'end':
        if (this.phaseT <= 0) {
          const w = this.matchWinner();
          if (w !== null) {
            this.phase = 'over';
            this.events.emit('matchEnd', { winner: w, score: [...this.score] as [number, number] });
          } else if (this.round === ECON.halfAt) {
            this.phase = 'half';
            this.phaseT = ECON.halfTime;
            this.events.emit('halftime', { round: this.round });
          } else this.startRound();
        }
        break;
      case 'half':
        if (this.phaseT <= 0) {
          this.atkSquad = (1 - this.atkSquad) as 0 | 1;
          this.lossStreak = [0, 0];
          this.startRound();
        }
        break;
      case 'over':
        break;
    }
    this.spike.update(dt);
  }

  dispose() {
    for (const u of this.unsub) u();
    this.spike.dispose();
  }
}
