import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WaitingScreen } from './WaitingScreen';

const MINUTE = 60_000;

const show = (linkEndsAt: number | null, pace: 'live' | 'relaxed' = 'live') =>
  render(<WaitingScreen gameId="abc" pace={pace} linkEndsAt={linkEndsAt} onHome={vi.fn()} />);
const text = () => screen.getByText(/^Send this link/).textContent;
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('WaitingScreen', () => {
  it('counts the minutes of the link down to its end', () => {
    show(Date.now() + 2 * MINUTE);
    expect(text()).toContain('It works for 2 more minutes.');

    wait(MINUTE);
    expect(text()).toContain('It works for 1 more minute.');

    wait(MINUTE - 1000);
    expect(text()).toContain('It works for 1 more minute.');

    wait(1000);
    expect(text()).toContain('The link has stopped working.');
    wait(MINUTE);
    expect(text()).toContain('The link has stopped working.');
  });

  it('counts the days of the link of an Anytime game', () => {
    show(Date.now() + 7 * 24 * 60 * MINUTE, 'relaxed');
    expect(text()).toContain('The link stops working in 7 days.');

    wait(MINUTE);
    expect(text()).toContain('The link stops working in 6 days 23 hours.');
  });

  it('says nothing about the time when it does not know the end', () => {
    show(null);
    expect(text()).toBe('Send this link to the person you want to play with.');
  });
});
