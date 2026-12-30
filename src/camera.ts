export type CameraErrorKind = 'permission' | 'missing' | 'busy' | 'unsupported' | 'unknown';

export interface CameraError extends Error {
  readonly kind: CameraErrorKind;
}

export async function startCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw makeCameraError('unsupported', 'This browser does not support webcam access. Open HoloHarp in a modern browser over HTTPS or localhost.');
  }

  // Fallback order: user-facing full constraints → user-facing only → any video.
  const constraints = [
    { audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } },
    { audio: false, video: { facingMode: 'user' } },
    { audio: false, video: true },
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

  // Play the video. On mobile, autoplay can be rejected even from a user
  // gesture; if so, retry on the next touch/click so the camera feed starts.
  try {
    await video.play();
  } catch {
    await new Promise<void>((resolve, reject) => {
      const cleanup = (): void => {
        window.removeEventListener('touchstart', onTouch);
        window.removeEventListener('click', onTouch);
      };
      const onTouch = async (): Promise<void> => {
        try {
          await video.play();
          cleanup();
          resolve();
        } catch (err) {
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      };
      // Listen on window, not the video element — the canvas overlays the
      // video and receives all pointer events, so video-level listeners
      // would never fire and autoplay recovery would be impossible.
      window.addEventListener('touchstart', onTouch, { once: true, passive: true });
      window.addEventListener('click', onTouch, { once: true });
      // Fallback: never hang forever if the user never touches again.
      setTimeout(() => {
        cleanup();
        reject(new Error('video.play() could not complete — try tapping the screen.'));
      }, 5000);
    });
  }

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
