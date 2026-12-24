// Browser Web Audio API input manager for the web version's OSCILLOSCOPE card.
// Lets the user pick a system audio input device and any single channel, stereo pair
// (e.g. Ch 3+4 on a MOTU M4), or all channels mixed together via Web Audio API.

export interface AudioInputDevice {
  deviceId: string
  label: string
}

export interface ScopeInputPrefs {
  /** Selected MediaDeviceInfo.deviceId ('' means default / not started). */
  deviceId: string
  /** 0-based channel indices to sum. Empty array means all channels (Mix). */
  channels: number[]
}

export interface RecordedAudio {
  samples: Float32Array
  sampleRate: number
}

export interface ScopeInputState {
  supported: boolean
  active: boolean
  loading: boolean
  error: string | null
  devices: AudioInputDevice[]
  deviceId: string
  /** 0-based selected channel indices. Empty array means All (Mix). */
  channels: number[]
  channelCount: number
  sampleRate: number
  hasLabels: boolean
}

const PREFS_KEY = 'hydrasynth.scopeInput'
const FFT_SIZE = 1024

function normalizeChannels(raw: unknown, maxCount?: number): number[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<number>()
  for (const item of raw) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0) {
      if (maxCount === undefined || item < maxCount) seen.add(item)
    }
  }
  return [...seen].sort((a, b) => a - b)
}

function loadPrefs(): ScopeInputPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return { deviceId: '', channels: [] }
    const parsed = JSON.parse(raw) as Partial<ScopeInputPrefs> & { channel?: 'mix' | number }
    const deviceId = typeof parsed.deviceId === 'string' ? parsed.deviceId : ''
    let channels: number[] = []
    if (Array.isArray(parsed.channels)) {
      channels = normalizeChannels(parsed.channels)
    } else if (typeof parsed.channel === 'number' && Number.isInteger(parsed.channel) && parsed.channel >= 0) {
      channels = [parsed.channel]
    }
    return { deviceId, channels }
  } catch {
    return { deviceId: '', channels: [] }
  }
}

function savePrefs(prefs: ScopeInputPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore storage failures */
  }
}

/** Formats selected 0-based channels compactly, e.g. [] -> "All", [2] -> "Ch 3", [2,3] -> "Ch 3+4". */
export function formatChannelsLabel(channels: number[], channelCount: number): string {
  if (channels.length === 0 || (channelCount > 0 && channels.length >= channelCount)) return 'All'
  if (channels.length === 1) return `Ch ${channels[0] + 1}`
  if (channels.length === 2) return `Ch ${channels[0] + 1}+${channels[1] + 1}`
  const contiguous = channels.every((c, i) => i === 0 || c === channels[i - 1] + 1)
  if (contiguous) return `Ch ${channels[0] + 1}–${channels[channels.length - 1] + 1}`
  return `Ch ${channels.map((c) => c + 1).join(',')}`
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
  private sumGain: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private buf: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(FFT_SIZE * 4))
  private deviceChangeHandler: (() => void) | null = null
  private pendingRecord: { node: ScriptProcessorNode; zero: GainNode; chunks: Float32Array[]; total: number; timer: number; resolve: (a: RecordedAudio) => void; reject: (e: Error) => void } | null = null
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
      channels: prefs.channels,
      channelCount: Math.max(2, prefs.channels.length ? Math.max(...prefs.channels) + 1 : 2),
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

  private routeChannels() {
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
    if (this.sumGain) {
      try {
        this.sumGain.disconnect()
      } catch {
        /* ignore */
      }
      this.sumGain = null
    }

    const count = Math.max(1, this.state.channelCount)
    source.channelInterpretation = 'discrete'
    const chosen =
      this.state.channels.length === 0
        ? Array.from({ length: count }, (_, i) => i)
        : normalizeChannels(this.state.channels, count)
    const active = chosen.length > 0 ? chosen : [0]

    const splitter = ctx.createChannelSplitter(count)
    const sumGain = ctx.createGain()
    sumGain.gain.value = 1 / active.length

    source.connect(splitter)
    for (const idx of active) {
      splitter.connect(sumGain, idx, 0)
    }
    sumGain.connect(analyser)

    this.splitter = splitter
    this.sumGain = sumGain
  }

  setChannels(channels: number[]) {
    const count = Math.max(1, this.state.channelCount)
    const normalized = normalizeChannels(channels, count)
    savePrefs({ deviceId: this.state.deviceId, channels: normalized })
    this.emit({ channels: normalized })
    if (this.state.active) this.routeChannels()
  }

  toggleChannel(idx: number) {
    const count = Math.max(1, this.state.channelCount)
    if (idx < 0 || idx >= count) return
    const next = new Set(this.state.channels)
    if (next.has(idx)) next.delete(idx)
    else next.add(idx)
    this.setChannels([...next])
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
      const track = stream.getAudioTracks()[0]
      // Some multi-channel interfaces (e.g. MOTU M4) default to 2 channels unless we ask for
      // the full capability max via applyConstraints.
      if (track && typeof track.getCapabilities === 'function' && typeof track.applyConstraints === 'function') {
        try {
          const caps = track.getCapabilities() as { channelCount?: { max?: number } }
          const maxCh = caps.channelCount?.max
          const curCh = track.getSettings?.().channelCount ?? 0
          if (typeof maxCh === 'number' && maxCh > curCh) {
            await track.applyConstraints({
              channelCount: maxCh,
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            })
          }
        } catch {
          /* browser refused higher channel count; fall back to whatever it opened */
        }
      }

      const ctx = createAudioContext()
      if (ctx.state === 'suspended') {
        await ctx.resume()
      }
      const source = ctx.createMediaStreamSource(stream)
      source.channelInterpretation = 'discrete'
      const analyser = ctx.createAnalyser()
      analyser.fftSize = FFT_SIZE
      analyser.smoothingTimeConstant = 0

      const settings = track?.getSettings ? track.getSettings() : {}
      const resolvedDeviceId = typeof settings.deviceId === 'string' && settings.deviceId ? settings.deviceId : targetId
      const reportedCount = typeof settings.channelCount === 'number' && settings.channelCount > 0 ? settings.channelCount : 0
      const channelCount = Math.max(1, reportedCount || source.channelCount || 2)

      // Keep only valid selected channels for the new device.
      const channels = normalizeChannels(this.state.channels, channelCount)

      this.stream = stream
      this.ctx = ctx
      this.source = source
      this.analyser = analyser

      savePrefs({ deviceId: resolvedDeviceId, channels })
      this.emit({
        active: true,
        loading: false,
        error: null,
        deviceId: resolvedDeviceId,
        channels,
        channelCount,
        sampleRate: ctx.sampleRate,
      })

      this.routeChannels()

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
    if (this.sumGain) {
      try {
        this.sumGain.disconnect()
      } catch {
        /* ignore */
      }
      this.sumGain = null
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

  /** Record mono audio from the browser Web Audio input graph (selected channels summed). */
  record(seconds = 4): Promise<RecordedAudio> {
    if (!this.state.active || !this.ctx || !this.sumGain) {
      return Promise.reject(new Error('Audio input is not active'))
    }
    if (this.pendingRecord) return Promise.reject(new Error('Already recording'))
    const ctx = this.ctx
    const sumGain = this.sumGain
    const sr = ctx.sampleRate
    const dur = Math.max(0.4, Math.min(12, seconds))
    const target = Math.max(1, Math.round(dur * sr))
    const node = ctx.createScriptProcessor(4096, 1, 1)
    const zero = ctx.createGain()
    zero.gain.value = 0
    return new Promise<RecordedAudio>((resolve, reject) => {
      const cleanup = () => {
        const pending = this.pendingRecord
        if (!pending) return
        this.pendingRecord = null
        window.clearTimeout(pending.timer)
        try { node.disconnect() } catch { /* ignore */ }
        try { zero.disconnect() } catch { /* ignore */ }
        try { sumGain.disconnect(node) } catch { /* ignore */ }
      }
      const timer = window.setTimeout(() => {
        cleanup()
        reject(new Error('Recording timed out'))
      }, Math.round((dur + 6) * 1000))
      this.pendingRecord = { node, zero, chunks: [], total: 0, timer, resolve, reject }
      node.onaudioprocess = (ev) => {
        const pending = this.pendingRecord
        if (!pending) return
        const input = ev.inputBuffer.getChannelData(0)
        const copy = new Float32Array(input.length)
        copy.set(input)
        pending.chunks.push(copy)
        pending.total += copy.length
        if (pending.total >= target) {
          const out = new Float32Array(Math.min(target, pending.total))
          let offset = 0
          for (const chunk of pending.chunks) {
            if (offset >= out.length) break
            const take = Math.min(chunk.length, out.length - offset)
            out.set(chunk.subarray(0, take), offset)
            offset += take
          }
          const resolve = pending.resolve
          cleanup()
          resolve({ samples: out, sampleRate: sr })
        }
      }
      try {
        sumGain.connect(node)
        node.connect(zero)
        zero.connect(ctx.destination)
      } catch (err) {
        cleanup()
        reject(err instanceof Error ? err : new Error('Could not start recording'))
      }
    })
  }

  stop(error: string | null = null) {
    if (this.pendingRecord) {
      const pending = this.pendingRecord
      this.pendingRecord = null
      window.clearTimeout(pending.timer)
      try { pending.node.disconnect() } catch { /* ignore */ }
      try { pending.zero.disconnect() } catch { /* ignore */ }
      pending.reject(new Error('Audio input stopped'))
    }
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
