export type CameraErrorKind = 'permission' | 'missing' | 'busy' | 'unsupported' | 'unknown';

export interface CameraError extends Error {
  readonly kind: CameraErrorKind;
}

export async function startCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw makeCameraError('unsupported', 'This browser does not support webcam access. Open HoloHarp in a modern browser over HTTPS or localhost.');
  }

  // Try front-facing ('user') first, fall back to any available camera.
  const constraints = [
    { video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'user', audio: false } },
    { video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, facingMode: 'environment', audio: false } },
    { video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 }, audio: false } },
  ] as const;

  let stream: MediaStream | null = null;
  let lastError: Error | null = null;

  for (const constraint of constraints) {
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraint);
      break;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      continue;
    }
  }

  if (!stream) {
    const name = lastError instanceof DOMException ? lastError.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw makeCameraError('permission', 'Camera permission was denied. Allow camera access in your browser settings, then reload.');
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw makeCameraError('missing', 'No camera was found. Connect or enable a webcam, then reload.');
    }
    if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
      throw makeCameraError('busy', 'The camera could not start. It may be in use by another app; close that app and try again.');
    }
    throw makeCameraError('unknown', lastError?.message ?? 'The camera could not be started. Check your device and browser permissions, then try again.');
  }

  video.srcObject = stream;

  // iOS Safari requires these attributes to decode and show the video feed.
  // Without playsinline/webkit-playsinline, video may go fullscreen or black.
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.setAttribute('muted', '');
  video.setAttribute('autoplay', '');

  await video.play();

  // Wait for loadedmetadata so videoWidth/videoHeight are populated before
  // the render loop reads them. Without this, the canvas can be cleared on
  // the first frames because video.videoWidth is still 0.
  await new Promise<void>((resolve) => {
    if (video.readyState >= 2) {
      resolve();
      return;
    }
    const onLoaded = (): void => {
      video.removeEventListener('loadedmetadata', onLoaded);
      resolve();
    };
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    // Fallback timeout in case the event never fires.
    setTimeout(resolve, 2000);
  });

  return stream;
}

function makeCameraError(kind: CameraErrorKind, message: string): CameraError {
  return Object.assign(new Error(message), { kind });
}

export function stopCamera(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}
