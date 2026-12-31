// The synth's Left display: the wave of an oscillator, the shape of an envelope, an LFO or a
// filter's response -- and here also a place to edit them by dragging. The dials stay the
// keyboard-accessible way to set every value these handles change.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { choicesOf, formatValue } from '../params/display'
import { param, type Patch } from '../params/patch'
import { F_MAX, F_MIN, cutoffHz, filter1Gain, filter2Gain, responseCurve } from '../ui/filterResponse'
import { envelopeShape, getDrawBpm, lfoShape, type LfoShape, type Point } from '../ui/shapes'
import { useWaveCycles } from '../ui/waveCycles'
import { morphAt } from '../ui/waves'
import { Stepper } from './controls/Stepper'
import { getEnvLiveState, getLfoLiveState, getLiveDelta, liveParamValue, modulatedWaveIndex, subscribeLiveMod } from './liveMod'
import { useModulations } from './Modulation'
import { useEditor, useGesture } from './store'
import { getUiScale } from './uiScale'
import { WaveMorphPicture, WavePicture } from './WavePicture'
import { isMotionActive, useMotionState } from './motionPrefs'

const W = 360
const H = 140
const PAD = 10
const noopSubscribe = () => () => {}
const zeroSnapshot = () => ''

/**
 * Tracks an editable graph's real (un-zoomed) pixel size. Graphs drawn with these use a 1:1
 * viewBox, so their geometry reshapes with whatever aspect ratio the card gives them: slopes
 * adapt naturally, strokes stay even and handles stay round instead of being stretched.
 */
function useSvgSize(ref: React.RefObject<SVGSVGElement>) {
  const [size, setSize] = useState({ w: W, h: H })
  useLayoutEffect(() => {
    const svg = ref.current
    if (!svg) return
    const measure = () => {
      const r = svg.getBoundingClientRect()
      const s = getUiScale() || 1
      const w = Math.round((r.width / s) * 10) / 10
      const h = Math.round((r.height / s) * 10) / 10
      if (!(w > 1 && h > 1)) return
      setSize((prev) => (Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5 ? prev : { w, h }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(svg)
    return () => ro.disconnect()
  }, [ref])
  return size
}

/**
 * Returns the curve's y at x, linearly interpolated between the two surrounding points.
 * Points are sorted by x; x outside the curve is clamped to the first/last point, and a
 * vertical segment (dx < 1e-9) takes the right-hand point's y.
 */
export function interpYAtX(pts: Point[], x: number): number {
  if (pts.length === 0) return 0
  if (pts.length === 1) return pts[0].y
  if (x <= pts[0].x) return pts[0].y
  const last = pts[pts.length - 1]
  if (x >= last.x) return last.y
  let lo = 0
  let hi = pts.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (pts[mid].x <= x) lo = mid
    else hi = mid
  }
  const a = pts[lo]
  const b = pts[hi]
  const dx = b.x - a.x
  if (dx < 1e-9) return b.y
  return a.y + (b.y - a.y) * ((x - a.x) / dx)
}

export interface LfoCursorLive {
  oneShot: boolean
  running: boolean
  elapsed: number
  delay: number
  rawCycles: number
  /** Integrated 0..1 phase for One-Shot cursors (falls back to elapsed/period when omitted). */
  phase?: number
  /** True once a One-Shot finished its cycle and holds phase 0. */
  oneShotDone?: boolean
}

/**
 * Maps the live LFO state onto the drawn LFO picture's x coordinate (0..1).
 * - One-Shot walks the whole shape window in real time (delay -> 1 cycle -> held tail).
 * - Looping walks through Delay first, then maps the raw cycle count across the drawn
 *   `shape.cycles` cycles (the picture is a multi-cycle window when Rate > 0.5 Hz), so
 *   one real cycle advances exactly one drawn cycle and `interpYAtX` stays on the line.
 */
export function lfoCursorX(shape: LfoShape, live: LfoCursorLive): number {
  if (live.oneShot) {
    // One-Shot: walk the Delay band, then map the incrementally integrated phase onto the
    // drawn single-cycle span [delay/window .. (delay+period)/window]. After the cycle the
    // picture holds phase 0 from endT/window onward (see lfoShape), so park the dot at the
    // start of that held tail to stay on the drawn curve.
    if (live.delay > 0 && shape.delayX > 0.004 && live.elapsed < live.delay) {
      if (!live.running) return 0
      return Math.max(0, Math.min(shape.delayX, (live.elapsed / live.delay) * shape.delayX))
    }
    const cycleSpan = shape.period > 1e-9 ? shape.period / Math.max(1e-9, shape.window) : 0
    const endX = Math.max(0, Math.min(1, shape.delayX + cycleSpan))
    if (live.oneShotDone) return endX
    const phase = live.phase ?? Math.max(0, Math.min(1, (live.elapsed - live.delay) / Math.max(1e-9, shape.period)))
    return shape.delayX + Math.max(0, Math.min(1, phase)) * cycleSpan
  }
  const span = Math.max(0, 1 - shape.delayX)
  if (live.delay > 0 && shape.delayX > 0.004) {
    if (!live.running) return 0
    if (live.elapsed < live.delay) return (live.elapsed / live.delay) * shape.delayX
  }
  const cycles = shape.cycles > 1e-9 ? shape.cycles : 1
  const wrapped = ((live.rawCycles % cycles) + cycles) % cycles
  return shape.delayX + (wrapped / cycles) * span
}

/** Pointer position in the SVG's viewBox units. */
function svgPoint(svg: SVGSVGElement, e: React.PointerEvent): { x: number; y: number } {
  const r = svg.getBoundingClientRect()
  const vb = svg.viewBox.baseVal
  const w = vb && vb.width > 0 ? vb.width : W
  const h = vb && vb.height > 0 ? vb.height : H
  return { x: ((e.clientX - r.left) / r.width) * w, y: ((e.clientY - r.top) / r.height) * h }
}

/**
 * A draggable point. `begin` snapshots what the drag starts from; `move` gets that, the drag
 * offset and the pointer position, all in viewBox units.
 */
function Handle<T>({
  cx,
  cy,
  r = 3,
  title,
  begin,
  move,
}: {
  cx: number
  cy: number
  r?: number
  title: string
  begin: () => T
  move: (start: T, d: { dx: number; dy: number; x: number; y: number }) => void
}) {
  const drag = useRef<{ x: number; y: number; start: T } | null>(null)
  const { beginGesture, endGesture } = useGesture()
  return (
    <circle
      cx={cx}
      cy={cy}
      r={r}
      className="screen__handle"
      onPointerDown={(e) => {
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = svgPoint(e.currentTarget.ownerSVGElement!, e)
        beginGesture()
        drag.current = { ...p, start: begin() }
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        const p = svgPoint(e.currentTarget.ownerSVGElement!, e)
        move(drag.current.start, { dx: p.x - drag.current.x, dy: p.y - drag.current.y, ...p })
      }}
      onPointerUp={() => {
        drag.current = null
        endGesture()
      }}
      onPointerCancel={() => {
        drag.current = null
        endGesture()
      }}
    >
      <title>{title}</title>
    </circle>
  )
}

function EnvelopeGraph({ patch, env }: { patch: Patch; env: number }) {
  const set = useEditor((s) => s.set)
  const svgRef = useRef<SVGSVGElement>(null)
  const { w, h } = useSvgSize(svgRef)
  const gid = useId().replace(/:/g, '')
  // Drawn in real pixel units of the box it is given: the envelope reshapes with the card's
  // aspect ratio instead of being stretched from a fixed 360x140 drawing.
  const ex = (x: number) => PAD + x * (w - 2 * PAD)
  const ey = (y: number) => h - PAD - y * (h - 2 * PAD)
  const epath = (pts: Point[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${ex(p.x).toFixed(1)},${ey(p.y).toFixed(1)}`).join(' ')
  const { points, marks, sustain } = envelopeShape(patch, env)
  const p = `env${env}`
  const timeKey = (name: string) => `${p}${name}sync${patch.get(`${p}bpmsync`) ? 'on' : 'off'}`
  /** A time follows the drag like a dial: the full width is about the whole range. */
  const time = (name: string) => {
    const key = timeKey(name)
    const def = param(key)
    return {
      begin: () => patch.get(key),
      move: (start: number, { dx }: { dx: number }) => set(key, start + (dx * (def.max - def.min)) / (w - 2 * PAD)),
    }
  }
  /** Dragging a segment's middle bends it; `sign` is which way is a fast start. */
  const curve = (name: string, sign: 1 | -1) => ({
    begin: () => patch.get(`${p}${name}curve`),
    move: (start: number, { dy }: { dy: number }) => set(`${p}${name}curve`, start + sign * dy * 1.2),
  })
  const mid = (a: number, b: number, from: number, to: number) => {
    const x = (marks[a] + marks[b]) / 2
    const near = points.reduce((best, q) => (Math.abs(q.x - x) < Math.abs(best.x - x) ? q : best), points[0])
    return { cx: ex(x), cy: ey(from === to ? from : near.y) }
  }
  const envLiveKey = useSyncExternalStore(subscribeLiveMod, () => {
    const st = getEnvLiveState(env - 1)
    return `${getDrawBpm()}:${st.phase}:${Math.round(st.level * 100)}:${Math.round(st.playhead * 200)}`
  })
  const envLive = getEnvLiveState(env - 1)
  void envLiveKey
  const playheadX = envLive.phase !== 'idle' ? envLive.playhead : null
  // Keep the dot exactly on the drawn envelope curve even when a Reset-Off retrigger
  // continues from a non-zero level (fast repeated notes): using raw live level would lift
  // the dot above the attack curve and look misaligned.
  const playheadY = playheadX !== null ? interpYAtX(points, playheadX) : 0
  const compact = Math.min(w, h) < 64
  const loop = Math.round(patch.get(`${p}loop`) || 0)
  const legato = patch.get(`${p}legato`) !== 0
  const badges = [loop > 0 ? (loop >= 50 ? 'LOOP ∞' : `LOOP ${loop + 1}`) : '', legato ? 'LEGATO' : '']
    .filter(Boolean)
    .join(' · ')
  const area = `${epath(points)} L${w - PAD},${h - PAD} L${PAD},${h - PAD} Z`
  const stageLabels = ['D', 'A', 'H', 'D', 'S', 'R']
  return (
    <svg ref={svgRef} viewBox={`0 0 ${w} ${h}`} className="screen__graph screen__graph--edit screen__graph--env" aria-label={`Envelope ${env}: drag the points to edit`}>
      <defs>
        <linearGradient id={`${gid}-area`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#53dcf2" stopOpacity="0.38" />
          <stop offset="70%" stopColor="#36d4ea" stopOpacity="0.10" />
          <stop offset="100%" stopColor="#36d4ea" stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {marks.slice(1, -1).map((m, i) => (
        <line key={i} x1={ex(m)} x2={ex(m)} y1={PAD} y2={h - PAD} className="screen__grid" />
      ))}
      <line x1={PAD} x2={w - PAD} y1={ey(0.5)} y2={ey(0.5)} className="screen__grid screen__grid--soft" />
      <line x1={PAD} x2={w - PAD} y1={PAD} y2={PAD} className="screen__grid screen__grid--soft" />
      <line x1={PAD} x2={w - PAD} y1={h - PAD} y2={h - PAD} className="screen__grid" />
      <path d={area} className="screen__area screen__area--gradient" style={{ fill: `url(#${gid}-area)` }} />
      <path d={epath(points)} className="screen__line" />
      {!compact && stageLabels.map((lbl, i) => {
        const x0 = ex(marks[i])
        const x1 = ex(marks[i + 1])
        return x1 - x0 > 10 ? (
          <text key={i} x={(x0 + x1) / 2} y={h - 2.5} textAnchor="middle" className="screen__stage-label">
            {lbl}
          </text>
        ) : null
      })}
      {badges && (
        <text x={PAD + 3} y={PAD + (compact ? 7 : 8)} className="screen__badge">
          {badges}
        </text>
      )}
      {playheadX !== null && (
        <>
          <circle
            cx={ex(playheadX)}
            cy={ey(playheadY)}
            r={compact ? 3.4 : 5.4}
            className="screen__playhead-halo"
          />
          <circle
            cx={ex(playheadX)}
            cy={ey(playheadY)}
            r={compact ? 1.8 : 3}
            className="screen__playhead-dot"
          />
        </>
      )}
      {/* Later handles sit on top where they meet: Attack wins over Delay and Hold at 0. */}
      <Handle cx={ex(marks[1])} cy={ey(0)} title="Delay" {...time('delay')} />
      <Handle cx={ex(marks[3])} cy={ey(1)} title="Hold" {...time('hold')} />
      <Handle cx={ex(marks[2])} cy={ey(1)} title="Attack" {...time('attack')} />
      <Handle
        cx={ex(marks[4])}
        cy={ey(sustain)}
        title="Decay (sideways), Sustain (up and down)"
        begin={() => patch.get(timeKey('decay'))}
        move={(start, { dx, y }) => {
          const key = timeKey('decay')
          const def = param(key)
          set(key, start + (dx * (def.max - def.min)) / (w - 2 * PAD))
          set(`${p}sustain`, (1 - (y - PAD) / (h - 2 * PAD)) * 1024)
        }}
      />
      <Handle cx={ex(marks[6])} cy={ey(0)} title="Release" {...time('release')} />
      <Handle r={2.5} {...mid(1, 2, 0, 1)} title="Attack curve (up and down)" {...curve('atk', -1)} />
      <Handle r={2.5} {...mid(3, 4, 1, sustain)} title="Decay curve (up and down)" {...curve('dec', 1)} />
      <Handle r={2.5} {...mid(5, 6, sustain, 0)} title="Release curve (up and down)" {...curve('rel', 1)} />
    </svg>
  )
}


function LfoGraph({ patch, lfo }: { patch: Patch; lfo: number }) {
  const svgRef = useRef<SVGSVGElement>(null)
  const { w, h } = useSvgSize(svgRef)
  const gid = useId().replace(/:/g, '')
  const mods = useModulations()
  const motionState = useMotionState()
  const liveOn = isMotionActive(motionState, 'liveValues')
  const set = useEditor((s) => s.set)
  const p = `lfo${lfo}`
  const waveKey = `${p}wave`
  const waveDef = param(waveKey)
  const waveValue = Math.round(patch.get(waveKey))
  const waveChoices = choicesOf(waveDef)
  const [waveOpen, setWaveOpen] = useState(false)
  const waveRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!waveOpen) return
    const onDown = (e: PointerEvent) => {
      if (!waveRef.current?.contains(e.target as Node)) setWaveOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWaveOpen(false)
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [waveOpen])
  const sync = patch.get(`${p}bpmsync`) !== 0
  const rateKey = `${p}ratesync${sync ? 'on' : 'off'}`
  const delayKey = `${p}delaysync${sync ? 'on' : 'off'}`
  const fadeKey = `${p}fadeinsync${sync ? 'on' : 'off'}`
  const curveKeys = [rateKey, delayKey, fadeKey, `${p}level`, `${p}phase`, `${p}wave`, `${p}smooth`, `${p}steps`, `${p}quantize`]
  // Rate modulation moves the playhead (integrated live rate) and the Rate knob's live ring,
  // but must NOT rebuild the static waveform geometry (shape.cycles/window stay fixed).
  const liveKeys = curveKeys.filter((k) => k !== rateKey && (mods.get(k)?.length ?? 0) > 0)
  // Always subscribe while mounted so the real-time LFO playhead cursor stays animated.
  useSyncExternalStore(subscribeLiveMod, () => {
    const st = getLfoLiveState(lfo - 1)
    const pos = st.oneShot
      ? `${Math.round(Math.max(0, Math.min(1, st.phase)) * 1000)}:${Math.round(
          (st.elapsed / Math.max(0.001, st.window)) * 1000,
        )}:${st.oneShotDone ? 1 : 0}`
      : Math.round(st.rawCycles * 1000)
    const delayTick = st.delay > 0 && st.elapsed < st.delay ? Math.round((st.elapsed / st.delay) * 100) : 100
    const base = `${getDrawBpm()}:${pos}:${delayTick}:${st.running ? 1 : 0}`
    return liveKeys.length ? `${base}|${liveKeys.map((k) => getLiveDelta(k)).join('|')}` : base
  })
  const lfoLive = getLfoLiveState(lfo - 1)
  const valueOf = (key: string) => (liveOn ? liveParamValue(key, patch.get(key)) : patch.get(key))
  // Static picture geometry always uses the base Rate; live Rate modulation only moves the
  // integrated playhead, preventing the waveform window from squeezing/stretching every tick.
  const shapeValueOf = (key: string) => (key === rateKey ? patch.get(key) : valueOf(key))
  const drawBpm = getDrawBpm()
  // Cache key covers every parameter that affects the static LFO waveform geometry.
  // Moving the live playhead cursor NEVER rebuilds lfoShape() or the SVG <path> strings.
  const shapeKey = [
    lfo,
    w,
    h,
    drawBpm,
    sync ? 1 : 0,
    Math.round(patch.get(rateKey) * 100),
    Math.round(valueOf(delayKey) * 100),
    Math.round(valueOf(fadeKey) * 100),
    Math.round(valueOf(`${p}level`) * 100),
    Math.round(valueOf(`${p}phase`) * 10),
    Math.round(valueOf(`${p}wave`)),
    Math.round(valueOf(`${p}smooth`)),
    Math.round(valueOf(`${p}steps`)),
    Math.round(valueOf(`${p}quantize`)),
    Math.round(valueOf(`${p}oneshot`)),
  ].join(':')
  const compact = Math.min(w, h) < 64
  const pad = Math.min(PAD, Math.max(2, Math.min(w, h) * 0.12))
  const lx = (x: number) => pad + x * (w - 2 * pad)
  const ly = (y: number) => h - pad - y * (h - 2 * pad)
  const { shape, d, area } = useMemo(() => {
    const s = lfoShape(patch, lfo, shapeValueOf)
    const pathD = s.points.map((pt, i) => `${i ? 'L' : 'M'}${lx(pt.x).toFixed(2)},${ly(pt.y).toFixed(2)}`).join(' ')
    const pathArea = `${pathD} L${lx(1).toFixed(2)},${(h - pad).toFixed(2)} L${lx(0).toFixed(2)},${(h - pad).toFixed(2)} Z`
    return { shape: s, d: pathD, area: pathArea }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapeKey])
  const stroke = compact ? 1.25 : 2
  const grid = compact ? 0.6 : 1
  // Playhead cursor: One-Shot walks the full window; looping maps raw cycles onto the drawn
  // multi-cycle span (after Delay when present). Interpolate on the drawn polyline so the
  // playhead sits exactly on the <path> between samples.
  const cursorX = lfoCursorX(shape, lfoLive)
  const cursorY = interpYAtX(shape.points, cursorX)
  const cursorPx = lx(cursorX)
  // Delay and Fade In boundaries, when either takes up visible time.
  const delayLine = shape.delayX > 0.004
  const fadeLine = shape.fadeX - shape.delayX > 0.004 && shape.fadeX < 0.996
  return (
    <Stepper
      paramKey={`lfo${lfo}wave`}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setWaveOpen(true)
      }}
    >
      <svg ref={svgRef} viewBox={`0 0 ${w} ${h}`} className="screen__graph screen__graph--lfo" aria-hidden="true">
        <defs>
          <linearGradient id={`${gid}-lfo`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff9a3c" stopOpacity="0.30" />
            <stop offset="100%" stopColor="#f18c2e" stopOpacity="0.015" />
          </linearGradient>
        </defs>
        {shape.delayX > 0.004 && (
          <rect x={lx(0)} y={pad} width={lx(shape.delayX) - lx(0)} height={h - 2 * pad} className="screen__delay-band" />
        )}
        <line x1={pad} x2={w - pad} y1={ly(0.25)} y2={ly(0.25)} className="screen__grid screen__grid--soft" style={{ strokeWidth: grid }} />
        <line x1={pad} x2={w - pad} y1={h / 2} y2={h / 2} className="screen__grid" style={{ strokeWidth: grid }} />
        <line x1={pad} x2={w - pad} y1={ly(0.75)} y2={ly(0.75)} className="screen__grid screen__grid--soft" style={{ strokeWidth: grid }} />
        <line x1={w / 2} x2={w / 2} y1={pad} y2={h - pad} className="screen__grid" style={{ strokeWidth: grid }} />
        {delayLine && (
          <line
            x1={lx(shape.delayX)}
            x2={lx(shape.delayX)}
            y1={pad}
            y2={h - pad}
            className="screen__mark"
            style={{ strokeWidth: grid }}
          />
        )}
        {fadeLine && (
          <line
            x1={lx(shape.fadeX)}
            x2={lx(shape.fadeX)}
            y1={pad}
            y2={h - pad}
            className="screen__mark"
            style={{ strokeWidth: grid }}
          />
        )}
        <path d={area} className="screen__area screen__area--gradient" style={{ fill: `url(#${gid}-lfo)` }} />
        <path d={d} className="screen__line" style={{ strokeWidth: stroke }} />
        {/* Real-time LFO phase cursor with halo and current value capsule */}
        <circle
          cx={cursorPx}
          cy={ly(cursorY)}
          r={compact ? 3.4 : 5.4}
          className={`screen__playhead-halo${lfoLive.running ? '' : ' is-idle'}`}
        />
        <circle
          cx={cursorPx}
          cy={ly(cursorY)}
          r={compact ? 1.8 : 3}
          className={`screen__playhead-dot${lfoLive.running ? '' : ' is-idle'}`}
        />
        {/* The wave's starting value; it moves with Phase, Phase shifting the curve. */}
        <circle cx={lx(shape.start.x)} cy={ly(shape.start.y)} r={compact ? 1.4 : 2.5} className="screen__start" />
      </svg>
      <div className="wave-pick" ref={waveRef}>
        <button
          type="button"
          className="screen__stepper-name wave-pick__btn"
          title={`${formatValue(waveDef, waveValue)} — click or right-click to choose wave`}
          aria-haspopup="menu"
          aria-expanded={waveOpen}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            setWaveOpen((v) => !v)
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setWaveOpen(true)
          }}
        >
          {formatValue(waveDef, waveValue)}
        </button>
        {waveOpen && (
          <div className="wave-pick__menu" role="menu" onPointerDown={(e) => e.stopPropagation()}>
            {waveChoices.map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="menuitemradio"
                aria-checked={v === waveValue}
                className={v === waveValue ? 'is-active' : undefined}
                onClick={(e) => {
                  e.stopPropagation()
                  set(waveKey, v)
                  setWaveOpen(false)
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </Stepper>
  )
}

function SingleOscWave({ patch, osc }: { patch: Patch; osc: number }) {
  const mods = useModulations()
  const typeKey = `osc${osc}type`
  const hasLive = (mods.get(typeKey)?.length ?? 0) > 0
  const delta = useSyncExternalStore(
    hasLive ? subscribeLiveMod : noopSubscribe,
    hasLive ? () => getLiveDelta(typeKey) : () => 0,
  )
  const base = patch.get(typeKey)
  const wave = hasLive ? modulatedWaveIndex(base, delta) : base
  // Keep Stepper bound to the base patch value so dragging/arrow keys never commit modulated waves.
  return (
    <Stepper paramKey={typeKey}>
      <WavePicture className="screen__wave" wave={wave} />
    </Stepper>
  )
}

function OscWave({ patch, osc }: { patch: Patch; osc: number }) {
  const scanning = osc !== 3 && patch.get(`osc${osc}mode`) === 1
  if (!scanning) return <SingleOscWave patch={patch} osc={osc} />
  return <Morph patch={patch} osc={osc} />
}

/** WaveScan: what the position plays, the two waves around it crossfaded by how far it is between them. */
function Morph({ patch, osc }: { patch: Patch; osc: number }) {
  const mods = useModulations()
  const scanKey = `osc${osc}wavscan`
  const hasLive = (mods.get(scanKey)?.length ?? 0) > 0
  const delta = useSyncExternalStore(
    hasLive ? subscribeLiveMod : noopSubscribe,
    hasLive ? () => getLiveDelta(scanKey) : () => 0,
  )
  const scanValue = liveParamValue(scanKey, patch.get(scanKey), delta)
  const m = morphAt(patch, osc, scanValue)
  const recorded = useWaveCycles()
  const label = m ? `WaveScan between wave ${m.from.slot}${m.to ? ` and ${m.to.slot}` : ''}` : 'WaveScan'
  // With the recordings: the mixed cycle, as a scope shows it. Until then: the two pictures crossfaded.
  if (recorded && m) {
    return (
      <div className="screen__morph" role="img" aria-label={label}>
        <WaveMorphPicture className="screen__morph-layer" from={m.from.wave} to={m.to?.wave} towards={m.towards} />
      </div>
    )
  }
  const layer = (wave: number | 'silence' | undefined, opacity: number) =>
    wave === undefined || opacity <= 0 ? null : wave === 'silence' ? (
      <div className="screen__morph-layer screen__silence" style={{ opacity }}>
        Silence
      </div>
    ) : (
      <WavePicture className="screen__morph-layer" wave={wave} style={{ opacity }} />
    )
  return (
    <div className="screen__morph" role="img" aria-label={label}>
      {layer(m?.from.wave, 1 - (m?.towards ?? 0))}
      {layer(m?.to?.wave, m?.towards ?? 0)}
    </div>
  )
}

const DB_TOP = 24
const DB_BOTTOM = -48

function FilterGraph({ patch, filter }: { patch: Patch; filter: 1 | 2 }) {
  const set = useEditor((s) => s.set)
  const svgRef = useRef<SVGSVGElement>(null)
  const { w, h } = useSvgSize(svgRef)
  const gid = useId().replace(/:/g, '')
  const mods = useModulations()
  const motionState = useMotionState()
  const liveOn = isMotionActive(motionState, 'filterLive')
  const f = `filter${filter}`
  const vowel = filter === 1 && [10, 16].includes(patch.get('filter1type'))
  // Live modulation only matters for params that shape the response (cutoff always can move
  // through its built-in Env 1 / LFO 1 / Keytrack amounts; the rest only when modulated).
  const curveKeys = [`${f}cutoff`, `${f}resonance`]
  if (vowel) curveKeys.push('filter1special')
  if (filter === 2) curveKeys.push('filter2morph')
  const liveKeys = curveKeys.filter((k) => (mods.get(k)?.length ?? 0) > 0)
  const builtin = ['env1amount', 'lfo1amount', 'keytrack'].some((k) => patch.get(`${f}${k}`) !== 512)
  if (builtin && !liveKeys.includes(`${f}cutoff`)) liveKeys.push(`${f}cutoff`)
  useSyncExternalStore(
    liveKeys.length ? subscribeLiveMod : noopSubscribe,
    liveKeys.length ? () => liveKeys.map((k) => getLiveDelta(k)).join('|') : zeroSnapshot,
  )

  const valueOf = (key: string) => (liveOn ? liveParamValue(key, patch.get(key)) : patch.get(key))
  const cutoff = valueOf(`${f}cutoff`)
  const resonance = valueOf(`${f}resonance`)
  const special = filter === 1 ? valueOf('filter1special') : 0
  const morph = filter === 2 ? valueOf('filter2morph') : 0
  const gain =
    filter === 1
      ? (hz: number) => filter1Gain(patch, hz, { cutoff, resonance, special })
      : (hz: number) => filter2Gain(patch, hz, { cutoff, resonance, morph })
  const curve = responseCurve(gain)

  // Draw in the box's real pixels (like the envelope/LFO graphs): the filter can be shrunk
  // sideways beside its extra knobs without stretching strokes or handles.
  const pad = Math.min(PAD, Math.max(2, Math.min(w, h) * 0.12))
  const plotW = Math.max(1, w - 2 * pad)
  const plotH = Math.max(1, h - 2 * pad)
  const gx = (x: number) => pad + x * plotW
  const dbY = (db: number) =>
    pad + ((DB_TOP - Math.max(DB_BOTTOM, Math.min(DB_TOP, db))) / (DB_TOP - DB_BOTTOM)) * plotH
  const freqX = (hz: number) => pad + (Math.log(hz / F_MIN) / Math.log(F_MAX / F_MIN)) * plotW
  /** Cutoff 0..1024 is linear in x (the graph's log axis), so a pointer's x is a cutoff value. */
  const xToValue = (x: number) => ((x - pad) / plotW) * 1024

  const d = curve.map((p, i) => `${i ? 'L' : 'M'}${gx(p.x).toFixed(1)},${dbY(p.db).toFixed(1)}`).join(' ')
  // On Vowel the sideways drag moves the formants (Formant / Control) instead of a cutoff.
  const xKey = vowel ? 'filter1special' : `${f}cutoff`
  const handleX = vowel ? gx(special / 1024) : freqX(cutoffHz(cutoff))
  const handleHz = F_MIN * (F_MAX / F_MIN) ** ((handleX - pad) / plotW)
  const handleY = dbY(20 * Math.log10(Math.max(1e-6, gain(handleHz))))
  const compact = Math.min(w, h) < 64
  return (
    <svg ref={svgRef} viewBox={`0 0 ${w} ${h}`} className="screen__graph screen__graph--edit" aria-label={`Filter ${filter}: drag the point to edit`}>
      <defs>
        <linearGradient id={`${gid}-flt`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#43dfba" stopOpacity="0.36" />
          <stop offset="72%" stopColor="#36d4ea" stopOpacity="0.10" />
          <stop offset="100%" stopColor="#36d4ea" stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {[100, 1000, 10000].map((hz) => (
        <line key={hz} x1={freqX(hz)} x2={freqX(hz)} y1={pad} y2={h - pad} className="screen__grid" />
      ))}
      <line x1={pad} x2={w - pad} y1={dbY(12)} y2={dbY(12)} className="screen__grid screen__grid--soft" />
      <line x1={pad} x2={w - pad} y1={dbY(0)} y2={dbY(0)} className="screen__grid" />
      <line x1={pad} x2={w - pad} y1={dbY(-24)} y2={dbY(-24)} className="screen__grid screen__grid--soft" />
      <line x1={handleX} x2={handleX} y1={pad} y2={h - pad} className="screen__cutoff screen__cutoff--glow" />
      <line x1={handleX} x2={handleX} y1={pad} y2={h - pad} className="screen__cutoff" />
      <path d={`${d} L${w - pad},${h - pad} L${pad},${h - pad} Z`} className="screen__area screen__area--gradient" style={{ fill: `url(#${gid}-flt)` }} />
      <path d={d} className="screen__line" />
      <circle cx={handleX} cy={handleY} r={compact ? 6 : 8} className="screen__handle-halo" />
      <Handle
        cx={handleX}
        cy={handleY}
        title={`${vowel ? 'Formant' : 'Cutoff'} (sideways), Resonance (up and down)`}
        begin={() => patch.get(`${f}resonance`)}
        move={(start, { dy, x }) => {
          set(xKey, xToValue(x))
          set(`${f}resonance`, start - dy * 8)
        }}
      />
    </svg>
  )
}

/** Shown above a module's pages when the synth's display would draw something for it. */
export function ModuleDisplay({ module }: { module: string }) {
  const patch = useEditor((s) => s.sync?.patch)
  useEditor((s) => s.sync?.revision)
  if (!patch) return null
  let m: RegExpMatchArray | null
  let body: JSX.Element | null = null
  if ((m = module.match(/^env(\d)$/))) body = <EnvelopeGraph patch={patch} env={+m[1]} />
  else if ((m = module.match(/^lfo(\d)$/))) body = <LfoGraph patch={patch} lfo={+m[1]} />
  else if ((m = module.match(/^osc(\d)$/))) body = <OscWave patch={patch} osc={+m[1]} />
  else if (module === 'filter1' || module === 'filter2') body = <FilterGraph patch={patch} filter={module === 'filter1' ? 1 : 2} />
  if (!body) return null
  return <div className="screen">{body}</div>
}
