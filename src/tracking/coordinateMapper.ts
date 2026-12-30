export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface NormalizedLandmarkLike {
  readonly x: number;
  readonly y: number;
}

export interface CoverFitMapping {
  canvasWidth: number;
  canvasHeight: number;
  videoWidth: number;
  videoHeight: number;
  scale: number;
  drawWidth: number;
  drawHeight: number;
  offsetX: number;
  offsetY: number;
}

/** Derive the same centered cover-fit geometry used to draw the video. */
export function createCoverFitMapping(
  canvasWidth: number,
  canvasHeight: number,
  videoWidth: number,
  videoHeight: number,
  target?: CoverFitMapping,
): CoverFitMapping {
  const scale = Math.max(canvasWidth / videoWidth, canvasHeight / videoHeight);
  const drawWidth = videoWidth * scale;
  const drawHeight = videoHeight * scale;
  const mapping = target ?? {
    canvasWidth: 0,
    canvasHeight: 0,
    videoWidth: 0,
    videoHeight: 0,
    scale: 0,
    drawWidth: 0,
    drawHeight: 0,
    offsetX: 0,
    offsetY: 0,
  };
  mapping.canvasWidth = canvasWidth;
  mapping.canvasHeight = canvasHeight;
  mapping.videoWidth = videoWidth;
  mapping.videoHeight = videoHeight;
  mapping.scale = scale;
  mapping.drawWidth = drawWidth;
  mapping.drawHeight = drawHeight;
  mapping.offsetX = (canvasWidth - drawWidth) / 2;
  mapping.offsetY = (canvasHeight - drawHeight) / 2;
  return mapping;
}

/** Map unmirrored normalized camera landmarks to mirrored display pixels. */
export function mapVideoToCanvas(
  landmark: NormalizedLandmarkLike,
  mapping: CoverFitMapping,
  target?: { x: number; y: number },
): Point2D {
  const point = target ?? { x: 0, y: 0 };
  point.x = mapping.offsetX + (1 - landmark.x) * mapping.drawWidth;
  point.y = mapping.offsetY + landmark.y * mapping.drawHeight;
  return point;
}

/** Map unmirrored normalized camera landmarks to mirrored normalized display
 *  coordinates (fractions of canvas width/height). Resolution and DPR
 *  independent: the same mapping geometry works after any canvas resize. */
export function mapVideoToNormalized(
  landmark: NormalizedLandmarkLike,
  mapping: CoverFitMapping,
  target?: { x: number; y: number },
): Point2D {
  const point = target ?? { x: 0, y: 0 };
  const px = mapping.offsetX + (1 - landmark.x) * mapping.drawWidth;
  const py = mapping.offsetY + landmark.y * mapping.drawHeight;
  point.x = mapping.canvasWidth > 0 ? px / mapping.canvasWidth : 0;
  point.y = mapping.canvasHeight > 0 ? py / mapping.canvasHeight : 0;
  return point;
}
