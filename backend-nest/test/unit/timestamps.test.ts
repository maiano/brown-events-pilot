import { describe, expect, it } from 'vitest';
import {
  formatStoredTimestamp, normalizeTimestamp, TimestampInputError, TimestampOutputError,
} from '../../src/common/timestamps.js';
import { timestampParameter } from '../../src/database/timestamp-projections.js';
import { finiteTimestampCases, rejectedTimestampInputs } from '../fixtures/timestamp-cases.js';

describe('timestamp input', () => {
  it.each(finiteTimestampCases)('normalizes %s', (_, input, stored) => {
    const [whole, fraction = ''] = stored.split('.');
    expect(normalizeTimestamp(input)).toBe(`${whole}.${fraction.padEnd(6, '0')}`);
  });

  it.each(rejectedTimestampInputs.map((input) => [input]))('rejects %j before binding', (input) => {
    expect(() => normalizeTimestamp(input)).toThrow(TimestampInputError);
    expect(() => timestampParameter(input)).toThrow(TimestampInputError);
  });

  it('compares normalized values at persisted precision and binds the timestamp as a SQL parameter', () => {
    const first = normalizeTimestamp('2026-12-10T11:00:00.1234567+02:00');
    expect(first).toBe(normalizeTimestamp('2026-12-10T09:00:00.123456Z'));
    expect(first < normalizeTimestamp('2026-12-10T09:00:00.123457')).toBe(true);
    const parameter = timestampParameter('2026-12-10T09:00:00.123456');
    expect(parameter.text).toBe('$1::text::timestamp(6)');
    expect(parameter.values).toEqual(['2026-12-10 09:00:00.123456']);
  });
});

describe('stored timestamp output', () => {
  it.each(finiteTimestampCases)('formats %s', (_, __, stored, wire) => {
    expect(formatStoredTimestamp(stored)).toBe(wire);
  });

  it.each([
    ['2026-12-10 09:00:00.123400', '2026-12-10T09:00:00.1234'],
    ['2026-12-10 09:00:00.000000', '2026-12-10T09:00:00'],
  ])('trims trailing zeros in %s', (stored, wire) => {
    expect(formatStoredTimestamp(stored)).toBe(wire);
  });

  it.each([
    'infinity', '-infinity', '10000-01-01 00:00:00', '0001-01-01 00:00:00 BC',
    '2025-02-29 00:00:00', '2026-12-10 24:00:00', '2026-12-10 09:00:00.1234567',
    '2026-12-10T09:00:00Z', '2026-12-10 09:00:00\n',
  ])('gates unsupported stored text %s', (stored) => {
    expect(() => formatStoredTimestamp(stored)).toThrow(TimestampOutputError);
  });
});
