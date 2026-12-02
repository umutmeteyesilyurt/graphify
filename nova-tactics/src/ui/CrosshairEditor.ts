import { Settings, type CrosshairSettings } from '../core/Settings';
import { drawCrosshair } from './Crosshair';

const PRESET_COLORS = ['#3dffb0', '#ffffff', '#ff4d6a', '#ffe14d', '#4ad7ff', '#ff4dff', '#7cff4d', '#000000'];

interface Field {
  key: keyof CrosshairSettings;
  label: string;
  type: 'range' | 'toggle' | 'color';
  min?: number;
  max?: number;
  step?: number;
}

const FIELDS: Field[] = [
  { key: 'color', label: 'Renk', type: 'color' },
  { key: 'opacity', label: 'Opaklık', type: 'range', min: 0.1, max: 1, step: 0.05 },
  { key: 'innerLines', label: 'Çizgiler', type: 'toggle' },
  { key: 'thickness', label: 'Kalınlık', type: 'range', min: 1, max: 8, step: 1 },
  { key: 'length', label: 'Uzunluk', type: 'range', min: 0, max: 20, step: 1 },
  { key: 'gap', label: 'Boşluk', type: 'range', min: 0, max: 20, step: 1 },
  { key: 'dynamic', label: 'Hareketle açılsın', type: 'toggle' },
  { key: 'dot', label: 'Merkez nokta', type: 'toggle' },
  { key: 'dotSize', label: 'Nokta boyutu', type: 'range', min: 1, max: 8, step: 1 },
  { key: 'outline', label: 'Dış çizgi', type: 'toggle' },
  { key: 'outlineThickness', label: 'Dış çizgi kalınlığı', type: 'range', min: 1, max: 4, step: 1 },
  { key: 'outlineOpacity', label: 'Dış çizgi opaklığı', type: 'range', min: 0, max: 1, step: 0.05 },
];

/** Interactive crosshair editor with live preview over three backgrounds. */
export class CrosshairEditor {
  el: HTMLElement;
  private previews: Array<{ c: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> = [];
  private spreadDemo = 0;
  private raf = 0;

  constructor(parent: HTMLElement, onClose?: () => void) {
    this.el = document.createElement('div');
    this.el.className = 'xhair-editor';
    const c = Settings.c;
    const rows = FIELDS.map((f) => {
      const v = c[f.key];
      if (f.type === 'toggle') return `<label class="xe-row"><span>${f.label}</span><input type="checkbox" data-k="${f.key}" ${v ? 'checked' : ''}></label>`;
      if (f.type === 'color')
        return `<div class="xe-row"><span>${f.label}</span><div class="xe-colors">${PRESET_COLORS.map((col) => `<button data-col="${col}" style="background:${col}" class="${col === v ? 'on' : ''}"></button>`).join('')}<input type="color" data-k="color" value="${v}"></div></div>`;
      return `<label class="xe-row"><span>${f.label}</span><input type="range" data-k="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}"><b>${v}</b></label>`;
    }).join('');
    this.el.innerHTML = `
      <div class="xe-head"><h3>NİŞANGAH EDİTÖRÜ</h3>${onClose ? '<button class="xe-close">✕</button>' : ''}</div>
      <div class="xe-previews"><div class="xe-pv bg1"><canvas width="160" height="160"></canvas></div><div class="xe-pv bg2"><canvas width="160" height="160"></canvas></div><div class="xe-pv bg3"><canvas width="160" height="160"></canvas></div></div>
      <div class="xe-fields">${rows}</div>
      <div class="xe-foot"><button class="xe-reset">Varsayılana dön</button><input class="xe-code" placeholder="Nişangah kodu" spellcheck="false"><button class="xe-copy">Kodu al</button><button class="xe-apply">Kodu uygula</button></div>`;
    parent.appendChild(this.el);
    this.el.querySelectorAll<HTMLCanvasElement>('.xe-pv canvas').forEach((cv) => this.previews.push({ c: cv, ctx: cv.getContext('2d')! }));
    this.el.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const k = inp.dataset.k as keyof CrosshairSettings;
        const cur = Settings.c as any;
        if (inp.type === 'checkbox') cur[k] = inp.checked;
        else if (inp.type === 'color') cur[k] = inp.value;
        else {
          cur[k] = Number(inp.value);
          const b = inp.parentElement!.querySelector('b');
          if (b) b.textContent = inp.value;
        }
        Settings.save();
        this.draw();
      });
    });
    this.el.querySelectorAll<HTMLButtonElement>('[data-col]').forEach((b) =>
      b.addEventListener('click', () => {
        Settings.c.color = b.dataset.col!;
        Settings.save();
        this.el.querySelectorAll('[data-col]').forEach((x) => x.classList.toggle('on', x === b));
        (this.el.querySelector('input[type=color]') as HTMLInputElement).value = b.dataset.col!;
        this.draw();
      }),
    );
    this.el.querySelector('.xe-reset')!.addEventListener('click', () => {
      Settings.resetCrosshair();
      this.syncInputs();
      this.draw();
    });
    const code = this.el.querySelector('.xe-code') as HTMLInputElement;
    this.el.querySelector('.xe-copy')!.addEventListener('click', () => {
      code.value = btoa(JSON.stringify(Settings.c));
      code.select();
      try {
        void navigator.clipboard?.writeText(code.value);
      } catch {
        /* ignore */
      }
    });
    this.el.querySelector('.xe-apply')!.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(atob(code.value.trim()));
        Object.assign(Settings.c, parsed);
        Settings.save();
        this.syncInputs();
        this.draw();
      } catch {
        code.value = 'Geçersiz kod';
      }
    });
    this.el.querySelector('.xe-close')?.addEventListener('click', () => onClose?.());
    this.draw();
    const loop = () => {
      this.spreadDemo += 0.03;
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private syncInputs() {
    this.el.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((inp) => {
      const v = (Settings.c as any)[inp.dataset.k!];
      if (inp.type === 'checkbox') inp.checked = !!v;
      else {
        inp.value = String(v);
        const b = inp.parentElement!.querySelector('b');
        if (b) b.textContent = String(v);
      }
    });
  }

  private draw() {
    const g = Settings.c.dynamic ? (Math.sin(this.spreadDemo) * 0.5 + 0.5) * 8 : 0;
    for (const p of this.previews) drawCrosshair(p.ctx, Settings.c, 160, 160, g, 1);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }
}
