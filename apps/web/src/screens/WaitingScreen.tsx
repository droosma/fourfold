import type { Pace } from '@fourfold/protocol';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cancelGame, inviteLink } from '../data/games';
import { formatTimeLeft } from '../data/relaxed';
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

function everySecond(changed: () => void) {
  const timer = setInterval(changed, 1000);
  return () => clearInterval(timer);
}

function LinkTime({ endsAt }: { endsAt: number }) {
  const minutes = useSyncExternalStore(everySecond, () =>
    Math.max(0, Math.ceil((endsAt - Date.now()) / 60_000)),
  );
  if (minutes === 0) return ' The link has stopped working.';
  return ` It works for ${minutes} more ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

function LongLinkTime({ endsAt }: { endsAt: number }) {
  const left = useSyncExternalStore(everySecond, () =>
    endsAt > Date.now() ? formatTimeLeft(endsAt, Date.now()) : null,
  );
  if (left === null) return ' The link has stopped working.';
  return ` The link stops working in ${left}.`;
}

type Props = { gameId: string; pace: Pace; linkEndsAt: number | null; onHome(): void };

export function WaitingScreen({ gameId, pace, linkEndsAt, onHome }: Props) {
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const keep = useCallback(() => setAsking(false), []);
  const link = inviteLink(gameId, pace);
  const Time = pace === 'relaxed' ? LongLinkTime : LinkTime;
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function stop() {
    setAsking(false);
    setBusy(true);
    setFailed(false);
    const result = await cancelGame(gameId);
    if (!mounted.current) return;
    if (result === 'cancelled' || result === 'gone') onHome();
    else if (result === 'signed-out') window.location.replace(signInHash(`#/game/${gameId}`));
    else {
      setBusy(false);
      setFailed(result === 'failed');
    }
  }

  return (
    <Notice title="Waiting for someone" onHome={onHome}>
      <p>
        Send this link to the person you want to play with.
        {linkEndsAt !== null && <Time endsAt={linkEndsAt} />}
      </p>
      {pace === 'relaxed' && <p>You can leave, your game waits here.</p>}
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
