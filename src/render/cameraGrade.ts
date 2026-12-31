/**
 * Mirrored camera image in natural colour, darkened by one translucent black
 * rectangle so the glowing strings stand out. No grayscale, vignette, tint,
 * grain, or gradient.
 */

import { CAMERA_DIM_ALPHA } from '../config/feel'

let CAMERA_BRIGHTNESS = 1.0

/** Set live camera brightness (0.7 - 1.3) applied before the dark rectangle. */
export function setCameraBrightness(value: number): void {
  CAMERA_BRIGHTNESS = Math.max(0.7, Math.min(1.3, value))
}

/** Kept for callers; the cheap grayscale path runs on every device. */
export function setCameraGradeLite(_lite: boolean): void {}

export interface CameraGradeMapping {
  readonly canvasWidth: number
  readonly canvasHeight: number
  readonly offsetX: number
  readonly offsetY: number
  readonly drawWidth: number
  readonly drawHeight: number
}

export function drawCameraFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  mapping: CameraGradeMapping,
): void {
  const { canvasWidth, canvasHeight, offsetX, offsetY, drawWidth, drawHeight } = mapping

  ctx.save()
  // Mirrored display.
  ctx.translate(canvasWidth, 0)
  ctx.scale(-1, 1)
  ctx.filter = `brightness(${CAMERA_BRIGHTNESS})`
  ctx.drawImage(video, offsetX, offsetY, drawWidth, drawHeight)
  ctx.filter = 'none'
  ctx.restore()

  // One translucent black rectangle dims the picture (about 25% by default).
  ctx.save()
  ctx.fillStyle = `rgba(0, 0, 0, ${CAMERA_DIM_ALPHA})`
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)
  ctx.restore()
}
