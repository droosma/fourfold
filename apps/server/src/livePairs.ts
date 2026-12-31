import { LIVE_NOBODY_MS, LIVE_STRUCK_WAIT_MS } from './clock.js';

export type LiveEntry = {
  playerId: string;
  askedAt: number;
  struck: boolean;
  lastStranger: string | null;
  blocked: string[];
};

function fits(a: LiveEntry, b: LiveEntry, now: number): boolean {
  const open = (entry: LiveEntry) => now - entry.askedAt >= LIVE_STRUCK_WAIT_MS;
  return (
    a.playerId !== b.playerId &&
    !a.blocked.includes(b.playerId) &&
    !b.blocked.includes(a.playerId) &&
    (a.struck === b.struck || open(a.struck ? a : b))
  );
}

const areLast = (a: LiveEntry, b: LiveEntry) =>
  a.lastStranger === b.playerId || b.lastStranger === a.playerId;

export function choose(waiting: readonly LiveEntry[], now: number): [LiveEntry, LiveEntry] | null {
  const longest = [...waiting].sort((a, b) => a.askedAt - b.askedAt);
  for (const mine of longest) {
    const rank = (other: LiveEntry) =>
      (areLast(mine, other) ? 2 : 0) + (mine.struck !== other.struck ? 1 : 0);
    const best = longest
      .filter((other) => fits(mine, other, now))
      .sort((a, b) => rank(a) - rank(b))[0];
    if (best) return [mine, best];
  }
  return null;
}

export function nextChange(
  { askedAt, struck }: Pick<LiveEntry, 'askedAt' | 'struck'>,
  now: number,
): number | null {
  const times = [...(struck ? [askedAt + LIVE_STRUCK_WAIT_MS] : []), askedAt + LIVE_NOBODY_MS];
  return times.find((at) => at > now) ?? null;
}
