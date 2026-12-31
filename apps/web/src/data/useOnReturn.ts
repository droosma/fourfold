import { useEffect } from 'react';

export function useOnReturn(enabled: boolean, reload: () => void): void {
  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const onShown = (event: PageTransitionEvent) => {
      if (event.persisted) reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onShown);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onShown);
    };
  }, [enabled, reload]);
}
