import './ui/base.css';
import './ui/hud.css';
import { App } from './core/App';
import { SandboxScreen } from './core/SandboxScreen';

function boot() {
  const app = new App();
  app.setScreen(new SandboxScreen());
  const b = document.getElementById('boot');
  if (b) {
    (b.querySelector('.boot-bar i') as HTMLElement).style.width = '100%';
    setTimeout(() => b.classList.add('hide'), 200);
  }
}

boot();
