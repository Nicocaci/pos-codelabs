type Args = Record<string, unknown>;

const FILTERED = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'deleteMany',
]);
const UNIQUE = new Set(['findUnique', 'findUniqueOrThrow', 'delete']);

const NESTED_WRITES = [
  'create',
  'createMany',
  'connect',
  'connectOrCreate',
  'disconnect',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
];

function isRecord(value: unknown): value is Args {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Las escrituras anidadas no pasan por la extensión, así que podrían tocar registros
 * de otro comercio: se rechazan y se hace cada escritura por separado.
 */
function checkData(data: unknown, comercioId: string): Args {
  if (!isRecord(data)) throw new Error('Faltan los datos a escribir');
  for (const [field, value] of Object.entries(data)) {
    const isRelationSet = isRecord(value) && 'set' in value && typeof value['set'] === 'object';
    const isNested = isRecord(value) && NESTED_WRITES.some((key) => Object.hasOwn(value, key));
    if (isNested || (isRelationSet && value['set'] !== null && !(value['set'] instanceof Date))) {
      throw new Error(`Escritura anidada no permitida en "${field}"`);
    }
  }
  if (data['comercioId'] !== undefined && data['comercioId'] !== comercioId) {
    throw new Error('No se puede escribir en otro comercio');
  }
  return data;
}

function scopeCreate(data: unknown, comercioId: string): Args {
  return { ...checkData(data, comercioId), comercioId };
}

/** Limita los argumentos de una operación de Prisma al comercio indicado. */
export function scopeArgs(
  model: string,
  operation: string,
  rawArgs: unknown,
  comercioId: string,
): Args {
  const args = isRecord(rawArgs) ? rawArgs : {};
  const where = isRecord(args['where']) ? args['where'] : {};
  const filter = model === 'Comercio' ? { id: comercioId } : { comercioId };
  // AND en lugar de sobrescribir: si piden otro comercio, el resultado es vacío.
  const scopedWhere = { AND: [where, filter] };
  // En las operaciones por clave única, la clave tiene que quedar en el primer nivel.
  const previousAnd = where['AND'] === undefined ? [] : [where['AND']].flat();
  const scopedUnique = { ...where, AND: [...previousAnd, filter] };

  if (FILTERED.has(operation)) return { ...args, where: scopedWhere };
  if (UNIQUE.has(operation)) return { ...args, where: scopedUnique };

  if (operation === 'update') {
    return { ...args, where: scopedUnique, data: checkData(args['data'], comercioId) };
  }
  if (operation === 'updateMany' || operation === 'updateManyAndReturn') {
    return { ...args, where: scopedWhere, data: checkData(args['data'], comercioId) };
  }

  if (model !== 'Comercio') {
    if (operation === 'create') return { ...args, data: scopeCreate(args['data'], comercioId) };
    if (operation === 'createMany' || operation === 'createManyAndReturn') {
      const rows = [args['data']].flat();
      return { ...args, data: rows.map((row) => scopeCreate(row, comercioId)) };
    }
    if (operation === 'upsert') {
      return {
        ...args,
        where: scopedUnique,
        create: scopeCreate(args['create'], comercioId),
        update: checkData(args['update'], comercioId),
      };
    }
  }

  // Lista cerrada: una operación desconocida se rechaza en vez de correr sin filtro.
  throw new Error(`Operación no permitida dentro de un comercio: ${model}.${operation}`);
}
