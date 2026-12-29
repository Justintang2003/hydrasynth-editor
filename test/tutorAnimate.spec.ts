import { describe, expect, it } from 'vitest'
import {
  TUTOR_ANIMATE_STORAGE_KEY,
  formatRouteDisplaySummary,
  formatStepMenuItems,
  formatStepRunLabel,
  getDemoButtonLabel,
  parseRouteChip,
  prepareActionForExecution,
  resolveAnimatePreference,
  resolveModAnimateAsPatch,
  type TutorAction,
} from '../src/app/tutorHelpers'
import { initPatchBytes } from '../src/params/initPatch'
import { Patch } from '../src/params/patch'
import { CENTER_DEPTH, destinationOf } from '../src/ui/modDestinations'

function applyPatchAction(patch: Patch, action: Extract<TutorAction, { op: 'patch' }>) {
  for (const [k, v] of Object.entries(action.params)) {
    if (typeof v === 'number') patch.set(k, v)
  }
}

describe('tutor animate toggle & UI helpers', () => {
  it('resolves animate preference with stored value overriding prefers-reduced-motion', () => {
    expect(TUTOR_ANIMATE_STORAGE_KEY).toBe('hydra-tutor-animate')
    expect(resolveAnimatePreference('1', true)).toBe(true)
    expect(resolveAnimatePreference('1', false)).toBe(true)
    expect(resolveAnimatePreference('0', false)).toBe(false)
    expect(resolveAnimatePreference('0', true)).toBe(false)
    expect(resolveAnimatePreference(null, false)).toBe(true)
    expect(resolveAnimatePreference(null, true)).toBe(false)
    expect(resolveAnimatePreference(undefined, true)).toBe(false)
    expect(resolveAnimatePreference('', false)).toBe(true)
    expect(resolveAnimatePreference('unexpected', true)).toBe(false)
  })

  it('formats demo button labels for animate on/off and replay states', () => {
    expect(getDemoButtonLabel(true, false)).toBe('逐步演示')
    expect(getDemoButtonLabel(true, true)).toBe('重新演示')
    expect(getDemoButtonLabel(false, false)).toBe('立即执行全部')
    expect(getDemoButtonLabel(false, true)).toBe('立即重放全部')
  })

  it('formats step card run labels, overflow menu items, and readable route summaries', () => {
    expect(formatStepRunLabel('pending', false)).toBe('执行')
    expect(formatStepRunLabel('done', false)).toBe('重做')
    expect(formatStepRunLabel('active', true)).toBe('执行中')

    expect(formatStepMenuItems({ isCollapsed: true, hasSnapshot: false, busy: false })).toEqual({
      rollbackLabel: '回到此步骤',
      rollbackDisabled: true,
      rollbackTitle: '先执行此步骤后才能回到这里',
      toggleLabel: '展开步骤',
    })
    expect(formatStepMenuItems({ isCollapsed: false, hasSnapshot: true, busy: false })).toEqual({
      rollbackLabel: '回到此步骤',
      rollbackDisabled: false,
      rollbackTitle: '撤销此步骤及之后的所有步骤，恢复到该步骤应用前的音色',
      toggleLabel: '收起步骤',
    })
    expect(formatStepMenuItems({ isCollapsed: false, hasSnapshot: true, busy: true }).rollbackDisabled).toBe(true)

    const route = parseRouteChip('Poly Aftertouch-->Filt 1 Cutoff,depth=32.25')!
    expect(formatRouteDisplaySummary(route)).toBe('Poly AT → F1 Cutoff · +32.25')
    const lfoRoute = parseRouteChip('LFO 1-->Filt 1 Cutoff,depth=25')!
    expect(formatRouteDisplaySummary(lfoRoute)).toBe('LFO 1 → F1 Cutoff · +25')
  })

  it('commits matrix mod_animate routes identically when animation is off', () => {
    const patch = new Patch(initPatchBytes())
    const cutoffDest = destinationOf('filter1cutoff')!
    const act: Extract<TutorAction, { op: 'mod_animate' }> = {
      op: 'mod_animate',
      sourceKind: 'matrix',
      sourceId: 3, // Env 3
      targetKey: 'filter1cutoff',
      depth: 640,
      durationMs: 1800,
    }

    const instant = resolveModAnimateAsPatch(act, patch)
    expect(instant.op).toBe('patch')
    expect(instant.animate).toBe(false)
    expect(instant.params).toEqual({
      modmatrix1modsource: 3,
      modmatrix1modtarget: cutoffDest,
      modmatrix1depth: 640,
    })

    // Updating an existing route must reuse that route (not allocate route 2).
    applyPatchAction(patch, instant)
    const update = resolveModAnimateAsPatch({ ...act, depth: 760 }, patch)
    expect(update.params).toEqual({
      modmatrix1modsource: 3,
      modmatrix1modtarget: cutoffDest,
      modmatrix1depth: 760,
    })

    // Explicit route matches even when multiple routes drive the same destination.
    patch.set('modmatrix4modsource', 3)
    patch.set('modmatrix4modtarget', cutoffDest)
    patch.set('modmatrix4depth', 500)
    const targeted = resolveModAnimateAsPatch({ ...act, route: 4, depth: '32.0' }, patch)
    expect(targeted.params).toEqual({
      modmatrix4modsource: 3,
      modmatrix4modtarget: cutoffDest,
      modmatrix4depth: 640,
    })

    // Undefined depth defaults to CENTER_DEPTH (512).
    const centered = resolveModAnimateAsPatch({ ...act, depth: undefined }, patch)
    expect(centered.params.modmatrix1depth).toBe(CENTER_DEPTH)
  })

  it('commits macro mod_animate assignments identically and enforces capacity errors', () => {
    const patch = new Patch(initPatchBytes())
    const cutoffDest = destinationOf('filter1cutoff')!
    const wetDest = destinationOf('mutant1wet')!
    const act: Extract<TutorAction, { op: 'mod_animate' }> = {
      op: 'mod_animate',
      sourceKind: 'macro',
      sourceId: 2,
      slot: 3,
      targetKey: 'mutant1wet',
      depth: 700,
    }

    // Uses requested empty slot 3.
    const created = resolveModAnimateAsPatch(act, patch)
    expect(created).toMatchObject({
      op: 'patch',
      animate: false,
      params: { macro2target3: wetDest, macro2depth3: 700 },
    })

    // Reuses existing slot 3 on subsequent updates.
    applyPatchAction(patch, created)
    const updated = resolveModAnimateAsPatch({ ...act, slot: 1, depth: 820 }, patch)
    expect(updated.params).toEqual({ macro2target3: wetDest, macro2depth3: 820 })

    // Fill remaining macro 2 slots and assert capacity block for a new destination.
    for (let s = 1; s <= 8; s++) {
      patch.set(`macro2target${s}`, wetDest)
    }
    expect(() =>
      resolveModAnimateAsPatch({ op: 'mod_animate', sourceKind: 'macro', sourceId: 2, targetKey: 'filter1cutoff', depth: 600 }, patch),
    ).toThrow(/Macro 2 is full/)

    // Existing destination still succeeds even when macro is full.
    expect(resolveModAnimateAsPatch({ ...act, depth: 550 }, patch).params.macro2depth3).toBe(550)

    // Matrix full check.
    for (let r = 1; r <= 32; r++) {
      patch.set(`modmatrix${r}modsource`, 1)
      patch.set(`modmatrix${r}modtarget`, cutoffDest)
    }
    expect(() =>
      resolveModAnimateAsPatch({ op: 'mod_animate', sourceKind: 'matrix', sourceId: 6, targetKey: 'filter1cutoff', depth: 600 }, patch),
    ).toThrow(/Mod matrix full/)
  })

  it('guarantees identical final patch state between animate ON and OFF across mixed actions', () => {
    const patchAnim = new Patch(initPatchBytes())
    const patchInstant = new Patch(initPatchBytes())
    const cutoffDest = destinationOf('filter1cutoff')!
    const oscPitchDest = destinationOf('osc1semi')!

    const actions: TutorAction[] = [
      { op: 'patch', params: { osc1type: 3, filter1cutoff: 420 } },
      { op: 'patch', params: { mutant1wet: 665 }, animate: false },
      { op: 'mod_animate', sourceKind: 'matrix', sourceId: 6, targetKey: 'osc1semi', depth: 528, durationMs: 1600 },
      { op: 'mod_animate', sourceKind: 'macro', sourceId: 1, slot: 1, targetKey: 'filter1cutoff', depth: 640, durationMs: 1600 },
    ]

    // Simulated animated execution (animateSteps = true): mod_animate stays mod_animate and commits route/slot/depth.
    for (const raw of actions) {
      const a = prepareActionForExecution(raw, true, patchAnim)
      if (a.op === 'patch') {
        if (raw.op === 'patch' && raw.animate === false) expect(a.animate).toBe(false)
        else expect(a.animate).toBe(true)
        applyPatchAction(patchAnim, a)
      } else if (a.op === 'mod_animate') {
        // Mirror animateModRoute's commit step:
        const committed = resolveModAnimateAsPatch(a, patchAnim)
        applyPatchAction(patchAnim, committed)
      }
    }

    // Instant execution (animateSteps = false): every action becomes animate: false patch.
    for (const raw of actions) {
      const a = prepareActionForExecution(raw, false, patchInstant)
      expect(a.op).toBe('patch')
      if (a.op === 'patch') {
        expect(a.animate).toBe(false)
        applyPatchAction(patchInstant, a)
      }
    }

    const keys = [
      'osc1type',
      'filter1cutoff',
      'mutant1wet',
      'modmatrix1modsource',
      'modmatrix1modtarget',
      'modmatrix1depth',
      'macro1target1',
      'macro1depth1',
    ]
    for (const k of keys) {
      expect(patchInstant.get(k)).toBe(patchAnim.get(k))
    }
    expect(patchInstant.get('modmatrix1modtarget')).toBe(oscPitchDest)
    expect(patchInstant.get('macro1target1')).toBe(cutoffDest)

    // No patch loaded while animateSteps = false throws a clear error for mod_animate.
    expect(() =>
      prepareActionForExecution(actions[2], false, null),
    ).toThrow(/未连接到音色/)

    // Init & note pass through unchanged.
    expect(prepareActionForExecution({ op: 'init' }, false, null)).toEqual({ op: 'init' })
    expect(prepareActionForExecution({ op: 'note', note: 60 }, false, null)).toEqual({ op: 'note', note: 60 })
  })
})
