import type { App, Screen } from '../core/App';
import type { MatchResult } from '../core/MatchScreen';
import type { Combatant } from '../core/Combatant';
import { agent } from '../agents/AgentDefs';
import { portrait } from './AgentSelectScreen';
import { REASON_TEXT } from '../core/Match';

/** Post-match summary: MVP, stats table, economy graph and round history. */
export class EndScreen implements Screen {
  private el!: HTMLDivElement;
  private res: MatchResult;
  private onDone: () => void;

  constructor(res: MatchResult, onDone: () => void) {
    this.res = res;
    this.onDone = onDone;
  }

  enter(app: App) {
    app.input.exitLock();
    const r = this.res;
    const won = r.winner === 0;
    const rounds = Math.max(1, r.match.history.length);
    const players = [...r.players];
    const mvp = players.reduce((a, b) => (b.stats.score > a.stats.score ? b : a));
    const teamMvp = players.filter((p) => p.squad === r.winner).reduce((a, b) => (b.stats.score > a.stats.score ? b : a));
    const row = (c: Combatant) => {
      const s = c.stats;
      const shots = s.headshots + s.bodyshots + s.legshots;
      const a = agent(c.agentId);
      return `<tr class="${c.isBot ? '' : 'me'} ${c.squad === 0 ? 'ally' : 'enemy'}">
        <td class="es-p" style="--c:${a.color}"><img src="${portrait(c.agentId)}"><span>${c.name}${c === mvp ? ' <em>MAÇ MVP</em>' : c === teamMvp ? ' <em>TAKIM MVP</em>' : ''}</span></td>
        <td>${Math.round(s.score / rounds)}</td><td>${s.kills} / ${s.deaths} / ${s.assists}</td><td>${(s.kills / Math.max(1, s.deaths)).toFixed(2)}</td>
        <td>${s.damage}</td><td>${Math.round(s.damage / rounds)}</td><td>%${shots ? Math.round((s.headshots / shots) * 100) : 0}</td><td>${s.firstBloods}</td><td>${s.plants} / ${s.defuses}</td></tr>`;
    };
    const sorted = players.sort((a, b) => a.squad - b.squad || b.stats.score - a.stats.score);
    const icons: Record<string, string> = { elim: '✕', defuse: '◇', boom: '✹', time: '⧗' };
    const ma = agent(mvp.agentId);
    this.el = document.createElement('div');
    this.el.className = 'endscreen';
    this.el.innerHTML = `
      <div class="es-head ${won ? 'win' : 'lose'}"><h1>${won ? 'ZAFER' : 'YENİLGİ'}</h1><div class="es-score"><span class="ally">${r.score[0]}</span> : <span class="enemy">${r.score[1]}</span></div><div class="es-map">${r.mapName} · ${rounds} raunt</div></div>
      <div class="es-grid">
        <div class="es-mvp" style="--c:${ma.color}"><div class="es-mvp-l">MAÇIN EN DEĞERLİ OYUNCUSU</div><img src="${portrait(mvp.agentId)}"><b>${mvp.name}</b><span>${ma.name}</span>
          <div class="es-mvp-s"><div><b>${mvp.stats.kills}</b>Öldürme</div><div><b>${Math.round(mvp.stats.damage / rounds)}</b>Ort. hasar</div><div><b>${Math.round(mvp.stats.score / rounds)}</b>Ort. skor</div></div></div>
        <div class="es-table"><table><tr><th>OYUNCU</th><th>ORT. SKOR</th><th>Ö / Ö / A</th><th>K/D</th><th>HASAR</th><th>ORT. HASAR</th><th>KAFA %</th><th>İLK KAN</th><th>KURMA / İMHA</th></tr>${sorted.map(row).join('')}</table></div>
        <div class="es-econ"><h4>EKONOMİ GRAFİĞİ (takım kredisi / raunt)</h4><canvas width="640" height="220"></canvas><div class="es-legend"><i class="ally"></i>Takımın <i class="enemy"></i>Rakip <i class="me"></i>Sen (×5)</div></div>
        <div class="es-hist"><h4>RAUNT GEÇMİŞİ</h4><div>${r.match.history.map((h) => `<i class="${h.winner === 0 ? 'w' : 'l'}" title="R${h.round}: ${REASON_TEXT[h.reason]}">${icons[h.reason]}<small>${h.round}</small></i>`).join('')}</div></div>
      </div>
      <button class="es-continue">ANA MENÜYE DÖN</button>`;
    app.ui.appendChild(this.el);
    this.el.querySelector('.es-continue')!.addEventListener('click', () => {
      app.audio.play('ui_click', 0.5);
      this.onDone();
    });
    this.drawEconomy(this.el.querySelector('canvas')!);
    app.audio.play(won ? 'round_win' : 'round_lose', 0.7);
  }

  private drawEconomy(cv: HTMLCanvasElement) {
    const ctx = cv.getContext('2d')!;
    const m = this.res.match;
    const hist = m.econHistory;
    const W = cv.width, H = cv.height, pad = 32;
    ctx.clearRect(0, 0, W, H);
    const series = (fn: (snap: Record<number, number>) => number) => hist.map(fn);
    const me = this.res.players.find((p) => !p.isBot);
    const ally = series((s) => this.res.players.filter((p) => p.squad === 0).reduce((a, p) => a + (s[p.id] ?? 0), 0));
    const enemy = series((s) => this.res.players.filter((p) => p.squad === 1).reduce((a, p) => a + (s[p.id] ?? 0), 0));
    const mine = series((s) => (me ? (s[me.id] ?? 0) * 5 : 0));
    const max = Math.max(1000, ...ally, ...enemy, ...mine) * 1.1;
    const n = Math.max(2, hist.length);
    const X = (i: number) => pad + (i / (n - 1)) * (W - pad * 2);
    const Y = (v: number) => H - pad - (v / max) * (H - pad * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '11px Segoe UI';
    for (let k = 0; k <= 4; k++) {
      const v = (max / 4) * k;
      ctx.beginPath();
      ctx.moveTo(pad, Y(v));
      ctx.lineTo(W - pad, Y(v));
      ctx.stroke();
      ctx.fillText(String(Math.round(v / 1000)) + 'k', 2, Y(v) + 4);
    }
    // halftime marker
    if (hist.length > 12) {
      ctx.strokeStyle = 'rgba(255,200,80,0.5)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(X(12), pad);
      ctx.lineTo(X(12), H - pad);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const line = (vals: number[], color: string, w = 2.5) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      vals.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
      ctx.stroke();
      ctx.fillStyle = color;
      vals.forEach((v, i) => {
        ctx.beginPath();
        ctx.arc(X(i), Y(v), 2.5, 0, Math.PI * 2);
        ctx.fill();
      });
    };
    line(ally, '#3dffb0');
    line(enemy, '#ff4d6a');
    line(mine, 'rgba(255,207,90,0.9)', 1.5);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (let i = 0; i < hist.length; i += Math.ceil(hist.length / 12)) ctx.fillText(String(i + 1), X(i) - 3, H - 10);
  }

  exit() {
    this.el.remove();
  }

  update() {}
}
