import { useEffect, useRef, useState } from 'react'
import { isDeluxePort } from '../midi/portName'
import { webMidiUnavailable } from '../midi/transport'
import { BANK_LETTERS } from '../sysex/protocol'
import { slotName, type Slot } from '../sync/patchSync'
import { AboutDialog } from './AboutDialog'
import { InitIcon, MenuIcon, OpenIcon, RedoIcon, UndoIcon } from './icons'
import { NOT_STORED, SlotPicker } from './SlotPicker'
import { SpeechPatchDialog } from './SpeechPatchDialog'
import { useEditor } from './store'
import { WavPatchDialog } from './WavPatchDialog'
import { isMotionMasterOn, resetMotionPrefs, setAllMotionOff, updateMotionPref, useMotionState, type MotionKey } from './motionPrefs'

export function WriteDialog({ initial, onClose }: { initial: Slot; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [slot, setSlot] = useState(initial)
  const write = useEditor((s) => s.write)
  const names = useEditor((s) => s.bankNames[slot.bank])
  const name = useEditor((s) => s.sync?.patch?.name ?? '')
  const port = useEditor((s) => (s.connection.status === 'connected' ? s.connection.port : ''))
  useEffect(() => ref.current?.showModal(), [])
  const target = names?.[slot.patch]
  return (
    <dialog ref={ref} className="write-dialog" onClose={onClose}>
      <h2>Write “{name}”</h2>
      <p>Writes the patch to the synth and its flash memory. The synth is busy for about 4 seconds.</p>
      {isDeluxePort(port) && (
        <p className="backup-dialog__note">
          Hydrasynth Deluxe: writes a Single-mode patch to banks A–H. If the synth is in Multi mode, switch it to Single mode first.
        </p>
      )}
      <SlotPicker slot={slot} onChange={setSlot} />
      <p className="write-dialog__target">
        {target !== undefined ? `Replaces ${slotName(slot)} “${target}”.` : `Replaces whatever is stored in ${slotName(slot)}.`}
      </p>
      <div className="write-dialog__actions">
        <button type="button" className="function-button" onClick={() => ref.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          className="function-button function-button--primary"
          onClick={() => {
            ref.current?.close()
            void write(slot)
          }}
        >
          Write to {slotName(slot)}
        </button>
      </div>
    </dialog>
  )
}

/** Asks before a newly picked patch replaces one with unsaved changes. */
/** What would replace the patch being edited: a stored slot, or the Init patch. */
type Replacement = { kind: 'slot'; slot: Slot } | { kind: 'init' }

function DiscardDialog({ next, onConfirm, onCancel }: { next: Replacement; onConfirm: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const name = useEditor((s) => s.sync?.patch?.name ?? '')
  const target = useEditor((s) => (next.kind === 'slot' ? s.bankNames[next.slot.bank]?.[next.slot.patch] : undefined))
  useEffect(() => ref.current?.showModal(), [])
  const what = next.kind === 'init' ? 'Starting from the Init patch' : `Opening ${slotName(next.slot)}${target ? ` “${target}”` : ''}`
  return (
    <dialog ref={ref} className="write-dialog" onCancel={onCancel}>
      <h2>Discard changes to “{name}”?</h2>
      <p>{what} replaces the patch you’re editing. Its changes haven’t been written to the synth.</p>
      <div className="write-dialog__actions">
        <button type="button" className="function-button" onClick={onCancel} autoFocus>
          Cancel
        </button>
        <button type="button" className="function-button function-button--primary" onClick={onConfirm}>
          {next.kind === 'init' ? 'Discard changes and init' : 'Discard changes and open'}
        </button>
      </div>
    </dialog>
  )
}

const MOTION_GROUPS: { title: string; items: { key: MotionKey; label: string }[] }[] = [
  {
    title: 'Live data',
    items: [
      { key: 'envLfoDots', label: 'ENV / LFO playhead dots' },
      { key: 'liveValues', label: 'Knob live arcs & value highlights' },
      { key: 'modMarkers', label: 'Modulation rings & corner dots' },
      { key: 'filterLive', label: 'Filter graph live response' },
      { key: 'sourceDots', label: 'Expressive source LEDs' },
      { key: 'matrixLive', label: 'Mod Matrix live depth' },
      { key: 'cableLive', label: 'Cable live breathing' },
    ],
  },
  {
    title: 'UI effects',
    items: [
      { key: 'hoverGlow', label: 'Hover glow' },
      { key: 'uiTransitions', label: 'Button & panel transitions' },
      { key: 'dragIndicator', label: 'Drag indicator animation' },
      { key: 'cableFlow', label: 'Cable flow animation' },
      { key: 'cableNodes', label: 'Cable node pulse' },
      { key: 'cableFocus', label: 'Hover focus transition' },
    ],
  },
]

function MotionDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const state = useMotionState()
  const p = state.prefs
  const masterOn = isMotionMasterOn(state)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="write-dialog motion-dialog"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="motion-dialog__head">
        <h2>Motion</h2>
        <div className="motion-actions">
          <button type="button" onClick={setAllMotionOff}>All off</button>
          <button type="button" onClick={resetMotionPrefs}>Reset</button>
        </div>
      </div>
      <label className="motion-row motion-row--master">
        <input
          type="checkbox"
          checked={p.enabled}
          onChange={(e) => updateMotionPref('enabled', e.target.checked)}
        />
        <span>Enable motion effects</span>
      </label>
      {p.followSystem && state.systemReduce && (
        <p className="motion-note">System “Reduce motion” is active — visual motion is paused.</p>
      )}
      {MOTION_GROUPS.map((group) => (
        <fieldset key={group.title} className="motion-group" disabled={!masterOn}>
          <legend>{group.title}</legend>
          {group.items.map((item) => (
            <label key={item.key} className="motion-row">
              <input
                type="checkbox"
                checked={p[item.key]}
                onChange={(e) => updateMotionPref(item.key, e.target.checked)}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <label className="motion-row motion-row--footer">
        <input
          type="checkbox"
          checked={p.followSystem}
          onChange={(e) => updateMotionPref('followSystem', e.target.checked)}
        />
        <span>Follow system reduced motion</span>
      </label>
      <div className="write-dialog__actions">
        <button type="button" className="function-button function-button--primary" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  )
}

/**
 * Less frequent actions: the speech patch and a patch from a WAV (once a patch is open), sending the patch to the
 * synth, backup and restore (with a synth connected), and About.
 */
function MoreMenu({ withSynth }: { withSynth: boolean }) {
  const [open, setOpen] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [words, setWords] = useState('hello world')
  const [wav, setWav] = useState<File | null>(null)
  const [about, setAbout] = useState(false)
  const [motionOpen, setMotionOpen] = useState(false)
  const busy = useEditor((s) => !!s.sync?.busy)
  const patch = useEditor((s) => s.sync?.patch)
  const openBackup = useEditor((s) => s.openBackup)
  const openRestore = useEditor((s) => s.openRestore)
  const sendPatch = useEditor((s) => s.sendPatch)
  const ref = useRef<HTMLSpanElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const wavInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    // Escape hands focus back to the menu button (a click away leaves it where it went).
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      ref.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.focus()
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <span className="more-menu" ref={ref}>
      <button type="button" className="function-button" aria-label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <MenuIcon />
      </button>
      {open && (
        <div className="param-menu more-menu__list" role="menu">
          {patch && (
            <button
              type="button"
              role="menuitem"
              title="Replace the patch with one that says a few English words on every note"
              disabled={busy}
              onClick={() => {
                setOpen(false)
                setSpeaking(true)
              }}
            >
              Generate speech patch…
            </button>
          )}
          {patch && (
            <button
              type="button"
              role="menuitem"
              title="Replace the patch with one that plays the note recorded in a WAV file"
              disabled={busy}
              onClick={() => {
                setOpen(false)
                wavInput.current?.click()
              }}
            >
              Generate patch from WAV…
            </button>
          )}
          {withSynth && (
            <>
              {patch && <hr />}
              <button
                type="button"
                role="menuitem"
                title={
                  patch
                    ? 'Send the patch open here to the synth, played from the scratch slot H128. Stored patches aren’t changed.'
                    : 'Send the Init patch to the synth, played from the scratch slot H128, and open it here.'
                }
                disabled={busy}
                onClick={() => {
                  setOpen(false)
                  void sendPatch()
                }}
              >
                {patch ? 'Send patch' : 'Send Init patch'}
              </button>
              <hr />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  openBackup()
                }}
              >
                Back up the synth…
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  fileInput.current?.click()
                }}
              >
                Restore from a backup…
              </button>
            </>
          )}
          {(patch || withSynth) && <hr />}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              setMotionOpen(true)
            }}
          >
            Motion…
          </button>
          <hr />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              setAbout(true)
            }}
          >
            About Hydrasynth Editor…
          </button>
        </div>
      )}
      {motionOpen && <MotionDialog onClose={() => setMotionOpen(false)} />}
      {about && <AboutDialog onClose={() => setAbout(false)} />}
      {speaking && (
        <SpeechPatchDialog
          text={words}
          onDone={(_, w) => {
            setSpeaking(false)
            setWords(w)
          }}
        />
      )}
      {wav && <WavPatchDialog file={wav} onDone={() => setWav(null)} />}
      <input
        ref={wavInput}
        type="file"
        accept=".wav,audio/wav,audio/x-wav"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // the same file can be picked again
          if (file) setWav(file)
        }}
      />
      <input
        ref={fileInput}
        type="file"
        accept=".syx"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // the same file can be picked again
          if (file) void openRestore(file)
        }}
      />
    </span>
  )
}

/** Undo / Redo as icons; the tooltip names the step they'd take back or redo. */
function UndoRedo() {
  const undoLabel = useEditor((s) => s.sync?.undoLabel ?? null)
  const redoLabel = useEditor((s) => s.sync?.redoLabel ?? null)
  const undo = useEditor((s) => s.undo)
  const redo = useEditor((s) => s.redo)
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  return (
    <span className="undo-redo">
      <button
        type="button"
        className="function-button"
        onClick={undo}
        disabled={!undoLabel}
        aria-label="Undo"
        title={undoLabel ? `Undo ${undoLabel} (${mac ? '⌘Z' : 'Ctrl+Z'})` : 'Nothing to undo'}
      >
        <UndoIcon />
      </button>
      <button
        type="button"
        className="function-button"
        onClick={redo}
        disabled={!redoLabel}
        aria-label="Redo"
        title={redoLabel ? `Redo ${redoLabel} (${mac ? '⇧⌘Z' : 'Ctrl+Y'})` : 'Nothing to redo'}
      >
        <RedoIcon />
      </button>
    </span>
  )
}

/** One line that takes the room left and is cut off with an ellipsis (full text on hover). */
function Status() {
  const sync = useEditor((s) => s.sync)
  if (!sync) return null
  const [text, kind] = sync.error
    ? [sync.error, 'error']
    : sync.busy
      ? [`${sync.busy}…`, 'busy']
      : sync.pendingFullSend
        ? ['Sending the whole patch in a moment', '']
        : ['', '']
  return (
    <span className={`status patch-bar__status${kind ? ` status--${kind}` : ''}`} title={text} role="status">
      {text}
    </span>
  )
}

export function PatchBar() {
  const connection = useEditor((s) => s.connection)
  const connect = useEditor((s) => s.connect)
  const open = useEditor((s) => s.open)
  const sync = useEditor((s) => s.sync)
  useEditor((s) => s.sync?.revision)
  const [chosen, setChosen] = useState<Slot>({ bank: 0, patch: 0 })
  const [pending, setPending] = useState<Replacement | null>(null)
  const initPatch = useEditor((s) => s.initPatch)
  const replace = (next: Replacement) => (next.kind === 'init' ? void initPatch() : void open(next.slot))
  const ask = (next: Replacement) => (sync?.patch && sync.dirty ? setPending(next) : replace(next))
  // The picker marks the open patch's slot; while asking or loading, the one picked. A
  // cancelled or failed open leaves it back on the open patch.
  const slot =
    pending?.kind === 'slot'
      ? pending.slot
      : sync?.busy
        ? chosen
        : sync?.patch && !sync.origin
          ? { bank: chosen.bank, patch: NOT_STORED }
          : (sync?.origin ?? chosen)
  const pick = (next: Slot) => {
    setChosen(next)
    // Browsing faster than patches load: the last pick waits for the load in progress.
    if (sync?.busy) queued.current = next
    else ask({ kind: 'slot', slot: next })
  }
  const queued = useRef<Slot | null>(null)
  useEffect(() => {
    if (sync?.busy || !queued.current) return
    const next = queued.current
    queued.current = null
    ask({ kind: 'slot', slot: next })
  }, [sync?.busy])
  const patch = sync?.patch
  const [noWebMidi] = useState(webMidiUnavailable)

  if (connection.status === 'demo') {
    return (
      <header className="patch-bar">
        <span className="brand">Hydrasynth Editor</span>
        <span className="status patch-bar__status">Demo: a built-in patch; nothing is sent to a synth</span>
        <UndoRedo />
        <MoreMenu withSynth={false} />
      </header>
    )
  }

  if (connection.status !== 'connected') {
    return (
      <header className="patch-bar patch-bar--offline">
        <span className="brand">Hydrasynth Editor</span>
        <button
          type="button"
          className="function-button function-button--primary"
          onClick={() => void connect()}
          disabled={connection.status === 'connecting' || !!noWebMidi}
        >
          {connection.status === 'connecting' ? 'Connecting…' : 'Connect'}
        </button>
        {noWebMidi ? (
          <span className="status status--error" role="alert">
            {noWebMidi} <a href="?demo">Try the demo</a>
          </span>
        ) : (
          connection.status === 'failed' && <span className="status status--error">{connection.message}</span>
        )}
        <MoreMenu withSynth={false} />
      </header>
    )
  }

  return (
    <header className="patch-bar">
      <span className="brand">Hydrasynth Editor</span>
      <SlotPicker slot={slot} onChange={pick} buttonLabel="Open" icon={<OpenIcon />} stayOpen />
      <button
        type="button"
        className="function-button with-icon"
        title="Start a new patch from the synth’s Init patch, played from H128"
        onClick={() => ask({ kind: 'init' })}
        disabled={!!sync?.busy}
      >
        <InitIcon />
        Init
      </button>
      <Status />
      {patch && <UndoRedo />}
      <MoreMenu withSynth />
      {pending && (
        <DiscardDialog
          next={pending}
          onCancel={() => setPending(null)}
          onConfirm={() => {
            setPending(null)
            replace(pending)
          }}
        />
      )}
    </header>
  )
}
