import { describe, it, expect } from 'vitest';
import { parseNumber, parseDate, preserveString, displayValue } from '../utils/data-utils';

describe('parseNumber', () => {
  it('parses normal numbers', () => {
    expect(parseNumber(123)).toBe(123);
    expect(parseNumber(0)).toBe(0);
    expect(parseNumber(-5)).toBe(-5);
  });

  it('parses string numbers', () => {
    expect(parseNumber('123')).toBe(123);
    expect(parseNumber('1,234')).toBe(1234);
    expect(parseNumber('1,234,567')).toBe(1234567);
  });

  it('handles spaces and formatting', () => {
    expect(parseNumber(' 123 ')).toBe(123);
    expect(parseNumber('1 234')).toBe(1234);
  });

  it('handles empty and null values', () => {
    expect(parseNumber(null)).toBe(0);
    expect(parseNumber(undefined)).toBe(0);
    expect(parseNumber('')).toBe(0);
    expect(parseNumber('—')).toBe(0);
    expect(parseNumber('-')).toBe(0);
  });

  it('handles non-numeric strings', () => {
    expect(parseNumber('abc')).toBe(0);
  });
});

describe('parseDate', () => {
  it('parses Excel serial numbers', () => {
    expect(parseDate(45000)).toBe('2023-03-15');
  });

  it('parses YYYYMMDD format', () => {
    expect(parseDate('20230315')).toBe('2023-03-15');
  });

  it('parses ROC date YYYMMDD format', () => {
    expect(parseDate('1120315')).toBe('2023-03-15');
  });

  it('parses ROC date with separators', () => {
    expect(parseDate('112/03/15')).toBe('2023-03-15');
    expect(parseDate('112-03-15')).toBe('2023-03-15');
    expect(parseDate('112.03.15')).toBe('2023-03-15');
  });

  it('parses ISO date with separators', () => {
    expect(parseDate('2023/03/15')).toBe('2023-03-15');
    expect(parseDate('2023-03-15')).toBe('2023-03-15');
  });

  it('handles empty values', () => {
    expect(parseDate(null)).toBe('');
    expect(parseDate(undefined)).toBe('');
    expect(parseDate('')).toBe('');
    expect(parseDate('—')).toBe('');
  });
});

describe('preserveString', () => {
  it('preserves leading zeros', () => {
    expect(preserveString('001234')).toBe('001234');
  });

  it('trims whitespace', () => {
    expect(preserveString(' hello ')).toBe('hello');
  });

  it('handles null/undefined', () => {
    expect(preserveString(null)).toBe('');
    expect(preserveString(undefined)).toBe('');
  });
});

describe('displayValue', () => {
  it('shows dash for empty values', () => {
    expect(displayValue(null)).toBe('—');
    expect(displayValue(undefined)).toBe('—');
    expect(displayValue('')).toBe('—');
  });

  it('shows values as-is', () => {
    expect(displayValue('hello')).toBe('hello');
    expect(displayValue(123)).toBe('123');
  });
});
