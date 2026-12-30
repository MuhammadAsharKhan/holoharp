import type { StringRecord } from '../state/stringStore'
import {
  DEFAULT_SCALE_ID,
  getNotesForScale,
  type NoteInfo,
  type ScaleId,
} from '../audio/scale'
import { StringStore } from '../state/stringStore'
import { layoutHarp, type HarpInsets } from '../state/harpLayout'
import {
  PLUCK_ACTIVE_FINGERS,
  PLUCK_DT_MAX_SECONDS,
  PLUCK_DT_MIN_SECONDS,
  PLUCK_REARM_DISTANCE,
  PLUCK_TAP_FAR_DISTANCE,
  PLUCK_TAP_MIN_SPEED,
  PLUCK_TAP_NEAR_DISTANCE,
  HAND_DISAPPEAR_MS,
  REPINCH_GRACE_MS,
  STRETCH_PINCH_RELEASE_MS,
  STRETCH_PINCH_RELAXED_OFF_RATIO,
  STRETCH_HISTORY_MAX_AGE_MS,
  STRETCH_RELEASE_HISTORY_MS,
  STRING_DELETE_HOLD_MS,
  STRING_DELETE_RADIUS,
} from '../config/feel'
import { aspectRatio } from '../coordinates'
import {
  closestPointOnString,
  findStringCrossing,
  nearestStringToPoint,
  perpendicularSpeed,
  pluckDynamics,
  type PluckPoint,
} from './pluck'
import {
  appendTimedPoint,
  isStringLongEnough,
  nextNoteIndexWithHysteresis,
  noteIndexForLength,
  notePositionForLength,
  sampleTimedPoint,
  stringLengthShortSides,
  type TimedPoint,
} from './stretch'

/** String creation state machine.
 *  States: IDLE -> ARMED -> STRETCHING -> FROZEN.
 *  Tracks two pinching hands by slot (0 or 1), not by MediaPipe ID,
 *  so ID swaps during fast crossing cannot split/duplicate strings.
 */
export type StringCreationState = 'IDLE' | 'ARMED' | 'STRETCHING' | 'FROZEN'

/** Hand input from the tracker. `pinchPoint` is the thumb-index midpoint. */
export interface FrameHand {
  readonly id: number
  readonly pinch: boolean
  readonly pinchPoint?: { x: number; y: number }
  /** Pinch ratio (thumb-index gap / palm size); lower = tighter. Used to keep
   *  a stretch alive through a looser pinch at arm's length. */
  readonly pinchRatio?: number
  /** Legacy test/demo input fallback when pinchPoint is absent. */
  readonly indexTip?: { x: number; y: number }
}

function handPoint(hand: FrameHand): { x: number; y: number } | undefined {
  return hand.pinchPoint ?? hand.indexTip
}

export interface StretchPreview {
  /** True when the current span is shorter than the minimum allowed string. */
  readonly tooShort: boolean
  /** Preview note index, or null while the span is too short. */
  readonly noteIndex: number | null
  readonly noteName: string | null
  readonly frequency: number | null
  /** Current stretch length in canvas short-side units. */
  readonly lengthShortSides: number
}

export interface ActiveStretch {
  readonly p0: { readonly x: number; readonly y: number }
  readonly p1: { readonly x: number; readonly y: number }
  readonly preview: StretchPreview
}

export interface PreviewNoteEvent {
  readonly noteIndex: number
  readonly noteName: string
  readonly frequency: number
  readonly lengthShortSides: number
  readonly pan: number
}

export interface DeleteProgress {
  readonly stringId: string
  readonly handId: number
  /** Progress 0..1 toward the hold time. */
  readonly progress: number
  readonly startedAt: number
  readonly durationMs: number
  /** Closest point on the string in normalized canvas coordinates. */
  readonly point: PluckPoint
}

export interface StringCreationEngineOptions {
  /** Called when a string is created (push to store + emit event). */
  onStringCreated?: (string: StringRecord) => void
  /** Called when a string is deleted. */
  onStringDeleted?: (id: string) => void
  /** Called when all strings are cleared. */
  onCleared?: () => void
  /** Called when a new string evicts the oldest one at the string limit. */
  onStringLimit?: () => void
  /** Called when the stretch preview note changes (for a soft preview tick). */
  onPreviewNote?: (event: PreviewNoteEvent) => void
  /** Called for pluck events. */
  onPluck?: (event: {
    stringId: string
    noteIndex: number
    frequency: number
    noteName: string
    /** Perpendicular speed in short sides per second (drives response and wobble). */
    speedShortSidePerSec: number
    volume: number
    brightness: number
    pan: number
    hitPoint: { x: number; y: number }
    /** Crossing timestamp in ms (may be slightly before the detection frame time). */
    timestamp: number
    /** Seconds after this callback to start sound: crossing-time stagger for strums. */
    delaySeconds: number
  }) => void
  /** Canvas width, for aspect ratio (normalized points are 0..1). */
  canvasWidth: number
  /** Canvas height, for aspect ratio (normalized points are 0..1). */
  canvasHeight: number
  /** Initial scale; defaults to C major pentatonic. */
  scaleId?: ScaleId
  /** Fingertip landmark IDs allowed to pluck; defaults to index and middle. */
  activeFingers?: ReadonlyArray<number>
}

interface FingerStringState {
  /** True after the finger has been clearly away from this string; false after a pluck. */
  armed: boolean
}

interface PendingPluck {
  string: StringRecord
  kind: 'cross' | 'tap'
  pathT: number
  stringT: number
  hitPoint: PluckPoint
  speedShortSidePerSec: number
  crossingTimeMs: number
  order: number
}

interface DeleteHold {
  stringId: string
  startedAt: number
  point: PluckPoint
}

/** Engine that manages string creation, preview, deletion, and pluck detection. */
export class StringCreationEngine {
  private state: StringCreationState = 'IDLE'
  private store = new StringStore()
  private handSlots = new Map<number, number>() // handId -> slot (0 or 1)
  private handDisappearTimers = new Map<number, number>() // handId -> time it disappeared
  /** First frame a slotted hand stopped gripping; release must persist STRETCH_PINCH_RELEASE_MS. */
  private pinchReleaseStartedAt: number | null = null
  // Keyed by "${handId}:${tipId}" so every active fingertip has its own
  // previous-position record for pluck path detection.
  private fingerPrevPositions = new Map<string, { x: number; y: number; now: number }>()
  // Keyed by "${handId}:${tipId}:${stringId}": per-(finger,string) re-arm state.
  private fingerStringStates = new Map<string, FingerStringState>()
  private frozenAt = 0
  private sawBothHandsReleased = false
  /** Cached endpoints of the currently stretching string in normalized coords. */
  private cachedStretch: { p0: { x: number; y: number }; p1: { x: number; y: number } } | null = null
  private activePreview: StretchPreview | null = null
  private previewNoteIndex: number | null = null
  /** Per-hand endpoint history while stretching, sampled on release. */
  private stretchHistory = new Map<number, TimedPoint[]>()
  /** Per-hand pinch-hold candidate for deleting one string. */
  private deleteHolds = new Map<number, DeleteHold>()
  private deleteProgressState: DeleteProgress | null = null
  /** Strings removed by the last clearStrings(), restorable via undoClear(). */
  private clearedSnapshot: ReadonlyArray<StringRecord> | null = null
  /** Last measured top/bottom/side clearances used to lay out the ready harp. */
  private harpInsets: HarpInsets = { topPx: 0, bottomPx: 0, sidePx: 0 }

  private activeFingers: ReadonlyArray<number> = []
  private activeFingerSet: ReadonlySet<number> = new Set()
  private activeFingerSignature = ''
  private options: StringCreationEngineOptions
  private scale: ScaleId
  private notes: ReadonlyArray<NoteInfo>

  constructor(options: StringCreationEngineOptions) {
    this.options = options
    this.scale = options.scaleId ?? DEFAULT_SCALE_ID
    this.notes = getNotesForScale(this.scale)
    this.syncActiveFingers()
    // Forward store removals (undo / clear / FIFO eviction) so render effects
    // and HUD counts stay in sync.
    this.store.setListeners(
      (id) => {
        this.forgetStringFingerStates(id)
        this.forgetDeleteHoldsForString(id)
        this.options.onStringDeleted?.(id)
      },
      () => {
        this.fingerStringStates.clear()
        this.deleteHolds.clear()
        this.deleteProgressState = null
        this.options.onCleared?.()
      },
      () => {
        this.options.onStringLimit?.()
      },
    )
  }

  /** Fingertip landmark IDs currently allowed to pluck. */
  get activeFingerTips(): ReadonlyArray<number> {
    this.syncActiveFingers()
    return this.activeFingers
  }

  /** Refresh the active-finger set when debug/live values change. */
  private syncActiveFingers(): void {
    const next = this.options.activeFingers ?? PLUCK_ACTIVE_FINGERS
    const signature = next.join(',')
    if (signature === this.activeFingerSignature) return
    this.activeFingerSignature = signature
    this.activeFingers = Array.from(next)
    this.activeFingerSet = new Set(this.activeFingers)
  }

  /** Update canvas dimensions used for aspect ratio and reflow harp strings.
   *  Player-created strings keep their normalized points. */
  setCanvasSize(width: number, height: number): void {
    this.options.canvasWidth = width
    this.options.canvasHeight = height
    this.reflowHarp()
  }

  /** Replace all strings with a ready-tuned 8-string harp from the current scale. */
  resetToHarp(insets: HarpInsets = this.harpInsets): ReadonlyArray<StringRecord> {
    this.harpInsets = { ...insets }
    this.store.clearStrings()
    const layout = layoutHarp(
      this.options.canvasWidth,
      this.options.canvasHeight,
      this.notes,
      this.harpInsets,
    )
    const created: StringRecord[] = []
    for (const spec of layout) {
      created.push(
        this.store.addString(
          spec.p1,
          spec.p2,
          spec.noteIndex,
          spec.frequency,
          spec.noteName,
          spec.degreeIndex,
          spec.degreeCount,
          spec.slot,
        ),
      )
    }
    return created
  }

  /** Update the measured bar clearances and reflow the harp strings. */
  setHarpInsets(insets: HarpInsets): void {
    this.harpInsets = { ...insets }
    this.reflowHarp()
  }

  /** Re-position the remaining ready-harp strings after a resize or rotation. */
  private reflowHarp(): void {
    const harpRecords = this.store.allStrings.filter(
      (record) => record.harpSlot !== undefined,
    )
    if (harpRecords.length === 0) return
    const layout = layoutHarp(
      this.options.canvasWidth,
      this.options.canvasHeight,
      this.notes,
      this.harpInsets,
    )
    const bySlot = new Map(layout.map((spec) => [spec.slot, spec]))
    for (const record of harpRecords) {
      const spec = bySlot.get(record.harpSlot!)
      if (spec) this.store.setGeometry(record.id, spec.p1, spec.p2)
    }
  }

  /** Canvas aspect ratio width / height. */
  private get aspect(): number {
    return aspectRatio(this.options.canvasWidth, this.options.canvasHeight)
  }

  /** Number of fixed strings currently stored. */
  get stringCount(): number {
    return this.store.stringCount
  }

  /** Currently selected scale id. */
  get scaleId(): ScaleId {
    return this.scale
  }

  /** Notes of the currently selected scale. */
  get scaleNotes(): ReadonlyArray<NoteInfo> {
    return this.notes
  }

  /** Switch scale, retune existing strings, and return how many changed. */
  setScale(scaleId: ScaleId): number {
    if (scaleId === this.scale) return 0
    this.scale = scaleId
    this.notes = getNotesForScale(scaleId)
    const changed = this.store.retuneStrings(this.notes)
    this.previewNoteIndex = null
    this.activePreview = null
    if (this.cachedStretch !== null) {
      this.updateStretchState(this.cachedStretch.p0, this.cachedStretch.p1)
    }
    return changed
  }

  /** All fixed strings (read-only). */
  get allStrings(): ReadonlyArray<StringRecord> {
    return this.store.allStrings
  }

  /** Current stretching string endpoints and preview note, or null when idle. */
  get activeStretch(): ActiveStretch | null {
    if (this.cachedStretch === null || this.activePreview === null) return null
    return {
      p0: { x: this.cachedStretch.p0.x, y: this.cachedStretch.p0.y },
      p1: { x: this.cachedStretch.p1.x, y: this.cachedStretch.p1.y },
      preview: this.activePreview,
    }
  }

  /** Current preview note while stretching, or null when not stretching. */
  get stretchPreview(): StretchPreview | null {
    return this.activePreview
  }

  /** Current pinch-hold delete progress, or null when no hold is active. */
  get deleteProgress(): DeleteProgress | null {
    return this.deleteProgressState
  }

  /** Undo the most recently created string. */
  undoLastString(): void {
    this.store.undoLastString()
  }

  /** Clear all fixed strings; the result can be restored with undoClear(). */
  clearStrings(): void {
    this.clearedSnapshot = this.store.allStrings
    this.store.clearStrings()
  }

  /** Restore the strings removed by the most recent clearStrings().
   *  Returns how many were restored (0 when there is nothing to undo). */
  undoClear(): number {
    const snapshot = this.clearedSnapshot
    this.clearedSnapshot = null
    if (snapshot === null || snapshot.length === 0) return 0
    const restored = this.store.restoreStrings(snapshot)
    return restored
  }

  /** Call this each frame with detected hands and pinch states. */
  update(
    hands: Array<FrameHand>,
    fingertips: Array<{ id: number; tip: number; x: number; y: number; now: number }>,
    now: number,
  ): void {
    this.syncActiveFingers()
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
    for (const handId of this.handSlots.keys()) {
      const stillPresent = hands.some(function (h) { return h.id === handId })
      if (!stillPresent) {
        if (!this.handDisappearTimers.has(handId)) {
          this.handDisappearTimers.set(handId, now)
        } else if (now - this.handDisappearTimers.get(handId)! >= HAND_DISAPPEAR_MS) {
          this.handleHandDisappearance(handId, hands, now)
          this.handDisappearTimers.delete(handId)
        }
      } else {
        this.handDisappearTimers.delete(handId)
      }
    }

    switch (this.state) {
      case 'IDLE': {
        if (hands.length >= 2 && nonPinchingHandIds.length >= 2) {
          this.handSlots.clear()
          this.handDisappearTimers.clear()
          this.fingerPrevPositions.clear()
          this.fingerStringStates.clear()
          this.resetStretchTracking()
          this.resetDeleteHolds()
          this.state = 'ARMED'
        } else if (pinchingHandIds.length >= 2) {
          // Two hands already gripping must still create a string — waiting
          // for an open-hand ARMED frame first would deadlock creation.
          this.beginStretch(hands, now)
        } else {
          // A single pinch-hold deletes one string in any non-stretch state.
          this.updateDeleteHolds(hands, now)
        }
        break
      }

      case 'ARMED': {
        if (pinchingHandIds.length >= 2) {
          this.beginStretch(hands, now)
        } else {
          this.updateDeleteHolds(hands, now)
        }
        break
      }

      case 'STRETCHING': {
        // The pre-switch disappearance loop may have promoted us to FROZEN.
        if (this.state !== 'STRETCHING') break

        let hand0Id: number | undefined
        let hand1Id: number | undefined
        for (const [id, slot] of this.handSlots) {
          if (slot === 0) hand0Id = id
          else if (slot === 1) hand1Id = id
        }
        if (hand0Id === undefined || hand1Id === undefined) break

        const tip0 = this.getHandPinchPoint(hand0Id, hands)
        const tip1 = this.getHandPinchPoint(hand1Id, hands)
        // Missing hand: wait for the disappearance grace timer before committing.
        if (!tip0 || !tip1) break

        const hand0Gripping = this.isGripping(hand0Id, hands)
        const hand1Gripping = this.isGripping(hand1Id, hands)

        if (!hand0Gripping || !hand1Gripping) {
          // A release must persist before the string is saved, so pinch-ratio
          // noise and brief dropouts cannot cut a long stretch short. While
          // the release is pending the stretch stays alive and keeps
          // recording endpoints, so a re-pinch cancels cleanly.
          this.pinchReleaseStartedAt ??= now
          if (now - this.pinchReleaseStartedAt >= STRETCH_PINCH_RELEASE_MS) {
            // Commit endpoints from about 100 ms before the release began so
            // the string does not jump to the parting fingers.
            const targetMs =
              (this.pinchReleaseStartedAt ?? now) - STRETCH_RELEASE_HISTORY_MS
            const p0 =
              sampleTimedPoint(this.stretchHistory.get(hand0Id) ?? [], targetMs) ??
              this.cachedStretch?.p0 ??
              { x: tip0.x, y: tip0.y }
            const p1 =
              sampleTimedPoint(this.stretchHistory.get(hand1Id) ?? [], targetMs) ??
              this.cachedStretch?.p1 ??
              { x: tip1.x, y: tip1.y }
            this.commitStretch(p0, p1, now)
            break
          }
        } else {
          this.pinchReleaseStartedAt = null
        }

        // Record current pinch points while the stretch is still alive.
        this.recordStretchSample(hand0Id, tip0, now)
        this.recordStretchSample(hand1Id, tip1, now)
        this.updateStretchState(tip0, tip1)
        break
      }

      case 'FROZEN': {
        if (nonPinchingHandIds.length >= 2) {
          this.sawBothHandsReleased = true
        }
        const ready = this.sawBothHandsReleased || now - this.frozenAt > REPINCH_GRACE_MS
        if (pinchingHandIds.length >= 2 && ready) {
          this.resetDeleteHolds()
          this.beginStretch(hands, now)
        } else {
          this.updateDeleteHolds(hands, now)
        }
        break
      }
    }

    // Pluck detection runs in EVERY state — pre-made harp strings must be
    // playable while the engine is IDLE/ARMED, not only while stretching.
    // trackFingertips already excludes pinching hands internally.
    this.trackFingertips(hands, fingertips, now)
  }

  /** True while a slotted hand still grips: tracker pinch, or a looser pinch
   *  ratio while a stretch is in progress (arm's-length forgiveness). */
  private isGripping(handId: number, hands: Array<FrameHand>): boolean {
    const hand = hands.find(function (h) { return h.id === handId })
    if (hand === undefined) return false
    if (hand.pinch) return true
    const ratio = hand.pinchRatio
    return ratio !== undefined && Number.isFinite(ratio) && ratio < STRETCH_PINCH_RELAXED_OFF_RATIO
  }

  /** Reset preview state and endpoint history. */
  private resetStretchTracking(): void {
    this.stretchHistory.clear()
    this.previewNoteIndex = null
    this.activePreview = null
    this.cachedStretch = null
    this.pinchReleaseStartedAt = null
  }

  /** Reset pinch-hold deletion state. */
  private resetDeleteHolds(): void {
    this.deleteHolds.clear()
    this.deleteProgressState = null
  }

  private forgetDeleteHoldsForString(stringId: string): void {
    for (const [handId, hold] of this.deleteHolds) {
      if (hold.stringId === stringId) this.deleteHolds.delete(handId)
    }
    if (this.deleteProgressState?.stringId === stringId) {
      this.deleteProgressState = null
    }
  }

  private recordStretchSample(
    handId: number,
    point: { x: number; y: number },
    now: number,
  ): void {
    let history = this.stretchHistory.get(handId)
    if (history === undefined) {
      history = []
      this.stretchHistory.set(handId, history)
    }
    appendTimedPoint(history, point, now, STRETCH_HISTORY_MAX_AGE_MS)
  }

  /** Update active stretch endpoints and the hysteresis preview note. */
  private updateStretchState(
    p0: { x: number; y: number },
    p1: { x: number; y: number },
  ): void {
    this.cachedStretch = {
      p0: { x: p0.x, y: p0.y },
      p1: { x: p1.x, y: p1.y },
    }
    const lengthShortSides = stringLengthShortSides(p0, p1, this.aspect)
    if (!isStringLongEnough(lengthShortSides) || this.notes.length === 0) {
      this.previewNoteIndex = null
      this.activePreview = {
        tooShort: true,
        noteIndex: null,
        noteName: null,
        frequency: null,
        lengthShortSides,
      }
      return
    }

    const rawPosition = notePositionForLength(lengthShortSides, this.notes.length)
    const nextIndex = nextNoteIndexWithHysteresis(
      rawPosition,
      this.notes.length,
      this.previewNoteIndex,
    )
    const note = this.notes[nextIndex]!
    const previousIndex = this.previewNoteIndex
    this.previewNoteIndex = nextIndex
    this.activePreview = {
      tooShort: false,
      noteIndex: nextIndex,
      noteName: note.name,
      frequency: note.freq,
      lengthShortSides,
    }
    if (nextIndex !== previousIndex) {
      const midX = (p0.x + p1.x) / 2
      this.options.onPreviewNote?.({
        noteIndex: nextIndex,
        noteName: note.name,
        frequency: note.freq,
        lengthShortSides,
        pan: Math.max(-1, Math.min(1, midX * 2 - 1)),
      })
    }
  }

  /** Commit the stretched string, rejecting spans shorter than the minimum. */
  private commitStretch(
    p0: { x: number; y: number },
    p1: { x: number; y: number },
    now: number,
  ): void {
    const lengthShortSides = stringLengthShortSides(p0, p1, this.aspect)
    const previousPreview = this.previewNoteIndex

    // Leave STRETCHING even when rejected so the next valid pinch can start.
    this.state = 'FROZEN'
    this.frozenAt = now
    this.sawBothHandsReleased = false
    this.handSlots.clear()
    this.handDisappearTimers.clear()
    this.resetStretchTracking()
    this.resetDeleteHolds()
    this.fingerPrevPositions.clear()
    this.fingerStringStates.clear()

    if (!isStringLongEnough(lengthShortSides) || this.notes.length === 0) return

    const rawPosition = notePositionForLength(lengthShortSides, this.notes.length)
    const noteIndex = nextNoteIndexWithHysteresis(
      rawPosition,
      this.notes.length,
      previousPreview,
    )
    const note = this.notes[noteIndex]!
    const record = this.store.addString(
      p0,
      p1,
      noteIndex,
      note.freq,
      note.name,
      note.degreeIndex,
      note.degreeCount,
    )
    this.options.onStringCreated?.(record)
  }

  /** Handle hand disappearance during STRETCHING after the grace timer. */
  private handleHandDisappearance(
    disappearedHandId: number,
    hands: Array<FrameHand>,
    now: number,
  ): void {
    if (this.state !== 'STRETCHING') return

    let slot0Id: number | undefined
    let slot1Id: number | undefined
    for (const [id, slot] of this.handSlots) {
      if (slot === 0) slot0Id = id
      else if (slot === 1) slot1Id = id
    }
    if (slot0Id === undefined || slot1Id === undefined) return

    const targetMs = now - STRETCH_RELEASE_HISTORY_MS
    const pointForSlot = (
      handId: number,
      fallback: { x: number; y: number } | undefined,
    ): { x: number; y: number } | undefined => {
      const hand = hands.find(function (h) { return h.id === handId })
      if (hand !== undefined) {
        const current = handPoint(hand)
        if (current !== undefined) return current
      }
      return (
        sampleTimedPoint(this.stretchHistory.get(handId) ?? [], targetMs) ?? fallback
      )
    }

    const p0 = pointForSlot(slot0Id, this.cachedStretch?.p0)
    const p1 = pointForSlot(slot1Id, this.cachedStretch?.p1)
    if (!p0 || !p1) return
    this.commitStretch(p0, p1, now)
  }

  /** Enter STRETCHING with the two pinching hands assigned to slots 0 and 1. */
  private beginStretch(hands: Array<FrameHand>, now: number): void {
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
    this.fingerStringStates.clear()
    this.resetStretchTracking()
    this.resetDeleteHolds()
    this.state = 'STRETCHING'

    const p0 = this.getHandPinchPoint(sorted[0]!, hands)
    const p1 = this.getHandPinchPoint(sorted[1]!, hands)
    if (p0 && p1) {
      this.recordStretchSample(sorted[0]!, p0, now)
      this.recordStretchSample(sorted[1]!, p1, now)
      this.updateStretchState(p0, p1)
    }
  }

  /** Update pinch-hold progress and delete a string held for the hold time. */
  private updateDeleteHolds(hands: Array<FrameHand>, now: number): void {
    const strings = this.store.allStrings
    const seenHandIds = new Set<number>()
    let best: DeleteProgress | null = null

    for (const hand of hands) {
      if (!hand.pinch) continue
      const pinchPoint = handPoint(hand)
      if (!pinchPoint) continue
      const hit = nearestStringToPoint(strings, pinchPoint, STRING_DELETE_RADIUS, this.aspect)
      const existing = this.deleteHolds.get(hand.id)

      if (hit === null) {
        this.deleteHolds.delete(hand.id)
        continue
      }

      if (existing !== undefined && existing.stringId === hit.string.id) {
        const elapsed = now - existing.startedAt
        if (elapsed >= STRING_DELETE_HOLD_MS) {
          this.store.removeString(hit.string.id)
          this.forgetDeleteHoldsForString(hit.string.id)
          continue
        }
        existing.point = { x: hit.point.x, y: hit.point.y }
        seenHandIds.add(hand.id)
        const progress = Math.max(0, Math.min(1, elapsed / STRING_DELETE_HOLD_MS))
        const candidate: DeleteProgress = {
          stringId: hit.string.id,
          handId: hand.id,
          progress,
          startedAt: existing.startedAt,
          durationMs: STRING_DELETE_HOLD_MS,
          point: { x: hit.point.x, y: hit.point.y },
        }
        if (best === null || candidate.progress > best.progress) best = candidate
      } else {
        this.deleteHolds.set(hand.id, {
          stringId: hit.string.id,
          startedAt: now,
          point: { x: hit.point.x, y: hit.point.y },
        })
        seenHandIds.add(hand.id)
        const candidate: DeleteProgress = {
          stringId: hit.string.id,
          handId: hand.id,
          progress: 0,
          startedAt: now,
          durationMs: STRING_DELETE_HOLD_MS,
          point: { x: hit.point.x, y: hit.point.y },
        }
        if (best === null || candidate.progress > best.progress) best = candidate
      }
    }

    for (const handId of this.deleteHolds.keys()) {
      if (!seenHandIds.has(handId)) this.deleteHolds.delete(handId)
    }
    this.deleteProgressState = best
  }

  /** Get the pinch point for a given hand ID, or undefined if not found. */
  private getHandPinchPoint(handId: number, hands: Array<FrameHand>): { x: number; y: number } | undefined {
    const hand = hands.find(function (h) { return h.id === handId })
    return hand ? handPoint(hand) : undefined
  }

  private forgetStringFingerStates(stringId: string): void {
    const suffix = `:${stringId}`
    for (const key of this.fingerStringStates.keys()) {
      if (key.endsWith(suffix)) this.fingerStringStates.delete(key)
    }
  }

  /** Track fingertip positions and run per-(finger,string) pluck detection. */
  private trackFingertips(
    hands: Array<FrameHand>,
    fingertips: Array<{ id: number; tip: number; x: number; y: number; now: number }>,
    now: number,
  ): void {
    // Hand IDs currently pinching — they stretch or hold-delete strings, they don't pluck.
    const pinchingHandIds = new Set(hands.filter(function (h) { return h.pinch }).map(function (h) { return h.id }))

    // Prune position history and per-pair state for hands that are gone.
    const liveHandIds = new Set(hands.map(function (h) { return h.id }))
    for (const key of this.fingerPrevPositions.keys()) {
      const sep = key.indexOf(':')
      const handId = Number(key.slice(0, sep))
      if (!liveHandIds.has(handId)) this.fingerPrevPositions.delete(key)
    }
    const strings = this.store.allStrings
    const validStringIds = new Set(strings.map(function (s) { return s.id }))
    for (const key of this.fingerStringStates.keys()) {
      const first = key.indexOf(':')
      const second = key.indexOf(':', first + 1)
      const handId = Number(key.slice(0, first))
      const tipId = Number(key.slice(first + 1, second))
      const stringId = key.slice(second + 1)
      if (
        !liveHandIds.has(handId) ||
        !this.activeFingerSet.has(tipId) ||
        !validStringIds.has(stringId)
      ) {
        this.fingerStringStates.delete(key)
      }
    }

    const aspect = this.aspect
    const hits: PendingPluck[] = []
    let order = 0

    for (const f of fingertips) {
      if (!this.activeFingerSet.has(f.tip)) continue
      const fingerKey = `${f.id}:${f.tip}`

      if (pinchingHandIds.has(f.id)) {
        // Pinching hands never pluck. Drop their prev and pair state so a
        // release starts a fresh arm check from the current position.
        this.fingerPrevPositions.delete(fingerKey)
        const prefix = `${fingerKey}:`
        for (const key of this.fingerStringStates.keys()) {
          if (key.startsWith(prefix)) this.fingerStringStates.delete(key)
        }
        continue
      }

      const curr: PluckPoint = { x: f.x, y: f.y }
      const prev = this.fingerPrevPositions.get(fingerKey)
      const rawDtMs = prev ? now - prev.now : 0
      const dtSeconds = Math.max(
        PLUCK_DT_MIN_SECONDS,
        Math.min(PLUCK_DT_MAX_SECONDS, rawDtMs / 1000),
      )
      const crossingDtMs = dtSeconds * 1000

      for (const string of strings) {
        const pairKey = `${fingerKey}:${string.id}`
        const current = closestPointOnString(curr, string.p1, string.p2, aspect)
        let pairState = this.fingerStringStates.get(pairKey)
        if (!pairState) {
          // First observation of this (finger,string) pair: a finger that
          // starts touching the string stays unarmed until it moves clearly
          // away (re-arm distance). Never pluck on this frame, so a new string
          // under a resting/creating finger stays silent until it leaves once.
          pairState = { armed: current.distance > PLUCK_TAP_NEAR_DISTANCE }
          this.fingerStringStates.set(pairKey, pairState)
          continue
        }

        if (prev && rawDtMs > 0) {
          const previous = closestPointOnString(prev, string.p1, string.p2, aspect)
          let fired: PendingPluck | null = null
          if (pairState.armed) {
            const crossing = findStringCrossing(prev, curr, string.p1, string.p2, aspect)
            if (crossing) {
              const perpSpeed = perpendicularSpeed(
                prev,
                curr,
                string.p1,
                string.p2,
                aspect,
                dtSeconds,
              )
              fired = {
                string,
                kind: 'cross',
                pathT: crossing.pathT,
                stringT: crossing.stringT,
                hitPoint: crossing.hitPoint,
                speedShortSidePerSec: perpSpeed,
                crossingTimeMs: prev.now + crossing.pathT * crossingDtMs,
                order: order++,
              }
            } else if (
              previous.distance > PLUCK_TAP_FAR_DISTANCE &&
              current.distance < PLUCK_TAP_NEAR_DISTANCE
            ) {
              const perpSpeed = perpendicularSpeed(
                prev,
                curr,
                string.p1,
                string.p2,
                aspect,
                dtSeconds,
              )
              fired = {
                string,
                kind: 'tap',
                pathT: 1,
                stringT: current.t,
                hitPoint: current.point,
                speedShortSidePerSec: Math.max(perpSpeed, PLUCK_TAP_MIN_SPEED),
                crossingTimeMs: now,
                order: order++,
              }
            }
          }

          if (fired) {
            hits.push(fired)
            pairState.armed = false
          }
          // Re-arm only after the finger is clearly away from this string.
          if (current.distance >= PLUCK_REARM_DISTANCE) {
            pairState.armed = true
          }
        } else if (current.distance >= PLUCK_REARM_DISTANCE) {
          pairState.armed = true
        }
      }

      this.fingerPrevPositions.set(fingerKey, { x: f.x, y: f.y, now })
    }

    if (hits.length > 0) this.emitPlucks(hits)
  }

  /** Order hits by crossing time, collapse same-string double hits, and emit. */
  private emitPlucks(hits: ReadonlyArray<PendingPluck>): void {
    const byString = new Map<string, PendingPluck>()
    for (const hit of hits) {
      const existing = byString.get(hit.string.id)
      if (!existing) {
        byString.set(hit.string.id, hit)
        continue
      }
      const earlier = hit.crossingTimeMs < existing.crossingTimeMs
      const sameTime = hit.crossingTimeMs === existing.crossingTimeMs
      const crossWins = sameTime && hit.kind === 'cross' && existing.kind === 'tap'
      const earlierOrder = sameTime && hit.kind === existing.kind && hit.order < existing.order
      if (earlier || crossWins || earlierOrder) byString.set(hit.string.id, hit)
    }

    const ordered = Array.from(byString.values()).sort(function (a, b) {
      if (a.crossingTimeMs !== b.crossingTimeMs) return a.crossingTimeMs - b.crossingTimeMs
      if (a.pathT !== b.pathT) return a.pathT - b.pathT
      return a.order - b.order
    })
    if (ordered.length === 0) return

    const earliestMs = ordered[0]!.crossingTimeMs
    for (const hit of ordered) {
      const dynamics = pluckDynamics(hit.speedShortSidePerSec, hit.stringT)
      const pan = Math.max(-1, Math.min(1, hit.hitPoint.x * 2 - 1))
      const delaySeconds = Math.max(0, (hit.crossingTimeMs - earliestMs) / 1000)
      this.options.onPluck?.({
        stringId: hit.string.id,
        noteIndex: hit.string.noteIndex,
        frequency: hit.string.frequency,
        noteName: hit.string.noteName,
        speedShortSidePerSec: hit.speedShortSidePerSec,
        volume: dynamics.volume,
        brightness: dynamics.brightness,
        pan,
        hitPoint: { x: hit.hitPoint.x, y: hit.hitPoint.y },
        timestamp: hit.crossingTimeMs,
        delaySeconds,
      })
    }
  }
}

/** String length in canvas short-side units (kept name for existing callers). */
export function normalizedStringLength(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  aspect: number,
): number {
  return stringLengthShortSides(p1, p2, aspect)
}

/** Map a string length in short-side units to a note index in the scale. */
export function noteIndexForNormalizedLength(normalizedLength: number, noteCount: number): number {
  return noteIndexForLength(normalizedLength, noteCount)
}

export {
  appendTimedPoint,
  isStringLongEnough,
  nextNoteIndexWithHysteresis,
  noteIndexForLength,
  notePositionForLength,
  sampleTimedPoint,
  stringLengthShortSides,
} from './stretch'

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
