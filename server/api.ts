import { type IncomingMessage, type ServerResponse } from 'node:http';
import { isIP } from 'node:net';
import { TLSSocket } from 'node:tls';
import {
  createClearedSessionCookie,
  createSessionCookie,
  getCookieValue,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from './auth.js';
import { type SeedStore } from './store.js';
import { isPublicIp, resolveClientAddress } from './ip.js';
import { RATE_LIMIT_POLICY } from './rate-limit-policy.js';
import { MissingConfigurationError } from './api-errors.js';

const MAX_BODY_BYTES = 8_192;
const CLIENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type NextFunction = (error?: unknown) => void;
export type ApiMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next: NextFunction,
) => void;

export interface ApiOptions {
  store: SeedStore;
  sessionSecret: string | undefined;
  trustProxy: boolean;
  vercelDeployment: boolean;
  activeWindowSeconds: number;
  environment: {
    SUPABASE_URL: boolean;
    SECRET_KEY: boolean;
    ADMIN_AUTH: boolean;
    SESSION_SECRET: boolean;
  };
  reportHealthError: (error: unknown) => string;
  now?: () => number;
}

class RequestBodyError extends Error {
  constructor(readonly statusCode: 400 | 413) {
    super('Invalid request body');
  }
}

function sendJson(res: ServerResponse, statusCode: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

function sendEmpty(res: ServerResponse, statusCode: number): void {
  res.statusCode = statusCode;
  res.end();
}

function requestPath(req: IncomingMessage): string {
  return new URL(req.url ?? '/', 'http://localhost').pathname;
}

function objectBody(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const contentType = req.headers['content-type'];
  const mediaType = contentType?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== 'application/json') {
    throw new RequestBodyError(400);
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;
    if (totalBytes > MAX_BODY_BYTES) throw new RequestBodyError(413);
    chunks.push(buffer);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) throw new RequestBodyError(400);
    throw error;
  }
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function getAddressKey(req: IncomingMessage, vercelDeployment: boolean): {
  key: string;
  ipV4: string | null;
} {
  const client = resolveClientAddress(
    req.socket.remoteAddress,
    firstHeaderValue(req.headers['x-real-ip']),
    firstHeaderValue(req.headers['x-forwarded-for']),
    vercelDeployment,
  );
  return { key: client.address ?? 'unknown', ipV4: client.ipV4 };
}

function isHttpsRequest(req: IncomingMessage, trustProxy: boolean): boolean {
  if (req.socket instanceof TLSSocket) return true;
  if (!trustProxy) return false;
  const forwardedProto = req.headers['x-forwarded-proto'];
  const firstProto = (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  return firstProto === 'https';
}

function failureResponse(res: ServerResponse, statusCode: number, message: string): void {
  sendJson(res, statusCode, { error: message });
}

function sanitizeTags(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (value.length > 10) return null;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const clean = item.trim().toLowerCase().replace(/\s+/g, '-');
    if (clean.length < 1 || clean.length > 32 || !/^[a-z0-9][a-z0-9_-]*$/.test(clean)) {
      return null;
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

export function createApiMiddleware(options: ApiOptions): ApiMiddleware {
  const now = options.now ?? Date.now;

  const handle = async (
    req: IncomingMessage,
    res: ServerResponse,
    next: NextFunction,
  ): Promise<void> => {
    let pathname: string;
    try {
      pathname = requestPath(req);
    } catch {
      failureResponse(res, 400, 'Invalid request');
      return;
    }
    if (!pathname.startsWith('/api/')) {
      next();
      return;
    }

    // Allow Capacitor Android WebView origins to reach the public gameplay endpoints
    const isPublicGameEndpoint =
      pathname === '/api/seed' ||
      pathname === '/api/heartbeat' ||
      pathname === '/api/feedback' ||
      pathname === '/api/notifications';
    if (isPublicGameEndpoint) {
      const origin = firstHeaderValue(req.headers.origin);
      if (
        origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin === 'capacitor://localhost'
      ) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      }
      if (req.method === 'OPTIONS') {
        sendEmpty(res, 204);
        return;
      }
    }

    const store = options.store;

    if (pathname === '/api/notifications' && req.method === 'GET') {
      const items = await store.getActiveNotifications(now(), 10);
      sendJson(res, 200, items);
      return;
    }

    if (pathname === '/api/seed' && req.method === 'POST') {
      const requestAddress = getAddressKey(req, options.vercelDeployment);
      const requestTime = now();
      if (
        requestAddress.ipV4 &&
        await store.isIpBanned(requestAddress.ipV4, requestTime)
      ) {
        failureResponse(res, 403, 'This network is blocked');
        return;
      }
      if (!await store.hitRateLimit(
        `seed:${requestAddress.key}`,
        RATE_LIMIT_POLICY.seed.limit,
        RATE_LIMIT_POLICY.seed.windowSeconds,
        requestTime,
      )) {
        failureResponse(res, 429, 'Too many requests');
        return;
      }

      let bodyValue: unknown;
      try {
        bodyValue = await readJsonBody(req);
      } catch (error) {
        if (error instanceof RequestBodyError) {
          failureResponse(res, error.statusCode, 'Invalid seed request');
          return;
        }
        throw error;
      }
      const body = objectBody(bodyValue);
      if (
        !body ||
        typeof body.seed !== 'string' ||
        body.seed.length < 1 ||
        body.seed.length > 64
      ) {
        failureResponse(res, 400, 'Invalid seed request');
        return;
      }
      await store.insertSeed(body.seed, requestAddress.ipV4, requestTime);
      sendEmpty(res, 204);
      return;
    }

    if (pathname === '/api/heartbeat' && req.method === 'POST') {
      const requestAddress = getAddressKey(req, options.vercelDeployment);
      const requestTime = now();
      if (
        requestAddress.ipV4 &&
        await store.isIpBanned(requestAddress.ipV4, requestTime)
      ) {
        failureResponse(res, 403, 'This network is blocked');
        return;
      }
      let bodyValue: unknown;
      try {
        bodyValue = await readJsonBody(req);
      } catch (error) {
        if (error instanceof RequestBodyError) {
          failureResponse(res, error.statusCode, 'Invalid heartbeat request');
          return;
        }
        throw error;
      }
      const body = objectBody(bodyValue);
      if (
        !body ||
        typeof body.clientId !== 'string' ||
        !CLIENT_ID_PATTERN.test(body.clientId) ||
        (body.seed !== undefined &&
          body.seed !== null &&
          (typeof body.seed !== 'string' || body.seed.length < 1 || body.seed.length > 64))
      ) {
        failureResponse(res, 400, 'Invalid heartbeat request');
        return;
      }
      if (!await store.hitRateLimit(
        `heartbeat_ip:${requestAddress.key}`,
        RATE_LIMIT_POLICY.heartbeat_ip.limit,
        RATE_LIMIT_POLICY.heartbeat_ip.windowSeconds,
        requestTime,
      )) {
        failureResponse(res, 429, 'Too many heartbeat requests from this network');
        return;
      }
      if (!await store.hitRateLimit(
        `heartbeat:${body.clientId}`,
        RATE_LIMIT_POLICY.heartbeat.limit,
        RATE_LIMIT_POLICY.heartbeat.windowSeconds,
        requestTime,
      )) {
        failureResponse(res, 429, 'Too many heartbeat requests');
        return;
      }
      await store.recordHeartbeat(
        body.clientId,
        requestAddress.ipV4,
        typeof body.seed === 'string' ? body.seed : null,
        requestTime,
      );
      sendEmpty(res, 204);
      return;
    }

    if (pathname === '/api/feedback' && req.method === 'POST') {
      const requestAddress = getAddressKey(req, options.vercelDeployment);
      const requestTime = now();
      if (
        requestAddress.ipV4 &&
        await store.isIpBanned(requestAddress.ipV4, requestTime)
      ) {
        failureResponse(res, 403, 'This network is blocked');
        return;
      }
      if (!await store.hitRateLimit(
        `feedback:${requestAddress.key}`,
        RATE_LIMIT_POLICY.feedback.limit,
        RATE_LIMIT_POLICY.feedback.windowSeconds,
        requestTime,
      )) {
        failureResponse(res, 429, 'Too many reports submitted. Please try again later.');
        return;
      }
      let bodyValue: unknown;
      try {
        bodyValue = await readJsonBody(req);
      } catch (error) {
        if (error instanceof RequestBodyError) {
          failureResponse(res, error.statusCode, 'Invalid feedback request');
          return;
        }
        throw error;
      }
      const body = objectBody(bodyValue);
      const kind = body?.kind;
      const message = typeof body?.message === 'string' ? body.message.trim() : '';
      const clientId = body?.clientId;
      const vehicleId = body?.vehicleId;
      const mapCode = body?.mapCode;
      if (
        (kind !== 'feedback' && kind !== 'bug' && kind !== 'idea') ||
        message.length < 1 ||
        message.length > 1000 ||
        (clientId !== undefined && clientId !== null && (typeof clientId !== 'string' || !CLIENT_ID_PATTERN.test(clientId))) ||
        (vehicleId !== undefined && vehicleId !== null && (typeof vehicleId !== 'string' || vehicleId.length > 64)) ||
        (mapCode !== undefined && mapCode !== null && (typeof mapCode !== 'string' || mapCode.length > 128))
      ) {
        failureResponse(res, 400, 'Please enter a valid feedback message (max 1000 characters).');
        return;
      }
      await store.insertFeedback({
        kind,
        message,
        ipV4: requestAddress.ipV4,
        clientId: typeof clientId === 'string' ? clientId : null,
        vehicleId: typeof vehicleId === 'string' && vehicleId.trim() ? vehicleId.trim() : null,
        mapCode: typeof mapCode === 'string' && mapCode.trim() ? mapCode.trim() : null,
        createdAt: requestTime,
      });
      sendEmpty(res, 204);
      return;
    }

    if (pathname === '/api/dev/login' && req.method === 'POST') {
      const requestAddress = getAddressKey(req, options.vercelDeployment);
      const requestTime = now();
      const loginRateLimitKey = `login:${requestAddress.key}`;
      if (!await store.isRateLimitAllowed(
        loginRateLimitKey,
        RATE_LIMIT_POLICY.login.limit,
        RATE_LIMIT_POLICY.login.windowSeconds,
        requestTime,
      )) {
        failureResponse(res, 429, 'Too many login attempts. Try again later.');
        return;
      }

      if (!options.sessionSecret) {
        throw new MissingConfigurationError(['SESSION_SECRET']);
      }

      let bodyValue: unknown;
      try {
        bodyValue = await readJsonBody(req);
      } catch (error) {
        if (error instanceof RequestBodyError) {
          failureResponse(res, error.statusCode, 'Invalid login request');
          return;
        }
        throw error;
      }
      const body = objectBody(bodyValue);
      const email = typeof body?.email === 'string' ? body.email.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!email || !password || email.length > 254 || password.length > 256) {
        failureResponse(res, 400, 'Invalid login request');
        return;
      }
      const loginResult = await store.verifyAdminCredentials(email, password);
      if (!loginResult.ok) {
        if (!await store.hitRateLimit(
          loginRateLimitKey,
          RATE_LIMIT_POLICY.login.limit,
          RATE_LIMIT_POLICY.login.windowSeconds,
          requestTime,
        )) {
          failureResponse(res, 429, 'Too many login attempts. Try again later.');
          return;
        }
        if (loginResult.reason === 'not_admin') {
          failureResponse(res, 403, 'This account is not in portfolio_admins');
          return;
        }
        failureResponse(res, 401, 'Authentication failed');
        return;
      }

      const secure = isHttpsRequest(req, options.trustProxy);
      res.setHeader('Set-Cookie', createSessionCookie(options.sessionSecret, requestTime, secure));
      sendEmpty(res, 204);
      return;
    }

    if (pathname === '/api/dev/logout' && req.method === 'POST') {
      res.setHeader(
        'Set-Cookie',
        createClearedSessionCookie(isHttpsRequest(req, options.trustProxy)),
      );
      sendEmpty(res, 204);
      return;
    }

    if (pathname.startsWith('/api/dev/')) {
      res.setHeader('Cache-Control', 'no-store');
      const token = getCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
      if (!options.sessionSecret || !verifySessionToken(token, options.sessionSecret, now())) {
        failureResponse(res, 401, 'Authentication required');
        return;
      }

      if (pathname === '/api/dev/health' && req.method === 'GET') {
        let supabaseReachable = false;
        let supabaseError: string | null = null;
        try {
          await store.checkHealth(options.activeWindowSeconds);
          supabaseReachable = true;
        } catch (error) {
          supabaseError = options.reportHealthError(error);
        }
        sendJson(res, 200, {
          env: options.environment,
          supabaseReachable,
          supabaseError,
        });
        return;
      }

      if (pathname === '/api/dev/stats' && req.method === 'GET') {
        sendJson(res, 200, await store.getStats(now(), options.activeWindowSeconds));
        return;
      }
      if (pathname === '/api/dev/heartbeats' && req.method === 'GET') {
        sendJson(res, 200, await store.getHeartbeats(100));
        return;
      }
      if (pathname === '/api/dev/bans' && req.method === 'GET') {
        sendJson(res, 200, await store.getActiveBans(now()));
        return;
      }
      if (pathname === '/api/dev/rate-limits' && req.method === 'GET') {
        sendJson(res, 200, await store.getRateLimits(now(), 100));
        return;
      }
      if (pathname === '/api/dev/feedback' && req.method === 'GET') {
        sendJson(res, 200, await store.getFeedback(100));
        return;
      }
      if (pathname === '/api/dev/feedback/update' && req.method === 'POST') {
        const requestAddress = getAddressKey(req, options.vercelDeployment);
        if (!await store.hitRateLimit(
          `admin:${requestAddress.key}`,
          RATE_LIMIT_POLICY.admin.limit,
          RATE_LIMIT_POLICY.admin.windowSeconds,
          now(),
        )) {
          failureResponse(res, 429, 'Too many administrative requests');
          return;
        }
        let bodyValue: unknown;
        try {
          bodyValue = await readJsonBody(req);
        } catch (error) {
          if (error instanceof RequestBodyError) {
            failureResponse(res, error.statusCode, 'Invalid feedback update request');
            return;
          }
          throw error;
        }
        const body = objectBody(bodyValue);
        const id = body?.id;
        if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
          failureResponse(res, 400, 'Invalid feedback id');
          return;
        }
        const update: { tags?: string[]; status?: 'open' | 'reviewed' | 'resolved' } = {};
        if (body?.tags !== undefined) {
          const parsedTags = sanitizeTags(body.tags);
          if (parsedTags === null) {
            failureResponse(res, 400, 'Tags must be up to 10 short alphanumeric labels.');
            return;
          }
          update.tags = parsedTags;
        }
        if (body?.status !== undefined) {
          if (body.status !== 'open' && body.status !== 'reviewed' && body.status !== 'resolved') {
            failureResponse(res, 400, 'Invalid status value');
            return;
          }
          update.status = body.status;
        }
        if (update.tags === undefined && update.status === undefined) {
          failureResponse(res, 400, 'Nothing to update');
          return;
        }
        const updated = await store.updateFeedback(id, update);
        sendJson(res, 200, updated);
        return;
      }
      if (pathname === '/api/dev/feedback/delete' && req.method === 'POST') {
        const requestAddress = getAddressKey(req, options.vercelDeployment);
        if (!await store.hitRateLimit(
          `admin:${requestAddress.key}`,
          RATE_LIMIT_POLICY.admin.limit,
          RATE_LIMIT_POLICY.admin.windowSeconds,
          now(),
        )) {
          failureResponse(res, 429, 'Too many administrative requests');
          return;
        }
        let bodyValue: unknown;
        try {
          bodyValue = await readJsonBody(req);
        } catch (error) {
          if (error instanceof RequestBodyError) {
            failureResponse(res, error.statusCode, 'Invalid feedback delete request');
            return;
          }
          throw error;
        }
        const body = objectBody(bodyValue);
        const id = body?.id;
        if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) {
          failureResponse(res, 400, 'Invalid feedback id');
          return;
        }
        await store.deleteFeedback(id);
        sendEmpty(res, 204);
        return;
      }
      if (pathname === '/api/dev/bans' && req.method === 'POST') {
        const requestAddress = getAddressKey(req, options.vercelDeployment);
        if (!await store.hitRateLimit(
          `admin:${requestAddress.key}`,
          RATE_LIMIT_POLICY.admin.limit,
          RATE_LIMIT_POLICY.admin.windowSeconds,
          now(),
        )) {
          failureResponse(res, 429, 'Too many administrative requests');
          return;
        }
        let bodyValue: unknown;
        try {
          bodyValue = await readJsonBody(req);
        } catch (error) {
          if (error instanceof RequestBodyError) {
            failureResponse(res, error.statusCode, 'Invalid ban request');
            return;
          }
          throw error;
        }
        const body = objectBody(bodyValue);
        const ipV4 = typeof body?.ipV4 === 'string' ? body.ipV4 : '';
        const duration = body?.duration;
        const reason = body?.reason;
        if (
          isIP(ipV4) !== 4 ||
          !isPublicIp(ipV4) ||
          (duration !== '1_week' && duration !== 'permanent') ||
          (reason !== undefined &&
            reason !== null &&
            (typeof reason !== 'string' || reason.length > 200))
        ) {
          failureResponse(res, 400, 'Invalid ban request');
          return;
        }
        const created = await store.banIp(
          ipV4,
          duration,
          typeof reason === 'string' && reason.trim() ? reason.trim() : null,
          now(),
        );
        sendJson(res, 201, created);
        return;
      }
      if (pathname === '/api/dev/notifications' && req.method === 'GET') {
        const items = await store.getAllNotifications(50);
        sendJson(res, 200, items);
        return;
      }
      if (pathname === '/api/dev/notifications' && req.method === 'POST') {
        const requestAddress = getAddressKey(req, options.vercelDeployment);
        if (!await store.hitRateLimit(
          `admin:${requestAddress.key}`,
          RATE_LIMIT_POLICY.admin.limit,
          RATE_LIMIT_POLICY.admin.windowSeconds,
          now(),
        )) {
          failureResponse(res, 429, 'Too many administrative requests');
          return;
        }
        let bodyValue: unknown;
        try {
          bodyValue = await readJsonBody(req);
        } catch (error) {
          if (error instanceof RequestBodyError) {
            failureResponse(res, error.statusCode, 'Invalid notification request');
            return;
          }
          throw error;
        }
        const body = objectBody(bodyValue);
        const title = typeof body?.title === 'string' ? body.title.trim() : '';
        const message = typeof body?.message === 'string' ? body.message.trim() : '';
        const rawLevel = body?.level;
        const level = rawLevel === 'update' || rawLevel === 'warning' || rawLevel === 'alert'
          ? rawLevel
          : 'info';
        const ctaLabelRaw = typeof body?.ctaLabel === 'string' ? body.ctaLabel.trim() : '';
        const ctaUrlRaw = typeof body?.ctaUrl === 'string' ? body.ctaUrl.trim() : '';
        const expiresInHours = typeof body?.expiresInHours === 'number' && Number.isFinite(body.expiresInHours)
          ? body.expiresInHours
          : 0;
        if (title.length < 1 || title.length > 80 || message.length < 1 || message.length > 400) {
          failureResponse(res, 400, 'Title (1-80) and message (1-400) are required');
          return;
        }
        if (ctaUrlRaw && !/^https:\/\//i.test(ctaUrlRaw)) {
          failureResponse(res, 400, 'Action link must start with https://');
          return;
        }
        if (ctaLabelRaw.length > 32 || ctaUrlRaw.length > 300) {
          failureResponse(res, 400, 'CTA label or URL is too long');
          return;
        }
        const current = now();
        const expiresAt = expiresInHours > 0 ? current + expiresInHours * 3_600_000 : null;
        const created = await store.createNotification({
          title,
          message,
          level,
          ctaLabel: ctaLabelRaw || null,
          ctaUrl: ctaUrlRaw || null,
          expiresAt,
          createdAt: current,
        });
        sendJson(res, 201, created);
        return;
      }
      if (pathname === '/api/dev/notifications/toggle' && req.method === 'POST') {
        let bodyValue: unknown;
        try {
          bodyValue = await readJsonBody(req);
        } catch (error) {
          if (error instanceof RequestBodyError) {
            failureResponse(res, error.statusCode, 'Invalid notification toggle');
            return;
          }
          throw error;
        }
        const body = objectBody(bodyValue);
        const id = typeof body?.id === 'number' && Number.isInteger(body.id) && body.id > 0 ? body.id : 0;
        const active = typeof body?.active === 'boolean' ? body.active : null;
        if (!id || active === null) {
          failureResponse(res, 400, 'Invalid notification toggle');
          return;
        }
        const updated = await store.setNotificationActive(id, active);
        sendJson(res, 200, updated);
        return;
      }
      if (pathname === '/api/dev/notifications/delete' && req.method === 'POST') {
        let bodyValue: unknown;
        try {
          bodyValue = await readJsonBody(req);
        } catch (error) {
          if (error instanceof RequestBodyError) {
            failureResponse(res, error.statusCode, 'Invalid notification delete');
            return;
          }
          throw error;
        }
        const body = objectBody(bodyValue);
        const id = typeof body?.id === 'number' && Number.isInteger(body.id) && body.id > 0 ? body.id : 0;
        if (!id) {
          failureResponse(res, 400, 'Invalid notification delete');
          return;
        }
        await store.deleteNotification(id);
        sendEmpty(res, 204);
        return;
      }
      if (pathname === '/api/dev/unban' && req.method === 'POST') {
        const requestAddress = getAddressKey(req, options.vercelDeployment);
        if (!await store.hitRateLimit(
          `admin:${requestAddress.key}`,
          RATE_LIMIT_POLICY.admin.limit,
          RATE_LIMIT_POLICY.admin.windowSeconds,
          now(),
        )) {
          failureResponse(res, 429, 'Too many administrative requests');
          return;
        }
        let bodyValue: unknown;
        try {
          bodyValue = await readJsonBody(req);
        } catch (error) {
          if (error instanceof RequestBodyError) {
            failureResponse(res, error.statusCode, 'Invalid unban request');
            return;
          }
          throw error;
        }
        const body = objectBody(bodyValue);
        const ipV4 = typeof body?.ipV4 === 'string' ? body.ipV4 : '';
        if (isIP(ipV4) !== 4) {
          failureResponse(res, 400, 'Invalid unban request');
          return;
        }
        await store.unbanIp(ipV4, now());
        sendEmpty(res, 204);
        return;
      }
      res.setHeader('Allow', 'GET, POST');
      failureResponse(res, 404, 'Not found');
      return;
    }

    if (pathname === '/api/seed' || pathname === '/api/heartbeat' || pathname === '/api/feedback') {
      res.setHeader('Allow', 'POST');
      failureResponse(res, 405, 'Method not allowed');
      return;
    }

    failureResponse(res, 404, 'Not found');
  };

  return (req, res, next): void => {
    void handle(req, res, next).catch((error: unknown) => {
      next(error instanceof Error ? error : new Error('API request failed'));
    });
  };
}
