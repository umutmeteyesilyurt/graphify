import type { App } from '../core/App';
import { LAYOUTS } from '../maps/layouts';
import { mapCanvas } from './MapPreview';
import { Settings } from '../core/Settings';
import { DIFFICULTIES } from '../ai/Difficulty';

const THEME_LABEL: Record<string, string> = { snow: 'Kar · gündüz', neon: 'Neon · gece', desert: 'Çöl · gün batımı', harbor: 'Liman · sağanak', space: 'Uzay · loş ışık', bazaar: 'Çarşı · altın saat' };
const MECH_LABEL: Record<string, string> = { door: 'Kapanabilen kapılar', teleport: 'Işınlanma kapısı', oneway: 'Tek yönlü kapılar', none: '' };

/** Map & difficulty selection before a match. */
export class PlaySetup {
  el: HTMLDivElement;
  private map = Settings.data.lastMap;
  private diff = Settings.p.botDifficulty;

  constructor(app: App, onStart: (mapId: string, observer?: boolean) => void, onBack: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'playsetup';
    const maps = LAYOUTS.filter((l) => l.id !== 'range');
    if (!maps.find((m) => m.id === this.map)) this.map = maps[0].id;
    const render = () => {
      this.el.innerHTML = `
        <div class="ps-head"><h2>MAÇ KUR</h2><span>5v5 · 13 raunt kazanan · 9 bot</span><button class="ps-back">← GERİ</button></div>
        <div class="ps-maps">${maps
          .map((l) => `<button class="ps-map ${l.id === this.map ? 'on' : ''}" data-m="${l.id}"><div class="ps-prev"></div><b>${l.name}</b><small>${THEME_LABEL[l.theme] ?? ''} · ${l.rows.join('').includes('C') ? '3 bomba bölgesi' : '2 bomba bölgesi'}</small><em>${MECH_LABEL[l.mechanic] ?? ''}</em><p>${l.desc}</p></button>`)
          .join('')}</div>
        <div class="ps-foot"><div class="ps-diff"><span>BOT ZORLUĞU</span>${Object.values(DIFFICULTIES).map((d) => `<button data-d="${d.id}" class="${d.id === this.diff ? 'on' : ''}">${d.label}</button>`).join('')}</div>
        <div class="ps-acts"><button class="ps-watch" title="10 bot birbiriyle oynar, sen kamerayla izlersin">BOT MAÇI İZLE</button><button class="ps-go">AJAN SEÇİMİNE GEÇ →</button></div></div>`;
      this.el.querySelectorAll<HTMLElement>('.ps-map').forEach((b) => {
        const l = maps.find((m) => m.id === b.dataset.m)!;
        const cv = mapCanvas(l, 5, true);
        const img = document.createElement('img');
        img.src = cv.toDataURL();
        b.querySelector('.ps-prev')!.appendChild(img);
        b.addEventListener('click', () => {
          app.audio.play('ui_select', 0.4);
          this.map = l.id;
          render();
        });
        b.addEventListener('mouseenter', () => app.audio.play('ui_hover', 0.25));
      });
      this.el.querySelectorAll<HTMLButtonElement>('[data-d]').forEach((b) =>
        b.addEventListener('click', () => {
          app.audio.play('ui_click', 0.4);
          this.diff = b.dataset.d as typeof this.diff;
          render();
        }),
      );
      this.el.querySelector('.ps-back')!.addEventListener('click', () => {
        app.audio.play('ui_back', 0.4);
        onBack();
      });
      const go = (observer: boolean) => {
        app.audio.play('ui_lockin', 0.5);
        Settings.data.lastMap = this.map;
        Settings.p.botDifficulty = this.diff;
        Settings.save();
        onStart(this.map, observer);
      };
      this.el.querySelector('.ps-go')!.addEventListener('click', () => go(false));
      this.el.querySelector('.ps-watch')!.addEventListener('click', () => go(true));
    };
    render();
    app.ui.appendChild(this.el);
  }

  dispose() {
    this.el.remove();
  }
}
