import type { Match } from '../core/Match';
import type { Combatant } from '../core/Combatant';
import { WEAPONS } from '../weapons/WeaponDefs';
import { encodeSnapshot, PF, PROTOCOL_VERSION, type ControlMessage, type NetMessage, type RosterEntry, type Snapshot } from './Protocol';
import type { Transport } from './Transport';

const WEAPON_IDS = [...WEAPONS.map((w) => w.id), 'spike'];

/**
 * Streams a running match over a transport: binary snapshots at `rate` Hz, the roster
 * (on request and every few seconds) and gameplay events (kills, round results, match end).
 */
export class MatchBroadcaster {
  private match: Match;
  private tx: Transport;
  private acc = 0;
  private rosterT = 0;
  private seq = 0;
  private unsub: Array<() => void> = [];
  readonly matchId = Math.random().toString(36).slice(2, 10);
  rate = 15;
  /** Bytes sent (for the debug overlay / tests). */
  bytes = 0;

  constructor(match: Match, tx: Transport) {
    this.match = match;
    this.tx = tx;
    this.unsub.push(
      tx.onMessage((m) => {
        if (!(m instanceof ArrayBuffer) && m.t === 'hello') this.sendRoster();
      }),
      match.events.on('killfeed', (e) =>
        this.send({ t: 'kill', killer: e.killer ? e.killer.id : null, victim: e.victim.id, weapon: e.weaponId, headshot: !!e.headshot, penetrated: !!e.penetrated }),
      ),
      match.events.on('roundEnd', (r) => this.send({ t: 'round', round: r.round, winner: r.winner, reason: r.reason })),
      match.events.on('matchEnd', (e) => this.send({ t: 'end', winner: e.winner, score: e.score })),
    );
    this.sendRoster();
  }

  private send(m: NetMessage) {
    if (!this.tx.open) return;
    this.tx.send(m);
    this.bytes += m instanceof ArrayBuffer ? m.byteLength : JSON.stringify(m).length;
  }

  sendRoster() {
    const players: RosterEntry[] = this.match.all.map((c) => ({ id: c.id, name: c.name, agentId: c.agentId, squad: c.squad, bot: c.isBot }));
    const map = this.match.rt.map;
    const msg: ControlMessage = { t: 'roster', v: PROTOCOL_VERSION, matchId: this.matchId, mapId: map.layout.id, mapName: map.name, players, weapons: WEAPON_IDS };
    this.send(msg);
  }

  snapshot(): Snapshot {
    const m = this.match;
    const sp = m.spike;
    const spikePos = sp.state === 'carried' && sp.carrier ? sp.carrier.pos : sp.pos;
    return {
      seq: ++this.seq,
      time: m.rt.sim.time,
      round: m.round,
      phase: m.phase,
      phaseT: Math.max(0, m.phaseT),
      score: [m.score[0], m.score[1]],
      atkSquad: m.atkSquad,
      spike: { state: sp.state, x: spikePos.x, y: spikePos.y, z: spikePos.z, timer: sp.state === 'planted' ? sp.timer : 0 },
      players: m.all.map((c) => this.player(c)),
    };
  }

  private player(c: Combatant) {
    let flags = 0;
    if (c.alive) flags |= PF.Alive;
    if (c.crouch) flags |= PF.Crouch;
    if (c.firing) flags |= PF.Firing;
    if (c.planting) flags |= PF.Planting;
    if (c.defusing) flags |= PF.Defusing;
    if (c.hasSpike) flags |= PF.Spike;
    if (c.status.revealed > 0) flags |= PF.Revealed;
    const gun = c.slot === 'spike' ? 'spike' : c.gun?.def.id;
    const wi = gun ? WEAPON_IDS.indexOf(gun) : -1;
    return { id: c.id, x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw, pitch: c.pitch, hp: c.hp, armor: c.armor, flags, weapon: wi < 0 ? 255 : wi };
  }

  update(dt: number) {
    this.acc += dt;
    this.rosterT += dt;
    if (this.rosterT > 3) {
      this.rosterT = 0;
      this.sendRoster();
    }
    if (this.acc < 1 / this.rate) return;
    this.acc = 0;
    this.send(encodeSnapshot(this.snapshot()));
  }

  dispose() {
    this.send({ t: 'bye' });
    for (const u of this.unsub) u();
    this.tx.close();
  }
}
