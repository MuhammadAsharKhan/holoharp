// HoloHarp — Landing Page module.
//
// Renders the landing page (hero, how-to-play, controls, privacy, colophon) into
// a container element. Manages the ambient canvas preview and wires up "Launch
// instrument" / "Try without camera" buttons.
//
// The landing page intentionally does NOT initialize the webcam, MediaPipe
// WASM/model, or AudioContext. Those are started lazily by the host (main.ts)
// when the user clicks Launch or Demo Mode — a valid user gesture for
// getUserMedia + AudioContext.resume().
//
// View state ("landing" | "app") is owned by main.ts; this module only renders
// the landing UI and reports button clicks via callbacks.

import { AmbientPreview } from './ambientPreview'

export interface LandingCallbacks {
  /** User clicked "Launch instrument" — host should start camera + audio + app. */
  onLaunch: () => void
  /** User clicked "Try without camera" — host should start app in demo mode (no camera). */
  onDemoMode: () => void
}

export class Landing {
  private readonly container: HTMLElement
  private readonly callbacks: LandingCallbacks
  private ambient: AmbientPreview | null = null
  private previewCanvas: HTMLCanvasElement | null = null
  private ambientCleanup: (() => void) | null = null
  private rafId = 0
  private mounted = false

  constructor(container: HTMLElement, callbacks: LandingCallbacks) {
    this.container = container
    this.callbacks = callbacks
  }

  /** Render the landing page HTML and attach event listeners. */
  mount(): void {
    if (this.mounted) return
    this.container.innerHTML = LANDING_HTML
    this.wireButtons()
    this.initAmbientPreview()
    this.mounted = true
  }

  /** Stop the ambient preview and clear the container. */
  unmount(): void {
    this.stopAmbient()
    this.ambientCleanup?.()
    this.ambientCleanup = null
    this.ambient = null
    this.previewCanvas = null
    this.container.innerHTML = ''
    this.mounted = false
  }

  private wireButtons(): void {
    const launchControls = this.container.querySelectorAll<HTMLElement>('[data-action="launch"]')
    const demoControls = this.container.querySelectorAll<HTMLElement>('[data-action="demo"]')
    const manualLink = this.container.querySelector<HTMLAnchorElement>('[data-action="manual"]')
    const controlsLink = this.container.querySelector<HTMLAnchorElement>('[data-action="controls"]')
    const homeLink = this.container.querySelector<HTMLAnchorElement>('.wordmark')
    const manualTarget = this.container.querySelector<HTMLElement>('#how-to-play')
    const controlsTarget = this.container.querySelector<HTMLElement>('#controls')
    const homeTarget = this.container.querySelector<HTMLElement>('#home')

    launchControls.forEach((control) => {
      control.addEventListener('click', (e) => {
        e.preventDefault()
        this.callbacks.onLaunch()
      })
    })

    demoControls.forEach((control) => {
      control.addEventListener('click', (e) => {
        e.preventDefault()
        this.callbacks.onDemoMode()
      })
    })

    manualLink?.addEventListener('click', (e) => {
      e.preventDefault()
      manualTarget?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })

    controlsLink?.addEventListener('click', (e) => {
      e.preventDefault()
      controlsTarget?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })

    homeLink?.addEventListener('click', (e) => {
      e.preventDefault()
      if (typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      } else {
        homeTarget?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    })

    // Dismiss any startup error banner action buttons (defensive).
    this.container.addEventListener('click', (e) => {
      const target = e.target as HTMLElement
      if (target.matches('[data-dismiss="error"]')) {
        const banner = target.closest('.startup-error')
        if (banner instanceof HTMLElement) banner.hidden = true
      }
    })
  }

  private initAmbientPreview(): void {
    this.previewCanvas = this.container.querySelector<HTMLCanvasElement>('#ambient-preview')
    if (!this.previewCanvas) return

    const setSize = () => {
      const rect = this.previewCanvas!.getBoundingClientRect()
      this.ambient?.setSize(rect.width, rect.height)
    }

    try {
      // Respect prefers-reduced-motion: render one static frame, no rAF loop.
      if (AmbientPreview.prefersReducedMotion()) {
        this.ambient = null
      } else {
        this.ambient = new AmbientPreview({
          canvas: this.previewCanvas,
          width: this.previewCanvas.clientWidth,
          height: this.previewCanvas.clientHeight,
        })
        this.ambient.start()
      }
    } catch {
      // Canvas not supported — leave the hero background static.
      this.ambient = null
    }

    // Pointer interaction for subtle particle repulsion.
    const onPointer = (e: PointerEvent) => {
      if (!this.ambient || !this.previewCanvas) return
      const rect = this.previewCanvas.getBoundingClientRect()
      this.ambient.setPointer(e.clientX - rect.left, e.clientY - rect.top)
    }
    this.previewCanvas.addEventListener('pointermove', onPointer, { passive: true })

    // Pause when hidden / tab inactive.
    const onVisibility = () => {
      if (document.hidden) {
        this.stopAmbient()
      } else {
        this.startAmbient()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    window.addEventListener('resize', setSize)

    // Store cleanup refs.
    this.ambientCleanup = () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('resize', setSize)
      this.previewCanvas?.removeEventListener('pointermove', onPointer)
    }

    setSize()
  }

  private startAmbient(): void {
    if (this.mounted && this.ambient && this.previewCanvas && !document.hidden) {
      this.ambient.start()
    }
  }

  private stopAmbient(): void {
    this.ambient?.pause()
  }
}

/** Landing page HTML — editorial, restrained, instrument-maker style. */
const LANDING_HTML = `
<nav class="top-nav" aria-label="Main navigation">
  <a href="#" class="wordmark" aria-label="HoloHarp home">HoloHarp</a>
  <div class="nav-links">
    <a href="#how-to-play" data-action="manual">How to play</a>
    <a href="#controls" data-action="controls">Controls</a>
    <a href="#launch" class="btn btn-primary" data-action="launch">Launch instrument</a>
  </div>
</nav>

<header class="hero" id="home" aria-label="Hero section">
  <div class="hero-bg"></div>
  <canvas id="ambient-preview" class="hero-canvas" aria-hidden="true"></canvas>

  <div class="hero-inner">
    <div class="hero-copy">
      <h1>Make strings with your hands.</h1>
      <p class="lead">
        HoloHarp turns your hands into a playable set of strings in the browser.
        Pinch to stretch one, release to leave it hanging, then sweep a
        fingertip through it to sound a note.
      </p>
      <div class="hero-actions">
        <button type="button" class="btn btn-primary" data-action="launch">Launch instrument</button>
        <a href="#" class="btn btn-outline" data-action="demo">Try without camera</a>
      </div>
    </div>

    <div class="hero-figure">
      <div class="figure-frame">
        <div class="figure-svg" aria-label="Instrument view figure">
          <svg viewBox="0 0 420 320" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Instrument view: camera viewport with two pinched hands and a stretched string">
            <!-- Camera viewport frame -->
            <rect x="20" y="20" width="380" height="230" fill="none" stroke="var(--lp-ink)" stroke-width="2" rx="8"/>
            <rect x="30" y="32" width="110" height="22" fill="var(--lp-panel)" rx="4"/>
            <circle cx="65" cy="43" r="3" fill="var(--lp-ink)"/>

            <!-- Left hand outline -->
            <g stroke="var(--lp-ink)" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round">
              <path d="M 80 200 L 90 180 L 120 150"/>
              <path d="M 95 175 L 100 165 L 105 155 L 110 150"/>
              <path d="M 110 170 L 110 155 L 110 140 L 110 130"/>
              <path d="M 125 170 L 125 155 L 125 140 L 125 130"/>
              <path d="M 140 170 L 140 155 L 140 140 L 140 130"/>
            </g>
            <!-- Left hand landmark dots (21) -->
            <g fill="var(--lp-ink)">
              <circle cx="80" cy="200" r="2.5"/><circle cx="90" cy="180" r="2.5"/><circle cx="100" cy="170" r="2.5"/><circle cx="110" cy="160" r="2.5"/><circle cx="120" cy="150" r="2.5"/>
              <circle cx="95" cy="175" r="2.5"/><circle cx="100" cy="165" r="2.5"/><circle cx="105" cy="155" r="2.5"/><circle cx="110" cy="150" r="2.5"/>
              <circle cx="110" cy="170" r="2.5"/><circle cx="110" cy="155" r="2.5"/><circle cx="110" cy="140" r="2.5"/><circle cx="110" cy="130" r="2.5"/>
              <circle cx="125" cy="170" r="2.5"/><circle cx="125" cy="155" r="2.5"/><circle cx="125" cy="140" r="2.5"/><circle cx="125" cy="130" r="2.5"/>
              <circle cx="140" cy="170" r="2.5"/><circle cx="140" cy="155" r="2.5"/><circle cx="140" cy="140" r="2.5"/><circle cx="140" cy="130" r="2.5"/>
            </g>

            <!-- Right hand outline -->
            <g stroke="var(--lp-ink)" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round">
              <path d="M 340 200 L 330 180 L 300 150"/>
              <path d="M 325 175 L 320 165 L 315 155 L 310 150"/>
              <path d="M 310 170 L 310 155 L 310 140 L 310 130"/>
              <path d="M 295 170 L 295 155 L 295 140 L 295 130"/>
              <path d="M 280 170 L 280 155 L 280 140 L 280 130"/>
            </g>
            <!-- Right hand landmark dots (21) -->
            <g fill="var(--lp-ink)">
              <circle cx="340" cy="200" r="2.5"/><circle cx="330" cy="180" r="2.5"/><circle cx="320" cy="170" r="2.5"/><circle cx="310" cy="160" r="2.5"/><circle cx="300" cy="150" r="2.5"/>
              <circle cx="325" cy="175" r="2.5"/><circle cx="320" cy="165" r="2.5"/><circle cx="315" cy="155" r="2.5"/><circle cx="310" cy="150" r="2.5"/>
              <circle cx="310" cy="170" r="2.5"/><circle cx="310" cy="155" r="2.5"/><circle cx="310" cy="140" r="2.5"/><circle cx="310" cy="130" r="2.5"/>
              <circle cx="295" cy="170" r="2.5"/><circle cx="295" cy="155" r="2.5"/><circle cx="295" cy="140" r="2.5"/><circle cx="295" cy="130" r="2.5"/>
              <circle cx="280" cy="170" r="2.5"/><circle cx="280" cy="155" r="2.5"/><circle cx="280" cy="140" r="2.5"/><circle cx="280" cy="130" r="2.5"/>
            </g>

            <!-- Stretched string between index fingertips -->
            <path d="M 110 150 Q 210 80 310 150" fill="none" stroke="var(--lp-accent)" stroke-width="2.5"/>

            <!-- Sweep / pluck mark with spark lines -->
            <path d="M 150 140 Q 180 110 210 140" fill="none" stroke="var(--lp-ink-soft)" stroke-width="1.5" opacity="0.7"/>
            <path d="M 230 145 Q 260 115 290 145" fill="none" stroke="var(--lp-ink-soft)" stroke-width="1.5" opacity="0.7"/>

            <!-- Telemetry strip -->
            <rect x="20" y="268" width="380" height="32" fill="var(--lp-panel)" rx="6"/>
            <text x="40" y="290" font-family="var(--lp-font-mono)" font-size="11" fill="var(--lp-ink)">Eb4 &middot; Karplus-Strong &middot; 21 landmarks/hand</text>
          </svg>
        </div>
      </div>
      <p class="figure-caption">Stretched string held between both hands; sweep a fingertip across to pluck a synthesized note.</p>
    </div>
  </div>
</header>

<section id="how-to-play" aria-labelledby="how-to-play-title">
  <div class="section">
    <h2 id="how-to-play-title">How to play</h2>
    <ol class="steps">
      <li>
        <p>Pinch thumb and index fingertip together on both hands at the same time to pull out a string.</p>
      </li>
      <li>
        <p>Release either pinch to lock the string in place. It stays suspended until you clear or undo it.</p>
      </li>
      <li>
        <p>Sweep a fingertip across any fixed string. Faster flicks play louder and brighter. String length sets pitch, low on long spans and high on short ones.</p>
      </li>
    </ol>
    <p class="note">
      Adjust pinch sensitivity in the app if the gesture feels too strict or too loose.
    </p>
  </div>
</section>

<section id="controls" aria-labelledby="controls-title">
  <div class="section">
    <h2 id="controls-title">Controls</h2>
    <table class="key-table">
      <caption>Keyboard shortcuts, active inside the instrument.</caption>
      <thead>
        <tr><th>Key</th><th>Action</th></tr>
      </thead>
      <tbody>
        <tr><td><kbd>Space</kbd></td><td>Mute / unmute audio.</td></tr>
        <tr><td><kbd>R</kbd></td><td>Clear all strings.</td></tr>
        <tr><td><kbd>U</kbd></td><td>Undo the last string.</td></tr>
        <tr><td><kbd>H</kbd></td><td>Hide or show the HUD telemetry panel.</td></tr>
        <tr><td><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></td><td>Cycle color theme.</td></tr>
        <tr><td><kbd>F</kbd></td><td>Toggle fullscreen.</td></tr>
      </tbody>
    </table>
    <p class="note">
      The dock inside the app also includes reverb, camera brightness, and a WebM clip recorder.
    </p>
  </div>
</section>

<section id="privacy" aria-labelledby="privacy-title">
  <div class="section">
    <h2 id="privacy-title">Camera, audio, and privacy</h2>
    <p>
      Camera permission is required for hand tracking. Video stays on your device
      and is never uploaded. It works on HTTPS in modern desktop and mobile
      browsers.
    </p>
    <p>
      Sound is synthesized live in the browser with Web Audio. On phones, tap once
      inside the app to unlock audio. If the camera is blocked or unavailable, use
      Demo Mode to drag strings with a mouse or touch.
    </p>
  </div>
</section>

<footer class="colophon" aria-label="Colophon">
  <div class="section">
    <hr />
    <p>
      Built with MediaPipe Hand Landmarker, Web Audio, Canvas 2D, and Vite.
      <a href="https://github.com/MuhammadAsharKhan/holoharp" target="_blank" rel="noopener noreferrer">Source on GitHub</a>.
    </p>
  </div>
</footer>
`
