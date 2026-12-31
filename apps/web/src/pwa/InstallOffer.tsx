import buttons from '../ui/Button.module.css';
import { useInstall } from './install';
import styles from './InstallOffer.module.css';

export function InstallOffer() {
  const { kind, install } = useInstall();
  if (kind === 'prompt') {
    return (
      <button type="button" className={buttons.button} onClick={() => void install()}>
        Install the app
      </button>
    );
  }
  if (kind !== 'iphone') return null;
  return (
    <section className={styles.steps} aria-labelledby="install-title">
      <h2 id="install-title">Put Fourfold on your home screen</h2>
      <ol>
        <li>
          Tap <b>Share</b> in your browser.
        </li>
        <li>
          Choose <b>Add to Home Screen</b>.
        </li>
        <li>
          Tap <b>Add</b>.
        </li>
      </ol>
    </section>
  );
}
