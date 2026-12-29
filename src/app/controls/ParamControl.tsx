import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { centerValue, choicesOf, formatValue, parseDisplayValue } from '../../params/display'
import { defaultValue } from '../../params/defaults'
import { param } from '../../params/patch'
import type { ParamDef } from '../../params/types'
import { getLiveDelta, subscribeLiveMod } from '../liveMod'
import { BUILTIN_MOD_KEYS, MacroTargetTooltip, ModulationTooltip, activeBuiltinMods, isDepthDragActive, modulationLabel, snapToCenter, useMacroTargets, useModulations } from '../Modulation'
import { useEditor, useGesture } from '../store'
import { WaveMenuColumns, isWaveKey } from '../WavePicker'
import { isModArmed } from '../modDrag'
import { MOD_HOVER_DELAY_MS, clearModHoverDestination, setModHoverDestination } from '../modHover'
import { getTutorModFocus, subscribeTutorModFocus } from '../tutorModFocus'
import { computeLayerArcRange, isBipolarMatrixSource, modulationDepthKey, type Modulation } from '../../ui/modDestinations'
import { getUiScale, toUiPoint, toUiRect, uiViewport } from '../uiScale'
import { isMotionActive, useMotionState } from '../motionPrefs'

/** The value of `key` in the open patch, re-read on every sync revision (bytes change in place). */
export function useParamValue(key: string): number | null {
  return useEditor((s) => (s.sync?.patch ? s.sync.patch.get(key) : null))
}

/** `label` overrides the param's own caption; '' leaves it visually out (a table cell, labelled by its column). */
export function ParamControl({
  paramKey,
  label,
  onContextMenu,
}: {
  paramKey: string
  label?: string
  /** Optional right-click override (e.g. the grouped wave menu on oscillator wave knobs). */
  onContextMenu?: (e: React.MouseEvent) => void
}) {
  const def = param(paramKey)
  const value = useParamValue(paramKey)
  const set = useEditor((s) => s.set)
  const caption = label || def.labels[0] || paramKey
  const hidden = label === ''
  if (value === null) return null
  const props = { def, label: caption, hideLabel: hidden, value, onChange: (v: number) => set(def.key, v) }
  const control = def.widget === 'check' ? <Toggle {...props} /> : def.widget === 'choice' ? <Choice {...props} /> : <Dial {...props} />
  return (
    <ParamShell paramKey={def.key} onContextMenu={onContextMenu}>
      {control}
    </ParamShell>
  )
}

const HOVER_TIP_DELAY_MS = MOD_HOVER_DELAY_MS
/** Grace period for the pointer to travel from the control onto the floating card. */
const HOVER_TIP_CLOSE_MS = 200
const MOD_TIP_WIDTH = 248
/** Exact card height in CSS px: border+padding (14) + gap (2) + title (12) + rows of 22px with 2px gaps. */
const tipHeight = (rows: number) => 24 + Math.max(1, rows) * 24

type TipPlacement = 'above' | 'below'

/** Right-click (or the menu key) opens the param's modulation menu. Hovering a modulated
 *  control for a moment shows a floating card listing what modulates it (replaces the old
 *  always-visible R#/M# badges). The card is interactive: the pointer can move onto it to
 *  click a row, which jumps to that route / macro assignment. */
function ParamShell({
  paramKey,
  onContextMenu,
  children,
}: {
  paramKey: string
  onContextMenu?: (e: React.MouseEvent) => void
  children: React.ReactNode
}) {
  const openMenu = useEditor((s) => s.openMenu)
  const patch = useEditor((s) => s.sync?.patch)
  const revision = useEditor((s) => s.sync?.revision)
  const mods = useModulations().get(paramKey)
  const builtins = activeBuiltinMods(paramKey, revision === undefined ? null : patch)
  const macroMatch = /^macro(\d+)panelvalue$/.exec(paramKey)
  const macroNum = macroMatch ? Number(macroMatch[1]) : null
  const macroTargets = useMacroTargets(macroNum)
  // Macro knobs always offer their target/depth card; other controls when modulated (incl. built-in).
  const hasTip = macroNum !== null || (mods?.length ?? 0) > 0 || builtins.length > 0
  const rowCount = macroNum !== null ? Math.max(1, macroTargets.length) : (mods?.length ?? 0) + builtins.length
  const shellRef = useRef<HTMLDivElement>(null)
  const openTimer = useRef<number | null>(null)
  const closeTimer = useRef<number | null>(null)
  const [tip, setTip] = useState<{ left: number; top: number; placement: TipPlacement } | null>(null)
  const tutorFocus = useSyncExternalStore(subscribeTutorModFocus, getTutorModFocus)
  const forcedFocus = tutorFocus && tutorFocus.destKey === paramKey ? tutorFocus : null
  const forcedRef = useRef(false)
  forcedRef.current = Boolean(forcedFocus)
  const wasForced = useRef(false)

  const clearOpen = () => {
    if (openTimer.current !== null) {
      window.clearTimeout(openTimer.current)
      openTimer.current = null
    }
  }
  const clearClose = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }
  const isDestOnly = macroNum === null
  // Close right away, cancelling any pending open or close.
  const hideTip = () => {
    if (forcedRef.current) return
    clearOpen()
    clearClose()
    if (isDestOnly && shellRef.current?.closest('.dash')) clearModHoverDestination(paramKey)
    setTip(null)
  }
  // Give the pointer a moment to cross onto the card before closing.
  const scheduleHide = () => {
    if (forcedRef.current) return
    clearOpen()
    if (closeTimer.current !== null) return
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      if (isDepthDragActive()) return // keep the card open while a depth row is dragged
      if (isDestOnly && shellRef.current?.closest('.dash')) clearModHoverDestination(paramKey)
      setTip(null)
    }, HOVER_TIP_CLOSE_MS)
  }
  // The pointer is back on the control (or on the card): cancel a pending close.
  const cancelHide = () => clearClose()

  const placeTip = () => {
    const el = shellRef.current
    if (!el) return
    const r = toUiRect(el.getBoundingClientRect())
    const vp = uiViewport()
    const estH = tipHeight(rowCount)
    const left = Math.max(6, Math.min(r.left + r.width / 2 - MOD_TIP_WIDTH / 2, vp.width - MOD_TIP_WIDTH - 6))
    let top = r.top - estH - 8
    let placement: TipPlacement = 'above'
    if (top < 6) {
      top = Math.min(vp.height - estH - 6, r.bottom + 8)
      placement = 'below'
    }
    setTip({ left, top, placement })
  }

  useEffect(
    () => () => {
      if (openTimer.current !== null) window.clearTimeout(openTimer.current)
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
    },
    [],
  )
  useEffect(() => {
    if (forcedFocus) {
      wasForced.current = true
      placeTip()
      return
    }
    if (wasForced.current) {
      wasForced.current = false
      clearOpen()
      clearClose()
      setTip(null)
      return
    }
    if (hasTip || isDepthDragActive()) return
    clearOpen()
    clearClose()
    setTip(null)
  }, [hasTip, rowCount, forcedFocus?.destKey, forcedFocus?.depthKey])
  useEffect(() => {
    if (!tip) return
    const close = () => {
      if (forcedRef.current) return
      clearClose()
      setTip(null)
    }
    // Clicks anywhere outside this control and its card dismiss it.
    const away = (e: PointerEvent) => {
      if (forcedRef.current) return
      if (shellRef.current?.contains(e.target as Node)) return
      close()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // If focus is on a row inside the card, hand it back to the control before the card goes.
      const el = shellRef.current
      const active = document.activeElement
      if (el && active instanceof HTMLElement && active.closest('.mod-tip')) {
        el.querySelector<HTMLElement>('[role="slider"], button, [tabindex]')?.focus()
      }
      close()
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', escape)
    }
  }, [tip])

  const armTip = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || !hasTip || openTimer.current !== null || tip) return
    openTimer.current = window.setTimeout(() => {
      openTimer.current = null
      placeTip()
    }, HOVER_TIP_DELAY_MS)
  }
  const shellHover = useRef(false)
  const dotHover = useRef(false)
  const enterShell = (e: React.PointerEvent) => {
    shellHover.current = true
    if (macroNum !== null) {
      if ((e.currentTarget as HTMLElement).closest('.dash')) setModHoverDestination(paramKey)
      cancelHide()
      armTip(e)
    }
  }
  const leaveShell = () => {
    shellHover.current = false
    dotHover.current = false
    if (shellRef.current?.closest('.dash')) clearModHoverDestination(paramKey)
    clearOpen()
    if (isDepthDragActive()) return // dragging a depth row may leave the card's box
    // Still on the control or inside the card? React leaves the subtree only once both are left.
    if (tip) scheduleHide()
  }
  const overShell = (e: React.PointerEvent) => {
    if (!isDestOnly || e.pointerType === 'touch' || !hasTip) return
    const target = e.target as Element
    if (target.closest('.dial__mod-rings, .dial__mod-ring')) {
      dotHover.current = true
      cancelHide()
      if (shellRef.current?.closest('.dash')) setModHoverDestination(paramKey, true)
      if (!tip) placeTip()
    }
  }
  const outShell = (e: React.PointerEvent) => {
    if (!isDestOnly) return
    const target = e.target as Element
    if (!target.closest('.dial__mod-rings, .dial__mod-ring')) return
    const next = e.relatedTarget
    if (next instanceof Element && next.closest('.dial__mod-rings, .dial__mod-ring, .mod-tip')) return
    dotHover.current = false
    if (isDepthDragActive()) return
    if (tip) scheduleHide()
    else if (shellRef.current?.closest('.dash')) clearModHoverDestination(paramKey)
  }
  const rowDragEnded = () => {
    if (!(isDestOnly ? dotHover.current : shellHover.current) && tip) scheduleHide()
  }
  // The pointer left the card heading for the control beside it: keep the card open.
  const leaveTip = (e: React.PointerEvent) => {
    const next = e.relatedTarget
    if (isDestOnly) {
      if (next instanceof Element && next.closest('.dial__mod-rings, .dial__mod-ring')) return
      scheduleHide()
      return
    }
    if (next instanceof Element && shellRef.current?.contains(next) && !next.closest('.mod-tip')) return
    scheduleHide()
  }
  // Keyboard users tabbing onto a modulated control see the card; rows are then reachable by Tab.
  const focusOpen = (e: React.FocusEvent) => {
    if (isDestOnly || !hasTip || tip || openTimer.current !== null) return
    const t = e.target as HTMLElement
    if (t.closest('.mod-tip') || !t.matches(':focus-visible')) return
    placeTip()
  }
  const blurClose = (e: React.FocusEvent) => {
    const next = e.relatedTarget
    if (next instanceof Node && shellRef.current?.contains(next)) return
    hideTip()
  }

  return (
    <div
      ref={shellRef}
      className="param-shell"
      data-param={paramKey}
      onPointerEnter={enterShell}
      onPointerLeave={leaveShell}
      onPointerOver={overShell}
      onPointerOut={outShell}
      onPointerMove={macroNum !== null ? cancelHide : undefined}
      onPointerDown={(e) => {
        // Right-click fallback for hosts (Max jweb / WebView) that don't deliver contextmenu:
        // treat button 2 exactly like the custom context action.
        if (e.button === 2 && onContextMenu) {
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(e)
          return
        }
        // Pressing inside the card must not hide it before a row's click lands.
        if ((e.target as HTMLElement).closest('.mod-tip')) return
        hideTip()
      }}
      onFocus={focusOpen}
      onBlur={blurClose}
      onContextMenu={(e) => {
        if (onContextMenu) {
          onContextMenu(e)
          return
        }
        if ((e.target as HTMLElement).closest('.mod-tip')) return
        e.preventDefault()
        hideTip()
        // From the keyboard the event has no pointer position: open by the focused control.
        const r = toUiRect((e.target as HTMLElement).getBoundingClientRect())
        const p = toUiPoint(e.clientX || r.left, e.clientY || r.bottom)
        openMenu(paramKey, p.x, p.y)
      }}
    >
      {children}
      {tip &&
        (macroNum !== null ? (
          <MacroTargetTooltip
            macro={macroNum}
            left={tip.left}
            top={tip.top}
            width={MOD_TIP_WIDTH}
            placement={tip.placement}
            onSelect={hideTip}
            onPointerEnter={cancelHide}
            onPointerLeave={leaveTip}
            onRowDragEnd={rowDragEnded}
          />
        ) : (
          <ModulationTooltip
            paramKey={paramKey}
            left={tip.left}
            top={tip.top}
            width={MOD_TIP_WIDTH}
            placement={tip.placement}
            onSelect={hideTip}
            onPointerEnter={cancelHide}
            onPointerLeave={leaveTip}
            onRowDragEnd={rowDragEnded}
          />
        ))}
    </div>
  )
}

interface ControlProps {
  def: ParamDef
  label: string
  hideLabel?: boolean
  value: number
  onChange: (v: number) => void
}

const Caption = ({ label, hide }: { label: string; hide?: boolean }) => (
  <span className="control__head">
    <span className={hide ? 'visually-hidden' : 'control__label'}>{label}</span>
  </span>
)

const SWEEP = 270
const START = -135
/** Dials with no possible live modulation don't subscribe to the 30 Hz engine. */
const noopSubscribe = () => () => {}
const zeroSnapshot = () => 0

function arcPath(from: number, to: number, r: number) {
  const pt = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180
    return `${(24 + r * Math.cos(a)).toFixed(2)} ${(24 + r * Math.sin(a)).toFixed(2)}`
  }
  const large = to - from > 180 ? 1 : 0
  return `M ${pt(from)} A ${r} ${r} 0 ${large} 1 ${pt(to)}`
}

/** An endless-encoder style dial: drag vertically (Shift = fine), wheel, or arrow keys.
 *  When modulated, draws a Serum-style outer range arc and a draggable top-left depth mini-knob. */
export function Dial({ def, label, hideLabel, value, onChange }: ControlProps) {
  const drag = useRef<{ y: number; start: number } | null>(null)
  const modDrag = useRef<{ y: number; entries: { key: string; start: number; min: number; max: number }[]; max: number } | null>(null)
  const [editingValue, setEditingValue] = useState(false)
  const [draft, setDraft] = useState('')
  const valueInput = useRef<HTMLInputElement>(null)
  const draftRef = useRef('')
  const editingRef = useRef(false)
  const { beginGesture, endGesture } = useGesture()
  useEffect(() => {
    if (!editingValue) return
    const input = valueInput.current
    input?.focus()
    input?.select()
  }, [editingValue])
  const startValueEdit = () => {
    const text = formatValue(def, value)
    draftRef.current = text
    setDraft(text)
    editingRef.current = true
    setEditingValue(true)
  }
  const finishValueEdit = (save: boolean) => {
    if (!editingRef.current) return
    editingRef.current = false
    const text = draftRef.current
    setEditingValue(false)
    if (!save) return
    const parsed = parseDisplayValue(def, text, value)
    if (parsed !== null && parsed !== value) onChange(parsed)
  }
  const patch = useEditor((s) => s.sync?.patch)
  const set = useEditor((s) => s.set)
  const mods = useModulations().get(def.key)
  const tutorFocus = useSyncExternalStore(subscribeTutorModFocus, getTutorModFocus)
  const tutorRingCls = (kind: 'matrix' | 'macro') =>
    tutorFocus?.destKey === def.key && tutorFocus.kind === kind ? ' ht-ring-active ht-ring-turning' : ''

  const range = def.max - def.min
  const inRange = value >= def.min && value <= def.max
  const t = inRange ? (value - def.min) / (range || 1) : 0
  const center = centerValue(def)
  const zeroAt = center !== undefined ? START + SWEEP * ((center - def.min) / range) : START
  const at = START + SWEEP * t
  const step = (fine: boolean) => (fine || range <= 128 ? 1 : Math.max(1, Math.round(range / 128)))
  const nudge = (delta: number) => onChange(Math.max(def.min, Math.min(def.max, value + delta)))

  // Live modulation (matrix routes + macros + built-in filter env/LFO/keytrack), estimated
  // from the patch and the MIDI passing through the device. Quantized updates only re-render
  // this dial when its own effective value actually changes.
  const motionState = useMotionState()
  const hasLive = (mods?.length ?? 0) > 0 || BUILTIN_MOD_KEYS.has(def.key)
  const rawLiveDelta = useSyncExternalStore(
    hasLive ? subscribeLiveMod : noopSubscribe,
    hasLive ? () => getLiveDelta(def.key) : zeroSnapshot,
  )
  const liveDelta = isMotionActive(motionState, 'liveValues') ? rawLiveDelta : 0

  // Two independent modulation layers: Mod Matrix (cyan) and Macro (violet). Each layer can
  // collect several routes/assignments on the same destination; its corner dot drags all of
  // them together by the same depth delta (preserving their relative depths).
  type LayerEntry = { key: string; val: number; min: number; max: number; center: number; norm: number; bipolar: boolean; def: ParamDef; m: Modulation }
  type Layer = { entries: LayerEntry[]; key: string; val: number; max: number; center: number; norm: number; posNorm: number; negNorm: number; tip: string }
  const layerOf = (kind: 'matrix' | 'macro'): Layer | null => {
    const group = mods?.filter((x) => x.kind === kind) ?? []
    if (!group.length || !patch) return null
    const entries: LayerEntry[] = group.map((m) => {
      const key = modulationDepthKey(m)
      const d = param(key)
      const val = patch.get(key)
      const ctr = (d.min + d.max) * 0.5
      const norm = Math.max(-1, Math.min(1, (val - ctr) / ((d.max - d.min) * 0.5 || 1)))
      const bipolar = m.kind === 'matrix' && isBipolarMatrixSource(patch.get(`modmatrix${m.route}modsource`))
      return { key, val, min: d.min, max: d.max, center: Math.round(ctr), norm, bipolar, def: d, m }
    })
    const first = entries[0]
    const { posNorm, negNorm } = computeLayerArcRange(entries)
    const netNorm = Math.max(-1, Math.min(1, entries.reduce((s, e) => s + e.norm, 0)))
    const tag = modulationLabel(first.m)
    const count = entries.length
    const tip =
      count === 1
        ? `${tag} depth: ${formatValue(first.def, first.val)} (drag to adjust, double-click to zero)`
        : `${tag} depth: ${formatValue(first.def, first.val)} — drag adjusts all ${count} ${
            kind === 'matrix' ? 'matrix routes' : 'macro assignments'
          }, double-click zeroes all`
    return {
      entries,
      key: first.key,
      val: first.val,
      max: first.max,
      center: first.center,
      norm: netNorm,
      posNorm,
      negNorm,
      tip,
    }
  }
  const matrixL = layerOf('matrix')
  const macroL = layerOf('macro')
  const activeBuiltins = activeBuiltinMods(def.key, patch)
  const hasBuiltin = activeBuiltins.length > 0
  const builtinTip = activeBuiltins.map((b) => `${b.label}: ${b.valueLabel}`).join(', ')
  const modInfo = matrixL ?? macroL
  const clampA = (a: number) => Math.max(START, Math.min(START + SWEEP, a))
  // White ring = base + summed live modulation; coloured outer arcs = full motion range of each layer.
  // The numeric readout stays on the knob's own (base) value; only the ring shows the modulation.
  const liveAt = clampA(at + liveDelta * SWEEP)

  const ringProps = (L: Layer) => ({
    title: L.tip,
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (isModArmed()) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      beginGesture()
      modDrag.current = {
        y: e.clientY,
        entries: L.entries.map((x) => ({ key: x.key, start: x.val, min: x.min, max: x.max })),
        max: L.max,
      }
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const md = modDrag.current
      if (!md) return
      const sens = (md.max / 160) * (e.shiftKey ? 0.15 : 1)
      const px = (md.y - e.clientY) / getUiScale()
      const delta = px * sens
      for (const ent of md.entries) {
        const next = Math.max(ent.min, Math.min(ent.max, Math.round(ent.start + delta)))
        if (patch?.get(ent.key) === next) continue
        set(ent.key, next)
      }
    },
    onPointerUp: () => {
      if (!modDrag.current) return
      modDrag.current = null
      endGesture()
    },
    onPointerCancel: () => {
      if (!modDrag.current) return
      modDrag.current = null
      endGesture()
    },
    onDoubleClick: (e: React.MouseEvent) => {
      e.stopPropagation()
      for (const ent of L.entries) {
        if (patch?.get(ent.key) !== ent.center) set(ent.key, ent.center)
      }
    },
  })

  const liveActive = Math.abs(liveDelta) > 0.0005
  return (
    <div className={`control dial ${modInfo ? 'dial--modulated' : ''}${liveActive ? ' dial--live' : ''}`}>
      <Caption label={label} hide={hideLabel} />
      <div className="control__widget">
        <div className="dial__wrap">
          {(macroL || matrixL || hasBuiltin) && (
            <div className={`dial__mod-rings ${macroL && matrixL ? '' : 'dial__mod-rings--single'}`}>
              {macroL && (
                <div
                  className={`dial__mod-ring dial__mod-ring--macro ${macroL.norm < 0 ? 'is-neg' : ''} ${hasBuiltin ? 'has-builtin' : ''}${liveActive ? ' is-live' : ''}${tutorRingCls('macro')}`}
                  {...ringProps(macroL)}
                  title={hasBuiltin ? `${macroL.tip}\nBuilt-in: ${builtinTip}` : macroL.tip}
                />
              )}
              {matrixL && (
                <div
                  className={`dial__mod-ring dial__mod-ring--matrix ${matrixL.norm < 0 ? 'is-neg' : ''} ${hasBuiltin ? 'has-builtin' : ''}${liveActive ? ' is-live' : ''}${tutorRingCls('matrix')}`}
                  {...ringProps(matrixL)}
                  title={hasBuiltin ? `${matrixL.tip}\nBuilt-in: ${builtinTip}` : matrixL.tip}
                />
              )}
              {!macroL && !matrixL && hasBuiltin && (
                <div
                  className="dial__mod-ring dial__mod-ring--builtin"
                  title={`Built-in modulation: ${builtinTip}`}
                />
              )}
            </div>
          )}
          <svg
            viewBox="0 0 48 48"
            className="dial__knob"
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={def.min}
            aria-valuemax={def.max}
            aria-valuenow={value}
            aria-valuetext={formatValue(def, value)}
            onPointerDown={(e) => {
              // Only the left button turns the dial; right-click opens menus.
              if (e.button !== 0) return
              // ⌘/Ctrl + drag (or the Mod button's armed mode) is a modulation-source drag
              // handled by the wrapping source, e.g. Macros: don't turn the knob then.
              if (e.metaKey || e.ctrlKey || isModArmed()) return
              e.currentTarget.setPointerCapture(e.pointerId)
              beginGesture()
              drag.current = { y: e.clientY, start: value }
            }}
            onPointerMove={(e) => {
              if (!drag.current) return
              const px = (drag.current.y - e.clientY) / getUiScale()
              const perPx = (range / 200) * (e.shiftKey ? 0.1 : 1)
              let next = Math.round(drag.current.start + px * perPx)
              if (center !== undefined && !e.shiftKey) next = snapToCenter(drag.current.start, px, perPx, center)
              onChange(Math.max(def.min, Math.min(def.max, next)))
            }}
            onPointerUp={() => {
              drag.current = null
              endGesture()
            }}
            onPointerCancel={() => {
              drag.current = null
              endGesture()
            }}
            onWheel={(e) => nudge((e.deltaY < 0 ? 1 : -1) * step(e.shiftKey))}
            onKeyDown={(e) => {
              const s = step(e.shiftKey)
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') nudge(s)
              else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') nudge(-s)
              else if (e.key === 'PageUp') nudge(s * 10)
              else if (e.key === 'PageDown') nudge(-s * 10)
              else if (e.key === 'Home') onChange(def.min)
              else if (e.key === 'End') onChange(def.max)
              else return
              e.preventDefault()
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              const reset = defaultValue(def)
              if (reset !== value) onChange(reset)
            }}
          >
            <path d={arcPath(START, START + SWEEP, 19)} className="dial__track" />
            {inRange && <path d={arcPath(Math.min(zeroAt, liveAt), Math.max(zeroAt, liveAt) + 0.01, 19)} className="dial__fill" />}
            {matrixL && matrixL.posNorm > 0.004 && (
              <path d={arcPath(at, clampA(at + matrixL.posNorm * SWEEP), 21.7)} className="dial__mod-arc dial__mod-arc--matrix" />
            )}
            {matrixL && matrixL.negNorm < -0.004 && (
              <path d={arcPath(clampA(at + matrixL.negNorm * SWEEP), at, 21.7)} className="dial__mod-arc dial__mod-arc--matrix is-neg" />
            )}
            {macroL && macroL.posNorm > 0.004 && (
              <path d={arcPath(at, clampA(at + macroL.posNorm * SWEEP), 23.6)} className="dial__mod-arc dial__mod-arc--macro" />
            )}
            {macroL && macroL.negNorm < -0.004 && (
              <path d={arcPath(clampA(at + macroL.negNorm * SWEEP), at, 23.6)} className="dial__mod-arc dial__mod-arc--macro is-neg" />
            )}
            <circle cx="24" cy="24" r="13" className="dial__cap" />
            <line
              x1="24"
              y1="24"
              x2={24 + 11 * Math.cos(((at - 90) * Math.PI) / 180)}
              y2={24 + 11 * Math.sin(((at - 90) * Math.PI) / 180)}
              className="dial__pointer"
            />
          </svg>
        </div>
      </div>
      {editingValue ? (
        <input
          ref={valueInput}
          className="control__value control__value--edit"
          aria-label={`${label} value`}
          value={draft}
          style={{ width: `${Math.max(4, draft.length + 1)}ch` }}
          onChange={(e) => {
            draftRef.current = e.target.value
            setDraft(e.target.value)
          }}
          onBlur={() => finishValueEdit(true)}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              finishValueEdit(true)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              finishValueEdit(false)
            }
          }}
        />
      ) : (
        <span
          className="control__value control__value--editable"
          role="button"
          tabIndex={0}
          title="Click to edit value"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            startValueEdit()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'F2') {
              e.preventDefault()
              e.stopPropagation()
              startValueEdit()
            }
          }}
        >
          {formatValue(def, value)}
        </span>
      )}
    </div>
  )
}

export function Choice({ def, label, hideLabel, value, onChange }: ControlProps) {
  const choices = choicesOf(def)
  const waveMenu = isWaveKey(def.key)
  const known = choices.some(([v]) => v === value)
  const currentLabel = known ? (choices.find(([v]) => v === value)?.[1] ?? formatValue(def, value)) : formatValue(def, value)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number; width: number }>({ left: 0, top: 0, width: 96 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggleMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!open && btnRef.current) {
      const r = toUiRect(btnRef.current.getBoundingClientRect())
      const vp = uiViewport()
      const popW = waveMenu ? 304 : Math.max(r.width, 112)
      const menuH = waveMenu ? 310 : Math.min(240, choices.length * 24 + 8)
      const top = r.bottom + 2 + menuH > vp.height ? Math.max(6, r.top - menuH - 2) : r.bottom + 2
      const left = Math.max(6, Math.min(r.left, vp.width - popW - 8))
      setPos({ left, top, width: popW })
    }
    setOpen((v) => !v)
  }

  return (
    <div className="control choice">
      <Caption label={label} hide={hideLabel} />
      <div className="control__widget">
        <button
          ref={btnRef}
          type="button"
          className="choice__btn"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={toggleMenu}
        >
          <span className="choice__btn-label">{currentLabel}</span>
          <span className="choice__chev">▾</span>
        </button>
      </div>
      <span className="control__value control__value--spacer" aria-hidden="true">
        &nbsp;
      </span>
      {open && (
        <div
          ref={menuRef}
          className={`choice__popover${waveMenu ? ' choice__popover--wave' : ''}`}
          role="listbox"
          style={{ left: pos.left, top: pos.top, minWidth: pos.width }}
        >
          {waveMenu ? (
            <WaveMenuColumns
              choices={choices}
              value={value}
              onPick={(v) => {
                onChange(v)
                setOpen(false)
              }}
            />
          ) : (
            choices.map(([v, l]) => (
              <button
                key={v}
                type="button"
                role="option"
                aria-selected={v === value}
                className={`choice__opt ${v === value ? 'choice__opt--active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onChange(v)
                  setOpen(false)
                }}
              >
                {l}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

export function Toggle({ def, label, hideLabel, value, onChange }: ControlProps) {
  return (
    <div className="control toggle">
      <Caption label={label} hide={hideLabel} />
      <div className="control__widget">
        <button
          type="button"
          className="toggle__button"
          aria-pressed={value !== 0}
          aria-label={hideLabel ? label : undefined}
          onClick={() => onChange(value ? 0 : 1)}
        >
          {value ? 'On' : 'Off'}
        </button>
      </div>
      <span className="control__value control__value--spacer" aria-hidden="true">
        &nbsp;
      </span>
    </div>
  )
}
