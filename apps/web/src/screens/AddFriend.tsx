import type { FriendStatus } from '@fourfold/protocol';
import { useEffect, useRef, useState } from 'react';
import { rememberBlocked, useBlocked } from '../data/blocks';
import { askFriend, friendStatus, limitText } from '../data/friends';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import styles from './Opponent.module.css';

type Props = { gameId: string; opponent: string };

export function AddFriend({ gameId, opponent }: Props) {
  const [status, setStatus] = useState<FriendStatus | 'gone' | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const line = useRef<HTMLParagraphElement>(null);
  const mounted = useMounted();
  const blocked = useBlocked(gameId);

  useEffect(() => {
    let current = true;
    void friendStatus(gameId).then((loaded) => {
      if (current) setStatus((known) => known ?? loaded);
    });
    return () => {
      current = false;
    };
  }, [gameId]);

  async function ask() {
    line.current?.focus();
    setBusy(true);
    setMessage('');
    const result = await askFriend(gameId);
    if (!mounted.current) return;
    setBusy(false);
    if (result.ok) setStatus(result.friend);
    else if (result.reason === 'signed-out') {
      window.location.replace(signInHash(window.location.hash));
    } else if (result.reason === 'blocked') rememberBlocked(gameId);
    else if (result.reason === 'player-gone') {
      setStatus('gone');
      setMessage(`${opponent} deleted the account.`);
    } else if (result.reason === 'limit') setMessage(limitText(result, opponent));
    else setMessage('Could not send your request. Try again.');
  }

  const said = status === 'asked' ? 'Request sent' : status === 'friend' ? 'Friends' : message;

  return (
    <>
      {!blocked && (status === null || status === 'none') && (
        <button
          type="button"
          className={buttons.button}
          disabled={status === null || busy}
          onClick={() => void ask()}
        >
          Add friend
        </button>
      )}
      <p ref={line} className={styles.line} aria-live="polite" tabIndex={-1}>
        {blocked ? '' : said}
      </p>
    </>
  );
}
