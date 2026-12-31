import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubWebSocket } from '../data/test-socket';
import { useOnlineGame } from './useOnlineGame';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useOnlineGame', () => {
  it.each([
    ['resign', 'resign'],
    ['claim', 'claimTimeout'],
  ] as const)('sends for %s the message %s', (name, type) => {
    const sockets = stubWebSocket();
    const { result } = renderHook(() => useOnlineGame('abc'));
    const socket = sockets[0]!;
    act(() => {
      socket.open();
      socket.receive({ type: 'joined', seat: 0, gameId: 'abc', pace: 'live', opponentName: null });
    });
    act(() => result.current[name]());
    expect(socket.sent).toEqual([{ type: 'join' }, { type }]);
  });
});
