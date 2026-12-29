/**
 * String rendering layer for HoloHarp Phase 4.
 *
 * Responsibilities:
 *   - Fixed strings: 3-pass glow (wide soft -> mid -> bright core), endpoint orbs,
 *     energy pulse ring on pluck, note label clamped to the canvas.
 *   - Active (stretching) string: dashed amber line plus an elastic-sag quadratic Bezier.
 *   - Pluck effects on fixed strings: decaying wobble (250-350 ms), expanding shockwave
 *     ring, and spawn requests for sparks (handled by the particle pool in renderer.ts).
 *
 * Pure helpers (wobble displacement, Bezier sag, label clamp) are exported and unit-tested.
 */

import type { StringRecord } from '../state/stringStore'

// Fixed string styling
const STRING_CORE = '#ffd48a'
const STRING_GLOW_RGBA = 'rgba(255, 191, 105, 0.30)'
const STRING_GLOW_WIDE_RGBA = 'rgba(255, 191, 105, 0.10)'

const FIXED_GLOW_WIDE_WIDTH = 18
const FIXED_GLOW_MID_WIDTH = 8
const FIXED_GLOW_CORE_WIDTH = 2.5

const ORB_GLOW_RADIUS = 7
const ORB_GLOW_RGBA = 'rgba(255, 191, 105, 0.35)'
const ORB_CORE_RADIUS = 3

// Note label
const NOTE_LABEL_FONT = '11px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace'
const NOTE_LABEL_FILL = 'rgba(255, 255, 255, 0.85)'
const NOTE_LABEL_BG = 'rgba(3, 7, 19, 0.75)'
const NOTE_LABEL_PADDING = 5
const NOTE_LABEL_MARGIN = 8
const NOTE_LABEL_OFFSET_Y = -16

// Pluck wobble on fixed strings (250-350 ms window).
const WOBBLE_DURATION_MS = 300
const WOBBLE_AMPLITUDE_PX = 9
const WOBBLE_FREQUENCY_HZ = 14

// Pluck rings (centered on the hit point).
const PULSE_DURATION_MS = 220
const PULSE_MAX_RADIUS = 42
const SHOCKWAVE_DURATION_MS = 340
const SHOCKWAVE_MAX_RADIUS = 120
let RING_COLOR = '#ffbf69'

// Effect retention: prune entries older than this.
const EFFECT_TTL_MS = 450

// Active (stretching) string styling
let ACTIVE_DASH = '#ffbf69'
const ACTIVE_DASH_WIDTH = 2
const ACTIVE_DASH_PATTERN = [9, 5]
let ACTIVE_SAG_STROKE = '#ffd48a'
const ACTIVE_SAG_WIDTH = 2.5
const ACTIVE_SAG_RATIO = 0.07
const ACTIVE_SAG_BREATHE = 0.025
const ACTIVE_SAG_BREATHE_SPEED = 0.006

export interface PluckEffect {
  readonly stringId: string
  readonly hitPoint: { readonly x: number; readonly y: number }
  readonly started: number
  readonly amplitude: number
}

export interface ActiveStretch {
  readonly p0: { readonly x: number; readonly y: number }
  readonly p1: { readonly x: number; readonly y: number }
}

/**
 * Decaying sinusoidal displacement for a plucked string.
 * Returns 0 at or before `pluckedAt` and at or after `pluckedAt + durationMs`.
 * Envelope goes linearly to zero, so displacement smoothly reaches 0 at the end.
 */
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

/**
 * Clamp a label rect so it stays on canvas with NOTE_LABEL_MARGIN px breathing room.
 * If the label is wider/taller than the canvas it is pinned to the top-left corner.
 */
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

  /**
   * Register a pluck on a fixed string. Triggers wobble + rings + spark burst
   * (sparks are spawned by the renderer via the particle pool).
   * `amplitude` scales the wobble (px), derived from pluck speed.
   */
  notePlucked(
    stringId: string,
    hitPoint: { x: number; y: number },
    started: number,
    amplitude: number,
  ): void {
    this.effects.set(stringId, {
      stringId,
      hitPoint: { x: hitPoint.x, y: hitPoint.y },
      started,
      amplitude: Math.max(2, Math.min(WOBBLE_AMPLITUDE_PX, amplitude)),
    })
  }

  /** Remove a pluck effect when its string is deleted/cleared. */
  retireEffect(stringId: string): void {
    this.effects.delete(stringId)
  }

  /** Drop all pluck effects (e.g. when all strings are cleared). */
  clearEffects(): void {
    this.effects.clear()
  }

  /** Apply theme accent colors to canvas-drawn string elements. */
  setThemeColors(accent: string): void {
    ACTIVE_DASH = accent
    ACTIVE_SAG_STROKE = accent
    RING_COLOR = accent
  }

  /**
   * Draw all fixed strings: 3-pass glow, endpoint orbs, pluck wobble shape,
   * pluck rings, note labels. Prunes expired effects.
   */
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
      const wobble =
        effect === undefined || age >= WOBBLE_DURATION_MS
          ? 0
          : wobbleDisplacement(now, effect.started, WOBBLE_DURATION_MS, effect.amplitude, WOBBLE_FREQUENCY_HZ)

      if (age >= EFFECT_TTL_MS) {
        expired.push(s.id)
      }

      this.drawStringPath(ctx, s.p1, s.p2, wobble)

      // Endpoint orbs.
      this.drawOrb(ctx, s.p1)
      this.drawOrb(ctx, s.p2)

      // Pluck rings: shockwave (large, thin) + energy pulse (small, bright).
      if (effect !== undefined && age < SHOCKWAVE_DURATION_MS) {
        const t = age / SHOCKWAVE_DURATION_MS
        this.drawRing(ctx, effect.hitPoint, t * SHOCKWAVE_MAX_RADIUS, 1 - t, 1.5)
      }
      if (effect !== undefined && age < PULSE_DURATION_MS) {
        const t = age / PULSE_DURATION_MS
        this.drawRing(ctx, effect.hitPoint, t * PULSE_MAX_RADIUS, 1 - t, 2.5)
      }

      // Note label clamped to the canvas.
      this.drawNoteLabel(ctx, s.noteName, s.p1, s.p2, canvasWidth, canvasHeight)
    }

    for (const id of expired) {
      this.effects.delete(id)
    }
  }

  /** Draw one string as a 3-pass glow line (straight or wobble-displaced Bezier). */
  private drawStringPath(
    ctx: CanvasRenderingContext2D,
    p0: { readonly x: number; readonly y: number },
    p1: { readonly x: number; readonly y: number },
    wobbleOffset: number,
  ): void {
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    if (wobbleOffset !== 0) {
      const cp = sagControlPoint(p0, p1, wobbleOffset)
      ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    } else {
      ctx.lineTo(p1.x, p1.y)
    }

    // Pass 1: wide soft glow.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = STRING_GLOW_WIDE_RGBA
    ctx.lineWidth = FIXED_GLOW_WIDE_WIDTH
    ctx.stroke()
    ctx.restore()

    // Pass 2: mid glow.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = STRING_GLOW_RGBA
    ctx.lineWidth = FIXED_GLOW_MID_WIDTH
    ctx.stroke()
    ctx.restore()

    // Pass 3: bright core.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = STRING_CORE
    ctx.lineWidth = FIXED_GLOW_CORE_WIDTH
    ctx.stroke()
    ctx.restore()
  }

  /** Draw one endpoint orb: soft glow + white core. */
  private drawOrb(ctx: CanvasRenderingContext2D, p: { readonly x: number; readonly y: number }): void {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.beginPath()
    ctx.arc(p.x, p.y, ORB_GLOW_RADIUS, 0, Math.PI * 2)
    ctx.fillStyle = ORB_GLOW_RGBA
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
  ): void {
    if (radius < 0.5 || alpha <= 0) return
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = RING_COLOR
    ctx.lineWidth = lineWidth
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.arc(center.x, center.y, radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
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
    const textHeight = 14 // approx line height for 11 px font

    const { x, y } = clampLabelPosition(
      mx - textWidth / 2,
      my + NOTE_LABEL_OFFSET_Y,
      textWidth,
      textHeight,
      canvasWidth,
      canvasHeight,
    )

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = NOTE_LABEL_BG
    ctx.fillRect(x, y, textWidth, textHeight)
    ctx.globalAlpha = 1
    ctx.fillStyle = NOTE_LABEL_FILL
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(noteName, mx, my + NOTE_LABEL_OFFSET_Y + textHeight / 2)
    ctx.restore()

    ctx.font = previousFont
  }

  /** Bright-parts-only pass of the fixed strings for the bloom layer. */
  drawFixedBright(
    ctx: CanvasRenderingContext2D,
    strings: ReadonlyArray<StringRecord>,
  ): void {
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    for (const s of strings) {
      ctx.beginPath()
      ctx.moveTo(s.p1.x, s.p1.y)
      ctx.lineTo(s.p2.x, s.p2.y)
      ctx.strokeStyle = STRING_CORE
      ctx.lineWidth = FIXED_GLOW_CORE_WIDTH
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(s.p1.x, s.p1.y, ORB_CORE_RADIUS, 0, Math.PI * 2)
      ctx.arc(s.p2.x, s.p2.y, ORB_CORE_RADIUS, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
    }
    ctx.restore()
  }

  /**
   * Draw the active (stretching) string: dashed amber straight line plus an
   * elastic-sag quadratic Bezier that breathes slightly over time.
   */
  drawActiveString(
    ctx: CanvasRenderingContext2D,
    stretch: ActiveStretch | null,
    now: number,
  ): void {
    if (stretch === null) return
    const { p0, p1 } = stretch
    const dx = p1.x - p0.x
    const dy = p1.y - p0.y
    const len = Math.hypot(dx, dy)
    if (len < 0.5) return

    const sag = ACTIVE_SAG_RATIO * len * (1 + ACTIVE_SAG_BREATHE * Math.sin(now * ACTIVE_SAG_BREATHE_SPEED))
    const cp = sagControlPoint(p0, p1, sag)

    // Dashed amber straight reference line.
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

    // Elastic sag curve.
    ctx.strokeStyle = ACTIVE_SAG_STROKE
    ctx.lineWidth = ACTIVE_SAG_WIDTH
    ctx.globalAlpha = 0.9
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    ctx.stroke()
    ctx.restore()
  }
}
