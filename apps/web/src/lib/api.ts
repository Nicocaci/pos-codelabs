import {
  AuthResponseSchema,
  HealthResponseSchema,
  type HealthResponse,
  type LoginRequest,
  type SessionInfo,
} from '@codelabs-pos/shared';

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

/** Cualquier esquema de shared: evita depender de zod en la web. */
interface Schema<T> {
  parse(value: unknown): T;
}

// Solo en memoria: si se roba el almacenamiento del navegador, acá no hay nada.
let accessToken: string | null = null;
let onSessionChange: (session: SessionInfo | null) => void = () => {};
let refreshing: Promise<SessionInfo | null> | null = null;

/** Avisa cuando la sesión se renueva o se pierde. */
export function setSessionListener(listener: (session: SessionInfo | null) => void): void {
  onSessionChange = listener;
}

async function send(path: string, method: string, body?: unknown): Promise<Response> {
  const headers = new Headers();
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  try {
    return await fetch(`${API_URL}${path}`, {
      method,
      headers,
      credentials: 'include',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('No se pudo conectar. Revisá la conexión a internet.');
  }
}

async function toError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const message =
    response.status < 500 && typeof body === 'object' && body !== null && 'message' in body
      ? String(body.message)
      : 'Algo salió mal. Probá de nuevo en un momento.';
  return new ApiError(message, response.status);
}

async function startSession(response: Response): Promise<SessionInfo> {
  const auth = AuthResponseSchema.parse(await response.json());
  accessToken = auth.accessToken;
  onSessionChange(auth.session);
  return auth.session;
}

function endSession(): void {
  accessToken = null;
  onSessionChange(null);
}

/** Renueva la sesión con la cookie. Devuelve null si hay que volver a entrar. */
export function refreshSession(): Promise<SessionInfo | null> {
  // Un solo pedido a la vez, aunque varias consultas reciban 401 juntas.
  refreshing ??= (async () => {
    const response = await send('/auth/refresh', 'POST');
    if (response.ok) return startSession(response);
    if (response.status !== 401) throw await toError(response);
    endSession();
    return null;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

export async function login(credentials: LoginRequest): Promise<SessionInfo> {
  const response = await send('/auth/login', 'POST', credentials);
  if (!response.ok) throw await toError(response);
  return startSession(response);
}

export async function logout(): Promise<void> {
  const response = await send('/auth/logout', 'POST');
  if (!response.ok) throw await toError(response);
  endSession();
}

async function request(path: string, method: string, body?: unknown): Promise<Response> {
  let response = await send(path, method, body);
  if (response.status === 401 && (await refreshSession())) {
    response = await send(path, method, body);
  }
  if (!response.ok) throw await toError(response);
  return response;
}

export async function getJson<T>(path: string, schema: Schema<T>): Promise<T> {
  return schema.parse(await (await request(path, 'GET')).json());
}

export async function sendJson<T>(
  method: 'POST' | 'PATCH' | 'PUT',
  path: string,
  body: unknown,
  schema: Schema<T>,
): Promise<T> {
  return schema.parse(await (await request(path, method, body)).json());
}

/** Para respuestas sin contenido. */
export async function postJson(path: string, body: unknown): Promise<void> {
  await request(path, 'POST', body);
}

export async function putJson(path: string, body: unknown): Promise<void> {
  await request(path, 'PUT', body);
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
