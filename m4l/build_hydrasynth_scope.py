#!/usr/bin/env python3
"""
Build the companion Hydrasynth_Scope Max for Live Audio Effect (.maxpat / .amxd).

Place it on the same Live track after the instrument (or the Hydrasynth's audio input track):
[plugin~] passes the track's audio straight through to [plugout~], while a mono sum is
loop-recorded into buffer~ hydra_scope_buf. A small Max js reads the newest 1024-sample window
~30x per second and hands it to Node for Max (hydra_scope_node.js), which serves it on a local
WebSocket (ws://127.0.0.1:39888/scope) for the OSCILLOSCOPE card in Hydrasynth_Editor.
"""
import json
import os
import shutil
import struct
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
OUT_MAXPAT = BASE_DIR / "Hydrasynth_Scope.maxpat"
OUT_AMXD = BASE_DIR / "Hydrasynth_Scope.amxd"
LIVE_DIR = Path.home() / "Music/Ableton/User Library/Presets/MIDI Effects/Max MIDI Effect/Hydrasynth_Editor"
AUDIO_EFFECT_DIR = Path.home() / "Music/Ableton/User Library/Presets/Audio Effects/Max Audio Effect/Hydrasynth_Scope"


def newobj(bid, text, x, y, w, h=22, nin=1, nout=1, ot=None, **extra):
    b = {
        "id": bid,
        "maxclass": "newobj",
        "text": text,
        "numinlets": nin,
        "numoutlets": nout,
        "patching_rect": [x, y, w, h],
    }
    if ot is not None:
        b["outlettype"] = ot
    b.update(extra)
    return {"box": b}


def msg(bid, text, x, y, w=40, h=22):
    return {
        "box": {
            "id": bid,
            "maxclass": "message",
            "text": text,
            "numinlets": 2,
            "numoutlets": 1,
            "outlettype": [""],
            "patching_rect": [x, y, w, h],
        }
    }


def line(a, ao, b, bi=0):
    return {"patchline": {"source": [a, ao], "destination": [b, bi]}}


def build():
    # Capture: every 36 ms restart recording a fresh, contiguous 1024-sample window from the
    # start of the buffer (taking 21–23 ms at 48/44.1 kHz). 33 ms later – once it is complete
    # and the buffer is no longer being written – [js] reads it and hands it to node.script.
    # (A looped ring buffer made the read window wrap mid-waveform → glitchy, non-saw traces.)
    boxes = [
        newobj("o-plugin", "plugin~", 20, 20, 70, 22, 0, 2, ["signal", "signal"]),
        newobj("o-plugout", "plugout~", 130, 20, 70, 22, 2, 0, []),
        newobj("o-sum", "+~", 80, 70, 40, 22, 2, 1, ["signal"]),
        newobj("o-buf", "buffer~ hydra_scope_buf @samps 1024", 20, 120, 230, 22, 2, 2, ["", ""]),
        newobj("o-rec", "record~ hydra_scope_buf", 20, 160, 190, 22, 1, 1, [""]),
        newobj("o-lb", "loadbang", 20, 200, 68, 22, 1, 1, [""]),
        newobj("o-metro", "metro 36", 20, 240, 76, 22, 2, 1, [""]),
        msg("o-one", "1", 120, 240, 32, 22),
        newobj("o-delay", "delay 33", 20, 280, 76, 22, 1, 1, [""]),
        newobj("o-js", "js hydra_scope_capture.js", 120, 280, 160, 22, 1, 1, [""]),
        newobj("o-node", "node.script hydra_scope_node.js @autostart 1", 310, 280, 290, 22, 1, 2, ["", ""]),
    ]
    lines = [
        line("o-plugin", 0, "o-plugout", 0),
        line("o-plugin", 1, "o-plugout", 1),
        line("o-plugin", 0, "o-sum", 0),
        line("o-plugin", 1, "o-sum", 1),
        line("o-sum", 0, "o-rec", 0),
        line("o-lb", 0, "o-metro", 0),
        line("o-metro", 0, "o-one", 0),
        line("o-one", 0, "o-rec", 0),
        line("o-metro", 0, "o-delay", 0),
        line("o-delay", 0, "o-js", 0),
        line("o-js", 0, "o-node", 0),
    ]

    patcher_obj = {
        "patcher": {
            "fileversion": 1,
            "appversion": {"major": 8, "minor": 6, "revision": 2, "architecture": "x64", "modernui": 1},
            "classnamespace": "box",
            "rect": [100, 100, 820, 340],
            "openrect": [0, 0, 640, 300],
            "bglocked": 0,
            "openinpresentation": 0,
            "default_fontsize": 11.0,
            "default_fontname": "Ableton Sans Medium Regular",
            "gridonopen": 1,
            "gridsize": [10.0, 10.0],
            "gridsnaponopen": 1,
            "objectsnaponopen": 1,
            "statusbarvisible": 2,
            "toolbarvisible": 0,
            "enablehscroll": 0,
            "enablevscroll": 0,
            "devicewidth": 420.0,
            "description": "Hydrasynth Editor companion: streams the track's audio waveform to the editor's oscilloscope",
            "tags": "Audio Scope Oscilloscope Hydrasynth",
            "boxes": boxes,
            "lines": lines,
            "dependency_cache": [
                {"name": "hydra_scope_capture.js", "bootpath": ".", "type": "TEXT", "implicit": 1},
                {"name": "hydra_scope_node.js", "bootpath": ".", "type": "TEXT", "implicit": 1},
            ],
            "autosave": 0,
            "bgcolor": [0.067, 0.067, 0.075, 1.0],
        }
    }

    payload = json.dumps(patcher_obj, indent=2).encode("utf-8")
    OUT_MAXPAT.write_bytes(payload)

    # Header magic: "aaaa" = Max Audio Effect (Live's Audio Effects browser); "mmmm" is a MIDI Effect.
    header = (
        b"ampf" + struct.pack("<I", 4) + b"aaaa"
        + b"meta" + struct.pack("<I", 4) + struct.pack("<I", 0)
        + b"ptch" + struct.pack("<I", len(payload))
    )
    OUT_AMXD.write_bytes(header + payload)

    files = ["Hydrasynth_Scope.amxd", "Hydrasynth_Scope.maxpat", "hydra_scope_node.js", "hydra_scope_capture.js"]
    if LIVE_DIR.exists():
        for fn in files:
            shutil.copy2(BASE_DIR / fn, LIVE_DIR / fn)
    # The scope is a Max Audio Effect, so Live's Audio Effects browser is its natural home.
    AUDIO_EFFECT_DIR.mkdir(parents=True, exist_ok=True)
    for fn in files:
        shutil.copy2(BASE_DIR / fn, AUDIO_EFFECT_DIR / fn)

    print(f"Built {OUT_MAXPAT.name} ({len(payload)} bytes)")
    print(f"Packed {OUT_AMXD.name} ({len(header) + len(payload)} bytes, magic=aaaa)")
    print(f"Installed to {LIVE_DIR} and {AUDIO_EFFECT_DIR}")


if __name__ == "__main__":
    build()
