import { useEffect, useState } from 'react';

const CLOCK_MS = 10_000;

/** Renders again every few seconds, so that what depends on the time stays right. */
export function useClock(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);
}
