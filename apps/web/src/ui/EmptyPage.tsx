import buttons from './Button.module.css';
import styles from './EmptyPage.module.css';

export function EmptyPage({ title, onBack }: { title: string; onBack(): void }) {
  return (
    <div className={styles.page}>
      <button type="button" className={buttons.button} onClick={onBack}>
        Back
      </button>
      <h1>{title}</h1>
    </div>
  );
}
