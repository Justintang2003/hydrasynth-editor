import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { Dashboard } from './Dashboard'
import { ALL_PATCHING_CATEGORIES, type PatchingCategory, type PatchingFilter } from './PatchCablesOverlay'
import { ModMatrixView } from './ModMatrixView'
import { MacroAssignView } from './MacroAssignView'
import './dashboard.css'
import { ModuleEditor } from './ModuleEditor'
import { BackupDialog } from './BackupDialog'
import { RestoreDialog } from './RestoreDialog'
import { ParamMenu } from './Modulation'
import { ModDragLayer } from './ModDragLayer'
import { armMod, disarmMod, getModArmed, getModDrag, subscribeModArmed } from './modDrag'
import { ModuleSelect } from './ModuleSelect'
import { MidiPort } from './Pads'
import { PatchHeading } from './PatchHeading'
import { WaitDialog } from './WaitDialog'
import { WelcomeDialog } from './WelcomeDialog'
import { PatchBar } from './PatchBar'
import { buildStripMetaSnapshot, useEditor } from './store'
import { param } from '../params/patch'
import { isMaxJweb, onMaxBridgeStatus, onStripCommand, sendStripConfirm, sendStripMeta, sendStripState } from '../midi/maxBridge'

const STRIP_KEYS = [
  'macro1panelvalue', 'macro2panelvalue', 'macro3panelvalue', 'macro4panelvalue',
  'macro5panelvalue', 'macro6panelvalue', 'macro7panelvalue', 'macro8panelvalue',
  'filter1cutoff', 'filter1resonance', 'filter1drive',
  'filter2cutoff', 'filter2resonance', 'filter2morph',
]

function stripSlotLabel(slot: { bank: number; patch: number } | null | undefined): string {
  return slot ? `${'ABCDEFGH'[slot.bank] ?? 'A'}${String(slot.patch + 1).padStart(3, '0')}` : ''
}

/** Pushes the patch name, slot, macro names and 14 knob values to the inline strip. */
function pushStripState() {
  const st = useEditor.getState()
  const p = st.sync?.patch
  if (!p) return
  const s = st.lastSlot
  const mNames = [1, 2, 3, 4, 5, 6, 7, 8].map((m) => {
    try { return p.macroName(m).trim() || `M${m}` } catch { return `M${m}` }
  })
  const norms = STRIP_KEYS.map((k) => {
    const d = param(k)
    return (p.get(k) - d.min) / ((d.max - d.min) || 1)
  })
  sendStripState(p.name || '---', stripSlotLabel(s), mNames, norms)
}

function pushStripMeta(reqId?: number) {
  sendStripMeta(buildStripMetaSnapshot(), reqId)
}

function useInlineStripSync() {
  const patch = useEditor((s) => s.sync?.patch)
  const revision = useEditor((s) => s.sync?.revision)
  const slot = useEditor((s) => s.lastSlot)
  const set = useEditor((s) => s.set)
  const open = useEditor((s) => s.open)

  // Listen for knob turns / patch steps / native patch-menu requests from the 640x169 inline strip
  useEffect(() => {
    return onStripCommand((msg) => {
      if (msg.type === 'strip_set' && typeof msg.idx === 'number' && typeof msg.norm === 'number') {
        const key = STRIP_KEYS[msg.idx]
        if (!key) return
        const d = param(key)
        const val = Math.round(d.min + Math.max(0, Math.min(1, msg.norm)) * (d.max - d.min))
        set(key, val)
      } else if (msg.type === 'strip_step' && typeof msg.dir === 'number') {
        const cur = useEditor.getState().lastSlot
        let nextPatch = cur.patch + (msg.dir > 0 ? 1 : -1)
        let nextBank = cur.bank
        if (nextPatch > 127) { nextPatch = 0; nextBank = (nextBank + 1) % 8 }
        if (nextPatch < 0) { nextPatch = 127; nextBank = (nextBank + 7) % 8 }
        // ◀ / ▶ on the strip is a user choice, but unsaved edits are still confirmed in the strip first.
        if (useEditor.getState().sync?.dirty) sendStripConfirm(nextBank, nextPatch)
        else void open({ bank: nextBank, patch: nextPatch })
      } else if (msg.type === 'strip_menu_req') {
        const reqId = typeof msg.reqId === 'number' ? msg.reqId : undefined
        const st = useEditor.getState()
        const missing = [...Array(8).keys()].filter((b) => !st.bankNames[b])
        if (st.connection.status !== 'connected' || missing.length === 0) {
          void st.loadPatchCategories().catch(() => undefined)
          pushStripMeta(reqId)
          return
        }
        // Queue the fast bank-name dumps first (they are needed for the fallback bank browser),
        // then start the slow background category scan.
        const nameLoads = missing.map((b) => useEditor.getState().loadBankNames(b).catch(() => undefined))
        const scan = useEditor.getState().loadPatchCategories().catch(() => undefined)
        const snapshot = buildStripMetaSnapshot()
        if (snapshot.banks.length > 0) {
          // Cached metadata is already available: answer node immediately (menu opens fast)
          // while names/categories refresh in the background.
          sendStripMeta(snapshot, reqId)
          void Promise.all(nameLoads)
          void scan
        } else {
          // First run with no cache: wait for the quick names dumps (the scan continues after).
          void (async () => {
            await Promise.all(nameLoads)
            const latest = useEditor.getState()
            const scan2 = latest.loadPatchCategories().catch(() => undefined)
            pushStripMeta(reqId)
            void scan2
          })()
          void scan
        }
      } else if (msg.type === 'strip_categories_refresh') {
        void useEditor.getState().loadPatchCategories(true).catch(() => undefined)
        pushStripMeta()
      } else if (msg.type === 'strip_goto' && typeof msg.bank === 'number' && typeof msg.patch === 'number') {
        const bank = Math.floor(msg.bank)
        const nextPatch = Math.floor(msg.patch)
        if (bank < 0 || bank > 7 || nextPatch < 0 || nextPatch > 127) return
        const st = useEditor.getState()
        const origin = st.sync?.origin
        if (st.sync?.patch && !st.sync.dirty && origin && origin.bank === bank && origin.patch === nextPatch) {
          pushStripState() // that slot is already open: just refresh the strip
          return
        }
        if (st.sync?.patch && st.sync.dirty && !msg.force) {
          // Unsaved edits: let the strip itself ask before discarding (works even with the editor window closed).
          sendStripConfirm(bank, nextPatch)
          return
        }
        // A slot the user picked (or confirmed) on the inline strip: open it on the synth and here.
        // This is the only path from the strip that sends anything (item 9: never automatically).
        void open({ bank, patch: nextPatch })
      }
    })
  }, [set, open])

  // Re-broadcast whenever socket connects or patch/revision/slot updates
  useEffect(() => {
    const push = () => { pushStripState() }
    const unsubStatus = onMaxBridgeStatus(() => { window.setTimeout(push, 60) })
    const timer = window.setTimeout(push, 80)
    return () => {
      unsubStatus()
      window.clearTimeout(timer)
    }
  }, [patch, revision, slot])

  // Push patch metadata (names + categories + scan progress) to node for the native patch menu.
  useEffect(() => {
    let timer: number | undefined
    let lastSent = 0
    const schedule = () => {
      if (timer !== undefined) return
      const wait = Math.max(0, 180 - (Date.now() - lastSent))
      timer = window.setTimeout(() => {
        timer = undefined
        lastSent = Date.now()
        pushStripMeta()
      }, wait)
    }
    const unsubStore = useEditor.subscribe((s, prev) => {
      if (
        s.bankNames !== prev.bankNames ||
        s.patchCategories !== prev.patchCategories ||
        s.categoryScan !== prev.categoryScan ||
        s.connection !== prev.connection ||
        s.sync?.origin !== prev.sync?.origin ||
        s.sync?.patch?.name !== prev.sync?.patch?.name ||
        s.lastSlot !== prev.lastSlot
      ) schedule()
    })
    const initial = window.setTimeout(() => pushStripMeta(), 80)
    const unsubStatus = onMaxBridgeStatus(() => { window.setTimeout(() => pushStripMeta(), 60) })
    return () => {
      unsubStore()
      unsubStatus()
      window.clearTimeout(initial)
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [])
}

/** The access buttons outside Module Select: Master Control's, the arpeggiator, patch settings. */
const OTHER_MODULES = [
  { id: 'voice', label: 'VOICE' },
  { id: 'macros', label: 'MACRO ASSIGN' },
  { id: 'modmatrix', label: 'MOD MATRIX' },
  { id: 'arp', label: 'ARPEGGIATOR' },
  { id: 'patch', label: 'PATCH' },
]

function MasterButtons() {
  const selected = useEditor((s) => s.module)
  const select = useEditor((s) => s.selectModule)
  return (
    <nav className="master-buttons" aria-label="More modules">
      {OTHER_MODULES.map((m) => (
        <button key={m.id} type="button" className="access-button" aria-pressed={selected === m.id} onClick={() => select(m.id)}>
          {m.label}
        </button>
      ))}
    </nav>
  )
}

/**
 * ⌘Z / Ctrl+Z undoes, ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y redoes -- except while typing in a text
 * field, where the browser's own text undo applies.
 */
function useUndoKeys() {
  const undo = useEditor((s) => s.undo)
  const redo = useEditor((s) => s.redo)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.isContentEditable || (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text') || t.tagName === 'TEXTAREA') return
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      // A modal dialog (backup, restore, write) has the synth or the decision: no edits then.
      if (document.querySelector('dialog[open]')) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) undo()
      else if ((k === 'z' && e.shiftKey) || (k === 'y' && e.ctrlKey)) redo()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])
}

/**
 * In Max jweb only: connect on load. Nothing is loaded from or sent to the synth automatically
 * -- opening a slot (or sending a patch) replaces the synth's edit buffer, so the store shows
 * the welcome dialog after connecting and waits for the user to choose.
 */
function useAutoConnect() {
  const connection = useEditor((s) => s.connection)
  const connect = useEditor((s) => s.connect)
  const didConnect = useRef(false)

  useEffect(() => {
    if (!isMaxJweb() || didConnect.current || connection.status !== 'disconnected') return
    didConnect.current = true
    const t = window.setTimeout(() => { void connect() }, 250)
    return () => {
      window.clearTimeout(t)
      didConnect.current = false
    }
  }, [connection.status, connect])
}

import { computeWindowFit, type WindowFit } from './uiScale'

/** Scales the editor (CSS zoom) so it fills the resizable plugin window. */
function useWindowFit(): WindowFit {
  const [fit, setFit] = useState<WindowFit>(() => computeWindowFit())
  useEffect(() => {
    const onResize = () => setFit(computeWindowFit())
    window.addEventListener('resize', onResize)
    onResize()
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return fit
}

/** Press-and-hold (touch) / click-to-toggle (mouse) entry into modulation mode: highlights every
 *  source, then dragging or clicking one starts the same target-picking flow as ⌘-drag. */
function ModButton() {
  const armed = useSyncExternalStore(subscribeModArmed, getModArmed)
  const holdCleanup = useRef<(() => void) | null>(null)
  useEffect(() => () => holdCleanup.current?.(), [])

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    if (armed) {
      disarmMod()
      return
    }
    armMod()
    if (e.pointerType !== 'mouse') {
      // Touch: stay armed while the finger rests on the button; lifting it without having
      // started a source cancels the mode.
      const id = e.pointerId
      const release = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return
        stop()
        if (!getModDrag()) disarmMod()
      }
      const stop = () => {
        window.removeEventListener('pointerup', release, true)
        window.removeEventListener('pointercancel', release, true)
        if (holdCleanup.current === stop) holdCleanup.current = null
      }
      holdCleanup.current?.()
      holdCleanup.current = stop
      window.addEventListener('pointerup', release, true)
      window.addEventListener('pointercancel', release, true)
    }
  }

  return (
    <button
      type="button"
      className={`mod-arm-btn${armed ? ' is-armed' : ''}`}
      aria-pressed={armed}
      title="Modulation mode: click (or hold on touch) to highlight sources, then drag or click a source onto a knob"
      onPointerDown={onPointerDown}
    >
      Mod
    </button>
  )
}

export function App() {
  useUndoKeys()
  useInlineStripSync()
  useAutoConnect()
  const fit = useWindowFit()
  const fitStyle = fit.active
    ? ({ zoom: fit.scale, width: fit.width, minHeight: fit.height } as CSSProperties)
    : undefined
  const [view, setView] = useState<'overview' | 'modmatrix' | 'macros' | 'detail'>('overview')
  const [showPatching, setShowPatching] = useState(false)
  const [patchingFilter, setPatchingFilter] = useState<PatchingFilter>(() => new Set(ALL_PATCHING_CATEGORIES))
  const [patchingMenuOpen, setPatchingMenuOpen] = useState(false)
  const patchingWrapRef = useRef<HTMLDivElement>(null)

  const allPatchingSelected = ALL_PATCHING_CATEGORIES.every((cat) => patchingFilter.has(cat))
  const togglePatchingCategory = (cat: PatchingCategory) => {
    setPatchingFilter((prev) => {
      const next = new Set(prev)
      if (next.has(cat)) next.delete(cat)
      else next.add(cat)
      return next
    })
    setShowPatching(true)
  }
  const patchingButtonLabel = (() => {
    if (!showPatching) return 'Show Patching'
    if (allPatchingSelected) return 'Hide Patching'
    if (patchingFilter.size === 0) return 'Hide Patching · None'
    const names = ALL_PATCHING_CATEGORIES.filter((cat) => patchingFilter.has(cat)).map((cat) =>
      cat === 'modulation' ? 'Mod' : cat === 'macros' ? 'Macros' : 'Expr',
    )
    return `Hide Patching · ${names.join('+')}`
  })()

  useEffect(() => {
    if (!patchingMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (patchingWrapRef.current?.contains(e.target as Node)) return
      setPatchingMenuOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPatchingMenuOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [patchingMenuOpen])
  const reveal = useEditor((s) => s.reveal)
  const undoLabel = useEditor((s) => s.sync?.undoLabel ?? null)
  const redoLabel = useEditor((s) => s.sync?.redoLabel ?? null)
  const undo = useEditor((s) => s.undo)
  const redo = useEditor((s) => s.redo)

  // A modulation badge / context-menu "Show" jumps to the matching tab.
  useEffect(() => {
    if (!reveal) return
    if (reveal.module === 'modmatrix') setView('modmatrix')
    else if (reveal.module === 'macros') setView('macros')
  }, [reveal?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps
  const selectModule = useEditor((s) => s.selectModule)
  const hasPatch = useEditor((s) => !!s.sync?.patch)
  const welcome = useEditor((s) => s.welcome)
  const connected = useEditor((s) => s.connection.status === 'connected')

  const openDetail = (moduleId: string) => {
    if (moduleId === 'modmatrix') {
      setView('modmatrix')
      return
    }
    if (moduleId === 'macros') {
      setView('macros')
      return
    }
    selectModule(moduleId)
    setView('detail')
  }

  return (
    <div className={`app app--no-pads ${fit.active ? 'app--fit' : ''}`} style={fitStyle}>
      <PatchBar />
      <div className="view-switch-bar">
        {hasPatch && (
          <>
            <button
              type="button"
              className="view-switch-btn"
              aria-pressed={view === 'overview'}
              onClick={() => setView('overview')}
            >
              Overview
            </button>
            <button
              type="button"
              className="view-switch-btn"
              aria-pressed={view === 'modmatrix'}
              onClick={() => setView('modmatrix')}
            >
              Mod Matrix
            </button>
            <button
              type="button"
              className="view-switch-btn"
              aria-pressed={view === 'macros'}
              onClick={() => setView('macros')}
            >
              Macro Assign
            </button>
            <button
              type="button"
              className="view-switch-btn"
              aria-pressed={view === 'detail'}
              onClick={() => setView('detail')}
            >
              Module Detail
            </button>
          </>
        )}
        <div className="view-switch-right">
          {hasPatch && (
            <span className="undo-bar">
              <button type="button" className="undo-btn" disabled={!undoLabel} onClick={undo} title="Undo (⌘Z)">
                ↶ Undo{undoLabel ? `: ${undoLabel}` : ''}
              </button>
              <button type="button" className="undo-btn" disabled={!redoLabel} onClick={redo} title="Redo (⇧⌘Z)">
                Redo ↷
              </button>
            </span>
          )}
          <MidiPort />
          {hasPatch && view === 'overview' && (
            <>
              <div className="patching-wrap" ref={patchingWrapRef}>
                <button
                  type="button"
                  className={`patching-btn${showPatching ? ' is-on' : ''}`}
                  aria-pressed={showPatching}
                  title="Left-click: toggle patch cables. Right-click: multi-select Modulation / Macros / Expression / All"
                  onClick={() => setShowPatching((v) => !v)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setPatchingMenuOpen((v) => !v)
                  }}
                >
                  {patchingButtonLabel}
                </button>
                {patchingMenuOpen && (
                  <div className="patching-menu" role="menu" aria-label="Patch cable filter">
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={allPatchingSelected}
                      className={`patching-menu__item${allPatchingSelected ? ' is-active' : ''}`}
                      onClick={() => {
                        setPatchingFilter(new Set(ALL_PATCHING_CATEGORIES))
                        setShowPatching(true)
                        setPatchingMenuOpen(false)
                      }}
                    >
                      <span className="patching-menu__dot" style={{ background: '#cfd3dc' }} />
                      <span>All</span>
                      {allPatchingSelected && <span className="patching-menu__check">✓</span>}
                    </button>
                    {(
                      [
                        { id: 'modulation', label: 'Modulation', color: '#4fd8ff' },
                        { id: 'macros', label: 'Macros', color: '#c86bff' },
                        { id: 'expression', label: 'Expression', color: '#f18c2e' },
                      ] as const
                    ).map((opt) => {
                      const active = patchingFilter.has(opt.id)
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={active}
                          className={`patching-menu__item${active ? ' is-active' : ''}`}
                          onClick={() => togglePatchingCategory(opt.id)}
                        >
                          <span className="patching-menu__dot" style={{ background: opt.color }} />
                          <span>{opt.label}</span>
                          {active && <span className="patching-menu__check">✓</span>}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              <ModButton />
            </>
          )}
        </div>
      </div>
      {hasPatch && view === 'overview' ? (
        <div className="panel panel--overview">
          <PatchHeading />
          <Dashboard onDetail={openDetail} showPatching={showPatching} patchingFilter={patchingFilter} />
        </div>
      ) : hasPatch && view === 'macros' ? (
        <div className="panel panel--overview">
          <PatchHeading />
          <MacroAssignView />
        </div>
      ) : hasPatch && view === 'modmatrix' ? (
        <div className="panel panel--overview">
          <PatchHeading />
          <ModMatrixView />
        </div>
      ) : (
        <div className="panel">
          <PatchHeading />
          <div className="panel__select">
            <ModuleSelect />
            <MasterButtons />
          </div>
          <ModuleEditor />
        </div>
      )}
      <ParamMenu />
      <ModDragLayer />
      <WaitDialog />
      <BackupDialog />
      <RestoreDialog />
      {welcome && connected && !hasPatch && <WelcomeDialog />}
    </div>
  )
}
