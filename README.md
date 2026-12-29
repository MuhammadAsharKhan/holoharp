# HoloHarp

A mirrored, real-time hand tracking instrument: pinch both hands to stretch a virtual
string between them, release to freeze it, then pluck it to play a Karplus-Strong note.
Built with Vite + TypeScript, MediaPipe Tasks Vision (HandLandmarker), Canvas 2D, and
Web Audio (AudioWorklet processor with AudioBufferSourceNode fallback).

## Scripts

| command | purpose |
|---|---|
| `npm run dev` | Start Vite dev server (localhost) |
| `npm run test` | Run vitest suite (Node environment) |
| `npm run typecheck` | `tsc --noEmit` (strict) |
| `npm run build` | Type-check + production Vite build to `dist/` |

## Architecture

- `src/tracking` — camera capture, cover-fit mapping, MediaPipe hand tracker,
  pinch hysteresis, stable hand-ID matching.
- `src/gestures/stringCreation.ts` — string creation state machine
  IDLE → ARMED → STRETCHING → FROZEN with pluck detection and cooldowns.
- `src/audio` — Karplus-Strong synthesis, 16-voice polyphony, reverb + compressor
  graph, AudioWorklet (`karplus-processor.js`, hashed by Vite in production).
- `src/render` — Phase 4 visual renderer:
  - `cameraGrade.ts` — mirrored video + cinematic grade (desaturate, darken, cool
    blue, radial vignette, film grain).
  - `handOverlay.ts` — luminous tapered hand skeletons (warm→cyan bones, white-core
    joints with glow rings, fingertip trails, pinch amber pulse + energy arc).
  - `stringRenderer.ts` — fixed strings (3-pass glow, endpoint orbs, pluck rings,
    note labels), active string (dashed amber + elastic sag Bezier), pluck wobble.
  - `particles.ts` — fixed-capacity (600) particle pool, additive blending,
    delta-time updates, zero per-frame allocations.
  - `bloom.ts` — 0.5× offscreen, 12 px Gaussian blur, `lighter` composite at
    alpha 0.4.
  - `renderer.ts` — single render loop (`requestVideoFrameCallback` with rAF
    fallback), layer stack bottom→top: video grade → fixed strings → active string +
    sparks → hand skeletons → bloom → DOM HUD.
- `src/state/stringStore.ts` — fixed-string store (max 12, FIFO eviction).
- `tests/` — tracking, phase-2 gesture/string engine, audio synthesis, and render
  pure-function tests.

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

## Phase 4 — manual acceptance checklist

Verify in a real browser with camera access (localhost/HTTPS; headless CI cannot
measure webcam-bound metrics):

- [ ] App loads, camera permission requested, mirrored video visible on canvas
- [ ] Cinematic camera grade: desaturated, darkened, cool blue tint, radial vignette
      (edges darker than center), animated film grain
- [ ] FPS HUD (`data-fps`) reads 55–60 at 1080p during steady use
- [ ] Hand skeletons: tapered capsules wider at the wrist, warm orange → cyan
      gradient along each bone, joints with white core + colored glow ring,
      fingertip trails behind index/middle/ring tips
- [ ] Pinch feedback: amber pulse ring at pinch center, amber energy arc between
      thumb and index tips
- [ ] Fixed strings: 3-pass glow (wide soft → mid → bright core), white endpoint
      orbs, note labels clamped inside the canvas
- [ ] Active (stretching) string: dashed amber reference line plus elastic sag
      Bezier that breathes slightly while both hands pinch
- [ ] Pluck: string wobble decays over 250–350 ms, 8–14 sparks at the hit point,
      expanding shockwave ring
- [ ] Bloom overlay: soft additive glow around bright elements (strings, joints),
      does not wash out the video layer
- [ ] Space bar mutes/unmutes; HUD `[data-audio]` shows `muted` with `.muted` class
      when muted
- [ ] `npm run test` — all tests pass; `npm run typecheck` — clean;
      `npm run build` — clean production build with hashed `karplus-processor-*.js`

## Notes

Runtime FPS / inference / latency (A4 in the Phase 3 verification evidence) can only
be measured in a real browser with a webcam; this repository has neither Chromium nor
a camera device, so those figures are collected at runtime via the telemetry HUD.
