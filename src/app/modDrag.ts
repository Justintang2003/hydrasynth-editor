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
const listeners = new Set<() => void>()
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

/** A click follows pointerup on the source title button; swallow it so the detail page doesn't open. */
function suppressNextClick() {
  const stop = (ev: MouseEvent) => {
    ev.preventDefault()
    ev.stopPropagation()
    window.removeEventListener('click', stop, true)
  }
  window.addEventListener('click', stop, true)
  window.setTimeout(() => window.removeEventListener('click', stop, true), 400)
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

function beginModDrag(e: React.PointerEvent, source: DragSource, direct: boolean): boolean {
  if (e.button !== 0) return false
  if (state) return false
  const patch = useEditor.getState().sync?.patch
  if (!patch) return false
  e.preventDefault()
  e.stopPropagation()
  const resolved: DragSource =
    e.shiftKey && source.shifted
      ? { kind: source.kind, id: source.shifted.id, label: source.shifted.label }
      : source
  const scale = getUiScale() || 1
  const pt = { x: e.clientX / scale, y: e.clientY / scale }
  state = { source: resolved, from: pt, to: pt, hover: null, blocked: capacityBlock(resolved, patch), picking: false }
  sourceEl = (e.currentTarget as Element | null) ?? null
  dragMoved = false
  directDrag = direct
  dragStartClient = { x: e.clientX, y: e.clientY }
  markTargets(resolved, patch)
  document.documentElement.classList.add('mod-dragging')
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onUp, true)
  window.addEventListener('pointercancel', onCancel, true)
  window.addEventListener('keydown', onKey, true)
  notify()
  return true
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
