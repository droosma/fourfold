import type { Pace } from '@fourfold/protocol';
import { useEffect, useRef, useState } from 'react';
import { useBlocked } from '../data/blocks';
import { AddFriend } from '../screens/AddFriend';
import { BlockSheet } from '../screens/Block';
import buttons from '../ui/Button.module.css';
import { keepFocusInside } from '../ui/keepFocusInside';
import sheet from '../ui/Sheet.module.css';
import styles from './TableMenu.module.css';

type Props = {
  gameId: string;
  opponent: string;
  pace: Pace;
  over: boolean;
  /** True while a move cannot be sent. */
  blocked: boolean;
  onHome(): void;
  onResign(): void;
};

export function TableMenu({ gameId, opponent, pace, over, blocked, onHome, onResign }: Props) {
  const [open, setOpen] = useState<'menu' | 'confirm' | 'block' | null>(null);
  const isBlocked = useBlocked(gameId);
  const [blockedHere, setBlockedHere] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open !== 'menu') return;
    function onPointerDown(event: PointerEvent) {
      if (!menu.current!.contains(event.target as Node)) setOpen(null);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function close() {
    setOpen(null);
    button.current?.focus();
  }

  function backToMenu() {
    setOpen('menu');
    button.current?.focus();
  }

  return (
    <div
      ref={menu}
      className={styles.menu}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) close();
      }}
    >
      <button
        ref={button}
        type="button"
        className={styles.toggle}
        aria-label="Game menu"
        aria-expanded={open === 'menu'}
        onClick={() => setOpen(open === 'menu' ? null : 'menu')}
      >
        ⋯
      </button>
      <p className={styles.spoken} aria-live="polite">
        {blockedHere ? `${opponent} is blocked` : ''}
      </p>
      {open === 'menu' && (
        <div className={styles.popover}>
          {!over && (
            <p>
              {pace === 'live'
                ? 'You can come back. The clock of your turn goes on.'
                : 'You can leave, your game waits here.'}
            </p>
          )}
          <button type="button" className={buttons.button} onClick={onHome}>
            Home
          </button>
          {!over && (
            <button
              type="button"
              className={buttons.button}
              disabled={blocked}
              onClick={() => setOpen('confirm')}
            >
              Resign
            </button>
          )}
          <AddFriend gameId={gameId} opponent={opponent} />
          {!isBlocked && (
            <button type="button" className={buttons.button} onClick={() => setOpen('block')}>
              Block {opponent}
            </button>
          )}
          {isBlocked && <p aria-hidden={blockedHere}>{opponent} is blocked</p>}
        </div>
      )}
      {open === 'block' && (
        <BlockSheet
          gameId={gameId}
          name={opponent}
          onBlocked={() => {
            setBlockedHere(true);
            backToMenu();
          }}
          onClose={backToMenu}
        />
      )}
      {open === 'confirm' && !over && (
        <div className={sheet.backdrop}>
          <section
            className={sheet.sheet}
            role="dialog"
            aria-modal="true"
            aria-label="Resign this game?"
            onKeyDown={keepFocusInside}
          >
            <h2 className={styles.title}>Resign this game?</h2>
            <div className={styles.actions}>
              <button
                type="button"
                className={buttons.button}
                disabled={blocked}
                onClick={() => {
                  onResign();
                  close();
                }}
              >
                Resign
              </button>
              <button type="button" className={buttons.go} autoFocus onClick={close}>
                Keep playing
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
