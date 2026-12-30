// HoloHarp — ambient hero preview (landing page).
//
// Lightweight canvas animation: 3–5 soft glowing vertical/diagonal strings
// gently pulsing, faint particle drift, subtle mouse/pointer hover reaction.
// No webcam, no MediaPipe, no AudioContext — runs purely on the landing page.
//
// Caps CPU via requestAnimationFrame and respects prefers-reduced-motion
// (pauses animation when reduced motion is requested).

export interface StringSpec {
  x: number // canvas x (px)
  y: number // top y (px)
  length: number // string length (px)
  angle: number // radians from vertical (0 = straight down)
  hue: number // base hue for glow color
  pulseSpeed: number
  pulseOffset: number
}

export interface AmbientPreviewOptions {
  canvas: HTMLCanvasElement
  width?: number
  height?: number
}

const PARTICLE_COUNT = 24
const STRING_COUNT = 4
const DPR_CAP = 2

/** Convert HSL to CSS string. */
function hsl(h: number, s: number, l: number): string {
  return `hsl(${h}, ${s}%, ${l}%)`
}

/** Build the ambient preview animation. */
export class AmbientPreview {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private width = 0
  private height = 0
  private dpr = 1
  private strings: StringSpec[] = []
  private particles: Array<{ x: number; y: number; vx: number; vy: number; life: number; maxLife: number }> = []
  private mouseX = -1000
  private mouseY = -1000
  private time = 0
  private reducedMotion = false
  // Per-instance loop state (was module-level — a second preview instance
  // would have shared/cancelled the first one's animation frame).
  private rafId = 0
  private running = false

  constructor({ canvas, width, height }: AmbientPreviewOptions) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('AmbientPreview: Canvas 2D context is not available.')
    }
    this.ctx = ctx
    this.width = width ?? canvas.clientWidth
    this.height = height ?? canvas.clientHeight
    this.resize()
    this.buildStrings()
    this.buildParticles()
  }

  private resize(): void {
    const rawDpr = Math.max(1, window.devicePixelRatio || 1)
    this.dpr = Math.min(rawDpr, DPR_CAP)
    this.canvas.width = Math.max(1, Math.round(this.width * this.dpr))
    this.canvas.height = Math.max(1, Math.round(this.height * this.dpr))
    // setTransform (not scale) — scale() accumulates on every resize and would
    // progressively shrink/distort the drawing after each setSize call.
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
  }

  private buildStrings(): void {
    this.strings = []
    const step = this.width / (STRING_COUNT + 1)
    for (let i = 0; i < STRING_COUNT; i += 1) {
      const x = step * (i + 1)
      this.strings.push({
        x,
        y: 0,
        length: this.height * (0.55 + 0.3 * Math.sin(i)),
        angle: (0.05 + 0.03 * i) * (i % 2 === 0 ? 1 : -1),
        hue: 20 + i * 25, // warm muted: terracotta -> amber -> ochre range
        pulseSpeed: 0.8 + 0.4 * Math.sin(i),
        pulseOffset: i * 1.5,
      })
    }
  }

  private buildParticles(): void {
    this.particles = []
    for (let i = 0; i < PARTICLE_COUNT; i += 1) {
      this.particles.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        vx: (Math.random() - 0.5) * 0.5,
        vy: (Math.random() - 0.5) * 0.5,
        life: Math.random() * 2,
        maxLife: 1 + Math.random() * 2,
      })
    }
  }

  private drawString(spec: StringSpec, t: number): void {
    const { ctx } = this
    const pulse = 0.6 + 0.4 * Math.sin(t * spec.pulseSpeed + spec.pulseOffset)
    const alpha = 0.15 + 0.25 * pulse
    const glowAlpha = 0.1 + 0.15 * pulse

    ctx.save()
    // Glow
    ctx.strokeStyle = hsl(spec.hue, 90, 60)
    ctx.globalAlpha = glowAlpha
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(spec.x, spec.y)
    ctx.lineTo(
      spec.x + Math.sin(spec.angle) * spec.length,
      spec.y + spec.length,
    )
    ctx.stroke()

    // Core
    ctx.globalAlpha = alpha
    ctx.strokeStyle = hsl(spec.hue, 90, 70)
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(spec.x, spec.y)
    ctx.lineTo(
      spec.x + Math.sin(spec.angle) * spec.length,
      spec.y + spec.length,
    )
    ctx.stroke()

    // Orbs at ends
    ctx.fillStyle = hsl(spec.hue, 90, 60)
    ctx.globalAlpha = alpha
    ctx.beginPath()
    ctx.arc(spec.x, spec.y, 3, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(
      spec.x + Math.sin(spec.angle) * spec.length,
      spec.y + spec.length,
      3,
      0,
      Math.PI * 2,
    )
    ctx.fill()
    ctx.restore()
  }

  private drawParticles(t: number): void {
    const { ctx } = this
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const p of this.particles) {
      const lifeRatio = p.life / p.maxLife
      const alpha = 0.05 + 0.1 * lifeRatio
      ctx.fillStyle = hsl(35, 60, 55)
      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.arc(p.x, p.y, 1.5, 0, Math.PI * 2)
      ctx.fill()

      p.x += p.vx
      p.y += p.vy
      p.life -= 0.016

      // Mouse repulsion (subtle)
      const dx = p.x - this.mouseX
      const dy = p.y - this.mouseY
      const dist = Math.hypot(dx, dy)
      if (dist < 120 && dist > 0) {
        const force = (120 - dist) / 120
        p.x += (dx / dist) * force * 0.4
        p.y += (dy / dist) * force * 0.4
      }

      if (p.life <= 0 || p.x < 0 || p.x > this.width || p.y < 0 || p.y > this.height) {
        p.x = Math.random() * this.width
        p.y = Math.random() * this.height
        p.life = p.maxLife
        p.vx = (Math.random() - 0.5) * 0.5
        p.vy = (Math.random() - 0.5) * 0.5
      }
    }
    ctx.restore()
  }

  private render(t: number): void {
    const { ctx, width, height } = this
    this.time = t

    ctx.clearRect(0, 0, width, height)

    for (const spec of this.strings) {
      this.drawString(spec, t)
    }

    this.drawParticles(t)

    if (this.running) {
      this.rafId = requestAnimationFrame((next) => this.render(next))
    }
  }

  /** Start the animation loop. */
  start(): void {
    if (this.running) return
    this.running = true
    this.rafId = requestAnimationFrame((next) => this.render(next))
  }

  /** Pause the animation (e.g. when tab hidden or reduced motion). */
  pause(): void {
    this.running = false
    if (this.rafId !== 0) {
      cancelAnimationFrame(this.rafId)
      this.rafId = 0
    }
  }

  /** Update pointer position for subtle repulsion. */
  setPointer(x: number, y: number): void {
    this.mouseX = x
    this.mouseY = y
  }

  /** Handle resize. */
  setSize(width: number, height: number): void {
    if (width === this.width && height === this.height) return
    this.width = width
    this.height = height
    this.resize()
    this.buildStrings()
    this.buildParticles()
  }

  /** Release resources. */
  dispose(): void {
    this.pause()
  }

  /** Whether reduced motion is active. */
  static prefersReducedMotion(): boolean {
    if (typeof window === 'undefined') return false
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }
}
