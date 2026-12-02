import * as THREE from 'three';
import type { Combatant } from '../core/Combatant';
import type { Match } from '../core/Match';
import type { NavMesh } from './NavMesh';
import type { SiteInfo } from '../maps/MapBuilder';
import type { Team } from '../core/types';

export type Strategy = 'rush' | 'default' | 'split' | 'eco-stack';

export interface Intel {
  pos: THREE.Vector3;
  time: number;
  c: Combatant;
}

/**
 * Squad-level brain: picks the attack plan or defensive setup each round,
 * shares enemy sightings between teammates and orders rotations.
 */
export class TeamAI {
  squad: 0 | 1;
  match: Match;
  nav: NavMesh;
  strategy: Strategy = 'default';
  targetSite: SiteInfo | null = null;
  staging: THREE.Vector3[] = [];
  executeAt = 30;
  executing = false;
  assignments = new Map<number, { site: SiteInfo | null; spot: THREE.Vector3; look: THREE.Vector3 }>();
  intel = new Map<number, Intel>();
  rotateTo: SiteInfo | null = null;
  lurker: Combatant | null = null;
  ecoRound = false;
  private time = 0;

  constructor(squad: 0 | 1, match: Match, nav: NavMesh) {
    this.squad = squad;
    this.match = match;
    this.nav = nav;
  }

  get team(): Team {
    return this.match.teamOf(this.squad);
  }

  members(): Combatant[] {
    return this.match.all.filter((c) => c.squad === this.squad);
  }

  report(enemy: Combatant, pos: THREE.Vector3, now: number) {
    this.intel.set(enemy.id, { pos: pos.clone(), time: now, c: enemy });
  }

  recentIntel(now: number, maxAge = 6): Intel[] {
    return [...this.intel.values()].filter((i) => now - i.time < maxAge && i.c.alive);
  }

  /** Point `meters` along the nav path from `from` towards `to` (used for "watch this approach"). */
  pathPointAlong(from: THREE.Vector3, to: THREE.Vector3, meters: number): THREE.Vector3 {
    const path = this.nav.findPath(from, to);
    if (!path || path.length < 2) return from.clone().lerp(to, 0.3);
    let remain = meters;
    for (let i = 1; i < path.length; i++) {
      const seg = path[i].distanceTo(path[i - 1]);
      if (seg >= remain) return path[i - 1].clone().lerp(path[i], remain / Math.max(1e-3, seg));
      remain -= seg;
    }
    return path[path.length - 1].clone();
  }

  /** Approach points defenders will use to retake a planted spike (from their spawn and the other sites). */
  retakeApproaches(spikePos: THREE.Vector3): THREE.Vector3[] {
    const map = this.match.rt.map;
    const out = [this.pathPointAlong(spikePos, map.spawns.def[0], 10)];
    for (const s of map.sites) if (s.center.distanceTo(spikePos) > 15) out.push(this.pathPointAlong(spikePos, s.center, 10));
    return out;
  }

  private pathPointBefore(from: THREE.Vector3, to: THREE.Vector3, metersBefore: number): THREE.Vector3 {
    const path = this.nav.findPath(from, to);
    if (!path || path.length < 2) return from.clone().lerp(to, 0.6);
    // walk back from the end
    let remain = metersBefore;
    for (let i = path.length - 1; i > 0; i--) {
      const seg = path[i].distanceTo(path[i - 1]);
      if (seg >= remain) return path[i].clone().lerp(path[i - 1], remain / seg);
      remain -= seg;
    }
    return path[0].clone();
  }

  onRoundStart() {
    const m = this.match;
    const map = m.rt.map;
    this.time = 0;
    this.intel.clear();
    this.assignments.clear();
    this.rotateTo = null;
    this.executing = false;
    const mem = this.members();
    const avgCredits = mem.reduce((a, c) => a + c.credits, 0) / Math.max(1, mem.length);
    this.ecoRound = avgCredits < 1800 && m.round !== 1 && m.round !== 13;
    if (this.team === 'atk') {
      const sites = map.sites;
      this.targetSite = sites[Math.floor(Math.random() * sites.length)];
      const r = Math.random();
      this.strategy = this.ecoRound ? (r < 0.6 ? 'eco-stack' : 'rush') : r < 0.25 ? 'rush' : r < 0.75 ? 'default' : 'split';
      this.executeAt = this.strategy === 'rush' || this.strategy === 'eco-stack' ? 4 : 18 + Math.random() * 22;
      const spawnC = map.spawns.atk.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(map.spawns.atk.length);
      const site = this.targetSite.center;
      const s1 = this.pathPointBefore(spawnC, site, 20);
      this.staging = [s1];
      if (this.strategy === 'split') {
        // second group approaches through the map centre
        const mid = map.cellCenter(Math.floor(map.w / 2), Math.floor(map.h / 2));
        const s2 = this.pathPointBefore(this.nav.snap(mid), site, 16);
        this.staging.push(s2);
      }
      // one lurker on default plans
      this.lurker = this.strategy === 'default' && mem.length > 3 ? mem[Math.floor(Math.random() * mem.length)] : null;
    } else {
      this.setupDefense();
    }
  }

  /** Spread defenders over sites (2-1-2 or similar) with cover spots facing attacker approaches. */
  private setupDefense() {
    const map = this.match.rt.map;
    const mem = this.members().filter((c) => c.isBot);
    const sites = map.sites;
    const atkSpawn = map.spawns.atk[0];
    const mid = this.nav.snap(map.cellCenter(Math.floor(map.w / 2), Math.floor(map.h / 2)));
    const plan: Array<SiteInfo | null> = sites.length === 3 ? [sites[0], sites[1], sites[2], sites[0], sites[2]] : [sites[0], sites[0], null, sites[1], sites[1]];
    mem.forEach((c, i) => {
      const site = plan[i % plan.length];
      const center = site ? site.center : mid;
      const spots = this.nav.coverSpots(center, site ? 10 : 8);
      const spot = spots.length ? spots[Math.floor(Math.random() * spots.length)] : center.clone();
      // look down the choke the attackers will come through (12 m along the path towards their spawn)
      const look = this.pathPointAlong(spot, atkSpawn, 12);
      this.assignments.set(c.id, { site, spot, look: look.distanceTo(spot) > 2 ? look : atkSpawn.clone() });
    });
  }

  update(dt: number, now: number) {
    this.time += dt;
    const m = this.match;
    if (m.phase !== 'live' && m.phase !== 'planted') return;
    if (this.team === 'atk') {
      if (!this.executing && m.roundTime >= this.executeAt) this.executing = true;
      // contact on site speeds up the execute
      if (!this.executing && this.recentIntel(now, 3).length >= 2 && m.roundTime > 8) this.executing = true;
    } else {
      // rotate towards the site with the most attacker sightings, or the planted spike
      if (m.spike.state === 'planted' && m.spike.site) this.rotateTo = m.spike.site;
      else {
        const counts = new Map<SiteInfo, number>();
        for (const i of this.recentIntel(now, 5)) {
          const s = m.rt.map.siteAt(i.pos) ?? this.nearestSite(i.pos, 18);
          if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
        }
        let best: SiteInfo | null = null, bc = 1;
        for (const [s, n] of counts) if (n >= 2 && n > bc - 1) {
          best = s;
          bc = n;
        }
        if (best) this.rotateTo = best;
      }
    }
  }

  nearestSite(p: THREE.Vector3, maxDist: number): SiteInfo | null {
    let best: SiteInfo | null = null, bd = maxDist;
    for (const s of this.match.rt.map.sites) {
      const d = s.center.distanceTo(p);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }
}
