# Optional per-car audio

Add a `manifest.json` under a directory named for a preset ID, such as `corvette-c8-z06/manifest.json`. Every referenced file must be in that same directory and use a simple filename (letters, digits, dot, underscore, or hyphen). Missing, invalid, or unsupported files fall back to the built-in engine and procedural effects.

```json
{
  "loops": {
    "idle": { "file": "idle.wav", "recordedRpm": 900 },
    "low": { "file": "low.wav", "recordedRpm": 2400 },
    "mid": { "file": "mid.wav", "recordedRpm": 4200 },
    "high": { "file": "high.wav", "recordedRpm": 6800 }
  },
  "pops": ["pop-1.wav", "pop-2.wav"],
  "whistleLoop": "turbo-whistle.wav"
}
```

Use short, clean loop recordings for the engine slots and short transient recordings for pops. Audio responses must have an `audio/*` or `application/octet-stream` content type. The manifest must be served as JSON; HTML fallback pages are ignored. Use only assets you created or have permission to redistribute, and retain any required attribution and license notices.
