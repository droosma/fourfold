import type { InviteItem, RematchItem } from '@fourfold/protocol';
import { useEffect, useRef, useState } from 'react';
import { cancelGame } from '../data/games';
import { acceptRematch, declineRematch } from '../data/rematch';
import type { AcceptResult } from '../data/rematch';
import { formatTimeLeft, PACE_TEXT } from '../data/relaxed';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import styles from './WaitingRequests.module.css';

const NOT_SENT = 'Could not send your answer. Try again.';
const INVITE_OVER = 'This invite is over.';
const CLOCK_MS = 10_000;

type Refusal = Exclude<Extract<AcceptResult, { ok: false }>['reason'], 'signed-out'>;

const refusalText = (reason: Refusal, opponent: string): string =>
  ({
    gone: 'This rematch request is over.',
    'too-many-games': `No new game: you or ${opponent} has 5 open games.`,
    'player-gone': `${opponent} deleted the account.`,
    failed: NOT_SENT,
  })[reason];

type Waiting = (InviteItem & { kind: 'invite' }) | (RematchItem & { kind: 'rematch' });

const idOf = ({ kind, gameId, endsAt }: Waiting) => `${kind}:${gameId}:${endsAt}`;

const KIND_TEXT: Record<Waiting['kind'], { title: string; says: string }> = {
  invite: { title: 'Invite from', says: 'invites you' },
  rematch: { title: 'Rematch with', says: 'wants a rematch' },
};

type Props = {
  invites: InviteItem[];
  rematches: RematchItem[];
  returnTo: string;
  onOpenGame(gameId: string): void;
  onChanged(): void;
};

export function WaitingRequests({ invites, rematches, returnTo, onOpenGame, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; request?: string } | null>(null);
  const [answered, setAnswered] = useState<string[]>([]);
  const [, setTick] = useState(0);
  const mounted = useMounted();
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  const now = Date.now();
  const waiting: Waiting[] = [
    ...invites.map((item) => ({ ...item, kind: 'invite' as const })),
    ...rematches.map((item) => ({ ...item, kind: 'rematch' as const })),
  ]
    .filter((request) => request.endsAt > now && !answered.includes(idOf(request)))
    .sort((a, b) => b.askedAt - a.askedAt);

  function over(request: Waiting) {
    setAnswered((ids) => [...ids, idOf(request)]);
    onChanged();
  }

  const signIn = () => window.location.replace(signInHash(returnTo));

  async function accept(request: Waiting) {
    list.current?.focus();
    setMessage(null);
    if (request.kind === 'invite') {
      if (request.endsAt > Date.now()) return onOpenGame(request.gameId);
      setMessage({ text: INVITE_OVER });
      return over(request);
    }
    setBusy(true);
    const result = await acceptRematch(request.gameId);
    if (!mounted.current) return;
    if (result.ok) return onOpenGame(result.gameId);
    setBusy(false);
    if (result.reason === 'signed-out') return signIn();
    const text = refusalText(result.reason, request.opponent);
    if (result.reason === 'failed') setMessage({ text, request: idOf(request) });
    else {
      setMessage({ text });
      over(request);
    }
  }

  async function decline(request: Waiting) {
    list.current?.focus();
    setBusy(true);
    setMessage(null);
    const end = request.kind === 'invite' ? cancelGame : declineRematch;
    const result = await end(request.gameId);
    if (!mounted.current) return;
    setBusy(false);
    if (result === 'signed-out') return signIn();
    if (result === 'failed') setMessage({ text: NOT_SENT, request: idOf(request) });
    else over(request);
  }

  return (
    <div ref={list} className={styles.requests} role="status" aria-atomic="false" tabIndex={-1}>
      {waiting.map((request) => (
        <section
          key={idOf(request)}
          className={styles.request}
          aria-label={`${KIND_TEXT[request.kind].title} ${request.opponent}`}
        >
          <p>
            <strong>{`${request.opponent} ${KIND_TEXT[request.kind].says}`}</strong>
            <small aria-live="off">
              {PACE_TEXT[request.pace]} · {formatTimeLeft(request.endsAt, now)} left
            </small>
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className={buttons.go}
              disabled={busy}
              onClick={() => void accept(request)}
            >
              Play
            </button>
            <button
              type="button"
              className={buttons.button}
              disabled={busy}
              onClick={() => void decline(request)}
            >
              No thanks
            </button>
          </div>
        </section>
      ))}
      {message &&
        (!message.request || waiting.some((request) => idOf(request) === message.request)) && (
          <p className={styles.message}>{message.text}</p>
        )}
    </div>
  );
}
