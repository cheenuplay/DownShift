# Optional vehicle models

The game looks for `/<preset-id>.glb` under this directory when a preset is selected. Name files exactly after the preset IDs in `src/car-presets.ts`, for example `corvette-c8-z06.glb`. Missing or invalid files use the built-in procedural model.

Models should be low-poly, centered across X, sit on Y=0, and face local -Z in the source GLB. The loader normalizes the model's length and width to the selected preset and rotates it into the game's local +Z forward direction. Use named nodes for `body`, `wheel_fl`, `wheel_fr`, `wheel_rl`, `wheel_rr`, `brake_light_-1`, `brake_light_1`, and (optionally) `exhaust_1`, `exhaust_2`. A mesh named `body` receives the selected paint color. Missing exhaust tips get procedural tips and pooled flame meshes.

Only add models you created or have permission to redistribute, and retain any required attribution and license notices alongside the asset.
