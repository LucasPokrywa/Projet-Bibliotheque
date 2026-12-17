function cell(value: unknown): string {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'string') return String(value);
  const safe = /^[\s\p{Cf}]*[=+@\-＝＋＠－\t\r\n]/u.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function csv(columns: string[], rows: Record<string, unknown>[]) {
  return columns.join(',') + '\r\n' +
    rows.map(row => columns.map(key => cell(row[key])).join(',') + '\r\n').join('');
}
