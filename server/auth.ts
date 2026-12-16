import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'gearup_dev_session';
const SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;

interface SessionPayload {
  expiresAt: number;
}

export function normalizePhrase(phrase: string): string {
  return phrase.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function phraseMatches(provided: string, expected: string): boolean {
  const providedHash = createHash('sha256').update(normalizePhrase(provided)).digest();
  const expectedHash = createHash('sha256').update(normalizePhrase(expected)).digest();
  return timingSafeEqual(providedHash, expectedHash);
}

function signature(payload: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(payload).digest();
}

function isValidSignature(payload: string, encodedSignature: string, secret: string): boolean {
  const expected = signature(payload, secret);
  const received = Buffer.from(encodedSignature, 'base64url');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function createSessionToken(secret: string, now: number): string {
  const payload = Buffer.from(
    JSON.stringify({ expiresAt: now + SESSION_LIFETIME_MS } satisfies SessionPayload),
  ).toString('base64url');
  return `${payload}.${signature(payload, secret).toString('base64url')}`;
}

export function verifySessionToken(token: string | undefined, secret: string, now: number): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2 || !isValidSignature(parts[0], parts[1], secret)) return false;

  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (typeof payload !== 'object' || payload === null || !('expiresAt' in payload)) return false;
    const expiresAt = payload.expiresAt;
    return typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > now;
  } catch {
    return false;
  }
}

export function getCookieValue(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const cookie of cookieHeader.split(';')) {
    const separator = cookie.indexOf('=');
    if (separator < 0 || cookie.slice(0, separator).trim() !== name) continue;
    return cookie.slice(separator + 1).trim();
  }
  return undefined;
}

export function createSessionCookie(secret: string, now: number, secure: boolean): string {
  const expiresAt = now + SESSION_LIFETIME_MS;
  const token = createSessionToken(secret, now);
  const secureAttribute = secure ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800; Expires=${new Date(expiresAt).toUTCString()}${secureAttribute}`;
}

export function createClearedSessionCookie(secure: boolean): string {
  const secureAttribute = secure ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureAttribute}`;
}
