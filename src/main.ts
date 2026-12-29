import { startCamera, stopCamera } from './camera';
import { createTelemetryUpdater, type TelemetrySnapshot } from './render/telemetry';
import { createCoverFitMapping } from './tracking/coordinateMapper';
import { HandTracker } from './tracking/handTracker';
import { NOTES } from './audio/scale';
import { getAudioEngine } from './audio/audioEngine';
import { StringCreationEngine } from './gestures/stringCreation';
import { Renderer } from './render/renderer';
import './styles/theme.css';

const APP_HTML = `
<canvas id="main-canvas" aria-label="Mirrored webcam with hand tracking and string overlay"></canvas>
<video id="webcam" class="video-hidden" playsinline muted autoplay></video>
<main class="hud">
  <section class="debug-pill" aria-label="Live tracking telemetry">
    <span class="label">telemetry</span>
    <span><b>fps</b> <span data-fps>0</span></span>
    <span><b>inference</b> <span data-inference>0 ms</span></span>
    <span><b>hands</b> <span data-hands>0</span></span>
    <span><b>points</b> <span data-points>0</span></span>
    <span class="pinch-ratio"><b>pinch</b> <span data-pinch>—</span></span>
    <span><b>strings</b> <span data-strings>0</span></span>
    <span class="last-event"><b>event</b> <span data-event>—</span></span>
    <span class="audio-status"><b>audio</b> <span data-audio>off</span></span>
    <span><b>camera</b> <span data-camera>starting</span></span>
    <span><b>tracker</b> <span data-tracker>unknown</span></span>
    <span><b>ready</b> <span data-ready-state>0</span></span>
  </section>
  <div class="controls" aria-label="Pinch debug controls">
    <div class="panel">
      <h3>Shared pinch thresholds</h3>
      <div class="slider-row">
        <label for="h0-pinch-on">pinch-on</label>
        <input id="h0-pinch-on" type="range" min="0.01" max="0.23" step="0.01" value="0.18" />
        <span class="value" id="h0-pinch-on-val">0.18</span>
      </div>
      <div class="slider-row">
        <label for="h0-pinch-off">pinch-off</label>
        <input id="h0-pinch-off" type="range" min="0.06" max="0.99" step="0.01" value="0.28" />
        <span class="value" id="h0-pinch-off-val">0.28</span>
      </div>
      <div class="range-badge">pinch-off stays ≥ pinch-on + 0.06</div>
    </div>
  </div>
</main>
<div id="error-banner" class="error-banner" role="alert" hidden></div>
`;

const pinchRatios = new Float64Array(2)

// Last pluck event string, set by the engine's onPluck callback.
// Flat note names from NOTES[...].name (C / D / Eb / G / Ab).
let lastEvent = ''

// Audio engine (lazily initialized on first user gesture)
let audioEngine: ReturnType<typeof getAudioEngine> | null = null

function ensureAudioEngine(): ReturnType<typeof getAudioEngine> {
  if (!audioEngine) {
    audioEngine = getAudioEngine()
  }
  return audioEngine
}

/** Initialize and resume the audio engine (must be called from a user gesture). */
async function initAudio(): Promise<void> {
  const eng = ensureAudioEngine()
  await eng.resume()
  updateAudioTelemetry()
}

// Canvas & video refs
let canvas: HTMLCanvasElement
let ctx: CanvasRenderingContext2D
let video: HTMLVideoElement
let mapping: ReturnType<typeof createCoverFitMapping>
let tracker: HandTracker
let resizeObserver: ResizeObserver
let updateTelemetry: ReturnType<typeof createTelemetryUpdater>
let engine: StringCreationEngine | null = null
let renderer: Renderer | null = null

// Runtime state for HUD instrumentation
let cameraState: 'starting' | 'active' | 'error' | 'unsupported' = 'starting'
let trackerState: 'gpu' | 'cpu' | 'unknown' | 'not-ready' = 'unknown'

// Keyboard shortcuts: U = undo last string, R = clear all strings, Space = mute toggle
const handleKeyboard = (e: KeyboardEvent): void => {
  if (e.key === ' ') {
    e.preventDefault()
    const eng = ensureAudioEngine()
    eng.setMuted(!eng.isMuted)
    updateAudioTelemetry()
    return
  }
  if (!engine) return
  if (e.key === 'U') {
    engine.undoLastString()
  } else if (e.key === 'R') {
    engine.clearStrings()
  }
}
window.addEventListener('keydown', handleKeyboard)

function updateAudioTelemetry(): void {
  if (!audioEngine) return
  const audioNode = document.querySelector<HTMLElement>('[data-audio]')
  if (!audioNode) return
  if (audioEngine.isMuted) {
    audioNode.textContent = 'muted'
    audioNode.classList.add('muted')
    audioNode.classList.remove('live')
  } else if (audioEngine.isSuspended) {
    audioNode.textContent = 'suspended (click to start)'
    audioNode.classList.remove('muted', 'live')
  } else {
    audioNode.textContent = `live (${audioEngine.activeVoiceCount} voices)`
    audioNode.classList.add('live')
    audioNode.classList.remove('muted')
  }
}

// Render loop scheduler: requestVideoFrameCallback (video-synced) with rAF fallback.
let scheduled = false
let animationFrameId = 0

function schedule(step: (now: number) => void): void {
  if (scheduled) return
  scheduled = true
  const videoElement = video as HTMLVideoElement & {
    requestVideoFrameCallback?: (cb: FrameRequestCallback) => number
  }
  const rvfc = videoElement.requestVideoFrameCallback
  if (typeof rvfc === 'function') {
    // Call as a method on the video element so the native `this` receiver is correct.
    videoElement.requestVideoFrameCallback(step)
  } else {
    animationFrameId = window.requestAnimationFrame(step)
  }
}

function cancelScheduled(): void {
  if (animationFrameId !== 0) {
    window.cancelAnimationFrame(animationFrameId)
    animationFrameId = 0
  }
}

// --- Main entry point -------------------------------------------------------

async function main(): Promise<void> {
  document.body.insertAdjacentHTML('afterbegin', APP_HTML)

  canvas = document.getElementById('main-canvas') as HTMLCanvasElement
  video = document.getElementById('webcam') as HTMLVideoElement
  ctx = canvas.getContext('2d')!

  // Error handling
  const errorBanner = document.getElementById('error-banner')!
  if (!ctx) {
    showError(errorBanner, 'Canvas rendering is unavailable in this browser.')
    return
  }
  console.log('[HoloHarp] Canvas context ready')

  // Resize handling (DPR-aware canvas sizing). Cap DPR at 2 on small screens
  // so phones don't render at 3x native resolution, which causes lag.
  const applySize = (): void => {
    const rawDpr = Math.max(1, window.devicePixelRatio || 1)
    const dpr = window.screen.width < 768 ? Math.min(rawDpr, 2) : rawDpr
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr))
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
  }
  resizeObserver = new ResizeObserver(applySize)
  resizeObserver.observe(canvas)
  window.addEventListener('resize', applySize, { passive: true })
  applySize()

  // Start camera
  let stream: MediaStream | null = null
  try {
    stream = await startCamera(video)
    cameraState = 'active'
    console.log(`[HoloHarp] Camera started: ${video.videoWidth}x${video.videoHeight}, readyState=${video.readyState}`)
  } catch (error) {
    cameraState = 'error'
    const message = error instanceof Error ? error.message : 'Camera startup failed.'
    showError(errorBanner, message)
    console.error('[HoloHarp] Camera error:', message)
    return
  }

  // Initialize mapping
  mapping = createCoverFitMapping(
    canvas.width,
    canvas.height,
    video.videoWidth || 1280,
    video.videoHeight || 720
  )

  // Initialize hand tracker
  try {
    tracker = await HandTracker.create({ videoElement: video, initialMapping: mapping })
    trackerState = tracker.delegateName
    console.log(`[HoloHarp] Hand tracker ready: delegate=${trackerState}, model=https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`)
  } catch (error) {
    stopCamera(stream)
    const message = error instanceof Error ? error.message : 'Hand tracking failed to initialize.'
    showError(errorBanner, 'Hand tracking failed to initialize: ' + message)
    console.error('[HoloHarp] Tracker error:', message)
    return
  }

  // Initialize telemetry updater
  const telemetryRoot = document.querySelector<HTMLElement>('.debug-pill')!
  updateTelemetry = createTelemetryUpdater(telemetryRoot)

  // Initialize string creation engine
  engine = new StringCreationEngine({
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    onStringCreated: function () { },
    onStringDeleted: function (id) {
      renderer?.retireEffect(id)
    },
    onCleared: function () {
      renderer?.clearEffects()
    },
    onPluck: function (event) {
      const noteName = NOTES[event.noteIndex]!.name
      lastEvent = 'flick ' + Math.round(event.speedPxPerSec) + ' px/s -> play ' + noteName

      // Play the plucked note through the audio engine.
      // Resume the AudioContext first — mobile browsers keep it suspended
      // until the first touch gesture, so a pluck without a prior click
      // would otherwise produce silence. resume() is fire-and-forget; the
      // scheduled note plays once the context becomes active.
      try {
        const eng = ensureAudioEngine()
        if (eng.isSuspended) {
          void eng.resume()
        }
        eng.playNote(event.noteIndex, event.volume, event.brightness, event.pan)
      } catch {
        // Audio may not be initialized yet; the user needs to click/press/tap first
      }

      // Trigger Phase 4 pluck effects on the rendered string.
      renderer?.notePlucked(event.stringId, event.hitPoint, event.timestamp, event.speedPxPerSec)
    },
  })

  // Initialize the Phase 4 renderer
  renderer = new Renderer(ctx, video, tracker, engine, mapping, updateTelemetry)

  // Start render loop
  const step = (now: number): void => {
    scheduled = false
    if (video.readyState >= 2 && video.videoWidth > 0 && renderer !== null && engine !== null) {
      renderer.render(now, lastEvent)
      updateAudioTelemetry()
      // Update instrumentation-only HUD fields (renderer.render handles fps/inference/hands/pinch)
      const cameraNode = document.querySelector<HTMLElement>('[data-camera]')
      const trackerNode = document.querySelector<HTMLElement>('[data-tracker]')
      const readyStateNode = document.querySelector<HTMLElement>('[data-ready-state]')
      if (cameraNode) cameraNode.textContent = cameraState
      if (trackerNode) trackerNode.textContent = trackerState
      if (readyStateNode) readyStateNode.textContent = String(video.readyState)
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    schedule(step)
  }
  schedule(step)

  // Initialize audio on first user gesture (browser requirement).
  // Mobile browsers resume on touchstart; desktop on click/keydown.
  const startAudioOnce = (): void => {
    void initAudio()
    window.removeEventListener('click', startAudioOnce)
    window.removeEventListener('keydown', startAudioOnce)
    window.removeEventListener('touchstart', startAudioOnce)
  }
  window.addEventListener('click', startAudioOnce, { once: false })
  window.addEventListener('keydown', startAudioOnce, { once: false })
  window.addEventListener('touchstart', startAudioOnce, { once: false, passive: true })

  // Clean up audio on page unload
  window.addEventListener('beforeunload', () => {
    cancelScheduled()
    audioEngine?.dispose()
    tracker?.close()
  })
}

// Helper: show error banner
function showError(container: HTMLElement, message: string): void {
  container.classList.add('startup-error')
  container.hidden = false
  container.replaceChildren()
  const title = document.createElement('strong')
  title.textContent = 'HoloHarp could not start'
  const detail = document.createElement('p')
  detail.textContent = message
  container.append(title, detail)
}

// Entry point
;(function () {
  void main()
})()
