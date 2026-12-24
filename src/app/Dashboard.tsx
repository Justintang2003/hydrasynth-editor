import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ParamControl } from './controls/ParamControl'
import { ModuleDisplay } from './ModuleDisplay'
import { useEditor } from './store'
import { startModDrag, startModDragDirect, startModPick, type DragSource } from './modDrag'
import { clearModHover, clearModHoverSource, getModHover, setModHoverSource, subscribeModHover } from './modHover'
import { destinationKeysForSourceTokens, sourceTokensForDestination } from '../ui/modDestinations'
import { getLiveDelta, getLiveSourceValue, liveParamValue, subscribeLiveMod } from './liveMod'
import { ScopeCard } from './ScopeCard'
import { choicesOf, formatValue } from '../params/display'
import { cutoffHz } from '../ui/filterResponse'
import { PARAM_BY_KEY, param, type Patch } from '../params/patch'
import { isMaxJweb, onExpressivePrefs, sendExpressivePrefs } from '../midi/maxBridge'
import { ALL_PATCHING_CATEGORIES, PatchCablesOverlay, type PatchingFilter } from './PatchCablesOverlay'
import { WaveContextMenu } from './WavePicker'
import { toUiRect } from './uiScale'
import { isMotionActive, useMotionState } from './motionPrefs'

function usePatch(): Patch | null {
  useEditor((s) => s.sync?.revision)
  return useEditor((s) => s.sync?.patch ?? null)
}

function CardHead({
  title,
  moduleId,
  onDetail,
  right,
  dragSource,
}: {
  title: string
  moduleId?: string
  onDetail?: (id: string) => void
  right?: React.ReactNode
  /** With ⌘ held, dragging this title starts a mod-source drag onto a target control. */
  dragSource?: DragSource
}) {
  const dragHint = dragSource
    ? `Open full ${title} editor · ⌘-drag (or Mod mode) onto a knob to modulate it` +
      (dragSource.shifted ? ` · ⇧⌘-drag for ${dragSource.shifted.label}` : '')
    : `Open full ${title} editor`
  const sourceTokens = dragSource
    ? [`${dragSource.kind}:${dragSource.id}`, ...(dragSource.shifted ? [`${dragSource.kind}:${dragSource.shifted.id}`] : [])].join(' ')
    : undefined
  return (
    <div className="dash-card__head">
      {moduleId && onDetail ? (
        <button
          type="button"
          className={`dash-card__title-btn${dragSource ? ' dash-card__title-btn--source' : ''}`}
          title={dragHint}
          data-mod-source={sourceTokens}
          onPointerEnter={() => {
            if (sourceTokens) setModHoverSource(sourceTokens)
          }}
          onPointerLeave={() => {
            if (sourceTokens) clearModHoverSource(sourceTokens)
          }}
          onPointerDown={(e) => {
            if (dragSource) startModDrag(e, dragSource)
          }}
          onClick={() => onDetail(moduleId)}
        >
          {title}
        </button>
      ) : (
        <span className="dash-card__title">{title}</span>
      )}
      {right}
    </div>
  )
}

function P({
  k,
  label,
  onContextMenu,
}: {
  k: string
  label?: string
  onContextMenu?: (e: React.MouseEvent) => void
}) {
  return <ParamControl paramKey={k} label={label} onContextMenu={onContextMenu} />
}

function OscRow({
  n,
  patch,
  onDetail,
  onWaveContext,
}: {
  n: 1 | 2
  patch: Patch
  onDetail: (id: string) => void
  onWaveContext: (e: React.MouseEvent, key: string) => void
}) {
  const m1 = n === 1 ? 1 : 3
  const m2 = n === 1 ? 2 : 4
  const scanMode = patch.get(`osc${n}mode`) === 1
  return (
    <section className="dash-osc-row">
      <div className="dash-card dash-osc-card">
        <CardHead title={`OSC ${n}`} moduleId={`osc${n}`} onDetail={onDetail} />
        <div className="dash-plot dash-plot--osc">
          <ModuleDisplay module={`osc${n}`} />
        </div>
        {/* Mode dropdowns first, then all five oscillator knobs in one clean row (as in the detail page). */}
        <div className="osc-selects">
          <P k={`osc${n}mode`} label="Mode" />
          <P k={`osc${n}bitreduction`} label="Bit" />
        </div>
        <div className="osc-knobs">
          <div className={`osc-dim ${scanMode ? 'is-dim' : ''}`} title={scanMode ? 'Wave is active in Single mode' : undefined}>
            <P k={`osc${n}type`} label="Wave" onContextMenu={(e) => onWaveContext(e, `osc${n}type`)} />
          </div>
          <P k={`osc${n}semi`} label="Semi" />
          <P k={`osc${n}cent`} label="Cent" />
          <div className={`osc-dim ${scanMode ? '' : 'is-dim'}`} title={scanMode ? undefined : 'WaveScan is active in WaveScan mode'}>
            <P k={`osc${n}wavscan`} label="Scan" />
          </div>
          <P k={`osc${n}keytrack`} label="Key" />
        </div>
      </div>

      <MutantCard n={m1} patch={patch} onDetail={onDetail} />
      <MutantCard n={m2} patch={patch} onDetail={onDetail} />

      <div className="dash-card dash-mix-col">
        <CardHead title="MIX" moduleId="mixer" onDetail={onDetail} />
        <div className="dash-knobs dash-knobs--col">
          <P k={`mixerosc${n}vol`} label="Vol" />
          <P k={`mixerosc${n}pan`} label="Pan" />
          <P k={`mixerosc${n}filterratio`} label="Filter" />
        </div>
      </div>
    </section>
  )
}

function MutantCard({ n, patch, onDetail }: { n: number; patch: Patch; onDetail: (id: string) => void }) {
  const mode = patch.get(`mutant${n}mode`)
  const srcKey = mode === 0 ? `mutant${n}sourcefmlin` : mode === 1 ? `mutant${n}sourceoscsync` : null
  return (
    <div className="dash-card dash-mut-card">
      <CardHead title={`MUT ${n}`} moduleId={`mutant${n}`} onDetail={onDetail} />
      <div className="dash-knobs dash-knobs--mut">
        <P k={`mutant${n}mode`} label="Mode" />
        {srcKey && <P k={srcKey} label="Src" />}
        <div className="dash-pair">
          <P k={`mutant${n}ratio`} label="Ratio" />
          <P k={`mutant${n}feedback`} label="Fdbk" />
        </div>
        <div className="dash-pair">
          <P k={`mutant${n}depth`} label="Depth" />
          <P k={`mutant${n}wet`} label="Mix" />
        </div>
      </div>
    </div>
  )
}

const FX_COMPRESSOR = 8

/** PRE FX / POST FX card: Type, Preset (Sidechain on the Compressor), the active type's five
 *  parameters (whose names and widgets depend on the type) and Dry/Wet — all eight on the overview. */
function FxCard({ side, patch, onDetail }: { side: 'pre' | 'post'; patch: Patch; onDetail: (id: string) => void }) {
  const p = `${side}fx`
  const type = patch.get(`${p}type`)
  // Knob 2 shares one patch byte: Preset for the types that have presets, Sidechain on the Compressor.
  const knob2Key = type === FX_COMPRESSOR ? `${p}sidechain` : `${p}${type}preset`
  const knob2Label = type === FX_COMPRESSOR ? 'Sidechain' : 'Preset'
  const hasKnob2 = type > 0 && PARAM_BY_KEY.has(knob2Key)
  // Lo-Fi / Tremolo have a second choice param (param 3): give that one a single-column tile so
  // the whole card (Preset 2 cols + 5 params + Mix) still fits in two rows.
  const paramKeys = type === 0 ? [] : [1, 2, 3, 4, 5].map((i) => `${p}${type}param${i}`)
  const choiceCount = (hasKnob2 ? 1 : 0) + paramKeys.filter((k) => PARAM_BY_KEY.get(k)?.widget === 'choice').length
  const twoSelects = type > 0 && choiceCount >= 2
  return (
    <div className="dash-card dash-fx-card">
      {/* The effect type lives in the card header (compact dropdown); the card holds the other
          seven controls in a 4-per-row mini grid: Preset, Param 1-5, Mix. */}
      <CardHead title={side === 'pre' ? 'PRE FX' : 'POST FX'} moduleId={p} onDetail={onDetail} right={<P k={`${p}type`} label="" />} />
      <div className={`fx-grid4 fx-grid4--mini${twoSelects ? ' fx-grid4--two-selects' : ''}`}>
        {hasKnob2 && <P k={knob2Key} label={knob2Label} />}
        {type === 0 ? (
          <div className="fx-bypass-note">Bypass — pick a type to edit its parameters</div>
        ) : (
          [1, 2, 3, 4, 5].map((i) => <P key={i} k={`${p}${type}param${i}`} />)
        )}
        <P k={`${p}wet`} label="Mix" />
      </div>
    </div>
  )
}

/** Compact FILTER card (ENV-card sized): live response plot + mini knobs; the filter type is
 *  a compact dropdown in the card header. The plot shares its row with vertically stacked
 *  Vel Env / Keytrack knobs on the right, keeping the original plot height. */
/** Live cutoff frequency / resonance readout shown between the FILTER title and its graph. */
function FilterReadout({ n }: { n: 1 | 2 }) {
  const patch = usePatch()
  const motionState = useMotionState()
  const liveOn = isMotionActive(motionState, 'filterLive')
  useSyncExternalStore(subscribeLiveMod, () => {
    if (!patch) return ''
    return `${getLiveDelta(`filter${n}cutoff`).toFixed(4)}:${getLiveDelta(`filter${n}resonance`).toFixed(4)}`
  })
  if (!patch) return null
  const f = `filter${n}`
  const cutoff = liveOn ? liveParamValue(`${f}cutoff`, patch.get(`${f}cutoff`)) : patch.get(`${f}cutoff`)
  const resonance = liveOn ? liveParamValue(`${f}resonance`, patch.get(`${f}resonance`)) : patch.get(`${f}resonance`)
  const hz = cutoffHz(cutoff)
  const hzLabel = hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${Math.round(hz)} Hz`
  const resLabel = formatValue(param(`${f}resonance`), Math.round(resonance))
  return (
    <div className="dash-flt-readout" title="Live cutoff frequency and resonance">
      <span className="dash-flt-readout__label">CUTOFF</span>
      <span className="dash-flt-readout__value">{hzLabel}</span>
      <span className="dash-flt-readout__sep" aria-hidden="true" />
      <span className="dash-flt-readout__label">RES</span>
      <span className="dash-flt-readout__value">{resLabel}</span>
    </div>
  )
}

function FilterCard({ n, onDetail }: { n: 1 | 2; onDetail: (id: string) => void }) {
  const p = `filter${n}`
  return (
    <div className="dash-card dash-flt-card">
      <CardHead title={`FILTER ${n}`} moduleId={p} onDetail={onDetail} right={<P k={`${p}type`} label="" />} />
      <FilterReadout n={n} />
      <div className="dash-flt-main">
        <div className="dash-plot dash-plot--flt">
          <ModuleDisplay module={p} />
        </div>
        <div className="dash-flt-side">
          <P k={`${p}velenv`} label="Vel Env" />
          <P k={`${p}keytrack`} label="Keytrack" />
        </div>
      </div>
      <div className="dash-knobs dash-knobs--flt-mini">
        <P k={`${p}cutoff`} label="Cut" />
        <P k={`${p}resonance`} label="Res" />
        {n === 1 ? <P k="filter1drive" label="Drive" /> : <P k="filter2morph" label="Morph" />}
        <P k={`${p}env1amount`} label="Env 1" />
        <P k={`${p}lfo1amount`} label="LFO 1" />
      </div>
    </div>
  )
}

function EnvCard({ n, patch, onDetail }: { n: number; patch: Patch; onDetail: (id: string) => void }) {
  const sync = patch.get(`env${n}bpmsync`) ? 'on' : 'off'
  return (
    <div className="dash-card dash-env-card">
      <CardHead title={`ENV ${n}`} moduleId={`env${n}`} onDetail={onDetail} dragSource={{ kind: 'matrix', id: n, label: `Env ${n}` }} />
      <div className="dash-plot dash-plot--env">
        <ModuleDisplay module={`env${n}`} />
      </div>
      <div className="dash-knobs dash-knobs--env">
        <P k={`env${n}attacksync${sync}`} label="Atk" />
        <P k={`env${n}decaysync${sync}`} label="Dec" />
        <P k={`env${n}sustain`} label="Sus" />
        <P k={`env${n}releasesync${sync}`} label="Rel" />
      </div>
    </div>
  )
}

function LfoCard({ n, patch, onDetail }: { n: number; patch: Patch; onDetail: (id: string) => void }) {
  const sync = patch.get(`lfo${n}bpmsync`) ? 'on' : 'off'
  return (
    <div className="dash-card dash-lfo-card">
      {/* Mod-matrix sources: Env 1–5 = 1–5, LFO 1–5 = 6–10, LFO 1–5 Unipolar = 11–15 (Shift at drag start). */}
      <CardHead
        title={`LFO ${n}`}
        moduleId={`lfo${n}`}
        onDetail={onDetail}
        dragSource={{
          kind: 'matrix',
          id: 5 + n,
          label: `LFO ${n}`,
          shifted: { id: 10 + n, label: `LFO ${n} Unipolar` },
        }}
      />
      <div className="dash-plot dash-plot--lfo">
        <ModuleDisplay module={`lfo${n}`} />
      </div>
      <div className="dash-lfo-top">
        <P k={`lfo${n}wave`} label="Wave" />
        <P k={`lfo${n}ratesync${sync}`} label="Rate" />
        <P k={`lfo${n}bpmsync`} label="Sync" />
        <P k={`lfo${n}trigsync`} label="Trig" />
      </div>
      <div className="dash-lfo-bot">
        <P k={`lfo${n}delaysync${sync}`} label="Delay" />
        <P k={`lfo${n}fadeinsync${sync}`} label="Fade" />
        <P k={`lfo${n}phase`} label="Phase" />
        <P k={`lfo${n}level`} label="Lvl" />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------------------------
// Expressive modulation sources card (bottom bar): every expressive input as a draggable chip.
// The full names are looked up from the synth's own mod-source table (choices 16) so the chips
// always match what the Mod Matrix stores; `short` is only the compact on-chip caption.
// ---------------------------------------------------------------------------------------------
const MOD_SOURCE_NAMES = new Map(choicesOf(param('modmatrix1modsource')))

type ExpressiveSource = { id: number; short: string; hint: string }

/** Matrix sources 16–34 (Chan Aftertouch … Voice Mod+), in table order. */
export const EXPRESSIVE_SOURCES: ExpressiveSource[] = [
  { id: 16, short: 'Chan AT', hint: 'Channel aftertouch: pressure applied after a key is held' },
  { id: 17, short: 'Poly AT', hint: 'Polyphonic aftertouch: pressure on each held key individually' },
  { id: 18, short: 'Keytrack', hint: 'Keytrack: keyboard position of the last played note' },
  { id: 19, short: 'Vel On', hint: 'Note-On velocity: how hard the last note was struck' },
  { id: 20, short: 'Vel Off', hint: 'Note-Off velocity: how fast the last note was released' },
  { id: 21, short: 'Pitch Whl', hint: 'Pitch wheel (pitch bender) position' },
  { id: 22, short: 'Mod Whl', hint: 'Mod wheel (MIDI CC 1)' },
  { id: 23, short: 'Ribbon Abs', hint: 'Ribbon controller: absolute finger position along the strip' },
  { id: 24, short: 'Ribbon Uni', hint: 'Ribbon controller: unipolar position, starting at the left end' },
  { id: 25, short: 'Ribbon Rel', hint: 'Ribbon controller: movement relative to where the touch started' },
  { id: 26, short: 'Expr Ped', hint: 'Expression pedal (MIDI CC 11)' },
  { id: 27, short: 'Sustain', hint: 'Sustain pedal (MIDI CC 64): full while the pedal is down' },
  { id: 28, short: 'Mod In 1', hint: 'Signal arriving at the MOD IN 1 input' },
  { id: 29, short: 'Mod In 2', hint: 'Signal arriving at the MOD IN 2 input' },
  { id: 30, short: 'MPE-X', hint: 'MPE X axis (slide) of the touched note' },
  { id: 31, short: 'MPE-Y Abs', hint: 'MPE Y axis (pressure), absolute value' },
  { id: 32, short: 'MPE-Y Rel', hint: 'MPE Y axis (pressure), relative to where the note started' },
  { id: 33, short: 'Voice Mod', hint: 'Voice Mod modulation source' },
  { id: 34, short: 'Voice Mod+', hint: 'Voice Mod+ – the “+” variant of the Voice Mod source' },
]

const EXPR_PREFS_MAP_KEY = 'hydrasynth.expressiveSourcesByPatch.v1'
const EXPR_SAVED_CCS_KEY = 'hydrasynth.expressiveSavedCcs.v1'
const DEFAULT_EXPR_IDS = EXPRESSIVE_SOURCES.map((s) => s.id)
const CC_SOURCE_BASE = 35

type CustomCcSource = { cc: number; label: string }
type ExpressivePrefs = {
  visibleIds: number[]
  customCcs: CustomCcSource[]
}

function sanitizeCustomCcList(raw: unknown): CustomCcSource[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<number>()
  const out: CustomCcSource[] = []
  for (const item of raw) {
    if (!item || typeof (item as { cc?: unknown }).cc !== 'number') continue
    const cc = Math.round((item as { cc: number }).cc)
    if (cc < 0 || cc > 127 || seen.has(cc)) continue
    seen.add(cc)
    const rawLabel = (item as { label?: unknown }).label
    const label = typeof rawLabel === 'string' ? rawLabel.trim().slice(0, 16) : ''
    out.push({ cc, label })
  }
  return out
}

function defaultExprPrefs(): ExpressivePrefs {
  return { visibleIds: [...DEFAULT_EXPR_IDS], customCcs: [] }
}

function isDefaultExprPrefs(prefs: ExpressivePrefs): boolean {
  return (
    prefs.customCcs.length === 0 &&
    prefs.visibleIds.length === DEFAULT_EXPR_IDS.length &&
    DEFAULT_EXPR_IDS.every((id) => prefs.visibleIds.includes(id))
  )
}

function sanitizeExprPrefs(raw: Partial<ExpressivePrefs> | null | undefined): ExpressivePrefs {
  if (!raw || !Array.isArray(raw.visibleIds)) return defaultExprPrefs()
  const allowed = new Set(DEFAULT_EXPR_IDS)
  const visibleIds = [...new Set(raw.visibleIds.filter((id): id is number => typeof id === 'number' && allowed.has(id)))]
  const customCcs = sanitizeCustomCcList(raw.customCcs)
  return { visibleIds, customCcs }
}

function loadExprPrefsMap(): Record<string, ExpressivePrefs> {
  try {
    const raw = JSON.parse(localStorage.getItem(EXPR_PREFS_MAP_KEY) ?? 'null') as Record<string, Partial<ExpressivePrefs>> | null
    if (!raw || typeof raw !== 'object') return {}
    const out: Record<string, ExpressivePrefs> = {}
    for (const [k, v] of Object.entries(raw)) out[k] = sanitizeExprPrefs(v)
    return out
  } catch {
    return {}
  }
}

function loadSavedCcs(): CustomCcSource[] {
  try {
    const raw = JSON.parse(localStorage.getItem(EXPR_SAVED_CCS_KEY) ?? 'null')
    const saved = sanitizeCustomCcList(raw)
    const seen = new Set(saved.map((c) => c.cc))
    // Migrate any custom CCs already stored in per-patch prefs into the global library.
    const map = loadExprPrefsMap()
    let migrated = false
    for (const prefs of Object.values(map)) {
      for (const c of prefs.customCcs) {
        if (!seen.has(c.cc)) {
          seen.add(c.cc)
          saved.push(c)
          migrated = true
        }
      }
    }
    if (migrated) saveSavedCcs(saved)
    return saved
  } catch {
    return []
  }
}

function saveSavedCcs(list: CustomCcSource[]): void {
  try {
    localStorage.setItem(EXPR_SAVED_CCS_KEY, JSON.stringify(list))
  } catch {
    // ignore quota / private-mode storage errors
  }
}

function loadExprPrefs(patchKey: string): ExpressivePrefs {
  const map = loadExprPrefsMap()
  return map[patchKey] ?? defaultExprPrefs()
}

function saveExprPrefs(patchKey: string, prefs: ExpressivePrefs): void {
  try {
    const map = loadExprPrefsMap()
    if (isDefaultExprPrefs(prefs)) delete map[patchKey]
    else map[patchKey] = prefs
    localStorage.setItem(EXPR_PREFS_MAP_KEY, JSON.stringify(map))
    if (isMaxJweb()) sendExpressivePrefs({ v: 1, savedCcs: loadSavedCcs(), byPatch: map })
  } catch {
    // ignore quota / private-mode storage errors
  }
}

function pushExprPrefsToDisk(savedCcs: CustomCcSource[], byPatch: Record<string, ExpressivePrefs>): void {
  if (isMaxJweb()) sendExpressivePrefs({ v: 1, savedCcs, byPatch })
}

function expressiveSource(def: ExpressiveSource): DragSource {
  return { kind: 'matrix', id: def.id, label: MOD_SOURCE_NAMES.get(def.id) ?? def.short }
}

/** Scale grid columns, rows, font size, dot size, and padding when fewer chips are shown. */
function exprGridStyle(count: number): React.CSSProperties {
  let cols = 4
  let font = '9.5px'
  let dot = '4px'
  let gap = '2px 3px'
  let pad = '0 3px'
  if (count <= 1) {
    cols = 1; font = '16px'; dot = '8px'; gap = '4px'; pad = '0 10px'
  } else if (count === 2) {
    cols = 2; font = '13.5px'; dot = '7px'; gap = '4px 6px'; pad = '0 8px'
  } else if (count <= 4) {
    cols = 2; font = '12.5px'; dot = '6px'; gap = '4px 5px'; pad = '0 7px'
  } else if (count <= 6) {
    cols = 2; font = '11.5px'; dot = '5.5px'; gap = '3px 5px'; pad = '0 6px'
  } else if (count <= 9) {
    cols = 3; font = '11px'; dot = '5px'; gap = '3px 4px'; pad = '0 5px'
  } else if (count <= 12) {
    cols = 3; font = '10.5px'; dot = '4.5px'; gap = '3px 4px'; pad = '0 4px'
  } else if (count <= 16) {
    cols = 4; font = '10px'; dot = '4.5px'; gap = '2.5px 3.5px'; pad = '0 3.5px'
  } else if (count > 20) {
    cols = count > 24 ? 5 : 4; font = '9px'; dot = '3.5px'; gap = '2px 2.5px'; pad = '0 2.5px'
  }
  const rows = Math.max(1, Math.ceil(Math.max(1, count) / cols))
  return {
    '--expr-cols': String(cols),
    '--expr-rows': String(rows),
    '--expr-font': font,
    '--expr-dot': dot,
    '--expr-gap': gap,
    '--expr-pad': pad,
  } as React.CSSProperties
}

/** Live activity dot per chip: how strongly the source is currently moving (0…1). Values are
 *  painted straight onto the chips at 20 Hz, so the live MIDI traffic never re-renders React. */
function useLiveDots(ref: React.RefObject<HTMLDivElement | null>, key?: string | number, liveAllowed = true) {
  useEffect(() => {
    if (!liveAllowed) {
      ref.current?.querySelectorAll<HTMLElement>('.mod-src-chip').forEach((chip) => {
        chip.dataset.liveKey = '0'
        chip.dataset.sign = 'pos'
        chip.style.setProperty('--lv', '0')
      })
      return
    }
    const stopLive = subscribeLiveMod(() => {})
    const paint = () => {
      const chips = ref.current?.querySelectorAll<HTMLElement>('.mod-src-chip')
      if (!chips) return
      chips.forEach((chip) => {
        const raw = getLiveSourceValue(Number(chip.dataset.source))
        const v = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0
        const level = Math.round(Math.abs(v) * 20) / 20
        const liveKey = `${level}${v < 0 ? '-' : '+'}`
        if (chip.dataset.liveKey === liveKey) return
        chip.dataset.liveKey = liveKey
        chip.dataset.sign = v < 0 ? 'neg' : 'pos'
        chip.style.setProperty('--lv', String(level))
      })
    }
    paint()
    const timer = window.setInterval(paint, 50)
    return () => {
      window.clearInterval(timer)
      stopLive()
    }
  }, [ref, key, liveAllowed])
}

function ExpressiveSourcesDialog({
  open,
  prefs,
  savedCcs,
  onChange,
  onSaveCc,
  onDeleteSavedCc,
  onClose,
}: {
  open: boolean
  prefs: ExpressivePrefs
  savedCcs: CustomCcSource[]
  onChange: (updater: ExpressivePrefs | ((prev: ExpressivePrefs) => ExpressivePrefs)) => void
  onSaveCc: (entry: CustomCcSource) => void
  onDeleteSavedCc: (cc: number) => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [ccInput, setCcInput] = useState('')
  const [ccLabel, setCcLabel] = useState('')
  const [ccError, setCcError] = useState<string | null>(null)

  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])

  const visibleSet = new Set(prefs.visibleIds)
  const activeCcSet = new Set(prefs.customCcs.map((c) => c.cc))

  const toggleBuiltin = (id: number) => {
    onChange((prev) => {
      const set = new Set(prev.visibleIds)
      const nextIds = set.has(id)
        ? prev.visibleIds.filter((x) => x !== id)
        : DEFAULT_EXPR_IDS.filter((x) => x === id || set.has(x))
      return { ...prev, visibleIds: nextIds }
    })
  }

  const toggleSavedCc = (item: CustomCcSource) => {
    onChange((prev) => {
      const exists = prev.customCcs.some((c) => c.cc === item.cc)
      if (exists) {
        return { ...prev, customCcs: prev.customCcs.filter((c) => c.cc !== item.cc) }
      }
      return { ...prev, customCcs: [...prev.customCcs, item] }
    })
  }

  const addCustomCc = () => {
    const trimmed = ccInput.trim()
    if (!/^\d+$/.test(trimmed)) {
      setCcError('Enter a CC number from 0 to 127')
      return
    }
    const cc = Number(trimmed)
    if (cc < 0 || cc > 127) {
      setCcError('CC number must be between 0 and 127')
      return
    }
    const label = ccLabel.trim().slice(0, 16)
    const existing = savedCcs.find((c) => c.cc === cc)
    const entry: CustomCcSource = { cc, label: label || existing?.label || '' }
    setCcError(null)
    onSaveCc(entry)
    onChange((prev) => {
      const rest = prev.customCcs.filter((c) => c.cc !== cc)
      return { ...prev, customCcs: [...rest, entry] }
    })
    setCcInput('')
    setCcLabel('')
  }

  const removeSavedCc = (cc: number) => {
    onDeleteSavedCc(cc)
    onChange((prev) => ({ ...prev, customCcs: prev.customCcs.filter((c) => c.cc !== cc) }))
  }

  return (
    <dialog
      ref={dialogRef}
      className="write-dialog expr-dialog"
      aria-labelledby="expr-dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="expr-dialog__head">
        <h2 id="expr-dialog-title">Customize Expressive Sources</h2>
        <span className="expr-dialog__count">{prefs.visibleIds.length + prefs.customCcs.length} shown</span>
      </div>
      <p className="expr-dialog__sub">
        Saved per patch (defaults to all 19 sources). Fewer buttons automatically grow larger.
      </p>

      <div className="expr-dialog__section">
        <div className="expr-dialog__section-head">
          <span>Built-in Sources</span>
          <div className="expr-dialog__quick">
            <button type="button" onClick={() => onChange({ ...prefs, visibleIds: [...DEFAULT_EXPR_IDS] })}>
              All
            </button>
            <button type="button" onClick={() => onChange({ ...prefs, visibleIds: [] })}>
              None
            </button>
            <button type="button" onClick={() => onChange(defaultExprPrefs())}>
              Reset
            </button>
          </div>
        </div>
        <div className="expr-dialog__grid">
          {EXPRESSIVE_SOURCES.map((def) => {
            const on = visibleSet.has(def.id)
            return (
              <button
                key={def.id}
                type="button"
                className={`expr-dialog__toggle${on ? ' is-on' : ''}`}
                aria-pressed={on}
                title={def.hint}
                onClick={() => toggleBuiltin(def.id)}
              >
                <span className="expr-dialog__check" aria-hidden="true">{on ? '✓' : ''}</span>
                <span>{def.short}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="expr-dialog__section">
        <div className="expr-dialog__section-head">
          <span>Custom MIDI CC (0–127)</span>
        </div>
        <form
          className="expr-dialog__cc-form"
          onSubmit={(e) => {
            e.preventDefault()
            addCustomCc()
          }}
        >
          <input
            type="number"
            min={0}
            max={127}
            step={1}
            placeholder="CC #"
            value={ccInput}
            aria-label="MIDI CC number (0 to 127)"
            onChange={(e) => {
              setCcInput(e.target.value)
              if (ccError) setCcError(null)
            }}
          />
          <input
            type="text"
            maxLength={16}
            placeholder="Label (optional)"
            value={ccLabel}
            aria-label="Optional short label for this CC"
            onChange={(e) => setCcLabel(e.target.value)}
          />
          <button type="submit">Add CC</button>
        </form>
        {ccError && <div className="expr-dialog__error">{ccError}</div>}
        {savedCcs.length > 0 ? (
          <div className="expr-dialog__cc-list" role="group" aria-label="Saved custom CCs">
            {savedCcs.map((item) => {
              const on = activeCcSet.has(item.cc)
              const text = item.label ? `${item.label} (CC ${item.cc})` : `CC ${item.cc}`
              return (
                <div key={item.cc} className={`expr-dialog__cc-chip${on ? ' is-on' : ''}`}>
                  <button
                    type="button"
                    className="expr-dialog__cc-toggle"
                    aria-pressed={on}
                    title={on ? `Hide ${text} on this patch` : `Show ${text} on this patch`}
                    onClick={() => toggleSavedCc(item)}
                  >
                    <span className="expr-dialog__check" aria-hidden="true">{on ? '✓' : ''}</span>
                    <span>{text}</span>
                  </button>
                  <button
                    type="button"
                    className="expr-dialog__cc-del"
                    aria-label={`Delete saved CC ${item.cc}`}
                    title={`Delete CC ${item.cc} from saved library`}
                    onClick={() => removeSavedCc(item.cc)}
                  >
                    ×
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="expr-dialog__empty-cc">No custom CCs saved yet. Added CCs stay here for every patch.</div>
        )}
      </div>

      <div className="write-dialog__actions">
        <button type="button" className="expr-dialog__done" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  )
}

/** Bottom-bar card of expressive modulation sources (matrix sources 16–34 + custom CCs). A plain
 *  press on a chip starts a modulation drag at once (no ⌘ / Mod button needed): drop it on a knob
 *  to create the route, or tap the chip and then click a knob. Enter / Space on a focused chip
 *  starts the same click-a-target mode from the keyboard. */
function ExpressiveSourcesCard() {
  const gridRef = useRef<HTMLDivElement | null>(null)
  const motionState = useMotionState()
  const liveAllowed = isMotionActive(motionState, 'sourceDots')
  const patchOrigin = useEditor((s) => s.sync?.origin ?? s.lastSlot)
  const patchName = useEditor((s) => {
    void s.sync?.revision
    return s.sync?.patch?.name ?? ''
  })
  const patchKey = patchOrigin
    ? `slot:${patchOrigin.bank}:${patchOrigin.patch}`
    : patchName.trim()
      ? `name:${patchName.trim()}`
      : 'default'

  const [prefs, setPrefs] = useState<ExpressivePrefs>(() => loadExprPrefs(patchKey))
  const [savedCcs, setSavedCcs] = useState<CustomCcSource[]>(loadSavedCcs)
  const [editing, setEditing] = useState(false)
  const patchKeyRef = useRef(patchKey)
  patchKeyRef.current = patchKey

  // Sync from the Node bridge's on-disk copy (~/Library/Application Support/Hydrasynth Editor/expressive-sources.json)
  // so reloading/reinstalling the Max device (new random localhost port) never loses saved CCs or per-patch layouts.
  useEffect(() => {
    if (!isMaxJweb()) return
    return onExpressivePrefs((raw) => {
      if (!raw || typeof raw !== 'object') return
      const data = raw as { v?: unknown; savedCcs?: unknown; byPatch?: unknown }
      if (data.v !== 1) return
      const diskSaved = sanitizeCustomCcList(data.savedCcs)
      const diskMap: Record<string, ExpressivePrefs> = {}
      if (data.byPatch && typeof data.byPatch === 'object') {
        for (const [k, v] of Object.entries(data.byPatch as Record<string, Partial<ExpressivePrefs>>)) {
          diskMap[k] = sanitizeExprPrefs(v)
        }
      }
      // Mirror into localStorage and update React state.
      try {
        localStorage.setItem(EXPR_SAVED_CCS_KEY, JSON.stringify(diskSaved))
        localStorage.setItem(EXPR_PREFS_MAP_KEY, JSON.stringify(diskMap))
      } catch { /* ignore */ }
      setSavedCcs(diskSaved)
      setPrefs(diskMap[patchKeyRef.current] ?? defaultExprPrefs())
    })
  }, [])

  useEffect(() => {
    setPrefs(loadExprPrefs(patchKey))
  }, [patchKey])

  const updatePrefs = (updater: ExpressivePrefs | ((prev: ExpressivePrefs) => ExpressivePrefs)) => {
    setPrefs((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      saveExprPrefs(patchKey, next)
      return next
    })
  }

  const saveCcToLibrary = (entry: CustomCcSource) => {
    setSavedCcs((prev) => {
      const idx = prev.findIndex((c) => c.cc === entry.cc)
      const next = idx >= 0
        ? prev.map((c, i) => (i === idx ? entry : c))
        : [...prev, entry]
      saveSavedCcs(next)
      pushExprPrefsToDisk(next, loadExprPrefsMap())
      return next
    })
  }

  const deleteCcFromLibrary = (cc: number) => {
    const nextSaved = savedCcs.filter((c) => c.cc !== cc)
    saveSavedCcs(nextSaved)
    setSavedCcs(nextSaved)
    let map = loadExprPrefsMap()
    try {
      let changed = false
      for (const [k, v] of Object.entries(map)) {
        const filtered = v.customCcs.filter((c) => c.cc !== cc)
        if (filtered.length !== v.customCcs.length) {
          const updated = { ...v, customCcs: filtered }
          if (isDefaultExprPrefs(updated)) delete map[k]
          else map[k] = updated
          changed = true
        }
      }
      if (changed) localStorage.setItem(EXPR_PREFS_MAP_KEY, JSON.stringify(map))
    } catch {
      // ignore storage errors
    }
    pushExprPrefsToDisk(nextSaved, map)
  }

  const visibleSources = useMemo<ExpressiveSource[]>(() => {
    const visibleSet = new Set(prefs.visibleIds)
    const builtins = EXPRESSIVE_SOURCES.filter((def) => visibleSet.has(def.id))
    const custom: ExpressiveSource[] = prefs.customCcs.map((c) => ({
      id: CC_SOURCE_BASE + c.cc,
      short: c.label || `CC ${c.cc}`,
      hint: `Custom MIDI CC ${c.cc} modulation source`,
    }))
    return [...builtins, ...custom]
  }, [prefs])

  useLiveDots(gridRef, visibleSources.map((s) => s.id).join(','), liveAllowed)

  return (
    <div className="dash-card dash-expr-card">
      <CardHead
        title="EXPRESSIVE SOURCES"
        right={
          <div className="expr-head-right">
            <button
              type="button"
              className="expr-edit-btn"
              title="Customize visible expressive sources and add custom MIDI CCs"
              aria-label="Edit expressive sources"
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
          </div>
        }
      />
      {visibleSources.length > 0 ? (
        <div
          className="mod-src-chips"
          ref={gridRef}
          role="group"
          aria-label="Expressive modulation sources"
          style={exprGridStyle(visibleSources.length)}
        >
          {visibleSources.map((def) => {
            const source = expressiveSource(def)
            const how = 'Drag onto a knob to modulate it, or click here and then click a knob'
            return (
              <button
                key={def.id}
                type="button"
                className="mod-src-chip"
                data-source={def.id}
                data-mod-source={`matrix:${def.id}`}
                title={`${source.label} — ${def.hint}. ${how}.`}
                aria-label={`${source.label} modulation source: ${def.hint}. ${how}.`}
                onPointerEnter={() => setModHoverSource(`matrix:${def.id}`)}
                onPointerLeave={() => clearModHoverSource(`matrix:${def.id}`)}
                onPointerDown={(e) => {
                  startModDragDirect(e, source)
                }}
                onClick={(e) => {
                  // Keyboard activation (Enter / Space) has no pointer press: go straight to picking.
                  if (e.detail === 0) startModPick(source, e.currentTarget)
                }}
              >
                <span className="mod-src-chip__dot" aria-hidden="true" />
                <span className="mod-src-chip__label">{def.short}</span>
              </button>
            )
          })}
        </div>
      ) : (
        <div className="expr-empty" ref={gridRef}>
          <span>No sources selected.</span>
          <button type="button" onClick={() => setEditing(true)}>Edit</button>
        </div>
      )}
      <ExpressiveSourcesDialog
        open={editing}
        prefs={prefs}
        savedCcs={savedCcs}
        onChange={updatePrefs}
        onSaveCc={saveCcToLibrary}
        onDeleteSavedCc={deleteCcFromLibrary}
        onClose={() => setEditing(false)}
      />
    </div>
  )
}

/** Tiny illustrative arpeggio pattern: notes as piano-roll bars on an octave grid. */
function ArpDiagram({ patch }: { patch: Patch }) {
  const enabled = patch.get('arpenable') !== 0
  const mode = Math.round(patch.get('arpmode')) // 0 Up, 1 Down, 2/3 Up-Down, 4 Order, 5 Random, 6 Chord, 7 Phrase
  const octaves = Math.max(1, Math.min(6, Math.round(patch.get('arpoctave'))))
  const gate = Math.max(5, Math.min(100, patch.get('arpgate'))) / 100
  const ratchet = Math.max(0, patch.get('arpratchet'))
  const chance = Math.max(0, Math.min(100, patch.get('arpchance'))) / 100
  const swing = Math.max(50, Math.min(75, patch.get('arpswing')))
  const lengthRaw = Math.round(patch.get('arplength'))
  const steps = lengthRaw > 0 ? Math.min(12, lengthRaw) : 8
  const W = 120
  const H = 32
  const x0 = 4
  const x1 = W - 4
  const yTop = 4
  const yBot = H - 5
  const chord = [0, 4, 7, 11]
  const notes: number[] = []
  for (let o = 0; o < octaves; o++) for (const c of chord) notes.push(o * 12 + c)
  const maxPitch = Math.max(1, (octaves - 1) * 12 + 11)
  const n = notes.length
  const rand = (i: number, salt = 0) => {
    const v = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453
    return v - Math.floor(v)
  }
  const noteIndexAt = (i: number): number | number[] => {
    if (mode === 6) return notes.map((_, idx) => idx)
    if (mode === 5) return Math.floor(rand(i, 1) * n) % n
    if (mode === 4) {
      const perm = [0, 2, 1, 3]
      const base = Math.floor(i / 4) * 4
      return Math.min(n - 1, base + perm[i % 4])
    }
    if (mode === 7) return Math.round(((Math.sin(i * 1.15 + 0.6) * 0.5 + 0.5) * (n - 1)))
    if (mode === 0) return i % n
    if (mode === 1) return (n - 1) - (i % n)
    const period = Math.max(1, 2 * n - 2)
    const k = i % period
    return k < n ? k : period - k
  }
  const spacing = (x1 - x0) / steps
  const swingOffset = ((swing - 50) / 25) * spacing * 0.18
  const barW = Math.max(1.4, spacing * (0.32 + 0.45 * gate) - 0.8)
  const sub = 1 + Math.min(3, Math.round((ratchet / 127) * 3))
  const bars: JSX.Element[] = []
  for (let i = 0; i < steps; i++) {
    const idx = noteIndexAt(i)
    const indices = Array.isArray(idx) ? idx : [idx]
    const stepOpacity = chance >= 1 || rand(i, 3) <= chance ? 0.92 : 0.24
    const bx = x0 + i * spacing + (i % 2 === 1 ? swingOffset : 0) + 0.3
    const availW = Math.max(1, Math.min(barW, x1 - bx))
    for (const ni of indices) {
      const pitch = notes[Math.max(0, Math.min(n - 1, ni))] ?? 0
      const y = yBot - (pitch / maxPitch) * (yBot - yTop)
      const subW = Math.max(0.45, (availW - (sub - 1) * 0.45) / sub)
      for (let r = 0; r < sub; r++) {
        bars.push(
          <rect
            key={`${i}-${ni}-${r}`}
            x={bx + r * (subW + 0.45)}
            y={y - (indices.length > 4 ? 0.6 : 0.9)}
            width={subW}
            height={indices.length > 4 ? 1.2 : 1.8}
            rx="0.6"
            className="arp-diagram__bar"
            opacity={stepOpacity * (mode === 6 ? 0.8 : 1)}
          />,
        )
      }
    }
  }
  return (
    <svg
      className={`arp-diagram${enabled ? '' : ' is-off'}`}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-label="Arpeggiator pattern preview"
      role="img"
    >
      {[0, 0.5, 1].map((f) => (
        <line
          key={f}
          x1={x0}
          x2={x1}
          y1={yTop + (yBot - yTop) * f}
          y2={yTop + (yBot - yTop) * f}
          className="arp-diagram__grid"
        />
      ))}
      {bars}
      {!enabled && (
        <text x={x1 - 2} y={11} textAnchor="end" className="arp-diagram__off">
          OFF
        </text>
      )}
    </svg>
  )
}

export function Dashboard({
  onDetail,
  showPatching = false,
  patchingFilter = new Set(ALL_PATCHING_CATEGORIES),
}: {
  onDetail: (moduleId: string) => void
  showPatching?: boolean
  patchingFilter?: PatchingFilter
}) {
  const patch = usePatch()
  const revision = useEditor((s) => s.sync?.revision)
  const rootRef = useRef<HTMLDivElement>(null)
  const hover = useSyncExternalStore(subscribeModHover, getModHover)
  const set = useEditor((s) => s.set)
  const [waveMenu, setWaveMenu] = useState<{ key: string; rect: { left: number; top: number; bottom: number } } | null>(null)
  const openWaveContext = (e: React.MouseEvent, key: string) => {
    e.preventDefault()
    e.stopPropagation()
    const r = toUiRect((e.currentTarget as HTMLElement).getBoundingClientRect())
    setWaveMenu({ key, rect: { left: r.left, top: r.top, bottom: r.bottom } })
  }

  // Paint the related controls when a source or destination is hovered; DOM classes avoid
  // re-rendering every control on the overview.
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const clear = () => {
      root.querySelectorAll('.mod-related-dest').forEach((el) => el.classList.remove('mod-related-dest'))
      root.querySelectorAll('.mod-related-source').forEach((el) => el.classList.remove('mod-related-source'))
    }
    clear()
    if (!patch || (!hover.source && !hover.destination)) return clear
    const destKeys = new Set<string>()
    const sourceTokens = new Set<string>()
    if (hover.source) {
      for (const key of destinationKeysForSourceTokens(patch, hover.source.split(/\s+/))) destKeys.add(key)
    }
    if (hover.destination) {
      for (const token of sourceTokensForDestination(patch, hover.destination)) sourceTokens.add(token)
    }
    if (destKeys.size > 0) {
      root.querySelectorAll<HTMLElement>('.param-shell[data-param]').forEach((el) => {
        if (el.dataset.param && destKeys.has(el.dataset.param)) el.classList.add('mod-related-dest')
      })
    }
    if (sourceTokens.size > 0) {
      root.querySelectorAll<HTMLElement>('[data-mod-source]').forEach((el) => {
        const tokens = (el.dataset.modSource ?? '').split(/\s+/).filter(Boolean)
        if (tokens.some((t) => sourceTokens.has(t))) el.classList.add('mod-related-source')
      })
    }
    return clear
  }, [hover, patch, revision])

  // Clear stale hover state on Escape, scroll, window blur, or when leaving the overview.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearModHover()
    }
    const onScroll = () => clearModHover()
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('blur', onScroll)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('blur', onScroll)
      clearModHover()
    }
  }, [])

  if (!patch) return null

  const delaySync = patch.get('delaybpmsync') ? 'on' : 'off'
  const macroName = (m: number) => {
    try {
      const s = patch.macroName(m)
      return s && s.trim() ? s.trim() : `Macro ${m}`
    } catch {
      return `Macro ${m}`
    }
  }
  const shortMacroName = (raw: string, maxLen = 8): string => {
    const cleaned = raw.trim().replace(/[\s\-_]+$/, '')
    if (!cleaned) return raw
    if (cleaned.length <= maxLen) return cleaned

    const ABBR: Record<string, string> = {
      attack: 'Atk', decay: 'Dec', sustain: 'Sus', release: 'Rel',
      cutoff: 'Cut', filter: 'Flt', resonance: 'Res', drive: 'Drv',
      chorus: 'Cho', delay: 'Dly', reverb: 'Rev', flanger: 'Flg',
      phaser: 'Phs', tremolo: 'Trem', vibrato: 'Vib', darken: 'Dark',
      bright: 'Brt', stretch: 'Str', rhythm: 'Rhy', blur: 'Blr',
      scan: 'Scn', rate: 'Rt', speed: 'Spd', depth: 'Dpt',
      amount: 'Amt', level: 'Lvl', volume: 'Vol', pitch: 'Pch',
      octave: 'Oct', feedback: 'Fbk', morph: 'Mrp', wave: 'Wv',
      width: 'Wid', detune: 'Det', glide: 'Gld', stereo: 'St',
      distortion: 'Dst', balance: 'Bal', center: 'Ctr', shimmer: 'Shm',
      macro: 'M', modulate: 'Mod', modulation: 'Mod', bend: 'Bnd',
    }
    const splitTokens = (s: string) =>
      s
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
        .split(/[\s\-_/]+/)
        .filter(Boolean)

    const tokens = splitTokens(cleaned)
    const abbrTokens = tokens.map((t) => {
      const hit = ABBR[t.toLowerCase()]
      if (!hit) return t
      return t === t.toUpperCase() ? hit.toUpperCase() : hit
    })

    // 1. Try abbreviated tokens joined with space.
    const spaced = abbrTokens.join(' ')
    if (spaced.length <= maxLen) return spaced

    // 2. Try abbreviated tokens joined tightly (no spaces).
    const tight = abbrTokens.join('')
    if (tight.length <= maxLen) return tight

    // 3. Compress longer tokens by dropping interior vowels, keeping budget fair across tokens.
    const budget = Math.max(2, Math.floor(maxLen / Math.max(1, tokens.length)))
    const compressed = abbrTokens.map((t) => {
      if (t.length <= budget) return t
      const noVowel = t[0] + t.slice(1).replace(/[aeiouAEIOU]/g, '')
      return (noVowel.length >= 2 ? noVowel : t).slice(0, budget)
    })
    const joined = compressed.join('')
    return (joined.length <= maxLen ? joined : tight).slice(0, maxLen)
  }

  return (
    <div className="dash" ref={rootRef} onPointerLeave={() => clearModHover()}>
      {/* MAIN TWO-COLUMN AREA */}
      <div className="dash-main">
        {/* LEFT COLUMN: OSC 1-3 + MUT 1-4 + NOISE + RING */}
        <div className="dash-col-left">
          <OscRow n={1} patch={patch} onDetail={onDetail} onWaveContext={openWaveContext} />
          <OscRow n={2} patch={patch} onDetail={onDetail} onWaveContext={openWaveContext} />

          <section className="dash-osc-row dash-osc-row--3">
            <div className="dash-card dash-osc-card">
              <CardHead title="OSC 3" moduleId="osc3" onDetail={onDetail} />
              <div className="dash-plot dash-plot--osc">
                <ModuleDisplay module="osc3" />
              </div>
              {/* OSC 3 has no Mode / WaveScan: one select + four knobs, same two-row rhythm. */}
              <div className="osc-selects osc-selects--one">
                <P k="osc3bitreduction" label="Bit" />
              </div>
              <div className="osc-knobs osc-knobs--four">
                <P k="osc3type" label="Wave" onContextMenu={(e) => openWaveContext(e, 'osc3type')} />
                <P k="osc3semi" label="Semi" />
                <P k="osc3cent" label="Cent" />
                <P k="osc3keytrack" label="Key" />
              </div>
            </div>

            <div className="dash-card dash-mix-col">
              <CardHead title="MIX" moduleId="mixer" onDetail={onDetail} />
              <div className="dash-knobs dash-knobs--col">
                <P k="mixerosc3vol" label="Vol" />
                <P k="mixerosc3pan" label="Pan" />
                <P k="mixerosc3filterratio" label="Filter" />
              </div>
            </div>

            <div className="dash-card dash-noise-card">
              <CardHead title="NOISE" moduleId="ringnoise" onDetail={onDetail} />
              <div className="dash-knobs dash-knobs--col">
                <P k="noisetype" label="Type" />
                <P k="mixernoisepan" label="Pan" />
                <P k="mixernoisefilterratio" label="Filter" />
                <P k="mixernoisevol" label="Vol" />
              </div>
            </div>

            <div className="dash-card dash-ring-card">
              <CardHead title="RING" moduleId="ringnoise" onDetail={onDetail} />
              <div className="dash-knobs dash-knobs--col">
                <P k="ringmodsource1" label="Src 1" />
                <P k="ringmodsource2" label="Src 2" />
                <P k="ringmoddepth" label="Depth" />
                <P k="mixerringmodvol" label="Vol" />
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: ENVs / FILTERS + AMP + FX / LFOs */}
        <div className="dash-col-right">
          {/* ENV 1-5 */}
          <div className="dash-env-row">
            {[1, 2, 3, 4, 5].map((n) => (
              <EnvCard key={n} n={n} patch={patch} onDetail={onDetail} />
            ))}
          </div>

          {/* Middle band: left = FILTER 1 | FILTER 2 (big, side by side) with AMP underneath;
              right = DELAY | REVERB over PRE FX | POST FX (2×2). */}
          <div className="dash-mid-band">
            <div className="band-filters">
              <FilterCard n={1} onDetail={onDetail} />
              <FilterCard n={2} onDetail={onDetail} />
              <div className="band-bottom-row">
                <div className="dash-card dash-amp-card">
                  <CardHead title="AMP" moduleId="amp" onDetail={onDetail} />
                  <div className="dash-knobs dash-knobs--row">
                    <P k="amplevel" label="Level" />
                    <P k="amplfo2amount" label="LFO 2" />
                    <P k="ampvelenv" label="Vel" />
                  </div>
                </div>
                <div className="dash-card dash-mixer-card">
                  <CardHead title="MIXER" moduleId="mixer" onDetail={onDetail} />
                  <div className="dash-knobs dash-mixer-levels">
                    <P k="mixerosc1vol" label="Osc 1" />
                    <P k="mixerosc2vol" label="Osc 2" />
                    <P k="mixerosc3vol" label="Osc 3" />
                    <P k="mixerringmodvol" label="Ring Mod" />
                    <P k="mixernoisevol" label="Noise" />
                  </div>
                </div>
              </div>
            </div>

            <div className="dash-fx-quad">
              <div className="dash-card dash-dly-card">
                <CardHead title="DELAY" moduleId="delay" onDetail={onDetail} right={<P k="delaytype" label="" />} />
                <div className="fx-grid3">
                  <P k="delaybpmsync" label="Sync" />
                  <P k={`delaytimesync${delaySync}`} label="Time" />
                  <P k="delayfeedback" label="Fdbk" />
                  <P k="delayfeedtone" label="Feed" />
                  <P k="delaywettone" label="Tone" />
                  <P k="delaywet" label="Mix" />
                </div>
              </div>

              <div className="dash-card dash-rev-card">
                <CardHead title="REVERB" moduleId="reverb" onDetail={onDetail} right={<P k="reverbtype" label="" />} />
                <div className="fx-grid3">
                  <P k="reverbpredelay" label="Pre" />
                  <P k="reverbtime" label="Time" />
                  <P k="reverbtone" label="Tone" />
                  <P k="reverbhidamp" label="HiD" />
                  <P k="reverblodamp" label="LoD" />
                  <P k="reverbwet" label="Mix" />
                </div>
              </div>

              <FxCard side="pre" patch={patch} onDetail={onDetail} />
              <FxCard side="post" patch={patch} onDetail={onDetail} />
            </div>
          </div>

          {/* LFO 1-5 */}
          <div className="dash-lfo-row">
            {[1, 2, 3, 4, 5].map((n) => (
              <LfoCard key={n} n={n} patch={patch} onDetail={onDetail} />
            ))}
          </div>
        </div>
      </div>

      {/* BOTTOM FULL-WIDTH BAR: ARP | MACROS 1-8 | VOICES | EXPRESSIVE SOURCES | OSCILLOSCOPE */}
      <div className="dash-bottom">
        <div className="dash-card dash-arp-card">
          <CardHead title="ARPEGGIATOR" moduleId="arp" onDetail={onDetail} />
          <div className="arp-content">
            <div className="arp-row--top">
              <div className="fx-select-row fx-select-row--three arp-selects">
                <P k="arpenable" label="" />
                <P k="arpdivision" label="" />
                <P k="arpmode" label="" />
              </div>
              <div className="arp-diagram-wrap">
                <ArpDiagram patch={patch} />
              </div>
            </div>
            <div className="fx-knob-grid arp-knobs">
              <P k="arpoctave" label="Oct" />
              <P k="arpgate" label="Gate" />
              <P k="arpratchet" label="Ratch" />
              <P k="arpchance" label="Chnc" />
              <P k="arplength" label="Len" />
              <P k="arpswing" label="Swing" />
            </div>
          </div>
        </div>

        <div className="dash-card dash-macro-card">
          <CardHead title="MACROS 1–8" moduleId="macros" onDetail={onDetail} />
          <div className="dash-grid4x2">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((m) => (
              <div
                key={m}
                className="macro-drag-wrap"
                data-mod-source={`macro:${m}`}
                title={`${macroName(m)} · ⌘-drag (or Mod mode) onto a knob to assign this macro`}
                onPointerEnter={() => setModHoverSource(`macro:${m}`)}
                onPointerLeave={() => clearModHoverSource(`macro:${m}`)}
                onPointerDown={(e) => startModDrag(e, { kind: 'macro', id: m, label: macroName(m) })}
              >
                <P k={`macro${m}panelvalue`} label={shortMacroName(macroName(m))} />
              </div>
            ))}
          </div>
        </div>

        <div className="dash-card dash-voice-card">
          <CardHead title="VOICES" moduleId="voice" onDetail={onDetail} />
          <div className="dash-grid4x2">
            <P k="voicepolyphony" label="Poly" />
            <P k="voicedensity" label="Dens" />
            <P k="voicedetune" label="Det" />
            <P k="voicestereomode" label="StMd" />
            <P k="voicestereowidth" label="Width" />
            <P k="voiceanalogfeel" label="Anlg" />
            <P k="voiceglide" label="Glide" />
            <P k="voiceglidetime" label="GTime" />
          </div>
        </div>

        <ExpressiveSourcesCard />

        <ScopeCard />
      </div>
      {showPatching && (
        <PatchCablesOverlay rootRef={rootRef} patch={patch} revision={revision} hover={hover} filter={patchingFilter} />
      )}
      {waveMenu && (
        <WaveContextMenu
          paramKey={waveMenu.key}
          rect={waveMenu.rect}
          onPick={(v) => set(waveMenu.key, v)}
          onClose={() => setWaveMenu(null)}
        />
      )}
    </div>
  )
}
