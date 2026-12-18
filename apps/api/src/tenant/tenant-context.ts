import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, NestMiddleware } from '@nestjs/common';

interface TenantStore {
  comercioId?: string;
  allowRawSql?: boolean;
}

/**
 * Guarda el comercio del pedido en curso. El middleware abre el contexto y el guard
 * de autenticación lo completa: nunca sale del body ni de la URL.
 */
@Injectable()
export class TenantContext {
  private readonly storage = new AsyncLocalStorage<TenantStore>();

  /** Abre un contexto vacío para todo lo que se ejecute dentro de `callback`. */
  open(callback: () => void): void {
    this.storage.run({}, callback);
  }

  run<T>(comercioId: string, callback: () => Promise<T>): Promise<T> {
    return this.storage.run({ comercioId }, async () => callback());
  }

  /** Habilita SQL directo solo dentro de `callback`. Uso exclusivo de TenantPrismaService. */
  runRawSql<T>(callback: () => Promise<T>): Promise<T> {
    const comercioId = this.getComercioId();
    return this.storage.run({ comercioId, allowRawSql: true }, async () => await callback());
  }

  get isRawSqlAllowed(): boolean {
    return this.storage.getStore()?.allowRawSql === true;
  }

  setComercioId(comercioId: string): void {
    const store = this.storage.getStore();
    if (!store) throw new Error('No hay un contexto de comercio abierto');
    store.comercioId = comercioId;
  }

  getComercioId(): string {
    const comercioId = this.storage.getStore()?.comercioId;
    if (!comercioId) throw new Error('Consulta de negocio sin un comercio autenticado');
    return comercioId;
  }
}

@Injectable()
export class TenantMiddleware implements NestMiddleware {
  constructor(private readonly context: TenantContext) {}

  use(_request: unknown, _response: unknown, next: () => void): void {
    this.context.open(next);
  }
}
