import { useEffect, useRef } from 'react'
import { isDeluxePort } from '../midi/portName'
import type { Slot } from '../sync/patchSync'
import { SlotPicker } from './SlotPicker'
import { useEditor } from './store'

/**
 * Shown in Max jweb when the editor connects with no patch open. Nothing has been loaded from
 * or sent to the synth yet: it keeps playing -- and keeping -- whatever is in its edit buffer
 * until one of the choices here (or in the top bar, once this is closed) is taken.
 */
export function WelcomeDialog() {
  const ref = useRef<HTMLDialogElement>(null)
  const keepRef = useRef<HTMLButtonElement>(null)
  const port = useEditor((s) => (s.connection.status === 'connected' ? s.connection.port : ''))
  const deluxe = isDeluxePort(port)
  const lastSlot = useEditor((s) => s.lastSlot)
  const open = useEditor((s) => s.open)
  const sendPatch = useEditor((s) => s.sendPatch)
  const dismissWelcome = useEditor((s) => s.dismissWelcome)
  const busy = useEditor((s) => !!s.sync?.busy)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    // Start on the choice that leaves the synth alone, so Enter and Escape both send nothing.
    keepRef.current?.focus()
  }, [])

  // Escape (the dialog's cancel) closes it the same way as "Keep synth as is": nothing is sent.
  const keepSynth = () => {
    ref.current?.close()
    dismissWelcome()
  }
  const openSlot = (slot: Slot) => {
    ref.current?.close()
    dismissWelcome()
    void open(slot)
  }
  const sendInit = () => {
    ref.current?.close()
    dismissWelcome()
    void sendPatch()
  }

  return (
    <dialog ref={ref} className="write-dialog welcome-dialog" onClose={dismissWelcome} aria-labelledby="welcome-dialog-title">
      <h2 id="welcome-dialog-title">Connected to {port || 'the synth'}</h2>
      <p>
        Your synth’s current patch, including any unsaved edits in its edit buffer, is left untouched: nothing has been
        loaded, sent or changed.
      </p>
      {deluxe && (
        <p className="welcome-dialog__note welcome-dialog__note--deluxe">
          Hydrasynth Deluxe: this editor works on the Single-mode patches in banks A–H. Multi patches (banks M1–M5)
          aren’t shown, edited or backed up here. If the synth is in Multi mode, switch it to Single mode first.
        </p>
      )}
      <ul className="welcome-dialog__choices">
        <li className="welcome-dialog__choice">
          <div className="welcome-dialog__text">
            <h3>Open a slot</h3>
            <p>Pick a patch stored on the synth to load and edit here. The synth switches to that slot.</p>
          </div>
          {/* The last slot opened (or asked for) is where the picker starts; it can be picked too, though. */}
          <SlotPicker slot={lastSlot} onChange={openSlot} buttonLabel="Browse slots…" alwaysPick />
        </li>
        <li className="welcome-dialog__choice">
          <div className="welcome-dialog__text">
            <h3>Send the Init patch</h3>
            <p>
              Start from a fresh Init patch. It is sent to the synth’s scratch slot H128 and played from there, replacing
              the sound the synth plays now.
            </p>
          </div>
          <button type="button" className="function-button" onClick={sendInit} disabled={busy}>
            Send Init patch
          </button>
        </li>
        <li className="welcome-dialog__choice">
          <div className="welcome-dialog__text">
            <h3>Keep the synth as it is</h3>
            <p>
              Carry on at the synth’s own panel. Nothing more is sent; you can open a slot here, or send the patch you’re
              editing from the ☰ menu, whenever you like.
            </p>
          </div>
          <button ref={keepRef} type="button" className="function-button function-button--primary" onClick={keepSynth}>
            Keep synth as is
          </button>
        </li>
      </ul>
      <p className="welcome-dialog__note">
        Once a patch is open here, ☰ → Send patch sends it to the synth at any time. Write stores it in a slot.
      </p>
    </dialog>
  )
}
