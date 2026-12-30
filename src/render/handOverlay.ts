/**
 * Luminous tapered hand skeleton overlay for HoloHarp Phase 4.
 *
 * Draws (in additive `lighter` composite so the hands glow over the strings):
 *   - Tapered capsule bones per MediaPipe connection, wider at the wrist and
 *     tapering toward the fingertips, with a warm-orange -> cyan gradient
 *     flowing proximal -> distal.
 *   - Joints: white core with a colored glow ring.
 *   - Fingertip trails (ring buffers, preallocated, no per-frame allocations).
 *   - Pinch state: amber pulse ring at the pinch center plus an amber energy arc
 *     between the thumb tip (4) and index tip (8).
 */

import { HandLandmarker } from '@mediapipe/tasks-vision'
import type { TrackedHand } from '../tracking/handTracker'
import { toCanvasPx } from '../coordinates'
import { PLUCK_MARKER_RADIUS_PX } from '../config/feel'

const CONNECTIONS = HandLandmarker.HAND_CONNECTIONS

// Per-hand colors when not pinching — crisp red bones to match the reference.
let HAND_COLOR_PRIMARY = '#ef4444' // red
let HAND_COLOR_SECONDARY = '#ef4444' // red
let PINCH_COLOR = '#ff3b30' // red

// Joint color: bright lime-green (#22c55e) to match the reference.
const JOINT_COLOR = '#22c55e'

// Ring around each fingertip that can pluck, so the player knows which
// finger plays. Cyan matches the accent color used across the UI.
const PLUCK_MARKER_COLOR = '#67e8f9'

// Bone width (canvas px) by landmark role: wrist > mcp > pip > dip > tip.
const BONE_WIDTH_WRIST = 2.5
const BONE_WIDTH_MCP = 2.2
const BONE_WIDTH_PIP = 2.0
const BONE_WIDTH_DIP = 1.8
const BONE_WIDTH_TIP = 1.6

// Joint radii (canvas px).
const JOINT_RADIUS_WRIST = 5
const JOINT_RADIUS_TIP = 4.5
const JOINT_RADIUS_DEFAULT = 4
const JOINT_OUTLINE = '#050711' // dark outline for contrast on skin

// Trail config.
const TRAIL_LENGTH = 10
const TRACKED_TIPS = [4, 8, 12, 16, 20] // thumb, index, middle, ring, pinky

interface PointLike {
  readonly x: number
  readonly y: number
}

interface Trail {
  readonly xs: Float64Array
  readonly ys: Float64Array
  pos: number
  full: boolean
}

function createTrail(): Trail {
  return {
    xs: new Float64Array(TRAIL_LENGTH),
    ys: new Float64Array(TRAIL_LENGTH),
    pos: 0,
    full: false,
  }
}

/** Bone width at a given landmark index. */
function boneWidthAt(landmarkIndex: number): number {
  if (landmarkIndex === 0) return BONE_WIDTH_WRIST // wrist
  if (landmarkIndex === 4 || landmarkIndex === 8 || landmarkIndex === 12 || landmarkIndex === 16) {
    return BONE_WIDTH_TIP // tips
  }
  const mod = landmarkIndex % 4
  if (mod === 1) return BONE_WIDTH_MCP // 1, 5, 9, 13, 17
  if (mod === 2) return BONE_WIDTH_PIP // 2, 6, 10, 14
  return BONE_WIDTH_DIP // 3, 7, 11, 15
}

function jointRadius(landmarkIndex: number): number {
  if (landmarkIndex === 0) return JOINT_RADIUS_WRIST
  if (landmarkIndex === 4 || landmarkIndex === 8 || landmarkIndex === 12 || landmarkIndex === 16) {
    return JOINT_RADIUS_TIP
  }
  return JOINT_RADIUS_DEFAULT
}

export class HandOverlay {
  // Trails keyed by (handId, tipId). Preallocated once per hand/tip.
  private readonly trails = new Map<number, Map<number, Trail>>()

  private getTrail(handId: number, tipId: number): Trail {
    let byTip = this.trails.get(handId)
    if (byTip === undefined) {
      byTip = new Map()
      this.trails.set(handId, byTip)
    }
    let trail = byTip.get(tipId)
    if (trail === undefined) {
      trail = createTrail()
      byTip.set(tipId, trail)
    }
    return trail
  }

  /** Record a fingertip point in its ring buffer (call each frame while tracking). */
  recordTip(handId: number, tipId: number, x: number, y: number): void {
    const trail = this.getTrail(handId, tipId)
    trail.xs[trail.pos] = x
    trail.ys[trail.pos] = y
    trail.pos += 1
    if (trail.pos >= TRAIL_LENGTH) {
      trail.pos = 0
      trail.full = true
    }
  }

  /** Draw one fingertip's trail, newest point most opaque.
   *  Trail points are stored normalized and converted here. */
  private drawTrail(
    ctx: CanvasRenderingContext2D,
    trail: Trail,
    color: string,
    width: number,
    height: number,
  ): void {
    const len = trail.full ? TRAIL_LENGTH : trail.pos
    if (len < 2) return
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.beginPath()
    let first = true
    for (let k = 0; k < len; k += 1) {
      const index = (trail.pos + k) % TRAIL_LENGTH
      const x = trail.xs[index]! * width
      const y = trail.ys[index]! * height
      if (first) {
        ctx.moveTo(x, y)
        first = false
      } else {
        ctx.lineTo(x, y)
      }
    }
    // Fading stroke: older segments more transparent.
    ctx.strokeStyle = color
    ctx.lineWidth = 2.2
    ctx.globalAlpha = 0.35
    ctx.stroke()
    ctx.restore()
  }

  /** Draw one tapered bone from landmark `start` to landmark `end` — solid crisp red. */
  private drawBone(
    ctx: CanvasRenderingContext2D,
    p0: PointLike,
    p1: PointLike,
    startIndex: number,
    endIndex: number,
    color: string,
  ): void {
    const w0 = boneWidthAt(startIndex)
    const w1 = boneWidthAt(endIndex)

    const dx = p1.x - p0.x
    const dy = p1.y - p0.y
    const len = Math.hypot(dx, dy)
    if (len < 0.5) return

    const nx = (-dy / len) // perpendicular
    const ny = (dx / len)

    // Tapered capsule fill.
    ctx.beginPath()
    ctx.moveTo(p0.x + nx * w0, p0.y + ny * w0)
    ctx.lineTo(p1.x + nx * w1, p1.y + ny * w1)
    ctx.lineTo(p1.x - nx * w1, p1.y - ny * w1)
    ctx.lineTo(p0.x - nx * w0, p0.y - ny * w0)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()

    // Crisp center stroke for definition.
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    ctx.lineTo(p1.x, p1.y)
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(w0, w1) * 0.55
    ctx.stroke()
  }

  /** Draw one joint: lime-green filled core with dark outline for contrast on skin. */
  private drawJoint(ctx: CanvasRenderingContext2D, p: PointLike, landmarkIndex: number): void {
    const radius = jointRadius(landmarkIndex)

    ctx.save()
    // Dark outline ring for contrast.
    ctx.beginPath()
    ctx.arc(p.x, p.y, radius + 1, 0, Math.PI * 2)
    ctx.fillStyle = JOINT_OUTLINE
    ctx.fill()

    // Lime-green core.
    ctx.beginPath()
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
    ctx.fillStyle = JOINT_COLOR
    ctx.fill()
    ctx.restore()
  }

  /** Ring drawn around every fingertip that can pluck (not while pinching). */
  private drawPluckMarkers(
    ctx: CanvasRenderingContext2D,
    points: ReadonlyArray<PointLike | undefined>,
    pluckTips: ReadonlyArray<number>,
    isPinching: boolean,
  ): void {
    if (isPinching) return
    for (const tipId of pluckTips) {
      const point = points[tipId]
      if (point === undefined) continue
      ctx.save()
      ctx.beginPath()
      ctx.arc(point.x, point.y, PLUCK_MARKER_RADIUS_PX, 0, Math.PI * 2)
      ctx.strokeStyle = PLUCK_MARKER_COLOR
      ctx.lineWidth = 2
      ctx.globalAlpha = 0.9
      ctx.stroke()
      ctx.restore()
    }
  }

  /**
   * Draw the full overlay for all tracked hands.
   * Call once per frame, after the strings and before the bloom layer.
   */
  draw(
    ctx: CanvasRenderingContext2D,
    hands: readonly TrackedHand[],
    count: number,
    now: number,
    width: number,
    height: number,
    pluckTips: ReadonlyArray<number> = [],
  ): void {
    // Prune trails for hands that are no longer tracked — hand IDs increase
    // monotonically, so stale entries could never be reused and would grow
    // for the whole session.
    const liveIds = new Set<number>()
    for (let i = 0; i < count; i += 1) {
      const h = hands[i]
      if (h !== undefined) liveIds.add(h.id)
    }
    for (const id of this.trails.keys()) {
      if (!liveIds.has(id)) this.trails.delete(id)
    }

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    for (let handIndex = 0; handIndex < count; handIndex += 1) {
      const hand = hands[handIndex]
      if (hand === undefined) continue
      const color = hand.pinch.isPinching ? PINCH_COLOR : handIndex === 0 ? HAND_COLOR_PRIMARY : HAND_COLOR_SECONDARY
      const points = hand.mappedLandmarks.map((p) => toCanvasPx(p, width, height))

      // --- Fingertip trails (record + draw) ---
      for (const tipId of TRACKED_TIPS) {
        const normalized = hand.mappedLandmarks[tipId]
        if (normalized !== undefined) {
          this.recordTip(hand.id, tipId, normalized.x, normalized.y)
          this.drawTrail(ctx, this.getTrail(hand.id, tipId), color, width, height)
        }
      }

      // --- Bones (tapered, solid red) ---
      for (let edgeIndex = 0; edgeIndex < CONNECTIONS.length; edgeIndex += 1) {
        const edge = CONNECTIONS[edgeIndex]!
        const start = points[edge.start]
        const end = points[edge.end]
        if (start === undefined || end === undefined) continue
        this.drawBone(ctx, start, end, edge.start, edge.end, color)
      }

      // --- Joints: lime-green core + dark outline ---
      for (let landmarkIndex = 0; landmarkIndex < points.length; landmarkIndex += 1) {
        const point = points[landmarkIndex]
        if (point === undefined) continue
        this.drawJoint(ctx, point, landmarkIndex)
      }

      // --- Pluck-finger markers ---
      this.drawPluckMarkers(ctx, points, pluckTips, hand.pinch.isPinching)

      // --- Pinch feedback: white/pink energy arc between thumb(4) & index(8) tips + pulse ring ---
      if (hand.pinch.isPinching) {
        const thumb = points[4]
        const indexFinger = points[8]
        if (thumb !== undefined && indexFinger !== undefined) {
          const mx = (thumb.x + indexFinger.x) / 2
          const my = (thumb.y + indexFinger.y) / 2
          const dx = indexFinger.x - thumb.x
          const dy = indexFinger.y - thumb.y
          const len = Math.hypot(dx, dy)
          if (len > 0.5) {
            const nx = (-dy / len) * 14
            const ny = (dx / len) * 14
            // White arc outer.
            ctx.save()
            ctx.strokeStyle = '#ffffff'
            ctx.lineWidth = 3.5
            ctx.globalAlpha = 0.95
            ctx.beginPath()
            ctx.moveTo(thumb.x, thumb.y)
            ctx.quadraticCurveTo(mx + nx * 1.5, my + ny * 1.5, indexFinger.x, indexFinger.y)
            ctx.stroke()
            ctx.restore()
            // Pink arc inner.
            ctx.save()
            ctx.strokeStyle = '#f472b6'
            ctx.lineWidth = 2
            ctx.globalAlpha = 0.9
            ctx.beginPath()
            ctx.moveTo(thumb.x, thumb.y)
            ctx.quadraticCurveTo(mx + nx, my + ny, indexFinger.x, indexFinger.y)
            ctx.stroke()
            ctx.restore()
          }

          const pulse = (Math.sin(now * 0.01) + 1) / 2 // 0..1
          const pulseRadius = 12 + pulse * 16
          const pulseAlpha = 0.4 + pulse * 0.5
          ctx.save()
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = 2.5
          ctx.globalAlpha = pulseAlpha
          ctx.beginPath()
          ctx.arc(mx, my, pulseRadius, 0, Math.PI * 2)
          ctx.stroke()
          ctx.restore()
        }
      }
    }

    ctx.restore()
  }

  /** Bright-parts-only pass for the bloom layer (lime-green joints + pinch arc). */
  drawBright(
    ctx: CanvasRenderingContext2D,
    hands: readonly TrackedHand[],
    count: number,
    now: number,
    width: number,
    height: number,
    pluckTips: ReadonlyArray<number> = [],
  ): void {
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'

    for (let handIndex = 0; handIndex < count; handIndex += 1) {
      const hand = hands[handIndex]
      if (hand === undefined) continue
      const points = hand.mappedLandmarks.map((p) => toCanvasPx(p, width, height))

      for (let landmarkIndex = 0; landmarkIndex < points.length; landmarkIndex += 1) {
        const point = points[landmarkIndex]
        if (point === undefined) continue
        const radius = jointRadius(landmarkIndex)
        ctx.beginPath()
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
        ctx.fillStyle = JOINT_COLOR
        ctx.fill()
      }

      // Marker dots feed the bloom pass so the plucking fingertip glows.
      if (!hand.pinch.isPinching) {
        for (const tipId of pluckTips) {
          const point = points[tipId]
          if (point === undefined) continue
          ctx.beginPath()
          ctx.arc(point.x, point.y, 3, 0, Math.PI * 2)
          ctx.fillStyle = PLUCK_MARKER_COLOR
          ctx.fill()
        }
      }

      if (hand.pinch.isPinching) {
        const thumb = points[4]
        const indexFinger = points[8]
        if (thumb !== undefined && indexFinger !== undefined) {
          const mx = (thumb.x + indexFinger.x) / 2
          const my = (thumb.y + indexFinger.y) / 2
          const dx = indexFinger.x - thumb.x
          const dy = indexFinger.y - thumb.y
          const len = Math.hypot(dx, dy)
          if (len > 0.5) {
            const nx = (-dy / len) * 14
            const ny = (dx / len) * 14
            ctx.strokeStyle = '#f472b6'
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.moveTo(thumb.x, thumb.y)
            ctx.quadraticCurveTo(mx + nx, my + ny, indexFinger.x, indexFinger.y)
            ctx.stroke()
          }
        }
      }
    }

    ctx.restore()
  }

  /** Apply theme accent colors to canvas-drawn hand elements. */
  setThemeColors(primary: string, secondary: string, pinch: string, warm: string, cool: string): void {
    HAND_COLOR_PRIMARY = primary
    HAND_COLOR_SECONDARY = secondary
    PINCH_COLOR = pinch
  }
}
