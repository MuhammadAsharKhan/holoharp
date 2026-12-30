/**
 * Quiet hand overlay: thin white skeleton lines at 35% opacity and a solid
 * 8px white dot on the playing index fingertip. No coloured skeleton, no
 * trails, no glow, no pulsing rings.
 */

import { HandLandmarker } from '@mediapipe/tasks-vision'
import type { TrackedHand } from '../tracking/handTracker'
import { toCanvasPx } from '../coordinates'
import {
  HAND_INDEX_DOT_RADIUS_CSS_PX,
  HAND_LINE_OPACITY,
  HAND_LINE_WIDTH_CSS_PX,
} from '../config/feel'

const CONNECTIONS = HandLandmarker.HAND_CONNECTIONS
const WHITE = '#FFFFFF'
const INDEX_TIP = 8

interface PointLike {
  readonly x: number
  readonly y: number
}

export class HandOverlay {
  /** No-op: design system has no per-hand theme colours. */
  setThemeColors(
    _primary: string,
    _secondary: string,
    _pinch: string,
    _warm: string,
    _cool: string,
  ): void {}

  draw(
    ctx: CanvasRenderingContext2D,
    hands: readonly TrackedHand[],
    count: number,
    _now: number,
    width: number,
    height: number,
    pluckTips: ReadonlyArray<number> = [],
  ): void {
    const clientWidth = ctx.canvas?.clientWidth ?? 0
    const unit = clientWidth > 0 ? width / clientWidth : 1

    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    for (let handIndex = 0; handIndex < count; handIndex += 1) {
      const hand = hands[handIndex]
      if (hand === undefined) continue
      const points = hand.mappedLandmarks.map((p) => toCanvasPx(p, width, height))

      // Thin white skeleton lines at 35%.
      ctx.strokeStyle = WHITE
      ctx.globalAlpha = HAND_LINE_OPACITY
      ctx.lineWidth = HAND_LINE_WIDTH_CSS_PX * unit
      ctx.beginPath()
      for (let edgeIndex = 0; edgeIndex < CONNECTIONS.length; edgeIndex += 1) {
        const edge = CONNECTIONS[edgeIndex]!
        const start = points[edge.start]
        const end = points[edge.end]
        if (start === undefined || end === undefined) continue
        ctx.moveTo(start.x, start.y)
        ctx.lineTo(end.x, end.y)
      }
      ctx.stroke()

      // Playing index fingertip: solid 8px white dot (4px radius).
      const indexTip = points[INDEX_TIP]
      if (indexTip !== undefined && pluckTips.includes(INDEX_TIP) && !hand.pinch.isPinching) {
        ctx.globalAlpha = 1
        ctx.fillStyle = WHITE
        ctx.beginPath()
        ctx.arc(indexTip.x, indexTip.y, HAND_INDEX_DOT_RADIUS_CSS_PX * unit, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    ctx.restore()
  }

  /** No bloom pass in this design; kept so callers stay simple. */
  drawBright(
    _ctx: CanvasRenderingContext2D,
    _hands: readonly TrackedHand[],
    _count: number,
    _now: number,
    _width: number,
    _height: number,
    _pluckTips: ReadonlyArray<number> = [],
  ): void {}
}
