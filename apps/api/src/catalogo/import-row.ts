import {
  CodeSchema,
  CostSchema,
  IvaRateSchema,
  NameSchema,
  PriceSchema,
  ProductNameSchema,
  QuantitySchema,
  toCents,
  type ImportRow,
} from '@codelabs-pos/shared';
import type { z } from 'zod';

type Cell = ImportRow['codigo'];

/** Fila interpretada. `undefined` significa celda vacía: no se toca lo que ya había. */
export interface ParsedRow {
  row: number;
  code?: string;
  name?: string;
  rubro?: string;
  proveedor?: string;
  costCents?: number;
  priceCents?: number;
  ivaRate?: number;
  stock?: string;
}

export class RowError extends Error {}

function check<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new RowError(result.error.issues[0]?.message ?? 'El dato no es válido');
}

/** Aplica `parse` si la celda tiene algo. */
function optional<T>(cell: Cell, parse: (value: string | number) => T): T | undefined {
  const value = typeof cell === 'string' ? cell.trim() : cell;
  return value === null || value === '' ? undefined : parse(value);
}

function parseCode(value: string | number): string {
  // Excel guarda 15 dígitos: un número más largo ya perdió los últimos.
  const isDamaged =
    typeof value === 'number' ? !Number.isInteger(value) || value >= 1e15 : /e\+/i.test(value);
  if (isDamaged) {
    throw new RowError('Excel modificó el código. Poné la columna en formato Texto y cargalo.');
  }
  return check(CodeSchema, String(value));
}

/** Un número puede venir de una fórmula con muchos decimales: se redondea al centavo. */
function parseMoney(value: string | number, column: string): number {
  if (typeof value === 'number') return Math.round(value * 100);
  try {
    return toCents(value);
  } catch {
    throw new RowError(`El ${column} "${value}" no es válido`);
  }
}

/** Acepta 21, "21%", "10,5" y 0,21 (celda con formato de porcentaje). */
function parseIva(value: string | number): number {
  const number =
    typeof value === 'number' ? value : Number(value.replace('%', '').replace(',', '.').trim());
  const percent = typeof value === 'number' && value > 0 && value < 1 ? number * 100 : number;
  if (!Number.isFinite(percent)) throw new RowError('La alícuota de IVA no es válida');
  return check(IvaRateSchema, Math.round(percent * 100));
}

export function parseRow(cells: ImportRow): ParsedRow {
  return {
    row: cells.row,
    code: optional(cells.codigo, parseCode),
    name: optional(cells.nombre, (value) => check(ProductNameSchema, String(value))),
    rubro: optional(cells.rubro, (value) => check(NameSchema, String(value))),
    proveedor: optional(cells.proveedor, (value) => check(NameSchema, String(value))),
    costCents: optional(cells.costo, (value) => check(CostSchema, parseMoney(value, 'costo'))),
    priceCents: optional(cells.precio, (value) => check(PriceSchema, parseMoney(value, 'precio'))),
    ivaRate: optional(cells.iva, parseIva),
    stock: optional(cells.stock, (value) => check(QuantitySchema, String(value))),
  };
}
