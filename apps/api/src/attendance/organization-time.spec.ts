import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { instantToLocal, localDayRange, localToInstant } from './organization-time';

describe('organization time', () => {
  it('converts Lusaka local time (UTC+2, no daylight saving) to UTC and back', () => {
    const instant = localToInstant('2026-11-29', '09:00', 'Africa/Lusaka');
    expect(instant.toISOString()).toBe('2026-11-29T07:00:00.000Z');
    expect(instantToLocal(instant, 'Africa/Lusaka')).toEqual({ date: '2026-11-29', time: '09:00' });
  });

  it('crosses midnight correctly', () => {
    expect(localToInstant('2026-01-01', '01:30', 'Africa/Lusaka').toISOString()).toBe('2025-12-31T23:30:00.000Z');
  });

  it('handles daylight-saving zones on both sides of a change', () => {
    // London: GMT in winter, BST (UTC+1) in summer.
    expect(localToInstant('2026-01-15', '10:00', 'Europe/London').toISOString()).toBe('2026-01-15T10:00:00.000Z');
    expect(localToInstant('2026-07-15', '10:00', 'Europe/London').toISOString()).toBe('2026-07-15T09:00:00.000Z');
  });

  it('rejects a local time skipped by daylight saving', () => {
    // 01:30 on 29 March 2026 does not exist in London (clocks go 01:00 -> 02:00).
    expect(() => localToInstant('2026-03-29', '01:30', 'Europe/London')).toThrow(BadRequestException);
  });

  it.each([
    ['2026-02-30', '09:00'],
    ['2026-11-29', '24:00'],
    ['29/11/2026', '09:00'],
    ['2026-11-29', '9:00'],
  ])('rejects %s %s', (date, time) => {
    expect(() => localToInstant(date, time, 'Africa/Lusaka')).toThrow(BadRequestException);
  });

  it('rejects an unknown time zone', () => {
    expect(() => localToInstant('2026-11-29', '09:00', 'Mars/Olympus')).toThrow(BadRequestException);
  });

  it('bounds whole local days for a date range', () => {
    const { start, end } = localDayRange('2026-11-01', '2026-11-30', 'Africa/Lusaka');
    expect(start.toISOString()).toBe('2026-10-31T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-30T22:00:00.000Z');
    expect(() => localDayRange('2026-11-30', '2026-11-01', 'Africa/Lusaka')).toThrow(BadRequestException);
  });
});
