// Command-drag modulation: hold ⌘ and drag a modulation source (the ENV 1–5 / LFO 1–5 card
// titles, or a Macro knob in the MACROS card) onto any modulatable control in the overview to
// create the mod-matrix route / macro assignment directly.
//
// The on-screen "Mod" button offers the same mode without a keyboard: while armed, every
// source is highlighted; dragging or tapping a source then enters the same target highlighting
// flow (a tap keeps the dragged source active so the next click picks the destination).
//
// While dragging, every control that can be modulated is highlighted and a dashed line follows
// the pointer. Dropping creates the route with depth 0 (centred) as one undo step; releasing
// anywhere else cancels and removes the dashed line.
//
// Holding Shift as an LFO drag starts swaps in that LFO's unipolar source (source ids 11–15,
// "LFO 1 Unipolar" … "LFO 5 Unipolar", instead of the bipolar 6–10); see `DragSource.shifted`.
//
// The expressive-source chips at the bottom of the overview (Chan Aftertouch … Voice Mod+,
// matrix sources 16–34) are always modulation sources: `startModDragDirect` starts the same
// drag from a plain press (no ⌘ / Mod button needed), and a tap without movement enters the
// click-a-target ("picking") mode so chip → knob works on touch screens too.
import { CENTER_DEPTH, destinationOf, freeMacroSlot, freeRoute } from '../ui/modDestinations'
import { param, type Patch } from '../params/patch'
import { useEditor } from './store'
import { getUiScale, uiViewport } from './uiScale'
import { animateModDepthVisual } from './tutorModFocus'

export type DragSource = {
  kind: 'matrix' | 'macro'
  /** Matrix source id (modmatrixNmodsource choices: 1–5 Env 1–5, 6–10 LFO 1–5, 11–15 LFO 1–5
   *  Unipolar, 16–34 expressive sources — see CHOICE_TABLES[16]) or macro number. */
  id: number
  label: string
  /** Variant dragged instead when Shift is held as the drag starts (LFO n → LFO n Unipolar). */
  shifted?: { id: number; label: string }
}

export interface ModDragHover {
  key: string
  text: string
  status: 'ok' | 'bad'
}

export interface ModDragState {
  source: DragSource
  /** Pointer positions in the zoomed app's own layout pixels. */
  from: { x: number; y: number }
  to: { x: number; y: number }
  hover: ModDragHover | null
  /** Why no target can take the drop right now (matrix / macro full), or null. */
  blocked: string | null
  /** The pointer was released on the source: the next click picks the destination. */
  picking?: boolean
}

type PatchLike = Patch
let state: ModDragState | null = null
let hoveredEl: HTMLElement | null = null
let sourceEl: Element | null = null
let dragMoved = false
/** Started by a plain press on a source that is always draggable (the expressive-source chips):
 *  a release without movement keeps the source picked instead of cancelling. */
let directDrag = false
let dragStartClient = { x: 0, y: 0 }
const DRAG_THRESHOLD_PX = 6
/** Plain (no modifier) title drags start after a short move so a click still opens the editor. */
export const PLAIN_DRAG_THRESHOLD_PX = 5
/** A deferred plain pointer-down on an ENV / LFO card title, held until it becomes a drag. */
let pendingPlain: {
  source: DragSource
  el: Element | null
  pointerId: number
  startX: number
  startY: number
  /** Shift state at pointerdown, so ⇧-drag of an LFO title selects its Unipolar source. */
  shiftKey: boolean
  onDragStart?: () => void
} | null = null
const listeners = new Set<() => void>()

/** True once a plain pointer has moved at least PLAIN_DRAG_THRESHOLD_PX from its press point. */
export function isPlainDragThresholdPassed(startX: number, startY: number, clientX: number, clientY: number): boolean {
  return Math.hypot(clientX - startX, clientY - startY) >= PLAIN_DRAG_THRESHOLD_PX
}

/** Resolve the source variant for a pointerdown's Shift state (LFO n -> LFO n Unipolar). */
export function resolveDragSource(source: DragSource, shiftKey: boolean): DragSource {
  return shiftKey && source.shifted ? { kind: source.kind, id: source.shifted.id, label: source.shifted.label } : source
}
const notify = () => {
  for (const l of listeners) l()
}

export const subscribeModDrag = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export const getModDrag = () => state

// ---------------------------------------------------------------------------------------------
// Armed "Mod button" mode: while armed, sources light up and startModDrag accepts a plain press.
// ---------------------------------------------------------------------------------------------
const SOURCE_SELECTOR = '.dash-card__title-btn--source, .macro-drag-wrap, .mod-src-chip'
const MOD_BUTTON_SELECTOR = '.mod-arm-btn'

let armed = false
const armedListeners = new Set<() => void>()
const notifyArmed = () => {
  for (const l of armedListeners) l()
}

export const subscribeModArmed = (l: () => void) => {
  armedListeners.add(l)
  return () => {
    armedListeners.delete(l)
  }
}
export const getModArmed = () => armed
export const isModArmed = () => armed

function markSources() {
  document.querySelectorAll<HTMLElement>(SOURCE_SELECTOR).forEach((el) => el.classList.add('mod-source-ok'))
}
function clearSources() {
  document.querySelectorAll<HTMLElement>('.mod-source-ok').forEach((el) => el.classList.remove('mod-source-ok'))
}

function onArmedKey(ev: KeyboardEvent) {
  if (ev.key !== 'Escape' || state) return
  ev.preventDefault()
  disarmMod()
}

/** Clicking anywhere but a highlighted source or the Mod button leaves the mode. */
function onArmedPointerDown(ev: PointerEvent) {
  if (state) return
  const target = ev.target as Element | null
  if (!target) return
  if (target.closest(SOURCE_SELECTOR) || target.closest(MOD_BUTTON_SELECTOR)) return
  disarmMod()
}

export function armMod() {
  if (armed) return
  armed = true
  markSources()
  document.documentElement.classList.add('mod-armed')
  window.addEventListener('keydown', onArmedKey, true)
  window.addEventListener('pointerdown', onArmedPointerDown, true)
  notifyArmed()
}

export function disarmMod() {
  if (!armed) return
  armed = false
  clearSources()
  document.documentElement.classList.remove('mod-armed')
  window.removeEventListener('keydown', onArmedKey, true)
  window.removeEventListener('pointerdown', onArmedPointerDown, true)
  notifyArmed()
}

function capacityBlock(source: DragSource, patch: PatchLike): string | null {
  if (source.kind === 'matrix') return freeRoute(patch) === undefined ? 'Mod matrix full (32/32)' : null
  return freeMacroSlot(patch, source.id) === undefined ? `${source.label} is full (8/8)` : null
}

function titleOf(key: string): string {
  return param(key).labels.join(' ')
}

function markTargets(source: DragSource, patch: PatchLike) {
  // Drag/pick has started: clear armed source highlights so dual-role controls (Macros)
  // don't show both .mod-source-ok (outer wrapper) and .mod-drop-ok (inner param shell).
  clearSources()
  const blocked = capacityBlock(source, patch) !== null
  document.querySelectorAll<HTMLElement>('.param-shell[data-param]').forEach((el) => {
    el.classList.remove('mod-drop-ok', 'mod-drop-hover', 'mod-drop-bad')
    const key = el.dataset.param
    if (!blocked && key && destinationOf(key) !== undefined) el.classList.add('mod-drop-ok')
  })
}

function clearMarks() {
  document
    .querySelectorAll('.mod-drop-ok, .mod-drop-hover, .mod-drop-bad')
    .forEach((el) => el.classList.remove('mod-drop-ok', 'mod-drop-hover', 'mod-drop-bad'))
  hoveredEl = null
}

/** A click follows pointerup on the source title button; swallow it so the detail page doesn't open.
 *  A new pointerdown (or the timeout) cancels it so a release outside the button never eats the next click. */
let cancelClickSuppress: (() => void) | null = null
function suppressNextClick() {
  cancelClickSuppress?.()
  let cleared = false
  let timer = 0
  const clear = () => {
    if (cleared) return
    cleared = true
    window.removeEventListener('click', stop, true)
    window.removeEventListener('pointerdown', clear, true)
    window.clearTimeout(timer)
    if (cancelClickSuppress === clear) cancelClickSuppress = null
  }
  const stop = (ev: MouseEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
    clear()
  }
  cancelClickSuppress = clear
  timer = window.setTimeout(clear, 400)
  window.addEventListener('click', stop, true)
  window.addEventListener('pointerdown', clear, true)
}

function cleanup() {
  window.removeEventListener('pointermove', onMove, true)
  window.removeEventListener('pointermove', onPickMove, true)
  window.removeEventListener('pointerup', onUp, true)
  window.removeEventListener('pointercancel', onCancel, true)
  window.removeEventListener('pointerdown', onPickDown, true)
  window.removeEventListener('keydown', onKey, true)
  clearMarks()
  document.documentElement.classList.remove('mod-dragging', 'mod-picking')
  state = null
  sourceEl = null
  dragMoved = false
  directDrag = false
  disarmMod()
  notify()
}

function hoverAt(clientX: number, clientY: number, drag: ModDragState): { hover: ModDragHover | null; blocked: string | null } {
  let el = (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest<HTMLElement>('.param-shell[data-param]') ?? null
  // A macro knob is itself a modulatable destination; don't let it target itself while dragging.
  if (el && sourceEl && sourceEl.contains(el)) el = null
  if (el !== hoveredEl) {
    hoveredEl?.classList.remove('mod-drop-hover', 'mod-drop-bad')
    hoveredEl = el
  }
  const patch = useEditor.getState().sync?.patch
  if (!el || !patch) return { hover: null, blocked: drag.blocked }
  const key = el.dataset.param || ''
  const dest = destinationOf(key)
  if (dest === undefined) {
    el.classList.add('mod-drop-bad')
    el.classList.remove('mod-drop-hover')
    return { hover: { key, text: 'Not modulatable', status: 'bad' }, blocked: drag.blocked }
  }
  const block = capacityBlock(drag.source, patch)
  if (block) {
    el.classList.add('mod-drop-bad')
    el.classList.remove('mod-drop-hover')
    return { hover: { key, text: block, status: 'bad' }, blocked: block }
  }
  const where =
    drag.source.kind === 'matrix'
      ? `Route ${freeRoute(patch)}`
      : `Macro ${drag.source.id} · slot ${freeMacroSlot(patch, drag.source.id)}`
  el.classList.remove('mod-drop-bad')
  el.classList.add('mod-drop-hover')
  return { hover: { key, text: `${drag.source.label} → ${titleOf(key)} · ${where}`, status: 'ok' }, blocked: null }
}

function completeDrop(drag: ModDragState, key: string) {
  const st = useEditor.getState()
  const patch = st.sync?.patch
  const dest = destinationOf(key)
  if (!patch || dest === undefined || capacityBlock(drag.source, patch)) return
  const title = titleOf(key)
  if (drag.source.kind === 'matrix') {
    const route = freeRoute(patch)
    if (route !== undefined) {
      st.grouped(`Modulate ${title} with ${drag.source.label}`, () => {
        st.set(`modmatrix${route}modsource`, drag.source.id)
        st.set(`modmatrix${route}modtarget`, dest)
        st.set(`modmatrix${route}depth`, CENTER_DEPTH)
      })
    }
  } else {
    const slot = freeMacroSlot(patch, drag.source.id)
    if (slot !== undefined) {
      st.grouped(`Assign ${drag.source.label} → ${title}`, () => {
        st.set(`macro${drag.source.id}target${slot}`, dest)
        st.set(`macro${drag.source.id}depth${slot}`, CENTER_DEPTH)
      })
    }
  }
}

function onMove(ev: PointerEvent) {
  if (!state || state.picking) return
  if (!dragMoved && Math.hypot(ev.clientX - dragStartClient.x, ev.clientY - dragStartClient.y) > DRAG_THRESHOLD_PX) {
    dragMoved = true
  }
  const scale = getUiScale() || 1
  const { hover, blocked } = hoverAt(ev.clientX, ev.clientY, state)
  state = { ...state, to: { x: ev.clientX / scale, y: ev.clientY / scale }, hover, blocked }
  notify()
}

/** Pointer released barely moved on the source (in Mod mode): keep going and let a click pick the target. */
function enterPicking() {
  if (!state) return
  window.removeEventListener('pointermove', onMove, true)
  window.removeEventListener('pointerup', onUp, true)
  window.removeEventListener('pointercancel', onCancel, true)
  window.addEventListener('pointermove', onPickMove, true)
  window.addEventListener('pointerdown', onPickDown, true)
  state = { ...state, picking: true, hover: null, to: state.from }
  document.documentElement.classList.remove('mod-dragging')
  document.documentElement.classList.add('mod-picking')
  suppressNextClick()
  notify()
}

function onPickMove(ev: PointerEvent) {
  if (!state || !state.picking) return
  const scale = getUiScale() || 1
  const { hover, blocked } = hoverAt(ev.clientX, ev.clientY, state)
  state = { ...state, to: { x: ev.clientX / scale, y: ev.clientY / scale }, hover, blocked }
  notify()
}

function onPickDown(ev: PointerEvent) {
  if (!state) return
  const target = ev.target as Element | null
  if (target?.closest(MOD_BUTTON_SELECTOR)) {
    cleanup()
    return
  }
  // Pressing a source chip while picking switches sources: drop the current pick and let the
  // chip's own pointerdown start a fresh drag (or pick) with the new source.
  if (target?.closest('.mod-src-chip')) {
    cleanup()
    return
  }
  ev.preventDefault()
  ev.stopPropagation()
  const { hover } = hoverAt(ev.clientX, ev.clientY, state)
  if (hover?.status === 'ok') completeDrop(state, hover.key)
  suppressNextClick()
  cleanup()
}

function onUp(ev: PointerEvent) {
  if (!state || state.picking) return
  if (!dragMoved) {
    if (armed || directDrag) enterPicking()
    else {
      cleanup()
      suppressNextClick()
    }
    return
  }
  const drag = state
  // Re-evaluate the target under the release point.
  let { hover } = hoverAt(ev.clientX, ev.clientY, drag)
  if (!hover) {
    const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('.param-shell[data-param]')
    if (!(el && sourceEl && sourceEl.contains(el))) {
      const key = el?.dataset.param
      if (key && destinationOf(key) !== undefined) hover = { key, text: '', status: 'ok' }
    }
  }
  if (hover?.status === 'ok') completeDrop(drag, hover.key)
  cleanup()
  suppressNextClick()
}

function onCancel() {
  if (!state) return
  cleanup()
}

function onKey(ev: KeyboardEvent) {
  if (ev.key === 'Escape' && state) {
    ev.preventDefault()
    cleanup()
  }
}

interface DragStart {
  source: DragSource
  direct: boolean
  startX: number
  startY: number
  toX: number
  toY: number
  shiftKey: boolean
  el: Element | null
  alreadyMoved: boolean
}

function beginDragAt(start: DragStart): boolean {
  if (state) return false
  const patch = useEditor.getState().sync?.patch
  if (!patch) return false
  clearPendingPlain()
  const resolved = resolveDragSource(start.source, start.shiftKey)
  const scale = getUiScale() || 1
  const from = { x: start.startX / scale, y: start.startY / scale }
  const to = { x: start.toX / scale, y: start.toY / scale }
  state = { source: resolved, from, to, hover: null, blocked: capacityBlock(resolved, patch), picking: false }
  sourceEl = start.el
  dragMoved = start.alreadyMoved
  directDrag = start.direct
  dragStartClient = { x: start.startX, y: start.startY }
  markTargets(resolved, patch)
  document.documentElement.classList.add('mod-dragging')
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onUp, true)
  window.addEventListener('pointercancel', onCancel, true)
  window.addEventListener('keydown', onKey, true)
  notify()
  return true
}

function beginModDrag(e: React.PointerEvent, source: DragSource, direct: boolean): boolean {
  if (e.button !== 0) return false
  if (state) return false
  const patch = useEditor.getState().sync?.patch
  if (!patch) return false
  e.preventDefault()
  e.stopPropagation()
  return beginDragAt({
    source,
    direct,
    startX: e.clientX,
    startY: e.clientY,
    toX: e.clientX,
    toY: e.clientY,
    shiftKey: e.shiftKey,
    el: (e.currentTarget as Element | null) ?? null,
    alreadyMoved: false,
  })
}

function clearPendingPlain() {
  if (!pendingPlain) return
  pendingPlain = null
  window.removeEventListener('pointermove', onPendingMove, true)
  window.removeEventListener('pointerup', onPendingUp, true)
  window.removeEventListener('pointercancel', onPendingCancel, true)
  window.removeEventListener('keydown', onPendingKey, true)
  window.removeEventListener('blur', onPendingCancel)
}

function onPendingMove(ev: PointerEvent) {
  const p = pendingPlain
  if (!p || ev.pointerId !== p.pointerId) return
  if (!isPlainDragThresholdPassed(p.startX, p.startY, ev.clientX, ev.clientY)) return
  const { source, el, startX, startY, shiftKey, onDragStart } = p
  clearPendingPlain()
  if (
    beginDragAt({
      source,
      direct: false,
      startX,
      startY,
      toX: ev.clientX,
      toY: ev.clientY,
      shiftKey,
      el,
      alreadyMoved: true,
    })
  ) {
    onDragStart?.()
  }
}

function onPendingUp(ev: PointerEvent) {
  if (pendingPlain && ev.pointerId === pendingPlain.pointerId) clearPendingPlain()
}

function onPendingCancel() {
  clearPendingPlain()
}

function onPendingKey(ev: KeyboardEvent) {
  if (ev.key === 'Escape') clearPendingPlain()
}

/**
 * Call from a source's onPointerDown. Starts the drag when ⌘ (or Ctrl on other platforms) is
 * held — or when the on-screen Mod button is armed — with the primary button, and returns
 * whether it did. Shift held at the start uses the source's `shifted` variant (LFO n Unipolar)
 * for the label, the capacity check and the route.
 */
export function startModDrag(e: React.PointerEvent, source: DragSource): boolean {
  if (!(e.metaKey || e.ctrlKey || armed) || e.button !== 0) return false
  return beginModDrag(e, source, false)
}

/**
 * Plain left-button press on an ENV / LFO title (no modifier, Mod mode not armed): wait for
 * the pointer to move ≥ PLAIN_DRAG_THRESHOLD_PX before starting a mod-source drag, so a
 * stationary press still clicks through to the detail editor. Pointerdown is not prevented,
 * keyboard clicks keep working, and pointerup/cancel/blur/Escape clean the pending listeners.
 */
export function startModDragDeferred(e: React.PointerEvent, source: DragSource, onDragStart?: () => void): boolean {
  if (e.metaKey || e.ctrlKey || armed || e.button !== 0) return false
  if (state) return false
  if (!useEditor.getState().sync?.patch) return false
  clearPendingPlain()
  pendingPlain = {
    source,
    el: (e.currentTarget as Element | null) ?? null,
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    shiftKey: e.shiftKey,
    onDragStart,
  }
  window.addEventListener('pointermove', onPendingMove, true)
  window.addEventListener('pointerup', onPendingUp, true)
  window.addEventListener('pointercancel', onPendingCancel, true)
  window.addEventListener('keydown', onPendingKey, true)
  window.addEventListener('blur', onPendingCancel)
  return true
}

/**
 * Plain press on a source that is always draggable (the expressive-source chips): no ⌘ or Mod
 * button needed. Dragging onto a knob creates the route on release; releasing without moving
 * keeps the source picked so the next click on a knob creates it (tap-chip-then-tap-knob).
 */
export function startModDragDirect(e: React.PointerEvent, source: DragSource): boolean {
  return beginModDrag(e, source, true)
}

/**
 * Enter the click-a-target (picking) mode without a pointer drag — keyboard activation of a
 * source chip (Enter / Space). The dashed line starts at the source element's centre.
 */
export function startModPick(source: DragSource, el: Element | null): boolean {
  if (state) return false
  const patch = useEditor.getState().sync?.patch
  if (!patch) return false
  const r = el?.getBoundingClientRect()
  const scale = getUiScale() || 1
  const pt = r ? { x: (r.left + r.width / 2) / scale, y: (r.top + r.height / 2) / scale } : { x: 0, y: 0 }
  state = { source, from: pt, to: pt, hover: null, blocked: capacityBlock(source, patch), picking: true }
  sourceEl = el
  dragMoved = false
  directDrag = true
  markTargets(source, patch)
  window.addEventListener('pointermove', onPickMove, true)
  window.addEventListener('pointerdown', onPickDown, true)
  window.addEventListener('keydown', onKey, true)
  document.documentElement.classList.add('mod-picking')
  suppressNextClick()
  notify()
  return true
}

/** Label placement helper (kept here so the layer stays presentational). */
export function labelPosition(to: { x: number; y: number }, text: string) {
  const vp = uiViewport()
  const w = Math.min(360, 18 + text.length * 6.4)
  const left = Math.max(6, Math.min(to.x + 14, vp.width - w - 6))
  const top = Math.max(6, Math.min(to.y + 14, vp.height - 30))
  return { left, top }
}

export interface AnimateModRouteOptions {
  source: DragSource
  targetKey: string
  /** Raw patch depth value (0..1024, where 512 is centre/zero). Defaults to CENTER_DEPTH. */
  depth?: number
  /** Duration of the slow cable draw animation in ms. Defaults to 1500 ms. */
  durationMs?: number
  /** Optional undo group label. */
  label?: string
  /** Exact matrix route (1-32) when known, so multi-source destinations update only this source. */
  route?: number
  /** Exact macro assignment slot (1-8) when known. */
  slot?: number
  /** Optional cancellation check (Tutor stop / patch switch). */
  shouldAbort?: () => boolean
}

export interface AnimateModRouteResult {
  route?: number
  slot?: number
  depth: number
  source: string
  targetKey: string
  cancelled?: boolean
}

function findSourceElement(source: DragSource): HTMLElement | null {
  const token = `${source.kind}:${source.id}`
  const els = document.querySelectorAll<HTMLElement>('[data-mod-source]')
  for (const el of els) {
    const tokens = (el.dataset.modSource ?? '').split(/\s+/).filter(Boolean)
    if (tokens.includes(token)) return el
  }
  return null
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/**
 * Programmatically demonstrate creating a modulation route on the Overview dashboard:
 * arms the top-right Mod button, highlights sources and valid destinations, slowly draws
 * the dashed bezier cable from source to target, briefly holds so the user can read the
 * route label, and then commits the route/depth as a single undo step.
 */
export async function animateModRoute(opts: AnimateModRouteOptions): Promise<AnimateModRouteResult> {
  const st = useEditor.getState()
  const patch = st.sync?.patch
  if (!patch) throw new Error('No active patch loaded')

  const dest = destinationOf(opts.targetKey)
  if (dest === undefined) throw new Error(`Parameter "${opts.targetKey}" is not modulatable`)

  // Updating an existing assignment should redraw its cable and tweak its depth rather than
  // consume a fresh route/slot (and must work even when the matrix/macro is already full).
  let existingRoute: number | undefined
  let existingSlot: number | undefined
  if (opts.source.kind === 'matrix') {
    // Prefer the exact route named by the Tutor action (important when several sources drive
    // the same destination: only that route's depth may change).
    if (
      opts.route &&
      opts.route >= 1 &&
      opts.route <= 32 &&
      patch.get(`modmatrix${opts.route}modsource`) === opts.source.id &&
      patch.get(`modmatrix${opts.route}modtarget`) === dest
    ) {
      existingRoute = opts.route
    }
    if (existingRoute === undefined) {
      for (let r = 1; r <= 32; r++) {
        if (patch.get(`modmatrix${r}modsource`) === opts.source.id && patch.get(`modmatrix${r}modtarget`) === dest) {
          existingRoute = r
          break
        }
      }
    }
  } else {
    if (opts.slot && opts.slot >= 1 && opts.slot <= 8 && patch.get(`macro${opts.source.id}target${opts.slot}`) === dest) {
      existingSlot = opts.slot
    }
    if (existingSlot === undefined) {
      for (let s = 1; s <= 8; s++) {
        if (patch.get(`macro${opts.source.id}target${s}`) === dest) {
          existingSlot = s
          break
        }
      }
    }
  }
  const existing = existingRoute !== undefined || existingSlot !== undefined

  const block = existing ? null : capacityBlock(opts.source, patch)
  if (block) throw new Error(block)

  const srcEl = findSourceElement(opts.source)
  const dstEl = document.querySelector<HTMLElement>(`.param-shell[data-param="${CSS.escape(opts.targetKey)}"]`)
  if (!srcEl || !dstEl) {
    throw new Error(
      `Control not visible on Overview (missing ${!srcEl ? `source ${opts.source.kind}:${opts.source.id}` : `target ${opts.targetKey}`}) — switch to Overview tab first`,
    )
  }

  if (state) cleanup()

  const scale = getUiScale() || 1
  const srcRect = srcEl.getBoundingClientRect()
  const dstRect = dstEl.getBoundingClientRect()
  const from = { x: (srcRect.left + srcRect.width / 2) / scale, y: (srcRect.top + srcRect.height / 2) / scale }
  const to = { x: (dstRect.left + dstRect.width / 2) / scale, y: (dstRect.top + dstRect.height / 2) / scale }

  const route = opts.source.kind === 'matrix' ? (existingRoute ?? freeRoute(patch)) : undefined
  const requestedSlot =
    opts.source.kind === 'macro' &&
    opts.slot &&
    opts.slot >= 1 &&
    opts.slot <= 8 &&
    !patch.get(`macro${opts.source.id}target${opts.slot}`)
      ? opts.slot
      : undefined
  const slot = opts.source.kind === 'macro' ? (existingSlot ?? requestedSlot ?? freeMacroSlot(patch, opts.source.id)) : undefined
  const depthKey =
    opts.source.kind === 'matrix' && route !== undefined
      ? `modmatrix${route}depth`
      : opts.source.kind === 'macro' && slot !== undefined
        ? `macro${opts.source.id}depth${slot}`
        : null
  const initialDepth = depthKey ? (existing ? patch.get(depthKey) : CENTER_DEPTH) : CENTER_DEPTH
  const where = opts.source.kind === 'matrix' ? `Route ${route}` : `Macro ${opts.source.id} · slot ${slot}`
  const title = titleOf(opts.targetKey)
  const finalDepth = typeof opts.depth === 'number' ? Math.max(0, Math.min(1024, Math.round(opts.depth))) : CENTER_DEPTH
  const durationMs = Math.max(200, Math.min(6000, Math.round(opts.durationMs ?? 1500)))

  // Step 1: Arm Mod button so user sees the mode activate and sources light up.
  armMod()
  await sleep(280)
  if (opts.shouldAbort?.()) {
    cleanup()
    return { route, slot, depth: finalDepth, source: opts.source.label, targetKey: opts.targetKey, cancelled: true }
  }

  // Step 2: Highlight valid target knobs and start drawing the dashed cable.
  sourceEl = srcEl
  markTargets(opts.source, patch)
  document.documentElement.classList.add('mod-dragging')
  state = { source: opts.source, from, to: from, hover: null, blocked: null, picking: false }
  notify()

  let cableAborted = false
  await new Promise<void>((resolve) => {
    const start = performance.now()
    const tick = (now: number) => {
      if (opts.shouldAbort?.()) {
        cableAborted = true
        resolve()
        return
      }
      const rawT = Math.min(1, (now - start) / durationMs)
      const t = easeInOutCubic(rawT)
      const cur = {
        x: from.x + (to.x - from.x) * t,
        y: from.y + (to.y - from.y) * t,
      }
      const nearEnd = rawT >= 0.9
      if (nearEnd) {
        dstEl.classList.add('mod-drop-hover')
        hoveredEl = dstEl
      }
      state = {
        source: opts.source,
        from,
        to: cur,
        hover: nearEnd ? { key: opts.targetKey, text: `${opts.source.label} → ${title} · ${where}`, status: 'ok' } : null,
        blocked: null,
        picking: false,
      }
      notify()
      if (rawT < 1) requestAnimationFrame(tick)
      else resolve()
    }
    requestAnimationFrame(tick)
  })
  if (cableAborted) {
    cleanup()
    return { route, slot, depth: finalDepth, source: opts.source.label, targetKey: opts.targetKey, cancelled: true }
  }

  // Step 3: Briefly hold on the completed cable so the user can see the route label.
  await sleep(380)
  if (opts.shouldAbort?.()) {
    cleanup()
    return { route, slot, depth: finalDepth, source: opts.source.label, targetKey: opts.targetKey, cancelled: true }
  }

  // Step 4: Commit the assignment with the starting depth as one undo step, then let the
  // destination's depth dot / hover card animate up to the requested depth.
  const latestSt = useEditor.getState()
  const latestPatch = latestSt.sync?.patch
  if (latestPatch) {
    const undoLabel =
      opts.label ??
      (opts.source.kind === 'matrix'
        ? `Modulate ${title} with ${opts.source.label}`
        : `Assign ${opts.source.label} → ${title}`)
    if (opts.source.kind === 'matrix' && route !== undefined) {
      latestSt.grouped(undoLabel, () => {
        latestSt.set(`modmatrix${route}modsource`, opts.source.id)
        latestSt.set(`modmatrix${route}modtarget`, dest)
        latestSt.set(`modmatrix${route}depth`, initialDepth)
      })
    } else if (opts.source.kind === 'macro' && slot !== undefined) {
      latestSt.grouped(undoLabel, () => {
        latestSt.set(`macro${opts.source.id}target${slot}`, dest)
        latestSt.set(`macro${opts.source.id}depth${slot}`, initialDepth)
      })
    }
  }

  cleanup()

  if (depthKey) {
    const visual = await animateModDepthVisual({
      kind: opts.source.kind,
      depthKey,
      depth: finalDepth,
      from: initialDepth,
      targetKey: opts.targetKey,
      durationMs: 760,
      shouldAbort: opts.shouldAbort,
    })
    if (visual.cancelled) {
      return { route, slot, depth: finalDepth, source: opts.source.label, targetKey: opts.targetKey, cancelled: true }
    }
  }
  return { route, slot, depth: finalDepth, source: opts.source.label, targetKey: opts.targetKey }
}
