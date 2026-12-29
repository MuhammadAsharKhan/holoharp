# HoloHarp

A mirrored, real-time hand tracking instrument: pinch both hands to stretch a virtual string between them, release to freeze it, then pluck it to play a Karplus-Strong note. Built with Vite + TypeScript, MediaPipe Tasks Vision (HandLandmarker), Canvas 2D, and Web Audio (AudioWorklet processor with AudioBufferSourceNode fallback).

Live demo: https://holoharp.vercel.app
Repo: https://github.com/MuhammadAsharKhan/holoharp

## Scripts

| command | purpose |
|---|---|
| `npm run dev` | Start Vite dev server (localhost) |
| `npm run test` | Run vitest suite (Node environment) |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run build` | Type-check + production Vite build to `dist/` |

## Architecture

- `src/tracking` — camera capture (640×480 on <768px screens), cover-fit mapping, MediaPipe hand tracker (GPU→CPU fallback), pinch hysteresis, stable hand-ID matching.
- `src/gestures/stringCreation.ts` — string creation state machine IDLE → ARMED → STRETCHING → FROZEN with pluck detection and cooldowns.
- `src/audio` — Karplus-Strong synthesis, 16-voice polyphony, reverb + compressor graph, AudioWorklet (`karplus-processor.js`, hashed by Vite in production).
  - `audioEngine.ts` — AudioContext master, `playNote`, `setReverbSend`, `setMuted`, `resume`, `audioDestinationStream` (Phase 6 recorder).
- `src/render` — Phase 4 visual renderer:
  - `cameraGrade.ts` — mirrored video + cinematic grade (desaturate, darken, cool blue tint, radial vignette, film grain).
  - `handOverlay.ts` — luminous tapered hand skeletons (warm→cyan bones, white-core joints with glow rings, fingertip trails, pinch amber pulse + energy arc).
  - `stringRenderer.ts` — fixed strings (3-pass glow, endpoint orbs, pluck rings, note labels), active string (dashed reference line + elastic sag Bezier), pluck wobble.
  - `particles.ts` — fixed-capacity particle pool, additive blending, delta-time updates, zero per-frame allocations.
  - `bloom.ts` — 0.5× offscreen, 12 px Gaussian blur, `lighter` composite at alpha 0.4.
  - `renderer.ts` — single render loop (`requestVideoFrameCallback` with rAF fallback), layer stack bottom→top: video grade → fixed strings → active string + sparks → hand skeletons → bloom → DOM HUD.
  - `perfGuard.ts` (Phase 6) — rolling FPS guard: degrades particle cap / bloom resolution / trail length when FPS < 45 for 2s, recovers above 55 for 2s; pauses render loop on `visibilitychange`.
- `src/state/stringStore.ts` — fixed-string store (max 12, FIFO eviction).
- `src/ui` — Phase 5 overlay + Phase 6 recorder/demo:
  - `hud.ts` — perf pill (10 Hz throttled), live tracking panel, collapse toggle, audio/camera/tracker/ready state.
  - `scaleStrip.ts` — 24-note scale strip (C2→G6), click/keyboard to play, active note glows 250 ms.
  - `onboarding.ts` — 3-step modal (show hands → pinch both → pull apart + sweep), localStorage persistence.
  - `controls.ts` — glassmorphic dock (Mute, Reverb, Clear, Undo, Toggle HUD, Theme, Fullscreen, Record, Help).
  - `theme.ts` — theme (cyan/amber/violet) load/save/cycle in localStorage.
  - `recorder.ts` (Phase 6) — `canvas.captureStream(60)` + `MediaStreamAudioDestinationNode` + `MediaRecorder` (vp9→vp8 fallback), red recording dot + timer, Blob URL download.
  - `demoMode.ts` (Phase 6) — pointer fallback when camera is unavailable: drag two pointers apart to create a string, drag one pointer to pluck, keys 1–8 to play notes.
- `tests/` — tracking, phase-2 gesture/string engine, audio synthesis, render pure-function tests, Phase 5 UI logic tests, Phase 6 recorder/demo/perf-guard/theme tests.

## Controls

| input | action |
|---|---|
| Two open hands | Arm the string creator |
| Both pinch | Stretch the string between index fingertips |
| Release either pinch | Freeze (create) the string |
| Draw a fingertip across a fixed string | Pluck it (plays the string's note) |
| Space | Mute / unmute audio (HUD shows `muted` / `live (N voices)`) |
| U | Undo last string |
| R | Clear all strings |
| 1 / 2 / 3 | Switch theme (Cyan / Amber / Violet) |
| F | Toggle fullscreen |
| H | Toggle HUD visibility |
| ? | Reopen onboarding / help |
| Click dock Record | Start / stop clip recording (Phase 6) |

### Demo mode (no camera)

When camera access is denied or unavailable, a "Try Demo Mode" button appears. In demo mode:
- Drag two pointers apart on the canvas to stretch and create a string (same state machine as hand tracking).
- Drag one pointer across a fixed string to pluck it.
- Keys 1–8 play scale notes directly.
- Recording is disabled (it needs camera + audio).

## Deployment

### GitHub
Source: https://github.com/MuhammadAsharKhan/holoharp (branch `main`)

### Vercel
Production: https://holoharp.vercel.app (project `ashar5/holoharp`)

`vercel.json` configures:
- Build command: `npm run build` → output `dist/`
- SPA rewrite: all routes serve `/index.html`
- Long-lived cache for hashed assets in `dist/assets/` and the AudioWorklet `karplus-processor-*.js`; `no-cache` for `index.html`

Deploying:
1. Merge Phase 5 and Phase 6 as **separate commits** to `main` (do not mix phases).
2. After each commit is green (tests + typecheck + build), push to GitHub — Vercel auto-deploys from `main`.
3. Or deploy manually with the Vercel CLI: `vercel --prod` (after `vercel link`).

The MediaPipe hand-landmarker model is fetched from `https://storage.googleapis.com/mediapipe-models/...` at runtime, so no model file is committed or bundled.

## Themes

Three themes persist in localStorage (`holoharp:theme`):
- **Cyan** (default) — cool blue accent
- **Amber** — warm orange accent
- **Violet** — purple accent

Theme colors drive CSS variables on `html[data-theme]` and the canvas accent colors (strings, hands, pinch rings).

## Onboarding

A 3-step modal walks new users through showing both hands, pinching both, and pulling apart + sweeping to create a string. Dismissed state persists in localStorage (`holoharp:onboarding-dismissed`) and auto-dismisses on the first string created. Reopen via the Help button.

## Performance

The app is tuned for mobile:
- Camera: 640×480 on screens <768px wide (1280×720 otherwise), 30 fps ideal.
- Canvas DPR capped at 2 on small screens; bloom DPR capped at 2.
- `perfGuard.ts` (Phase 6): when rolling FPS stays below 45 for 2 s, the particle cap drops 600→300→150, bloom resolution drops to 0.5×→0.35× DPR, and trail length shortens. It recovers when FPS stays above 55 for 2 s.
- The render loop pauses when the tab is hidden (`visibilitychange`) and resumes on return.

Mobile audio requires a first tap to resume the AudioContext; plucking also resumes it before playing.

## Testing

| suite | file(s) |
|---|---|
| telemetry event formatting | `tests/ui/telemetryEvents.test.ts` |
| scale strip mapping | `tests/ui/scaleStrip.test.ts` |
| theme persistence | `tests/ui/themePersistence.test.ts` |
| clip recorder state machine | `tests/ui/recorder.test.ts` |
| demo mode | `tests/ui/demoMode.test.ts` |
| performance guard | `tests/render/perfGuard.test.ts` |

Run `npm run test` — all tests must pass before committing a phase.

## Manual browser checklist (Phase 5 + Phase 6)

Verify on a real phone with camera + a desktop browser:

- [ ] App loads, camera permission requested, mirrored video visible on canvas
- [ ] Cinematic camera grade (desaturated, cool tint, vignette, grain) and hand skeletons render
- [ ] Pinch both hands → stretch string → release → string freezes and plays on pluck
- [ ] Scale strip: click a cell plays the note; active cell glows 250 ms
- [ ] Themes cycle (1/2/3) and persist on reload; dock theme label updates
- [ ] Onboarding shows on first visit; Skip/Start dismiss; persists on reload
- [ ] Record button: click → red dot + timer → click → "saved", Blob URL created, download works
- [ ] Demo mode: deny camera → "Try Demo Mode" → drag two pointers creates string; keys 1–8 play notes
- [ ] Performance guard: heavy load lowers particle cap / bloom; tab hide pauses render
- [ ] Mobile: 640×480 camera, DPR ≤ 2, touch starts audio, sound plays on touch/pluck
- [ ] `npm run test` — all pass; `npm run typecheck` — clean; `npm run build` — clean

## Notes

Runtime FPS / inference / latency can only be measured in a real browser with a webcam; this repository has neither Chromium nor a camera device, so those figures are collected at runtime via the telemetry HUD.
