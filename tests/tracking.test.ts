import { describe, expect, it } from 'vitest';
import { createCoverFitMapping, mapVideoToCanvas, type Point2D } from '../src/tracking/coordinateMapper';
import { StableHandMatcher } from '../src/tracking/handIdentity';
import {
  clampPinchThresholds,
  createPinchPersistenceState,
  updatePinchPersistence,
  updatePinchState,
} from '../src/tracking/pinch';
import { PINCH_PERSISTENCE_MS } from '../src/config/feel';

const makeLandmarks = (pinchRatio: number): Point2D[] => {
  const points = Array.from({ length: 21 }, () => ({ x: 50, y: 50 }));
  points[0] = { x: 0, y: 0 };
  points[9] = { x: 100, y: 0 };
  points[4] = { x: 20, y: 20 };
  points[8] = { x: 20 + pinchRatio * 100, y: 20 };
  return points;
};

const normalized = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));

describe('mapVideoToCanvas', () => {
  it('applies centered cover-fit crop and mirrored display coordinates', () => {
    const mapping = createCoverFitMapping(800, 600, 1280, 720);
    expect(mapping.scale).toBeCloseTo(600 / 720);
    expect(mapping.drawWidth).toBeCloseTo(1066.6666667);
    expect(mapping.offsetX).toBeCloseTo(-133.3333333);
    expect(mapVideoToCanvas({ x: 0, y: 0 }, mapping).x).toBeCloseTo(933.3333333);
    expect(mapVideoToCanvas({ x: 0, y: 0 }, mapping).y).toBe(0);
    expect(mapVideoToCanvas({ x: 1, y: 1 }, mapping).x).toBeCloseTo(-133.3333333);
    expect(mapVideoToCanvas({ x: 1, y: 1 }, mapping).y).toBeCloseTo(600);
  });

  it('reuses a supplied target point in hot paths', () => {
    const target = { x: 0, y: 0 };
    const returned = mapVideoToCanvas({ x: 0.25, y: 0.75 }, createCoverFitMapping(200, 100, 200, 100), target);
    expect(returned).toBe(target);
    expect(target).toEqual({ x: 150, y: 75 });
  });
});

describe('updatePinchState hysteresis', () => {
  it('turns on at or below pinchOn and holds until pinchOff', () => {
    expect(updatePinchState(false, normalized, makeLandmarks(0.18)).isPinching).toBe(true);
    expect(updatePinchState(false, normalized, makeLandmarks(0.181)).isPinching).toBe(false);
    expect(updatePinchState(true, normalized, makeLandmarks(0.279)).isPinching).toBe(true);
    expect(updatePinchState(true, normalized, makeLandmarks(0.28)).isPinching).toBe(false);
  });

  it('stays pinching throughout the hysteresis band and exits only at pinchOff', () => {
    for (const ratio of [0.19, 0.22, 0.25, 0.27, 0.2799]) {
      expect(updatePinchState(true, normalized, makeLandmarks(ratio)).isPinching).toBe(true);
    }
    expect(updatePinchState(true, normalized, makeLandmarks(0.28)).isPinching).toBe(false);
    expect(updatePinchState(false, normalized, makeLandmarks(0.19)).isPinching).toBe(false);
  });

  it('uses the midpoint of thumb and index tips as the pinch point', () => {
    const points = makeLandmarks(0.2);
    const result = updatePinchState(false, normalized, points);
    expect(result.ratio).toBeCloseTo(0.2);
    expect(result.thumbTip).toBe(points[4]);
    expect(result.indexTip).toBe(points[8]);
    expect(result.pinchPoint.x).toBeCloseTo((points[4]!.x + points[8]!.x) / 2);
    expect(result.pinchPoint.y).toBeCloseTo((points[4]!.y + points[8]!.y) / 2);
    expect(result.pinchPoint.x).not.toBeCloseTo(points[8]!.x);
    expect(result.wrist).toBe(points[0]);
    expect(result.middleMcp).toBe(points[9]);
  });

  it('holds rise and fall changes for about 60 ms before committing', () => {
    const state = createPinchPersistenceState(false);
    expect(updatePinchPersistence(state, true, 1000, PINCH_PERSISTENCE_MS)).toBe(false);
    expect(updatePinchPersistence(state, true, 1050, PINCH_PERSISTENCE_MS)).toBe(false);
    expect(updatePinchPersistence(state, true, 1060, PINCH_PERSISTENCE_MS)).toBe(true);

    expect(updatePinchPersistence(state, false, 1100, PINCH_PERSISTENCE_MS)).toBe(true);
    expect(updatePinchPersistence(state, false, 1150, PINCH_PERSISTENCE_MS)).toBe(true);
    expect(updatePinchPersistence(state, false, 1160, PINCH_PERSISTENCE_MS)).toBe(false);
  });

  it('cancels a pending change when the raw state bounces back', () => {
    const state = createPinchPersistenceState(false);
    expect(updatePinchPersistence(state, true, 1000, PINCH_PERSISTENCE_MS)).toBe(false);
    expect(updatePinchPersistence(state, false, 1030, PINCH_PERSISTENCE_MS)).toBe(false);
    expect(updatePinchPersistence(state, true, 1040, PINCH_PERSISTENCE_MS)).toBe(false);
    expect(updatePinchPersistence(state, true, 1090, PINCH_PERSISTENCE_MS)).toBe(false);
    expect(updatePinchPersistence(state, true, 1100, PINCH_PERSISTENCE_MS)).toBe(true);
  });

  it('does not report a pinch when landmarks are incomplete or palm scale is zero', () => {
    expect(updatePinchState(false, normalized.slice(0, 20), makeLandmarks(0.01)).isPinching).toBe(false);
    const collapsed = makeLandmarks(0.01);
    collapsed[9] = { ...collapsed[0]! };
    const result = updatePinchState(false, normalized, collapsed);
    expect(result.ratio).toBe(Number.POSITIVE_INFINITY);
    expect(result.isPinching).toBe(false);
  });

  it('clamps slider thresholds to maintain the required gap', () => {
    expect(clampPinchThresholds(0.22, 0.1)).toEqual({ pinchOn: 0.22, pinchOff: 0.28 });
  });
});

describe('stable hand ID matching', () => {
  it('preserves IDs when detection order swaps and handedness is irrelevant', () => {
    const matcher = new StableHandMatcher();
    const ids = new Int32Array(2);
    matcher.update([{ x: 10, y: 10 }, { x: 90, y: 10 }], 2, ids);
    expect(Array.from(ids)).toEqual([0, 1]);

    matcher.update([{ x: 92, y: 11 }, { x: 12, y: 11 }], 2, ids);
    expect(Array.from(ids)).toEqual([1, 0]);
  });

  it('assigns a new stable ID when a newly appearing wrist has no previous match', () => {
    const matcher = new StableHandMatcher();
    const ids = new Int32Array(2);
    matcher.update([{ x: 20, y: 20 }], 1, ids);
    expect(ids[0]).toBe(0);
    matcher.update([{ x: 20, y: 20 }, { x: 80, y: 20 }], 2, ids);
    expect(Array.from(ids)).toEqual([0, 1]);
  });
});
