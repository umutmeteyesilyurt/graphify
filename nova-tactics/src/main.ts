import './ui/base.css';
import './ui/hud.css';
import './ui/screens.css';
import { AgentSelectScreen } from './ui/AgentSelectScreen';
import { Settings } from './core/Settings';
import { App } from './core/App';
import { SandboxScreen } from './core/SandboxScreen';
import { GalleryScreen } from './core/debug/GalleryScreen';
import { RangeScreen } from './core/RangeScreen';
import { MatchScreen } from './core/MatchScreen';
import { botFactory } from './ai/BotManager';

function startFlow(app: App) {
  app.setScreen(
    new AgentSelectScreen({
      mode: 'pick',
      title: 'AJANINI SEÇ',
      onPick: (id) => {
        Settings.data.lastAgent = id;
        Settings.save();
        app.setScreen(
          new MatchScreen({
            mapId: Settings.data.lastMap,
            agentId: id,
            botFactory,
            onExit: (res) => {
              if (res) {
                const d = document.createElement('div');
                d.className = 'pause-menu';
                d.innerHTML = `<h2>${res.winner === 0 ? 'ZAFER' : 'YENİLGİ'}</h2><h1 style="font-size:64px;margin:0">${res.score[0]} - ${res.score[1]}</h1><button>DEVAM</button>`;
                d.querySelector('button')!.addEventListener('click', () => {
                  d.remove();
                  startFlow(app);
                });
                app.ui.appendChild(d);
              } else startFlow(app);
            },
          }),
        );
      },
    }),
  );
}

function boot() {
  const app = new App();
  if (location.hash === '#gallery') app.setScreen(new GalleryScreen());
  else if (location.hash === '#sandbox') app.setScreen(new SandboxScreen());
  else if (location.hash.startsWith('#map=')) app.setScreen(new SandboxScreen(location.hash.slice(5)));
  else if (location.hash === '#range') app.setScreen(new RangeScreen());
  else if (location.hash.startsWith('#match=')) app.setScreen(new MatchScreen({ mapId: location.hash.slice(7), agentId: Settings.data.lastAgent, botFactory, onExit: () => location.reload() }));
  else startFlow(app);
  const b = document.getElementById('boot');
  if (b) {
    (b.querySelector('.boot-bar i') as HTMLElement).style.width = '100%';
    setTimeout(() => b.classList.add('hide'), 200);
  }
}

boot();
