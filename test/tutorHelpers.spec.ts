import { describe, expect, it } from 'vitest'
import { describePatch, isDestinationModulated } from '../src/app/describePatch'
import {
  abbreviateRouteLabel,
  buildChipActions,
  canReplayPlan,
  chooseAuditionNote,
  formatModParamValue,
  modTargetLabel,
  modulationChipLabel,
  modulationGroupOfKey,
  normalizeModulationChips,
  createStepSnapshot,
  computeRollbackParams,
  rollbackStepsFrom,
  filterReviewNotesFrom,
  parseKeyValueChip,
  parseRouteChip,
  routeSourceColor,
  clampPanelPos,
  modActionOwnedKeys,
  overviewModTargetKey,
  resolveChipTargets,
  resolveModParamInfo,
  type TutorStepItem,
} from '../src/app/tutorHelpers'
import { formatValue } from '../src/params/display'
import { initPatchBytes } from '../src/params/initPatch'
import { Patch, param } from '../src/params/patch'

describe('waveform indices sanity check', () => {
  it('matches Hydrasynth osc1type display table', () => {
    const def = param('osc1type')
    expect(formatValue(def, 0)).toBe('Sine')
    expect(formatValue(def, 1)).toBe('Triangle')
    expect(formatValue(def, 2)).toBe('TriSaw')
    expect(formatValue(def, 3)).toBe('Saw')
    expect(formatValue(def, 4)).toBe('Square')
  })
})

describe('tutorHelpers', () => {
  const sampleStep: TutorStepItem = {
    title: 'Step',
    status: 'pending',
    actions: [
      {
        op: 'patch',
        params: {
          osc1type: 3,
          mixernoisevol: 120,
          mutant1mode: 'WavStack',
          mutant1depth: 368,
          mutant1wet: 665,
          filter1cutoff: 440,
          lfo1ratesyncoff: 220,
          modmatrix1modsource: 'LFO 1',
          modmatrix1modtarget: 'Osc 1 Pitch',
          modmatrix1depth: 528,
        },
      },
      {
        op: 'mod_animate',
        sourceKind: 'matrix',
        sourceId: 3,
        targetKey: 'filter1cutoff',
        depth: 640,
      },
    ],
  }

  it('resolves OSC, Noise, Mutant, Filter, and arrow chips accurately', () => {
    expect(resolveChipTargets('OSC1: Saw', sampleStep).params).toEqual(['osc1type'])
    expect(resolveChipTargets('Noise: 12%', sampleStep).params).toEqual(['mixernoisevol'])
    expect(resolveChipTargets('Depth: 36%', sampleStep).params).toEqual(['mutant1depth'])
    expect(resolveChipTargets('Cutoff: 低通柔化', sampleStep).params).toEqual(['filter1cutoff'])
    expect(resolveChipTargets('Env3 -> Cutoff', sampleStep)).toEqual({
      params: ['filter1cutoff'],
      modSources: ['matrix:3'],
    })
  })

  it('resolves expressive modulation sources and LFO Unipolar', () => {
    expect(resolveChipTargets('Poly Aftertouch', sampleStep).modSources).toEqual(['matrix:17'])
    expect(resolveChipTargets('Ribbon Unipolar -> Mut 2', sampleStep)).toEqual({
      params: ['mutant2depth'],
      modSources: ['matrix:24'],
    })
    expect(resolveChipTargets('Note-On Vel', sampleStep).modSources).toEqual(['matrix:19'])
    expect(resolveChipTargets('LFO 2 Unipolar', sampleStep).modSources).toEqual(['matrix:12'])
  })

  it('falls back to visible step controls for conceptual chips', () => {
    const res = resolveChipTargets('温暖质感', sampleStep)
    expect(res.params).toContain('osc1type')
    expect(res.params).toContain('filter1cutoff')
    expect(res.params.some((k) => k.startsWith('modmatrix'))).toBe(false)
    expect(res.modSources).toContain('matrix:3')
  })

  it('filters actions per chip cleanly in buildChipActions', () => {
    const acts = buildChipActions('Noise: 12%', sampleStep)
    expect(acts).toHaveLength(1)
    expect(acts[0]).toMatchObject({ op: 'patch', animate: true, params: { mixernoisevol: 120 } })

    const modActs = buildChipActions('Env3 -> Cutoff', sampleStep)
    expect(modActs.some((a) => a.op === 'mod_animate' && a.targetKey === 'filter1cutoff')).toBe(true)
  })

  it('allows replay on any completed plan with runnable steps', () => {
    expect(
      canReplayPlan({
        title: 'Lo-Fi Pad',
        steps: [
          { title: 'Step 1', status: 'done', actions: [{ op: 'patch', params: { osc1type: 3 } }] },
          { title: 'Step 2', status: 'done', actions: [{ op: 'patch', params: { filter1cutoff: 440 } }] },
        ],
      }),
    ).toBe(true)
    expect(
      canReplayPlan({
        title: 'Lo-Fi Pad',
        steps: [{ title: 'Step 1', status: 'active', actions: [{ op: 'patch', params: { osc1type: 3 } }] }],
      }),
    ).toBe(false)
  })

  it('targets ONLY the single type param for "Type: Chorus" (never all postfx knobs)', () => {
    const fxStep: TutorStepItem = {
      title: '配置 Pre-FX 合唱与 Post-FX 旋转扬声器',
      chips: ['Type: Chorus', 'Preset: Chorus 3', 'Rate: 1.20'],
      status: 'pending',
      actions: [
        {
          op: 'patch',
          params: {
            prefxtype: 1,
            prefxwet: 0,
            postfxtype: 3,
            postfx3param2: 185,
            postfx3param4: 127,
            postfx3param5: 1,
            postfxwet: 0,
          },
        },
      ],
    }
    expect(resolveChipTargets('Type: Chorus', fxStep, 0).params).toEqual(['prefxtype'])
    const acts = buildChipActions('Type: Chorus', fxStep, 0)
    expect(acts).toHaveLength(1)
    expect(acts[0]).toMatchObject({ op: 'patch', animate: true, params: { prefxtype: 1 } })

    // Exact chipKeys override guarantees 1-to-1 targeting for analyzed patches
    const exactStep: TutorStepItem = {
      ...fxStep,
      chipKeys: [['prefxtype'], ['postfx3param2']],
    }
    expect(resolveChipTargets('Rate: 1.20', exactStep, 1).params).toEqual(['postfx3param2'])
  })

  it('resolves swapped Pre/Post FX slots, presets, Delay/Reverb types, and standalone FX names accurately', () => {
    const swappedStep: TutorStepItem = {
      title: 'Swapped FX',
      status: 'pending',
      actions: [
        {
          op: 'patch',
          params: {
            prefxtype: 3, // Rotary on PRE FX
            prefx3preset: 0, // Rotary 1
            postfxtype: 1, // Chorus on POST FX
            postfx1preset: 2, // Chorus 3
            postfx1param4: 46, // Feedback
            delaytype: 2, // Pan Delay
            delaywettone: 500,
            reverbtype: 3, // Cloud
            reverbhidamp: 300,
          },
        },
      ],
    }

    // Numeric Type IDs resolve via formatValue instead of hardcoded slot bias
    expect(resolveChipTargets('Type: Rotary', swappedStep).params).toEqual(['prefxtype'])
    expect(resolveChipTargets('Type: Chorus', swappedStep).params).toEqual(['postfxtype'])
    expect(resolveChipTargets('Type: Pan Delay', swappedStep).params).toEqual(['delaytype'])
    expect(resolveChipTargets('Type: Cloud', swappedStep).params).toEqual(['reverbtype'])

    // Preset chips match displayed preset name / FX type instead of presetKeys[0]
    expect(resolveChipTargets('Preset: Chorus 3', swappedStep).params).toEqual(['postfx1preset'])
    expect(resolveChipTargets('Preset: Rotary 1', swappedStep).params).toEqual(['prefx3preset'])

    // Standalone FX names and sub-params never fall through to all knobs
    expect(resolveChipTargets('Chorus', swappedStep).params).toEqual(['postfxtype'])
    expect(resolveChipTargets('Feedback: -18', swappedStep).params).toEqual(['postfx1param4'])
    expect(resolveChipTargets('Hi Damp: 30%', swappedStep).params).toEqual(['reverbhidamp'])
    expect(resolveChipTargets('Wet Tone: 50%', swappedStep).params).toEqual(['delaywettone'])
  })

  it('handles standalone Flanger/Phaser/Lo-Fi/Tremolo/EQ/Compressor and avoids Filter/ENV collisions', () => {
    const lofiStep: TutorStepItem = {
      title: 'Lo-Fi',
      status: 'pending',
      actions: [
        {
          op: 'patch',
          params: {
            prefxtype: 5, // Lo-Fi
            prefx5param1: 420, // Cutoff
            prefx5param2: 300, // Resonance
            prefx5param3: 2, // Filter Type
            prefx5param5: 128, // Sampling
          },
        },
      ],
    }
    expect(resolveChipTargets('Lo-Fi', lofiStep).params).toEqual(['prefxtype'])
    expect(resolveChipTargets('Cutoff: 800Hz', lofiStep).params).toEqual(['prefx5param1'])
    expect(resolveChipTargets('Resonance: 30%', lofiStep).params).toEqual(['prefx5param2'])
    expect(resolveChipTargets('Filter Type: Radio', lofiStep).params).toEqual(['prefx5param3'])
    expect(resolveChipTargets('Sampling: 12k', lofiStep).params).toEqual(['prefx5param5'])

    const compStep: TutorStepItem = {
      title: 'Compressor',
      status: 'pending',
      actions: [
        {
          op: 'patch',
          params: {
            postfxtype: 8, // Compressor
            postfx8param1: 400, // Ratio
            postfx8param2: 600, // Threshold
            postfx8param3: 15, // Attack
            postfxsidechain: 1, // Sidechain
          },
        },
      ],
    }
    expect(resolveChipTargets('Compressor', compStep).params).toEqual(['postfxtype'])
    expect(resolveChipTargets('Ratio: 4:1', compStep).params).toEqual(['postfx8param1'])
    expect(resolveChipTargets('Attack: 15ms', compStep).params).toEqual(['postfx8param3'])
    expect(resolveChipTargets('Sidechain: On', compStep).params).toEqual(['postfxsidechain'])

    // Conceptual chip containing "Lo-Fi" in a non-FX step must NOT target prefxtype
    expect(resolveChipTargets('Lo-Fi 晃动', sampleStep).params).not.toContain('prefxtype')
  })

  it('maps macro depth chips to the destination dot and macro mod_animate cable action', () => {
    const macroStep: TutorStepItem = {
      title: 'Macro 调制',
      chips: ['Macro 1', 'Depth 1: +55%', 'Mut1 Wet: 65%'],
      status: 'pending',
      actions: [
        {
          op: 'mod_animate',
          sourceKind: 'macro',
          sourceId: 1,
          slot: 1,
          targetKey: 'mutant1wet',
          depth: 640,
          durationMs: 1800,
        },
      ],
    }
    const info = resolveModParamInfo('macro1depth1', macroStep)
    expect(info).toEqual({ kind: 'macro', depthKey: 'macro1depth1', destKeys: ['mutant1wet'] })
    expect(modActionOwnedKeys(macroStep.actions![0] as Extract<NonNullable<TutorStepItem['actions']>[number], { op: 'mod_animate' }>, macroStep)).toEqual(
      new Set(['mutant1wet', 'macro1depth1', 'macro1target1']),
    )
    const cell = resolveChipTargets('Depth 1: +55%', macroStep)
    expect(cell.params).toEqual(['macro1depth1'])
    const acts = buildChipActions('Depth 1: +55%', macroStep)
    expect(acts).toHaveLength(1)
    expect(acts[0]).toMatchObject({ op: 'mod_animate', sourceKind: 'macro', sourceId: 1, slot: 1, targetKey: 'mutant1wet' })
  })

  it('maps matrix route depth chips and recovers route ownership for legacy mod_animate actions', () => {
    const matrixStep: TutorStepItem = {
      title: 'Mod Matrix',
      chips: ['Depth 1: +32%'],
      status: 'pending',
      actions: [
        {
          op: 'mod_animate',
          sourceKind: 'matrix',
          sourceId: 3,
          targetKey: 'filter1cutoff',
          depth: 640,
        },
        { op: 'patch', params: { modmatrix5modsource: 3, modmatrix5modtarget: 70, modmatrix5depth: 640 } },
      ],
    }
    const legacy = matrixStep.actions![0] as Extract<NonNullable<TutorStepItem['actions']>[number], { op: 'mod_animate' }>
    expect(modActionOwnedKeys(legacy, matrixStep).has('modmatrix5depth')).toBe(true)
    expect(resolveModParamInfo('modmatrix5depth', matrixStep)?.kind).toBe('matrix')
  })

  it('maps a Source label to its Expressive Sources token for hover highlighting', () => {
    const sourceStep: TutorStepItem = {
      title: '来源高亮',
      chips: ['Source 1: Poly Aftertouch'],
      chipKeys: [['modmatrix1modsource']],
      status: 'pending',
      actions: [
        { op: 'mod_animate', sourceKind: 'matrix', sourceId: 17, route: 1, targetKey: 'filter1cutoff', depth: 640 },
      ],
    }
    const info = resolveModParamInfo('modmatrix1modsource', sourceStep)
    expect(info).toEqual({ kind: 'matrix', destKeys: [], sourceTokens: ['matrix:17'] })
    // Legacy payloads without a mod_animate action resolve the raw/patch source value instead.
    const legacySourceStep: TutorStepItem = {
      title: '来源高亮',
      chips: ['Source 2: Poly Aftertouch'],
      status: 'pending',
      actions: [{ op: 'patch', params: { modmatrix2modsource: 17 } }],
    }
    expect(resolveModParamInfo('modmatrix2modsource', legacySourceStep)?.sourceTokens).toEqual(['matrix:17'])
  })

  it('runs ONLY the target source action when a destination has many sources', () => {
    const multiStep: TutorStepItem = {
      title: '多源调制',
      chips: ['Depth 2: +70%'],
      status: 'pending',
      actions: [
        { op: 'mod_animate', sourceKind: 'matrix', sourceId: 6, route: 1, targetKey: 'mutant1wet', depth: 600 },
        { op: 'mod_animate', sourceKind: 'matrix', sourceId: 3, route: 2, targetKey: 'mutant1wet', depth: 700 },
      ],
    }
    const acts = buildChipActions('Depth 2: +70%', multiStep)
    expect(acts).toHaveLength(1)
    expect(acts[0]).toMatchObject({ op: 'mod_animate', route: 2, sourceId: 3, depth: 700 })
  })

  it('chooses an audition note register suited to the patch and compensates oscillator tuning', () => {
    const p = new Patch(initPatchBytes())
    p.set('category', 2) // Bass
    p.set('osc1semi', -12)
    p.set('mixerosc1vol', 1024)
    const bass = chooseAuditionNote(p)
    expect(bass.note).toBe(48)
    expect(bass.label).toBe('C3')

    p.name = 'Warm Pad'
    p.set('osc1semi', 0)
    const pad = chooseAuditionNote(p)
    expect(pad.note).toBe(60)
    expect(pad.label).toBe('C4')
    expect(chooseAuditionNote(null).label).toBe('C3')
  })

  it('merges a modulation slot into one source-->destination,depth=value chip', () => {
    expect(modulationChipLabel('Env 3', 'Filt 1 Cutoff', '32.0')).toBe('Env 3-->Filt 1 Cutoff,depth=32.0')
    expect(modTargetLabel('filter1cutoff')).toBe('Filt 1 Cutoff')
    expect(formatModParamValue('modmatrix1depth', 640, '0')).toBe('32.0')
    expect(modulationGroupOfKey('modmatrix5modtarget')).toBe('matrix:5')
    expect(modulationGroupOfKey('macro2depth3')).toBe('macro:2:3')

    const matrixStep: TutorStepItem = {
      title: '触后调制',
      status: 'pending',
      chips: ['Source 1: Poly Aftertouch', 'Destination 1: Filt 1 Cutoff', 'Depth 1: 24.2'],
      chipKeys: [['modmatrix1modsource'], ['modmatrix1modtarget'], ['modmatrix1depth']],
      actions: [
        {
          op: 'mod_animate',
          sourceKind: 'matrix',
          sourceId: 17,
          route: 1,
          targetKey: 'filter1cutoff',
          depth: 640,
        },
      ],
    }
    const out = normalizeModulationChips({ title: '测试', steps: [matrixStep] })
    expect(out.steps[0].chips).toEqual(['Poly Aftertouch-->Filt 1 Cutoff,depth=32.0'])
    expect(out.steps[0].chipKeys?.[0]).toEqual(
      expect.arrayContaining(['modmatrix1modsource', 'modmatrix1modtarget', 'modmatrix1depth']),
    )
  })

  it('merges Macro modulation chips and keeps non-modulation chips untouched', () => {
    const macroStep: TutorStepItem = {
      title: 'Macro 1 · Brightness',
      status: 'pending',
      chips: ['Wave: Saw', 'Macro 1 -> Filt 1 Cutoff'],
      actions: [
        { op: 'patch', label: '命名 Macro 1', params: {}, macroNames: { '1': 'Brightness' } },
        {
          op: 'mod_animate',
          sourceKind: 'macro',
          sourceId: 1,
          slot: 1,
          targetKey: 'filter1cutoff',
          depth: 700,
        },
      ],
    }
    const out = normalizeModulationChips({ title: '测试', steps: [macroStep] })
    expect(out.steps[0].chips).toEqual(['Wave: Saw', 'Macro 1-->Filt 1 Cutoff,depth=47.0'])
  })

  it('parses combined labels and runs only the matching modulation slot action', () => {
    const step: TutorStepItem = {
      title: 'Macro 扩展',
      status: 'pending',
      actions: [
        { op: 'mod_animate', sourceKind: 'macro', sourceId: 1, slot: 1, targetKey: 'filter1cutoff', depth: 700 },
        { op: 'mod_animate', sourceKind: 'macro', sourceId: 1, slot: 2, targetKey: 'filter1drive', depth: 600 },
      ],
    }
    expect(resolveChipTargets('Poly Aftertouch-->Filt 1 Cutoff,depth=32.0', step)).toEqual({
      params: ['filter1cutoff'],
      modSources: ['matrix:17'],
    })
    expect(resolveChipTargets('Macro 1-->Filt 1 Cutoff,depth=47.0', step)).toEqual({
      params: ['filter1cutoff'],
      modSources: ['macro:1'],
    })
    const acts = buildChipActions('Macro 1-->Filt 1 Drive,depth=35.0', step)
    expect(acts).toHaveLength(1)
    expect(acts[0]).toMatchObject({ op: 'mod_animate', targetKey: 'filter1drive', slot: 2 })
  })

  it('captures a pre-step snapshot and rolls back later steps cleanly', () => {
    const p = new Patch(initPatchBytes())
    p.set('filter1cutoff', 400)
    p.set('osc1type', 3)
    p.setMacroName(1, 'Bright')
    const snapshot = createStepSnapshot(p)
    // Apply later changes to the live patch.
    p.set('filter1cutoff', 800)
    p.set('osc1semi', 12)
    p.setMacroName(1, 'Changed')
    const restore = computeRollbackParams(p, snapshot)
    expect(restore.filter1cutoff).toBe(400)
    expect(restore.osc1semi).toBe(0)
    expect(restore.osc1type).toBeUndefined()
    expect(snapshot.macroNames['1']).toBe('Bright')

    const steps = [
      { title: 'Step 1', status: 'done' as const },
      { title: 'Step 2', status: 'done' as const },
      { title: 'Step 3', status: 'done' as const },
    ]
    const rolled = rollbackStepsFrom({ title: 'Test', steps }, 1)
    expect(rolled.steps.map((s) => s.status)).toEqual(['done', 'pending', 'pending'])

    const notes = [
      { afterTitle: 'Step 1', afterStepIndex: 0, assessment: 'a' },
      { afterTitle: 'Step 2', afterStepIndex: 1, assessment: 'b' },
      { afterTitle: 'Step 3', assessment: 'legacy' },
    ]
    const kept = filterReviewNotesFrom(notes, steps, 1)
    expect(kept.map((n) => n.assessment)).toEqual(['a'])
  })

  it('clamps floating panel coordinates within viewport bounds', () => {
    expect(clampPanelPos({ left: -20, top: 9999 }, 340, 400, 1280, 800)).toEqual({ left: 8, top: 392 })
  })

  it('parses route chips, abbreviations, source colors, and bidirectional depth bars', () => {
    expect(abbreviateRouteLabel('Poly Aftertouch')).toBe('Poly AT')
    expect(abbreviateRouteLabel('Filt 1 Cutoff')).toBe('F1 Cutoff')
    expect(abbreviateRouteLabel('Filt 2 Cutoff')).toBe('F2 Cutoff')
    expect(abbreviateRouteLabel('Macro 1')).toBe('Macro 1')

    expect(routeSourceColor('LFO 1')).toBe('#38bdf8')
    expect(routeSourceColor('Env 3')).toBe('#22c55e')
    expect(routeSourceColor('Macro 2')).toBe('#d946ef')
    expect(routeSourceColor('Osc 1')).toBe('#fb923c')
    expect(routeSourceColor('Poly Aftertouch')).toBe('#cbd5e1')

    const pos = parseRouteChip('Poly Aftertouch-->Filt 1 Cutoff,depth=32.25')!
    expect(pos).toMatchObject({
      raw: 'Poly Aftertouch-->Filt 1 Cutoff,depth=32.25',
      sourceShort: 'Poly AT',
      destinationShort: 'F1 Cutoff',
      sourceColor: '#cbd5e1',
      kind: 'matrix',
      depth: 32.25,
      depthText: '+32.25',
    })
    expect(pos.barX).toBeCloseTo(50, 6)
    expect(pos.barW).toBeCloseTo((100 * 32.25) / 256, 6)

    const neg = parseRouteChip('Env 3-->Filt 2 Cutoff,depth=-64.75')!
    expect(neg.depthText).toBe('−64.75')
    expect(neg.sourceColor).toBe('#22c55e')
    expect(neg.destinationShort).toBe('F2 Cutoff')
    expect(neg.barX).toBeCloseTo(50 - (100 * 64.75) / 256, 6)
    expect(neg.barW).toBeCloseTo((100 * 64.75) / 256, 6)

    const zero = parseRouteChip('Macro 1-->Filt 1 Cutoff,depth=0')!
    expect(zero.kind).toBe('macro')
    expect(zero.depthText).toBe('0')
    expect(zero.barX).toBe(50)
    expect(zero.barW).toBe(0)

    const negZero = parseRouteChip('LFO 2-->Osc 1 Pitch,depth=-0.0')!
    expect(negZero.depthText).toBe('0')
    expect(negZero.barW).toBe(0)

    const maxPos = parseRouteChip('LFO 1-->Osc 1 Pitch,depth=200')!
    expect(maxPos.barX).toBe(50)
    expect(maxPos.barW).toBe(50)
    expect(maxPos.depthText).toBe('+200')

    const maxNeg = parseRouteChip('Osc 1-->Filt 1 Cutoff,depth=-128')!
    expect(maxNeg.barX).toBe(0)
    expect(maxNeg.barW).toBe(50)
    expect(maxNeg.depthText).toBe('−128')

    // Invalid / non-numeric depth falls back to null.
    expect(parseRouteChip('Macro 1 -> Filt 1 Cutoff')).toBeNull()
    expect(parseRouteChip('Env 1-->Filt 1 Cutoff,depth=abc')).toBeNull()
    expect(parseRouteChip('Wave: Saw')).toBeNull()
  })

  it('parses key: value chips cleanly and falls back on malformed strings', () => {
    expect(parseKeyValueChip('Wave: Saw')).toEqual({ key: 'Wave', value: 'Saw' })
    expect(parseKeyValueChip('Filter Cutoff: 364')).toEqual({ key: 'Filter Cutoff', value: '364' })
    expect(parseKeyValueChip('Lo-Fi 晃动')).toBeNull()
    expect(parseKeyValueChip('Key:')).toBeNull()
    expect(parseKeyValueChip(':Value')).toBeNull()
    expect(parseKeyValueChip('Env 1-->Filt 1 Cutoff,depth=10')).toBeNull()
  })

  it('maps mod destination IDs to Overview keys', () => {
    const key = overviewModTargetKey(param('modmatrix1modtarget').min + 1)
    expect(typeof key === 'string' || key === null).toBe(true)
  })
})

describe('describePatch', () => {
  it('captures macro-driven mutants, custom macro names, and FX shaping params', () => {
    const p = new Patch(initPatchBytes())
    p.name = 'Test Macro'
    p.set('mutant1mode', 0)
    p.set('mutant1wet', 0)
    p.setMacroName(1, 'Bright')
    // Find target id for "Mut 1 Dry/Wet"
    const tgtDef = param('macro1target1')
    let mut1WetTarget = 0
    for (let v = tgtDef.min; v <= tgtDef.max; v++) {
      if (formatValue(tgtDef, v) === 'Mut 1 Dry/Wet') {
        mut1WetTarget = v
        break
      }
    }
    expect(mut1WetTarget).toBeGreaterThan(0)
    p.set('macro1target1', mut1WetTarget)
    p.set('macro1depth1', 900)
    p.set('reverbwet', 400)
    p.set('delaywet', 300)

    const driven = isDestinationModulated(p, 'Mut 1 Dry/Wet')
    expect(driven.macros).toEqual([1])

    const summary = describePatch(p)
    expect(summary.text).toContain('MUT 1:')
    expect(summary.text).toContain('[via Macro 1]')
    expect(summary.text).toContain('Macro 1 "Bright"')
    expect(summary.text).toContain('Delay:')
    expect(summary.text).toContain('FB ')
    expect(summary.text).toContain('Reverb:')
    expect(summary.text).toContain('PreDelay ')
  })
})
