import * as THREE from 'three';
import type { MatchScreen } from '../core/MatchScreen';
import type { Combatant } from '../core/Combatant';
import { NavMesh } from './NavMesh';
import { TeamAI } from './TeamAI';
import { Bot } from './Bot';
import { DIFFICULTIES, type Difficulty } from './Difficulty';
import { botBuy } from './BotEconomy';
import type { SiteInfo } from '../maps/MapBuilder';
import { Settings } from '../core/Settings';

/** Owns the navmesh, both squad brains and all bots of a match. */
export class BotManager {
  screen: MatchScreen;
  nav: NavMesh;
  teams: [TeamAI, TeamAI];
  bots: Bot[] = [];
  diff: Difficulty;
  private lastTick = -1;
  private smokeCache = new Map<string, THREE.Vector3[]>();

  constructor(screen: MatchScreen) {
    this.screen = screen;
    const rt = screen.rt;
    this.nav = new NavMesh(rt.map);
    this.nav.blocked = (r) => r.kind === 'door' && rt.mech.cellBlocked(r.x0, r.z0);
    this.teams = [new TeamAI(0, screen.match, this.nav), new TeamAI(1, screen.match, this.nav)];
    this.diff = DIFFICULTIES[Settings.p.botDifficulty] ?? DIFFICULTIES.normal;
    screen.match.events.on('roundStart', () => this.onRoundStart());
  }

  create(c: Combatant): Bot {
    const b = new Bot(c, this.screen.rt.sim, this.screen.match, this.nav, this.teams[c.squad], this.diff, this);
    this.bots.push(b);
    return b;
  }

  private onRoundStart() {
    for (const t of this.teams) t.onRoundStart();
    const sim = this.screen.rt.sim;
    const requests: Array<{ who: Combatant; weaponId: string }> = [];
    // bots buy a moment into the buy phase (allows the player's requests to arrive)
    for (const b of this.bots) {
      sim.schedule(2 + Math.random() * 6, () => {
        if (this.screen.match.phase !== 'buy') return;
        if (this.screen.requestedWeapon) {
          requests.push({ who: this.screen.me, weaponId: this.screen.requestedWeapon });
          this.screen.requestedWeapon = null;
        }
        botBuy(b.c, this.screen.match, this.diff, b.c.squad === this.screen.me.squad ? requests : []);
        b.c.slot = b.c.primary ? 'primary' : 'secondary';
        b.c.model.setWeapon(b.c.gun.def, b.c.gun.skin, b.c.knifeStyle);
        if (requests.some((r) => r.who === this.screen.me && this.screen.me.primary)) this.screen.pc.refreshWeapon();
      });
    }
  }

  /** Run squad-level logic once per frame. */
  tick() {
    const sim = this.screen.rt.sim;
    if (sim.time === this.lastTick) return;
    const dt = this.lastTick < 0 ? 0 : sim.time - this.lastTick;
    this.lastTick = sim.time;
    for (const t of this.teams) t.update(dt, sim.time);
  }

  indexIn(c: Combatant) {
    return this.bots.filter((b) => b.c.squad === c.squad).findIndex((b) => b.c === c);
  }

  closestTo(p: THREE.Vector3, squad: 0 | 1): Combatant | null {
    let best: Combatant | null = null, bd = Infinity;
    for (const b of this.bots) {
      if (b.c.squad !== squad || !b.c.alive) continue;
      const d = b.c.pos.distanceTo(p);
      if (d < bd) {
        bd = d;
        best = b.c;
      }
    }
    return best;
  }

  /** Smoke targets for a site: defender sightlines (attack) or attacker entrances (defence). */
  smokePoints(site: SiteInfo, side: 'atk' | 'def'): THREE.Vector3[] {
    const key = site.name + side;
    const c = this.smokeCache.get(key);
    if (c) return c;
    const map = this.screen.rt.map;
    const centroid = (pts: THREE.Vector3[]) => pts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(pts.length);
    const before = (from: THREE.Vector3, to: THREE.Vector3, m: number) => {
      const path = this.nav.findPath(from, to);
      if (!path || path.length < 2) return null;
      let remain = m;
      for (let i = path.length - 1; i > 0; i--) {
        const seg = path[i].distanceTo(path[i - 1]);
        if (seg >= remain) return path[i].clone().lerp(path[i - 1], remain / seg);
        remain -= seg;
      }
      return path[0].clone();
    };
    const out: THREE.Vector3[] = [];
    if (side === 'atk') {
      const p1 = before(centroid(map.spawns.def), site.center, 7);
      const mid = this.nav.snap(map.cellCenter(Math.floor(map.w / 2), Math.floor(map.h / 2)));
      const p2 = before(mid, site.center, 6);
      if (p1) out.push(p1);
      if (p2) out.push(p2);
    } else {
      const p1 = before(centroid(map.spawns.atk), site.center, 9);
      if (p1) out.push(p1);
    }
    this.smokeCache.set(key, out);
    return out;
  }
}

/** Factory used by MatchScreen to attach bot brains. */
export function botFactory(screen: MatchScreen, c: Combatant) {
  const anyScreen = screen as unknown as { __bots?: BotManager };
  anyScreen.__bots ??= new BotManager(screen);
  const mgr = anyScreen.__bots;
  const bot = mgr.create(c);
  return {
    update: (dt: number) => {
      mgr.tick();
      bot.update(dt);
    },
    onRoundStart: () => bot.onRoundStart(),
  };
}
