// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { readSheet } from 'read-excel-file/node';
import { describe, expect, it } from 'vitest';
import { centsToInput, parseMoney } from './forms';
import { parseSheet } from './sheet';

describe('parseSheet', () => {
  it('reconoce títulos con acentos y alias, y conserva el número de fila', () => {
    const { rows, ignored } = parseSheet([
      [null, null],
      ['CÓDIGO de barras', 'Nombre', 'Precio de venta', 'Color'],
      ['0077', 'Coca', 1500.5, 'rojo'],
      [null, '  ', null, 'azul'],
      [7791234567890, 'Agua', '900', null],
    ]);
    expect(rows).toEqual([
      { row: 3, codigo: '0077', nombre: 'Coca', precio: 1500.5 },
      { row: 5, codigo: 7791234567890, nombre: 'Agua', precio: '900' },
    ]);
    expect(ignored).toEqual(['Color']);
  });

  it('explica qué tiene mal la planilla', () => {
    expect(() => parseSheet([])).toThrow('No encontramos las columnas');
    expect(() => parseSheet([['Precio'], [1]])).toThrow('No encontramos las columnas');
    expect(() =>
      parseSheet([
        ['Nombre', 'Producto'],
        ['a', 'b'],
      ]),
    ).toThrow('repetida');
    expect(() => parseSheet([['Nombre']])).toThrow('no tiene productos');
    const many = Array.from({ length: 5001 }, () => ['x']);
    expect(() => parseSheet([['Nombre'], ...many])).toThrow('5001 filas');
  });

  it('la plantilla tiene todas las columnas que se importan', async () => {
    const [titles = []] = await readSheet(await readFile('public/plantilla-productos.xlsx'));
    const { rows, ignored } = parseSheet([titles, titles.map((_, index) => index)]);
    expect(ignored).toEqual([]);
    expect(rows).toEqual([
      {
        row: 2,
        codigo: 0,
        nombre: 1,
        rubro: 2,
        proveedor: 3,
        costo: 4,
        precio: 5,
        iva: 6,
        stock: 7,
      },
    ]);
  });
});

describe('importes en formularios', () => {
  it('ida y vuelta sin perder centavos', () => {
    for (const cents of [1, 5, 100, 150050, 123456789]) {
      expect(parseMoney(centsToInput(cents), 'Precio')).toBe(cents);
    }
    expect(() => parseMoney('caro', 'Precio')).toThrow('Precio: ingresá un importe válido');
  });
});
