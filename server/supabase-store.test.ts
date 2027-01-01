import { describe, expect, it } from 'vitest';
import { SupabaseSeedStore } from './supabase-store.js';

describe('Supabase service store', () => {
  it('uses the server-only role key for RPC requests', async () => {
    let requestUrl = '';
    let requestHeaders = new Headers();
    let requestBody = '';
    const fetcher: typeof fetch = async (input, init) => {
      requestUrl = input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;
      requestHeaders = new Headers(init?.headers);
      requestBody = typeof init?.body === 'string' ? init.body : '';
      return new Response('true', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const store = new SupabaseSeedStore(
      'https://example.supabase.co',
      'test-service-role-key',
      fetcher,
    );

    await expect(store.hitRateLimit('seed:1.2.3.4', 30, 60)).resolves.toBe(true);
    expect(requestUrl).toBe('https://example.supabase.co/rest/v1/rpc/hit_rate_limit');
    expect(requestHeaders.get('apikey')).toBe('test-service-role-key');
    expect(requestHeaders.get('Authorization')).toBe('Bearer test-service-role-key');
    expect(requestBody).toBe(JSON.stringify({
      p_key: 'seed:1.2.3.4',
      p_limit: 30,
      p_window_seconds: 60,
    }));
  });

  it('maps database timestamps and heartbeat aggregates to the console contract', async () => {
    const fetcher: typeof fetch = async (input) => {
      const requestUrl = input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;
      const data: unknown = requestUrl.includes('/rpc/dev_stats')
        ? {
            total_users: 2,
            active_users: 1,
            inactive_users: 1,
            total_seeds: 3,
            seeds_24h: 2,
            unknown_ip_seeds: 1,
            active_bans: 1,
            active_window_seconds: 120,
          }
        : [{
            id: 8,
            seed: 'road-8',
            ip_v4: null,
            created_at: '2026-01-02T03:04:05.000Z',
          }];
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const store = new SupabaseSeedStore(
      'https://example.supabase.co',
      'test-service-role-key',
      fetcher,
    );

    await expect(store.getStats(Date.now(), 120)).resolves.toMatchObject({
      totalUsers: 2,
      activeUsers: 1,
      inactiveUsers: 1,
      totalSeeds: 3,
      seeds24h: 2,
      unknownIpSeeds: 1,
      activeBans: 1,
      activeWindowSeconds: 120,
      recent: [{
        id: 8,
        seed: 'road-8',
        ipV4: null,
        createdAt: Date.parse('2026-01-02T03:04:05.000Z'),
      }],
    });
  });

  it('inserts, reads, and updates feedback tags and status in Supabase', async () => {
    const calls: Array<{ url: string; method: string; body: string }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url = input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;
      const method = init?.method ?? 'GET';
      const body = typeof init?.body === 'string' ? init.body : '';
      calls.push({ url, method, body });
      if (method === 'GET') {
        return new Response(JSON.stringify([{
          id: 42,
          kind: 'bug',
          message: 'Wheel wobbles in reverse',
          ip_v4: '203.0.113.10',
          client_id: '00000000-0000-4000-8000-000000000001',
          vehicle_id: 'porsche-911-gt3',
          map_code: 'GU1-test-f112c05042m0',
          tags: ['wheels'],
          status: 'open',
          created_at: '2026-01-02T03:04:05.000Z',
        }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (method === 'PATCH') {
        return new Response(JSON.stringify({
          id: 42,
          kind: 'bug',
          message: 'Wheel wobbles in reverse',
          ip_v4: '203.0.113.10',
          client_id: '00000000-0000-4000-8000-000000000001',
          vehicle_id: 'porsche-911-gt3',
          map_code: 'GU1-test-f112c05042m0',
          tags: ['wheels', 'fixed'],
          status: 'resolved',
          created_at: '2026-01-02T03:04:05.000Z',
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(null, { status: 201 });
    };
    const store = new SupabaseSeedStore(
      'https://example.supabase.co',
      'test-service-role-key',
      fetcher,
    );

    await store.insertFeedback({
      kind: 'bug',
      message: 'Wheel wobbles in reverse',
      ipV4: '203.0.113.10',
      clientId: '00000000-0000-4000-8000-000000000001',
      vehicleId: 'porsche-911-gt3',
      mapCode: 'GU1-test-f112c05042m0',
      createdAt: Date.parse('2026-01-02T03:04:05.000Z'),
    });
    const list = await store.getFeedback(50);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: 42,
      kind: 'bug',
      ipV4: '203.0.113.10',
      tags: ['wheels'],
      status: 'open',
    });

    const updated = await store.updateFeedback(42, { tags: ['wheels', 'fixed'], status: 'resolved' });
    expect(updated.tags).toEqual(['wheels', 'fixed']);
    expect(updated.status).toBe('resolved');
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.url).toContain('/rest/v1/feedback');
  });

  it('verifies Supabase Auth admin credentials against portfolio_admins', async () => {
    const calls: Array<{ url: string; method: string; apikey: string | null }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url = input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? 'GET', apikey: headers.get('apikey') });
      if (url.includes('/auth/v1/token?grant_type=password')) {
        return new Response(JSON.stringify({
          user: { id: 'admin-uid-1', email: 'admin@example.com' },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ user_id: 'admin-uid-1' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const store = new SupabaseSeedStore(
      'https://example.supabase.co',
      'test-service-role-key',
      fetcher,
      'test-anon-key',
    );

    await expect(store.verifyAdminCredentials('admin@example.com', 'secret'))
      .resolves.toEqual({ ok: true, userId: 'admin-uid-1', email: 'admin@example.com' });
    expect(calls[0]).toEqual({
      url: 'https://example.supabase.co/auth/v1/token?grant_type=password',
      method: 'POST',
      apikey: 'test-anon-key',
    });
    expect(calls[1]?.url).toContain('/rest/v1/portfolio_admins');
    expect(calls[1]?.apikey).toBe('test-service-role-key');
  });

  it('rejects non-admin users and invalid credentials cleanly', async () => {
    const nonAdminFetcher: typeof fetch = async (input) => {
      const url = input instanceof Request
        ? input.url
        : input instanceof URL
          ? input.href
          : input;
      if (url.includes('/auth/v1/token')) {
        return new Response(JSON.stringify({
          user: { id: 'user-uid-2', email: 'user@example.com' },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('null', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const nonAdminStore = new SupabaseSeedStore(
      'https://example.supabase.co',
      'test-service-role-key',
      nonAdminFetcher,
    );
    await expect(nonAdminStore.verifyAdminCredentials('user@example.com', 'secret'))
      .resolves.toEqual({ ok: false, reason: 'not_admin' });

    const invalidFetcher: typeof fetch = async () => new Response(JSON.stringify({
      error_code: 'invalid_credentials',
      msg: 'Invalid login credentials',
    }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    const invalidStore = new SupabaseSeedStore(
      'https://example.supabase.co',
      'test-service-role-key',
      invalidFetcher,
    );
    await expect(invalidStore.verifyAdminCredentials('admin@example.com', 'wrong'))
      .resolves.toEqual({ ok: false, reason: 'invalid_credentials' });

    const badKeyFetcher: typeof fetch = async () => new Response(JSON.stringify({
      message: 'Unregistered API key',
    }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    const badKeyStore = new SupabaseSeedStore(
      'https://example.supabase.co',
      'stale-key',
      badKeyFetcher,
    );
    await expect(badKeyStore.verifyAdminCredentials('admin@example.com', 'pw'))
      .rejects.toThrow('Unregistered API key');
  });
});
