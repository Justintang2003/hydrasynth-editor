import { useEffect, useState } from 'react'
import { slotName } from '../sync/patchSync'
import { WriteIcon } from './icons'
import { WriteDialog } from './PatchBar'
import { useEditor } from './store'

/** What the panel edits: where it's stored, its name (editable), and whether it has changes. */
export function PatchHeading() {
  const patch = useEditor((s) => s.sync?.patch)
  const origin = useEditor((s) => s.sync?.origin ?? null)
  const dirty = useEditor((s) => !!s.sync?.dirty)
  const demo = useEditor((s) => s.connection.status === 'demo')
  // After a lost port the patch stays editable, but writing waits for the next connect.
  const connection = useEditor((s) => s.connection.status)
  const connected = connection === 'connected'
  const setName = useEditor((s) => s.setName)
  const busy = useEditor((s) => !!s.sync?.busy)
  const lastSlot = useEditor((s) => s.lastSlot)
  const [writing, setWriting] = useState(false)
  useEditor((s) => s.sync?.revision)

  useEffect(() => {
    const onWrite = () => {
      if (!demo && !busy && connected && patch) setWriting(true)
    }
    window.addEventListener('hydrasynth:write', onWrite)
    return () => window.removeEventListener('hydrasynth:write', onWrite)
  }, [demo, busy, connected, patch])

  if (!patch) return null
  const [tag, where] = demo
    ? ['Demo', 'A built-in patch; nothing is sent to a synth']
    : origin
      ? [slotName(origin), `Stored in ${slotName(origin)}; the synth plays it from there`]
      : ['Not stored', 'Not stored in a slot: the synth plays it from H128 (scratch slot)']
  return (
    <div className="patch-heading">
      <span className="patch-heading__slot" title={where}>
        {tag}
      </span>
      <input className="patch-heading__name" aria-label="Patch name" maxLength={16} value={patch.name} onChange={(e) => setName(e.target.value)} />
      <span
        className={`patch-heading__sync is-${connection === 'connected' ? 'live' : connection === 'demo' ? 'demo' : connection === 'connecting' ? 'busy' : 'offline'}`}
        title={demo ? 'Demo patch — nothing is sent to a synth' : connection === 'connected' ? 'Connected to the synth' : 'Not connected to a synth'}
      >
        <span className="patch-heading__dot" aria-hidden="true" />
        {demo ? 'Demo' : connection === 'connected' ? 'Live' : connection === 'connecting' ? 'Connecting' : 'Offline'}
      </span>
      {/* Its room always kept, so the heading doesn't shift when it appears. */}
      <span className="edited-mark" title="Edited, not written" aria-hidden={!dirty} style={{ visibility: dirty ? 'visible' : 'hidden' }}>
        Edited<span className="visually-hidden">, not written</span>
      </span>
      {!demo && (
        <button
          type="button"
          className="function-button with-icon patch-heading__write"
          onClick={() => setWriting(true)}
          disabled={busy || !connected}
          title={connected ? 'Write patch to synth (⌘S)' : 'Connect to the synth to write'}
        >
          <WriteIcon />
          Write…
        </button>
      )}
      {writing && <WriteDialog initial={origin ?? lastSlot} onClose={() => setWriting(false)} />}
    </div>
  )
}
