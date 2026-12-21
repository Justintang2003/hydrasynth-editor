// Browser Web Audio API input manager for the web version's OSCILLOSCOPE card.
// Lets the user pick a system audio input device and individual channel (or mono Mix)
// without needing the Max for Live Hydrasynth_Scope companion device.

export interface AudioInputDevice {
  deviceId: string
  label: string
}

export interface ScopeInputPrefs {
  /** Selected MediaDeviceInfo.deviceId ('' means none / default not started). */
  deviceId: string
  /** 'mix' sums all channels, otherwise a 0-based channel index. */
  channel: 'mix' | number
}

export interface ScopeInputState {
  supported: boolean
  active: boolean
  loading: boolean
  error: string | null
  devices: AudioInputDevice[]
  deviceId: string
  channel: 'mix' | number
  channelCount: number
  sampleRate: number
  hasLabels: boolean
}

const PREFS_KEY = 'hydrasynth.scopeInput'
const FFT_SIZE = 1024

function loadPrefs(): ScopeInputPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { deviceId: '', channel: 'mix' }
    const parsed = JSON.parse(raw) as Partial<ScopeInputPrefs>
    const deviceId = typeof parsed.deviceId === 'string' ? parsed.deviceId : ''
    const channel =
      parsed.channel === 'mix' || (typeof parsed.channel === 'number' && Number.isInteger(parsed.channel) && parsed.channel >= 0)
        ? parsed.channel
        : 'mix'
    return { deviceId, channel }
  } catch {
    return { deviceId: '', channel: 'mix' }
  }
}

function savePrefs(prefs: ScopeInputPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore storage failures */
  }
}

function isSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') &&
    typeof window !== 'undefined' &&
    (typeof window.AudioContext === 'function' ||
      typeof (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext === 'function')
  )
}

function createAudioContext(): AudioContext {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  return new Ctx({ latencyHint: 'interactive' })
}

export class ScopeAudioInput {
  private listeners = new Set<() => void>()
  private stream: MediaStream | null = null
  private ctx: AudioContext | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private splitter: ChannelSplitterNode | null = null
  private analyser: AnalyserNode | null = null
  private buf: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(FFT_SIZE * 4))
  private deviceChangeHandler: (() => void) | null = null
  private state: ScopeInputState

  constructor() {
    const prefs = loadPrefs()
    this.state = {
      supported: isSupported(),
      active: false,
      loading: false,
      error: null,
      devices: [],
      deviceId: prefs.deviceId,
      channel: prefs.channel,
      channelCount: 2,
      sampleRate: 0,
      hasLabels: false,
    }
  }

  getState = (): ScopeInputState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    if (this.listeners.size === 1 && this.state.supported) {
      void this.refreshDevices()
      this.deviceChangeHandler = () => {
        void this.refreshDevices()
      }
      navigator.mediaDevices.addEventListener?.('devicechange', this.deviceChangeHandler)
    }
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0 && this.deviceChangeHandler) {
        navigator.mediaDevices.removeEventListener?.('devicechange', this.deviceChangeHandler)
        this.deviceChangeHandler = null
      }
    }
  }

  private emit(patch: Partial<ScopeInputState>) {
    this.state = { ...this.state, ...patch }
    for (const l of this.listeners) l()
  }

  async refreshDevices(): Promise<AudioInputDevice[]> {
    if (!this.state.supported || !navigator.mediaDevices.enumerateDevices) return []
    try {
      const all = await navigator.mediaDevices.enumerateDevices()
      const inputs = all
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Audio Input ${idx + 1}`,
        }))
      const hasLabels = all.some((d) => d.kind === 'audioinput' && d.label.trim().length > 0)
      this.emit({ devices: inputs, hasLabels })
      return inputs
    } catch {
      return []
    }
  }

  private routeChannel() {
    const { source, ctx, analyser } = this
    if (!source || !ctx || !analyser) return

    try {
      source.disconnect()
    } catch {
      /* ignore */
    }
    if (this.splitter) {
      try {
        this.splitter.disconnect()
      } catch {
        /* ignore */
      }
      this.splitter = null
    }

    const ch = this.state.channel
    const count = Math.max(1, this.state.channelCount)
    if (ch === 'mix' || count <= 1) {
      source.connect(analyser)
    } else {
      const idx = Math.min(Math.max(0, ch), count - 1)
      const splitter = ctx.createChannelSplitter(count)
      source.connect(splitter)
      splitter.connect(analyser, idx, 0)
      this.splitter = splitter
    }
  }

  setChannel(channel: 'mix' | number) {
    const count = Math.max(1, this.state.channelCount)
    const normalized: 'mix' | number = channel === 'mix' ? 'mix' : Math.min(Math.max(0, Math.floor(channel)), count - 1)
    savePrefs({ deviceId: this.state.deviceId, channel: normalized })
    this.emit({ channel: normalized })
    if (this.state.active) this.routeChannel()
  }

  async start(deviceId?: string): Promise<void> {
    if (!this.state.supported) {
      this.emit({ error: 'Audio input requires HTTPS or localhost.' })
      return
    }
    const targetId = deviceId !== undefined ? deviceId : this.state.deviceId
    this.emit({ loading: true, error: null })
    this.teardownGraph()

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: { ideal: 32 },
    }
    if (targetId) {
      audioConstraints.deviceId = { exact: targetId }
    }

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false })
    } catch (err) {
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : ''
      let msg = 'Could not open audio input.'
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        msg = 'Audio input permission denied.'
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        msg = 'No audio input device found.'
      } else if (name === 'OverconstrainedError') {
        msg = 'Selected audio device is unavailable.'
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        msg = 'Audio device is in use by another app.'
      }
      this.emit({ active: false, loading: false, error: msg })
      return
    }

    try {
      const ctx = createAudioContext()
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = FFT_SIZE
      analyser.smoothingTimeConstant = 0

      const track = stream.getAudioTracks()[0]
      const settings = track?.getSettings ? track.getSettings() : {}
      const resolvedDeviceId = typeof settings.deviceId === 'string' && settings.deviceId ? settings.deviceId : targetId
      const reportedCount = typeof settings.channelCount === 'number' && settings.channelCount > 0 ? settings.channelCount : 0
      const channelCount = Math.max(1, reportedCount || source.channelCount || 2)

      // Clamp channel preference to the new device's actual channel count.
      const channel: 'mix' | number =
        this.state.channel === 'mix' ? 'mix' : Math.min(this.state.channel, Math.max(0, channelCount - 1))

      this.stream = stream
      this.ctx = ctx
      this.source = source
      this.analyser = analyser

      savePrefs({ deviceId: resolvedDeviceId, channel })
      this.emit({
        active: true,
        loading: false,
        error: null,
        deviceId: resolvedDeviceId,
        channel,
        channelCount,
        sampleRate: ctx.sampleRate,
      })

      this.routeChannel()

      if (track) {
        track.onended = () => {
          if (this.stream === stream) {
            this.stop('Audio input disconnected.')
          }
        }
      }

      // Now that permission is granted, refresh labels so the dropdown shows real device names.
      await this.refreshDevices()
    } catch {
      stream.getTracks().forEach((t) => t.stop())
      this.teardownGraph()
      this.emit({ active: false, loading: false, error: 'Failed to initialize audio analyser.' })
    }
  }

  private teardownGraph() {
    if (this.splitter) {
      try {
        this.splitter.disconnect()
      } catch {
        /* ignore */
      }
      this.splitter = null
    }
    if (this.source) {
      try {
        this.source.disconnect()
      } catch {
        /* ignore */
      }
      this.source = null
    }
    this.analyser = null
    if (this.stream) {
      this.stream.getTracks().forEach((t) => {
        t.onended = null
        t.stop()
      })
      this.stream = null
    }
    if (this.ctx) {
      const ctx = this.ctx
      this.ctx = null
      void ctx.close().catch(() => {
        /* ignore */
      })
    }
  }

  stop(error: string | null = null) {
    this.teardownGraph()
    this.emit({ active: false, loading: false, error })
  }

  /** Reads the newest time-domain waveform frame (in [-1, 1]) directly into a reusable buffer. */
  readFrame(): Float32Array | null {
    if (!this.analyser || !this.state.active) return null
    this.analyser.getFloatTimeDomainData(this.buf)
    return this.buf
  }
}

export const webScopeInput = new ScopeAudioInput()
