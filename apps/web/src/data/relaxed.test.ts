import { describe, expect, it } from 'vitest';
import { formatTimeLeft } from './relaxed';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('formatTimeLeft', () => {
  it.each([
    [0, 'less than 1 minute'],
    [MINUTE - 1, 'less than 1 minute'],
    [MINUTE, '1 minute'],
    [12 * MINUTE, '12 minutes'],
    [HOUR - 1, '59 minutes'],
    [HOUR, '1 hour'],
    [5 * HOUR, '5 hours'],
    [DAY - 1, '23 hours'],
    [DAY, '1 day'],
    [DAY + HOUR - 1, '1 day'],
    [DAY + HOUR, '1 day 1 hour'],
    [2 * DAY, '2 days'],
    [3 * DAY - 1000, '2 days 23 hours'],
    [7 * DAY - MINUTE, '6 days 23 hours'],
  ])('reads %i ms as %s', (left, text) => {
    expect(formatTimeLeft(1_000 + left, 1_000)).toBe(text);
  });
});
