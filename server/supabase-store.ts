import {
  type BanDuration,
  type BanRecord,
  type HeartbeatRecord,
  type RateLimitRecord,
  type RecentSeed,
  type SeedStats,
  type SeedStore,
} from './db.js';
import { rateLimitPolicyForKey } from './rate-limit-policy.js';

interface SupabaseSeedRow {
  id: number | string;
  seed: string;
  ip_v4: string | null;
  created_at: string;
}

interface SupabaseHeartbeatRow {
  client_id: string;
  ip_v4: string | null;
  seed: string | null;
  first_seen: string;
  last_seen: string;
}

interface SupabaseRateLimitRow {
  key: string;
  window_start: string;
  hits: number;
}

function objectValue(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Supabase returned an invalid response');
  }
  return value as Record<string, unknown>;
}

function rpcRow(value: unknown): Record<string, unknown> {
  const row = Array.isArray(value) ? value[0] : value;
  return objectValue(row);
}

function numberValue(value: unknown, name: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Supabase response has invalid ${name}`);
  return parsed;
}

function timestampValue(value: string, name: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`Supabase response has invalid ${name}`);
  return parsed;
}

function mapSeed(row: SupabaseSeedRow): RecentSeed {
  return {
    id: numberValue(row.id, 'seed id'),
    seed: row.seed,
    ipV4: row.ip_v4,
    createdAt: timestampValue(row.created_at, 'seed timestamp'),
  };
}

function mapHeartbeat(row: SupabaseHeartbeatRow): HeartbeatRecord {
  return {
    clientId: row.client_id,
    ipV4: row.ip_v4,
    seed: row.seed,
    firstSeen: timestampValue(row.first_seen, 'heartbeat first_seen'),
    lastSeen: timestampValue(row.last_seen, 'heartbeat last_seen'),
  };
}

function requiredString(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') throw new Error(`Supabase response has invalid ${key}`);
  return value;
}

function mapBan(value: unknown): BanRecord {
  const row = objectValue(value);
  const expiresAtValue = row.expires_at;
  const liftedAtValue = row.lifted_at;
  if (expiresAtValue !== null && expiresAtValue !== undefined && typeof expiresAtValue !== 'string') {
    throw new Error('Supabase response has invalid ban expiry');
  }
  if (liftedAtValue !== null && liftedAtValue !== undefined && typeof liftedAtValue !== 'string') {
    throw new Error('Supabase response has invalid ban lift timestamp');
  }
  const expiresAt = typeof expiresAtValue === 'string'
    ? timestampValue(expiresAtValue, 'ban expiry')
    : null;
  return {
    id: numberValue(row.id, 'ban id'),
    ipV4: requiredString(row, 'ip_v4'),
    reason: typeof row.reason === 'string' ? row.reason : null,
    bannedAt: timestampValue(requiredString(row, 'banned_at'), 'ban timestamp'),
    expiresAt,
    liftedAt: typeof liftedAtValue === 'string'
      ? timestampValue(liftedAtValue, 'ban lift timestamp')
      : null,
    permanent: typeof row.permanent === 'boolean' ? row.permanent : expiresAt === null,
  };
}

export class SupabaseSeedStore implements SeedStore {
  private readonly baseUrl: URL;

  constructor(
    supabaseUrl: string,
    private readonly serviceRoleKey: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.baseUrl = new URL(supabaseUrl);
    if (
      this.baseUrl.protocol !== 'https:' &&
      this.baseUrl.hostname !== 'localhost' &&
      this.baseUrl.hostname !== '127.0.0.1'
    ) {
      throw new Error('Supabase URL must use HTTPS');
    }
    if (!serviceRoleKey.trim()) throw new Error('Supabase service-role key is required');
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = new URL(`/rest/v1/${path}`, this.baseUrl);
    const headers = new Headers(init.headers);
    headers.set('apikey', this.serviceRoleKey);
    headers.set('Authorization', `Bearer ${this.serviceRoleKey}`);
    headers.set('Accept', 'application/json');
    if (init.body !== undefined) headers.set('Content-Type', 'application/json');

    const response = await this.fetcher(url, {
      ...init,
      headers,
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error(`Supabase request failed with HTTP ${response.status}`);
    }
    if (response.status === 204) return undefined as T;
    return await response.json() as T;
  }

  private async rpc<T>(functionName: string, args: Record<string, unknown>): Promise<T> {
    return this.request<T>(`rpc/${functionName}`, {
      method: 'POST',
      body: JSON.stringify(args),
    });
  }

  private async rows<T>(table: string, query: Record<string, string>): Promise<T[]> {
    const params = new URLSearchParams(query);
    return this.request<T[]>(`${table}?${params.toString()}`);
  }

  async insertSeed(seed: string, ipV4: string | null): Promise<void> {
    await this.request<void>('seed_log', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify([{ seed, ip_v4: ipV4 }]),
    });
  }

  async getStats(_now: number, activeWindowSeconds: number): Promise<SeedStats> {
    const [statsValue, seedRows] = await Promise.all([
      this.rpc<unknown>('dev_stats', {
        p_active_window: `${activeWindowSeconds} seconds`,
      }),
      this.rows<SupabaseSeedRow>('seed_log', {
        select: 'id,seed,ip_v4,created_at',
        order: 'created_at.desc',
        limit: '50',
      }),
    ]);
    const stats = objectValue(statsValue);
    const totalUsers = numberValue(stats.total_users, 'total users');
    const activeUsers = numberValue(stats.active_users, 'active users');
    return {
      totalUsers,
      activeUsers,
      inactiveUsers: numberValue(stats.inactive_users, 'inactive users'),
      totalSeeds: numberValue(stats.total_seeds, 'total seeds'),
      seeds24h: numberValue(stats.seeds_24h, '24-hour seeds'),
      unknownIpSeeds: numberValue(stats.unknown_ip_seeds, 'unknown-IP seeds'),
      activeBans: numberValue(stats.active_bans, 'active bans'),
      activeWindowSeconds,
      recent: seedRows.map(mapSeed),
    };
  }

  async isIpBanned(ipV4: string): Promise<boolean> {
    return this.rpc<boolean>('is_ip_banned', { p_ip: ipV4 });
  }

  async hitRateLimit(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<boolean> {
    return this.rpc<boolean>('hit_rate_limit', {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
  }

  async isRateLimitAllowed(
    key: string,
    limit: number,
    windowSeconds: number,
  ): Promise<boolean> {
    return this.rpc<boolean>('check_rate_limit', {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
  }

  async recordHeartbeat(
    clientId: string,
    ipV4: string | null,
    seed: string | null,
  ): Promise<void> {
    await this.rpc<void>('record_heartbeat', {
      p_client_id: clientId,
      p_ip: ipV4,
      p_seed: seed,
    });
  }

  async getHeartbeats(limit: number): Promise<HeartbeatRecord[]> {
    const rows = await this.rows<SupabaseHeartbeatRow>('heartbeat', {
      select: 'client_id,ip_v4,seed,first_seen,last_seen',
      order: 'last_seen.desc',
      limit: String(limit),
    });
    return rows.map(mapHeartbeat);
  }

  async getActiveBans(_now: number): Promise<BanRecord[]> {
    const rows = await this.rows<unknown>('active_bans', {
      select: 'id,ip_v4,reason,banned_at,expires_at,permanent',
      order: 'banned_at.desc',
    });
    return rows.map(mapBan);
  }

  async banIp(
    ipV4: string,
    duration: BanDuration,
    reason: string | null,
  ): Promise<BanRecord> {
    const value = await this.rpc<unknown>('ban_ip', {
      p_ip: ipV4,
      p_duration: duration,
      p_reason: reason,
    });
    return mapBan(rpcRow(value));
  }

  async unbanIp(ipV4: string): Promise<number> {
    const value = await this.rpc<unknown>('unban_ip', { p_ip: ipV4 });
    return numberValue(value, 'unban count');
  }

  async getRateLimits(now: number, limit: number): Promise<RateLimitRecord[]> {
    const rows = await this.rows<SupabaseRateLimitRow>('rate_limits', {
      select: 'key,window_start,hits',
      window_start: `gte.${new Date(now - 24 * 60 * 60 * 1000).toISOString()}`,
      order: 'window_start.desc',
      limit: String(limit),
    });
    return rows.map((row) => {
      const policy = rateLimitPolicyForKey(row.key);
      return {
        key: row.key,
        windowStart: timestampValue(row.window_start, 'rate-limit timestamp'),
        hits: row.hits,
        limit: policy.limit,
        windowSeconds: policy.windowSeconds,
      };
    });
  }

  async purgeRateLimits(_cutoff: number): Promise<number> {
    await this.rpc<void>('purge_rate_limits', {});
    return 0;
  }

  async deleteOlderThan(cutoff: number): Promise<number> {
    const query = new URLSearchParams({
      created_at: `lt.${new Date(cutoff).toISOString()}`,
      select: 'id',
    });
    const deleted = await this.request<unknown[]>(`seed_log?${query.toString()}`, {
      method: 'DELETE',
      headers: { Prefer: 'return=representation' },
    });
    return deleted.length;
  }
}
