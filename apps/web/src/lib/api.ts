import { HealthResponseSchema, type HealthResponse } from '@codelabs-pos/shared';

export const API_URL = import.meta.env.VITE_API_URL ?? '/api';

export class ApiError extends Error {
  override name = 'ApiError';

  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/**
 * Consulta /health. Un 503 también trae un cuerpo válido (la api está viva pero la base no),
 * así que se devuelve igual para mostrarlo en pantalla.
 */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/health`, { signal, credentials: 'include' });
  } catch {
    throw new ApiError('No se pudo conectar con la API.');
  }

  const body: unknown = await response.json().catch(() => null);
  const parsed = HealthResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(
      `La API respondió algo inesperado (HTTP ${response.status}).`,
      response.status,
    );
  }
  return parsed.data;
}
