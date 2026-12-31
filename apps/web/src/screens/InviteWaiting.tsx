import type { ErrorCode } from '@fourfold/protocol';
import { useState, useSyncExternalStore } from 'react';
import { cancelGame } from '../data/games';
import { forgetInvite } from '../data/invite';
import type { SentInvite } from '../data/invite';
import { formatTimeLeft } from '../data/relaxed';
import { signInHash } from '../data/signInRoute';
import { useInvite } from '../data/useInvite';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import { Notice } from './Notice';

const ENDS = ['invite-declined', 'invite-expired', 'expired'] as const;

type InviteEnd = (typeof ENDS)[number];

export const isInviteEnd = (code: ErrorCode | undefined): code is InviteEnd =>
  ENDS.some((end) => end === code);

export function useTakeBack(gameId: string, onHome: () => void) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useMounted();

  async function send(): Promise<void> {
    setBusy(true);
    setFailed(false);
    const result = await cancelGame(gameId);
    const over = result === 'cancelled' || result === 'gone';
    if (over) forgetInvite(gameId);
    if (!mounted.current) return;
    if (over) return onHome();
    if (result === 'signed-out') window.location.replace(signInHash(`#/game/${gameId}`));
    else {
      setBusy(false);
      setFailed(result === 'failed');
    }
  }

  return { busy, failed, send };
}

function everySecond(changed: () => void) {
  const timer = setInterval(changed, 1000);
  return () => clearInterval(timer);
}

function TimeLeft({ endsAt }: { endsAt: number }) {
  const left = useSyncExternalStore(everySecond, () => formatTimeLeft(endsAt, Date.now()));
  return <p>The invite ends in {left}.</p>;
}

type WaitingProps = {
  sent: SentInvite;
  endsAt: number;
  takeBack: ReturnType<typeof useTakeBack>;
  onHome(): void;
};

export function InviteWaiting({ sent, endsAt, takeBack, onHome }: WaitingProps) {
  return (
    <Notice title={`Waiting for ${sent.name}`} onHome={onHome}>
      <p>{sent.name} sees your invite in Fourfold.</p>
      <TimeLeft endsAt={endsAt} />
      {sent.pace === 'relaxed' && <p>You can leave, your game waits here.</p>}
      {takeBack.failed && <p role="alert">Could not cancel. Try again.</p>}
      <button
        type="button"
        className={buttons.button}
        disabled={takeBack.busy}
        onClick={() => void takeBack.send()}
      >
        Cancel invite
      </button>
    </Notice>
  );
}

type OverProps = { sent: SentInvite; refusal: InviteEnd; onHome(): void };

export function InviteOver({ sent, refusal, onHome }: OverProps) {
  const { gameId, friendshipId, name, pace, endsAt } = sent;
  const { invite, busy, message } = useInvite(`#/game/${gameId}`, (next) => {
    if (next !== gameId) forgetInvite(gameId);
    window.location.replace(`#/game/${next}`);
  });
  const [text] = useState(() => {
    if (refusal === 'invite-declined') return `${name} cannot play now.`;
    if (refusal === 'expired' && Date.now() < endsAt) return 'The invite is over.';
    return `${name} did not answer.`;
  });
  return (
    <Notice onHome={onHome}>
      <p role="alert">{text}</p>
      <p role="status">{message}</p>
      <button
        type="button"
        className={buttons.go}
        disabled={busy}
        onClick={() => void invite({ id: friendshipId, name }, pace)}
      >
        Invite {name} again
      </button>
    </Notice>
  );
}
