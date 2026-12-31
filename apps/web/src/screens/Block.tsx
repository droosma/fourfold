import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { blockPlayer, rememberBlocked, useBlocked } from '../data/blocks';
import { signInHash } from '../data/signInRoute';
import buttons from '../ui/Button.module.css';
import { keepFocusInside } from '../ui/keepFocusInside';
import sheet from '../ui/Sheet.module.css';
import { useMounted } from '../ui/useMounted';
import styles from './Opponent.module.css';

type SheetProps = { gameId: string; name: string; onBlocked(): void; onClose(): void };

export function BlockSheet({ gameId, name, onBlocked, onClose }: SheetProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const mounted = useMounted();

  async function block() {
    dialog.current?.focus();
    setBusy(true);
    setMessage(null);
    const result = await blockPlayer(gameId);
    if (result === 'blocked') rememberBlocked(gameId);
    if (!mounted.current) return;
    if (result === 'blocked') return onBlocked();
    if (result === 'signed-out') {
      window.location.replace(signInHash(window.location.hash));
      return;
    }
    setBusy(false);
    setMessage(
      result === 'player-gone'
        ? `${name} deleted the account.`
        : result === 'too-many-blocks'
          ? 'You have blocked 200 players. Unblock one first.'
          : `Could not block ${name}. Try again.`,
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation();
    if (event.key === 'Escape' && !busy) onClose();
    if (event.key === 'Tab') keepFocusInside(event);
  }

  return (
    <div className={sheet.backdrop}>
      <section
        ref={dialog}
        className={sheet.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby="block-title"
        aria-describedby="block-text"
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id="block-title" className={styles.title}>
          Block {name}?
        </h2>
        <p id="block-text" className={styles.text}>
          Your friendship and the requests between you end. You get no friend or rematch requests
          from {name}, and {name} is not told. A running game goes on.
        </p>
        {message !== null && (
          <p className={styles.text} role="alert">
            {message}
          </p>
        )}
        <div className={styles.choices}>
          <button
            type="button"
            className={buttons.button}
            disabled={busy}
            onClick={() => void block()}
          >
            Block
          </button>
          <button type="button" className={buttons.go} autoFocus disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </section>
    </div>
  );
}

export function BlockButton({ gameId, name }: { gameId: string; name: string }) {
  const [asking, setAsking] = useState(false);
  const blocked = useBlocked(gameId);
  const button = useRef<HTMLButtonElement>(null);
  const line = useRef<HTMLParagraphElement>(null);

  return (
    <>
      {!blocked && (
        <button
          ref={button}
          type="button"
          className={buttons.button}
          onClick={() => setAsking(true)}
        >
          Block {name}
        </button>
      )}
      <p ref={line} className={styles.line} aria-live="polite" tabIndex={-1}>
        {blocked ? `${name} is blocked` : ''}
      </p>
      {asking && (
        <BlockSheet
          gameId={gameId}
          name={name}
          onBlocked={() => {
            setAsking(false);
            line.current?.focus();
          }}
          onClose={() => {
            setAsking(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
