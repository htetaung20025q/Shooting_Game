import React from 'react';
import { GameViewport } from './ui/viewport/GameViewport';
import { TacticalHud } from './ui/hud/TacticalHud';
import { MainMenuHub } from './ui/menus/MainMenuHub';
import { GameOverlays } from './ui/menus/Overlays';

export const App: React.FC = () => {
  return (
    <div className="relative w-full h-full overflow-hidden bg-bg-primary text-text-primary">
      <GameViewport />
      <TacticalHud />
      <MainMenuHub />
      <GameOverlays />
    </div>
  );
};

export default App;
