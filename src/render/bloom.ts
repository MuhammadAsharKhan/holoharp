/**
 * Bloom layer for HoloHarp Phase 4.
 *
 * Renders the bright (emissive) layers into a 0.5x offscreen canvas, blurs with a
 * 12 px Gaussian (CanvasRenderingContext2D.filter, GPU accelerated), and composites
 * back over the main frame with `lighter` at alpha 0.35-0.5.
 *
 * Only emissive content should be drawn into the capture pass (string cores,
 * endpoint orbs, joint cores, pinch arcs) so the bloom bleeds glow from bright
 * elements without muddying the video or UI layers.
 */

const BLUR_PX_CSS = 12
const DEFAULT_ALPHA = 0.4

export class Bloom {
  private readonly offscreen = document.createElement('canvas')
  private readonly temp = document.createElement('canvas')
  private readonly octx: CanvasRenderingContext2D
  private readonly tctx: CanvasRenderingContext2D

  private currentWidth = 0
  private currentHeight = 0
  private currentDpr = 0

  constructor() {
    const oCtx = this.offscreen.getContext('2d')
    const tCtx = this.temp.getContext('2d')
    if (oCtx === null || tCtx === null) {
      throw new Error('Bloom: OffscreenCanvas 2D context is not available.')
    }
    this.octx = oCtx
    this.tctx = tCtx
  }

  private resize(width: number, height: number, dpr: number): void {
    const w = Math.max(1, Math.floor(width * dpr * 0.5))
    const h = Math.max(1, Math.floor(height * dpr * 0.5))
    if (w === this.currentWidth && h === this.currentHeight && dpr === this.currentDpr) {
      return
    }
    this.currentWidth = w
    this.currentHeight = h
    this.currentDpr = dpr
    this.offscreen.width = w
    this.offscreen.height = h
    this.temp.width = w
    this.temp.height = h
  }

  /**
   * Draw the bright layers into the 0.5x offscreen (in CSS pixel space via the
   * `drawBright` callback), then blur 12 px offscreen.
   * The callback receives the OFFSCREEN context — drawing to the main canvas
   * here would leave the offscreen empty and the bloom a no-op.
   */
  capture(
    width: number,
    height: number,
    dpr: number,
    drawBright: (ctx: CanvasRenderingContext2D) => void,
  ): void {
    this.resize(width, height, dpr)

    const scale = dpr * 0.5
    const { octx, offscreen } = this

    // Clear in pixel space before applying the drawing transform.
    octx.clearRect(0, 0, offscreen.width, offscreen.height)

    octx.save()
    octx.scale(scale, scale)
    drawBright(octx)
    octx.restore()

    // Gaussian blur (circular, ~12 px in CSS space) onto the temp canvas.
    const blurPx = BLUR_PX_CSS * scale
    const { tctx } = this
    tctx.filter = `blur(${blurPx}px)`
    tctx.drawImage(offscreen, 0, 0)
    tctx.filter = 'none'

    // Blurred result lives back in the main offscreen for compositing.
    octx.drawImage(this.temp, 0, 0)
  }

  /** Composite the blurred bright layer over the main canvas with `lighter` blending. */
  composite(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    alpha: number = DEFAULT_ALPHA,
  ): void {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = alpha
    ctx.drawImage(this.offscreen, 0, 0, width, height)
    ctx.restore()
  }
}
