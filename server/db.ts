import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { rateLimitPolicyForKey } from './rate-limit-policy.js';

export type SqliteDatabase = InstanceType<typeof Database>;

export interface RecentSeed {
  id: number;
  seed: string;
  ipV4: string | null;
  createdAt: number;
}

export interface HeartbeatRecord {
  clientId: string;
  ipV4: string | null;
  seed: string | null;
  firstSeen: number;
  lastSeen: number;
}

export type BanDuration = '1_week' | 'permanent';

export interface BanRecord {
  id: number;
  ipV4: string;
  reason: string | null;
  bannedAt: number;
  expiresAt: number | null;
  liftedAt: number | null;
  permanent: boolean;
}

export interface RateLimitRecord {
  key: string;
  windowStart: number;
  hits: number;
  limit: number;
  windowSeconds: number;
}

export interface SeedStats {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  totalSeeds: number;
  seeds24h: number;
  unknownIpSeeds: number;
  activeBans: number;
  activeWindowSeconds: number;
  recent: RecentSeed[];
}

export type MaybePromise<T> = T | Promise<T>;

interface CountRow {
  count: number;
}

interface RecentSeedRow {
  id: number;
  seed: string;
  ip_v4: string | null;
  created_at: number;
}

interface HeartbeatRow {
  client_id: string;
  ip_v4: string | null;
  seed: string | null;
  first_seen: number;
  last_seen: number;
}

interface BanRow {
  id: number;
  ip_v4: string;
  reason: string | null;
  banned_at: number;
  expires_at: number | null;
  lifted_at: number | null;
}

interface RateLimitRow {
  key: string;
  window_start: number;
  hits: number;
}

export interface SeedStore {
  insertSeed(seed: string, ipV4: string | null, createdAt: number): MaybePromise<void>;
  getStats(now: number, activeWindowSeconds: number): MaybePromise<SeedStats>;
  isIpBanned(ipV4: string, now: number): MaybePromise<boolean>;
  isRateLimitAllowed(key: string, limit: number, windowSeconds: number, now: number): MaybePromise<boolean>;
  hitRateLimit(key: string, limit: number, windowSeconds: number, now: number): MaybePromise<boolean>;
  recordHeartbeat(
    clientId: string,
    ipV4: string | null,
    seed: string | null,
    now: number,
  ): MaybePromise<void>;
  getHeartbeats(limit: number): MaybePromise<HeartbeatRecord[]>;
  getActiveBans(now: number): MaybePromise<BanRecord[]>;
  banIp(ipV4: string, duration: BanDuration, reason: string | null, now: number): MaybePromise<BanRecord>;
  unbanIp(ipV4: string, now: number): MaybePromise<number>;
  getRateLimits(now: number, limit: number): MaybePromise<RateLimitRecord[]>;
  purgeRateLimits(cutoff: number): MaybePromise<number>;
  deleteOlderThan(cutoff: number): MaybePromise<number>;
}

export function openSeedDatabase(path: string): SqliteDatabase {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  return new Database(path);
}

export function initializeSeedSchema(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS seed_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seed TEXT NOT NULL,
      ip_v4 TEXT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_seed_log_created_at ON seed_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_seed_log_ip_v4 ON seed_log(ip_v4);
    CREATE TABLE IF NOT EXISTS heartbeat (
      client_id TEXT PRIMARY KEY,
      ip_v4 TEXT NULL,
      seed TEXT NULL,
      first_seen INTEGER NOT NULL,
      last_seen INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_heartbeat_last_seen ON heartbeat(last_seen DESC);
    CREATE INDEX IF NOT EXISTS idx_heartbeat_ip_v4 ON heartbeat(ip_v4);
    CREATE TABLE IF NOT EXISTS banned_ips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip_v4 TEXT NOT NULL,
      reason TEXT NULL CHECK (reason IS NULL OR length(reason) <= 200),
      banned_at INTEGER NOT NULL,
      expires_at INTEGER NULL,
      lifted_at INTEGER NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_banned_ips_one_open_ban
      ON banned_ips(ip_v4) WHERE lifted_at IS NULL;
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      window_start INTEGER NOT NULL,
      hits INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_rate_limits_window_start ON rate_limits(window_start);
  `);
}

export function createSeedStore(db: SqliteDatabase): SeedStore {
  initializeSeedSchema(db);
  const dayMs = 24 * 60 * 60 * 1000;
  const insert = db.prepare<[string, string | null, number]>(
    'INSERT INTO seed_log (seed, ip_v4, created_at) VALUES (?, ?, ?)',
  );
  const totalUsersQuery = db.prepare<[], CountRow>(
    'SELECT COUNT(*) AS count FROM heartbeat',
  );
  const activeUsersQuery = db.prepare<[number], CountRow>(
    'SELECT COUNT(*) AS count FROM heartbeat WHERE last_seen >= ?',
  );
  const totalSeedsQuery = db.prepare<[], CountRow>(
    'SELECT COUNT(*) AS count FROM seed_log',
  );
  const seeds24hQuery = db.prepare<[number], CountRow>(
    'SELECT COUNT(*) AS count FROM seed_log WHERE created_at >= ?',
  );
  const unknownIpSeedsQuery = db.prepare<[], CountRow>(
    'SELECT COUNT(*) AS count FROM seed_log WHERE ip_v4 IS NULL',
  );
  const activeBansQuery = db.prepare<[number], CountRow>(
    'SELECT COUNT(*) AS count FROM banned_ips WHERE lifted_at IS NULL AND (expires_at IS NULL OR expires_at > ?)',
  );
  const recentSeedsQuery = db.prepare<[], RecentSeedRow>(
    'SELECT id, seed, ip_v4, created_at FROM seed_log ORDER BY created_at DESC, id DESC LIMIT 50',
  );
  const heartbeatsQuery = db.prepare<[number], HeartbeatRow>(
    'SELECT client_id, ip_v4, seed, first_seen, last_seen FROM heartbeat ORDER BY last_seen DESC LIMIT ?',
  );
  const activeBansListQuery = db.prepare<[number], BanRow>(
    'SELECT id, ip_v4, reason, banned_at, expires_at, lifted_at FROM banned_ips WHERE lifted_at IS NULL AND (expires_at IS NULL OR expires_at > ?) ORDER BY banned_at DESC',
  );
  const isIpBannedQuery = db.prepare<[string, number], CountRow>(
    'SELECT COUNT(*) AS count FROM banned_ips WHERE ip_v4 = ? AND lifted_at IS NULL AND (expires_at IS NULL OR expires_at > ?)',
  );
  const findOpenBanQuery = db.prepare<[string], { id: number }>(
    'SELECT id FROM banned_ips WHERE ip_v4 = ? AND lifted_at IS NULL',
  );
  const insertBanQuery = db.prepare<[string, string | null, number, number | null]>(
    'INSERT INTO banned_ips (ip_v4, reason, banned_at, expires_at) VALUES (?, ?, ?, ?)',
  );
  const updateBanQuery = db.prepare<[string | null, number, number | null, number]>(
    'UPDATE banned_ips SET reason = ?, banned_at = ?, expires_at = ? WHERE id = ?',
  );
  const readBanQuery = db.prepare<[number], BanRow>(
    'SELECT id, ip_v4, reason, banned_at, expires_at, lifted_at FROM banned_ips WHERE id = ?',
  );
  const liftBanQuery = db.prepare<[number, string]>(
    'UPDATE banned_ips SET lifted_at = ? WHERE ip_v4 = ? AND lifted_at IS NULL',
  );
  const findRateLimitQuery = db.prepare<[string], RateLimitRow>(
    'SELECT key, window_start, hits FROM rate_limits WHERE key = ?',
  );
  const writeRateLimitQuery = db.prepare<[string, number, number]>(
    'INSERT INTO rate_limits (key, window_start, hits) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET window_start = excluded.window_start, hits = excluded.hits',
  );
  const incrementRateLimitQuery = db.prepare<[string]>(
    'UPDATE rate_limits SET hits = hits + 1 WHERE key = ?',
  );
  const recentRateLimitsQuery = db.prepare<[number, number], RateLimitRow>(
    'SELECT key, window_start, hits FROM rate_limits WHERE window_start >= ? ORDER BY window_start DESC LIMIT ?',
  );
  const purgeRateLimitsQuery = db.prepare<[number]>(
    'DELETE FROM rate_limits WHERE window_start < ?',
  );
  const recordHeartbeatQuery = db.prepare<
    [string, string | null, string | null, number, number]
  >(`
    INSERT INTO heartbeat (client_id, ip_v4, seed, first_seen, last_seen)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(client_id) DO UPDATE SET
      ip_v4 = excluded.ip_v4,
      seed = COALESCE(excluded.seed, heartbeat.seed),
      last_seen = excluded.last_seen
  `);
  const deleteOlderQuery = db.prepare<[number]>(
    'DELETE FROM seed_log WHERE created_at < ?',
  );
  const hitRateLimitTransaction = db.transaction((
    key: string,
    limit: number,
    windowSeconds: number,
    now: number,
  ): boolean => {
    const existing = findRateLimitQuery.get(key);
    if (!existing || existing.window_start < now - windowSeconds * 1000) {
      writeRateLimitQuery.run(key, now, 1);
      return true;
    }
    incrementRateLimitQuery.run(key);
    return existing.hits + 1 <= limit;
  });

  const mapBan = (row: BanRow): BanRecord => ({
    id: row.id,
    ipV4: row.ip_v4,
    reason: row.reason,
    bannedAt: row.banned_at,
    expiresAt: row.expires_at,
    liftedAt: row.lifted_at,
    permanent: row.expires_at === null,
  });

  return {
    insertSeed(seed, ipV4, createdAt) {
      insert.run(seed, ipV4, createdAt);
    },
    getStats(now, activeWindowSeconds) {
      const activeUsers = activeUsersQuery.get(now - activeWindowSeconds * 1000)?.count ?? 0;
      const totalUsers = totalUsersQuery.get()?.count ?? 0;
      const recent: RecentSeed[] = recentSeedsQuery.all().map((row) => ({
        id: row.id,
        seed: row.seed,
        ipV4: row.ip_v4,
        createdAt: row.created_at,
      }));
      return {
        totalUsers,
        activeUsers,
        inactiveUsers: totalUsers - activeUsers,
        totalSeeds: totalSeedsQuery.get()?.count ?? 0,
        seeds24h: seeds24hQuery.get(now - dayMs)?.count ?? 0,
        unknownIpSeeds: unknownIpSeedsQuery.get()?.count ?? 0,
        activeBans: activeBansQuery.get(now)?.count ?? 0,
        activeWindowSeconds,
        recent,
      };
    },
    isIpBanned(ipV4, now) {
      return (isIpBannedQuery.get(ipV4, now)?.count ?? 0) > 0;
    },
    isRateLimitAllowed(key, limit, windowSeconds, now) {
      const current = findRateLimitQuery.get(key);
      return !current ||
        current.window_start < now - windowSeconds * 1000 ||
        current.hits < limit;
    },
    hitRateLimit(key, limit, windowSeconds, now) {
      return hitRateLimitTransaction(key, limit, windowSeconds, now);
    },
    recordHeartbeat(clientId, ipV4, seed, now) {
      recordHeartbeatQuery.run(clientId, ipV4, seed, now, now);
    },
    getHeartbeats(limit) {
      return heartbeatsQuery.all(Math.max(1, Math.min(500, Math.floor(limit)))).map((row) => ({
        clientId: row.client_id,
        ipV4: row.ip_v4,
        seed: row.seed,
        firstSeen: row.first_seen,
        lastSeen: row.last_seen,
      }));
    },
    getActiveBans(now) {
      return activeBansListQuery.all(now).map(mapBan);
    },
    banIp(ipV4, duration, reason, now) {
      const expiresAt = duration === '1_week' ? now + 7 * dayMs : null;
      const openBan = findOpenBanQuery.get(ipV4);
      if (openBan) {
        updateBanQuery.run(reason, now, expiresAt, openBan.id);
        const updated = readBanQuery.get(openBan.id);
        if (!updated) throw new Error('Updated ban record was not found');
        return mapBan(updated);
      }
      const result = insertBanQuery.run(ipV4, reason, now, expiresAt);
      const created = readBanQuery.get(Number(result.lastInsertRowid));
      if (!created) throw new Error('Created ban record was not found');
      return mapBan(created);
    },
    unbanIp(ipV4, now) {
      return liftBanQuery.run(now, ipV4).changes;
    },
    getRateLimits(now, limit) {
      return recentRateLimitsQuery.all(now - dayMs, Math.max(1, Math.min(500, Math.floor(limit))))
        .map((row) => {
          const policy = rateLimitPolicyForKey(row.key);
          return {
            key: row.key,
            windowStart: row.window_start,
            hits: row.hits,
            limit: policy.limit,
            windowSeconds: policy.windowSeconds,
          };
        });
    },
    purgeRateLimits(cutoff) {
      return purgeRateLimitsQuery.run(cutoff).changes;
    },
    deleteOlderThan(cutoff) {
      return deleteOlderQuery.run(cutoff).changes;
    },
  };
}
