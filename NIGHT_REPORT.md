# HoloHarp night fix report

Branch: `night-fix` (created from `main` at `803b107`). No push, merge, or deploy.

## Phase 1: Broken things — done

Checked the code first; all six items were already fixed in `803b107` (included in this branch). Verified by reading the code and running the full suite:

1. **Skip/Start dead:** author `display:flex` overrode the native `hidden` attribute. Fixed with `.modal-overlay[hidden] { display: none !important; }`; real-DOM jsdom click tests cover both buttons.
2. **Flow:** launch click -> loading screen with Cancel -> camera permission -> tracker loading -> instrument. Buttons have listeners in each state. Landing call-to-action copy is rebuilt in Phase 5.
3. **Raw telemetry:** telemetry is debug-only (`?debug=1`); normal view has no raw list.
4. **Dark landing text:** landing styles are scoped and no longer inherit app colour tokens. Whole landing is rebuilt in Phase 5.
5. **Pre-made strings silent:** pluck detection now runs in every gesture state, including IDLE, and audio unlocks from the first tap/click. Covered by `tests/feelItems.test.ts`.
6. **Create/remove on mobile:** stretch can start from IDLE with pre-made strings on screen, pinch-hold delete works in IDLE, and both have tests with the 8-string harp present.

Checks run: `npm run typecheck` (0), `npm run test` (27 files, 213 tests passed), `npm run build` (0).

## Phase 2: Playing and making strings — done

Verified against the code and existing tests. One small fix: `STRING_LENGTH_MIN_SHORT_SIDES` changed from 0.16 to 0.15 to match the 15% minimum in the task.

- Index fingertip only (`PLUCK_ACTIVE_FINGERS = [8]`); one crossing = one note; resting and sliding are silent; sweep plays in crossing order (`tests/pluck.test.ts`).
- Faster movement gives higher volume and brightness through the soft curve (`tests/pluck.test.ts`).
- Stretch uses separate pinch on/off thresholds, 150 ms release, 400 ms hand-loss grace, 100 ms endpoint history, and the 15% minimum (`src/config/feel.ts`, `tests/stretchLifecycle.test.ts`, `tests/phase2.test.ts`).
- Ready 8-string harp fits portrait and landscape; strings stay in normalized space through resize/rotation/fullscreen (`src/state/harpLayout.ts`, `tests/ui/harpLayout.test.ts`, `tests/foundation.test.ts`).
- Pinch-hold delete is 600 ms; Undo, Clear, Undo clear, Reset harp and the 12-string limit notice are covered in `tests/feelItems.test.ts`.
- One Euro filter, detection only on new camera frames, and PerfGuard judging frame work time are covered in `tests/trackingPipeline.test.ts`, `tests/foundation.test.ts`, `tests/render/perfGuard.test.ts`.

Checks run: `npm run typecheck`, focused Phase 2 tests, `npm run test`, `npm run build` all exit 0.

## Phase 3: Sound — done

Verified against the code and existing tests; no audio code change was needed.

- Default scale is C major pentatonic, C3 to C6, with length-to-note mapping in the scale (`src/audio/scale.ts`, `tests/phase2.test.ts`).
- Shared Karplus-Strong core gives every note tuning within 5 cents, T60 about 3.5 s at C3 down to 1.2 s at C6, level-matched loudness, low-pass noise excitation (softer pluck is mellower), body resonance peaks and a decorrelated stereo reverb tail (`tests/audio.test.ts`).
- Retrigger, voice steal and mute fade over 10 ms; the limiter is a gentle high-threshold, 4 dB knee compressor (`tests/audio.test.ts`, `tests/audioEngine.test.ts`).
- AudioWorklet production load checked: `vite build` copies `karplus-core.js` and `karplus-processor.js` to `dist/audio/`. Served the built `dist` on localhost and opened it in headless Chromium with a fake camera; console logged `[HoloHarp] AudioWorklet ready: /audio/karplus-processor.js`, so the worklet path ran, not the fallback. The fallback uses the same shared core and is covered by `tests/audioEngine.test.ts`.

Checks run: `npm run typecheck`, full `npm run test`, `npm run build`, and production preview load in Chromium.

## Phase 4: Design system — done

- Replaced the old stylesheet with `src/styles/theme.css`: only `--black #000000`, `--white #FFFFFF`, `--grey-text #A6A6A6`, `--grey-line #333333` (plus the specified primary hover shade `#D9D9D9`). Spacing uses only 8/16/24/40/64/96 px; corners are 2px.
- Added Google Fonts: Bodoni Moda 500 for headings 32px and larger, Instrument Sans 400/500 for everything else. No monospace.
- Added the full button system: primary (52px high, 0 28px padding), secondary (1px grey-line border), text button (44x44 touch area), hover/pressed/focus-visible/disabled-loading states. Global `[hidden] { display: none !important; }` stops the shared hidden-button bug.
- Removed `src/ui/theme.ts`, the theme button, the `1/2/3` shortcuts, theme persistence, renderer theme colours, and per-note string colours. `tests/ui/themePersistence.test.ts` and the old colour assertions in `tests/scale.test.ts` were removed because those features were intentionally deleted.
- Rewrote drawing in monochrome: grayscale mirrored camera with one translucent black rectangle (about 40% brightness left), 1.5px white strings at 80%, 4px endpoint circles, 13px grey note names, dashed white stretch line, pluck flash/vibration settling over 600 ms, thin 35% white hand lines and an 8px white index dot. No glow, bloom, sparks, or coloured overlays.
- New visual tunables live in `src/config/feel.ts` (600 ms fade, 15% min length, string/hand/camera sizes and opacities).

Checks run: `npm run typecheck` (0), `npm run test` (26 files, 205 tests), `npm run build` (0).
