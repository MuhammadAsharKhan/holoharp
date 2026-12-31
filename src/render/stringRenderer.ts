/**
 * Coloured string rendering.
 *
 * Fixed strings: a 1.5px almost-white core over one soft ~5px glow stroke in
 * the string's pitch colour (lavender-violet low, soft blue middle, icy cyan
 * high). Each end carries a small 5px glowing dot and a small italic serif
 * note name just above the left end. On pluck the string vibrates and settles
 * back. While stretching, a soft ring marks each pinch point and a larger
 * italic note name floats above the middle, updating live.
 */

import type { StringRecord } from '../state/stringStore'
import { toCanvasPx } from '../coordinates'
import {
  DELETE_PROGRESS_RADIUS_PX,
  DELETE_PROGRESS_WIDTH_PX,
  GRAB_RING_DIAMETER_PX,
  GRAB_RING_OPACITY,
  NOTE_LABEL_FONT_CSS_PX,
  NOTE_LABEL_MARGIN_CSS_PX,
  NOTE_LABEL_OFFSET_CSS_PX,
  NOTE_LABEL_RISE_CSS_PX,
  STRETCH_DASH_GAP_CSS_PX,
  STRETCH_DASH_LENGTH_CSS_PX,
  STRETCH_DASH_WIDTH_CSS_PX,
  STRETCH_LABEL_OFFSET_CSS_PX,
  STRETCH_NOTE_FONT_CSS_PX,
  STRETCH_PINCH_RING_DIAMETER_PX,
  STRETCH_PINCH_RING_OPACITY,
  STRETCH_PINCH_RING_WIDTH_CSS_PX,
  STRING_COLOR_CEIL_HZ,
  STRING_COLOR_FLOOR_HZ,
  STRING_COLOR_HIGH,
  STRING_COLOR_LOW,
  STRING_COLOR_MID,
  STRING_CORE_WIDTH_CSS_PX,
  STRING_ENDPOINT_DOT_GLOW_CSS_PX,
  STRING_ENDPOINT_DOT_RADIUS_CSS_PX,
  STRING_GLOW_OPACITY,
  STRING_GLOW_WIDTH_CSS_PX,
  STRING_OPACITY,
  STRING_PLUCK_FADE_MS,
  STRING_PLUCK_WOBBLE_CSS_PX,
  STRING_PLUCK_WOBBLE_HZ,
} from '../config/feel'

const WHITE = '#FFFFFF'
const CORE_WHITE = '#F2F5FF'
const FONT_SERIF = 'Georgia, "Times New Roman", serif'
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
  const t = Math.max(
    0,
    Math.min(1, (logF - Math.log2(floorHz)) / (Math.log2(ceilHz) - Math.log2(floorHz))),
  )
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
  readonly preview: {
    readonly tooShort: boolean
    readonly noteName: string | null
    readonly frequency: number | null
  }
}

interface GrabView {
  readonly stringId: string
  readonly mode: 'end' | 'move'
  readonly point: { readonly x: number; readonly y: number }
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

/** Trace the string path (straight, or sagging quadratic while vibrating). */
function traceStringPath(
  ctx: CanvasRenderingContext2D,
  p1: PointLike,
  p2: PointLike,
  sag: number,
): void {
  ctx.beginPath()
  ctx.moveTo(p1.x, p1.y)
  if (sag !== 0) {
    const cp = sagControlPoint(p1, p2, sag)
    ctx.quadraticCurveTo(cp.x, cp.y, p2.x, p2.y)
  } else {
    ctx.lineTo(p2.x, p2.y)
  }
}

/** One soft glow stroke in the string colour under the almost-white core. */
function strokeStringGlow(
  ctx: CanvasRenderingContext2D,
  color: string,
  widthPx: number,
  alpha: number,
): void {
  ctx.strokeStyle = color
  ctx.globalAlpha = alpha
  ctx.lineWidth = widthPx
  ctx.lineCap = 'round'
  ctx.stroke()
}

/** Small glowing dot: soft halo plus an almost-white core. */
function drawEndpointDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  unit: number,
  alpha: number,
): void {
  ctx.save()
  ctx.globalAlpha = alpha * 0.4
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, STRING_ENDPOINT_DOT_GLOW_CSS_PX * unit, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = alpha
  ctx.fillStyle = CORE_WHITE
  ctx.beginPath()
  ctx.arc(x, y, STRING_ENDPOINT_DOT_RADIUS_CSS_PX * unit, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Soft ring around a pinch point (stretch or grab). */
function drawPinchRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  diameterPx: number,
  lineWidthPx: number,
  opacity: number,
  color: string,
  unit: number,
): void {
  ctx.save()
  ctx.strokeStyle = color
  ctx.globalAlpha = opacity
  ctx.lineWidth = lineWidthPx * unit
  ctx.beginPath()
  ctx.arc(x, y, (diameterPx / 2) * unit, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

export class StringRenderer {
  private readonly effects = new Map<string, PluckEffect>()
  private quality: 'high' | 'medium' | 'low' = 'high'
  private lastCount = -1
  private countChangedAt = -Infinity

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

  /** Quality tier from PerfGuard: controls optional spark/trail layers. */
  setQuality(quality: 'high' | 'medium' | 'low'): void {
    this.quality = quality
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
    grabbedId: string | null = null,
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
      const color = pitchColor(s.frequency)
      const grabbed = s.id === grabbedId
      const alpha = Math.min(
        1,
        (STRING_OPACITY + (1 - STRING_OPACITY) * energy) * (grabbed ? 1.25 : 1),
      )

      ctx.save()
      traceStringPath(ctx, p1, p2, wobble)
      strokeStringGlow(ctx, color, STRING_GLOW_WIDTH_CSS_PX * unit, STRING_GLOW_OPACITY * alpha)
      ctx.restore()

      ctx.save()
      traceStringPath(ctx, p1, p2, wobble)
      strokeStringGlow(ctx, CORE_WHITE, STRING_CORE_WIDTH_CSS_PX * unit, alpha)
      ctx.restore()

      drawEndpointDot(ctx, p1.x, p1.y, color, unit, alpha)
      drawEndpointDot(ctx, p2.x, p2.y, color, unit, alpha)

      const left = p1.x <= p2.x ? p1 : p2
      this.drawNoteLabel(
        ctx,
        s.noteName,
        left.x,
        left.y,
        canvasWidth,
        canvasHeight,
        unit,
      )
    }
  }

  /** Small italic serif note name just above a string end, no box. */
  private drawNoteLabel(
    ctx: CanvasRenderingContext2D,
    label: string,
    anchorX: number,
    anchorY: number,
    canvasWidth: number,
    canvasHeight: number,
    unit: number,
  ): void {
    if (!label) return
    const fontSize = NOTE_LABEL_FONT_CSS_PX * unit
    ctx.save()
    ctx.font = `italic 500 ${fontSize}px ${FONT_SERIF}`
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = 'rgba(242, 245, 255, 0.62)'
    const width = ctx.measureText(label).width
    const height = fontSize * 1.2
    const pos = clampLabelPosition(
      anchorX - width / 2,
      anchorY - NOTE_LABEL_RISE_CSS_PX * unit - height,
      width,
      height,
      canvasWidth,
      canvasHeight,
      NOTE_LABEL_MARGIN_CSS_PX * unit,
    )
    ctx.textAlign = 'left'
    ctx.fillText(label, pos.x, pos.y + height)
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

    const frequency = stretch.preview.frequency
    const color = frequency !== null ? pitchColor(frequency) : STRING_COLOR_MID

    ctx.save()
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.lineTo(p1.x, p1.y)
    strokeStringGlow(ctx, color, STRING_GLOW_WIDTH_CSS_PX * unit, STRING_GLOW_OPACITY)
    ctx.restore()

    ctx.save()
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.lineTo(p1.x, p1.y)
    ctx.globalAlpha = 0.9
    ctx.strokeStyle = CORE_WHITE
    ctx.lineWidth = STRING_CORE_WIDTH_CSS_PX * unit
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.restore()

    // Soft ring around each pinch point.
    drawPinchRing(
      ctx,
      p0.x,
      p0.y,
      STRETCH_PINCH_RING_DIAMETER_PX,
      STRETCH_PINCH_RING_WIDTH_CSS_PX,
      STRETCH_PINCH_RING_OPACITY,
      WHITE,
      unit,
    )
    drawPinchRing(
      ctx,
      p1.x,
      p1.y,
      STRETCH_PINCH_RING_DIAMETER_PX,
      STRETCH_PINCH_RING_WIDTH_CSS_PX,
      STRETCH_PINCH_RING_OPACITY,
      WHITE,
      unit,
    )

    // Larger italic note name above the middle, updating live.
    const label = stretch.preview.tooShort ? 'too short' : stretch.preview.noteName
    if (label) {
      const fontSize = STRETCH_NOTE_FONT_CSS_PX * unit
      const midX = (p0.x + p1.x) / 2
      const midY = (p0.y + p1.y) / 2
      ctx.save()
      ctx.font = `italic 600 ${fontSize}px ${FONT_SERIF}`
      ctx.textBaseline = 'alphabetic'
      ctx.fillStyle = 'rgba(242, 245, 255, 0.85)'
      const width = ctx.measureText(label).width
      const height = fontSize * 1.2
      const pos = clampLabelPosition(
        midX - width / 2,
        midY - height / 2 - STRETCH_LABEL_OFFSET_CSS_PX * unit,
        width,
        height,
        canvasWidth,
        canvasHeight,
        NOTE_LABEL_MARGIN_CSS_PX * unit,
      )
      ctx.textAlign = 'left'
      ctx.fillText(label, pos.x, pos.y + height)
      ctx.restore()
    }
  }

  /** Highlight the part of a string that is grabbed for adjusting. */
  drawGrab(
    ctx: CanvasRenderingContext2D,
    grab: GrabView | null,
    canvasWidth: number,
    canvasHeight: number,
    unit = 1,
  ): void {
    if (grab === null) return
    const p = toCanvasPx(grab.point, canvasWidth, canvasHeight)
    drawPinchRing(
      ctx,
      p.x,
      p.y,
      GRAB_RING_DIAMETER_PX,
      STRETCH_PINCH_RING_WIDTH_CSS_PX,
      GRAB_RING_OPACITY,
      WHITE,
      unit,
    )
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

// Re-exported for callers that still reference the dash metrics.
export { STRETCH_DASH_GAP_CSS_PX, STRETCH_DASH_LENGTH_CSS_PX, STRETCH_DASH_WIDTH_CSS_PX, NOTE_LABEL_OFFSET_CSS_PX, FONT_BODY, WHITE }
