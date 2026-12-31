import { useEffect } from 'react';

export function useWhileVisible(enabled: boolean, everyMs: number, run: () => void): void {
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const restart = () => {
      clearInterval(timer);
      if (document.visibilityState === 'visible') timer = setInterval(run, everyMs);
    };
    restart();
    document.addEventListener('visibilitychange', restart);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', restart);
    };
  }, [enabled, everyMs, run]);
}
