// Tutor-driven focus for modulation depths: highlights the destination knob's top-left depth
// dot, opens its modulation hover card, and animates the depth parameter turning on both.
import { resolveModParamInfo } from './tutorHelpers'
import { useEditor } from './store'

export type TutorModFocusKind = 'matrix' | 'macro'

export interface TutorModFocus {
  /** Destination knob shell key (the control that carries the depth dot + hover card). */
  destKey: string
  /** Exact depth param key, e.g. modmatrix3depth or macro1depth2. */
  depthKey?: string
  kind: TutorModFocusKind
  phase: 'active'
}

let focus: TutorModFocus | null = null
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

export function subscribeTutorModFocus(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function getTutorModFocus(): TutorModFocus | null {
  return focus
}

export function setTutorModFocus(next: TutorModFocus | null) {
  if (
    focus === next ||
    (focus &&
      next &&
      focus.destKey === next.destKey &&
      focus.depthKey === next.depthKey &&
      focus.kind === next.kind &&
      focus.phase === next.phase)
  ) {
    return
  }
  focus = next
  emit()
}

export function clearTutorModFocus(depthKey?: string) {
  if (!focus) return
  if (depthKey && focus.depthKey !== depthKey) return
  focus = null
  emit()
}

function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value)
  return value.replace(/["\\]/g, '\\$&')
}

function findParamShell(key: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.param-shell[data-param="${cssEscape(key)}"]`)
}

function findRing(shell: HTMLElement, kind: TutorModFocusKind): HTMLElement | null {
  return (
    shell.querySelector<HTMLElement>(`.dial__mod-ring--${kind}`) ??
    shell.querySelector<HTMLElement>(`.wt-mod-ring--${kind}`) ??
    null
  )
}

function waitFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

async function waitForRing(shell: HTMLElement, kind: TutorModFocusKind, timeoutMs = 700): Promise<HTMLElement | null> {
  const start = performance.now()
  for (;;) {
    const ring = findRing(shell, kind)
    if (ring) return ring
    if (performance.now() - start >= timeoutMs) return null
    await waitFrame()
  }
}

function clearAllRingMarks() {
  document.querySelectorAll('.ht-ring-active, .ht-ring-turning, .ht-ring-hover').forEach((el) => {
    el.classList.remove('ht-ring-active', 'ht-ring-turning', 'ht-ring-hover')
  })
}

export interface AnimateModDepthVisualOptions {
  kind: TutorModFocusKind
  depthKey: string
  /** Raw target value 0..1024. */
  depth: number
  /** Raw value to start from; defaults to the current patch value. */
  from?: number
  /** Preferred destination key (e.g. from a mod_animate action). */
  targetKey?: string
  durationMs?: number
  shouldAbort?: () => boolean
}

export interface AnimateModDepthVisualResult {
  /** True when a visible destination knob + depth dot could be found and animated. */
  handled: boolean
  cancelled: boolean
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

/**
 * Highlight and turn the destination knob's modulation-depth dot while the destination's
 * hover card stays open, showing its depth value/bar animate in real time.
 */
export async function animateModDepthVisual(opts: AnimateModDepthVisualOptions): Promise<AnimateModDepthVisualResult> {
  const startedPatch = useEditor.getState().sync?.patch
  if (!startedPatch) return { handled: false, cancelled: false }
  const info = resolveModParamInfo(opts.depthKey, undefined, startedPatch)
  if (!info || info.kind !== opts.kind) return { handled: false, cancelled: false }

  let shell: HTMLElement | null = null
  let shellKey: string | null = null
  const candidates = opts.targetKey ? [opts.targetKey, ...info.destKeys] : info.destKeys
  for (const k of candidates) {
    const el = findParamShell(k)
    if (el) {
      shell = el
      shellKey = k
      break
    }
  }
  if (!shell || !shellKey) return { handled: false, cancelled: false }

  const ring = await waitForRing(shell, opts.kind)
  if (!ring) return { handled: false, cancelled: false }

  if (opts.shouldAbort?.()) return { handled: true, cancelled: true }

  const rect = shell.getBoundingClientRect()
  if (rect.top < 55 || rect.bottom > window.innerHeight - 20 || rect.left < 10 || rect.right > window.innerWidth - 10) {
    shell.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
    await sleep(220)
  }

  clearAllRingMarks()
  ring.classList.add('ht-ring-active')
  // Restart the continuous turning animation on every run.
  ring.classList.remove('ht-ring-turning')
  void ring.offsetWidth
  ring.classList.add('ht-ring-turning')

  setTutorModFocus({ destKey: shellKey, depthKey: opts.depthKey, kind: opts.kind, phase: 'active' })
  // Let React render the forced hover card before the value starts changing.
  await waitFrame()
  await sleep(140)

  const store = useEditor.getState()
  const patch = store.sync?.patch
  if (!patch || (opts.shouldAbort?.() ?? false)) {
    clearTutorModFocus(opts.depthKey)
    clearAllRingMarks()
    return { handled: true, cancelled: true }
  }

  const target = Math.max(0, Math.min(1024, Math.round(opts.depth)))
  const from = opts.from !== undefined ? Math.max(0, Math.min(1024, Math.round(opts.from))) : patch.get(opts.depthKey)
  const durationMs = Math.max(320, Math.min(2400, Math.round(opts.durationMs ?? 720)))
  let cancelled = false

  try {
    if (from !== target) {
      store.beginGesture()
      try {
        await new Promise<void>((resolve) => {
          const start = performance.now()
          let lastSent = from
          let lastSentAt = 0
          const tick = (now: number) => {
            const cur = useEditor.getState().sync?.patch
            if ((opts.shouldAbort?.() ?? false) || cur !== patch) {
              cancelled = true
              resolve()
              return
            }
            const rawT = Math.min(1, (now - start) / durationMs)
            const value = Math.round(from + (target - from) * easeOutCubic(rawT))
            if (value !== lastSent && (rawT >= 1 || now - lastSentAt >= 34)) {
              store.set(opts.depthKey, value)
              lastSent = value
              lastSentAt = now
            }
            if (rawT < 1) requestAnimationFrame(tick)
            else resolve()
          }
          requestAnimationFrame(tick)
        })
        if (!cancelled) {
          const cur = useEditor.getState().sync?.patch
          if (cur === patch && cur.get(opts.depthKey) !== target) store.set(opts.depthKey, target)
        }
      } finally {
        store.endGesture()
      }
    } else {
      await sleep(480)
    }
    if (!cancelled) await sleep(340)
  } finally {
    clearTutorModFocus(opts.depthKey)
    ring.classList.remove('ht-ring-active', 'ht-ring-turning')
  }

  return { handled: true, cancelled }
}
