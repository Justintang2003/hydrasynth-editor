import { useEffect, useMemo, useRef, useState } from 'react'
import { choicesOf } from '../params/display'
import { LABELS_FROM } from '../params/overrides'
import { param } from '../params/patch'
import { useEditor } from './store'
import { uiViewport } from './uiScale'

/** Params whose values are Hydrasynth wave numbers (osc type dials and wavelist slots). */
export function isWaveKey(key: string): boolean {
  return /^osc\d(type|wavscanwave[1-8])$/.test(key)
}

const BASIC_WAVES = new Set(['Sine', 'Triangle', 'TriSaw', 'Saw', 'Square'])

/** Group name for a wave label: basic shapes together, numbered families by their base name. */
export function waveGroupName(label: string): string {
  const l = label.trim()
  if (l === 'Off' || l === 'Silence') return 'Special'
  if (BASIC_WAVES.has(l)) return 'Basic Shapes'
  return l.replace(/\s+\d+$/, '')
}

/** Wave choices for a param: wave choice widgets have their own list; osc type dials borrow the wavelist table. */
export function waveChoicesFor(key: string): [number, string][] {
  const direct = choicesOf(param(key))
  if (direct.length > 0) return direct
  const source = LABELS_FROM[key]
  return source ? choicesOf(param(source)) : []
}

export interface WaveGroup {
  name: string
  items: [number, string][]
}

/** Split a wave choice list into two-level menu groups, preserving wave table order. */
export function groupWaveChoices(choices: [number, string][]): WaveGroup[] {
  const map = new Map<string, [number, string][]>()
  for (const [v, label] of choices) {
    if (!label) continue
    const name = waveGroupName(label)
    if (!map.has(name)) map.set(name, [])
    map.get(name)!.push([v, label])
  }
  return [...map.entries()].map(([name, items]) => ({ name, items }))
}

/** Two-pane grouped wave picker: families on the left, waves of the active family on the right. */
export function WaveMenuColumns({
  choices,
  value,
  onPick,
}: {
  choices: [number, string][]
  value: number
  onPick: (v: number) => void
}) {
  const groups = useMemo(() => groupWaveChoices(choices), [choices])
  const currentLabel = choices.find(([v]) => v === value)?.[1] ?? ''
  const currentGroup = currentLabel ? waveGroupName(currentLabel) : (groups[0]?.name ?? '')
  const [activeGroup, setActiveGroup] = useState(currentGroup)
  useEffect(() => {
    setActiveGroup(currentGroup)
  }, [currentGroup])
  const activeItems = groups.find((g) => g.name === activeGroup)?.items ?? groups[0]?.items ?? []
  return (
    <div className="wave-menu-cols">
      <div className="wave-menu-groups" role="listbox" aria-label="Wave groups">
        {groups.map((g) => (
          <button
            key={g.name}
            type="button"
            className={`wave-menu-group${g.name === activeGroup ? ' is-active' : ''}`}
            onMouseEnter={() => setActiveGroup(g.name)}
            onFocus={() => setActiveGroup(g.name)}
            onClick={(e) => {
              e.stopPropagation()
              setActiveGroup(g.name)
            }}
          >
            <span>{g.name}</span>
            <span className="wave-menu-count">{g.items.length}</span>
          </button>
        ))}
      </div>
      <div className="wave-menu-items" role="listbox" aria-label="Waves">
        {activeItems.map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="option"
            aria-selected={v === value}
            className={`choice__opt${v === value ? ' choice__opt--active' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              onPick(v)
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Fixed-position grouped wave menu opened by right-clicking an oscillator wave control. */
export function WaveContextMenu({
  paramKey,
  rect,
  onPick,
  onClose,
}: {
  paramKey: string
  rect: { left: number; top: number; bottom: number }
  onPick: (v: number) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const def = param(paramKey)
  const choices = useMemo(() => waveChoicesFor(paramKey), [paramKey])
  const value = useEditor((s) => s.sync?.patch?.get(paramKey) ?? def.min)
  const vp = uiViewport()
  const popW = 304
  const popH = 310
  const left = Math.max(8, Math.min(rect.left, vp.width - popW - 10))
  const top = rect.bottom + 2 + popH > vp.height ? Math.max(8, rect.top - popH - 2) : rect.bottom + 2

  useEffect(() => {
    // Ignore the tail of the right-click gesture that opened the menu so an unusual host
    // event order (pointerdown after contextmenu) cannot immediately dismiss it.
    const ignoreUntil = performance.now() + 160
    const away = (e: PointerEvent) => {
      if (performance.now() < ignoreUntil) return
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', escape)
    window.addEventListener('resize', onClose)
    window.addEventListener('scroll', onClose, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('scroll', onClose, true)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className="choice__popover choice__popover--wave wave-ctx"
      role="menu"
      aria-label={`${def.labels[0] ?? 'Wave'} wave menu`}
      style={{ left, top, width: popW }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <WaveMenuColumns
        choices={choices}
        value={value}
        onPick={(v) => {
          onPick(v)
          onClose()
        }}
      />
    </div>
  )
}
