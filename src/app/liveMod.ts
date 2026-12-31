// Live (simulated) modulation values for the white dial ring.
//
// The Hydrasynth never streams its internal modulation sources over MIDI, so this module
// estimates them in software from the open patch + note/controller traffic passing through
// the device:
//   - Macros: exact patch panel value.
//   - Envelopes 1-5: ADSR+Delay+Hold, gated by MIDI notes arriving through the Max device.
//   - LFOs 1-5: free-running waves built from the patch's wave / rate / level / steps.
//   - Mod wheel, pitch bend, aftertouch, velocity, keytrack, CCs: from live MIDI.
//   - Mod matrix routes, macro assignments, and the filters' built-in Env 1 / LFO 1 amounts
//     and keytrack are summed into one normalized offset per parameter.
import { choicesOf, formatValue } from '../params/display'
import { PARAM_BY_KEY, param, type Patch } from '../params/patch'
import { curveAt, envelopeShape, getDrawBpm, lfoDelaySeconds, lfoFadeSeconds, lfoRateHz, quantizeLfoValue, setDrawBpm } from '../ui/shapes'
import { DESTINATION_KEYS, MACROS, MACRO_SLOTS, MATRIX_ROUTES } from '../ui/modDestinations'
import { onLiveMidi, onLiveTempo, type LiveMidiMsg } from '../midi/maxBridge'
import { useEditor } from './store'

const QUANT = 1024
const TICK_MS = 33

type EnvPhase = 'idle' | 'delay' | 'attack' | 'hold' | 'decay' | 'sustain' | 'release'
interface EnvState {
  phase: EnvPhase
  level: number
  from: number
  /** Level the current attack starts from (0 normally, or current level with Reset off). */
  attackFrom: number
  /** Completed loops of the attack/hold/decay cycle (Loop). */
  loopCount: number
  /** Playhead x (0..1) where Release started, so early release never teleports. */
  releaseFromX: number
  t: number
}
interface EnvSpec {
  delay: number
  attack: number
  hold: number
  decay: number
  release: number
  sustain: number
  atkCurve: number
  decCurve: number
  relCurve: number
  quantize: number
  legato: boolean
  reset: boolean
  loop: number
  trigSrcs: number[]
}

const envStates: EnvState[] = Array.from({ length: 5 }, () => ({
  phase: 'idle', level: 0, from: 0, attackFrom: 0, loopCount: 0, releaseFromX: 0, t: 0,
}))
const envVals = new Float32Array(5)
// Float64 so raw cycle counts stay precise during long high-rate runs.
const lfoPhase = new Float64Array(5)
const lfoVals = new Float32Array(5)
const lfoElapsed = new Float64Array(5)
const lfoRunning = [false, false, false, false, false]
/** Index of the step held in One-Shot = Step mode (-1 before the first trigger). */
const lfoStepIndex = new Float32Array(5).fill(-1)
/** True once a One-Shot LFO has completed its single cycle and is holding phase 0. */
const lfoOneShotDone = [false, false, false, false, false]

const held = new Set<number>()
let sustainPedal = false
// Per-note modulation state (focus-note policy): the displayed value of a per-note source
// (Poly Aftertouch, Note-On Velocity, Keytrack) always follows the most recent Note-On, not
// whichever note happened to send the latest message. Records of released non-focus notes are
// pruned; the focus note's record is kept after release so the ring stays fixed until the
// next Note-On.
interface NoteLiveState {
  vel: number
  polyAt: number
  ch: number
  mpeX: number
  mpeY: number
  mpeYStart: number | null
}
const noteState = new Map<number, NoteLiveState>()
const channelNote = new Map<number, number>()
let focusNote = 60
let lastOffVel = 0
let aftertouch = 0
let pitchBend = 0
let mpeX = 0
let mpeYAbs = 0
let mpeYRel = 0
const cc = new Float32Array(128)

let snapshot = new Map<string, number>()
let lastTick: number | null = null
let timer: ReturnType<typeof setInterval> | null = null
let midiBound = false
const listeners = new Set<() => void>()

let nowFn: () => number = () => performance.now() / 1000
const engineNow = () => nowFn()

// ---------- time tables (ms/s and tempo divisions) ----------
function parseMsS(s: string): number {
  const m = /^(-?[\d.]+)\s*(ms|s)$/i.exec(s.trim())
  if (!m) return 0
  const v = parseFloat(m[1])
  return m[2].toLowerCase() === 'ms' ? v / 1000 : v
}

/**
 * Seconds for a tempo-division label. `'env'` tables list plain numbers at the slow end
 * (N bars); `'lfo'` tables list them at the fast end (1/N of a whole note).
 */
export function parseDivisionSeconds(s: string, mode: 'env' | 'lfo'): number {
  const t = s.trim()
  const beat = 60 / getDrawBpm()
  const plain = /^(\d+)$/.exec(t)
  if (plain) {
    const n = Number(plain[1])
    if (n === 0) return 0
    return mode === 'lfo' ? (4 / n) * beat : 4 * n * beat
  }
  const m = /^(\d+)\/(\d+)\s*(D|T)?$/.exec(t)
  if (!m) return 0.25
  let beats = 4 * (Number(m[1]) / Number(m[2]))
  if (m[3] === 'D') beats *= 1.5
  else if (m[3] === 'T') beats *= 2 / 3
  return beats * beat
}

function envSpec(patch: Patch, i: number, useLive = false): EnvSpec {
  const p = `env${i + 1}`
  const sync = patch.get(`${p}bpmsync`) ? 'on' : 'off'
  // Use previous tick's snapshot deltas (matching lfoSpec & synth-processor.js prevMods):
  // synced params modulate the discrete table index before lookup; unsynced params modulate raw value.
  const get = useLive
    ? (key: string) => liveParamValue(key, patch.get(key), snapshot.get(key) ?? 0)
    : (key: string) => patch.get(key)
  const sec = (name: string) => {
    const key = `${p}${name}sync${sync}`
    const def = param(key)
    const raw = Math.max(def.min, Math.min(def.max, Math.round(get(key))))
    const s = formatValue(def, raw).trim()
    return /^[\d.]+\s*(ms|s)$/i.test(s) ? parseMsS(s) : parseDivisionSeconds(s, 'env')
  }
  return {
    delay: sec('delay'),
    attack: sec('attack'),
    hold: sec('hold'),
    decay: sec('decay'),
    release: sec('release'),
    sustain: Math.max(0, Math.min(1, get(`${p}sustain`) / 1024)),
    atkCurve: patch.get(`${p}atkcurve`),
    decCurve: patch.get(`${p}deccurve`),
    relCurve: patch.get(`${p}relcurve`),
    quantize: patch.get(`${p}quantize`),
    legato: patch.get(`${p}legato`) !== 0,
    reset: patch.get(`${p}reset`) !== 0,
    loop: Math.max(0, Math.min(50, Math.round(patch.get(`${p}loop`) || 0))),
    trigSrcs: [1, 2, 3, 4].map((k) => envTrigSrc(patch, i, k)),
  }
}

const quantizeEnv = (v: number, q: number) => (q > 0 ? quantizeLfoValue(v * 2 - 1, q) * 0.5 + 0.5 : v)

/** Env 2's Trigger Source 1 is hard-wired to Note On and has no patch parameter. */
function envTrigSrc(patch: Patch, envIndex: number, k: number): number {
  const key = `env${envIndex + 1}trigsrc${k}`
  if (!PARAM_BY_KEY.has(key)) return envIndex === 1 && k === 1 ? 1 : 0
  return Math.round(patch.get(key) || 0)
}

/** Progress (0..1) through the envelope's current stage at `elapsed` seconds into it. */
function envStageProgress(phase: EnvPhase, elapsed: number, spec: EnvSpec): number {
  if (phase === 'idle') return 0
  if (phase === 'sustain') return 1 - Math.exp(-Math.max(0, elapsed) / 0.8)
  const dur =
    phase === 'delay' ? spec.delay
    : phase === 'attack' ? spec.attack
    : phase === 'hold' ? spec.hold
    : phase === 'decay' ? spec.decay
    : spec.release
  return dur > 0 ? Math.max(0, Math.min(1, elapsed / dur)) : 1
}

/** Normalized x (0..1) of the playhead within the drawn envelope stage. */
function envStageX(patch: Patch, envIndex: number, phase: EnvPhase, progress: number): number {
  if (phase === 'idle') return 0
  const { marks } = envelopeShape(patch, envIndex + 1)
  const pair: Record<string, [number, number]> = {
    delay: [0, 1],
    attack: [1, 2],
    hold: [2, 3],
    decay: [3, 4],
    sustain: [4, 5],
    release: [5, 6],
  }
  const p = pair[phase]
  if (!p) return 0
  const f = Math.max(0, Math.min(1, progress))
  return marks[p[0]] + (marks[p[1]] - marks[p[0]]) * f
}

// ---------- envelopes ----------
function advanceEnv(st: EnvState, spec: EnvSpec, now: number): number {
  for (let guard = 0; guard < 8; guard++) {
    if (st.phase === 'idle') {
      st.level = 0
      return 0
    }
    const el = now - st.t
    if (st.phase === 'delay') {
      if (el < spec.delay) {
        st.level = 0
        return 0
      }
      st.t += spec.delay
      st.phase = 'attack'
      continue
    }
    if (st.phase === 'attack') {
      if (spec.loop >= 50 && st.attackFrom === 0) {
        const period = spec.attack + spec.hold + spec.decay
        // Only fast-forward genuine multi-period backlogs (e.g. tiny decay or background tab pause)
        // so normal single wraps under modulated decay stay smooth through the state machine.
        if (period > 0 && el >= period * 2) {
          const skipped = Math.floor(el / period)
          st.t += skipped * period
          st.loopCount += skipped
          continue
        }
      }
      if (spec.attack <= 0 || el >= spec.attack) {
        st.t += Math.max(0, spec.attack)
        st.level = 1
        st.phase = 'hold'
        continue
      }
      st.level = st.attackFrom + (1 - st.attackFrom) * curveAt(el / spec.attack, spec.atkCurve)
      return quantizeEnv(st.level, spec.quantize)
    }
    if (st.phase === 'hold') {
      if (el < spec.hold) {
        st.level = 1
        return quantizeEnv(1, spec.quantize)
      }
      st.t += spec.hold
      st.phase = 'decay'
      continue
    }
    if (st.phase === 'decay') {
      if (spec.decay <= 0 || el >= spec.decay) {
        st.t += Math.max(0, spec.decay)
        if (spec.loop > 0) {
          st.loopCount++
          const target = spec.loop >= 50 ? Infinity : spec.loop + 1
          if (st.loopCount < target) {
            st.phase = 'attack'
            st.attackFrom = 0
            st.level = 0
            continue
          }
        }
        st.level = spec.sustain
        st.phase = 'sustain'
        continue
      }
      st.level = 1 + (spec.sustain - 1) * curveAt(el / spec.decay, spec.decCurve)
      return quantizeEnv(st.level, spec.quantize)
    }
    if (st.phase === 'sustain') {
      st.level = spec.sustain
      return quantizeEnv(st.level, spec.quantize)
    }
    // release
    if (spec.release <= 0 || el >= spec.release) {
      st.phase = 'idle'
      st.level = 0
      return 0
    }
    st.level = st.from * (1 - curveAt(el / spec.release, spec.relCurve))
    return quantizeEnv(st.level, spec.quantize)
  }
  return quantizeEnv(st.level, spec.quantize)
}

function triggerEnv(patch: Patch, i: number, now: number, fresh = true) {
  const p = `env${i + 1}`
  const st = envStates[i]
  // Legato: a new note while another is still held does not retrigger an active envelope.
  if (fresh && patch.get(`${p}legato`) !== 0) {
    if (st.phase !== 'idle' && st.phase !== 'release') return
  }
  const spec = envSpec(patch, i, true)
  const current = advanceEnv(st, spec, now)
  const idle = st.phase === 'idle'
  // Reset On: attack always starts from 0. Reset Off: starts from the current level.
  const fromZero = spec.reset || idle || st.phase === 'release'
  st.phase = 'delay'
  st.t = now
  st.loopCount = 0
  st.releaseFromX = 0
  st.attackFrom = fromZero ? 0 : Math.max(0, Math.min(1, current))
  st.level = st.attackFrom
  st.from = 0
}

function triggerEnvsBySource(patch: Patch, source: number, now: number, fresh = true) {
  for (let i = 0; i < 5; i++) {
    const p = `env${i + 1}`
    let hit = false
    for (let k = 1; k <= 4; k++) {
      if (envTrigSrc(patch, i, k) === source) hit = true
    }
    if (hit) triggerEnv(patch, i, now, fresh)
  }
}

function envGateControlled(patch: Patch, i: number): boolean {
  for (let k = 1; k <= 4; k++) {
    const src = envTrigSrc(patch, i, k)
    if (src === 1 || src === 9) return true // Note On or Sustain
  }
  return false
}

function releaseEnvs(patch: Patch, now: number) {
  for (let i = 0; i < 5; i++) {
    const st = envStates[i]
    if (st.phase === 'idle') continue
    if (!envGateControlled(patch, i)) continue
    const spec = envSpec(patch, i, true)
    // Freeze where the playhead currently sits so Release continues from there.
    const prevPhase = st.phase
    const prevProgress = envStageProgress(prevPhase, Math.max(0, now - st.t), spec)
    const fromX = envStageX(patch, i, prevPhase, prevProgress)
    const level = advanceEnv(st, spec, now)
    st.phase = 'release'
    st.releaseFromX = fromX
    st.from = level
    st.level = level
    st.t = now
  }
}

// ---------- LFOs ----------
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return (x - Math.floor(x)) * 2 - 1
}

function lfoSpec(patch: Patch, i: number, useLive = false) {
  const lfo = i + 1
  const p = `lfo${lfo}`
  // Use previous tick's snapshot deltas when reading live-modulated LFO parameters so
  // modulating Rate/Level/Phase/Delay/FadeIn/Smooth/Quantize drives the engine too.
  const get = useLive
    ? (key: string) => liveParamValue(key, patch.get(key), snapshot.get(key) ?? 0)
    : (key: string) => patch.get(key)
  // The Rate table tops out at 150 Hz (hardware ~60.7 Hz at raw 920); don't cap at 60 Hz.
  const hz = Math.max(0.01, Math.min(150, lfoRateHz(patch, lfo, get)))
  const wave = Math.round(get(`${p}wave`))
  const steps = Math.max(2, Math.min(64, Math.round(get(`${p}steps`) || 16)))
  // Step LFO (wave=10): Rate is the per-step rate (Manual p.58 & HW), so one full pass
  // over all steps has frequency hz / steps. `hz` stays the per-step rate for Step mode.
  const effHz = wave === 10 ? hz / steps : hz
  const period = 1 / effHz
  const delay = Math.max(0, lfoDelaySeconds(patch, lfo, get))
  const fadeIn = Math.max(0, lfoFadeSeconds(patch, lfo, get))
  const oneShotMode = Math.round(get(`${p}oneshot`))
  const oneShot = oneShotMode !== 0
  return {
    hz,
    effHz,
    period,
    delay,
    fadeIn,
    oneShot,
    oneShotMode,
    window: oneShot ? delay + fadeIn + 2 * period : Math.max(2, period, delay + fadeIn + period),
    wave,
    level: Math.max(0, Math.min(1, get(`${p}level`) / 1024)),
    phase: Math.max(0, Math.min(1, (get(`${p}phase`) || 0) / 360)),
    steps,
    smooth: Math.max(0, Math.min(1, get(`${p}smooth`) / 127)),
    quantize: Math.round(get(`${p}quantize`)),
  }
}

function lfoValue(patch: Patch, i: number, cycles: number, spec: ReturnType<typeof lfoSpec>): number {
  const cyc = cycles + spec.phase
  const p = ((cyc % 1) + 1) % 1
  let v = 0
  switch (spec.wave) {
    case 0:
      v = Math.sin(2 * Math.PI * p)
      break
    case 1: // Triangle: 0 -> 1 -> 0 -> -1 -> 0
      v = p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4
      break
    case 2:
      v = 2 * p - 1
      break
    case 3:
      v = 1 - 2 * p
      break
    case 4:
      v = p < 0.5 ? 1 : -1
      break
    case 5:
      v = p < 0.60 ? 1 : -1
      break
    case 6:
      v = p < 0.13 ? 1 : -1
      break
    case 7: // S&H: held per cycle
      v = hash(Math.floor(cyc) + i * 13)
      break
    case 8: // Noise
      v = hash(Math.floor(cyc * 32) + i * 17)
      break
    case 9: // Random: smoothly mixed random steps
      v = hash(Math.floor(cyc) + i * 29) * 0.65 + hash(Math.floor(cyc * 4) + i * 31) * 0.35
      break
    case 10: {
      // Step sequencer (matches shapes.ts smooth glide between adjacent steps)
      const count = spec.steps
      const at = (sIdx: number) => {
        const raw = patch.get(`lfo${i + 1}step${(((sIdx % count) + count) % count) + 1}`)
        return Math.max(-1, Math.min(1, (raw - 512) / 512))
      }
      const pos = p * count
      const idx = Math.floor(pos)
      const f = pos - idx
      if (spec.smooth <= 0 || f < 1 - spec.smooth) v = at(idx)
      else {
        const g = (f - (1 - spec.smooth)) / spec.smooth
        v = at(idx) + (at(idx + 1) - at(idx)) * g
      }
      break
    }
  }
  return quantizeLfoValue(v, spec.quantize) * spec.level
}

// ---------- sources ----------
let sourceLabels: string[] | null = null
function sourceLabel(src: number): string {
  if (!sourceLabels) {
    sourceLabels = []
    for (const [id, l] of choicesOf(param('modmatrix1modsource'))) sourceLabels[id] = l
  }
  return (sourceLabels[src] ?? '').trim()
}

function sourceValue(src: number): number {
  const label = sourceLabel(src)
  if (!label || label === 'Off') return 0
  let m: RegExpExecArray | null
  if ((m = /^Env\s*(\d)/i.exec(label))) return envVals[Number(m[1]) - 1] ?? 0
  if ((m = /^LFO\s*(\d)(\s*Unipolar)?/i.exec(label))) {
    const v = lfoVals[Number(m[1]) - 1] ?? 0
    return m[2] ? (v + 1) / 2 : v
  }
  if ((m = /^CC\s*(\d+)/i.exec(label))) return (cc[Number(m[1])] ?? 0) / 127
  const focus = noteState.get(focusNote)
  if (/Keytrack/i.test(label)) return Math.max(-1, Math.min(1, (focusNote - 60) / 60))
  if (/Pitch Wheel/i.test(label)) return pitchBend
  if (/Mod Wheel/i.test(label)) return cc[1] / 127
  if (/Chan Aftertouch/i.test(label)) return aftertouch
  if (/Poly Aftertouch/i.test(label)) return focus?.polyAt ?? 0
  if (/MPE-X/i.test(label)) return focus?.mpeX ?? mpeX
  if (/MPE-Y\s*Absolute/i.test(label)) return focus?.mpeY ?? mpeYAbs
  if (/MPE-Y\s*Relative/i.test(label)) return focus && focus.mpeYStart !== null ? Math.max(-1, Math.min(1, focus.mpeY - focus.mpeYStart)) : mpeYRel
  if (/Note-On Vel/i.test(label)) return focus?.vel ?? 0
  if (/Note-Off Vel/i.test(label)) return lastOffVel
  if (/Expression Ped/i.test(label)) return cc[11] / 127
  return 0
}

/** Normalized (full-parameter-range) live modulation delta for every modulated param. */
function computeDeltas(patch: Patch): Map<string, number> {
  // Run 3 fixed-point passes so chained routes propagate cleanly without double-counting:
  // e.g. Macro -> Matrix depth -> another Matrix depth -> target param, regardless of slot order.
  let prev = new Map<string, number>()
  let out = new Map<string, number>()

  for (let pass = 0; pass < 3; pass++) {
    out = new Map<string, number>()
    const add = (key: string, v: number) => {
      if (!Number.isFinite(v) || Math.abs(v) < 1e-6) return
      out.set(key, (out.get(key) ?? 0) + v)
    }

    // 1. Mod matrix routes: effective depth (base + previous pass delta, norm -1..1) * source value
    for (let r = 1; r <= MATRIX_ROUTES; r++) {
      const src = patch.get(`modmatrix${r}modsource`)
      const dest = patch.get(`modmatrix${r}modtarget`)
      if (!src || !dest) continue
      const baseDepth = (patch.get(`modmatrix${r}depth`) - 512) / 512
      const depthDelta = prev.get(`modmatrix${r}depth`) ?? 0
      const depth = Math.max(-1, Math.min(1, baseDepth + depthDelta * 2))
      if (Math.abs(depth) < 1e-4) continue
      const destKeys = DESTINATION_KEYS[dest] ?? []
      // Match public/synth-processor.js (DSP 8E/8F): Keytrack (src 18) targeting osc*type
      // uses /32 rather than /60 (Batch 6K p03_b035_osc3: 49 -> 0/17/49/81 at notes 36/48/60/72).
      const ktOscType = src === 18 && destKeys.length > 0 && destKeys.every((k) => k === 'osc1type' || k === 'osc2type' || k === 'osc3type')
      const sv = ktOscType ? Math.max(-1, Math.min(1, (focusNote - 60) / 32)) : sourceValue(src)
      if (!sv) continue
      const val = depth * sv
      for (const key of destKeys) add(key, val)
    }

    // 2. Macro assignments (the macro's own value may be modulated by a matrix route)
    for (let m = 1; m <= MACROS; m++) {
      const base = patch.get(`macro${m}panelvalue`) / 1024
      const mv = Math.max(0, Math.min(1, base + (prev.get(`macro${m}panelvalue`) ?? 0)))
      for (let s = 1; s <= MACRO_SLOTS; s++) {
        const dest = patch.get(`macro${m}target${s}`)
        if (!dest) continue
        const depth = (patch.get(`macro${m}depth${s}`) - 512) / 512
        if (Math.abs(depth) < 1e-4) continue
        const val = depth * mv
        for (const key of DESTINATION_KEYS[dest] ?? []) add(key, val)
      }
    }

    prev = out
  }

  const add = (key: string, v: number) => {
    if (!Number.isFinite(v) || Math.abs(v) < 1e-6) return
    out.set(key, (out.get(key) ?? 0) + v)
  }

  // 3. Built-in filter modulation: Env 1 amount / LFO 1 amount (each +-64 display units =
  //    half the 0..128 cutoff range) and keytrack (+-200%, 1 cutoff unit = 1 semitone).
  for (let f = 1; f <= 2; f++) {
    const cut = `filter${f}cutoff`
    // These built-in amounts can themselves be modulated by macros/matrix routes.
    const effective = (key: string) => liveParamValue(key, patch.get(key), out.get(key) ?? 0)
    const envAmt = ((effective(`filter${f}env1amount`) - 512) / 512) * 0.5
    add(cut, envAmt * envVals[0])
    const lfoAmt = ((effective(`filter${f}lfo1amount`) - 512) / 512) * 0.5
    add(cut, lfoAmt * lfoVals[0])
    const kt = ((effective(`filter${f}keytrack`) - 512) / 512) * 2
    add(cut, ((focusNote - 60) * kt) / 128)
  }
  return out
}

// ---------- engine loop ----------
function tick(nowSec: number) {
  const patch = useEditor.getState().sync?.patch
  if (!patch) {
    lastTick = nowSec
    if (snapshot.size) {
      snapshot = new Map()
      emit()
    }
    return
  }
  const dt = lastTick === null ? 0 : Math.max(0, Math.min(0.25, nowSec - lastTick))
  lastTick = nowSec

  let visualChanged = false
  for (let i = 0; i < 5; i++) {
    const spec = lfoSpec(patch, i, true)
    const trigSync = patch.get(`lfo${i + 1}trigsync`) // 0=Poly, 1=Single, 2=Off (free-run)
    const stepMode = spec.oneShotMode === 2 && spec.wave === 10
    if (!spec.oneShot || stepMode) lfoOneShotDone[i] = false
    if (stepMode) {
      const steps = spec.steps
      if (trigSync === 2 && dt > 0) {
        // Free-running Step One-Shot: integrate cycles incrementally so a modulated Rate
        // speeds up / slows down the step index smoothly (never jumps or runs backwards).
        if (spec.effHz > 0) {
          lfoPhase[i] += dt * spec.effHz
          const wrapped = ((lfoPhase[i] % 1) + 1) % 1
          const idx = ((Math.floor(wrapped * steps) % steps) + steps) % steps
          lfoStepIndex[i] = idx
          visualChanged = true
        }
      } else if (lfoStepIndex[i] < 0) {
        lfoStepIndex[i] = 0
        lfoPhase[i] = 0
      }
      const rawIdx = lfoStepIndex[i]
      const idx = rawIdx < 0 ? 0 : ((Math.round(rawIdx) % steps) + steps) % steps
      const raw = patch.get(`lfo${i + 1}step${idx + 1}`)
      const stepVal = Math.max(-1, Math.min(1, (raw - 512) / 512))
      lfoVals[i] = quantizeLfoValue(stepVal, spec.quantize) * spec.level
    } else {
      const shouldRun = trigSync === 2 || lfoRunning[i]
      const prevPhase = lfoPhase[i]
      if (shouldRun && dt > 0) {
        const prevElapsed = lfoElapsed[i]
        const delayApplies = trigSync !== 2 || spec.oneShot
        if (delayApplies) {
          lfoElapsed[i] = spec.oneShot
            ? Math.min(Math.max(spec.window, prevElapsed), lfoElapsed[i] + dt)
            : lfoElapsed[i] + dt
        }
        const inDelay = delayApplies && spec.delay > 0 && lfoElapsed[i] < spec.delay
        if (!inDelay && spec.effHz > 0) {
          // Integrate the modulated instantaneous rate instead of multiplying total elapsed
          // time by the current effHz (which made modulated LFOs jump backwards/forwards).
          const activeDt = delayApplies && prevElapsed < spec.delay
            ? Math.max(0, lfoElapsed[i] - spec.delay)
            : dt
          if (spec.oneShot) {
            // One-Shot plays a single cycle [0..1) and then holds its initial value (phase 0).
            if (!lfoOneShotDone[i]) {
              lfoPhase[i] += activeDt * spec.effHz
              if (lfoPhase[i] >= 1) {
                lfoPhase[i] = 0
                lfoOneShotDone[i] = true
              }
              visualChanged = true
            }
          } else {
            // Triggered non-One-Shot and free-running LFOs: integrate the instantaneous rate.
            lfoPhase[i] += activeDt * spec.effHz
            visualChanged = true
          }
        } else {
          visualChanged = true
        }
      }
      // Rising edge (cycle wrap) can trigger envelopes with Trigger Source = LFO 1..5.
      if (!spec.oneShot && Math.floor(lfoPhase[i]) > Math.floor(prevPhase)) {
        triggerEnvsBySource(patch, 2 + i, nowSec, true)
      }
      const inDelay = (trigSync !== 2 || spec.oneShot) && spec.delay > 0 && lfoElapsed[i] < spec.delay
      if (inDelay) {
        lfoVals[i] = 0
      } else {
        const fadeEnv =
          (trigSync !== 2 || spec.oneShot) && spec.fadeIn > 0
            ? Math.max(0, Math.min(1, (lfoElapsed[i] - spec.delay) / spec.fadeIn))
            : 1
        const cycle = spec.oneShot ? Math.min(1 - 1e-6, lfoPhase[i]) : lfoPhase[i]
        lfoVals[i] = lfoValue(patch, i, cycle, spec) * fadeEnv
      }
    }
    const prevEnv = envVals[i]
    envVals[i] = advanceEnv(envStates[i], envSpec(patch, i, true), nowSec)
    if (Math.abs(envVals[i] - prevEnv) > 0.002) visualChanged = true
  }

  const raw = computeDeltas(patch)
  const next = new Map<string, number>()
  for (const [k, v] of raw) {
    const q = Math.round(v * QUANT) / QUANT
    if (q !== 0) next.set(k, q)
  }
  let changed = next.size !== snapshot.size
  if (!changed) {
    for (const [k, v] of next) {
      if (snapshot.get(k) !== v) {
        changed = true
        break
      }
    }
  }
  if (changed) {
    snapshot = next
    emit()
  } else if (visualChanged && listeners.size > 0) {
    emit()
  }
}

const emit = () => {
  for (const l of listeners) l()
}

function start() {
  if (!midiBound) {
    midiBound = true
    onLiveMidi(handleLiveMidi)
    // Live's transport tempo forwarded by the Max for Live bridge.
    onLiveTempo((bpm) => {
      setDrawBpm(bpm)
      emit()
    })
  }
  if (timer !== null) return
  lastTick = engineNow()
  timer = setInterval(() => tick(engineNow()), TICK_MS)
}

function stop() {
  if (timer !== null) {
    clearInterval(timer)
    timer = null
  }
  lastTick = null
}

function subscribeLiveMod(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) start()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) stop()
  }
}

/** Quantized normalized live delta of `key` (0 when it has no active modulation). */
export function getLiveDelta(key: string): number {
  return snapshot.get(key) ?? 0
}

/**
 * Current effective value of `key`: its base value plus the normalized live delta over the
 * parameter's full range, clamped to min..max (the same rule as the dial's live white ring).
 */
export function liveParamValue(key: string, base: number, delta = getLiveDelta(key)): number {
  const def = param(key)
  return Math.max(def.min, Math.min(def.max, base + delta * (def.max - def.min)))
}

/**
 * Effective wave index (0..218) for Single-mode osc*type under normalized live modulation `delta`.
 * Matches public/synth-processor.js (DSP 8E/8F): trunc-toward-zero of `delta * 127` with a
 * 1e-6 epsilon guard (Batch 6L: 183.9844 -> 183, NOT 184; liveParamValue's *218 would overshoot).
 */
export function modulatedWaveIndex(base: number, delta: number): number {
  const baseIdx = Math.max(0, Math.min(218, Math.round(base)))
  if (!(delta > 1e-6 || delta < -1e-6)) return baseIdx
  const typeDelta = delta * 127
  return Math.max(0, Math.min(218, baseIdx + Math.trunc(typeDelta + (typeDelta >= 0 ? 1e-6 : -1e-6))))
}

/**
 * Current normalized value of mod-matrix source `src` from live MIDI (aftertouch / velocity /
 * keytrack / pitch wheel / mod wheel / expression pedal / sustain CC 0…1, pitch bend -1…1),
 * 0 for sources the simulated engine does not track (ribbon, MPE, CV inputs, Voice Mod).
 */
export function getLiveSourceValue(src: number): number {
  return sourceValue(src)
}

/** Current live phase, value [-1..1], running state, and delay/fadeIn/oneShot timing of LFO `index` (0..4). */
export function getLfoLiveState(index: number): {
  /** Wrapped phase 0..1 inside one cycle (or 0..1 across one One-Shot cycle). */
  phase: number
  /** Continuous raw cycles since the wave started (not wrapped to 1). */
  rawCycles: number
  value: number
  running: boolean
  elapsed: number
  delay: number
  fadeIn: number
  oneShot: boolean
  /** True after a One-Shot LFO finished its single cycle and holds phase 0. */
  oneShotDone: boolean
  window: number
} {
  const patch = useEditor.getState().sync?.patch
  const trigSync = patch ? patch.get(`lfo${index + 1}trigsync`) : 2
  const spec = patch ? lfoSpec(patch, index, true) : { delay: 0, fadeIn: 0, oneShot: false, window: 2 }
  const stepMode =
    !!patch &&
    Math.round(patch.get(`lfo${index + 1}oneshot`) || 0) === 2 &&
    Math.round(patch.get(`lfo${index + 1}wave`) || 0) === 10
  const oneShot = spec.oneShot && !stepMode
  const running = trigSync === 2 || !!lfoRunning[index]
  const raw = lfoPhase[index] ?? 0
  return {
    phase: oneShot ? Math.max(0, Math.min(1, raw)) : ((raw % 1) + 1) % 1,
    rawCycles: raw,
    value: lfoVals[index] ?? 0,
    running,
    elapsed: trigSync === 2 && !oneShot ? spec.delay : lfoElapsed[index] ?? 0,
    delay: trigSync === 2 && !oneShot ? 0 : spec.delay,
    fadeIn: trigSync === 2 && !oneShot ? 0 : spec.fadeIn,
    oneShot,
    oneShotDone: oneShot && lfoOneShotDone[index],
    window: spec.window,
  }
}

/** Current live phase, level [0..1], stage progress (0..1), and playhead x (0..1) of Envelope `index` (0..4). */
export function getEnvLiveState(index: number): { phase: EnvPhase; level: number; progress: number; playhead: number } {
  const st = envStates[index]
  if (!st) return { phase: 'idle', level: 0, progress: 0, playhead: 0 }
  const patch = useEditor.getState().sync?.patch
  let progress = 0
  let playhead = 0
  if (patch && st.phase !== 'idle') {
    const spec = envSpec(patch, index, true)
    const now = engineNow()
    advanceEnv(st, spec, now)
    // advanceEnv mutates st.phase in place (e.g. skipping 0ms stages or finishing release -> idle).
    const phase = st.phase as EnvPhase
    if (phase !== 'idle') {
      const el = Math.max(0, now - st.t)
      progress = envStageProgress(phase, el, spec)
      if (phase === 'release') {
        // Continue from wherever Release began to the end of the drawn envelope.
        const { marks } = envelopeShape(patch, index + 1)
        const endX = marks[6] ?? 1
        playhead = st.releaseFromX + (endX - st.releaseFromX) * progress
      } else if (phase === 'sustain') {
        // Glide once across the drawn sustain segment and asymptotically settle at its end:
        // starts seamlessly where decay ends (progress 0), never loops, never jumps.
        playhead = envStageX(patch, index, phase, progress)
      } else {
        playhead = envStageX(patch, index, phase, progress)
      }
    }
  }
  const level = patch && st.phase !== 'idle' ? quantizeEnv(st.level, envSpec(patch, index, true).quantize) : st.level
  return {
    phase: st.phase,
    level,
    progress: Math.max(0, Math.min(1, progress)),
    playhead: Math.max(0, Math.min(1, playhead)),
  }
}

export { subscribeLiveMod }

// ---------- live MIDI from the Max device ----------
function triggerGate(freshGate = true) {
  const patch = useEditor.getState().sync?.patch
  if (!patch) return
  const now = engineNow()
  triggerEnvsBySource(patch, 1, now, freshGate)
  for (let i = 0; i < 5; i++) {
    const p = `lfo${i + 1}`
    const trigSync = patch.get(`${p}trigsync`) // 0=Poly, 1=Single, 2=Off
    const oneShotMode = Math.round(patch.get(`${p}oneshot`) || 0)
    const wave = Math.round(patch.get(`${p}wave`) || 0)
    // One-Shot = Step: each trigger advances one step of the Step wave and holds it.
    if (oneShotMode === 2 && wave === 10 && trigSync !== 2) {
      const steps = Math.max(2, Math.min(64, Math.round(patch.get(`${p}steps`) || 16)))
      const next = lfoStepIndex[i] < 0 ? 0 : (Math.floor(lfoStepIndex[i]) + 1) % steps
      lfoStepIndex[i] = next
      lfoPhase[i] = next / steps
      lfoOneShotDone[i] = false
      lfoRunning[i] = true
      continue
    }
    if (trigSync === 0) {
      lfoPhase[i] = 0
      lfoElapsed[i] = 0
      lfoOneShotDone[i] = false
      lfoRunning[i] = true
    } else if (trigSync === 1) {
      if (freshGate) {
        lfoPhase[i] = 0
        lfoElapsed[i] = 0
        lfoOneShotDone[i] = false
      }
      lfoRunning[i] = true
    }
  }
}
function releaseGate() {
  const patch = useEditor.getState().sync?.patch
  if (patch) releaseEnvs(patch, engineNow())
  for (let i = 0; i < 5; i++) {
    lfoRunning[i] = false
  }
}

function handleLiveMidi(msg: LiveMidiMsg) {
  if (msg.kind === 'note') {
    const pitch = msg.a
    const vel = msg.b
    if (vel <= 0) {
      held.delete(pitch)
      // Keep the focus note's record after release so its per-note values (and the white
      // ring) stay fixed until a new Note-On; prune other released notes.
      if (pitch !== focusNote) noteState.delete(pitch)
      lastOffVel = 0
      if (held.size === 0 && !sustainPedal) releaseGate()
    } else {
      const wasHeld = held.size > 0 || sustainPedal
      held.add(pitch)
      focusNote = pitch
      // A newly played note becomes the focus; its poly AT starts at 0 until pressure arrives.
      noteState.set(pitch, { vel: Math.min(1, vel / 127), polyAt: 0, ch: 0, mpeX: 0, mpeY: cc[74] / 127, mpeYStart: null })
      triggerGate(!wasHeld)
    }
  } else if (msg.kind === 'cc') {
    const num = Math.max(0, Math.min(127, msg.a))
    const val = Math.max(0, Math.min(127, msg.b))
    cc[num] = val
    if (num === 64) {
      const down = val >= 64
      const was = sustainPedal
      sustainPedal = down
      if (down && !was) {
        const patch = useEditor.getState().sync?.patch
        if (patch) triggerEnvsBySource(patch, 9, engineNow(), true)
      }
      if (was && !down && held.size === 0) releaseGate()
    } else if (num === 123) {
      held.clear()
      for (const p of noteState.keys()) if (p !== focusNote) noteState.delete(p)
      if (!sustainPedal) releaseGate()
    }
  } else if (msg.kind === 'at') {
    aftertouch = Math.max(0, Math.min(1, msg.a / 127))
  } else if (msg.kind === 'polyat') {
    // msg.a = note key, msg.b = pressure. Store per note only; the displayed source value is
    // read from the focus note in sourceValue(), so pressure on other notes never moves it.
    const key = msg.a
    const pressure = Math.max(0, Math.min(1, msg.b / 127))
    const rec = noteState.get(key)
    if (rec) rec.polyAt = pressure
    else noteState.set(key, { vel: 0, polyAt: pressure, ch: 0, mpeX: 0, mpeY: 0, mpeYStart: null })
  } else if (msg.kind === 'bend') {
    // Max's default [midiparse] outlet 5 emits 7-bit pitch bend 0..127 (center 64) with b=0.
    // Also handle 14-bit (lsb, msb), unsigned 0..16383, and signed -8192..8191 (@hires).
    let norm: number
    if (msg.b > 0) {
      norm = (msg.a + msg.b * 128 - 8192) / 8192
    } else if (msg.a < 0) {
      norm = msg.a >= -64 ? msg.a / 64 : msg.a / 8192
    } else if (msg.a > 127) {
      norm = (msg.a - 8192) / 8192
    } else {
      norm = msg.a >= 64 ? (msg.a - 64) / 63 : (msg.a - 64) / 64
    }
    pitchBend = Math.max(-1, Math.min(1, norm))
  }
}

/**
 * Feeds a raw Web MIDI channel message (Note On/Off, Poly AT, CC, Channel AT, Pitch Bend)
 * from the browser transport into the live modulation engine, preserving MIDI channels for
 * MPE (per-channel Pressure, Pitch Bend as MPE-X, CC 74 as MPE-Y) and Poly Aftertouch.
 */
export function ingestRawMidi(data: Uint8Array) {
  if (!data || data.length < 2) return
  const status = data[0] & 0xf0
  if (status < 0x80 || status >= 0xf0) return
  const ch = data[0] & 0x0f
  const d1 = data[1] & 0x7f
  const d2 = data.length > 2 ? data[2] & 0x7f : 0
  if (status === 0x80) {
    lastOffVel = Math.max(0, Math.min(1, d2 / 127))
    if (channelNote.get(ch) === d1) channelNote.delete(ch)
    handleLiveMidi({ kind: 'note', a: d1, b: 0 })
  } else if (status === 0x90) {
    if (d2 === 0) {
      lastOffVel = 0
      if (channelNote.get(ch) === d1) channelNote.delete(ch)
      handleLiveMidi({ kind: 'note', a: d1, b: 0 })
    } else {
      channelNote.set(ch, d1)
      handleLiveMidi({ kind: 'note', a: d1, b: d2 })
      const rec = noteState.get(d1)
      if (rec) rec.ch = ch
    }
  } else if (status === 0xa0) {
    handleLiveMidi({ kind: 'polyat', a: d1, b: d2 })
  } else if (status === 0xb0) {
    if (d1 === 74) {
      const y = d2 / 127
      mpeYAbs = y
      mpeYRel = Math.max(-1, Math.min(1, (d2 - 64) / 64))
      const note = channelNote.get(ch)
      if (note !== undefined) {
        const rec = noteState.get(note)
        if (rec) {
          if (rec.mpeYStart === null) rec.mpeYStart = y
          rec.mpeY = y
        }
      }
    }
    handleLiveMidi({ kind: 'cc', a: d1, b: d2 })
  } else if (status === 0xd0) {
    const pressure = Math.max(0, Math.min(1, d1 / 127))
    // In MPE mode (e.g. Osmose), per-note pressure arrives as Channel AT on the note's channel.
    const note = channelNote.get(ch)
    if (note !== undefined) {
      const rec = noteState.get(note)
      if (rec) rec.polyAt = pressure
    }
    handleLiveMidi({ kind: 'at', a: d1, b: 0 })
  } else if (status === 0xe0) {
    const raw14 = d1 + (d2 << 7)
    const norm = Math.max(-1, Math.min(1, (raw14 - 8192) / 8192))
    mpeX = norm
    const note = channelNote.get(ch)
    if (note !== undefined) {
      const rec = noteState.get(note)
      if (rec) rec.mpeX = norm
    }
    // Only update global pitch wheel for manager/non-MPE channels or when no per-note map exists.
    if (ch === 0 || note === undefined || note === focusNote) {
      pitchBend = norm
    }
  }
}

/** Test / diagnostics hooks (not used by the UI). */
export const __liveModTest = {
  tick,
  handleLiveMidi,
  reset() {
    snapshot = new Map()
    for (const st of envStates) Object.assign(st, { phase: 'idle', level: 0, from: 0, attackFrom: 0, loopCount: 0, releaseFromX: 0, t: 0 })
    envVals.fill(0)
    lfoVals.fill(0)
    lfoPhase.fill(0)
    lfoElapsed.fill(0)
    lfoStepIndex.fill(-1)
    lfoOneShotDone.fill(false)
    lfoRunning.fill(false)
    held.clear()
    noteState.clear()
    channelNote.clear()
    sustainPedal = false
    focusNote = 60
    lastOffVel = 0
    aftertouch = 0
    pitchBend = 0
    mpeX = 0
    mpeYAbs = 0
    mpeYRel = 0
    cc.fill(0)
    lastTick = null
  },
  deltas: () => new Map(snapshot),
  setNow(now: number) {
    lastTick = now
  },
  setClock(fn: () => number) {
    nowFn = fn
  },
}
