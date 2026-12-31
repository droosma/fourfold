import { useEffect, useState } from 'react';
import { treeArt } from '../art';
import { chooseTestPlayer, devSignInOffered } from '../data/api';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { NameSheet } from './NameSheet';
import styles from './SignInScreen.module.css';

const TEST_PLAYERS = ['Ana', 'Ben'];

type Props = {
  returnTo: string;
  failed: boolean;
  onHome(): void;
};

export function SignInScreen({ returnTo, failed, onHome }: Props) {
  const { state, rename, reload } = usePlayer();
  const [dev, setDev] = useState(false);
  const confirmed = state.status === 'signed-in' && state.player.nameChosen;
  const signedOut = state.status === 'signed-out';

  useEffect(() => {
    if (confirmed) window.location.replace(returnTo);
  }, [confirmed, returnTo]);

  useEffect(() => {
    if (!import.meta.env.DEV || !signedOut) return;
    let mounted = true;
    void devSignInOffered().then((offered) => {
      if (mounted) setDev(offered);
    });
    return () => {
      mounted = false;
    };
  }, [signedOut]);

  return (
    <div className={styles.screen}>
      <header className={styles.hero}>
        <img src={treeArt.hornbeam} alt="" />
        <h1>Sign in</h1>
      </header>
      <div className={styles.actions}>
        {state.status === 'loading' && <p role="status">Loading…</p>}
        {state.status === 'unreachable' && (
          <>
            <p role="alert">The server does not answer. You can still play the bot.</p>
            <button type="button" className={buttons.go} onClick={reload}>
              Try again
            </button>
          </>
        )}
        {state.status === 'signed-out' && (
          <>
            {failed && <p role="alert">Sign-in did not work. Try again.</p>}
            <a
              className={`${buttons.go} ${styles.google}`}
              href={`/api/auth/google/start?returnTo=${encodeURIComponent(signInHash(returnTo))}`}
            >
              Continue with Google
            </a>
            {import.meta.env.DEV &&
              dev &&
              TEST_PLAYERS.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={buttons.button}
                  onClick={() => {
                    chooseTestPlayer(name);
                    reload();
                  }}
                >
                  Play as {name}
                </button>
              ))}
          </>
        )}
        <button type="button" className={buttons.button} onClick={onHome}>
          Home
        </button>
      </div>
      {state.status === 'signed-in' && !state.player.nameChosen && (
        <NameSheet initial={state.player.name} onSubmit={rename} onClose={onHome} />
      )}
    </div>
  );
}
