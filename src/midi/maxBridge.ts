import type { MidiTransport } from './transport'
import type { PatchMetaCacheWire } from '../sysex/patchMetaCache'
import { portDisplayName } from './portName'

/** True when served from our local Node-for-Max CoreMIDI WebSocket server (127.0.0.1). */
export function isMaxJweb(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.location.protocol === 'http:' &&
    window.location.hostname === '127.0.0.1' &&
    window.location.port !== '5179'
  )
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim()
  const len = clean.length >> 1
  const out = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    out[i] = parseInt(clean.substr(i * 2, 2), 16)
  }
  return out
}

let ws: WebSocket | null = null
let lastStatus = 'waiting'
let lastPort = ''
const midiListeners = new Set<(message: Uint8Array) => void>()
const statusListeners = new Set<(status: string, port: string) => void>()
/** Messages the 640x169 inline M4L strip (or the node bridge acting for it) sends to the editor. */
export type StripCommand = {
  type: string
  idx?: number
  norm?: number
  dir?: number
  bank?: number
  patch?: number
  force?: number
  reqId?: number
}

export interface StripBankMeta {
  bank: number
  names: string[]
  categories: number[]
}

/** Slot names + categories and scan/connection state sent to node for the native patch menu. */
export interface StripMetaSnapshot {
  connected: boolean
  loading: boolean
  done: number
  total: number
  error: string | null
  current: { bank: number; patch: number; name: string } | null
  banks: StripBankMeta[]
}
const stripListeners = new Set<(msg: StripCommand) => void>()
export type LiveMidiMsg = { kind: 'note' | 'polyat' | 'cc' | 'at' | 'bend'; a: number; b: number }
const liveMidiListeners = new Set<(msg: LiveMidiMsg) => void>()
const tempoListeners = new Set<(bpm: number) => void>()
let lastTempo: number | null = null
const metaCacheListeners = new Set<(data: unknown) => void>()
let pendingMetaCache: PatchMetaCacheWire | null = null
let metaCacheTimer: number | null = null
const exprPrefsListeners = new Set<(data: unknown) => void>()
let pendingExprPrefs: unknown = null
let exprPrefsTimer: number | null = null
let boundOpen = false

function ensureSocket(): WebSocket | null {
  if (!isMaxJweb()) return null
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return ws
  }
  const url = `ws://${window.location.host}/midi`
  const sock = new WebSocket(url)
  sock.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data))
      if (msg.type === 'midi' && typeof msg.hex === 'string') {
        const bytes = hexToBytes(msg.hex)
        if (!bytes.length || bytes[0] >= 0xf8) return
        for (const l of midiListeners) l(bytes)
      } else if (msg.type === 'status') {
        lastStatus = String(msg.status ?? 'waiting')
        lastPort = String(msg.port ?? '')
        for (const l of statusListeners) l(lastStatus, lastPort)
      } else if (
        msg.type === 'strip_set' ||
        msg.type === 'strip_step' ||
        msg.type === 'strip_goto' ||
        msg.type === 'strip_menu_req' ||
        msg.type === 'strip_categories_refresh'
      ) {
        for (const l of stripListeners) l(msg)
      } else if (msg.type === 'live_midi') {
        const kind = String(msg.kind ?? '')
        if (kind === 'note' || kind === 'polyat' || kind === 'cc' || kind === 'at' || kind === 'bend') {
          const ev: LiveMidiMsg = { kind, a: Number(msg.a) || 0, b: Number(msg.b) || 0 }
          for (const l of liveMidiListeners) l(ev)
        }
      } else if (msg.type === 'tempo') {
        const bpm = Number(msg.bpm)
        if (Number.isFinite(bpm) && bpm >= 1 && bpm <= 1000) {
          lastTempo = bpm
          for (const l of tempoListeners) l(bpm)
        }
      } else if (msg.type === 'meta_cache') {
        for (const l of metaCacheListeners) l(msg.data)
      } else if (msg.type === 'expr_prefs') {
        for (const l of exprPrefsListeners) l(msg.data)
      }
    } catch {
      // ignore malformed frames
    }
  }
  sock.onclose = () => {
    if (ws === sock) ws = null
    lastStatus = 'waiting'
    boundOpen = false
    for (const l of statusListeners) l('waiting', '')
  }
  sock.onopen = () => {
    boundOpen = true
    if (metaCacheListeners.size > 0) sendMetaCacheRequest(sock)
    if (pendingMetaCache) flushMetaCache(sock)
    if (exprPrefsListeners.size > 0) sendExprPrefsRequest(sock)
    if (pendingExprPrefs) flushExprPrefs(sock)
  }
  ws = sock
  return sock
}

function sendMetaCacheRequest(sock: WebSocket) {
  const send = () => {
    try { sock.send(JSON.stringify({ type: 'meta_cache_req' })) } catch { /* ignore */ }
  }
  if (sock.readyState === WebSocket.OPEN) send()
  else sock.addEventListener('open', send, { once: true })
}

function flushMetaCache(sock: WebSocket) {
  if (!pendingMetaCache || !sock || sock.readyState !== WebSocket.OPEN) return
  const data = pendingMetaCache
  pendingMetaCache = null
  if (metaCacheTimer !== null) {
    window.clearTimeout(metaCacheTimer)
    metaCacheTimer = null
  }
  try { sock.send(JSON.stringify({ type: 'meta_cache_save', data })) } catch { /* ignore */ }
}

/** Receives the Node bridge's persistent patch metadata cache (names + categories). */
export function onPatchMetaCache(listener: (data: unknown) => void): () => void {
  const sock = ensureSocket()
  metaCacheListeners.add(listener)
  if (sock && sock.readyState === WebSocket.OPEN) sendMetaCacheRequest(sock)
  return () => metaCacheListeners.delete(listener)
}

/** Saves the persistent patch metadata cache through the Node bridge (throttled). */
export function sendPatchMetaCache(data: PatchMetaCacheWire) {
  const sock = ensureSocket()
  if (!sock) return
  pendingMetaCache = data
  if (metaCacheTimer !== null) return
  metaCacheTimer = window.setTimeout(() => {
    metaCacheTimer = null
    const s = ensureSocket()
    if (s) flushMetaCache(s)
  }, 250)
}

function sendExprPrefsRequest(sock: WebSocket) {
  const send = () => {
    try { sock.send(JSON.stringify({ type: 'expr_prefs_req' })) } catch { /* ignore */ }
  }
  if (sock.readyState === WebSocket.OPEN) send()
  else sock.addEventListener('open', send, { once: true })
}

function flushExprPrefs(sock: WebSocket) {
  if (!pendingExprPrefs || !sock || sock.readyState !== WebSocket.OPEN) return
  const data = pendingExprPrefs
  pendingExprPrefs = null
  if (exprPrefsTimer !== null) {
    window.clearTimeout(exprPrefsTimer)
    exprPrefsTimer = null
  }
  try { sock.send(JSON.stringify({ type: 'expr_prefs_save', data })) } catch { /* ignore */ }
}

/** Receives the Node bridge's persistent Expressive Sources prefs (global CC library + per-patch layout). */
export function onExpressivePrefs(listener: (data: unknown) => void): () => void {
  const sock = ensureSocket()
  exprPrefsListeners.add(listener)
  if (sock && sock.readyState === WebSocket.OPEN) sendExprPrefsRequest(sock)
  return () => exprPrefsListeners.delete(listener)
}

/** Saves Expressive Sources prefs through the Node bridge to disk (throttled). */
export function sendExpressivePrefs(data: unknown) {
  const sock = ensureSocket()
  if (!sock) return
  pendingExprPrefs = data
  if (exprPrefsTimer !== null) return
  exprPrefsTimer = window.setTimeout(() => {
    exprPrefsTimer = null
    const s = ensureSocket()
    if (s) flushExprPrefs(s)
  }, 150)
}

export function onStripCommand(listener: (msg: StripCommand) => void): () => void {
  ensureSocket()
  stripListeners.add(listener)
  return () => stripListeners.delete(listener)
}

/** Note / controller traffic passing through the Max MIDI effect (feeds the live modulation simulation). */
export function onLiveMidi(listener: (msg: LiveMidiMsg) => void): () => void {
  ensureSocket()
  liveMidiListeners.add(listener)
  return () => liveMidiListeners.delete(listener)
}

/** Live's project tempo forwarded by the Max for Live bridge (called immediately if known). */
export function onLiveTempo(listener: (bpm: number) => void): () => void {
  ensureSocket()
  tempoListeners.add(listener)
  if (lastTempo !== null) listener(lastTempo)
  return () => tempoListeners.delete(listener)
}

export function sendStripState(patchName: string, slotLabel: string, macroNames: string[], norms: number[]) {
  const sock = ensureSocket()
  if (!sock || !boundOpen || sock.readyState !== WebSocket.OPEN) return
  try {
    sock.send(JSON.stringify({ type: 'strip_state', patchName, slotLabel, macroNames, norms }))
  } catch { /* ignore */ }
}

/** Patch metadata snapshot for the node bridge's native NSMenu patch picker. */
export function sendStripMeta(meta: StripMetaSnapshot, reqId?: number) {
  const sock = ensureSocket()
  if (!sock || !boundOpen || sock.readyState !== WebSocket.OPEN) return
  try {
    const frame: Record<string, unknown> = { type: 'strip_meta', ...meta }
    if (typeof reqId === 'number') frame.reqId = reqId
    sock.send(JSON.stringify(frame))
  } catch { /* ignore */ }
}

/** Asks the inline strip to confirm discarding unsaved edits before opening `{bank, patch}`. */
export function sendStripConfirm(bank: number, patch: number) {
  const sock = ensureSocket()
  if (!sock || !boundOpen || sock.readyState !== WebSocket.OPEN) return
  try {
    sock.send(JSON.stringify({ type: 'strip_confirm', bank, patch }))
  } catch { /* ignore */ }
}

export function onMaxBridgeStatus(listener: (status: string, port: string) => void): () => void {
  ensureSocket()
  statusListeners.add(listener)
  return () => statusListeners.delete(listener)
}

export function requestMaxBridgeStatus(timeoutMs = 2500): Promise<string | null> {
  if (!isMaxJweb()) return Promise.resolve(null)
  const sock = ensureSocket()
  if (!sock) return Promise.resolve(null)
  if (lastStatus === 'ready' && sock.readyState === WebSocket.OPEN) {
    return Promise.resolve(portDisplayName(lastPort))
  }
  return new Promise((resolve) => {
    let done = false
    const finish = (res: string | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      unsub()
      resolve(res)
    }
    const timer = window.setTimeout(() => finish(null), timeoutMs)
    const unsub = onMaxBridgeStatus((status, port) => {
      if (status === 'ready') finish(portDisplayName(port))
    })
    const sendReq = () => {
      try { sock.send(JSON.stringify({ type: 'status_req' })) } catch { /* ignore */ }
    }
    if (sock.readyState === WebSocket.OPEN) sendReq()
    else sock.addEventListener('open', sendReq, { once: true })
  })
}

export function maxBridgeTransport(): MidiTransport {
  ensureSocket()
  return {
    send(message: Uint8Array) {
      const sock = ensureSocket()
      if (!sock || sock.readyState !== WebSocket.OPEN) return
      sock.send(JSON.stringify({ type: 'midi_send', hex: bytesToHex(message) }))
    },
    subscribe(listener: (message: Uint8Array) => void) {
      midiListeners.add(listener)
      return () => midiListeners.delete(listener)
    },
  }
}
