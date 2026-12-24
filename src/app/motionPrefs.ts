import { useSyncExternalStore } from 'react'

export interface MotionPrefs {
  enabled: boolean
  envLfoDots: boolean
  liveValues: boolean
  modMarkers: boolean
  matrixLive: boolean
  filterLive: boolean
  sourceDots: boolean
  cableLive: boolean
  hoverGlow: boolean
  uiTransitions: boolean
  dragIndicator: boolean
  cableFlow: boolean
  cableNodes: boolean
  cableFocus: boolean
  followSystem: boolean
}

export type MotionKey = Exclude<keyof MotionPrefs, 'enabled' | 'followSystem'>

export interface MotionState {
  prefs: MotionPrefs
  systemReduce: boolean
}

const KEY = 'hydrasynth-editor.viewMotion.v2'
const OLD_KEY = 'hydrasynth-editor.viewMotion.v1'

const DEFAULTS: MotionPrefs = {
  enabled: true,
  envLfoDots: true,
  liveValues: true,
  modMarkers: true,
  matrixLive: true,
  filterLive: true,
  sourceDots: true,
  cableLive: true,
  hoverGlow: true,
  uiTransitions: true,
  dragIndicator: true,
  cableFlow: true,
  cableNodes: true,
  cableFocus: true,
  followSystem: true,
}

function loadPrefs(): MotionPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Record<string, unknown>> | null
    if (raw && typeof raw === 'object') {
      const out = { ...DEFAULTS }
      for (const k of Object.keys(DEFAULTS) as (keyof MotionPrefs)[]) {
        if (typeof raw[k] === 'boolean') out[k] = raw[k] as boolean
      }
      return out
    }
    // Migrate the previous v1 shape into the new live-data / UI-effects categories.
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? 'null') as Partial<Record<string, unknown>> | null
    if (old && typeof old === 'object') {
      const out = { ...DEFAULTS }
      const map: Record<string, keyof MotionPrefs> = {
        enabled: 'enabled',
        liveDots: 'envLfoDots',
        valueHighlight: 'liveValues',
        modPulse: 'modMarkers',
        hoverGlow: 'hoverGlow',
        uiTransitions: 'uiTransitions',
        cableFlow: 'cableFlow',
        cableNodes: 'cableNodes',
        cableFocus: 'cableFocus',
        followSystem: 'followSystem',
      }
      for (const [from, to] of Object.entries(map)) {
        if (typeof old[from] === 'boolean') out[to] = old[from] as boolean
      }
      return out
    }
  } catch {
    /* storage unavailable */
  }
  return DEFAULTS
}

function systemPrefersReduce(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

let state: MotionState = { prefs: loadPrefs(), systemReduce: systemPrefersReduce() }
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
  mq.addEventListener?.('change', () => {
    state = { ...state, systemReduce: mq.matches }
    emit()
  })
}

export function subscribeMotion(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function getMotionState(): MotionState {
  return state
}
export function useMotionState(): MotionState {
  return useSyncExternalStore(subscribeMotion, getMotionState, getMotionState)
}

/** Master motion enabled (also accounts for system reduce-motion when following it). */
export function isMotionMasterOn(s: MotionState): boolean {
  return s.prefs.enabled && !(s.prefs.followSystem && s.systemReduce)
}

/** Whether a specific visual-motion category is active right now. */
export function isMotionActive(s: MotionState, key: MotionKey): boolean {
  return isMotionMasterOn(s) && s.prefs[key]
}

function persist(next: MotionPrefs) {
  state = { ...state, prefs: next }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* view preference only */
  }
  emit()
}

export function updateMotionPref(key: keyof MotionPrefs, value: boolean) {
  persist({ ...state.prefs, [key]: value })
}
export function setAllMotionOff() {
  persist({ ...DEFAULTS, enabled: false })
}
export function resetMotionPrefs() {
  persist({ ...DEFAULTS })
}

export function motionClasses(s: MotionState): string {
  const p = s.prefs
  const masterOn = isMotionMasterOn(s)
  const out: string[] = []
  if (!masterOn) out.push('fx-off')
  else {
    if (!p.envLfoDots) out.push('fx-no-env-dots')
    if (!p.liveValues) out.push('fx-no-live-values')
    if (!p.modMarkers) out.push('fx-no-mod-markers')
    if (!p.matrixLive) out.push('fx-no-matrix-live')
    if (!p.filterLive) out.push('fx-no-filter-live')
    if (!p.sourceDots) out.push('fx-no-source-dots')
    if (!p.cableLive) out.push('fx-no-cable-live')
    if (!p.hoverGlow) out.push('fx-no-hover')
    if (!p.uiTransitions) out.push('fx-no-ui-motion')
    if (!p.dragIndicator) out.push('fx-no-drag-indicator')
    if (!p.cableFlow) out.push('fx-no-cable-flow')
    if (!p.cableNodes) out.push('fx-no-cable-nodes')
    if (!p.cableFocus) out.push('fx-no-cable-focus')
  }
  if (!p.followSystem) out.push('fx-force-motion')
  return out.join(' ')
}
