import type { BlockItem } from '@fourfold/protocol';
import { useEffect, useRef, useState } from 'react';
import { forgetBlocked, loadBlocks, unblockPlayer } from '../data/blocks';
import buttons from '../ui/Button.module.css';
import { useMounted } from '../ui/useMounted';
import styles from './Blocked.module.css';

export function Blocked({ onSignedOut }: { onSignedOut(): void }) {
  const [blocks, setBlocks] = useState<BlockItem[] | 'failed'>([]);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const line = useRef<HTMLParagraphElement>(null);
  const mounted = useMounted();

  useEffect(() => {
    let current = true;
    void loadBlocks().then(
      (loaded) => {
        if (!current) return;
        if (loaded) setBlocks(loaded.blocks);
        else onSignedOut();
      },
      () => {
        if (current) setBlocks('failed');
      },
    );
    return () => {
      current = false;
    };
  }, [attempt, onSignedOut]);

  async function unblock({ id, name }: BlockItem) {
    line.current?.focus();
    setBusy(true);
    setMessage('');
    const result = await unblockPlayer(id);
    if (result === 'unblocked') forgetBlocked();
    if (!mounted.current) return;
    setBusy(false);
    if (result === 'signed-out') return onSignedOut();
    if (result === 'failed') return setMessage(`Could not unblock ${name}. Try again.`);
    setMessage(`${name} is not blocked now.`);
    setBlocks((list) => (list === 'failed' ? list : list.filter((item) => item.id !== id)));
  }

  return (
    <>
      {blocks === 'failed' && (
        <>
          <p role="alert">Your blocked players did not load.</p>
          <button type="button" className={buttons.button} onClick={() => setAttempt(attempt + 1)}>
            Try again
          </button>
        </>
      )}
      {blocks !== 'failed' && blocks.length > 0 && (
        <section aria-labelledby="blocked-title">
          <h2 id="blocked-title" className={styles.title}>
            Blocked players
          </h2>
          <ul className={styles.list}>
            {blocks.map((item) => (
              <li key={item.id} className={styles.row}>
                <span>{item.name}</span>
                <button
                  type="button"
                  className={buttons.button}
                  aria-label={`Unblock ${item.name}`}
                  disabled={busy}
                  onClick={() => void unblock(item)}
                >
                  Unblock
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p ref={line} aria-live="polite" tabIndex={-1}>
        {message}
      </p>
    </>
  );
}
