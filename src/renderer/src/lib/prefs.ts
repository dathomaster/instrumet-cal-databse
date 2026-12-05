import { useSyncExternalStore } from 'react'

/**
 * Per-computer display preferences, kept in localStorage (not synced: each
 * technician can set up their own laptop the way they like).
 */
export interface Prefs {
  /** Calibration page: all sections on one page, or one step at a time. */
  calibrationLayout: 'page' | 'steps'
}

const KEY = 'instrumet.prefs'
const DEFAULTS: Prefs = { calibrationLayout: 'page' }
const listeners = new Set<() => void>()
let cache: Prefs | null = null

function read(): Prefs {
  if (cache) return cache
  try {
    cache = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    cache = { ...DEFAULTS }
  }
  return cache!
}

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
  cache = { ...read(), [key]: value }
  localStorage.setItem(KEY, JSON.stringify(cache))
  listeners.forEach((l) => l())
}

export function usePref<K extends keyof Prefs>(key: K): Prefs[K] {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l) },
    () => read()[key]
  )
}
