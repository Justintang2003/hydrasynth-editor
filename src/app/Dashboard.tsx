import { useEffect, useRef, useSyncExternalStore } from 'react'
import { ParamControl } from './controls/ParamControl'
import { ModuleDisplay } from './ModuleDisplay'
import { useEditor } from './store'
import { startModDrag, startModDragDirect, startModPick, type DragSource } from './modDrag'
import { clearModHover, clearModHoverSource, getModHover, setModHoverSource, subscribeModHover } from './modHover'
import { destinationKeysForSourceTokens, sourceTokensForDestination } from '../ui/modDestinations'
import { getLiveSourceValue, subscribeLiveMod } from './liveMod'
import { ScopeCard } from './ScopeCard'
import { choicesOf } from '../params/display'
import { PARAM_BY_KEY, param, type Patch } from '../params/patch'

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

function P({ k, label }: { k: string; label?: string }) {
  return <ParamControl paramKey={k} label={label} />
}

function OscRow({ n, patch, onDetail }: { n: 1 | 2; patch: Patch; onDetail: (id: string) => void }) {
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
            <P k={`osc${n}type`} label="Wave" />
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
function FilterCard({ n, onDetail }: { n: 1 | 2; onDetail: (id: string) => void }) {
  const p = `filter${n}`
  return (
    <div className="dash-card dash-flt-card">
      <CardHead title={`FILTER ${n}`} moduleId={p} onDetail={onDetail} right={<P k={`${p}type`} label="" />} />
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
        <P k={`lfo${n}bpmsync`} label="Sync" />
      </div>
      <div className="dash-lfo-bot">
        <P k={`lfo${n}ratesync${sync}`} label="Rate" />
        <P k={`lfo${n}trigsync`} label="Trig" />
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

function expressiveSource(def: ExpressiveSource): DragSource {
  return { kind: 'matrix', id: def.id, label: MOD_SOURCE_NAMES.get(def.id) ?? def.short }
}

/** Live activity dot per chip: how strongly the source is currently moving (0…1). Values are
 *  painted straight onto the chips at 20 Hz, so the live MIDI traffic never re-renders React. */
function useLiveDots(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const stopLive = subscribeLiveMod(() => {})
    const paint = () => {
      const chips = ref.current?.querySelectorAll<HTMLElement>('.mod-src-chip')
      if (!chips) return
      chips.forEach((chip) => {
        const raw = getLiveSourceValue(Number(chip.dataset.source))
        const v = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0
        const level = Math.round(Math.abs(v) * 20) / 20
        const key = `${level}${v < 0 ? '-' : '+'}`
        if (chip.dataset.liveKey === key) return
        chip.dataset.liveKey = key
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
  }, [ref])
}

/** Bottom-bar card of expressive modulation sources (matrix sources 16–34). A plain press on a
 *  chip starts a modulation drag at once (no ⌘ / Mod button needed): drop it on a knob to create
 *  the route, or tap the chip and then click a knob. Enter / Space on a focused chip starts the
 *  same click-a-target mode from the keyboard. */
function ExpressiveSourcesCard() {
  const gridRef = useRef<HTMLDivElement | null>(null)
  useLiveDots(gridRef)
  return (
    <div className="dash-card dash-expr-card">
      <CardHead title="EXPRESSIVE SOURCES" right={<span className="expr-mod-hint">drag onto a knob</span>} />
      <div className="mod-src-chips" ref={gridRef} role="group" aria-label="Expressive modulation sources">
        {EXPRESSIVE_SOURCES.map((def) => {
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
    </div>
  )
}

export function Dashboard({ onDetail }: { onDetail: (moduleId: string) => void }) {
  const patch = usePatch()
  const revision = useEditor((s) => s.sync?.revision)
  const rootRef = useRef<HTMLDivElement>(null)
  const hover = useSyncExternalStore(subscribeModHover, getModHover)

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

  return (
    <div className="dash" ref={rootRef} onPointerLeave={() => clearModHover()}>
      {/* MAIN TWO-COLUMN AREA */}
      <div className="dash-main">
        {/* LEFT COLUMN: OSC 1-3 + MUT 1-4 + NOISE + RING */}
        <div className="dash-col-left">
          <OscRow n={1} patch={patch} onDetail={onDetail} />
          <OscRow n={2} patch={patch} onDetail={onDetail} />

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
                <P k="osc3type" label="Wave" />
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
                <P k="mixernoisevol" label="Vol" />
                <P k="mixernoisepan" label="Pan" />
                <P k="mixernoisefilterratio" label="Filter" />
              </div>
            </div>

            <div className="dash-card dash-ring-card">
              <CardHead title="RING" moduleId="ringnoise" onDetail={onDetail} />
              <div className="dash-knobs dash-knobs--col">
                <P k="ringmoddepth" label="Depth" />
                <P k="ringmodsource1" label="Src 1" />
                <P k="ringmodsource2" label="Src 2" />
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
              <div className="dash-card dash-amp-card">
                <CardHead title="AMP" moduleId="amp" onDetail={onDetail} />
                <div className="dash-knobs dash-knobs--row">
                  <P k="amplevel" label="Level" />
                  <P k="amplfo2amount" label="LFO 2" />
                  <P k="ampvelenv" label="Vel" />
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
          <div className="fx-select-row fx-select-row--three">
            <P k="arpenable" label="On" />
            <P k="arpdivision" label="Div" />
            <P k="arpmode" label="Mode" />
          </div>
          <div className="fx-knob-grid">
            <P k="arpoctave" label="Oct" />
            <P k="arpgate" label="Gate" />
            <P k="arpratchet" label="Ratch" />
            <P k="arpchance" label="Chnc" />
            <P k="arplength" label="Len" />
            <P k="arpswing" label="Swing" />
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
                <P k={`macro${m}panelvalue`} label={macroName(m)} />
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
    </div>
  )
}
