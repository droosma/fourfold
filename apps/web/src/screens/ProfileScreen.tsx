import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import { InstallOffer } from '../pwa/InstallOffer';
import buttons from '../ui/Button.module.css';
import { PrivacyLink } from '../ui/PrivacyLink';
import { useMounted } from '../ui/useMounted';
import { Blocked } from './Blocked';
import { DeleteAccountSheet } from './DeleteAccountSheet';
import { NameSheet } from './NameSheet';
import { NotificationSetting } from './NotificationSetting';
import { OnlineSwitch } from './OnlineSwitch';
import { PlayerNumbers } from './PlayerNumbers';
import { ServerAway } from './ServerAway';
import styles from './ProfileScreen.module.css';

type Props = {
  onHome(): void;
};

const signIn = () => window.location.replace(signInHash('#/profile'));

export function ProfileScreen({ onHome }: Props) {
  const { state, rename, setShowOnline, signOut, deleteAccount, reload } = usePlayer();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const leaving = useRef(false);
  const mounted = useMounted();
  const signedOut = state.status === 'signed-out';

  useEffect(() => {
    if (signedOut && !leaving.current) signIn();
  }, [signedOut]);

  async function leave(end: () => Promise<boolean>) {
    leaving.current = true;
    let done: boolean;
    try {
      done = await end();
    } catch (error) {
      leaving.current = false;
      throw error;
    }
    if (!mounted.current) return;
    if (done) onHome();
    else signIn();
  }

  function onSignOut() {
    setSigningOut(true);
    setSignOutFailed(false);
    leave(signOut).catch(() => {
      setSigningOut(false);
      setSignOutFailed(true);
    });
  }

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <button type="button" className={buttons.button} onClick={onHome}>
          Home
        </button>
        <h1>Profile</h1>
      </header>
      {state.status === 'loading' && <p role="status">Loading…</p>}
      {state.status === 'unreachable' && <ServerAway onRetry={reload} />}
      {state.status === 'signed-in' && (
        <>
          <p className={styles.name}>{state.player.name}</p>
          <PlayerNumbers />
          <OnlineSwitch on={state.player.showOnline} onChange={setShowOnline} />
          <NotificationSetting playerId={state.player.id} />
          <Blocked onSignedOut={signIn} />
          <button type="button" className={buttons.button} onClick={() => setRenaming(true)}>
            Change name
          </button>
          <button
            type="button"
            className={buttons.button}
            disabled={signingOut}
            onClick={onSignOut}
          >
            Sign out
          </button>
          {signOutFailed && <p role="alert">Sign-out did not work. Try again.</p>}
          <button
            type="button"
            className={styles.delete}
            disabled={signingOut}
            onClick={() => setDeleting(true)}
          >
            Delete account
          </button>
          {renaming && (
            <NameSheet
              initial={state.player.name}
              onSubmit={async (name) => {
                const saved = await rename(name);
                if (saved) setRenaming(false);
                return saved;
              }}
              onClose={() => setRenaming(false)}
            />
          )}
        </>
      )}
      <InstallOffer />
      <PrivacyLink />
      {deleting && (
        <DeleteAccountSheet
          onDelete={() => leave(deleteAccount)}
          onClose={() => setDeleting(false)}
        />
      )}
    </div>
  );
}
