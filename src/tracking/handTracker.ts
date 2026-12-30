import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import type { Category, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { mapVideoToNormalized } from './coordinateMapper';
import type { CoverFitMapping, Point2D } from './coordinateMapper';
import { aspectRatio } from '../coordinates';
import { StableHandMatcher } from './handIdentity';
import {
  clampPinchThresholds,
  createPinchPersistenceState,
  updatePinchPersistence,
  updatePinchState,
} from './pinch';
import type { PinchPersistenceState, PinchResult } from './pinch';
import { OneEuroLandmarkFilter } from './oneEuroFilter';
import {
  DETECTION_INPUT_MAX_DIM_PX,
  HAND_LOST_GRACE_MS,
  ONE_EURO_BETA,
  ONE_EURO_D_CUTOFF,
  ONE_EURO_MIN_CUTOFF,
  PINCH_OFF_RATIO,
  PINCH_ON_RATIO,
  PINCH_PERSISTENCE_MS,
} from '../config/feel';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MAX_HANDS = 2;
const LANDMARK_COUNT = 21;

function currentOneEuroConfig() {
  return {
    minCutoff: ONE_EURO_MIN_CUTOFF,
    beta: ONE_EURO_BETA,
    dCutoff: ONE_EURO_D_CUTOFF,
  }
};

export interface TrackedHand {
  id: number;
  handedness: string;
  normalizedLandmarks: readonly NormalizedLandmark[];
  /** Mirrored cover-fit landmark positions in normalized canvas coords (0..1). */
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

type MutablePoint = { x: number; y: number };

interface HandState {
  readonly id: number;
  handedness: string;
  readonly filter: OneEuroLandmarkFilter;
  readonly mappedLandmarks: MutablePoint[];
  normalizedLandmarks: readonly NormalizedLandmark[];
  readonly pinch: PinchResult;
  /** Raw hysteresis state, before the 60 ms persistence gate. */
  rawPinching: boolean;
  readonly pinchPersistence: PinchPersistenceState;
  lastSeenMs: number;
  debugLabel: string;
  debugLabelWidth: number;
}

export class HandTracker {
  private landmarker: HandLandmarker | undefined;
  private lastVideoTime = -1;
  private lastTimestampMs = -1;
  private mapping: CoverFitMapping;
  /** 'gpu' | 'cpu' | 'unknown' — which delegate the landmarker is running on. */
  private delegate: 'gpu' | 'cpu' | 'unknown' = 'unknown';
  private pinchOn = PINCH_ON_RATIO;
  private pinchOff = PINCH_OFF_RATIO;
  private handCount = 0;
  private inferenceTimeMs = 0;
  /** Reused downscale target so detectForVideo never sees a full-res frame. */
  private inferenceCanvas: HTMLCanvasElement | null = null;
  private inferenceContext: CanvasRenderingContext2D | null = null;
  private readonly matcher = new StableHandMatcher();
  private readonly wristPoints: Point2D[] = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  private readonly handIds = new Int32Array(MAX_HANDS);
  private readonly thresholdsOn = new Float64Array(MAX_HANDS).fill(PINCH_ON_RATIO);
  private readonly thresholdsOff = new Float64Array(MAX_HANDS).fill(PINCH_OFF_RATIO);
  private readonly rawMapped: MutablePoint[][] = Array.from(
    { length: MAX_HANDS },
    () =>
      Array.from(
        { length: LANDMARK_COUNT },
        () => ({ x: 0, y: 0 }),
      ),
  );
  private readonly states = new Map<number, HandState>();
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
      pinchPoint: { x: 0, y: 0 },
      wrist: { x: 0, y: 0 },
      middleMcp: { x: 0, y: 0 },
    },
  }));

  constructor(mapping: CoverFitMapping, pinchOn = PINCH_ON_RATIO, pinchOff = PINCH_OFF_RATIO) {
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
      options.pinchOn ?? PINCH_ON_RATIO,
      options.pinchOff ?? PINCH_OFF_RATIO,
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
    const result = this.landmarker.detectForVideo(this.inferenceSource(video), timestampMs);
    this.inferenceTimeMs = performance.now() - startedAt;
    this.updateHands(result.landmarks, result.handedness, nowMs);
    return true;
  }

  /**
   * Frame handed to MediaPipe. Full-res webcam frames cost real inference
   * time, so frames larger than DETECTION_INPUT_MAX_DIM_PX on the long side
   * are drawn into a reused canvas first; landmark coords stay normalized.
   */
  private inferenceSource(video: HTMLVideoElement): HTMLVideoElement | HTMLCanvasElement {
    const maxDim = Math.max(1, DETECTION_INPUT_MAX_DIM_PX);
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!(vw > 0) || !(vh > 0) || Math.max(vw, vh) <= maxDim) return video;

    const scale = maxDim / Math.max(vw, vh);
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));
    if (!this.inferenceCanvas) {
      this.inferenceCanvas = document.createElement('canvas');
      this.inferenceContext = this.inferenceCanvas.getContext('2d');
    }
    if (this.inferenceCanvas.width !== w || this.inferenceCanvas.height !== h) {
      this.inferenceCanvas.width = w;
      this.inferenceCanvas.height = h;
    }
    this.inferenceContext!.drawImage(video, 0, 0, w, h);
    return this.inferenceCanvas;
  }

  private createHandState(id: number): HandState {
    return {
      id,
      handedness: 'Unknown',
      filter: new OneEuroLandmarkFilter(LANDMARK_COUNT),
      mappedLandmarks: Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0, y: 0 })),
      normalizedLandmarks: [],
      pinch: {
        isPinching: false,
        ratio: Number.POSITIVE_INFINITY,
        thumbTip: { x: 0, y: 0 },
        indexTip: { x: 0, y: 0 },
        pinchPoint: { x: 0, y: 0 },
        wrist: { x: 0, y: 0 },
        middleMcp: { x: 0, y: 0 },
      },
      rawPinching: false,
      pinchPersistence: createPinchPersistenceState(false),
      lastSeenMs: 0,
      debugLabel: '',
      debugLabelWidth: 96,
    };
  }

  private updateHands(
    landmarks: NormalizedLandmark[][],
    handedness: Category[][],
    detectionTimeMs: number = performance.now(),
  ): void {
    const detectedCount = Math.min(landmarks.length, MAX_HANDS);
    for (let i = 0; i < detectedCount; i += 1) {
      const wrist = landmarks[i]?.[0];
      if (wrist) mapVideoToNormalized(wrist, this.mapping, this.wristPoints[i]);
    }
    this.matcher.update(
      this.wristPoints,
      detectedCount,
      this.handIds,
      detectionTimeMs,
      HAND_LOST_GRACE_MS,
    );

    const aspect = aspectRatio(this.mapping.canvasWidth, this.mapping.canvasHeight);
    const detectedStates: HandState[] = [];

    for (let i = 0; i < detectedCount; i += 1) {
      const source = landmarks[i]!;
      const id = this.handIds[i]!;
      let state = this.states.get(id);
      if (!state) {
        state = this.createHandState(id);
        this.states.set(id, state);
      }
      state.handedness = handedness[i]?.[0]?.categoryName ?? 'Unknown';
      state.normalizedLandmarks = source;

      const rawRow = this.rawMapped[i]!;
      for (let j = 0; j < LANDMARK_COUNT; j += 1) {
        const landmark = source[j];
        const raw = rawRow[j]!;
        if (landmark) {
          mapVideoToNormalized(landmark, this.mapping, raw);
        } else {
          raw.x = state.mappedLandmarks[j]!.x;
          raw.y = state.mappedLandmarks[j]!.y;
        }
      }

      state.filter.filter(
        rawRow,
        detectionTimeMs,
        currentOneEuroConfig(),
        state.mappedLandmarks,
        LANDMARK_COUNT,
      );

      updatePinchState(
        state.rawPinching,
        source,
        state.mappedLandmarks,
        this.thresholdsOn[i]!,
        this.thresholdsOff[i]!,
        state.pinch,
        aspect,
      );
      state.rawPinching = state.pinch.isPinching;
      const committedPinching = updatePinchPersistence(
        state.pinchPersistence,
        state.rawPinching,
        detectionTimeMs,
        PINCH_PERSISTENCE_MS,
      );
      state.pinch.isPinching = committedPinching;
      state.lastSeenMs = detectionTimeMs;
      state.debugLabel = `H${id} · ${
        Number.isFinite(state.pinch.ratio) ? state.pinch.ratio.toFixed(2) : '—'
      }`;
      detectedStates.push(state);
    }

    const activeStates: HandState[] = [...detectedStates];
    const ghosts: HandState[] = [];
    for (const state of this.states.values()) {
      if (detectedStates.indexOf(state) !== -1) continue;
      const elapsed = detectionTimeMs - state.lastSeenMs;
      if (elapsed >= 0 && elapsed <= HAND_LOST_GRACE_MS) ghosts.push(state);
    }
    ghosts.sort((a, b) => b.lastSeenMs - a.lastSeenMs || a.id - b.id);
    for (const ghost of ghosts) {
      if (activeStates.length >= MAX_HANDS) break;
      activeStates.push(ghost);
    }

    for (const state of Array.from(this.states.values())) {
      if (activeStates.indexOf(state) === -1) this.states.delete(state.id);
    }

    this.handCount = activeStates.length;
    for (let slot = 0; slot < MAX_HANDS; slot += 1) {
      const target = this.hands[slot]!;
      const state = activeStates[slot];
      if (!state) continue;
      target.id = state.id;
      target.handedness = state.handedness;
      target.normalizedLandmarks = state.normalizedLandmarks;
      target.mappedLandmarks = state.mappedLandmarks;
      target.pinch = state.pinch;
      target.debugLabel = state.debugLabel;
      target.debugLabelWidth = state.debugLabelWidth;
    }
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
    this.states.clear();
    this.handCount = 0;
  }
}
