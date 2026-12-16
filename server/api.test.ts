import { createServer, type Server } from 'node:http';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiMiddleware } from './api.js';
import { createSeedStore, type SeedStore, type SqliteDatabase } from './db.js';
import { resolveClientAddress } from './ip.js';

const TEST_PHRASE = 'test dashboard phrase';
const TEST_SESSION_SECRET = 'test-only-session-secret';
const FIXED_NOW = 1_700_000_000_000;
const CLIENT_ID_1 = 'a4de6a8e-68c8-4efb-9ec0-6c8c0ce0f6a8';
const CLIENT_ID_2 = 'c41fdd13-5774-4bfc-a82c-c58fe50d986b';
const CLIENT_ID_3 = 'f7f92883-41a6-4e51-95bd-01c468eaafef';
const testEnvironment: NodeJS.ProcessEnv = {
  DEV_PHRASE: TEST_PHRASE,
  SESSION_SECRET: TEST_SESSION_SECRET,
};

interface ApiHarness {
  db: SqliteDatabase;
  server: Server;
  store: SeedStore;
  setNow(value: number): void;
  request(path: string, init?: RequestInit): Promise<Response>;
}

async function createHarness(): Promise<ApiHarness> {
  const db = new Database(':memory:');
  const store = createSeedStore(db);
  let now = FIXED_NOW;
  const middleware = createApiMiddleware({
    store,
    devPhrase: testEnvironment.DEV_PHRASE,
    sessionSecret: testEnvironment.SESSION_SECRET,
    trustProxy: false,
    activeWindowSeconds: 120,
    now: () => now,
  });
  const server = createServer((req, res) => {
    middleware(req, res, () => {
      res.statusCode = 500;
      res.end('Unexpected middleware fallthrough');
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    db.close();
    throw new Error('Test server did not bind to a TCP port');
  }
  const origin = `http://127.0.0.1:${address.port}`;

  return {
    db,
    server,
    store,
    setNow(value) {
      now = value;
    },
    request(path, init) {
      return fetch(new URL(path, origin), init);
    },
  };
}

let harness: ApiHarness;

beforeEach(async () => {
  harness = await createHarness();
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => {
    harness.server.close((error) => error ? reject(error) : resolve());
  });
  harness.db.close();
});

function seedRequest(seed: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seed }),
  };
}

function heartbeatRequest(clientId: string, seed?: string | null): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(seed === undefined ? { clientId } : { clientId, seed }),
  };
}

async function login(phrase: string): Promise<Response> {
  return harness.request('/api/dev/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phrase }),
  });
}

describe('client IP extraction', () => {
  it('normalizes IPv4-mapped addresses and leaves pure IPv6 without an IPv4 value', () => {
    expect(resolveClientAddress('::ffff:1.2.3.4', undefined, false)).toEqual({
      address: '1.2.3.4',
      ipV4: '1.2.3.4',
    });
    expect(resolveClientAddress('2001:4860:4860::8888', undefined, false)).toEqual({
      address: '2001:4860:4860::8888',
      ipV4: null,
    });
  });

  it('ignores forwarded addresses unless proxy trust is enabled', () => {
    expect(resolveClientAddress('192.168.1.2', '8.8.8.8', false).ipV4).toBe('192.168.1.2');
    expect(resolveClientAddress('192.168.1.2', '192.168.1.3, 8.8.8.8', true).ipV4)
      .toBe('8.8.8.8');
  });
});

describe('seed API', () => {
  it('accepts a valid seed and rejects invalid seed values', async () => {
    expect((await harness.request('/api/seed', seedRequest('road-123'))).status).toBe(204);
    expect((await harness.request('/api/seed', seedRequest(123))).status).toBe(400);
    expect((await harness.request('/api/seed', seedRequest(''))).status).toBe(400);
    expect((await harness.request('/api/seed', seedRequest('x'.repeat(65)))).status).toBe(400);
  });

  it('rate limits requests after 30 per minute', async () => {
    for (let index = 0; index < 30; index += 1) {
      const response = await harness.request('/api/seed', seedRequest(`seed-${index}`));
      expect(response.status).toBe(204);
    }
    expect((await harness.request('/api/seed', seedRequest('over-limit'))).status).toBe(429);
    harness.setNow(FIXED_NOW + 60_001);
    expect((await harness.request('/api/seed', seedRequest('after-window'))).status).toBe(204);
  });
});

describe('heartbeat and IP bans', () => {
  it('records and updates a UUID client heartbeat', async () => {
    expect((await harness.request('/api/heartbeat', heartbeatRequest(CLIENT_ID_1, 'road-1'))).status)
      .toBe(204);
    harness.setNow(FIXED_NOW + 30_000);
    expect((await harness.request('/api/heartbeat', heartbeatRequest(CLIENT_ID_1))).status).toBe(204);
    const heartbeats = await harness.store.getHeartbeats(10);
    expect(heartbeats).toHaveLength(1);
    expect(heartbeats[0]).toMatchObject({
      clientId: CLIENT_ID_1,
      ipV4: '127.0.0.1',
      seed: 'road-1',
      firstSeen: FIXED_NOW,
      lastSeen: FIXED_NOW + 30_000,
    });
  });

  it('rejects invalid client identifiers and rate-limits heartbeat requests', async () => {
    expect((await harness.request('/api/heartbeat', heartbeatRequest('not-a-uuid'))).status).toBe(400);
    for (let attempt = 0; attempt < 6; attempt += 1) {
      expect((await harness.request('/api/heartbeat', heartbeatRequest(CLIENT_ID_1))).status)
        .toBe(204);
    }
    expect((await harness.request('/api/heartbeat', heartbeatRequest(CLIENT_ID_1))).status).toBe(429);
  });

  it('limits aggregate heartbeat traffic from one IP across different client IDs', async () => {
    for (let attempt = 1; attempt <= 120; attempt += 1) {
      const clientId = `00000000-0000-4000-8000-${attempt.toString(16).padStart(12, '0')}`;
      expect((await harness.request('/api/heartbeat', heartbeatRequest(clientId))).status).toBe(204);
    }
    const overLimitId = '00000000-0000-4000-8000-000000000121';
    expect((await harness.request('/api/heartbeat', heartbeatRequest(overLimitId))).status).toBe(429);
  });

  it('rejects seed and heartbeat requests from a banned IPv4 address', async () => {
    await harness.store.banIp('127.0.0.1', 'permanent', 'automated test', FIXED_NOW);
    expect((await harness.request('/api/seed', seedRequest('blocked'))).status).toBe(403);
    expect((await harness.request('/api/heartbeat', heartbeatRequest(CLIENT_ID_1))).status).toBe(403);
  });

  it('allows authenticated one-week bans and early unbans', async () => {
    const loginResponse = await login(TEST_PHRASE);
    const cookie = loginResponse.headers.get('set-cookie')?.split(';', 1)[0] ?? '';
    const response = await harness.request('/api/dev/bans', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ipV4: '1.2.3.4', duration: '1_week', reason: 'repeat abuse' }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      ipV4: '1.2.3.4',
      reason: 'repeat abuse',
      permanent: false,
      expiresAt: FIXED_NOW + 7 * 24 * 60 * 60 * 1000,
    });
    expect((await harness.request('/api/dev/bans')).status).toBe(401);
    const unban = await harness.request('/api/dev/unban', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ipV4: '1.2.3.4' }),
    });
    expect(unban.status).toBe(204);
    expect(await harness.store.getActiveBans(FIXED_NOW)).toHaveLength(0);
  });
});

describe('dev console authentication and statistics', () => {
  it('accepts normalized phrases and rejects an invalid or tampered session', async () => {
    expect((await harness.request('/api/dev/stats')).status).toBe(401);

    const success = await login('  TEST   dashboard   PHRASE  ');
    expect(success.status).toBe(204);
    const setCookie = success.headers.get('set-cookie');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/');
    const cookie = setCookie?.split(';', 1)[0];
    expect(cookie).toBeTruthy();
    expect((await harness.request('/api/dev/stats', {
      headers: { Cookie: cookie ?? '' },
    })).status).toBe(200);
    expect((await harness.request('/api/dev/stats', {
      headers: { Cookie: 'gearup_dev_session=tampered' },
    })).status).toBe(401);
    expect((await login('wrong phrase')).status).toBe(401);
  });

  it('locks out the sixth failed login in the ten-minute window', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await login('incorrect')).status).toBe(401);
    }
    expect((await login('incorrect')).status).toBe(429);
  });

  it('does not count successful logins toward the failure limit', async () => {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      expect((await login(TEST_PHRASE)).status).toBe(204);
    }
    expect((await login('incorrect')).status).toBe(401);
  });

  it('calculates client activity, seed windows, unknown IPs, and recent rows', async () => {
    await harness.store.insertSeed('active-first', '8.8.8.8', FIXED_NOW - 1_000);
    await harness.store.insertSeed('active-repeat', '8.8.8.8', FIXED_NOW - 2_000);
    await harness.store.insertSeed('inactive', '1.1.1.1', FIXED_NOW - 60 * 60_000);
    await harness.store.insertSeed('unknown', null, FIXED_NOW - 23 * 60 * 60_000);
    await harness.store.insertSeed('outside-24-hours', '8.8.4.4', FIXED_NOW - 25 * 60 * 60_000);
    await harness.store.recordHeartbeat(CLIENT_ID_1, '8.8.8.8', 'active-repeat', FIXED_NOW - 1_000);
    await harness.store.recordHeartbeat(CLIENT_ID_2, '1.1.1.1', 'inactive', FIXED_NOW - 60 * 60_000);
    await harness.store.recordHeartbeat(CLIENT_ID_3, null, null, FIXED_NOW - 60 * 60_000);

    const success = await login(TEST_PHRASE);
    const cookie = success.headers.get('set-cookie')?.split(';', 1)[0] ?? '';
    const response = await harness.request('/api/dev/stats', {
      headers: { Cookie: cookie },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      totalUsers: 3,
      activeUsers: 1,
      inactiveUsers: 2,
      totalSeeds: 5,
      seeds24h: 4,
      unknownIpSeeds: 1,
      activeBans: 0,
      activeWindowSeconds: 120,
      recent: expect.arrayContaining([
        expect.objectContaining({ seed: 'active-first', ipV4: '8.8.8.8' }),
        expect.objectContaining({ seed: 'unknown', ipV4: null }),
      ]),
    });
  });
});
