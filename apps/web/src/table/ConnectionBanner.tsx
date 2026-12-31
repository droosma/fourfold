import styles from './ConnectionBanner.module.css';
import type { OnlineTable } from './tableGame';
import { useLasting } from './useLasting';

export const BANNER_AFTER_MS = 1000;

type Props = { online: OnlineTable; opponent: string };

export function ConnectionBanner({ online, opponent }: Props) {
  const lost = useLasting(!online.connected, BANNER_AFTER_MS);
  /* Without an own connection, nothing is known of the other one. In an Anytime game,
     the other one does not have to be there. */
  const away = useLasting(
    online.pace === 'live' && online.connected && !online.opponentConnected,
    BANNER_AFTER_MS,
  );

  return (
    <div role="status">
      {(lost || away) && (
        <p className={styles.banner}>
          {lost ? 'Connection lost. Reconnecting…' : `${opponent} lost the connection.`}
        </p>
      )}
    </div>
  );
}
