export interface TelemetrySnapshot {
  readonly fps: number;
  readonly inferenceMs: number;
  readonly hands: number;
  readonly pinchRatios: ArrayLike<number>;
  readonly cameraState?: 'starting' | 'active' | 'error' | 'unsupported';
  readonly trackerState?: 'gpu' | 'cpu' | 'unknown' | 'not-ready';
  readonly videoReadyState?: number;
}

/** A single live-tracking event (pluck, stringCreated, pinch). */
export interface LiveEvent {
  readonly type: 'pluck' | 'stringCreated' | 'pinch';
  readonly text: string;
  readonly now: number;
}

/** Format a pluck event for the live tracking panel. */
export function formatPluckEvent(
  speedShortSidePerSec: number,
  noteName: string,
): string {
  return `flick ${Math.round(speedShortSidePerSec)} short-sides/s  →  play ${noteName}`;
}

/** Format a stringCreated event for the live tracking panel. */
export function formatStringCreatedEvent(noteName: string): string {
  return `string created  →  ${noteName}`;
}

/** Format a pinch event for the live tracking panel. */
export function formatPinchEvent(ratio: number): string {
  return `pinch gap ${ratio.toFixed(2)}`;
}

/**
 * Age in ms of the camera frame currently on screen: `nowMs` minus the last
 * time `video.currentTime` advanced. Returns NaN before the first frame.
 */
export function frameAgeMs(nowMs: number, lastFrameChangeMs: number): number {
  if (!Number.isFinite(lastFrameChangeMs) || lastFrameChangeMs <= 0) {
    return Number.NaN;
  }
  return Math.max(0, nowMs - lastFrameChangeMs);
}

export function createTelemetryUpdater(root: HTMLElement): (snapshot: TelemetrySnapshot, nowMs: number) => void {
  let lastUpdate = -Infinity;
  const fpsNode = root.querySelector<HTMLElement>('[data-fps]');
  const inferenceNode = root.querySelector<HTMLElement>('[data-inference]');
  const handsNode = root.querySelector<HTMLElement>('[data-hands]');
  const pointsNode = root.querySelector<HTMLElement>('[data-points]');
  const pinchNode = root.querySelector<HTMLElement>('[data-pinch]');
  const cameraNode = root.querySelector<HTMLElement>('[data-camera]');
  const trackerNode = root.querySelector<HTMLElement>('[data-tracker]');
  const readyStateNode = root.querySelector<HTMLElement>('[data-ready-state]');

  return (snapshot, nowMs) => {
    if (nowMs - lastUpdate < 250) return;
    lastUpdate = nowMs;
    if (fpsNode) fpsNode.textContent = snapshot.fps.toFixed(0);
    if (inferenceNode) inferenceNode.textContent = `${snapshot.inferenceMs.toFixed(1)} ms`;
    if (handsNode) handsNode.textContent = String(snapshot.hands);
    if (pointsNode) pointsNode.textContent = String(snapshot.hands * 21);
    if (pinchNode) {
      if (snapshot.hands === 0) {
        pinchNode.textContent = '—';
      } else {
        let text = '';
        for (let i = 0; i < snapshot.hands; i += 1) {
          if (i > 0) text += ' / ';
          const ratio = snapshot.pinchRatios[i] ?? Number.POSITIVE_INFINITY;
          text += Number.isFinite(ratio) ? ratio.toFixed(2) : '—';
        }
        pinchNode.textContent = text;
      }
    }
    if (cameraNode) cameraNode.textContent = snapshot.cameraState ?? '—';
    if (trackerNode) trackerNode.textContent = snapshot.trackerState ?? '—';
    if (readyStateNode) readyStateNode.textContent = String(snapshot.videoReadyState ?? 0);
  };
}
