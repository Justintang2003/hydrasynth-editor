/**
 * Browser client for the native macOS CoreAudio scope bridge (`hydra_audio_bridge`).
 * Bypasses Chrome's 2-channel getUserMedia limitation on multichannel interfaces like MOTU M4,
 * with zero virtual audio devices. Falls back silently when the bridge isn't running.
 */

const WS_URL = 'ws://127.0.0.1:5181/scope'
const PREFS_KEY = 'hydrasynth.nativeScope.v1'
const RETRY_MS = 2500

export interface NativeAudioDevice {
  uid: string
  name: string
  inputChannels: number
  sampleRate: number
}

export interface RecordedAudio {
  samples: Float32Array
  sampleRate: number
}

export interface NativeScopeState {
  available: boolean
  active: boolean
  monitor: boolean
  gain: number // linear 0..2.5 (1.0 = 0 dB)
  error: string | null
  devices: NativeAudioDevice[]
  deviceUid: string
  deviceName: string
  channels: number[] // 0-based; empty = All
  channelCount: number
  sampleRate: number
}

interface StoredPrefs {
  deviceUid: string
  channels: number[]
  gain: number
}

const MAX_GAIN = Math.pow(10, 24 / 20) // +24 dB

function loadPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { deviceUid: '', channels: [2, 3], gain: 1 } // default to Ch 3+4, 0 dB
    const p = JSON.parse(raw) as Partial<StoredPrefs>
    const deviceUid = typeof p.deviceUid === 'string' ? p.deviceUid : ''
    const channels = Array.isArray(p.channels)
      ? p.channels.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0)
      : [2, 3]
    const gain = typeof p.gain === 'number' && Number.isFinite(p.gain)
      ? Math.max(0, Math.min(MAX_GAIN, p.gain))
      : 1
    return { deviceUid, channels, gain }
  } catch {
    return { deviceUid: '', channels: [2, 3], gain: 1 }
  }
}

function savePrefs(prefs: StoredPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // ignore storage errors
  }
}

function normalizeChannels(raw: number[], maxCount: number): number[] {
  const seen = new Set<number>()
  for (const c of raw) {
    if (Number.isInteger(c) && c >= 0 && c < maxCount) seen.add(c)
  }
  return [...seen].sort((a, b) => a - b)
}

class NativeScopeBridge {
  private ws: WebSocket | null = null
  private retryTimer: number | null = null
  private listeners = new Set<() => void>()
  private frame: number[] = []
  private seq = 0
  private autoStarted = false
  private prefs = loadPrefs()
  private pendingRecord: {
    resolve: (audio: RecordedAudio) => void
    reject: (err: Error) => void
    timer: number
  } | null = null
  private state: NativeScopeState = {
    available: false,
    active: false,
    monitor: false,
    gain: this.prefs.gain,
    error: null,
    devices: [],
    deviceUid: this.prefs.deviceUid,
    deviceName: '',
    channels: this.prefs.channels,
    channelCount: 8,
    sampleRate: 0,
  }

  getState = (): NativeScopeState => this.state
  getFrame = (): { frame: number[]; seq: number } => ({ frame: this.frame, seq: this.seq })

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1) this.connect()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) this.disconnect()
    }
  }

  private emit(patch: Partial<NativeScopeState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  private send(obj: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    try {
      this.ws.send(JSON.stringify(obj))
    } catch {
      // ignore
    }
  }

  private connect() {
    if (typeof window === 'undefined' || this.ws) return
    try {
      const sock = new WebSocket(WS_URL)
      sock.onopen = () => {
        this.emit({ available: true, error: null })
      }
      sock.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string
            samples?: number[]
            devices?: NativeAudioDevice[]
            pcm?: string
            sampleRate?: number
            channel?: string
            active?: {
              uid: string
              name: string
              inputChannels: number
              sampleRate: number
              channels: number[]
            } | null
            message?: string
          }
          if (msg.type === 'scope' && Array.isArray(msg.samples)) {
            this.frame = msg.samples
            this.seq += 1
          } else if (msg.type === 'recorded' && typeof msg.pcm === 'string') {
            const pending = this.pendingRecord
            if (pending) {
              this.pendingRecord = null
              window.clearTimeout(pending.timer)
              try {
                const raw = atob(msg.pcm)
                const bytes = new Uint8Array(raw.length)
                for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
                const view = new DataView(bytes.buffer)
                const frames = Math.floor(bytes.byteLength / 4)
                const samples = new Float32Array(frames)
                for (let i = 0; i < frames; i++) samples[i] = view.getFloat32(i * 4, true)
                pending.resolve({
                  samples,
                  sampleRate: typeof msg.sampleRate === 'number' && msg.sampleRate > 0 ? msg.sampleRate : this.state.sampleRate || 48000,
                })
              } catch (err) {
                pending.reject(err instanceof Error ? err : new Error('Could not decode recorded audio'))
              }
            }
          } else if (msg.type === 'devices') {
            const devices = Array.isArray(msg.devices) ? msg.devices : []
            if (msg.active) {
              this.emit({
                available: true,
                active: true,
                error: null,
                devices,
                deviceUid: msg.active.uid,
                deviceName: msg.active.name,
                channelCount: Math.max(1, msg.active.inputChannels),
                sampleRate: msg.active.sampleRate,
                channels: Array.isArray(msg.active.channels) ? msg.active.channels : [],
              })
            } else {
              const preferred =
                devices.find((d) => d.uid === this.prefs.deviceUid) ??
                devices.find((d) => /\bM4\b/i.test(d.name)) ??
                devices[0]
              this.emit({
                available: true,
                active: false,
                devices,
                deviceUid: preferred?.uid ?? '',
                deviceName: preferred?.name ?? '',
                channelCount: preferred ? Math.max(1, preferred.inputChannels) : 2,
                sampleRate: preferred?.sampleRate ?? 0,
              })
              // Auto-start once when bridge connects with saved prefs (or M4 Ch 3+4).
              if (!this.autoStarted && preferred) {
                this.autoStarted = true
                const validCh = normalizeChannels(this.prefs.channels, preferred.inputChannels)
                this.send({ type: 'start', deviceUid: preferred.uid, channels: validCh })
              }
            }
          } else if (msg.type === 'error' && msg.message) {
            if (msg.channel === 'record' && this.pendingRecord) {
              const pending = this.pendingRecord
              this.pendingRecord = null
              window.clearTimeout(pending.timer)
              pending.reject(new Error(msg.message))
            }
            this.emit({ error: msg.message })
          }
        } catch {
          // ignore malformed frames
        }
      }
      sock.onclose = () => {
        if (this.ws === sock) this.ws = null
        this.frame = []
        this.seq += 1
        this.autoStarted = false
        if (this.pendingRecord) {
          const pending = this.pendingRecord
          this.pendingRecord = null
          window.clearTimeout(pending.timer)
          pending.reject(new Error('Audio bridge disconnected while recording'))
        }
        this.emit({ available: false, active: false, monitor: false })
        if (this.listeners.size > 0) this.scheduleRetry()
      }
      sock.onerror = () => {
        // onclose handles retry silently
      }
      this.ws = sock
    } catch {
      this.scheduleRetry()
    }
  }

  private scheduleRetry() {
    if (this.retryTimer !== null) return
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null
      if (this.listeners.size > 0) this.connect()
    }, RETRY_MS)
  }

  private disconnect() {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    if (this.ws) {
      try { this.ws.close() } catch { /* ignore */ }
      this.ws = null
    }
  }

  refreshDevices() {
    this.send({ type: 'devices' })
  }

  start(deviceUid: string, channels?: number[]) {
    const dev = this.state.devices.find((d) => d.uid === deviceUid)
    const maxCh = dev?.inputChannels ?? this.state.channelCount
    const chs = normalizeChannels(channels ?? this.state.channels, maxCh)
    this.prefs = { ...this.prefs, deviceUid, channels: chs }
    savePrefs(this.prefs)
    this.emit({ deviceUid, channels: chs, error: null })
    this.send({ type: 'start', deviceUid, channels: chs })
  }

  setChannels(channels: number[]) {
    const chs = normalizeChannels(channels, Math.max(1, this.state.channelCount))
    this.prefs = { ...this.prefs, deviceUid: this.state.deviceUid, channels: chs }
    savePrefs(this.prefs)
    this.emit({ channels: chs })
    if (this.state.active) {
      this.send({ type: 'channels', channels: chs })
    }
  }

  toggleChannel(idx: number) {
    if (idx < 0 || idx >= this.state.channelCount) return
    const next = new Set(this.state.channels)
    if (next.has(idx)) next.delete(idx)
    else next.add(idx)
    this.setChannels([...next])
  }

  /** Record continuous mono audio (selected channels summed) from the native CoreAudio bridge. */
  record(seconds = 4): Promise<RecordedAudio> {
    if (!this.state.available || !this.state.active) {
      return Promise.reject(new Error('Audio input is not active'))
    }
    if (this.pendingRecord) return Promise.reject(new Error('Already recording'))
    const dur = Math.max(0.4, Math.min(12, seconds))
    return new Promise<RecordedAudio>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        if (!this.pendingRecord || this.pendingRecord.timer !== timer) return
        this.pendingRecord = null
        reject(new Error('Recording timed out'))
      }, Math.round((dur + 6) * 1000))
      this.pendingRecord = { resolve, reject, timer }
      this.send({ type: 'record', seconds: dur })
    })
  }

  stop() {
    if (this.pendingRecord) {
      const pending = this.pendingRecord
      this.pendingRecord = null
      window.clearTimeout(pending.timer)
      pending.reject(new Error('Audio input stopped'))
    }
    this.autoStarted = true
    if (this.state.monitor) this.setMonitor(false)
    this.send({ type: 'stop' })
  }

  toggleMonitor() {
    this.setMonitor(!this.state.monitor)
  }

  setMonitor(enabled: boolean) {
    // Monitoring runs natively in CoreAudio inside hydra_audio_bridge (zero browser main-thread load).
    this.send({ type: 'monitor', enabled, gain: this.state.gain })
    this.emit({ monitor: enabled })
  }

  setGain(gain: number) {
    const clamped = Math.max(0, Math.min(MAX_GAIN, Number.isFinite(gain) ? gain : 1))
    this.prefs = { ...this.prefs, gain: clamped }
    savePrefs(this.prefs)
    this.send({ type: 'gain', gain: clamped })
    this.emit({ gain: clamped })
  }

  setGainDb(db: number) {
    if (!Number.isFinite(db)) return
    const clampedDb = Math.max(-60, Math.min(24, db))
    this.setGain(clampedDb <= -60 ? 0 : Math.pow(10, clampedDb / 20))
  }
}

export const nativeScopeBridge = new NativeScopeBridge()
