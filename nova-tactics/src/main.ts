import './ui/base.css';
import { App } from './core/App';
import { ShowcaseScreen } from './core/ShowcaseScreen';

function boot() {
  const app = new App();
  app.setScreen(new ShowcaseScreen());
  const cross = document.createElement('div');
  cross.className = 'dev-cross';
  app.ui.appendChild(cross);
  const b = document.getElementById('boot');
  if (b) {
    (b.querySelector('.boot-bar i') as HTMLElement).style.width = '100%';
    setTimeout(() => b.classList.add('hide'), 200);
  }
}

boot();
