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

export type FeedbackKind = 'feedback' | 'bug' | 'idea';
export type FeedbackStatus = 'open' | 'reviewed' | 'resolved';

export interface FeedbackRecord {
  id: number;
  kind: FeedbackKind;
  message: string;
  ipV4: string | null;
  clientId: string | null;
  vehicleId: string | null;
  mapCode: string | null;
  tags: string[];
  status: FeedbackStatus;
  createdAt: number;
}

export interface CreateFeedbackInput {
  kind: FeedbackKind;
  message: string;
  ipV4: string | null;
  clientId: string | null;
  vehicleId: string | null;
  mapCode: string | null;
  createdAt: number;
}

export interface UpdateFeedbackInput {
  tags?: string[];
  status?: FeedbackStatus;
}

export type NotificationLevel = 'info' | 'update' | 'warning' | 'alert';

export interface NotificationRecord {
  id: number;
  title: string;
  message: string;
  level: NotificationLevel;
  ctaLabel: string | null;
  ctaUrl: string | null;
  active: boolean;
  expiresAt: number | null;
  createdAt: number;
}

export interface CreateNotificationInput {
  title: string;
  message: string;
  level: NotificationLevel;
  ctaLabel: string | null;
  ctaUrl: string | null;
  expiresAt: number | null;
  createdAt: number;
}

export interface SeedStats {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  totalSeeds: number;
  seeds24h: number;
  unknownIpSeeds: number;
  activeBans: number;
  openFeedback: number;
  activeWindowSeconds: number;
  recent: RecentSeed[];
}

export type AdminLoginResult =
  | { ok: true; userId: string; email: string }
  | { ok: false; reason: 'invalid_credentials' | 'not_admin' };

export interface SeedStore {
  verifyAdminCredentials(email: string, password: string): Promise<AdminLoginResult>;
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
  insertFeedback(input: CreateFeedbackInput): Promise<void>;
  getFeedback(limit: number): Promise<FeedbackRecord[]>;
  updateFeedback(id: number, input: UpdateFeedbackInput): Promise<FeedbackRecord>;
  deleteFeedback(id: number): Promise<void>;
  getActiveNotifications(now: number, limit: number): Promise<NotificationRecord[]>;
  getAllNotifications(limit: number): Promise<NotificationRecord[]>;
  createNotification(input: CreateNotificationInput): Promise<NotificationRecord>;
  setNotificationActive(id: number, active: boolean): Promise<NotificationRecord>;
  deleteNotification(id: number): Promise<void>;
}
