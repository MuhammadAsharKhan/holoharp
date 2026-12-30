import type { StringRecord } from '../state/stringStore'
import { NOTES } from '../audio/scale'
import { StringStore } from '../state/stringStore'

/** String creation state machine.
 *  States: IDLE -> ARMED -> STRETCHING -> FROZEN.
 *  Tracks two pinching hands by slot (0 or 1), not by MediaPipe ID,
 *  so ID swaps during fast crossing cannot split/duplicate strings.
 */
export type StringCreationState = 'IDLE' | 'ARMED' | 'STRETCHING' | 'FROZEN'

export interface StringCreationEngineOptions {
  /** Called when a string is created (push to store + emit event). */
  onStringCreated?: (string: StringRecord) => void
  /** Called when a string is deleted. */
  onStringDeleted?: (id: string) => void
  /** Called when all strings are cleared. */
  onCleared?: () => void
  /** Called for pluck events. */
  onPluck?: (event: {
    stringId: string
    noteIndex: number
    frequency: number
    noteName: string
    speedPxPerSec: number
    volume: number
    brightness: number
    pan: number
    hitPoint: { x: number; y: number }
    timestamp: number
  }) => void
  /** Canvas width, for normalized length mapping. */
  canvasWidth: number
  /** Canvas height, for normalized length mapping. */
  canvasHeight: number
}

/** Engine that manages the string-creation state machine. */
export class StringCreationEngine {
  private state: StringCreationState = 'IDLE'
  private store = new StringStore()
  private handSlots = new Map<number, number>() // handId -> slot (0 or 1)
  private handDisappearTimers = new Map<number, number>() // handId -> time it disappeared
  // Keyed by "${handId}:${tipId}" so every fingertip (4,8,12,16,20) has its own
  // previous-position record for pluck detection.
  private fingerPrevPositions = new Map<string, { x: number; y: number; now: number }>()
  private lastIndexTips = new Map<number, { x: number; y: number }>() // handId -> last valid index tip
  private pluckSuppressFrames = 0 // suppress pluck detection for N frames after a freeze
  private frozenAt = 0
  private sawBothHandsReleased = false
  /** Cached endpoints of the currently stretching (active) string, canvas px. Null when not stretching. */
  private cachedStretch: { p0: { x: number; y: number }; p1: { x: number; y: number } } | null = null

  private options: StringCreationEngineOptions

  constructor(options: StringCreationEngineOptions) {
    this.options = options
    // Forward store removals (undo / clear / FIFO eviction) so render effects
    // and HUD counts stay in sync — these callbacks were previously dead.
    this.store.setListeners(
      (id) => this.options.onStringDeleted?.(id),
      () => this.options.onCleared?.(),
    )
  }

  /** Update canvas dimensions used for normalized length → note mapping.
   *  Called on resize so pitch stays correct after rotation/orientation changes. */
  setCanvasSize(width: number, height: number): void {
    this.options.canvasWidth = width
    this.options.canvasHeight = height
  }

  /** Number of fixed strings currently stored. */
  get stringCount(): number {
    return this.store.stringCount
  }

  /** All fixed strings (read-only). */
  get allStrings(): ReadonlyArray<StringRecord> {
    return this.store.allStrings
  }

  /** Current stretching (active) string endpoints in canvas px, or null when not stretching. */
  get activeStretch(): { p0: { x: number; y: number }; p1: { x: number; y: number } } | null {
    return this.cachedStretch
  }

  /** Undo the most recently created string. */
  undoLastString(): void {
    this.store.undoLastString()
  }

  /** Clear all fixed strings. */
  clearStrings(): void {
    this.store.clearStrings()
  }

  /** Call this each frame with detected hands and pinch states. */
  update(
    hands: Array<{ id: number; pinch: boolean; indexTip: { x: number; y: number } }>,
    fingertips: Array<{ id: number; tip: number; x: number; y: number; now: number }>,
    now: number,
  ): void {
    const pinchingHandIds: number[] = []
    const nonPinchingHandIds: number[] = []
    for (const h of hands) {
      if (h.pinch) {
        pinchingHandIds.push(h.id)
      } else {
        nonPinchingHandIds.push(h.id)
      }
    }

    // Track disappearance of hands that are currently in a slot.
    // A timer starts when the hand first vanishes and persists across frames;
    // it fires only after 150 ms of continuous absence.
    for (const handId of this.handSlots.keys()) {
      const stillPresent = hands.some(function (h) { return h.id === handId })
      if (!stillPresent) {
        if (!this.handDisappearTimers.has(handId)) {
          this.handDisappearTimers.set(handId, now)
        } else if (now - this.handDisappearTimers.get(handId)! > 150) {
          this.handleHandDisappearance(handId, hands, now)
          this.handDisappearTimers.delete(handId)
        }
      } else {
        this.handDisappearTimers.delete(handId)
      }
    }

    switch (this.state) {
      case 'IDLE': {
        // ARMED when both hands are visible and neither is pinching.
        if (hands.length >= 2 && nonPinchingHandIds.length >= 2) {
          // Reset hand slots
          this.handSlots.clear()
          this.handDisappearTimers.clear()
          this.fingerPrevPositions.clear()
          this.cachedStretch = null
          this.state = 'ARMED'
        }
        break
      }

      case 'ARMED': {
        // Both hands become pinching -> STRETCHING
        if (pinchingHandIds.length >= 2) {
          // Assign slots 0 and 1 to the two pinching hands
          const sorted = pinchingHandIds.slice().sort()
          const hand0Id = sorted[0]!
          const hand1Id = sorted[1]!
          this.handSlots.set(hand0Id, 0)
          this.handSlots.set(hand1Id, 1)

          // Capture initial endpoints
          const initial0 = this.getHandIndexTip(hand0Id, hands)
          const initial1 = this.getHandIndexTip(hand1Id, hands)

          this.state = 'STRETCHING'
          // No string created yet — endpoints will be updated each frame
        }
        break
      }

      case 'STRETCHING': {
        // The pre-switch disappearance loop may have promoted us to FROZEN.
        if (this.state !== 'STRETCHING') break

        // Update endpoints every frame from tracked hand slots
        const handIds = Array.from(this.handSlots.keys())
        const hand0Id = handIds[0]
        const hand1Id = handIds.find(function (k) { return k !== hand0Id })

        if (hand0Id === undefined || hand1Id === undefined) break

        const tip0 = this.getHandIndexTip(hand0Id, hands)
        const tip1 = this.getHandIndexTip(hand1Id, hands)
        if (!tip0 || !tip1) break

        // Publish the active (stretching) string endpoints for the renderer.
        this.cachedStretch = {
          p0: { x: tip0!.x, y: tip0!.y },
          p1: { x: tip1!.x, y: tip1!.y },
        }

        // Check for release: either hand releases pinch
        const hand0Pinching = hands.some(function (h) { return h.id === hand0Id && h.pinch })
        const hand1Pinching = hands.some(function (h) { return h.id === hand1Id && h.pinch })

        if (!hand0Pinching || !hand1Pinching) {
          // Either hand released -> FROZE string
          this.state = 'FROZEN'
          this.frozenAt = now
          this.sawBothHandsReleased = false
          this.cachedStretch = null
          this.handSlots.clear()
          this.handDisappearTimers.clear()
          this.lastIndexTips.clear()

          // Compute string from current endpoints
          const p0 = tip0!
          const p1 = tip1!
          const stringLength = Math.hypot(p1.x - p0.x, p1.y - p0.y)
          const palmDiag = Math.hypot(this.options.canvasWidth, this.options.canvasHeight)
          const normalizedLength = stringLength / palmDiag

          const _minLen = 0.08
          const _maxLen = 0.75
          const t = Math.max(0, Math.min(1, (normalizedLength - _minLen) / (_maxLen - _minLen)))
          const noteIndex = Math.round((1 - t) * (NOTES.length - 1))

          const freq = NOTES[noteIndex]!.freq
          const noteName = NOTES[noteIndex]!.name

          // Push to store
          const record = this.store.addString(p0, p1, noteIndex, freq, noteName)

          // Emit stringCreated event
          this.options.onStringCreated?.(record)

          // Suppress pluck detection for the first couple of frames after a
          // freeze so a fingertip resting on/sliding off the new endpoint does
          // not spuriously pluck the just-frozen string.
          this.pluckSuppressFrames = 2

          // Stay in FROZEN until the release cooldown elapses so fixed-string
          // pluck detection can run against the new string.
          break
        }

        // Track fingertip positions for pluck detection (also records last valid tips).
        this.trackFingertips(hands, fingertips, now)
        break
      }

      case 'FROZEN': {
        // Pluck detection stays active while frozen so strings can be played
        // at any time — no gesture is required to return to a playable state.
        this.trackFingertips(hands, fingertips, now)

        // Re-pinch with both hands to stretch a new string. Allowed once both
        // hands have been seen released, or after a short grace period so a
        // continuously-held pinch can never deadlock string creation.
        if (nonPinchingHandIds.length >= 2) {
          this.sawBothHandsReleased = true
        }
        const ready = this.sawBothHandsReleased || now - this.frozenAt > 400
        if (pinchingHandIds.length >= 2 && ready) {
          this.beginStretch(hands)
        }
        break
      }
    }
  }

  /** Handle hand disappearance during STRETCHING — freeze at last valid endpoints. */
  private handleHandDisappearance(
    disappearedHandId: number,
    hands: Array<{ id: number; pinch: boolean; indexTip: { x: number; y: number } }>,
    now: number,
  ): void {
    // Find the other hand still present
    const otherHand = hands.find(function (h) { return h.id !== disappearedHandId })
    if (!otherHand) return

    const disappearedTip = this.lastIndexTips.get(disappearedHandId)
    const otherTip = this.getHandIndexTip(otherHand.id, hands)
    if (!disappearedTip || !otherTip) return

    // Freeze string at last valid endpoints
    const p0 = disappearedTip
    const p1 = otherTip!
    const stringLength = Math.hypot(p1.x - p0.x, p1.y - p0.y)
    const palmDiag = Math.hypot(this.options.canvasWidth, this.options.canvasHeight)
    const normalizedLength = stringLength / palmDiag

    const _minLen = 0.08
    const _maxLen = 0.75
    const t = Math.max(0, Math.min(1, (normalizedLength - _minLen) / (_maxLen - _minLen)))
    const noteIndex = Math.round((1 - t) * (NOTES.length - 1))

    const freq = NOTES[noteIndex]!.freq
    const noteName = NOTES[noteIndex]!.name

    const record = this.store.addString(p0, p1, noteIndex, freq, noteName)
    this.options.onStringCreated?.(record)

    this.state = 'FROZEN'
    this.frozenAt = now
    this.sawBothHandsReleased = false
    this.cachedStretch = null
    this.handSlots.clear()
    this.handDisappearTimers.clear()
    this.fingerPrevPositions.clear()
    this.lastIndexTips.clear()
    this.pluckSuppressFrames = 2
  }

  /** Enter STRETCHING with the two pinching hands assigned to slots 0 and 1. */
  private beginStretch(hands: Array<{ id: number; pinch: boolean; indexTip: { x: number; y: number } }>): void {
    const sorted = hands
      .filter(function (h) { return h.pinch })
      .map(function (h) { return h.id })
      .sort()
    if (sorted.length < 2) return
    this.handSlots.clear()
    this.handDisappearTimers.clear()
    this.handSlots.set(sorted[0]!, 0)
    this.handSlots.set(sorted[1]!, 1)
    this.fingerPrevPositions.clear()
    this.lastIndexTips.clear()
    this.cachedStretch = null
    this.state = 'STRETCHING'
  }

  /** Get the index tip for a given hand ID, or undefined if not found. */
  private getHandIndexTip(handId: number, hands: Array<{ id: number; pinch: boolean; indexTip: { x: number; y: number } }>): { x: number; y: number } | undefined {
    const hand = hands.find(function (h) { return h.id === handId })
    return hand?.indexTip
  }

  /** Track fingertip positions for pluck detection. */
  private trackFingertips(
    hands: Array<{ id: number; pinch: boolean; indexTip: { x: number; y: number } }>,
    fingertips: Array<{ id: number; tip: number; x: number; y: number; now: number }>,
    now: number,
  ): void {
    // Decrement pluck suppression counter (set after a string freezes).
    const suppressed = this.pluckSuppressFrames > 0
    if (suppressed) {
      this.pluckSuppressFrames -= 1
    }

    // Hand IDs currently pinching — they stretch strings, they don't pluck.
    const pinchingHandIds = new Set(hands.filter(function (h) { return h.pinch }).map(function (h) { return h.id }))

    // Prune position history for hands that are no longer tracked. Hand IDs
    // increase monotonically (StableHandMatcher never reuses them), so entries
    // for vanished hands can never match again — without pruning the map grows
    // for the whole session.
    const liveHandIds = new Set(hands.map(function (h) { return h.id }))
    for (const key of this.fingerPrevPositions.keys()) {
      const sep = key.indexOf(':')
      const handId = Number(key.slice(0, sep))
      if (!liveHandIds.has(handId)) this.fingerPrevPositions.delete(key)
    }

    // Pluck detection runs over ALL non-pinching fingertips
    // (thumb 4, index 8, middle 12, ring 16, pinky 20).
    // Fetch the string list once per frame — allStrings allocates a fresh
    // array, and doing it per-fingertip was ~10 allocations/frame.
    const strings = this.store.allStrings
    if (!suppressed) {
      for (const f of fingertips) {
        if (pinchingHandIds.has(f.id)) {
          // Delete (not just skip) prev positions for pinching hands: their
          // tips are excluded from plucking, and a stale prev from before the
          // pinch would otherwise produce a huge velocity spike on release.
          this.fingerPrevPositions.delete(`${f.id}:${f.tip}`)
          continue
        }
        const key = `${f.id}:${f.tip}`
        const prev = this.fingerPrevPositions.get(key)
        if (prev) {
          const dx = f.x - prev.x
          const dy = f.y - prev.y
          const distance = Math.hypot(dx, dy)
          const dt = Math.max(0.008, Math.min(0.05, (now - prev.now) / 1000))
          const speedPxPerSec = distance / dt
          this.checkPluck(f.id, f.tip, { x: f.x, y: f.y }, now, speedPxPerSec, strings)
        }
        this.fingerPrevPositions.set(key, { x: f.x, y: f.y, now })
      }
    } else {
      // Still record positions while suppressed so the next frame has a prev.
      for (const f of fingertips) {
        if (pinchingHandIds.has(f.id)) {
          this.fingerPrevPositions.delete(`${f.id}:${f.tip}`)
          continue
        }
        this.fingerPrevPositions.set(`${f.id}:${f.tip}`, { x: f.x, y: f.y, now })
      }
    }

    // Index-tip tracking per hand slot (for hand-disappearance freeze + last valid tips).
    for (const [handId] of this.handSlots) {
      const hand = hands.find(function (h) { return h.id === handId })
      if (!hand) continue
      const tip = hand.indexTip
      if (!tip) continue
      this.lastIndexTips.set(handId, { x: tip.x, y: tip.y })
    }
  }

  /** Check if a fingertip has crossed/plucked a string. */
  private checkPluck(
    handId: number,
    tipId: number,
    tip: { x: number; y: number },
    now: number,
    speedPxPerSec: number,
    strings: ReadonlyArray<StringRecord>,
  ): void {
    const prevKey = `${handId}:${tipId}`
    const prev = this.fingerPrevPositions.get(prevKey)

    for (const string of strings) {
      // Skip if this string is on cooldown (140 ms per string). Read the live
      // store value — the frame-level `strings` snapshot is stale after a
      // same-frame pluck set the cooldown.
      if (now < this.store.getCooldownUntil(string.id)) continue

      // a) Segment intersection: (prev -> tip) crosses the string segment (p1 -> p2).
      //    A minimum speed is required — without it, MediaPipe jitter on a
      //    fingertip resting ON the string straddles the line and re-plucks
      //    every cooldown, making the string drone while merely touched.
      //    Slow deliberate touches are still covered by the `tapped` fallback.
      let crossed = false
      if (prev && speedPxPerSec > 50) {
        crossed = segmentsIntersect(prev, tip, string.p1, string.p2)
      }

      // b) Proximity fallback: fingertip within 18 px of the string segment and moving.
      const distTip = distanceToSegment(tip, string.p1, string.p2)
      let near = false
      let tapped = false
      if (!crossed) {
        near = distTip < 18 && speedPxPerSec > 80
        // Tap fallback: fingertip was far from the string and is now touching
        // it — a slow press/dab still plucks, even without a fast crossing.
        if (!near && prev) {
          const distPrev = distanceToSegment(prev, string.p1, string.p2)
          tapped = distPrev > 30 && distTip < 16
        }
      }

      if (crossed || near || tapped) {
        // Pluck hit! Use the tip as the hit point (string wobble/impact uses it).
        const freq = string.frequency
        const noteName = string.noteName
        // Taps get a minimum effective speed so they are audible, not silent.
        // Report effSpeed (not raw speed) so taps show a sane flick value in
        // telemetry and produce a proper wobble amplitude downstream.
        const effSpeed = tapped ? Math.max(speedPxPerSec, 700) : speedPxPerSec
        const volume = Math.max(0.15, Math.min(1, effSpeed / 2500))
        const brightness = Math.max(0.6, Math.min(1.5, 0.6 + effSpeed / 3500))
        const pan = Math.max(-1, Math.min(1, (tip.x / this.options.canvasWidth) * 2 - 1))

        this.options.onPluck?.({
          stringId: string.id,
          noteIndex: string.noteIndex,
          frequency: freq,
          noteName,
          speedPxPerSec: effSpeed,
          volume,
          brightness,
          pan,
          hitPoint: { x: tip.x, y: tip.y },
          timestamp: now,
        })

        // Cooldown: 140 ms per string so sweeps feel responsive.
        this.store.setCooldownUntil(string.id, now + 140)
        break // One pluck per frame
      }
    }
  }
}

/** Distance from point p to segment (a,b). */
function distanceToSegment(
  p: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (lenSq + 0.001)
  const tClamped = Math.max(0, Math.min(1, t))
  const closestX = a.x + tClamped * dx
  const closestY = a.y + tClamped * dy
  return Math.hypot(p.x - closestX, p.y - closestY)
}

/** 2D cross product of (q-p) x (r-p). */
function cross(
  p: { x: number; y: number },
  q: { x: number; y: number },
  r: { x: number; y: number },
): number {
  return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
}

/** True if segment (a,b) intersects segment (c,d) (proper intersection). */
function segmentsIntersect(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): boolean {
  const c1 = cross(c, d, a)
  const c2 = cross(c, d, b)
  const c3 = cross(a, b, c)
  const c4 = cross(a, b, d)
  return (
    ((c1 > 0 && c2 < 0) || (c1 < 0 && c2 > 0)) &&
    ((c3 > 0 && c4 < 0) || (c3 < 0 && c4 > 0))
  )
}

/** Reset the engine to initial state. */
export function resetStringCreationEngine(): StringCreationEngine {
  return new StringCreationEngine({
    canvasWidth: 1280,
    canvasHeight: 720,
    onStringCreated: function () { },
    onStringDeleted: function () { },
    onCleared: function () { },
    onPluck: function () { },
  })
}

/** No-op implementations for optional callbacks. */
export const noop = function () { }
