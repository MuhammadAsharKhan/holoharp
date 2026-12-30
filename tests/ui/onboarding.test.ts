import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { Onboarding } from '../../src/ui/onboarding'

// ---------------------------------------------------------------------------
// Minimal recursive DOM fakes so Onboarding runs in the node environment.
// ---------------------------------------------------------------------------

type FakeEl = any

const createdButtons: FakeEl[] = []

function makeEl(tag = 'div'): FakeEl {
  const children: FakeEl[] = []
  const listeners: Record<string, Array<(e: any) => void>> = {}
  let inner = ''
  const obj: FakeEl = {
    tag,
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
    setAttribute: vi.fn(function (this: FakeEl, name: string): void {
      if (name === 'hidden') this.hidden = true
    }),
    removeAttribute: vi.fn(function (this: FakeEl, name: string): void {
      if (name === 'hidden') this.hidden = false
    }),
    textContent: '',
    replaceChildren: vi.fn(function (this: FakeEl, ...nodes: FakeEl[]) {
      children.length = 0
      children.push(...nodes)
    }),
    append: vi.fn(function (this: FakeEl, ...nodes: FakeEl[]) {
      children.push(...nodes)
    }),
    appendChild: vi.fn(function (this: FakeEl, node: FakeEl): FakeEl {
      children.push(node)
      return node
    }),
    querySelector: vi.fn(function (this: FakeEl, selector: string): FakeEl | null {
      if (selector.startsWith('.')) {
        const className = selector.slice(1)
        if (String(this.className ?? '').split(/\s+/).includes(className)) return this
      }
      for (const child of children) {
        const found = child.querySelector(selector)
        if (found) return found
      }
      return null
    }),
    querySelectorAll: vi.fn(function (this: FakeEl, selector: string): FakeEl[] {
      const found: FakeEl[] = []
      const visit = (node: FakeEl): void => {
        const classMatch =
          selector.startsWith('.') &&
          String(node.className ?? '').split(/\s+/).includes(selector.slice(1))
        const tagMatch = !selector.startsWith('.') && String(node.tag ?? '').toLowerCase() === selector.toLowerCase()
        if (classMatch || tagMatch) found.push(node)
        for (const child of node.children ?? []) visit(child)
      }
      visit(this)
      return found
    }),
    children,
    focus: vi.fn(),
  }
  if (tag === 'button') createdButtons.push(obj)
  return obj
}

const STORAGE_KEY = 'holoharp:onboarding-dismissed'

function fakeStorage(): Storage {
  const store: Record<string, string> = {}
  return {
    getItem: (k: string): string | null => (k in store ? store[k] ?? null : null),
    setItem: (k: string, v: string): void => {
      store[k] = v
    },
    removeItem: (k: string): void => {
      delete store[k]
    },
    clear: (): void => {
      Object.keys(store).forEach((k) => delete store[k])
    },
    get length(): number {
      return Object.keys(store).length
    },
    key: (_i: number): string | null => null,
  }
}

describe('Onboarding modal', () => {
  let container: FakeEl
  let storage: Storage

  beforeEach((): void => {
    container = makeEl()
    storage = fakeStorage()
    createdButtons.length = 0
    vi.stubGlobal('document', {
      createElement: vi.fn((tag?: string) => makeEl(tag)),
      querySelector: vi.fn(() => null),
      querySelectorAll: vi.fn(() => []),
    } as any)
    vi.stubGlobal('localStorage', storage)
  })

  afterEach((): void => {
    vi.unstubAllGlobals()
  })

  function clickButton(label: string): void {
    const btns = container.querySelectorAll('button')
    const btn = btns.find((b: HTMLElement) => b.textContent === label)
    expect(btn, `button "${label}"`).toBeTruthy()
    btn!.dispatchEvent({ type: 'click', preventDefault: vi.fn() })
  }

  it('shows the modal when not dismissed', () => {
    const modal = new Onboarding(container, { onStart: vi.fn(), onSkip: vi.fn() })
    // The modal starts hidden — dismissed users must not see it flash on load.
    expect(modal.isVisible()).toBe(false)
    modal.showIfNeeded()
    expect(modal.isVisible()).toBe(true)
    expect(storage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('calls onSkip and dismisses the modal when Skip is clicked', () => {
    const onSkip = vi.fn()
    const onStart = vi.fn()
    const modal = new Onboarding(container, { onStart, onSkip })
    modal.showIfNeeded()
    expect(modal.isVisible()).toBe(true)

    clickButton('Skip')

    expect(onSkip).toHaveBeenCalledTimes(1)
    expect(onStart).not.toHaveBeenCalled()
    expect(modal.isVisible()).toBe(false)
    expect(storage.getItem(STORAGE_KEY)).toBe('1')
  })

  it('calls onStart and dismisses the modal when Start is clicked', () => {
    const onStart = vi.fn()
    const onSkip = vi.fn()
    const modal = new Onboarding(container, { onStart, onSkip })

    clickButton('Start')

    expect(onStart).toHaveBeenCalledTimes(1)
    expect(onSkip).not.toHaveBeenCalled()
    expect(modal.isVisible()).toBe(false)
    expect(storage.getItem(STORAGE_KEY)).toBe('1')
  })

  it('still hides the modal when storage throws', () => {
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('QuotaExceeded')
      }),
      setItem: vi.fn(() => {
        throw new Error('QuotaExceeded')
      }),
      removeItem: vi.fn(() => {
        throw new Error('QuotaExceeded')
      }),
    }
    vi.stubGlobal('localStorage', throwingStorage)
    const modal = new Onboarding(container, { onStart: vi.fn(), onSkip: vi.fn() })
    modal.showIfNeeded()
    expect(modal.isVisible()).toBe(true)
    clickButton('Skip')
    expect(modal.isVisible()).toBe(false)
  })
})
