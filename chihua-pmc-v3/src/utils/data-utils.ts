export function parseNumber(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return val;
  const str = String(val).replace(/,/g, '').replace(/\s/g, '').trim();
  if (str === '' || str === '—' || str === '-') return 0;
  const num = Number(str);
  return isNaN(num) ? 0 : num;
}

export function parseDate(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    if (val > 25569) {
      const utcDays = val - 25569;
      const utcMs = utcDays * 86400 * 1000;
      const d = new Date(utcMs);
      return formatISODate(d);
    }
    const str = String(val);
    if (str.length === 8) {
      return parseYYYYMMDD(str);
    }
    if (str.length === 7) {
      return parseROCDate(str);
    }
    return '';
  }

  const str = String(val).trim();
  if (str === '' || str === '—' || str === '-') return '';

  if (/^\d{8}$/.test(str)) {
    return parseYYYYMMDD(str);
  }

  if (/^\d{7}$/.test(str)) {
    return parseROCDate(str);
  }

  const rocMatch = str.match(/^(\d{2,3})[/.-](\d{1,2})[/.-](\d{1,2})$/);
  if (rocMatch) {
    const year = parseInt(rocMatch[1], 10) + 1911;
    const month = rocMatch[2].padStart(2, '0');
    const day = rocMatch[3].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  const isoMatch = str.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = isoMatch[2].padStart(2, '0');
    const day = isoMatch[3].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  return str;
}

function parseYYYYMMDD(str: string): string {
  const y = str.substring(0, 4);
  const m = str.substring(4, 6);
  const d = str.substring(6, 8);
  return `${y}-${m}-${d}`;
}

function parseROCDate(str: string): string {
  const rocYear = parseInt(str.substring(0, str.length - 4), 10);
  const month = str.substring(str.length - 4, str.length - 2);
  const day = str.substring(str.length - 2);
  const year = rocYear + 1911;
  return `${year}-${month}-${day}`;
}

function formatISODate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function preserveString(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export function displayValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  const str = String(val).trim();
  return str === '' ? '—' : str;
}
