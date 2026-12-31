import { useRef, useState } from 'react';
import styles from './ProfileScreen.module.css';

type Props = { on: boolean; onChange(on: boolean): Promise<boolean> };

export function OnlineSwitch({ on, onChange }: Props) {
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  async function change(next: boolean) {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    const saved = await onChange(next);
    busy.current = false;
    setFailed(!saved);
  }

  return (
    <>
      <label className={styles.switch}>
        Show friends when I am online
        <input
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(event) => void change(event.target.checked)}
        />
      </label>
      {failed && <p role="alert">The switch was not saved. Try again.</p>}
    </>
  );
}
