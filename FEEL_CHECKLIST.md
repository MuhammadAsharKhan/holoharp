# FEEL_CHECKLIST — 10 hand tests

Run the app (`npm run dev`, open the printed URL, Launch or Demo Mode).
Add `?debug=1` to the URL for the feel panel where noted. Judge by what you
see/hear — latency numbers are in the panel, not guesses.

1. **Baseline pluck.** Sweep a fingertip across a harp string.
   *Expect:* a note plays once per crossing — no double-trigger, no silent pass.

2. **Volume follows speed.** Flick the same string slowly, then fast.
   *Expect:* slow = quiet, fast = loud; never silent at a real flick.

3. **Brightness follows speed.** Repeat test 2 and listen to tone.
   *Expect:* fast flicks sound brighter/thinner, slow ones warmer/darker.

4. **String creation.** Show both hands, pinch thumb+index on each, pull apart,
   release one pinch.
   *Expect:* a string freezes between the release-history points and its note
   matches the span (long = low, short = high); a soft commit tone plays.

5. **Too-short rejection.** Pinch both hands very close together and release.
   *Expect:* no string is created; the preview showed "too short" while stretching.

6. **Re-pinch cooldown.** Immediately after creating a string, pinch both hands
   again without fully opening them.
   *Expect:* after ~400 ms grace a new stretch starts; before that it does not
   flicker into a new string.

7. **Hold-to-delete.** Pinch one hand and hold it on a string for ~0.6 s.
   *Expect:* a progress ring fills and the string is deleted; HUD string count drops.

8. **Undo / Clear / FIFO.** Create strings until 12 exist, then create one more.
   *Expect:* the oldest string is evicted (FIFO); `U` removes the newest, `R`
   clears all, and pluck effects on removed strings disappear.

9. **Debug panel live tuning (?debug=1).** Open `/?debug=1`, drag
   `PLUCK_TAP_NEAR_DISTANCE` larger, then tap a string gently.
   *Expect:* taps register from farther away immediately — no reload needed.
   Check the telemetry block shows detection ms, camera frame age, and audio
   base/output latency (audio shows `—` until first sound gesture).
   Click "copy as JSON" and paste — *expect:* valid JSON with every feel key.

10. **Latency sanity.** With `?debug=1`, play a string and watch `det`,
    `frame`, `base`, `out`.
    *Expect:* detection is single-digit-to-low-tens of ms on desktop GPU,
    frame age stays near one camera frame interval (~33 ms at 30 fps), and
    `outputLatency` is larger than `baseLatency` on most systems. If detection
    sits above ~50 ms sustained or frame age keeps growing, file it — that is
    the signal for moving detection to a Web Worker.
