/**
 * Exportación CSV compatible con Excel.
 * - BOM UTF-8 para que Excel reconozca acentos.
 * - Separador configurable (";" por defecto: Excel en es-AR usa coma decimal).
 * - Neutraliza fórmulas (=, +, -, @, tab, CR) para evitar inyección CSV.
 */
export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | boolean | null | undefined;
}

const FORMULA_START = /^[=+\-@\t\r]/;

export function escapeCsvCell(raw: string | number | boolean | null | undefined, separator = ';'): string {
  if (raw === null || raw === undefined) return '';
  let text = typeof raw === 'number' ? String(raw).replace('.', separator === ';' ? ',' : '.') : String(raw);
  if (typeof raw === 'string' && FORMULA_START.test(text)) {
    text = `'${text}`;
  }
  if (text.includes(separator) || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv<T>(rows: T[], columns: CsvColumn<T>[], separator = ';'): string {
  const header = columns.map((c) => escapeCsvCell(c.header, separator)).join(separator);
  const body = rows.map((row) => columns.map((c) => escapeCsvCell(c.value(row), separator)).join(separator));
  return [header, ...body].join('\r\n');
}

export function downloadCsv<T>(filename: string, rows: T[], columns: CsvColumn<T>[], separator = ';'): void {
  const blob = new Blob(['﻿', toCsv(rows, columns, separator)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
