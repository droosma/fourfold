import buttons from '../ui/Button.module.css';

export function ServerAway({ onRetry }: { onRetry(): void }) {
  return (
    <>
      <p role="alert">The server does not answer. You can still play the bot.</p>
      <button type="button" className={buttons.go} onClick={onRetry}>
        Try again
      </button>
    </>
  );
}
