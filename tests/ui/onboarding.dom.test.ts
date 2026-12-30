// @vitest-environment jsdom
/**
 * Real-DOM tests for the onboarding Skip and Start buttons.
 * These use jsdom's HTML elements and native click events, so the button
 * listeners and hidden attribute are exercised without the fake DOM in
 * onboarding.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Onboarding } from '../../src/ui/onboarding'

const STORAGE_KEY = 'holoharp:onboarding-dismissed'

function setup(): { container: HTMLElement; modal: Onboarding; onStart: ReturnType<typeof vi.fn>; onSkip: ReturnType<typeof vi.fn> } {
  document.body.innerHTML = '<div id="onboarding-root"></div>'
  const container = document.getElementById('onboarding-root')!
  const onStart = vi.fn()
  const onSkip = vi.fn()
  const modal = new Onboarding(container, { onStart, onSkip })
  modal.showIfNeeded()
  return { container, modal, onStart, onSkip }
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll('button')).find(
    (candidate) => candidate.textContent === label,
  )
  expect(button, `button "${label}"`).toBeTruthy()
  return button!
}

describe('Onboarding modal in a real DOM', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('hides the overlay and calls onSkip after a real Skip click', () => {
    const { container, modal, onStart, onSkip } = setup()
    const overlay = container.querySelector<HTMLElement>('.modal-overlay')!
    expect(overlay.hasAttribute('hidden')).toBe(false)

    findButton(container, 'Skip').click()

    expect(onSkip).toHaveBeenCalledTimes(1)
    expect(onStart).not.toHaveBeenCalled()
    expect(overlay.hasAttribute('hidden')).toBe(true)
    expect(modal.isVisible()).toBe(false)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('1')
  })

  it('hides the overlay and calls onStart after a real Start click', () => {
    const { container, modal, onStart, onSkip } = setup()
    const overlay = container.querySelector<HTMLElement>('.modal-overlay')!
    expect(overlay.hasAttribute('hidden')).toBe(false)

    findButton(container, 'Start').click()

    expect(onStart).toHaveBeenCalledTimes(1)
    expect(onSkip).not.toHaveBeenCalled()
    expect(overlay.hasAttribute('hidden')).toBe(true)
    expect(modal.isVisible()).toBe(false)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('1')
  })
})
