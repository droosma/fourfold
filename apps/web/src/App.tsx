import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { isSignInHash, readSignInHash } from './data/signInRoute';
import { FRIEND_LINK_ROUTE, friendCodeOf, keepOpenedCode } from './data/friendLink';
import { useSignOfLife } from './data/signOfLife';
import { loadGame } from './game/savedGame';
import { newSeed } from './game/newSeed';
import { useBotGame } from './game/useBotGame';
import { loadLevel } from './botLevel';
import type { BotLevel } from './botLevel';
import { HomeScreen } from './screens/HomeScreen';
import { GamesScreen } from './screens/GamesScreen';
import { TableScreen } from './screens/TableScreen';
import { GameScreen } from './screens/GameScreen';
import { AppFrame } from './ui/AppFrame';
import { RulesScreen } from './screens/RulesScreen';
import { SignInScreen } from './screens/SignInScreen';
import { InvitedScreen } from './screens/InvitedScreen';
import { NewGameScreen } from './screens/NewGameScreen';
import { SearchScreen } from './screens/SearchScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { FriendsScreen } from './screens/FriendsScreen';
import { FriendLinkScreen } from './screens/FriendLinkScreen';

export type Route =
  | 'home'
  | 'bot'
  | 'new'
  | 'games'
  | 'search'
  | 'friends'
  | 'friend'
  | 'online'
  | 'invited'
  | 'rules'
  | 'profile'
  | 'signin';

const HASHES: Record<Exclude<Route, 'friend' | 'online' | 'invited' | 'signin'>, string> = {
  home: '#/',
  bot: '#/bot',
  new: '#/new',
  games: '#/games',
  search: '#/search',
  friends: '#/friends',
  rules: '#/rules',
  profile: '#/profile',
};

const gameIdOf = (hash: string) =>
  /^#\/game\/([^/?]+)(\?invite=1(&pace=relaxed)?)?$/.exec(hash)?.[1];
const isInvite = (hash: string) => hash.includes('?invite=1');
const paceOf = (hash: string) => (hash.endsWith('&pace=relaxed') ? 'relaxed' : 'live');
const lacksGameId = (hash: string) => hash === '#/game' || hash === '#/game/';

function routeOf(hash: string): Route {
  if (hash === HASHES.bot || lacksGameId(hash)) return 'bot';
  if (gameIdOf(hash)) return isInvite(hash) ? 'invited' : 'online';
  if (hash === HASHES.new) return 'new';
  if (hash === HASHES.games) return 'games';
  if (hash === HASHES.search) return 'search';
  if (hash === HASHES.friends) return 'friends';
  if (hash === FRIEND_LINK_ROUTE || friendCodeOf(hash)) return 'friend';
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
  const gameId = gameIdOf(hash);
  const friendCode = friendCodeOf(hash);
  useSignOfLife(route !== 'home' && route !== 'games');
  const [start, setStart] = useState<GameProps['start']>('saved');
  const [round, setRound] = useState(0);
  const resume = useCallback(() => setStart('saved'), []);
  const openGame = (id: string) => {
    window.location.hash = `#/game/${id}`;
  };
  const playBotInstead = () => {
    const saved = loadGame();
    if (!saved || saved.state.result) setStart(newStart(loadLevel()));
    window.location.replace(HASHES.bot);
  };
  useEffect(() => {
    if (lacksGameId(hash)) window.location.replace(HASHES.bot);
  }, [hash]);
  useEffect(() => {
    if (!friendCode) return;
    keepOpenedCode(friendCode);
    window.location.replace(FRIEND_LINK_ROUTE);
  }, [friendCode]);
  return (
    <AppFrame>
      {route === 'home' && (
        <HomeScreen
          saved={loadGame() !== null}
          onStart={(level) => {
            setStart(newStart(level));
            go('bot');
          }}
          onContinue={() => go('bot')}
          onPlayWithSomeone={() => go('new')}
          onSearchLive={() => go('search')}
          onOpenGame={openGame}
          onGames={() => go('games')}
          onFriends={() => go('friends')}
          onRules={() => go('rules')}
          onProfile={() => go('profile')}
        />
      )}
      {route === 'bot' && (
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
      {route === 'online' && <GameScreen key={gameId} gameId={gameId!} onHome={() => go('home')} />}
      {route === 'invited' && (
        <InvitedScreen
          key={gameId}
          gameId={gameId!}
          pace={paceOf(hash)}
          onHome={() => go('home')}
        />
      )}
      {route === 'search' && (
        <SearchScreen
          onHome={() => window.location.replace(HASHES.home)}
          onPlayBot={playBotInstead}
        />
      )}
      {route === 'new' && <NewGameScreen onHome={() => go('home')} />}
      {route === 'games' && <GamesScreen onHome={() => go('home')} onOpenGame={openGame} />}
      {route === 'friends' && <FriendsScreen onHome={() => go('home')} />}
      {route === 'friend' && !friendCode && <FriendLinkScreen onHome={() => go('home')} />}
      {route === 'rules' && <RulesScreen onBack={() => go('home')} />}
      {route === 'profile' && <ProfileScreen onHome={() => go('home')} />}
      {route === 'signin' && <SignInScreen {...readSignInHash(hash)} onHome={() => go('home')} />}
    </AppFrame>
  );
}
