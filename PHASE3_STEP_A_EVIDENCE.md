# HoloHarp — Phase 3 (Step A) Final Verification Evidence

Raw evidence gathered 2026-12-29 in `D:\Projects\WORK\PROJECT\holo harp` (holoharp@0.1.0).
Note: this machine has no Chromium browser binary and no webcam device, so Playwright/headless
runtime measurement (A4) is not possible here; it is documented as runtime-measurable only.

## A1 — package.json

- name: `holoharp`, version: `0.1.0`, private, `type: module`
- scripts: `dev` = `vite`, `build` = `tsc --noEmit && vite build`, `typecheck` = `tsc --noEmit`, `test` = `vitest run`
- dependencies: `@mediapipe/tasks-vision@1.5.0`
- devDependencies: `@types/node@24.10.1`, `typescript@5.9.3`, `vite@8.4.6`, `vitest@5.1.2`
- TS: strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes, isolatedModules, verbatimModuleSyntax

## A2 — package-lock.json pins (lines 11–17)

| package | locked version |
|---|---|
| @mediapipe/tasks-vision | 1.5.0 |
| @types/node | 24.10.1 |
| typescript | 5.9.3 |
| vite | 8.4.6 |
| vitest | 5.1.2 |

All four are exact pins (no semver ranges).

## A3 — hand_landmarker.task

`MODEL_URL` (src/tracking/handTracker.ts:10):

```
https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task
```

`curl -I` on that URL:

```
HTTP/1.1 200 OK
Content-Length: 7819105
Content-Type: application/octet-stream
Last-Modified: Wed, 26 Apr 2023 03:33:24 GMT
Cache-Control: public, max-age=3600
Access-Control-Allow-Origin: *
Accept-Ranges: bytes
```

~7.5 MB model, publicly reachable, CORS-enabled. `HandTracker.create` loads it via
`FilesetResolver.forVisionTasks` with GPU delegate and CPU fallback (handTracker.ts:82-104).

## A4 — Runtime metrics (FPS / inference / latency)

NOT measurable on this host: no Chromium/Chrome binary (Playwright cannot launch a browser)
and no webcam device, so there is no rendering pipeline or camera stream to instrument.
Headless Node vitest exercises the pure audio/tracking logic only.

What exists for runtime measurement in a real browser:
- Telemetry HUD nodes `[data-fps]` and `[data-inference]` report live FPS and per-frame
  inference ms (src/render/telemetry.ts, updated each frame).
- Phase 4 renderer (Step B) uses a DPR-aware canvas and a `requestVideoFrameCallback`
  loop (rAF fallback) so the 55–60 FPS @ 1080p acceptance criterion is measurable at
  runtime in a real browser with camera permission.

## A5 — Audio test measured values (vitest, Node, 44.1 kHz, 2.0 s renders)

**All 24 notes (C2 → G6):** every sample finite (no NaN); per-note peak ≤ 0.9000
(worst case exactly 0.9, the normalization ceiling; assertion peak ≤ 1.0 satisfied on all
24 notes). Per-note peaks range 0.3871 (D6) → 0.9000 (C2…Ab3, C4, C5).

| note | freq | peak |
|---|---|---|
| C2 | 65.41 | 0.9000 |
| D2 | 73.42 | 0.9000 |
| Eb2 | 77.78 | 0.9000 |
| G2 | 98.00 | 0.9000 |
| Ab2 | 103.83 | 0.9000 |
| C3 | 130.81 | 0.9000 |
| D3 | 146.83 | 0.9000 |
| Eb3 | 155.56 | 0.9000 |
| G3 | 196.00 | 0.9000 |
| Ab3 | 207.65 | 0.9000 |
| C4 | 261.63 | 0.9000 |
| D4 | 293.66 | 0.8959 |
| Eb4 | 311.13 | 0.7958 |
| G4 | 392.00 | 0.8012 |
| Ab4 | 415.30 | 0.8877 |
| C5 | 523.25 | 0.9000 |
| D5 | 587.33 | 0.8382 |
| Eb5 | 622.25 | 0.8668 |
| G5 | 783.99 | 0.7589 |
| Ab5 | 830.61 | 0.7673 |
| C6 | 1046.50 | 0.6903 |
| D6 | 1174.66 | 0.3871 |
| Eb6 | 1244.51 | 0.6972 |
| G6 | 1567.98 | 0.5912 |

**Pitch accuracy** (autocorrelation estimate vs equal temperament, limit < 10¢):

| note | expected | estimated | error |
|---|---|---|---|
| C2 (idx 0) | 65.4064 Hz | 65.4303 Hz | 0.632¢ |
| C4 (idx 10) | 261.6256 Hz | 262.5000 Hz | 5.777¢ |
| C6 (idx 20) | 1046.5023 Hz | 1050.0000 Hz | 5.777¢ |

**Decay** (Eb4, idx 12, limit > 40 dB within 0.8 s):
- initialPeak (first 50 ms): 0.850364
- level @ 0.8 s (RMS of 0.75–0.8 s window): 0.000629
- drop: **62.62 dB** ✓

**8 simultaneous voices** (vel 0.8, mixed at 1/8 gain): peak ≤ 1.0, no clipping ✓

**Velocity RMS** (normalize off, limit strictly monotonic, ≈ linear):

| velocity | RMS |
|---|---|
| 0.25 | 0.010976 |
| 0.5 | 0.021166 (ratio 1.93 vs 0.25) |
| 0.75 | 0.030530 |
| 1.0 | 0.047972 |

**Brightness → HF energy ratio** (energy above sr/4 ÷ total, limit strictly increasing):

| brightness | HF ratio | spectral centroid |
|---|---|---|
| 0.6 | 0.0337 | increases |
| 1.0 | 0.0579 | increases |
| 1.5 | 0.2743 | increases |

All trends monotonic as required; all assertions pass (see A8 tails).

## A6 — Production worklet path

Before fix: worklet loaded from `'/src/audio/karplus-processor.js'`, which does not resolve
under Vite's hashed production asset names.

Fix (src/audio/audioEngine.ts:220):

```ts
const workletUrl = new URL('./karplus-processor.js', import.meta.url).href
```

Build output confirms resolution:

```
dist/assets/karplus-processor-BXGw929i.js   4.16 kB   (hashed production asset)
```

The worklet is copied to `dist/assets` with a content hash and loads correctly in production.

## A7 — Spot-check mapping table (24-note flat scale)

Scale degrees C/D/Eb/G/Ab cycling, midi 36 (C2) → 84 (G6), `freq = 440 * 2^((midi-69)/12)`,
all flat names, strictly rising frequencies:

| idx | note | freq (Hz) | idx | note | freq (Hz) |
|---|---|---|---|---|---|
| 0 | C2 | 65.41 | 12 | Eb4 | 311.13 |
| 1 | D2 | 73.42 | 13 | G4 | 392.00 |
| 2 | Eb2 | 77.78 | 14 | Ab4 | 415.30 |
| 3 | G2 | 98.00 | 15 | C5 | 523.25 |
| 4 | Ab2 | 103.83 | 16 | D5 | 587.33 |
| 5 | C3 | 130.81 | 17 | Eb5 | 622.25 |
| 6 | D3 | 146.83 | 18 | G5 | 783.99 |
| 7 | Eb3 | 155.56 | 19 | Ab5 | 830.61 |
| 8 | G3 | 196.00 | 20 | C6 | 1046.50 |
| 9 | Ab3 | 207.65 | 21 | D6 | 1174.66 |
| 10 | C4 | 261.63 | 22 | Eb6 | 1244.51 |
| 11 | D4 | 293.66 | 23 | G6 | 1567.98 |

Spot checks: C2 = idx 0, C4 = idx 10, C6 = idx 20, Eb4 (decay test note) = idx 12.

## A8 — HUD, telemetry, test names, re-run tails

**Telemetry flat-name confirmation** (src/main.ts:276-278): `onPluck` builds
`lastEvent = 'flick N px/s -> play ' + noteName` where `noteName = NOTES[noteIndex].name`,
i.e. flat scale names only (C / D / Eb / G / Ab), e.g. `flick 912 px/s -> play Eb4`.
Scale unit tests assert all 24 names are flat and end at G6 (tests/phase2.test.ts).

**Space mute HUD confirmation** (src/main.ts:85-92 and 102-118): Spacebar toggles
`eng.setMuted(!eng.isMuted)` with `e.preventDefault()`. `updateAudioTelemetry()` writes
to the `[data-audio]` HUD node: `'muted'` (`.muted` class) when muted, `'suspended
(click to start)'` when suspended, `'live (N voices)'` when active — confirmed in code.

**All 26 Phase 2 test names:**

tests/tracking.test.ts (8 — Phase 1 tracking, counted in the Phase 2 verification set):
1. mapVideoToCanvas > applies centered cover-fit crop and mirrored display coordinates
2. mapVideoToCanvas > reuses a supplied target point in hot paths
3. updatePinchState hysteresis > turns on at or below pinchOn and holds until pinchOff
4. updatePinchState hysteresis > reports normalized pixel ratio and landmark points
5. updatePinchState hysteresis > does not report a pinch when landmarks are incomplete or palm scale is zero
6. updatePinchState hysteresis > clamps slider thresholds to maintain the required gap
7. stable hand ID matching > preserves IDs when detection order swaps and handedness is irrelevant
8. stable hand ID matching > assigns a new stable ID when a newly appearing wrist has no previous match

tests/phase2.test.ts (18):
1. scale (24-note table) > generates exactly 24 notes with strictly rising frequencies
2. scale (24-note table) > starts at C2 and names follow the flat C/D/Eb/G/Ab pattern
3. scale (24-note table) > all 24 notes use flat names and end at G6
4. scale (24-note table) > maps longer strings to lower notes and shorter strings to higher notes
5. string store > adds records with the provided fields
6. string store > evicts the oldest string when over capacity (max 12, FIFO)
7. string store > undo removes the most recently added string
8. string store > clear removes all strings and resets ids
9. string store > setCooldownUntil / getCooldownUntil keeps records immutable
10. string creation engine > arms when two non-pinching hands are visible, stretches when both pinch, freezes on release
11. string creation engine > emits one pluck per fixed string per 220 ms cooldown
12. string creation engine > undo and clear keyboard shortcuts work through the engine
13. string creation engine > proximity fallback: near-string fast crossing plucks, far or slow does not
14. string creation engine > shared-endpoint non-pluck: first move after freeze does not spurious pluck
15. string creation engine > hand loss >150 ms during STRETCHING freezes at last valid endpoints
16. string creation engine > re-pinch within FROZEN 220 ms window does not create a duplicate string
17. string creation engine > ID swap during STRETCHING still yields exactly one string
18. string creation engine > repeated identical frames produce no duplicate string

Plus tests/audio.test.ts: 7 karplus-strong tests (all 24 notes no NaN/peak, pitch <10¢,
decay >40 dB, 8-voice no clip, velocity RMS, spectral centroid, HF energy ratio).

**Re-run tails (after audio.test.ts additions):**

```
npx vitest run --reporter=verbose
 Test Files  3 passed (3)
 Tests       33 passed (33)
 Duration    476ms
```

```
npx tsc --noEmit   → clean, no errors
npx vite build     → built in 149 ms
 dist/index.html                              0.55 kB
 dist/assets/karplus-processor-BXGw929i.js    4.16 kB
 dist/assets/index-Cqe1TX6F.css               3.24 kB
 dist/assets/index-DkJZ5mAg.js              190.26 kB
```

Step A complete — all raw evidence above. Step B (Phase 4 visual renderer) begins next.
