/**
 * Camera grade layer for HoloHarp Phase 4.
 *
 * Mirrors the webcam feed onto the canvas and applies a cinematic grade:
 *
 *   1. GPU-accelerated color grade via CanvasRenderingContext2D.filter
 *      (desaturate, darken, cool blue shift).
 *   2. Radial vignette — clear center, darkened edges.
 *   3. Cool-blue soft-light tint.
 *   4. Animated film grain — a single reused noise buffer, zero allocations per frame.
 *
 * The grade is additive: the video frame itself is filtered, then overlay passes
 * are composited on top. Nothing here mutates the source video.
 */

import { CAMERA_DIM_ALPHA } from '../config/feel'

// Color grade: near-natural, bright webcam feed matching the reference clip.
// Slight contrast lift, near-full saturation, very subtle cool tint only.
let CAMERA_BRIGHTNESS = 1.0

/** Set live camera brightness (0.7 - 1.3). Applied to the grade filter. */
export function setCameraBrightness(value: number): void {
  CAMERA_BRIGHTNESS = Math.max(0.7, Math.min(1.3, value))
}

/** Build the grade filter string with the current live brightness. */
function gradeFilter(): string {
  return `saturate(0.98) contrast(1.05) brightness(${CAMERA_BRIGHTNESS}) hue-rotate(-2deg)`
}

// Radial vignette: very subtle, edges only.
const VIGNETTE_CENTER_RADIUS_RATIO = 0.45
const VIGNETTE_EDGE_ALPHA = 0.12

// Cool blue tint; soft-light keeps it gentle and non-crushing.
const TINT = 'rgba(20, 52, 88, 0.06)'

// Film grain: small reused noise buffer stretched over the frame each frame.
const GRAIN_SIZE = 128
const GRAIN_ALPHA = 0.02

// Lite mode (mobile / low perf): plain mirrored video draw — skips the
// ctx.filter grade, vignette gradient, tint pass, and per-frame film grain,
// all of which are expensive on mobile GPUs.
let GRADE_LITE = false

/** Toggle the cheap camera path (mobile / perf-guard low quality). */
export function setCameraGradeLite(lite: boolean): void {
  GRADE_LITE = lite
}

let grainCanvas: HTMLCanvasElement | null = null
let grainContext: CanvasRenderingContext2D | null = null
let grainImageData: ImageData | null = null

function ensureGrainBuffer(): void {
  if (grainCanvas !== null) return
  grainCanvas = document.createElement('canvas')
  grainCanvas.width = GRAIN_SIZE
  grainCanvas.height = GRAIN_SIZE
  grainContext = grainCanvas.getContext('2d')!
  grainImageData = grainContext.createImageData(GRAIN_SIZE, GRAIN_SIZE)
}

/** Re-seed the preallocated noise buffer in place (no per-frame allocation). */
function reseedGrain(): void {
  const data = grainImageData!.data
  for (let i = 0; i < data.length; i += 4) {
    const g = Math.random() * 256
    data[i] = g
    data[i + 1] = g
    data[i + 2] = g
    data[i + 3] = 255
  }
  grainContext!.putImageData(grainImageData!, 0, 0)
}

function drawGrain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ensureGrainBuffer()
  reseedGrain()
  ctx.save()
  ctx.globalCompositeOperation = 'overlay'
  ctx.globalAlpha = GRAIN_ALPHA
  ctx.drawImage(grainCanvas!, 0, 0, width, height)
  ctx.restore()
}

/** Cover-fit mapping fields used by this layer. */
export interface CameraGradeMapping {
  readonly canvasWidth: number
  readonly canvasHeight: number
  readonly offsetX: number
  readonly offsetY: number
  readonly drawWidth: number
  readonly drawHeight: number
}

/**
 * Draw the mirrored webcam frame with the cinematic camera grade.
 * Replaces the Phase 1/2 debugOverlay.drawCameraFrame.
 */
export function drawCameraFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  mapping: CameraGradeMapping,
): void {
  const { canvasWidth, canvasHeight, offsetX, offsetY, drawWidth, drawHeight } = mapping

  ctx.save()
  // Mirrored display: flip horizontally around the canvas vertical center line.
  ctx.translate(canvasWidth, 0)
  ctx.scale(-1, 1)

  if (GRADE_LITE) {
    ctx.drawImage(video, offsetX, offsetY, drawWidth, drawHeight)
    ctx.restore()
    // Uniform dim so thin strings stay readable in any room (cheap fillRect).
    ctx.fillStyle = `rgba(0, 0, 0, ${CAMERA_DIM_ALPHA})`
    ctx.fillRect(offsetX, offsetY, drawWidth, drawHeight)
    return
  }

  // GPU-accelerated grade applied to the video frame itself.
  ctx.filter = gradeFilter()
  ctx.drawImage(video, offsetX, offsetY, drawWidth, drawHeight)
  ctx.filter = 'none'

  ctx.restore()

  // Radial vignette: bright center, darkened edges.
  const cx = canvasWidth / 2
  const cy = canvasHeight / 2
  const radius = Math.hypot(canvasWidth, canvasHeight)
  const vignette = ctx.createRadialGradient(
    cx,
    cy,
    radius * VIGNETTE_CENTER_RADIUS_RATIO,
    cx,
    cy,
    radius,
  )
  vignette.addColorStop(0, 'rgba(3, 7, 19, 0)')
  vignette.addColorStop(1, `rgba(3, 7, 19, ${VIGNETTE_EDGE_ALPHA})`)
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)

  // Cool-blue tint (soft-light keeps it gentle).
  ctx.save()
  ctx.globalCompositeOperation = 'soft-light'
  ctx.fillStyle = TINT
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)
  ctx.restore()

  // Uniform dim over the video region so thin strings stay readable.
  ctx.fillStyle = `rgba(0, 0, 0, ${CAMERA_DIM_ALPHA})`
  ctx.fillRect(offsetX, offsetY, drawWidth, drawHeight)

  // Animated film grain.
  drawGrain(ctx, canvasWidth, canvasHeight)
}
