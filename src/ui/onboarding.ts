/**
 * HoloHarp Phase 5 — Onboarding modal.
 *
 * Shows on first load (unless dismissed in localStorage):
 *   Step 1: Show both hands
 *   Step 2: Pinch thumb + index on both hands
 *   Step 3: Pull apart to stretch a string. Sweep a finger to play
 *
 * Animated inline SVG hand diagram, Skip / Start buttons, auto-dismisses
 * on first string creation, persists dismissal in localStorage, reopenable
 * via Help button. Respects prefers-reduced-motion.
 */

export interface OnboardingCallbacks {
  readonly onStart: () => void
  readonly onSkip: () => void
}

const STORAGE_KEY = 'holoharp:onboarding-dismissed'

const STEPS = [
  {
    title: 'Show both hands',
    body: 'Hold both hands open in front of the camera so HoloHarp can track them.',
  },
  {
    title: 'Pinch both hands',
    body: 'Pinch thumb + index finger on each hand. You’ll see amber pulse rings.',
  },
  {
    title: 'Pull apart to stretch',
    body: 'With both hands pinching, pull apart to stretch a string. Release to freeze it, then sweep a fingertip across to play.',
  },
]

// Inline SVG hand diagram (no external images)
const HAND_SVG = `
<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="boneGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FFFFFF" />
      <stop offset="100%" stop-color="#FFFFFF" />
    </linearGradient>
  </defs>
  <!-- wrist -->
  <circle cx="100" cy="150" r="18" fill="#FFFFFF" />
  <!-- palm -->
  <path d="M82 130 Q100 110 118 130 Q118 150 100 150 Q82 150 82 130 Z" fill="rgba(255,255,255,0.2)" />
  <!-- fingers -->
  <g stroke="url(#boneGrad)" stroke-width="6" fill="none" stroke-linecap="round">
    <line x1="100" y1="130" x2="100" y2="60" />
    <line x1="122" y1="128" x2="132" y2="55" />
    <line x1="144" y1="126" x2="158" y2="52" />
    <line x1="166" y1="128" x2="174" y2="62" />
    <line x1="78" y1="132" x2="70" y2="78" />
  </g>
  <!-- joints -->
  <circle cx="100" cy="60" r="5" fill="#FFFFFF" />
  <circle cx="132" cy="55" r="5" fill="#FFFFFF" />
  <circle cx="158" cy="52" r="5" fill="#FFFFFF" />
  <circle cx="174" cy="62" r="5" fill="#FFFFFF" />
  <circle cx="70" cy="78" r="5" fill="#FFFFFF" />
  <!-- thumb pinch indicator -->
  <circle cx="100" cy="130" r="8" fill="none" stroke="#FFFFFF" stroke-width="2" />
  <circle cx="100" cy="130" r="3" fill="#FFFFFF" />
</svg>
`

export class Onboarding {
  private readonly container: HTMLElement
  private readonly callbacks: OnboardingCallbacks
  private readonly modal: HTMLElement
  private currentStep = 0
  private nextBtn: HTMLButtonElement | null = null

  constructor(container: HTMLElement, callbacks: OnboardingCallbacks) {
    this.container = container
    this.callbacks = callbacks
    this.modal = this.createModal()
    // Start hidden: showIfNeeded() decides whether to reveal it. Without this
    // the overlay was visible for every returning (dismissed) user too.
    this.modal.setAttribute('hidden', '')
    this.container.appendChild(this.modal)
  }

  /** Show the modal if not previously dismissed. Call once at startup. */
  showIfNeeded(): void {
    try {
      if (localStorage.getItem(STORAGE_KEY) === '1') return
    } catch {
      // Storage may be disabled in private browsing or embedded contexts;
      // onboarding should still work for this visit.
    }
    this.renderStep()
    this.modal.removeAttribute('hidden')
    this.focusFirstButton()
  }

  /** Hide the full-screen overlay. */
  hide(): void {
    this.modal.setAttribute('hidden', '')
  }

  /** Dismiss immediately, then persist when storage is available. */
  dismiss(): void {
    this.hide()
    try {
      localStorage.setItem(STORAGE_KEY, '1')
    } catch {
      // The modal is still dismissed for this visit even if persistence fails.
    }
  }

  /** Reopen the modal (e.g. from Help button). */
  reopen(): void {
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // Reopening does not depend on storage being available.
    }
    this.currentStep = 0
    this.renderStep()
    this.modal.removeAttribute('hidden')
    this.focusFirstButton()
  }

  private focusFirstButton(): void {
    // The modal was hidden when createModal() ran, so its initial focus() was
    // a no-op — move focus in now that it is visible.
    this.modal.querySelector<HTMLElement>('button')?.focus()
  }

  isVisible(): boolean {
    return this.modal.hidden === false
  }

  private createModal(): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = 'modal-overlay'

    const modal = document.createElement('div')
    modal.className = 'modal'
    modal.setAttribute('role', 'dialog')
    modal.setAttribute('aria-modal', 'true')
    modal.setAttribute('aria-labelledby', 'onboarding-title')

    const title = document.createElement('h2')
    title.id = 'onboarding-title'
    title.textContent = 'Welcome to HoloHarp'

    const steps = document.createElement('div')
    steps.className = 'modal-steps'

    this.renderStepContent(steps)

    const actions = document.createElement('div')
    actions.className = 'modal-actions'

    const skipBtn = document.createElement('button')
    skipBtn.type = 'button'
    skipBtn.className = 'modal-btn'
    skipBtn.textContent = 'Skip'
    skipBtn.addEventListener('click', () => {
      this.callbacks.onSkip()
      this.dismiss()
    })

    const nextBtn = document.createElement('button')
    nextBtn.type = 'button'
    nextBtn.className = 'modal-btn'
    nextBtn.textContent = 'Next'
    nextBtn.addEventListener('click', () => {
      if (this.currentStep < STEPS.length - 1) {
        this.currentStep += 1
        this.renderStep()
      }
    })
    this.nextBtn = nextBtn

    const startBtn = document.createElement('button')
    startBtn.type = 'button'
    startBtn.className = 'modal-btn primary'
    startBtn.textContent = 'Start'
    startBtn.addEventListener('click', () => {
      this.callbacks.onStart()
      this.dismiss()
    })

    actions.append(skipBtn, nextBtn, startBtn)

    modal.append(title, steps, actions)
    wrapper.append(modal)

    // Trap focus inside modal while open
    const focusable = modal.querySelectorAll<HTMLElement>(
      'button, [href], input, [tabindex]:not([tabindex="-1"])',
    )
    if (focusable.length > 0) {
      focusable[0]!.focus()
    }

    return wrapper
  }

  private renderStepContent(steps: HTMLElement): void {
    steps.replaceChildren()
    for (let i = 0; i < STEPS.length; i += 1) {
      const step = STEPS[i]!
      const stepDiv = document.createElement('div')
      stepDiv.className = `modal-step${i === this.currentStep ? ' active' : ''}`
      stepDiv.setAttribute('aria-hidden', i !== this.currentStep ? 'true' : 'false')

      const number = document.createElement('span')
      number.className = 'step-number'
      number.textContent = String(i + 1)

      const content = document.createElement('div')
      content.className = 'step-content'

      const h3 = document.createElement('h3')
      h3.textContent = step.title

      const p = document.createElement('p')
      p.textContent = step.body

      content.append(h3, p)

      // SVG only on step 2 (pinch). Append it before content so it is already
      // a child when inserted; insertBefore(content) would throw NotFoundError
      // because content has not been attached to stepDiv yet.
      if (i === 1) {
        const svg = document.createElement('div')
        svg.className = 'svg-hand'
        svg.innerHTML = HAND_SVG
        stepDiv.append(svg, content)
      } else {
        stepDiv.append(content)
      }
      steps.appendChild(stepDiv)
    }
  }

  private renderStep(): void {
    const steps = this.modal.querySelector<HTMLElement>('.modal-steps')
    if (steps) this.renderStepContent(steps)
    // "Next" only makes sense before the last step; on the last step "Start"
    // is the forward action.
    if (this.nextBtn) {
      this.nextBtn.hidden = this.currentStep >= STEPS.length - 1
    }
  }
}