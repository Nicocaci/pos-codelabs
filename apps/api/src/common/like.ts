/** Prisma no escapa los comodines de LIKE: sin esto, buscar "%" trae todo. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}
