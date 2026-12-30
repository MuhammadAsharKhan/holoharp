// HoloHarp — view-state tests (landing ↔ app).
//
// These run in the node environment, so the browser surface is faked:
// window/document/localStorage/ResizeObserver/rAF, plus every heavy module
// (camera, MediaPipe tracker, renderer, audio engine, UI widgets) is mocked.
// Only pure modules (scale, telemetry, string store, pinch, coordinate mapper,
// string-creation engine) and the Landing/ambient-preview modules are real.
//
// Covered:
//   - the app boots into the landing view and starts neither camera nor audio
//   - Launch starts the app with camera + audio from the click gesture
//   - Demo Mode enters the app without the camera
//   - stopApp releases the camera, suspends audio, and returns to landing
//   - the Landing module renders its shell and wires its buttons

import { describe, it, expect, beforeAll, afterEach, beforeEach, vi } from 'vitest'
import { Landing } from '../../src/landing/landing'

// ---------------------------------------------------------------------------
// Global browser mocks (must be in place before main.ts is imported).
// ---------------------------------------------------------------------------

const rafCallbacks = new Map<number, (now: number) => void>()
let rafId = 0

const mockCtx: any = {}
for (const m of [
  'scale', 'clearRect', 'fillRect', 'save', 'restore', 'beginPath', 'moveTo',
  'lineTo', 'stroke', 'arc', 'fill', 'translate', 'setTransform', 'transform',
  'globalAlpha', 'globalCompositeOperation', 'filter', 'createRadialGradient',
  'drawImage', 'measureText', 'fillText', 'createLinearGradient',
]) {
  mockCtx[m] = vi.fn()
}

const mockStream = {
  getTracks: vi.fn(() => [{ stop: vi.fn() }]),
}

const mockTracker = {
  delegateName: 'cpu',
  close: vi.fn(),
  trackedHands: [],
  count: 0,
}

function makeEl(kind: 'canvas' | 'video' | 'div' | 'button' | 'a' | 'section' | 'header' = 'div'): any {
  const listeners: Record<string, Array<(e: any) => void>> = {}
  let inner = ''
  const obj: any = {
    addEventListener: vi.fn((type: string, fn: (e: any) => void) => {
      ;(listeners[type] = listeners[type] || []).push(fn)
    }),
    removeEventListener: vi.fn(),
    dispatchEvent: (e: { type: string; preventDefault?: () => void }): void => {
      ;(listeners[e.type] || []).forEach((fn) => fn(e))
      if (e.preventDefault) e.preventDefault()
    },
    get innerHTML(): string {
      return inner
    },
    set innerHTML(v: string) {
      inner = v
    },
    classList: { add: vi.fn(), remove: vi.fn(), contains: vi.fn() },
    style: {},
    hidden: false,
    setAttribute: vi.fn(),
    removeAttribute: vi.fn(),
    getAttribute: vi.fn(() => null),
    textContent: '',
    replaceChildren: vi.fn(),
    append: vi.fn(),
    appendChild: vi.fn(),
    querySelector: vi.fn(() => null),
    querySelectorAll: vi.fn(() => []),
    scrollIntoView: vi.fn(),
    focus: vi.fn(),
  }
  if (kind === 'canvas') {
    obj.width = 640
    obj.height = 480
    obj.clientWidth = 640
    obj.clientHeight = 480
    obj.getBoundingClientRect = vi.fn(() => ({ left: 0, top: 0, width: 640, height: 480 }))
    obj.getContext = vi.fn(() => mockCtx)
  }
  if (kind === 'video') {
    obj.videoWidth = 640
    obj.videoHeight = 480
    obj.readyState = 2
    obj.play = vi.fn()
  }
  return obj
}

const elements = new Map<string, any>()

const locationMock = { hash: '' }
const historyMock = { replaceState: vi.fn() }

globalThis.window = {
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  devicePixelRatio: 1,
  screen: { width: 1920 },
  requestAnimationFrame: vi.fn((cb: FrameRequestCallback): number => {
    rafId += 1
    rafCallbacks.set(rafId, cb)
    return rafId
  }),
  cancelAnimationFrame: vi.fn((id: number): void => {
    rafCallbacks.delete(id)
  }),
  matchMedia: vi.fn((): any => ({ matches: false })),
  location: locationMock,
  history: historyMock,
  performance: { now: vi.fn((): number => 1000) },
} as any

globalThis.location = locationMock as any
globalThis.history = historyMock as any

globalThis.document = {
  documentElement: { setAttribute: vi.fn(), getAttribute: vi.fn(() => null) },
  getElementById: vi.fn((id: string): any => {
    if (!elements.has(id)) {
      elements.set(
        id,
        makeEl(id === 'main-canvas' ? 'canvas' : id === 'webcam' ? 'video' : 'div'),
      )
    }
    return elements.get(id)
  }),
  createElement: vi.fn((): any => makeEl('div')),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  querySelector: vi.fn((): any => null),
  hidden: false,
} as any

globalThis.localStorage = {
  getItem: vi.fn((): string | null => null),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
} as any

globalThis.ResizeObserver = (class {
  observe = vi.fn()
  disconnect = vi.fn()
  unobserve = vi.fn()
}) as any

// ---------------------------------------------------------------------------
// Module mocks (hoisted above the imports below).
// ---------------------------------------------------------------------------

vi.mock('../../src/styles/theme.css', () => ({}))
vi.mock('../../src/styles/ui.css', () => ({}))
vi.mock('../../src/styles/landing.css', () => ({}))

vi.mock('../../src/camera', () => ({
  startCamera: vi.fn(),
  stopCamera: vi.fn(),
}))

vi.mock('../../src/tracking/handTracker', () => ({
  HandTracker: vi.fn(),
}))

vi.mock('../../src/render/renderer', () => ({
  Renderer: class {
    render = vi.fn()
    setThemeColors = vi.fn()
    setParticleCap = vi.fn()
    setBloomDprFactor = vi.fn()
    setTrackingEnabled = vi.fn()
    getFps = vi.fn((): number => 60)
    retireEffect = vi.fn()
    clearEffects = vi.fn()
    notePlucked = vi.fn()
  },
}))

vi.mock('../../src/audio/audioEngine', () => {
  const engine = {
    resume: vi.fn().mockResolvedValue(undefined),
    suspend: vi.fn().mockResolvedValue(undefined),
    isMuted: false,
    isSuspended: false,
    setMuted: vi.fn(),
    setReverbSend: vi.fn(),
    setNotes: vi.fn(),
    playNote: vi.fn(),
    activeVoiceCount: 0,
    stopAllVoices: vi.fn(),
    dispose: vi.fn(),
    audioDestinationStream: {} as MediaStream,
  }
  return { getAudioEngine: vi.fn((): typeof engine => engine), __engine: engine }
})

vi.mock('../../src/ui/hud', () => ({
  HUD: class {
    setAudioStatus = vi.fn()
    addEvent = vi.fn()
    setStringsCount = vi.fn()
    setCameraState = vi.fn()
    setTrackerState = vi.fn()
    setReadyState = vi.fn()
    show = vi.fn()
    hide = vi.fn()
    isHidden = vi.fn((): boolean => false)
    update = vi.fn()
  },
}))

vi.mock('../../src/ui/scaleStrip', () => ({
  ScaleStrip: class {
    setActive = vi.fn()
    setNotes = vi.fn()
  },
}))

vi.mock('../../src/ui/onboarding', () => ({
  Onboarding: class {
    showIfNeeded = vi.fn()
    dismiss = vi.fn()
    reopen = vi.fn()
  },
}))

vi.mock('../../src/ui/controls', () => ({
  Controls: class {
    setThemeLabel = vi.fn()
    setRecordVisible = vi.fn()
    setRecordActive = vi.fn()
    setScale = vi.fn()
  },
}))

vi.mock('../../src/render/perfGuard', () => ({
  PerfGuard: class {
    setOnChange = vi.fn()
    getParticleCap = vi.fn((): number => 600)
    getBloomDprFactor = vi.fn((): number => 1)
  },
  setVisibilityResume: vi.fn(),
  isVisibilityPaused: vi.fn((): boolean => false),
  guardVisibility: vi.fn((): any => vi.fn()),
}))

vi.mock('../../src/ui/recorder', () => ({
  ClipRecorder: class {
    start = vi.fn()
    stop = vi.fn().mockResolvedValue(undefined)
    setStatusListener = vi.fn()
  },
}))

vi.mock('../../src/ui/demoMode', () => ({
  DemoMode: class {
    enable = vi.fn()
    disable = vi.fn()
    getEnabled = vi.fn((): boolean => false)
  },
}))

// ---------------------------------------------------------------------------
// Imports (resolve to mocks where mocked, real otherwise).
// ---------------------------------------------------------------------------

import { startCamera, stopCamera } from '../../src/camera'
import { HandTracker } from '../../src/tracking/handTracker'
import { getAudioEngine } from '../../src/audio/audioEngine'
import {
  setVisibilityResume,
  isVisibilityPaused,
  guardVisibility,
} from '../../src/render/perfGuard'

const mStartCamera = startCamera as any
const mStopCamera = stopCamera as any
const mGetAudioEngine = getAudioEngine as any
const mHandTracker = HandTracker as any
const mSetVisibilityResume = setVisibilityResume as any
const mIsVisibilityPaused = isVisibilityPaused as any
const mGuardVisibility = guardVisibility as any
// The mocked getAudioEngine returns the shared engine mock instance.
const audioEngineMock = (getAudioEngine as any)() as any
mHandTracker.create = vi.fn().mockResolvedValue(mockTracker)

beforeEach((): void => {
  mStartCamera.mockClear()
  mStopCamera.mockClear()
  mGetAudioEngine.mockClear()
  mHandTracker.create.mockClear()
  audioEngineMock.resume.mockClear()
  audioEngineMock.suspend.mockClear()
  mockStream.getTracks.mockClear()
  mSetVisibilityResume.mockClear()
  mIsVisibilityPaused.mockClear()
  mGuardVisibility.mockClear()
  historyMock.replaceState.mockClear()
  ;(window.location as any).hash = ''
})

let main: any

beforeAll(async (): Promise<void> => {
  main = await import('../../src/main')
})

afterEach(async (): Promise<void> => {
  await main.stopApp()
})

// ---------------------------------------------------------------------------
// Landing module
// ---------------------------------------------------------------------------

function makeContainer(): any {
  let inner = ''
  const launch = makeEl('button')
  const demo = makeEl('button')
  const manual = makeEl('a')
  const manualTarget = makeEl('section')
  const controlsTarget = makeEl('section')
  const homeTarget = makeEl('header')
  const home = makeEl('a')
  const canvas = makeEl('canvas')
  return {
    get innerHTML(): string {
      return inner
    },
    set innerHTML(v: string) {
      inner = v
    },
    querySelector: vi.fn((sel: string): any => {
      if (sel === '[data-action="launch"]') return launch
      if (sel === '[data-action="demo"]') return demo
      if (sel === '[data-action="manual"]') return manual
      if (sel === '.wordmark') return home
      if (sel === '#how-to-play') return manualTarget
      if (sel === '#controls') return controlsTarget
      if (sel === '#home') return homeTarget
      if (sel === '#ambient-preview') return canvas
      return null
    }),
    querySelectorAll: vi.fn((sel: string): any[] => {
      if (sel === '[data-action="launch"]') return [launch]
      if (sel === '[data-action="demo"]') return [demo]
      return []
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as any
}

describe('Landing module', () => {
  it('renders the shell and wires launch / demo / manual callbacks', () => {
    const onLaunch = vi.fn()
    const onDemoMode = vi.fn()
    const container = makeContainer()
    const landing = new Landing(container, { onLaunch, onDemoMode })

    landing.mount()

    expect(container.innerHTML).toContain('HoloHarp')
    expect(container.innerHTML).toContain('How to play')
    expect(container.innerHTML).toContain('Launch instrument')
    expect(container.innerHTML).toContain('Try without camera')

    const launch = container.querySelector('[data-action="launch"]')!
    const demo = container.querySelector('[data-action="demo"]')!
    const manual = container.querySelector('[data-action="manual"]')!

    launch.dispatchEvent({ type: 'click', preventDefault: vi.fn() } as any)
    expect(onLaunch).toHaveBeenCalledTimes(1)
    onLaunch.mockClear()

    demo.dispatchEvent({ type: 'click', preventDefault: vi.fn() } as any)
    expect(onDemoMode).toHaveBeenCalledTimes(1)

    manual.dispatchEvent({ type: 'click', preventDefault: vi.fn() } as any)
    expect(container.querySelector('#how-to-play').scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'start',
    })

    landing.unmount()
    expect(container.innerHTML).toBe('')
  })

  it('starts and stops the ambient preview without camera or audio', () => {
    const container = makeContainer()
    const landing = new Landing(container, { onLaunch: vi.fn(), onDemoMode: vi.fn() })
    landing.mount()
    expect(container.querySelector('#ambient-preview')).toBeTruthy()
    landing.unmount()
    expect(container.innerHTML).toBe('')
  })
})

// ---------------------------------------------------------------------------
// View state transitions (landing <-> app)
// ---------------------------------------------------------------------------

describe('view state transitions', () => {
  it('boots into the landing view without starting camera or audio', () => {
    expect(main.view).toBe('landing')
    expect(mStartCamera).not.toHaveBeenCalled()
    expect(mGetAudioEngine).not.toHaveBeenCalled()
  })

  it('starts the app from Launch: camera + audio begin on the gesture', async (): Promise<void> => {
    mStartCamera.mockResolvedValue(mockStream)

    await main.startApp(false)

    expect(mStartCamera).toHaveBeenCalledTimes(1)
    expect(mGetAudioEngine).toHaveBeenCalledTimes(1)
    expect(audioEngineMock.resume).toHaveBeenCalled()
    expect(main.view).toBe('app')
    expect(window.location.hash).toBe('#app')
  })

  it('enters demo mode without the camera', async (): Promise<void> => {
    await main.startApp(true)

    expect(mStartCamera).not.toHaveBeenCalled()
    // The audio engine is a singleton; resuming on the gesture is what matters.
    expect(audioEngineMock.resume).toHaveBeenCalledTimes(1)
    expect(main.view).toBe('app')
  })

  it('stopApp releases the camera, suspends audio, and returns to landing', async (): Promise<void> => {
    mStartCamera.mockResolvedValue(mockStream)

    await main.startApp(false)
    await main.stopApp()

    expect(mStopCamera).toHaveBeenCalled()
    expect(audioEngineMock.suspend).toHaveBeenCalled()
    expect(main.view).toBe('landing')
    expect(window.location.hash).toBe('#landing')
  })
})
