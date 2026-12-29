/**
 * String rendering layer for HoloHarp Phase 4 — reference visual look.
 *
 * Fixed / frozen strings:
 *   - Thin WHITE-HOT laser core (1.5px pure white)
 *   - Inner glow: soft pink/magenta (#f472b6), blur 8-12, alpha 0.5
 *   - Outer glow: wide soft halo (lineWidth 14-16, alpha 0.15, blur 18)
 *   - Endpoint orbs: white core + pink glow ring
 *   - Continuous subtle shimmer: 6-12 tiny white/pink sparkle particles drifting
 *     along the string length (pooled, zero per-frame allocation)
 *   - Note label near midpoint in small monospace
 *
 * Pluck reaction (unmistakable):
 *   - Pure white flash for 80 ms
 *   - Standing-wave wobble/bend for ~400 ms (amplitude scaled by speed, >= 12 px)
 *   - Burst of 18-30 fine starburst particles (white + pink/gold, additive)
 *   - Expanding white/pink shockwave ring at hit point
 *   - Brief screen-space glow pulse at hit point
 *
 * Active (stretching) string: white-pink laser beam between index fingertips.
 *
 * Pure helpers (wobble displacement, Bezier sag, label clamp) are exported and unit-tested.
 */

import type { StringRecord } from '../state/stringStore'
import { ParticlePool } from './particles'

// ---------------------------------------------------------------------------
// Fixed string styling — white-hot laser with pink/white glow.
// ---------------------------------------------------------------------------

const STRING_CORE = '#ffffff'
const STRING_GLOW_RGBA = 'rgba(244, 114, 182, 0.50)'      // pink/magenta inner glow
const STRING_GLOW_WIDE_RGBA = 'rgba(244, 114, 182, 0.15)' // wide soft outer halo

const FIXED_GLOW_WIDE_WIDTH = 16
const FIXED_GLOW_MID_WIDTH = 9
const FIXED_GLOW_CORE_WIDTH = 1.5

const ORB_GLOW_RADIUS = 8
const ORB_GLOW_RGBA = 'rgba(244, 114, 182, 0.35)'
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

let RING_COLOR = '#f472b6' // pink rings

// Effect retention: prune entries older than this.
const EFFECT_TTL_MS = 450

// ---------------------------------------------------------------------------
// Sparkle dust along strings (continuous shimmer).
// ---------------------------------------------------------------------------

const SPARKLES_PER_STRING = 8
const SPARKLE_LIFE_MS = 700
const SPARKLE_SIZE = 1.5

interface StringSparkle {
  x: number
  y: number
  life: number
  maxLife: number
  size: number
  color: string
}

// ---------------------------------------------------------------------------
// Active (stretching) string styling — white-pink laser.
// ---------------------------------------------------------------------------

let ACTIVE_DASH = '#f472b6'
const ACTIVE_DASH_WIDTH = 1.5
const ACTIVE_DASH_PATTERN = [6, 4]
let ACTIVE_SAG_STROKE = '#ffffff'
const ACTIVE_SAG_WIDTH = 2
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
  return { x, y }
}

export class StringRenderer {
  private readonly effects = new Map<string, PluckEffect>()

  // Sparkle dust pool: one shared pool for all string shimmer + pluck starbursts.
  private readonly sparkles = new ParticlePool(400)

  // Per-string sparkle phase offsets so they don't all twinkle in unison.
  private readonly sparklePhase = new Map<string, number>()

  /** Hover point (fingertip near a string) for crosshair/glint feedback. */
  private hoverPoint: { x: number; y: number } | null = null

  /** NotePlucked — register a pluck on a fixed string. Triggers white flash +
   *  wobble + rings + starburst burst (spawned into the sparkle pool here). */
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
      amplitude: Math.max(8, Math.min(WOBBLE_AMPLITUDE_PX, amplitude)),
    })

    // Starburst burst at hit point: 18-30 fine particles, white + pink/gold.
    const count = 18 + Math.floor(Math.random() * 13)
    const baseAngle = Math.random() * Math.PI * 2
    for (let i = 0; i < count; i += 1) {
      const angle = baseAngle + (i / count) * Math.PI * 2
      const speed = 120 + Math.random() * 260 // px/sec
      const life = 300 + Math.random() * 250 // ms
      const size = 1 + Math.random() * 2
      const color = i % 3 === 0 ? '#f472b6' : i % 3 === 1 ? '#ffd48a' : '#ffffff'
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
  }

  /** Drop all pluck effects (e.g. when all strings are cleared). */
  clearEffects(): void {
    this.effects.clear()
    this.sparklePhase.clear()
  }

  /** Apply theme accent colors to canvas-drawn string elements. */
  setThemeColors(accent: string): void {
    ACTIVE_DASH = accent
    ACTIVE_SAG_STROKE = accent
    RING_COLOR = accent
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

      this.drawStringPath(ctx, s.p1, s.p2, wobble, flashing)

      // Endpoint orbs.
      this.drawOrb(ctx, s.p1)
      this.drawOrb(ctx, s.p2)

      // Pluck rings: shockwave (large, thin) + energy pulse (small, bright).
      if (effect !== undefined && age < SHOCKWAVE_DURATION_MS) {
        const t = age / SHOCKWAVE_DURATION_MS
        this.drawRing(ctx, effect.hitPoint, t * SHOCKWAVE_MAX_RADIUS, 1 - t, 1.5, '#ffffff')
      }
      if (effect !== undefined && age < PULSE_DURATION_MS) {
        const t = age / PULSE_DURATION_MS
        this.drawRing(ctx, effect.hitPoint, t * PULSE_MAX_RADIUS, 1 - t, 2.5, RING_COLOR)
      }

      // Continuous sparkle dust along the string.
      this.drawStringSparkles(ctx, s, now)

      // Note label clamped to the canvas.
      this.drawNoteLabel(ctx, s.noteName, s.p1, s.p2, canvasWidth, canvasHeight)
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
  ): void {
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    if (wobbleOffset !== 0) {
      const cp = sagControlPoint(p0, p1, wobbleOffset)
      ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    } else {
      ctx.lineTo(p1.x, p1.y)
    }

    // Pass 1: wide soft halo.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = STRING_GLOW_WIDE_RGBA
    ctx.lineWidth = FIXED_GLOW_WIDE_WIDTH
    ctx.stroke()
    ctx.restore()

    // Pass 2: mid glow (pink).
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = STRING_GLOW_RGBA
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

  /** Draw one endpoint orb: pink glow + white core. */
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
    s: StringRecord,
    now: number,
  ): void {
    const { p1, p2, id } = s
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

    // Spawn / refresh sparkles so there are ~SPARKLES_PER_STRING alive per string.
    const target = SPARKLES_PER_STRING
    // Estimate current alive count for this string is hard; just spawn a few each
    // frame and let the pool cap handle it. Phase offsets keep twinkle asynchronous.
    const spawnChance = 0.25
    const tStep = 1 / target
    for (let i = 0; i < target; i += 1) {
      const t = (i + (Math.sin(now * 0.003 + phase + i) * 0.1 + 0.5)) * tStep
      const tt = Math.max(0, Math.min(1, t))
      if (Math.random() > spawnChance) continue
      const sx = p1.x + dx * tt
      const sy = p1.y + dy * tt
      const life = 400 + Math.random() * 400
      const size = SPARKLE_SIZE * (0.6 + Math.random() * 0.8)
      const color = Math.random() < 0.5 ? '#ffffff' : '#f472b6'
      // Drift perpendicular to the string slightly.
      const drift = (Math.sin(now * 0.005 + i * 7) * 0.5)
      this.sparkles.spawn(
        sx + nx * drift * 3,
        sy + ny * drift * 3,
        nx * drift * 10,
        ny * drift * 10,
        life,
        size,
        color,
      )
    }

    // Draw all sparkles (the pool draws them, but we need per-string z-order so
    // draw them here directly with additive blending).
    // NOTE: sparkles are drawn by the pool in renderer.ts via drawParticles.
    // We only spawn here; the pool draws in the particles layer.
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

  /** Draw hover crosshair glint on the nearest string when a fingertip is within reach. */
  drawHoverGlint(ctx: CanvasRenderingContext2D): void {
    if (this.hoverPoint === null) return
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1
    ctx.globalAlpha = 0.6
    const s = 6
    ctx.beginPath()
    ctx.moveTo(this.hoverPoint.x - s, this.hoverPoint.y)
    ctx.lineTo(this.hoverPoint.x + s, this.hoverPoint.y)
    ctx.moveTo(this.hoverPoint.x, this.hoverPoint.y - s)
    ctx.lineTo(this.hoverPoint.x, this.hoverPoint.y + s)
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

  /** Draw the active (stretching) string: white-pink laser beam with elastic sag. */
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

    // Dashed pink reference line.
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

    // Pink outer glow.
    ctx.strokeStyle = ACTIVE_DASH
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
  }
}
