# Architecture

- **Frame loop:** `src/main.ts` runs one `requestAnimationFrame` loop, clamps frame delta, advances gameplay while active, updates the chase/hood camera and HUD, then renders the Three.js scene.
- **Player movement:** `src/player.ts` passes throttle, brake, and clutch input to the rendering-independent `Drivetrain` once per frame. Its speed is in m/s; the player's normalized position advances by `speed * dt / track.length`. Steering adds lateral offset and is scaled down at low speed.
- **AI traffic:** `src/traffic.ts` spawns low-poly cars and trucks across the loop at the selected density. Each car follows a road lane, targets a speed between 16 and 26 m/s, and reduces speed to preserve a same-lane gap. It updates its position and heading from the shared track path.
- **Collisions:** `src/main.ts` compares wrapped along-track distance and lateral lane distance for player/traffic pairs. New contacts call `Drivetrain.crash(otherSpeed)`, increment the crash counter, and trigger camera shake. Contact tracking prevents the same overlap from counting every frame.
- **World units:** The road, car models, track length, and vehicle offsets use metres; time is seconds and speed is m/s. No conversion factor is needed. A lane is 3.6 m wide and the player body is about 4.4 m long.
