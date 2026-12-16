# Seed logger and dev console

The Node API uses the Supabase schema in [`gearup-supabase.sql`](../gearup-supabase.sql). Run the SQL once in the Supabase SQL Editor before starting the API. `/dev` is a private, noindex dashboard; it is not linked from the game.

## Run

Set the server-only environment values, install dependencies, and start Vite:

```powershell
npm.cmd install
npm.cmd run dev
```

For production, build and start the Node server:

```powershell
npm.cmd run build
npm.cmd start
```

The game remains playable if the API is unavailable, but seed logging, heartbeats, and moderation require a Node-capable host and a configured Supabase project. Static-only hosting cannot record those events.

## Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | unset | Supabase project URL; `VITE_SUPABASE_URL` is accepted as a public URL fallback. |
| `SUPABASE_SERVICE_ROLE_KEY` | unset | Server-only credential for PostgREST and RPC calls. Never expose it to browser code or use a `VITE_` prefix. |
| `DEV_PHRASE` | unset | Secret phrase accepted by the `/dev` login. |
| `SESSION_SECRET` | unset | HMAC key for eight-hour console sessions. |
| `TRUST_PROXY` | `0` | Set to `1` only behind a trusted proxy to use forwarded IP and HTTPS headers. |
| `ACTIVE_WINDOW_SECONDS` | `120` | Heartbeat age window used for active/inactive clients. |
| `RETENTION_DAYS` | `0` | Seed retention; `0` keeps seed records indefinitely. |
| `PORT` | `3000` | Production HTTP listening port. |

Use the server-only service-role key; the browser anon key cannot access the locked-down tables. If the service URL or role key is missing, the game page still loads while API endpoints return `503`.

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

Stale rate-limit rows are purged daily. Timestamps from Supabase are interpreted as UTC and shown in the browser's local time.

## Privacy

IP addresses and persistent browser identifiers can be personal data. If the game is public, disclose both in an appropriate privacy notice and set retention to match your obligations. No browser fingerprinting is used; clearing site storage creates a new client ID.
