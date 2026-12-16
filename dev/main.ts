interface RecentSeed {
  id: number;
  seed: string;
  ipV4: string | null;
  createdAt: number;
}

interface DashboardStats {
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

interface Heartbeat {
  clientId: string;
  ipV4: string | null;
  seed: string | null;
  firstSeen: number;
  lastSeen: number;
}

interface IpBan {
  id: number;
  ipV4: string;
  reason: string | null;
  bannedAt: number;
  expiresAt: number | null;
  liftedAt: number | null;
  permanent: boolean;
}

interface RateLimit {
  key: string;
  windowStart: number;
  hits: number;
  limit: number;
  windowSeconds: number;
}

interface SystemHealth {
  env: {
    SUPABASE_URL: boolean;
    SECRET_KEY: boolean;
    DEV_PHRASE: boolean;
    SESSION_SECRET: boolean;
  };
  supabaseReachable: boolean;
  supabaseError: string | null;
}

class SessionExpiredError extends Error {}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing console element: ${id}`);
  return found as T;
}

const loginPanel = element<HTMLElement>('login-panel');
const dashboard = element<HTMLElement>('dashboard');
const loginForm = element<HTMLFormElement>('login-form');
const phraseInput = element<HTMLInputElement>('phrase');
const loginMessage = element<HTMLParagraphElement>('login-message');
const logoutButton = element<HTMLButtonElement>('logout');
const refreshState = element<HTMLElement>('refresh-state');
const recentTable = element<HTMLTableSectionElement>('recent-seeds');
const heartbeatTable = element<HTMLTableSectionElement>('heartbeats');
const bansTable = element<HTMLTableSectionElement>('bans');
const rateLimitsTable = element<HTMLTableSectionElement>('rate-limits');
const banForm = element<HTMLFormElement>('ban-form');
const banIpInput = element<HTMLInputElement>('ban-ip');
const banDurationInput = element<HTMLSelectElement>('ban-duration');
const banReasonInput = element<HTMLInputElement>('ban-reason');
const banMessage = element<HTMLParagraphElement>('ban-message');
let refreshTimer: number | undefined;
let refreshing = false;

function formatRelativeTime(timestamp: number): string {
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (elapsedMinutes < 1) return 'just now';
  if (elapsedMinutes < 60) return `${elapsedMinutes} min ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours} hr ago`;
  return `${Math.floor(elapsedHours / 24)} days ago`;
}

function dateTime(timestamp: number): HTMLTimeElement {
  const time = document.createElement('time');
  time.dateTime = new Date(timestamp).toISOString();
  time.textContent = new Date(timestamp).toLocaleString();
  return time;
}

function appendCell(
  row: HTMLTableRowElement,
  text: string,
  className = '',
): HTMLTableCellElement {
  const cell = document.createElement('td');
  if (className) cell.className = className;
  cell.textContent = text;
  row.append(cell);
  return cell;
}

function appendEmptyRow(table: HTMLTableSectionElement, message: string, columns: number): void {
  const row = document.createElement('tr');
  const cell = appendCell(row, message, 'empty-row');
  cell.colSpan = columns;
  table.append(row);
}

function selectBanIp(ipV4: string): void {
  banIpInput.value = ipV4;
  banForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  banIpInput.focus({ preventScroll: true });
}

function renderRecentSeeds(seeds: RecentSeed[]): void {
  recentTable.replaceChildren();
  if (seeds.length === 0) {
    appendEmptyRow(recentTable, 'No seeds recorded yet.', 5);
    return;
  }

  for (const seed of seeds) {
    const row = document.createElement('tr');
    appendCell(row, seed.seed, 'seed-cell');
    appendCell(row, seed.ipV4 ?? 'IPv6-only / unknown');

    const timeCell = appendCell(row, '');
    timeCell.className = 'time-cell';
    const relative = document.createElement('span');
    relative.className = 'relative-time';
    relative.textContent = formatRelativeTime(seed.createdAt);
    timeCell.append(dateTime(seed.createdAt), relative);

    const copyCell = document.createElement('td');
    const copyButton = document.createElement('button');
    copyButton.type = 'button';
    copyButton.className = 'button secondary copy-button';
    copyButton.textContent = 'Copy seed';
    copyButton.addEventListener('click', () => {
      if (!navigator.clipboard) {
        copyButton.textContent = 'Copy unavailable';
        return;
      }
      void navigator.clipboard.writeText(seed.seed).then(() => {
        copyButton.textContent = 'Copied';
        window.setTimeout(() => { copyButton.textContent = 'Copy seed'; }, 1200);
      }).catch(() => {
        copyButton.textContent = 'Copy failed';
      });
    });
    copyCell.append(copyButton);
    row.append(copyCell);

    const actionCell = document.createElement('td');
    const seedIp = seed.ipV4;
    if (seedIp) {
      const banButton = document.createElement('button');
      banButton.type = 'button';
      banButton.className = 'button secondary copy-button';
      banButton.textContent = 'Ban IP';
      banButton.addEventListener('click', () => selectBanIp(seedIp));
      actionCell.append(banButton);
    } else {
      actionCell.textContent = '—';
    }
    row.append(actionCell);
    recentTable.append(row);
  }
}

function renderHeartbeats(heartbeats: Heartbeat[], activeWindowSeconds: number): void {
  heartbeatTable.replaceChildren();
  if (heartbeats.length === 0) {
    appendEmptyRow(heartbeatTable, 'No heartbeats received yet.', 6);
    return;
  }

  for (const heartbeat of heartbeats) {
    const row = document.createElement('tr');
    appendCell(row, heartbeat.clientId, 'client-id-cell');
    appendCell(row, heartbeat.ipV4 ?? 'IPv6-only / unknown');
    appendCell(row, heartbeat.seed ?? '—', 'seed-cell');
    const isActive = heartbeat.lastSeen >= Date.now() - activeWindowSeconds * 1000;
    appendCell(row, isActive ? 'Active' : 'Inactive', isActive ? 'status-active' : 'status-inactive');

    const timeCell = appendCell(row, '');
    timeCell.className = 'time-cell';
    const relative = document.createElement('span');
    relative.className = 'relative-time';
    relative.textContent = formatRelativeTime(heartbeat.lastSeen);
    timeCell.append(dateTime(heartbeat.lastSeen), relative);

    const actionCell = document.createElement('td');
    const heartbeatIp = heartbeat.ipV4;
    if (heartbeatIp) {
      const banButton = document.createElement('button');
      banButton.type = 'button';
      banButton.className = 'button secondary copy-button';
      banButton.textContent = 'Ban IP';
      banButton.addEventListener('click', () => selectBanIp(heartbeatIp));
      actionCell.append(banButton);
    } else {
      actionCell.textContent = '—';
    }
    row.append(actionCell);
    heartbeatTable.append(row);
  }
}

function renderBans(bans: IpBan[]): void {
  bansTable.replaceChildren();
  if (bans.length === 0) {
    appendEmptyRow(bansTable, 'No active bans.', 6);
    return;
  }

  for (const ban of bans) {
    const row = document.createElement('tr');
    appendCell(row, ban.ipV4);
    appendCell(row, ban.permanent ? 'Permanent' : '1 week');
    appendCell(row, ban.reason ?? '—');
    appendCell(row, new Date(ban.bannedAt).toLocaleString());
    appendCell(row, ban.expiresAt === null ? 'Never' : new Date(ban.expiresAt).toLocaleString());

    const actionCell = document.createElement('td');
    const unbanButton = document.createElement('button');
    unbanButton.type = 'button';
    unbanButton.className = 'button secondary copy-button';
    unbanButton.textContent = 'Unban';
    unbanButton.addEventListener('click', () => { void unbanIp(ban.ipV4); });
    actionCell.append(unbanButton);
    row.append(actionCell);
    bansTable.append(row);
  }
}

function renderRateLimits(rateLimits: RateLimit[]): void {
  rateLimitsTable.replaceChildren();
  if (rateLimits.length === 0) {
    appendEmptyRow(rateLimitsTable, 'No rate-limit requests in the last 24 hours.', 4);
    return;
  }

  for (const rateLimit of rateLimits) {
    const row = document.createElement('tr');
    appendCell(row, rateLimit.key, 'rate-limit-key');
    appendCell(
      row,
      `${rateLimit.hits} / ${rateLimit.limit}`,
      rateLimit.hits > rateLimit.limit ? 'rate-limit-exceeded' : '',
    );
    appendCell(row, `${rateLimit.windowSeconds} seconds`);
    appendCell(row, new Date(rateLimit.windowStart).toLocaleString());
    rateLimitsTable.append(row);
  }
}

function renderStats(stats: DashboardStats): void {
  element<HTMLElement>('total-users').textContent = stats.totalUsers.toLocaleString();
  element<HTMLElement>('active-users').textContent = stats.activeUsers.toLocaleString();
  element<HTMLElement>('inactive-users').textContent = stats.inactiveUsers.toLocaleString();
  element<HTMLElement>('active-bans').textContent = stats.activeBans.toLocaleString();
  element<HTMLElement>('total-seeds').textContent = stats.totalSeeds.toLocaleString();
  element<HTMLElement>('seeds-24h').textContent = stats.seeds24h.toLocaleString();
  element<HTMLElement>('unknown-ip-seeds').textContent = stats.unknownIpSeeds.toLocaleString();
  const windowText = stats.activeWindowSeconds % 60 === 0
    ? `${stats.activeWindowSeconds / 60} minutes`
    : `${stats.activeWindowSeconds} seconds`;
  element<HTMLElement>('active-note').textContent =
    `Active = sent a heartbeat in the last ${windowText}.`;
  renderRecentSeeds(stats.recent);
}

function renderSystemHealth(health: SystemHealth): void {
  const summary = element<HTMLElement>('health-summary');
  summary.textContent = health.supabaseReachable
    ? 'Supabase reachable'
    : 'Supabase unavailable';
  summary.className = health.supabaseReachable ? 'health-ok' : 'health-fail';

  const environmentRows: Array<[string, boolean]> = [
    ['health-url', health.env.SUPABASE_URL],
    ['health-key', health.env.SECRET_KEY],
    ['health-phrase', health.env.DEV_PHRASE],
    ['health-session', health.env.SESSION_SECRET],
  ];
  for (const [id, configured] of environmentRows) {
    const value = element<HTMLElement>(id);
    value.textContent = configured ? 'Set' : 'Missing';
    value.className = configured ? 'health-ok' : 'health-fail';
  }

  const error = element<HTMLParagraphElement>('health-error');
  error.textContent = health.supabaseError ?? '';
  error.classList.toggle('hidden', health.supabaseError === null);
}

async function dashboardJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  if (response.status === 401) throw new SessionExpiredError();
  if (!response.ok) throw new Error(`Dashboard request failed (${response.status})`);
  return await response.json() as T;
}

function showLogin(message = ''): void {
  if (refreshTimer !== undefined) {
    window.clearInterval(refreshTimer);
    refreshTimer = undefined;
  }
  dashboard.classList.add('hidden');
  loginPanel.classList.remove('hidden');
  logoutButton.classList.add('hidden');
  loginMessage.textContent = message;
}

async function refreshDashboard(): Promise<void> {
  if (refreshing) return;
  refreshing = true;
  try {
    const healthRequest = dashboardJson<SystemHealth>('/api/dev/health')
      .then(renderSystemHealth)
      .catch((error: unknown) => {
        if (error instanceof SessionExpiredError) {
          showLogin('Your session expired. Enter the phrase again.');
          return;
        }
        const summary = element<HTMLElement>('health-summary');
        summary.textContent = 'Health check failed';
        summary.className = 'health-fail';
        const detail = element<HTMLParagraphElement>('health-error');
        detail.textContent = 'Unable to retrieve system health.';
        detail.classList.remove('hidden');
      });
    const [stats, heartbeats, bans, rateLimits] = await Promise.all([
      dashboardJson<DashboardStats>('/api/dev/stats'),
      dashboardJson<Heartbeat[]>('/api/dev/heartbeats'),
      dashboardJson<IpBan[]>('/api/dev/bans'),
      dashboardJson<RateLimit[]>('/api/dev/rate-limits'),
    ]);
    await healthRequest;
    renderStats(stats);
    renderHeartbeats(heartbeats, stats.activeWindowSeconds);
    renderBans(bans);
    renderRateLimits(rateLimits);
    refreshState.textContent =
      `Updated ${new Date().toLocaleTimeString()} · refreshes every 10 seconds`;
  } catch (error) {
    if (error instanceof SessionExpiredError) {
      showLogin('Your session expired. Enter the phrase again.');
    } else {
      refreshState.textContent = 'Unable to refresh. Check the Supabase server configuration.';
    }
  } finally {
    refreshing = false;
  }
}

function showDashboard(): void {
  loginPanel.classList.add('hidden');
  dashboard.classList.remove('hidden');
  logoutButton.classList.remove('hidden');
  if (refreshTimer !== undefined) window.clearInterval(refreshTimer);
  void refreshDashboard();
  refreshTimer = window.setInterval(() => { void refreshDashboard(); }, 10_000);
}

async function unbanIp(ipV4: string): Promise<void> {
  try {
    const response = await fetch('/api/dev/unban', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ipV4 }),
    });
    if (response.status === 401) {
      showLogin('Your session expired. Enter the phrase again.');
      return;
    }
    if (!response.ok) throw new Error('Unban request failed');
    banMessage.textContent = `${ipV4} unbanned.`;
    await refreshDashboard();
  } catch {
    banMessage.textContent = 'Unable to unban this address right now.';
  }
}

banForm.addEventListener('submit', (event) => {
  event.preventDefault();
  banMessage.textContent = '';
  const ipV4 = banIpInput.value.trim();
  const duration = banDurationInput.value;
  if (duration === 'permanent' && !window.confirm(`Permanently ban ${ipV4}?`)) return;

  void fetch('/api/dev/bans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ipV4,
      duration,
      reason: banReasonInput.value.trim() || null,
    }),
  }).then(async (response) => {
    if (response.status === 401) {
      showLogin('Your session expired. Enter the phrase again.');
      return;
    }
    if (response.status === 429) {
      banMessage.textContent = 'Too many moderation requests. Try again shortly.';
      return;
    }
    if (!response.ok) {
      banMessage.textContent = response.status === 400
        ? 'Enter a valid IPv4 address and ban duration.'
        : 'Unable to create the ban.';
      return;
    }
    banMessage.textContent = `${ipV4} banned (${duration === '1_week' ? '1 week' : 'permanent'}).`;
    banReasonInput.value = '';
    await refreshDashboard();
  }).catch(() => {
    banMessage.textContent = 'Unable to reach the moderation API.';
  });
});

loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  loginMessage.textContent = '';
  const phrase = phraseInput.value;
  void fetch('/api/dev/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phrase }),
  }).then((response) => {
    if (response.status === 204) {
      phraseInput.value = '';
      showDashboard();
      return;
    }
    if (response.status === 429) loginMessage.textContent = 'Too many attempts. Try again later.';
    else if (response.status === 503) {
      loginMessage.textContent = 'Console unavailable. Check the Supabase server configuration.';
    } else loginMessage.textContent = 'Unable to sign in with that phrase.';
  }).catch(() => {
    loginMessage.textContent = 'Console is unavailable. Check the server configuration.';
  });
});

logoutButton.addEventListener('click', () => {
  void fetch('/api/dev/logout', { method: 'POST' }).then((response) => {
    if (!response.ok) throw new Error('Logout failed');
    showLogin();
  }).catch(() => {
    refreshState.textContent = 'Unable to log out. Check your connection and retry.';
  });
});

void fetch('/api/dev/health', { cache: 'no-store' }).then((response) => {
  if (response.ok) showDashboard();
  else if (response.status !== 401) {
    loginMessage.textContent = 'Console unavailable. Check the Supabase server configuration.';
  }
}).catch(() => {
  loginMessage.textContent = 'Console is unavailable. Check the server configuration.';
});
