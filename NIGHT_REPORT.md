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
