import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { isSignInHash, readSignInHash } from './data/signInRoute';
import { loadGame } from './game/savedGame';
import { newSeed } from './game/newSeed';
import { useBotGame } from './game/useBotGame';
import type { BotLevel } from './botLevel';
import { HomeScreen } from './screens/HomeScreen';
import { TableScreen } from './screens/TableScreen';
import { AppFrame } from './ui/AppFrame';
import { RulesScreen } from './screens/RulesScreen';
import { SignInScreen } from './screens/SignInScreen';
import { ProfileScreen } from './screens/ProfileScreen';

export type Route = 'home' | 'game' | 'rules' | 'profile' | 'signin';

const HASHES: Record<Exclude<Route, 'signin'>, string> = {
  home: '#/',
  game: '#/game',
  rules: '#/rules',
  profile: '#/profile',
};

function routeOf(hash: string): Route {
  if (hash === HASHES.game) return 'game';
  if (hash === HASHES.rules) return 'rules';
  if (hash === HASHES.profile) return 'profile';
  if (isSignInHash(hash)) return 'signin';
  return 'home';
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function go(route: keyof typeof HASHES) {
  window.location.hash = HASHES[route];
}

type GameProps = {
  start: Parameters<typeof useBotGame>[0];
  onStarted(): void;
  onHome(): void;
  onPlayAgain(level: BotLevel): void;
};

function Game({ start, onStarted, onHome, onPlayAgain }: GameProps) {
  const game = useBotGame(start);
  useEffect(onStarted, [onStarted]);
  return <TableScreen game={game} onHome={onHome} onPlayAgain={() => onPlayAgain(game.level)} />;
}

const newStart = (level: BotLevel) => ({ level, seed: newSeed() });

export function App() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const route = routeOf(hash);
  const [start, setStart] = useState<GameProps['start']>('saved');
  const [round, setRound] = useState(0);
  const resume = useCallback(() => setStart('saved'), []);
  return (
    <AppFrame>
      {route === 'home' && (
        <HomeScreen
          saved={loadGame() !== null}
          onStart={(level) => {
            setStart(newStart(level));
            go('game');
          }}
          onContinue={() => go('game')}
          onRules={() => go('rules')}
          onProfile={() => go('profile')}
        />
      )}
      {route === 'game' && (
        <Game
          key={round}
          start={start}
          onStarted={resume}
          onHome={() => go('home')}
          onPlayAgain={(level) => {
            setStart(newStart(level));
            setRound(round + 1);
          }}
        />
      )}
      {route === 'rules' && <RulesScreen onBack={() => go('home')} />}
      {route === 'profile' && <ProfileScreen onHome={() => go('home')} />}
      {route === 'signin' && <SignInScreen {...readSignInHash(hash)} onHome={() => go('home')} />}
    </AppFrame>
  );
}
