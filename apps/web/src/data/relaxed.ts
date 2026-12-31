import type { Pace } from '@fourfold/protocol';

export const PACE_TEXT: Record<Pace, string> = { live: 'Live', relaxed: 'Anytime' };

export const PACE_LINE: Record<Pace, string> = {
  live: 'You are both here. 60 seconds per turn.',
  relaxed: 'Play when it suits you. Up to 3 days per turn.',
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function counted(ms: number, size: number, name: string): string {
  const count = Math.floor(ms / size);
  return `${count} ${name}${count === 1 ? '' : 's'}`;
}

/** Whole units, rounded down, so it never reads longer than it is. From a day up, also the hours. */
export function formatTimeLeft(endsAt: number, now: number): string {
  const left = endsAt - now;
  if (left >= DAY_MS) {
    const rest = left % DAY_MS;
    const days = counted(left, DAY_MS, 'day');
    return rest < HOUR_MS ? days : `${days} ${counted(rest, HOUR_MS, 'hour')}`;
  }
  if (left >= HOUR_MS) return counted(left, HOUR_MS, 'hour');
  if (left >= MINUTE_MS) return counted(left, MINUTE_MS, 'minute');
  return 'less than 1 minute';
}
