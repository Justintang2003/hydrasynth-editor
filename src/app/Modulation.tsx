// Which params are modulated, shown on their controls, and a context menu to add modulation.
import { useEffect, useMemo, useRef, useSyncExternalStore, type PointerEventHandler } from 'react'
import { centerValue, formatValue } from '../params/display'
import { param, type Patch } from '../params/patch'
import { MACROS, MACRO_SLOTS, destinationOf, freeMacroSlot, freeRoute, modulationDepthKey, modulations, type Modulation } from '../ui/modDestinations'
import { useEditor, useGesture } from './store'
import { getUiScale, uiViewport } from './uiScale'
import { getTutorModFocus, subscribeTutorModFocus } from './tutorModFocus'

/** Built-in (non-matrix, non-macro) modulation depth params per destination key. */
export const BUILTIN_MOD_SOURCES: Record<string, { key: string; label: string }[]> = {
  filter1cutoff: [
    { key: 'filter1env1amount', label: 'Env 1' },
    { key: 'filter1lfo1amount', label: 'LFO 1' },
    { key: 'filter1velenv', label: 'Vel Env' },
    { key: 'filter1keytrack', label: 'Keytrack' },
  ],
  filter2cutoff: [
    { key: 'filter2env1amount', label: 'Env 1' },
    { key: 'filter2lfo1amount', label: 'LFO 1' },
    { key: 'filter2velenv', label: 'Vel Env' },
    { key: 'filter2keytrack', label: 'Keytrack' },
  ],
  amplevel: [
    { key: 'amplfo2amount', label: 'LFO 2' },
    { key: 'ampvelenv', label: 'Vel Env' },
  ],
}
export const BUILTIN_MOD_KEYS = new Set(Object.keys(BUILTIN_MOD_SOURCES))

export interface BuiltinMod {
  key: string
  label: string
  value: number
  center: number
  valueLabel: string
}

/** Active built-in modulations on `paramKey` (those whose amount is non-zero). */
export function activeBuiltinMods(paramKey: string, patch: Patch | null | undefined): BuiltinMod[] {
  if (!patch) return []
  const list = BUILTIN_MOD_SOURCES[paramKey]
  if (!list) return []
  const out: BuiltinMod[] = []
  for (const b of list) {
    const d = param(b.key)
    const center = Math.round((d.min + d.max) * 0.5)
    const value = patch.get(b.key)
    if (value !== center) {
      out.push({ key: b.key, label: b.label, value, center, valueLabel: formatValue(d, value) })
    }
  }
  return out
}

/** Pixels of drag that a bipolar control's zero holds on to (subtle detent around 0). */
export const SNAP_PX = 2

/** Apply a bipolar snap-to-zero detent around `center`, matching the Overview dials. */
export function snapToCenter(start: number, px: number, perPx: number, center: number, snapPx = SNAP_PX): number {
  let next = Math.round(start + px * perPx)
  if (snapPx <= 0) return next
  const fromZero = px - (center - start) / perPx
  if (Math.abs(fromZero) <= snapPx) next = center
  else if (Math.sign(fromZero) !== Math.sign(start - center))
    next = Math.round(center + (fromZero - Math.sign(fromZero) * snapPx) * perPx)
  return next
}

/** Recomputed once per change of the patch, shared by every control on screen. */
export function useModulations(): Map<string, Modulation[]> {
  const patch = useEditor((s) => s.sync?.patch)
  const revision = useEditor((s) => s.sync?.revision)
  return useMemo(() => (patch ? modulations(patch) : new Map()), [patch, revision])
}

/** Full name of the source behind a modulation: "Matrix 4" for a mod-matrix route, "Macro 5" for a macro. */
export const modulationLabel = (m: Modulation) => (m.kind === 'matrix' ? `Matrix ${m.route}` : `Macro ${m.macro}`)

/** Stable React key for a modulation source on a param (one per macro assignment slot). */
export const modulationKey = (m: Modulation) => (m.kind === 'matrix' ? `r${m.route}` : `m${m.macro}-${m.slot}`)

export function describe(m: Modulation, patch: Patch): string {
  if (m.kind === 'matrix') {
    const src = param(`modmatrix${m.route}modsource`)
    const depth = param(`modmatrix${m.route}depth`)
    // The "Matrix N" pill already names the route: just the source and its depth.
    return `${formatValue(src, patch.get(src.key))}, depth ${formatValue(depth, patch.get(depth.key))}`
  }
  const depth = param(`macro${m.macro}depth${m.slot}`)
  const label = modulationLabel(m)
  const name = patch.macroName(m.macro).slice(0, 8).trim()
  // The "Macro N" pill already names the macro: just its own name (when it has one), slot and depth.
  const own = name && name.toLowerCase() !== label.toLowerCase() ? `${name}, ` : ''
  return `${own}slot ${m.slot}, depth ${formatValue(depth, patch.get(depth.key))}`
}

/** One small button per route or macro assignment modulating the param; each jumps to its row. */
export function ModBadges({ paramKey }: { paramKey: string }) {
  const mods = useModulations().get(paramKey)
  const patch = useEditor((s) => s.sync?.patch)
  const reveal = useEditor((s) => s.revealModulation)
  if (!mods?.length || !patch) return null
  return (
    <span className="mod-badges">
      {mods.map((m) => {
        const label = modulationLabel(m)
        const desc = describe(m, patch)
        return (
          <button
            key={modulationKey(m)}
            type="button"
            className={`mod-badge mod-badge--${m.kind}`}
            title={`Modulated by ${label} (${desc}). Click to show it.`}
            // Starts with the badge's own text (Matrix 3, Macro 1), so it can be named by what it shows.
            aria-label={`${label}: modulated by ${desc}. Show it.`}
            onClick={() => reveal(m)}
          >
            {label}
          </button>
        )
      })}
    </span>
  )
}

/** True while a hover-card depth row is being dragged (the enclosing hover card must stay open). */
let activeDepthDrags = 0
export function isDepthDragActive(): boolean {
  return activeDepthDrags > 0
}

/** A row in a hover card that can be dragged vertically to change its modulation depth;
 *  a plain click still activates the row (jumps to its route/assignment). */
function DraggableDepthRow({
  depthKey,
  ariaLabel,
  onActivate,
  onDragEnd,
  onClose,
  closeLabel,
  children,
}: {
  depthKey: string
  ariaLabel: string
  onActivate: () => void
  onDragEnd?: () => void
  onClose?: () => void
  closeLabel?: string
  children: React.ReactNode
}) {
  const set = useEditor((s) => s.set)
  const { beginGesture, endGesture } = useGesture()
  const livePatch = useEditor((s) => s.sync?.patch)
  useEditor((s) => s.sync?.revision)
  const tutorFocus = useSyncExternalStore(subscribeTutorModFocus, getTutorModFocus)
  const tutorHit = tutorFocus?.depthKey === depthKey
  const liveDef = param(depthKey)
  const liveValue = livePatch ? livePatch.get(depthKey) : liveDef.min
  const liveCenter = centerValue(liveDef) ?? (liveDef.min + liveDef.max) / 2
  const liveHalf = (liveDef.max - liveDef.min) / 2 || 1
  const liveNorm = Math.max(-1, Math.min(1, (liveValue - liveCenter) / liveHalf))
  const depthBarWidth = Math.abs(liveNorm) * 50
  const depthBarLeft = liveNorm >= 0 ? 50 : 50 - depthBarWidth
  const drag = useRef<{ y: number; start: number; min: number; max: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const holding = useRef(false)

  const releaseHold = () => {
    if (!holding.current) return
    holding.current = false
    activeDepthDrags = Math.max(0, activeDepthDrags - 1)
  }
  const endDrag = () => {
    const d = drag.current
    if (!d) return
    drag.current = null
    if (d.moved) {
      endGesture()
      suppressClick.current = true
    }
    releaseHold()
    if (d.moved) onDragEnd?.()
  }
  useEffect(() => () => releaseHold(), [])

  return (
    <div className="mod-tip__rowwrap">
      <button
        type="button"
        className={`mod-tip__row${tutorHit ? ' is-tutor-focus is-tutor-turning' : ''}`}
        aria-label={ariaLabel}
        title="Drag up/down to change depth (Shift = fine) · Click to jump"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          const patch = useEditor.getState().sync?.patch
          if (!patch) return
          const def = param(depthKey)
          suppressClick.current = false
          drag.current = { y: e.clientY, start: patch.get(depthKey), min: def.min, max: def.max, moved: false }
          releaseHold()
          holding.current = true
          activeDepthDrags++
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const px = (d.y - e.clientY) / getUiScale()
          if (!d.moved) {
            if (Math.abs(px) < 3) return
            d.moved = true
            beginGesture()
          }
          const sens = (d.max / 160) * (e.shiftKey ? 0.15 : 1)
          const ctr = centerValue(param(depthKey))
          const next = ctr !== undefined && !e.shiftKey ? snapToCenter(d.start, px, sens, ctr) : Math.round(d.start + px * sens)
          set(depthKey, Math.max(d.min, Math.min(d.max, next)))
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={(e) => {
          if (suppressClick.current) {
            suppressClick.current = false
            e.preventDefault()
            e.stopPropagation()
            return
          }
          onActivate()
        }}
      >
        {children}
        <span className="mod-tip__depthbar" aria-hidden="true">
          <i style={{ left: `${depthBarLeft}%`, width: `${depthBarWidth}%` }} />
        </span>
      </button>
      {onClose && (
        <button
          type="button"
          className="mod-tip__close"
          aria-label={closeLabel ?? 'Remove'}
          title={closeLabel ?? 'Remove'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        >
          ×
        </button>
      )}
    </div>
  )
}

/** Hover card for a modulated control: lists every route/macro acting on it and its depth.
 *  Coordinates are in the zoomed app's CSS pixels (computed by the caller). Each row is a button
 *  that jumps to its route / macro assignment; `onSelect` lets the caller close the card after. */
export function ModulationTooltip({
  paramKey,
  left,
  top,
  width = 248,
  placement = 'above',
  onSelect,
  onPointerEnter,
  onPointerLeave,
  onRowDragEnd,
}: {
  paramKey: string
  left: number
  top: number
  width?: number
  /** Which side of the control the card sits on; the gap bridge faces the control. */
  placement?: 'above' | 'below'
  onSelect?: () => void
  onPointerEnter?: PointerEventHandler<HTMLDivElement>
  onPointerLeave?: PointerEventHandler<HTMLDivElement>
  onRowDragEnd?: () => void
}) {
  const mods = useModulations().get(paramKey)
  const patch = useEditor((s) => s.sync?.patch)
  const revision = useEditor((s) => s.sync?.revision)
  const reveal = useEditor((s) => s.revealModulation)
  const clearModulation = useEditor((s) => s.clearModulation)
  const set = useEditor((s) => s.set)
  // Remember which built-in rows were visible while this card stays open so dragging a
  // built-in depth across/onto 0 never makes the row or card vanish mid-drag.
  const latchedBuiltins = useRef<Set<string>>(new Set())
  const builtins = useMemo(() => {
    if (!patch) return []
    const active = activeBuiltinMods(paramKey, patch)
    for (const b of active) latchedBuiltins.current.add(b.key)
    const list = BUILTIN_MOD_SOURCES[paramKey] ?? []
    const out: BuiltinMod[] = []
    for (const b of list) {
      if (!latchedBuiltins.current.has(b.key)) continue
      const d = param(b.key)
      const center = Math.round((d.min + d.max) * 0.5)
      const value = patch.get(b.key)
      out.push({ key: b.key, label: b.label, value, center, valueLabel: formatValue(d, value) })
    }
    return out
  }, [paramKey, patch, revision])
  if ((!mods?.length && !builtins.length) || !patch) return null
  return (
    <div
      className={`mod-tip mod-tip--${placement}`}
      role="tooltip"
      style={{ left, top, width }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      // Keep the enclosing ParamShell from hiding the card before a row's click lands.
      onPointerDown={(e) => e.stopPropagation()}
    >
      <p className="mod-tip__title">Modulated by</p>
      {mods?.map((m) => {
        const label = modulationLabel(m)
        const desc = describe(m, patch)
        return (
          <DraggableDepthRow
            key={modulationKey(m)}
            depthKey={modulationDepthKey(m)}
            ariaLabel={`${label}: ${desc}. Drag to change depth, or click to jump.`}
            onActivate={() => {
              reveal(m)
              onSelect?.()
            }}
            onDragEnd={onRowDragEnd}
            onClose={() => clearModulation(m)}
            closeLabel={`Remove ${label} modulation`}
          >
            <span className={`param-menu__pill param-menu__pill--${m.kind}`}>{label}</span>
            <span className="mod-tip__desc">{desc}</span>
          </DraggableDepthRow>
        )
      })}
      {builtins.map((b) => (
        <DraggableDepthRow
          key={b.key}
          depthKey={b.key}
          ariaLabel={`${b.label}: ${b.valueLabel}. Drag to change amount.`}
          onActivate={() => onSelect?.()}
          onDragEnd={onRowDragEnd}
          onClose={() => {
            latchedBuiltins.current.delete(b.key)
            set(b.key, b.center)
          }}
          closeLabel={`Reset ${b.label} amount to 0`}
        >
          <span className="param-menu__pill param-menu__pill--builtin">{b.label}</span>
          <span className="mod-tip__desc">depth {b.valueLabel}</span>
        </DraggableDepthRow>
      ))}
    </div>
  )
}

/** One target assigned to a macro: its slot, destination name and depth value. */
export interface MacroTarget {
  slot: number
  dest: number
  name: string
  depth: number
  depthLabel: string
}

/** Targets a macro drives, in assignment-slot order. Only assigned slots (target != Off) are listed. */
export function macroTargetsFor(patch: Patch, macro: number): MacroTarget[] {
  const out: MacroTarget[] = []
  for (let slot = 1; slot <= MACRO_SLOTS; slot++) {
    const dest = patch.get(`macro${macro}target${slot}`)
    if (!dest) continue
    const depthKey = `macro${macro}depth${slot}`
    const depth = patch.get(depthKey)
    out.push({
      slot,
      dest,
      name: formatValue(param(`macro${macro}target${slot}`), dest),
      depth,
      depthLabel: formatValue(param(depthKey), depth),
    })
  }
  return out
}

/** Live targets of a macro from the open patch, recomputed when the patch changes. */
export function useMacroTargets(macro: number | null): MacroTarget[] {
  const patch = useEditor((s) => s.sync?.patch)
  const revision = useEditor((s) => s.sync?.revision)
  return useMemo(() => (macro !== null && patch ? macroTargetsFor(patch, macro) : []), [macro, patch, revision])
}

/** Hover card for a macro knob in Overview: lists the macro's assigned targets and each depth.
 *  Rows jump to the matching assignment on the Macro Assign page. */
export function MacroTargetTooltip({
  macro,
  left,
  top,
  width = 248,
  placement = 'above',
  onSelect,
  onPointerEnter,
  onPointerLeave,
  onRowDragEnd,
}: {
  macro: number
  left: number
  top: number
  width?: number
  placement?: 'above' | 'below'
  onSelect?: () => void
  onPointerEnter?: PointerEventHandler<HTMLDivElement>
  onPointerLeave?: PointerEventHandler<HTMLDivElement>
  onRowDragEnd?: () => void
}) {
  const targets = useMacroTargets(macro)
  const reveal = useEditor((s) => s.revealModulation)
  const clearModulation = useEditor((s) => s.clearModulation)
  return (
    <div
      className={`mod-tip mod-tip--${placement}`}
      role="tooltip"
      style={{ left, top, width }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <p className="mod-tip__title">Modulation targets</p>
      {targets.length === 0 ? (
        <p className="mod-tip__empty">No targets assigned</p>
      ) : (
        targets.map((t) => (
          <DraggableDepthRow
            key={t.slot}
            depthKey={`macro${macro}depth${t.slot}`}
            ariaLabel={`Assignment #${t.slot}: ${t.name}, depth ${t.depthLabel}. Drag to change depth, or click to jump.`}
            onActivate={() => {
              reveal({ kind: 'macro', macro, slot: t.slot })
              onSelect?.()
            }}
            onDragEnd={onRowDragEnd}
            onClose={() => clearModulation({ kind: 'macro', macro, slot: t.slot })}
            closeLabel={`Remove assignment #${t.slot}`}
          >
            <span className="param-menu__pill param-menu__pill--macro">#{t.slot}</span>
            <span className="mod-tip__desc">{t.name}</span>
            <span className="mod-tip__amount" title={`Depth ${t.depthLabel}`}>
              {t.depthLabel}
            </span>
          </DraggableDepthRow>
        ))
      )}
    </div>
  )
}

/** The right-click menu of a param: add a mod-matrix route or macro assignment for it, or go to one. */
export function ParamMenu() {
  const menu = useEditor((s) => s.menu)
  const close = useEditor((s) => s.closeMenu)
  const patch = useEditor((s) => s.sync?.patch)
  const addRoute = useEditor((s) => s.addRoute)
  const addToMacro = useEditor((s) => s.addToMacro)
  const clearRoute = useEditor((s) => s.clearRoute)
  const reveal = useEditor((s) => s.revealModulation)
  const mods = useModulations()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menu) return
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close()
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', escape)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('resize', close)
    }
  }, [menu, close])

  if (!menu || !patch) return null
  const def = param(menu.key)
  const dest = destinationOf(menu.key)
  const existing = mods.get(menu.key) ?? []
  const route = freeRoute(patch)
  const run = (action: () => void) => () => {
    action()
    close()
  }
  const moveFocus = (e: React.KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown') items[(i + 1) % items.length]?.focus()
    else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length]?.focus()
    else return
    e.preventDefault()
  }
  // Keep the menu on screen near the pointer (menu coords are already in zoomed-app space).
  const vp = uiViewport()
  const left = Math.min(menu.x, vp.width - 280)
  const top = Math.min(menu.y, vp.height - 360)
  // A mod-matrix route's depth reads "Depth 3" on its own; name the route in the heading.
  const routeDepth = /^modmatrix(\d+)depth$/.exec(menu.key)
  const routeNum = routeDepth ? Number(routeDepth[1]) : 0
  const routeActive = routeNum > 0 && patch.get(`modmatrix${routeNum}modsource`) > 0 && patch.get(`modmatrix${routeNum}modtarget`) > 0
  const heading = routeDepth ? `Matrix ${routeDepth[1]} Depth` : (def.labels[0] ?? menu.key)

  return (
    <div ref={ref} className="param-menu" role="menu" aria-label={`${heading} modulation`} style={{ left, top }} onKeyDown={moveFocus}>
      <p className="param-menu__title">{heading}</p>
      {existing.length > 0 && (
        <div className="param-menu__active">
          <p className="param-menu__section">Modulated by (click to jump)</p>
          {existing.map((m) => {
            const label = modulationLabel(m)
            const desc = describe(m, patch)
            return (
              <button
                key={modulationKey(m)}
                type="button"
                role="menuitem"
                className={`param-menu__jump param-menu__jump--${m.kind}`}
                aria-label={`Jump to ${label}: ${desc}`}
                onClick={run(() => reveal(m))}
              >
                <span className={`param-menu__pill param-menu__pill--${m.kind}`}>{label}</span>
                <span className="param-menu__desc">{desc}</span>
              </button>
            )
          })}
        </div>
      )}
      {existing.length > 0 && <hr />}
      {dest === undefined ? (
        <p className="param-menu__note">The synth can’t modulate this parameter.</p>
      ) : (
        <>
          <button type="button" role="menuitem" disabled={route === undefined} onClick={run(() => addRoute(menu.key))}>
            {route === undefined ? 'Mod matrix full (32 routes used)' : `Add to Mod Matrix (Matrix ${route})`}
          </button>
          {Array.from({ length: MACROS }, (_, i) => i + 1).map((macro) => {
            const slot = freeMacroSlot(patch, macro)
            const name = patch.macroName(macro).slice(0, 8).trim()
            return (
              <button key={macro} type="button" role="menuitem" disabled={slot === undefined} onClick={run(() => addToMacro(menu.key, macro))}>
                Assign to Macro {macro}
                {name ? ` (${name})` : ''}
                {slot === undefined ? ', full' : ''}
              </button>
            )
          })}
        </>
      )}
      {routeActive && (
        <>
          <hr />
          <button
            type="button"
            role="menuitem"
            className="param-menu__danger"
            onClick={run(() => clearRoute(routeNum))}
          >
            Clear modulation (remove Matrix {routeNum})
          </button>
        </>
      )}
    </div>
  )
}
