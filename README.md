# GEAR Up: DownShift

A lightweight, open-source 3D driving game about learning the rhythm of a manual gearbox. Drive a four-lane loop, manage the clutch and revs, and weave through AI traffic.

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

Shifting starts in neutral. Hold the clutch to shift when clutch assist is disabled. Menu returns to the setup screen; settings and traffic density can be changed there.

## Drivetrain

The independent drivetrain model simulates engine RPM, six gear ratios, clutch slip, torque by RPM, tire traction, drag, engine braking, stalling, limiter cut, and damaging over-revs. The HUD shows speed, gear, RPM, shift light, clutch, distance, crashes, and cars passed. Engine audio is synthesized with WebAudio after the first Start click.

## Tuning

Core physics constants and gear ratios live in [`src/drivetrain.ts`](./src/drivetrain.ts): `IDLE_RPM`, `GEAR_RATIOS`, `WHEEL_RADIUS`, and `GRAVITY`. Vehicle statistics are configurable in the setup screen.

## Base project attribution and license

This project uses the MIT-licensed [smarlify/traffic-run-game](https://github.com/smarlify/traffic-run-game) as its base-project reference. That fork identifies its upstream as [davidnekovarcz/three-js-traffic-run](https://github.com/davidnekovarcz/three-js-traffic-run); both repositories use MIT. The original copyright and permission notice are retained in [`LICENSE.txt`](./LICENSE.txt). The game code, models, environment, and audio here are original procedural work; no third-party art or audio assets are included.

## Architecture

See [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) for the frame loop, movement, AI traffic, collisions, and units.
