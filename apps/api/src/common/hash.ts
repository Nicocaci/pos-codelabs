import { hash, verify } from '@node-rs/argon2';

/** Hash argon2id para contraseñas y PIN. */
export function hashSecret(secret: string): Promise<string> {
  return hash(secret);
}

let dummyHash: Promise<string> | undefined;

/**
 * Compara un secreto con su hash. Si no hay hash hace igual el trabajo, para que el
 * tiempo de respuesta no revele si el usuario existe.
 */
export async function verifySecret(storedHash: string | null, secret: string): Promise<boolean> {
  dummyHash ??= hashSecret('sin-usuario');
  const matches = await verify(storedHash ?? (await dummyHash), secret);
  return storedHash !== null && matches;
}
