import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { requestMp } from './mp-api';

const AUTHORIZATION_URL = 'https://auth.mercadopago.com/authorization';

const TokenSchema = z.object({
  access_token: z.string().min(1),
  /** Solo viene si la aplicación tiene el permiso `offline_access`. */
  refresh_token: z.string().min(1).nullish(),
  user_id: z.union([z.string(), z.number()]).transform(String),
  expires_in: z.number().positive(),
});
export type MpToken = z.infer<typeof TokenSchema>;

export interface MpApp {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export const randomToken = () => randomBytes(32).toString('base64url');

/** Página de Mercado Pago donde el dueño autoriza a la aplicación (con PKCE). */
export function buildAuthorizationUrl(app: MpApp, state: string, codeVerifier: string): string {
  const url = new URL(AUTHORIZATION_URL);
  url.search = new URLSearchParams({
    client_id: app.clientId,
    response_type: 'code',
    platform_id: 'mp',
    state,
    redirect_uri: app.redirectUri,
    code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

const requestToken = (baseUrl: string, app: MpApp, body: object) =>
  requestMp(baseUrl, {
    method: 'POST',
    path: '/oauth/token',
    schema: TokenSchema,
    body: { client_id: app.clientId, client_secret: app.clientSecret, ...body },
  });

export const exchangeCode = (
  baseUrl: string,
  app: MpApp,
  input: { code: string; codeVerifier: string },
): Promise<MpToken> =>
  requestToken(baseUrl, app, {
    grant_type: 'authorization_code',
    code: input.code,
    code_verifier: input.codeVerifier,
    redirect_uri: app.redirectUri,
    // Sin `test_token`: las orders con QR rechazan esas credenciales. Se prueba con un usuario
    // de prueba y credenciales normales.
  });

export const refreshToken = (baseUrl: string, app: MpApp, token: string): Promise<MpToken> =>
  requestToken(baseUrl, app, { grant_type: 'refresh_token', refresh_token: token });
