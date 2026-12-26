export const RATE_LIMIT_POLICY = {
  seed: { limit: 30, windowSeconds: 60 },
  feedback: { limit: 6, windowSeconds: 10 * 60 },
  login: { limit: 5, windowSeconds: 10 * 60 },
  heartbeat: { limit: 6, windowSeconds: 60 },
  heartbeat_ip: { limit: 120, windowSeconds: 60 },
  admin: { limit: 30, windowSeconds: 60 },
} as const;

export function rateLimitPolicyForKey(key: string): {
  limit: number;
  windowSeconds: number;
} {
  const kind = key.split(':', 1)[0];
  switch (kind) {
    case 'seed': return RATE_LIMIT_POLICY.seed;
    case 'feedback': return RATE_LIMIT_POLICY.feedback;
    case 'login': return RATE_LIMIT_POLICY.login;
    case 'heartbeat': return RATE_LIMIT_POLICY.heartbeat;
    case 'heartbeat_ip': return RATE_LIMIT_POLICY.heartbeat_ip;
    case 'admin': return RATE_LIMIT_POLICY.admin;
    default: throw new Error(`Unknown rate-limit key type: ${kind}`);
  }
}
