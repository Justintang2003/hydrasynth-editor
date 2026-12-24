import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { choicesOf, formatValue } from '../params/display'
import { param } from '../params/patch'
import { useEditor, useGesture } from './store'
import { ParamControl } from './controls/ParamControl'
import { CategoryPicker } from './CategoryPicker'
import { ModulationTooltip, isDepthDragActive, modulationLabel, snapToCenter, useModulations } from './Modulation'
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
const noopSubscribe = () => () => {}
const zeroSnapshot = () => 0

/** Pinned placeholder rows/columns: a per-browser view preference, never patch data. */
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

/** Active-derived ids first (in route order), then pinned placeholders not yet active. */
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

function MatrixCell({
  slot,
  targetIdx,
  sourceIdx,
  depth,
  muted,
  traceRole,
  dimmed,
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
  onHoverSlot: (slot: number | null) => void
  onCreate: (target: number, source: number) => void
  onChangeDepth: (slot: number, depth: number) => void
  onToggleMute: (slot: number, currentDepth: number) => void
  onClear: (slot: number) => void
}) {
  const depthDef = useMemo(() => param(`modmatrix${slot ?? 1}depth`), [slot])
  const { beginGesture, endGesture } = useGesture()
  const dragRef = useRef<{ startY: number; startVal: number; slot: number } | null>(null)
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

  return (
    <div
      ref={cellRef}
      className={`wt-cell wt-cell--active ${isPos ? 'wt-cell--pos' : 'wt-cell--neg'} ${hasMods ? 'wt-cell--modulated' : ''} ${showLive ? 'wt-cell--live' : ''} ${muted ? 'wt-cell--muted' : ''} ${traceCls}`}
      title={`Slot ${slot}: drag vertically to edit depth (Shift = fine), double-click to reset to 0, right-click for modulation`}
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
        if ((e.target as HTMLElement).closest('.wt-cell__clear, .wt-cell__mute, .wt-mod-ring')) return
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

export function ModMatrixView() {
  useEditor((s) => s.sync?.revision)
  const patch = useEditor((s) => s.sync?.patch ?? null)
  const set = useEditor((s) => s.set)
  const grouped = useEditor((s) => s.grouped)
  const clearRoute = useEditor((s) => s.clearRoute)

  const [showList, setShowList] = useState(false)
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null)
  const [mutedDepths, setMutedDepths] = useState<Record<number, number>>({})
  const [addTarget, setAddTarget] = useState(1)
  const [addSource, setAddSource] = useState(1)
  const [pinnedSources, setPinnedSources] = useState<number[]>(() => loadPinned().sources)
  const [pinnedTargets, setPinnedTargets] = useState<number[]>(() => loadPinned().targets)
  const [headerMenu, setHeaderMenu] = useState<HeaderMenuState | null>(null)
  const [pick, setPick] = useState<PickState | null>(null)
  const dismissPick = useCallback(() => setPick(null), [])
  const headerMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    try {
      localStorage.setItem(PIN_KEY, JSON.stringify({ sources: pinnedSources, targets: pinnedTargets }))
    } catch {
      // view preference only
    }
  }, [pinnedSources, pinnedTargets])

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
  const targetIds = mergeIds(activeTargetIds, pinnedTargets)
  const sourceIds = mergeIds(activeSourceIds, pinnedSources)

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
    <div className="wt-wrap">
      <div className="wt-toolbar">
        <div className="wt-stats">
          <span className="wt-badge">{activeSlots.length} / {SLOT_COUNT} Active</span>
          <span className="wt-hint">
            {freeSlot ? `Next free: #${freeSlot}` : 'All 32 slots in use'} · Drag cell vertically for depth · Double-click to zero
          </span>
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
        </div>
      </div>

      {/* Ableton Wavetable-style 2D Cross Grid (always shown, even with no active routes) */}
      {activeSlots.length === 0 && (
        <div className="wt-empty wt-empty--hint">
          No active Mod Matrix routes in this patch yet. Pick a Target and Source above and click <strong>+ Add Route</strong>, or use the + buttons in the grid headers to pin a source column / target row.
        </div>
      )}
      <div className="wt-grid-scroll">
        <table className="wt-grid">
          <thead>
            <tr>
              <th className="wt-corner">Target</th>
              {sourceIds.map((srcId) => {
                const lbl = srcLabelMap.get(srcId) ?? `Src ${srcId}`
                const placeholder = !activeSourceSet.has(srcId)
                return (
                  <th
                    key={srcId}
                    className={`wt-col ${sourceAccentClass(lbl)} ${placeholder ? 'wt-col--placeholder' : ''}`}
                    title={`${lbl}${placeholder ? ' (placeholder)' : ''} — right-click to replace or delete`}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      const pt = toUiPoint(e.clientX, e.clientY)
                      setHeaderMenu({ kind: 'source', id: srcId, x: pt.x, y: pt.y })
                    }}
                  >
                    <span>{lbl}</span>
                  </th>
                )
              })}
              <th className="wt-col wt-col--add">
                <button
                  type="button"
                  className="wt-add-btn"
                  title="Pin a source column"
                  aria-label="Pin a source column"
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
              const placeholder = !activeTargetSet.has(tgtId)
              return (
                <tr key={tgtId} ref={tgtId === highlightTarget ? hitRef : undefined} className={`${tgtId === highlightTarget ? 'wt-row--highlight' : ''}${placeholder ? ' wt-row--placeholder' : ''}`}>
                  <th
                    className={`wt-row-head ${placeholder ? 'wt-row-head--placeholder' : ''}`}
                    title={`${tLabel}${placeholder ? ' (placeholder)' : ''} — right-click to replace or delete`}
                    onContextMenu={(e) => {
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
                      <td key={srcId} className={`wt-td${tgtId === highlightTarget && srcId === highlightSource ? ' wt-td--highlight' : ''}`}>
                        <MatrixCell
                          slot={slotNum}
                          targetIdx={tgtId}
                          sourceIdx={srcId}
                          depth={hit?.depth ?? CENTER_DEPTH}
                          muted={slotNum !== null && slotNum in mutedDepths}
                          traceRole={traceRole}
                          dimmed={dimmed}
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
                      </td>
                    )
                  })}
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
                  title="Pin a target row"
                  aria-label="Pin a target row"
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
