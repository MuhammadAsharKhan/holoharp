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
  GRAB_RING_DIAMETER_PX,
  GRAB_RING_OPACITY,
  NOTE_LABEL_FONT_CSS_PX,
  NOTE_LABEL_MARGIN_CSS_PX,
  NOTE_LABEL_RISE_CSS_PX,
  PLUCK_VOLUME_REF_SPEED,
  STRING_COUNT_FONT_CSS_PX,
  STRING_COUNT_LABEL_FADE_MS,
  STRING_COUNT_LABEL_MS,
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
  STRING_PLUCK_BEND_MAX_CSS_PX,
  STRING_PLUCK_BEND_MIN_CSS_PX,
  STRING_PLUCK_FADE_MS,
  STRING_PLUCK_FLASH_MS,
  STRING_PLUCK_FLASH_RADIUS_CSS_PX,
  STRING_PLUCK_FOLLOW_MAX_CSS_PX,
  STRING_PLUCK_FOLLOW_MS,
  STRING_PLUCK_WOBBLE_HZ,
} from '../config/feel'

const WHITE = '#FFFFFF'
const CORE_WHITE = '#F2F5FF'
const FONT_SERIF = 'Georgia, "Times New Roman", serif'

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
  /** Contact point in normalized canvas coordinates. */
  readonly hit: PointLike
  /** Finger speed at crossing (short sides/sec); harder pluck = larger bend. */
  readonly speed: number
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

/** Bend amplitude (CSS px) for a pluck speed; harder pluck = larger bend. */
export function pluckBendAmplitude(speedShortSidePerSec: number): number {
  const norm = Math.max(0, Math.min(1, speedShortSidePerSec / PLUCK_VOLUME_REF_SPEED))
  return STRING_PLUCK_BEND_MIN_CSS_PX + norm * (STRING_PLUCK_BEND_MAX_CSS_PX - STRING_PLUCK_BEND_MIN_CSS_PX)
}

/** Segments used to draw a bending string (ends stay exactly fixed). */
const PLUCK_PATH_SEGMENTS = 14

/**
 * Lateral offset weight along the string: 0 at both ends, 1 at the contact
 * point, linear on each side. The bend is pinned to where the finger crossed.
 */
function bendWeight(s: number, hitT: number): number {
  const denom = s <= hitT ? Math.max(hitT, 1e-3) : Math.max(1 - hitT, 1e-3)
  return Math.min(1, s <= hitT ? s / denom : (1 - s) / denom)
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
  notePlucked(stringId: string, hitPoint: PointLike, started: number, speed = 0): void {
    this.effects.set(stringId, { started, hit: { x: hitPoint.x, y: hitPoint.y }, speed })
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
    followPoints?: ReadonlyArray<PointLike>,
  ): void {
    const fadeMs = Math.max(1, STRING_PLUCK_FADE_MS)
    for (const s of strings) {
      const effect = this.effects.get(s.id)
      const age = effect === undefined ? Infinity : now - effect.started
      if (age >= fadeMs) this.effects.delete(s.id)

      const plucking = effect !== undefined && age >= 0 && age < fadeMs
      const energy = plucking ? 1 - age / fadeMs : 0

      const p1 = toCanvasPx(s.p1, canvasWidth, canvasHeight)
      const p2 = toCanvasPx(s.p2, canvasWidth, canvasHeight)
      const color = pitchColor(s.frequency)
      const grabbed = s.id === grabbedId
      const alpha = Math.min(
        1,
        (STRING_OPACITY + (1 - STRING_OPACITY) * energy) * (grabbed ? 1.25 : 1),
      )

      if (plucking && effect !== undefined) {
        this.strokeBendingString(ctx, p1, p2, effect, age, now, canvasWidth, canvasHeight, unit, color, alpha, followPoints)
      } else {
        ctx.save()
        ctx.beginPath()
        ctx.moveTo(p1.x, p1.y)
        ctx.lineTo(p2.x, p2.y)
        strokeStringGlow(ctx, color, STRING_GLOW_WIDTH_CSS_PX * unit, STRING_GLOW_OPACITY * alpha)
        ctx.restore()

        ctx.save()
        ctx.beginPath()
        ctx.moveTo(p1.x, p1.y)
        ctx.lineTo(p2.x, p2.y)
        strokeStringGlow(ctx, CORE_WHITE, STRING_CORE_WIDTH_CSS_PX * unit, alpha)
        ctx.restore()
      }

      drawEndpointDot(ctx, p1.x, p1.y, color, unit, alpha)
      drawEndpointDot(ctx, p2.x, p2.y, color, unit, alpha)

      if (plucking && effect !== undefined) {
        this.drawPluckFlash(ctx, effect, age, canvasWidth, canvasHeight, unit)
      }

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

  /**
   * String mid-pluck: a polyline that bends at the contact point. The bend is
   * the damped vibration plus a short finger-follow, both pinned to the hit
   * point and tapering to zero at the fixed ends.
   */
  private strokeBendingString(
    ctx: CanvasRenderingContext2D,
    p1: PointLike,
    p2: PointLike,
    effect: PluckEffect,
    age: number,
    now: number,
    canvasWidth: number,
    canvasHeight: number,
    unit: number,
    color: string,
    alpha: number,
    followPoints: ReadonlyArray<PointLike> | undefined,
  ): void {
    const dx = p2.x - p1.x
    const dy = p2.y - p1.y
    const len = Math.hypot(dx, dy)
    if (len < 0.5) return
    const ux = dx / len
    const uy = dy / len
    const nx = -uy
    const ny = ux

    const hit = toCanvasPx(effect.hit, canvasWidth, canvasHeight)
    const hitT = Math.max(0, Math.min(1, ((hit.x - p1.x) * ux + (hit.y - p1.y) * uy) / len))

    const fadeMs = Math.max(1, STRING_PLUCK_FADE_MS)
    const bendCss = pluckBendAmplitude(effect.speed) * unit
    const vib = wobbleDisplacement(now, effect.started, fadeMs, bendCss * 0.9, STRING_PLUCK_WOBBLE_HZ)

    // Finger-follow: string trails the plucking finger a few px, briefly.
    let fx = 0
    let fy = 0
    if (age < STRING_PLUCK_FOLLOW_MS && followPoints !== undefined && followPoints.length > 0) {
      let best: PointLike | null = null
      let bestD = Infinity
      for (const fp of followPoints) {
        const ddx = fp.x - hit.x
        const ddy = fp.y - hit.y
        const d = ddx * ddx + ddy * ddy
        if (d < bestD) {
          bestD = d
          best = fp
        }
      }
      if (best !== null) {
        const fdx = best.x - hit.x
        const fdy = best.y - hit.y
        const fl = Math.hypot(fdx, fdy)
        const cap = STRING_PLUCK_FOLLOW_MAX_CSS_PX * unit
        const scale = fl > cap && fl > 0 ? cap / fl : 1
        const env = 1 - age / STRING_PLUCK_FOLLOW_MS
        fx = fdx * scale * env
        fy = fdy * scale * env
      }
    }

    const points: Array<{ x: number; y: number }> = []
    for (let i = 0; i <= PLUCK_PATH_SEGMENTS; i += 1) {
      const s = i / PLUCK_PATH_SEGMENTS
      const w = bendWeight(s, hitT)
      const off = w * vib
      points.push({
        x: p1.x + dx * s + nx * off + fx * w,
        y: p1.y + dy * s + ny * off + fy * w,
      })
    }

    const trace = (): void => {
      ctx.beginPath()
      ctx.moveTo(points[0]!.x, points[0]!.y)
      for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i]!.x, points[i]!.y)
    }
    ctx.save()
    trace()
    strokeStringGlow(ctx, color, STRING_GLOW_WIDTH_CSS_PX * unit, STRING_GLOW_OPACITY * alpha)
    ctx.restore()

    ctx.save()
    trace()
    strokeStringGlow(ctx, CORE_WHITE, STRING_CORE_WIDTH_CSS_PX * unit, alpha)
    ctx.restore()
  }

  /** Brief white flash at the pluck contact point (<= STRING_PLUCK_FLASH_MS). */
  private drawPluckFlash(
    ctx: CanvasRenderingContext2D,
    effect: PluckEffect,
    age: number,
    canvasWidth: number,
    canvasHeight: number,
    unit: number,
  ): void {
    const flashMs = Math.max(1, STRING_PLUCK_FLASH_MS)
    if (age < 0 || age >= flashMs) return
    const t = age / flashMs
    const hit = toCanvasPx(effect.hit, canvasWidth, canvasHeight)
    const radius = STRING_PLUCK_FLASH_RADIUS_CSS_PX * unit * (0.5 + 1.4 * t)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = (1 - t) * 0.85
    ctx.fillStyle = WHITE
    ctx.beginPath()
    ctx.arc(hit.x, hit.y, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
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

  /**
   * Small italic string count at the top-left. Fades in on change, holds for
   * STRING_COUNT_LABEL_MS, then fades out.
   */
  drawStringCount(
    ctx: CanvasRenderingContext2D,
    count: number,
    now: number,
    _canvasWidth: number,
    _canvasHeight: number,
    unit = 1,
  ): void {
    if (count !== this.lastCount) {
      this.lastCount = count
      this.countChangedAt = now
    }
    const elapsed = now - this.countChangedAt
    const fadeIn = 120
    const hold = STRING_COUNT_LABEL_MS
    const fadeOut = STRING_COUNT_LABEL_FADE_MS
    let alpha = 0
    if (elapsed < fadeIn) alpha = elapsed / fadeIn
    else if (elapsed < hold) alpha = 1
    else if (elapsed < hold + fadeOut) alpha = 1 - (elapsed - hold) / fadeOut
    if (alpha <= 0) return

    const fontSize = STRING_COUNT_FONT_CSS_PX * unit
    const label = `${count} string${count === 1 ? '' : 's'}`
    ctx.save()
    ctx.font = `italic 500 ${fontSize}px ${FONT_SERIF}`
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = `rgba(242, 245, 255, ${0.6 * alpha})`
    ctx.textAlign = 'left'
    ctx.fillText(label, 14 * unit, 30 * unit)
    ctx.restore()
  }
}
