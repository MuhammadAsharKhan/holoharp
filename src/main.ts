import { startCamera, stopCamera } from './camera';
import { createCoverFitMapping } from './tracking/coordinateMapper';
import { HandTracker } from './tracking/handTracker';
import {
  DEFAULT_SCALE_ID,
  getNotesForScale,
  getScaleDefinition,
  type NoteInfo,
  type ScaleId,
} from './audio/scale';
import { getAudioEngine } from './audio/audioEngine';
import { StringCreationEngine } from './gestures/stringCreation';
import { Renderer } from './render/renderer';
import { setCameraBrightness, drawCameraFrame, setCameraGradeLite } from './render/cameraGrade';
import { HUD } from './ui/hud';
import { ScaleStrip } from './ui/scaleStrip';
import { Onboarding } from './ui/onboarding';
import { LiveHint } from './ui/liveHint';
import { handTrackingStatus } from './tracking/handStatus';
import type { HarpInsets } from './state/harpLayout';
import { Controls } from './ui/controls';
import { formatPluckEvent, formatStringCreatedEvent, formatPinchEvent } from './render/telemetry';
import { THEMES, loadTheme, saveTheme, cycleTheme, themeColors, type Theme } from './ui/theme';
import { PerfGuard, guardVisibility, isVisibilityPaused, setVisibilityResume } from './render/perfGuard';
import { ClipRecorder } from './ui/recorder';
import { DemoMode } from './ui/demoMode';
import { Landing, type LandingCallbacks } from './landing/landing';
import {
  AUDIO_COMMIT_NOTE_BRIGHTNESS,
  AUDIO_COMMIT_NOTE_VOLUME,
  AUDIO_PREVIEW_TICK_BRIGHTNESS,
  AUDIO_PREVIEW_TICK_VOLUME,
  CLEAR_UNDO_OFFER_MS,
  DETECTION_INTERVAL_DESKTOP_LOW_MS,
  DETECTION_INTERVAL_MOBILE_LOW_MS,
  DETECTION_INTERVAL_MOBILE_MS,
  PINCH_OFF_RATIO,
  PINCH_ON_RATIO,
  STRING_LIMIT_NOTICE_MS,
  STRING_MAX_COUNT,
} from './config/feel';
import { FeelPanel } from './ui/feelPanel';
import './styles/theme.css';
import './styles/ui.css';
import './styles/landing.css';

const APP_HTML = `
<canvas id="main-canvas" aria-label="Mirrored webcam with hand tracking and string overlay"></canvas>
<video id="webcam" class="video-hidden" playsinline webkit-playsinline muted autoplay></video>

<header class="top-bar">
  <div class="top-left"><div id="perf-pill" class="perf-pill" role="status" aria-live="off"></div></div>
  <div class="top-center">
    <div class="badge">
      <span class="status-dot" aria-hidden="true"></span>
      <span>HoloHarp — Spatial Strings</span>
    </div>
  </div>
  <div class="top-right">
    <button id="exit-btn" class="icon-btn" aria-label="Home / Exit instrument">← Home</button>
    <button id="clear-all-btn" class="icon-btn" aria-label="Clear all strings">Clear all</button>
    <button id="record-btn" class="icon-btn" type="button" aria-label="Record clip" hidden>Record</button>
    <button id="help-btn" class="icon-btn" aria-label="Help / Onboarding">?</button>
    <div id="record-indicator" class="record-indicator" role="status" aria-live="polite" hidden>
      <span class="record-dot" aria-hidden="true"></span>
      <span id="record-timer">0:00</span>
    </div>
  </div>
</header>

<div class="bottom">
  <div id="live-tracking" class="live-tracking" aria-label="Live tracking events"></div>
  <div id="scale-strip" class="scale-strip" aria-label="Scale strip"></div>
  <div id="dock" class="dock" aria-label="Controls"></div>
</div>

<div id="live-hint" class="live-hint" role="status" aria-live="polite" hidden></div>
<div id="clear-toast" class="clear-toast" role="status" hidden>
  <span class="clear-toast-text">All strings cleared</span>
  <button id="clear-undo-btn" class="toast-btn" type="button">Undo</button>
  <button id="clear-reset-btn" class="toast-btn" type="button">Reset harp</button>
</div>
<div id="app-notice" class="app-notice" role="status" aria-live="polite" hidden></div>
<div id="hand-status" class="hand-status" role="status" aria-live="polite" hidden></div>
<div id="audio-hint" class="audio-hint" role="status" aria-live="polite" hidden>Tap once to enable sound</div>
<div id="onboarding-container"></div>
<div id="error-banner" class="error-banner" role="alert" hidden></div>
`;

// Startup gate shown when navigating directly to /#app (hash, refresh, bookmark).
// Instead of silently calling getUserMedia on load, we show centered buttons so
// the user explicitly consents to camera + audio (a valid user gesture).
const STARTUP_GATE_HTML = `
<div class="startup-gate" role="dialog" aria-modal="true" aria-label="Start instrument">
  <div class="startup-gate-card">
    <h2>HoloHarp</h2>
    <p>Spatial hand tracking instrument — camera access is required to play.</p>
    <button type="button" class="btn btn-primary startup-btn" data-action="start-camera">Tap to Start Camera &amp; Sound</button>
    <button type="button" class="btn btn-outline startup-btn" data-action="demo">Try Demo Mode</button>
  </div>
</div>
`;

// Last pluck event string (kept for backward compat / debugging).
let lastEvent = ''

// ?debug=1 reveals telemetry (perf pill, title badge, live-tracking feed)
// and mounts the feel-tuning panel. Normal view stays clean.
const DEBUG_MODE = new URLSearchParams(window.location.search).get('debug') === '1'
if (DEBUG_MODE) document.documentElement.dataset.debug = '1'

// Audio engine (lazily initialized on first user gesture).
let audioEngine: ReturnType<typeof getAudioEngine> | null = null

// Selected scale and its note table (default: C major pentatonic, C3..C6).
let currentScaleId: ScaleId = DEFAULT_SCALE_ID
let currentNotes: ReadonlyArray<NoteInfo> = getNotesForScale(currentScaleId)

function ensureAudioEngine(): ReturnType<typeof getAudioEngine> {
  if (!audioEngine) {
    audioEngine = getAudioEngine()
    audioEngine.setNotes(currentNotes)
  }
  return audioEngine
}

let audioInitPromise: Promise<void> | null = null

/** Initialize and resume the audio engine (must be called from a user gesture). */
function initAudio(): Promise<void> {
  audioInitPromise ??= (async () => {
    const eng = ensureAudioEngine()
    await eng.resume()
    hud?.setAudioStatus({ muted: eng.isMuted, voiceCount: eng.activeVoiceCount })
    refreshAudioHint()
  })().catch((err: unknown) => {
    audioInitPromise = null
    throw err
  })
  return audioInitPromise
}

/** Show "Tap once to enable sound" while the context is still suspended. */
function refreshAudioHint(): void {
  if (!audioHintEl) return
  const suspended = audioEngine?.isSuspended ?? true
  audioHintEl.hidden = !suspended
}

/** Play a soft note (stretch preview tick or new-string commit). */
function playSoftTone(
  noteIndex: number,
  volume: number,
  brightness: number,
  pan: number,
  stringId: string,
): void {
  try {
    const eng = ensureAudioEngine()
    if (eng.isSuspended) {
      void eng.resume()
    }
    eng.playNote(noteIndex, volume, brightness, pan, stringId)
  } catch {
    // Audio may not be ready yet.
  }
}

// Canvas & video refs
let canvas: HTMLCanvasElement
let ctx: CanvasRenderingContext2D
let video: HTMLVideoElement
let mapping: ReturnType<typeof createCoverFitMapping>
let tracker: HandTracker | null = null
let resizeObserver: ResizeObserver | null = null
let engine: StringCreationEngine | null = null
let renderer: Renderer | null = null

// Small-screen detection + adaptive DPR cap (perf guard can drop it to 1.0).
// Uses the viewport (innerWidth), not screen.width — a desktop window can be
// narrow while the physical display is wide.
let isMobileScreen = false
let dprCap = 2
let perfQualityLow = false
let visibilityDispose: (() => void) | null = null

function baseDprCap(): number {
  return isMobileScreen ? 1.5 : 2
}

/** Detection throttle for the current viewport + quality tier (live feel values). */
function currentDetectionIntervalMs(): number {
  return isMobileScreen
    ? perfQualityLow
      ? DETECTION_INTERVAL_MOBILE_LOW_MS
      : DETECTION_INTERVAL_MOBILE_MS
    : perfQualityLow
      ? DETECTION_INTERVAL_DESKTOP_LOW_MS
      : 0
}

function refreshViewportFlags(): void {
  isMobileScreen = window.innerWidth < 768
  dprCap = perfQualityLow ? 1 : baseDprCap()
}

// UI components
let hud: HUD | null = null
let scaleStrip: ScaleStrip | null = null
let controls: Controls | null = null
let onboarding: Onboarding | null = null
let liveHint: LiveHint | null = null
let handStatusEl: HTMLElement | null = null
let audioHintEl: HTMLElement | null = null
let lastHandStatusMessage = ''

// Phase 6 modules
let perfGuard: PerfGuard | null = null
let recorder: ClipRecorder | null = null
let demoMode: DemoMode | null = null
let feelPanel: FeelPanel | null = null
let isRecording = false

// Runtime state for HUD instrumentation
let cameraState: 'starting' | 'active' | 'error' | 'unsupported' = 'starting'
let trackerState: 'gpu' | 'cpu' | 'unknown' | 'not-ready' = 'unknown'

// Camera stream (module scope so demo mode can release it).
let stream: MediaStream | null = null

// Monotonic token for in-flight startup. Cancel/Home or a new startApp bumps
// this so late camera/permission/tracker promises cannot mount stale UI.
let startupToken = 0

// Theme
let currentTheme: Theme = loadTheme()

function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', theme)
  currentTheme = theme
  controls?.setThemeLabel(theme)

  const colors = themeColors(theme)
  renderer?.setThemeColors(colors.accent, colors.primary, colors.secondary, colors.pinch, colors.warm, colors.cool)
}

/** Format recorder elapsed seconds as m:ss. */
function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// Keyboard shortcuts: U = undo, R = clear, Space = mute, H = toggle HUD,
// 1/2/3 = themes, F = fullscreen. Only active while the instrument view is open.
const handleKeyboard = (e: KeyboardEvent): void => {
  if (view !== 'app') return
  // Ignore auto-repeat — holding Space would strobe mute on/off, holding R
  // would spam clear, etc.
  if (e.repeat) return
  if (e.key === ' ') {
    e.preventDefault()
    const eng = ensureAudioEngine()
    eng.setMuted(!eng.isMuted)
    hud?.setAudioStatus({ muted: eng.isMuted, voiceCount: eng.activeVoiceCount })
    controls?.setMuted(eng.isMuted)
    return
  }
  if (e.key === 'H') {
    if (hud) {
      if (hud.isHidden()) {
        hud.show()
      } else {
        hud.hide()
      }
    }
    return
  }
  if (!engine) return
  if (e.key === 'U') {
    engine.undoLastString()
  } else if (e.key === 'R') {
    performClearAll()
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
  try {
    if (!document.fullscreenElement) {
      // requestFullscreen rejects on unsupported elements/browsers (e.g.
      // iOS Safari on non-video elements) — swallow to avoid unhandled
      // promise rejections.
      void el.requestFullscreen()?.catch(() => {})
    } else {
      void document.exitFullscreen()?.catch(() => {})
    }
  } catch {
    // Fullscreen API unavailable — non-fatal.
  }
}

/** Phase 6: switch to pointer/demo mode when the camera is unavailable. */
function enableDemoMode(): void {
  if (!engine || !hud || !scaleStrip || demoMode) return
  cameraState = 'unsupported'
  const errorBanner = document.getElementById('error-banner')!
  errorBanner.hidden = true
  demoMode = new DemoMode(canvas, engine, hud, scaleStrip, {
    onEnabled: () => {
      // Recording needs camera + audio, hide the record button in demo mode.
      setRecordButtonVisible(false)
      // Demo mode starts with the same ready-tuned harp, not an empty canvas.
      resetHarpToDefault()
      hud?.addEvent({
        type: 'pluck',
        text: 'demo mode → sweep across the harp, drag two fingers to create a string',
        now: performance.now(),
      })
    },
    onDisabled: () => {
      setRecordButtonVisible(true)
    },
  })
  demoMode.enable()
  renderer?.setTrackingEnabled(false)
  // Stop camera + tracker to release the device in demo mode.
  void stopCamera(stream)
  stream = null
  tracker?.close()
  tracker = null
}


/** Phase 6: play a scale note from demo mode (keyboard or future UI). */
async function playDemoNote(noteIndex: number): Promise<void> {
  try {
    const eng = ensureAudioEngine()
    if (eng.isSuspended) {
      void eng.resume()
    }
    const note = currentNotes[noteIndex]
    if (!note) return
    eng.playNote(noteIndex, 1.0, 1.0, 0)
    scaleStrip?.setActive(noteIndex)
    hud?.addEvent({
      type: 'pluck',
      text: `key  →  play ${note.name}`,
      now: performance.now(),
    })
  } catch {
    // Audio not ready yet
  }
}

// Render loop liveness: appRunning + a per-session epoch make stale loop
// callbacks die instead of resurrecting rendering on the landing page.
let appRunning = false
let loopEpoch = 0

// Render loop scheduler: always requestAnimationFrame, so rendering runs at
// display rate. Hand detection runs only on new decoded video frames (Renderer
// checks video.currentTime), so camera rate never limits the render loop.
let scheduled = false
let animationFrameId = 0

function schedule(step: (now: number) => void): void {
  if (scheduled) return
  scheduled = true
  animationFrameId = window.requestAnimationFrame(step)
}

function cancelScheduled(): void {
  scheduled = false
  if (animationFrameId !== 0) {
    window.cancelAnimationFrame(animationFrameId)
    animationFrameId = 0
  }
}

/** DPR-aware canvas sizing. Runs only while the app view is mounted.
 *  DPR is capped (<= 1.5 mobile, <= 2 desktop) and drops to 1.0 when the
 *  perf guard is in its lowest quality tier. */
function applySize(): void {
  refreshViewportFlags()
  const rawDpr = Math.max(1, window.devicePixelRatio || 1)
  const dpr = Math.min(rawDpr, dprCap)
  const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
  const height = Math.max(1, Math.round(canvas.clientHeight * dpr))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  // Keep the gesture engine's normalized length→pitch mapping in sync with
  // the new backing size (rotation / window resize changes it). Harp strings
  // reflow to the new portrait/landscape safe area.
  engine?.setCanvasSize(canvas.width, canvas.height)
  engine?.setHarpInsets(measureHarpInsets())
}

/** Measure visible bars around the canvas so harp strings stay clear of them.
 *  getBoundingClientRect returns CSS px while the engine works in canvas
 *  backing pixels — scale by the rendered DPR so strings clear the bars on
 *  high-density phone screens too. */
function measureHarpInsets(): HarpInsets {
  const rect = canvas.getBoundingClientRect()
  const topBar = document.querySelector<HTMLElement>('.top-bar')
  const bottom = document.querySelector<HTMLElement>('.bottom')
  const topRect = topBar?.getBoundingClientRect()
  const bottomRect = bottom?.getBoundingClientRect()
  const topPx = topRect && topRect.height > 0 ? Math.max(0, topRect.bottom - rect.top) : 56
  const bottomPx =
    bottomRect && bottomRect.height > 0 ? Math.max(0, rect.bottom - bottomRect.top) : 0
  const pxScale = rect.height > 0 ? canvas.height / rect.height : 1
  return {
    topPx: (topPx + 8) * pxScale,
    bottomPx: (bottomPx + 8) * pxScale,
    sidePx: 0,
  }
}

/** Replace strings with the ready-tuned harp and refresh effects/HUD count. */
function resetHarpToDefault(): void {
  if (!engine) return
  engine.resetToHarp(measureHarpInsets())
  renderer?.clearEffects()
  hud?.setStringsCount(engine.stringCount)
}

// ---- Clear-all toast + transient notices ----
let clearToastTimer: number | undefined
let appNoticeTimer: number | undefined

function hideClearToast(): void {
  if (clearToastTimer !== undefined) {
    window.clearTimeout(clearToastTimer)
    clearToastTimer = undefined
  }
  document.getElementById('clear-toast')?.setAttribute('hidden', 'true')
}

/** Clear every string, then offer Undo / Reset harp for CLEAR_UNDO_OFFER_MS. */
function performClearAll(): void {
  if (!engine) return
  engine.clearStrings()
  renderer?.clearEffects()
  hud?.setStringsCount(0)
  const toast = document.getElementById('clear-toast')
  if (!toast) return
  toast.removeAttribute('hidden')
  if (clearToastTimer !== undefined) window.clearTimeout(clearToastTimer)
  clearToastTimer = window.setTimeout(hideClearToast, CLEAR_UNDO_OFFER_MS)
}

function showAppNotice(text: string): void {
  const el = document.getElementById('app-notice')
  if (!el) return
  el.textContent = text
  el.removeAttribute('hidden')
  if (appNoticeTimer !== undefined) window.clearTimeout(appNoticeTimer)
  appNoticeTimer = window.setTimeout(() => {
    el.setAttribute('hidden', 'true')
    appNoticeTimer = undefined
  }, STRING_LIMIT_NOTICE_MS)
}

// ---- Top-bar Record button ----
function setRecordButtonVisible(visible: boolean): void {
  const btn = document.getElementById('record-btn')
  if (btn) btn.hidden = !visible
}

function setRecordButtonActive(active: boolean): void {
  const btn = document.getElementById('record-btn')
  if (!btn) return
  btn.classList.toggle('recording', active)
  btn.setAttribute('aria-pressed', active ? 'true' : 'false')
  btn.textContent = active ? '■ Stop' : 'Record'
}

function toggleRecording(): void {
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
        setRecordButtonVisible(true)
        setRecordButtonActive(true)
        if (timer) timer.textContent = formatElapsed(status.elapsedSeconds)
      } else if (status.state === 'processing') {
        if (timer) timer.textContent = 'processing…'
      } else if (status.state === 'idle') {
        indicator?.setAttribute('hidden', 'true')
        isRecording = false
        setRecordButtonActive(false)
        if (timer) timer.textContent = '0:00'
        if (status.blobUrl) {
          // Hand the finished clip to the user as a download.
          recorder?.downloadClip()
        }
      }
    })
  }
  if (isRecording) {
    void recorder.stop()
  } else {
    void recorder.start()
  }
}

/** Update the plain warning when hands are absent, too close, or cut off. */
function updateHandStatus(): void {
  if (!handStatusEl) return
  let message = ''
  if (tracker && !demoMode?.getEnabled()) {
    const aspect =
      video.videoWidth > 0 && video.videoHeight > 0
        ? video.videoWidth / video.videoHeight
        : canvas.width / Math.max(1, canvas.height)
    const visibleHands = tracker.trackedHands.slice(0, tracker.count)
    message = handTrackingStatus(visibleHands, aspect)?.message ?? ''
  }
  if (message === lastHandStatusMessage) return
  lastHandStatusMessage = message
  handStatusEl.textContent = message
  handStatusEl.hidden = message === ''
}

/** Resume the audio context on first user gesture inside the app view.
 *  Listeners stay attached until the context is actually running — a single
 *  failed resume (e.g. transient activation loss) must not disable retry. */
const startAudioOnce = (): void => {
  void initAudio().finally(() => {
    try {
      if (!ensureAudioEngine().isSuspended) {
        window.removeEventListener('click', startAudioOnce)
        window.removeEventListener('keydown', startAudioOnce)
        window.removeEventListener('touchstart', startAudioOnce)
      }
    } catch {
      // AudioContext unavailable — keep listeners for a later retry.
    }
    refreshAudioHint()
  })
}

// Pinch state tracking for live-tracking events.
let prevPinchStates: boolean[] = []

// View state: 'landing' shows the landing page; 'app' shows the instrument.
export type View = 'landing' | 'app'
export let view: View = 'landing'

// Landing page instance (mounted only while view === 'landing').
let landing: Landing | null = null

export function startLanding(): void {
  view = 'landing'
  location.hash = '#landing'
  const app = document.getElementById('app')!
  app.innerHTML = ''
  app.setAttribute('data-view', 'landing')
  document.documentElement.setAttribute('data-view', 'landing')
  landing = new Landing(app, {
    onLaunch: () => { void startApp(false) },
    onDemoMode: () => { void startApp(true) },
  })
  landing.mount()
}

/** Enter the instrument view. Camera + audio + tracker start lazily here — the
 *  Launch / Demo Mode click is the valid user gesture for getUserMedia and
 *  AudioContext.resume. Nothing is initialized on landing-page load. */
export async function startApp(demo: boolean): Promise<void> {
  // Re-entry guard: "Retry Camera" / error actions can call startApp while the
  // instrument is already mounted. Tear down first so we never run two render
  // loops or stack listeners.
  if (view === 'app') {
    await stopApp()
  }
  const token = ++startupToken
  view = 'app'
  appRunning = true
  const epoch = ++loopEpoch
  prevPinchStates = []
  // Reset per-session runtime state — module vars persist across launches, so
  // a previous 'error'/'gpu' would otherwise flash in the HUD on entry.
  cameraState = 'starting'
  trackerState = 'not-ready'
  lastEvent = ''
  currentScaleId = DEFAULT_SCALE_ID
  currentNotes = getNotesForScale(currentScaleId)
  location.hash = '#app'

  // Tear down the landing page (stops the ambient preview).
  landing?.unmount()
  landing = null

  const app = document.getElementById('app')!
  app.innerHTML = APP_HTML
  app.setAttribute('data-view', 'app')
  document.documentElement.setAttribute('data-view', 'app')

  // Camera startup shows a loading screen over the instrument shell until
  // permission, video, and tracker loading finish. The onboarding dialog is
  // created later and is only revealed once loading completes.
  let loadingScreen: HTMLElement | null = null
  let setLoadingText: (text: string) => void = () => {}
  if (!demo) {
    loadingScreen = document.createElement('div')
    loadingScreen.className = 'startup-error loading-screen'
    loadingScreen.setAttribute('role', 'status')
    loadingScreen.setAttribute('aria-live', 'polite')
    const title = document.createElement('strong')
    title.textContent = 'Starting HoloHarp'
    const status = document.createElement('p')
    status.textContent = 'Allow camera access to begin.'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'dock-btn'
    cancel.textContent = 'Cancel'
    cancel.addEventListener('click', (event) => {
      event.stopPropagation()
      void stopApp()
    })
    loadingScreen.append(title, status, cancel)
    app.appendChild(loadingScreen)
    setLoadingText = (text: string) => {
      status.textContent = text
    }
  }
  const hideLoadingScreen = (): void => {
    if (loadingScreen) loadingScreen.hidden = true
  }
  const isStaleStartup = (): boolean => token !== startupToken || !appRunning

  canvas = document.getElementById('main-canvas') as HTMLCanvasElement
  video = document.getElementById('webcam') as HTMLVideoElement
  ctx = canvas.getContext('2d')!

  // Error handling
  const errorBanner = document.getElementById('error-banner')!
  if (!ctx) {
    hideLoadingScreen()
    showError(errorBanner, 'Canvas rendering is unavailable in this browser.')
    return
  }
  console.log('[HoloHarp] Canvas context ready')

  // --- UI components ---
  const perfPill = document.getElementById('perf-pill')!
  const liveTracking = document.getElementById('live-tracking')!
  hud = new HUD(perfPill, liveTracking)

  const scaleStripEl = document.getElementById('scale-strip')!
  scaleStrip = new ScaleStrip(scaleStripEl, { notes: currentNotes, onNoteClick: (noteIndex) => {
    try {
      const eng = ensureAudioEngine()
      if (eng.isSuspended) {
        void eng.resume()
      }
      const note = currentNotes[noteIndex]
      if (!note) return
      eng.playNote(noteIndex, 1.0, 1.0, 0)
      scaleStrip?.setActive(noteIndex)
      hud?.addEvent({
        type: 'pluck',
        text: `tap  →  play ${note.name}`,
        now: performance.now(),
      })
    } catch {
      // Audio not ready yet
    }
  }})

  const applyScale = (scaleId: ScaleId): void => {
    if (scaleId === currentScaleId) return
    currentScaleId = scaleId
    currentNotes = getNotesForScale(scaleId)
    const retuned = engine?.setScale(scaleId) ?? 0
    audioEngine?.setNotes(currentNotes)
    scaleStrip?.setNotes(currentNotes)
    const label = getScaleDefinition(scaleId).label
    hud?.addEvent({
      type: 'pluck',
      text: `scale  →  ${label}${retuned > 0 ? ` (${retuned} string${retuned === 1 ? '' : 's'} retuned)` : ''}`,
      now: performance.now(),
    })
  }

  const dockEl = document.getElementById('dock')!
  controls = new Controls(dockEl, {
    onMuteToggle: () => {
      const eng = ensureAudioEngine()
      eng.setMuted(!eng.isMuted)
      hud?.setAudioStatus({ muted: eng.isMuted, voiceCount: eng.activeVoiceCount })
      controls?.setMuted(eng.isMuted)
    },
    onReverbChange: (value) => {
      try {
        const eng = ensureAudioEngine()
        eng.setReverbSend(value)
      } catch {
        // Audio not ready
      }
    },
    onBrightnessChange: (value) => {
      setCameraBrightness(value)
    },
    onPinchChange: (value) => {
      // Slider 0..1 -> pinchOn 0.08..0.28 (default 0.5 -> 0.18, matching the
      // tracker's built-in default). pinchOff keeps the standard +0.10 gap;
      // clampPinchThresholds enforces the minimum separation.
      const pinchOn = 0.08 + value * 0.2
      tracker?.setPinchThresholds(pinchOn, pinchOn + 0.1)
    },
    onClear: () => {
      performClearAll()
    },
    onResetHarp: () => {
      resetHarpToDefault()
      hud?.addEvent({
        type: 'stringCreated',
        text: 'harp → reset to 8 strings',
        now: performance.now(),
      })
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
    onScaleChange: (scaleId) => {
      applyScale(scaleId)
    },
    onHelp: () => {
      onboarding?.reopen()
    },
  })

  // The record button starts hidden — reveal it up front in camera mode,
  // otherwise recording is unreachable. Demo mode hides it again via
  // DemoMode.onEnabled → setRecordButtonVisible(false).
  setRecordButtonVisible(!demo)

  const onboardingContainer = document.getElementById('onboarding-container')!
  onboarding = new Onboarding(onboardingContainer, {
    onStart: () => {
      console.log('[HoloHarp] Onboarding started')
    },
    onSkip: () => {
      console.log('[HoloHarp] Onboarding skipped')
    },
  })
  liveHint = new LiveHint(document.getElementById('live-hint')!)
  handStatusEl = document.getElementById('hand-status')
  audioHintEl = document.getElementById('audio-hint')

  // Small-screen detection drives DPR caps, lite rendering, and mobile HUD.
  refreshViewportFlags()

  // --- Resize handling (DPR-aware canvas sizing) ---
  resizeObserver = new ResizeObserver(applySize)
  resizeObserver.observe(canvas)
  window.addEventListener('resize', applySize, { passive: true })
  window.addEventListener('orientationchange', applySize, { passive: true })
  window.visualViewport?.addEventListener('resize', applySize, { passive: true })
  applySize()

  // Mapping: defaults to 1280x720 until the camera reports real dimensions
  // (demo mode has no camera at all).
  mapping = createCoverFitMapping(canvas.width, canvas.height, 1280, 720)

  // Unlock audio from THIS user gesture before any await that could outlive
  // transient activation (the camera permission prompt or model download).
  // The initAudio() call after camera startup reuses the cached ready promise.
  void initAudio()
    .catch(() => {
      // Audio will unlock on the first interaction inside the app instead.
    })
    .finally(refreshAudioHint)

  // Start camera FIRST (skipped entirely in demo mode — no camera, no
  // permission prompt). Starting getUserMedia immediately on the Launch click
  // means the camera is not blocked behind audio context unlock.
  let cameraReady = false
  let rendererReady = demo
  if (!demo) {
    // Secure-context + API diagnostics (required on iOS/Android: camera only
    // works over HTTPS or localhost). Only gate when isSecureContext is
    // explicitly false (not undefined, which occurs in test environments).
    if (typeof navigator !== 'undefined' && window.isSecureContext === false) {
      cameraState = 'error'
      hideLoadingScreen()
      showError(
        errorBanner,
        'Camera access requires a secure connection (HTTPS or localhost). ' +
          'You can still play without the camera:',
        'Use Demo Mode',
        () => {
          // Full demo startup — engine/HUD may not exist yet at this point,
          // so enableDemoMode() alone would be a no-op.
          void startApp(true)
        },
      )
      console.error('[HoloHarp] Not a secure context; camera disabled.')
      return
    }

    stream = null
    try {
      stream = await startCamera(video)
      if (isStaleStartup()) {
        stopCamera(stream)
        stream = null
        return
      }
      setLoadingText('Loading hand tracking')
      cameraState = 'active'
      cameraReady = true
      console.log(`[HoloHarp] Camera started: ${video.videoWidth}x${video.videoHeight}, readyState=${video.readyState}`)
      // Remap to the camera's actual resolution once it is known.
      mapping = createCoverFitMapping(
        canvas.width,
        canvas.height,
        video.videoWidth || 1280,
        video.videoHeight || 720
      )

      // Start the render loop immediately so the camera frame is drawn as soon
      // as the video is ready — even before MediaPipe finishes loading.
      schedule(step)
    } catch (error) {
      if (isStaleStartup()) return
      cameraState = 'error'
      hideLoadingScreen()
      const message = error instanceof Error ? error.message : 'Camera startup failed.'
      showError(
        errorBanner,
        message,
        'Try again',
        () => {
          void startApp(false)
        },
        'Use Demo Mode',
        () => {
          void startApp(true)
        },
      )
      console.error('[HoloHarp] Camera error:', message)
      return
    }

    // 2500ms readyState stall watcher: if the video feed hasn't reached
    // readyState >= 2 within 2.5 seconds, show an error banner with a visible
    // "Retry Camera" + "Use Demo Mode" fallback so the user is never stuck.
    const stallWatcher = setTimeout(() => {
      if (!cameraReady || video.readyState >= 2) return
      cameraReady = false
      cameraState = 'error'
      hideLoadingScreen()
      showError(
        errorBanner,
        'Camera feed is not ready. Autoplay may have been blocked by the browser.',
        'Retry Camera',
        () => {
          void startApp(false)
        },
        'Use Demo Mode',
        () => {
          void startApp(true)
        },
      )
      console.error('[HoloHarp] Camera readyState stall: readyState=' + video.readyState)
    }, 2500)

    const clearWatcher = (): void => {
      clearTimeout(stallWatcher)
      video.removeEventListener('loadedmetadata', onReady)
      video.removeEventListener('canplay', onReady)
    }
    const onReady = (): void => {
      if (video.readyState >= 2) clearWatcher()
    }
    video.addEventListener('loadedmetadata', onReady, { once: true })
    video.addEventListener('canplay', onReady, { once: true })
  }

  // Unlock audio from this same user gesture. Audio no longer blocks camera
  // startup — it initializes in parallel and resumes on first in-app gesture.
  try {
    await initAudio()
  } catch {
    // Audio will unlock on the first interaction inside the app instead.
  }
  if (isStaleStartup()) return

  // Initialize hand tracker — skipped entirely in demo mode (no camera, and
  // loading the MediaPipe model would be wasted bandwidth + a failure point).
  if (!demo) {
    setLoadingText('Loading hand tracking')
    try {
      tracker = await HandTracker.create({ videoElement: video, initialMapping: mapping })
      if (isStaleStartup()) {
        tracker.close()
        tracker = null
        stopCamera(stream)
        stream = null
        return
      }
      trackerState = tracker.delegateName
      console.log(`[HoloHarp] Hand tracker ready: delegate=${trackerState}, model=https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`)
    } catch (error) {
      if (isStaleStartup()) return
      stopCamera(stream)
      stream = null
      hideLoadingScreen()
      const message = error instanceof Error ? error.message : 'Hand tracking failed to initialize.'
      showError(
        errorBanner,
        'Hand tracking failed to initialize: ' + message,
        'Try again',
        () => {
          void startApp(false)
        },
        'Use Demo Mode',
        () => {
          void startApp(true)
        },
      )
      console.error('[HoloHarp] Tracker error:', message)
      return
    }
  }

  // Initialize string creation engine
  engine = new StringCreationEngine({
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    scaleId: currentScaleId,
    onPreviewNote: function (event) {
      // Soft preview tick only when the hysteresis preview note changes.
      playSoftTone(
        event.noteIndex,
        AUDIO_PREVIEW_TICK_VOLUME,
        AUDIO_PREVIEW_TICK_BRIGHTNESS,
        event.pan,
        '__preview__',
      )
    },
    onStringCreated: function (record) {
      liveHint?.notifyStringCreated()
      hud?.setStringsCount(engine!.stringCount)
      // Play the new note once, softly, on commit.
      const midX = (record.p1.x + record.p2.x) / 2
      playSoftTone(
        record.noteIndex,
        AUDIO_COMMIT_NOTE_VOLUME,
        AUDIO_COMMIT_NOTE_BRIGHTNESS,
        Math.max(-1, Math.min(1, midX * 2 - 1)),
        record.id,
      )
      hud?.addEvent({
        type: 'stringCreated',
        text: formatStringCreatedEvent(record.noteName),
        now: performance.now(),
      })
    },
    onStringDeleted: function (id) {
      renderer?.retireEffect(id)
      hud?.setStringsCount(engine?.stringCount ?? 0)
    },
    onCleared: function () {
      renderer?.clearEffects()
      hud?.setStringsCount(0)
    },
    onStringLimit: function () {
      showAppNotice(`String limit (${STRING_MAX_COUNT}) — oldest string removed`)
    },
    onPluck: function (event) {
      liveHint?.notifyPluck()
      const noteName = event.noteName
      lastEvent = 'flick ' + Math.round(event.speedShortSidePerSec) + ' short-sides/s -> play ' + noteName

      // Resume AudioContext if suspended (mobile: first touch resumes it).
      try {
        const eng = ensureAudioEngine()
        if (eng.isSuspended) {
          void eng.resume()
        }
        eng.playNote(
          event.noteIndex,
          event.volume,
          event.brightness,
          event.pan,
          event.stringId,
          event.delaySeconds,
        )
      } catch {
        // Audio may not be initialized yet
      }

      // Trigger Phase 4 pluck effects on the rendered string.
      renderer?.notePlucked(event.stringId, event.hitPoint, event.timestamp, event.speedShortSidePerSec)

      // Live tracking event + scale strip highlight.
      hud?.addEvent({
        type: 'pluck',
        text: formatPluckEvent(event.speedShortSidePerSec, noteName),
        now: event.timestamp,
      })
      scaleStrip?.setActive(event.noteIndex)
    },
  })

  // Initialize the Phase 4 renderer
  renderer = new Renderer(ctx, video, tracker, engine, mapping, (snapshot, nowMs) => {
    liveHint?.notifyHands(snapshot.hands)
    if (hud) hud.update(snapshot, nowMs)
  })
  rendererReady = true
  // Start every session with a ready-tuned harp (8 strings from the scale).
  resetHarpToDefault()

  // Phase 6: performance guard — degrades particle cap / bloom res when FPS
  // drops below threshold (mobile: < 30 fps sustained for 1.5 s).
  perfGuard = new PerfGuard(isMobileScreen)
  perfGuard.setOnChange((q) => {
    const low = q === 'low'
    perfQualityLow = low
    renderer?.setParticleCap(perfGuard!.getParticleCap())
    renderer?.setBloomDprFactor(perfGuard!.getBloomDprFactor())
    renderer?.setLiteMode?.(isMobileScreen || low)
    renderer?.setBloomEnabled?.(!(isMobileScreen || low))
    renderer?.setDetectionIntervalMs?.(currentDetectionIntervalMs())
    setCameraGradeLite(isMobileScreen || low)
    dprCap = low ? 1 : baseDprCap()
    applySize()
    hud?.addEvent({
      type: 'pluck',
      text: `performance → quality ${q}`,
      now: performance.now(),
    })
  })
  renderer.setParticleCap(perfGuard.getParticleCap())
  renderer.setBloomDprFactor(perfGuard.getBloomDprFactor())
  renderer.setLiteMode?.(isMobileScreen)
  renderer.setBloomEnabled?.(!isMobileScreen)
  renderer.setDetectionIntervalMs?.(currentDetectionIntervalMs())
  setCameraGradeLite(isMobileScreen)

  // Apply theme
  applyTheme(loadTheme())

  // ?debug=1: live feel-tuning panel with end-to-end latency figures.
  if (DEBUG_MODE) {
    feelPanel = new FeelPanel(
      app,
      {
        detectionMs: () => renderer?.getInferenceMs() ?? Number.NaN,
        frameAgeMs: () =>
          renderer?.getCameraFrameAgeMs(performance.now()) ?? Number.NaN,
        audioBaseLatencyMs: () => audioEngine?.baseLatencyMs ?? null,
        audioOutputLatencyMs: () => audioEngine?.outputLatencyMs ?? null,
      },
      (key) => {
        try {
          audioEngine?.applyFeelChange(key)
        } catch {
          // Audio graph may be mid-teardown — feel edits stay applied to feel.ts.
        }
        if (key === 'PINCH_ON_RATIO' || key === 'PINCH_OFF_RATIO') {
          tracker?.setPinchThresholds(PINCH_ON_RATIO, PINCH_OFF_RATIO)
        }
        if (key.startsWith('DETECTION_INTERVAL')) {
          renderer?.setDetectionIntervalMs?.(currentDetectionIntervalMs())
        }
        if (key.startsWith('PERF_QUALITY_PROFILES') && perfGuard) {
          renderer?.setParticleCap(perfGuard.getParticleCap())
          renderer?.setBloomDprFactor(perfGuard.getBloomDprFactor())
        }
      },
    )
  }

  // Exit / Home button: cleanly tear down the app and return to the landing page.
  document.getElementById('exit-btn')!.addEventListener('click', () => {
    void stopApp()
  })

  // Help (?) button: reopen the onboarding overlay. This button previously
  // had no listener at all — it was completely dead.
  document.getElementById('help-btn')?.addEventListener('click', () => {
    onboarding?.reopen()
  })

  // Top-bar "Clear all": one tap empties the canvas, then offers Undo
  // (restores the cleared strings) and Reset harp for a few seconds.
  document.getElementById('clear-all-btn')?.addEventListener('click', () => {
    performClearAll()
  })
  document.getElementById('clear-undo-btn')?.addEventListener('click', () => {
    const restored = engine?.undoClear() ?? 0
    hideClearToast()
    if (restored > 0) {
      hud?.setStringsCount(engine?.stringCount ?? 0)
      showAppNotice(`Undone — ${restored} string${restored === 1 ? '' : 's'} restored`)
    }
  })
  document.getElementById('clear-reset-btn')?.addEventListener('click', () => {
    hideClearToast()
    resetHarpToDefault()
    hud?.addEvent({
      type: 'stringCreated',
      text: 'harp → reset to 8 strings',
      now: performance.now(),
    })
  })

  document.getElementById('record-btn')?.addEventListener('click', () => {
    toggleRecording()
  })

  // Start render loop
  function step(now: number): void {
    scheduled = false
    // Stale-loop guard: a pending rvfc/rAF from a previous session must not
    // resurrect rendering after stopApp() (rvfc cannot be cancelled).
    if (!appRunning || epoch !== loopEpoch) return
    // Pause rendering while the tab is hidden (visibility API).
    if (isVisibilityPaused()) {
      schedule(step)
      return
    }
    const workStartedAt = performance.now();
    // Phase 6: in demo mode, pump pointer-driven gesture input each frame.
    if (demoMode?.getEnabled()) {
      demoMode.tick(now)
    }

    if (rendererReady && renderer !== null && engine !== null) {
      // Full pipeline: camera frame + tracking + strings + effects.
      renderer.render(now, lastEvent)

      // Phase 6: feed measured frame work time (not frame rate) into the guard.
      perfGuard?.tick(performance.now() - workStartedAt, now)

      // Update instrumentation-only HUD fields via the HUD class.
      if (hud) {
        hud.setCameraState(cameraState)
        hud.setTrackerState(trackerState)
        hud.setReadyState(video.readyState)
      }

      // Pinch event detection for live tracking (camera only).
      if (tracker) {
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
      }
    } else {
      // Phase 1: video-only — draw the mirrored camera frame as soon as the
      // video is ready, before MediaPipe / the renderer are initialized.
      if (video.readyState >= 2 && video.currentTime > 0) {
        drawCameraFrame(ctx, video, mapping)
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height)
      }
      // Still update basic HUD fields in phase 1.
      if (hud) {
        hud.setCameraState(cameraState)
        hud.setReadyState(video.readyState)
      }
    }
    updateHandStatus()
    schedule(step)
  }

  // Phase 6 demo mode: pointer/touch + keyboard, no camera. Enable BEFORE the
  // first schedule() so pointer listeners exist before the loop starts.
  if (demo) {
    enableDemoMode()
  }

  // In demo mode there is no camera to wait for; start the full pipeline now.
  if (demo) {
    schedule(step)
  }

  // Resume the render loop when the tab becomes visible again, and pause it
  // while hidden (guardVisibility drives isVisibilityPaused + the resume cb).
  visibilityDispose?.()
  visibilityDispose = guardVisibility(() => {})
  setVisibilityResume(() => {
    if (appRunning) schedule(step)
  })

  // Loading is complete: reveal the instrument and (first visit) welcome modal.
  hideLoadingScreen()
  if (!demo) {
    onboarding?.showIfNeeded()
    liveHint?.showIfNeeded()
  }

  // Initialize audio on first user gesture (browser requirement).
  // Mobile browsers resume on touchstart; desktop on click/keydown.
  window.addEventListener('click', startAudioOnce, { once: false })
  window.addEventListener('keydown', startAudioOnce, { once: false })
  window.addEventListener('touchstart', startAudioOnce, { once: false, passive: true })

  history.replaceState(null, '', '#app')
}

/** Leave the instrument view: stop camera tracks, stop the recorder, suspend
 *  audio, disconnect the render loop, reset strings, and return to the landing
 *  page without a full page reload. */
export async function stopApp(): Promise<void> {
  startupToken += 1
  view = 'landing'
  location.hash = '#landing'
  document.documentElement.setAttribute('data-view', 'landing')

  // 0. Kill the render loop: flag + epoch bump so any pending rAF callback
  //    exits instead of rescheduling itself.
  appRunning = false
  loopEpoch += 1
  visibilityDispose?.()
  visibilityDispose = null
  setVisibilityResume(null)
  prevPinchStates = []

  // 1. Stop the render loop.
  cancelScheduled()

  // 2. Stop the recorder if active.
  if (recorder && isRecording) {
    try {
      await recorder.stop()
    } catch {
      // Ignore teardown errors.
    }
  }
  recorder?.dispose()
  recorder = null
  isRecording = false
  const recordIndicator = document.getElementById('record-indicator')
  recordIndicator?.setAttribute('hidden', 'true')

  // 3. Disable demo mode (removes pointer listeners + frame pump).
  demoMode?.disable()
  demoMode = null

  // 4. Stop camera tracks + close the hand tracker (releases the device).
  void stopCamera(stream)
  stream = null
  tracker?.close()
  tracker = null

  // 5. Reset strings.
  engine?.clearStrings()
  engine = null
  renderer = null

  // 6. Suspend the audio context (resumed again on next launch).
  try {
    await audioEngine?.suspend()
  } catch {
    // Ignore teardown errors.
  }

  // 7. Remove one-shot audio gesture listeners.
  window.removeEventListener('click', startAudioOnce)
  window.removeEventListener('keydown', startAudioOnce)
  window.removeEventListener('touchstart', startAudioOnce)

  // 8. Resize observer.
  resizeObserver?.disconnect()
  resizeObserver = null
  window.removeEventListener('resize', applySize)
  window.removeEventListener('orientationchange', applySize)
  window.visualViewport?.removeEventListener('resize', applySize)

  // 9. Remove app DOM and remount the landing page.
  const app = document.getElementById('app')!
  app.innerHTML = ''
  app.setAttribute('data-view', 'landing')
  hud = null
  scaleStrip = null
  controls = null
  onboarding = null
  liveHint = null
  handStatusEl = null
  audioHintEl = null
  audioInitPromise = null
  lastHandStatusMessage = ''
  perfGuard = null
  feelPanel?.dispose()
  feelPanel = null
  hideClearToast()
  if (appNoticeTimer !== undefined) {
    window.clearTimeout(appNoticeTimer)
    appNoticeTimer = undefined
  }

  startLanding()
}

// Helper: show error banner with one or two action buttons.
function showError(container: HTMLElement, message: string, actionLabel?: string, onAction?: () => void, actionLabel2?: string, onAction2?: () => void): void {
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
  if (actionLabel2 && onAction2) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'dock-btn'
    btn.textContent = actionLabel2
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      onAction2()
    })
    container.appendChild(btn)
  }
}

// Entry point: landing page first; app only after Launch / Demo Mode click
// (or when returning to an app view via the #app hash).
// Direct /#app navigation (hash, refresh, bookmark) does NOT start the camera
// silently — it shows a startup gate so the user explicitly consents.
;(function () {
  if (location.hash === '#app') {
    mountStartupGate()
  } else {
    startLanding()
  }
})()

function mountStartupGate(): void {
  const app = document.getElementById('app')!
  app.innerHTML = STARTUP_GATE_HTML
  app.setAttribute('data-view', 'landing')
  document.documentElement.setAttribute('data-view', 'landing')

  const startBtn = app.querySelector<HTMLElement>('[data-action="start-camera"]')!
  const demoBtn = app.querySelector<HTMLElement>('[data-action="demo"]')!

  startBtn.addEventListener('click', () => {
    void startApp(false)
  })
  demoBtn.addEventListener('click', () => {
    void startApp(true)
  })
}
