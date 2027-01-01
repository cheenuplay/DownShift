import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  type AdminLoginResult,
  type BanDuration,
  type BanRecord,
  type CreateFeedbackInput,
  type CreateNotificationInput,
  type FeedbackKind,
  type FeedbackRecord,
  type FeedbackStatus,
  type HeartbeatRecord,
  type NotificationLevel,
  type NotificationRecord,
  type RateLimitRecord,
  type RecentSeed,
  type SeedStats,
  type SeedStore,
  type UpdateFeedbackInput,
} from './store.js';
import { SupabaseCallError, MissingConfigurationError, errorMessage } from './api-errors.js';
import { rateLimitPolicyForKey } from './rate-limit-policy.js';
import { type SupabaseDatabase } from './supabase-database.js';

interface SupabaseSeedRow {
  id: number;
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

interface SupabaseFeedbackRow {
  id: number;
  kind: string;
  message: string;
  ip_v4: string | null;
  client_id: string | null;
  vehicle_id: string | null;
  map_code: string | null;
  tags: string[] | null;
  status: string;
  created_at: string;
}

interface SupabaseNotificationRow {
  id: number;
  title: string;
  message: string;
  level: string;
  cta_label: string | null;
  cta_url: string | null;
  active: boolean;
  expires_at: string | null;
  created_at: string;
}

function mapNotification(row: SupabaseNotificationRow): NotificationRecord {
  const level: NotificationLevel =
    row.level === 'update' || row.level === 'warning' || row.level === 'alert'
      ? row.level
      : 'info';
  return {
    id: numberValue(row.id, 'notification id'),
    title: row.title,
    message: row.message,
    level,
    ctaLabel: row.cta_label,
    ctaUrl: row.cta_url,
    active: Boolean(row.active),
    expiresAt: row.expires_at ? timestampValue(row.expires_at, 'notification expiry') : null,
    createdAt: timestampValue(row.created_at, 'notification timestamp'),
  };
}

type SupabaseResult<T> = {
  data: T;
  error: { code: string; message: string } | null;
};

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

function requiredRows<T>(rows: T[] | null, name: string): T[] {
  if (rows === null) throw new Error(`Supabase response has no ${name} rows`);
  return rows;
}

function requiredBoolean(value: boolean | null, name: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`Supabase response has invalid ${name}`);
  return value;
}

function mapResponse<T>(operation: string, map: () => T): T {
  try {
    return map();
  } catch (error) {
    throw new SupabaseCallError(operation, 'INVALID_RESPONSE', errorMessage(error));
  }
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

function mapFeedback(row: SupabaseFeedbackRow): FeedbackRecord {
  const kind: FeedbackKind = row.kind === 'bug' || row.kind === 'idea' ? row.kind : 'feedback';
  const status: FeedbackStatus = row.status === 'reviewed' || row.status === 'resolved'
    ? row.status
    : 'open';
  const tags = Array.isArray(row.tags)
    ? row.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
    : [];
  return {
    id: numberValue(row.id, 'feedback id'),
    kind,
    message: row.message,
    ipV4: row.ip_v4,
    clientId: row.client_id,
    vehicleId: row.vehicle_id,
    mapCode: row.map_code,
    tags,
    status,
    createdAt: timestampValue(row.created_at, 'feedback timestamp'),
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
  private clientValue: SupabaseClient<SupabaseDatabase> | undefined;

  constructor(
    private readonly supabaseUrl: string | undefined,
    private readonly secretKey: string | undefined,
    private readonly fetcher?: typeof fetch,
    private readonly authKey?: string | undefined,
  ) {}

  private client(): SupabaseClient<SupabaseDatabase> {
    if (this.clientValue) return this.clientValue;

    const supabaseUrl = this.supabaseUrl;
    const secretKey = this.secretKey;
    const missingVariables: string[] = [];
    if (!supabaseUrl) missingVariables.push('SUPABASE_URL or VITE_SUPABASE_URL');
    if (!secretKey) {
      missingVariables.push('SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY');
    }
    if (missingVariables.length > 0) {
      throw new MissingConfigurationError(missingVariables);
    }
    if (!supabaseUrl || !secretKey) throw new MissingConfigurationError(missingVariables);

    const clientOptions = {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      ...(this.fetcher ? { global: { fetch: this.fetcher } } : {}),
    };
    try {
      this.clientValue = createClient<SupabaseDatabase>(
        supabaseUrl,
        secretKey,
        clientOptions,
      );
    } catch (error) {
      throw new SupabaseCallError('createClient', 'CLIENT_INIT', errorMessage(error));
    }
    return this.clientValue;
  }

  private async run<T>(
    operation: string,
    request: () => PromiseLike<SupabaseResult<T>>,
  ): Promise<T> {
    try {
      const { data, error } = await request();
      if (error) throw new SupabaseCallError(operation, error.code, error.message);
      return data;
    } catch (error) {
      if (error instanceof SupabaseCallError || error instanceof MissingConfigurationError) {
        throw error;
      }
      throw new SupabaseCallError(operation, 'NETWORK', errorMessage(error));
    }
  }

  async insertSeed(seed: string, ipV4: string | null, createdAt: number): Promise<void> {
    await this.run('insert seed_log', () => this.client()
      .from('seed_log')
      .insert({
        seed,
        ip_v4: ipV4,
        created_at: new Date(createdAt).toISOString(),
      }));
  }

  async getStats(_now: number, activeWindowSeconds: number): Promise<SeedStats> {
    const client = this.client();
    const [statsValue, seedRows] = await Promise.all([
      this.run('rpc dev_stats', () => client.rpc('dev_stats', {
        p_active_window: `${activeWindowSeconds} seconds`,
      })),
      this.run('select seed_log', () => client
        .from('seed_log')
        .select('id,seed,ip_v4,created_at')
        .order('created_at', { ascending: false })
        .limit(50)),
    ]);
    return mapResponse('map dev_stats and seed_log response', () => {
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
        openFeedback: stats.open_feedback === undefined || stats.open_feedback === null
          ? 0
          : numberValue(stats.open_feedback, 'open feedback'),
        activeWindowSeconds,
        recent: requiredRows(seedRows, 'seed_log').map(mapSeed),
      };
    });
  }

  async checkHealth(activeWindowSeconds: number): Promise<void> {
    const client = this.client();
    await this.run('rpc dev_stats', () => client.rpc('dev_stats', {
      p_active_window: `${activeWindowSeconds} seconds`,
    }));
  }

  async isIpBanned(ipV4: string, _now: number): Promise<boolean> {
    const result = await this.run('rpc is_ip_banned', () => this.client()
      .rpc('is_ip_banned', { p_ip: ipV4 }));
    return mapResponse('map is_ip_banned response', () => requiredBoolean(result, 'ban status'));
  }

  async hitRateLimit(
    key: string,
    limit: number,
    windowSeconds: number,
    _now: number,
  ): Promise<boolean> {
    const result = await this.run('rpc hit_rate_limit', () => this.client().rpc('hit_rate_limit', {
      p_key: key,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    }));
    return mapResponse('map hit_rate_limit response', () => requiredBoolean(result, 'rate-limit status'));
  }

  async isRateLimitAllowed(
    key: string,
    limit: number,
    windowSeconds: number,
    now: number,
  ): Promise<boolean> {
    const row = await this.run('select login rate limit', () => this.client()
      .from('rate_limits')
      .select('window_start,hits')
      .eq('key', key)
      .maybeSingle());
    if (!row) return true;
    return mapResponse('map login rate-limit response', () => {
      const windowStart = timestampValue(row.window_start, 'rate-limit timestamp');
      const hits = numberValue(row.hits, 'rate-limit hits');
      return now - windowStart > windowSeconds * 1000 || hits < limit;
    });
  }

  async recordHeartbeat(
    clientId: string,
    ipV4: string | null,
    seed: string | null,
    _now: number,
  ): Promise<void> {
    await this.run('rpc record_heartbeat', () => this.client().rpc('record_heartbeat', {
      p_client_id: clientId,
      p_ip: ipV4,
      p_seed: seed,
    }));
  }

  async getHeartbeats(limit: number): Promise<HeartbeatRecord[]> {
    const rows = await this.run('select heartbeat', () => this.client()
      .from('heartbeat')
      .select('client_id,ip_v4,seed,first_seen,last_seen')
      .order('last_seen', { ascending: false })
      .limit(limit));
    return mapResponse('map heartbeat response', () => requiredRows(rows, 'heartbeat').map(mapHeartbeat));
  }

  async getActiveBans(_now: number): Promise<BanRecord[]> {
    const rows = await this.run('select active_bans', () => this.client()
      .from('active_bans')
      .select('id,ip_v4,reason,banned_at,expires_at,permanent')
      .order('banned_at', { ascending: false }));
    return mapResponse('map active_bans response', () => requiredRows(rows, 'active_bans').map(mapBan));
  }

  async banIp(
    ipV4: string,
    duration: BanDuration,
    reason: string | null,
    _now: number,
  ): Promise<BanRecord> {
    const value = await this.run('rpc ban_ip', () => this.client().rpc('ban_ip', {
      p_ip: ipV4,
      p_duration: duration,
      p_reason: reason,
    }));
    return mapResponse('map ban_ip response', () => mapBan(rpcRow(value)));
  }

  async unbanIp(ipV4: string, _now: number): Promise<number> {
    const count = await this.run('rpc unban_ip', () => this.client().rpc('unban_ip', {
      p_ip: ipV4,
    }));
    return mapResponse('map unban_ip response', () => numberValue(count, 'unban count'));
  }

  async getRateLimits(now: number, limit: number): Promise<RateLimitRecord[]> {
    const rows = await this.run('select rate_limits', () => this.client()
      .from('rate_limits')
      .select('key,window_start,hits')
      .gte('window_start', new Date(now - 24 * 60 * 60 * 1000).toISOString())
      .order('window_start', { ascending: false })
      .limit(limit));
    return mapResponse('map rate_limits response', () => requiredRows(rows, 'rate_limits').map((row) => {
      const policy = rateLimitPolicyForKey(row.key);
      return {
        key: row.key,
        windowStart: timestampValue(row.window_start, 'rate-limit timestamp'),
        hits: row.hits,
        limit: policy.limit,
        windowSeconds: policy.windowSeconds,
      };
    }));
  }

  async insertFeedback(input: CreateFeedbackInput): Promise<void> {
    await this.run('insert feedback', () => this.client()
      .from('feedback')
      .insert({
        kind: input.kind,
        message: input.message,
        ip_v4: input.ipV4,
        client_id: input.clientId,
        vehicle_id: input.vehicleId,
        map_code: input.mapCode,
        created_at: new Date(input.createdAt).toISOString(),
      }));
  }

  async getFeedback(limit: number): Promise<FeedbackRecord[]> {
    const rows = await this.run('select feedback', () => this.client()
      .from('feedback')
      .select('id,kind,message,ip_v4,client_id,vehicle_id,map_code,tags,status,created_at')
      .order('created_at', { ascending: false })
      .limit(limit));
    return mapResponse('map feedback response', () => requiredRows(rows, 'feedback').map(mapFeedback));
  }

  async updateFeedback(id: number, input: UpdateFeedbackInput): Promise<FeedbackRecord> {
    const patch: { tags?: string[]; status?: string } = {};
    if (input.tags !== undefined) patch.tags = input.tags;
    if (input.status !== undefined) patch.status = input.status;
    const row = await this.run('update feedback', () => this.client()
      .from('feedback')
      .update(patch)
      .eq('id', id)
      .select('id,kind,message,ip_v4,client_id,vehicle_id,map_code,tags,status,created_at')
      .single());
    return mapResponse('map update feedback response', () => {
      if (!row) throw new Error('Supabase response has no updated feedback row');
      return mapFeedback(row);
    });
  }

  async deleteFeedback(id: number): Promise<void> {
    await this.run('delete feedback', () => this.client()
      .from('feedback')
      .delete()
      .eq('id', id));
  }

  async getActiveNotifications(now: number, limit: number): Promise<NotificationRecord[]> {
    const rows = await this.run('select active notifications', () => this.client()
      .from('notifications')
      .select('id,title,message,level,cta_label,cta_url,active,expires_at,created_at')
      .eq('active', true)
      .order('created_at', { ascending: false })
      .limit(Math.max(limit * 3, 30)));
    return mapResponse('map active notifications', () => requiredRows(rows, 'notifications')
      .map(mapNotification)
      .filter((item) => item.expiresAt === null || item.expiresAt > now)
      .slice(0, limit));
  }

  async getAllNotifications(limit: number): Promise<NotificationRecord[]> {
    const rows = await this.run('select notifications', () => this.client()
      .from('notifications')
      .select('id,title,message,level,cta_label,cta_url,active,expires_at,created_at')
      .order('created_at', { ascending: false })
      .limit(limit));
    return mapResponse('map notifications', () => requiredRows(rows, 'notifications').map(mapNotification));
  }

  async createNotification(input: CreateNotificationInput): Promise<NotificationRecord> {
    const row = await this.run('insert notification', () => this.client()
      .from('notifications')
      .insert({
        title: input.title,
        message: input.message,
        level: input.level,
        cta_label: input.ctaLabel,
        cta_url: input.ctaUrl,
        active: true,
        expires_at: input.expiresAt === null ? null : new Date(input.expiresAt).toISOString(),
        created_at: new Date(input.createdAt).toISOString(),
      })
      .select('id,title,message,level,cta_label,cta_url,active,expires_at,created_at')
      .single());
    return mapResponse('map create notification response', () => {
      if (!row) throw new Error('Supabase response has no created notification row');
      return mapNotification(row);
    });
  }

  async setNotificationActive(id: number, active: boolean): Promise<NotificationRecord> {
    const row = await this.run('update notification', () => this.client()
      .from('notifications')
      .update({ active })
      .eq('id', id)
      .select('id,title,message,level,cta_label,cta_url,active,expires_at,created_at')
      .single());
    return mapResponse('map update notification response', () => {
      if (!row) throw new Error('Supabase response has no updated notification row');
      return mapNotification(row);
    });
  }

  async verifyAdminCredentials(email: string, password: string): Promise<AdminLoginResult> {
    const supabaseUrl = this.supabaseUrl;
    const secretKey = this.secretKey;
    const missingVariables: string[] = [];
    if (!supabaseUrl) missingVariables.push('SUPABASE_URL or VITE_SUPABASE_URL');
    if (!secretKey) {
      missingVariables.push('SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY');
    }
    if (missingVariables.length > 0 || !supabaseUrl || !secretKey) {
      throw new MissingConfigurationError(missingVariables);
    }

    const fetchFn = this.fetcher ?? fetch;
    const tokenUrl = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/token?grant_type=password`;
    const apiKey = this.authKey?.trim() || secretKey;

    let response: Response;
    try {
      response = await fetchFn(tokenUrl, {
        method: 'POST',
        headers: {
          apikey: apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email, password }),
      });
    } catch (error) {
      throw new SupabaseCallError('admin sign in', 'NETWORK_ERROR', errorMessage(error));
    }

    const payload = await response.json().catch(() => null) as {
      user?: { id?: unknown; email?: unknown };
      error_code?: unknown;
      error?: unknown;
      error_description?: unknown;
      msg?: unknown;
      message?: unknown;
    } | null;

    if (!response.ok) {
      const code = typeof payload?.error_code === 'string'
        ? payload.error_code
        : typeof payload?.error === 'string'
          ? payload.error
          : `HTTP_${response.status}`;
      const message = typeof payload?.msg === 'string'
        ? payload.msg
        : typeof payload?.error_description === 'string'
          ? payload.error_description
          : typeof payload?.message === 'string'
            ? payload.message
            : `Auth request failed (${response.status})`;
      const lower = `${code} ${message}`.toLowerCase();
      const isApiKeyFailure = lower.includes('api key') ||
        lower.includes('apikey') ||
        lower.includes('unregistered');
      if (
        !isApiKeyFailure &&
        (response.status === 400 || response.status === 401) &&
        (
          lower.includes('invalid_credentials') ||
          lower.includes('invalid login credentials') ||
          lower.includes('email not confirmed') ||
          lower.includes('email_not_confirmed') ||
          lower.includes('invalid_grant')
        )
      ) {
        return { ok: false, reason: 'invalid_credentials' };
      }
      throw new SupabaseCallError('admin sign in', code, message);
    }

    const userId = typeof payload?.user?.id === 'string' ? payload.user.id : '';
    const userEmail = typeof payload?.user?.email === 'string' ? payload.user.email : email;
    if (!userId) {
      throw new SupabaseCallError('admin sign in', 'INVALID_RESPONSE', 'Auth response has no user id');
    }

    const adminRow = await this.run('select portfolio admin', () => this.client()
      .from('portfolio_admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle());
    if (!adminRow) {
      return { ok: false, reason: 'not_admin' };
    }
    return { ok: true, userId, email: userEmail };
  }

  async deleteNotification(id: number): Promise<void> {
    await this.run('delete notification', () => this.client()
      .from('notifications')
      .delete()
      .eq('id', id));
  }
}
