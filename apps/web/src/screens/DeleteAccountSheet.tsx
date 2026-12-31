import { useEffect, useState } from 'react';
import { OpenGamesError } from '../data/player';
import buttons from '../ui/Button.module.css';
import { keepFocusInside } from '../ui/keepFocusInside';
import sheet from '../ui/Sheet.module.css';
import styles from './DeleteAccountSheet.module.css';

const FAILURES = {
  'open-games': 'You have open games. Finish, resign or cancel them first.',
  unknown: 'We could not confirm that your account was deleted. Try again.',
};

type Props = {
  onDelete(): Promise<void>;
  onClose(): void;
};

export function DeleteAccountSheet({ onDelete, onClose }: Props) {
  const [deleting, setDeleting] = useState(false);
  const [failure, setFailure] = useState<keyof typeof FAILURES | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !deleting) onClose();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [deleting, onClose]);

  async function confirm() {
    setDeleting(true);
    setFailure(null);
    try {
      await onDelete();
    } catch (error) {
      setFailure(error instanceof OpenGamesError ? 'open-games' : 'unknown');
      setDeleting(false);
    }
  }

  return (
    <div className={sheet.backdrop}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-title"
        className={`${sheet.sheet} ${styles.content}`}
        onKeyDown={(event) => {
          if (event.key === 'Tab') keepFocusInside(event);
        }}
      >
        <h2 id="delete-title">Delete your account?</h2>
        <p>Your name and your sign-in are deleted. This cannot be undone.</p>
        <p>The game against the bot stays on this device.</p>
        {failure && <p role="alert">{FAILURES[failure]}</p>}
        <button
          type="button"
          className={buttons.button}
          disabled={deleting}
          onClick={() => void confirm()}
        >
          Delete my account
        </button>
        <button
          type="button"
          className={buttons.go}
          autoFocus
          disabled={deleting}
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
