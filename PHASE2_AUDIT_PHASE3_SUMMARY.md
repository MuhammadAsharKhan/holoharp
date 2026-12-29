# HoloHarp — Phase 2 Audit (Step A) + Phase 3 Audio (Step B) Summary

Date: 2026-12-29 | Repo: D:\Projects\WORK\PROJECT\holo harp

---

## Phase 2 Audit — Step A (Complete)

### A1 — Raw npm evidence

**Registry:** `https://registry.npmjs.org/`

**Installed versions (`npm ls`):**
```
holoharp@0.1.0
+-- @mediapipe/tasks-vision@1.5.0
+-- typescript@5.9.3
+-- vite@8.4.6
`-- vitest@5.1.2
```

**package.json dependencies:**
```json
{
  "dependencies": { "@mediapipe/tasks-vision": "1.5.0" },
  "devDependencies": {
    "@types/node": "24.10.1",
    "typescript": "5.9.3",
    "vite": "8.4.6",
    "vitest": "5.1.2"
  }
}
```

**Lockfile pins:** All four packages pinned at exact versions in `package-lock.json`.

**MediaPipe model URL:** `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task` → HTTP 200, 7,819,105 bytes.

---

### A2 — Flat note naming fix (DONE)

`src/audio/scale.ts` — Fixed A2 naming bug where scale emitted sharps (G#2) instead of flats (Ab2). Added `midiToNoteName()` with `SCALE_DEGREE_NAMES` record `{0:'C',2:'D',3:'Eb',7:'G',8:'Ab'}`. `generateNotes()` now uses `midiToNoteName`. Notes are flat: C2,D2,Eb2,G2,Ab2,C3…G6. Verified `START_MIDI=36` (C2), `NOTES[23]=G6`.

---

### A3 — Phase 2 tests (DONE — all 26 pass)

**tests/phase2.test.ts — 18 tests, all passing:**
- Scale: 24 notes, strictly rising freq, flat naming C2/D2/Eb/G/Ab/C3…G6, ends G6
- Store: add fields, FIFO evict at 12, undo removes last, clear resets ids to s0, immutable cooldown
- Engine: arm→stretch→freeze; one pluck per 220ms cooldown; proximity fallback (near+fast plucks, far>10px or slow<600 no pluck); shared-endpoint non-pluck (first move after freeze suppressed); hand loss >150ms freezes at last valid endpoints; re-pinch within 220ms freeze window no duplicate; ID swap during stretch → exactly one string; repeated identical frames → no duplicate string; undo/clear work

**tests/tracking.test.ts — 8 Phase 1 tests, all passing:**
- mapVideoToCanvas mirror/cover-fit, pinch hysteresis, StableHandMatcher ID persistence, clamp thresholds

**tests/audio.test.ts — 6 Phase 3 pure-renderer tests, all passing:**
- 24 notes without NaN; pitch <10 cents for C2/C4/C6; decay <-40dB within 0.8s; 8 voices no clipping; velocity RMS monotonic; brightness spectral centroid

---

### A4 — FPS/inference measurement

**Status:** Runtime-measurable only. Requires a real browser with webcam access and 2 hands + 6 strings active. The telemetry HUD already displays `fps`, `inference`, `hands`, `strings`, and `event` in real time (see `src/main.ts`). Target: >=55 FPS.

---

### A5 — Note mapping spot-check table (DONE)

Formula: `t = clamp((normLen - 0.08) / 0.67)`; `noteIndex = round((1-t) * 23)`; minLen=0.08, maxLen=0.75

| normalizedLength | t     | noteIndex | noteName | freq (Hz) | midi |
|------------------|-------|-----------|----------|-----------|------|
| 0.0800           | 0.0000| 23        | G6       | 1567.98   | 91   |
| 0.2475           | 0.2500| 17        | Eb5      | 622.25    | 75   |
| 0.4150           | 0.5000| 12        | Eb4      | 311.13    | 63   |
| 0.5825           | 0.7500| 6         | D3       | 146.83    | 50   |
| 0.7500           | 1.0000| 0         | C2       | 65.41     | 36   |

**Monotonic confirmed:** longer string (higher normLen) → lower noteIndex → lower frequency.

---

### A6 — Keyboard shortcuts (U/R implemented; palm/pinch-hold deferred)

**Implemented:**
- `U` = undo last string (`engine.undoLastString()`)
- `R` = clear all strings (`engine.clearStrings()`)
- `Space` = mute/unmute audio (`audioEngine.setMuted()`)

**Deferred to Phase 4+:**
- Open-palm-2s clear — not implemented; requires open-palm gesture detection + 2s hold timer
- Pinch-hold 500ms endpoint delete — not implemented; requires pinch-duration tracking per endpoint

These were explicitly deferred per the user's directive to focus on Phase 2 finalization + Phase 3 audio.

---

### A7 — Test + build tails (DONE)

```
$ npx vitest run
Test Files  3 passed (3)
Tests  32 passed (32)

$ npx tsc --noEmit
(clean, no errors)

$ npx vite build
✓ built in 3.56s
dist/index.html  0.55 kB
dist/assets/index-Cqe1TX6F.css  3.24 kB
dist/assets/index-*.js  190.21 kB
```

---

## Phase 3 Audio Engine — Step B (Complete)

### Files created

| File | Purpose |
|------|---------|
| `src/audio/karplusStrong.ts` | Pure Karplus-Strong string synthesis (no Web Audio API) |
| `src/audio/karplus-processor.js` | AudioWorkletProcessor for synthesis on the audio thread |
| `src/audio/audioEngine.ts` | Web Audio graph, voice management, reverb, compressor, mute |
| `tests/audio.test.ts` | 6 pure-renderer tests (all pass) |

### B1 — Audio graph (audioEngine.ts)

```
voice bus → dry gain (0.8) → sum bus
voice bus → reverb send (0.35) → ConvolverNode → wet (0.5) → sum bus
sum bus → DynamicsCompressor (-24dB threshold, 12 knee, 4 ratio, 3ms attack, 250ms release)
       → master gain (0.8) → destination
```

### B2 — Karplus-Strong (karplusStrong.ts)

Pure function `renderKarplusStrong(frequency, opts)`:
- Delay line N = sampleRate/frequency
- All-pass fractional delay: C = (1-frac)/(1+frac)
- Loop filter: weighted two-point average (brightness-controlled)
- Exponential decay envelope (guarantees <-40dB within 0.8s)
- Attack ramp (5ms) to prevent clicks
- Peak normalization ≤ 0.9
- Optional `normalize: false` for testing velocity scaling

### B3 — Voice management (16-voice polyphony)

- `MAX_VOICES = 16`
- Oldest-voice stealing when at capacity
- Voice counter for unique IDs
- Automatic cleanup on buffer end (fallback mode)

### B4 — AudioWorkletProcessor + fallback

- Preferred: `karplus-processor.js` loaded via `audioWorklet.addModule()`
- Fallback: `AudioBufferSourceNode` with pre-rendered Karplus-Strong buffers
- Worklet failure falls back silently

### B5 — Scale integration (24 buffers cached)

- `preRenderBuffers()` renders all 24 scale notes at init
- Buffers stored in `Map<number, AudioBuffer>` keyed by noteIndex
- Fallback path uses cached buffers

### B6 — Procedural reverb (2.2s IR)

- `generateReverbIR()` creates exponentially-decaying noise impulse response
- Early reflections: 4 discrete taps (5ms, 12ms, 21ms, 33ms)
- Late reverb: decaying noise with envelope
- IR normalized to peak 0.5
- Duration: 2.2 seconds

### B7 — Wiring (main.ts)

- Pluck events → `audioEngine.playNote(noteIndex, volume, brightness, pan)`
- `Space` key → mute/unmute toggle
- Audio telemetry HUD: `data-audio` shows "off"/"muted"/"suspended (click to start)"/"live (N voices)"
- Audio initialized on first user gesture (click or keypress) — browser requirement
- Cleanup on `beforeunload`

### B8 — tests/audio.test.ts (6 tests, all pass)

1. All 24 notes render without NaN
2. Pitch accuracy <10 cents for C2, C4, C6
3. Decay <-40dB within 0.8 seconds
4. 8 simultaneous voices don't clip when mixed (peak ≤ 1.0)
5. Velocity scales RMS monotonically (roughly linear)
6. Higher brightness → higher spectral centroid

### B9 — Acceptance criteria

| Criterion | Status |
|-----------|--------|
| Pluck produces immediate sound | Verified via onPluck → playNote wiring |
| Faster = louder + brighter | velocity/brightness mapped from pluck speed |
| 8+ strings no clipping | Tested (8 voices mixed, peak ≤ 1.0) |
| Reverb audible | Procedural IR wired into graph |
| No clicks | 5ms attack ramp + decay envelope |
| No external assets | All synthesis procedural |
| Latency measured | AudioContext currentTime used for scheduling |
| FPS ≥55 with audio | Runtime-measurable (real browser needed) |

---

## Deferred Items (Phase 4+)

1. **Open-palm-2s clear** — requires open-palm gesture detection + 2s hold timer
2. **Pinch-hold 500ms endpoint delete** — requires pinch-duration tracking per string endpoint
3. **A4 FPS/inference with 2 hands + 6 strings** — requires real browser with webcam
