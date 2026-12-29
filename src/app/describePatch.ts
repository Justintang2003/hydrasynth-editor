import { formatValue } from '../params/display'
import { PARAM_BY_KEY, type Patch } from '../params/patch'

export interface ActiveModRoute {
  slot: number
  source: string
  target: string
  depth: string
}

export interface PatchSummary {
  name: string
  activeRoutes: ActiveModRoute[]
  text: string
}

function fmt(patch: Patch, key: string): string | null {
  const def = PARAM_BY_KEY.get(key)
  if (!def) return null
  return formatValue(def, patch.get(key))
}

function safeGet(patch: Patch, key: string): number {
  return PARAM_BY_KEY.has(key) ? patch.get(key) : 0
}

/** Whether a named destination (e.g. "Mut 1 Dry/Wet", "Osc 1 Vol") is driven by any Mod Matrix or Macro slot. */
export function isDestinationModulated(patch: Patch, targetName: string): { mod: boolean; macros: number[] } {
  const want = targetName.toLowerCase()
  let mod = false
  for (let slot = 1; slot <= 32; slot++) {
    const srcId = safeGet(patch, `modmatrix${slot}modsource`)
    const tgtId = safeGet(patch, `modmatrix${slot}modtarget`)
    if (srcId === 0 || tgtId === 0) continue
    const tgt = (fmt(patch, `modmatrix${slot}modtarget`) ?? '').toLowerCase()
    if (tgt === want) {
      mod = true
      break
    }
  }
  const macros: number[] = []
  for (let m = 1; m <= 8; m++) {
    for (let s = 1; s <= 8; s++) {
      const tgtId = safeGet(patch, `macro${m}target${s}`)
      if (tgtId === 0) continue
      const tgt = (fmt(patch, `macro${m}target${s}`) ?? '').toLowerCase()
      if (tgt === want) {
        macros.push(m)
        break
      }
    }
  }
  return { mod, macros }
}

export function describePatch(patch: Patch): PatchSummary {
  const lines: string[] = []
  const name = patch.name?.trim() || 'Untitled'
  lines.push(`Patch: "${name}"`)

  // Voice (real keys from generated.ts)
  const voiceParts: string[] = []
  const poly = fmt(patch, 'voicepolyphony')
  if (poly) voiceParts.push(poly)
  const density = safeGet(patch, 'voicedensity')
  if (density > 0) voiceParts.push(`Density ${fmt(patch, 'voicedensity')}`)
  const detune = safeGet(patch, 'voicedetune')
  if (detune > 0) voiceParts.push(`Detune ${fmt(patch, 'voicedetune')}`)
  const glide = fmt(patch, 'voiceglide')
  if (glide && glide !== 'Off') voiceParts.push(`Glide ${glide} ${fmt(patch, 'voiceglidetime') ?? ''}`.trim())
  const analog = safeGet(patch, 'voiceanalogfeel')
  if (analog > 0) voiceParts.push(`AnalogFeel ${fmt(patch, 'voiceanalogfeel')}`)
  if (safeGet(patch, 'voicewarmmode') === 1) voiceParts.push('Warm')
  if (voiceParts.length) lines.push(`Voice: ${voiceParts.join(', ')}`)

  // Active Mod Matrix Routes (read first so OSCs faded in by Mod Matrix are still listed)
  const activeRoutes: ActiveModRoute[] = []
  const usedSources = new Set<string>()
  const usedTargets = new Set<string>()
  for (let slot = 1; slot <= 32; slot++) {
    const srcId = safeGet(patch, `modmatrix${slot}modsource`)
    const tgtId = safeGet(patch, `modmatrix${slot}modtarget`)
    if (srcId === 0 || tgtId === 0) continue
    const source = fmt(patch, `modmatrix${slot}modsource`) ?? `#${srcId}`
    const target = fmt(patch, `modmatrix${slot}modtarget`) ?? `#${tgtId}`
    const depth = fmt(patch, `modmatrix${slot}depth`) ?? String(safeGet(patch, `modmatrix${slot}depth`))
    activeRoutes.push({ slot, source, target, depth })
    usedSources.add(source)
    usedTargets.add(target)
  }

  // Active Macro bindings (1..8, slots 1..8)
  const macroLines: string[] = []
  const macroTargets = new Map<string, string[]>()
  for (let m = 1; m <= 8; m++) {
    const valStr = fmt(patch, `macro${m}panelvalue`) ?? '0'
    const mName = patch.macroName(m)?.trim()
    const targets: string[] = []
    for (let s = 1; s <= 8; s++) {
      const tgtId = safeGet(patch, `macro${m}target${s}`)
      if (tgtId === 0) continue
      const tgt = fmt(patch, `macro${m}target${s}`) ?? `#${tgtId}`
      const depth = fmt(patch, `macro${m}depth${s}`) ?? String(safeGet(patch, `macro${m}depth${s}`))
      targets.push(`${tgt} (${depth})`)
      const list = macroTargets.get(tgt) ?? []
      list.push(`Macro ${m}`)
      macroTargets.set(tgt, list)
    }
    if (targets.length) {
      const label = mName ? `Macro ${m} "${mName}"` : `Macro ${m}`
      macroLines.push(`  ${label} [${valStr}]: ${targets.join(', ')}`)
    }
  }

  // Active Oscillators (from Mixer vol > 0 OR faded in via Mod Matrix / Macro)
  const oscLines: string[] = []
  for (const n of [1, 2, 3]) {
    const vol = safeGet(patch, `mixerosc${n}vol`)
    const tgtName = `Osc ${n} Vol`
    const modVol = usedTargets.has(tgtName)
    const macroVol = macroTargets.get(tgtName) ?? []
    if (vol <= 0 && !modVol && macroVol.length === 0) continue
    const wave = fmt(patch, `osc${n}type`) ?? '?'
    const semi = fmt(patch, `osc${n}semi`) ?? '0'
    const mode = n <= 2 ? fmt(patch, `osc${n}mode`) : null
    const modeTag = mode && mode !== 'Single' ? ` (${mode})` : ''
    const tags: string[] = []
    if (vol <= 0 && modVol) tags.push('Mod')
    if (vol <= 0 && macroVol.length) tags.push(...macroVol)
    const viaTag = tags.length ? ` [via ${tags.join(' / ')}]` : ''
    oscLines.push(`OSC ${n}: ${wave}${modeTag}, Semi ${semi}, Vol ${fmt(patch, `mixerosc${n}vol`)}${viaTag}`)
  }
  const noiseVol = safeGet(patch, 'mixernoisevol')
  if (noiseVol > 0 || usedTargets.has('Noise Vol') || (macroTargets.get('Noise Vol') ?? []).length > 0) {
    const modTag = noiseVol <= 0 ? ' [via Mod/Macro]' : ''
    oscLines.push(`Noise: ${fmt(patch, 'noisetype') ?? 'White'}, Vol ${fmt(patch, 'mixernoisevol')}${modTag}`)
  }
  const ringVol = safeGet(patch, 'mixerringmodvol')
  if (ringVol > 0 || usedTargets.has('Ring Mod Vol') || (macroTargets.get('Ring Mod Vol') ?? []).length > 0) {
    const modTag = ringVol <= 0 ? ' [via Mod/Macro]' : ''
    oscLines.push(`Ring Mod: Vol ${fmt(patch, 'mixerringmodvol')}${modTag}`)
  }
  if (oscLines.length) lines.push(...oscLines)

  // Active Mutants (wet > 0 OR Wet controlled by Macro / Mod Matrix)
  for (const m of [1, 2, 3, 4]) {
    const wet = safeGet(patch, `mutant${m}wet`)
    const wetTargetName = `Mut ${m} Dry/Wet`
    const modWet = usedTargets.has(wetTargetName)
    const macroWetList = macroTargets.get(wetTargetName) ?? []
    if (wet <= 0 && !modWet && macroWetList.length === 0) continue
    const mode = fmt(patch, `mutant${m}mode`) ?? '?'
    const src = fmt(patch, `mutant${m}sourcefmlin`)
    const ratio = fmt(patch, `mutant${m}ratio`)
    const depth = fmt(patch, `mutant${m}depth`)
    const wetStr = fmt(patch, `mutant${m}wet`)
    const extras = [src ? `Src ${src}` : null, ratio ? `Ratio ${ratio}` : null, depth ? `Depth ${depth}` : null]
      .filter(Boolean)
      .join(', ')
    const tags: string[] = []
    if (macroWetList.length) tags.push(...macroWetList)
    if (modWet) tags.push('Mod')
    const viaTag = tags.length ? ` [via ${tags.join(' / ')}]` : ''
    lines.push(`MUT ${m}: ${mode} (${extras}, Wet ${wetStr}${viaTag})`)
  }

  // Filters
  const fRoute = fmt(patch, 'mixerfilterrouting')
  if (fRoute) lines.push(`Filter Routing: ${fRoute}`)
  for (const f of [1, 2]) {
    const model = fmt(patch, `filter${f}type`) ?? fmt(patch, `filter${f}mode`)
    const cutoff = fmt(patch, `filter${f}cutoff`)
    const res = fmt(patch, `filter${f}resonance`)
    const drive = fmt(patch, `filter${f}drive`)
    const parts = [model, cutoff ? `Cutoff ${cutoff}` : null, res ? `Res ${res}` : null, drive ? `Drive ${drive}` : null]
      .filter(Boolean)
      .join(', ')
    if (parts) lines.push(`Filter ${f}: ${parts}`)
  }

  // Envelopes (always show ENV 2 Amp, plus any ENV referenced by Mod Matrix)
  for (const e of [1, 2, 3, 4, 5]) {
    if (e !== 2 && !usedSources.has(`Env ${e}`)) continue
    const sync = safeGet(patch, `env${e}bpmsync`) === 1
    const a = fmt(patch, sync ? `env${e}attacksyncon` : `env${e}attacksyncoff`) ?? '?'
    const d = fmt(patch, sync ? `env${e}decaysyncon` : `env${e}decaysyncoff`) ?? '?'
    const s = fmt(patch, `env${e}sustain`) ?? '?'
    const r = fmt(patch, sync ? `env${e}releasesyncon` : `env${e}releasesyncoff`) ?? '?'
    const tag = e === 2 ? ' (Amp)' : ''
    lines.push(`ENV ${e}${tag}: A ${a} / D ${d} / S ${s} / R ${r}`)
  }

  // LFOs (only those referenced by Mod Matrix)
  for (const l of [1, 2, 3, 4, 5]) {
    if (!usedSources.has(`LFO ${l}`) && !usedSources.has(`LFO ${l}+`) && !usedSources.has(`LFO ${l} Unipolar`)) {
      continue
    }
    const wave = fmt(patch, `lfo${l}wave`) ?? '?'
    const sync = safeGet(patch, `lfo${l}bpmsync`) === 1
    const rate = fmt(patch, sync ? `lfo${l}ratesyncon` : `lfo${l}ratesyncoff`) ?? '?'
    const trig = fmt(patch, `lfo${l}trigsync`) ?? '?'
    const oneshot = fmt(patch, `lfo${l}oneshot`) ?? 'Off'
    const smooth = safeGet(patch, `lfo${l}smooth`)
    const phase = safeGet(patch, `lfo${l}phase`)
    const quantize = fmt(patch, `lfo${l}quantize`)
    const extraParts = [
      smooth > 0 ? `Smooth ${smooth}` : null,
      phase > 0 ? `Phase ${phase}°` : null,
      quantize && quantize !== 'Off' ? `Quant ${quantize}` : null,
    ].filter(Boolean)
    let line = `LFO ${l}: ${wave}, Rate ${rate}${sync ? ' (Sync)' : ''}, Trig ${trig}, OneShot ${oneshot}${extraParts.length ? `, ${extraParts.join(', ')}` : ''}`
    if (wave === 'Step') {
      const steps = safeGet(patch, `lfo${l}steps`) || 8
      const shown = Math.min(steps, 32)
      const vals: string[] = []
      for (let i = 1; i <= shown; i++) {
        vals.push(String(safeGet(patch, `lfo${l}step${i}`)))
      }
      line += `, Steps ${steps} [${vals.join(', ')}${steps > shown ? `, ...+${steps - shown}` : ''}]`
    }
    lines.push(line)
  }

  // Mod Matrix list
  if (activeRoutes.length) {
    lines.push('Mod Matrix:')
    for (const r of activeRoutes) {
      lines.push(`  #${r.slot} ${r.source} -> ${r.target} (${r.depth})`)
    }
    // Nested modulation chains (e.g. Matrix #10 modulating Matrix #9 Depth)
    const routeBySlot = new Map(activeRoutes.map((r) => [r.slot, r]))
    const chains: string[] = []
    for (const r of activeRoutes) {
      const m = /^Matrix (\d+) Depth$/i.exec(r.target)
      if (!m) continue
      const inner = routeBySlot.get(Number(m[1]))
      if (inner) {
        chains.push(`  ${r.source} scales [#${inner.slot} ${inner.source} -> ${inner.target}] (by ${r.depth})`)
      }
    }
    if (chains.length) {
      lines.push('Mod Chains (Nested):')
      lines.push(...chains)
    }
  }

  // Macros (non-empty assignments, collected above)
  if (macroLines.length) {
    lines.push('Macros:')
    lines.push(...macroLines)
  }

  // FX (non-bypass / wet > 0, with key shaping params)
  const preFx = fmt(patch, 'prefxtype')
  if (preFx && preFx !== 'Bypass') {
    lines.push(`Pre-FX: ${preFx}, Wet ${fmt(patch, 'prefxwet') ?? '?'}`)
  }
  const delayWet = safeGet(patch, 'delaywet')
  if (delayWet > 0) {
    const sync = safeGet(patch, 'delaybpmsync') === 1
    const time = fmt(patch, sync ? 'delaytimesyncon' : 'delaytimesyncoff') ?? '?'
    const fb = fmt(patch, 'delayfeedback') ?? '?'
    const tone = fmt(patch, 'delayfeedtone') ?? '?'
    lines.push(`Delay: ${fmt(patch, 'delaytype') ?? 'Delay'}, Time ${time}, FB ${fb}, Tone ${tone}, Wet ${fmt(patch, 'delaywet')}`)
  }
  const revWet = safeGet(patch, 'reverbwet')
  if (revWet > 0) {
    const rTime = fmt(patch, 'reverbtime') ?? '?'
    const pre = fmt(patch, 'reverbpredelay') ?? '?'
    const tone = fmt(patch, 'reverbtone') ?? '?'
    lines.push(`Reverb: ${fmt(patch, 'reverbtype') ?? 'Hall'}, Time ${rTime}, PreDelay ${pre}, Tone ${tone}, Wet ${fmt(patch, 'reverbwet')}`)
  }
  const postFx = fmt(patch, 'postfxtype')
  if (postFx && postFx !== 'Bypass') {
    lines.push(`Post-FX: ${postFx}, Wet ${fmt(patch, 'postfxwet') ?? '?'}`)
  }

  // Arpeggiator
  if (safeGet(patch, 'arpenable') === 1) {
    lines.push(
      `Arp: On, ${fmt(patch, 'arptempo') ?? '?'} BPM, ${fmt(patch, 'arpdivision') ?? '?'}, Gate ${fmt(patch, 'arpgate') ?? '?'}, Swing ${fmt(patch, 'arpswing') ?? '?'}`,
    )
  }

  return { name, activeRoutes, text: lines.join('\n') }
}
