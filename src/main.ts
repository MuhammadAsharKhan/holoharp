/**
 * HoloHarp app shell.
 *
 * Views: landing page and instrument screen. Camera, hand tracker, audio and
 * rendering start only after the user opens the camera or chooses pointer
 * playback. The instrument screen is a black canvas with white strings, plain
 * text controls on black strips, a hint line, Help and Settings panels.
 */

import { startCamera, stopCamera } from './camera'
import { createCoverFitMapping } from './tracking/coordinateMapper'
import { HandTracker } from './tracking/handTracker'
import {
  DEFAULT_SCALE_ID,
  getNotesForScale,
  type NoteInfo,
  type ScaleId,
} from './audio/scale'
import { getAudioEngine } from './audio/audioEngine'
import { StringCreationEngine } from './gestures/stringCreation'
import { Renderer } from './render/renderer'
import { setCameraBrightness, drawCameraFrame, setCameraGradeLite } from './render/cameraGrade'
import { LiveHint } from './ui/liveHint'
import type { HarpInsets } from './state/harpLayout'
import { PerfGuard, guardVisibility, isVisibilityPaused, setVisibilityResume } from './render/perfGuard'
import { ClipRecorder, type RecorderStatus } from './ui/recorder'
import { DemoMode } from './ui/demoMode'
import { Landing } from './landing/landing'
import {
  AUDIO_COMMIT_NOTE_BRIGHTNESS,
  AUDIO_COMMIT_NOTE_VOLUME,
  AUDIO_PREVIEW_TICK_BRIGHTNESS,
  AUDIO_PREVIEW_TICK_VOLUME,
  AUDIO_REVERB_SEND,
  CLEAR_UNDO_OFFER_MS,
  DETECTION_INTERVAL_DESKTOP_LOW_MS,
  DETECTION_INTERVAL_MOBILE_LOW_MS,
  DETECTION_INTERVAL_MOBILE_MS,
  PINCH_OFF_RATIO,
  PINCH_ON_RATIO,
  SETTINGS_BRIGHTNESS_MAX,
  SETTINGS_BRIGHTNESS_MIN,
  SETTINGS_PINCH_MAX_ON_RATIO,
  SETTINGS_PINCH_MIN_ON_RATIO,
  SETTINGS_PINCH_OFF_GAP,
  STRING_LIMIT_NOTICE_MS,
  STRING_MAX_COUNT,
  STRING_REMOVED_NOTICE_MS,
} from './config/feel'
import { FeelPanel } from './ui/feelPanel'
import './styles/theme.css'
import './styles/ui.css'
import './styles/landing.css'

const APP_HTML = `
<canvas id="main-canvas" aria-label="Mirrored camera with strings to play"></canvas>
<video id="webcam" class="video-hidden" playsinline webkit-playsinline muted autoplay></video>

<header class="instrument-top" data-instrument-top>
  <button id="home-btn" type="button" class="btn-text instrument-btn">Home</button>
  <div class="instrument-top-right">
    <button id="clear-all-btn" type="button" class="btn-text instrument-btn" hidden>Clear all</button>
    <button id="record-btn" type="button" class="btn-text instrument-btn" hidden>Record</button>
    <button id="help-btn" type="button" class="btn-text instrument-btn">Help</button>
  </div>
</header>

<footer class="instrument-bottom" data-instrument-bottom>
  <button id="sound-btn" type="button" class="btn-text instrument-btn" aria-pressed="false">Sound on</button>
  <button id="settings-btn" type="button" class="btn-text instrument-btn">Settings</button>
</footer>

<div id="live-hint" class="instrument-hint" role="status" aria-live="polite" hidden></div>
<div id="app-notice" class="instrument-notice" role="status" aria-live="polite" hidden></div>
<div id="string-notice" class="string-notice" role="status" hidden>
  <span class="string-notice-text">String removed</span>
  <button id="string-notice-undo" type="button" class="btn-text string-notice-undo">Undo</button>
</div>

<div id="camera-denied" class="camera-denied" hidden>
  <button id="denied-home-btn" type="button" class="btn-text denied-home">Home</button>
  <div class="camera-denied-content">
    <h2 id="camera-denied-title">Camera access is blocked</h2>
    <p id="camera-denied-detail">Allow camera access for this site in your browser settings, then select Try again.</p>
    <div class="camera-denied-actions">
      <button id="camera-retry-btn" type="button" class="btn btn-primary">Try again</button>
      <button id="camera-demo-btn" type="button" class="btn btn-secondary">Play with mouse</button>
    </div>
  </div>
</div>

<div id="help-overlay" class="howto-overlay" hidden>
  <section class="howto-panel panel" role="dialog" aria-modal="true" aria-labelledby="instrument-help-title" tabindex="-1">
    <h2 id="instrument-help-title">How to play</h2>
    <div class="howto-steps">
      <p>Pinch thumb and index on both hands and pull apart to make a string.</p>
      <p>Let go to keep it in place.</p>
      <p>Sweep a finger across a string to hear it.</p>
      <p>Pinch near a string end to retune it, near the middle to move it.</p>
      <p>Drag a grabbed string off the side of the screen to remove it.</p>
    </div>
    <div class="howto-actions">
      <button id="help-close-btn" type="button" class="btn btn-secondary">Close</button>
    </div>
  </section>
</div>

<div id="settings-overlay" class="sheet-overlay" hidden>
  <section class="settings-panel panel" role="dialog" aria-modal="true" aria-labelledby="settings-title" tabindex="-1">
    <h2 id="settings-title">Settings</h2>
    <div class="settings-rows">
      <div class="setting-row">
        <label for="setting-reverb">Reverb</label>
        <input id="setting-reverb" type="range" min="0" max="1" step="0.05" value="${AUDIO_REVERB_SEND}" />
      </div>
      <div class="setting-row">
        <label for="setting-brightness">Brightness</label>
        <input id="setting-brightness" type="range" min="0" max="1" step="0.05" value="0.5" />
      </div>
      <div class="setting-row">
        <label for="setting-pinch">Pinch</label>
        <input id="setting-pinch" type="range" min="0" max="1" step="0.05" value="${((PINCH_ON_RATIO - SETTINGS_PINCH_MIN_ON_RATIO) / (SETTINGS_PINCH_MAX_ON_RATIO - SETTINGS_PINCH_MIN_ON_RATIO)).toFixed(2)}" />
      </div>
    </div>
    <div class="settings-actions">
      <button id="settings-undo-btn" type="button" class="btn btn-secondary">Undo</button>
      <button id="settings-reset-btn" type="button" class="btn btn-secondary">Reset harp</button>
      <button id="settings-fullscreen-btn" type="button" class="btn btn-secondary">Full screen</button>
      <button id="settings-close-btn" type="button" class="btn btn-secondary">Close</button>
    </div>
  </section>
</div>
`

const STARTUP_GATE_HTML = `
<div class="startup-gate">
  <h1>HoloHarp</h1>
  <p>Play strings in the air with your camera.</p>
  <div class="startup-gate-actions">
    <button type="button" class="btn btn-primary" data-action="start-camera">Open camera</button>
    <button type="button" class="btn btn-secondary" data-action="demo">Play with mouse</button>
  </div>
</div>
`

const DEBUG_MODE = new URLSearchParams(window.location.search).get('debug') === '1'
if (DEBUG_MODE) document.documentElement.dataset.debug = '1'

// ---- ?debug=1 measured stats overlay (fps / detection) ----

let debugStatsEl: HTMLElement | null = null
let debugStatsLastUpdate = -Infinity

function ensureDebugStats(): HTMLElement | null {
  if (!DEBUG_MODE) return null
  if (debugStatsEl !== null) return debugStatsEl
  const el = document.createElement('div')
  el.id = 'debug-stats'
  el.className = 'debug-stats'
  el.setAttribute('aria-hidden', 'true')
  document.body.appendChild(el)
  debugStatsEl = el
  return el
}

function updateDebugStats(snapshot: { fps: number; inferenceMs: number; hands: number }): void {
  const el = ensureDebugStats()
  if (el === null) return
  const now = performance.now()
  if (now - debugStatsLastUpdate < 250) return
  debugStatsLastUpdate = now
  el.textContent =
    `fps ${snapshot.fps.toFixed(0)}  ·  detect ${snapshot.inferenceMs.toFixed(1)} ms  ·  hands ${snapshot.hands}`
}

// ---- Module state ----

let view: 'landing' | 'app' = 'landing'
export { view }

let landing: Landing | null = null

let audioEngine: ReturnType<typeof getAudioEngine> | null = null
let audioInitPromise: Promise<void> | null = null

let currentScaleId: ScaleId = DEFAULT_SCALE_ID
let currentNotes: ReadonlyArray<NoteInfo> = getNotesForScale(currentScaleId)

let canvas!: HTMLCanvasElement
let ctx!: CanvasRenderingContext2D
let video!: HTMLVideoElement
let mapping!: ReturnType<typeof createCoverFitMapping>
let tracker: HandTracker | null = null
let resizeObserver: ResizeObserver | null = null
let engine: StringCreationEngine | null = null
let renderer: Renderer | null = null
let rendererReady = false
let stream: MediaStream | null = null

let demoMode: DemoMode | null = null
let recorder: ClipRecorder | null = null
let perfGuard: PerfGuard | null = null
let feelPanel: FeelPanel | null = null
let liveHint: LiveHint | null = null

let isRecording = false
let isMobileScreen = false
let dprCap = 2
let perfQualityLow = false
let visibilityDispose: (() => void) | null = null

let appRunning = false
let loopEpoch = 0
let activeTick: ((now: number) => void) | null = null
let startupToken = 0
let scheduled = false
let animationFrameId = 0

let settingsOpen = false
let helpOpen = false
let lastFocusBeforePanel: HTMLElement | null = null

let clearUndoActive = false
let clearUndoTimer: number | undefined
let appNoticeTimer: number | undefined
let stringNoticeTimer: number | undefined

// Settings values (kept across the session and applied when audio/tracker start).
let reverbValue = AUDIO_REVERB_SEND
let brightnessValue = 0.5
let pinchOnValue = PINCH_ON_RATIO

function ensureAudioEngine(): ReturnType<typeof getAudioEngine> {
  if (!audioEngine) {
    audioEngine = getAudioEngine()
    audioEngine.setNotes(currentNotes)
    audioEngine.setReverbSend(reverbValue)
  }
  return audioEngine
}

/** Resume audio; must be called during a user gesture. */
function initAudio(): Promise<void> {
  audioInitPromise ??= (async () => {
    const eng = ensureAudioEngine()
    await eng.resume()
    syncSoundButton()
  })().catch((error: unknown) => {
    audioInitPromise = null
    throw error
  })
  return audioInitPromise
}

function playSoftTone(
  noteIndex: number,
  volume: number,
  brightness: number,
  pan: number,
  stringId: string,
): void {
  try {
    const eng = ensureAudioEngine()
    if (eng.isSuspended) void eng.resume().catch(() => {})
    eng.playNote(noteIndex, volume, brightness, pan, stringId)
  } catch {
    // Audio may not be ready yet.
  }
}

function baseDprCap(): number {
  return isMobileScreen ? 1.5 : 2
}

function refreshViewportFlags(): void {
  isMobileScreen = window.innerWidth < 768
  dprCap = perfQualityLow ? 1 : baseDprCap()
}

function currentDetectionIntervalMs(): number {
  return isMobileScreen
    ? perfQualityLow
      ? DETECTION_INTERVAL_MOBILE_LOW_MS
      : DETECTION_INTERVAL_MOBILE_MS
    : perfQualityLow
      ? DETECTION_INTERVAL_DESKTOP_LOW_MS
      : 0
}

function formatElapsed(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// ---- Sound button and mute ----

function syncSoundButton(): void {
  const btn = document.getElementById('sound-btn')
  if (!btn) return
  const muted = audioEngine?.isMuted ?? false
  btn.textContent = muted ? 'Sound off' : 'Sound on'
  btn.setAttribute('aria-pressed', muted ? 'true' : 'false')
}

function toggleMute(): void {
  try {
    const eng = ensureAudioEngine()
    if (eng.isSuspended) {
      void initAudio().catch(() => {})
    }
    eng.setMuted(!eng.isMuted)
    syncSoundButton()
  } catch {
    showAppNotice('Sound is not available in this browser.')
  }
}

// ---- Hints and notices ----

function showAppNotice(text: string): void {
  const el = document.getElementById('app-notice')
  if (!el) return
  el.textContent = text
  el.hidden = false
  if (appNoticeTimer !== undefined) window.clearTimeout(appNoticeTimer)
  appNoticeTimer = window.setTimeout(() => {
    el.hidden = true
    appNoticeTimer = undefined
  }, STRING_LIMIT_NOTICE_MS)
}

function hideAppNotice(): void {
  const el = document.getElementById('app-notice')
  if (el) el.hidden = true
  if (appNoticeTimer !== undefined) {
    window.clearTimeout(appNoticeTimer)
    appNoticeTimer = undefined
  }
}

// ---- "String removed" notice with Undo ----

function hideStringNotice(): void {
  const el = document.getElementById('string-notice')
  if (el) el.hidden = true
  if (stringNoticeTimer !== undefined) {
    window.clearTimeout(stringNoticeTimer)
    stringNoticeTimer = undefined
  }
}

function showStringRemovedNotice(): void {
  const el = document.getElementById('string-notice')
  if (!el) return
  el.hidden = false
  if (stringNoticeTimer !== undefined) window.clearTimeout(stringNoticeTimer)
  stringNoticeTimer = window.setTimeout(hideStringNotice, STRING_REMOVED_NOTICE_MS)
}

function undoRemovedString(): void {
  const restored = engine?.undoRemovedString() ?? 0
  hideStringNotice()
  if (restored > 0) showAppNotice('String restored.')
}

// ---- Clear all / Undo clear ----

function setClearButtonUndo(active: boolean): void {
  const btn = document.getElementById('clear-all-btn')
  if (!btn) return
  btn.textContent = active ? 'Undo clear' : 'Clear all'
  btn.setAttribute('aria-label', active ? 'Undo clear' : 'Clear all strings')
}

function cancelClearUndoWindow(): void {
  clearUndoActive = false
  if (clearUndoTimer !== undefined) {
    window.clearTimeout(clearUndoTimer)
    clearUndoTimer = undefined
  }
  setClearButtonUndo(false)
}

function performClearAll(): void {
  if (!engine) return
  engine.clearStrings()
  renderer?.clearEffects()
  clearUndoActive = true
  setClearButtonUndo(true)
  if (clearUndoTimer !== undefined) window.clearTimeout(clearUndoTimer)
  clearUndoTimer = window.setTimeout(() => {
    clearUndoActive = false
    clearUndoTimer = undefined
    setClearButtonUndo(false)
  }, CLEAR_UNDO_OFFER_MS)
}

function handleClearClick(): void {
  if (clearUndoActive) {
    const restored = engine?.undoClear() ?? 0
    cancelClearUndoWindow()
    if (restored > 0) {
      showAppNotice(`Restored ${restored} string${restored === 1 ? '' : 's'}.`)
    } else {
      showAppNotice('Nothing to restore.')
    }
    return
  }
  performClearAll()
}

function resetHarpToDefault(announce = false): void {
  if (!engine) return
  cancelClearUndoWindow()
  engine.resetToHarp(measureHarpInsets())
  renderer?.clearEffects()
  if (announce) showAppNotice('Harp reset to 8 strings.')
}

// ---- Recording ----

function handleRecorderStatus(status: RecorderStatus): void {
  const btn = document.getElementById('record-btn') as HTMLButtonElement | null
  if (!btn) return
  if (status.state === 'recording') {
    isRecording = true
    btn.disabled = false
    btn.textContent = `Stop ${formatElapsed(status.elapsedSeconds)}`
    btn.setAttribute('aria-pressed', 'true')
  } else if (status.state === 'processing') {
    btn.disabled = true
    btn.textContent = 'Saving…'
  } else {
    isRecording = false
    btn.disabled = false
    btn.textContent = 'Record'
    btn.setAttribute('aria-pressed', 'false')
    if (status.state === 'idle' && status.blobUrl) {
      recorder?.downloadClip()
    } else if (status.state === 'error') {
      showAppNotice('Recording is not available in this browser.')
    }
  }
}

function toggleRecording(): void {
  try {
    if (!audioEngine) void initAudio().catch(() => {})
    const eng = ensureAudioEngine()
    if (!recorder) {
      recorder = new ClipRecorder(canvas, eng.audioDestinationStream)
      recorder.setStatusListener(handleRecorderStatus)
    }
    if (isRecording) {
      void recorder.stop()
    } else {
      void recorder.start()
    }
  } catch {
    showAppNotice('Recording is not available in this browser.')
  }
}

// ---- Panels ----

function openHelp(): void {
  const overlay = document.getElementById('help-overlay')
  if (!overlay || helpOpen) return
  lastFocusBeforePanel = document.activeElement as HTMLElement | null
  helpOpen = true
  overlay.hidden = false
  document.getElementById('help-close-btn')?.focus()
}

function closeHelp(): void {
  const overlay = document.getElementById('help-overlay')
  if (!overlay || !helpOpen) return
  helpOpen = false
  overlay.hidden = true
  lastFocusBeforePanel?.focus?.()
  lastFocusBeforePanel = null
}

function openSettings(): void {
  const overlay = document.getElementById('settings-overlay')
  if (!overlay || settingsOpen) return
  const reverb = document.getElementById('setting-reverb') as HTMLInputElement | null
  const brightness = document.getElementById('setting-brightness') as HTMLInputElement | null
  const pinch = document.getElementById('setting-pinch') as HTMLInputElement | null
  if (reverb) reverb.value = String(reverbValue)
  if (brightness) brightness.value = String(brightnessValue)
  if (pinch) pinch.value = String(pinchOnSliderValue())
  lastFocusBeforePanel = document.activeElement as HTMLElement | null
  settingsOpen = true
  overlay.hidden = false
  document.getElementById('settings-close-btn')?.focus()
}

function closeSettings(): void {
  const overlay = document.getElementById('settings-overlay')
  if (!overlay || !settingsOpen) return
  settingsOpen = false
  overlay.hidden = true
  lastFocusBeforePanel?.focus?.()
  lastFocusBeforePanel = null
}

function pinchOnSliderValue(): number {
  const span = SETTINGS_PINCH_MAX_ON_RATIO - SETTINGS_PINCH_MIN_ON_RATIO
  if (span <= 0) return 0.5
  return Math.max(0, Math.min(1, (pinchOnValue - SETTINGS_PINCH_MIN_ON_RATIO) / span))
}

function applyPinchSetting(value: number): void {
  const clamped = Math.max(0, Math.min(1, value))
  const on = SETTINGS_PINCH_MIN_ON_RATIO + clamped * (SETTINGS_PINCH_MAX_ON_RATIO - SETTINGS_PINCH_MIN_ON_RATIO)
  pinchOnValue = on
  try {
    if (tracker && typeof tracker.setPinchThresholds === 'function') {
      tracker.setPinchThresholds(on, on + SETTINGS_PINCH_OFF_GAP)
    }
  } catch {
    // Tracker not ready yet; value is applied when it starts.
  }
}

// ---- Camera problem panel ----

function showCameraProblem(title: string, detail: string): void {
  liveHint?.dismiss()
  const panel = document.getElementById('camera-denied')
  if (!panel) return
  const titleEl = document.getElementById('camera-denied-title')
  const detailEl = document.getElementById('camera-denied-detail')
  if (titleEl) titleEl.textContent = title
  if (detailEl) detailEl.textContent = detail
  panel.hidden = false
}

function cameraProblemCopy(error: unknown): { title: string; detail: string } {
  const kind =
    typeof error === 'object' && error !== null && 'kind' in error
      ? String((error as { kind?: unknown }).kind)
      : ''
  if (kind === 'permission') {
    return {
      title: 'Camera access is blocked',
      detail:
        'Allow camera access for this site in your browser settings, then select Try again.',
    }
  }
  if (kind === 'missing') {
    return {
      title: 'No camera was found',
      detail: 'Connect or enable a camera, then select Try again, or play with mouse.',
    }
  }
  if (kind === 'busy') {
    return {
      title: 'The camera is in use',
      detail: 'Close the app using the camera, then select Try again, or play with mouse.',
    }
  }
  if (kind === 'unsupported') {
    return {
      title: 'Camera is not available here',
      detail:
        'Open HoloHarp in a modern browser over HTTPS, then select Try again, or play with mouse.',
    }
  }
  return {
    title: 'Camera could not start',
    detail:
      'Check camera permission in your browser settings, then select Try again, or play with mouse.',
  }
}

// ---- Instrument controls wiring ----

function setEngineControlsReady(ready: boolean): void {
  const clearBtn = document.getElementById('clear-all-btn') as HTMLButtonElement | null
  const recordBtn = document.getElementById('record-btn') as HTMLButtonElement | null
  const undoBtn = document.getElementById('settings-undo-btn') as HTMLButtonElement | null
  const resetBtn = document.getElementById('settings-reset-btn') as HTMLButtonElement | null
  if (clearBtn) clearBtn.hidden = !ready
  if (recordBtn) {
    recordBtn.hidden = !ready
    if (!ready) {
      recordBtn.disabled = false
      recordBtn.textContent = 'Record'
    }
  }
  if (undoBtn) undoBtn.disabled = !ready
  if (resetBtn) resetBtn.disabled = !ready
}

function wireInstrument(): void {
  setEngineControlsReady(false)
  setClearButtonUndo(false)
  syncSoundButton()

  document.getElementById('home-btn')?.addEventListener('click', () => {
    void stopApp()
  })
  document.getElementById('denied-home-btn')?.addEventListener('click', () => {
    void stopApp()
  })
  document.getElementById('camera-retry-btn')?.addEventListener('click', () => {
    void startApp(false)
  })
  document.getElementById('camera-demo-btn')?.addEventListener('click', () => {
    void startApp(true)
  })
  document.getElementById('clear-all-btn')?.addEventListener('click', handleClearClick)
  document.getElementById('record-btn')?.addEventListener('click', toggleRecording)
  document.getElementById('help-btn')?.addEventListener('click', openHelp)
  document.getElementById('settings-btn')?.addEventListener('click', openSettings)
  document.getElementById('sound-btn')?.addEventListener('click', toggleMute)

  document.getElementById('help-close-btn')?.addEventListener('click', closeHelp)
  document.getElementById('settings-close-btn')?.addEventListener('click', closeSettings)
  const helpOverlay = document.getElementById('help-overlay')
  helpOverlay?.addEventListener('click', (event) => {
    if (event.target === helpOverlay) closeHelp()
  })
  const settingsOverlay = document.getElementById('settings-overlay')
  settingsOverlay?.addEventListener('click', (event) => {
    if (event.target === settingsOverlay) closeSettings()
  })

  const reverb = document.getElementById('setting-reverb') as HTMLInputElement | null
  reverb?.addEventListener('input', () => {
    const value = Number(reverb.value)
    if (!Number.isFinite(value)) return
    reverbValue = Math.max(0, Math.min(1, value))
    try {
      ensureAudioEngine().setReverbSend(reverbValue)
    } catch {
      // Applied when audio starts.
    }
  })

  const brightness = document.getElementById('setting-brightness') as HTMLInputElement | null
  brightness?.addEventListener('input', () => {
    const value = Number(brightness.value)
    if (!Number.isFinite(value)) return
    brightnessValue = Math.max(0, Math.min(1, value))
    setCameraBrightness(
      SETTINGS_BRIGHTNESS_MIN +
        brightnessValue * (SETTINGS_BRIGHTNESS_MAX - SETTINGS_BRIGHTNESS_MIN),
    )
  })

  const pinch = document.getElementById('setting-pinch') as HTMLInputElement | null
  pinch?.addEventListener('input', () => {
    const value = Number(pinch.value)
    if (!Number.isFinite(value)) return
    applyPinchSetting(value)
  })

  document.getElementById('settings-undo-btn')?.addEventListener('click', () => {
    engine?.undoLastString()
    closeSettings()
  })
  document.getElementById('settings-reset-btn')?.addEventListener('click', () => {
    resetHarpToDefault(true)
    closeSettings()
  })
  document.getElementById('settings-fullscreen-btn')?.addEventListener('click', () => {
    toggleFullscreen()
    closeSettings()
  })
  document.getElementById('string-notice-undo')?.addEventListener('click', undoRemovedString)
}

// ---- Resize / fullscreen ----

function applySize(): void {
  if (!canvas) return
  refreshViewportFlags()
  const rawDpr = Math.max(1, window.devicePixelRatio || 1)
  const dpr = Math.min(rawDpr, dprCap)
  const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
  const height = Math.max(1, Math.round(canvas.clientHeight * dpr))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  engine?.setCanvasSize(canvas.width, canvas.height)
  engine?.setDisplayScale(canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1)
  engine?.setHarpInsets(measureHarpInsets())
}

function measureHarpInsets(): HarpInsets {
  const rect = canvas.getBoundingClientRect()
  const topBar = document.querySelector<HTMLElement>('.instrument-top')
  const bottomBar = document.querySelector<HTMLElement>('.instrument-bottom')
  const topRect = topBar?.getBoundingClientRect()
  const bottomRect = bottomBar?.getBoundingClientRect()
  const topPx = topRect && topRect.height > 0 ? Math.max(0, topRect.bottom - rect.top) : 60
  const bottomPx =
    bottomRect && bottomRect.height > 0 ? Math.max(0, rect.bottom - bottomRect.top) : 60
  const pxScale = rect.height > 0 ? canvas.height / rect.height : 1
  return {
    topPx: (topPx + 8) * pxScale,
    bottomPx: (bottomPx + 8) * pxScale,
    sidePx: 0,
  }
}

function toggleFullscreen(): void {
  const el = document.getElementById('app') ?? document.body
  try {
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.()?.catch(() => {})
    } else {
      void document.exitFullscreen?.()?.catch(() => {})
    }
  } catch {
    // Fullscreen API unavailable — non-fatal.
  }
}

// ---- Render loop ----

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

function startLoop(): void {
  const epoch = loopEpoch
  const tick = (now: number): void => {
    scheduled = false
    if (!appRunning || epoch !== loopEpoch) return
    if (isVisibilityPaused()) {
      schedule(tick)
      return
    }
    const workStartedAt = performance.now()
    if (demoMode?.getEnabled()) demoMode.tick(now)

    if (rendererReady && renderer !== null && engine !== null) {
      renderer.render(now, '')
      perfGuard?.tick(performance.now() - workStartedAt, now)
    } else if (!demoMode && video && video.readyState >= 2 && video.currentTime > 0) {
      createCoverFitMapping(
        canvas.width,
        canvas.height,
        video.videoWidth || 1280,
        video.videoHeight || 720,
        mapping,
      )
      drawCameraFrame(ctx, video, mapping)
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    schedule(tick)
  }
  activeTick = tick
  scheduled = false
  schedule(tick)
}

// ---- Demo mode ----

function enableDemoMode(): void {
  if (!engine) return
  demoMode = new DemoMode(canvas, engine, {
    onEnabled: () => {
      resetHarpToDefault(false)
    },
    onDisabled: () => {},
  })
  demoMode.enable()
  renderer?.setTrackingEnabled(false)
  void stopCamera(stream)
  stream = null
  tracker?.close()
  tracker = null
}

// ---- Audio unlock from the first in-app gesture ----

const startAudioOnce = (): void => {
  void initAudio()
    .catch(() => {})
    .finally(() => {
      try {
        if (!ensureAudioEngine().isSuspended) {
          window.removeEventListener('click', startAudioOnce)
          window.removeEventListener('keydown', startAudioOnce)
          window.removeEventListener('touchstart', startAudioOnce)
        }
      } catch {
        // Keep listeners for a later retry.
      }
      syncSoundButton()
    })
}

// ---- Keyboard shortcuts ----

function handleKeyboard(e: KeyboardEvent): void {
  if (e.repeat) return
  if (view === 'app') {
    if (e.key === 'Escape') {
      if (settingsOpen) {
        e.preventDefault()
        closeSettings()
        return
      }
      if (helpOpen) {
        e.preventDefault()
        closeHelp()
        return
      }
    }
    const target = e.target as HTMLElement | null
    const tag = target?.tagName ?? ''
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    if (e.key === ' ') {
      if (tag === 'BUTTON') return
      e.preventDefault()
      toggleMute()
      return
    }
    if (e.key === 'U' || e.key === 'u') {
      if (engine) engine.undoLastString()
      return
    }
    if (e.key === 'R' || e.key === 'r') {
      if (engine) {
        if (clearUndoActive) {
          handleClearClick()
        } else {
          performClearAll()
        }
      }
      return
    }
    if (e.key === 'F' || e.key === 'f') {
      toggleFullscreen()
      return
    }
    if (e.key >= '1' && e.key <= '8' && demoMode?.getEnabled()) {
      const index = parseInt(e.key, 10) - 1
      const note = currentNotes[index]
      if (note) {
        try {
          const eng = ensureAudioEngine()
          if (eng.isSuspended) void initAudio().catch(() => {})
          eng.playNote(index, 1, 1, 0)
        } catch {
          // Audio not ready.
        }
      }
    }
  }
}
window.addEventListener('keydown', handleKeyboard)

// ---- Landing ----

export function startLanding(): void {
  view = 'landing'
  location.hash = '#landing'
  const app = document.getElementById('app')!
  app.innerHTML = ''
  app.setAttribute('data-view', 'landing')
  document.documentElement.setAttribute('data-view', 'landing')
  landing = new Landing(app, {
    onLaunch: () => {
      void startApp(false)
    },
    onDemoMode: () => {
      void startApp(true)
    },
  })
  landing.mount()
}

// ---- Start instrument ----

export async function startApp(demo: boolean): Promise<void> {
  if (view === 'app') {
    await stopApp()
  }
  const token = ++startupToken
  view = 'app'
  appRunning = true
  loopEpoch += 1
  activeTick = null
  rendererReady = false
  settingsOpen = false
  helpOpen = false
  clearUndoActive = false
  isRecording = false
  currentScaleId = DEFAULT_SCALE_ID
  currentNotes = getNotesForScale(currentScaleId)
  reverbValue = AUDIO_REVERB_SEND
  brightnessValue = 0.5
  pinchOnValue = PINCH_ON_RATIO
  location.hash = '#app'

  landing?.unmount()
  landing = null

  const app = document.getElementById('app')!
  app.innerHTML = APP_HTML
  app.setAttribute('data-view', 'app')
  document.documentElement.setAttribute('data-view', 'app')

  canvas = document.getElementById('main-canvas') as HTMLCanvasElement
  video = document.getElementById('webcam') as HTMLVideoElement

  liveHint = new LiveHint(document.getElementById('live-hint')!)
  wireInstrument()

  const context = canvas.getContext('2d')
  if (!context) {
    showCameraProblem(
      'This browser cannot draw',
      'Open HoloHarp in a modern browser, or play with mouse.',
    )
    return
  }
  ctx = context

  // Reset session audio + camera settings before applying the live values.
  if (audioEngine) {
    audioEngine.setMuted(false)
    audioEngine.setReverbSend(reverbValue)
  }
  setCameraBrightness(
    SETTINGS_BRIGHTNESS_MIN +
      brightnessValue * (SETTINGS_BRIGHTNESS_MAX - SETTINGS_BRIGHTNESS_MIN),
  )

  const isStale = (): boolean => token !== startupToken || !appRunning

  // Small-screen flags + resize listeners.
  refreshViewportFlags()
  resizeObserver = new ResizeObserver(applySize)
  resizeObserver.observe(canvas)
  window.addEventListener('resize', applySize, { passive: true })
  window.addEventListener('orientationchange', applySize, { passive: true })
  window.visualViewport?.addEventListener('resize', applySize, { passive: true })
  document.addEventListener('fullscreenchange', applySize)
  applySize()

  mapping = createCoverFitMapping(
    canvas.width,
    canvas.height,
    1280,
    720,
  )

  // Unlock audio from this user gesture before awaiting camera/model work.
  const audioPromise = initAudio().catch(() => {})

  if (!demo) {
    liveHint.beginCamera()

    if (typeof navigator !== 'undefined' && window.isSecureContext === false) {
      showCameraProblem(
        'Camera needs a secure connection',
        'Open HoloHarp over HTTPS or localhost, then select Try again, or play with mouse.',
      )
      return
    }

    try {
      stream = await startCamera(video)
    } catch (error) {
      if (isStale()) return
      const copy = cameraProblemCopy(error)
      showCameraProblem(copy.title, copy.detail)
      return
    }
    if (isStale()) {
      stopCamera(stream)
      stream = null
      return
    }
    console.log(
      `[HoloHarp] Camera started: ${video.videoWidth}x${video.videoHeight}, readyState=${video.readyState}`,
    )
    mapping = createCoverFitMapping(
      canvas.width,
      canvas.height,
      video.videoWidth || 1280,
      video.videoHeight || 720,
    )
    liveHint.cameraReady()
    // Draw the live camera frame while hand tracking loads.
    startLoop()
  }

  await audioPromise
  if (isStale()) return

  if (!demo) {
    liveHint.cameraReady()
    try {
      tracker = await HandTracker.create({ videoElement: video, initialMapping: mapping })
    } catch (error) {
      if (isStale()) return
      stopCamera(stream)
      stream = null
      const message = error instanceof Error ? error.message : 'Hand tracking could not start.'
      showCameraProblem(
        'Hand tracking could not start',
        `${message} Select Try again, or play with mouse.`,
      )
      return
    }
    if (isStale()) {
      tracker.close()
      tracker = null
      stopCamera(stream)
      stream = null
      return
    }
    console.log(
      `[HoloHarp] Hand tracker ready: delegate=${tracker.delegateName}, model=https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
    )
    if (typeof tracker.setPinchThresholds === 'function') {
      tracker.setPinchThresholds(pinchOnValue, pinchOnValue + SETTINGS_PINCH_OFF_GAP)
    }
  }

  // String creation engine.
  engine = new StringCreationEngine({
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    scaleId: currentScaleId,
    onPreviewNote: function (event) {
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
      const midX = (record.p1.x + record.p2.x) / 2
      playSoftTone(
        record.noteIndex,
        AUDIO_COMMIT_NOTE_VOLUME,
        AUDIO_COMMIT_NOTE_BRIGHTNESS,
        Math.max(-1, Math.min(1, midX * 2 - 1)),
        record.id,
      )
    },
    onStringDeleted: function (id) {
      renderer?.retireEffect(id)
    },
    onStringRemoved: function (record) {
      renderer?.retireEffect(record.id)
      showStringRemovedNotice()
    },
    onCleared: function () {
      renderer?.clearEffects()
    },
    onStringLimit: function () {
      showAppNotice(
        `String limit reached (${STRING_MAX_COUNT}). The oldest string was removed.`,
      )
    },
    onPluck: function (event) {
      liveHint?.notifyPluck()
      try {
        const eng = ensureAudioEngine()
        if (eng.isSuspended) {
          void eng.resume().catch(() => {})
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
        // Audio may not be initialized yet.
      }
      renderer?.notePlucked(
        event.stringId,
        event.hitPoint,
        event.timestamp,
        event.speedShortSidePerSec,
      )
    },
  })

  renderer = new Renderer(ctx, video, tracker, engine, mapping, (snapshot) => {
    updateDebugStats(snapshot)
    if (!demoMode?.getEnabled()) liveHint?.notifyHands(snapshot.hands)
  })
  rendererReady = true
  resetHarpToDefault(false)
  setEngineControlsReady(true)
  syncSoundButton()

  perfGuard = new PerfGuard(isMobileScreen)
  perfGuard.setOnChange((quality) => {
    perfQualityLow = quality === 'low'
    dprCap = perfQualityLow ? 1 : baseDprCap()
    applySize()
    renderer?.setQuality?.(quality)
    renderer?.setParticleCap?.(perfGuard?.getParticleCap() ?? 600)
    renderer?.setDetectionIntervalMs?.(currentDetectionIntervalMs())
  })
  renderer.setQuality?.('high')
  renderer.setParticleCap?.(perfGuard.getParticleCap())
  renderer.setDetectionIntervalMs?.(currentDetectionIntervalMs())
  renderer.setLiteMode?.(isMobileScreen)
  setCameraGradeLite(isMobileScreen)

  if (demo) {
    liveHint.beginDemo()
    enableDemoMode()
    startLoop()
  } else {
    liveHint.trackerReady()
  }

  if (DEBUG_MODE) {
    feelPanel = new FeelPanel(
      app,
      {
        detectionMs: () => renderer?.getInferenceMs() ?? Number.NaN,
        frameAgeMs: () => renderer?.getCameraFrameAgeMs(performance.now()) ?? Number.NaN,
        audioBaseLatencyMs: () => audioEngine?.baseLatencyMs ?? null,
        audioOutputLatencyMs: () => audioEngine?.outputLatencyMs ?? null,
      },
      (key) => {
        try {
          audioEngine?.applyFeelChange(key)
        } catch {
          // Audio graph may be mid-teardown.
        }
        if (key === 'PINCH_ON_RATIO' || key === 'PINCH_OFF_RATIO') {
          if (tracker && typeof tracker.setPinchThresholds === 'function') {
            tracker.setPinchThresholds(PINCH_ON_RATIO, PINCH_OFF_RATIO)
          }
        }
        if (key.startsWith('DETECTION_INTERVAL')) {
          renderer?.setDetectionIntervalMs?.(currentDetectionIntervalMs())
        }
      },
    )
  }

  visibilityDispose?.()
  visibilityDispose = guardVisibility(() => {})
  setVisibilityResume(() => {
    if (appRunning && activeTick !== null) schedule(activeTick)
  })

  window.addEventListener('click', startAudioOnce, { once: false })
  window.addEventListener('keydown', startAudioOnce, { once: false })
  window.addEventListener('touchstart', startAudioOnce, { once: false, passive: true })

  history.replaceState(null, '', '#app')
}

// ---- Stop and return to landing ----

export async function stopApp(): Promise<void> {
  startupToken += 1
  view = 'landing'
  location.hash = '#landing'
  document.documentElement.setAttribute('data-view', 'landing')

  appRunning = false
  loopEpoch += 1
  activeTick = null
  visibilityDispose?.()
  visibilityDispose = null
  setVisibilityResume(null)
  cancelScheduled()

  if (recorder && isRecording) {
    try {
      await recorder.stop()
    } catch {
      // Ignore teardown errors.
    }
  }
  recorder?.dispose?.()
  recorder = null
  isRecording = false

  demoMode?.disable()
  demoMode = null

  void stopCamera(stream)
  stream = null
  tracker?.close()
  tracker = null

  engine?.clearStrings()
  engine = null
  renderer = null
  rendererReady = false

  try {
    await audioEngine?.suspend()
  } catch {
    // Ignore teardown errors.
  }

  window.removeEventListener('click', startAudioOnce)
  window.removeEventListener('keydown', startAudioOnce)
  window.removeEventListener('touchstart', startAudioOnce)

  resizeObserver?.disconnect()
  resizeObserver = null
  window.removeEventListener('resize', applySize)
  window.removeEventListener('orientationchange', applySize)
  window.visualViewport?.removeEventListener('resize', applySize)
  document.removeEventListener('fullscreenchange', applySize)

  if (clearUndoTimer !== undefined) {
    window.clearTimeout(clearUndoTimer)
    clearUndoTimer = undefined
  }
  clearUndoActive = false
  hideAppNotice()
  hideStringNotice()
  settingsOpen = false
  helpOpen = false
  lastFocusBeforePanel = null

  feelPanel?.dispose()
  feelPanel = null
  liveHint?.dismiss()
  liveHint = null
  audioInitPromise = null
  perfGuard = null
  perfQualityLow = false
  dprCap = baseDprCap()

  const app = document.getElementById('app')!
  app.innerHTML = ''
  app.setAttribute('data-view', 'landing')

  startLanding()
}

// ---- Startup gate for direct /#app ----

function mountStartupGate(): void {
  const app = document.getElementById('app')!
  app.innerHTML = STARTUP_GATE_HTML
  app.setAttribute('data-view', 'landing')
  document.documentElement.setAttribute('data-view', 'landing')

  app.querySelector<HTMLElement>('[data-action="start-camera"]')?.addEventListener('click', () => {
    void startApp(false)
  })
  app.querySelector<HTMLElement>('[data-action="demo"]')?.addEventListener('click', () => {
    void startApp(true)
  })
}

;(function () {
  if (location.hash === '#app') {
    mountStartupGate()
  } else {
    startLanding()
  }
})()
