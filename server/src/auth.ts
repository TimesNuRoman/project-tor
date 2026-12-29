import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';

const SECRET = process.env.SESSION_SECRET ?? 'dev-secret-change-me';

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, expected: string): boolean {
  const actual = scryptSync(password, salt, 64);
  const wanted = Buffer.from(expected, 'hex');
  if (actual.length !== wanted.length) return false;
  return timingSafeEqual(actual, wanted);
}

export interface TokenPayload {
  uid: string;
  exp: number;
}

function b64(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

export function signToken(payload: TokenPayload): string {
  const body = b64(JSON.stringify(payload));
  const sig = createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig.length !== expected.length) return null;
  if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as TokenPayload;
    if (!payload.uid || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function newId(prefix: string): string {
  return prefix + '_' + randomBytes(8).toString('hex');
}
