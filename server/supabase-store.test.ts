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
});
