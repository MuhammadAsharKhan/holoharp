/**
 * String rendering layer for HoloHarp Phase 4 — reference visual look.
 *
 * Fixed / frozen strings:
 *   - Thin WHITE-HOT laser core (1.5px pure white)
 *   - Inner + outer glow tinted with the note's scale-degree accent color
 *     (up to 7 degrees, indexed by the selected scale)
 *   - Endpoint orbs: white core + accent glow ring
 *   - Continuous subtle shimmer: tiny white/accent sparkle particles drifting
 *     along the string length (pooled, zero per-frame allocation)
 *   - Note label near midpoint in small monospace
 *
 * Pluck reaction (unmistakable):
 *   - Pure white flash for 80 ms
 *   - Standing-wave wobble/bend for ~400 ms (amplitude scaled by speed, >= 12 px)
 *   - Burst of fine starburst particles (white + accent/gold, additive)
 *   - Expanding white/accent shockwave ring at hit point
 *   - Brief screen-space glow pulse at hit point
 *
 * Active (stretching) string: dashed amber beam between index fingertips.
 *
 * Pure helpers (wobble displacement, Bezier sag, label clamp) are exported and unit-tested.
 */

import type { StringRecord } from '../state/stringStore'
import { ParticlePool } from './particles'
import { toCanvasPx } from '../coordinates'
import { DELETE_PROGRESS_RADIUS_PX, DELETE_PROGRESS_WIDTH_PX } from '../config/feel'

// ---------------------------------------------------------------------------
// Fixed string styling — white-hot laser core with a per-note accent glow.
// Each scale degree maps to a distinct accent, so 5-note scales use 5 colours
// and 7-note scales use all 7 (see audio/scale.ts).
// ---------------------------------------------------------------------------

const STRING_CORE = '#ffffff'

export const NOTE_ACCENT_COLORS = [
  '#22d3ee', // degree 0 — cyan
  '#38bdf8', // degree 1 — sky blue
  '#a78bfa', // degree 2 — violet
  '#fbbf24', // degree 3 — amber/gold
  '#fb7185', // degree 4 — rose/coral
  '#34d399', // degree 5 — emerald
  '#f472b6', // degree 6 — pink
] as const

function hexToRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

interface NoteStyle {
  readonly accent: string
  readonly glowWide: string
  readonly glowMid: string
  readonly orbGlow: string
}

const NOTE_STYLES: readonly NoteStyle[] = NOTE_ACCENT_COLORS.map((accent) => ({
  accent,
  glowWide: hexToRgba(accent, 0.15),
  glowMid: hexToRgba(accent, 0.5),
  orbGlow: hexToRgba(accent, 0.35),
}))

function noteStyleIndex(degreeIndex: number): number {
  if (!Number.isFinite(degreeIndex)) return 0
  return Math.max(0, Math.min(NOTE_STYLES.length - 1, Math.trunc(degreeIndex)))
}

/** Accent color for a scale degree index (0..6). */
export function noteAccentColor(degreeIndex: number): string {
  return NOTE_STYLES[noteStyleIndex(degreeIndex)]!.accent
}

function noteStyleFor(degreeIndex: number): NoteStyle {
  return NOTE_STYLES[noteStyleIndex(degreeIndex)]!
}

const FIXED_GLOW_WIDE_WIDTH = 16
const FIXED_GLOW_MID_WIDTH = 9
const FIXED_GLOW_CORE_WIDTH = 1.5

const ORB_GLOW_RADIUS = 8
const ORB_CORE_RADIUS = 3

// Note label
const NOTE_LABEL_FONT = '11px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace'
const NOTE_LABEL_FILL = 'rgba(255, 255, 255, 0.9)'
const NOTE_LABEL_BG = 'rgba(3, 7, 19, 0.8)'
const NOTE_LABEL_PADDING = 5
const NOTE_LABEL_MARGIN = 8
const NOTE_LABEL_OFFSET_Y = -16

// Pluck wobble on fixed strings (350-450 ms window).
const WOBBLE_DURATION_MS = 400
const WOBBLE_AMPLITUDE_PX = 16
const WOBBLE_FREQUENCY_HZ = 14

// Pluck rings centered on the hit point.
const PULSE_DURATION_MS = 220
const PULSE_MAX_RADIUS = 42
const SHOCKWAVE_DURATION_MS = 340
const SHOCKWAVE_MAX_RADIUS = 140

// Pure white flash on the string immediately after pluck.
const FLASH_DURATION_MS = 80

let RING_COLOR = '#f472b6' // fallback ring color when a pluck has no accent

// Effect retention: prune entries older than this.
const EFFECT_TTL_MS = 450

// ---------------------------------------------------------------------------
// Sparkle dust along strings (continuous shimmer).
// ---------------------------------------------------------------------------

const SPARKLES_PER_STRING = 8
const SPARKLES_PER_STRING_LITE = 4
const SPARKLE_LIFE_MS = 700
const SPARKLE_SIZE = 1.5
const STARBURST_COUNT = 18
const STARBURST_COUNT_LITE = 10

interface StringSparkle {
  x: number
  y: number
  life: number
  maxLife: number
  size: number
  color: string
}

// ---------------------------------------------------------------------------
// Active (stretching) string styling — dashed amber beam, white-hot core.
// ---------------------------------------------------------------------------

const ACTIVE_DASH = '#fbbf24'
const ACTIVE_DASH_WIDTH = 1.5
const ACTIVE_DASH_PATTERN = [6, 4]
const ACTIVE_GLOW = '#fbbf24'
const ACTIVE_SAG_STROKE = '#ffffff'
const ACTIVE_SAG_WIDTH = 2
const ACTIVE_SAG_RATIO = 0.07
const ACTIVE_SAG_BREATHE = 0.025
const ACTIVE_SAG_BREATHE_SPEED = 0.006

export interface PluckEffect {
  readonly stringId: string
  readonly hitPoint: { readonly x: number; readonly y: number }
  readonly started: number
  readonly amplitude: number
  readonly accent: string
}

export interface ActiveStretchPreview {
  readonly tooShort: boolean
  readonly noteName: string | null
}

export interface ActiveStretch {
  readonly p0: { readonly x: number; readonly y: number }
  readonly p1: { readonly x: number; readonly y: number }
  readonly preview?: ActiveStretchPreview
}

export interface DeleteProgressView {
  readonly progress: number
  readonly startedAt?: number
  readonly durationMs?: number
  readonly point: { readonly x: number; readonly y: number }
}

const DELETE_PROGRESS_COLOR = '#fb7185'
const DELETE_PROGRESS_BG = 'rgba(255, 255, 255, 0.22)'

/** Decaying sinusoidal displacement for a plucked string. */
export function wobbleDisplacement(
  now: number,
  pluckedAt: number,
  durationMs: number,
  amplitude: number,
  frequencyHz: number,
): number {
  const t = (now - pluckedAt) / durationMs
  if (t <= 0 || t >= 1) return 0
  const envelope = 1 - t
  return Math.sin(2 * Math.PI * frequencyHz * t) * amplitude * envelope
}

/** Control point pulling the midpoint of chord (p0, p1) by `sag` px along its normal. */
export function sagControlPoint(
  p0: { readonly x: number; readonly y: number },
  p1: { readonly x: number; readonly y: number },
  sag: number,
): { x: number; y: number } {
  const dx = p1.x - p0.x
  const dy = p1.y - p0.y
  const len = Math.hypot(dx, dy)
  if (len < 0.5) return { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }
  const nx = (-dy / len) * sag
  const ny = (dx / len) * sag
  return { x: (p0.x + p1.x) / 2 + nx, y: (p0.y + p1.y) / 2 + ny }
}

/** Point on a quadratic Bezier at t in [0, 1]. */
export function pointOnQuadraticBezier(
  t: number,
  p0: { readonly x: number; readonly y: number },
  cp: { readonly x: number; readonly y: number },
  p1: { readonly x: number; readonly y: number },
): { x: number; y: number } {
  const omt = 1 - t
  const x = omt * omt * p0.x + 2 * omt * t * cp.x + t * t * p1.x
  const y = omt * omt * p0.y + 2 * omt * t * cp.y + t * t * p1.y
  return { x, y }
}

/** Clamp a label rect so it stays on canvas with NOTE_LABEL_MARGIN px breathing room. */
export function clampLabelPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  canvasW: number,
  canvasH: number,
): { x: number; y: number } {
  let cx = x
  let cy = y
  const maxX = canvasW - width - NOTE_LABEL_MARGIN
  const maxY = canvasH - height - NOTE_LABEL_MARGIN
  cx = Math.max(NOTE_LABEL_MARGIN, Math.min(cx, maxX < 0 ? 0 : maxX))
  cy = Math.max(NOTE_LABEL_MARGIN, Math.min(cy, maxY < 0 ? 0 : maxY))
  cx = Math.max(0, Math.min(cx, Math.max(0, canvasW - width)))
  cy = Math.max(0, Math.min(cy, Math.max(0, canvasH - height)))
  return { x: cx, y: cy }
}

export class StringRenderer {
  private readonly effects = new Map<string, PluckEffect>()

  // Sparkle dust pool: one shared pool for all string shimmer + pluck starbursts.
  private readonly sparkles = new ParticlePool(400)

  // Per-string sparkle phase offsets so they don't all twinkle in unison.
  private readonly sparklePhase = new Map<string, number>()
  private readonly sparkleLastSpawn = new Map<string, number>()

  // Lite mode (mobile / low perf): fewer sparkles + smaller starbursts.
  private liteMode = false
  private sparklesPerString = SPARKLES_PER_STRING

  /** Hover point (fingertip near a string) for crosshair/glint feedback. */
  private hoverPoint: { x: number; y: number } | null = null

  /** NotePlucked — register a pluck on a fixed string. Triggers white flash +
   *  wobble + rings + starburst burst (spawned into the sparkle pool here). */
  notePlucked(
    stringId: string,
    hitPoint: { x: number; y: number },
    started: number,
    amplitude: number,
    accent: string = RING_COLOR,
  ): void {
    this.effects.set(stringId, {
      stringId,
      hitPoint: { x: hitPoint.x, y: hitPoint.y },
      started,
      amplitude: Math.max(8, Math.min(WOBBLE_AMPLITUDE_PX, amplitude)),
      accent,
    })

    // Starburst burst at hit point: fine particles in white + the string's
    // accent + gold (additive).
    const baseCount = this.liteMode ? STARBURST_COUNT_LITE : STARBURST_COUNT
    const count = baseCount + Math.floor(Math.random() * (this.liteMode ? 5 : 13))
    const baseAngle = Math.random() * Math.PI * 2
    for (let i = 0; i < count; i += 1) {
      const angle = baseAngle + (i / count) * Math.PI * 2
      const speed = 120 + Math.random() * 260 // px/sec
      const life = 300 + Math.random() * 250 // ms
      const size = 1 + Math.random() * 2
      const color = i % 3 === 0 ? accent : i % 3 === 1 ? '#ffd48a' : '#ffffff'
      this.sparkles.spawn(
        hitPoint.x,
        hitPoint.y,
        Math.cos(angle) * speed,
        Math.sin(angle) * speed,
        life,
        size,
        color,
      )
    }
  }

  /** Remove a pluck effect when its string is deleted/cleared. */
  retireEffect(stringId: string): void {
    this.effects.delete(stringId)
    this.sparklePhase.delete(stringId)
    this.sparkleLastSpawn.delete(stringId)
  }

  /** Drop all pluck effects (e.g. when all strings are cleared). */
  clearEffects(): void {
    this.effects.clear()
    this.sparklePhase.clear()
    this.sparkleLastSpawn.clear()
  }

  /** Apply theme accent colors to canvas-drawn string elements. */
  setThemeColors(accent: string): void {
    RING_COLOR = accent
  }

  /** Lite rendering mode for mobile / low perf: fewer sparkles, smaller bursts,
   *  and a hard cap on the sparkle pool. */
  setLiteMode(lite: boolean): void {
    this.liteMode = lite
    this.sparklesPerString = lite ? SPARKLES_PER_STRING_LITE : SPARKLES_PER_STRING
    this.sparkles.setMaxParticles(lite ? 180 : 400)
  }

  /** Cap the shared sparkle/starburst pool (perf guard particle cap). */
  setSparkleParticleCap(max: number): void {
    this.sparkles.setMaxParticles(max)
  }

  /** Set the hover point (fingertip near a string) for crosshair glint feedback. */
  setHoverPoint(x: number | null, y: number | null): void {
    this.hoverPoint = x === null || y === null ? null : { x, y }
  }

  /** Draw all fixed strings: 3-pass glow, endpoint orbs, pluck wobble, rings,
   *  sparkle dust, note labels. Prunes expired effects. */
  drawFixedStrings(
    ctx: CanvasRenderingContext2D,
    strings: ReadonlyArray<StringRecord>,
    now: number,
    canvasWidth: number,
    canvasHeight: number,
  ): void {
    const expired: string[] = []

    for (const s of strings) {
      const effect = this.effects.get(s.id)
      const age = effect === undefined ? -1 : now - effect.started
      const flashing = effect !== undefined && age < FLASH_DURATION_MS
      const wobble =
        effect === undefined || age >= WOBBLE_DURATION_MS
          ? 0
          : wobbleDisplacement(now, effect.started, WOBBLE_DURATION_MS, effect.amplitude, WOBBLE_FREQUENCY_HZ)

      if (age >= EFFECT_TTL_MS) {
        expired.push(s.id)
      }

      const style = noteStyleFor(s.degreeIndex)
      // Stored points are normalized; convert only at draw time.
      const p1 = toCanvasPx(s.p1, canvasWidth, canvasHeight)
      const p2 = toCanvasPx(s.p2, canvasWidth, canvasHeight)

      this.drawStringPath(ctx, p1, p2, wobble, flashing, style)

      // Endpoint orbs.
      this.drawOrb(ctx, p1, style)
      this.drawOrb(ctx, p2, style)

      // Pluck rings: shockwave (large, thin, white) + energy pulse (accent).
      const hitPoint = effect === undefined ? null : toCanvasPx(effect.hitPoint, canvasWidth, canvasHeight)
      if (hitPoint !== null && age < SHOCKWAVE_DURATION_MS) {
        const t = age / SHOCKWAVE_DURATION_MS
        this.drawRing(ctx, hitPoint, t * SHOCKWAVE_MAX_RADIUS, 1 - t, 1.5, '#ffffff')
      }
      if (hitPoint !== null && age < PULSE_DURATION_MS) {
        const t = age / PULSE_DURATION_MS
        this.drawRing(ctx, hitPoint, t * PULSE_MAX_RADIUS, 1 - t, 2.5, effect!.accent)
      }

      // Continuous sparkle dust along the string (tinted with the note accent).
      this.drawStringSparkles(ctx, s.id, p1, p2, now, style.accent)

      // Note label clamped to the canvas.
      this.drawNoteLabel(ctx, s.noteName, p1, p2, canvasWidth, canvasHeight)
    }

    for (const id of expired) {
      this.effects.delete(id)
    }
  }

  /** Draw one string as a 3-pass glow line (straight or wobble-displaced Bezier).
   *  During FLASH_DURATION_MS the core is pure white. */
  private drawStringPath(
    ctx: CanvasRenderingContext2D,
    p0: { readonly x: number; readonly y: number },
    p1: { readonly x: number; readonly y: number },
    wobbleOffset: number,
    flashing: boolean,
    style: NoteStyle,
  ): void {
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    if (wobbleOffset !== 0) {
      const cp = sagControlPoint(p0, p1, wobbleOffset)
      ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    } else {
      ctx.lineTo(p1.x, p1.y)
    }

    // Pass 1: wide soft halo in the note's accent color.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = style.glowWide
    ctx.lineWidth = FIXED_GLOW_WIDE_WIDTH
    ctx.stroke()
    ctx.restore()

    // Pass 2: mid glow in the note's accent color.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = style.glowMid
    ctx.lineWidth = FIXED_GLOW_MID_WIDTH
    ctx.stroke()
    ctx.restore()

    // Pass 3: bright core — pure white during flash, white otherwise.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = flashing ? '#ffffff' : STRING_CORE
    ctx.lineWidth = FIXED_GLOW_CORE_WIDTH
    ctx.stroke()
    ctx.restore()
  }

  /** Draw one endpoint orb: accent glow + white core. */
  private drawOrb(ctx: CanvasRenderingContext2D, p: { readonly x: number; readonly y: number }, style: NoteStyle): void {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.beginPath()
    ctx.arc(p.x, p.y, ORB_GLOW_RADIUS, 0, Math.PI * 2)
    ctx.fillStyle = style.orbGlow
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(p.x, p.y, ORB_CORE_RADIUS, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  /** Draw one expanding ring centered on `center`. */
  private drawRing(
    ctx: CanvasRenderingContext2D,
    center: { readonly x: number; readonly y: number },
    radius: number,
    alpha: number,
    lineWidth: number,
    color: string,
  ): void {
    if (radius < 0.5 || alpha <= 0) return
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = color
    ctx.lineWidth = lineWidth
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.arc(center.x, center.y, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  /** Draw continuous sparkle dust along one string (twinkling, drifting). */
  private drawStringSparkles(
    ctx: CanvasRenderingContext2D,
    id: string,
    p1: { readonly x: number; readonly y: number },
    p2: { readonly x: number; readonly y: number },
    now: number,
    accent: string,
  ): void {
    let phase = this.sparklePhase.get(id)
    if (phase === undefined) {
      phase = Math.random() * Math.PI * 2
      this.sparklePhase.set(id, phase)
    }

    const dx = p2.x - p1.x
    const dy = p2.y - p1.y
    const len = Math.hypot(dx, dy)
    if (len < 0.5) return

    const nx = (-dy / len)
    const ny = (dx / len)

    // Spawn ~sparklesPerString alive shimmer motes per string. Each mote lives
    // ~600 ms, so the spawn interval is 600/sparklesPerString ms. The old
    // per-frame loop spawned ~10x too many and saturated the shared pool.
    let lastSpawn = this.sparkleLastSpawn.get(id)
    if (lastSpawn === undefined) {
      lastSpawn = now - (600 / this.sparklesPerString) * Math.random()
      this.sparkleLastSpawn.set(id, lastSpawn)
    }
    const interval = 600 / this.sparklesPerString
    if (now - lastSpawn >= interval) {
      this.sparkleLastSpawn.set(id, now)
      const tt = Math.random()
      const sx = p1.x + dx * tt
      const sy = p1.y + dy * tt
      // Drift perpendicular to the string slightly; shimmer dust ignores
      // gravity so it hovers instead of streaking downward.
      const drift = Math.sin(now * 0.005 + phase) * 0.5
      const life = 400 + Math.random() * 400
      const size = SPARKLE_SIZE * (0.6 + Math.random() * 0.8)
      const color = Math.random() < 0.5 ? '#ffffff' : accent
      this.sparkles.spawn(
        sx + nx * drift * 3,
        sy + ny * drift * 3,
        nx * drift * 10,
        ny * drift * 10,
        life,
        size,
        color,
        0,
      )
    }
  }

  /** Draw the note name label clamped inside the canvas. */
  private drawNoteLabel(
    ctx: CanvasRenderingContext2D,
    noteName: string,
    p1: { readonly x: number; readonly y: number },
    p2: { readonly x: number; readonly y: number },
    canvasWidth: number,
    canvasHeight: number,
  ): void {
    const mx = (p1.x + p2.x) / 2
    const my = (p1.y + p2.y) / 2

    const previousFont = ctx.font
    ctx.font = NOTE_LABEL_FONT
    const metrics = ctx.measureText(noteName)
    const textWidth = metrics.width + NOTE_LABEL_PADDING * 2
    const textHeight = 14

    const { x, y } = clampLabelPosition(
      mx - textWidth / 2,
      my + NOTE_LABEL_OFFSET_Y,
      textWidth,
      textHeight,
      canvasWidth,
      canvasHeight,
    )

    // Background plate drawn source-over (it is dark — 'lighter' would glow).
    ctx.save()
    ctx.fillStyle = NOTE_LABEL_BG
    ctx.fillRect(x, y, textWidth, textHeight)
    ctx.restore()

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = NOTE_LABEL_FILL
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(noteName, x + textWidth / 2, y + textHeight / 2)
    ctx.restore()

    ctx.font = previousFont
  }

  /** Draw hover crosshair glint on the nearest string when a fingertip is within reach. */
  drawHoverGlint(ctx: CanvasRenderingContext2D, canvasWidth: number, canvasHeight: number): void {
    if (this.hoverPoint === null) return
    const p = toCanvasPx(this.hoverPoint, canvasWidth, canvasHeight)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1
    ctx.globalAlpha = 0.6
    const s = 6
    ctx.beginPath()
    ctx.moveTo(p.x - s, p.y)
    ctx.lineTo(p.x + s, p.y)
    ctx.moveTo(p.x, p.y - s)
    ctx.lineTo(p.x, p.y + s)
    ctx.stroke()
    ctx.restore()
  }

  /** Advance + draw all sparkle particles (called from the render loop's particle layer). */
  updateSparkles(dtSeconds: number): void {
    this.sparkles.update(dtSeconds)
  }

  drawSparkles(ctx: CanvasRenderingContext2D): void {
    this.sparkles.draw(ctx)
  }

  /** Bright-parts-only pass of the fixed strings for the bloom layer. */
  drawFixedBright(
    ctx: CanvasRenderingContext2D,
    strings: ReadonlyArray<StringRecord>,
    canvasWidth: number,
    canvasHeight: number,
  ): void {
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    for (const s of strings) {
      const p1 = toCanvasPx(s.p1, canvasWidth, canvasHeight)
      const p2 = toCanvasPx(s.p2, canvasWidth, canvasHeight)
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      ctx.lineTo(p2.x, p2.y)
      ctx.strokeStyle = STRING_CORE
      ctx.lineWidth = FIXED_GLOW_CORE_WIDTH
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(p1.x, p1.y, ORB_CORE_RADIUS, 0, Math.PI * 2)
      ctx.arc(p2.x, p2.y, ORB_CORE_RADIUS, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
    }
    ctx.restore()
  }

  /** Draw the active (stretching) string: white-pink laser beam with elastic sag. */
  drawActiveString(
    ctx: CanvasRenderingContext2D,
    stretch: ActiveStretch | null,
    now: number,
    canvasWidth: number,
    canvasHeight: number,
  ): void {
    if (stretch === null) return
    const p0 = toCanvasPx(stretch.p0, canvasWidth, canvasHeight)
    const p1 = toCanvasPx(stretch.p1, canvasWidth, canvasHeight)
    const dx = p1.x - p0.x
    const dy = p1.y - p0.y
    const len = Math.hypot(dx, dy)
    if (len < 0.5) return

    const sag = ACTIVE_SAG_RATIO * len * (1 + ACTIVE_SAG_BREATHE * Math.sin(now * ACTIVE_SAG_BREATHE_SPEED))
    const cp = sagControlPoint(p0, p1, sag)

    // Dashed amber reference line.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = ACTIVE_DASH
    ctx.lineWidth = ACTIVE_DASH_WIDTH
    ctx.setLineDash(ACTIVE_DASH_PATTERN)
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.lineTo(p1.x, p1.y)
    ctx.stroke()
    ctx.setLineDash([])

    // Amber outer glow.
    ctx.strokeStyle = ACTIVE_GLOW
    ctx.lineWidth = ACTIVE_SAG_WIDTH + 2
    ctx.globalAlpha = 0.35
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    ctx.stroke()

    // White-hot core.
    ctx.strokeStyle = ACTIVE_SAG_STROKE
    ctx.lineWidth = ACTIVE_SAG_WIDTH
    ctx.globalAlpha = 0.95
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    ctx.stroke()

    // Sparkles at both fingertips.
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(p0.x, p0.y, 3, 0, Math.PI * 2)
    ctx.arc(p1.x, p1.y, 3, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Preview label: the note this string will get (or a too-short warning).
    if (stretch.preview) {
      const label = stretch.preview.tooShort ? 'too short' : stretch.preview.noteName
      if (label) {
        this.drawNoteLabel(ctx, label, stretch.p0, stretch.p1, canvasWidth, canvasHeight)
      }
    }
  }

  /** Draw a circular pinch-hold progress ring on the string being deleted. */
  drawDeleteProgress(
    ctx: CanvasRenderingContext2D,
    progress: DeleteProgressView | null,
    now: number,
    canvasWidth: number,
    canvasHeight: number,
  ): void {
    if (progress === null) return
    const p = toCanvasPx(progress.point, canvasWidth, canvasHeight)
    const duration = progress.durationMs ?? 0
    const startedAt = progress.startedAt ?? 0
    const fraction = duration > 0
      ? Math.max(0, Math.min(1, (now - startedAt) / duration))
      : Math.max(0, Math.min(1, progress.progress))

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineCap = 'round'
    ctx.strokeStyle = DELETE_PROGRESS_BG
    ctx.lineWidth = DELETE_PROGRESS_WIDTH_PX
    ctx.beginPath()
    ctx.arc(p.x, p.y, DELETE_PROGRESS_RADIUS_PX, 0, Math.PI * 2)
    ctx.stroke()

    if (fraction > 0) {
      ctx.strokeStyle = DELETE_PROGRESS_COLOR
      ctx.lineWidth = DELETE_PROGRESS_WIDTH_PX
      ctx.beginPath()
      ctx.arc(
        p.x,
        p.y,
        DELETE_PROGRESS_RADIUS_PX,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * fraction,
      )
      ctx.stroke()
    }
    ctx.restore()
  }
}
