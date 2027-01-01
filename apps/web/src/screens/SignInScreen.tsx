import type { AuthConfig } from '@fourfold/protocol';
import { useEffect, useState } from 'react';
import { treeArt } from '../art';
import { chooseTestPlayer, readAuthConfig } from '../data/api';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { PrivacyLink } from '../ui/PrivacyLink';
import { NameSheet } from './NameSheet';
import { ServerAway } from './ServerAway';
import styles from './SignInScreen.module.css';

const TEST_PLAYERS = ['Ana', 'Ben'];

type Props = {
  returnTo: string;
  failed: boolean;
  onHome(): void;
};

type WaysProps = {
  config: AuthConfig;
  returnTo: string;
  onChosen(): void;
};

function Ways({ config, returnTo, onChosen }: WaysProps) {
  const testPlayers = import.meta.env.DEV && config.dev;
  if (!config.google && !testPlayers) {
    return <p>Signing in is not possible right now. You can play against the bot.</p>;
  }
  return (
    <>
      {config.google && (
        <a
          className={`${buttons.go} ${styles.google}`}
          href={`/api/auth/google/start?returnTo=${encodeURIComponent(signInHash(returnTo))}`}
        >
          Continue with Google
        </a>
      )}
      {testPlayers &&
        TEST_PLAYERS.map((name) => (
          <button
            key={name}
            type="button"
            className={buttons.button}
            onClick={() => {
              chooseTestPlayer(name);
              onChosen();
            }}
          >
            Play as {name}
          </button>
        ))}
    </>
  );
}

export function SignInScreen({ returnTo, failed, onHome }: Props) {
  const { state, rename, reload } = usePlayer();
  const [config, setConfig] = useState<AuthConfig | 'unreachable'>();
  const [attempt, setAttempt] = useState(0);
  const confirmed = state.status === 'signed-in' && state.player.nameChosen;
  const signedOut = state.status === 'signed-out';

  useEffect(() => {
    if (confirmed) window.location.replace(returnTo);
  }, [confirmed, returnTo]);

  useEffect(() => {
    if (!signedOut) return;
    let mounted = true;
    void readAuthConfig().then((read) => {
      if (mounted) setConfig(read ?? 'unreachable');
    });
    return () => {
      mounted = false;
    };
  }, [signedOut, attempt]);

  const retryConfig = () => {
    setConfig(undefined);
    setAttempt((count) => count + 1);
  };

  return (
    <div className={styles.screen}>
      <header className={styles.hero}>
        <img src={treeArt.hornbeam} alt="" />
        <h1>Sign in</h1>
      </header>
      <div className={styles.actions}>
        {state.status === 'loading' && <p role="status">Loading…</p>}
        {state.status === 'unreachable' && <ServerAway onRetry={reload} />}
        {signedOut && failed && <p role="alert">Sign-in did not work. Try again.</p>}
        {signedOut && config === undefined && <p role="status">Loading…</p>}
        {signedOut && config === 'unreachable' && <ServerAway onRetry={retryConfig} />}
        {signedOut && typeof config === 'object' && (
          <Ways config={config} returnTo={returnTo} onChosen={reload} />
        )}
        <button type="button" className={buttons.button} onClick={onHome}>
          Home
        </button>
        <PrivacyLink />
      </div>
      {state.status === 'signed-in' && !state.player.nameChosen && (
        <NameSheet initial={state.player.name} onSubmit={rename} onClose={onHome} />
      )}
    </div>
  );
}
