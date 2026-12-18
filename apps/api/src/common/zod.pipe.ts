import { BadRequestException, PipeTransform } from '@nestjs/common';
import { IdSchema } from '@codelabs-pos/shared';
import type { z } from 'zod';

/** Valida la entrada con un esquema de shared y responde 400 con el primer error. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new BadRequestException({
      statusCode: 400,
      message: result.error.issues[0]?.message ?? 'Los datos enviados no son válidos',
      errors: result.error.issues.map(({ path, message }) => ({ path: path.join('.'), message })),
    });
  }
}

export const IdPipe = new ZodPipe(IdSchema);
