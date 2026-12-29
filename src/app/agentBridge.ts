import { formatValue, parseDisplayValue } from '../params/display'
import { CHOICE_TABLES } from '../params/generated'
import { PARAM_BY_KEY } from '../params/patch'
import { describePatch, isDestinationModulated } from './describePatch'
import { animateModRoute } from './modDrag'
import { resolveModParamInfo } from './tutorHelpers'
import { animateModDepthVisual, clearTutorModFocus } from './tutorModFocus'
import { useEditor } from './store'
import {
  clearTutorOverlay,
  ensureTutorLauncher,
  notifyMutedMutants,
  registerTutorActionRunner,
  registerTutorCancelHandler,
  registerTutorStateProvider,
  setTutorOverlay,
  type TutorAction,
  type TutorOverlayPayload,
} from './tutorOverlay'

interface BridgeReq {
  id: string
  op: 'state' | 'describe' | 'patch' | 'init' | 'note' | 'mod_animate' | 'tutor' | 'tutor_clear' | 'cancel'
  keys?: string[]
  label?: string
  name?: string
  params?: Record<string, number | string>
  note?: number
  velocity?: number
  durationMs?: number
  sourceKind?: 'matrix' | 'macro'
  sourceId?: number
  route?: number
  slot?: number
  sourceLabel?: string
  targetKey?: string
  depth?: number | string
  tutor?: TutorOverlayPayload
}

let activeRunToken = 0

export function cancelTutorRun() {
  activeRunToken++
  clearTutorModFocus()
  document.querySelectorAll('.ht-knob-active, .ht-ring-active, .ht-ring-turning, .ht-ring-hover').forEach((el) => {
    el.classList.remove('ht-knob-active', 'ht-ring-active', 'ht-ring-turning', 'ht-ring-hover')
  })
}

function resolveValue(key: string, val: number | string, current?: number): number {
  const def = PARAM_BY_KEY.get(key)
  if (!def) throw new Error(`Unknown parameter "${key}"`)
  if (typeof val === 'number') {
    return Math.max(def.min, Math.min(def.max, Math.round(val)))
  }
  const s = val.trim()
  const parsed = parseDisplayValue(def, s, current ?? def.min)
  if (parsed !== null) return parsed
  if (def.choices !== undefined) {
    const table = CHOICE_TABLES[def.choices] as Array<[number, string]> | undefined
    if (table) {
      const lower = s.toLowerCase()
      const hit = table.find(([, label]) => label.toLowerCase() === lower)
      if (hit) return hit[0]
    }
  }
  if (/^-?\d+$/.test(s)) {
    const num = Number(s)
    return Math.max(def.min, Math.min(def.max, num))
  }
  throw new Error(`Cannot parse "${val}" for parameter "${key}"`)
}

function resolveDepth(depth: number | string | undefined, slotHint = 1): number | undefined {
  if (depth === undefined) return undefined
  if (typeof depth === 'number') return Math.max(0, Math.min(1024, Math.round(depth)))
  const def = PARAM_BY_KEY.get(`modmatrix${slotHint}depth`)
  if (def) {
    const parsed = parseDisplayValue(def, depth, 512)
    if (parsed !== null) return parsed
  }
  const num = Number(depth)
  if (!Number.isNaN(num)) return Math.max(0, Math.min(1024, Math.round(num)))
  throw new Error(`Cannot parse depth "${depth}"`)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function findParamShell(key: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.param-shell[data-param="${CSS.escape(key)}"]`)
}

function setKnobHighlight(el: HTMLElement | null, on: boolean) {
  if (!el) return
  if (on) {
    el.classList.add('ht-knob-active')
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
  } else {
    el.classList.remove('ht-knob-active')
  }
}

function isRunAborted(token: number, expectedPatch: object | undefined): boolean {
  if (token !== activeRunToken) return true
  const cur = useEditor.getState().sync?.patch
  if (!cur) return true
  if (expectedPatch && cur !== expectedPatch) return true
  return false
}

async function animateParamValue(
  key: string,
  target: number,
  durationMs: number,
  token: number,
  expectedPatch: object | undefined,
): Promise<boolean> {
  if (isRunAborted(token, expectedPatch)) return false
  const store = useEditor.getState()
  const patch = store.sync?.patch
  const def = PARAM_BY_KEY.get(key)
  if (!patch || !def) {
    store.set(key, target)
    return true
  }
  // Modulation depth params live on a destination knob's top-left dot and hover card,
  // not as standalone Overview knobs: highlight/turn the dot and animate the card's depth.
  const modInfo = resolveModParamInfo(key, undefined, patch)
  if (modInfo?.depthKey === key) {
    const visual = await animateModDepthVisual({
      kind: modInfo.kind,
      depthKey: key,
      depth: target,
      durationMs: 680,
      shouldAbort: () => isRunAborted(token, expectedPatch),
    })
    if (visual.handled) return !visual.cancelled && !isRunAborted(token, expectedPatch)
  }

  const el = findParamShell(key)
  setKnobHighlight(el, true)

  const from = patch.get(key)
  const isContinuous = def.choices === undefined && def.widget !== 'check' && !def.options && def.max - def.min >= 4
  const canTween = isContinuous && from !== target && Boolean(el)

  try {
    if (canTween) {
      await sleep(120)
      if (isRunAborted(token, expectedPatch)) return false
      store.beginGesture()
      try {
        await new Promise<void>((resolve) => {
          const start = performance.now()
          let lastSent = from
          let lastSentAt = 0
          const tick = (now: number) => {
            if (isRunAborted(token, expectedPatch)) {
              resolve()
              return
            }
            const rawT = Math.min(1, (now - start) / durationMs)
            const v = Math.round(from + (target - from) * easeOutCubic(rawT))
            if (v !== lastSent && (rawT >= 1 || now - lastSentAt >= 45)) {
              store.set(key, v)
              lastSent = v
              lastSentAt = now
            }
            if (rawT < 1) requestAnimationFrame(tick)
            else resolve()
          }
          requestAnimationFrame(tick)
        })
        if (isRunAborted(token, expectedPatch)) return false
        if (useEditor.getState().sync?.patch?.get(key) !== target) {
          store.set(key, target)
        }
      } finally {
        store.endGesture()
      }
      await sleep(200)
    } else {
      if (el) await sleep(140)
      if (isRunAborted(token, expectedPatch)) return false
      store.set(key, target)
      if (el) await sleep(220)
    }
    return !isRunAborted(token, expectedPatch)
  } finally {
    setKnobHighlight(el, false)
  }
}

async function runAction(action: TutorAction): Promise<unknown> {
  const store = useEditor.getState()
  if (action.op === 'init') {
    await store.initPatch()
    return { patchName: useEditor.getState().sync?.patch?.name ?? null }
  }
  if (action.op === 'note') {
    const n = action.note ?? 36
    const v = action.velocity ?? 110
    store.note(n, true, v)
    setTimeout(() => useEditor.getState().note(n, false), action.durationMs ?? 250)
    return { note: n, velocity: v }
  }
  if (action.op === 'patch') {
    const patch = store.sync?.patch
    if (!patch) throw new Error('未连接到音色，请先点击 Connect 并打开音色')
    const token = activeRunToken
    const entries = Object.entries(action.params ?? {})
    const resolved = entries.map(([k, v]) => {
      const def = PARAM_BY_KEY.get(k)
      const current = patch && def ? patch.get(k) : def?.min
      const next = resolveValue(k, v, current)
      return { key: k, def, before: current, after: next }
    })
    const applyMacroNames = () => {
      if (!action.macroNames) return
      for (const [k, v] of Object.entries(action.macroNames)) {
        const m = Number(k)
        if (Number.isInteger(m) && m >= 1 && m <= 8 && typeof v === 'string' && v.trim()) {
          store.setMacroName(m, v.trim().slice(0, 16))
        }
      }
    }
    if (action.animate) {
      if (action.name) store.setName(action.name)
      applyMacroNames()
      const depthRe = /^(?:modmatrix\d+depth|macro\d+depth\d+)$/
      const ordered = [...resolved].sort((a, b) => Number(depthRe.test(a.key)) - Number(depthRe.test(b.key)))
      for (const item of ordered) {
        const ok = await animateParamValue(item.key, item.after, 520, token, patch)
        if (!ok) return { cancelled: true, updated: 0 }
        await sleep(90)
        if (isRunAborted(token, patch)) return { cancelled: true, updated: 0 }
      }
    } else {
      store.grouped(action.label ?? 'Agent edit', () => {
        if (action.name) store.setName(action.name)
        applyMacroNames()
        for (const item of resolved) store.set(item.key, item.after)
      })
    }
    const diff = resolved.map((item) => ({
      key: item.key,
      from: item.def && item.before !== undefined ? formatValue(item.def, item.before) : null,
      to: item.def ? formatValue(item.def, item.after) : String(item.after),
    }))
    // Smart Mutant Dry/Wet warning: skip false positives when Macro/Mod already drives Wet
    const latestPatch = useEditor.getState().sync?.patch
    if (latestPatch) {
      const touchedMutants = new Set<number>()
      for (const item of resolved) {
        const m = item.key.match(/^mutant([1-4])(?!wet$)/)
        if (m) touchedMutants.add(Number(m[1]))
      }
      if (touchedMutants.size > 0) {
        const muted = [...touchedMutants]
          .filter((n) => {
            if (latestPatch.get(`mutant${n}wet`) > 0) return false
            const driven = isDestinationModulated(latestPatch, `Mut ${n} Dry/Wet`)
            return !driven.mod && driven.macros.length === 0
          })
          .sort()
        notifyMutedMutants(muted)
      }
    }
    return { updated: resolved.length, name: useEditor.getState().sync?.patch?.name ?? null, diff }
  }
  if (action.op === 'mod_animate') {
    const patch = store.sync?.patch
    if (!patch) throw new Error('未连接到音色，请先点击 Connect 并打开音色')
    const token = activeRunToken
    const defaultLabel =
      action.sourceKind === 'macro'
        ? `Macro ${action.sourceId}`
        : (CHOICE_TABLES[16] as Array<[number, string]> | undefined)?.find(([id]) => id === action.sourceId)?.[1] ??
          `Source ${action.sourceId}`
    const targetEl = findParamShell(action.targetKey)
    if (targetEl) {
      const r = targetEl.getBoundingClientRect()
      if (r.top < 50 || r.bottom > window.innerHeight - 20) {
        targetEl.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' })
      }
    }
    try {
      if (isRunAborted(token, patch)) return { cancelled: true }
      return await animateModRoute({
        source: { kind: action.sourceKind, id: action.sourceId, label: action.sourceLabel ?? defaultLabel },
        targetKey: action.targetKey,
        depth: resolveDepth(action.depth),
        route: action.route,
        slot: action.slot,
        durationMs: action.durationMs ?? 2000,
        label: action.label,
        shouldAbort: () => isRunAborted(token, patch),
      })
    } finally {
      setKnobHighlight(targetEl, false)
    }
  }
  throw new Error(`Unknown action`)
}

export function installAgentBridge() {
  registerTutorActionRunner(runAction)
  registerTutorCancelHandler(cancelTutorRun)
  registerTutorStateProvider(() => {
    const patch = useEditor.getState().sync?.patch
    return patch ? describePatch(patch).text : null
  })
  ensureTutorLauncher()
  if (!import.meta.hot) return
  const hot = import.meta.hot
  hot.on('hydra:req', async (req: BridgeReq) => {
    try {
      const store = useEditor.getState()
      let result: unknown = null
      if (req.op === 'state') {
        const patch = store.sync?.patch
        const values: Record<string, number> = {}
        if (patch && req.keys) {
          for (const k of req.keys) values[k] = patch.get(k)
        }
        result = {
          connected: Boolean(store.sync),
          channel: store.channel,
          patchName: patch?.name ?? null,
          values,
        }
      } else if (req.op === 'describe') {
        const patch = store.sync?.patch
        if (!patch) {
          result = { connected: false, text: null, activeRoutes: [] }
        } else {
          const summary = describePatch(patch)
          result = { connected: true, channel: store.channel, ...summary }
        }
      } else if (req.op === 'cancel') {
        cancelTutorRun()
        result = { cancelled: true }
      } else if (req.op === 'init') {
        result = await runAction({ op: 'init' })
      } else if (req.op === 'note') {
        result = await runAction({ op: 'note', note: req.note, velocity: req.velocity, durationMs: req.durationMs })
      } else if (req.op === 'patch') {
        result = await runAction({ op: 'patch', name: req.name, label: req.label, params: req.params ?? {} })
      } else if (req.op === 'mod_animate') {
        if (!req.sourceKind || typeof req.sourceId !== 'number' || !req.targetKey) {
          throw new Error('mod_animate requires sourceKind, sourceId, and targetKey')
        }
        result = await runAction({
          op: 'mod_animate',
          sourceKind: req.sourceKind,
          sourceId: req.sourceId,
          route: req.route,
          slot: req.slot,
          sourceLabel: req.sourceLabel,
          targetKey: req.targetKey,
          depth: req.depth,
          durationMs: req.durationMs,
          label: req.label,
        })
      } else if (req.op === 'tutor') {
        if (!req.tutor) throw new Error('tutor requires tutor payload')
        setTutorOverlay(req.tutor)
        result = { shown: true, steps: req.tutor.steps.length }
      } else if (req.op === 'tutor_clear') {
        clearTutorOverlay()
        result = { shown: false }
      }
      hot.send('hydra:res', { id: req.id, ok: true, result })
    } catch (err) {
      hot.send('hydra:res', { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) })
    }
  })
}
