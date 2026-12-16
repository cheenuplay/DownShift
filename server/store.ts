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

export interface SeedStore {
  insertSeed(seed: string, ipV4: string | null, createdAt: number): Promise<void>;
  getStats(now: number, activeWindowSeconds: number): Promise<SeedStats>;
  checkHealth(activeWindowSeconds: number): Promise<void>;
  isIpBanned(ipV4: string, now: number): Promise<boolean>;
  isRateLimitAllowed(
    key: string,
    limit: number,
    windowSeconds: number,
    now: number,
  ): Promise<boolean>;
  hitRateLimit(
    key: string,
    limit: number,
    windowSeconds: number,
    now: number,
  ): Promise<boolean>;
  recordHeartbeat(
    clientId: string,
    ipV4: string | null,
    seed: string | null,
    now: number,
  ): Promise<void>;
  getHeartbeats(limit: number): Promise<HeartbeatRecord[]>;
  getActiveBans(now: number): Promise<BanRecord[]>;
  banIp(
    ipV4: string,
    duration: BanDuration,
    reason: string | null,
    now: number,
  ): Promise<BanRecord>;
  unbanIp(ipV4: string, now: number): Promise<number>;
  getRateLimits(now: number, limit: number): Promise<RateLimitRecord[]>;
}
