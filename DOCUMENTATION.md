# HoloHarp — Technical Documentation

HoloHarp is a browser-based spatial string instrument. It uses the webcam +
MediaPipe Hand Landmarker to track both hands, turns a two-hand pinch-and-stretch
gesture into persistent "strings" drawn on a mirrored camera feed, and plays a
Karplus-Strong plucked-string note when a fingertip crosses, touches, or flicks
across a string. Everything runs client-side — no audio or video ever leaves
the device.

- **Stack:** TypeScript (strict), Vite 8, Vitest, `@mediapipe/tasks-vision` 1.5.0,
  Canvas 2D, Web Audio API (AudioWorklet + AudioBuffer fallback).
- **Deploy:** Vercel, static SPA (`vercel.json` rewrites all routes to
  `index.html`; hashed `/assets/*` cached immutable; the worklet file
  `karplus-processor.js` also gets an immutable cache header).
- **Tests:** `npm run test` (Vitest, node environment with DOM mocks — 99 tests),
  `npm run typecheck` (`tsc --noEmit`), `npm run build`.

---

## 1. Application lifecycle & view state

`src/main.ts` is the orchestrator. There are exactly two views, owned by the
module-level `view: 'landing' | 'app'`:

```
page load
   │
   ├─ hash === '#app'  → mountStartupGate()   (consent screen, see §1.2)
   └─ otherwise        → startLanding()       (marketing page)
```

### 1.1 Landing page (`startLanding`)

`Landing` (`src/landing/landing.ts`) renders editorial HTML into `#app`
(`data-view="landing"`), wires the Launch / Demo / anchor buttons, and mounts an
`AmbientPreview` canvas animation (4 glowing strings + 24 drifting particles,
paused on `visibilitychange` and skipped entirely under
`prefers-reduced-motion`). **Nothing heavy starts here** — no camera, no
MediaPipe model download, no AudioContext. This is deliberate: browsers require
a user gesture before `getUserMedia`/`AudioContext.resume`, and it keeps the
landing page cheap.

`unmount()` is called by `startApp` — it stops the ambient rAF loop and removes
its `visibilitychange`/`resize`/`pointermove` listeners.

### 1.2 Startup gate (`mountStartupGate`)

Direct navigation to `/#app` (refresh, bookmark) does **not** silently grab the
camera. A centered card offers two buttons:

- **"Tap to Start Camera & Sound"** → `startApp(false)`
- **"Try Demo Mode"** → `startApp(true)`

### 1.3 `startApp(demo)`

Re-entrancy is guarded: if `view === 'app'` it awaits `stopApp()` first, so
Retry-Camera/error actions can never run two render loops or stack listeners.
Then, in order:

1. `view = 'app'`, `appRunning = true`, `loopEpoch++`, `prevPinchStates = []`,
   and per-session HUD state reset (`cameraState='starting'`,
   `trackerState='not-ready'`, `lastEvent=''`) so a previous session's
   `error`/`gpu` can't flash in the new HUD.
2. `location.hash = '#app'`; `landing.unmount()`.
3. `#app.innerHTML = APP_HTML` — injects the instrument DOM:
   - `<canvas id="main-canvas">` (z-index 0, absolute inset 0)
   - `<video id="webcam" class="video-hidden">` — visually hidden 2×2 px but
     still decoded (iOS Safari stops decoding with `display:none`)
   - top bar: perf pill, "HoloHarp — Spatial Strings" badge, `← Home`, `?`,
     record indicator (dot + `m:ss` timer, hidden until recording)
   - bottom stack: live-tracking panel, 24-cell scale strip, control dock
   - onboarding container + error banner
4. Canvas 2D context acquired (failure → error banner, abort).
5. UI components constructed: `HUD`, `ScaleStrip` (with `onNoteClick` →
   `engine.playNote` + strip highlight + HUD event), `Controls` (full dock),
   `Onboarding`.
6. Viewport flags: `isMobileScreen = innerWidth < 768`; DPR cap 1.5 mobile /
   2 desktop (perf guard can force 1.0). `applySize()` sizes the canvas backing
   store to `clientWidth/Height × min(dpr, cap)` and calls
   `engine.setCanvasSize` so pitch mapping stays correct after rotation.
   Resize is driven by `ResizeObserver` on the canvas plus `resize`,
   `orientationchange`, and `visualViewport.resize` listeners.
7. Cover-fit mapping created. **Camera mode** (`demo=false`):
   - Secure-context check (`isSecureContext === false` → error banner +
     "Use Demo Mode" action).
   - `startCamera(video)` (§3). On failure → error banner with
     "Try Demo Mode" → `startApp(true)`.
   - A 2.5 s "readyState stall watcher" shows a retry/demo fallback if the
     video never reaches `readyState >= 2`.
   - `schedule(step)` starts the render loop immediately so the camera frame
     draws during MediaPipe load.
   - `HandTracker.create()` downloads WASM + the hand-landmarker model,
     trying `delegate: 'GPU'` first and falling back to `'CPU'`. Failure →
     camera released, error banner with "Use Demo Mode".
   **Demo mode** skips camera *and* tracker entirely (no permission prompt, no
   model download).
8. `initAudio()` runs in parallel (failure is non-fatal — audio unlocks on the
   first in-app gesture instead).
9. `StringCreationEngine` constructed with callbacks:
   - `onStringCreated` → HUD string count, dismiss onboarding, HUD event
     `"string created → <note>"`.
   - `onStringDeleted` / `onCleared` → retire pluck effects / clear all effects
     + HUD count (wired through `StringStore.setListeners` — these were
     previously dead callbacks, so undo/clear/FIFO eviction left stale effects).
   - `onPluck` → `engine.playNote(noteIndex, volume, brightness, pan)`,
     `renderer.notePlucked(...)` (wobble/rings/sparks), HUD event
     `"flick N px/s → play <note>"`, scale-strip highlight.
10. `Renderer` constructed (tracker may be `null` in demo mode).
11. `PerfGuard` created with the mobile flag; its `onChange` applies particle
    cap, bloom DPR factor, lite mode, bloom enable, detection interval,
    camera-grade lite, DPR cap, then `applySize()`.
12. Theme applied (`loadTheme()` → `data-theme` attr + canvas colors).
13. `← Home` and `?` button listeners attached.
14. **Demo mode only**: `enableDemoMode()` runs *before* the first
    `schedule(step)` — critical, because the scheduler picks
    `requestVideoFrameCallback` when a camera exists and rAF otherwise; rvfc
    never fires without a playing video.
15. `schedule(step)` for demo mode (camera mode already scheduled at step 7).
16. `guardVisibility` + `setVisibilityResume` wired so the render loop pauses
    while the tab is hidden.
17. `onboarding.showIfNeeded()` — shows the 3-step modal unless
    `localStorage['holoharp:onboarding-dismissed'] === '1'`.
18. `startAudioOnce` listeners (`click`/`keydown`/`touchstart`, kept until the
    context actually resumes — a failed resume doesn't disable retries).

### 1.4 The render loop (`step`)

```
schedule(step)
   │  rvfc if camera mode & supported, else rAF; demo mode always rAF
   ▼
step(now):
   if (!appRunning || epoch !== loopEpoch) return   // stale-loop guard
   if (isVisibilityPaused()) { schedule(step); return }
   if (demoMode?.getEnabled()) demoMode.tick(now)   // synthesize hands
   if (rendererReady) renderer.render(now, lastEvent)
      + perfGuard.tick(renderer.getFps(), now)
      + HUD camera/tracker/readyState setters
      + pinch-edge detection → HUD "pinch gap" events
   schedule(step)
```

- **Zombie-loop protection:** `requestVideoFrameCallback` cannot be cancelled.
  `appRunning` + a per-session `loopEpoch` ensure a pending callback from a
  dead session exits instead of resurrecting rendering on the landing page.
- `cancelScheduled()` (stopApp) clears `scheduled` and cancels any pending rAF;
  a pending rvfc is neutralized by the epoch check.
- FPS is measured as a rolling 1-second window inside `Renderer.render`.

### 1.5 `stopApp()`

Full teardown in order: kill loop flag/epoch → dispose visibility guard →
cancel scheduled frame → stop recorder (if recording) + dispose →
`demoMode.disable()` (removes pointer listeners) → `stopCamera(stream)` +
`tracker.close()` → `engine.clearStrings()` → null engine/renderer →
`audioEngine.suspend()` → remove `startAudioOnce` listeners → disconnect
`ResizeObserver` + remove resize listeners → wipe `#app.innerHTML`, reset all
module refs → `startLanding()`.

---

## 2. Tracking pipeline

### 2.1 Camera (`src/camera.ts`)

`startCamera(video)`:

- Requires `navigator.mediaDevices.getUserMedia` (else `unsupported` error).
- Tries constraints in order: `{facingMode:'user', 640×480 ideal}` →
  `{facingMode:'user'}` → `{video:true}`. DOMException names map to friendly
  `CameraError.kind`: `permission`, `missing`, `busy`, `unknown`.
- Sets `srcObject`, forces `muted/playsInline/playsinline/webkit-playsinline/
  autoplay` attributes (iOS Safari requirements).
- `video.play()`; if autoplay is rejected, retries once on the next
  `touchstart`/`click` (window-level, because the canvas overlays the video and
  swallows its pointer events), with a 5 s timeout.
- Waits for `readyState >= 2` (`loadedmetadata`, 2 s fallback timeout) so
  `videoWidth/Height` are valid before the render loop reads them.
- `stopCamera(stream)` stops all tracks; null-safe.

### 2.2 Hand tracking (`src/tracking/handTracker.ts`)

- `HandTracker.create()` resolves WASM from jsDelivr
  (`@mediape/tasks-vision@1.5.0/wasm`) and the model from Google storage
  (`hand_landmarker.task`, float16). Tries `delegate:'GPU'`, falls back to
  `'CPU'` on failure; `delegateName` is reported to the HUD (`trk gpu|cpu`).
- `detectForVideo` runs in `runningMode:'VIDEO'`, `numHands:2`, all confidence
  thresholds 0.5.
- `detectIfNewFrame(video, nowMs)` skips duplicate frames
  (`video.currentTime` unchanged), enforces a strictly increasing timestamp
  (`max(nowMs, lastTimestampMs + 0.001)` — MediaPipe requires monotonic
  timestamps), times the inference (`inferenceMs` → HUD), then calls
  `updateHands`.
- `updateHands`: caps at 2 hands, maps wrist landmarks through the cover-fit
  mapping, runs `StableHandMatcher` to assign stable hand IDs, copies all 21
  landmarks into `mappedLandmarks` (canvas pixel space), and updates each
  hand's `PinchResult` with hysteresis, preserving pinch state across
  slot-index changes by matching previous IDs.
- `setMapping` is called every frame by the renderer with the *current*
  canvas-size mapping; `setPinchThresholds` applies to all hands;
  `setPinchSlider` exists for per-hand thresholds (currently unused).
- `close()` releases the landmarker.

### 2.3 Coordinate mapping (`src/tracking/coordinateMapper.ts`)

Cover-fit (same math as the video draw): `scale = max(canvasW/videoW,
canvasH/videoH)`, centered offsets. `mapVideoToCanvas` maps normalized
landmarks to canvas pixels and **mirrors X** (`1 - landmark.x`) so the user
sees a mirror image — strings and hands line up with what the user sees.

### 2.4 Stable hand identity (`src/tracking/handIdentity.ts`)

`StableHandMatcher` keeps hand IDs stable across frames despite MediaPipe
slot reordering: it greedily claims the closest (current wrist → previous
wrist) pairs over at most 4 candidates using preallocated typed arrays
(zero per-frame allocation). Unmatched hands get fresh IDs from a counter.
This matters because the gesture engine tracks hands by ID.

### 2.5 Pinch detection (`src/tracking/pinch.ts`)

- `ratio = distance(thumbTip[4], indexTip[8]) / palmScale`, where
  `palmScale = distance(wrist[0], middleMcp[9])` — scale-invariant.
- Hysteresis: enters pinch at `ratio <= pinchOn` (default 0.18); stays
  pinching while `ratio < pinchOff`; exits at `ratio >= pinchOff` (default 0.28).
  `clampPinchThresholds` enforces `0.01 ≤ on ≤ 0.93`,
  `on + 0.06 ≤ off ≤ 0.99`.
- Degenerate input (<21 landmarks or zero palm scale) → `ratio = ∞`,
  never pinching.
- The pinch slider in the dock maps UI 0..1 → `pinchOn = 0.08 + v*0.2`
  (0.08–0.28; default 0.5 → 0.18) with `pinchOff = pinchOn + 0.10`.

---

## 3. Gesture engine — string creation & plucking

`src/gestures/stringCreation.ts` — `StringCreationEngine.update(hands,
fingertips, now)` runs once per frame (fed by `Renderer.render` in camera mode,
by `DemoMode.tick` in demo mode).

### 3.1 State machine

```
                 both hands visible & non-pinching
        IDLE ─────────────────────────────────────► ARMED
         ▲                                            │
         │                                            │ ≥2 hands pinching
         │            release / timeout                ▼
         │         ┌──────────────┐            STRETCHING
         │         │              │  either hand releases pinch,
         │         │    FROZEN    │  or a slotted hand disappears >150 ms
         │         │  (permanent  │                │
         │         │   rest state)│                ▼
         │         │              │      freeze string → FROZEN
         │         └──────┬───────┘
         │                │ ≥2 hands pinching again
         │                │ (both seen released, or 400 ms grace)
         └────────────────┘      → beginStretch → STRETCHING
```

Key behaviors:

- **ARMED** requires ≥2 hands and ≥2 non-pinching hands. Entering ARMED
  clears hand slots, disappear timers, fingertip history, cached stretch.
- **STRETCHING**: the two lowest-sorted pinching hand IDs claim slots 0/1.
  Each frame the index tips (landmark 8) become `cachedStretch` — the renderer
  draws this as the dashed amber active string. Releasing either pinch (or a
  slotted hand vanishing for >150 ms via `handDisappearTimers`) freezes the
  string.
- **Freeze → note assignment:** string length is normalized by
  `hypot(canvasW, canvasH)`; `t = clamp((len − 0.08) / (0.75 − 0.08))`;
  `noteIndex = round((1 − t) * 23)` — long spans → low notes, short spans →
  high notes, quantized to the 24-note scale. The record is pushed to
  `StringStore` (max 12, FIFO eviction) and `onStringCreated` fires.
  `pluckSuppressFrames = 2` prevents the just-frozen string from being plucked
  by a fingertip still resting on it.
- **FROZEN is permanent** — pluck detection runs every frame; there is no
  timeout back to ARMED (this was a past bug: FROZEN used to expire into ARMED,
  which never ran pluck detection → strings could never be played).
- **Re-creation:** in FROZEN, ≥2 pinching hands triggers `beginStretch` once
  `sawBothHandsReleased` (both hands seen non-pinching) **or** 400 ms have
  elapsed since the freeze — the grace period prevents a continuously-held
  pinch from deadlocking string creation.
- **Hand disappearance:** the pre-switch loop watches slotted hands; after
  150 ms of continuous absence `handleHandDisplacement` freezes the string at
  the last valid index tips (`lastIndexTips`). `handDisappearTimers` is cleared
  everywhere `handSlots` is cleared so stale timers can't fire phantom freezes.

### 3.2 Pluck detection (`trackFingertips` + `checkPluck`)

Runs in STRETCHING and FROZEN for every fingertip of every **non-pinching**
hand (tips 4, 8, 12, 16, 20). Per-fingertip previous positions are keyed
`"${handId}:${tipId}"`.

Three triggers per string (first match wins; one pluck per frame max):

1. **Crossed** — the prev→tip segment properly intersects the string segment
   **and** `speedPxPerSec > 50`. The speed floor prevents MediaPipe jitter on a
   fingertip resting on the string from re-plucking every cooldown.
2. **Near** — fingertip within 18 px of the string segment and moving
   `> 80 px/s`.
3. **Tapped** — fingertip was >30 px away and is now <16 px: a slow press/dab
   still sounds the string.

On a hit: `effSpeed = tapped ? max(speed, 700) : speed`; then

- `volume = clamp(effSpeed / 2500, 0.15, 1)`
- `brightness = clamp(0.6 + effSpeed / 3500, 0.6, 1.5)`
- `pan = clamp((tip.x / canvasWidth) * 2 − 1, −1, 1)` — hit position pans the
  note in the worklet path (see §4.3 for the fallback caveat)
- `onPluck` fires with `stringId`, `noteIndex`, `frequency`, `noteName`,
  `effSpeed`, `volume`, `brightness`, `pan`, `hitPoint`, `timestamp`.
- Per-string cooldown: `store.setCooldownUntil(id, now + 140)` — read back
  live via `getCooldownUntil` so two fingers can't double-fire the same string
  in one frame.

`dt` for speed is clamped to `[0.008, 0.05]` s so tab-switch gaps can't
produce absurd velocities.

### 3.3 String store (`src/state/stringStore.ts`)

`Map`-backed, insertion-ordered, max 12 strings with FIFO eviction. Records:
`id` (`s<n>`), `p1`/`p2` (canvas px, p1 = pinky-end, p2 = index-end),
`noteIndex`, `frequency`, `noteName`, `createdAt`, `pluckCooldownUntil`.
`setListeners(onRemove, onClearAll)` forwards every removal path — delete,
undo, FIFO eviction, clear — to the engine's `onStringDeleted`/`onCleared`,
which retire render effects and fix HUD counts. `clearStrings` also resets
`nextId` (safe: effects are cleared via `onClearAll` first).

### 3.4 Demo mode (`src/ui/demoMode.ts`)

When the camera is unavailable, `DemoMode` synthesizes the same
`hands`/`fingertips` arrays from pointer events and calls
`engine.update` once per frame from `demoMode.tick(now)`:

- Each active pointer becomes a "hand". `pinch = (pointers ≥ 2) && moved`,
  where `moved` latches after >6 px of drag — so resting touches arm the
  engine and a single pointer can never pinch (it plucks freely).
- Each pointer emits 3 fingertips (tip ids 8, 12, 16) at its position.
- Two moved pointers → pinch → stretch → release one → freeze: same state
  machine, same sounds.
- `pointerdown/move/up/cancel/leave` are attached on `enable()` and fully
  removed on `disable()`; `setPointerCapture` is attempted (failure is
  non-fatal for synthetic/mouse events). Pointer coords are converted from
  client to canvas backing pixels.
- `enableDemoMode()` clears all strings/effects/HUD count (no leaking between
  camera and demo modes), hides the Record button, disables tracker-driven
  detection, and releases camera + tracker.

---

## 4. Audio pipeline

### 4.1 Scale (`src/audio/scale.ts`)

Pentatonic-ish set `[0, 2, 3, 7, 8]` semitones = **C, D, Eb, G, Ab** cycling
across octaves from MIDI 36 (C2) — exactly 24 notes ending at G6. Frequencies
are `440 × 2^((midi−69)/12)`. `noteIndex % 5` is the scale-degree index used
for string accent colors; `midi % 12 === 0` marks octave anchors on the strip.

### 4.2 Engine graph (`src/audio/audioEngine.ts`)

```
voice node ──► dryGain (0.8) ──┐
            └─► reverbSend (0.35) ─► ConvolverNode ─► reverbWet (0.5) ─┤
                                                                    ▼
                                              sumBus (1.0) ─► DynamicsCompressor
                                              (−24 dB thr, 12 knee, 4:1,
                                               3 ms atk, 250 ms rel)
                                                                    │
                                              masterGain (0.8) ──► destination
                                                                    │
                                              MediaStreamAudioDestinationNode
                                              (created lazily for recording)
```

- `AudioContext` is constructed with `{sampleRate: 44100}` inside try/catch —
  browsers that reject the option fall back to default construction, and all
  buffers/IR are rendered at `audioContext.sampleRate` so pitch is always
  correct.
- **Reverb IR:** procedural 2.2 s mono impulse — exponentially decaying noise
  (τ = 0.4 s) + 4 early taps (5/12/21/33 ms), peak-normalized to 0.5.
- **Polyphony:** 16 voices, oldest stolen on overflow (`stealVoice` sends
  `noteOff` to worklet voices, `stop()` to buffer voices).
- **Mute:** `setMuted(true)` stops all voices immediately.
- **Suspend:** `suspend()` stops voices then suspends the context (used by
  `stopApp`); `resume()` also lazily initializes the worklet.
- Singleton via `getAudioEngine()`; `main.ts` wraps it in `ensureAudioEngine()`.

### 4.3 Voice paths

**Worklet (preferred):** `karplus-processor.js` is loaded via
`audioWorklet.addModule(new URL('./karplus-processor.js', import.meta.url))` —
plain JS (TypeScript syntax would make `addModule` throw). The processor keeps
per-voice Karplus-Strong state (delay line, all-pass fractional delay,
loop filter, equal-power pan) and posts `voiceDone` when a voice's RMS drops
below 1e-4; the engine deletes + disconnects the node so `activeVoiceCount`
stays truthful. Node options: `numberOfOutputs: 1, outputChannelCount: [2]`
(stereo into a mono-output node). `noteOn` carries
`{voiceId, frequency, velocity, brightness, pan}`; `noteOff`/`clear` are used
by voice stealing and `stopAllVoices`.

**Buffer fallback:** all 24 notes are pre-rendered at engine construction via
`renderKarplusStrong` (2 s, velocity 1.0, brightness 1.0). Each `playNote`
plays the buffer through a per-voice `GainNode` at `sqrt(max(0.05, vel))`.
**Caveat:** in fallback mode `pan` and `brightness` are ignored (buffers are
mono, centered, fixed brightness) — only velocity affects loudness.

### 4.4 Karplus-Strong synthesis (`src/audio/karplusStrong.ts`)

Pure function, no Web Audio: delay line `N = max(8, floor(sr/freq))`,
fractional part via all-pass `C = (1−frac)/(1+frac)`, loop filter
`coeff = clamp(0.5 + (brightness−0.6)·(0.4/0.9), 0.1, 0.95)` (0.6→0.50 dark,
1.5→0.90 bright), white-noise excitation scaled by velocity, output envelope
`exp(−t/decayTime)` with `decayTime = 0.10 + (brightness−0.6)·(0.12/0.9)`
(0.10–0.22 s) + 5 ms attack ramp, peak-normalized to ≤ 0.9. The worklet uses
the same algorithm but runs continuously with an RMS-based voice lifetime
instead of a fixed envelope.

### 4.5 Recording tap

`audioDestinationStream` lazily creates a `MediaStreamAudioDestinationNode`
hanging off `masterGain` — recordings capture the final mastered mix, not the
raw voices.

---

## 5. Rendering pipeline

`src/render/renderer.ts` — `Renderer.render(now, lastEvent)` draws layers in
order every frame:

1. **Camera frame** — `drawCameraFrame` (§5.1). Skipped until
   `readyState >= 2 && currentTime > 0`.
2. **Tracking + gestures** (camera mode only): rebuild cover-fit mapping from
   live video dimensions → `tracker.setMapping` → throttled
   `detectIfNewFrame` (`detectionIntervalMs`: 0 desktop, 33 ms mobile, 66 ms
   when perf-degraded) → collect `hands` (id, pinch, index tip) + `fingertips`
   (all 5 tips × 2 hands) + pinch ratios → hover detection (first fingertip
   within 18 px of any string sets a glint point) →
   `engine.update(hands, fingertips, now)`.
3. **Fixed strings** — `StringRenderer.drawFixedStrings` (§5.2).
4. **Sparkles + hover glint** — shared `ParticlePool(400)` (string shimmer +
   pluck starbursts); `updateSparkles(dt)` / `drawSparkles` / `drawHoverGlint`.
5. **Active string** — `engine.activeStretch` → dashed amber beam (§5.2);
   `ParticlePool(600)` for sparks (`update(dt)`/`draw`).
6. **Hand skeletons** — `HandOverlay.draw` (§5.4).
7. **Bloom** — `Bloom.capture` + `composite` at alpha 0.4, skipped entirely
   when `bloomEnabled === false` (always off on mobile and under perf-guard
   low; `ctx.filter = blur()` is extremely slow on mobile GPUs).
8. **Telemetry** — throttled HUD update + `[data-strings]`/`[data-event]`
   DOM text (those nodes don't exist in current markup — guarded nulls).
9. **FPS** — rolling 1 s window → `getFps()` → `perfGuard.tick`.

`dt` is clamped to ≤ 0.1 s so visibility pauses can't teleport particles.

### 5.1 Camera grade (`src/render/cameraGrade.ts`)

- Mirrored via `translate(canvasW,0); scale(-1,1)`.
- Full mode: `ctx.filter = saturate(0.98) contrast(1.05) brightness(B)
  hue-rotate(-2deg)` where `B` is the live Brightness slider (0.7–1.3,
  default 1.0), then radial vignette (clear center → 12 % dark edge),
  soft-light blue tint, and animated film grain (reused 128² noise buffer,
  `overlay` at α 0.02, reseeded per frame — no allocation).
- **Lite mode** (`setCameraGradeLite`, on for mobile/perf-low): plain mirrored
  `drawImage` — skips filter, vignette, tint, grain.

### 5.2 Strings (`src/render/stringRenderer.ts`)

Each fixed string's color comes from its **scale degree** (`noteIndex % 5`):

| degree | note | accent |
|--------|------|--------|
| 0 | C  | `#22d3ee` cyan |
| 1 | D  | `#38bdf8` sky |
| 2 | Eb | `#a78bfa` violet |
| 3 | G  | `#fbbf24` amber |
| 4 | Ab | `#fb7185` rose |

Draw passes per string: wide accent glow (16 px, α .15, `lighter`) → mid glow
(9 px, α .5) → 1.5 px white-hot core; endpoint orbs (accent glow + white core);
note label (`11px IBM Plex Mono`, dark plate + additive text, position clamped
on-canvas); shimmer sparkles (8/string, 4 in lite; spawned on a
`600/count` ms interval — the old per-frame spawn was ~10× too dense; drift is
perpendicular with **zero gravity** so dust hovers); hover glint (white
crosshair at nearest point within 18 px).

**Pluck effects** per string id: 80 ms white flash; 400 ms standing-wave wobble
(`sin(2π·14Hz·t)·amp·(1−t)`, amplitude clamped 8–16 px, rendered as a sagging
quadratic Bezier); two expanding rings at the hit point (white shockwave to
140 px/340 ms, accent pulse to 42 px/220 ms); 18–30 starburst particles
(10–15 lite) colored accent/`#ffd48a`/white. Effects expire after 450 ms and
are retired early when the string is deleted.

**Active stretch string:** dashed `#fbbf24` line + breathing sag Bezier
(7 % of length ± 2.5 %) + amber glow + white core + fingertip dots — visually
distinct from all fixed strings.

### 5.3 Bloom (`src/render/bloom.ts`)

Bright-parts-only pass (`drawFixedBright` = white cores/orbs,
`hands.drawBright` = joints + pinch arc) drawn into a 0.5× offscreen, blurred
12 px CSS via `ctx.filter`, composited `lighter` at α 0.4. Offscreen size is
`width × height × dpr × 0.5`, capped by `bloomDprFactor` (perf guard) and a
mobile DPR cap of 2.

### 5.4 Hands (`src/render/handOverlay.ts`)

- Bones: tapered quads along `HAND_CONNECTIONS`, width by landmark role
  (wrist 2.5 → tip 1.6 px), solid color + center stroke.
- Joints: dark `#050711` outline + lime `#22c55e` core.
- Fingertip trails: 10-sample ring buffers per (handId, tip), additive fade.
- Pinch feedback: white outer + pink inner quadratic arc between thumb(4) and
  index(8), plus a pulsing ring at their midpoint.
- Colors come from the theme (`primary`/`secondary`/`pinch`); non-pinching
  hands draw red by default.

### 5.5 Particles (`src/render/particles.ts`)

Fixed-capacity pool (600) over parallel typed arrays — zero per-frame
allocation. `spawn` drops particles at the cap; `update(dt)` integrates
velocity + gravity (450 px/s² × per-particle `gravityScale`; shimmer dust
passes 0) and recycles on life expiry; `draw` uses `lighter` blending with
life-proportional alpha. `setMaxParticles` lowers the effective cap for the
perf guard without shrinking the allocation.

---

## 6. Performance system

`src/render/perfGuard.ts`:

- Quality tiers `high/medium/low` with profiles: particle cap 600/300/150,
  bloom DPR factor 1.0/0.5/0.35, trail-length multiplier (note: trail length
  is exposed via `getTrailLength()` but **not currently consumed** by
  HandOverlay — trails are fixed at 10 samples).
- Desktop: degrade a step when FPS < 45 for 2 s; recover a step when > 55 for
  2 s. Mobile (`innerWidth < 768`): < 30 fps for 1.5 s / > 45 for 1.5 s.
- Degradation is **gradual** — one tier per hysteresis window, never jumping
  straight to low.
- `onChange` in main.ts applies: particle cap, bloom DPR factor, lite mode +
  bloom on/off, camera-grade lite, detection interval (33/66 ms mobile), DPR
  cap (1.0 on low), then `applySize()`.
- `guardVisibility` pauses the loop while `document.hidden` (the step still
  reschedules itself but returns early) and `setVisibilityResume` kicks a
  fresh schedule on return.

Mobile-specific costs already baked in: DPR ≤ 1.5, bloom disabled, lite camera
grade, lite strings (4 sparkles/string, 180-particle sparkle cap, smaller
starbursts), detection throttling.

---

## 7. UI / UX

### 7.1 DOM structure (app view)

```
#app[data-view="app"]  (position:fixed; inset:0; 100dvw/100dvh)
├─ canvas#main-canvas          z-index 0, absolute inset 0
├─ video#webcam.video-hidden   2×2 px, still decoded
├─ header.top-bar              perf pill │ badge │ Home/?/record
├─ div.bottom                  live-tracking │ scale-strip │ dock
├─ #onboarding-container       modal overlay
└─ #error-banner               startup errors + action buttons
```

`#app[data-view="app"]` being `position:fixed` with a definite height is what
makes `canvas { height:100% }` resolve — previously the canvas collapsed to a
strip because `#app` only had `min-height`.

### 7.2 Top bar

- **Perf pill** (`#perf-pill.perf-pill`): two forms — a compact one-liner
  `"60 fps · 9 ms · 2 hands · 1 str · GPU"` (`.perf-compact`, the only visible
  telemetry ≤768 px) and the full detail row (fps / inf / hands / pts / str /
  audio / cam / trk / rdy), desktop-only via CSS.
- **Badge**: pulsing status dot + "HoloHarp — Spatial Strings".
- **Buttons**: `← Home` (stopApp), `?` (reopen onboarding), record indicator
  (hidden until recording; red pulsing dot + `m:ss` timer).

### 7.3 Bottom stack

- **Live tracking panel**: header `"live tracking · <stats>"` toggles a
  collapsible list (collapsed by default on <768 px). Max 6 events, newest
  first, types `› pluck` / `› string` / `› pinch`. Stats line shows
  `fps / hands / points / strings`.
- **Scale strip**: 24 buttons (C2–G6), each showing name + frequency (freq
  hidden on mobile). Octave anchors (`midi % 12 === 0`) get `.scale-degree`
  styling — every note is a scale tone, so pitch-class highlighting was
  meaningless. Clicking/Enter/Space plays the note at velocity 1, brightness
  1, pan 0 and flashes the cell `.active` for 250 ms. `setActive` is also
  driven by plucks, demo keys, and strip taps.
- **Dock** (`Controls`): Mute, Reverb slider, Brightness slider, Pinch
  sensitivity slider, Clear, Undo, HUD, Theme, Full, Record, Help — all
  `dock-btn`/`dock-slider` with aria-labels; mobile labels shortened
  ("Mute" not "Mute (Space)"), ≥44 px touch targets, horizontal scroll on
  narrow screens.

### 7.4 Controls reference

| Input | Action |
|---|---|
| Space | Mute/unmute (stops all voices; label syncs) |
| R | Clear all strings |
| U | Undo last string |
| H | Toggle HUD visibility |
| 1 / 2 / 3 | Cycle theme cyan→amber→violet (camera mode); play notes 1–3 (demo mode) |
| 4–8 | Play notes 4–8 (demo mode only) |
| F / f | Toggle fullscreen (`#app`; failures swallowed) |
| Auto-repeat | Ignored (`e.repeat` guard — no strobing) |

Shortcuts only fire while `view === 'app'`. Buttons mirror every shortcut.

### 7.5 Onboarding (`src/ui/onboarding.ts`)

3-step modal (Show both hands → Pinch both → Pull apart to stretch), inline
SVG hand diagram on step 2, Skip / Next / Start buttons, `role="dialog"` +
`aria-modal`, focus moved to first button on open. Shown by
`showIfNeeded()` unless `localStorage['holoharp:onboarding-dismissed']='1'`;
`dismiss()` persists the flag; auto-dismisses on first `onStringCreated`;
`reopen()` (Help button / `?`) clears the flag and resets to step 0. Starts
`hidden` so dismissed users never see a flash. localStorage access is
try/catch wrapped (private mode).

### 7.6 Themes (`src/ui/theme.ts` + CSS vars)

`cyan` / `amber` / `violet`, persisted in `localStorage['holoharp:theme']`
(default cyan). `data-theme` on `<html>` drives CSS variables;
`themeColors()` feeds canvas layers — accent → string ring fallback,
primary/secondary/pinch → hand bone/joint/pinch colors, warm/cool available.
**Note:** string note accents are fixed per scale degree and do not change
with theme (only the pinch-ring fallback `RING_COLOR` and hand colors do).

### 7.7 Recorder (`src/ui/recorder.ts`)

- `canvas.captureStream(60)` video + audio tracks from
  `audioDestinationStream` → mixed `MediaStream`.
- Codec negotiation: `video/webm;codecs=vp9` → `vp8` → `video/mp4`
  (Safari/iOS); error state if none.
- `MediaRecorder.start(500)` (500 ms slices), 1 s status tick → the Record
  button shows `m:ss` via `formatElapsed`, red pulsing indicator + timer.
- On stop: `processing` state → `finalizeBlob` → object URL → status `idle`
  with `blobUrl` → main.ts calls `downloadClip()` which saves
  `holoharp-clip-<timestamp>.webm|.mp4` (extension matches negotiated mime).
- The Record button is visible up-front in camera mode
  (`setRecordVisible(!demo)`); demo mode hides it via `onEnabled`.
- `dispose()` revokes the object URL and clears the timer (called by stopApp).

### 7.8 Error surfaces

`showError` renders into `#error-banner`: title + message + up to two action
buttons. Used for: insecure context, camera failure (→ demo), tracker failure
(→ demo), readyState stall (→ retry/demo), missing canvas context.
`camera-error`/`startup-error` CSS classes style them.

---

## 8. File map

| File | Role |
|---|---|
| `index.html` | Shell: `#app` mount point, module script, viewport-fit meta |
| `src/main.ts` | Orchestrator: views, lifecycle, render loop, keyboard, wiring |
| `src/camera.ts` | getUserMedia constraints/fallbacks, iOS play() recovery |
| `src/audio/scale.ts` | 24-note scale generation (C2–G6, C D Eb G Ab) |
| `src/audio/karplusStrong.ts` | Pure KS buffer renderer (fallback voices) |
| `src/audio/karplus-processor.js` | AudioWorklet KS voices (plain JS for addModule) |
| `src/audio/audioEngine.ts` | Web Audio graph, voice management, reverb, mute, record tap |
| `src/tracking/coordinateMapper.ts` | Cover-fit mapping + mirrored landmark→canvas projection |
| `src/tracking/handTracker.ts` | MediaPipe wrapper: WASM/model load, GPU→CPU fallback, inference timing |
| `src/tracking/handIdentity.ts` | Stable hand-ID matcher (allocation-free) |
| `src/tracking/pinch.ts` | Pinch ratio + hysteresis thresholds |
| `src/gestures/stringCreation.ts` | IDLE→ARMED→STRETCHING→FROZEN state machine + pluck detection |
| `src/state/stringStore.ts` | String records, FIFO cap 12, removal listeners, cooldowns |
| `src/render/renderer.ts` | Frame orchestration, layer order, FPS, telemetry feed |
| `src/render/cameraGrade.ts` | Mirrored video draw + grade/vignette/tint/grain (+lite) |
| `src/render/stringRenderer.ts` | String visuals, note accents, pluck FX, sparkles, active beam |
| `src/render/handOverlay.ts` | Bones/joints/trails/pinch arc (+bloom-bright pass) |
| `src/render/particles.ts` | Fixed-cap additive particle pool |
| `src/render/bloom.ts` | 0.5× offscreen bright-pass blur composite |
| `src/render/perfGuard.ts` | FPS-driven quality tiers + visibility pause |
| `src/render/telemetry.ts` | Snapshot types + event formatters |
| `src/ui/hud.ts` | Perf pill, live-tracking panel, audio/cam/trk status |
| `src/ui/controls.ts` | Dock: mute, sliders, clear/undo/HUD/theme/full/record/help |
| `src/ui/scaleStrip.ts` | 24-note strip, octave anchors, tap-to-play, active flash |
| `src/ui/onboarding.ts` | 3-step modal, persistence, focus management |
| `src/ui/demoMode.ts` | Pointer→hand synthesis for camera-less play |
| `src/ui/recorder.ts` | canvas+audio capture → WebM/MP4 download |
| `src/ui/theme.ts` | Theme list, palettes, localStorage persistence |
| `src/landing/landing.ts` | Landing page HTML + button wiring + ambient preview host |
| `src/landing/ambientPreview.ts` | Hero canvas animation (strings + particles) |
| `src/styles/theme.css` | Tokens, app-shell layout, mobile `[data-view="app"]` rules |
| `src/styles/ui.css` | HUD/dock/strip/modal/record styles + mobile breakpoints |
| `src/styles/landing.css` | Landing editorial styles |
| `tests/**` | 13 Vitest files / 99 tests (node env, DOM mocked) |

## 9. Known limitations (verified against code)

- **AudioBuffer fallback ignores `pan` and `brightness`** — only the worklet
  path applies them. Fallback still sounds correct, just centered/fixed-tone.
- **Pinch slider is a no-op in demo mode** — there is no `HandTracker` to
  receive `setPinchThresholds` (demo pinch is synthetic).
- **`PerfGuard.getTrailLength()` is unused** — hand trails are a fixed 10
  samples regardless of quality tier.
- **Recording is camera-mode only** — the button is hidden in demo mode (the
  canvas still renders there, but the feature is intentionally gated).
- **`Renderer.eventNode` is a dead write** — it queries `[data-event]`, which
  doesn't exist in `APP_HTML`/HUD markup, so `lastEvent` text is never
  displayed (the write is null-guarded). `[data-strings]` *does* exist inside
  the perf pill, so `stringsNode` works — `Renderer.render` and
  `HUD.setStringsCount` both write the same node each frame with the same
  value (redundant but harmless).
- **`HandTracker.setPinchSlider`** (per-hand thresholds) is implemented but
  never called.
- **Scale-strip "scale-degree" class** marks octave anchors (C of each
  octave), not the five pitch classes — intentional, since all 24 notes are
  scale tones.
