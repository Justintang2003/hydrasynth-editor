// Live audio waveform feed for the OSCILLOSCOPE card.
// The companion Hydrasynth_Scope Max for Live audio effect (place it after the instrument on
// the track) serves the track's audio on ws://127.0.0.1:39888/scope (39888..39892). Here we
// probe those ports, keep the latest frame and let the card subscribe to it.

export interface ScopeState {
  connected: boolean
  frame: number[]
  seq: number
}

const PORTS = [39888, 39889, 39890, 39891, 39892]
const RETRY_MS = 2000

let state: ScopeState = { connected: false, frame: [], seq: 0 }
const listeners = new Set<() => void>()
let socket: WebSocket | null = null
let started = false
let portIdx = 0
let retryTimer: number | null = null

function emit(next: Partial<ScopeState>) {
  state = { ...state, ...next, seq: state.seq + 1 }
  for (const l of listeners) l()
}

function scheduleRetry() {
  if (retryTimer !== null) return
  retryTimer = window.setTimeout(() => {
    retryTimer = null
    connect()
  }, RETRY_MS)
}

function connect() {
  if (socket || typeof WebSocket === 'undefined') return
  const port = PORTS[portIdx % PORTS.length]
  let sock: WebSocket
  try {
    sock = new WebSocket(`ws://127.0.0.1:${port}/scope`)
  } catch {
    portIdx++
    scheduleRetry()
    return
  }
  socket = sock
  sock.onopen = () => {
    if (socket !== sock) return
    if (!state.connected) emit({ connected: true })
    else emit({})
  }
  sock.onmessage = (ev) => {
    if (socket !== sock) return
    try {
      const m = JSON.parse(String(ev.data))
      if (m && m.type === 'scope' && Array.isArray(m.samples) && m.samples.length) {
        emit({ connected: true, frame: m.samples as number[] })
      }
    } catch {
      // ignore malformed frames
    }
  }
  sock.onerror = () => {
    try {
      sock.close()
    } catch {
      /* ignore */
    }
  }
  sock.onclose = () => {
    if (socket !== sock) return
    socket = null
    portIdx++
    if (state.connected) emit({ connected: false })
    scheduleRetry()
  }
}

export function subscribeScope(listener: () => void): () => void {
  listeners.add(listener)
  if (!started) {
    started = true
    connect()
  }
  return () => {
    listeners.delete(listener)
  }
}

export const getScope = () => state
