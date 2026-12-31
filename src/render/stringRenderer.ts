/**
 * Monochrome string rendering for the engraved-sheet design.
 *
 * Fixed strings: 1.5px white at 80%, 4px white endpoint circles, 13px grey
 * note name below the midpoint. On pluck the string goes fully white, vibrates
 * and settles back over 600 ms. No glow, sparks, rings, or per-note colours.
 *
 * Stretching string: dashed white line with the preview note beside the middle.
 */

import type { StringRecord } from '../state/stringStore'
import { toCanvasPx } from '../coordinates'
import {
  DELETE_PROGRESS_RADIUS_PX,
  DELETE_PROGRESS_WIDTH_PX,
  NOTE_LABEL_FONT_CSS_PX,
  NOTE_LABEL_MARGIN_CSS_PX,
  NOTE_LABEL_OFFSET_CSS_PX,
  STRETCH_DASH_GAP_CSS_PX,
  STRETCH_DASH_LENGTH_CSS_PX,
  STRETCH_DASH_WIDTH_CSS_PX,
  STRETCH_LABEL_OFFSET_CSS_PX,
  STRING_COLOR_CEIL_HZ,
  STRING_COLOR_FLOOR_HZ,
  STRING_COLOR_HIGH,
  STRING_COLOR_LOW,
  STRING_COLOR_MID,
  STRING_CORE_WIDTH_CSS_PX,
  STRING_ENDPOINT_RADIUS_CSS_PX,
  STRING_OPACITY,
  STRING_PLUCK_FADE_MS,
  STRING_PLUCK_WOBBLE_CSS_PX,
  STRING_PLUCK_WOBBLE_HZ,
} from '../config/feel'

const WHITE = '#FFFFFF'
const GREY_TEXT = '#A6A6A6'
const FONT_BODY = '"Instrument Sans", "Helvetica Neue", Arial, sans-serif'

function hexToRgb(hex: string): [number, number, number] {
  const value = parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function mixHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  const k = Math.max(0, Math.min(1, t))
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * k)
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * k)
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * k)
  return `rgb(${r},${g},${bl})`
}

/**
 * String colour by pitch, blended smoothly: low notes lavender-violet,
 * middle soft blue, high icy cyan. Position is logarithmic in frequency so
 * the blend tracks pitch, not scale index.
 */
export function pitchColor(frequency: number): string {
  const floorHz = Math.max(1e-9, STRING_COLOR_FLOOR_HZ)
  const ceilHz = Math.max(floorHz, STRING_COLOR_CEIL_HZ)
  const logF = Math.log2(Math.max(1e-9, frequency))
  const t = Math.max(0, Math.min(1, (logF - Math.log2(floorHz)) / (Math.log2(ceilHz) - Math.log2(floorHz))))
  return t < 0.5
    ? mixHex(STRING_COLOR_LOW, STRING_COLOR_MID, t * 2)
    : mixHex(STRING_COLOR_MID, STRING_COLOR_HIGH, (t - 0.5) * 2)
}

interface PluckEffect {
  readonly started: number
}

interface StretchView {
  readonly p0: { readonly x: number; readonly y: number }
  readonly p1: { readonly x: number; readonly y: number }
  readonly preview: { readonly tooShort: boolean; readonly noteName: string | null }
}

interface DeleteProgressView {
  readonly point: { readonly x: number; readonly y: number }
  readonly progress: number
  readonly startedAt?: number
  readonly durationMs?: number
}

interface PointLike {
  readonly x: number
  readonly y: number
}

/** Sideways displacement of a plucked string at time `now`. */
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
  p0: PointLike,
  p1: PointLike,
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
  p0: PointLike,
  cp: PointLike,
  p1: PointLike,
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

  /** Register a pluck on a fixed string. */
  notePlucked(stringId: string, _hitPoint: PointLike, started: number): void {
    this.effects.set(stringId, { started })
  }

  retireEffect(stringId: string): void {
    this.effects.delete(stringId)
  }

  clearEffects(): void {
    this.effects.clear()
  }

  // Kept as no-ops so performance-guard callers stay simple.
  setLiteMode(_lite: boolean): void {}
  setSparkleParticleCap(_max: number): void {}
  setHoverPoint(_x: number | null, _y: number | null): void {}

  drawFixedStrings(
    ctx: CanvasRenderingContext2D,
    strings: ReadonlyArray<StringRecord>,
    now: number,
    canvasWidth: number,
    canvasHeight: number,
    unit = 1,
  ): void {
    const fadeMs = Math.max(1, STRING_PLUCK_FADE_MS)
    for (const s of strings) {
      const effect = this.effects.get(s.id)
      const age = effect === undefined ? Infinity : now - effect.started
      if (age >= fadeMs) this.effects.delete(s.id)

      const energy = effect !== undefined && age >= 0 && age < fadeMs ? 1 - age / fadeMs : 0
      const wobble =
        effect !== undefined && age >= 0 && age < fadeMs
          ? wobbleDisplacement(
              now,
              effect.started,
              fadeMs,
              STRING_PLUCK_WOBBLE_CSS_PX * unit,
              STRING_PLUCK_WOBBLE_HZ,
            )
          : 0

      const p1 = toCanvasPx(s.p1, canvasWidth, canvasHeight)
      const p2 = toCanvasPx(s.p2, canvasWidth, canvasHeight)

      ctx.save()
      ctx.beginPath()
      ctx.moveTo(p1.x, p1.y)
      if (wobble !== 0) {
        const cp = sagControlPoint(p1, p2, wobble)
        ctx.quadraticCurveTo(cp.x, cp.y, p2.x, p2.y)
      } else {
        ctx.lineTo(p2.x, p2.y)
      }
      ctx.strokeStyle = pitchColor(s.frequency)
      ctx.globalAlpha = STRING_OPACITY + (1 - STRING_OPACITY) * energy
      ctx.lineWidth = STRING_CORE_WIDTH_CSS_PX * unit
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.restore()

      // 4px white endpoint circles.
      ctx.save()
      ctx.fillStyle = WHITE
      ctx.beginPath()
      ctx.arc(p1.x, p1.y, STRING_ENDPOINT_RADIUS_CSS_PX * unit, 0, Math.PI * 2)
      ctx.arc(p2.x, p2.y, STRING_ENDPOINT_RADIUS_CSS_PX * unit, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()

      this.drawNoteLabel(
        ctx,
        s.noteName,
        (p1.x + p2.x) / 2,
        (p1.y + p2.y) / 2,
        canvasWidth,
        canvasHeight,
        unit,
      )
    }
  }

  private drawNoteLabel(
    ctx: CanvasRenderingContext2D,
    label: string,
    midX: number,
    midY: number,
    canvasWidth: number,
    canvasHeight: number,
    unit: number,
    beside = false,
  ): void {
    if (!label) return
    const fontSize = NOTE_LABEL_FONT_CSS_PX * unit
    ctx.save()
    ctx.font = `400 ${fontSize}px ${FONT_BODY}`
    ctx.textBaseline = 'top'
    ctx.fillStyle = GREY_TEXT
    const width = ctx.measureText(label).width
    const height = fontSize * 1.3
    const x = beside
      ? clampLabelPosition(midX + STRETCH_LABEL_OFFSET_CSS_PX * unit, midY - height / 2, width, height, canvasWidth, canvasHeight, NOTE_LABEL_MARGIN_CSS_PX * unit).x
      : clampLabelPosition(midX - width / 2, midY + NOTE_LABEL_OFFSET_CSS_PX * unit, width, height, canvasWidth, canvasHeight, NOTE_LABEL_MARGIN_CSS_PX * unit).x
    const y = beside
      ? clampLabelPosition(x, midY - height / 2, width, height, canvasWidth, canvasHeight, NOTE_LABEL_MARGIN_CSS_PX * unit).y
      : clampLabelPosition(x, midY + NOTE_LABEL_OFFSET_CSS_PX * unit, width, height, canvasWidth, canvasHeight, NOTE_LABEL_MARGIN_CSS_PX * unit).y
    ctx.textAlign = 'left'
    ctx.fillText(label, x, y)
    ctx.restore()
  }

  drawActiveString(
    ctx: CanvasRenderingContext2D,
    stretch: StretchView | null,
    _now: number,
    canvasWidth: number,
    canvasHeight: number,
    unit = 1,
  ): void {
    if (stretch === null) return
    const p0 = toCanvasPx(stretch.p0, canvasWidth, canvasHeight)
    const p1 = toCanvasPx(stretch.p1, canvasWidth, canvasHeight)
    const len = Math.hypot(p1.x - p0.x, p1.y - p0.y)
    if (len < 0.5) return

    ctx.save()
    ctx.strokeStyle = WHITE
    ctx.globalAlpha = 1
    ctx.lineWidth = STRETCH_DASH_WIDTH_CSS_PX * unit
    ctx.setLineDash([
      STRETCH_DASH_LENGTH_CSS_PX * unit,
      STRETCH_DASH_GAP_CSS_PX * unit,
    ])
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.lineTo(p1.x, p1.y)
    ctx.stroke()
    ctx.restore()

    const label = stretch.preview.tooShort ? 'too short' : stretch.preview.noteName
    if (label) {
      this.drawNoteLabel(
        ctx,
        label,
        (p0.x + p1.x) / 2,
        (p0.y + p1.y) / 2,
        canvasWidth,
        canvasHeight,
        unit,
        true,
      )
    }
  }

  drawDeleteProgress(
    ctx: CanvasRenderingContext2D,
    progress: DeleteProgressView | null,
    now: number,
    canvasWidth: number,
    canvasHeight: number,
    unit = 1,
  ): void {
    if (progress === null) return
    const p = toCanvasPx(progress.point, canvasWidth, canvasHeight)
    const duration = progress.durationMs ?? 0
    const startedAt = progress.startedAt ?? 0
    const fraction =
      duration > 0
        ? Math.max(0, Math.min(1, (now - startedAt) / duration))
        : Math.max(0, Math.min(1, progress.progress))

    ctx.save()
    ctx.strokeStyle = WHITE
    ctx.lineCap = 'round'
    ctx.lineWidth = DELETE_PROGRESS_WIDTH_PX * unit
    ctx.globalAlpha = 0.25
    ctx.beginPath()
    ctx.arc(p.x, p.y, DELETE_PROGRESS_RADIUS_PX * unit, 0, Math.PI * 2)
    ctx.stroke()
    if (fraction > 0) {
      ctx.globalAlpha = 1
      ctx.beginPath()
      ctx.arc(
        p.x,
        p.y,
        DELETE_PROGRESS_RADIUS_PX * unit,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * fraction,
      )
      ctx.stroke()
    }
    ctx.restore()
  }
}
