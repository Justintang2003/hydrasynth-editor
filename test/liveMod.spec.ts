import { beforeEach, describe, expect, it } from 'vitest'
import { initPatchBytes } from '../src/params/initPatch'
import { Patch } from '../src/params/patch'
import { useEditor } from '../src/app/store'
import { __liveModTest, getEnvLiveState, getLiveDelta, getLfoLiveState, modulatedWaveIndex, parseDivisionSeconds } from '../src/app/liveMod'
import { lfoDelaySeconds, lfoFadeSeconds, lfoRateHz, setDrawBpm } from '../src/ui/shapes'

function cleanPatch(): Patch {
  const p = new Patch(initPatchBytes())
  for (let r = 1; r <= 32; r++) {
    p.set(`modmatrix${r}modsource`, 0)
    p.set(`modmatrix${r}modtarget`, 0)
    p.set(`modmatrix${r}depth`, 512)
  }
  for (let m = 1; m <= 8; m++) {
    p.set(`macro${m}panelvalue`, 0)
    for (let s = 1; s <= 8; s++) {
      p.set(`macro${m}target${s}`, 0)
      p.set(`macro${m}depth${s}`, 512)
    }
  }
  return p
}

function harness(patch: Patch) {
  let now = 100
  useEditor.setState({ sync: { patch } as any })
  __liveModTest.reset()
  __liveModTest.setClock(() => now)
  __liveModTest.setNow(now)
  return {
    patch,
    now: () => now,
    tick(dt = 0) {
      now += dt
      __liveModTest.tick(now)
    },
    noteOn(a: number, b = 100) {
      __liveModTest.handleLiveMidi({ kind: 'note', a, b })
    },
    noteOff(a: number) {
      __liveModTest.handleLiveMidi({ kind: 'note', a, b: 0 })
    },
    cc(a: number, b: number) {
      __liveModTest.handleLiveMidi({ kind: 'cc', a, b })
    },
  }
}

function setupLfo(p: Patch, n = 1) {
  const k = `lfo${n}`
  p.set(`${k}bpmsync`, 0)
  p.set(`${k}ratesyncoff`, 449) // 1.00 Hz
  p.set(`${k}wave`, 2) // Saw Up: -1 .. +1
  p.set(`${k}phase`, 0)
  p.set(`${k}level`, 1024)
  p.set(`${k}oneshot`, 0)
  p.set(`${k}trigsync`, 0) // Poly
  p.set(`${k}delaysyncoff`, 0)
  p.set(`${k}fadeinsyncoff`, 0)
  p.set(`${k}quantize`, 0)
  p.set(`${k}smooth`, 0)
  p.set(`${k}steps`, 4)
}

function setupEnv(p: Patch, n = 1) {
  const k = `env${n}`
  p.set(`${k}bpmsync`, 0)
  p.set(`${k}delaysyncoff`, 0)
  p.set(`${k}attacksyncoff`, 0)
  p.set(`${k}holdsyncoff`, 0)
  p.set(`${k}decaysyncoff`, 0)
  p.set(`${k}releasesyncoff`, 0)
  p.set(`${k}sustain`, 1024)
  p.set(`${k}atkcurve`, 64)
  p.set(`${k}deccurve`, 64)
  p.set(`${k}relcurve`, 64)
  p.set(`${k}quantize`, 0)
  p.set(`${k}legato`, 0)
  p.set(`${k}reset`, 1)
  p.set(`${k}loop`, 0)
  p.set(`${k}trigsrc1`, 1) // Note On
  for (let i = 2; i <= 4; i++) p.set(`${k}trigsrc${i}`, 0)
}

/** Route LFO 2 (2 Hz sine, free-running) into LFO 1 Rate with a moderate depth. */
function setupRateMod(p: Patch) {
  setupLfo(p, 2)
  p.set('lfo2trigsync', 2)
  p.set('lfo2wave', 0) // Sine
  p.set('lfo2ratesyncoff', 529) // ~2 Hz
  p.set('lfo2level', 1024)
  p.set('lfo2phase', 0)
  p.set('modmatrix1modsource', 7) // LFO 2
  p.set('modmatrix1modtarget', 144) // LFO 1 Rate
  p.set('modmatrix1depth', 560) // +0.094 -> +/-96 raw around the base Rate
}

beforeEach(() => {
  setDrawBpm(120)
})

describe('liveMod real-time engine', () => {
  it('propagates chained modulation Macro -> Matrix -> Matrix -> target across passes', () => {
    const p = cleanPatch()
    // Macro 1 -> Matrix 2 depth; Matrix 2 (Mod Wheel) -> Matrix 1 depth; Matrix 1 -> Osc 1 Semi.
    p.set('macro1panelvalue', 1024)
    p.set('macro1target1', 155) // Matrix 2 Depth
    p.set('macro1depth1', 1024)
    p.set('modmatrix2modsource', 22) // Mod Wheel
    p.set('modmatrix2modtarget', 154) // Matrix 1 Depth
    p.set('modmatrix2depth', 512)
    p.set('modmatrix1modsource', 22) // Mod Wheel
    p.set('modmatrix1modtarget', 11) // Osc 1 Pitch (semi + cent)
    p.set('modmatrix1depth', 512)
    const h = harness(p)
    h.cc(1, 127)
    h.tick(0)
    expect(getLiveDelta('osc1semi')).toBeCloseTo(1, 2)
  })

  it('handles LFO Trig Sync Poly / Single / Off', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1trigsync', 0) // Poly: every note restarts
    let h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.25, 2)
    h.noteOn(64)
    h.tick(0.25)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.25, 2)

    p.set('lfo1trigsync', 1) // Single: only the first note of a held chord restarts
    h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.25, 2)
    h.noteOn(64)
    h.tick(0.25)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.5, 2)

    p.set('lfo1trigsync', 2) // Off: free-running without notes
    h = harness(p)
    h.tick(0.25)
    expect(getLfoLiveState(0).running).toBe(true)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.25, 2)
  })

  it('handles LFO Delay and Fade In', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1delaysyncoff', 64) // 448 ms
    let h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    expect(getLfoLiveState(0).value).toBeCloseTo(0)
    h.tick(0.25) // 0.5 s total, 52 ms into the wave after the 448 ms delay
    const delay = lfoDelaySeconds(p, 1)
    expect(delay).toBeCloseTo(0.448, 2)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.5 - delay, 2)

    p.set('lfo1delaysyncoff', 0)
    p.set('lfo1fadeinsyncoff', 100) // 2.501 s fade in
    const fade = lfoFadeSeconds(p, 1)
    h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    const expected = -0.5 * (0.25 / fade) // half-way through saw up at quarter cycle, faded
    expect(getLfoLiveState(0).value).toBeCloseTo(expected, 2)
  })

  it('returns One-Shot On to the initial value after one cycle', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1oneshot', 1)
    const h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    expect(getLfoLiveState(0).value).toBeCloseTo(-0.5, 2)
    h.tick(0.25)
    expect(getLfoLiveState(0).value).toBeCloseTo(0, 2)
    h.tick(0.25)
    expect(getLfoLiveState(0).value).toBeCloseTo(0.5, 2)
    h.tick(0.25) // one full cycle -> back to initial value
    expect(getLfoLiveState(0).phase).toBeCloseTo(0, 2)
    expect(getLfoLiveState(0).value).toBeCloseTo(-1, 2)
  })

  it('advances One-Shot Step by one step per trigger and holds its value', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1wave', 10) // Step
    p.set('lfo1oneshot', 2) // Step
    p.set('lfo1steps', 4)
    p.set('lfo1step1', 0) // -1
    p.set('lfo1step2', 512) // 0
    p.set('lfo1step3', 1024) // +1
    p.set('lfo1step4', 512)
    const h = harness(p)
    h.noteOn(60)
    h.tick(0)
    expect(getLfoLiveState(0).value).toBeCloseTo(-1, 3)
    h.noteOn(62)
    h.tick(0.5)
    expect(getLfoLiveState(0).value).toBeCloseTo(0, 3)
    h.noteOn(64)
    h.tick(0.5)
    expect(getLfoLiveState(0).value).toBeCloseTo(1, 3)
  })

  it('quantizes LFO output and applies Step smooth glide', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1quantize', 8) // 3 levels: -1, 0, +1
    let h = harness(p)
    h.noteOn(60)
    h.tick(0.2) // raw -0.6 -> -1
    expect(getLfoLiveState(0).value).toBeCloseTo(-1, 2)
    h.tick(0.25) // total 0.45, raw -0.1 -> 0
    expect(getLfoLiveState(0).value).toBeCloseTo(0, 2)
    h.tick(0.2)
    h.tick(0.2) // total 0.85, raw +0.7 -> +1
    expect(getLfoLiveState(0).value).toBeCloseTo(1, 2)

    p.set('lfo1quantize', 0)
    p.set('lfo1wave', 10)
    p.set('lfo1steps', 2)
    p.set('lfo1step1', 0) // -1
    p.set('lfo1step2', 1024) // +1
    p.set('lfo1smooth', 0)
    h = harness(p)
    h.noteOn(60)
    h.tick(0.1)
    expect(getLfoLiveState(0).value).toBeCloseTo(-1, 2)
    p.set('lfo1smooth', 127)
    h = harness(p)
    h.noteOn(60)
    h.tick(0.1) // 1 Hz is the per-step rate: 10% into step 1 -> -1 + 2 * 0.1 = -0.8
    expect(getLfoLiveState(0).value).toBeCloseTo(-0.8, 2)
  })

  it('runs a Step LFO at one Rate cycle per step', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1wave', 10)
    p.set('lfo1steps', 4)
    p.set('lfo1step1', 0) // -1
    p.set('lfo1step2', 1024) // +1
    p.set('lfo1step3', 512) // 0
    p.set('lfo1step4', 1024) // +1
    p.set('lfo1smooth', 0)
    const h = harness(p)
    h.noteOn(60)
    for (let i = 0; i < 3; i++) h.tick(0.25) // 0.75 s: still inside step 1 (1 Hz per step)
    expect(getLfoLiveState(0).value).toBeCloseTo(-1, 2)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.75 / 4, 3)
    for (let i = 0; i < 2; i++) h.tick(0.25) // 1.25 s: inside step 2
    expect(getLfoLiveState(0).value).toBeCloseTo(1, 2)
    expect(getLfoLiveState(0).phase).toBeCloseTo(1.25 / 4, 3)
  })

  it('keeps LFO rates above 60 Hz (up to the 150 Hz table maximum)', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1wave', 0) // Sine
    p.set('lfo1trigsync', 2) // Off: free-running
    p.set('lfo1ratesyncoff', 1024) // 150.00 Hz
    const h = harness(p)
    h.tick(0.01) // 150 Hz * 0.01 s = 1.5 cycles -> wrapped phase 0.5
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.5, 2)
  })

  it('uses live-modulated LFO parameters in lfoSpec', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1level', 0)
    p.set('macro1panelvalue', 1024)
    p.set('macro1target1', 145) // LFO 1 Level
    p.set('macro1depth1', 1024)
    const h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    expect(getLfoLiveState(0).value).toBeCloseTo(0, 2) // level not read yet on first pass
    h.tick(0) // same phase, now reads updated live level
    expect(getLfoLiveState(0).value).toBeCloseTo(-0.5, 2)
  })

  it('applies ENV quantize and Attack curve', () => {
    const p = cleanPatch()
    setupEnv(p)
    p.set('env1attacksyncoff', 600) // ~0.96 s
    let h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    h.tick(0.23) // 0.48 s: half of attack, linear
    expect(getEnvLiveState(0).level).toBeCloseTo(0.5, 1)

    p.set('env1atkcurve', 128) // fast start
    h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    h.tick(0.23)
    expect(getEnvLiveState(0).level).toBeGreaterThan(0.7)

    p.set('env1atkcurve', 64)
    p.set('env1quantize', 8) // 3 levels: 0, 0.5, 1
    h = harness(p)
    h.noteOn(60)
    h.tick(0.2) // raw ~0.21 -> 0
    expect(getEnvLiveState(0).level).toBeCloseTo(0, 2)
    h.tick(0.25) // raw ~0.47 -> 0.5
    expect(getEnvLiveState(0).level).toBeCloseTo(0.5, 2)
  })

  it('applies ENV Decay and Release curves', () => {
    const p = cleanPatch()
    setupEnv(p)
    p.set('env1attacksyncoff', 0)
    p.set('env1decaysyncoff', 520) // ~0.96 s
    p.set('env1sustain', 0)
    let h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    h.tick(0.23)
    expect(getEnvLiveState(0).level).toBeCloseTo(0.5, 1)

    p.set('env1deccurve', 128)
    h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    h.tick(0.23)
    expect(getEnvLiveState(0).level).toBeLessThan(0.4)

    setupEnv(p)
    p.set('env1decaysyncoff', 0)
    p.set('env1releasesyncoff', 520) // ~0.96 s
    p.set('env1sustain', 1024)
    h = harness(p)
    h.noteOn(60)
    h.tick(0.01)
    h.noteOff(60)
    h.tick(0.25)
    h.tick(0.23)
    expect(getEnvLiveState(0).level).toBeCloseTo(0.5, 1)

    p.set('env1relcurve', 128)
    h = harness(p)
    h.noteOn(60)
    h.tick(0.01)
    h.noteOff(60)
    h.tick(0.25)
    h.tick(0.23)
    expect(getEnvLiveState(0).level).toBeLessThan(0.4)
  })

  it('exposes continuous rawCycles across multiple cycles', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1ratesyncoff', 529) // ~2.01 Hz
    p.set('lfo1trigsync', 2) // Off: free-running
    const h = harness(p)
    for (let i = 0; i < 4; i++) h.tick(0.25) // 1 s
    const st = getLfoLiveState(0)
    expect(st.rawCycles).toBeCloseTo(lfoRateHz(p, 1), 2)
    expect(st.phase).toBeCloseTo(lfoRateHz(p, 1) % 1, 2)
  })

  it('keeps rawCycles precise over long high-rate runs', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1wave', 0)
    p.set('lfo1trigsync', 2)
    p.set('lfo1ratesyncoff', 919) // 60.08 Hz
    const h = harness(p)
    for (let i = 0; i < 4000; i++) h.tick(0.25) // 1000 s
    expect(getLfoLiveState(0).rawCycles).toBeCloseTo(1000 * lfoRateHz(p, 1), 4)
  })

  it('uses the forwarded transport BPM for synced LFO timing', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1bpmsync', 1)
    p.set('lfo1ratesyncon', 13) // 1/4 note: 1 Hz at 60 BPM, 2 Hz at 120 BPM
    setDrawBpm(60)
    let h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.25, 2)
    setDrawBpm(120)
    h = harness(p)
    h.noteOn(60)
    h.tick(0.25)
    expect(getLfoLiveState(0).phase).toBeCloseTo(0.5, 2)
  })

  it('integrates triggered LFO phase monotonically when Rate is modulated by another LFO (trigsync 0/1)', () => {
    for (const trigsync of [0, 1]) {
      const p = cleanPatch()
      setupLfo(p)
      p.set('lfo1trigsync', trigsync)
      setupRateMod(p)
      const h = harness(p)
      h.noteOn(60)
      let prev = -1
      const increments: number[] = []
      for (let k = 0; k < 80; k++) {
        h.tick(0.05)
        const st = getLfoLiveState(0)
        expect(st.rawCycles).toBeGreaterThan(prev)
        increments.push(st.rawCycles - prev)
        prev = st.rawCycles
      }
      // Rate modulation really changes the per-tick phase step, but never runs backwards.
      const maxStep = Math.max(...increments)
      const minStep = Math.min(...increments)
      expect(maxStep / minStep).toBeGreaterThan(1.3)
      expect(getLfoLiveState(0).rawCycles).toBeGreaterThan(1)
    }
  })

  it('integrates One-Shot phase monotonically under modulated Rate and holds phase 0 after finishing', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1oneshot', 1)
    setupRateMod(p)
    const h = harness(p)
    h.noteOn(60)
    let prevPhase = 0
    let sawDone = false
    let increments: number[] = []
    for (let k = 0; k < 80; k++) {
      h.tick(0.05)
      const st = getLfoLiveState(0)
      if (!st.oneShotDone) {
        expect(st.phase).toBeGreaterThanOrEqual(prevPhase)
        if (!sawDone) increments.push(st.phase - prevPhase)
        prevPhase = st.phase
      } else {
        expect(st.phase).toBe(0)
        sawDone = true
      }
    }
    expect(sawDone).toBe(true)
    expect(Math.max(...increments.filter((v) => v > 0)) / Math.min(...increments.filter((v) => v > 0))).toBeGreaterThan(1.3)
    // Holding phase 0 after completion must not restart from the beginning on later ticks.
    for (let k = 0; k < 5; k++) {
      h.tick(0.05)
      const st = getLfoLiveState(0)
      expect(st.oneShotDone).toBe(true)
      expect(st.phase).toBe(0)
    }
    // A fresh Note-On restarts the One-Shot cleanly.
    h.noteOff(60)
    h.noteOn(60)
    h.tick(0.05)
    const restarted = getLfoLiveState(0)
    expect(restarted.oneShotDone).toBe(false)
    expect(restarted.phase).toBeGreaterThan(0)
  })

  it('advances free-run Step One-Shot by incremental phase integration without backward/jump steps under modulated Rate', () => {
    const p = cleanPatch()
    setupLfo(p)
    p.set('lfo1wave', 10) // Step
    p.set('lfo1oneshot', 2) // Step
    p.set('lfo1trigsync', 2) // free-run
    p.set('lfo1steps', 4)
    p.set('lfo1step1', 0)
    p.set('lfo1step2', 1024)
    p.set('lfo1step3', 512)
    p.set('lfo1step4', 1024)
    setupRateMod(p)
    const h = harness(p)
    let prev = -1
    let prevStep = -1
    const inc: number[] = []
    for (let k = 0; k < 80; k++) {
      h.tick(0.05)
      const st = getLfoLiveState(0)
      expect(st.rawCycles).toBeGreaterThan(prev)
      inc.push(st.rawCycles - prev)
      prev = st.rawCycles
      const step = Math.floor(st.rawCycles * 4 + 1e-9)
      expect(step).toBeGreaterThanOrEqual(prevStep)
      expect(step - prevStep).toBeLessThanOrEqual(1)
      prevStep = step
    }
    expect(Math.max(...inc) / Math.min(...inc)).toBeGreaterThan(1.3)
    expect(prevStep).toBeGreaterThanOrEqual(1)
    // reset() clears the step integrator and the one-shot latch
    __liveModTest.reset()
    expect(getLfoLiveState(0).rawCycles).toBe(0)
    expect(getLfoLiveState(0).oneShotDone).toBe(false)
  })

  it('parses synced division "0" as 0 s for both env and lfo modes instead of 1 bar', () => {
    setDrawBpm(120)
    expect(parseDivisionSeconds('0', 'env')).toBe(0)
    expect(parseDivisionSeconds('0', 'lfo')).toBe(0)
    expect(parseDivisionSeconds('1/4', 'env')).toBeCloseTo(0.5, 6)
    expect(parseDivisionSeconds('1', 'env')).toBeCloseTo(2.0, 6)
    expect(parseDivisionSeconds('8', 'env')).toBeCloseTo(16.0, 6)
    expect(parseDivisionSeconds('1', 'lfo')).toBeCloseTo(2.0, 6)
    expect(parseDivisionSeconds('4', 'lfo')).toBeCloseTo(0.5, 6)
  })

  it('loops synced Env 3 (D=A=H=R=0, Dec=1/4, loop=INF) strictly at 500 ms @ 120 BPM with no guard drift', () => {
    const p = cleanPatch()
    setDrawBpm(120)
    p.set('env3bpmsync', 1)
    p.set('env3loop', 50) // INF
    p.set('env3delaysyncon', 0)
    p.set('env3attacksyncon', 0)
    p.set('env3holdsyncon', 0)
    p.set('env3decaysyncon', 14) // 1/4 = 500 ms @ 120 BPM
    p.set('env3sustain', 0)
    p.set('env3releasesyncon', 0)
    p.set('env3atkcurve', 64)
    p.set('env3deccurve', 64)
    p.set('env3relcurve', 64)
    p.set('env3trigsrc1', 1) // Note On
    try {
      const h = harness(p)
      h.noteOn(48)

      // Immediately after noteOn (before next 33ms tick), getEnvLiveState already skips 0ms D/A/H into decay
      let st = getEnvLiveState(2)
      expect(st.phase).toBe('decay')
      expect(st.progress).toBeCloseTo(0, 4)

      // Mid-decay at t = 0.25s
      h.tick(0.25)
      st = getEnvLiveState(2)
      expect(st.phase).toBe('decay')
      expect(st.progress).toBeCloseTo(0.5, 3)
      expect(st.level).toBeCloseTo(0.5, 2)

      // Exact wrap at t = 0.50s
      h.tick(0.25)
      st = getEnvLiveState(2)
      expect(st.phase).toBe('decay')
      expect(st.progress).toBeCloseTo(0, 3)
      expect(st.level).toBeCloseTo(1, 2)

      // Next cycle mid-decay at t = 1.25s
      h.tick(0.75)
      st = getEnvLiveState(2)
      expect(st.phase).toBe('decay')
      expect(st.progress).toBeCloseTo(0.5, 3)
      expect(st.level).toBeCloseTo(0.5, 2)

      // Large jump to t = 10.25s (18 cycles skipped) — no guard exhaustion or phase lag
      h.tick(9.0)
      st = getEnvLiveState(2)
      expect(st.phase).toBe('decay')
      expect(st.progress).toBeCloseTo(0.5, 3)
      expect(st.level).toBeCloseTo(0.5, 2)

      // Note Off with 0 ms release returns immediately to idle
      h.noteOff(48)
      h.tick(0)
      st = getEnvLiveState(2)
      expect(st.phase).toBe('idle')
      expect(st.level).toBe(0)
    } finally {
      __liveModTest.reset()
      setDrawBpm(120)
    }
  })

  it('modulates Env 3 Decay live in both bpmsync=1 (table index) and bpmsync=0 (raw time)', () => {
    // 1. bpmsync=1: LFO 3 -> Env 3 Decay (dest 131), matching synth-processor.js:3057
    const pSync = cleanPatch()
    setDrawBpm(120)
    pSync.set('env3bpmsync', 1)
    pSync.set('env3loop', 50)
    pSync.set('env3delaysyncon', 0)
    pSync.set('env3attacksyncon', 0)
    pSync.set('env3holdsyncon', 0)
    pSync.set('env3decaysyncon', 14) // 1/4 = 500 ms
    pSync.set('env3sustain', 0)
    pSync.set('env3releasesyncon', 0)
    pSync.set('env3atkcurve', 64)
    pSync.set('env3deccurve', 64)
    pSync.set('env3trigsrc1', 1)
    // Use LFO 3 fixed-level Square (wave=4, phase=90 -> +1 for first half, then -1)
    pSync.set('lfo3bpmsync', 0)
    pSync.set('lfo3ratesyncoff', 200) // slow enough to stay +1 across 0.25s
    pSync.set('lfo3wave', 4) // Square
    pSync.set('lfo3phase', 0) // +1 for u in [0, 0.5)
    pSync.set('lfo3level', 1024)
    pSync.set('lfo3trigsync', 0) // Poly (resets to phase 0 on noteOn)
    pSync.set('modmatrix3modsource', 8) // LFO 3
    pSync.set('modmatrix3modtarget', 131) // Env 3 Decay
    // Baseline (MM3 depth=512 -> 0 modulation): 500 ms -> progress=0.50 at t=0.25s
    pSync.set('modmatrix3depth', 512)
    try {
      const h0 = harness(pSync)
      h0.noteOn(48)
      h0.tick(0.01)
      h0.tick(0.24)
      expect(getEnvLiveState(2).progress).toBeCloseTo(0.5, 2)

      // Positive mod: depth=512+60 (~+0.117 * 27 = +3.16 -> idx 17 = 1/2 = 1000 ms)
      pSync.set('modmatrix3depth', 572)
      const hPos = harness(pSync)
      hPos.noteOn(48)
      hPos.tick(0.01) // computes snapshot with LFO3=+1
      hPos.tick(0.24)
      const progPos = getEnvLiveState(2).progress
      expect(progPos).toBeCloseTo(0.25, 2)

      // Negative mod: depth=512-60 (~-0.117 * 27 = -3.16 -> idx 11 = 1/8 = 250 ms)
      pSync.set('modmatrix3depth', 452)
      const hNeg = harness(pSync)
      hNeg.noteOn(48)
      hNeg.tick(0.01)
      hNeg.tick(0.115) // t=0.125s -> progress=0.50 on 250 ms decay
      const progNeg = getEnvLiveState(2).progress
      expect(progNeg).toBeCloseTo(0.5, 2)
      expect(progNeg).toBeGreaterThan(progPos)

      // 2. bpmsync=0: raw decay time responds to live LFO 3 modulation
      const pFree = cleanPatch()
      pFree.set('env3bpmsync', 0)
      pFree.set('env3loop', 50)
      pFree.set('env3delaysyncoff', 0)
      pFree.set('env3attacksyncoff', 0)
      pFree.set('env3holdsyncoff', 0)
      pFree.set('env3decaysyncoff', 400)
      pFree.set('env3sustain', 0)
      pFree.set('env3releasesyncoff', 0)
      pFree.set('env3deccurve', 64)
      pFree.set('env3trigsrc1', 1)
      pFree.set('lfo3bpmsync', 0)
      pFree.set('lfo3ratesyncoff', 200)
      pFree.set('lfo3wave', 4)
      pFree.set('lfo3level', 1024)
      pFree.set('lfo3trigsync', 0)
      pFree.set('modmatrix3modsource', 8)
      pFree.set('modmatrix3modtarget', 131)

      pFree.set('modmatrix3depth', 512)
      const hf0 = harness(pFree)
      hf0.noteOn(48)
      hf0.tick(0.01)
      hf0.tick(0.15)
      const pBase = getEnvLiveState(2).progress

      pFree.set('modmatrix3depth', 700) // longer decay -> smaller progress
      const hfPos = harness(pFree)
      hfPos.noteOn(48)
      hfPos.tick(0.01)
      hfPos.tick(0.15)
      const pLong = getEnvLiveState(2).progress

      pFree.set('modmatrix3depth', 350) // shorter decay -> faster progress
      const hfNeg = harness(pFree)
      hfNeg.noteOn(48)
      hfNeg.tick(0.01)
      hfNeg.tick(0.15)
      const pShort = getEnvLiveState(2).progress

      expect(pLong).toBeLessThan(pBase)
      expect(pShort).toBeGreaterThan(pBase)
    } finally {
      __liveModTest.reset()
      setDrawBpm(120)
    }
  })

  it('computes Single-mode osc*type modulated wave index matching synth-processor.js (trunc * 127, clamp 0..218)', () => {
    // Deadzone / unmodulated stays exact base
    expect(modulatedWaveIndex(49, 0)).toBe(49)
    expect(modulatedWaveIndex(49, 5e-7)).toBe(49)
    expect(modulatedWaveIndex(49, -5e-7)).toBe(49)
    // Truncate toward zero on positive & negative deltas (NOT round, NOT * 218!)
    expect(modulatedWaveIndex(0, 1.0)).toBe(127)
    expect(modulatedWaveIndex(10, 0.5)).toBe(10 + 63) // 63.5 -> 63
    expect(modulatedWaveIndex(100, -0.5)).toBe(100 - 63) // -63.5 -> -63
    // Batch 6L F002 regression: 183.9844 -> 183, NOT 184
    expect(modulatedWaveIndex(100, 83.9844 / 127)).toBe(183)
    // Exact integer float epsilon guard (e.g. 89.0 - 1e-13 -> 89, -89.0 + 1e-13 -> -89)
    expect(modulatedWaveIndex(0, (89 - 1e-13) / 127)).toBe(89)
    expect(modulatedWaveIndex(100, (-89 + 1e-13) / 127)).toBe(11)
    // Clamps to [0, 218]
    expect(modulatedWaveIndex(150, 1.0)).toBe(218)
    expect(modulatedWaveIndex(20, -1.0)).toBe(0)
    // Float base is rounded to nearest integer before adding trunc delta
    expect(modulatedWaveIndex(49.2, 0)).toBe(49)

    // End-to-end Macro 1 -> osc1type (dest 12): depth +1024 (+1.0) sweeps base 10 -> 10 / 73 / 137
    const pMac = cleanPatch()
    pMac.set('osc1mode', 0)
    pMac.set('osc1type', 10)
    pMac.set('macro1target1', 12) // Osc 1 Wave
    pMac.set('macro1depth1', 1024)
    pMac.set('macro1panelvalue', 0)
    try {
      const h0 = harness(pMac)
      h0.tick(0.01)
      expect(modulatedWaveIndex(10, getLiveDelta('osc1type'))).toBe(10)

      pMac.set('macro1panelvalue', 512)
      const hMid = harness(pMac)
      hMid.tick(0.01)
      expect(modulatedWaveIndex(10, getLiveDelta('osc1type'))).toBe(73) // 10 + trunc(0.5 * 127)

      pMac.set('macro1panelvalue', 1024)
      const hMax = harness(pMac)
      hMax.tick(0.01)
      expect(modulatedWaveIndex(10, getLiveDelta('osc1type'))).toBe(137) // 10 + 127
    } finally {
      __liveModTest.reset()
    }

    // End-to-end Keytrack (src 18) -> osc3type (dest 18): matches DSP /32 law (not /60)
    const pKt = cleanPatch()
    pKt.set('osc3type', 49)
    pKt.set('modmatrix1modsource', 18) // Keytrack
    pKt.set('modmatrix1modtarget', 18) // Osc 3 Wave
    pKt.set('modmatrix1depth', 1024) // +1.0
    try {
      const h = harness(pKt)
      h.noteOn(36)
      h.tick(0.01)
      expect(modulatedWaveIndex(49, getLiveDelta('osc3type'))).toBe(0) // 49 + trunc(-0.75 * 127) -> clamped 0
      h.noteOn(48)
      h.tick(0.01)
      expect(modulatedWaveIndex(49, getLiveDelta('osc3type'))).toBe(2) // 49 + trunc(-0.375 * 127 = -47.625) = 2
      h.noteOn(60)
      h.tick(0.01)
      expect(modulatedWaveIndex(49, getLiveDelta('osc3type'))).toBe(49)
      h.noteOn(72)
      h.tick(0.01)
      expect(modulatedWaveIndex(49, getLiveDelta('osc3type'))).toBe(96) // 49 + trunc(+0.375 * 127 = +47.625) = 96
    } finally {
      __liveModTest.reset()
    }
  })
})
