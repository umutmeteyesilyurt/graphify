/** Sniper scope overlay (black surround, reticle, subtle lens tint). */
export class ScopeOverlay {
  el: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'scope-overlay passthrough';
    this.el.innerHTML = `<div class="scope-lens"></div><div class="scope-h"></div><div class="scope-v"></div><div class="scope-dot"></div><div class="scope-ticks"></div>`;
    parent.appendChild(this.el);
  }
  set(on: boolean, level = 1) {
    this.el.style.display = on ? 'block' : 'none';
    this.el.dataset.level = String(level);
  }
  dispose() {
    this.el.remove();
  }
}
