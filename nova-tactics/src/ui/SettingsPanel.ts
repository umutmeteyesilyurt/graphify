import type { App } from '../core/App';
import { ACTION_LABELS, Settings, type ActionName, type QualityPreset } from '../core/Settings';
import { keyLabel } from '../core/Input';
import { CrosshairEditor } from './CrosshairEditor';

type Tab = 'game' | 'keys' | 'graphics' | 'audio' | 'crosshair';

interface Row {
  label: string;
  type: 'range' | 'toggle' | 'select' | 'text';
  get: () => unknown;
  set: (v: any) => void;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<[string, string]>;
  fmt?: (v: number) => string;
}

/** Full settings UI (gameplay, key bindings, graphics, audio, crosshair). */
export class SettingsPanel {
  el: HTMLDivElement;
  private app: App;
  private tab: Tab = 'game';
  private xe: CrosshairEditor | null = null;
  private onClose: () => void;

  constructor(app: App, onClose: () => void) {
    this.app = app;
    this.onClose = onClose;
    this.el = document.createElement('div');
    this.el.className = 'settings';
    app.ui.appendChild(this.el);
    this.render();
  }

  private rows(): Row[] {
    const g = Settings.g, p = Settings.p, a = Settings.a;
    const graphicsChanged = () => {
      g.preset = 'custom';
      Settings.save();
    };
    switch (this.tab) {
      case 'game':
        return [
          { label: 'Oyuncu adı', type: 'text', get: () => Settings.data.playerName, set: (v) => { Settings.data.playerName = String(v).slice(0, 16) || 'Oyuncu'; Settings.save(); } },
          { label: 'Fare hassasiyeti', type: 'range', min: 0.1, max: 4, step: 0.05, get: () => p.sensitivity, set: (v) => { p.sensitivity = v; Settings.save(); } },
          { label: 'Dürbün hassasiyeti çarpanı', type: 'range', min: 0.2, max: 2, step: 0.05, get: () => p.scopedSensitivity, set: (v) => { p.scopedSensitivity = v; Settings.save(); } },
          { label: 'Fareyi ters çevir (Y)', type: 'toggle', get: () => p.invertY, set: (v) => { p.invertY = v; Settings.save(); } },
          { label: 'Görüş alanı (FOV)', type: 'range', min: 80, max: 120, step: 1, get: () => p.fov, set: (v) => { p.fov = v; Settings.save(); }, fmt: (v) => v + '°' },
          { label: 'Hasar sayıları', type: 'toggle', get: () => p.damageNumbers, set: (v) => { p.damageNumbers = v; Settings.save(); } },
          { label: 'İsabet göstergesi', type: 'toggle', get: () => p.hitMarkers, set: (v) => { p.hitMarkers = v; Settings.save(); } },
          { label: 'Silah sallanması', type: 'range', min: 0, max: 1, step: 0.05, get: () => p.viewBob, set: (v) => { p.viewBob = v; Settings.save(); } },
          { label: 'Mini harita oyuncuyla dönsün', type: 'toggle', get: () => p.showMinimapRotate, set: (v) => { p.showMinimapRotate = v; Settings.save(); } },
          { label: 'Bot zorluğu', type: 'select', options: [['easy', 'Kolay'], ['normal', 'Normal'], ['hard', 'Zor'], ['expert', 'Uzman']], get: () => p.botDifficulty, set: (v) => { p.botDifficulty = v; Settings.save(); } },
        ];
      case 'graphics':
        return [
          { label: 'Kalite ön ayarı', type: 'select', options: [['low', 'Düşük'], ['medium', 'Orta'], ['high', 'Yüksek'], ['ultra', 'Ultra'], ['custom', 'Özel']], get: () => g.preset, set: (v) => { if (v !== 'custom') Settings.applyPreset(v as QualityPreset); this.render(); } },
          { label: 'Çözünürlük ölçeği', type: 'range', min: 0.5, max: 1, step: 0.05, get: () => g.renderScale, set: (v) => { g.renderScale = v; graphicsChanged(); }, fmt: (v) => Math.round(v * 100) + '%' },
          { label: 'Gölgeler (kademeli)', type: 'select', options: [['off', 'Kapalı'], ['low', 'Düşük'], ['medium', 'Orta'], ['high', 'Yüksek'], ['ultra', 'Ultra']], get: () => g.shadows, set: (v) => { g.shadows = v; graphicsChanged(); } },
          { label: 'Ortam perdeleme (SSAO)', type: 'toggle', get: () => g.ssao, set: (v) => { g.ssao = v; graphicsChanged(); } },
          { label: 'Parlama (bloom)', type: 'toggle', get: () => g.bloom, set: (v) => { g.bloom = v; graphicsChanged(); } },
          { label: 'Renk düzenleme', type: 'toggle', get: () => g.colorGrading, set: (v) => { g.colorGrading = v; graphicsChanged(); } },
          { label: 'Vinyet', type: 'toggle', get: () => g.vignette, set: (v) => { g.vignette = v; graphicsChanged(); } },
          { label: 'Kenar yumuşatma', type: 'select', options: [['off', 'Kapalı'], ['fxaa', 'FXAA'], ['smaa', 'SMAA']], get: () => g.aa, set: (v) => { g.aa = v; graphicsChanged(); } },
          { label: 'Parçacık kalitesi', type: 'select', options: [['low', 'Düşük'], ['medium', 'Orta'], ['high', 'Yüksek']], get: () => g.particles, set: (v) => { g.particles = v; graphicsChanged(); } },
          { label: 'Hava efektleri', type: 'toggle', get: () => g.weather, set: (v) => { g.weather = v; graphicsChanged(); } },
          { label: 'FPS sınırı', type: 'select', options: [['0', 'Sınırsız (VSync)'], ['60', '60'], ['120', '120'], ['144', '144'], ['240', '240']], get: () => String(g.maxFps), set: (v) => { g.maxFps = Number(v); Settings.save(); } },
          { label: 'FPS göster', type: 'toggle', get: () => g.showFps, set: (v) => { g.showFps = v; Settings.save(); } },
        ];
      case 'audio':
        return [
          { label: 'Ana ses', type: 'range', min: 0, max: 1, step: 0.01, get: () => a.master, set: (v) => { a.master = v; Settings.save(); }, fmt: (v) => Math.round(v * 100) + '%' },
          { label: 'Efektler (silah, ayak sesi, yetenek)', type: 'range', min: 0, max: 1, step: 0.01, get: () => a.sfx, set: (v) => { a.sfx = v; Settings.save(); }, fmt: (v) => Math.round(v * 100) + '%' },
          { label: 'Arayüz sesleri', type: 'range', min: 0, max: 1, step: 0.01, get: () => a.ui, set: (v) => { a.ui = v; Settings.save(); this.app.audio.play('ui_click', 0.6); }, fmt: (v) => Math.round(v * 100) + '%' },
          { label: 'Karakter replikleri', type: 'range', min: 0, max: 1, step: 0.01, get: () => a.voice, set: (v) => { a.voice = v; Settings.save(); }, fmt: (v) => Math.round(v * 100) + '%' },
          { label: 'Menü müziği', type: 'range', min: 0, max: 1, step: 0.01, get: () => a.music, set: (v) => { a.music = v; Settings.save(); }, fmt: (v) => Math.round(v * 100) + '%' },
        ];
      default:
        return [];
    }
  }

  render() {
    this.xe?.dispose();
    this.xe = null;
    const tabs: Array<[Tab, string]> = [['game', 'OYNANIŞ'], ['keys', 'TUŞ ATAMA'], ['graphics', 'GRAFİK'], ['audio', 'SES'], ['crosshair', 'NİŞANGAH']];
    this.el.innerHTML = `<div class="st-head"><h2>AYARLAR</h2><div class="st-tabs">${tabs.map(([t, l]) => `<button data-t="${t}" class="${t === this.tab ? 'on' : ''}">${l}</button>`).join('')}</div><button class="st-close">✕ KAPAT</button></div><div class="st-body"></div>`;
    this.el.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) =>
      b.addEventListener('click', () => {
        this.tab = b.dataset.t as Tab;
        this.app.audio.play('ui_click', 0.4);
        this.render();
      }),
    );
    this.el.querySelector('.st-close')!.addEventListener('click', () => this.onClose());
    const body = this.el.querySelector('.st-body') as HTMLElement;
    if (this.tab === 'crosshair') {
      const wrap = document.createElement('div');
      wrap.className = 'st-xe';
      body.appendChild(wrap);
      this.xe = new CrosshairEditor(wrap);
      this.xe.el.classList.add('embedded');
      return;
    }
    if (this.tab === 'keys') {
      const keys = Object.keys(ACTION_LABELS) as ActionName[];
      body.innerHTML = `<div class="st-keys">${keys.map((k) => `<div class="st-row"><span>${ACTION_LABELS[k]}</span><button class="st-key" data-k="${k}">${keyLabel(Settings.data.keys[k])}</button></div>`).join('')}</div><button class="st-reset">Varsayılan tuşlar</button><p class="st-note">Sol tık: ateş · Sağ tık: nişan / alternatif atış (sabit)</p>`;
      body.querySelectorAll<HTMLButtonElement>('.st-key').forEach((b) =>
        b.addEventListener('click', () => {
          b.textContent = '… bir tuşa bas';
          b.classList.add('wait');
          this.app.input.captureNext = (code) => {
            if (code !== 'Escape') {
              const k = b.dataset.k as ActionName;
              // swap duplicates
              for (const other of keys) if (Settings.data.keys[other] === code) Settings.data.keys[other] = Settings.data.keys[k];
              Settings.data.keys[k] = code;
              Settings.save();
            }
            this.render();
          };
        }),
      );
      body.querySelector('.st-reset')!.addEventListener('click', () => {
        Settings.resetKeys();
        this.render();
      });
      return;
    }
    const rows = this.rows();
    body.innerHTML = rows
      .map((r, i) => {
        const v = r.get();
        let ctl = '';
        if (r.type === 'range') ctl = `<input type="range" data-i="${i}" min="${r.min}" max="${r.max}" step="${r.step}" value="${v}"><b>${r.fmt ? r.fmt(v as number) : Number(v).toFixed(2)}</b>`;
        else if (r.type === 'toggle') ctl = `<label class="st-toggle"><input type="checkbox" data-i="${i}" ${v ? 'checked' : ''}><i></i></label>`;
        else if (r.type === 'select') ctl = `<select data-i="${i}">${r.options!.map(([val, l]) => `<option value="${val}" ${val === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
        else ctl = `<input type="text" data-i="${i}" value="${String(v)}" maxlength="16">`;
        return `<div class="st-row"><span>${r.label}</span><div class="st-ctl">${ctl}</div></div>`;
      })
      .join('');
    body.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-i]').forEach((inp) => {
      const r = rows[Number(inp.dataset.i)];
      const ev = inp instanceof HTMLInputElement && (inp.type === 'range' || inp.type === 'text') ? 'input' : 'change';
      inp.addEventListener(ev, () => {
        if (r.type === 'toggle') r.set((inp as HTMLInputElement).checked);
        else if (r.type === 'range') {
          const val = Number(inp.value);
          r.set(val);
          const b = inp.parentElement!.querySelector('b');
          if (b) b.textContent = r.fmt ? r.fmt(val) : val.toFixed(2);
        } else r.set(inp.value);
        if (this.tab === 'graphics' && r.label !== 'Kalite ön ayarı') {
          const sel = body.querySelector('select[data-i="0"]') as HTMLSelectElement | null;
          if (sel) sel.value = Settings.g.preset;
        }
      });
    });
  }

  dispose() {
    this.xe?.dispose();
    this.el.remove();
  }
}
