/**
 * NOVA TACTICS live protocol.
 *
 * Match state is streamed as compact binary snapshots (≈ 30 bytes per player) plus a few JSON
 * control messages (roster, kill events, hello). The format is transport agnostic: the same
 * bytes travel over the in-process loopback (tests), a BroadcastChannel (spectator tab) or any
 * future socket transport.
 */

export const PROTOCOL_VERSION = 1;

export type NetPhase = 'buy' | 'live' | 'planted' | 'end' | 'half' | 'over';
export type NetSpikeState = 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';

const PHASES: NetPhase[] = ['buy', 'live', 'planted', 'end', 'half', 'over'];
const SPIKE_STATES: NetSpikeState[] = ['carried', 'dropped', 'planted', 'defused', 'exploded'];

/** Bit flags of a player in a snapshot. */
export const PF = {
  Alive: 1,
  Crouch: 2,
  Firing: 4,
  Planting: 8,
  Defusing: 16,
  Spike: 32,
  Revealed: 64,
} as const;

export interface NetPlayer {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  armor: number;
  flags: number;
  /** index into the weapon id table sent with the roster (255 = none) */
  weapon: number;
}

export interface Snapshot {
  seq: number;
  time: number;
  round: number;
  phase: NetPhase;
  phaseT: number;
  score: [number, number];
  atkSquad: 0 | 1;
  spike: { state: NetSpikeState; x: number; y: number; z: number; timer: number };
  players: NetPlayer[];
}

export interface RosterEntry {
  id: number;
  name: string;
  agentId: string;
  squad: 0 | 1;
  bot: boolean;
}

export type ControlMessage =
  | { t: 'hello'; v: number; role: 'spectator' }
  | { t: 'roster'; v: number; matchId: string; mapId: string; mapName: string; players: RosterEntry[]; weapons: string[] }
  | { t: 'kill'; killer: number | null; victim: number; weapon: string; headshot: boolean; penetrated: boolean }
  | { t: 'round'; round: number; winner: 0 | 1; reason: string }
  | { t: 'end'; winner: 0 | 1; score: [number, number] }
  | { t: 'bye' };

export type NetMessage = ArrayBuffer | ControlMessage;

const SNAP_TYPE = 1;
const HEADER = 1 + 1 + 4 + 4 + 1 + 1 + 4 + 1 + 1 + 1 + 1 + 6 + 2 + 1; // = 29 bytes
const PER_PLAYER = 1 + 6 + 2 + 1 + 1 + 1 + 1 + 1; // = 14 bytes

const cm = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v * 100)));

/** Encode a snapshot. Positions are quantised to centimetres, angles to 1e-4 rad / 0.01 rad. */
export function encodeSnapshot(s: Snapshot): ArrayBuffer {
  const buf = new ArrayBuffer(HEADER + PER_PLAYER * s.players.length);
  const d = new DataView(buf);
  let o = 0;
  d.setUint8(o++, SNAP_TYPE);
  d.setUint8(o++, PROTOCOL_VERSION);
  d.setUint32(o, s.seq >>> 0); o += 4;
  d.setFloat32(o, s.time); o += 4;
  d.setUint8(o++, Math.min(255, s.round));
  d.setUint8(o++, Math.max(0, PHASES.indexOf(s.phase)));
  d.setFloat32(o, s.phaseT); o += 4;
  d.setUint8(o++, Math.min(255, s.score[0]));
  d.setUint8(o++, Math.min(255, s.score[1]));
  d.setUint8(o++, s.atkSquad);
  d.setUint8(o++, Math.max(0, SPIKE_STATES.indexOf(s.spike.state)));
  d.setInt16(o, cm(s.spike.x)); o += 2;
  d.setInt16(o, cm(s.spike.y)); o += 2;
  d.setInt16(o, cm(s.spike.z)); o += 2;
  d.setUint16(o, Math.max(0, Math.min(65535, Math.round(s.spike.timer * 100)))); o += 2;
  d.setUint8(o++, s.players.length);
  for (const p of s.players) {
    d.setUint8(o++, p.id & 255);
    d.setInt16(o, cm(p.x)); o += 2;
    d.setInt16(o, cm(p.y)); o += 2;
    d.setInt16(o, cm(p.z)); o += 2;
    d.setInt16(o, Math.round(wrap(p.yaw) * 10000)); o += 2;
    d.setInt8(o++, Math.max(-127, Math.min(127, Math.round(p.pitch * 100))));
    d.setUint8(o++, Math.max(0, Math.min(255, Math.ceil(p.hp))));
    d.setUint8(o++, Math.max(0, Math.min(255, Math.ceil(p.armor))));
    d.setUint8(o++, p.flags & 255);
    d.setUint8(o++, p.weapon & 255);
  }
  return buf;
}

export function isSnapshot(buf: ArrayBuffer): boolean {
  return buf.byteLength >= HEADER && new DataView(buf).getUint8(0) === SNAP_TYPE;
}

export function decodeSnapshot(buf: ArrayBuffer): Snapshot {
  const d = new DataView(buf);
  let o = 0;
  if (d.getUint8(o++) !== SNAP_TYPE) throw new Error('not a snapshot');
  const v = d.getUint8(o++);
  if (v !== PROTOCOL_VERSION) throw new Error(`protocol version ${v} != ${PROTOCOL_VERSION}`);
  const seq = d.getUint32(o); o += 4;
  const time = d.getFloat32(o); o += 4;
  const round = d.getUint8(o++);
  const phase = PHASES[d.getUint8(o++)] ?? 'live';
  const phaseT = d.getFloat32(o); o += 4;
  const score: [number, number] = [d.getUint8(o++), d.getUint8(o++)];
  const atkSquad = (d.getUint8(o++) ? 1 : 0) as 0 | 1;
  const state = SPIKE_STATES[d.getUint8(o++)] ?? 'carried';
  const sx = d.getInt16(o) / 100; o += 2;
  const sy = d.getInt16(o) / 100; o += 2;
  const sz = d.getInt16(o) / 100; o += 2;
  const timer = d.getUint16(o) / 100; o += 2;
  const n = d.getUint8(o++);
  const players: NetPlayer[] = [];
  for (let i = 0; i < n; i++) {
    const id = d.getUint8(o++);
    const x = d.getInt16(o) / 100; o += 2;
    const y = d.getInt16(o) / 100; o += 2;
    const z = d.getInt16(o) / 100; o += 2;
    const yaw = d.getInt16(o) / 10000; o += 2;
    const pitch = d.getInt8(o++) / 100;
    const hp = d.getUint8(o++);
    const armor = d.getUint8(o++);
    const flags = d.getUint8(o++);
    const weapon = d.getUint8(o++);
    players.push({ id, x, y, z, yaw, pitch, hp, armor, flags, weapon });
  }
  return { seq, time, round, phase, phaseT, score, atkSquad, spike: { state, x: sx, y: sy, z: sz, timer }, players };
}

function wrap(a: number) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Shortest-arc angle interpolation. */
export function lerpAngle(a: number, b: number, t: number) {
  return a + wrap(b - a) * t;
}

/**
 * Interpolates players between the two snapshots around `renderTime`
 * (render slightly in the past so motion stays smooth despite jitter).
 */
export class SnapshotBuffer {
  private snaps: Snapshot[] = [];
  /** Local clock offset: snapshot time - local time at arrival. */
  private offset = 0;
  delay = 0.12;

  push(s: Snapshot, localNow: number) {
    if (this.snaps.length && s.seq <= this.snaps[this.snaps.length - 1].seq) return; // out of order / duplicate
    // a new match (seq restarted) resets the buffer
    this.snaps.push(s);
    if (this.snaps.length > 32) this.snaps.shift();
    const off = s.time - localNow;
    this.offset = this.snaps.length === 1 ? off : this.offset + (off - this.offset) * 0.1;
  }

  reset() {
    this.snaps.length = 0;
  }

  get latest(): Snapshot | null {
    return this.snaps[this.snaps.length - 1] ?? null;
  }

  /** Interpolated players at local time `localNow`. */
  sample(localNow: number): NetPlayer[] {
    const n = this.snaps.length;
    if (!n) return [];
    const t = localNow + this.offset - this.delay;
    let i = n - 1;
    while (i > 0 && this.snaps[i - 1].time > t) i--;
    const b = this.snaps[i];
    const a = this.snaps[Math.max(0, i - 1)];
    if (a === b || b.time <= a.time) return b.players;
    const k = Math.max(0, Math.min(1, (t - a.time) / (b.time - a.time)));
    return b.players.map((pb) => {
      const pa = a.players.find((p) => p.id === pb.id);
      if (!pa || !(pa.flags & PF.Alive) || !(pb.flags & PF.Alive)) return pb;
      return { ...pb, x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, z: pa.z + (pb.z - pa.z) * k, yaw: lerpAngle(pa.yaw, pb.yaw, k) };
    });
  }
}
