import { vi } from 'vitest';

export const robin = { id: 'p1', name: 'Robin', nameChosen: true, createdAt: 1, showOnline: true };

export const noStats = {
  games: 0,
  won: 0,
  lost: 0,
  drawn: 0,
  winRate: null,
  averageScore: null,
  bestScore: null,
  streak: null,
  strikes: 0,
};

type Call = { method: string; path: string; search: string; body: unknown };
type Answer = (call: Call) => Response | Promise<Response>;

export function fakeServer(routes: Record<string, Answer>) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const { pathname, search } = new URL(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const call = { method, path: pathname, search, body };
    calls.push(call);
    const answer = routes[`${method} ${pathname}`];
    return answer ? answer(call) : new Response('Not found', { status: 404 });
  });
  return calls;
}
