/**
 * Fingertip overlay: a small glowing dot on each of the five fingertips with
 * a thin trail lasting ~180 ms that fades and tapers. No skeleton lines.
 * The index fingertip dot is slightly larger. Trails are visual only —
 * plucking stays index-only unless PLUCK_ACTIVE_FINGERS is widened.
 */

import { toCanvasPx } from '../coordinates'
import {
  HAND_DOT_RADIUS_CSS_PX,
  HAND_INDEX_DOT_RADIUS_CSS_PX,
  HAND_TRAIL_FADE_MS,
  HAND_TRAIL_MAX_POINTS,
  HAND_TRAIL_MIN_STEP_CSS_PX,
} from '../config/feel'
import type { SmoothHandTip } from './smoothHands'

const CORE_WHITE = '#F2F5FF'
const TRAIL_COLOR = 'rgb(242, 245, 255)'

interface TrailPoint {
  x: number
  y: number
  time: number
}

interface OverlayHand {
  readonly id: number
  readonly tips: ReadonlyArray<SmoothHandTip>
}

const INDEX_TIP = 8

export class HandOverlay {
  private quality: 'high' | 'medium' | 'low' = 'high'
  private trailScale = 1
  /** Per hand id -> per tip id -> recent positions (canvas px). */
  private readonly trails = new Map<number, Map<number, TrailPoint[]>>()

  /** No-op kept for older callers; colours are fixed in this design. */
  setThemeColors(
    _primary: string,
    _secondary: string,
    _pinch: string,
    _warm: string,
    _cool: string,
  ): void {}

  setQuality(quality: 'high' | 'medium' | 'low', trailScale = 1): void {
    this.quality = quality
    this.trailScale = Math.max(0, Math.min(1, trailScale))
  }

  draw(
    ctx: CanvasRenderingContext2D,
    hands: ReadonlyArray<OverlayHand>,
    now: number,
    width: number,
    height: number,
    unit = 1,
  ): void {
    const liveIds = new Set<number>()
    for (const hand of hands) {
      liveIds.add(hand.id)
      this.recordTrail(hand.id, hand.tips, width, height, now, unit)
      this.drawHand(ctx, hand, now, width, height, unit)
    }
    // Drop trail state for hands that are gone.
    for (const id of this.trails.keys()) {
      if (!liveIds.has(id)) this.trails.delete(id)
    }
  }

  private recordTrail(
    handId: number,
    tips: ReadonlyArray<SmoothHandTip>,
    width: number,
    height: number,
    now: number,
    unit: number,
  ): void {
    let byTip = this.trails.get(handId)
    if (byTip === undefined) {
      byTip = new Map()
      this.trails.set(handId, byTip)
    }
    const minStep = HAND_TRAIL_MIN_STEP_CSS_PX * unit
    for (const tip of tips) {
      const p = toCanvasPx(tip, width, height)
      let trail = byTip.get(tip.tip)
      if (trail === undefined) {
        trail = []
        byTip.set(tip.tip, trail)
      }
      const last = trail[trail.length - 1]
      if (last !== undefined) {
        const dx = p.x - last.x
        const dy = p.y - last.y
        if (dx * dx + dy * dy < minStep * minStep && now - last.time < 24) continue
      }
      trail.push({ x: p.x, y: p.y, time: now })
      const cutoff = now - HAND_TRAIL_FADE_MS
      while (trail.length > 0 && trail[0]!.time < cutoff) trail.shift()
      const maxPoints = Math.max(2, Math.round(HAND_TRAIL_MAX_POINTS * this.trailScale))
      while (trail.length > maxPoints) trail.shift()
    }
  }

  private drawHand(
    ctx: CanvasRenderingContext2D,
    hand: OverlayHand,
    now: number,
    width: number,
    height: number,
    unit: number,
  ): void {
    const byTip = this.trails.get(hand.id)
    const drawTrails = this.quality !== 'low'

    ctx.save()
    ctx.lineCap = 'round'

    for (const tip of hand.tips) {
      const p = toCanvasPx(tip, width, height)
      const isIndex = tip.tip === INDEX_TIP
      const radius = (isIndex ? HAND_INDEX_DOT_RADIUS_CSS_PX : HAND_DOT_RADIUS_CSS_PX) * unit

      if (drawTrails && byTip !== undefined) {
        const trail = byTip.get(tip.tip)
        if (trail !== undefined && trail.length > 1) {
          // Thin tapering trail: per-segment alpha fades with age and position.
          ctx.strokeStyle = TRAIL_COLOR
          ctx.lineWidth = Math.max(0.6, radius * 0.45)
          for (let i = 1; i < trail.length; i += 1) {
            const a = trail[i - 1]!
            const b = trail[i]!
            const age = now - b.time
            const lifeT = Math.max(0, Math.min(1, 1 - age / HAND_TRAIL_FADE_MS))
            const taper = trail.length > 1 ? i / trail.length : 1
            ctx.globalAlpha = 0.38 * lifeT * taper
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.stroke()
          }
        }
      }

      // Glowing dot: soft halo plus almost-white core.
      ctx.globalAlpha = 0.3
      ctx.fillStyle = CORE_WHITE
      ctx.beginPath()
      ctx.arc(p.x, p.y, radius * 2.1, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 0.95
      ctx.beginPath()
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.restore()
  }
}
