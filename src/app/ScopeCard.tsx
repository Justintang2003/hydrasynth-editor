import { useEffect, useRef, useState } from 'react'
import { getScope, subscribeScope } from './scopeFeed'

const TRACE_COLOR = '#f18c2e'
/** Fraction of the half-height the auto-gain aims the peak at. */
const TARGET_AMP = 0.9
/** Never amplify quieter than this (~-56 dBFS) — keeps silence/noise flat instead of huge. */
const AGC_FLOOR = 0.0015
/** Hysteresis (in normalised units) for the rising zero-crossing trigger. */
const HYST = 0.06

function draw(ctx: CanvasRenderingContext2D, W: number, H: number, raw: number[], agcRef: { current: number }, dpr: number) {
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

/** Real-time audio oscilloscope: draws the newest waveform frames from the Hydrasynth_Scope
 *  companion audio effect on a canvas (stable trigger + smooth auto-gain so the trace stays
 *  steady and full); shows a hint while that device isn't running. */
export function ScopeCard() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [connected, setConnected] = useState(() => getScope().connected)
  const frameRef = useRef<number[]>(getScope().frame)
  const seqRef = useRef(getScope().seq)
  const agcRef = useRef(0)

  useEffect(() => {
    let isOn = getScope().connected
    const sync = () => {
      const s = getScope()
      frameRef.current = s.frame
      seqRef.current = s.seq
      if (s.connected !== isOn) {
        isOn = s.connected
        setConnected(s.connected)
      }
    }
    sync()
    return subscribeScope(sync)
  }, [])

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
      if (drawnSeq === seqRef.current) return
      drawnSeq = seqRef.current
      draw(ctx, w, h, frameRef.current, agcRef, dpr)
    }
    raf = requestAnimationFrame(render)
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <div className="dash-card dash-scope-card">
      <div className="dash-card__head">
        <span className="dash-card__title">OSCILLOSCOPE</span>
        <span className={`scope-status ${connected ? 'is-on' : ''}`}>{connected ? 'LIVE' : 'NO AUDIO'}</span>
      </div>
      <div className="scope-screen">
        <canvas ref={canvasRef} className="scope-canvas" aria-hidden="true" />
        {!connected && (
          <div className="scope-hint">
            <strong>No audio</strong>
            <span>
              Place <em>Hydrasynth_Scope</em> (Audio Effects → Max Audio Effect) on a track taking the synth input (e.g. Motu M4 In 3/4) — add your own gain before it if needed
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
