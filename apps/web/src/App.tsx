import { useSyncExternalStore } from 'react';
import { HomeScreen } from './screens/HomeScreen';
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

export function App() {
  const route = useSyncExternalStore(subscribe, () => routeOf(window.location.hash));
  return (
    <AppFrame>
      {route === 'home' && (
        <HomeScreen
          saved={false}
          onStart={() => go('game')}
          onContinue={() => go('game')}
          onRules={() => go('rules')}
        />
      )}
      {route === 'game' && <EmptyPage title="Game" onBack={() => go('home')} />}
      {route === 'rules' && <EmptyPage title="How to play" onBack={() => go('home')} />}
    </AppFrame>
  );
}
