import { create } from 'zustand'
import { noteOff, noteOn, sleep } from '../midi/channel'
import { findHydrasynth, requestWebMidi, webMidiTransport } from '../midi/transport'
import { attachMidiRouter, disposeMidiRouter, syncMidiRouter } from '../midi/midiRouter'
import { isMaxJweb, maxBridgeTransport, onMaxBridgeStatus, onPatchMetaCache, requestMaxBridgeStatus, sendPatchMetaCache } from '../midi/maxBridge'
import { portDisplayName } from '../midi/portName'
import { pulseModHoverSource } from './modHover'
import { ingestRawMidi } from './liveMod'
import { initPatchBytes } from '../params/initPatch'
import { Patch } from '../params/patch'
import { decodeMessage } from '../sysex/codec'
import { BANK_COUNT, BANK_LETTERS, PATCHES_PER_BANK, parseChunk, patchMeta } from '../sysex/protocol'
import { factoryCategoryFor } from '../sysex/factoryPatches'
import {
  emptyCategoryRow,
  emptyNameRow,
  encodePatchMetaCache,
  loadPatchMetaCache,
  parsePatchMetaCache,
  savePatchMetaCache,
  validCategory,
} from '../sysex/patchMetaCache'
import { HydrasynthSession } from '../sysex/session'
import { CENTER_DEPTH, destinationOf, freeMacroSlot, freeRoute, newSlotDepth, type Modulation } from '../ui/modDestinations'
import { bpmSyncEdits } from '../ui/bpmSyncConvert'
import { getDrawBpm } from '../ui/shapes'
import demoDump from '../../test/fixtures/sawexpressive.syx.hex?raw'
import { inSlotOrder, runBackup, type BackupProgress } from '../library/backup'
import { BackupFileError, backupFileName, decodeBackup, encodeBackup, type StoredPatch } from '../library/backupFile'
import { runRestore, type RestoreItem, type RestoreProgress, type RestoreResult } from '../library/restore'
import { History } from '../sync/history'
import { fxPresetValues } from '../params/fxPresets'
import { PatchSync, labelFor, type Slot, type SyncState } from '../sync/patchSync'

export type Connection =
  | { status: 'disconnected' }
  | { status: 'connecting' }
  | { status: 'connected'; port: string }
  | { status: 'failed'; message: string }
  | { status: 'demo' }

export interface BackupState {
  phase: 'choose' | 'running' | 'stopped' | 'done'
  banks: number[]
  progress: BackupProgress | null
  /** Why a run stopped early (cancelled, a patch that didn't come through, the port gone). */
  stopped?: string
  retries: number
  /** Patches read so far for the chosen banks. */
  count: number
}

export interface RestoreState {
  phase: 'choose' | 'running' | 'done'
  fileName: string
  /** The backup's patches, or why the file couldn't be read. */
  patches: StoredPatch[]
  fileError?: string
  progress?: RestoreProgress
  result?: RestoreResult
  /** What the run replaces, in words ("bank C", "C12"). */
  target?: string
}

interface EditorState {
  connection: Connection
  channel: number
  sync: SyncState | null
  /** Patch names per bank (0-7), loaded on demand. */
  bankNames: Record<number, string[]>
  /** Patch category per slot (0-18; -1 unknown), cached locally and filled by a background scan. */
  patchCategories: Record<number, number[]>
  /** Progress/error of the background category scan (null before any scan). */
  categoryScan: { running: boolean; done: number; total: number; error: string | null } | null
  /** The slot last opened (or asked for): where Write starts for a patch that isn't stored. */
  lastSlot: Slot
  /** The slot a write in progress stores to (it takes seconds: the app shows a wait message). */
  writing: Slot | null
  module: string
  /** A param to scroll to and highlight (a mod-matrix or macro row), and what to focus there. */
  reveal: { module: string; rowKey: string; focusKey?: string; nonce: number } | null
  revealModulation(m: Modulation, focusKey?: string): void
  /** Points a free mod-matrix route at `key`'s destination; returns the route, if one was free. */
  addRoute(key: string): number | undefined
  /** Adds `key`'s destination to a free assignment of a macro; returns it, if one was free. */
  addToMacro(key: string, macro: number): number | undefined
  /** The backup dialog's state; null while it's closed. */
  backup: BackupState | null
  openBackup(): void
  closeBackup(): void
  /** Reads the chosen banks, or after a stop only the patches still missing. */
  startBackup(banks: number[]): Promise<void>
  cancelBackup(): void
  /** Offers the patches read so far as a .syx download. */
  saveBackupFile(): void
  /** The restore dialog's state; null while it's closed. */
  restore: RestoreState | null
  openRestore(file: File): Promise<void>
  /** Writes `items` to their slots (flash included, checked afterwards); `target` names them. */
  startRestore(items: RestoreItem[], target: string): Promise<void>
  cancelRestore(): void
  /** Offers what the restore replaced as a .syx download. */
  saveReplaced(): void
  closeRestore(): void
  /** The param context menu, at a viewport position. */
  menu: { x: number; y: number; key: string } | null
  openMenu(key: string, x: number, y: number): void
  closeMenu(): void
  /**
   * Connected in Max with no patch open: the welcome dialog is up, asking what to do before
   * anything is loaded from or sent to the synth. Nothing reaches the synth until it's answered.
   */
  welcome: boolean
  /** Closes the welcome dialog, leaving the synth's current sound as it is. */
  dismissWelcome(): void
  /**
   * Sends the patch open here to the synth (the whole patch, played from the scratch slot H128).
   * With no patch open yet, sends the Init patch and opens it here.
   */
  sendPatch(): Promise<void>
  connect(): Promise<void>
  /** Offline: a bundled patch to look at and edit locally, nothing sent anywhere. */
  startDemo(): void
  setChannel(channel: number): void
  loadBankNames(bank: number): Promise<void>
  /** Merges the persistent disk metadata cache received from the Node bridge. */
  applyPersistedPatchMeta(data: unknown): void
  /** Reads patch bytes (byte 8 = category) for slots not cached yet; `refresh` rescans all. */
  loadPatchCategories(refresh?: boolean): Promise<void>
  open(slot: Slot): Promise<void>
  /** Starts from the synth's Init patch, played from H128. */
  initPatch(): Promise<void>
  /** Replaces the open patch with `patch`, played from H128 (live: no undo; demo: one undo step). */
  loadPatch(patch: Patch, label: string): Promise<void>
  /** Clears a mod-matrix route (source off, target off, depth centred) as one undo step. */
  clearRoute(slot: number): void
  /** Clears one matrix route or macro assignment as one undo step. */
  clearModulation(m: Modulation): void
  set(key: string, value: number): void
  setName(name: string): void
  setMacroName(macro: number, name: string): void
  undo(): void
  redo(): void
  /** Everything `body` changes becomes one undo step called `label`. */
  grouped(label: string, body: () => void): void
  /** A pointer drag from press to release: one undo step, whatever it changes. */
  beginGesture(): void
  endGesture(): void
  write(slot: Slot): Promise<void>
  selectModule(id: string): void
  note(note: number, on: boolean, velocity?: number): void
}

let session: HydrasynthSession | null = null
let unsubLiveMidi: (() => void) | null = null
/** Patches read by the current backup run (kept across a stop, so Continue reads only the rest). */
let backupHave = new Map<string, StoredPatch>()
let backupAbort: AbortController | null = null
let restoreAbort: AbortController | null = null
/** The patch's revision when the synth's port disappeared; null while connected (or never). */
let offlineRevision: number | null = null
/** Bank-name reads under way, by bank. */
const bankNamesLoading = new Map<number, Promise<void>>()

/** Slot names/categories restored from localStorage; names are a fallback when offline. */
const cachedMeta = loadPatchMetaCache()
const cachedPatchNames: Record<number, string[]> = { ...cachedMeta.names }
let categoryScanPromise: Promise<void> | null = null
/** Bumped by a refresh so a scan already running stops touching state. */
let categoryScanEpoch = 0
/** Banks whose slot names were dumped fresh from the synth since this connection started. */
const freshNameBanks = new Set<number>()

/** Saves the local metadata cache and mirrors it to the Node bridge's persistent disk cache. */
function persistMetaCache(names: Record<number, string[]>, categories: Record<number, number[]>) {
  savePatchMetaCache(names, categories)
  if (isMaxJweb()) sendPatchMetaCache(encodePatchMetaCache(names, categories))
}

function cloneCategoryRows(src: Record<number, number[]>): Record<number, number[]> {
  const out: Record<number, number[]> = {}
  for (const key of Object.keys(src)) {
    const bank = Number(key)
    out[bank] = [...src[bank]]
  }
  return out
}

function countKnownCategories(rows: Record<number, number[]>): number {
  let n = 0
  for (let bank = 0; bank < BANK_COUNT; bank++) {
    const row = rows[bank]
    if (!row) continue
    for (let patch = 0; patch < PATCHES_PER_BANK; patch++) {
      if (row[patch] >= 0) n++
    }
  }
  return n
}

/** Hands `bytes` to the browser as a file download. */
export function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
let patchSync: PatchSync | null = null

const CHANNEL_KEY = 'hydrasynth-editor.channel'
function storedChannel(): number {
  try {
    const v = Number(localStorage.getItem(CHANNEL_KEY))
    return v >= 1 && v <= 16 ? v : 1
  } catch {
    return 1
  }
}

export const useEditor = create<EditorState>((set, get) => ({
  connection: { status: 'disconnected' },
  channel: storedChannel(),
  sync: null,
  bankNames: {},
  patchCategories: cloneCategoryRows(cachedMeta.categories),
  categoryScan: null,
  lastSlot: { bank: 0, patch: 0 },
  writing: null,
  module: 'osc1',
  reveal: null,
  menu: null,
  backup: null,
  restore: null,
  welcome: false,

  async openRestore(file) {
    const fileName = file.name
    try {
      const patches = decodeBackup(new Uint8Array(await file.arrayBuffer()))
      if (!patches.length) throw new BackupFileError('it holds no patches')
      set({ restore: { phase: 'choose', fileName, patches } })
    } catch (err) {
      const why = err instanceof BackupFileError ? err.message : 'it couldn\u2019t be read'
      set({ restore: { phase: 'choose', fileName, patches: [], fileError: `This isn\u2019t a Hydrasynth backup: ${why}.` } })
    }
  },

  async startRestore(items, target) {
    if (!session || get().restore?.phase === 'running') return
    const update = (r: Partial<RestoreState>) => set((s) => ({ restore: s.restore && { ...s.restore, ...r } }))
    update({ phase: 'running', target, progress: undefined, result: undefined })
    await patchSync?.settled().catch(() => undefined)
    restoreAbort = new AbortController()
    const result = await runRestore({ session, items, signal: restoreAbort.signal, onProgress: (progress) => update({ progress }) }).catch(
      (err: Error): RestoreResult => ({ outcome: 'not-written', previous: [], mismatches: [], reason: err.message }),
    )
    restoreAbort = null
    // The patch list shows the new names/categories once they're read again.
    const banks = new Set(items.map((i) => i.bank))
    for (const bank of banks) {
      delete cachedPatchNames[bank]
      freshNameBanks.delete(bank)
    }
    set((s) => ({
      bankNames: Object.fromEntries(Object.entries(s.bankNames).filter(([b]) => !banks.has(Number(b)))),
      patchCategories: Object.fromEntries(Object.entries(s.patchCategories).filter(([b]) => !banks.has(Number(b)))),
    }))
    persistMetaCache(cachedPatchNames, get().patchCategories)
    update({ phase: 'done', result })
  },

  cancelRestore() {
    restoreAbort?.abort()
  },

  saveReplaced() {
    const previous = get().restore?.result?.previous
    if (previous?.length) download(encodeBackup(previous), backupFileName().replace('backup', 'before-restore'))
  },

  closeRestore() {
    if (get().restore?.phase === 'running') return
    set({ restore: null })
  },

  openBackup() {
    backupHave = new Map()
    set({ backup: { phase: 'choose', banks: [0, 1, 2, 3, 4, 5, 6, 7], progress: null, retries: 0, count: 0 } })
  },

  closeBackup() {
    backupAbort?.abort()
    backupHave = new Map()
    set({ backup: null })
  },

  async startBackup(banks) {
    if (!session || get().backup?.phase === 'running') return
    const update = (b: Partial<BackupState>) => set((s) => ({ backup: s.backup && { ...s.backup, ...b } }))
    update({ phase: 'running', banks, stopped: undefined })
    // Edits still on their way go out first; the backup then has the synth to itself.
    await patchSync?.settled().catch(() => undefined)
    backupAbort = new AbortController()
    const retriesBefore = get().backup?.retries ?? 0
    const result = await runBackup({
      session,
      banks,
      have: backupHave,
      signal: backupAbort.signal,
      onProgress: (progress) => update({ progress, count: progress.done }),
    }).catch((err: Error) => ({ stopped: err.message, retries: 0 }))
    backupAbort = null
    const count = inSlotOrder(backupHave, banks).length
    const stopped = get().connection.status === 'connected' ? result.stopped : 'The synth\u2019s USB MIDI port disappeared.'
    update({ phase: stopped ? 'stopped' : 'done', stopped, count, retries: retriesBefore + result.retries })
  },

  cancelBackup() {
    backupAbort?.abort()
  },

  saveBackupFile() {
    const b = get().backup
    if (b) download(encodeBackup(inSlotOrder(backupHave, b.banks)), backupFileName())
  },

  revealModulation(m, focusKey) {
    const rowKey = m.kind === 'matrix' ? `modmatrix${m.route}modtarget` : `macro${m.macro}target${m.slot}`
    set((s) => ({
      module: m.kind === 'matrix' ? 'modmatrix' : 'macros',
      reveal: { module: m.kind === 'matrix' ? 'modmatrix' : 'macros', rowKey, focusKey, nonce: (s.reveal?.nonce ?? 0) + 1 },
    }))
  },

  addRoute(key) {
    const patch = get().sync?.patch
    const dest = destinationOf(key)
    if (!patch || dest === undefined) return undefined
    const route = freeRoute(patch)
    if (route === undefined) return undefined
    get().set(`modmatrix${route}modtarget`, dest)
    // Its source is still Off: focus that, the one thing left to choose.
    get().revealModulation({ kind: 'matrix', route }, `modmatrix${route}modsource`)
    return route
  },

  addToMacro(key, macro) {
    const patch = get().sync?.patch
    const dest = destinationOf(key)
    if (!patch || dest === undefined) return undefined
    const slot = freeMacroSlot(patch, macro)
    if (slot === undefined) return undefined
    get().set(`macro${macro}target${slot}`, dest)
    get().revealModulation({ kind: 'macro', macro, slot }, `macro${macro}depth${slot}`)
    return slot
  },

  openMenu(key, x, y) {
    set({ menu: { key, x, y } })
  },

  closeMenu() {
    set({ menu: null })
  },

  dismissWelcome() {
    set({ welcome: false })
  },

  async sendPatch() {
    if (!patchSync) return // offline: nothing to send to
    if (get().sync?.patch) await patchSync.audition().catch(() => undefined) // the error is in sync.error
    else await get().initPatch() // no patch open: send the Init patch and open it here
  },

  startDemo() {
    const bytes = demoDump
      .trim()
      .split('\n')
      .flatMap((line) => [...parseChunk(decodeMessage(Uint8Array.from(line.trim().split(/\s+/).map((h) => parseInt(h, 16)))).info)!.data])
    const patch = new Patch(Uint8Array.from(bytes))
    set({
      connection: { status: 'demo' },
      sync: {
        patch,
        origin: { bank: 0, patch: 0 },
        dirty: false,
        playing: { kind: 'unknown' },
        pendingFullSend: false,
        busy: null,
        error: null,
        revision: 0,
        undoLabel: null,
        redoLabel: null,
      },
    })
  },

  async connect() {
    set({ connection: { status: 'connecting' } })
    // Max for Live jweb mode: bypass Web MIDI via native CoreMIDI SysEx bridge
    if (isMaxJweb()) {
      const portName = await requestMaxBridgeStatus(3000)
      if (!portName) {
        set({ connection: { status: 'failed', message: 'No Hydrasynth found via CoreMIDI bridge. Check the USB cable and that the synth is on.' } })
        return
      }
      const previous = patchSync?.get() ?? get().sync
      const editedOffline = offlineRevision !== null && previous !== null && previous.revision !== offlineRevision
      offlineRevision = null
      patchSync?.dispose()
      session?.dispose()
      freshNameBanks.clear()
      session = new HydrasynthSession(maxBridgeTransport(), { timeoutMs: 3000 })
      onMaxBridgeStatus((status) => {
        if (status !== 'ready' && get().connection.status === 'connected') {
          backupAbort?.abort()
          restoreAbort?.abort()
          patchSync?.dispose()
          session?.dispose()
          patchSync = null
          session = null
          freshNameBanks.clear()
          demoHistory.reset()
          const sync = get().sync
          offlineRevision = sync?.revision ?? null
          set({
            connection: { status: 'failed', message: 'Hydrasynth USB MIDI disconnected.' },
            welcome: false,
            sync: sync && { ...sync, busy: null, pendingFullSend: false, undoLabel: null, redoLabel: null },
          })
        }
      })
      patchSync = new PatchSync({
        session,
        channel: get().channel,
        onSynthParam: (key) => {
          const m = /^macro([1-8])panelvalue$/.exec(key)
          if (m) pulseModHoverSource(`macro:${m[1]}`)
        },
      })
      patchSync.subscribe((s) => set({ sync: s }))
      if (previous) patchSync.adopt(previous)
      if (editedOffline) void patchSync.audition().catch(() => undefined)
      const connected = patchSync.get()
      // Connected with nothing open: ask first. Loading a slot (or sending a patch) replaces the
      // synth's edit buffer, so it keeps whatever the user was working on until they choose.
      set({ connection: { status: 'connected', port: portName }, sync: connected, welcome: !connected.patch })
      return
    }
    try {
      const access = await requestWebMidi()
      const ports = findHydrasynth(access)
      if (!ports) {
        set({ connection: { status: 'failed', message: 'No Hydrasynth found. Check the USB cable and that the synth is on.' } })
        return
      }
      // A reconnect keeps the patch being edited (after a lost port: as it was edited offline).
      const previous = patchSync?.get() ?? get().sync
      const editedOffline = offlineRevision !== null && previous !== null && previous.revision !== offlineRevision
      offlineRevision = null
      patchSync?.dispose()
      unsubLiveMidi?.()
      unsubLiveMidi = null
      disposeMidiRouter()
      session?.dispose()
      freshNameBanks.clear()
      const webTransport = webMidiTransport(ports)
      attachMidiRouter(access, ports.input, ports.output, ingestRawMidi)
      session = new HydrasynthSession(webTransport, { timeoutMs: 3000 })
      // The synth's USB port can vanish (a long run of dumps did that once): say so, stop what
      // runs, and keep editing offline until the next connect.
      access.onstatechange = (e) => {
        const port = (e as MIDIConnectionEvent).port
        if (port && port.type === 'input' && port.id !== ports.input.id) {
          syncMidiRouter()
          return
        }
        if (!port || port.state !== 'disconnected' || (port.id !== ports.input.id && port.id !== ports.output.id)) return
        if (get().connection.status !== 'connected') return
        access.onstatechange = null
        backupAbort?.abort()
        restoreAbort?.abort()
        patchSync?.dispose()
        unsubLiveMidi?.()
        unsubLiveMidi = null
        disposeMidiRouter()
        session?.dispose()
        patchSync = null
        session = null
        freshNameBanks.clear()
        // Offline edits keep their own undo history, as in the demo; nothing is in flight any more.
        demoHistory.reset()
        const sync = get().sync
        offlineRevision = sync?.revision ?? null
        set({
          connection: { status: 'failed', message: 'The synth\u2019s USB MIDI port disappeared. Check the cable, then connect again.' },
          welcome: false,
          sync: sync && { ...sync, busy: null, pendingFullSend: false, undoLabel: null, redoLabel: null },
        })
      }
      patchSync = new PatchSync({
        session,
        channel: get().channel,
        onSynthParam: (key) => {
          const m = /^macro([1-8])panelvalue$/.exec(key)
          if (m) pulseModHoverSource(`macro:${m[1]}`)
        },
      })
      patchSync.subscribe((s) => set({ sync: s }))
      if (previous) patchSync.adopt(previous)
      // Edits made while the port was gone never reached the synth: send it the whole patch.
      if (editedOffline) void patchSync.audition().catch(() => undefined) // the error is in sync.error
      set({ connection: { status: 'connected', port: portDisplayName(ports.output.name) }, sync: patchSync.get() })
    } catch (err) {
      set({ connection: { status: 'failed', message: `The browser didn\u2019t allow MIDI access (${(err as Error).message}). Allow it for this page, then connect again.` } })
    }
  },

  setChannel(channel) {
    patchSync?.setChannel(channel)
    try {
      localStorage.setItem(CHANNEL_KEY, String(channel))
    } catch {
      // per-browser convenience only
    }
    set({ channel })
  },

  applyPersistedPatchMeta(data) {
    const incoming = parsePatchMetaCache(data)
    const st = get()
    const rowsNext: Record<number, number[]> = { ...st.patchCategories }
    const namesNext: Record<number, string[]> = { ...cachedPatchNames }
    const clonedNames = new Set<number>()
    let changed = false
    for (let bank = 0; bank < BANK_COUNT; bank++) {
      const inNames = incoming.names[bank]
      const inCats = incoming.categories[bank]
      if (!inNames && !inCats) continue
      const curRow = rowsNext[bank] ?? emptyCategoryRow()
      let nextRow: number[] | null = null
      for (let patch = 0; patch < PATCHES_PER_BANK; patch++) {
        if (!inCats) break
        const cat = inCats[patch]
        if (cat < 0) continue
        if ((nextRow ?? curRow)[patch] >= 0) continue // local state already knows this slot
        if (!nextRow) nextRow = [...curRow]
        nextRow[patch] = cat
        if (inNames) {
          if (!namesNext[bank]) namesNext[bank] = emptyNameRow()
          if (!clonedNames.has(bank)) {
            namesNext[bank] = [...namesNext[bank]]
            clonedNames.add(bank)
          }
          namesNext[bank][patch] = inNames[patch] ?? ''
        }
        changed = true
      }
      if (nextRow) rowsNext[bank] = nextRow
    }
    if (!changed) return
    for (const [key, row] of Object.entries(namesNext)) cachedPatchNames[Number(key)] = row
    // Only the category cache is restored here; bankNames always comes from a fresh synth name dump
    // (the persisted cache can be sparse until every slot has been read).
    set({ patchCategories: rowsNext })
    savePatchMetaCache(cachedPatchNames, rowsNext)
  },

  loadBankNames(bank) {
    const s = session
    if (!s) return Promise.resolve()
    // Pickers asking for the same bank at once (the top bar's and the welcome dialog's) share one dump.
    const pending = bankNamesLoading.get(bank)
    if (pending) return pending
    const run = s
      .downloadBankNames(bank)
      .then(({ names }) => {
        freshNameBanks.add(bank)
        set((state) => ({ bankNames: { ...state.bankNames, [bank]: names } }))
        // Keep cached names in sync for slots whose category is still unknown; slots with a
        // known category keep their paired cached name until the category scan validates them.
        const rows = get().patchCategories[bank]
        if (!cachedPatchNames[bank]) cachedPatchNames[bank] = emptyNameRow()
        const cachedRow = [...cachedPatchNames[bank]]
        let changed = false
        for (let patch = 0; patch < PATCHES_PER_BANK; patch++) {
          if (rows && rows[patch] >= 0) continue
          const name = names[patch] ?? ''
          if (cachedRow[patch] !== name) {
            cachedRow[patch] = name
            changed = true
          }
        }
        if (changed) {
          cachedPatchNames[bank] = cachedRow
          persistMetaCache(cachedPatchNames, get().patchCategories)
        }
      })
      .finally(() => {
        bankNamesLoading.delete(bank)
      })
    bankNamesLoading.set(bank, run)
    return run
  },

  loadPatchCategories(refresh = false) {
    const activeSession = session
    const totalSlots = BANK_COUNT * PATCHES_PER_BANK
    if (!activeSession) return Promise.resolve()
    // First use the built-in factory patch list for any slot whose current name matches an
    // official factory patch (no patch reads needed). Re-run on every call so names that just
    // finished loading can fill categories before a menu snapshot is taken.
    if (!refresh) {
      const st0 = get()
      const rowsNext: Record<number, number[]> = { ...st0.patchCategories }
      let changed = false
      for (let bank = 0; bank < BANK_COUNT; bank++) {
        const names = st0.bankNames[bank]
        if (!names) continue
        const row = rowsNext[bank] ?? emptyCategoryRow()
        let nextRow: number[] | null = null
        for (let patch = 0; patch < PATCHES_PER_BANK; patch++) {
          if ((nextRow ?? row)[patch] >= 0) continue
          const slotName = names[patch] ?? ''
          const cat = factoryCategoryFor(bank, patch, slotName)
          if (cat === null) continue
          if (!nextRow) nextRow = [...row]
          nextRow[patch] = cat
          if (!cachedPatchNames[bank]) cachedPatchNames[bank] = emptyNameRow()
          cachedPatchNames[bank][patch] = slotName
          changed = true
        }
        if (nextRow) rowsNext[bank] = nextRow
      }
      if (changed) {
        const done = countKnownCategories(rowsNext)
        const scan = st0.categoryScan
        set({
          patchCategories: rowsNext,
          categoryScan: scan?.running
            ? { ...scan, done }
            : { running: false, done, total: totalSlots, error: scan?.error ?? null },
        })
        persistMetaCache(cachedPatchNames, rowsNext)
      }
    }
    if (refresh) {
      categoryScanEpoch++
      categoryScanPromise = null
      const emptyRows: Record<number, number[]> = {}
      for (let bank = 0; bank < BANK_COUNT; bank++) emptyRows[bank] = emptyCategoryRow()
      set({
        patchCategories: emptyRows,
        categoryScan: { running: true, done: 0, total: totalSlots, error: null },
      })
      persistMetaCache(cachedPatchNames, emptyRows)
    } else {
      if (categoryScanPromise) return categoryScanPromise
      const known = countKnownCategories(get().patchCategories)
      // Always run the (cheap) per-bank validation: fresh slot names are compared with the cached
      // names, so unchanged slots need no patch reads but renamed/edited user patches are re-read.
      set({ categoryScan: { running: true, done: known, total: totalSlots, error: get().categoryScan?.error ?? null } })
    }

    const epoch = categoryScanEpoch
    const run = (async () => {
      let error: string | null = null
      const current = () => epoch === categoryScanEpoch
      try {
        const waitUnbusy = async () => {
          while (current() && session === activeSession) {
            const st = get()
            if (st.connection.status !== 'connected') break
            const busy = !!st.sync?.busy || !!st.writing ||
              st.backup?.phase === 'running' || st.restore?.phase === 'running'
            if (!busy) break
            await sleep(250)
          }
        }
        for (let bank = 0; bank < BANK_COUNT; bank++) {
          if (!current() || session !== activeSession) return
          // Read the bank's current slot names first: slots matching an official factory patch
          // get their category from the built-in table without downloading any patch bytes.
          await waitUnbusy()
          if (!current() || session !== activeSession || get().connection.status !== 'connected') return
          // A fresh name dump is quick; it is what tells us whether a slot changed since last time.
          await get().loadBankNames(bank).catch(() => undefined)
          if (!current() || session !== activeSession || get().connection.status !== 'connected') return

          let readInBank = false
          let downloadedInBank = false
          // 1. Validate cached categories against the current slot names, then fill every
          //    factory-matching slot from the built-in table (no patch bytes read).
          const namesTrusted = freshNameBanks.has(bank)
          const namesNow = get().bankNames[bank] ?? cachedPatchNames[bank] ?? emptyNameRow()
          const rowStart = get().patchCategories[bank] ?? emptyCategoryRow()
          const rowAfterFactory = [...rowStart]
          if (!cachedPatchNames[bank]) cachedPatchNames[bank] = emptyNameRow()
          const cacheNames = cachedPatchNames[bank]
          let bankChanged = false
          for (let patch = 0; patch < PATCHES_PER_BANK; patch++) {
            const slotName = namesNow[patch] ?? ''
            const cachedName = cacheNames[patch] ?? ''
            const haveCat = rowAfterFactory[patch] >= 0
            if (haveCat) {
              // Reuse the category while the slot name is unchanged; if the name changed,
              // invalidate it so the new patch is read (unless it's a known factory patch).
              if (!namesTrusted || cachedName === slotName) continue
              rowAfterFactory[patch] = -1
              cacheNames[patch] = ''
              bankChanged = true
            }
            const factoryCat = factoryCategoryFor(bank, patch, slotName)
            if (factoryCat !== null) {
              rowAfterFactory[patch] = factoryCat
              cacheNames[patch] = slotName
              bankChanged = true
            }
          }
          if (bankChanged) {
            const rows = { ...get().patchCategories, [bank]: rowAfterFactory }
            const done = countKnownCategories(rows)
            set({
              patchCategories: rows,
              categoryScan: { running: true, done, total: totalSlots, error: null },
            })
            persistMetaCache(cachedPatchNames, rows)
            readInBank = true
          }

          // 2. Slots that didn't match a factory patch belong to the user: read their bytes.
          for (let patch = 0; patch < PATCHES_PER_BANK; patch++) {
            if (!current() || session !== activeSession) return
            const rowNow = get().patchCategories[bank]
            if (rowNow && rowNow[patch] >= 0) continue
            // Never delay a user's open/write/backup/restore behind the background scan.
            await waitUnbusy()
            if (!current() || session !== activeSession || get().connection.status !== 'connected') return
            let bytes: Uint8Array | null = null
            let lastErr: unknown = null
            for (let attempt = 0; attempt < 2 && current() && session === activeSession; attempt++) {
              try {
                bytes = await activeSession.downloadPatch(bank, patch)
                lastErr = null
                break
              } catch (err) {
                lastErr = err
                if (attempt === 0) await sleep(500)
              }
            }
            if (!current() || session !== activeSession) return
            if (!bytes) {
              const why = lastErr instanceof Error ? lastErr.message : String(lastErr)
              error = `${BANK_LETTERS[bank]}${String(patch + 1).padStart(3, '0')} could not be read (${why})`
              return
            }
            downloadedInBank = true
            const meta = patchMeta(bytes)
            const cat = validCategory(meta.category)
            const row = get().patchCategories[bank] ?? emptyCategoryRow()
            const nextRow = [...row]
            nextRow[patch] = cat
            if (!cachedPatchNames[bank]) cachedPatchNames[bank] = emptyNameRow()
            cachedPatchNames[bank][patch] = meta.name || namesNow[patch] || ''
            const rows = { ...get().patchCategories, [bank]: nextRow }
            const done = countKnownCategories(rows)
            set({
              patchCategories: rows,
              categoryScan: { running: true, done, total: totalSlots, error: null },
            })
            readInBank = true
            if (done % 8 === 0) persistMetaCache(cachedPatchNames, rows)
            await sleep(25) // long runs of dumps previously made the synth's USB port vanish
          }
          if (readInBank && current() && session === activeSession) {
            // bankNames is the fresh synth dump loaded above; do not overwrite it with the
            // sparse paired-name cache (that only covers slots with known categories).
            persistMetaCache(cachedPatchNames, get().patchCategories)
          }
          if (downloadedInBank && bank < BANK_COUNT - 1 && current() && session === activeSession) await sleep(1200)
        }
      } finally {
        if (current()) {
          const rows = get().patchCategories
          const done = countKnownCategories(rows)
          set({ categoryScan: { running: false, done, total: totalSlots, error } })
          persistMetaCache(cachedPatchNames, rows)
          categoryScanPromise = null
        }
      }
    })()
    categoryScanPromise = run
    return run
  },

  async open(slot) {
    // A slot was asked for (here, or by the inline strip): the welcome dialog has its answer.
    set({ lastSlot: slot, welcome: false })
    await patchSync?.open(slot).catch(() => undefined) // the error is in sync.error
    const st = get()
    const patch = st.sync?.patch
    const origin = st.sync?.origin
    if (patch && origin && origin.bank === slot.bank && origin.patch === slot.patch) {
      const cat = validCategory(patch.get('category'))
      const row = get().patchCategories[slot.bank] ?? emptyCategoryRow()
      const nextRow = [...row]
      nextRow[slot.patch] = cat
      const rows = { ...get().patchCategories, [slot.bank]: nextRow }
      if (!cachedPatchNames[slot.bank]) cachedPatchNames[slot.bank] = emptyNameRow()
      cachedPatchNames[slot.bank][slot.patch] = patch.name || ''
      const names = get().bankNames[slot.bank]
      if (names) {
        const nextNames = [...names]
        nextNames[slot.patch] = patch.name || ''
        set((s) => ({
          bankNames: { ...s.bankNames, [slot.bank]: nextNames },
          patchCategories: rows,
        }))
      } else {
        set({ patchCategories: rows })
      }
      persistMetaCache(cachedPatchNames, rows)
    }
  },

  async initPatch() {
    set({ welcome: false })
    await patchSync?.load(new Patch(initPatchBytes()), { dirty: false }).catch(() => undefined) // the error is in sync.error
  },

  async loadPatch(patch, label) {
    if (patchSync) await patchSync.load(patch, { dirty: true }).catch(() => undefined) // the error is in sync.error
    else demoEdit(set, get, (p) => p.bytes.set(patch.bytes), 'patch', label)
  },

  clearRoute(slot) {
    get().clearModulation({ kind: 'matrix', route: slot })
  },

  clearModulation(m) {
    if (m.kind === 'matrix') {
      get().grouped(`Clear Mod Matrix #${m.route}`, () => {
        get().set(`modmatrix${m.route}modsource`, 0)
        get().set(`modmatrix${m.route}modtarget`, 0)
        get().set(`modmatrix${m.route}depth`, CENTER_DEPTH)
      })
    } else {
      get().grouped(`Clear Macro ${m.macro} #${m.slot}`, () => {
        get().set(`macro${m.macro}target${m.slot}`, 0)
        get().set(`macro${m.macro}depth${m.slot}`, CENTER_DEPTH)
      })
    }
  },

  set(key, value) {
    const put = (k: string, v: number) => (patchSync ? patchSync.set(k, v) : demoEdit(set, get, (p) => p.set(k, v), k, labelFor(k)))
    const patch = get().sync?.patch
    // BPM sync switches convert every shared-byte syncoff/syncon pair to the closest legal
    // value in the incoming mode, as one undo step (UI edits only; PatchSync.set keeps its own
    // raw/inactive-mode semantics for hardware-sent params and direct API tests).
    if (patch) {
      const edits = bpmSyncEdits(patch, key, value, getDrawBpm())
      if (edits.length > 1) {
        get().grouped(labelFor(key), () => {
          for (const edit of edits) put(edit.key, edit.value)
        })
        return
      }
    }
    // An FX preset sets the type's five params too, in the same undo step.
    const preset = fxPresetValues(key, value)
    if (preset) {
      return get().grouped(labelFor(key), () => {
        put(key, value)
        for (const [k, v] of preset) put(k, v)
      })
    }
    const depth = patch && newSlotDepth(patch, key, value)
    if (!depth) return put(key, value)
    // A new route or macro assignment starts with no depth, the same undo step.
    get().grouped(labelFor(key), () => {
      put(key, value)
      put(depth, CENTER_DEPTH)
    })
  },

  setName(name) {
    if (patchSync) patchSync.setName(name)
    else demoEdit(set, get, (p) => (p.name = name), 'name', 'Patch name')
  },

  setMacroName(macro, name) {
    if (patchSync) patchSync.setMacroName(macro, name)
    else demoEdit(set, get, (p) => p.setMacroName(macro, name), `macro${macro}name`, `Macro ${macro} name`)
  },

  undo() {
    if (patchSync) patchSync.undo()
    else demoRestore(set, get, 'undo')
  },

  redo() {
    if (patchSync) patchSync.redo()
    else demoRestore(set, get, 'redo')
  },

  beginGesture() {
    if (patchSync) patchSync.beginGesture()
    else demoHistory.beginGesture()
  },

  endGesture() {
    if (patchSync) patchSync.endGesture()
    else demoHistory.endGesture()
  },

  grouped(label, body) {
    if (patchSync) patchSync.grouped(label, body)
    else demoHistory.grouped(label, body)
  },

  async write(slot) {
    if (!patchSync) return // offline: the Write button waits for a connection
    set({ writing: slot })
    await patchSync?.write(slot).catch(() => undefined)
    set({ writing: null })
    const names = get().bankNames[slot.bank]
    const patch = patchSync?.get().patch
    if (patch) {
      const cat = validCategory(patch.get('category'))
      const row = get().patchCategories[slot.bank] ?? emptyCategoryRow()
      const nextRow = [...row]
      nextRow[slot.patch] = cat
      const rows = { ...get().patchCategories, [slot.bank]: nextRow }
      if (!cachedPatchNames[slot.bank]) cachedPatchNames[slot.bank] = emptyNameRow()
      cachedPatchNames[slot.bank][slot.patch] = patch.name || ''
      if (names) {
        const next = [...names]
        next[slot.patch] = patch.name
        set((s) => ({
          bankNames: { ...s.bankNames, [slot.bank]: next },
          patchCategories: rows,
        }))
      } else {
        set({ patchCategories: rows })
      }
      persistMetaCache(cachedPatchNames, rows)
    }
  },

  selectModule(id) {
    set({ module: id })
  },

  note(n, on, velocity = 100) {
    if (!session) return
    session.sendRaw(on ? noteOn(get().channel, n, velocity) : noteOff(get().channel, n))
  },
}))

export interface StripMetaSnapshot {
  connected: boolean
  loading: boolean
  done: number
  total: number
  error: string | null
  current: { bank: number; patch: number; name: string } | null
  banks: { bank: number; names: string[]; categories: number[] }[]
}

/**
 * The metadata snapshot the inline strip's native patch menu bridge caches: slot names +
 * categories for every bank we know anything about, plus scan/connection status.
 */
export function buildStripMetaSnapshot(): StripMetaSnapshot {
  const st = useEditor.getState()
  const banks: StripMetaSnapshot['banks'] = []
  for (let bank = 0; bank < BANK_COUNT; bank++) {
    const names = st.bankNames[bank] ?? cachedPatchNames[bank]
    const cats = st.patchCategories[bank]
    const namesLoaded = Array.isArray(names) && (st.bankNames[bank] !== undefined || names.some((s) => !!s))
    const hasCats = Array.isArray(cats) && cats.some((c) => c >= 0)
    if (!namesLoaded && !hasCats) continue
    const nameRow = emptyNameRow()
    if (Array.isArray(names)) {
      for (let i = 0; i < PATCHES_PER_BANK && i < names.length; i++) nameRow[i] = names[i] ?? ''
    }
    const catRow = emptyCategoryRow()
    if (Array.isArray(cats)) {
      for (let i = 0; i < PATCHES_PER_BANK && i < cats.length; i++) catRow[i] = validCategory(cats[i])
    }
    banks.push({ bank, names: nameRow, categories: catRow })
  }
  const totalSlots = BANK_COUNT * PATCHES_PER_BANK
  const scan = st.categoryScan
  const connected = st.connection.status === 'connected'
  const error = scan?.error ?? (st.connection.status === 'failed' ? st.connection.message : null)
  const origin = st.sync?.origin ?? st.lastSlot
  const current = origin ? { bank: origin.bank, patch: origin.patch, name: st.sync?.patch?.name ?? '' } : null
  return {
    connected,
    loading: !!scan?.running,
    done: scan?.done ?? countKnownCategories(st.patchCategories),
    total: scan?.total ?? totalSlots,
    error,
    current,
    banks,
  }
}

/** The demo edits a local patch without a synth, so it keeps its own undo history. */
const demoHistory = new History()
const demoSnapshot = (p: Patch) => ({ bytes: new Uint8Array(p.bytes), inactive: [] })

function demoEdit(set: (p: Partial<EditorState>) => void, get: () => EditorState, edit: (p: Patch) => void, key: string, label: string) {
  const sync = get().sync
  if (!sync?.patch) return
  const patch = sync.patch
  const before = new Uint8Array(patch.bytes)
  edit(patch)
  if (patch.bytes.every((b, i) => b === before[i])) return
  const after = new Uint8Array(patch.bytes)
  patch.bytes.set(before)
  demoHistory.record(() => demoSnapshot(patch), key, label)
  patch.bytes.set(after)
  set({ sync: { ...sync, dirty: true, revision: sync.revision + 1, undoLabel: demoHistory.undoLabel, redoLabel: demoHistory.redoLabel } })
}

function demoRestore(set: (p: Partial<EditorState>) => void, get: () => EditorState, which: 'undo' | 'redo') {
  const sync = get().sync
  if (!sync?.patch) return
  const snap = which === 'undo' ? demoHistory.undo(demoSnapshot(sync.patch)) : demoHistory.redo(demoSnapshot(sync.patch))
  if (!snap) return
  sync.patch.bytes.set(snap.bytes)
  set({ sync: { ...sync, revision: sync.revision + 1, undoLabel: demoHistory.undoLabel, redoLabel: demoHistory.redoLabel } })
}

/** begin/end of a pointer drag, so the whole drag is one undo step. */
export function useGesture() {
  const beginGesture = useEditor((s) => s.beginGesture)
  const endGesture = useEditor((s) => s.endGesture)
  return { beginGesture, endGesture }
}

// Max jweb: load the persistent patch metadata cache from the Node bridge (survives app updates;
// localStorage alone is tied to the random localhost port and is lost between launches).
if (isMaxJweb()) {
  onPatchMetaCache((data) => {
    useEditor.getState().applyPersistedPatchMeta(data)
  })
}
