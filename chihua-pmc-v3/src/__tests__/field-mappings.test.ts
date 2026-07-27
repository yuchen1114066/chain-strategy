import { describe, it, expect } from 'vitest';
import { matchField, BOMR02_FIELDS, INVR17_FIELDS, PURR16_FIELDS, MOCR10_FIELDS } from '../parsers/field-mappings';

describe('matchField', () => {
  it('matches exact standard field names', () => {
    expect(matchField('母件料號', BOMR02_FIELDS)).toBe('母件料號');
    expect(matchField('料號', INVR17_FIELDS)).toBe('料號');
    expect(matchField('採購單號', PURR16_FIELDS)).toBe('採購單號');
  });

  it('matches aliases', () => {
    expect(matchField('母件品號', BOMR02_FIELDS)).toBe('母件料號');
    expect(matchField('品號', INVR17_FIELDS)).toBe('料號');
    expect(matchField('訂單單號', PURR16_FIELDS)).toBe('採購單號');
    expect(matchField('工單號碼', MOCR10_FIELDS)).toBe('製令號碼');
  });

  it('ignores whitespace and newlines', () => {
    expect(matchField('母件\n料號', BOMR02_FIELDS)).toBe('母件料號');
    expect(matchField('採購 單號', PURR16_FIELDS)).toBe('採購單號');
  });

  it('returns null for unrecognized fields', () => {
    expect(matchField('不認識的欄位', BOMR02_FIELDS)).toBeNull();
    expect(matchField('', BOMR02_FIELDS)).toBeNull();
  });
});
