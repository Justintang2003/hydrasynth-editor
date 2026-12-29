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

const clampCable = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export interface CableCurve {
  x1: number
  y1: number
  c1x: number
  c1y: number
  c2x: number
  c2y: number
  x2: number
  y2: number
}

/** Cubic Bezier geometry for one cable, with endpoints/control points clamped inside the Overview
 *  box (`overflow: hidden` then never clips droops yet also never triggers page scrollbars). */
export function cableCurve(
  c: Pick<CableSpec, 'x1' | 'y1' | 'x2' | 'y2' | 'spread'>,
  width: number,
  height: number,
): CableCurve {
  const w = Math.max(0, width)
  const h = Math.max(0, height)
  const x1 = clampCable(c.x1, 0, w)
  const y1 = clampCable(c.y1, 0, h)
  const x2 = clampCable(c.x2, 0, w)
  const y2 = clampCable(c.y2, 0, h)
  const dx = x2 - x1
  const dy = y2 - y1
  const dist = Math.hypot(dx, dy)
  // Gentle downward sag in the upper/mid area, gentle upward arch near the bottom bar
  // (Macros / Expressive Sources). Keep the curve comfortably inside 0..width/height.
  const maxY = Math.max(y1, y2)
  const sag = Math.min(44, Math.max(12, dist * 0.12))
  const dir = maxY > h * 0.8 ? -1 : 1
  const droop = dir * sag + c.spread * 14
  return {
    x1,
    y1,
    c1x: clampCable(x1 + dx * 0.28, 0, w),
    c1y: clampCable(y1 + dy * 0.15 + droop, 0, h),
    c2x: clampCable(x2 - dx * 0.28, 0, w),
    c2y: clampCable(y2 - dy * 0.15 + droop, 0, h),
    x2,
    y2,
  }
}

export function cablePath(
  c: Pick<CableSpec, 'x1' | 'y1' | 'x2' | 'y2' | 'spread'>,
  width: number,
  height: number,
): string {
  const p = cableCurve(c, width, height)
  return `M ${p.x1.toFixed(1)} ${p.y1.toFixed(1)} C ${p.c1x.toFixed(1)} ${p.c1y.toFixed(1)}, ${p.c2x.toFixed(1)} ${p.c2y.toFixed(1)}, ${p.x2.toFixed(1)} ${p.y2.toFixed(1)}`
}

export interface CableLayout {
  width: number
  height: number
  cables: CableSpec[]
}

/** True when the measured layout carries no meaningful change (position jitter < 0.5 px). */
export function cableLayoutsEqual(a: CableLayout, b: CableLayout): boolean {
  if (Math.abs(a.width - b.width) >= 0.5 || Math.abs(a.height - b.height) >= 0.5) return false
  if (a.cables.length !== b.cables.length) return false
  for (let i = 0; i < a.cables.length; i++) {
    const ca = a.cables[i], cb = b.cables[i]
    if (
      ca.id !== cb.id || ca.kind !== cb.kind || ca.sourceToken !== cb.sourceToken ||
      ca.destKey !== cb.destKey || ca.color !== cb.color ||
      ca.liveSourceId !== cb.liveSourceId || ca.macroNum !== cb.macroNum ||
      ca.sourceEl !== cb.sourceEl || ca.destEl !== cb.destEl ||
      Math.abs(ca.norm - cb.norm) > 1e-4 || Math.abs(ca.spread - cb.spread) > 1e-4 ||
      Math.abs(ca.x1 - cb.x1) >= 0.5 || Math.abs(ca.y1 - cb.y1) >= 0.5 ||
      Math.abs(ca.x2 - cb.x2) >= 0.5 || Math.abs(ca.y2 - cb.y2) >= 0.5
    ) return false
  }
  return true
}

export function computeCables(
  root: HTMLElement,
  patch: Patch,
  filter: PatchingFilter,
): CableLayout {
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
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const motionState = useMotionState()
  const cableLiveOn = isMotionActive(motionState, 'cableLive')
  const cableFlowOn = isMotionActive(motionState, 'cableFlow')
  const cableNodesOn = isMotionActive(motionState, 'cableNodes')
  const cableFocusOn = isMotionActive(motionState, 'cableFocus')
  const [layout, setLayout] = useState<CableLayout>({
    width: 0,
    height: 0,
    cables: [],
  })
  const layoutRef = useRef<CableLayout>(layout)
  const hoverRef = useRef(hover)
  const hoverInfoRef = useRef<{ card: Element | null; sourceEl: HTMLElement | null }>({
    card: null,
    sourceEl: null,
  })
  const invalidateRef = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!root) return
    const measure = () => {
      if (!root.isConnected) return
      const next = computeCables(root, patch, filter)
      // ResizeObserver must never loop on sub-pixel jitter or an identical remeasure.
      if (cableLayoutsEqual(layoutRef.current, next)) return
      layoutRef.current = next
      setLayout(next)
    }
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

  // Keep the latest call-site hover props in refs so hover changes redraw the canvas without
  // restarting its animation loop.
  useEffect(() => {
    hoverRef.current = hover
    invalidateRef.current?.()
  }, [hover])

  // Hovering a module card focuses its cables; over an individual source element (e.g. an
  // Expressive Sources chip or a macro knob) focus only that source's cables immediately.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const info = hoverInfoRef.current
    const apply = (card: Element | null, sourceEl: HTMLElement | null) => {
      if (card === info.card && sourceEl === info.sourceEl) return
      info.card = card
      info.sourceEl = sourceEl
      invalidateRef.current?.()
    }
    const onMove = (e: PointerEvent) => {
      const target = e.target as Element | null
      const card = target?.closest?.('.dash-card') ?? null
      const sourceEl = (target?.closest?.('[data-mod-source]') as HTMLElement | null) ?? null
      apply(card, sourceEl)
    }
    const onLeave = () => apply(null, null)
    root.addEventListener('pointermove', onMove)
    root.addEventListener('pointerleave', onLeave)
    return () => {
      root.removeEventListener('pointermove', onMove)
      root.removeEventListener('pointerleave', onLeave)
    }
  }, [rootRef])

  // Single transparent 2D canvas renders all dashed cables, Gaussian glow (shadowBlur) and
  // endpoint pulses in one compositing texture — zero CSS/SVG filters, zero Chrome flicker.
  useEffect(() => {
    if (!layout.cables.length) return
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = Math.min(typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1, 2)
    canvas.width = Math.round(layout.width * dpr)
    canvas.height = Math.round(layout.height * dpr)
    canvas.style.width = `${layout.width}px`
    canvas.style.height = `${layout.height}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const stopLive = cableLiveOn ? subscribeLiveMod(() => {}) : () => {}
    const cables = layout.cables
    const alphaCur = new Float32Array(cables.length).fill(-1)
    const liveCur = new Float32Array(cables.length).fill(0)
    let elapsed = 0
    let lastTs = 0
    let raf: number | null = null
    const shouldAnimate = cableFlowOn || cableNodesOn || cableLiveOn
    const W = layout.width
    const H = layout.height
    const TAU = Math.PI * 2

    const draw = (dt: number, snap: boolean): boolean => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      const hoverNow = hoverRef.current
      const info = hoverInfoRef.current
      const cardFocus =
        info.card &&
        !info.card.classList.contains('dash-expr-card') &&
        !info.card.classList.contains('dash-macro-card')
          ? info.card
          : null
      const hasHover = Boolean(hoverNow.source || hoverNow.destination || info.sourceEl || cardFocus)
      const hoverTokens = hoverNow.source ? new Set(hoverNow.source.split(/\s+/).filter(Boolean)) : null
      const hoverDests = hoverNow.source ? new Set(destinationKeysForSourceTokens(patch, [...hoverTokens!])) : null
      const isFocused = (c: CableSpec): boolean => {
        if (info.sourceEl) {
          if (c.sourceEl === info.sourceEl) return true
          if (hoverTokens && hoverTokens.has(c.sourceToken)) return true
          return false
        }
        if (hoverNow.source || hoverNow.destination) {
          if (hoverNow.destination && c.destKey === hoverNow.destination) return true
          if (hoverTokens && hoverTokens.has(c.sourceToken)) return true
          if (hoverDests && hoverDests.has(c.destKey) && hoverTokens && hoverTokens.has(c.sourceToken)) return true
          return false
        }
        if (cardFocus && ((c.sourceEl && cardFocus.contains(c.sourceEl)) || (c.destEl && cardFocus.contains(c.destEl)))) {
          return true
        }
        return false
      }

      const liveK = dt > 0 ? 1 - Math.exp(-dt / 0.25) : 1
      const focusK = cableFocusOn && dt > 0 ? 1 - Math.exp(-dt / 0.055) : 1
      let focusConverging = false
      for (let i = 0; i < cables.length; i++) {
        const c = cables[i]
        const amt = Math.max(0, Math.min(1, Math.abs(c.norm)))
        const focused = isFocused(c)
        let liveTarget = 0
        if (cableLiveOn) {
          if (c.macroNum !== undefined) {
            liveTarget = Math.abs(patch.get(`macro${c.macroNum}panelvalue`) / 1024)
          } else if (c.liveSourceId !== undefined) {
            const raw = getLiveSourceValue(c.liveSourceId)
            liveTarget = Number.isFinite(raw) ? Math.min(1, Math.abs(raw)) : 0
          }
        }
        if (snap) liveCur[i] = liveTarget
        else liveCur[i] += (liveTarget - liveCur[i]) * liveK
        const live = cableLiveOn ? liveCur[i] : 0
        const baseAlpha = Math.max(0, Math.min(1, 0.2 + 0.65 * amt + live * (0.28 + 0.35 * amt)))
        const targetAlpha = focused ? 1 : hasHover ? 0.055 : baseAlpha
        let alpha: number
        if (snap || alphaCur[i] < 0) alpha = targetAlpha
        else if (cableFocusOn) {
          alpha = alphaCur[i] + (targetAlpha - alphaCur[i]) * focusK
          if (Math.abs(targetAlpha - alpha) > 0.002) focusConverging = true
        } else alpha = targetAlpha
        alphaCur[i] = alpha

        const curve = cableCurve(c, W, H)
        const baseWidth = 1 + 1.35 * amt
        const glow = amt > 0.42 || focused
        const dur = Math.max(0.05, 3.4 - 2.0 * amt)
        ctx.globalAlpha = alpha
        ctx.strokeStyle = c.color
        ctx.lineWidth = baseWidth + (focused ? 1 : 0)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.setLineDash([6, 5])
        ctx.lineDashOffset = cableFlowOn ? 22 - 22 * ((elapsed / dur) % 1) : 0
        ctx.shadowColor = glow ? c.color : 'transparent'
        ctx.shadowBlur = glow ? (focused ? 10 : 6) : 0
        ctx.beginPath()
        ctx.moveTo(curve.x1, curve.y1)
        ctx.bezierCurveTo(curve.c1x, curve.c1y, curve.c2x, curve.c2y, curve.x2, curve.y2)
        ctx.stroke()
        ctx.setLineDash([])

        // Endpoint circles: pure alpha pulse (no geometry/bounds changes).
        const nodeDur = focused ? 1.1 : 2.4
        const nodePulse = cableNodesOn
          ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(TAU * ((elapsed + (i % 7) * 0.35) / nodeDur)))
          : 1
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha * nodePulse))
        ctx.shadowBlur = glow ? (focused ? 8 : 4) : 0
        ctx.shadowColor = glow ? c.color : 'transparent'
        const srcR = focused ? 3.8 : 2.8
        ctx.beginPath()
        ctx.arc(curve.x1, curve.y1, srcR, 0, TAU)
        ctx.fillStyle = c.color
        ctx.fill()
        const dstR = focused ? 4.4 : 3.2
        ctx.beginPath()
        ctx.arc(curve.x2, curve.y2, dstR, 0, TAU)
        ctx.fillStyle = '#121216'
        ctx.fill()
        ctx.strokeStyle = c.color
        ctx.lineWidth = 1.4
        ctx.stroke()
        ctx.shadowBlur = 0
        ctx.shadowColor = 'transparent'
        ctx.globalAlpha = 1
      }
      return focusConverging
    }

    const frame = (ts: number) => {
      raf = null
      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 1 / 60
      lastTs = ts
      elapsed += dt
      const keep = draw(dt, false) || shouldAnimate
      if (keep) raf = window.requestAnimationFrame(frame)
    }
    const invalidate = () => {
      if (raf !== null) return
      lastTs = 0
      raf = window.requestAnimationFrame(frame)
    }
    invalidateRef.current = invalidate
    draw(0, true)
    if (shouldAnimate) invalidate()

    return () => {
      if (invalidateRef.current === invalidate) invalidateRef.current = null
      if (raf !== null) window.cancelAnimationFrame(raf)
      stopLive()
    }
  }, [layout, patch, motionState, cableLiveOn, cableFlowOn, cableNodesOn, cableFocusOn])

  if (!layout.width || !layout.height || !layout.cables.length) return null

  return <canvas ref={canvasRef} className="patch-cables" aria-hidden="true" />
}
