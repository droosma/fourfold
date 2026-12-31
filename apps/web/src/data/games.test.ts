import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadGames } from './games';

const NOW = 1_800_000_000_000;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('loadGames', () => {
  it('gives the end of a waiting search in the time of the device', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    const reply = {
      now: NOW - 5000,
      open: [],
      finished: [],
      rematches: [],
      invites: [],
      searches: [{ endsAt: NOW + 1000 }],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(reply)),
    );

    const { games } = await loadGames();

    expect(games!.searches).toEqual([{ endsAt: NOW + 6000 }]);
  });
});
