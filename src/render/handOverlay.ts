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

const CONNECTIONS = HandLandmarker.HAND_CONNECTIONS

// Per-hand colors when not pinching.
let HAND_COLOR_PRIMARY = '#36edff' // cyan
let HAND_COLOR_SECONDARY = '#a78bfa' // violet
let PINCH_COLOR = '#ffbf69' // amber

// Bone width (canvas px) by landmark role: wrist > mcp > pip > dip > tip.
const BONE_WIDTH_WRIST = 7
const BONE_WIDTH_MCP = 5.5
const BONE_WIDTH_PIP = 4.5
const BONE_WIDTH_DIP = 3.5
const BONE_WIDTH_TIP = 3

// Bone gradient colors: warm at the wrist end, cool at the fingertip end.
let BONE_WARM = '#ff9d54'
let BONE_COOL = '#22d3ee'

// Joint radii (canvas px).
const JOINT_RADIUS_WRIST = 4
const JOINT_RADIUS_TIP = 4
const JOINT_RADIUS_DEFAULT = 3
const JOINT_GLOW_RADIUS_RATIO = 1.7
const JOINT_GLOW_ALPHA = 0.25

// Trail config.
const TRAIL_LENGTH = 12
const TRACKED_TIPS = [4, 8, 12, 16] // thumb, index, middle, ring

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

  /** Draw one fingertip's trail, newest point most opaque. */
  private drawTrail(ctx: CanvasRenderingContext2D, trail: Trail, color: string): void {
    const len = trail.full ? TRAIL_LENGTH : trail.pos
    if (len < 2) return
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.beginPath()
    let first = true
    for (let k = 0; k < len; k += 1) {
      const index = (trail.pos + k) % TRAIL_LENGTH
      const x = trail.xs[index]!
      const y = trail.ys[index]!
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

  /** Draw one tapered capsule bone from landmark `start` to landmark `end`. */
  private drawBone(
    ctx: CanvasRenderingContext2D,
    p0: PointLike,
    p1: PointLike,
    startIndex: number,
    endIndex: number,
  ): void {
    const w0 = boneWidthAt(startIndex)
    const w1 = boneWidthAt(endIndex)

    const dx = p1.x - p0.x
    const dy = p1.y - p0.y
    const len = Math.hypot(dx, dy)
    if (len < 0.5) return

    const nx = (-dy / len) // perpendicular
    const ny = (dx / len)

    ctx.beginPath()
    ctx.moveTo(p0.x + nx * w0, p0.y + ny * w0)
    ctx.lineTo(p1.x + nx * w1, p1.y + ny * w1)
    ctx.lineTo(p1.x - nx * w1, p1.y - ny * w1)
    ctx.lineTo(p0.x - nx * w0, p0.y - ny * w0)
    ctx.closePath()

    const gradient = ctx.createLinearGradient(p0.x, p0.y, p1.x, p1.y)
    gradient.addColorStop(0, BONE_WARM)
    gradient.addColorStop(1, BONE_COOL)
    ctx.fillStyle = gradient
    ctx.fill()
  }

  /** Draw one joint: white core + colored glow ring. */
  private drawJoint(ctx: CanvasRenderingContext2D, p: PointLike, landmarkIndex: number): void {
    const radius = jointRadius(landmarkIndex)
    const glowRadius = radius * JOINT_GLOW_RADIUS_RATIO

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.beginPath()
    ctx.arc(p.x, p.y, glowRadius, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.globalAlpha = JOINT_GLOW_ALPHA
    ctx.fill()

    ctx.globalAlpha = 1
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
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
  ): void {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    for (let handIndex = 0; handIndex < count; handIndex += 1) {
      const hand = hands[handIndex]
      if (hand === undefined) continue
      const color = hand.pinch.isPinching ? PINCH_COLOR : handIndex === 0 ? HAND_COLOR_PRIMARY : HAND_COLOR_SECONDARY

      // --- Fingertip trails (record + draw) ---
      for (const tipId of TRACKED_TIPS) {
        const point = hand.mappedLandmarks[tipId]
        if (point !== undefined) {
          this.recordTip(hand.id, tipId, point.x, point.y)
          this.drawTrail(ctx, this.getTrail(hand.id, tipId), color)
        }
      }

      // --- Bones (tapered capsules, warm -> cyan gradient) ---
      for (let edgeIndex = 0; edgeIndex < CONNECTIONS.length; edgeIndex += 1) {
        const edge = CONNECTIONS[edgeIndex]!
        const start = hand.mappedLandmarks[edge.start]
        const end = hand.mappedLandmarks[edge.end]
        if (start === undefined || end === undefined) continue
        this.drawBone(ctx, start, end, edge.start, edge.end)
      }

      // --- Joints: white core + glow ring ---
      for (let landmarkIndex = 0; landmarkIndex < hand.mappedLandmarks.length; landmarkIndex += 1) {
        const point = hand.mappedLandmarks[landmarkIndex]
        if (point === undefined) continue
        this.drawJoint(ctx, point, landmarkIndex)
      }

      // --- Pinch feedback: amber energy arc + pulse ring ---
      if (hand.pinch.isPinching) {
        const thumb = hand.mappedLandmarks[4]
        const indexFinger = hand.mappedLandmarks[8]
        if (thumb !== undefined && indexFinger !== undefined) {
          const mx = (thumb.x + indexFinger.x) / 2
          const my = (thumb.y + indexFinger.y) / 2
          const dx = indexFinger.x - thumb.x
          const dy = indexFinger.y - thumb.y
          const len = Math.hypot(dx, dy)
          if (len > 0.5) {
            const nx = (-dy / len) * 12
            const ny = (dx / len) * 12
            ctx.save()
            ctx.globalCompositeOperation = 'lighter'
            ctx.strokeStyle = PINCH_COLOR
            ctx.lineWidth = 3
            ctx.globalAlpha = 0.9
            ctx.beginPath()
            ctx.moveTo(thumb.x, thumb.y)
            ctx.quadraticCurveTo(mx + nx, my + ny, indexFinger.x, indexFinger.y)
            ctx.stroke()
            ctx.restore()
          }

          const pulse = (Math.sin(now * 0.008) + 1) / 2 // 0..1
          const pulseRadius = 10 + pulse * 14
          const pulseAlpha = 0.35 + pulse * 0.5
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          ctx.strokeStyle = PINCH_COLOR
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

  /** Bright-parts-only pass for the bloom layer (joint cores + pinch arc). */
  drawBright(
    ctx: CanvasRenderingContext2D,
    hands: readonly TrackedHand[],
    count: number,
    now: number,
  ): void {
    ctx.save()
    ctx.globalCompositeOperation = 'source-over'

    for (let handIndex = 0; handIndex < count; handIndex += 1) {
      const hand = hands[handIndex]
      if (hand === undefined) continue

      for (let landmarkIndex = 0; landmarkIndex < hand.mappedLandmarks.length; landmarkIndex += 1) {
        const point = hand.mappedLandmarks[landmarkIndex]
        if (point === undefined) continue
        const radius = jointRadius(landmarkIndex)
        ctx.beginPath()
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
        ctx.fillStyle = '#ffffff'
        ctx.fill()
      }

      if (hand.pinch.isPinching) {
        const thumb = hand.mappedLandmarks[4]
        const indexFinger = hand.mappedLandmarks[8]
        if (thumb !== undefined && indexFinger !== undefined) {
          const mx = (thumb.x + indexFinger.x) / 2
          const my = (thumb.y + indexFinger.y) / 2
          const dx = indexFinger.x - thumb.x
          const dy = indexFinger.y - thumb.y
          const len = Math.hypot(dx, dy)
          if (len > 0.5) {
            const nx = (-dy / len) * 12
            const ny = (dx / len) * 12
            ctx.strokeStyle = '#ffd48a'
            ctx.lineWidth = 2.5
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
    BONE_WARM = warm
    BONE_COOL = cool
  }
}
