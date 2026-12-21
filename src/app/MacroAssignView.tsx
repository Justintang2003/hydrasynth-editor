import { useEffect, useMemo, useRef, useState } from 'react'
import { choicesOf, formatValue } from '../params/display'
import { param } from '../params/patch'
import { CENTER_DEPTH, MACROS, MACRO_SLOTS, freeMacroSlot } from '../ui/modDestinations'
import { ParamControl } from './controls/ParamControl'
import { useEditor, useGesture } from './store'
import { toUiRect, uiViewport } from './uiScale'

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

/** Searchable target picker (custom popover: native <select> menus close instantly inside Max jweb). */
function TargetPicker({
  choices,
  onPick,
  disabled,
}: {
  choices: [number, string][]
  onPick: (dest: number) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (btn.current?.contains(t) || pop.current?.contains(t)) return
      setOpen(false)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [open])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return choices.filter(([v, l]) => v > 0 && l && !/^cc\s*\d+/i.test(l) && (!s || l.toLowerCase().includes(s))).slice(0, 400)
  }, [choices, q])

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="wt-btn wt-btn--accent"
        disabled={disabled}
        onClick={() => {
          const r = toUiRect(btn.current!.getBoundingClientRect())
          const vp = uiViewport()
          setPos({ left: Math.max(6, Math.min(r.left, vp.width - 260)), top: Math.min(r.bottom + 3, vp.height - 330) })
          setQ('')
          setOpen((v) => !v)
        }}
      >
        + Add Target
      </button>
      {open && (
        <div ref={pop} className="ma-picker" style={{ left: pos.left, top: pos.top }}>
          <input
            autoFocus
            className="ma-picker__search"
            placeholder="Search target… (cutoff, reverb, lfo 2…)"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <div className="ma-picker__list">
            {shown.length === 0 && <div className="ma-picker__none">No match</div>}
            {shown.map(([v, l]) => (
              <button
                key={v}
                type="button"
                className="choice__opt"
                onClick={() => {
                  onPick(v)
                  setOpen(false)
                }}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

function DepthCell({
  macro,
  slot,
  depth,
  onFree,
}: {
  macro: number
  slot: number | null
  depth: number
  onFree: () => void
}) {
  const set = useEditor((s) => s.set)
  const grouped = useEditor((s) => s.grouped)
  const { beginGesture, endGesture } = useGesture()
  const drag = useRef<{ y: number; v: number } | null>(null)

  if (slot === null) {
    return (
      <button type="button" className="wt-cell wt-cell--empty wt-cell--macro" onClick={onFree} title={`Assign to Macro ${macro}`}>
        <span className="wt-cell__plus">+</span>
      </button>
    )
  }
  const dKey = `macro${macro}depth${slot}`
  const def = param(dKey)
  const norm = (depth - CENTER_DEPTH) / CENTER_DEPTH
  const pct = Math.min(100, Math.abs(norm) * 100)
  const pos = norm >= 0
  return (
    <div
      className={`wt-cell wt-cell--active wt-cell--macro ${pos ? 'wt-cell--mpos' : 'wt-cell--mneg'}`}
      title={`Macro ${macro} · slot ${slot}: drag vertically (Shift = fine), double-click = zero`}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.wt-cell__clear')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        beginGesture()
        drag.current = { y: e.clientY, v: depth }
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        const sens = e.shiftKey ? 1.2 : 5
        set(dKey, Math.max(0, Math.min(1024, Math.round(drag.current.v + (drag.current.y - e.clientY) * sens))))
      }}
      onPointerUp={() => {
        if (!drag.current) return
        drag.current = null
        endGesture()
      }}
      onPointerCancel={() => {
        if (!drag.current) return
        drag.current = null
        endGesture()
      }}
      onDoubleClick={() => set(dKey, CENTER_DEPTH)}
    >
      <div
        className={`wt-cell__bar ${pos ? 'wt-cell__bar--mpos' : 'wt-cell__bar--mneg'}`}
        style={{ width: `${pct * 0.5}%`, left: pos ? '50%' : `${50 - pct * 0.5}%` }}
      />
      <span className="wt-cell__val">{formatValue(def, depth)}</span>
      <span className="wt-cell__slot">#{slot}</span>
      <button
        type="button"
        className="wt-cell__clear"
        title="Remove this assignment"
        onClick={(e) => {
          e.stopPropagation()
          grouped(`Clear Macro ${macro} #${slot}`, () => {
            set(`macro${macro}target${slot}`, 0)
            set(dKey, CENTER_DEPTH)
          })
        }}
      >
        ×
      </button>
    </div>
  )
}

export function MacroAssignView() {
  useEditor((s) => s.sync?.revision)
  const patch = useEditor((s) => s.sync?.patch ?? null)
  const set = useEditor((s) => s.set)
  const grouped = useEditor((s) => s.grouped)
  const setMacroName = useEditor((s) => s.setMacroName)
  const [extra, setExtra] = useState<number[]>([])
  const [notice, setNotice] = useState('')
  const reveal = useEditor((s) => s.reveal)
  const highlightDest = reveal?.module === 'macros' && patch && /^macro\d+target\d+$/.test(reveal.rowKey)
    ? patch.get(reveal.rowKey)
    : 0
  const highlightMacro = reveal?.module === 'macros' && /^macro(\d+)target\d+$/.test(reveal.rowKey)
    ? Number(reveal.rowKey.match(/^macro(\d+)/)?.[1] ?? 0)
    : 0
  const hitRef = useRef<HTMLTableRowElement>(null)

  // Scroll the jumped-to target row into view whenever a badge / context menu asks for it.
  useEffect(() => {
    if (highlightDest) hitRef.current?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
  }, [highlightDest, reveal?.nonce])

  const tgtChoices = useMemo(() => choicesOf(param('macro1target1')), [])
  const label = useMemo(() => new Map(tgtChoices), [tgtChoices])

  if (!patch) return null

  // (dest -> macro -> slot)
  const cells = new Map<number, Map<number, number>>()
  const order: number[] = []
  for (const m of range(MACROS)) {
    for (const s of range(MACRO_SLOTS)) {
      const dest = patch.get(`macro${m}target${s}`)
      if (!dest) continue
      if (!cells.has(dest)) {
        cells.set(dest, new Map())
        order.push(dest)
      }
      if (!cells.get(dest)!.has(m)) cells.get(dest)!.set(m, s)
    }
  }
  const rows = [...order, ...extra.filter((d) => !cells.has(d))]
  const used = (m: number) => range(MACRO_SLOTS).filter((s) => patch.get(`macro${m}target${s}`)).length
  const totalUsed = range(MACROS).reduce((n, m) => n + used(m), 0)

  const assign = (macro: number, dest: number) => {
    const slot = freeMacroSlot(patch, macro)
    if (slot === undefined) {
      setNotice(`Macro ${macro} is full (8/8 assignments). Remove one first.`)
      return
    }
    setNotice('')
    grouped(`Assign Macro ${macro} → ${label.get(dest) ?? dest}`, () => {
      set(`macro${macro}target${slot}`, dest)
      set(`macro${macro}depth${slot}`, CENTER_DEPTH + 160)
    })
  }

  const clearRow = (dest: number) => {
    grouped(`Clear row ${label.get(dest) ?? dest}`, () => {
      for (const m of range(MACROS))
        for (const s of range(MACRO_SLOTS))
          if (patch.get(`macro${m}target${s}`) === dest) {
            set(`macro${m}target${s}`, 0)
            set(`macro${m}depth${s}`, CENTER_DEPTH)
          }
    })
    setExtra((x) => x.filter((d) => d !== dest))
  }

  return (
    <div className="wt-wrap">
      <div className="wt-toolbar">
        <div className="wt-stats">
          <span className="wt-badge wt-badge--macro">{totalUsed} / {MACROS * MACRO_SLOTS} Assigned</span>
          <span className="wt-hint">
            Rows = targets · columns = Macro 1–8 · drag a cell vertically for depth · double-click = zero
          </span>
        </div>
        <div className="wt-add">
          <TargetPicker
            choices={tgtChoices}
            onPick={(d) => {
              setNotice('')
              setExtra((x) => (x.includes(d) ? x : [...x, d]))
            }}
          />
        </div>
      </div>
      {notice && <div className="ma-notice">{notice}</div>}

      <div className="wt-grid-scroll">
        <table className="wt-grid">
          <thead>
            <tr>
              <th className="wt-corner">Target</th>
              {range(MACROS).map((m) => (
                <th key={m} className="wt-col wt-col--macro ma-head">
                  <ParamControl paramKey={`macro${m}panelvalue`} label="" />
                  <input
                    className="ma-name"
                    value={patch.macroName(m)}
                    maxLength={16}
                    onChange={(e) => setMacroName(m, e.target.value)}
                    aria-label={`Macro ${m} name`}
                  />
                  <span className={`ma-count ${used(m) >= MACRO_SLOTS ? 'ma-count--full' : ''}`}>
                    M{m} · {used(m)}/{MACRO_SLOTS}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={MACROS + 1} className="wt-empty">
                  No macro assignments yet. Click <strong>+ Add Target</strong>, or right-click any knob in Overview →
                  “Assign to Macro”.
                </td>
              </tr>
            )}
            {rows.map((dest) => (
              <tr key={dest} ref={dest === highlightDest ? hitRef : undefined} className={dest === highlightDest ? 'wt-row--highlight-macro' : ''}>
                <th className="wt-row-head" title={label.get(dest)}>
                  <span className="ma-rowname">{label.get(dest) ?? `Target ${dest}`}</span>
                  <button type="button" className="ma-rowclear" title="Remove this target from all macros" onClick={() => clearRow(dest)}>
                    ×
                  </button>
                </th>
                {range(MACROS).map((m) => {
                  const slot = cells.get(dest)?.get(m) ?? null
                  return (
                    <td key={m} className={dest === highlightDest && m === highlightMacro ? 'wt-td--highlight wt-td--highlight-macro' : ''}>
                      <DepthCell
                        macro={m}
                        slot={slot}
                        depth={slot ? patch.get(`macro${m}depth${slot}`) : CENTER_DEPTH}
                        onFree={() => assign(m, dest)}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
