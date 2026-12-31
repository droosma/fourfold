import { MAX_NAME_LENGTH, PlayerName } from '@fourfold/protocol';
import { useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import buttons from '../ui/Button.module.css';
import { keepFocusInside } from '../ui/keepFocusInside';
import sheet from '../ui/Sheet.module.css';
import styles from './NameSheet.module.css';

type Props = {
  initial?: string;
  onSubmit(name: string): Promise<boolean>;
  onClose?(): void;
};

export function NameSheet({ initial = '', onSubmit, onClose }: Props) {
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = PlayerName.safeParse(value);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!name.success || saving) return;
    setSaving(true);
    setFailed(false);
    const saved = await onSubmit(name.data);
    setFailed(!saved);
    setSaving(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') onClose?.();
    if (event.key === 'Tab') keepFocusInside(event);
  }

  return (
    <div className={sheet.backdrop} onKeyDown={onKeyDown}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="name-title"
        className={`${sheet.sheet} ${styles.form}`}
        onSubmit={save}
      >
        <h2 id="name-title">What is your name?</h2>
        <label>
          Display name
          <input
            value={value}
            maxLength={MAX_NAME_LENGTH}
            autoFocus
            autoComplete="nickname"
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        {failed && <p role="alert">Your name was not saved. Try again.</p>}
        <button type="submit" className={buttons.go} disabled={!name.success || saving}>
          Continue
        </button>
        {onClose && (
          <button type="button" className={buttons.button} onClick={onClose}>
            Cancel
          </button>
        )}
      </form>
    </div>
  );
}
