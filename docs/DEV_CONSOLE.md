# Seed logger and dev console

The Vercel API functions use the Supabase schema in [`gearup-supabase.sql`](../gearup-supabase.sql). Run the SQL once in the Supabase SQL Editor before deploying. `/dev` is a private, noindex dashboard; it is not linked from the game.

## Run

Set the environment values in `.env` for local development or in Vercel project settings for deployment. Start Vite locally with:

```powershell
npm.cmd install
npm.cmd run dev
```

For production, build the static site and deploy it to Vercel. Vercel builds the functions in `api/` independently:

```powershell
npm.cmd run build
```

The game remains playable if the API is unavailable, but seed logging, heartbeats, and moderation require Vercel Functions and a configured Supabase project. Static-only hosting cannot record those events.

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | unset | Supabase project URL; `VITE_SUPABASE_URL` is also accepted as a fallback. |
| `SUPABASE_SECRET_KEY` | unset | Preferred server-only Supabase key. |
| `SUPABASE_SERVICE_ROLE_KEY` | unset | Legacy server-only key accepted when `SUPABASE_SECRET_KEY` is unset. Never expose either key to browser code or use a `VITE_` prefix. |
| `DEV_PHRASE` | unset | Secret phrase accepted by the `/dev` login. |
| `SESSION_SECRET` | unset | HMAC key for eight-hour console sessions. |
| `TRUST_PROXY` | `0` | Set to `1` only behind a trusted proxy to use forwarded IP and HTTPS headers. |
| `ACTIVE_WINDOW_SECONDS` | `120` | Heartbeat age window used for active/inactive clients. |

Set `SUPABASE_URL` and exactly one of `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` in Vercel's server environment. `VITE_SUPABASE_ANON_KEY` is public and is not accepted by the server API. If required server configuration is missing, requests return `503` with `{"error":"config_missing"}` and the server logs the missing variable names without secret values.

The authenticated `GET /api/dev/health` endpoint and the dashboard's System health card report configuration presence and whether the `dev_stats` RPC responds.

## Heartbeats, bans, and rate limits

The game creates a random UUID in `localStorage` for each browser profile and posts a heartbeat on start/resume and every 30 seconds while playing. Active clients are those seen within the configured 120-second window. This is a pseudonymous browser identifier, not a verified person or physical device.

The dashboard can ban an IPv4 address for `1_week` (seven days) or `permanent`, with an optional reason of up to 200 characters. Unbanning sets `lifted_at` and preserves the ban row as history. An IP ban affects every player sharing that public IPv4 address, such as people behind the same home router or carrier NAT. IPv6-only clients cannot be IP-banned by this schema.

Rate limits are atomic Supabase RPC counters, persisted across server restarts:

| Key | Limit | Window |
| --- | ---: | ---: |
| `seed:<ip>` | 30 | 60 seconds |
| `login:<ip>` | 5 failed attempts | 600 seconds |
| `heartbeat:<client-id>` | 6 | 60 seconds |
| `heartbeat_ip:<ip>` | 120 | 60 seconds |
| `admin:<ip>` | 30 | 60 seconds |

Timestamps from Supabase are interpreted as UTC and shown in the browser's local time.

## Privacy

IP addresses and persistent browser identifiers can be personal data. If the game is public, disclose both in an appropriate privacy notice and set retention to match your obligations. No browser fingerprinting is used; clearing site storage creates a new client ID.
