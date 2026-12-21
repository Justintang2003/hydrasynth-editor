# hydrasynth-editor (Justintang2003 fork)

A patch editor for the ASM Hydrasynth (Desktop, Deluxe, Explorer, Keyboard), over USB MIDI.
It edits Single-mode patches (banks A–H); the Hydrasynth Deluxe's Multi patches (banks M1–M5)
aren't edited or backed up (see the Deluxe note in [docs/FINDINGS.md](docs/FINDINGS.md)).

This is [Justintang2003's fork](https://github.com/Justintang2003/hydrasynth-editor) of
[privatepublic-de/hydrasynth-editor](https://github.com/privatepublic-de/hydrasynth-editor). It keeps the
original editor, WAV-to-patch, speech-patch and backup/restore features, and adds the features below.

**Open this fork: https://justintang2003.github.io/hydrasynth-editor/**  
(try it without a synth: https://justintang2003.github.io/hydrasynth-editor/?demo)

[![The Overview dashboard: the full signal chain with interactive cards, live modulation
rings, filter response graphs, envelopes, LFOs, macros, expressive sources and the oscilloscope
panel](docs/screenshots/overview.png)](https://justintang2003.github.io/hydrasynth-editor/?demo)
<sub>Click the picture to open the editor in demo mode: a built-in patch, no synth needed.</sub>

## What this fork adds

### Overview dashboard
- A complete tiled **Overview** of the signal chain (OSC 1–3, MUTANT 1–4, MIX, NOISE, RING,
  FILTER 1/2, DELAY / REVERB, PRE/POST FX, AMP, ENV 1–5, LFO 1–5, ARPEGGIATOR, MACROS 1–8,
  VOICES, EXPRESSIVE SOURCES and the oscilloscope panel), with interactive controls and quick jumps
  to each module's detail page.
- Responsive, compact card layouts: filter plots shrink horizontally while keeping their height,
  with standard-size **Vel Env / Keytrack** dials stacked beside them; Lo-Fi / Tremolo PRE/POST FX
  cards stay in two rows by giving the second dropdown a single-column tile; WaveScan plots no
  longer overflow their frames.

### Live modulation visualisation
- A built-in **live modulation simulation** estimates the effective list of modulators
  (mod matrix routes, macro assignments, envelopes, LFOs, velocity, aftertouch, key/pitch/mod
  wheel, expression, keytrack, etc.) from the open patch and incoming MIDI.
- Knobs show the modulated value with a white outer ring and coloured range arcs (summing all
  entries per layer so positive, negative and zero-first routes render accurately); the Filter 1/2
  response graph, envelopes, LFOs and oscillator diagrams (including OSC 1/2 WaveScan morphs)
  follow the live modulated parameter values.
- **Mod Matrix** and **Macro Assign** views with responsive grids and draggable depth cells, plus
  placeholder rows/columns and right-click replace/delete/clear actions in the Mod Matrix grid.

  ![Mod Matrix grid with target rows, source columns and draggable depth cells](docs/screenshots/mod-matrix.png)
- **Modulation editing tools on the Overview**:
  - ⌘-drag (or the **Mod** button / touch-friendly **Expressive Sources** chips) from ENV, LFO,
    Macro or expressive-source controls onto any destination.
  - Turning a **Macro knob on the hardware** highlights its linked destinations on the Overview
    (clears automatically after 1.5 s of inactivity).
  - Hover a modulated knob's (or Mod Matrix cell's) small dot(s) to **immediately** show its
    modulation sources/depths card and highlight all related sources; hovering a source still
    highlights its destinations after a 550 ms dwell.
  - In the hover card, hold and drag a row to change its depth (gentle snap-to-zero, disabled
    while holding **Shift**; dragging a built-in depth across zero keeps the card open), click a
    row to jump to its route/assignment, or click the **×** at the right to remove that
    modulation as one undo step.
  - The top-left dot stack shows **macro** (violet), **matrix** (cyan) and **built-in**
    (white ring, or a white centre dot inside a violet/cyan ring when combined) modulations;
    built-in entries also appear in the hover card. Dragging a macro/matrix dot adjusts the whole
    group together; double-clicking zeroes it.
- **Show Patching overlay** (easter egg):
  - Click **Show Patching** beside **Mod** on the Overview toolbar to draw animated dashed patch
    cables connecting sources and destinations. Brightness, width, glow and flow speed scale with
    `|depth|` and pulse with live modulation; hovering a source or destination focuses its cables.
  - Right-click **Show Patching** for a multi-select filter menu (**All**, **Modulation**,
    **Macros**, **Expression**). The three categories are mutually exclusive: **Modulation**
    includes internal matrix routes and hard-wired white lines, **Macros** shows macro
    assignments, and **Expression** shows routes originating from the Expressive Sources panel.
    Only clicking **All** closes the menu automatically.

  ![Overview with Show Patching enabled, displaying animated dashed cables coloured by Modulation, Macros and Expression](docs/screenshots/show-patching.png)
- **Customisable Expressive Sources**:
  - Click **Edit** on the **EXPRESSIVE SOURCES** card to choose which built-in sources are shown
    per patch (all 19 shown by default) and to add/manage custom MIDI CC sources in a global
    library shared across patches (including Init). Fewer visible chips automatically enlarge.
  - Preferences and custom CCs persist on disk via the Max bridge
    (`~/Library/Application Support/Hydrasynth Editor/expressive-sources.json`) so they survive
    device updates and random local HTTP ports.
  - Fixed Pitch Wheel indicator decoding when Max `[midiparse]` sends 7-bit pitch bend values.

  ![Hovering Filter 1 Cutoff shows its modulation sources with depth and remove buttons; the related source controls light up on the Overview](docs/screenshots/modulation-hover.png)

### Dial precision
- **Double-click any dial** to reset it to the Init patch value (or the centre zero for bipolar
  parameters), recorded as one undo step.
- **Click the value text below a dial** to type an exact value: Enter or blur confirms, Esc
  cancels; display tables, percentages, ms/s values, labels and range clamping are handled.

### Patch browsing and category metadata
- The patch picker has a **Category** filter (all 19 Hydrasynth categories) in addition to name
  search, listing matching patches across all banks and combining with text search.
- An embedded table of the official factory patches (banks A–F, 768 patch names + categories, plus
  `Init`) classifies unchanged factory slots without downloading any patch data.
- Category metadata is cached persistently through the Max bridge in
  `~/Library/Application Support/Hydrasynth Editor/patch-meta-cache.json` (outside the installed
  device folder, so it survives updates). On each scan, fresh slot names are compared with the
  cached names: unchanged slots reuse their cached category, and only user patches whose **slot
  name changed** are read from the synth again.

  ![Category filter in the patch picker, showing Pad patches across banks](docs/screenshots/category-picker.png)

### Synth synchronisation
- Switching patches on the hardware is followed directly by the editor: the new patch is loaded,
  local unsaved edits are discarded, and no confirmation dialog or extra program change is sent.
- Software-initiated patch changes still ask before discarding unsaved changes.
- The web app includes the WebSocket bridge endpoint (`src/midi/maxBridge.ts`) used by the companion
  **Max for Live** devices in [`m4l/`](m4l/) for CoreMIDI SysEx, inline strip state, category
  metadata and the native macOS category patch menu.

## How it was made

The **original editor** was vibe-coded with [Claude](https://claude.com/claude-code) by Anthropic:
Peter Witzel designed it and tested it on the synth, and Claude wrote the code.

**This fork** was designed and tested by Justintang2003 on real Hydrasynth hardware and inside
Ableton Live, with the fork features implemented in iterative AI-assisted coding sessions
(Claude Code and the Pi/Cindy coding agent). The workflow combined hands-on testing, screenshots
from the running web app, subagent implementation passes, and automated checks (`npm test`,
TypeScript, production build) before changes were packaged and installed.

What both versions know about the Hydrasynth comes from Sean Luke's reverse engineering for
[Edisyn](https://github.com/eclab/edisyn) (see [NOTICE](NOTICE)), from checks on a Hydrasynth
Desktop, and from the fork's additional tests and findings ([docs/FINDINGS.md](docs/FINDINGS.md)).

## Running it

**Open the editor: https://justintang2003.github.io/hydrasynth-editor/**
(or [try the demo](https://justintang2003.github.io/hydrasynth-editor/?demo), without a synth)

Use Chrome, Edge or Firefox (Safari has no Web MIDI), allow MIDI access, click Connect.
Nothing to install; everything runs in the browser, see the
[privacy statement](https://justintang2003.github.io/hydrasynth-editor/privacy.html).

### Offline, from your own computer

Web MIDI only works on a served page, not on a file opened from disk, so offline the editor
runs from a small local server. It needs [Node.js](https://nodejs.org).

Double-click the launcher for your system in `start/`:

- macOS: `start-macos.command` (the first time: right-click, Open)
- Windows: `start-windows.bat`
- Linux: `start.sh` (or `sh start/start.sh` in a terminal)

It installs what's needed the first time, builds the editor and opens
http://localhost:5179 in the default browser (Chrome, Edge or Firefox; Safari has no
Web MIDI); click Connect.
Close the terminal window to stop it. The same thing from a terminal: `npm start`.

The port is fixed because the browser remembers the MIDI permission per address.
`?demo` opens a built-in patch offline.

### Ableton Live / Max for Live (`.amxd`)

The [`m4l/`](m4l/) folder contains the companion **Max for Live** devices for macOS, so you can
run the full editor directly inside Ableton Live without browser Web MIDI restrictions:

- **`Hydrasynth_Editor.amxd`** (Max MIDI Effect) — compact inline Device View strip with
  automatable **Macro 1–8** and **Filter 1/2** dials, patch selector with a native macOS
  category menu (`hydra_patch_menu`), and a floating editor window bridged over Node for Max and
  a native CoreMIDI helper (`hydra_sysex_bridge`) for full SysEx + NRPN sync.
- **`Hydrasynth_Scope.amxd`** (Max Audio Effect) — optional companion placed after the
  instrument (or on the Hydrasynth's audio input track) to stream the track's live waveform to
  the editor's **OSCILLOSCOPE** panel over `ws://127.0.0.1:39888/scope` (first free port in
  `39888–39892`).
- Source & build scripts: `Hydrasynth_Editor.maxpat`, `Hydrasynth_Scope.maxpat`,
  `build_hydrasynth_editor.py`, `build_hydrasynth_scope.py`, `live_overlays.py`,
  `hydra_editor_ui.js`, `hydra_sysex_node.js`, `hydra_window_fit.js`,
  `hydra_scope_capture.js`, `hydra_scope_node.js`, `hydra_sysex_bridge.swift`, and
  `hydra_patch_menu.swift`.

#### Build & install into Ableton Live (macOS)

Requires [Node.js](https://nodejs.org) and Python 3 (prebuilt `hydra_sysex_bridge` and
`hydra_patch_menu` binaries are Apple Silicon `arm64`; on Intel Macs, recompile them with
`swiftc` below):

```sh
# 1. Build the web app into dist/
npm install
npm run build

# 2. (Optional, or required on Intel Macs) Recompile the Swift helpers
swiftc -O m4l/hydra_sysex_bridge.swift -o m4l/hydra_sysex_bridge
swiftc -O m4l/hydra_patch_menu.swift   -o m4l/hydra_patch_menu

# 3. Pack the .amxd devices and install them into Ableton's User Library
python3 m4l/build_hydrasynth_editor.py
python3 m4l/build_hydrasynth_scope.py
```

The build scripts install the devices to:

- `~/Music/Ableton/User Library/Presets/MIDI Effects/Max MIDI Effect/Hydrasynth_Editor/`
- `~/Music/Ableton/User Library/Presets/Audio Effects/Max Audio Effect/Hydrasynth_Scope/`

If you prefer to install manually, copy the `.amxd`, `.maxpat`, `.js`, and helper binaries from
`m4l/` along with the built `dist/` folder into those directories, and make sure the two helper
binaries are executable (`chmod +x hydra_sysex_bridge hydra_patch_menu`).

#### Using the devices in Live

1. Drop **Hydrasynth_Editor** onto a MIDI track routed to your Hydrasynth (USB connected).
2. Click the Device View strip to open the floating full editor window, use the inline
   Macro/Filter dials directly in Live, or right-click/open the patch selector for the native
   category menu.
3. Optionally place **Hydrasynth_Scope** on the same track after the instrument (or on the
   Hydrasynth's audio return/input track) to feed the live oscilloscope in the editor.

> [!NOTE]
> The CoreMIDI and native menu helpers are macOS-only. Category metadata and Expressive Sources
> preferences are cached at `~/Library/Application Support/Hydrasynth Editor/`
> (`patch-meta-cache.json` and `expressive-sources.json`) so they persist across device updates.

## A patch from a recording

The patch bar's menu (☰) → Generate patch from WAV… makes a patch from the note in a WAV
file: a starting point to shape further, not a copy of the recording. It reads the note's
pitch, its harmonics and how they change, its envelope, vibrato and tremolo, and its noise,
drift, detune and chorus, and builds the patch from the synth's own waves or Mutant FM (or
whichever comes closer). Macros (Bright, Timbre or Resonance, Attack, Release, Dirt, and
Movement and Noise where the patch has them) start where the patch is, velocity and aftertouch
open the filter.

A held note of two seconds or more is also read as a pad: its slow swings (under 3 Hz) of
pitch, timbre and level play on LFO 4 and 5 at their rate, the timbre's as the cutoff, as
WaveScan between the waves at either end, or as a Saw's pulse width (Mutant PhazDiff); the
level's on Amp LFO 2. Two oscillators a few cents apart beat on OSC 3, three as three voices on
OSC 1-3; a second oscillator plays on OSC 2 with its own wave: at an interval of its own (a
fifth, a ninth), a sub one or two octaves down, or an octave up that holds still while the note
swings, or sits a few cents off. Movement then scales the LFOs.

- **Good starting points:** a single note of a synth, keys, bass, lead, pad, organ, flute or
  string machine; sung vowels; tonal drums (kicks with their pitch drop, toms, snare bodies);
  pads that move, held long enough for their swings to repeat (at 0.5 Hz, four seconds).
- **Rough, but usable:** noise-based percussion and textures (hi-hats, claps, crashes, found
  sounds): the noise source in the nearest colour through the filter, any key plays it.
- **A single-note stand-in:** chords, bells and other inharmonic sounds, drum loops, and slides
  over more than an octave or so.

Best with one note, dry, at least a quarter second long, from about 20 Hz to 2 kHz. The box
under the choices says what the patch is made of, the note to play and its macros, and when the
recording isn't one clear note (a rough start); it follows the choices as they change.

## A patch that speaks

The patch bar's menu (☰) → Generate speech patch… replaces the patch with one that says a few
English words (up to 60 characters) on every note, the way a formant synthesiser does: a voice
through Filter 1's Vowel filter and noise through Filter 2 for breath and hiss, run by five
one-shot Step LFOs that the note starts (vowel, voicing, hiss, hiss colour, melody). Words come
from the CMU Pronouncing Dictionary, others from spelling rules. The end mark sets the melody:
a statement or "!" peaks on its main stress and falls, a yes/no "?" rises, a question starting
with a question word ("how", "what", …) falls.

- **Voice:** a Saw with melody; one of the synth's waves for the whole phrase, with melody; a
  wave per sound (its pitch only falls or rises over the phrase); or a wave per sound without the
  Vowel filter. The waves are picked for harmonics that already show each sound's formants at
  the note they're tuned for (C2, C3 or C4): clearest near that note.
- **Speed:** slow, normal or fast; Macro 1 changes it later.
- **Sing:** Mono, and the keys give the pitch. Played legato the phrase goes on at the new note;
  let go, and the next note starts it again.
- **Macros:** Speed, Fundamental (a Saw at the played note, for melodic speech and chords),
  Voice (smaller or larger, through Formant Control; not without the Vowel filter), Whisper
  (breath instead of voice) and Freeze (also on the Mod Wheel: stops on the current sound, to
  sing on it).

The status line says how long to hold a note and the sounds it makes, e.g. "Hold a note 1.3 s:
h ah l ow uw · w er l d". A phrase with more sounds than the Step LFOs have steps loses its
end ("2 sounds left out"). Connected to the synth, generating replaces the patch with no undo,
so write what you want to keep first.

The wavelist does a smaller version: on an oscillator page in WaveScan mode, choose Speech in
the wavelist's fill menu and click Fill. It puts eight waves in the wavelist that say the
words, talk-box style, as WaveScan sweeps from 1 to 8.

## Publishing

Every push to `main` runs the tests, builds the editor and publishes `dist/` with GitHub
Pages (`.github/workflows/pages.yml`). Once per repository: Settings → Pages → Source:
GitHub Actions. The build uses relative paths (`base: './'`), so it works at any address.

## Developing

`npm run dev` serves the editor with live reload at the same address.
`/probe.html` (dev server only) is the protocol test page used during development.


- `src/sysex/codec.ts`: the SysEx envelope (base64 + CRC-32 checksum)
- `src/sysex/protocol.ts`: command bytes, chunking, patch metadata
- `src/sysex/session.ts`: request/ack/timeout flow over any `MidiTransport`
- `src/params/`: the parameter model. A `Patch` is the synth's 2790 bytes; each of
  ~1,140 params is a view onto them (offset, size, mode condition, range, display, NRPN).
  `generated.ts` is built from Edisyn's driver, see `tools/edisyn-extract/`.
- `src/app/`: the React editor (Overview dashboard, Mod Matrix, Macro Assign, Module Detail
  pages and patch bar).
- `src/ui/`: which params each module shows, in the synth's page and knob order
  (`layout.ts`), and which ones its pages hide in some modes (`visibility.ts`).
- `src/audio/`: reading a WAV and analysing the note in it (pitch, harmonics over time,
  envelope, vibrato, a pad's slow swings and second oscillator); `src/ui/wavPatch.ts` builds a patch from that, on the synth's waves or
  its Mutant FM (`src/ui/fmModel.ts`), measured on the synth with `tools/calibrateWavPatch.ts`
  and `tools/calibrateMutant.ts`, and compared with the WAV by `tools/scoreWavPatch.ts`.
- `npm test`: codec, session, schema, speech and audio-analysis tests. With `local/patches`
  (`tools/dumpBanks.ts`) and `local/extract` (`tools/edisyn-extract/run.sh`) present, also
  checks every param of every dumped patch and every NRPN value against Edisyn itself; with
  `local/wave-recordings` (`tools/recordWaves.ts`), that the WAV analysis finds the synth's
  own waves in them.

See `docs/FINDINGS.md` for what the editor knows about the synth beyond Edisyn, and what is still open.

Synth settings: MIDI channel as you like, Param TX/RX = NRPN,
Program Change RX on.

See [NOTICE](NOTICE) for the reverse-engineering work this builds on:
[Edisyn](https://github.com/eclab/edisyn) by Sean Luke.
