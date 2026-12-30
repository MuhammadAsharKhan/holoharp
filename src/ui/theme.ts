/**
 * HoloHarp Phase 5 — Theme logic.
 *
 * Theme tokens live in src/styles/ui.css as CSS variables on html[data-theme].
 * This module holds the pure logic: theme list, color mapping, localStorage
 * persistence, and cycling.
 */

export type Theme = 'cyan' | 'amber' | 'violet'

export const THEMES: readonly Theme[] = ['cyan', 'amber', 'violet']

export interface ThemeColors {
  readonly accent: string
  readonly primary: string
  readonly secondary: string
  readonly pinch: string
  readonly warm: string
  readonly cool: string
}

export const THEME_COLORS: Readonly<Record<Theme, ThemeColors>> = {
  cyan: {
    accent: '#67e8f9',
    primary: '#67e8f9',
    secondary: '#a78bfa',
    pinch: '#fbbf24',
    warm: '#ff9d54',
    cool: '#22d3ee',
  },
  amber: {
    accent: '#fbbf24',
    primary: '#fbbf24',
    secondary: '#fb7185',
    pinch: '#fb7185',
    warm: '#fbbf24',
    cool: '#f59e0b',
  },
  violet: {
    accent: '#c084fc',
    primary: '#c084fc',
    secondary: '#38bdf8',
    pinch: '#c084fc',
    warm: '#c084fc',
    cool: '#a855f7',
  },
}

const STORAGE_KEY = 'holoharp:theme'

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage unavailable (private mode / sandboxed iframe) — theme still
    // applies for this session via the in-memory value.
  }
}

/** Load theme from localStorage, falling back to 'cyan'. */
export function loadTheme(): Theme {
  const stored = safeGet(STORAGE_KEY)
  if (stored === 'cyan' || stored === 'amber' || stored === 'violet') {
    return stored
  }
  return 'cyan'
}

/** Save theme to localStorage. */
export function saveTheme(theme: Theme): void {
  safeSet(STORAGE_KEY, theme)
}

/** Cycle to the next theme in the list. */
export function cycleTheme(current: Theme): Theme {
  const idx = THEMES.indexOf(current)
  return THEMES[(idx + 1) % THEMES.length]!
}

/** Get the color palette for a theme. */
export function themeColors(theme: Theme): ThemeColors {
  return THEME_COLORS[theme]
}