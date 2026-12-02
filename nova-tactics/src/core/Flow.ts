import type { App } from './App';
import { MainMenu } from '../ui/MainMenu';
import { AgentSelectScreen } from '../ui/AgentSelectScreen';
import { MatchScreen } from './MatchScreen';
import { RangeScreen } from './RangeScreen';
import { ArmoryScreen } from '../ui/ArmoryScreen';
import { EndScreen } from '../ui/EndScreen';
import { botFactory } from '../ai/BotManager';
import { Settings } from './Settings';

/** Screen navigation: main menu ↔ agent select ↔ match ↔ end screen, range, agents, armory. */
export class Flow {
  constructor(private app: App) {}

  menu = () => {
    this.app.setScreen(
      new MainMenu({
        play: (mapId, observer) => (observer ? this.match(mapId, Settings.data.lastAgent, true) : this.agentSelect(mapId)),
        range: () => this.app.setScreen(new RangeScreen(this.menu)),
        agents: () => this.app.setScreen(new AgentSelectScreen({ mode: 'browse', title: 'KARAKTERLER', onBack: this.menu })),
        armory: () => this.app.setScreen(new ArmoryScreen(this.menu)),
      }),
    );
  };

  agentSelect(mapId: string) {
    this.app.setScreen(
      new AgentSelectScreen({
        mode: 'pick',
        title: 'AJANINI SEÇ',
        timer: 60,
        onBack: this.menu,
        onPick: (agentId) => this.match(mapId, agentId),
      }),
    );
  }

  match(mapId: string, agentId: string, observer = false) {
    if (!observer) {
      Settings.data.lastAgent = agentId;
      Settings.save();
    }
    this.app.setScreen(
      new MatchScreen({
        mapId,
        agentId,
        observer,
        botFactory,
        onExit: (res) => {
          if (res) this.app.setScreen(new EndScreen(res, this.menu));
          else this.menu();
        },
      }),
    );
  }
}
