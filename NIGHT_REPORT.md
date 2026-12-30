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
