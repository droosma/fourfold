import { useEffect, useRef, useState } from 'react';
import buttons from '../ui/Button.module.css';
import { keepFocusInside } from '../ui/keepFocusInside';
import sheet from '../ui/Sheet.module.css';
import styles from './TableMenu.module.css';

type Props = {
  over: boolean;
  /** True while a move cannot be sent. */
  blocked: boolean;
  onHome(): void;
  onResign(): void;
};

export function TableMenu({ over, blocked, onHome, onResign }: Props) {
  const [open, setOpen] = useState<'menu' | 'confirm' | null>(null);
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
      {open === 'menu' && (
        <div className={styles.popover}>
          {!over && <p>You can come back. The clock of your turn goes on.</p>}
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
        </div>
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
