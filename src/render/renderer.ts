/**
 * HoloHarp Phase 4 renderer — single render loop orchestrating the layer stack.
 *
 * Layer order (bottom -> top):
 *   1. Mirrored video with cinematic grade            (cameraGrade.ts)
 *   2. Fixed strings — 3-pass glow, orbs, labels      (stringRenderer.ts)
 *   3. Active/stretching string, pluck wobble, sparks (stringRenderer.ts + particles.ts)
 *   4. Luminous tapered hand skeletons                (handOverlay.ts)
 *   5. Bloom overlay — 0.5x offscreen, 12 px blur     (bloom.ts)
 *   6. Telemetry HUD (DOM, rendered above the canvas)
 *
 * The loop prefers requestVideoFrameCallback (syncs with video decode) and falls
 * back to requestAnimationFrame. Canvas sizing is DPR-aware. The hot path avoids
 * per-frame allocations (reused pinch-ratio buffer; particle pool is preallocated).
 */

import { createCoverFitMapping } from '../tracking/coordinateMapper'
import { HandTracker } from '../tracking/handTracker'
import type { TelemetrySnapshot } from './telemetry'
import { StringCreationEngine } from '../gestures/stringCreation'
import { drawCameraFrame } from './cameraGrade'
import { noteAccentColor } from './stringRenderer'
import { HandOverlay } from './handOverlay'
import { ParticlePool } from './particles'
import { Bloom } from './bloom'
import { StringRenderer } from './stringRenderer'

const BLOOM_ALPHA = 0.4
const TELEMETRY_INTERVAL_MS = 250

interface FrameHand {
  readonly id: number
  readonly pinch: boolean
  readonly indexTip: { readonly x: number; readonly y: number }
}

interface FrameFingertip {
  readonly id: number
  readonly tip: number
  readonly x: number
  readonly y: number
  readonly now: number
}

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D
  private readonly video: HTMLVideoElement
  // Null in demo mode (no MediaPipe) — all uses are guarded by trackingEnabled
  // or optional chaining.
  private readonly tracker: HandTracker | null
  private readonly engine: StringCreationEngine
  private readonly mapping: ReturnType<typeof createCoverFitMapping>
  private readonly updateTelemetry: (snapshot: TelemetrySnapshot, nowMs: number) => void

  private readonly stringsNode: HTMLElement | null
  private readonly eventNode: HTMLElement | null

  private readonly hands = new HandOverlay()
  private readonly strings = new StringRenderer()
  private readonly particles = new ParticlePool(600)
  private readonly bloom = new Bloom()
  private readonly pinchRatios = new Float64Array(2)

  private lastNow = 0
  private framesSinceSample = 0
  private lastFpsSample = 0
  private fps = 0
  private inferenceMs = 0
  private bloomDprFactor = 1
  private trackingEnabled = true
  private bloomEnabled = true
  private liteMode = false
  private detectionIntervalMs = 0
  private lastDetectionAt = -Infinity

  /** Measured rolling FPS (0 until the first sample completes). */
  getFps(): number {
    return this.fps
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
    this.stringsNode = document.querySelector<HTMLElement>('[data-strings]')
    this.eventNode = document.querySelector<HTMLElement>('[data-event]')
  }

  /** Forward a pluck event to the string layer (wobble + rings + sparks). */
  notePlucked(
    stringId: string,
    hitPoint: { x: number; y: number },
    started: number,
    speedPxPerSec: number,
  ): void {
    // Resolve the plucked string's note accent so the burst/ring match it.
    let accent: string | undefined
    for (const s of this.engine.allStrings) {
      if (s.id === stringId) {
        accent = noteAccentColor(s.noteIndex)
        break
      }
    }
    this.strings.notePlucked(stringId, hitPoint, started, speedPxPerSec / 300, accent)
  }

  /** Retire a pluck effect when its string is removed. */
  retireEffect(stringId: string): void {
    this.strings.retireEffect(stringId)
  }

  /** Drop all pluck effects (e.g. when all strings are cleared). */
  clearEffects(): void {
    this.strings.clearEffects()
  }

  /** Apply theme colors to canvas layers. */
  setThemeColors(accent: string, primary: string, secondary: string, pinch: string, warm: string, cool: string): void {
    this.strings.setThemeColors(accent)
    this.hands.setThemeColors(primary, secondary, pinch, warm, cool)
  }

  /** Lower the particle spawn cap (perf guard). */
  setParticleCap(maxParticles: number): void {
    this.particles.setMaxParticles(maxParticles)
  }

  /** Bloom DPR multiplier (perf guard). */
  setBloomDprFactor(factor: number): void {
    this.bloomDprFactor = Math.max(0.1, factor)
  }

  /** Enable/disable the bloom pass entirely (mobile GPUs: ctx.filter blur is
   *  extremely expensive, so mobile runs without it). */
  setBloomEnabled(enabled: boolean): void {
    this.bloomEnabled = enabled
  }

  /** Lite string rendering: fewer sparkles, smaller pluck bursts, capped pool. */
  setLiteMode(lite: boolean): void {
    this.liteMode = lite
    this.strings.setLiteMode(lite)
  }

  /** Minimum interval between MediaPipe inference attempts (ms). Prevents a
   *  slow inference from blocking every frame on mobile. */
  setDetectionIntervalMs(ms: number): void {
    this.detectionIntervalMs = Math.max(0, ms)
  }

  /** Enable/disable camera tracking + gesture engine updates (demo mode). */
  setTrackingEnabled(enabled: boolean): void {
    this.trackingEnabled = enabled
  }

  /** Find the closest point on any fixed string segment to (x, y), if within radius. */
  private findNearestStringPoint(
    strings: ReadonlyArray<{ p1: { x: number; y: number }; p2: { x: number; y: number } }>,
    x: number,
    y: number,
    radius: number,
  ): { x: number; y: number } | null {
    let best: { x: number; y: number; dist: number } | null = null
    for (const s of strings) {
      const dx = s.p2.x - s.p1.x
      const dy = s.p2.y - s.p1.y
      const t = ((x - s.p1.x) * dx + (y - s.p1.y) * dy) / (dx * dx + dy * dy + 0.001)
      const tClamped = Math.max(0, Math.min(1, t))
      const cx = s.p1.x + tClamped * dx
      const cy = s.p1.y + tClamped * dy
      const dist = Math.hypot(x - cx, y - cy)
      if (dist <= radius && (best === null || dist < best.dist)) {
        best = { x: cx, y: cy, dist }
      }
    }
    return best === null ? null : { x: best.x, y: best.y }
  }

  /**
   * One frame. Call from the render loop (requestVideoFrameCallback or rAF).
   * `lastEvent` is the latest pluck event string owned by main.ts.
   */
  render(now: number, lastEvent: string): void {
    const canvas = this.ctx.canvas
    const width = canvas.width
    const height = canvas.height
    // Clamp dt: after a visibility pause or tab switch, `now - lastNow` can be
    // seconds — unclamped, particles would teleport across the screen.
    const dt = this.lastNow === 0 ? 0 : Math.min(0.1, (now - this.lastNow) / 1000)
    this.lastNow = now

    this.ctx.clearRect(0, 0, width, height)

    // --- Layer 1: mirrored video with cinematic grade -----------------------
    // Only draw once the video has enough data (readyState >= 2) and has
    // started playing (currentTime > 0). On iOS the video can take a moment
    // to begin decoding after getUserMedia; drawing before then yields a
    // black/blank canvas frame.
    if (this.video.readyState >= 2 && this.video.currentTime > 0) {
      drawCameraFrame(this.ctx, this.video, this.mapping)
    }

    // --- Tracking + gesture engine -----------------------------------------
    let count = 0
    const trackedHands = this.tracker?.trackedHands ?? []
    if (this.trackingEnabled && this.tracker !== null && this.video.readyState >= 2 && this.video.videoWidth > 0) {
      createCoverFitMapping(
        width,
        height,
        this.video.videoWidth,
        this.video.videoHeight,
        this.mapping,
      )
      this.tracker.setMapping(this.mapping)
      // Throttle inference on slow devices: skip frames while a previous
      // detect would still be running (detectForVideo is synchronous, so the
      // interval keeps the render loop responsive between inferences).
      if (
        now - this.lastDetectionAt >= this.detectionIntervalMs &&
        this.tracker.detectIfNewFrame(this.video, now)
      ) {
        this.lastDetectionAt = now
        this.inferenceMs = this.tracker.inferenceMs
      }

      count = this.tracker.count
      const tracked = trackedHands
      const hands: FrameHand[] = []
      const fingertips: FrameFingertip[] = []
      const ratios = this.pinchRatios

      // Hover detection: any fingertip within 18px of a fixed string -> glint.
      // Hoist the string list — engine.allStrings allocates a fresh array and
      // this runs once per fingertip per frame otherwise.
      const frameStrings = this.engine.allStrings
      let hoverX: number | null = null
      let hoverY: number | null = null
      const HOVER_RADIUS = 18

      for (let i = 0; i < count; i += 1) {
        const h = tracked[i]!
        const lm8 = h.mappedLandmarks[8]!
        hands.push({ id: h.id, pinch: h.pinch.isPinching, indexTip: { x: lm8.x, y: lm8.y } })
        ratios[i] = h.pinch.ratio

        // Track ALL fingertips (thumb 4, index 8, middle 12, ring 16, pinky 20)
        // for reliable pluck + hover detection.
        for (const tipId of [4, 8, 12, 16, 20]) {
          const lm = h.mappedLandmarks[tipId]!
          fingertips.push({ id: h.id, tip: tipId, x: lm.x, y: lm.y, now })

          // Hover: fingertip near a fixed string -> show crosshair glint.
          if (hoverX === null) {
            const near = this.findNearestStringPoint(frameStrings, lm.x, lm.y, HOVER_RADIUS)
            if (near !== null) {
              hoverX = near.x
              hoverY = near.y
            }
          }
        }
      }

      // Set hover glint on the string renderer.
      this.strings.setHoverPoint(hoverX, hoverY)

      this.engine.update(hands, fingertips, now)
    }

    // --- Layer 2: fixed strings (glow, orbs, pluck rings, labels) ----------
    const strings = this.engine.allStrings
    this.strings.drawFixedStrings(this.ctx, strings, now, width, height)

    // --- Sparkle dust along strings + hover glint ---------------------------
    this.strings.updateSparkles(dt)
    this.strings.drawSparkles(this.ctx)
    this.strings.drawHoverGlint(this.ctx)

    // --- Layer 3: active string + particles (sparks) ------------------------
    this.strings.drawActiveString(this.ctx, this.engine.activeStretch, now)
    this.particles.update(dt)
    this.particles.draw(this.ctx)

    // --- Layer 4: luminous tapered hand skeletons ---------------------------
    this.hands.draw(this.ctx, trackedHands, count, now)

    // --- Layer 5: bloom overlay (bright layers only) ------------------------
    if (this.bloomEnabled) {
      const rawDpr = Math.max(1, window.devicePixelRatio || 1)
      // Cap bloom offscreen resolution on small screens to keep phones fast.
      const screenDpr = window.innerWidth < 768 ? Math.min(rawDpr, 2) : rawDpr
      // Perf guard may further reduce bloom resolution when FPS is low.
      const bloomDpr = screenDpr * this.bloomDprFactor
      this.bloom.capture(
        width,
        height,
        bloomDpr,
        () => {
          this.strings.drawFixedBright(this.ctx, strings)
          this.hands.drawBright(this.ctx, trackedHands, count, now)
        },
      )
      this.bloom.composite(this.ctx, width, height, BLOOM_ALPHA)
    }

    // --- Telemetry + HUD ----------------------------------------------------
    this.updateTelemetry(
      {
        fps: this.fps,
        inferenceMs: this.inferenceMs,
        hands: count,
        pinchRatios: this.pinchRatios,
      },
      now,
    )

    if (this.stringsNode !== null) {
      this.stringsNode.textContent = String(this.engine.stringCount)
    }
    if (this.eventNode !== null) {
      this.eventNode.textContent = lastEvent
    }

    // FPS rolling 1-second window.
    this.framesSinceSample += 1
    const elapsed = now - this.lastFpsSample
    if (elapsed >= 1000) {
      this.fps = (this.framesSinceSample * 1000) / elapsed
      this.framesSinceSample = 0
      this.lastFpsSample = now
    }
  }
}
