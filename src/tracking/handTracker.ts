import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { Category, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { createCoverFitMapping, mapVideoToCanvas } from './coordinateMapper';
import type { CoverFitMapping, Point2D } from './coordinateMapper';
import { StableHandMatcher } from './handIdentity';
import { clampPinchThresholds, updatePinchState } from './pinch';
import type { PinchResult } from './pinch';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MAX_HANDS = 2;
const LANDMARK_COUNT = 21;

export interface TrackedHand {
  id: number;
  handedness: string;
  normalizedLandmarks: readonly NormalizedLandmark[];
  mappedLandmarks: Point2D[];
  pinch: PinchResult;
  debugLabel: string;
  debugLabelWidth: number;
}

export interface TrackerOptions {
  readonly videoElement: HTMLVideoElement;
  readonly initialMapping: CoverFitMapping;
  readonly pinchOn?: number;
  readonly pinchOff?: number;
}

export class HandTracker {
  private landmarker: HandLandmarker | undefined;
  private lastVideoTime = -1;
  private lastTimestampMs = -1;
  private mapping: CoverFitMapping;
  /** 'gpu' | 'cpu' | 'unknown' — which delegate the landmarker is running on. */
  private delegate: 'gpu' | 'cpu' | 'unknown' = 'unknown';
  private pinchOn = 0.18;
  private pinchOff = 0.28;
  private handCount = 0;
  private inferenceTimeMs = 0;
  private readonly matcher = new StableHandMatcher();
  private readonly wristPoints: Point2D[] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  private readonly handIds = new Int32Array(MAX_HANDS);
  private previousPinchIds = new Int32Array(MAX_HANDS).fill(-1);
  private previousPinch = new Uint8Array(MAX_HANDS);
  private nextPinchIds = new Int32Array(MAX_HANDS).fill(-1);
  private nextPinch = new Uint8Array(MAX_HANDS);
  private readonly thresholdsOn = new Float64Array(MAX_HANDS).fill(0.18);
  private readonly thresholdsOff = new Float64Array(MAX_HANDS).fill(0.28);
  private readonly hands: TrackedHand[] = Array.from({ length: MAX_HANDS }, () => ({
    id: 0,
    handedness: 'Unknown',
    debugLabel: '',
    debugLabelWidth: 96,
    normalizedLandmarks: [],
    mappedLandmarks: Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0, y: 0 })),
    pinch: {
      isPinching: false,
      ratio: Number.POSITIVE_INFINITY,
      thumbTip: { x: 0, y: 0 },
      indexTip: { x: 0, y: 0 },
      wrist: { x: 0, y: 0 },
      middleMcp: { x: 0, y: 0 },
    },
  }));

  constructor(mapping: CoverFitMapping, pinchOn = 0.18, pinchOff = 0.28) {
    this.mapping = mapping;
    const thresholds = clampPinchThresholds(pinchOn, pinchOff);
    this.pinchOn = thresholds.pinchOn;
    this.pinchOff = thresholds.pinchOff;
    this.thresholdsOn.fill(this.pinchOn);
    this.thresholdsOff.fill(this.pinchOff);
  }

  static async create(options: TrackerOptions): Promise<HandTracker> {
    const tracker = new HandTracker(
      options.initialMapping,
      options.pinchOn ?? 0.18,
      options.pinchOff ?? 0.28,
    );
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);
    const baseOptions = {
      modelAssetPath: MODEL_URL,
      delegate: 'GPU' as const,
    };
    const commonOptions = {
      runningMode: 'VIDEO' as const,
      numHands: MAX_HANDS,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    };
    try {
      tracker.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions,
        ...commonOptions,
      });
      tracker.delegate = 'gpu';
    } catch {
      tracker.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
        ...commonOptions,
      });
      tracker.delegate = 'cpu';
    }
    return tracker;
  }

  setMapping(mapping: CoverFitMapping): void {
    this.mapping = mapping;
  }

  setPinchThresholds(pinchOn: number, pinchOff: number): void {
    const thresholds = clampPinchThresholds(pinchOn, pinchOff);
    this.pinchOn = thresholds.pinchOn;
    this.pinchOff = thresholds.pinchOff;
    this.thresholdsOn.fill(this.pinchOn);
    this.thresholdsOff.fill(this.pinchOff);
  }

  setPinchSlider(handIndex: number, pinchOn: number, pinchOff: number): void {
    if (handIndex < 0 || handIndex >= MAX_HANDS) return;
    const thresholds = clampPinchThresholds(pinchOn, pinchOff);
    this.thresholdsOn[handIndex] = thresholds.pinchOn;
    this.thresholdsOff[handIndex] = thresholds.pinchOff;
  }

  /** Returns true only when it processed a previously unseen decoded video frame. */
  detectIfNewFrame(video: HTMLVideoElement, nowMs: number): boolean {
    if (!this.landmarker || video.readyState < 2 || video.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = video.currentTime;
    const timestampMs = Math.max(nowMs, this.lastTimestampMs + 0.001);
    this.lastTimestampMs = timestampMs;
    const startedAt = performance.now();
    const result = this.landmarker.detectForVideo(video, timestampMs);
    this.inferenceTimeMs = performance.now() - startedAt;
    this.updateHands(result.landmarks, result.handedness);
    return true;
  }

  private updateHands(landmarks: NormalizedLandmark[][], handedness: Category[][]): void {
    this.handCount = Math.min(landmarks.length, MAX_HANDS);
    for (let i = 0; i < this.handCount; i += 1) {
      const wrist = landmarks[i]?.[0];
      if (wrist) mapVideoToCanvas(wrist, this.mapping, this.wristPoints[i]);
    }
    this.matcher.update(this.wristPoints, this.handCount, this.handIds);

    this.nextPinch.fill(0);
    this.nextPinchIds.fill(-1);
    for (let handIndex = 0; handIndex < this.handCount; handIndex += 1) {
      const source = landmarks[handIndex]!;
      const hand = this.hands[handIndex]!;
      hand.id = this.handIds[handIndex]!;
      hand.handedness = handedness[handIndex]?.[0]?.categoryName ?? 'Unknown';
      hand.normalizedLandmarks = source;
      for (let i = 0; i < LANDMARK_COUNT; i += 1) {
        const landmark = source[i];
        const mapped = hand.mappedLandmarks[i]!;
        if (landmark) mapVideoToCanvas(landmark, this.mapping, mapped);
      }
      let previousPinching = false;
      for (let previousIndex = 0; previousIndex < MAX_HANDS; previousIndex += 1) {
        if (this.previousPinchIds[previousIndex] === hand.id) {
          previousPinching = this.previousPinch[previousIndex] === 1;
          break;
        }
      }
      const pinch = updatePinchState(
        previousPinching,
        source,
        hand.mappedLandmarks,
        this.thresholdsOn[handIndex]!,
        this.thresholdsOff[handIndex]!,
        hand.pinch,
      );
      hand.debugLabel = `H${hand.id} · ${Number.isFinite(pinch.ratio) ? pinch.ratio.toFixed(2) : '—'}`;
      this.nextPinchIds[handIndex] = hand.id;
      this.nextPinch[handIndex] = pinch.isPinching ? 1 : 0;
    }
    const oldIds = this.previousPinchIds;
    this.previousPinchIds = this.nextPinchIds;
    this.nextPinchIds = oldIds;
    const oldStates = this.previousPinch;
    this.previousPinch = this.nextPinch;
    this.nextPinch = oldStates;
  }

  get trackedHands(): readonly TrackedHand[] {
    return this.hands;
  }

  get count(): number {
    return this.handCount;
  }

  get inferenceMs(): number {
    return this.inferenceTimeMs;
  }

  /** Which delegate the landmarker is running on: 'gpu' | 'cpu' | 'unknown'. */
  get delegateName(): 'gpu' | 'cpu' | 'unknown' {
    return this.delegate;
  }

  close(): void {
    this.landmarker?.close();
    this.landmarker = undefined;
  }
}
