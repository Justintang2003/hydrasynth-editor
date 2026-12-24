import { useEffect, useRef, useState } from 'react'
import { isMaxJweb } from '../midi/maxBridge'
import { formatChannelsLabel, webScopeInput, type ScopeInputState } from './scopeAudioInput'
import { nativeScopeBridge, type NativeScopeState } from './nativeScopeBridge'
import { getScope, subscribeScope } from './scopeFeed'

const TRACE_COLOR = '#f18c2e'
/** Fraction of the half-height the auto-gain aims the peak at. */
const TARGET_AMP = 0.9
/** Never amplify quieter than this (~-56 dBFS) — keeps silence/noise flat instead of huge. */
const AGC_FLOOR = 0.0015
/** Hysteresis (in normalised units) for the rising zero-crossing trigger. */
const HYST = 0.06

function draw(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  raw: ArrayLike<number>,
  agcRef: { current: number },
  dpr: number,
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.shadowBlur = 0
  ctx.fillStyle = '#101013'
  ctx.fillRect(0, 0, W, H)

  // --- grid -------------------------------------------------------------------------------
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)'
  ctx.lineWidth = Math.max(1, Math.round(dpr * 0.7))
  ctx.beginPath()
  for (let i = 1; i < 4; i++) {
    const x = Math.round((W * i) / 4) + 0.5
    ctx.moveTo(x, 0)
    ctx.lineTo(x, H)
  }
  const midY = Math.round(H / 2) + 0.5
  ctx.moveTo(0, midY)
  ctx.lineTo(W, midY)
  ctx.stroke()

  const n = raw.length
  if (n < 32) return

  // --- remove DC offset -------------------------------------------------------------------
  let mean = 0
  for (let i = 0; i < n; i++) mean += raw[i]
  mean /= n
  const centered = new Float32Array(n)
  let peak = 0
  for (let i = 0; i < n; i++) {
    const v = raw[i] - mean
    centered[i] = v
    const a = v < 0 ? -v : v
    if (a > peak) peak = a
  }

  // --- smooth auto-gain: instant on jump, fast attack, slow release ------------------------
  const prev = agcRef.current
  let agc: number
  if (peak < 1e-5) {
    agc = prev * 0.92
  } else if (prev < AGC_FLOOR || peak > prev * 2.5) {
    agc = peak
  } else if (peak >= prev) {
    agc = prev + (peak - prev) * 0.5
  } else {
    agc = prev + (peak - prev) * 0.02
  }
  agcRef.current = agc
  const gain = TARGET_AMP / Math.max(agc, AGC_FLOOR)

  const sn = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let v = centered[i] * gain
    if (v > 1) v = 1
    else if (v < -1) v = -1
    sn[i] = v
  }

  // --- trigger: rising zero crossing with hysteresis, sub-sample interpolated --------------
  let start = 0
  const limit = Math.floor(n * 0.35)
  let armed = false
  for (let i = 1; i < limit; i++) {
    if (sn[i] < -HYST) armed = true
    if (armed && sn[i - 1] < 0 && sn[i] >= 0) {
      const d = sn[i] - sn[i - 1]
      start = i - 1 + (d > 1e-9 ? -sn[i - 1] / d : 0)
      break
    }
  }

  // --- trace: sample the window after the trigger, linearly interpolated per pixel column --
  const span = Math.max(1, n - 1 - start)
  const padX = 2 * dpr
  const plotX0 = padX
  const plotX1 = W - padX
  const ampY = Math.max(1, H / 2 - 5 * dpr)
  const steps = Math.max(64, Math.min(1024, Math.round(plotX1 - plotX0)))

  ctx.beginPath()
  for (let j = 0; j <= steps; j++) {
    const t = start + (span * j) / steps
    const i0 = Math.floor(t)
    const f = t - i0
    const i1 = i0 + 1 < n ? i0 + 1 : i0
    const a = i0 >= 0 && i0 < n ? sn[i0] : 0
    const b = i1 >= 0 && i1 < n ? sn[i1] : a
    const v = a + (b - a) * f
    const x = plotX0 + ((plotX1 - plotX0) * j) / steps
    const y = H / 2 - v * ampY
    if (j === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(1.2, 1.7 * dpr)
  ctx.strokeStyle = TRACE_COLOR
  ctx.shadowColor = 'rgba(241, 140, 46, 0.75)'
  ctx.shadowBlur = 4 * dpr
  ctx.stroke()
  ctx.shadowBlur = 0
}

/** Real-time audio oscilloscope:
 *  - Inside Max for Live (jweb), draws waveform frames from the Hydrasynth_Scope companion device.
 *  - In the web version, lets the user pick a system audio input device and channel via Web Audio API. */
export function ScopeCard() {
  const inMax = isMaxJweb()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [m4lConnected, setM4lConnected] = useState(() => getScope().connected)
  const [webInput, setWebInput] = useState<ScopeInputState>(() => webScopeInput.getState())
  const [nativeInput, setNativeInput] = useState<NativeScopeState>(() => nativeScopeBridge.getState())
  const [pickerOpen, setPickerOpen] = useState(false)
  const formatGainDb = (gain: number) => {
    if (gain <= 0.001) return '-60'
    const db = Math.round(20 * Math.log10(gain) * 10) / 10
    return `${db >= 0 ? '+' : ''}${Number.isInteger(db) ? db.toFixed(0) : db.toFixed(1)}`
  }
  const [gainDraft, setGainDraft] = useState(() => formatGainDb(nativeScopeBridge.getState().gain))
  const [editingGain, setEditingGain] = useState(false)
  const frameRef = useRef<number[]>(getScope().frame)
  const seqRef = useRef(getScope().seq)
  const agcRef = useRef(0)

  const useNative = !inMax && nativeInput.available
  const connected = inMax ? m4lConnected : useNative ? nativeInput.active : webInput.active

  useEffect(() => {
    if (inMax) {
      let isOn = getScope().connected
      const sync = () => {
        const s = getScope()
        frameRef.current = s.frame
        seqRef.current = s.seq
        if (s.connected !== isOn) {
          isOn = s.connected
          setM4lConnected(s.connected)
        }
      }
      sync()
      return subscribeScope(sync)
    }
    setWebInput(webScopeInput.getState())
    setNativeInput(nativeScopeBridge.getState())
    const unsubWeb = webScopeInput.subscribe(() => setWebInput(webScopeInput.getState()))
    const unsubNative = nativeScopeBridge.subscribe(() => setNativeInput(nativeScopeBridge.getState()))
    return () => {
      unsubWeb()
      unsubNative()
    }
  }, [inMax])

  useEffect(() => {
    if (!pickerOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setPickerOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickerOpen])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    let raf = 0
    let drawnSeq = -1
    let lastW = 0
    let lastH = 0

    const render = () => {
      raf = requestAnimationFrame(render)
      const rect = canvas.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) return
      const dpr = Math.min(3, window.devicePixelRatio || 1)
      // The app may be CSS-zoomed (fit mode); rect is the on-screen size, so the backing
      // store stays crisp at any zoom level.
      const w = Math.max(1, Math.round(rect.width * dpr))
      const h = Math.max(1, Math.round(rect.height * dpr))
      if (w !== lastW || h !== lastH) {
        lastW = w
        lastH = h
        canvas.width = w
        canvas.height = h
        drawnSeq = -1 // force redraw
      }
      if (inMax) {
        if (drawnSeq === seqRef.current) return
        drawnSeq = seqRef.current
        draw(ctx, w, h, frameRef.current, agcRef, dpr)
      } else if (useNative) {
        const nf = nativeScopeBridge.getFrame()
        if (nativeInput.active && nf.frame.length > 0) {
          if (drawnSeq === nf.seq) return
          drawnSeq = nf.seq
          draw(ctx, w, h, nf.frame, agcRef, dpr)
        } else if (drawnSeq !== 0) {
          drawnSeq = 0
          agcRef.current = 0
          draw(ctx, w, h, [], agcRef, dpr)
        }
      } else {
        const samples = webScopeInput.readFrame()
        if (samples) {
          drawnSeq = -1
          draw(ctx, w, h, samples, agcRef, dpr)
        } else if (drawnSeq !== 0) {
          drawnSeq = 0
          agcRef.current = 0
          draw(ctx, w, h, [], agcRef, dpr)
        }
      }
    }
    raf = requestAnimationFrame(render)
    return () => cancelAnimationFrame(raf)
  }, [inMax, useNative, nativeInput.active])

  const activeChannels = useNative ? nativeInput.channels : webInput.channels
  const activeChannelCount = useNative ? nativeInput.channelCount : webInput.channelCount
  const channelLabel = formatChannelsLabel(activeChannels, activeChannelCount)
  const allSelected = activeChannels.length === 0

  const handleDeviceChange = (nextId: string) => {
    if (useNative) {
      if (!nextId) nativeScopeBridge.stop()
      else nativeScopeBridge.start(nextId)
      return
    }
    if (!nextId) {
      webScopeInput.stop()
      return
    }
    void webScopeInput.start(nextId)
  }

  const showWebOverlay = !inMax && (!connected || pickerOpen)

  return (
    <div className="dash-card dash-scope-card">
      <div className="dash-card__head">
        <span className="dash-card__title">OSCILLOSCOPE</span>
        <div className="scope-head__actions">
          {!inMax && (
            <button
              type="button"
              className={`scope-input-btn${pickerOpen ? ' is-open' : ''}`}
              title={useNative ? `Native CoreAudio input (${nativeInput.deviceName || 'auto'}) — bypasses Chrome 2ch limit` : 'Select audio input device and channels (click multiple channels to sum, e.g. 3+4)'}
              onClick={() => {
                if (!pickerOpen) {
                  if (useNative) nativeScopeBridge.refreshDevices()
                  else void webScopeInput.refreshDevices()
                }
                setPickerOpen((v) => !v)
              }}
            >
              {connected ? `${useNative ? 'CA ' : ''}${channelLabel}` : 'Input'}
            </button>
          )}
          {useNative && (
            <>
              <button
                type="button"
                className={`scope-input-btn${nativeInput.monitor ? ' is-open' : ''}`}
                aria-pressed={nativeInput.monitor}
                disabled={!nativeInput.active}
                title={nativeInput.monitor ? 'Mute browser audio monitoring' : 'Play captured stereo audio directly through the browser'}
                onClick={() => nativeScopeBridge.toggleMonitor()}
              >
                {nativeInput.monitor ? 'Mon ON' : 'Mon'}
              </button>
              <span className="scope-gain-box" title="Monitor gain in dB (-60 to +24). Type e.g. +6 and press Enter.">
                <input
                  type="text"
                  inputMode="decimal"
                  className="scope-gain-input"
                  aria-label="Monitor gain in dB"
                  value={editingGain ? gainDraft : formatGainDb(nativeInput.gain)}
                  onFocus={() => {
                    setGainDraft(formatGainDb(nativeInput.gain))
                    setEditingGain(true)
                  }}
                  onChange={(e) => setGainDraft(e.target.value)}
                  onBlur={() => {
                    const parsed = parseFloat(gainDraft.replace(/[^\d.+-]/g, ''))
                    if (Number.isFinite(parsed)) nativeScopeBridge.setGainDb(parsed)
                    setEditingGain(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      ;(e.target as HTMLInputElement).blur()
                    } else if (e.key === 'Escape') {
                      setEditingGain(false)
                      ;(e.target as HTMLInputElement).blur()
                    }
                  }}
                  onDoubleClick={() => nativeScopeBridge.setGainDb(0)}
                />
                <span className="scope-gain-unit">dB</span>
              </span>
            </>
          )}
          <span className={`scope-status ${connected ? 'is-on' : ''}`} title={connected ? `Listening to ${useNative ? `${nativeInput.deviceName} ` : ''}${channelLabel}` : undefined}>
            <span className={`scope-live-dot${connected ? ' is-on' : ''}`} aria-hidden="true" />
            {connected ? 'LIVE' : 'NO AUDIO'}
          </span>
        </div>
      </div>
      <div className="scope-screen">
        <canvas ref={canvasRef} className="scope-canvas" aria-hidden="true" />
        {inMax && !connected && (
          <div className="scope-hint">
            <strong>No audio</strong>
            <span>
              Place <em>Hydrasynth_Scope</em> (Audio Effects → Max Audio Effect) on a track taking the synth input (e.g. Motu M4 In 3/4) — add your own gain before it if needed
            </span>
          </div>
        )}
        {showWebOverlay && (
          <div className="scope-hint scope-hint--controls">
            {useNative ? (
              <>
                <div className="scope-picker">
                  <select
                    className="scope-select scope-select--device"
                    aria-label="CoreAudio input device"
                    value={nativeInput.deviceUid}
                    onChange={(e) => handleDeviceChange(e.target.value)}
                  >
                    <option value="">— Select CoreAudio input —</option>
                    {nativeInput.devices.map((d) => (
                      <option key={d.uid} value={d.uid}>
                        {d.name} ({d.inputChannels} ch)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="scope-ch-row" role="group" aria-label="Audio input channels">
                  <button
                    type="button"
                    className={`scope-ch-btn${allSelected ? ' is-on' : ''}`}
                    aria-pressed={allSelected}
                    title="Sum all input channels"
                    onClick={() => nativeScopeBridge.setChannels([])}
                  >
                    All
                  </button>
                  {Array.from({ length: Math.max(1, nativeInput.channelCount) }, (_, i) => {
                    const active = nativeInput.channels.includes(i)
                    return (
                      <button
                        key={i}
                        type="button"
                        className={`scope-ch-btn${active ? ' is-on' : ''}`}
                        aria-pressed={active}
                        title={`Toggle channel ${i + 1} (select multiple to sum, e.g. 3+4)`}
                        onClick={() => nativeScopeBridge.toggleChannel(i)}
                      >
                        {i + 1}
                      </button>
                    )
                  })}
                </div>
                <div className="scope-picker__actions">
                  {!nativeInput.active ? (
                    <button
                      type="button"
                      className="scope-btn scope-btn--primary"
                      onClick={() => nativeScopeBridge.start(nativeInput.deviceUid)}
                    >
                      Enable CoreAudio
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="scope-btn"
                        onClick={() => nativeScopeBridge.stop()}
                      >
                        Off
                      </button>
                      <button
                        type="button"
                        className="scope-btn scope-btn--primary"
                        onClick={() => setPickerOpen(false)}
                      >
                        Done
                      </button>
                    </>
                  )}
                </div>
                {nativeInput.error && <span className="scope-error">{nativeInput.error}</span>}
              </>
            ) : !webInput.supported ? (
              <>
                <strong>Unavailable</strong>
                <span>{webInput.error ?? 'Audio input requires HTTPS or localhost.'}</span>
              </>
            ) : (
              <>
                <div className="scope-picker">
                  <select
                    className="scope-select scope-select--device"
                    aria-label="Audio input device"
                    value={webInput.deviceId}
                    disabled={webInput.loading}
                    onChange={(e) => handleDeviceChange(e.target.value)}
                  >
                    <option value="">{webInput.hasLabels ? '— Select audio input —' : 'Default audio input'}</option>
                    {webInput.devices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="scope-ch-row" role="group" aria-label="Audio input channels">
                  <button
                    type="button"
                    className={`scope-ch-btn${allSelected ? ' is-on' : ''}`}
                    aria-pressed={allSelected}
                    title="Sum all input channels"
                    onClick={() => webScopeInput.setChannels([])}
                  >
                    All
                  </button>
                  {Array.from({ length: Math.max(1, webInput.channelCount) }, (_, i) => {
                    const active = webInput.channels.includes(i)
                    return (
                      <button
                        key={i}
                        type="button"
                        className={`scope-ch-btn${active ? ' is-on' : ''}`}
                        aria-pressed={active}
                        title={`Toggle channel ${i + 1} (select multiple to sum)`}
                        onClick={() => webScopeInput.toggleChannel(i)}
                      >
                        {i + 1}
                      </button>
                    )
                  })}
                </div>
                <div className="scope-picker__actions">
                  {!webInput.active ? (
                    <button
                      type="button"
                      className="scope-btn scope-btn--primary"
                      disabled={webInput.loading}
                      onClick={() => void webScopeInput.start(webInput.deviceId || undefined)}
                    >
                      {webInput.loading ? 'Opening…' : webInput.hasLabels ? 'Enable' : 'Allow & Enable'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="scope-btn"
                        onClick={() => webScopeInput.stop()}
                      >
                        Off
                      </button>
                      <button
                        type="button"
                        className="scope-btn scope-btn--primary"
                        onClick={() => setPickerOpen(false)}
                      >
                        Done
                      </button>
                    </>
                  )}
                </div>
                {webInput.error && <span className="scope-error">{webInput.error}</span>}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
