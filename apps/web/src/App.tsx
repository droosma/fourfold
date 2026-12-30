import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { loadGame } from './game/savedGame';
import { useBotGame } from './game/useBotGame';
import { HomeScreen } from './screens/HomeScreen';
import { TableScreen } from './screens/TableScreen';
import { AppFrame } from './ui/AppFrame';
import { EmptyPage } from './ui/EmptyPage';

export type Route = 'home' | 'game' | 'rules';

const HASHES: Record<Route, string> = { home: '#/', game: '#/game', rules: '#/rules' };

function routeOf(hash: string): Route {
  if (hash === HASHES.game) return 'game';
  if (hash === HASHES.rules) return 'rules';
  return 'home';
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

function go(route: Route) {
  window.location.hash = HASHES[route];
}

type GameProps = { start: Parameters<typeof useBotGame>[0]; onStarted(): void; onHome(): void };

function Game({ start, onStarted, onHome }: GameProps) {
  const game = useBotGame(start);
  useEffect(onStarted, [onStarted]);
  return <TableScreen game={game} onHome={onHome} />;
}

export function App() {
  const route = useSyncExternalStore(subscribe, () => routeOf(window.location.hash));
  const [start, setStart] = useState<GameProps['start']>('saved');
  const resume = useCallback(() => setStart('saved'), []);
  return (
    <AppFrame>
      {route === 'home' && (
        <HomeScreen
          saved={loadGame() !== null}
          onStart={(level) => {
            setStart({ level, seed: String(Date.now()) });
            go('game');
          }}
          onContinue={() => go('game')}
          onRules={() => go('rules')}
        />
      )}
      {route === 'game' && <Game start={start} onStarted={resume} onHome={() => go('home')} />}
      {route === 'rules' && <EmptyPage title="How to play" onBack={() => go('home')} />}
    </AppFrame>
  );
}
