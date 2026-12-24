#!/usr/bin/env python3
"""
Build standalone Hydrasynth_Editor.maxpat & .amxd (Max for Live MIDI Effect).
Hosts the full open-source privatepublic-de/hydrasynth-editor React app inside a
1280 x 760 floating jweb window, bridged over Node for Max -> native Swift CoreMIDI
(hydra_sysex_bridge) directly to the connected Hydrasynth's CoreMIDI port (any model: "Hydrasynth
DR" Desktop, "Hydrasynth Deluxe", Explorer, Keyboard) for full SysEx + NRPN + Patch sync.
"""
import json
import os
import shutil
import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from live_overlays import make_transparent_dial

BASE_DIR = Path(__file__).resolve().parent
DIST_SRC = BASE_DIR.parent / "dist"
OUT_MAXPAT = BASE_DIR / "Hydrasynth_Editor.maxpat"
OUT_AMXD = BASE_DIR / "Hydrasynth_Editor.amxd"
LIVE_DIR = Path.home() / "Music/Ableton/User Library/Presets/MIDI Effects/Max MIDI Effect/Hydrasynth_Editor"

W, H = 640, 169
# Floating editor window default size (the web UI zooms to fill whatever size the window has).
ED_W, ED_H = 1480, 980

# Knob centers MUST match KNOBS in hydra_editor_ui.js exactly (cx, cy).
# Each transparent dial's hit rect is [cx - 22, cy - 23, 44, 48]: it covers the painted label
# above the knob, the knob itself and the value line below it (and nothing else).
INLINE_KNOBS = [
    ("m1", "Macro 1",   "M1",    196, 67,  0.0),
    ("m2", "Macro 2",   "M2",    256, 67,  0.0),
    ("m3", "Macro 3",   "M3",    316, 67,  0.0),
    ("m4", "Macro 4",   "M4",    376, 67,  0.0),
    ("m5", "Macro 5",   "M5",    196, 137, 0.0),
    ("m6", "Macro 6",   "M6",    256, 137, 0.0),
    ("m7", "Macro 7",   "M7",    316, 137, 0.0),
    ("m8", "Macro 8",   "M8",    376, 137, 0.0),
    ("f1c", "F1 Cutoff", "F1 Cut", 452, 67, 0.78),
    ("f1r", "F1 Res",    "F1 Res", 520, 67, 0.0),
    ("f1d", "F1 Drive",  "F1 Drv", 588, 67, 0.0),
    ("f2c", "F2 Cutoff", "F2 Cut", 452, 137, 0.78),
    ("f2r", "F2 Res",    "F2 Res", 520, 137, 0.0),
    ("f2m", "F2 Morph",  "F2 Mrp", 588, 137, 1.0),
]
INLINE_DIAL_X_OFFSET = 22   # presentation_rect = [cx - 22, cy - 23, 44, 48]
INLINE_DIAL_Y_OFFSET = 23


class PatcherBuilder:
    def __init__(self):
        self.boxes = []
        self.lines = []
        self._id = 1

    def next_id(self, prefix="obj"):
        bid = f"{prefix}-{self._id}"
        self._id += 1
        return bid

    def add_box(self, box_dict):
        bid = box_dict.get("id") or self.next_id()
        box_dict["id"] = bid
        self.boxes.append({"box": box_dict})
        return bid

    def connect(self, src, sout, dst, din):
        self.lines.append({"patchline": {"source": [src, sout], "destination": [dst, din]}})

    def newobj(self, text, x, y, w=None, h=22, numinlets=1, numoutlets=1, outlettype=None, **extra):
        if w is None:
            w = max(48, len(text) * 7 + 14)
        b = {
            "maxclass": "newobj",
            "text": text,
            "numinlets": numinlets,
            "numoutlets": numoutlets,
            "patching_rect": [x, y, w, h],
        }
        if outlettype is not None:
            b["outlettype"] = outlettype
        b.update(extra)
        return self.add_box(b)

    def message(self, text, x, y, w=None, h=22):
        if w is None:
            w = max(44, len(text) * 7 + 14)
        return self.add_box({
            "maxclass": "message",
            "text": text,
            "numinlets": 2,
            "numoutlets": 1,
            "outlettype": [""],
            "patching_rect": [x, y, w, h],
        })


def build():
    if not DIST_SRC.exists():
        raise FileNotFoundError(
            f"{DIST_SRC} not found. Run `npm run build` from the repository root first."
        )
    # Copy built web app into BASE_DIR/dist so node.script finds it next to itself
    local_dist = BASE_DIR / "dist"
    if local_dist.exists():
        shutil.rmtree(local_dist)
    shutil.copytree(DIST_SRC, local_dist)

    p = PatcherBuilder()

    # Inline compact launcher UI (background: 1 so transparent live.dial overlays sit on top)
    ui = p.add_box({
        "id": "obj-ui",
        "maxclass": "jsui",
        "filename": "hydra_editor_ui.js",
        "numinlets": 1,
        "numoutlets": 1,
        "outlettype": [""],
        "parameter_enable": 0,
        "patching_rect": [20, 220, W, H],
        "presentation": 1,
        "presentation_rect": [0, 0, W, H],
        "background": 1,
        "varname": "hydra_editor_ui",
    })

    # Track MIDI passthrough (never blocks notes/MPE/aftertouch on the track)
    midi_in = p.newobj("midiin", 20, 20, 48, 22, numinlets=1, numoutlets=1, outlettype=["int"])
    midi_out = p.newobj("midiout", 20, 56, 56, 22, numinlets=1, numoutlets=0, outlettype=[])
    p.connect(midi_in, 0, midi_out, 0)

    # node.script auto-starts via @autostart 1 (no duplicate loadbang -> script start!)
    node = p.newobj(
        "node.script hydra_sysex_node.js @autostart 1 @watch 0",
        140, 96, 300, 22,
        numinlets=1, numoutlets=2,
        outlettype=["", ""],
        id="obj-node",
    )

    # Live MIDI from the track -> node -> jweb (triggers simulated envelopes, CC / bend sources)
    # [midiparse] fans out from [midiin] without touching the midiin -> midiout passthrough.
    midi_parse = p.newobj(
        "midiparse",
        20, 100, 72, 22,
        numinlets=1, numoutlets=8,
        outlettype=["", "", "", "", "", "", "", ""],
    )
    p.connect(midi_in, 0, midi_parse, 0)
    for outlet, prepend_text in [
        (0, "live_note"),
        (1, "live_polyat"),
        (2, "live_cc"),
        (4, "live_at"),
        (5, "live_bend"),
    ]:
        pr = p.newobj(
            f"prepend {prepend_text}",
            20 + outlet * 14, 126 + outlet * 22, 110, 22,
            numinlets=1, numoutlets=1, outlettype=[""],
        )
        p.connect(midi_parse, outlet, pr, 0)
        p.connect(pr, 0, node, 0)

    # Route node outputs -> send to jweb / inline UI
    # 0 url | 1 midi_in | 2 bridge_status | 3 strip_patch | 4 strip_mnames | 5 strip_vals
    # 6 strip_picked (native menu selection) | 7 strip_confirm (discard prompt) | 8 unmatched
    rt_node = p.newobj(
        "route url midi_in bridge_status strip_patch strip_mnames strip_vals strip_picked strip_confirm",
        140, 134, 500, 22,
        numinlets=1, numoutlets=9,
        outlettype=["", "", "", "", "", "", "", "", ""],
    )
    p.connect(node, 0, rt_node, 0)

    # strip_patch / strip_mnames -> inline jsui
    prep_sp = p.newobj("prepend strip_patch", 520, 134, 120, 22, numinlets=1, numoutlets=1, outlettype=[""])
    prep_sm = p.newobj("prepend strip_mnames", 520, 162, 126, 22, numinlets=1, numoutlets=1, outlettype=[""])
    p.connect(rt_node, 3, prep_sp, 0)
    p.connect(prep_sp, 0, ui, 0)
    p.connect(rt_node, 4, prep_sm, 0)
    p.connect(prep_sm, 0, ui, 0)

    # strip_picked / strip_confirm (native patch menu selection + discard prompt) -> inline jsui
    prep_sb = p.newobj("prepend strip_picked", 660, 134, 124, 22, numinlets=1, numoutlets=1, outlettype=[""])
    prep_sc = p.newobj("prepend strip_confirm", 660, 162, 132, 22, numinlets=1, numoutlets=1, outlettype=[""])
    p.connect(rt_node, 6, prep_sb, 0)
    p.connect(prep_sb, 0, ui, 0)
    p.connect(rt_node, 7, prep_sc, 0)
    p.connect(prep_sc, 0, ui, 0)

    # strip_vals (14 floats 0..1) -> unpack -> silently update inline live.dial overlays & jsui
    unpk_sv = p.newobj("unpack " + " ".join(["0."] * 14), 520, 194, 290, 22, numinlets=1, numoutlets=14, outlettype=["float"] * 14)
    p.connect(rt_node, 5, unpk_sv, 0)

    # 14 invisible native live.dial overlays for Macro 1-8 + Filter 1/2
    for idx, (vn, longn, shortn, cx, cy, dval) in enumerate(INLINE_KNOBS):
        db = make_transparent_dial(
            varname=f"inline_{vn}",
            longname=longn,
            shortname=shortn,
            cx=cx, cy=cy, r=15,
            default_val=dval, unit_style=1, ptype=0, rng=[0.0, 1.0],
        )["box"]
        db["appearance"] = 0
        db["presentation_rect"] = [cx - INLINE_DIAL_X_OFFSET, cy - INLINE_DIAL_Y_OFFSET, 44, 48]
        db["patching_rect"] = [700 + (idx % 7) * 90, 20 + (idx // 7) * 70, 40, 22]
        did = p.add_box(db)
        # strip_vals -> set <float> -> dial (silent, no feedback!) AND set_norm <idx> <val> -> jsui
        msg_set = p.newobj("prepend set", 700 + (idx % 7) * 90, 46 + (idx // 7) * 70, 66, 20, numinlets=1, numoutlets=1, outlettype=[""])
        p.connect(unpk_sv, idx, msg_set, 0)
        p.connect(msg_set, 0, did, 0)
        prep_sn = p.newobj(f"prepend set_norm {idx}", 860, 20 + idx * 24, 120, 20, numinlets=1, numoutlets=1, outlettype=[""])
        p.connect(unpk_sv, idx, prep_sn, 0)
        p.connect(prep_sn, 0, ui, 0)
        # User / Automation dial move -> node strip_set <idx> <norm> AND inline jsui
        prep_ss = p.newobj(f"prepend strip_set {idx}", 990, 20 + idx * 24, 120, 20, numinlets=1, numoutlets=1, outlettype=[""])
        p.connect(did, 0, prep_ss, 0)
        p.connect(prep_ss, 0, node, 0)
        p.connect(did, 0, prep_sn, 0)

    send_jweb = p.newobj("send hydra_ed_to_jweb", 140, 174, 140, 22, numinlets=1, numoutlets=0, outlettype=[])
    # url -> "read <url>" for jweb, plus "url_ready" for inline UI
    prep_url = p.newobj("prepend url", 20, 134, 82, 22, numinlets=1, numoutlets=1, outlettype=[""])
    msg_url_rdy = p.message("url_ready", 20, 174, 68, 22)
    p.connect(rt_node, 0, prep_url, 0)
    p.connect(prep_url, 0, send_jweb, 0)
    p.connect(rt_node, 0, msg_url_rdy, 0)
    p.connect(msg_url_rdy, 0, ui, 0)

    # midi_in -> "midi_in <hex>" -> jweb
    prep_min = p.newobj("prepend midi_in", 300, 174, 102, 22, numinlets=1, numoutlets=1, outlettype=[""])
    p.connect(rt_node, 1, prep_min, 0)
    p.connect(prep_min, 0, send_jweb, 0)

    # bridge_status -> jweb + inline UI
    prep_bs = p.newobj("prepend bridge_status", 420, 174, 130, 22, numinlets=1, numoutlets=1, outlettype=[""])
    p.connect(rt_node, 2, prep_bs, 0)
    p.connect(prep_bs, 0, send_jweb, 0)
    p.connect(prep_bs, 0, ui, 0)

    # Live project tempo (LOM live_set tempo) -> node -> jweb for BPM-synced ENV/LFO timing.
    live_path = p.newobj("live.path live_set", 700, 250, 130, 22, numinlets=1, numoutlets=3, outlettype=["", "", ""])
    tempo_t = p.newobj("t b l", 840, 250, 54, 22, numinlets=1, numoutlets=2, outlettype=["", ""])
    tempo_prop = p.message("property tempo", 840, 278, 100, 22)
    live_obs = p.newobj("live.observer", 700, 306, 120, 22, numinlets=2, numoutlets=2, outlettype=["", ""])
    prep_tempo = p.newobj("prepend live_tempo", 700, 338, 132, 22, numinlets=1, numoutlets=1, outlettype=[""])
    p.connect(live_path, 0, tempo_t, 0)
    p.connect(tempo_t, 0, tempo_prop, 0)
    p.connect(tempo_prop, 0, live_obs, 0)
    p.connect(tempo_t, 1, live_obs, 1)
    p.connect(live_obs, 0, prep_tempo, 0)
    p.connect(prep_tempo, 0, node, 0)

    # Receive messages from jweb -> node.script
    recv_jweb = p.newobj("receive hydra_ed_from_jweb", 480, 20, 165, 22, numinlets=0, numoutlets=1, outlettype=[""])
    rt_jweb = p.newobj("route midi_send bridge_status_req", 480, 56, 205, 22, numinlets=1, numoutlets=3, outlettype=["", "", ""])
    prep_msend = p.newobj("prepend midi_send", 480, 96, 114, 22, numinlets=1, numoutlets=1, outlettype=[""])
    msg_bsreq = p.message("bridge_status_req", 610, 96, 114, 22)
    p.connect(recv_jweb, 0, rt_jweb, 0)
    p.connect(rt_jweb, 0, prep_msend, 0)
    p.connect(prep_msend, 0, node, 0)
    p.connect(rt_jweb, 1, msg_bsreq, 0)
    p.connect(msg_bsreq, 0, node, 0)

    # UI buttons/messages -> pcontrol open / node (restart_bridge, strip_step, strip_menu,
    # strip_goto) / [thispatcher] (script ignoreclick|respondtoclick <dial> while the discard
    # confirm overlay is open, so the 14 native live.dial overlays stop swallowing clicks)
    # 0 open | 1 restart_bridge | 2 strip_step | 3 strip_menu | 4 strip_goto | 5 script | 6 unmatched
    rt_ui = p.newobj("route open restart_bridge strip_step strip_menu strip_goto script", 410, 250, 330, 22, numinlets=1, numoutlets=7, outlettype=["", "", "", "", "", "", ""])
    p.connect(ui, 0, rt_ui, 0)
    msg_open = p.message("open", 410, 286, 44, 22)
    pc = p.newobj("pcontrol", 410, 320, 58, 22, numinlets=1, numoutlets=1, outlettype=[""])
    msg_reconn = p.message("restart_bridge", 470, 286, 96, 22)
    prep_step = p.newobj("prepend strip_step", 576, 286, 108, 22, numinlets=1, numoutlets=1, outlettype=[""])
    prep_menu = p.newobj("prepend strip_menu", 576, 314, 118, 22, numinlets=1, numoutlets=1, outlettype=[""])
    prep_goto = p.newobj("prepend strip_goto", 576, 342, 120, 22, numinlets=1, numoutlets=1, outlettype=[""])
    prep_script = p.newobj("prepend script", 576, 370, 92, 22, numinlets=1, numoutlets=1, outlettype=[""])
    tp = p.newobj("thispatcher", 688, 370, 84, 22, numinlets=1, numoutlets=1, outlettype=[""])
    p.connect(rt_ui, 0, msg_open, 0)
    p.connect(msg_open, 0, pc, 0)
    p.connect(rt_ui, 1, msg_reconn, 0)
    p.connect(msg_reconn, 0, node, 0)
    p.connect(rt_ui, 2, prep_step, 0)
    p.connect(prep_step, 0, node, 0)
    p.connect(rt_ui, 3, prep_menu, 0)
    p.connect(prep_menu, 0, node, 0)
    p.connect(rt_ui, 4, prep_goto, 0)
    p.connect(prep_goto, 0, node, 0)
    p.connect(rt_ui, 5, prep_script, 0)
    p.connect(prep_script, 0, tp, 0)

    # Floating jweb subpatcher hosting the full React/SysEx editor
    ed_subpatch = {
        "fileversion": 1,
        "appversion": {"major": 8, "minor": 6, "revision": 2, "architecture": "x64", "modernui": 1},
        "classnamespace": "box",
        "rect": [80, 60, 80 + ED_W, 60 + ED_H],
        "openrect": [0, 0, ED_W, ED_H],
        "bglocked": 0,
        "openinpresentation": 1,
        "default_fontsize": 11.0,
        "default_fontname": "Ableton Sans Medium Regular",
        "toolbarvisible": 0,
        "enablehscroll": 0,
        "enablevscroll": 0,
        "title": "Hydrasynth SysEx Editor",
        "bgcolor": [0.067, 0.067, 0.075, 1.0],
        "boxes": [
            {
                "box": {
                    "id": "ed-in",
                    "maxclass": "inlet",
                    "numinlets": 0,
                    "numoutlets": 1,
                    "outlettype": [""],
                    "patching_rect": [20, 14, 24, 24],
                }
            },
            {
                "box": {
                    "id": "ed-recv",
                    "maxclass": "newobj",
                    "text": "receive hydra_ed_to_jweb",
                    "numinlets": 0,
                    "numoutlets": 1,
                    "outlettype": [""],
                    "patching_rect": [60, 14, 150, 22],
                }
            },
            {
                "box": {
                    "id": "ed-rt",
                    "maxclass": "newobj",
                    "text": "route url midi_in bridge_status",
                    "numinlets": 1,
                    "numoutlets": 4,
                    "outlettype": ["", "", "", ""],
                    "patching_rect": [60, 44, 180, 22],
                }
            },
            {
                "box": {
                    "id": "ed-prep-read",
                    "maxclass": "newobj",
                    "text": "prepend read",
                    "numinlets": 1,
                    "numoutlets": 1,
                    "outlettype": [""],
                    "patching_rect": [60, 74, 86, 22],
                }
            },
            {
                "box": {
                    "id": "ed-prep-mi",
                    "maxclass": "newobj",
                    "text": "prepend midi_in",
                    "numinlets": 1,
                    "numoutlets": 1,
                    "outlettype": [""],
                    "patching_rect": [160, 74, 102, 22],
                }
            },
            {
                "box": {
                    "id": "ed-prep-bs",
                    "maxclass": "newobj",
                    "text": "prepend bridge_status",
                    "numinlets": 1,
                    "numoutlets": 1,
                    "outlettype": [""],
                    "patching_rect": [274, 74, 132, 22],
                }
            },
            {
                "box": {
                    "id": "ed-jweb",
                    # Scripting name: hydra_window_fit.js addresses this box by varname to keep
                    # its presentation_rect equal to the resizable window size.
                    "varname": "ed-jweb",
                    "maxclass": "jweb",
                    "numinlets": 1,
                    "numoutlets": 1,
                    "outlettype": [""],
                    "patching_rect": [20, 110, ED_W, ED_H],
                    "presentation": 1,
                    "presentation_rect": [0, 0, ED_W, ED_H],
                    "rendermode": 0,
                    "url": "",
                }
            },
            {
                "box": {
                    "id": "ed-send",
                    "maxclass": "newobj",
                    "text": "send hydra_ed_from_jweb",
                    "numinlets": 1,
                    "numoutlets": 0,
                    "patching_rect": [20, 880, 160, 22],
                }
            },
            {
                # Keeps the jweb box filling the whole subpatcher window when the user resizes it.
                "box": {
                    "id": "ed-fit",
                    "maxclass": "newobj",
                    "text": "js hydra_window_fit.js",
                    "numinlets": 1,
                    "numoutlets": 1,
                    "outlettype": [""],
                    "patching_rect": [420, 14, 150, 22],
                }
            },
        ],
        "lines": [
            {"patchline": {"source": ["ed-recv", 0], "destination": ["ed-rt", 0]}},
            {"patchline": {"source": ["ed-rt", 0], "destination": ["ed-prep-read", 0]}},
            {"patchline": {"source": ["ed-prep-read", 0], "destination": ["ed-jweb", 0]}},
            {"patchline": {"source": ["ed-rt", 1], "destination": ["ed-prep-mi", 0]}},
            {"patchline": {"source": ["ed-prep-mi", 0], "destination": ["ed-jweb", 0]}},
            {"patchline": {"source": ["ed-rt", 2], "destination": ["ed-prep-bs", 0]}},
            {"patchline": {"source": ["ed-prep-bs", 0], "destination": ["ed-jweb", 0]}},
            {"patchline": {"source": ["ed-jweb", 0], "destination": ["ed-send", 0]}},
        ],
    }

    ed_box = p.add_box({
        "id": "obj-editor-win",
        "maxclass": "newobj",
        "text": "p Hydrasynth_SysEx_Editor",
        "numinlets": 1,
        "numoutlets": 0,
        "patching_rect": [410, 354, 165, 22],
        "patcher": ed_subpatch,
    })
    p.connect(pc, 0, ed_box, 0)

    patcher_obj = {
        "patcher": {
            "fileversion": 1,
            "appversion": {"major": 8, "minor": 6, "revision": 2, "architecture": "x64", "modernui": 1},
            "classnamespace": "box",
            "rect": [100, 100, 820, 440],
            "openrect": [0, 0, W, H],
            "bglocked": 0,
            "openinpresentation": 1,
            "default_fontsize": 11.0,
            "default_fontface": 0,
            "default_fontname": "Ableton Sans Medium Regular",
            "gridonopen": 1,
            "gridsize": [10.0, 10.0],
            "gridsnaponopen": 1,
            "objectsnaponopen": 1,
            "statusbarvisible": 2,
            "toolbarvisible": 0,
            "enablehscroll": 0,
            "enablevscroll": 0,
            "devicewidth": float(W),
            "description": "Full SysEx ASM Hydrasynth Editor (MaxBridge + CoreMIDI port of privatepublic-de/hydrasynth-editor)",
            "tags": "MIDI Hydrasynth SysEx Editor ASM",
            "boxes": p.boxes,
            "lines": p.lines,
            "dependency_cache": [
                {"name": "hydra_editor_ui.js", "bootpath": ".", "type": "TEXT", "implicit": 1},
                {"name": "hydra_sysex_node.js", "bootpath": ".", "type": "TEXT", "implicit": 1},
            ],
            "autosave": 0,
            "bgcolor": [0.067, 0.067, 0.075, 1.0],
        }
    }

    payload = json.dumps(patcher_obj, indent=2).encode("utf-8")
    OUT_MAXPAT.write_bytes(payload)

    header = (
        b"ampf" + struct.pack("<I", 4) + b"mmmm"
        + b"meta" + struct.pack("<I", 4) + struct.pack("<I", 0)
        + b"ptch" + struct.pack("<I", len(payload))
    )
    OUT_AMXD.write_bytes(header + payload)

    # Install to Ableton User Library (including dist/ and executable CoreMIDI binary)
    if LIVE_DIR.exists():
        shutil.rmtree(LIVE_DIR)
    LIVE_DIR.mkdir(parents=True, exist_ok=True)
    for fn in ["Hydrasynth_Editor.amxd", "Hydrasynth_Editor.maxpat", "hydra_editor_ui.js", "hydra_sysex_node.js", "hydra_window_fit.js", "hydra_sysex_bridge", "hydra_patch_menu"]:
        shutil.copy2(BASE_DIR / fn, LIVE_DIR / fn)
    os.chmod(LIVE_DIR / "hydra_sysex_bridge", 0o755)
    os.chmod(LIVE_DIR / "hydra_patch_menu", 0o755)
    shutil.copytree(local_dist, LIVE_DIR / "dist")

    print(f"Built {OUT_MAXPAT.name} ({len(payload)} bytes)")
    print(f"Packed {OUT_AMXD.name} ({len(header) + len(payload)} bytes, magic=mmmm)")
    print(f"Installed to {LIVE_DIR}")


if __name__ == "__main__":
    build()
