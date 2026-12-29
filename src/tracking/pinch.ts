import type { NormalizedLandmarkLike, Point2D } from './coordinateMapper';

export interface PinchResult {
  isPinching: boolean;
  ratio: number;
  thumbTip: Point2D;
  indexTip: Point2D;
  wrist: Point2D;
  middleMcp: Point2D;
}

export interface PinchThresholds {
  readonly pinchOn: number;
  readonly pinchOff: number;
}

export function clampPinchThresholds(pinchOn: number, pinchOff: number): PinchThresholds {
  const on = Math.min(0.93, Math.max(0.01, pinchOn));
  const off = Math.min(0.99, Math.max(on + 0.06, pinchOff));
  return { pinchOn: on, pinchOff: off };
}

/** Pure hysteresis update; inputs must already share mapped pixel coordinates. */
export function updatePinchState(
  wasPinching: boolean,
  landmarks: readonly NormalizedLandmarkLike[],
  mapped: readonly Point2D[],
  pinchOn = 0.18,
  pinchOff = 0.28,
  target?: PinchResult,
): PinchResult {
  const thumbTip = mapped[4] ?? { x: 0, y: 0 };
  const indexTip = mapped[8] ?? { x: 0, y: 0 };
  const wrist = mapped[0] ?? { x: 0, y: 0 };
  const middleMcp = mapped[9] ?? { x: 0, y: 0 };
  const on = Math.min(0.93, Math.max(0.01, pinchOn));
  const off = Math.min(0.99, Math.max(on + 0.06, pinchOff));
  const pinchDistance = Math.hypot(thumbTip.x - indexTip.x, thumbTip.y - indexTip.y);
  const palmScale = Math.hypot(wrist.x - middleMcp.x, wrist.y - middleMcp.y);
  const ratio = landmarks.length < 21 || mapped.length < 21 || palmScale <= 0
    ? Number.POSITIVE_INFINITY
    : pinchDistance / palmScale;

  const result = target ?? {
    isPinching: false,
    ratio: Number.POSITIVE_INFINITY,
    thumbTip,
    indexTip,
    wrist,
    middleMcp,
  };
  result.isPinching = wasPinching ? ratio < off : ratio <= on;
  result.ratio = ratio;
  result.thumbTip = thumbTip;
  result.indexTip = indexTip;
  result.wrist = wrist;
  result.middleMcp = middleMcp;
  return result;
}
