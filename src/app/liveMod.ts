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
import { param, type Patch } from '../params/patch'
import { DESTINATION_KEYS, MACROS, MACRO_SLOTS, MATRIX_ROUTES } from '../ui/modDestinations'
import { onLiveMidi, type LiveMidiMsg } from '../midi/maxBridge'
import { useEditor } from './store'

const QUANT = 1024
const TICK_MS = 33
/** Tempo assumed for BPM-synced envelopes / LFOs (Live's tempo is not sent to jweb). */
const BPM = 120

type EnvPhase = 'idle' | 'delay' | 'attack' | 'hold' | 'decay' | 'sustain' | 'release'
interface EnvState {
  phase: EnvPhase
  level: number
  from: number
  t: number
}
interface EnvSpec {
  delay: number
  attack: number
  hold: number
  decay: number
  release: number
  sustain: number
}

const envStates: EnvState[] = Array.from({ length: 5 }, () => ({ phase: 'idle', level: 0, from: 0, t: 0 }))
const envVals = new Float32Array(5)
const lfoPhase = new Float32Array(5)
const lfoVals = new Float32Array(5)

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
}
const noteState = new Map<number, NoteLiveState>()
let focusNote = 60
let lastOffVel = 0
let aftertouch = 0
let pitchBend = 0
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
function parseDivisionSeconds(s: string, mode: 'env' | 'lfo'): number {
  const t = s.trim()
  const beat = 60 / BPM
  const plain = /^(\d+)$/.exec(t)
  if (plain) {
    const n = Math.max(1, Number(plain[1]))
    return mode === 'lfo' ? (4 / n) * beat : 4 * n * beat
  }
  const m = /^(\d+)\/(\d+)\s*(D|T)?$/.exec(t)
  if (!m) return 0.25
  let beats = 4 * (Number(m[1]) / Number(m[2]))
  if (m[3] === 'D') beats *= 1.5
  else if (m[3] === 'T') beats *= 2 / 3
  return beats * beat
}

function envSpec(patch: Patch, i: number): EnvSpec {
  const p = `env${i + 1}`
  const sync = patch.get(`${p}bpmsync`) ? 'on' : 'off'
  const sec = (name: string) => {
    const key = `${p}${name}sync${sync}`
    const s = formatValue(param(key), patch.get(key)).trim()
    return /^[\d.]+\s*(ms|s)$/i.test(s) ? parseMsS(s) : parseDivisionSeconds(s, 'env')
  }
  return {
    delay: sec('delay'),
    attack: sec('attack'),
    hold: sec('hold'),
    decay: sec('decay'),
    release: sec('release'),
    sustain: Math.max(0, Math.min(1, patch.get(`${p}sustain`) / 1024)),
  }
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
      if (spec.attack <= 0 || el >= spec.attack) {
        st.t += Math.max(0, spec.attack)
        st.level = 1
        st.phase = 'hold'
        continue
      }
      st.level = el / spec.attack
      return st.level
    }
    if (st.phase === 'hold') {
      if (el < spec.hold) {
        st.level = 1
        return 1
      }
      st.t += spec.hold
      st.phase = 'decay'
      continue
    }
    if (st.phase === 'decay') {
      if (spec.decay <= 0 || el >= spec.decay) {
        st.t += Math.max(0, spec.decay)
        st.level = spec.sustain
        st.phase = 'sustain'
        continue
      }
      const x = el / spec.decay
      const k = (Math.exp(-5 * x) - Math.exp(-5)) / (1 - Math.exp(-5))
      st.level = spec.sustain + (1 - spec.sustain) * k
      return st.level
    }
    if (st.phase === 'sustain') {
      st.level = spec.sustain
      return st.level
    }
    // release
    if (spec.release <= 0 || el >= spec.release) {
      st.phase = 'idle'
      st.level = 0
      return 0
    }
    const x = el / spec.release
    st.level = st.from * ((Math.exp(-5 * x) - Math.exp(-5)) / (1 - Math.exp(-5)))
    return st.level
  }
  return st.level
}

function triggerEnvs(patch: Patch, now: number) {
  for (let i = 0; i < 5; i++) {
    const spec = envSpec(patch, i)
    advanceEnv(envStates[i], spec, now)
    envStates[i].phase = 'delay'
    envStates[i].level = 0
    envStates[i].from = 0
    envStates[i].t = now
  }
}

function releaseEnvs(patch: Patch, now: number) {
  for (let i = 0; i < 5; i++) {
    const st = envStates[i]
    if (st.phase === 'idle') continue
    const level = advanceEnv(st, envSpec(patch, i), now)
    st.phase = 'release'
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

function lfoSpec(patch: Patch, i: number) {
  const p = `lfo${i + 1}`
  const syncOn = !!patch.get(`${p}bpmsync`)
  const rateKey = `${p}ratesync${syncOn ? 'on' : 'off'}`
  const rateStr = formatValue(param(rateKey), patch.get(rateKey)).trim()
  let hz: number
  if (syncOn) {
    const sec = parseDivisionSeconds(rateStr, 'lfo')
    hz = sec > 0 ? 1 / sec : 1
  } else {
    const v = parseFloat(rateStr)
    hz = Number.isFinite(v) && v > 0 ? v : 1
  }
  return {
    hz: Math.max(0.01, Math.min(60, hz)),
    wave: patch.get(`${p}wave`),
    level: Math.max(0, Math.min(1, patch.get(`${p}level`) / 1024)),
    phase: Math.max(0, Math.min(1, (patch.get(`${p}phase`) || 0) / 360)),
    steps: Math.max(2, Math.min(64, patch.get(`${p}steps`) || 16)),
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
      v = p < 0.27 ? 1 : -1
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
      // Step sequencer
      const idx = Math.min(spec.steps - 1, Math.floor(p * spec.steps))
      const raw = patch.get(`lfo${i + 1}step${idx + 1}`)
      v = Math.max(-1, Math.min(1, (raw - 512) / 512))
      break
    }
  }
  return v * spec.level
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
  if (/Note-On Vel/i.test(label)) return focus?.vel ?? 0
  if (/Note-Off Vel/i.test(label)) return lastOffVel
  if (/Expression Ped/i.test(label)) return cc[11] / 127
  return 0
}

/** Normalized (full-parameter-range) live modulation delta for every modulated param. */
function computeDeltas(patch: Patch): Map<string, number> {
  const out = new Map<string, number>()
  const add = (key: string, v: number) => {
    if (!Number.isFinite(v) || Math.abs(v) < 1e-6) return
    out.set(key, (out.get(key) ?? 0) + v)
  }

  // 1. Mod matrix routes: depth (norm -1..1) * source value
  for (let r = 1; r <= MATRIX_ROUTES; r++) {
    const src = patch.get(`modmatrix${r}modsource`)
    const dest = patch.get(`modmatrix${r}modtarget`)
    if (!src || !dest) continue
    const depth = (patch.get(`modmatrix${r}depth`) - 512) / 512
    if (Math.abs(depth) < 1e-4) continue
    const sv = sourceValue(src)
    if (!sv) continue
    const val = depth * sv
    for (const key of DESTINATION_KEYS[dest] ?? []) add(key, val)
  }

  // 2. Macro assignments (the macro's own value may be modulated by a matrix route above)
  for (let m = 1; m <= MACROS; m++) {
    const base = patch.get(`macro${m}panelvalue`) / 1024
    const mv = Math.max(0, Math.min(1, base + (out.get(`macro${m}panelvalue`) ?? 0)))
    for (let s = 1; s <= MACRO_SLOTS; s++) {
      const dest = patch.get(`macro${m}target${s}`)
      if (!dest) continue
      const depth = (patch.get(`macro${m}depth${s}`) - 512) / 512
      if (Math.abs(depth) < 1e-4) continue
      const val = depth * mv
      for (const key of DESTINATION_KEYS[dest] ?? []) add(key, val)
    }
  }

  // 3. Built-in filter modulation: Env 1 amount / LFO 1 amount (each +-64 display units =
  //    half the 0..128 cutoff range) and keytrack (+-200%, 1 cutoff unit = 1 semitone).
  for (let f = 1; f <= 2; f++) {
    const cut = `filter${f}cutoff`
    const envAmt = ((patch.get(`filter${f}env1amount`) - 512) / 512) * 0.5
    add(cut, envAmt * envVals[0])
    const lfoAmt = ((patch.get(`filter${f}lfo1amount`) - 512) / 512) * 0.5
    add(cut, lfoAmt * lfoVals[0])
    const kt = ((patch.get(`filter${f}keytrack`) - 512) / 512) * 2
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

  for (let i = 0; i < 5; i++) {
    const spec = lfoSpec(patch, i)
    lfoPhase[i] += dt * spec.hz
    lfoVals[i] = lfoValue(patch, i, lfoPhase[i], spec)
    envVals[i] = advanceEnv(envStates[i], envSpec(patch, i), nowSec)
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
  }
}

const emit = () => {
  for (const l of listeners) l()
}

function start() {
  if (!midiBound) {
    midiBound = true
    onLiveMidi(handleLiveMidi)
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
 * Current normalized value of mod-matrix source `src` from live MIDI (aftertouch / velocity /
 * keytrack / pitch wheel / mod wheel / expression pedal / sustain CC 0…1, pitch bend -1…1),
 * 0 for sources the simulated engine does not track (ribbon, MPE, CV inputs, Voice Mod).
 */
export function getLiveSourceValue(src: number): number {
  return sourceValue(src)
}

export { subscribeLiveMod }

// ---------- live MIDI from the Max device ----------
function triggerGate() {
  const patch = useEditor.getState().sync?.patch
  if (patch) triggerEnvs(patch, engineNow())
}
function releaseGate() {
  const patch = useEditor.getState().sync?.patch
  if (patch) releaseEnvs(patch, engineNow())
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
      held.add(pitch)
      focusNote = pitch
      // A newly played note becomes the focus; its poly AT starts at 0 until pressure arrives.
      noteState.set(pitch, { vel: Math.min(1, vel / 127), polyAt: 0 })
      triggerGate()
    }
  } else if (msg.kind === 'cc') {
    const num = Math.max(0, Math.min(127, msg.a))
    const val = Math.max(0, Math.min(127, msg.b))
    cc[num] = val
    if (num === 64) {
      const down = val >= 64
      const was = sustainPedal
      sustainPedal = down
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
    else noteState.set(key, { vel: 0, polyAt: pressure })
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

/** Test / diagnostics hooks (not used by the UI). */
export const __liveModTest = {
  tick,
  handleLiveMidi,
  reset() {
    snapshot = new Map()
    for (const st of envStates) Object.assign(st, { phase: 'idle', level: 0, from: 0, t: 0 })
    envVals.fill(0)
    lfoVals.fill(0)
    lfoPhase.fill(0)
    held.clear()
    noteState.clear()
    sustainPedal = false
    focusNote = 60
    lastOffVel = 0
    aftertouch = 0
    pitchBend = 0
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
