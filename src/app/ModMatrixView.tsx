import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { choicesOf, formatValue, parseDisplayValue } from '../params/display'
import type { ParamDef } from '../params/types'
import { param } from '../params/patch'
import { useEditor, useGesture } from './store'
import { ParamControl } from './controls/ParamControl'
import { CategoryPicker } from './CategoryPicker'
import { BUILTIN_MOD_SOURCES, ModulationTooltip, isDepthDragActive, modulationLabel, snapToCenter, useModulations } from './Modulation'
import {
  buildHardwiredRoutes,
  formatHardwiredShort,
  hardwiredNorm,
  hardwiredRouteTitle,
  hardwiredSourceLabel,
  type HardwiredRoute,
} from './modMatrixHardwired'
import { getLiveDelta, subscribeLiveMod } from './liveMod'
import { getUiScale, toUiPoint, toUiRect, uiViewport } from './uiScale'
import { DESTINATION_KEYS } from '../ui/modDestinations'
import { isMotionActive, useMotionState } from './motionPrefs'

/** Maps a target choice id to the Mod Matrix slot number (1..32) if it targets "Matrix N Depth". */
function targetToMatrixSlot(destId: number): number | null {
  const keys = DESTINATION_KEYS[destId]
  if (!keys || keys.length !== 1) return null
  const m = /^modmatrix(\d+)depth$/.exec(keys[0])
  return m ? Number(m[1]) : null
}

/** Maps a Mod Matrix slot number (1..32) back to its target choice id for "Matrix N Depth". */
const MATRIX_SLOT_TO_TARGET = new Map<number, number>()
DESTINATION_KEYS.forEach((keys, id) => {
  if (!keys || keys.length !== 1) return
  const m = /^modmatrix(\d+)depth$/.exec(keys[0])
  if (m) MATRIX_SLOT_TO_TARGET.set(Number(m[1]), id)
})

type TraceRole = 'self' | 'upstream' | 'downstream' | null

const SLOT_COUNT = 32
const CENTER_DEPTH = 512
const PIN_KEY = 'hydrasynth-editor.modmatrix.pinned'
const HARDWIRED_VISIBLE_KEY = 'hydrasynth-editor.modmatrix.showHardwired'
const RAIL_VISIBLE_KEY = 'hydrasynth-editor.modmatrix.showRail'
const MATRIX_ROW_HEAD_W = 156
const MATRIX_ADD_COL_W = 32
const MATRIX_COL_MIN_W = 92
const MATRIX_COL_MAX_W = 148
const MATRIX_GAP_PX = 3
const MATRIX_SCROLL_PAD_X = 4
const HARDWIRED_ROUTES = buildHardwiredRoutes(BUILTIN_MOD_SOURCES)
const noopSubscribe = () => () => {}
const zeroSnapshot = () => 0

/** Pinned placeholder rows/columns: a per-browser view preference, never patch data. */
function loadShowHardwired(): boolean {
  try {
    const raw = localStorage.getItem(HARDWIRED_VISIBLE_KEY)
    if (raw === '0' || raw === 'false') return false
  } catch {
    // view preference only
  }
  return true
}

function loadShowRail(): boolean {
  try {
    const raw = localStorage.getItem(RAIL_VISIBLE_KEY)
    if (raw === '0' || raw === 'false') return false
  } catch {
    // view preference only
  }
  return true
}

function loadPinned(): { sources: number[]; targets: number[] } {
  try {
    const raw = JSON.parse(localStorage.getItem(PIN_KEY) ?? 'null') as { sources?: unknown; targets?: unknown } | null
    const clean = (v: unknown): number[] => {
      if (!Array.isArray(v)) return []
      const out: number[] = []
      for (const x of v) {
        const n = typeof x === 'number' ? Math.trunc(x) : NaN
        if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n)
      }
      return out
    }
    return { sources: clean(raw?.sources), targets: clean(raw?.targets) }
  } catch {
    return { sources: [], targets: [] }
  }
}

/** Active-derived ids first (in route order), then extra (hardwired) / pinned ids not yet present. */
function mergeIds(activeIds: number[], pinned: number[]): number[] {
  const out = [...activeIds]
  for (const id of pinned) if (id > 0 && !out.includes(id)) out.push(id)
  return out
}

function replaceId(list: number[], oldId: number, newId: number): number[] {
  const out: number[] = []
  for (const v of list) {
    const n = v === oldId ? newId : v
    if (n > 0 && !out.includes(n)) out.push(n)
  }
  return out
}

/** Anchors the existing CategoryPicker at a fixed point (its own trigger is hidden) and opens it. */
function AutoPicker({
  kind,
  choices,
  value,
  at,
  onChange,
  onDismiss,
}: {
  kind: 'target' | 'source'
  choices: [number, string][]
  value: number
  at: { x: number; y: number }
  onChange: (v: number) => void
  onDismiss: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const opened = useRef(false)
  useEffect(() => {
    if (!opened.current) {
      opened.current = true
      ref.current?.querySelector<HTMLButtonElement>('.cat-trigger')?.click()
    }
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onDismiss()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [onDismiss])
  return (
    <div ref={ref} className="wt-anchor-picker" style={{ left: at.x, top: at.y }}>
      <CategoryPicker kind={kind} choices={choices} value={value} onChange={onChange} placeholder="Select…" />
    </div>
  )
}

interface HeaderMenuState {
  kind: 'source' | 'target'
  id: number
  x: number
  y: number
}

interface PickState {
  kind: 'source' | 'target'
  mode: 'pin' | 'replace'
  oldId?: number
  at: { x: number; y: number }
}

function sourceAccentClass(label: string): string {
  const s = label.toLowerCase()
  if (s.includes('env')) return 'wt-col--env'
  if (s.includes('lfo')) return 'wt-col--lfo'
  if (s.includes('macro')) return 'wt-col--macro'
  if (s.includes('poly') || s.includes('vel') || s.includes('mod') || s.includes('pitch') || s.includes('ribbon') || s.includes('after')) {
    return 'wt-col--expr'
  }
  return 'wt-col--misc'
}

function HardwiredCell({
  route,
  value,
  dimmed,
}: {
  route: HardwiredRoute
  value: number
  dimmed: boolean
}) {
  const set = useEditor((s) => s.set)
  const { beginGesture, endGesture } = useGesture()
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null)
  const norm = hardwiredNorm(route, value)
  const pct = Math.min(100, Math.abs(norm) * 100)
  const isPos = norm >= 0
  const isZero = value === route.center
  const short = formatHardwiredShort(route, value)
  const title = `${hardwiredRouteTitle(route, value)} · drag vertically to edit (Shift = fine), double-click = 0`

  return (
    <div
      className={`wt-cell wt-cell--active wt-cell--hardwired ${isPos ? 'is-pos' : 'is-neg'} ${isZero ? 'is-zero' : ''} ${dimmed ? 'wt-cell--hw-dim' : ''}`}
      tabIndex={0}
      aria-label={`Hardwired ${route.sourceLabel} to ${route.targetLabel}: ${short}`}
      title={title}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        beginGesture()
        dragRef.current = { startY: e.clientY, startVal: value }
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return
        const sens = e.shiftKey ? 1.2 : 5.0
        const px = (dragRef.current.startY - e.clientY) / getUiScale()
        const next = e.shiftKey
          ? Math.round(dragRef.current.startVal + px * sens)
          : snapToCenter(dragRef.current.startVal, px, sens, route.center)
        set(route.key, Math.max(route.min, Math.min(route.max, next)))
      }}
      onPointerUp={() => {
        if (!dragRef.current) return
        dragRef.current = null
        endGesture()
      }}
      onPointerCancel={() => {
        if (!dragRef.current) return
        dragRef.current = null
        endGesture()
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        set(route.key, route.center)
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className="wt-cell__bar wt-cell__bar--hw"
        style={{
          width: `${pct * 0.5}%`,
          left: isPos ? '50%' : `${50 - pct * 0.5}%`,
        }}
      />
      <span className="wt-cell__val wt-cell__val--hw">{short}</span>
      <span className="wt-cell__hw-mark">HW</span>
      {route.velEnv && <span className="wt-cell__hw-tag">Vel→Env</span>}
    </div>
  )
}

function MatrixCell({
  slot,
  targetIdx,
  sourceIdx,
  depth,
  muted,
  traceRole,
  dimmed,
  hardwired,
  hardwiredValue,
  onHoverSlot,
  onCreate,
  onChangeDepth,
  onToggleMute,
  onClear,
}: {
  slot: number | null
  targetIdx: number
  sourceIdx: number
  depth: number
  muted: boolean
  traceRole: TraceRole
  dimmed: boolean
  hardwired?: HardwiredRoute
  hardwiredValue?: number
  onHoverSlot: (slot: number | null) => void
  onCreate: (target: number, source: number) => void
  onChangeDepth: (slot: number, depth: number) => void
  onToggleMute: (slot: number, currentDepth: number) => void
  onClear: (slot: number) => void
}) {
  const depthDef = useMemo(() => param(`modmatrix${slot ?? 1}depth`), [slot])
  const { beginGesture, endGesture } = useGesture()
  const dragRef = useRef<{ startY: number; startVal: number; slot: number } | null>(null)
  const hwDrag = useRef<{ startY: number; startVal: number; key: string } | null>(null)
  const modDrag = useRef<{ y: number; start: number; key: string; max: number } | null>(null)
  const cellRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<number | null>(null)
  const dotHover = useRef(false)
  const [tip, setTip] = useState<{ left: number; top: number; placement: 'above' | 'below' } | null>(null)
  const set = useEditor((s) => s.set)
  const patch = useEditor((s) => s.sync?.patch)
  const openMenu = useEditor((s) => s.openMenu)

  // A route's own depth can itself be modulated (by another matrix route or a Macro).
  const depthKey = `modmatrix${slot ?? 0}depth`
  const mods = useModulations().get(depthKey)
  const motionState = useMotionState()
  const hasMods = !!mods?.length
  const rawLiveDelta = useSyncExternalStore(
    hasMods ? subscribeLiveMod : noopSubscribe,
    hasMods ? () => getLiveDelta(depthKey) : zeroSnapshot,
  )
  const liveDelta = isMotionActive(motionState, 'matrixLive') ? rawLiveDelta : 0

  const MOD_TIP_WIDTH = 248
  const clearClose = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }
  const hideTip = () => {
    clearClose()
    setTip(null)
  }
  const scheduleHide = () => {
    if (closeTimer.current !== null) return
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null
      if (isDepthDragActive()) return
      setTip(null)
    }, 200)
  }
  const placeTip = () => {
    const el = cellRef.current
    if (!el || !hasMods) return
    const r = toUiRect(el.getBoundingClientRect())
    const vp = uiViewport()
    const estH = 24 + Math.max(1, mods?.length ?? 0) * 24
    const left = Math.max(6, Math.min(r.left + r.width / 2 - MOD_TIP_WIDTH / 2, vp.width - MOD_TIP_WIDTH - 6))
    let top = r.top - estH - 8
    let placement: 'above' | 'below' = 'above'
    if (top < 6) {
      top = Math.min(vp.height - estH - 6, r.bottom + 8)
      placement = 'below'
    }
    setTip({ left, top, placement })
  }
  useEffect(() => () => clearClose(), [])
  useEffect(() => {
    if (!hasMods) hideTip()
  }, [hasMods])
  useEffect(() => {
    if (!tip) return
    const close = () => hideTip()
    const away = (e: PointerEvent) => {
      if (cellRef.current?.contains(e.target as Node)) return
      close()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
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

  if (slot === null) {
    return (
      <button
        type="button"
        className="wt-cell wt-cell--empty"
        title="Click to assign a free mod matrix slot here"
        onClick={() => onCreate(targetIdx, sourceIdx)}
      >
        <span className="wt-cell__plus">+</span>
      </button>
    )
  }

  const norm = (depth - CENTER_DEPTH) / CENTER_DEPTH // -1..+1
  const pct = Math.min(100, Math.abs(norm) * 100)
  const isPos = norm >= 0
  const label = formatValue(depthDef, depth)

  // Live value of this route's depth (base depth + what modulates it): drawn in the cell
  // background; the number above stays the route's own (base) depth.
  const depthRange = depthDef.max - depthDef.min || 1
  const liveRaw = Math.max(depthDef.min, Math.min(depthDef.max, depth + liveDelta * depthRange))
  const liveNorm = (liveRaw - CENTER_DEPTH) / CENTER_DEPTH
  const livePct = Math.min(100, Math.abs(liveNorm) * 100)
  const livePos = liveNorm >= 0
  const showLive = hasMods && Math.abs(liveDelta) > 0.0009
  const liveLabel = formatValue(depthDef, Math.round(liveRaw))

  // One corner ring per modulating layer (matrix top-left in cyan, macro top-right in violet),
  // exactly like the rings on a modulated dial: drag vertically to change that depth, double-click to zero.
  const layerOf = (kind: 'matrix' | 'macro') => {
    const m = mods?.find((x) => x.kind === kind)
    if (!m || !patch) return null
    const key = m.kind === 'matrix' ? `modmatrix${m.route}depth` : `macro${m.macro}depth${m.slot}`
    const d = param(key)
    const val = patch.get(key)
    const ctr = (d.min + d.max) * 0.5
    const n = Math.max(-1, Math.min(1, (val - ctr) / ((d.max - d.min) * 0.5 || 1)))
    const tag = modulationLabel(m)
    return { key, d, val, ctr, n, tag }
  }
  const matrixMod = layerOf('matrix')
  const macroMod = layerOf('macro')
  const ringProps = (L: NonNullable<ReturnType<typeof layerOf>>) => ({
    title: `${L.tag} depth: ${formatValue(L.d, L.val)} (drag to adjust, double-click to zero)`,
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      beginGesture()
      modDrag.current = { y: e.clientY, start: L.val, key: L.key, max: L.d.max }
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      if (!modDrag.current) return
      const sens = (modDrag.current.max / 160) * (e.shiftKey ? 0.15 : 1)
      const px = (modDrag.current.y - e.clientY) / getUiScale()
      const next = e.shiftKey
        ? Math.round(modDrag.current.start + px * sens)
        : snapToCenter(modDrag.current.start, px, sens, Math.round(modDrag.current.max * 0.5))
      set(modDrag.current.key, Math.max(0, Math.min(modDrag.current.max, next)))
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
      set(L.key, Math.round(L.ctr))
    },
  })

  const traceCls =
    traceRole === 'upstream'
      ? 'wt-cell--trace-up'
      : traceRole === 'downstream'
        ? 'wt-cell--trace-down'
        : traceRole === 'self'
          ? 'wt-cell--trace-self'
          : dimmed
            ? 'wt-cell--dim'
            : ''
  const hwValue = hardwired ? (hardwiredValue ?? patch?.get(hardwired.key) ?? hardwired.center) : null
  const hwShort = hardwired && hwValue !== null ? formatHardwiredShort(hardwired, hwValue) : ''
  const hwTitle = hardwired && hwValue !== null ? hardwiredRouteTitle(hardwired, hwValue) : ''
  const cellTitle = hardwired
    ? `Slot ${slot}: ${label} — drag vertically to edit depth (Shift = fine), double-click to reset to 0, right-click for modulation · ${hwTitle} (drag the HW badge to adjust hardwired, double-click it to reset to 0)`
    : `Slot ${slot}: ${label} — drag vertically to edit depth (Shift = fine), double-click to reset to 0, right-click for modulation`

  return (
    <div
      ref={cellRef}
      className={`wt-cell wt-cell--active ${isPos ? 'wt-cell--pos' : 'wt-cell--neg'} ${hasMods ? 'wt-cell--modulated' : ''} ${showLive ? 'wt-cell--live' : ''} ${muted ? 'wt-cell--muted' : ''} ${traceCls}`}
      tabIndex={0}
      aria-label={`Mod Matrix slot ${slot}: ${label}${hardwired ? `; ${hwTitle}` : ''}`}
      title={cellTitle}
      onMouseEnter={() => onHoverSlot(slot)}
      onMouseLeave={() => onHoverSlot(null)}
      onContextMenu={(e) => {
        // Same modulation menu as the knobs on the overview: who modulates this route's depth
        // (click an entry to jump to it), or add another route / macro onto it.
        e.preventDefault()
        hideTip()
        const pt = toUiPoint(e.clientX, e.clientY)
        openMenu(depthKey, pt.x, pt.y)
      }}
      onPointerOver={(e) => {
        if (e.pointerType === 'touch' || !hasMods) return
        if ((e.target as Element).closest('.wt-mod-rings, .wt-mod-ring')) {
          dotHover.current = true
          clearClose()
          if (!tip) placeTip()
        }
      }}
      onPointerOut={(e) => {
        if (!(e.target as Element).closest('.wt-mod-rings, .wt-mod-ring')) return
        const next = e.relatedTarget
        if (next instanceof Element && next.closest('.wt-mod-rings, .wt-mod-ring, .mod-tip')) return
        dotHover.current = false
        if (isDepthDragActive()) return
        if (tip) scheduleHide()
      }}
      onPointerLeave={() => {
        dotHover.current = false
        if (isDepthDragActive()) return
        if (tip) scheduleHide()
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        if ((e.target as HTMLElement).closest('.mod-tip')) return
        hideTip()
        if ((e.target as HTMLElement).closest('.wt-cell__clear, .wt-cell__mute, .wt-mod-ring, .wt-cell__hw-badge')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        beginGesture()
        dragRef.current = { startY: e.clientY, startVal: depth, slot }
      }}
      onPointerMove={(e) => {
        if (!dragRef.current) return
        const sens = e.shiftKey ? 1.2 : 5.0
        const px = (dragRef.current.startY - e.clientY) / getUiScale()
        const next = Math.max(
          0,
          Math.min(
            1024,
            e.shiftKey
              ? Math.round(dragRef.current.startVal + px * sens)
              : snapToCenter(dragRef.current.startVal, px, sens, CENTER_DEPTH),
          ),
        )
        onChangeDepth(dragRef.current.slot, next)
      }}
      onPointerUp={() => {
        if (!dragRef.current) return
        dragRef.current = null
        endGesture()
      }}
      onPointerCancel={() => {
        if (!dragRef.current) return
        dragRef.current = null
        endGesture()
      }}
      onDoubleClick={() => onChangeDepth(slot, CENTER_DEPTH)}
    >
      <div
        className={`wt-cell__bar ${isPos ? 'wt-cell__bar--pos' : 'wt-cell__bar--neg'}`}
        style={{
          width: `${pct * 0.5}%`,
          left: isPos ? '50%' : `${50 - pct * 0.5}%`,
        }}
      />
      {showLive && (
        <div
          className="wt-cell__live"
          style={{
            width: `${livePct * 0.5}%`,
            left: livePos ? '50%' : `${50 - livePct * 0.5}%`,
          }}
        />
      )}
      <span className="wt-cell__val">{label}</span>
      <span className="wt-cell__slot">#{slot}</span>
      {showLive && <span className="wt-cell__live-val">→ {liveLabel}</span>}
      {(macroMod || matrixMod) && (
        <div className="wt-mod-rings">
          {macroMod && (
            <div className={`wt-mod-ring wt-mod-ring--macro ${macroMod.n < 0 ? 'is-neg' : ''}${showLive ? ' is-live' : ''}`} {...ringProps(macroMod)} />
          )}
          {matrixMod && (
            <div className={`wt-mod-ring wt-mod-ring--matrix ${matrixMod.n < 0 ? 'is-neg' : ''}${showLive ? ' is-live' : ''}`} {...ringProps(matrixMod)} />
          )}
        </div>
      )}
      {tip && (
        <ModulationTooltip
          paramKey={depthKey}
          left={tip.left}
          top={tip.top}
          width={MOD_TIP_WIDTH}
          placement={tip.placement}
          onSelect={hideTip}
          onPointerEnter={clearClose}
          onPointerLeave={(e) => {
            const next = e.relatedTarget
            if (next instanceof Element && next.closest('.wt-mod-rings, .wt-mod-ring')) return
            scheduleHide()
          }}
          onRowDragEnd={() => {
            if (!dotHover.current && tip) scheduleHide()
          }}
        />
      )}
      {hardwired && hwValue !== null && (
        <span
          className={`wt-cell__hw-badge${hwValue === hardwired.center ? ' is-zero' : ''}`}
          title={`${hwTitle} — drag to adjust hardwired (Shift = fine), double-click = 0; does not change Matrix slot ${slot}`}
          aria-label={`Hardwired ${hardwired.sourceLabel} to ${hardwired.targetLabel}: ${hwShort}`}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
            beginGesture()
            hwDrag.current = { startY: e.clientY, startVal: hwValue, key: hardwired.key }
          }}
          onPointerMove={(e) => {
            const d = hwDrag.current
            if (!d) return
            e.stopPropagation()
            const sens = e.shiftKey ? 1.2 : 5.0
            const px = (d.startY - e.clientY) / getUiScale()
            const next = e.shiftKey
              ? Math.round(d.startVal + px * sens)
              : snapToCenter(d.startVal, px, sens, hardwired.center)
            set(hardwired.key, Math.max(hardwired.min, Math.min(hardwired.max, next)))
          }}
          onPointerUp={(e) => {
            if (!hwDrag.current) return
            e.stopPropagation()
            hwDrag.current = null
            endGesture()
          }}
          onPointerCancel={(e) => {
            if (!hwDrag.current) return
            e.stopPropagation()
            hwDrag.current = null
            endGesture()
          }}
          onDoubleClick={(e) => {
            e.stopPropagation()
            set(hardwired.key, hardwired.center)
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          HW {hwShort}
        </span>
      )}
      <button
        type="button"
        className={`wt-cell__mute${muted ? ' is-muted' : ''}`}
        title={muted ? `Unmute slot ${slot} (restore depth)` : `Mute slot ${slot} (temporary 0)`}
        onClick={(e) => {
          e.stopPropagation()
          onToggleMute(slot, depth)
        }}
      >
        M
      </button>
      <button
        type="button"
        className="wt-cell__clear"
        title={`Clear slot ${slot}`}
        onClick={(e) => {
          e.stopPropagation()
          onClear(slot)
        }}
      >
        ×
      </button>
    </div>
  )
}

function ActiveRouteItem({
  slot,
  srcLbl,
  tgtLbl,
  depth,
  depthDef,
  muted,
  selected,
  traceRole,
  onHoverSlot,
  onSelect,
  onSelectAndLocate,
  onChangeDepth,
  onToggleMute,
  onClear,
}: {
  slot: number
  srcLbl: string
  tgtLbl: string
  depth: number
  depthDef: ParamDef
  muted: boolean
  selected: boolean
  traceRole: TraceRole
  onHoverSlot: (slot: number | null) => void
  onSelect: (slot: number) => void
  onSelectAndLocate: (slot: number) => void
  onChangeDepth: (slot: number, depth: number) => void
  onToggleMute: (slot: number, currentDepth: number) => void
  onClear: (slot: number) => void
}) {
  const { beginGesture, endGesture } = useGesture()
  const [dragging, setDragging] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startVal: number
    moved: boolean
    gestureStarted: boolean
  } | null>(null)
  const suppressClickRef = useRef(false)
  const cancelledRef = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  useEffect(() => {
    return () => {
      if (dragRef.current?.gestureStarted) {
        dragRef.current = null
        endGesture()
      }
    }
  }, [endGesture])

  const depthText = muted ? '0.0' : formatValue(depthDef, depth)
  const isPos = depth >= CENTER_DEPTH

  const openEditor = (e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (dragRef.current?.gestureStarted) {
      endGesture()
    }
    dragRef.current = null
    setDragging(false)
    cancelledRef.current = false
    setDraft(depthText)
    setEditing(true)
    onSelect(slot)
  }

  const commitEdit = () => {
    if (cancelledRef.current) {
      cancelledRef.current = false
      setEditing(false)
      return
    }
    const raw = parseDisplayValue(depthDef, draft, depth)
    if (raw !== null) {
      onChangeDepth(slot, Math.max(0, Math.min(1024, raw)))
    }
    setEditing(false)
  }

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || d.pointerId !== e.pointerId) return
    const wasMoved = d.moved
    const gestureStarted = d.gestureStarted
    dragRef.current = null
    if (gestureStarted) {
      endGesture()
      setDragging(false)
    }
    if (wasMoved) {
      suppressClickRef.current = true
    }
  }

  const cls = [
    'wt-route-item',
    muted ? 'is-muted' : '',
    selected ? 'is-selected' : '',
    dragging ? 'is-dragging' : '',
    traceRole === 'self'
      ? 'is-hovered'
      : traceRole === 'upstream'
        ? 'is-trace-up'
        : traceRole === 'downstream'
          ? 'is-trace-down'
          : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={cls}
      data-route-slot={slot}
      title={`#${slot}: ${srcLbl} → ${tgtLbl} (${depthText}) — click to locate, drag vertically to adjust depth (Shift = fine), double-click value to type`}
      onMouseEnter={() => onHoverSlot(slot)}
      onMouseLeave={() => onHoverSlot(null)}
      onPointerDown={(e) => {
        if (e.button !== 0 || editing) return
        if ((e.target as HTMLElement).closest('.wt-route-item__btn, .wt-route-item__input')) return
        dragRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          startVal: muted ? CENTER_DEPTH : depth,
          moved: false,
          gestureStarted: false,
        }
      }}
      onPointerMove={(e) => {
        const d = dragRef.current
        if (!d || d.pointerId !== e.pointerId) return
        if ((e.buttons & 1) === 0) {
          finishDrag(e)
          return
        }
        if (!d.moved) {
          if (Math.abs(e.clientX - d.startX) < 3 && Math.abs(e.clientY - d.startY) < 3) return
          d.moved = true
          d.gestureStarted = true
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            // capture may fail on synthetic pointer events
          }
          beginGesture()
          setDragging(true)
          onSelect(slot)
        }
        const sens = e.shiftKey ? 1.2 : 5.0
        const px = (d.startY - e.clientY) / getUiScale()
        const next = Math.max(
          0,
          Math.min(
            1024,
            e.shiftKey
              ? Math.round(d.startVal + px * sens)
              : snapToCenter(d.startVal, px, sens, CENTER_DEPTH),
          ),
        )
        onChangeDepth(slot, next)
      }}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={(e) => {
        if (editing) return
        if ((e.target as HTMLElement).closest('.wt-route-item__btn, .wt-route-item__input')) return
        if (suppressClickRef.current) {
          suppressClickRef.current = false
          return
        }
        onSelectAndLocate(slot)
      }}
    >
      <span className="wt-route-item__slot">#{slot}</span>
      <span className="wt-route-item__path">
        <span className="wt-route-item__src">{srcLbl}</span>
        <span className="wt-route-item__sep">→</span>
        <span className="wt-route-item__tgt">{tgtLbl}</span>
      </span>
      {editing ? (
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          className="wt-route-item__input"
          aria-label={`Depth for slot ${slot}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') {
              e.preventDefault()
              commitEdit()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              cancelledRef.current = true
              setEditing(false)
            }
          }}
          onBlur={commitEdit}
        />
      ) : (
        <span
          className={`wt-route-item__depth ${isPos ? 'is-pos' : 'is-neg'}${muted ? ' is-muted' : ''}`}
          title="Double-click value to type depth (-128.0 to 128.0)"
          onDoubleClick={openEditor}
        >
          {depthText}
        </span>
      )}
      <button
        type="button"
        className={`wt-route-item__btn wt-route-item__mute${muted ? ' is-muted' : ''}`}
        title={muted ? `Unmute slot ${slot} (restore depth)` : `Mute slot ${slot} (temporary 0)`}
        aria-label={muted ? `Unmute slot ${slot}` : `Mute slot ${slot}`}
        onClick={(e) => {
          e.stopPropagation()
          onToggleMute(slot, depth)
        }}
      >
        M
      </button>
      <button
        type="button"
        className="wt-route-item__btn wt-route-item__clear"
        title={`Clear slot ${slot}`}
        aria-label={`Clear slot ${slot}`}
        onClick={(e) => {
          e.stopPropagation()
          onClear(slot)
        }}
      >
        ×
      </button>
    </div>
  )
}

export function ModMatrixView() {
  useEditor((s) => s.sync?.revision)
  const patch = useEditor((s) => s.sync?.patch ?? null)
  const set = useEditor((s) => s.set)
  const grouped = useEditor((s) => s.grouped)
  const clearRoute = useEditor((s) => s.clearRoute)

  const [showList, setShowList] = useState(false)
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null)
  const [selectedRouteSlot, setSelectedRouteSlot] = useState<number | null>(null)
  const [mutedDepths, setMutedDepths] = useState<Record<number, number>>({})
  const [addTarget, setAddTarget] = useState(1)
  const [addSource, setAddSource] = useState(1)
  const [pinnedSources, setPinnedSources] = useState<number[]>(() => loadPinned().sources)
  const [pinnedTargets, setPinnedTargets] = useState<number[]>(() => loadPinned().targets)
  const [showHardwired, setShowHardwired] = useState<boolean>(() => loadShowHardwired())
  const [showRail, setShowRail] = useState<boolean>(() => loadShowRail())
  const [gridClientWidth, setGridClientWidth] = useState(0)
  const [headerMenu, setHeaderMenu] = useState<HeaderMenuState | null>(null)
  const [pick, setPick] = useState<PickState | null>(null)
  const dismissPick = useCallback(() => setPick(null), [])
  const headerMenuRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const depthDef = useMemo(() => param('modmatrix1depth'), [])

  useEffect(() => {
    try {
      localStorage.setItem(PIN_KEY, JSON.stringify({ sources: pinnedSources, targets: pinnedTargets }))
    } catch {
      // view preference only
    }
  }, [pinnedSources, pinnedTargets])

  useEffect(() => {
    try {
      localStorage.setItem(HARDWIRED_VISIBLE_KEY, showHardwired ? '1' : '0')
    } catch {
      // view preference only
    }
  }, [showHardwired])

  useEffect(() => {
    try {
      localStorage.setItem(RAIL_VISIBLE_KEY, showRail ? '1' : '0')
    } catch {
      // view preference only
    }
  }, [showRail])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => {
      const next = el.clientWidth
      setGridClientWidth((prev) => (prev === next ? prev : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [showRail, showHardwired, !!patch])

  useEffect(() => {
    if (!headerMenu) return
    const away = (e: PointerEvent) => {
      if (!headerMenuRef.current?.contains(e.target as Node)) setHeaderMenu(null)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHeaderMenu(null)
    }
    const dismiss = () => setHeaderMenu(null)
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [headerMenu])

  const reveal = useEditor((s) => s.reveal)
  const highlightRoute = reveal?.module === 'modmatrix' ? Number(reveal.rowKey.match(/^modmatrix(\d+)/)?.[1] ?? 0) : 0
  const highlightTarget = highlightRoute && patch ? patch.get(`modmatrix${highlightRoute}modtarget`) : 0
  const highlightSource = highlightRoute && patch ? patch.get(`modmatrix${highlightRoute}modsource`) : 0
  const hitRef = useRef<HTMLTableRowElement>(null)

  // Scroll the jumped-to route into view whenever a badge / context menu asks for it.
  useEffect(() => {
    if (highlightRoute) hitRef.current?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
  }, [highlightRoute, reveal?.nonce])

  const srcDef = useMemo(() => param('modmatrix1modsource'), [])
  const tgtDef = useMemo(() => param('modmatrix1modtarget'), [])
  const srcChoices = useMemo(() => choicesOf(srcDef), [srcDef])
  const tgtChoices = useMemo(() => choicesOf(tgtDef), [tgtDef])
  const srcLabelMap = useMemo(() => new Map(srcChoices), [srcChoices])
  const tgtLabelMap = useMemo(() => new Map(tgtChoices), [tgtChoices])

  if (!patch) return null

  // Gather all 32 slots
  const slots = Array.from({ length: SLOT_COUNT }, (_, i) => {
    const n = i + 1
    const src = patch.get(`modmatrix${n}modsource`)
    const tgt = patch.get(`modmatrix${n}modtarget`)
    const depth = patch.get(`modmatrix${n}depth`)
    return { n, src, tgt, depth, active: src > 0 && tgt > 0 }
  })

  const activeSlots = slots.filter((s) => s.active)
  const freeSlot = slots.find((s) => !s.active)?.n ?? null

  // Unique Targets (rows) & Sources (cols): active routes, then pinned placeholders.
  const activeTargetIds: number[] = []
  const activeSourceIds: number[] = []
  const pushUnique = (arr: number[], v: number) => {
    if (v > 0 && !arr.includes(v)) arr.push(v)
  }

  for (const s of activeSlots) {
    pushUnique(activeTargetIds, s.tgt)
    pushUnique(activeSourceIds, s.src)
  }
  const activeTargetSet = new Set(activeTargetIds)
  const activeSourceSet = new Set(activeSourceIds)
  const pinnedTargetSet = new Set(pinnedTargets)
  const pinnedSourceSet = new Set(pinnedSources)
  const hardwiredTargetIds: number[] = []
  const hardwiredSourceIds: number[] = []
  const hardwiredMap = new Map<string, HardwiredRoute>()
  if (showHardwired) {
    for (const route of HARDWIRED_ROUTES) {
      pushUnique(hardwiredTargetIds, route.targetId)
      pushUnique(hardwiredSourceIds, route.sourceId)
      hardwiredMap.set(`${route.targetId}:${route.sourceId}`, route)
    }
  }
  const hardwiredTargetSet = new Set(hardwiredTargetIds)
  const hardwiredSourceSet = new Set(hardwiredSourceIds)
  // Active Matrix routes first, then hardwired columns/rows, then pinned placeholders.
  const targetIds = mergeIds(mergeIds(activeTargetIds, hardwiredTargetIds), pinnedTargets)
  const sourceIds = mergeIds(mergeIds(activeSourceIds, hardwiredSourceIds), pinnedSources)
  const matrixEmpty = targetIds.length === 0 && sourceIds.length === 0
  const sourceCount = sourceIds.length
  const availGridW = gridClientWidth > 0
    ? gridClientWidth - MATRIX_SCROLL_PAD_X - MATRIX_ROW_HEAD_W - MATRIX_ADD_COL_W - (sourceCount + 3) * MATRIX_GAP_PX
    : 0
  const colW = sourceCount > 0 && gridClientWidth > 0
    ? Math.min(MATRIX_COL_MAX_W, Math.max(MATRIX_COL_MIN_W, Math.floor(availGridW / sourceCount)))
    : 104
  const tableW = MATRIX_ROW_HEAD_W + sourceCount * colW + MATRIX_ADD_COL_W + (sourceCount + 3) * MATRIX_GAP_PX
  const gridStyle = {
    '--wt-mat-col-w': `${colW}px`,
    '--wt-mat-table-w': `${tableW}px`,
  } as React.CSSProperties

  const scrollToSlot = (slotNum: number) => {
    const scrollEl = scrollRef.current
    if (!scrollEl) return
    const td = scrollEl.querySelector<HTMLElement>(`td[data-slot="${slotNum}"]`)
    if (!td) return
    const scale = getUiScale() || 1
    const sRect = scrollEl.getBoundingClientRect()
    const cRect = td.getBoundingClientRect()
    const padLeft = (MATRIX_ROW_HEAD_W + 16) * scale
    const padTop = 48 * scale
    const padEdge = 12 * scale
    const deltaX = cRect.left < sRect.left + padLeft
      ? (cRect.left - (sRect.left + padLeft)) / scale
      : cRect.right > sRect.right - padEdge
        ? (cRect.right - (sRect.right - padEdge)) / scale
        : 0
    const deltaY = cRect.top < sRect.top + padTop
      ? (cRect.top - (sRect.top + padTop)) / scale
      : cRect.bottom > sRect.bottom - padEdge
        ? (cRect.bottom - (sRect.bottom - padEdge)) / scale
        : 0
    if (Math.abs(deltaX) > 1 || Math.abs(deltaY) > 1) {
      scrollEl.scrollTo({
        left: Math.max(0, scrollEl.scrollLeft + deltaX),
        top: Math.max(0, scrollEl.scrollTop + deltaY),
        behavior: 'smooth',
      })
    }
    setHoveredSlot(slotNum)
  }

  // Lookup map: target -> source -> slot
  const cellMap = new Map<string, { n: number; depth: number }>()
  for (const s of activeSlots) {
    const key = `${s.tgt}:${s.src}`
    if (!cellMap.has(key)) cellMap.set(key, { n: s.n, depth: s.depth })
  }

  const handleCreate = (tgt: number, src: number) => {
    if (freeSlot === null) return
    grouped(`Assign Mod Matrix #${freeSlot}`, () => {
      set(`modmatrix${freeSlot}modsource`, src)
      set(`modmatrix${freeSlot}modtarget`, tgt)
      set(`modmatrix${freeSlot}depth`, CENTER_DEPTH + 160)
    })
  }

  const handleClear = (slot: number) => clearRoute(slot)

  const handleAddForm = () => {
    if (freeSlot === null || addTarget <= 0 || addSource <= 0) return
    handleCreate(addTarget, addSource)
  }

  const slotsWithSource = (id: number) => activeSlots.filter((s) => s.src === id)
  const slotsWithTarget = (id: number) => activeSlots.filter((s) => s.tgt === id)

  // Trace upstream (routes modulating this slot's depth) & downstream (slot targeted by this route).
  const { traceUpstream, traceDownstream } = useMemo(() => {
    const upstream = new Set<number>()
    const downstream = new Set<number>()
    if (hoveredSlot === null) return { traceUpstream: upstream, traceDownstream: downstream }

    const bySlot = new Map(activeSlots.map((s) => [s.n, s]))
    // Upstream BFS: any active route targeting "Matrix X Depth"
    const upQueue = [hoveredSlot]
    while (upQueue.length) {
      const cur = upQueue.shift()!
      for (const s of activeSlots) {
        if (targetToMatrixSlot(s.tgt) === cur && s.n !== hoveredSlot && !upstream.has(s.n)) {
          upstream.add(s.n)
          upQueue.push(s.n)
        }
      }
    }
    // Downstream BFS: follow target -> Matrix Y Depth
    const downQueue = [hoveredSlot]
    while (downQueue.length) {
      const cur = downQueue.shift()!
      const route = bySlot.get(cur)
      if (!route) continue
      const nextSlot = targetToMatrixSlot(route.tgt)
      if (nextSlot !== null && bySlot.has(nextSlot) && nextSlot !== hoveredSlot && !downstream.has(nextSlot)) {
        downstream.add(nextSlot)
        downQueue.push(nextSlot)
      }
    }
    return { traceUpstream: upstream, traceDownstream: downstream }
  }, [hoveredSlot, activeSlots])
  const traceActive = hoveredSlot !== null && (traceUpstream.size > 0 || traceDownstream.size > 0)

  const handleToggleMute = (slot: number, currentDepth: number) => {
    if (slot in mutedDepths) {
      const restore = mutedDepths[slot]
      setMutedDepths((prev) => {
        const next = { ...prev }
        delete next[slot]
        return next
      })
      set(`modmatrix${slot}depth`, restore)
    } else {
      setMutedDepths((prev) => ({ ...prev, [slot]: currentDepth }))
      set(`modmatrix${slot}depth`, CENTER_DEPTH)
    }
  }

  const hasGaps = activeSlots.some((s, idx) => s.n !== idx + 1)

  const handleCompact = () => {
    if (!hasGaps || !patch) return
    const remap = new Map<number, number>()
    activeSlots.forEach((s, idx) => remap.set(s.n, idx + 1))

    // Capture full remapped routes before clearing/rewriting.
    const packed = activeSlots.map((s, idx) => {
      const oldTargetSlot = targetToMatrixSlot(s.tgt)
      const newTargetSlot = oldTargetSlot !== null ? remap.get(oldTargetSlot) : undefined
      const remappedTgt =
        newTargetSlot !== undefined ? (MATRIX_SLOT_TO_TARGET.get(newTargetSlot) ?? s.tgt) : s.tgt
      return {
        n: idx + 1,
        src: s.src,
        tgt: remappedTgt,
        depth: s.depth,
      }
    })

    grouped('Compact Mod Matrix', () => {
      for (const r of packed) {
        set(`modmatrix${r.n}modsource`, r.src)
        set(`modmatrix${r.n}modtarget`, r.tgt)
        set(`modmatrix${r.n}depth`, r.depth)
      }
      for (let i = packed.length + 1; i <= SLOT_COUNT; i++) {
        set(`modmatrix${i}modsource`, 0)
        set(`modmatrix${i}modtarget`, 0)
        set(`modmatrix${i}depth`, CENTER_DEPTH)
      }
    })
    setMutedDepths({})
    setHoveredSlot(null)
    setSelectedRouteSlot(null)
  }

  // Pinning placeholders is view-only (no patch edits, no undo).
  const pinId = (kind: 'source' | 'target', id: number) => {
    if (id <= 0) return
    if (kind === 'source') setPinnedSources((list) => (list.includes(id) ? list : [...list, id]))
    else setPinnedTargets((list) => (list.includes(id) ? list : [...list, id]))
  }

  const replaceSource = (oldId: number, newId: number) => {
    if (newId <= 0 || newId === oldId) return
    const affected = slotsWithSource(oldId)
    if (affected.length > 0) {
      grouped('Replace Mod Matrix source', () => {
        for (const s of affected) set(`modmatrix${s.n}modsource`, newId)
      })
    }
    // Keep a pinned entry in step if the old value was pinned (a no-op otherwise).
    setPinnedSources((list) => replaceId(list, oldId, newId))
  }

  const replaceTarget = (oldId: number, newId: number) => {
    if (newId <= 0 || newId === oldId) return
    const affected = slotsWithTarget(oldId)
    if (affected.length > 0) {
      grouped('Replace Mod Matrix target', () => {
        for (const s of affected) set(`modmatrix${s.n}modtarget`, newId)
      })
    }
    setPinnedTargets((list) => replaceId(list, oldId, newId))
  }

  const deleteSource = (id: number) => {
    const affected = slotsWithSource(id)
    if (affected.length > 0) {
      grouped('Clear Mod Matrix column', () => {
        for (const s of affected) {
          set(`modmatrix${s.n}modsource`, 0)
          set(`modmatrix${s.n}modtarget`, 0)
          set(`modmatrix${s.n}depth`, CENTER_DEPTH)
        }
      })
    }
    setPinnedSources((list) => list.filter((v) => v !== id))
  }

  const deleteTarget = (id: number) => {
    const affected = slotsWithTarget(id)
    if (affected.length > 0) {
      grouped('Clear Mod Matrix row', () => {
        for (const s of affected) {
          set(`modmatrix${s.n}modsource`, 0)
          set(`modmatrix${s.n}modtarget`, 0)
          set(`modmatrix${s.n}depth`, CENTER_DEPTH)
        }
      })
    }
    setPinnedTargets((list) => list.filter((v) => v !== id))
  }

  const openPinPicker = (kind: 'source' | 'target', e: React.MouseEvent<HTMLButtonElement>) => {
    const r = toUiRect(e.currentTarget.getBoundingClientRect())
    setHeaderMenu(null)
    setPick({ kind, mode: 'pin', at: { x: r.left, y: r.bottom } })
  }

  const handlePick = (newId: number) => {
    const p = pick
    setPick(null)
    if (!p || newId <= 0) return
    if (p.mode === 'pin') {
      pinId(p.kind, newId)
      return
    }
    if (p.oldId === undefined || newId === p.oldId) return
    if (p.kind === 'source') replaceSource(p.oldId, newId)
    else replaceTarget(p.oldId, newId)
  }

  const headerMenuInfo = (() => {
    if (!headerMenu) return null
    const { kind, id } = headerMenu
    const affected = kind === 'source' ? slotsWithSource(id) : slotsWithTarget(id)
    const active = affected.length > 0
    const label = kind === 'source' ? (srcLabelMap.get(id) ?? `Src ${id}`) : (tgtLabelMap.get(id) ?? `Target ${id}`)
    return { kind, id, count: affected.length, active, label }
  })()

  const openHeaderReplace = () => {
    if (!headerMenu) return
    setPick({ kind: headerMenu.kind, mode: 'replace', oldId: headerMenu.id, at: { x: headerMenu.x, y: headerMenu.y } })
    setHeaderMenu(null)
  }

  const deleteHeader = () => {
    if (!headerMenu) return
    if (headerMenu.kind === 'source') deleteSource(headerMenu.id)
    else deleteTarget(headerMenu.id)
    setHeaderMenu(null)
  }

  const vp = uiViewport()
  const menuLeft = headerMenu ? Math.min(headerMenu.x, Math.max(8, vp.width - 280)) : 0
  const menuTop = headerMenu ? Math.min(headerMenu.y, Math.max(8, vp.height - 130)) : 0

  return (
    <div className="wt-wrap wt-wrap--matrix">
      <div className="wt-toolbar wt-toolbar--matrix">
        <div className="wt-stats">
          <span className="wt-badge" title={freeSlot ? `Next free: #${freeSlot}` : 'All 32 slots in use'}>
            {activeSlots.length} / {SLOT_COUNT} Active
          </span>
          <button
            type="button"
            className={`wt-hw-toggle${showHardwired ? ' is-on' : ''}`}
            aria-pressed={showHardwired}
            title="Show/hide 10 module hardwired routes (Filter 1/2 & Amp)"
            onClick={() => setShowHardwired((v) => !v)}
          >
            <span className="wt-hw-toggle__dot" aria-hidden="true" />
            Hardwired
          </button>
        </div>

        <div className="wt-add">
          <CategoryPicker
            kind="target"
            choices={tgtChoices}
            value={addTarget}
            onChange={setAddTarget}
            placeholder="Target…"
          />
          <span className="wt-arrow">←</span>
          <CategoryPicker
            kind="source"
            choices={srcChoices}
            value={addSource}
            onChange={setAddSource}
            placeholder="Source…"
          />
          <button
            type="button"
            className="wt-btn wt-btn--accent"
            disabled={freeSlot === null}
            title={freeSlot ? `Add route in next free slot #${freeSlot}` : 'All 32 slots in use'}
            onClick={handleAddForm}
          >
            + Add Route
          </button>
          <button
            type="button"
            className="wt-btn"
            disabled={!hasGaps}
            title="Pack active routes into slots 1..N (automatically updates Matrix N Depth links; one Undo step)"
            onClick={handleCompact}
          >
            Compact
          </button>
          <button
            type="button"
            className="wt-btn"
            aria-pressed={showList}
            onClick={() => setShowList((v) => !v)}
          >
            {showList ? 'Hide 32 Slots' : 'Edit 32 Slots'}
          </button>
          <button
            type="button"
            className={`wt-btn wt-matrix-rail-toggle${showRail ? ' is-on' : ''}`}
            aria-pressed={showRail}
            title="Show/hide Active Routes side panel"
            onClick={() => setShowRail((v) => !v)}
          >
            Routes ({activeSlots.length})
          </button>
        </div>
      </div>

      {/* Main A+B layout: adaptive matrix grid on the left, collapsible Active Routes rail on the right. */}
      <div className={`wt-matrix-layout${showRail ? '' : ' wt-matrix-layout--no-rail'}`}>
        <div className="wt-matrix-main">
          {matrixEmpty ? (
            <div className="wt-matrix-empty">
              <p className="wt-matrix-empty__title">Select a Target and Source, then click Add Route</p>
              <p className="wt-matrix-empty__hint">No routes yet. You can also pin a Source column or Target row, then click + in the grid to assign.</p>
              <div className="wt-matrix-empty__actions">
                <button
                  type="button"
                  className="wt-matrix-pin-btn"
                  title="Pin a source column to the matrix (view only, does not add a route)"
                  aria-label="Pin source column"
                  onClick={(e) => openPinPicker('source', e)}
                >
                  + Pin Source
                </button>
                <button
                  type="button"
                  className="wt-matrix-pin-btn"
                  title="Pin a target row to the matrix (view only, does not add a route)"
                  aria-label="Pin target row"
                  onClick={(e) => openPinPicker('target', e)}
                >
                  + Pin Target
                </button>
              </div>
            </div>
          ) : (
            <div ref={scrollRef} className="wt-grid-scroll wt-grid-scroll--matrix">
              <table className="wt-grid wt-grid--matrix" style={gridStyle}>
                <colgroup>
                  <col style={{ width: `${MATRIX_ROW_HEAD_W}px` }} />
                  {sourceIds.map((srcId) => (
                    <col key={srcId} style={{ width: `${colW}px` }} />
                  ))}
                  <col style={{ width: `${MATRIX_ADD_COL_W}px` }} />
                </colgroup>
                <thead>
            <tr>
              <th className="wt-corner">Target</th>
              {sourceIds.map((srcId) => {
                const lbl = srcLabelMap.get(srcId) ?? hardwiredSourceLabel(srcId) ?? `Src ${srcId}`
                const srcActive = activeSourceSet.has(srcId)
                const srcHardwired = hardwiredSourceSet.has(srcId)
                const srcPinned = pinnedSourceSet.has(srcId)
                const placeholder = !srcActive && !srcHardwired
                const hardwiredHeader = srcHardwired && !srcActive
                const manageable = srcActive || (srcPinned && !srcHardwired)
                const sourceTitle = hardwiredHeader
                  ? `${lbl} — Hardwired module source (not a Matrix slot)`
                  : `${lbl}${placeholder ? ' (placeholder)' : ''}${manageable ? ' — right-click to replace or delete' : ''}`
                return (
                  <th
                    key={srcId}
                    className={`wt-col ${sourceAccentClass(lbl)} ${placeholder ? 'wt-col--placeholder' : ''}${hardwiredHeader ? ' wt-col--hardwired' : ''}`}
                    title={sourceTitle}
                    onContextMenu={(e) => {
                      if (!manageable) {
                        e.preventDefault()
                        e.stopPropagation()
                        return
                      }
                      e.preventDefault()
                      e.stopPropagation()
                      const pt = toUiPoint(e.clientX, e.clientY)
                      setHeaderMenu({ kind: 'source', id: srcId, x: pt.x, y: pt.y })
                    }}
                  >
                    <span className="wt-col__label">{lbl}</span>
                  </th>
                )
              })}
              <th className="wt-col wt-col--add">
                <button
                  type="button"
                  className="wt-add-btn"
                  title="Pin a source column to the matrix (view only, does not add a route)"
                  aria-label="Pin source column"
                  onClick={(e) => openPinPicker('source', e)}
                >
                  +
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {targetIds.map((tgtId) => {
              const tLabel = tgtLabelMap.get(tgtId) ?? `Target ${tgtId}`
              const tgtActive = activeTargetSet.has(tgtId)
              const tgtHardwired = hardwiredTargetSet.has(tgtId)
              const tgtPinned = pinnedTargetSet.has(tgtId)
              const placeholder = !tgtActive && !tgtHardwired
              const hardwiredHeader = tgtHardwired && !tgtActive
              const manageable = tgtActive || (tgtPinned && !tgtHardwired)
              const targetTitle = hardwiredHeader
                ? `${tLabel} — Hardwired module target (not a Matrix slot)`
                : `${tLabel}${placeholder ? ' (placeholder)' : ''}${manageable ? ' — right-click to replace or delete' : ''}`
              return (
                <tr key={tgtId} ref={tgtId === highlightTarget ? hitRef : undefined} className={`${tgtId === highlightTarget ? 'wt-row--highlight' : ''}${placeholder ? ' wt-row--placeholder' : ''}`}>
                  <th
                    className={`wt-row-head ${placeholder ? 'wt-row-head--placeholder' : ''}${hardwiredHeader ? ' wt-row-head--hardwired' : ''}`}
                    title={targetTitle}
                    onContextMenu={(e) => {
                      if (!manageable) {
                        e.preventDefault()
                        e.stopPropagation()
                        return
                      }
                      e.preventDefault()
                      e.stopPropagation()
                      const pt = toUiPoint(e.clientX, e.clientY)
                      setHeaderMenu({ kind: 'target', id: tgtId, x: pt.x, y: pt.y })
                    }}
                  >
                    {tLabel}
                  </th>
                  {sourceIds.map((srcId) => {
                    const hit = cellMap.get(`${tgtId}:${srcId}`)
                    const slotNum = hit?.n ?? null
                    const hardwired = hardwiredMap.get(`${tgtId}:${srcId}`)
                    const hardwiredValue = hardwired ? patch.get(hardwired.key) : undefined
                    const traceRole: TraceRole =
                      slotNum !== null && hoveredSlot !== null
                        ? slotNum === hoveredSlot
                          ? 'self'
                          : traceUpstream.has(slotNum)
                            ? 'upstream'
                            : traceDownstream.has(slotNum)
                              ? 'downstream'
                              : null
                        : null
                    const dimmed = slotNum !== null && traceActive && traceRole === null
                    return (
                      <td
                        key={srcId}
                        data-slot={slotNum ?? undefined}
                        className={`wt-td${tgtId === highlightTarget && srcId === highlightSource ? ' wt-td--highlight' : ''}`}
                      >
                        {slotNum === null && hardwired ? (
                          <HardwiredCell
                            route={hardwired}
                            value={hardwiredValue ?? hardwired.center}
                            dimmed={traceActive}
                          />
                        ) : (
                          <MatrixCell
                            slot={slotNum}
                            targetIdx={tgtId}
                            sourceIdx={srcId}
                            depth={hit?.depth ?? CENTER_DEPTH}
                            muted={slotNum !== null && slotNum in mutedDepths}
                            traceRole={traceRole}
                            dimmed={dimmed}
                            hardwired={hardwired}
                            hardwiredValue={hardwiredValue}
                            onHoverSlot={setHoveredSlot}
                            onCreate={handleCreate}
                            onChangeDepth={(slot, d) => {
                              if (slot in mutedDepths) {
                                setMutedDepths((prev) => {
                                  const next = { ...prev }
                                  delete next[slot]
                                  return next
                                })
                              }
                              set(`modmatrix${slot}depth`, d)
                            }}
                            onToggleMute={handleToggleMute}
                            onClear={(slot) => {
                              if (slot in mutedDepths) {
                                setMutedDepths((prev) => {
                                  const next = { ...prev }
                                  delete next[slot]
                                  return next
                                })
                              }
                              handleClear(slot)
                            }}
                          />
                        )}
                      </td>
                    )
                  })}
                  <td className="wt-td--add" />
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="wt-row-add">
              <th className="wt-row-head wt-row-head--add">
                <button
                  type="button"
                  className="wt-add-btn"
                  title="Pin a target row to the matrix (view only, does not add a route)"
                  aria-label="Pin target row"
                  onClick={(e) => openPinPicker('target', e)}
                >
                  +
                </button>
              </th>
              {sourceIds.map((srcId) => (
                <td key={srcId} className="wt-td--add" />
              ))}
              <td className="wt-td--add" />
            </tr>
            </tfoot>
          </table>
        </div>
      )}
        </div>

        {showRail && (
          <aside className="wt-matrix-rail" aria-label="Active Mod Matrix routes">
            <div className="wt-matrix-rail__head">
              <span className="wt-matrix-rail__title">
                Active Routes <span className="wt-matrix-rail__count">({activeSlots.length}/{SLOT_COUNT})</span>
              </span>
              <button
                type="button"
                className="wt-matrix-rail__close"
                title="Collapse Active Routes panel"
                aria-label="Collapse Active Routes panel"
                onClick={() => setShowRail(false)}
              >
                ×
              </button>
            </div>
            <div className="wt-matrix-rail__list">
              {activeSlots.length === 0 ? (
                <div className="wt-matrix-rail__empty">
                  <p className="wt-matrix-rail__empty-title">No active Matrix routes yet.</p>
                  <p className="wt-matrix-rail__empty-hint">
                    {showHardwired ? 'Hardwired routes remain shown separately on the grid. ' : ''}
                    Use + Add Route or click any + cell to assign one.
                  </p>
                </div>
              ) : (
                activeSlots.map((s) => {
                  const srcLbl = srcLabelMap.get(s.src) ?? `Src ${s.src}`
                  const tgtLbl = tgtLabelMap.get(s.tgt) ?? `Target ${s.tgt}`
                  const traceRole: TraceRole =
                    hoveredSlot !== null
                      ? s.n === hoveredSlot
                        ? 'self'
                        : traceUpstream.has(s.n)
                          ? 'upstream'
                          : traceDownstream.has(s.n)
                            ? 'downstream'
                            : null
                      : null
                  return (
                    <ActiveRouteItem
                      key={s.n}
                      slot={s.n}
                      srcLbl={srcLbl}
                      tgtLbl={tgtLbl}
                      depth={s.depth}
                      depthDef={depthDef}
                      muted={s.n in mutedDepths}
                      selected={selectedRouteSlot === s.n}
                      traceRole={traceRole}
                      onHoverSlot={setHoveredSlot}
                      onSelect={setSelectedRouteSlot}
                      onSelectAndLocate={(slot) => {
                        setSelectedRouteSlot(slot)
                        scrollToSlot(slot)
                      }}
                      onChangeDepth={(slot, d) => {
                        if (slot in mutedDepths) {
                          setMutedDepths((prev) => {
                            const next = { ...prev }
                            delete next[slot]
                            return next
                          })
                        }
                        set(`modmatrix${slot}depth`, d)
                      }}
                      onToggleMute={handleToggleMute}
                      onClear={(slot) => {
                        if (slot in mutedDepths) {
                          setMutedDepths((prev) => {
                            const next = { ...prev }
                            delete next[slot]
                            return next
                          })
                        }
                        if (selectedRouteSlot === slot) setSelectedRouteSlot(null)
                        handleClear(slot)
                      }}
                    />
                  )
                })
              )}
            </div>
          </aside>
        )}
      </div>

      {headerMenu && headerMenuInfo && (
        <div ref={headerMenuRef} className="wt-ctx" role="menu" style={{ left: menuLeft, top: menuTop }}>
          <p className="wt-ctx__title">
            {headerMenuInfo.kind === 'source' ? 'Source' : 'Target'}: {headerMenuInfo.label}
            {headerMenuInfo.active ? '' : ' (placeholder)'}
          </p>
          <button type="button" role="menuitem" onClick={openHeaderReplace}>
            {headerMenuInfo.kind === 'source' ? 'Replace source…' : 'Replace target…'}
            {headerMenuInfo.active ? ` (${headerMenuInfo.count} route${headerMenuInfo.count === 1 ? '' : 's'})` : ''}
          </button>
          {headerMenuInfo.active ? (
            <button type="button" role="menuitem" className="wt-ctx__danger" onClick={deleteHeader}>
              {headerMenuInfo.kind === 'source' ? 'Delete column' : 'Delete row'} (clears {headerMenuInfo.count} route
              {headerMenuInfo.count === 1 ? '' : 's'})
            </button>
          ) : (
            <button type="button" role="menuitem" className="wt-ctx__danger" onClick={deleteHeader}>
              Remove placeholder
            </button>
          )}
        </div>
      )}

      {pick && (
        <AutoPicker
          kind={pick.kind}
          choices={pick.kind === 'source' ? srcChoices : tgtChoices}
          value={pick.mode === 'replace' ? (pick.oldId ?? 0) : 0}
          at={pick.at}
          onChange={handlePick}
          onDismiss={dismissPick}
        />
      )}

      {/* Optional raw 32-slot table editor */}
      {showList && (
        <div className="wt-slot-list">
          {slots.map((s) => (
            <div key={s.n} className={`wt-slot-row ${s.active ? 'wt-slot-row--active' : ''}`}>
              <span className="wt-slot-num">#{s.n}</span>
              <ParamControl paramKey={`modmatrix${s.n}modsource`} label="" />
              <span className="wt-arrow">→</span>
              <ParamControl paramKey={`modmatrix${s.n}modtarget`} label="" />
              <ParamControl paramKey={`modmatrix${s.n}depth`} label="" />
              <button type="button" className="wt-btn wt-btn--tiny" onClick={() => handleClear(s.n)}>
                Clear
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
