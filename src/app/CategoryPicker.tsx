import { useEffect, useMemo, useRef, useState } from 'react'
import { toUiRect, uiViewport } from './uiScale'

function categorize(label: string, kind: 'target' | 'source'): string {
  const s = label.trim()
  if (/^cc\s*\d+/i.test(s)) return 'MIDI CC'
  if (kind === 'source') {
    if (/^env\s*\d/i.test(s) || /envelope/i.test(s)) return 'Envelopes'
    if (/^lfo\s*\d/i.test(s)) return 'LFOs'
    if (/^macro/i.test(s)) return 'Macros'
    if (/mod\s*in|poly|aftertouch|vel|ribbon|mod wheel|pitch|expr|sustain|mpe|glide|key/i.test(s)) return 'Expression & MIDI'
    if (/voice|rand|noise|osc|step/i.test(s)) return 'Synth / Mod'
    return 'Other'
  }
  if (/^filt(er)?\s*1/i.test(s)) return 'Filter 1'
  if (/^filt(er)?\s*2/i.test(s)) return 'Filter 2'
  if (/^(osc\s*\d\s*(vol|pan|f1\/2)|ring|noise|mix)/i.test(s)) return 'Mixer / Noise / RM'
  if (/^osc\s*1/i.test(s)) return 'Osc 1'
  if (/^osc\s*2/i.test(s)) return 'Osc 2'
  if (/^osc\s*3/i.test(s) || /^all osc/i.test(s)) return 'Osc 3 / All'
  if (/^mut(ant)?\s*1/i.test(s)) return 'Mutant 1'
  if (/^mut(ant)?\s*2/i.test(s)) return 'Mutant 2'
  if (/^mut(ant)?\s*3/i.test(s)) return 'Mutant 3'
  if (/^mut(ant)?\s*4/i.test(s)) return 'Mutant 4'
  if (/^mix|^ring|^noise/i.test(s)) return 'Mixer / Noise / RM'
  if (/^amp/i.test(s)) return 'Amp'
  if (/^env\s*\d/i.test(s)) return 'Envelopes'
  if (/^lfo\s*\d/i.test(s)) return 'LFOs'
  if (/^pre[-\s]*fx/i.test(s)) return 'Pre FX'
  if (/^post[-\s]*fx/i.test(s)) return 'Post FX'
  if (/^delay/i.test(s)) return 'Delay'
  if (/^reverb/i.test(s)) return 'Reverb'
  if (/^arp/i.test(s)) return 'Arpeggiator'
  if (/^matrix/i.test(s)) return 'Mod Matrix'
  if (/^macro/i.test(s)) return 'Macros'
  if (/^voice|^glide|^vibrato|^detune|^analog|^pitch/i.test(s)) return 'Voice'
  return 'Other'
}

const TARGET_ORDER = [
  'Filter 1', 'Filter 2', 'Osc 1', 'Osc 2', 'Osc 3 / All',
  'Mutant 1', 'Mutant 2', 'Mutant 3', 'Mutant 4', 'Mixer / Noise / RM',
  'Amp', 'Envelopes', 'LFOs', 'Pre FX', 'Delay', 'Reverb', 'Post FX',
  'Arpeggiator', 'Mod Matrix', 'Macros', 'Voice', 'Other', 'MIDI CC',
]

const SOURCE_ORDER = [
  'Envelopes', 'LFOs', 'Expression & MIDI', 'Macros', 'Synth / Mod', 'Other', 'MIDI CC',
]

export function CategoryPicker({
  choices,
  value,
  onChange,
  kind,
  placeholder,
}: {
  choices: [number, string][]
  value: number
  onChange: (v: number) => void
  kind: 'target' | 'source'
  placeholder?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [activeCat, setActiveCat] = useState<string>('')
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  const currentLabel = useMemo(() => {
    const hit = choices.find(([v]) => v === value)
    return hit ? hit[1] : (placeholder ?? 'Select…')
  }, [choices, value, placeholder])

  const grouped = useMemo(() => {
    const map = new Map<string, [number, string][]>()
    for (const [id, lbl] of choices) {
      if (id === 0 || !lbl) continue
      const cat = categorize(lbl, kind)
      if (!map.has(cat)) map.set(cat, [])
      map.get(cat)!.push([id, lbl])
    }
    const order = kind === 'target' ? TARGET_ORDER : SOURCE_ORDER
    return [...map.entries()].sort((a, b) => {
      const ia = order.indexOf(a[0])
      const ib = order.indexOf(b[0])
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib)
    })
  }, [choices, kind])

  const searchHits = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return null
    return choices
      .filter(([id, lbl]) => id > 0 && lbl && lbl.toLowerCase().includes(s))
      .slice(0, 120)
  }, [choices, q])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return
      setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [open])

  const openMenu = () => {
    if (!open && btnRef.current) {
      const r = toUiRect(btnRef.current.getBoundingClientRect())
      const vp = uiViewport()
      const popW = 360
      const popH = 310
      const left = Math.max(8, Math.min(r.left, vp.width - popW - 10))
      const top = r.bottom + 3 + popH > vp.height ? Math.max(8, r.top - popH - 3) : r.bottom + 3
      setPos({ left, top })
      setQ('')
      const curHit = choices.find(([id]) => id === value)
      setActiveCat(curHit ? categorize(curHit[1], kind) : (grouped[0]?.[0] ?? ''))
    }
    setOpen((v) => !v)
  }

  const activeItems = grouped.find(([c]) => c === activeCat)?.[1] ?? grouped[0]?.[1] ?? []

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="cat-trigger"
        onClick={openMenu}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="cat-trigger__label">{currentLabel}</span>
        <span className="cat-trigger__chev">▾</span>
      </button>
      {open && (
        <div ref={popRef} className="cat-pop" style={{ left: pos.left, top: pos.top }}>
          <input
            autoFocus
            className="cat-pop__search"
            placeholder={`Search ${kind}…`}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {searchHits ? (
            <div className="cat-pop__searchlist">
              {searchHits.length === 0 && <div className="ma-picker__none">No match</div>}
              {searchHits.map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  className={`cat-item ${id === value ? 'is-active' : ''}`}
                  onClick={() => {
                    onChange(id)
                    setOpen(false)
                  }}
                >
                  <span>{lbl}</span>
                  <span className="cat-item__tag">{categorize(lbl, kind)}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="cat-pop__cols">
              <div className="cat-pop__cats">
                {grouped.map(([cat, items]) => (
                  <button
                    key={cat}
                    type="button"
                    className={`cat-cat ${cat === activeCat ? 'is-active' : ''}`}
                    onMouseEnter={() => setActiveCat(cat)}
                    onClick={() => setActiveCat(cat)}
                  >
                    <span>{cat}</span>
                    <span className="cat-cat__arrow">›</span>
                    <span className="cat-cat__cnt">{items.length}</span>
                  </button>
                ))}
              </div>
              <div className="cat-pop__items">
                {activeItems.map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    className={`cat-item ${id === value ? 'is-active' : ''}`}
                    onClick={() => {
                      onChange(id)
                      setOpen(false)
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  )
}
