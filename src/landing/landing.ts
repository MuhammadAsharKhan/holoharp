// HoloHarp — Landing Page module.
//
// Renders the landing page (hero, interactive manual, controls grid, features,
// troubleshooting, footer) into a container element. Manages the ambient canvas
// preview and wires up "Launch Instrument" / "Try Demo Mode" / "Read Manual"
// buttons.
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
  /** User clicked "Launch Instrument" — host should start camera + audio + app. */
  onLaunch: () => void
  /** User clicked "Try Demo Mode" — host should start app in demo mode (no camera). */
  onDemoMode: () => void
}

export class Landing {
  private readonly container: HTMLElement
  private readonly callbacks: LandingCallbacks
  private ambient: AmbientPreview | null = null
  private previewCanvas: HTMLCanvasElement | null = null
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
    this.container.innerHTML = ''
    this.mounted = false
  }

  private wireButtons(): void {
    const launchBtn = this.container.querySelector<HTMLButtonElement>('[data-action="launch"]')
    const demoBtn = this.container.querySelector<HTMLButtonElement>('[data-action="demo"]')
    const manualLink = this.container.querySelector<HTMLAnchorElement>('[data-action="manual"]')

    launchBtn?.addEventListener('click', (e) => {
      e.preventDefault()
      this.callbacks.onLaunch()
    })

    demoBtn?.addEventListener('click', (e) => {
      e.preventDefault()
      this.callbacks.onDemoMode()
    })

    manualLink?.addEventListener('click', (e) => {
      e.preventDefault()
      manualLink.scrollIntoView({ behavior: 'smooth', block: 'start' })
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
      this.ambient = new AmbientPreview({
        canvas: this.previewCanvas,
        width: this.previewCanvas.clientWidth,
        height: this.previewCanvas.clientHeight,
      })
      this.ambient.start()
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
    ;(this.previewCanvas as HTMLCanvasElement & { _lpCleanup?: () => void })._lpCleanup = () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('resize', setSize)
      this.previewCanvas?.removeEventListener('pointermove', onPointer)
    }

    setSize()
  }

  private startAmbient(): void {
    if (this.ambient && this.previewCanvas && !document.hidden) {
      this.ambient.start()
    }
  }

  private stopAmbient(): void {
    this.ambient?.pause()
  }
}

/** Landing page HTML — all sections (hero, manual, controls, features, trouble, footer). */
const LANDING_HTML = `
<nav class="top-nav" aria-label="Main navigation">
  <a href="#" class="nav-brand" aria-label="HoloHarp home">
    <span class="nav-mark" aria-hidden="true">H</span>
    <span>HoloHarp</span>
  </a>
  <div class="nav-links">
    <a href="#manual" data-action="manual">Manual</a>
    <a href="#controls">Controls</a>
  </div>
</nav>

<header class="hero" id="home" aria-label="Hero section">
  <div class="hero-bg"></div>
  <canvas id="ambient-preview" aria-label="Ambient string field preview" role="img" aria-label="Soft glowing strings gently pulsing — decorative"></canvas>
  <div class="hero-glow" aria-hidden="true"></div>

  <div class="hero-content">
    <div class="hero-eyebrow">
      <span class="status-dot" aria-hidden="true"></span>
      <span>On-device tracking · 21 landmarks / hand · 24-note scale · Zero audio samples</span>
    </div>

    <h1>HoloHarp — <span class="accent">Play Strings in Mid-Air</span></h1>

    <p class="lead">
      A real-time spatial laser harp in your browser. Track your hands on-device,
      stretch glowing strings between your fingertips, and pluck synthesized
      Karplus-Strong notes — no samples, no backend, nothing uploaded.
    </p>

    <div class="cta-group">
      <button type="button" class="btn btn-primary" data-action="launch">
        <span aria-hidden="true">▶</span> Launch Instrument
      </button>
      <button type="button" class="btn btn-secondary" data-action="demo">
        <span aria-hidden="true">⌨</span> Try Demo Mode
      </button>
    </div>

    <p style="font-size:11px;color:#4b5a7a;margin:24px 0 0;">
      Camera runs 100% on-device. Video never leaves your browser. Works best in
      Chrome/Edge over HTTPS or localhost.
    </p>

    <div class="status-pills">
      <div class="pill"><span>On-device tracking</span> <b>MediaPipe</b></div>
      <div class="pill"><span>21 landmarks / hand</span> <b>GPU → CPU fallback</b></div>
      <div class="pill"><span>24-note scale</span> <b>C2 → G6</b></div>
      <div class="pill"><span>Audio</span> <b>Zero samples</b></div>
    </div>
  </div>
</header>

<section class="manual" id="manual" aria-labelledby="manual-title">
  <div class="section-header">
    <span class="eyebrow">How to play</span>
    <h2 id="manual-title">Interactive Manual</h2>
    <p>Pinch both hands to stretch a string, release to freeze it, sweep a fingertip to pluck.</p>
  </div>

  <div class="manual-grid">
    <article class="manual-step">
      <div class="step-number">1</div>
      <h3 class="step-title">Allow camera & sound</h3>
      <p class="step-body">Click <b>Launch Instrument</b> and grant camera permission. On phones, tap once to unlock audio. Keep your hands well lit.</p>
      <div class="step-diagram" aria-label="Diagram: hand in front of camera with permission prompt">
        <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">
          <rect x="10" y="10" width="80" height="80" rx="10" fill="none" stroke="#334155" stroke-width="2"/>
          <circle cx="50" cy="30" r="14" fill="#67e8f9" opacity="0.9"/>
          <path d="M 20 70 Q 50 30 80 70" fill="none" stroke="#a78bfa" stroke-width="2" stroke-linecap="round"/>
          <circle cx="35" cy="65" r="5" fill="#fbbf24" opacity="0.9"/>
          <circle cx="65" cy="65" r="5" fill="#fbbf24" opacity="0.9"/>
        </svg>
      </div>
    </article>

    <article class="manual-step">
      <div class="step-number">2</div>
      <h3 class="step-title">Show both hands</h3>
      <p class="step-body">Hold both hands inside the frame, palms facing the camera. MediaPipe tracks <b>21 points per hand</b> on-device.</p>
      <div class="step-diagram" aria-label="Diagram: two open hands">
        <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">
          <rect x="15" y="25" width="30" height="50" rx="6" fill="none" stroke="#67e8f9" stroke-width="2"/>
          <rect x="55" y="25" width="30" height="50" rx="6" fill="none" stroke="#67e8f9" stroke-width="2"/>
          <circle cx="30" cy="50" r="4" fill="#67e8f9"/>
          <circle cx="70" cy="50" r="4" fill="#67e8f9"/>
        </svg>
      </div>
    </article>

    <article class="manual-step">
      <div class="step-number">3</div>
      <h3 class="step-title">Pinch both hands</h3>
      <p class="step-body">Touch thumb + index fingertip together on <b>both hands</b> at the same time. A dashed amber preview string appears.</p>
      <div class="step-diagram" aria-label="Diagram: pinch gesture">
        <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">
          <line x1="25" y1="50" x2="40" y2="30" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/>
          <line x1="40" y1="30" x2="45" y2="35" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/>
          <line x1="75" y1="50" x2="60" y2="30" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/>
          <line x1="60" y1="30" x2="55" y2="35" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/>
          <line x1="42" y1="32" x2="58" y2="32" stroke="#67e8f9" stroke-width="2" stroke-dasharray="4 4"/>
          <circle cx="40" cy="30" r="3" fill="#fbbf24"/>
          <circle cx="60" cy="30" r="3" fill="#fbbf24"/>
        </svg>
      </div>
    </article>

    <article class="manual-step">
      <div class="step-number">4</div>
      <h3 class="step-title">Pull apart to stretch</h3>
      <p class="step-body">Pull your hands apart. String length picks the note: <b>longer = lower</b>. 24 notes across C, D, Eb, G, Ab (C2 to G6).</p>
      <div class="step-diagram" aria-label="Diagram: stretched string">
        <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">
          <line x1="30" y1="30" x2="70" y2="70" stroke="#c084fc" stroke-width="3" stroke-linecap="round"/>
          <circle cx="30" cy="30" r="5" fill="#c084fc"/>
          <circle cx="70" cy="70" r="5" fill="#c084fc"/>
          <path d="M 20 85 Q 50 15 80 85" fill="none" stroke="#334155" stroke-width="1" opacity="0.4"/>
        </svg>
      </div>
    </article>

    <article class="manual-step">
      <div class="step-number">5</div>
      <h3 class="step-title">Release to freeze</h3>
      <p class="step-body">Open either pinch to lock the glowing string in space. It stays suspended until you clear or undo it.</p>
      <div class="step-diagram" aria-label="Diagram: frozen solid string">
        <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">
          <line x1="25" y1="35" x2="75" y2="65" stroke="#67e8f9" stroke-width="4" stroke-linecap="round"/>
          <circle cx="25" cy="35" r="6" fill="#67e8f9" opacity="0.9"/>
          <circle cx="75" cy="65" r="6" fill="#67e8f9" opacity="0.9"/>
          <circle cx="50" cy="50" r="3" fill="#fff"/>
        </svg>
      </div>
    </article>

    <article class="manual-step">
      <div class="step-number">6</div>
      <h3 class="step-title">Sweep to pluck</h3>
      <p class="step-body">Move index, middle, or ring fingertip across any fixed string. <b>Faster flick = louder & brighter.</b> Each string has a 220ms cooldown so fast swipes trigger one clean pluck.</p>
      <div class="step-diagram" aria-label="Diagram: fingertip sweeping string with sparks">
        <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">
          <line x1="20" y1="40" x2="80" y2="40" stroke="#67e8f9" stroke-width="3" stroke-linecap="round"/>
          <circle cx="50" cy="40" r="6" fill="#fbbf24" opacity="0.9"/>
          <path d="M 44 34 L 50 40 L 44 46" fill="#fbbf24" opacity="0.9"/>
          <path d="M 56 34 L 50 40 L 56 46" fill="#fbbf24" opacity="0.9"/>
          <circle cx="44" cy="44" r="2" fill="#67e8f9" opacity="0.8"/>
          <circle cx="56" cy="36" r="2" fill="#67e8f9" opacity="0.8"/>
        </svg>
      </div>
    </article>

    <article class="manual-step">
      <div class="step-number">7</div>
      <h3 class="step-title">Manage strings</h3>
      <p class="step-body">Press <b>U</b> to undo the last string, <b>R</b> to clear all strings, or click a note on the 24-note scale strip to preview it.</p>
      <div class="step-diagram" aria-label="Diagram: keyboard shortcuts">
        <svg viewBox="0 0 100 100" focusable="false" aria-hidden="true">
          <rect x="20" y="35" width="60" height="30" rx="5" fill="#0f1a33" stroke="#334155" stroke-width="1"/>
          <rect x="28" y="40" width="8" height="12" rx="2" fill="#a78bfa"/>
          <rect x="42" y="40" width="8" height="12" rx="2" fill="#67e8f9"/>
          <rect x="56" y="40" width="8" height="12" rx="2" fill="#fbbf24"/>
          <text x="50" y="80" font-size="9" fill="#8d98b0" text-anchor="middle">U · R · Space · 1-3 · F</text>
        </svg>
      </div>
    </article>
  </div>

  <div class="gesture-row" aria-label="Gesture flow summary">
    <div class="section-header">
      <span class="eyebrow">Gesture flow</span>
      <h2>From open hands to sound</h2>
    </div>
    <div class="gesture-flow">
      <div class="gesture-stage"><b>Both hands open</b></div>
      <span class="gesture-arrow" aria-hidden="true">→</span>
      <div class="gesture-stage"><b>Pinch both</b></div>
      <span class="gesture-arrow" aria-hidden="true">→</span>
      <div class="gesture-stage"><b>Stretch dashed string</b></div>
      <span class="gesture-arrow" aria-hidden="true">→</span>
      <div class="gesture-stage"><b>Release solid string</b></div>
      <span class="gesture-arrow" aria-hidden="true">→</span>
      <div class="gesture-stage"><b>Sweep fingertip = sparks + sound</b></div>
    </div>
    <canvas id="gesture-canvas" class="gesture-canvas" aria-label="Animated gesture preview — decorative" role="img"></canvas>
  </div>
</section>

<section class="landing-shortcuts" id="controls" aria-labelledby="controls-title">
  <div class="section-header">
    <span class="eyebrow">Keyboard & controls</span>
    <h2 id="controls-title">Controls & Shortcuts</h2>
    <p>Play from the desk or the stage — every action has a key.</p>
  </div>
  <div class="controls-grid">
    <div class="control-item">
      <div class="control-key"><kbd>Space</kbd>Mute / Unmute</div>
      <div class="control-desc">Toggle audio output. HUD shows muted / live (N voices).</div>
    </div>
    <div class="control-item">
      <div class="control-key"><kbd>R</kbd>Clear all</div>
      <div class="control-desc">Remove every frozen string at once.</div>
    </div>
    <div class="control-item">
      <div class="control-key"><kbd>U</kbd>Undo</div>
      <div class="control-desc">Remove the most recently created string.</div>
    </div>
    <div class="control-item">
      <div class="control-key"><kbd>H</kbd>HUD</div>
      <div class="control-desc">Toggle the live tracking / telemetry panel.</div>
    </div>
    <div class="control-item">
      <div class="control-key"><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>Themes</div>
      <div class="control-desc">Cycle Cyan Holo, Amber Synth, Violet Nebula.</div>
    </div>
    <div class="control-item">
      <div class="control-key"><kbd>F</kbd>Fullscreen</div>
      <div class="control-desc">Expand the instrument to fill the screen.</div>
    </div>
    <div class="control-item">
      <div class="control-key">Record</div>
      <div class="control-desc">Capture a WebM clip of canvas + synthesized audio.</div>
    </div>
  </div>
</section>

<section class="features" aria-labelledby="features-title">
  <div class="section-header" style="text-align:center;">
    <span class="eyebrow">Under the hood</span>
    <h2 id="features-title">Features</h2>
    <p>Everything runs in your browser — no server, no samples, no install.</p>
  </div>
  <div class="features-grid">
    <div class="feature-card">
      <div class="feature-icon" aria-hidden="true">👁</div>
      <h3>On-device tracking</h3>
      <p>MediaPipe HandLandmarker, 21 landmarks per hand, GPU → CPU fallback, single mirror coordinate pipeline.</p>
    </div>
    <div class="feature-card">
      <div class="feature-icon" aria-hidden="true">🎵</div>
      <h3>Procedural audio</h3>
      <p>Karplus-Strong plucked-string synthesis with fractional delay, velocity brightness, stereo panning, 16-voice polyphony, procedural reverb + compressor. Zero external samples.</p>
    </div>
    <div class="feature-card">
      <div class="feature-icon" aria-hidden="true">✨</div>
      <h3>Visual engine</h3>
      <p>Canvas 2D cinematic camera grade, tapered glowing hand skeleton, 3-pass energy strings, pluck wobble + sparks + shockwaves, 0.5× bloom pass, 60fps target with adaptive quality.</p>
    </div>
    <div class="feature-card">
      <div class="feature-icon" aria-hidden="true">🔒</div>
      <h3>Privacy-first</h3>
      <p>100% client-side, static Vite build, deployable on Vercel. Webcam video is never uploaded — it never leaves your browser.</p>
    </div>
  </div>
</section>

<section class="troubleshoot" aria-labelledby="trouble-title">
  <div class="section-header">
    <span class="eyebrow">Help</span>
    <h2 id="trouble-title">Troubleshooting & Requirements</h2>
    <p>Common issues and how to fix them.</p>
  </div>
  <div class="trouble-grid">
    <div class="trouble-item">
      <b>Camera blocked?</b>
      <p>Allow camera in browser site settings. On Windows/macOS also check OS privacy camera permissions, and close other apps using the camera.</p>
    </div>
    <div class="trouble-item">
      <b>No sound on phone?</b>
      <p>Tap the screen once (audio unlock gesture). Check silent mode, volume, and the mute button (Space).</p>
    </div>
    <div class="trouble-item">
      <b>Poor tracking?</b>
      <p>Use good front lighting, a plain background, keep both hands fully in frame. Or try Demo Mode to verify audio/visuals without camera.</p>
    </div>
    <div class="trouble-item">
      <b>Browser support?</b>
      <p>Chrome/Edge recommended (desktop & Android). Safari works on recent versions. HTTPS or localhost required for camera access.</p>
    </div>
    <div class="trouble-item">
      <b>Pinch too strict?</b>
      <p>Use the pinch threshold sliders in the app (pinch-off always stays ≥ pinch-on + 0.06).</p>
    </div>
  </div>
</section>

<footer class="footer" aria-label="Footer">
  <div class="footer-links">
    <a href="https://github.com/MuhammadAsharKhan/holoharp" target="_blank" rel="noopener noreferrer">GitHub</a>
    <a href="#manual">Manual</a>
    <a href="#controls">Controls</a>
  </div>
  <p>
    HoloHarp — built with MediaPipe Tasks Vision, Web Audio API, Canvas 2D, Vite + TypeScript.
    <br/>All processing happens locally in your browser.
  </p>
</footer>
`
