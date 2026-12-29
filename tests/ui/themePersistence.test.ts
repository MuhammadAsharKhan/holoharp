import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { loadTheme, saveTheme, cycleTheme, themeColors, THEMES, type Theme } from '../../src/ui/theme'

// Mock localStorage (Node environment does not provide it).
const store: Record<string, string> = {}
const localStorageMock = {
  getItem: (key: string): string | null => (key in store ? store[key] ?? null : null),
  setItem: (key: string, value: string): void => {
    store[key] = value
  },
  removeItem: (key: string): void => {
    delete store[key]
  },
  clear: (): void => {
    Object.keys(store).forEach((key) => delete store[key])
  },
}

function installLocalStorage(): void {
  // @ts-expect-error mocking browser global
  globalThis.localStorage = localStorageMock
}

function uninstallLocalStorage(): void {
  delete (globalThis as any).localStorage
  Object.keys(store).forEach((key) => delete store[key])
}

describe('Theme persistence (Phase 5/6)', () => {
  beforeEach(() => {
    uninstallLocalStorage()
    installLocalStorage()
  })

  afterEach(() => {
    uninstallLocalStorage()
  })

  it('defaults to cyan when nothing is stored', () => {
    expect(loadTheme()).toBe('cyan')
  })

  it('loads a stored theme', () => {
    saveTheme('amber')
    expect(loadTheme()).toBe('amber')
  })

  it('ignores invalid stored values and falls back to cyan', () => {
    localStorageMock.setItem('holoharp:theme', 'neon')
    expect(loadTheme()).toBe('cyan')
  })

  it('cycles through all themes and wraps', () => {
    saveTheme('cyan')
    expect(cycleTheme(loadTheme())).toBe('amber')
    expect(cycleTheme('amber')).toBe('violet')
    expect(cycleTheme('violet')).toBe('cyan')
  })

  it('themeColors returns the right palette per theme', () => {
    expect(themeColors('cyan').accent).toBe('#67e8f9')
    expect(themeColors('amber').accent).toBe('#fbbf24')
    expect(themeColors('violet').accent).toBe('#c084fc')
  })

  it('THEMES contains exactly the three themes', () => {
    expect(THEMES).toEqual(['cyan', 'amber', 'violet'] as Theme[])
  })
})
