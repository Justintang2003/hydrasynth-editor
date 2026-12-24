/**
 * Standalone browser MIDI router: forwards channel MIDI messages (Note, PolyAT, CC, PC,
 * Channel AT, Pitch Bend) from explicitly enabled external MIDI controllers to the connected
 * Hydrasynth output AND into the live modulation visualiser.
 *
 * - External ports use an ALLOWLIST (`enabledPortNames`) stored in localStorage, so they
 *   start OFF by default and only ports the user previously turned ON stay open next time.
 * - The Hydrasynth's own input port is shown in the list for visibility and activity LED,
 *   can toggle live modulation visuals, and is strictly blocked from Thru forwarding to
 *   prevent MIDI feedback loops.
 */

const STORAGE_KEY = 'hydrasynth.midiRouter.v2'
const ACTIVITY_MS = 220

export interface RouterPortInfo {
  id: string
  name: string
  enabled: boolean
  active: boolean
  /** True for the connected Hydrasynth itself (visuals only, never Thru-forwarded). */
  isSynth: boolean
}

export interface MidiRouterSnapshot {
  connected: boolean
  thruEnabled: boolean
  ports: RouterPortInfo[]
  anyActive: boolean
}

interface StoredPrefs {
  thruEnabled: boolean
  enabledPortNames: string[]
  synthVisualEnabled: boolean
}

function loadPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { thruEnabled: true, enabledPortNames: [], synthVisualEnabled: true }
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>
    return {
      thruEnabled: typeof parsed.thruEnabled === 'boolean' ? parsed.thruEnabled : true,
      enabledPortNames: Array.isArray(parsed.enabledPortNames)
        ? parsed.enabledPortNames.filter((x): x is string => typeof x === 'string')
        : [],
      synthVisualEnabled: typeof parsed.synthVisualEnabled === 'boolean' ? parsed.synthVisualEnabled : true,
    }
  } catch {
    return { thruEnabled: true, enabledPortNames: [], synthVisualEnabled: true }
  }
}

function savePrefs(prefs: StoredPrefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // ignore storage errors
  }
}

const prefs = loadPrefs()
const enabledNames = new Set<string>(prefs.enabledPortNames)
let thruEnabled = prefs.thruEnabled
let synthVisualEnabled = prefs.synthVisualEnabled

let activeAccess: MIDIAccess | null = null
let synthInputId: string | null = null
let synthInputName: string | null = null
let synthOutput: MIDIOutput | null = null
let onRawMidi: ((data: Uint8Array) => void) | null = null

const attached = new Map<string, { port: MIDIInput; name: string; isSynth: boolean; handler: (e: MIDIMessageEvent) => void }>()
const activityUntil = new Map<string, number>()
let activityTimer: number | null = null

const listeners = new Set<() => void>()
let cachedSnapshot: MidiRouterSnapshot = {
  connected: false,
  thruEnabled,
  ports: [],
  anyActive: false,
}

function buildSnapshot(): MidiRouterSnapshot {
  const now = performance.now()
  const ports: RouterPortInfo[] = []
  let anyActive = false
  for (const [id, entry] of attached) {
    const active = (activityUntil.get(id) ?? 0) > now
    if (active) anyActive = true
    ports.push({
      id,
      name: entry.name,
      enabled: entry.isSynth ? synthVisualEnabled : enabledNames.has(entry.name),
      active,
      isSynth: entry.isSynth,
    })
  }
  ports.sort((a, b) => {
    if (a.isSynth !== b.isSynth) return a.isSynth ? -1 : 1
    return a.name.localeCompare(b.name)
  })
  return {
    connected: activeAccess !== null && synthOutput !== null,
    thruEnabled,
    ports,
    anyActive,
  }
}

function emit() {
  cachedSnapshot = buildSnapshot()
  for (const l of listeners) l()
}

function persist() {
  savePrefs({
    thruEnabled,
    enabledPortNames: [...enabledNames],
    synthVisualEnabled,
  })
}

function scheduleActivityClear() {
  if (activityTimer !== null) return
  activityTimer = window.setTimeout(() => {
    activityTimer = null
    const now = performance.now()
    let hasMore = false
    for (const [id, until] of activityUntil) {
      if (until <= now) activityUntil.delete(id)
      else hasMore = true
    }
    emit()
    if (hasMore) scheduleActivityClear()
  }, ACTIVITY_MS)
}

function markActivity(id: string) {
  const wasActive = (activityUntil.get(id) ?? 0) > performance.now()
  activityUntil.set(id, performance.now() + ACTIVITY_MS)
  scheduleActivityClear()
  if (!wasActive) emit()
}

function handlePortMessage(portId: string, portName: string, isSynth: boolean, e: MIDIMessageEvent) {
  const data = e.data
  if (!data || data.length === 0) return
  // Ignore SysEx (0xF0..0xF7) and Realtime/Clock messages (0xF8..0xFF)
  const status = data[0] & 0xf0
  if (status < 0x80 || status >= 0xf0) return

  if (isSynth) {
    if (!synthVisualEnabled) return
    markActivity(portId)
    onRawMidi?.(data)
    // Never Thru-forward the synth's own input back to its output (prevents feedback loop).
    return
  }

  if (!enabledNames.has(portName)) return
  markActivity(portId)
  onRawMidi?.(data)

  if (thruEnabled && synthOutput && synthOutput.state === 'connected') {
    try {
      synthOutput.send(data)
    } catch {
      // ignore transient send errors on unplug
    }
  }
}

export function attachMidiRouter(
  access: MIDIAccess,
  synthInput: MIDIInput,
  output: MIDIOutput,
  liveMidiSink: (data: Uint8Array) => void,
) {
  disposeMidiRouter()
  activeAccess = access
  synthInputId = synthInput.id
  synthInputName = synthInput.name?.trim() || 'Hydrasynth'
  synthOutput = output
  onRawMidi = liveMidiSink
  syncMidiRouter()
}

export function syncMidiRouter() {
  if (!activeAccess) {
    emit()
    return
  }
  const activeIds = new Set<string>()
  for (const input of activeAccess.inputs.values()) {
    if (input.state !== 'connected') continue
    activeIds.add(input.id)
    if (!attached.has(input.id)) {
      const isSynth = input.id === synthInputId
      const name = isSynth
        ? (synthInputName || input.name?.trim() || 'Hydrasynth')
        : (input.name?.trim() || `MIDI Input ${input.id.slice(0, 6)}`)
      const handler = (e: MIDIMessageEvent) => handlePortMessage(input.id, name, isSynth, e)
      input.addEventListener('midimessage', handler)
      attached.set(input.id, { port: input, name, isSynth, handler })
    }
  }
  for (const [id, entry] of attached) {
    if (!activeIds.has(id)) {
      entry.port.removeEventListener('midimessage', entry.handler)
      attached.delete(id)
      activityUntil.delete(id)
    }
  }
  emit()
}

export function disposeMidiRouter() {
  for (const entry of attached.values()) {
    entry.port.removeEventListener('midimessage', entry.handler)
  }
  attached.clear()
  activityUntil.clear()
  if (activityTimer !== null) {
    window.clearTimeout(activityTimer)
    activityTimer = null
  }
  activeAccess = null
  synthInputId = null
  synthInputName = null
  synthOutput = null
  onRawMidi = null
  emit()
}

export function setMidiRouterThru(enabled: boolean) {
  thruEnabled = enabled
  persist()
  emit()
}

export function setMidiRouterPortEnabled(portName: string, enabled: boolean, isSynth = false) {
  if (isSynth) {
    synthVisualEnabled = enabled
  } else {
    if (enabled) enabledNames.add(portName)
    else enabledNames.delete(portName)
  }
  persist()
  emit()
}

export function subscribeMidiRouter(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getMidiRouterSnapshot(): MidiRouterSnapshot {
  return cachedSnapshot
}
