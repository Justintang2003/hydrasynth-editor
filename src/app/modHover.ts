// Plain hover relationship state for Overview: which modulation source / destination is under
// the pointer. Dashboard subscribes once and paints `.mod-related-source` / `.mod-related-dest`
// classes; no React re-render of every control is needed.
//
// Highlighting waits the same dwell time as the hover modulation card (550 ms), so both appear
// together and the overview does not flash relation highlights while the pointer crosses it.
export const MOD_HOVER_DELAY_MS = 550

export interface ModHoverState {
  /** Space-separated source tokens (e.g. "matrix:6 matrix:11" or "macro:2"). */
  source: string | null
  /** Destination param key under the pointer. */
  destination: string | null
}

type Timer = ReturnType<typeof setTimeout>

let state: ModHoverState = { source: null, destination: null }
let pendingSource: { tokens: string; timer: Timer } | null = null
let pendingDestination: { key: string; timer: Timer } | null = null
let pulseSource: { tokens: string; timer: Timer } | null = null
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

export const subscribeModHover = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export const getModHover = () => state

function cancelPendingSource() {
  if (!pendingSource) return
  clearTimeout(pendingSource.timer)
  pendingSource = null
}
function cancelPulseSource() {
  if (!pulseSource) return
  clearTimeout(pulseSource.timer)
  pulseSource = null
}
function cancelPendingDestination() {
  if (!pendingDestination) return
  clearTimeout(pendingDestination.timer)
  pendingDestination = null
}

export function setModHoverSource(tokens: string) {
  cancelPendingSource()
  cancelPulseSource()
  if (state.source === tokens) return
  pendingSource = {
    tokens,
    timer: setTimeout(() => {
      pendingSource = null
      if (state.source === tokens) return
      state = { ...state, source: tokens }
      emit()
    }, MOD_HOVER_DELAY_MS),
  }
}
/** Immediately highlight a source (e.g. when a hardware Macro knob is turned) and clear after `holdMs` of inactivity. */
export function pulseModHoverSource(tokens: string, holdMs = 1500) {
  cancelPendingSource()
  cancelPulseSource()
  if (state.source !== tokens) {
    state = { ...state, source: tokens }
    emit()
  }
  pulseSource = {
    tokens,
    timer: setTimeout(() => {
      pulseSource = null
      if (state.source !== tokens) return
      state = { ...state, source: null }
      emit()
    }, holdMs),
  }
}
export function clearModHoverSource(tokens: string) {
  if (pendingSource?.tokens === tokens) cancelPendingSource()
  if (pulseSource?.tokens === tokens) cancelPulseSource()
  if (state.source !== tokens) return
  state = { ...state, source: null }
  emit()
}
export function setModHoverDestination(key: string, immediate = false) {
  cancelPendingDestination()
  if (state.destination === key) return
  if (immediate) {
    state = { ...state, destination: key }
    emit()
    return
  }
  pendingDestination = {
    key,
    timer: setTimeout(() => {
      pendingDestination = null
      if (state.destination === key) return
      state = { ...state, destination: key }
      emit()
    }, MOD_HOVER_DELAY_MS),
  }
}
export function clearModHoverDestination(key: string) {
  if (pendingDestination?.key === key) cancelPendingDestination()
  if (state.destination !== key) return
  state = { ...state, destination: null }
  emit()
}
export function clearModHover() {
  cancelPendingSource()
  cancelPulseSource()
  cancelPendingDestination()
  if (!state.source && !state.destination) return
  state = { source: null, destination: null }
  emit()
}
