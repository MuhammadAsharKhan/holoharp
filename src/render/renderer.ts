/**
 * Renderer: one requestAnimationFrame loop at display rate.
 *
 * Layers, bottom to top:
 *   1. Mirrored natural-colour camera with one light dim rectangle
 *   2. Pitch-coloured glowing strings, stretch line, grab highlight, labels
 *   3. Fingertip dots with short fading trails
 *
 * Hand detection runs only on new decoded camera frames; every screen frame
 * interpolates the last two detection samples so strings and dots move
 * smoothly between detections. Frame work time is reported to PerfGuard.
 */

import { createCoverFitMapping } from '../tracking/coordinateMapper'
import { aspectRatio } from '../coordinates'
import { HandTracker } from '../tracking/handTracker'
import { frameAgeMs, type TelemetrySnapshot } from './telemetry'
import { StringCreationEngine } from '../gestures/stringCreation'
import { drawCameraFrame } from './cameraGrade'
import { HandOverlay } from './handOverlay'
import { StringRenderer } from './stringRenderer'
import { SmoothHands } from './smoothHands'
import type { SmoothHandTip } from './smoothHands'

interface FrameHand {
  readonly id: number
  readonly pinch: boolean
  readonly pinchPoint: { readonly x: number; readonly y: number }
  readonly pinchRatio: number
}

interface FrameFingertip {
  readonly id: number
  readonly tip: number
  readonly x: number
  readonly y: number
  readonly now: number
}

/** How long a hand's last detection sample is kept for interpolation. */
const SMOOTH_SAMPLE_MAX_AGE_MS = 2000

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D
  private readonly video: HTMLVideoElement
  private readonly tracker: HandTracker | null
  private readonly engine: StringCreationEngine
  private readonly mapping: ReturnType<typeof createCoverFitMapping>
  private readonly updateTelemetry: (snapshot: TelemetrySnapshot, nowMs: number) => void

  private readonly hands = new HandOverlay()
  private readonly strings = new StringRenderer()
  private readonly smooth = new SmoothHands()
  private readonly pinchRatios = new Float64Array(2)

  private lastFpsSample = 0
  private framesSinceSample = 0
  private fps = 0
  private inferenceMs = 0
  private trackingEnabled = true
  private detectionIntervalMs = 0
  private lastDetectionAt = -Infinity
  private lastVideoTimeSeen = -1
  private lastFrameChangeAt = 0
  private quality: 'high' | 'medium' | 'low' = 'high'

  getFps(): number {
    return this.fps
  }

  getInferenceMs(): number {
    return this.inferenceMs
  }

  getCameraFrameAgeMs(now: number): number {
    if (!this.trackingEnabled) return Number.NaN
    return frameAgeMs(now, this.lastFrameChangeAt)
  }

  constructor(
    ctx: CanvasRenderingContext2D,
    video: HTMLVideoElement,
    tracker: HandTracker | null,
    engine: StringCreationEngine,
    mapping: ReturnType<typeof createCoverFitMapping>,
    updateTelemetry: (snapshot: TelemetrySnapshot, nowMs: number) => void,
  ) {
    this.ctx = ctx
    this.video = video
    this.tracker = tracker
    this.engine = engine
    this.mapping = mapping
    this.updateTelemetry = updateTelemetry
  }

  notePlucked(
    stringId: string,
    hitPoint: { x: number; y: number },
    started: number,
    _speedShortSidePerSec: number,
  ): void {
    this.strings.notePlucked(stringId, hitPoint, started)
  }

  retireEffect(stringId: string): void {
    this.strings.retireEffect(stringId)
  }

  clearEffects(): void {
    this.strings.clearEffects()
  }

  setTrackingEnabled(enabled: boolean): void {
    this.trackingEnabled = enabled
  }

  setDetectionIntervalMs(ms: number): void {
    this.detectionIntervalMs = Math.max(0, ms)
  }

  /** PerfGuard quality tier: drops sparks first, then trails. */
  setQuality(quality: 'high' | 'medium' | 'low'): void {
    this.quality = quality
    this.strings.setQuality(quality)
    this.hands.setQuality(quality)
  }

  // Kept as no-ops so PerfGuard callers stay simple; this design has no bloom
  // or particles, and renders less work on every quality tier.
  setThemeColors(
    _accent: string,
    _primary: string,
    _secondary: string,
    _pinch: string,
    _warm: string,
    _cool: string,
  ): void {}
  setParticleCap(_max: number): void {}
  setBloomDprFactor(_factor: number): void {}
  setBloomEnabled(_enabled: boolean): void {}
  setLiteMode(_lite: boolean): void {}

  render(now: number, _lastEvent: string): void {
    const canvas = this.ctx.canvas
    const width = canvas.width
    const height = canvas.height

    this.ctx.clearRect(0, 0, width, height)

    if (this.video.currentTime !== this.lastVideoTimeSeen) {
      this.lastVideoTimeSeen = this.video.currentTime
      this.lastFrameChangeAt = now
    }

    if (this.video.readyState >= 2 && this.video.videoWidth > 0) {
      createCoverFitMapping(
        width,
        height,
        this.video.videoWidth,
        this.video.videoHeight,
        this.mapping,
      )
    }
    if (this.video.readyState >= 2 && this.video.currentTime > 0) {
      drawCameraFrame(this.ctx, this.video, this.mapping)
    }

    let count = 0
    const trackedHands = this.tracker?.trackedHands ?? []
    if (this.trackingEnabled && this.tracker !== null) {
      count = this.tracker.count
    }
    if (
      this.trackingEnabled &&
      this.tracker !== null &&
      this.video.readyState >= 2 &&
      this.video.videoWidth > 0
    ) {
      this.tracker.setMapping(this.mapping)
      // Detect only when a new decoded camera frame arrives.
      if (
        now - this.lastDetectionAt >= this.detectionIntervalMs &&
        this.tracker.detectIfNewFrame(this.video, now)
      ) {
        this.lastDetectionAt = now
        this.inferenceMs = this.tracker.inferenceMs
        count = this.tracker.count

        const hands: FrameHand[] = []
        const fingertips: FrameFingertip[] = []
        const aspect = aspectRatio(width, height)
        for (let i = 0; i < count; i += 1) {
          const h = trackedHands[i]!
          const pinchPoint = h.pinch.pinchPoint
          hands.push({
            id: h.id,
            pinch: h.pinch.isPinching,
            pinchPoint: { x: pinchPoint.x, y: pinchPoint.y },
            pinchRatio: h.pinch.ratio,
          })
          this.pinchRatios[i] = h.pinch.ratio

          const tips: SmoothHandTip[] = []
          for (const tipId of SmoothHands.TIP_IDS) {
            const lm = h.mappedLandmarks[tipId]!
            fingertips.push({ id: h.id, tip: tipId, x: lm.x, y: lm.y, now })
            tips.push({ tip: tipId, x: lm.x, y: lm.y })
          }
          this.smooth.push({
            id: h.id,
            time: now,
            pinch: h.pinch.isPinching,
            pinchRatio: h.pinch.ratio,
            pinchPoint: { x: pinchPoint.x, y: pinchPoint.y },
            tips,
          })
        }
        this.engine.update(hands, fingertips, now)
      }
      this.smooth.prune(now, SMOOTH_SAMPLE_MAX_AGE_MS)
    }

    // Per-frame interpolated geometry: stretch ends and grabbed strings follow
    // the pinch points on every screen frame, not just on detection frames.
    const frameHands: FrameHand[] = []
    const overlayHands: Array<{
      id: number
      tips: ReadonlyArray<SmoothHandTip>
    }> = []
    for (let i = 0; i < count; i += 1) {
      const h = trackedHands[i]
      if (h === undefined) continue
      const view = this.smooth.view(h.id, now)
      if (view === null) continue
      frameHands.push({
        id: view.id,
        pinch: view.pinch,
        pinchPoint: view.pinchPoint,
        pinchRatio: view.pinchRatio,
      })
      overlayHands.push({ id: view.id, tips: view.tips })
    }
    this.engine.updateFrameGeometry(frameHands)

    const pxUnit = canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1

    const grabView = this.engine.grabView
    const strings = this.engine.allStrings
    this.strings.drawFixedStrings(
      this.ctx,
      strings,
      now,
      width,
      height,
      pxUnit,
      grabView?.stringId ?? null,
    )
    this.strings.drawActiveString(
      this.ctx,
      this.engine.activeStretch,
      now,
      width,
      height,
      pxUnit,
    )
    this.strings.drawGrab(this.ctx, grabView, width, height, pxUnit)
    this.strings.drawStringCount(this.ctx, this.engine.stringCount, now, width, height, pxUnit)
    this.hands.draw(this.ctx, overlayHands, now, width, height, pxUnit)

    this.updateTelemetry(
      {
        fps: this.fps,
        inferenceMs: this.inferenceMs,
        hands: count,
        pinchRatios: this.pinchRatios,
      },
      now,
    )

    this.framesSinceSample += 1
    const elapsed = now - this.lastFpsSample
    if (elapsed >= 1000) {
      this.fps = (this.framesSinceSample * 1000) / elapsed
      this.framesSinceSample = 0
      this.lastFpsSample = now
    }
  }
}
