export type CameraErrorKind = 'permission' | 'missing' | 'busy' | 'unsupported' | 'unknown';

export interface CameraError extends Error {
  readonly kind: CameraErrorKind;
}

export async function startCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw makeCameraError('unsupported', 'This browser does not support webcam access. Open HoloHarp in a modern browser over HTTPS or localhost.');
  }

  try {
    // Lower resolution on small screens keeps the decode + track pipeline light
    // on phones, which reduces camera lag. 'ideal' is a hint — the browser may
    // still pick something close, so this is a soft cap, not a hard limit.
    const isSmallScreen = window.screen.width < 768;
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: isSmallScreen ? 640 : 1280 },
        height: { ideal: isSmallScreen ? 480 : 720 },
        frameRate: { ideal: 30 },
        facingMode: 'user',
      },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    return stream;
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw makeCameraError('permission', 'Camera permission was denied. Allow camera access in your browser settings, then reload.');
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw makeCameraError('missing', 'No camera was found. Connect or enable a webcam, then reload.');
    }
    if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
      throw makeCameraError('busy', 'The camera could not start. It may be in use by another app; close that app and try again.');
    }
    throw makeCameraError('unknown', 'The camera could not be started. Check your device and browser permissions, then try again.');
  }
}

function makeCameraError(kind: CameraErrorKind, message: string): CameraError {
  return Object.assign(new Error(message), { kind });
}

export function stopCamera(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}
