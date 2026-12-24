import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { param, type Patch } from '../params/patch'
import { destinationKeysForSourceTokens, modulationDepthKey, modulations } from '../ui/modDestinations'
import { BUILTIN_MOD_SOURCES } from './Modulation'
import { getLiveSourceValue, subscribeLiveMod } from './liveMod'
import type { ModHoverState } from './modHover'
import { getUiScale } from './uiScale'
import { isMotionActive, useMotionState } from './motionPrefs'

export type PatchingCategory = 'modulation' | 'macros' | 'expression'
export const ALL_PATCHING_CATEGORIES: PatchingCategory[] = ['modulation', 'macros', 'expression']
export type PatchingFilter = ReadonlySet<PatchingCategory>

type CableKind = 'matrix' | 'macro' | 'builtin'

interface CableSpec {
  id: string
  kind: CableKind
  sourceToken: string
  destKey: string
  /** Normalized signed depth in -1..1. */
  norm: number
  /** Matrix source ID for live breathing (undefined for macro). */
  liveSourceId?: number
  /** Macro number (1..8) for live breathing. */
  macroNum?: number
  color: string
  x1: number
  y1: number
  x2: number
  y2: number
  /** Slight curve offset so parallel cables between the same pair fan apart. */
  spread: number
  /** Source / destination DOM elements, for highlighting cables of a hovered card. */
  sourceEl?: HTMLElement
  destEl?: Element
}

const MATRIX_POS_PALETTE = ['#3be8ff', '#4fd8ff', '#2ee6c5', '#55b8ff', '#6cf0e2', '#38c9e8']
const MATRIX_NEG_PALETTE = ['#ff6f8c', '#ff8674', '#ff5d78', '#f8719d']
const MACRO_POS_PALETTE = [
  '#b366ff', // M1 violet
  '#c86bff', // M2 bright purple
  '#9d7dff', // M3 periwinkle indigo
  '#df6fff', // M4 orchid
  '#a855f7', // M5 amethyst
  '#c084fc', // M6 soft lavender
  '#8b74ff', // M7 blue-violet
  '#e879f9', // M8 electric lilac
]
const MACRO_NEG_PALETTE = ['#ff5fae', '#f455c4', '#ec4899', '#ff70c8']
const BUILTIN_PALETTE = ['#eef1f7', '#e3e8f0', '#f5f0e6', '#dce6f2']

const BUILTIN_SOURCE_TOKEN: Record<string, { token: string; liveSourceId: number }> = {
  'Env 1': { token: 'matrix:1', liveSourceId: 1 },
  'LFO 1': { token: 'matrix:6', liveSourceId: 6 },
  'LFO 2': { token: 'matrix:7', liveSourceId: 7 },
  Keytrack: { token: 'matrix:18', liveSourceId: 18 },
  'Vel Env': { token: 'matrix:19', liveSourceId: 19 },
}

function centerInRoot(el: Element, rootRect: DOMRect, scale: number): { x: number; y: number } {
  const r = el.getBoundingClientRect()
  return {
    x: (r.left + r.width / 2 - rootRect.left) / scale,
    y: (r.top + r.height / 2 - rootRect.top) / scale,
  }
}

function cablePath(c: CableSpec, height: number): string {
  const dx = c.x2 - c.x1
  const dy = c.y2 - c.y1
  const dist = Math.hypot(dx, dy)
  // Keep cables inside the Overview frame: gentle downward sag in the upper/mid area,
  // gentle upward arch when anchored near the bottom bar (Macros / Expressive Sources).
  const maxY = Math.max(c.y1, c.y2)
  const sag = Math.min(44, Math.max(12, dist * 0.12))
  const dir = maxY > height * 0.8 ? -1 : 1
  const droop = dir * sag + c.spread * 14
  const c1x = c.x1 + dx * 0.28
  const c1y = c.y1 + dy * 0.15 + droop
  const c2x = c.x2 - dx * 0.28
  const c2y = c.y2 - dy * 0.15 + droop
  return `M ${c.x1.toFixed(1)} ${c.y1.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${c.x2.toFixed(1)} ${c.y2.toFixed(1)}`
}

function computeCables(
  root: HTMLElement,
  patch: Patch,
  filter: PatchingFilter,
): { width: number; height: number; cables: CableSpec[] } {
  const scale = getUiScale() || 1
  const rootRect = root.getBoundingClientRect()
  const width = rootRect.width / scale
  const height = rootRect.height / scale

  // Index source elements by every token they carry.
  const sourceEls = new Map<string, HTMLElement>()
  root.querySelectorAll<HTMLElement>('[data-mod-source]').forEach((el) => {
    const tokens = (el.dataset.modSource ?? '').split(/\s+/).filter(Boolean)
    for (const t of tokens) {
      if (!sourceEls.has(t)) sourceEls.set(t, el)
    }
  })

  // Index destination elements by param key (prefer the knob SVG center when present).
  const destEls = new Map<string, Element>()
  root.querySelectorAll<HTMLElement>('.param-shell[data-param]').forEach((el) => {
    const k = el.dataset.param
    if (!k || destEls.has(k)) return
    destEls.set(k, el.querySelector('.dial svg') ?? el)
  })

  const raw: Omit<CableSpec, 'x1' | 'y1' | 'x2' | 'y2' | 'spread' | 'sourceEl' | 'destEl'>[] = []
  const mods = modulations(patch)
  for (const [destKey, list] of mods) {
    if (!destEls.has(destKey)) continue
    for (const m of list) {
      const depthKey = modulationDepthKey(m)
      const def = param(depthKey)
      const center = (def.min + def.max) * 0.5
      const half = center - def.min || 1
      const norm = Math.max(-1, Math.min(1, (patch.get(depthKey) - center) / half))
      if (Math.abs(norm) < 0.005) continue
      if (m.kind === 'matrix') {
        const srcId = patch.get(`modmatrix${m.route}modsource`)
        if (!srcId) continue
        const sourceToken = `matrix:${srcId}`
        if (!sourceEls.has(sourceToken)) continue
        raw.push({
          id: `mx:${m.route}:${destKey}`,
          kind: 'matrix',
          sourceToken,
          destKey,
          norm,
          liveSourceId: srcId,
          color:
            norm >= 0
              ? MATRIX_POS_PALETTE[(srcId + m.route) % MATRIX_POS_PALETTE.length]
              : MATRIX_NEG_PALETTE[(srcId + m.route) % MATRIX_NEG_PALETTE.length],
        })
      } else {
        const sourceToken = `macro:${m.macro}`
        if (!sourceEls.has(sourceToken)) continue
        raw.push({
          id: `mc:${m.macro}:${m.slot}:${destKey}`,
          kind: 'macro',
          sourceToken,
          destKey,
          norm,
          macroNum: m.macro,
          color:
            norm >= 0
              ? MACRO_POS_PALETTE[(m.macro - 1) % MACRO_POS_PALETTE.length]
              : MACRO_NEG_PALETTE[(m.macro - 1) % MACRO_NEG_PALETTE.length],
        })
      }
    }
  }

  // Built-in fixed modulations (Env 1 / LFO 1 / LFO 2 / Keytrack / Vel Env -> Filter/Amp).
  for (const [destKey, entries] of Object.entries(BUILTIN_MOD_SOURCES)) {
    if (!destEls.has(destKey)) continue
    for (const b of entries) {
      const src = BUILTIN_SOURCE_TOKEN[b.label]
      if (!src || !sourceEls.has(src.token)) continue
      const def = param(b.key)
      const center = (def.min + def.max) * 0.5
      const half = center - def.min || 1
      const norm = Math.max(-1, Math.min(1, (patch.get(b.key) - center) / half))
      if (Math.abs(norm) < 0.005) continue
      raw.push({
        id: `bi:${b.key}:${destKey}`,
        kind: 'builtin',
        sourceToken: src.token,
        destKey,
        norm,
        liveSourceId: src.liveSourceId,
        color: BUILTIN_PALETTE[src.liveSourceId % BUILTIN_PALETTE.length],
      })
    }
  }

  // Fan out parallel cables that share the same source+dest pair.
  const pairCounts = new Map<string, number>()
  const pairSeen = new Map<string, number>()
  for (const c of raw) {
    const k = `${c.sourceToken}->${c.destKey}`
    pairCounts.set(k, (pairCounts.get(k) ?? 0) + 1)
  }

  const categoryOf = (kind: CableKind, sourceToken: string): PatchingCategory => {
    if (kind === 'macro') return 'macros'
    const el = sourceEls.get(sourceToken)
    if (el && el.closest('.dash-expr-card')) return 'expression'
    return 'modulation'
  }

  const cables: CableSpec[] = raw.filter((c) => filter.has(categoryOf(c.kind, c.sourceToken))).map((c) => {
    const sEl = sourceEls.get(c.sourceToken)!
    const dEl = destEls.get(c.destKey)!
    const p1 = centerInRoot(sEl, rootRect, scale)
    const p2 = centerInRoot(dEl, rootRect, scale)
    const k = `${c.sourceToken}->${c.destKey}`
    const total = pairCounts.get(k) ?? 1
    const idx = pairSeen.get(k) ?? 0
    pairSeen.set(k, idx + 1)
    const spread = total > 1 ? idx - (total - 1) / 2 : 0
    return { ...c, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, spread, sourceEl: sEl, destEl: dEl }
  })

  return { width, height, cables }
}

export function PatchCablesOverlay({
  rootRef,
  patch,
  revision,
  hover,
  filter = new Set(ALL_PATCHING_CATEGORIES),
}: {
  rootRef: React.RefObject<HTMLDivElement | null>
  patch: Patch
  revision: number | undefined
  hover: ModHoverState
  filter?: PatchingFilter
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const motionState = useMotionState()
  const cableLiveOn = isMotionActive(motionState, 'cableLive')
  const [hoverInfo, setHoverInfo] = useState<{ card: Element | null; sourceEl: HTMLElement | null }>({
    card: null,
    sourceEl: null,
  })
  const [layout, setLayout] = useState<{ width: number; height: number; cables: CableSpec[] }>({
    width: 0,
    height: 0,
    cables: [],
  })

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const measure = () => setLayout(computeCables(root, patch, filter))
    measure()
    const raf = window.requestAnimationFrame(measure)
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    window.addEventListener('resize', measure)
    return () => {
      window.cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [rootRef, patch, revision, filter])

  // Hovering a module card focuses its cables; over an individual source element (e.g. an
  // Expressive Sources chip or a macro knob) focus only that source's cables immediately.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    let lastCard: Element | null = null
    let lastSource: HTMLElement | null = null
    const onMove = (e: PointerEvent) => {
      const target = e.target as Element | null
      const card = target?.closest?.('.dash-card') ?? null
      const sourceEl = (target?.closest?.('[data-mod-source]') as HTMLElement | null) ?? null
      if (card === lastCard && sourceEl === lastSource) return
      lastCard = card
      lastSource = sourceEl
      setHoverInfo({ card, sourceEl })
    }
    const onLeave = () => {
      if (!lastCard && !lastSource) return
      lastCard = null
      lastSource = null
      setHoverInfo({ card: null, sourceEl: null })
    }
    root.addEventListener('pointermove', onMove)
    root.addEventListener('pointerleave', onLeave)
    return () => {
      root.removeEventListener('pointermove', onMove)
      root.removeEventListener('pointerleave', onLeave)
    }
  }, [rootRef])

  // Live breathing brightness: modulate cable opacity/glow straight on the SVG DOM at ~20 Hz.
  useEffect(() => {
    if (!layout.cables.length) return
    const reduce = motionState.prefs.followSystem && motionState.systemReduce
    const liveOn = motionState.prefs.enabled && !reduce && motionState.prefs.cableLive
    const stopLive = liveOn ? subscribeLiveMod(() => {}) : () => {}
    const paint = () => {
      const svg = svgRef.current
      if (!svg) return
      const groups = svg.querySelectorAll<SVGGElement>('[data-cable-idx]')
      groups.forEach((g) => {
        const c = layout.cables[Number(g.dataset.cableIdx)]
        if (!c) return
        let live = 0
        if (liveOn) {
          if (c.macroNum !== undefined) {
            live = Math.abs(patch.get(`macro${c.macroNum}panelvalue`) / 1024)
          } else if (c.liveSourceId !== undefined) {
            const raw = getLiveSourceValue(c.liveSourceId)
            live = Number.isFinite(raw) ? Math.min(1, Math.abs(raw)) : 0
          }
        }
        const amt = Math.abs(c.norm)
        const boost = live * (0.28 + 0.35 * amt)
        const opacity = Math.min(1, 0.2 + 0.65 * amt + boost)
        const width = 1.0 + 1.35 * amt + live * 0.55
        g.style.setProperty('--cable-opacity', opacity.toFixed(3))
        g.style.setProperty('--cable-width', `${width.toFixed(2)}px`)
      })
    }
    paint()
    if (!liveOn) return
    const timer = window.setInterval(paint, 50)
    return () => {
      window.clearInterval(timer)
      stopLive()
    }
  }, [layout.cables, patch, motionState])

  if (!layout.width || !layout.height || !layout.cables.length) return null

  const cardFocus =
    hoverInfo.card &&
    !hoverInfo.card.classList.contains('dash-expr-card') &&
    !hoverInfo.card.classList.contains('dash-macro-card')
      ? hoverInfo.card
      : null
  const hasHover = Boolean(hover.source || hover.destination || hoverInfo.sourceEl || cardFocus)
  const hoverTokens = hover.source ? new Set(hover.source.split(/\s+/).filter(Boolean)) : null
  const hoverDests = hover.source ? new Set(destinationKeysForSourceTokens(patch, [...hoverTokens!])) : null

  const isFocused = (c: CableSpec): boolean => {
    // A specific source element under the pointer (expression chip, macro knob, source title)
    // wins and highlights exactly its own cables, immediately.
    if (hoverInfo.sourceEl) {
      if (c.sourceEl === hoverInfo.sourceEl) return true
      if (hoverTokens && hoverTokens.has(c.sourceToken)) return true
      return false
    }
    if (hover.source || hover.destination) {
      if (hover.destination && c.destKey === hover.destination) return true
      if (hoverTokens && hoverTokens.has(c.sourceToken)) return true
      if (hoverDests && hoverDests.has(c.destKey) && hoverTokens && hoverTokens.has(c.sourceToken)) return true
      return false
    }
    if (cardFocus && ((c.sourceEl && cardFocus.contains(c.sourceEl)) || (c.destEl && cardFocus.contains(c.destEl)))) {
      return true
    }
    return false
  }

  return (
    <>
      <svg
        ref={svgRef}
        className={`patch-cables${hasHover ? ' has-hover' : ''}`}
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        aria-hidden="true"
      >
      {layout.cables.map((c, idx) => {
        const amt = Math.abs(c.norm)
        const focused = isFocused(c)
        const baseOpacity = Math.min(1, 0.2 + 0.65 * amt)
        const baseWidth = 1 + 1.35 * amt
        const duration = (3.4 - 2.0 * amt).toFixed(2)
        const glow = amt > 0.42 || focused
        const d = cablePath(c, layout.height)
        return (
          <g
            key={c.id}
            data-cable-idx={idx}
            className={`patch-cable patch-cable--${c.kind}${focused ? ' is-focused' : hasHover ? ' is-dimmed' : ''}${glow ? ' has-glow' : ''}`}
            style={{
              '--cable-color': c.color,
              '--cable-opacity': String(baseOpacity.toFixed(3)),
              '--cable-width': `${baseWidth.toFixed(2)}px`,
              '--cable-dur': `${duration}s`,
              '--node-delay': `${(idx % 7) * -0.35}s`,
            } as React.CSSProperties}
          >
            <path className="patch-cable__line" d={d} />
            <circle className="patch-cable__src" cx={c.x1} cy={c.y1} r={focused ? 3.8 : 2.8} />
            <circle className="patch-cable__dst" cx={c.x2} cy={c.y2} r={focused ? 4.4 : 3.2} />
          </g>
        )
      })}
      </svg>
    </>
  )
}
