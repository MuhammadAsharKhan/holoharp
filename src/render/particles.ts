/**
 * Particle system for HoloHarp Phase 4 (sparks on pluck).
 *
 * Fixed-capacity object pool (cap 600) over parallel typed arrays:
 *   - Zero allocations per frame (update and draw only touch preallocated memory).
 *   - Additive (`lighter`) blending for glowing sparks.
 *   - When the pool is full, new spawns are dropped so the cap is a hard limit.
 *   - Particles die when their life expires and their slots are recycled.
 */

export interface ParticleSpawn {
  readonly x: number
  readonly y: number
  readonly vx: number // px/sec
  readonly vy: number // px/sec
  readonly lifeMs: number
  readonly size: number // px
  readonly color: string
}

export class ParticlePool {
  private readonly capacity: number
  private readonly xs: Float64Array
  private readonly ys: Float64Array
  private readonly vx: Float64Array
  private readonly vy: Float64Array
  private readonly lifeMs: Float64Array
  private readonly lifeMaxMs: Float64Array
  private readonly sizes: Float64Array
  private readonly colors: string[]
  private readonly gravities: Float32Array
  private readonly active: Uint8Array
  private activeCount = 0
  private maxParticles: number

  // Gravity pulling sparks downward (px/sec^2).
  private readonly gravity = 450

  constructor(capacity = 600) {
    this.capacity = capacity
    this.maxParticles = capacity
    this.xs = new Float64Array(capacity)
    this.ys = new Float64Array(capacity)
    this.vx = new Float64Array(capacity)
    this.vy = new Float64Array(capacity)
    this.lifeMs = new Float64Array(capacity)
    this.lifeMaxMs = new Float64Array(capacity)
    this.sizes = new Float64Array(capacity)
    this.colors = new Array(capacity)
    this.gravities = new Float32Array(capacity)
    this.active = new Uint8Array(capacity)
  }

  /**
   * Spawn one particle into the first inactive slot.
   * Returns true if spawned, false if the pool is at its hard cap.
   */
  spawn(x: number, y: number, vx: number, vy: number, lifeMs: number, size: number, color: string, gravityScale = 1): boolean {
    if (this.activeCount >= this.maxParticles) return false
    for (let i = 0; i < this.capacity; i += 1) {
      if (this.active[i] === 0) {
        this.xs[i] = x
        this.ys[i] = y
        this.vx[i] = vx
        this.vy[i] = vy
        this.lifeMs[i] = lifeMs
        this.lifeMaxMs[i] = lifeMs
        this.sizes[i] = size
        this.colors[i] = color
        this.gravities[i] = gravityScale
        this.active[i] = 1
        this.activeCount += 1
        return true
      }
    }
    // Pool full: drop this spawn to enforce the hard cap.
    return false
  }

  /** Advance all active particles by dtSeconds. Expired slots are recycled. */
  update(dtSeconds: number): void {
    const dtMs = dtSeconds * 1000
    for (let i = 0; i < this.capacity; i += 1) {
      if (this.active[i] === 0) continue

      const x = this.xs[i]!
      const y = this.ys[i]!
      const vx = this.vx[i]!
      let vy = this.vy[i]!
      let life = this.lifeMs[i]!

      this.xs[i] = x + vx * dtSeconds
      this.ys[i] = y + vy * dtSeconds
      vy += this.gravity * this.gravities[i]! * dtSeconds
      life -= dtMs
      this.vy[i] = vy
      this.lifeMs[i] = life

      if (life <= 0) {
        this.active[i] = 0
        this.activeCount -= 1
      }
    }
  }

  /** Draw all active particles with additive blending. */
  draw(ctx: CanvasRenderingContext2D): void {
    if (this.activeCount === 0) return

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < this.capacity; i += 1) {
      if (this.active[i] === 0) continue

      const alpha = this.lifeMs[i]! / this.lifeMaxMs[i]!
      if (alpha <= 0) continue

      ctx.globalAlpha = alpha
      ctx.fillStyle = this.colors[i]!
      const s = this.sizes[i]!
      const x = this.xs[i]!
      const y = this.ys[i]!
      ctx.fillRect(x - s / 2, y - s / 2, s, s)
    }
    ctx.restore()
  }

  /** Number of currently active particles (never exceeds capacity). */
  get count(): number {
    return this.activeCount
  }

  /** Lower the effective spawn cap below the allocated capacity (perf guard). */
  setMaxParticles(max: number): void {
    this.maxParticles = Math.max(0, Math.min(max, this.capacity))
  }
}
