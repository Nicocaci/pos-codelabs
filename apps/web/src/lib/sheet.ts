import {
  IMPORT_COLUMNS,
  MAX_IMPORT_ROWS,
  normalizeText,
  type ImportColumn,
  type ImportRowInput,
} from '@codelabs-pos/shared';

/** Otros títulos habituales, además del nombre de cada columna. */
const ALIASES: Record<string, ImportColumn> = {
  'codigo de barras': 'codigo',
  'codigo de barra': 'codigo',
  producto: 'nombre',
  descripcion: 'nombre',
  categoria: 'rubro',
  'precio de venta': 'precio',
  'iva %': 'iva',
  cantidad: 'stock',
};

export interface ParsedSheet {
  rows: ImportRowInput[];
  /** Títulos que no reconocimos: se avisa que no se importan. */
  ignored: string[];
}

const isEmpty = (cell: unknown) =>
  cell === null || cell === undefined || (typeof cell === 'string' && cell.trim() === '');

function toCell(cell: unknown): string | number | null {
  if (isEmpty(cell)) return null;
  if (typeof cell === 'string' || typeof cell === 'number') return cell;
  return cell instanceof Date ? cell.toISOString() : String(cell);
}

function toColumn(title: string): ImportColumn | undefined {
  const key = normalizeText(title);
  return IMPORT_COLUMNS.find((column) => column === key) ?? ALIASES[key];
}

/** Interpreta las celdas de la primera hoja. Los datos los valida la api. */
export function parseSheet(data: readonly (readonly unknown[])[]): ParsedSheet {
  const headerIndex = data.findIndex((cells) => !cells.every(isEmpty));
  const columns = new Map<ImportColumn, number>();
  const ignored: string[] = [];
  data[headerIndex]?.forEach((cell, index) => {
    if (isEmpty(cell)) return;
    const title = String(cell).trim();
    const column = toColumn(title);
    if (!column) ignored.push(title);
    else if (columns.has(column)) throw new Error(`La columna "${title}" está repetida.`);
    else columns.set(column, index);
  });
  if (!columns.has('codigo') && !columns.has('nombre')) {
    throw new Error(
      'No encontramos las columnas Código o Nombre. Usá los títulos de la plantilla.',
    );
  }

  const rows = data.flatMap((cells, index): ImportRowInput[] => {
    if (index <= headerIndex) return [];
    const values = [...columns].map(([column, at]) => [column, toCell(cells[at])] as const);
    if (values.every(([, value]) => value === null)) return [];
    return [{ row: index + 1, ...Object.fromEntries(values) }];
  });
  if (rows.length === 0) throw new Error('La planilla no tiene productos.');
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new Error(
      `La planilla tiene ${rows.length} filas y el máximo es ${MAX_IMPORT_ROWS}. Dividila en partes.`,
    );
  }
  return { rows, ignored };
}

export async function readSheetFile(file: File): Promise<ParsedSheet> {
  // Se descarga solo al importar: el resto de la app no lo necesita.
  const { readSheet } = await import('read-excel-file/browser');
  const data = await readSheet(file).catch(() => {
    throw new Error('No pudimos leer el archivo. Tiene que ser un Excel (.xlsx).');
  });
  return parseSheet(data);
}
