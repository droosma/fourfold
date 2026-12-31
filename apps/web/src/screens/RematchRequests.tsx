import type { RematchItem } from '@fourfold/protocol';
import { useRef, useState } from 'react';
import { acceptRematch, declineRematch } from '../data/rematch';
import type { AcceptResult } from '../data/rematch';
import { PACE_TEXT } from '../data/relaxed';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import styles from './RematchRequests.module.css';

const NOT_SENT = 'Could not send your answer. Try again.';

type Refusal = Exclude<Extract<AcceptResult, { ok: false }>['reason'], 'signed-out'>;

const refusalText = (reason: Refusal, opponent: string): string =>
  ({
    gone: 'This rematch request is over.',
    'too-many-games': `No new game: you or ${opponent} has 5 open games.`,
    'player-gone': `${opponent} deleted the account.`,
    failed: NOT_SENT,
  })[reason];

const idOf = ({ gameId, endsAt }: RematchItem) => `${gameId}:${endsAt}`;

type Props = {
  requests: RematchItem[];
  returnTo: string;
  onOpenGame(gameId: string): void;
  onChanged(): void;
};

export function RematchRequests({ requests, returnTo, onOpenGame, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; request?: string } | null>(null);
  const [answered, setAnswered] = useState<string[]>([]);
  const mounted = useMounted();
  const list = useRef<HTMLDivElement>(null);

  function over(request: RematchItem) {
    setAnswered((ids) => [...ids, idOf(request)]);
    onChanged();
  }

  const signIn = () => window.location.replace(signInHash(returnTo));

  async function accept(request: RematchItem) {
    list.current?.focus();
    setBusy(true);
    setMessage(null);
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

  async function decline(request: RematchItem) {
    list.current?.focus();
    setBusy(true);
    setMessage(null);
    const result = await declineRematch(request.gameId);
    if (!mounted.current) return;
    setBusy(false);
    if (result === 'signed-out') return signIn();
    if (result === 'failed') setMessage({ text: NOT_SENT, request: idOf(request) });
    else over(request);
  }

  return (
    <div ref={list} className={styles.requests} role="status" tabIndex={-1}>
      {requests
        .filter((request) => !answered.includes(idOf(request)))
        .map((request) => (
          <section
            key={idOf(request)}
            className={styles.request}
            aria-label={`Rematch with ${request.opponent}`}
          >
            <p>
              <strong>{request.opponent} wants a rematch</strong>
              <small>{PACE_TEXT[request.pace]}</small>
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
        (!message.request || requests.some((request) => idOf(request) === message.request)) && (
          <p className={styles.message}>{message.text}</p>
        )}
    </div>
  );
}
