import type { Pace } from '@fourfold/protocol';

export const PACE_TEXT: Record<Pace, string> = { live: 'Live', relaxed: 'Anytime' };

export const PACE_LINE: Record<Pace, string> = {
  live: 'You are both here. 60 seconds per turn.',
  relaxed: 'Play when it suits you. Up to 3 days per turn.',
};

const MINUTE_MS = 60_000;
const UNITS = [
  [24 * 60 * MINUTE_MS, 'day'],
  [60 * MINUTE_MS, 'hour'],
  [MINUTE_MS, 'minute'],
] as const;

/** Whole units, rounded down, so it never reads longer than it is. */
export function formatTimeLeft(endsAt: number, now: number): string {
  const left = endsAt - now;
  const unit = UNITS.find(([size]) => left >= size);
  if (!unit) return 'less than 1 minute';
  const [size, name] = unit;
  const count = Math.floor(left / size);
  return `${count} ${name}${count === 1 ? '' : 's'}`;
}
