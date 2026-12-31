import { useEffect, useState } from 'react';
import { usePlayer } from '../data/player';
import { forgetNoTurns, keep, recall, usePush } from '../data/push';
import type { PushState } from '../data/push';
import buttons from '../ui/Button.module.css';
import styles from './NotificationSetting.module.css';
import switches from './ProfileScreen.module.css';

const OFFERED_KEY = 'fourfold.push.offered';

const HINTS: Partial<Record<PushState, string>> = {
  iphone: 'For notifications, install Fourfold first: Share, then Add to Home Screen.',
  blocked:
    'Notifications are blocked. To change that, allow them for this site in the settings of your browser or phone, then open this screen again.',
};

function Setting({ push }: { push: ReturnType<typeof usePush> }) {
  const { state, turns, turnOn, turnOff, setTurns } = push;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function change(action: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch (error) {
      console.warn('Could not change the notification setting', error);
      setFailed(true);
    }
    setBusy(false);
  }

  if (state === 'hidden') return null;
  const hint = HINTS[state];
  if (hint !== undefined) return <p className={styles.hint}>{hint}</p>;
  return (
    <>
      <p className={styles.hint}>
        Notifications for invites, rematch and friend requests, and your turn.
      </p>
      <button
        type="button"
        className={buttons.button}
        disabled={busy}
        onClick={() => void change(state === 'on' ? turnOff : turnOn)}
      >
        {state === 'on' ? 'Turn off notifications' : 'Turn on notifications'}
      </button>
      {state === 'on' && (
        <label className={switches.switch}>
          Your turn
          <input
            type="checkbox"
            role="switch"
            checked={turns}
            disabled={busy}
            onChange={(event) => {
              const on = event.target.checked;
              void change(() => setTurns(on));
            }}
          />
        </label>
      )}
      {failed && (
        <p className={styles.hint} role="alert">
          That did not work. Try again.
        </p>
      )}
    </>
  );
}

export function NotificationSetting({ playerId }: { playerId: string }) {
  const push = usePush(playerId);
  if (push.state === 'hidden') return null;
  return (
    <section className={styles.section} aria-labelledby="notifications-title">
      <h2 id="notifications-title" className={styles.title}>
        Notifications
      </h2>
      <Setting push={push} />
    </section>
  );
}

function Offer({ playerId }: { playerId: string }) {
  const push = usePush(playerId);
  const [first] = useState(() => recall(OFFERED_KEY) === null);
  const [closed, setClosed] = useState(false);
  const shown = first && !closed && push.state !== 'hidden' && push.state !== 'on';

  useEffect(() => {
    if (shown) keep(OFFERED_KEY, '1');
  }, [shown]);

  if (!shown) return null;
  const accept = () => {
    forgetNoTurns(playerId);
    return push.turnOn();
  };
  return (
    <div className={styles.offer}>
      <p className={styles.text}>Hear when it is your turn, also with Fourfold closed.</p>
      <Setting push={{ ...push, turnOn: accept }} />
      <button type="button" className={buttons.button} onClick={() => setClosed(true)}>
        Not now
      </button>
    </div>
  );
}

/** Offers notifications one time on each device. */
export function NotificationOffer() {
  const { state } = usePlayer();
  return state.status === 'signed-in' ? <Offer playerId={state.player.id} /> : null;
}
