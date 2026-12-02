import './ui/base.css';
import './ui/hud.css';
import './ui/screens.css';
import { AgentSelectScreen } from './ui/AgentSelectScreen';
import { Settings } from './core/Settings';
import { App } from './core/App';
import { SandboxScreen } from './core/SandboxScreen';
import { GalleryScreen } from './core/debug/GalleryScreen';
import { RangeScreen } from './core/RangeScreen';

function boot() {
  const app = new App();
  if (location.hash === '#gallery') app.setScreen(new GalleryScreen());
  else if (location.hash === '#sandbox') app.setScreen(new SandboxScreen());
  else if (location.hash.startsWith('#map=')) app.setScreen(new SandboxScreen(location.hash.slice(5)));
  else if (location.hash === '#range') app.setScreen(new RangeScreen());
  else
    app.setScreen(
      new AgentSelectScreen({
        mode: 'pick',
        onPick: (id) => {
          Settings.data.lastAgent = id;
          Settings.save();
          app.setScreen(new SandboxScreen());
        },
      }),
    );
  const b = document.getElementById('boot');
  if (b) {
    (b.querySelector('.boot-bar i') as HTMLElement).style.width = '100%';
    setTimeout(() => b.classList.add('hide'), 200);
  }
}

boot();
