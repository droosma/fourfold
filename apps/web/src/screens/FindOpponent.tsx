import { useEffect } from 'react';
import { usePace } from '../data/pace';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { keepFocusInside } from '../ui/keepFocusInside';
import sheet from '../ui/Sheet.module.css';
import styles from './DeleteAccountSheet.module.css';
import { NotificationOffer } from './NotificationSetting';
import { PaceChoice } from './PaceChoice';
import { ServerAway } from './ServerAway';
import { useSearch } from './useSearch';

const RETURN_TO = '#/';

type Props = {
  onOpenGame(gameId: string): void;
  onSearchLive(): void;
  onWaiting(): void;
  onFailed(): void;
  onClose(): void;
};

export function FindOpponent({ onOpenGame, onSearchLive, onWaiting, onFailed, onClose }: Props) {
  const { state, reload } = usePlayer();
  const [pace, setPace] = usePace();
  const { search, busy, message } = useSearch({
    returnTo: RETURN_TO,
    onOpenGame,
    onWaiting,
    onFailed,
  });
  const mustSignIn =
    state.status === 'signed-out' || (state.status === 'signed-in' && !state.player.nameChosen);
  const ready = state.status === 'signed-in' && !mustSignIn;
  const live = pace === 'live';

  useEffect(() => {
    if (mustSignIn) window.location.replace(signInHash(RETURN_TO));
  }, [mustSignIn]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  return (
    <div className={sheet.backdrop}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="find-title"
        tabIndex={-1}
        className={`${sheet.sheet} ${styles.content}`}
        onKeyDown={(event) => {
          if (event.key === 'Tab') keepFocusInside(event);
        }}
      >
        <h2 id="find-title">Find an opponent</h2>
        {state.status === 'unreachable' ? (
          <ServerAway onRetry={reload} />
        ) : ready ? (
          <>
            <PaceChoice pace={pace} disabled={busy} autoFocus onChange={setPace} />
            {!live && (
              <>
                <p>We look for somebody who wants to play too. We tell you when the game starts.</p>
                <NotificationOffer />
              </>
            )}
            {message && <p role="alert">{message}</p>}
            <button
              type="button"
              className={buttons.go}
              disabled={busy}
              onClick={() => (live ? onSearchLive() : void search())}
            >
              Search
            </button>
          </>
        ) : (
          <p role="status">Loading…</p>
        )}
        <button type="button" className={buttons.button} disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
