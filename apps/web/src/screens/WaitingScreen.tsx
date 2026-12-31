import { useCallback, useState } from 'react';
import { cancelGame, inviteLink } from '../data/games';
import { canShare, shareLink } from '../data/shareLink';
import type { ShareOutcome } from '../data/shareLink';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { Notice } from './Notice';
import { StopGameSheet } from './StopGameSheet';
import styles from './WaitingScreen.module.css';

const SHARE_TEXT = 'Play a game of Fourfold with me';

const OUTCOMES: Partial<Record<ShareOutcome, string>> = {
  copied: 'Link copied',
  failed: 'Could not copy. Select the link and copy it.',
};

export function WaitingScreen({ gameId, onHome }: { gameId: string; onHome(): void }) {
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const keep = useCallback(() => setAsking(false), []);
  const link = inviteLink(gameId);

  async function stop() {
    setAsking(false);
    setBusy(true);
    setFailed(false);
    const result = await cancelGame(gameId);
    if (result === 'cancelled' || result === 'gone') onHome();
    else if (result === 'signed-out') window.location.replace(signInHash(`#/game/${gameId}`));
    else {
      setBusy(false);
      setFailed(result === 'failed');
    }
  }

  return (
    <Notice title="Waiting for someone" onHome={onHome}>
      <p>Send this link to the person you want to play with. It works for 10 minutes.</p>
      <p className={styles.link}>{link}</p>
      <button
        type="button"
        className={buttons.go}
        onClick={() => void shareLink(link, SHARE_TEXT).then(setOutcome)}
      >
        {canShare() ? 'Share the link' : 'Copy the link'}
      </button>
      <p role="status">{outcome && OUTCOMES[outcome]}</p>
      {failed && <p role="alert">Could not cancel. Try again.</p>}
      <button
        type="button"
        className={buttons.button}
        disabled={busy}
        onClick={() => setAsking(true)}
      >
        Cancel game
      </button>
      {asking && <StopGameSheet onStop={() => void stop()} onKeep={keep} />}
    </Notice>
  );
}
