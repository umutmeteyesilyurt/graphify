import './ui/base.css';
import './ui/hud.css';
import './ui/screens.css';
import './ui/menu.css';
import { Settings } from './core/Settings';
import { App } from './core/App';
import { SandboxScreen } from './core/SandboxScreen';
import { GalleryScreen } from './core/debug/GalleryScreen';
import { RangeScreen } from './core/RangeScreen';
import { MatchScreen } from './core/MatchScreen';
import { botFactory } from './ai/BotManager';
import { Flow } from './core/Flow';
import { preparePortraits } from './ui/AgentSelectScreen';
import { SpectatorScreen } from './net/SpectatorScreen';

async function boot() {
  const app = new App();
  // agent portraits are rendered once, with async GPU read-back, while the loader is visible
  try {
    await preparePortraits(app);
  } catch {
    /* the synchronous fallback renders them on demand */
  }
  if (location.hash === '#gallery') app.setScreen(new GalleryScreen());
  else if (location.hash === '#sandbox') app.setScreen(new SandboxScreen());
  else if (location.hash.startsWith('#map=')) app.setScreen(new SandboxScreen(location.hash.slice(5)));
  else if (location.hash === '#range') app.setScreen(new RangeScreen());
  else if (location.hash.startsWith('#match=')) app.setScreen(new MatchScreen({ mapId: location.hash.slice(7), agentId: Settings.data.lastAgent, botFactory, onExit: () => location.reload() }));
  else if (location.hash.startsWith('#watch=')) app.setScreen(new MatchScreen({ mapId: location.hash.slice(7), agentId: Settings.data.lastAgent, botFactory, observer: true, onExit: () => location.reload() }));
  else if (location.hash === '#spectate') app.setScreen(new SpectatorScreen());
  else new Flow(app).menu();
  const b = document.getElementById('boot');
  if (b) {
    (b.querySelector('.boot-bar i') as HTMLElement).style.width = '100%';
    setTimeout(() => b.classList.add('hide'), 200);
  }
}

void boot();
