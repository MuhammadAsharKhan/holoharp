import type { NormalizedLandmarkLike, Point2D } from './coordinateMapper';
import { shortSideDistance } from '../coordinates';
import {
  PINCH_HYSTERESIS_MIN_GAP_RATIO,
  PINCH_OFF_MAX_RATIO,
  PINCH_OFF_RATIO,
  PINCH_ON_MAX_RATIO,
  PINCH_ON_MIN_RATIO,
  PINCH_ON_RATIO,
  PINCH_PERSISTENCE_MS,
} from '../config/feel';

export interface PinchResult {
  isPinching: boolean;
  ratio: number;
  thumbTip: Point2D;
  indexTip: Point2D;
  /** Midpoint between thumb tip (4) and index tip (8). */
  pinchPoint: Point2D;
  wrist: Point2D;
  middleMcp: Point2D;
}

export interface PinchThresholds {
  readonly pinchOn: number;
  readonly pinchOff: number;
}

export interface PinchPersistenceState {
  committed: boolean;
  pending: boolean;
  pendingValue: boolean;
  pendingSinceMs: number;
}

export function clampPinchThresholds(pinchOn: number, pinchOff: number): PinchThresholds {
  const on = Math.min(PINCH_ON_MAX_RATIO, Math.max(PINCH_ON_MIN_RATIO, pinchOn));
  const off = Math.min(
    PINCH_OFF_MAX_RATIO,
    Math.max(on + PINCH_HYSTERESIS_MIN_GAP_RATIO, pinchOff),
  );
  return { pinchOn: on, pinchOff: off };
}

export function createPinchPersistenceState(initial = false): PinchPersistenceState {
  return {
    committed: initial,
    pending: false,
    pendingValue: initial,
    pendingSinceMs: 0,
  };
}

/**
 * Hold a candidate pinch state for persistenceMs before committing it.
 * A brief bounce back to the committed state cancels the pending change.
 */
export function updatePinchPersistence(
  state: PinchPersistenceState,
  rawPinching: boolean,
  nowMs: number,
  persistenceMs = PINCH_PERSISTENCE_MS,
): boolean {
  if (rawPinching === state.committed) {
    state.pending = false;
    return state.committed;
  }
  if (!state.pending || state.pendingValue !== rawPinching) {
    state.pending = true;
    state.pendingValue = rawPinching;
    state.pendingSinceMs = nowMs;
  }
  if (nowMs - state.pendingSinceMs >= persistenceMs) {
    state.committed = rawPinching;
    state.pending = false;
  }
  return state.committed;
}

/** Pure hysteresis update; inputs must already share mapped normalized coordinates. */
export function updatePinchState(
  wasPinching: boolean,
  landmarks: readonly NormalizedLandmarkLike[],
  mapped: readonly Point2D[],
  pinchOn = PINCH_ON_RATIO,
  pinchOff = PINCH_OFF_RATIO,
  target?: PinchResult,
  aspect = 1,
): PinchResult {
  const thumbTip = mapped[4] ?? { x: 0, y: 0 };
  const indexTip = mapped[8] ?? { x: 0, y: 0 };
  const wrist = mapped[0] ?? { x: 0, y: 0 };
  const middleMcp = mapped[9] ?? { x: 0, y: 0 };
  const on = Math.min(PINCH_ON_MAX_RATIO, Math.max(PINCH_ON_MIN_RATIO, pinchOn));
  const off = Math.min(
    PINCH_OFF_MAX_RATIO,
    Math.max(on + PINCH_HYSTERESIS_MIN_GAP_RATIO, pinchOff),
  );
  // Distances are measured in canvas short-side units, so the ratio is
  // independent of canvas resolution and matches pixel-space distances.
  const pinchDistance = shortSideDistance(thumbTip, indexTip, aspect);
  const palmScale = shortSideDistance(wrist, middleMcp, aspect);
  const ratio = landmarks.length < 21 || mapped.length < 21 || palmScale <= 0
    ? Number.POSITIVE_INFINITY
    : pinchDistance / palmScale;

  const pinchPoint = {
    x: (thumbTip.x + indexTip.x) / 2,
    y: (thumbTip.y + indexTip.y) / 2,
  };
  const result = target ?? {
    isPinching: false,
    ratio: Number.POSITIVE_INFINITY,
    thumbTip,
    indexTip,
    pinchPoint,
    wrist,
    middleMcp,
  };
  // Correct hysteresis: enter at/below on; stay pinching while below off;
  // exit only at/above the larger off threshold.
  result.isPinching = wasPinching ? ratio < off : ratio <= on;
  result.ratio = ratio;
  result.thumbTip = thumbTip;
  result.indexTip = indexTip;
  result.pinchPoint = pinchPoint;
  result.wrist = wrist;
  result.middleMcp = middleMcp;
  return result;
}
