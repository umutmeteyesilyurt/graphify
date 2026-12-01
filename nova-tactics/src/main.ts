import './ui/base.css';
import './ui/hud.css';
import { App } from './core/App';
import { SandboxScreen } from './core/SandboxScreen';
import { GalleryScreen } from './core/debug/GalleryScreen';

function boot() {
  const app = new App();
  app.setScreen(location.hash === '#gallery' ? new GalleryScreen() : new SandboxScreen());
  const b = document.getElementById('boot');
  if (b) {
    (b.querySelector('.boot-bar i') as HTMLElement).style.width = '100%';
    setTimeout(() => b.classList.add('hide'), 200);
  }
}

boot();
