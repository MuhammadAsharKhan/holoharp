import { startCamera, stopCamera } from './camera';
import { createCoverFitMapping } from './tracking/coordinateMapper';
import { HandTracker } from './tracking/handTracker';
import { NOTES } from './audio/scale';
import { getAudioEngine } from './audio/audioEngine';
import { StringCreationEngine } from './gestures/stringCreation';
import { Renderer } from './render/renderer';
import { HUD } from './ui/hud';
import { ScaleStrip } from './ui/scaleStrip';
import { Onboarding } from './ui/onboarding';
import { Controls } from './ui/controls';
import { formatPluckEvent, formatStringCreatedEvent, formatPinchEvent } from './render/telemetry';
import { THEMES, loadTheme, saveTheme, cycleTheme, themeColors, type Theme } from './ui/theme';
import { PerfGuard, guardVisibility, isVisibilityPaused, setVisibilityResume } from './render/perfGuard';
import { ClipRecorder } from './ui/recorder';
import { DemoMode } from './ui/demoMode';
import './styles/theme.css';
import './styles/ui.css';

const APP_HTML = `
<canvas id="main-canvas" aria-label="Mirrored webcam with hand tracking and string overlay"></canvas>
<video id="webcam" class="video-hidden" playsinline muted autoplay></video>

<header class="top-bar">
  <div class="top-left" id="perf-pill"></div>
  <div class="top-center">
    <div class="badge">
      <span class="status-dot" aria-hidden="true"></span>
      <span>HoloHarp — Spatial Strings</span>
    </div>
  </div>
  <div class="top-right">
    <button id="help-btn" class="icon-btn" aria-label="Help / Onboarding">?</button>
    <div id="record-indicator" class="record-indicator" role="status" aria-live="polite" hidden>
      <span class="record-dot" aria-hidden="true"></span>
      <span id="record-timer">0:00</span>
    </div>
  </div>
</header>

<div class="bottom">
  <div id="scale-strip" class="scale-strip" aria-label="24-note scale strip"></div>
  <div id="dock" class="dock" aria-label="Controls"></div>
  <div id="live-tracking" class="live-tracking" aria-label="Live tracking events"></div>
</div>

<div id="onboarding-container"></div>
<div id="error-banner" class="error-banner" role="alert" hidden></div>
`;

const pinchRatios = new Float64Array(2)

// Last pluck event string (kept for backward compat / debugging).
let lastEvent = ''

// Audio engine (lazily initialized on first user gesture).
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
  hud?.setAudioStatus({ muted: eng.isMuted, voiceCount: eng.activeVoiceCount })
}

// Canvas & video refs
let canvas: HTMLCanvasElement
let ctx: CanvasRenderingContext2D
let video: HTMLVideoElement
let mapping: ReturnType<typeof createCoverFitMapping>
let tracker: HandTracker
let resizeObserver: ResizeObserver
let engine: StringCreationEngine | null = null
let renderer: Renderer | null = null

// UI components
let hud: HUD | null = null
let scaleStrip: ScaleStrip | null = null
let controls: Controls | null = null
let onboarding: Onboarding | null = null

// Phase 6 modules
let perfGuard: PerfGuard | null = null
let recorder: ClipRecorder | null = null
let demoMode: DemoMode | null = null
let isRecording = false
let disposeVisibility: (() => void) | null = null

// Runtime state for HUD instrumentation
let cameraState: 'starting' | 'active' | 'error' | 'unsupported' = 'starting'
let trackerState: 'gpu' | 'cpu' | 'unknown' | 'not-ready' = 'unknown'

// Camera stream (module scope so demo mode can release it).
let stream: MediaStream | null = null

// Theme
let currentTheme: Theme = loadTheme()

function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme)
  currentTheme = theme
  controls?.setThemeLabel(theme)

  const colors = themeColors(theme)
  renderer?.setThemeColors(colors.accent, colors.primary, colors.secondary, colors.pinch, colors.warm, colors.cool)
}

// Keyboard shortcuts: U = undo, R = clear, Space = mute, H = toggle HUD,
// 1/2/3 = themes, F = fullscreen
const handleKeyboard = (e: KeyboardEvent): void => {
  if (e.key === ' ') {
    e.preventDefault()
    const eng = ensureAudioEngine()
    eng.setMuted(!eng.isMuted)
    hud?.setAudioStatus({ muted: eng.isMuted, voiceCount: eng.activeVoiceCount })
    return
  }
  if (!engine) return
  if (e.key === 'U') {
    engine.undoLastString()
  } else if (e.key === 'R') {
    engine.clearStrings()
  } else if (e.key === 'H') {
    if (hud) {
      if (hud.isHidden()) {
        hud.show()
      } else {
        hud.hide()
      }
    }
  } else if (e.key === '1' || e.key === '2' || e.key === '3') {
    // In demo mode, keys 1-8 play notes directly.
    if (demoMode?.getEnabled()) {
      void playDemoNote(parseInt(e.key, 10) - 1)
    } else {
      const theme = THEMES[parseInt(e.key, 10) - 1]!
      saveTheme(theme)
      applyTheme(theme)
    }
  } else if (e.key >= '4' && e.key <= '8') {
    if (demoMode?.getEnabled()) {
      void playDemoNote(parseInt(e.key, 10) - 1)
    }
  } else if (e.key === 'F' || e.key === 'f') {
    toggleFullscreen()
  }
}
window.addEventListener('keydown', handleKeyboard)

function toggleFullscreen(): void {
  const el = document.getElementById('app') ?? document.body
  if (!document.fullscreenElement) {
    void el.requestFullscreen()
  } else {
    void document.exitFullscreen()
  }
}

/** Phase 6: switch to pointer/demo mode when the camera is unavailable. */
function enableDemoMode(): void {
  if (!engine || !hud || !scaleStrip) return
  const errorBanner = document.getElementById('error-banner')!
  errorBanner.hidden = true
  demoMode = new DemoMode(canvas, engine, hud, scaleStrip, {
    onEnabled: () => {
      // Recording needs camera + audio, hide the record button in demo mode.
      controls?.setRecordVisible(false)
      hud?.addEvent({
        type: 'pluck',
        text: 'demo mode → drag two fingers to create a string, keys 1-8 to play',
        now: performance.now(),
      })
    },
    onDisabled: () => {
      controls?.setRecordVisible(true)
    },
  })
  demoMode.enable()
  renderer?.setTrackingEnabled(false)
  // Stop camera + tracker to release the device in demo mode.
  void stopCamera(stream)
  tracker?.close()
}


function updateAudioTelemetry(): void {
  if (!audioEngine || !hud) return
  hud.setAudioStatus({ muted: audioEngine.isMuted, voiceCount: audioEngine.activeVoiceCount })
}

/** Phase 6: play a scale note from demo mode (keyboard or future UI). */
async function playDemoNote(noteIndex: number): Promise<void> {
  try {
    const eng = ensureAudioEngine()
    if (eng.isSuspended) {
      void eng.resume()
    }
    eng.playNote(noteIndex, 1.0, 1.0, 0)
    scaleStrip?.setActive(noteIndex)
    hud?.addEvent({
      type: 'pluck',
      text: `key  →  play ${NOTES[noteIndex]!.name}`,
      now: performance.now(),
    })
  } catch {
    // Audio not ready yet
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

// Pinch state tracking for live-tracking events.
let prevPinchStates: boolean[] = []

// --- Main entry point ---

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

  // --- UI components ---
  const perfPill = document.getElementById('perf-pill')!
  const liveTracking = document.getElementById('live-tracking')!
  hud = new HUD(perfPill, liveTracking)

  const scaleStripEl = document.getElementById('scale-strip')!
  scaleStrip = new ScaleStrip(scaleStripEl, { notes: NOTES, onNoteClick: (noteIndex) => {
    try {
      const eng = ensureAudioEngine()
      if (eng.isSuspended) {
        void eng.resume()
      }
      eng.playNote(noteIndex, 1.0, 1.0, 0)
      scaleStrip?.setActive(noteIndex)
      hud?.addEvent({
        type: 'pluck',
        text: `tap  →  play ${NOTES[noteIndex]!.name}`,
        now: performance.now(),
      })
    } catch {
      // Audio not ready yet
    }
  }})

  const dockEl = document.getElementById('dock')!
  controls = new Controls(dockEl, {
    onMuteToggle: () => {
      const eng = ensureAudioEngine()
      eng.setMuted(!eng.isMuted)
      hud?.setAudioStatus({ muted: eng.isMuted, voiceCount: eng.activeVoiceCount })
    },
    onReverbChange: (value) => {
      try {
        const eng = ensureAudioEngine()
        eng.setReverbSend(value)
      } catch {
        // Audio not ready
      }
    },
    onClear: () => {
      engine?.clearStrings()
      hud?.setStringsCount(0)
    },
    onUndo: () => {
      engine?.undoLastString()
      hud?.setStringsCount(engine?.stringCount ?? 0)
    },
    onToggleHUD: () => {
      if (hud) {
        if (hud.isHidden()) {
          hud.show()
        } else {
          hud.hide()
        }
      }
    },
    onThemeChange: () => {
      const next = cycleTheme(currentTheme)
      saveTheme(next)
      applyTheme(next)
    },
    onFullscreen: toggleFullscreen,
    onRecord: () => {
      if (!audioEngine) {
        void initAudio()
      }
      const eng = ensureAudioEngine()
      if (!recorder) {
        recorder = new ClipRecorder(canvas, eng.audioDestinationStream)
        recorder.setStatusListener((status) => {
          const indicator = document.getElementById('record-indicator')
          const timer = document.getElementById('record-timer')
          if (status.state === 'recording') {
            indicator?.removeAttribute('hidden')
            isRecording = true
            controls?.setRecordVisible(true)
            controls?.setRecordActive(true)
            timer!.textContent = '0:00'
          } else if (status.state === 'processing') {
            timer!.textContent = 'processing…'
          } else if (status.state === 'idle') {
            indicator?.setAttribute('hidden', 'true')
            isRecording = false
            controls?.setRecordActive(false)
            if (status.blobUrl) {
              timer!.textContent = 'saved'
              setTimeout(() => { timer!.textContent = '0:00' }, 1500)
            }
          }
        })
      }
      if (isRecording) {
        void recorder.stop()
      } else {
        void recorder.start()
      }
    },
    onHelp: () => {
      onboarding?.reopen()
    },
  })

  const onboardingContainer = document.getElementById('onboarding-container')!
  onboarding = new Onboarding(onboardingContainer, {
    onStart: () => {
      console.log('[HoloHarp] Onboarding started')
    },
    onSkip: () => {
      console.log('[HoloHarp] Onboarding skipped')
    },
  })

  // --- Resize handling (DPR-aware canvas sizing) ---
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
  stream = null
  try {
    stream = await startCamera(video)
    cameraState = 'active'
    console.log(`[HoloHarp] Camera started: ${video.videoWidth}x${video.videoHeight}, readyState=${video.readyState}`)
  } catch (error) {
    cameraState = 'error'
    const message = error instanceof Error ? error.message : 'Camera startup failed.'
    showError(errorBanner, message, 'Try Demo Mode', () => {
      enableDemoMode()
    })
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

  // Initialize string creation engine
  engine = new StringCreationEngine({
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    onStringCreated: function (record) {
      hud?.setStringsCount(engine!.stringCount)
      onboarding?.dismiss()
      hud?.addEvent({
        type: 'stringCreated',
        text: formatStringCreatedEvent(record.noteName),
        now: performance.now(),
      })
    },
    onStringDeleted: function (id) {
      renderer?.retireEffect(id)
    },
    onCleared: function () {
      renderer?.clearEffects()
      hud?.setStringsCount(0)
    },
    onPluck: function (event) {
      const noteName = NOTES[event.noteIndex]!.name
      lastEvent = 'flick ' + Math.round(event.speedPxPerSec) + ' px/s -> play ' + noteName

      // Resume AudioContext if suspended (mobile: first touch resumes it).
      try {
        const eng = ensureAudioEngine()
        if (eng.isSuspended) {
          void eng.resume()
        }
        eng.playNote(event.noteIndex, event.volume, event.brightness, event.pan)
      } catch {
        // Audio may not be initialized yet
      }

      // Trigger Phase 4 pluck effects on the rendered string.
      renderer?.notePlucked(event.stringId, event.hitPoint, event.timestamp, event.speedPxPerSec)

      // Live tracking event + scale strip highlight.
      hud?.addEvent({
        type: 'pluck',
        text: formatPluckEvent(event.speedPxPerSec, noteName),
        now: event.timestamp,
      })
      scaleStrip?.setActive(event.noteIndex)
    },
  })

  // Initialize the Phase 4 renderer
  renderer = new Renderer(ctx, video, tracker, engine, mapping, (snapshot, nowMs) => {
    if (hud) hud.update(snapshot, nowMs)
  })

  // Phase 6: performance guard — degrades particle cap / bloom res when FPS < 45.
  perfGuard = new PerfGuard()
  perfGuard.setOnChange((q) => {
    renderer?.setParticleCap(perfGuard!.getParticleCap())
    renderer?.setBloomDprFactor(perfGuard!.getBloomDprFactor())
    hud?.addEvent({
      type: 'pluck',
      text: `performance → quality ${q}`,
      now: performance.now(),
    })
  })
  renderer.setParticleCap(perfGuard.getParticleCap())
  renderer.setBloomDprFactor(perfGuard.getBloomDprFactor())

  // Apply theme
  applyTheme(loadTheme())

  // Start render loop
  const step = (now: number): void => {
    scheduled = false
    // Pause rendering while the tab is hidden (visibility API).
    if (isVisibilityPaused()) {
      schedule(step)
      return
    }
    // Phase 6: in demo mode, pump pointer-driven gesture input each frame.
    if (demoMode?.getEnabled()) {
      demoMode.tick(now)
    }
    if (video.readyState >= 2 && video.videoWidth > 0 && renderer !== null && engine !== null) {
      renderer.render(now, lastEvent)

      // Phase 6: feed measured FPS into the perf guard.
      perfGuard?.tick(renderer.getFps(), now)

      // Update instrumentation-only HUD fields via the HUD class.
      if (hud) {
        hud.setCameraState(cameraState)
        hud.setTrackerState(trackerState)
        hud.setReadyState(video.readyState)
      }

      // Pinch event detection for live tracking.
      const tracked = tracker.trackedHands
      const count = tracker.count
      const pinchStates: boolean[] = []
      for (let i = 0; i < count; i += 1) {
        pinchStates.push(tracked[i]!.pinch.isPinching)
      }
      for (let i = 0; i < pinchStates.length; i += 1) {
        if (pinchStates[i] && !prevPinchStates[i]) {
          const ratio = tracked[i]!.pinch.ratio
          const text = Number.isFinite(ratio) ? formatPinchEvent(ratio) : 'pinch gap —'
          hud?.addEvent({
            type: 'pinch',
            text,
            now,
          })
        }
      }
      prevPinchStates = pinchStates
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    schedule(step)
  }
  schedule(step)

  // Resume the render loop when the tab becomes visible again.
  setVisibilityResume(() => schedule(step))

  // Show onboarding if needed (after camera is active).
  onboarding?.showIfNeeded()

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
function showError(container: HTMLElement, message: string, actionLabel?: string, onAction?: () => void): void {
  container.classList.add('startup-error')
  container.hidden = false
  container.replaceChildren()
  const title = document.createElement('strong')
  title.textContent = 'HoloHarp could not start'
  const detail = document.createElement('p')
  detail.textContent = message
  container.append(title, detail)
  if (actionLabel && onAction) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'dock-btn'
    btn.textContent = actionLabel
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      onAction()
    })
    container.appendChild(btn)
  }
}

// Entry point
;(function () {
  void main()
})()
