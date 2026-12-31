import type { FriendItem, FriendLimit } from '@fourfold/protocol';
import { useEffect, useRef, useState } from 'react';
import { useFriends } from '../data/friends';
import { usePlayer } from '../data/player';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import styles from './FriendsScreen.module.css';
import page from './GamesScreen.module.css';
import { ServerAway } from './ServerAway';

const RETURN_TO = '#/friends';

const signIn = () => window.location.replace(signInHash(RETURN_TO));

function limitText({ error, player }: FriendLimit, name: string): string {
  const what = error === 'too-many-friends' ? '100 friends' : '100 open requests';
  return player === 'you' ? `You already have ${what}.` : `${name} already has ${what}.`;
}

type RequestProps = { request: FriendItem; busy: boolean; onAccept(): void; onDecline(): void };

function Request({ request, busy, onAccept, onDecline }: RequestProps) {
  return (
    <li className={styles.friend}>
      <strong>{request.name}</strong>
      <div className={styles.actions}>
        <button
          type="button"
          className={buttons.go}
          aria-label={`Accept ${request.name}`}
          disabled={busy}
          onClick={onAccept}
        >
          Accept
        </button>
        <button
          type="button"
          className={buttons.button}
          aria-label={`No thanks, ${request.name}`}
          disabled={busy}
          onClick={onDecline}
        >
          No thanks
        </button>
      </div>
    </li>
  );
}

type FriendProps = { friend: FriendItem; busy: boolean; onEnd(): void };

function Friend({ friend, busy, onEnd }: FriendProps) {
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(false);

  return (
    <li className={styles.friend}>
      <strong>{friend.name}</strong>
      {!asking && (
        <button
          type="button"
          className={buttons.button}
          aria-label={`End friendship with ${friend.name}`}
          autoFocus={kept}
          disabled={busy}
          onClick={() => setAsking(true)}
        >
          End friendship
        </button>
      )}
      {asking && (
        <>
          <p className={styles.question}>End your friendship with {friend.name}?</p>
          <div className={styles.actions}>
            <button
              type="button"
              className={buttons.button}
              disabled={busy}
              onClick={() => {
                setAsking(false);
                onEnd();
              }}
            >
              End friendship
            </button>
            <button
              type="button"
              className={buttons.go}
              autoFocus
              onClick={() => {
                setAsking(false);
                setKept(true);
              }}
            >
              Keep
            </button>
          </div>
        </>
      )}
    </li>
  );
}

function Friends() {
  const { friends, requests, failed, signedOut, accept, remove, reload } = useFriends();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mounted = useMounted();
  const status = useRef<HTMLParagraphElement>(null);

  async function answer(send: () => Promise<string | null>) {
    status.current?.focus();
    setBusy(true);
    setMessage(null);
    const text = await send();
    if (!mounted.current) return;
    setBusy(false);
    setMessage(text);
  }

  const onAccept = ({ id, name }: FriendItem) =>
    answer(async () => {
      const result = await accept(id);
      if (result.ok) return `You and ${name} are friends.`;
      if (result.reason === 'signed-out') signIn();
      else if (result.reason === 'over') return 'This friend request is over.';
      else if (result.reason === 'limit') return limitText(result, name);
      else return `Could not accept ${name}. Try again.`;
      return null;
    });

  const onRemove = (id: string, failure: string) =>
    answer(async () => {
      const result = await remove(id);
      if (result === 'signed-out') signIn();
      return result === 'failed' ? failure : null;
    });

  return (
    <>
      {failed && (
        <>
          <p role="alert">Your friends did not load.</p>
          <button type="button" className={buttons.go} onClick={signedOut ? signIn : reload}>
            Try again
          </button>
        </>
      )}
      {!friends && !failed && <p role="status">Loading your friends…</p>}
      <p ref={status} role="status" tabIndex={-1}>
        {message}
      </p>
      {requests.length > 0 && (
        <section aria-labelledby="requests-title">
          <h2 id="requests-title">Requests</h2>
          <ul>
            {requests.map((request) => (
              <Request
                key={request.id}
                request={request}
                busy={busy}
                onAccept={() => void onAccept(request)}
                onDecline={() =>
                  void onRemove(request.id, `Could not answer ${request.name}. Try again.`)
                }
              />
            ))}
          </ul>
        </section>
      )}
      {friends && (
        <section aria-labelledby="friends-title">
          <h2 id="friends-title">Your friends</h2>
          {friends.length === 0 && <p>No friends yet.</p>}
          <ul>
            {friends.map((friend) => (
              <Friend
                key={friend.id}
                friend={friend}
                busy={busy}
                onEnd={() =>
                  void onRemove(
                    friend.id,
                    `Could not end the friendship with ${friend.name}. Try again.`,
                  )
                }
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function FriendsScreen({ onHome }: { onHome(): void }) {
  const { state, reload } = usePlayer();
  const signedOut = state.status === 'signed-out';

  useEffect(() => {
    if (signedOut) signIn();
  }, [signedOut]);

  return (
    <div className={page.screen}>
      <header className={page.header}>
        <button type="button" className={buttons.button} onClick={onHome}>
          Home
        </button>
        <h1>Friends</h1>
      </header>
      {state.status === 'loading' && <p role="status">Loading…</p>}
      {state.status === 'unreachable' && <ServerAway onRetry={reload} />}
      {state.status === 'signed-in' && <Friends />}
    </div>
  );
}
