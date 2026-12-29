// What the synth's Left display draws for envelopes and LFOs, computed from patch values.
// Pictures, not a model of the synth's DSP: times come from the display strings and the
// curves are a plausible family, close enough to read a patch at a glance.
import { formatValue } from '../params/display'
import { param, type Patch } from '../params/patch'

/** Default tempo for BPM-synced times (web version; Max for Live forwards Live's tempo). */
export const DRAW_BPM = 120
let activeBpm = DRAW_BPM
export function getDrawBpm(): number {
  return activeBpm
}
export function setDrawBpm(bpm: number): void {
  const n = Number(bpm)
  if (Number.isFinite(n) && n >= 1 && n <= 1000) activeBpm = n
}

/** A displayed time in seconds: "0ms", "448ms", "2.17s", or a synced "1/16 D", "1/2 T", "64" (whole notes). */
export function displayedSeconds(text: string): number {
  const t = text.trim()
  let m: RegExpMatchArray | null
  if ((m = t.match(/^([\d.]+)\s*ms$/))) return Number(m[1]) / 1000
  if ((m = t.match(/^([\d.]+)\s*s$/))) return Number(m[1])
  const beat = 60 / activeBpm
  if ((m = t.match(/^(\d+)\/(\d+)\s*([DT])?$/))) {
    const wholeNotes = Number(m[1]) / Number(m[2])
    const dotted = m[3] === 'D' ? 1.5 : m[3] === 'T' ? 2 / 3 : 1
    return wholeNotes * 4 * beat * dotted
  }
  if ((m = t.match(/^(\d+)$/))) return Number(m[1]) * 4 * beat
  return 0
}

/** The seconds a time param shows, whichever of its sync-off / sync-on keys is active. */
function seconds(patch: Patch, prefix: string, name: string): number {
  const key = patch.get(`${prefix}bpmsync`) ? `${prefix}${name}syncon` : `${prefix}${name}syncoff`
  return displayedSeconds(formatValue(param(key), patch.get(key)))
}

/**
 * Fraction of a segment's travel at time fraction x. `curve` is the stored 0..128 (64 =
 * linear); above 64 bends towards a fast start for every stage. Edisyn notes the synth labels
 * the attack's two sides the other way round from decay/release, but they behave alike.
 */
export function curveAt(x: number, curve: number): number {
  const a = -(curve - 64) / 12
  if (Math.abs(a) < 1e-3) return x
  return (Math.exp(a * x) - 1) / (Math.exp(a) - 1)
}

/** Width a 0 ms attack, decay or release keeps, as a share of the graph. */
const MIN_STAGE = 0.03
/** Envelopes whose stages add up (in square roots of seconds) to this fill the width; longer ones are compressed. */
const FULL_SCALE_ROOT = Math.sqrt(8)

export interface Point {
  x: number
  y: number
}

export interface EnvelopeShape {
  points: Point[]
  /** x positions where the stages start: delay, attack, hold, decay, sustain, release, end. */
  marks: number[]
  sustain: number
}

/**
 * Points in 0..1 on both axes. Stage widths follow the square root of their times on a fixed
 * scale, so a 30 s release doesn't flatten a 5 ms attack to nothing and a 0 ms stage is a
 * near-vertical edge; only an envelope too long for the graph is compressed to fit. The
 * sustain gets a fixed share.
 */
export function envelopeShape(patch: Patch, env: number, steps = 24): EnvelopeShape {
  const p = `env${env}`
  const t = {
    delay: seconds(patch, p, 'delay'),
    attack: seconds(patch, p, 'attack'),
    hold: seconds(patch, p, 'hold'),
    decay: seconds(patch, p, 'decay'),
    release: seconds(patch, p, 'release'),
  }
  const sustain = Math.min(1, patch.get(`${p}sustain`) / 1024)
  const quantize = patch.get(`${p}quantize`)
  const q = (v: number) => (quantize > 0 ? quantizeLfoValue(v * 2 - 1, quantize) * 0.5 + 0.5 : v)
  const SUSTAIN_WIDTH = 0.18
  // Delay, attack, hold, decay, (sustain), release. Attack, decay and release keep a sliver
  // even at 0 ms so their handles stay apart; delay and hold vanish at 0.
  const roots = [t.delay, t.attack, t.hold, t.decay, 0, t.release].map(Math.sqrt)
  const minimum = [0, MIN_STAGE, 0, MIN_STAGE, 0, MIN_STAGE]
  const room = 1 - SUSTAIN_WIDTH - minimum.reduce((a, b) => a + b, 0)
  const total = roots.reduce((a, b) => a + b, 0)
  const scale = Math.min(room / FULL_SCALE_ROOT, total > 0 ? room / total : Infinity)
  const xs = [0]
  for (const [i, root] of roots.entries()) xs.push(xs[i] + (i === 4 ? SUSTAIN_WIDTH : minimum[i] + root * scale))

  const points: Point[] = [{ x: 0, y: 0 }, { x: xs[1], y: 0 }]
  const segment = (x0: number, x1: number, y0: number, y1: number, curve: number) => {
    for (let i = 1; i <= steps; i++) {
      const f = i / steps
      points.push({ x: x0 + (x1 - x0) * f, y: q(y0 + (y1 - y0) * curveAt(f, curve)) })
    }
  }
  segment(xs[1], xs[2], 0, 1, patch.get(`${p}atkcurve`))
  points.push({ x: xs[3], y: q(1) })
  segment(xs[3], xs[4], 1, sustain, patch.get(`${p}deccurve`))
  points.push({ x: xs[5], y: q(sustain) })
  segment(xs[5], xs[6], sustain, 0, patch.get(`${p}relcurve`))
  return { points, marks: xs, sustain: q(sustain) }
}

/** LFO waves in the synth's order (lfoNwave). */
const SINE = 0, TRIANGLE = 1, SAW_UP = 2, SAW_DOWN = 3, SQUARE = 4, PULSE_27 = 5, PULSE_13 = 6
const SAMPLE_HOLD = 7, NOISE = 8, RANDOM = 9, STEP = 10

/** Deterministic "random" so the picture doesn't change on every render. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return (s - Math.floor(s)) * 2 - 1
}

/** Optional value accessor so callers can pass live-modulated parameter values instead of raw patch values. */
export type ParamValueFn = (key: string) => number

/** Quantizes a normalized LFO value (-1..1) to Hydrasynth's discrete levels (0=Off, 1..8 -> 257..3 levels). */
export function quantizeLfoValue(v: number, quantizeIndex: number): number {
  const q = Math.round(quantizeIndex)
  if (q <= 0 || q > 8) return v
  const half = (1 << (9 - q)) / 2 // 128, 64, 32, 16, 8, 4, 2, 1
  return Math.max(-1, Math.min(1, Math.round(v * half) / half))
}

/** One value (-1..1) of LFO `lfo`'s wave at cycle position c (any real; 1 = one cycle). */
export function lfoAt(patch: Patch, lfo: number, c: number, valueOf?: ParamValueFn): number {
  const get = valueOf ?? ((k: string) => patch.get(k))
  const p = `lfo${lfo}`
  const wave = Math.round(get(`${p}wave`))
  const phase = c + get(`${p}phase`) / 360
  const u = phase - Math.floor(phase)
  let raw = 0
  switch (wave) {
    case SINE:
      raw = Math.sin(2 * Math.PI * u)
      break
    case TRIANGLE:
      raw = u < 0.25 ? 4 * u : u < 0.75 ? 2 - 4 * u : 4 * u - 4
      break
    case SAW_UP:
      raw = 2 * u - 1
      break
    case SAW_DOWN:
      raw = 1 - 2 * u
      break
    case SQUARE:
      raw = u < 0.5 ? 1 : -1
      break
    case PULSE_27:
      raw = u < 0.60 ? 1 : -1
      break
    case PULSE_13:
      raw = u < 0.13 ? 1 : -1
      break
    case SAMPLE_HOLD:
      raw = hash(Math.floor(phase * 4))
      break
    case NOISE:
      raw = hash(Math.floor(phase * 64))
      break
    case RANDOM: {
      const i = Math.floor(phase * 4)
      const f = phase * 4 - i
      const s = (1 - Math.cos(Math.PI * f)) / 2
      raw = hash(i) * (1 - s) + hash(i + 1) * s
      break
    }
    case STEP: {
      const count = Math.max(2, Math.min(64, Math.round(get(`${p}steps`))))
      const at = (i: number) => (get(`${p}step${(((i % count) + count) % count) + 1}`) - 512) / 512
      const pos = u * count
      const i = Math.floor(pos)
      // Smooth (0..127) glides from one step into the next over that share of the step.
      const glide = Math.max(0, Math.min(1, get(`${p}smooth`) / 127))
      const f = pos - i
      if (glide <= 0 || f < 1 - glide) raw = at(i)
      else {
        const g = (f - (1 - glide)) / glide
        raw = at(i) + (at(i + 1) - at(i)) * g
      }
      break
    }
    default:
      raw = 0
  }
  return quantizeLfoValue(raw, get(`${p}quantize`))
}

/** The LFO's level as 0..1 of full depth (lfoNlevel 0..1024). */
export const lfoLevel = (patch: Patch, lfo: number, valueOf?: ParamValueFn) => {
  const get = valueOf ?? ((k: string) => patch.get(k))
  return Math.max(0, Math.min(1, get(`lfo${lfo}level`) / 1024))
}

/** Seconds the LFO picture spans when its Rate fits in it: 2 s at the default 120 BPM tempo. */
export const LFO_WINDOW = 2
/** Readability cap on cycles in one picture; past it faster Rates share the same dense view. */
export const LFO_MAX_CYCLES = 16

/**
 * Seconds of one cycle from the LFO's synced Rate labels: "1/4", "1/4 D", "1/4 T", or a
 * plain number. Unlike the envelope and Delay / Fade In tables, the synced Rate table lists
 * its plain numbers at the fast end: 64, 32, 24, 16, 12, 8 cycles per whole note.
 */
function lfoRateDivisionSeconds(text: string): number {
  const t = text.trim()
  const beat = 60 / activeBpm
  let m: RegExpMatchArray | null
  if ((m = t.match(/^(\d+)\/(\d+)\s*([DT])?$/))) {
    const wholeNotes = Number(m[1]) / Number(m[2])
    const dotted = m[3] === 'D' ? 1.5 : m[3] === 'T' ? 2 / 3 : 1
    return wholeNotes * 4 * beat * dotted
  }
  if ((m = t.match(/^(\d+)$/))) {
    const n = Number(m[1])
    return n > 0 ? (4 / n) * beat : 0
  }
  return 0
}

/** The LFO's rate in Hz, from whichever of its free (Hz) or BPM-synced Rate params is active. */
export function lfoRateHz(patch: Patch, lfo: number, valueOf?: ParamValueFn): number {
  const get = valueOf ?? ((k: string) => patch.get(k))
  const p = `lfo${lfo}`
  const sync = get(`${p}bpmsync`) !== 0
  const key = `${p}ratesync${sync ? 'on' : 'off'}`
  const def = param(key)
  const text = formatValue(def, Math.max(def.min, Math.min(def.max, Math.round(get(key))))).trim()
  if (sync) {
    const sec = lfoRateDivisionSeconds(text)
    if (sec > 0) return 1 / sec
  } else {
    const hz = parseFloat(text.replace(',', '.'))
    if (Number.isFinite(hz) && hz > 0) return hz
  }
  return 1
}

/** Seconds before the wave starts (the LFO's Delay), from the active free or synced param. */
export function lfoDelaySeconds(patch: Patch, lfo: number, valueOf?: ParamValueFn): number {
  const get = valueOf ?? ((k: string) => patch.get(k))
  const p = `lfo${lfo}`
  const key = `${p}delaysync${get(`${p}bpmsync`) ? 'on' : 'off'}`
  const def = param(key)
  return displayedSeconds(formatValue(def, Math.max(def.min, Math.min(def.max, Math.round(get(key))))))
}

/** Seconds the LFO takes to fade in (its Fade In), from the active free or synced param. */
export function lfoFadeSeconds(patch: Patch, lfo: number, valueOf?: ParamValueFn): number {
  const get = valueOf ?? ((k: string) => patch.get(k))
  const p = `lfo${lfo}`
  const sync = get(`${p}bpmsync`) !== 0
  const key = `${p}fadeinsync${sync ? 'on' : 'off'}`
  const def = param(key)
  const text = formatValue(def, Math.max(def.min, Math.min(def.max, Math.round(get(key))))).trim()
  // Un-synced Fade In is shown as whole milliseconds without a unit ("5943" = 5.943 s).
  if (!sync && /^[\d.]+$/.test(text)) return Number(text) / 1000
  return displayedSeconds(text)
}

export interface LfoShape {
  /** Points in 0..1 on both axes; y = 0.5 is the LFO's zero, 0 and 1 its swing at full Level. */
  points: Point[]
  /** Where the Delay ends and the wave starts, 0..1 across the picture. */
  delayX: number
  /** Where the Fade In reaches full level, 0..1 across the picture. */
  fadeX: number
  /** Where the wave starts (after Delay), in the picture's x and y. */
  start: Point
  /** Seconds the picture spans. */
  window: number
  /** One LFO cycle in seconds at the displayed (static) Rate. */
  period: number
  /** Cycles drawn across the time after Delay: 1..LFO_MAX_CYCLES (always 1 in One-Shot). */
  cycles: number
  oneShot: boolean
}

/**
 * The LFO's picture on a time axis: flat during Delay, amplitude ramp during Fade In, then
 * full swing scaled by Level, at the actual Rate (free Hz or BPM-synced division). The window
 * is 2 s at the default 120 BPM, widened for slow Rates or a long Delay / Fade In so at least a whole
 * cycle is visible after the fade completes; past LFO_MAX_CYCLES the drawn cycles are capped.
 * One-Shot draws a single cycle, then holds the value it ended on. Trig Sync only decides
 * when the LFO re-triggers, which a still picture cannot show.
 */
export function lfoShape(patch: Patch, lfo: number, valueOf?: ParamValueFn): LfoShape {
  const get = valueOf ?? ((k: string) => patch.get(k))
  const p = `lfo${lfo}`
  const wave = Math.round(get(`${p}wave`))
  const steps = wave === STEP ? Math.max(2, Math.min(64, Math.round(get(`${p}steps`)))) : 0
  const rateHz = lfoRateHz(patch, lfo, get)
  // Step LFO (wave=10): Rate is the per-step rate (Manual p.58), so one full pass over all
  // steps takes `steps` Rate periods and its effective frequency is rateHz / steps.
  const hz = wave === STEP ? rateHz / steps : rateHz
  const period = 1 / hz
  const delay = lfoDelaySeconds(patch, lfo, get)
  const fade = lfoFadeSeconds(patch, lfo, get)
  const level = lfoLevel(patch, lfo, get)
  // One-Shot On plays one cycle and stops; Step (the one-shot option for the Step wave) is
  // drawn the same way, as a single cycle.
  const oneShot = Math.round(get(`${p}oneshot`)) !== 0
  const window = oneShot
    ? delay + fade + 2 * period
    : Math.max(LFO_WINDOW, period, delay + fade + period)
  const active = window - delay
  const cycles = oneShot ? 1 : Math.min(active * hz, LFO_MAX_CYCLES)
  const perCycle = Math.max(48, steps * 2)
  // Keep at least 48 samples per cycle up to LFO_MAX_CYCLES (16), so fast LFOs stay smooth.
  const N = Math.min(768, Math.max(96, Math.ceil(cycles * perCycle)))

  const envelope = (t: number) => {
    if (t < delay) return 0
    return fade > 0 ? Math.min(1, (t - delay) / fade) : 1
  }
  const yAt = (t: number, forceEnd = false): number => {
    if (t < delay) return 0.5
    // One-Shot runs its cycle in real time and then returns to its initial value (phase 0);
    // otherwise past the cycle cap the drawn cycles are squeezed into the window rather than dropped.
    const rawC = (t - delay) * hz
    const c = oneShot ? (forceEnd ? 1 - 1e-6 : rawC >= 1 ? 0 : rawC) : ((t - delay) / active) * cycles
    return 0.5 + 0.5 * level * envelope(t) * lfoAt(patch, lfo, c, get)
  }

  const points: Point[] = []
  if (delay > 0) points.push({ x: 0, y: 0.5 }, { x: delay / window, y: 0.5 })
  if (oneShot) {
    for (let i = 0; i <= N; i++) {
      const t = delay + (i / N) * period
      points.push({ x: t / window, y: yAt(t, i === N) })
    }
    // After the cycle finishes, the LFO returns to its initial value (phase 0).
    const endT = delay + period
    points.push({ x: endT / window, y: yAt(endT) })
    // After the cycle the held initial value only changes with Fade In (a straight ramp).
    const fadeEnd = delay + fade
    if (fadeEnd > endT + 1e-9 && fadeEnd < window) points.push({ x: fadeEnd / window, y: yAt(fadeEnd) })
    points.push({ x: 1, y: yAt(window) })
  } else {
    for (let i = 0; i <= N; i++) {
      const t = delay + (i / N) * active
      points.push({ x: t / window, y: yAt(t) })
    }
  }
  return {
    points,
    delayX: delay / window,
    fadeX: Math.min(1, (delay + fade) / window),
    start: { x: delay / window, y: yAt(delay) },
    window,
    period,
    cycles,
    oneShot,
  }
}
