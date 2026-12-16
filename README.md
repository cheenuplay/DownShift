# GEAR Up: DownShift

A lightweight, open-source 3D driving game about learning the rhythm of a manual gearbox. Drive an endless, seeded four-lane road, manage the clutch and revs, and weave through AI traffic.

## Run locally

```sh
npm install
npm run dev
```

Use the local URL printed by Vite. Production build and drivetrain tests:

```sh
npm run build
npm test
```

## Supabase environment

The API and `/dev` console use the schema in [`gearup-supabase.sql`](./gearup-supabase.sql). Run it once in the Supabase SQL Editor, then configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server environment. The service-role key must remain server-side and must never use a `VITE_` prefix. `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are public browser settings and are not used to access admin data.

See [`docs/DEV_CONSOLE.md`](./docs/DEV_CONSOLE.md) for backend setup, heartbeat policy, bans, rate limits, and privacy notes.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Throttle | W / Up arrow | Gas |
| Brake | S / Down arrow | Brake |
| Steer | A/D or Left/Right arrows | Left/right |
| Clutch | Hold Space | Hold CL |
| Shift up/down | E / Q | E / Q |
| Hood/chase camera | C | — |
| Mute | M | — |
| Pause / resume | Escape / P | Pause button |

Shifting starts in neutral. Hold the clutch to shift when clutch assist is disabled. The pause menu has restart, settings, and quit-to-setup actions. Settings include audio levels, camera mode, steering inversion, sensitivity, and an optional steering cap (35%-90% of maximum road curvature), plus engine sound mode, clutch release timing, and remappable keyboard bindings. Touch controls support simultaneous steering, pedals, clutch, and shifting.

## Drivetrain

The independent drivetrain model simulates engine RPM, six gear ratios, clutch slip, torque by RPM, tire traction, drag, engine braking, stalling, limiter cut, and damaging over-revs. The player uses car-relative, speed-dependent bicycle steering, with an optional road-curvature cap and reduced grip off-road. The default engine sound crossfades four recorded CC0 loops; a Classic sawtooth option and procedural fallback are also available. Wind, tire, gravel, and crash effects use WebAudio after the first Start click. Audio sample credits and licenses are listed in [`public/audio/CREDITS.md`](./public/audio/CREDITS.md).

## Tuning

Core physics constants and gear ratios live in [`src/drivetrain.ts`](./src/drivetrain.ts): `IDLE_RPM`, `GEAR_RATIOS`, `WHEEL_RADIUS`, and `GRAVITY`. Vehicle statistics are configurable in the setup screen.

## Base project attribution and license

This project uses the MIT-licensed [smarlify/traffic-run-game](https://github.com/smarlify/traffic-run-game) as its base-project reference. That fork identifies its upstream as [davidnekovarcz/three-js-traffic-run](https://github.com/davidnekovarcz/three-js-traffic-run); both repositories use MIT. The original copyright and permission notice are retained in [`LICENSE.txt`](./LICENSE.txt). The game code, models, and environment here are original procedural work. The recorded engine loops are CC0 assets credited in [`public/audio/CREDITS.md`](./public/audio/CREDITS.md).

## Architecture

See [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) for the frame loop, movement, AI traffic, collisions, and units.
