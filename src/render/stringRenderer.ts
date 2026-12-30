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
import {
  DELETE_PROGRESS_RADIUS_PX,
  DELETE_PROGRESS_WIDTH_PX,
  NOTE_LABEL_ALPHA,
  ORB_CORE_RADIUS_CSS_PX,
  ORB_GLOW_RADIUS_CSS_PX,
  STRING_ACCENT_DESAT,
  STRING_CORE_WIDTH_CSS_PX,
  STRING_GLOW_ALPHA,
  STRING_GLOW_WIDTH_CSS_PX,
} from '../config/feel'

// ---------------------------------------------------------------------------
// Fixed string styling — white-hot laser core with a per-note accent glow.
// Each scale degree maps to a distinct accent, so 5-note scales use 5 colours
// and 7-note scales use all 7 (see audio/scale.ts).
// ---------------------------------------------------------------------------

/** Color the core blends toward at full pluck energy. */
const PLUCK_CORE_WHITE = '#ffffff'

/** Raw saturated accents; NOTE_ACCENT_COLORS below is the calm, muted set. */
const RAW_ACCENT_COLORS = [
  '#22d3ee', // degree 0 — cyan
  '#38bdf8', // degree 1 — sky blue
  '#a78bfa', // degree 2 — violet
  '#fbbf24', // degree 3 — amber/gold
  '#fb7185', // degree 4 — rose/coral
  '#34d399', // degree 5 — emerald
  '#f472b6', // degree 6 — pink
] as const

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

/** Mix two #rrggbb colors; t=0 returns a, t=1 returns b. */
export function mixHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  const k = clamp01(t)
  return rgbToHex(ca.r + (cb.r - ca.r) * k, ca.g + (cb.g - ca.g) * k, ca.b + (cb.b - ca.b) * k)
}

/** Pull a color toward its own luma by `amount` (0 = unchanged, 1 = gray). */
export function desaturateHex(hex: string, amount: number): string {
  const { r, g, b } = hexToRgb(hex)
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const k = clamp01(amount)
  return rgbToHex(r + (luma - r) * k, g + (luma - g) * k, b + (luma - b) * k)
}

export const NOTE_ACCENT_COLORS = RAW_ACCENT_COLORS.map((hex) =>
  desaturateHex(hex, STRING_ACCENT_DESAT),
) as readonly string[]

function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha)})`
}

interface NoteStyle {
  readonly accent: string
  readonly glow: string
  readonly orbGlow: string
}

const NOTE_STYLES: readonly NoteStyle[] = NOTE_ACCENT_COLORS.map((accent) => ({
  accent,
  glow: hexToRgba(accent, STRING_GLOW_ALPHA),
  orbGlow: hexToRgba(accent, STRING_GLOW_ALPHA * 1.75),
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

// Glow/core/orb sizes come from feel.ts in CSS px and are scaled by `unit`
// (canvas device px per CSS px) at draw time.

// Note label
const NOTE_LABEL_FONT_SIZE_CSS_PX = 11
const noteLabelFill = () => `rgba(255, 255, 255, ${NOTE_LABEL_ALPHA})`
const NOTE_LABEL_BG = 'rgba(3, 7, 19, 0.8)'
const NOTE_LABEL_PADDING_CSS_PX = 5
const NOTE_LABEL_MARGIN_CSS_PX = 8
const NOTE_LABEL_OFFSET_Y_CSS_PX = -16
const NOTE_LABEL_HEIGHT_CSS_PX = 14

// Pluck wobble on fixed strings (350-450 ms window).
const WOBBLE_DURATION_MS = 400
const WOBBLE_AMPLITUDE_PX = 16
const WOBBLE_FREQUENCY_HZ = 14

// Pluck rings centered on the hit point.
const PULSE_DURATION_MS = 220
const PULSE_MAX_RADIUS = 42
const SHOCKWAVE_DURATION_MS = 340
const SHOCKWAVE_MAX_RADIUS = 140

// Pluck brighten is folded into the wobble energy envelope (0..1 over
// WOBBLE_DURATION_MS), so there is no separate flash timer.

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

/** Clamp a label rect so it stays on canvas with `margin` px breathing room. */
export function clampLabelPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  canvasW: number,
  canvasH: number,
  margin = NOTE_LABEL_MARGIN_CSS_PX,
): { x: number; y: number } {
  let cx = x
  let cy = y
  const maxX = canvasW - width - margin
  const maxY = canvasH - height - margin
  cx = Math.max(margin, Math.min(cx, maxX < 0 ? 0 : maxX))
  cy = Math.max(margin, Math.min(cy, maxY < 0 ? 0 : maxY))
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

  /** Draw all fixed strings: single soft glow, accent core that brightens to
   *  white only while plucked, small endpoint orbs, pluck wobble, rings,
   *  sparkle dust, note labels. Prunes expired effects.
   *  `unit` = canvas device px per CSS px (DPR); sizes are authored in CSS px. */
  drawFixedStrings(
    ctx: CanvasRenderingContext2D,
    strings: ReadonlyArray<StringRecord>,
    now: number,
    canvasWidth: number,
    canvasHeight: number,
    unit = 1,
  ): void {
    const expired: string[] = []

    for (const s of strings) {
      const effect = this.effects.get(s.id)
      const age = effect === undefined ? -1 : now - effect.started
      const wobble =
        effect === undefined || age >= WOBBLE_DURATION_MS
          ? 0
          : wobbleDisplacement(now, effect.started, WOBBLE_DURATION_MS, effect.amplitude, WOBBLE_FREQUENCY_HZ)
      // Pluck energy 0..1: 1 at the hit, fading over the wobble window. Drives
      // the brighten-to-white core; idle strings stay calm accent color.
      const energy =
        effect === undefined || age >= WOBBLE_DURATION_MS
          ? 0
          : Math.max(0, 1 - age / WOBBLE_DURATION_MS)

      if (age >= EFFECT_TTL_MS) {
        expired.push(s.id)
      }

      const style = noteStyleFor(s.degreeIndex)
      // Stored points are normalized; convert only at draw time.
      const p1 = toCanvasPx(s.p1, canvasWidth, canvasHeight)
      const p2 = toCanvasPx(s.p2, canvasWidth, canvasHeight)

      this.drawStringPath(ctx, p1, p2, wobble, energy, style, unit)

      // Endpoint orbs.
      this.drawOrb(ctx, p1, style, unit)
      this.drawOrb(ctx, p2, style, unit)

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
      this.drawNoteLabel(ctx, s.noteName, p1, p2, canvasWidth, canvasHeight, unit)
    }

    for (const id of expired) {
      this.effects.delete(id)
    }
  }

  /** Draw one string as a single soft glow pass plus a core line. Idle the
   *  core is the calm note accent; `energy` (0..1, set by a recent pluck)
   *  brightens it toward white and widens it slightly, then it fades back. */
  private drawStringPath(
    ctx: CanvasRenderingContext2D,
    p0: { readonly x: number; readonly y: number },
    p1: { readonly x: number; readonly y: number },
    wobbleOffset: number,
    energy: number,
    style: NoteStyle,
    unit: number,
  ): void {
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    if (wobbleOffset !== 0) {
      const cp = sagControlPoint(p0, p1, wobbleOffset)
      ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    } else {
      ctx.lineTo(p1.x, p1.y)
    }

    // One soft glow halo in the note's accent color (widens a touch on pluck).
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = hexToRgba(style.accent, STRING_GLOW_ALPHA * (1 + energy))
    ctx.lineWidth = STRING_GLOW_WIDTH_CSS_PX * unit * (1 + energy * 0.5)
    ctx.stroke()
    ctx.restore()

    // Core: calm accent at rest, blending to white as pluck energy rises.
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.strokeStyle = energy > 0.01 ? mixHex(style.accent, PLUCK_CORE_WHITE, energy) : style.accent
    ctx.lineWidth = STRING_CORE_WIDTH_CSS_PX * unit * (1 + energy * 0.5)
    ctx.stroke()
    ctx.restore()
  }

  /** Draw one endpoint orb: small accent glow + smaller accent core dot. */
  private drawOrb(ctx: CanvasRenderingContext2D, p: { readonly x: number; readonly y: number }, style: NoteStyle, unit: number): void {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.beginPath()
    ctx.arc(p.x, p.y, ORB_GLOW_RADIUS_CSS_PX * unit, 0, Math.PI * 2)
    ctx.fillStyle = style.orbGlow
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.fillStyle = style.accent
    ctx.beginPath()
    ctx.arc(p.x, p.y, ORB_CORE_RADIUS_CSS_PX * unit, 0, Math.PI * 2)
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
    unit = 1,
  ): void {
    const mx = (p1.x + p2.x) / 2
    const my = (p1.y + p2.y) / 2

    const fontSize = NOTE_LABEL_FONT_SIZE_CSS_PX * unit
    const padding = NOTE_LABEL_PADDING_CSS_PX * unit
    const textHeight = NOTE_LABEL_HEIGHT_CSS_PX * unit
    const margin = NOTE_LABEL_MARGIN_CSS_PX * unit

    const previousFont = ctx.font
    ctx.font = `${fontSize}px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace`
    const metrics = ctx.measureText(noteName)
    const textWidth = metrics.width + padding * 2

    const { x, y } = clampLabelPosition(
      mx - textWidth / 2,
      my + NOTE_LABEL_OFFSET_Y_CSS_PX * unit,
      textWidth,
      textHeight,
      canvasWidth,
      canvasHeight,
      margin,
    )

    // Background plate drawn source-over (it is dark — 'lighter' would glow).
    ctx.save()
    ctx.fillStyle = NOTE_LABEL_BG
    ctx.fillRect(x, y, textWidth, textHeight)
    ctx.restore()

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = noteLabelFill()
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

  /** Bright-parts-only pass of the fixed strings for the bloom layer.
   *  Draws the accent core + endpoint dots so the bloom matches what is
   *  actually on screen (calm accent, not constant white). */
  drawFixedBright(
    ctx: CanvasRenderingContext2D,
    strings: ReadonlyArray<StringRecord>,
    canvasWidth: number,
    canvasHeight: number,
    unit = 1,
  ): void {
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'
    for (const s of strings) {
      const accent = noteStyleFor(s.degreeIndex).accent
      const p1 = toCanvasPx(s.p1, canvasWidth, canvasHeight)
      const p2 = toCanvasPx(s.p2, canvasWidth, canvasHeight)
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      ctx.lineTo(p2.x, p2.y)
      ctx.strokeStyle = accent
      ctx.lineWidth = STRING_CORE_WIDTH_CSS_PX * unit
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(p1.x, p1.y, ORB_CORE_RADIUS_CSS_PX * unit, 0, Math.PI * 2)
      ctx.arc(p2.x, p2.y, ORB_CORE_RADIUS_CSS_PX * unit, 0, Math.PI * 2)
      ctx.fillStyle = accent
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
    unit = 1,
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
    ctx.lineWidth = ACTIVE_DASH_WIDTH * unit
    ctx.setLineDash(ACTIVE_DASH_PATTERN.map((d) => d * unit))
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.lineTo(p1.x, p1.y)
    ctx.stroke()
    ctx.setLineDash([])

    // Amber outer glow.
    ctx.strokeStyle = ACTIVE_GLOW
    ctx.lineWidth = (ACTIVE_SAG_WIDTH + 2) * unit
    ctx.globalAlpha = 0.35
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    ctx.stroke()

    // White-hot core.
    ctx.strokeStyle = ACTIVE_SAG_STROKE
    ctx.lineWidth = ACTIVE_SAG_WIDTH * unit
    ctx.globalAlpha = 0.95
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.quadraticCurveTo(cp.x, cp.y, p1.x, p1.y)
    ctx.stroke()

    // Sparkles at both fingertips.
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(p0.x, p0.y, 3 * unit, 0, Math.PI * 2)
    ctx.arc(p1.x, p1.y, 3 * unit, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // Preview label: the note this string will get (or a too-short warning).
    if (stretch.preview) {
      const label = stretch.preview.tooShort ? 'too short' : stretch.preview.noteName
      if (label) {
        this.drawNoteLabel(ctx, label, stretch.p0, stretch.p1, canvasWidth, canvasHeight, unit)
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
