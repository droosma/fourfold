import { useRef, useState } from 'react';
import styles from './ProfileScreen.module.css';

type Props = { on: boolean; onChange(on: boolean): Promise<boolean> };

export function OnlineSwitch({ on, onChange }: Props) {
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<boolean | null>(null);
  const busy = useRef(false);

  async function change(next: boolean) {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    setPending(next);
    const saved = await onChange(next);
    busy.current = false;
    setPending(null);
    setFailed(!saved);
  }

  return (
    <>
      <label className={styles.switch}>
        Show friends when I am online
        <input
          type="checkbox"
          role="switch"
          checked={pending ?? on}
          aria-busy={pending !== null}
          onChange={(event) => void change(event.target.checked)}
        />
      </label>
      {failed && <p role="alert">The switch was not saved. Try again.</p>}
    </>
  );
}
