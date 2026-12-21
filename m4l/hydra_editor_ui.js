/*
 * hydra_editor_ui.js
 * Compact 640 x 169 inline Ableton Live Device View strip for Hydrasynth_Editor.amxd:
 *   Left  (8..148):   status, patch selector (◀ name ▾ ▶), OPEN EDITOR + RECON (compact)
 *   Mid   (162..410): MACROS 1–8 (2x4 knobs: label above, knob, value below in its own line)
 *   Right (418..626): FILTER 1 + FILTER 2 (3 knobs each, same three-line layout)
 * All 14 knobs are backed by transparent native live.dial overlays (Automation / Push / Cmd+M).
 *
 * Patch selector (right-click the patch name; a plain click also opens it as a fallback):
 *   Sends `strip_menu` to the node bridge, which asynchronously pops a native macOS NSMenu
 *   (hydra_patch_menu) at the mouse: Hydrasynth's 19 Categories -> "A017 Name", plus a
 *   Browse by Bank fallback and Refresh action. Selection comes back as `strip_picked` and
 *   the node bridge sends the existing `strip_goto <bank> <patch>` to the editor app, which
 *   opens the slot (user-chosen only). If the open patch has unsaved edits the app answers
 *   `strip_confirm <bank> <patch>` and the strip shows an in-strip discard prompt; confirming
 *   sends `strip_goto <bank> <patch> 1`. The old jsui bank/letter/list picker is removed.
 *
 * Discard overlay vs. the 14 native live.dial overlays:
 *   The confirm overlay is laid out ONLY in the region free of their hit rects
 *   ([cx-22, cy-23, 44, 48]): the left column (x < 172) plus the top band (y < 43). While it
 *   is open the dials are switched to `script ignoreclick` through [thispatcher] and back to
 *   `script respondtoclick` on close.
 */

autowatch = 1;
inlets = 1;
outlets = 1;

mgraphics.init();
mgraphics.relative_coords = 0;
mgraphics.autofill = 0;

// ---------- Palette ----------
var C_BG     = [0.067, 0.067, 0.075, 1.0];
var C_HDR    = [0.051, 0.051, 0.059, 1.0];
var C_CARD   = [0.102, 0.102, 0.114, 1.0];
var C_BORDER = [0.195, 0.195, 0.220, 1.0];
var C_TRACK  = [0.200, 0.200, 0.228, 1.0];
var C_KNOB   = [0.130, 0.130, 0.150, 1.0];
var C_RIM    = [0.285, 0.285, 0.320, 1.0];
var C_AMBER  = [0.945, 0.549, 0.180, 1.0];
var C_TEAL   = [0.196, 0.863, 0.698, 1.0];
var C_TEXT   = [0.890, 0.898, 0.915, 1.0];
var C_MUTED  = [0.540, 0.555, 0.590, 1.0];
var C_DIM    = [0.390, 0.405, 0.440, 1.0];
var C_OV     = [0.066, 0.066, 0.076, 1.0];   // opaque overlay panel fill

// ---------- Layout (kept in sync with build_hydrasynth_editor.py: INLINE_KNOBS) ----------
var HDR_H = 27.0;

// Left column
var STATUS_DOT = [14.5, 46.5, 3.0];
var PATCH_BOX  = [8, 61, 140, 34];     // y 61..95
var PREV_BTN   = [8, 61, 24, 34];
var NEXT_BTN   = [124, 61, 24, 34];
var NAME_BTN   = [32, 61, 92, 34];     // opens the native patch menu
var OPEN_BTN   = [8, 105, 84, 30];     // y 105..135
var RECON_BTN  = [96, 105, 48, 30];    // 4 px gap after OPEN EDITOR

// Knob cards
var MACRO_CARD = [162, 29, 248, 135];  // y 29..164
var FLT1_CARD  = [418, 29, 208, 66];   // y 29..95
var FLT2_CARD  = [418, 99, 208, 65];   // y 99..164

// Knob geometry: label above, knob in the middle, value below in its own line
var KNOB_R        = 10.0;
var KNOB_ARC      = 2.2;
var KNOB_LW       = 2.0;
var KNOB_LABEL_DY = -14.8;             // label baseline relative to cy
var KNOB_VALUE_DY = 22.0;              // value baseline relative to cy

// Knob centers (shared with build_hydrasynth_editor.py INLINE_KNOBS)
var KNOBS = [
    // Macros 1-8 (2x4)
    { cx: 196, cy: 67 }, { cx: 256, cy: 67 }, { cx: 316, cy: 67 }, { cx: 376, cy: 67 },
    { cx: 196, cy: 137 }, { cx: 256, cy: 137 }, { cx: 316, cy: 137 }, { cx: 376, cy: 137 },
    // Filter 1 (Cut / Res / Drive)
    { cx: 452, cy: 67 }, { cx: 520, cy: 67 }, { cx: 588, cy: 67 },
    // Filter 2 (Cut / Res / Morph)
    { cx: 452, cy: 137 }, { cx: 520, cy: 137 }, { cx: 588, cy: 137 }
];
var FLT_LABELS = ["Cut", "Res", "Drive", "Cut", "Res", "Morph"];
var BANK_LETTERS = "ABCDEFGH";

// Discard-confirm overlay panel: L-shape = top band (x 4..636, y 3..42.5) + left column
// (x 4..170, y 3..166.5). It stays clear of the native live.dial hit rects (y >= 44 / x >= 174).
var OV_X = 4, OV_Y = 3, OV_W = 632, OV_TOPH = 39.5, OV_LEFTW = 166, OV_BOT = 166.5;
var CONF_CANCEL = [10, 141, 70, 19];
var CONF_OK     = [84, 141, 80, 19];

// Varnames of the 14 transparent live.dial boxes (build_hydrasynth_editor.py: inline_<vn>)
var DIAL_VARS = [
    "inline_m1", "inline_m2", "inline_m3", "inline_m4", "inline_m5", "inline_m6", "inline_m7", "inline_m8",
    "inline_f1c", "inline_f1r", "inline_f1d", "inline_f2c", "inline_f2r", "inline_f2m"
];

// ---------- State ----------
var statusState = "waiting";
var statusText = "Waiting USB…";
var patchName = "Not Loaded";
var slotLabel = "";
var curBank = -1, curPatch = -1;
var macroNames = ["Macro 1", "Macro 2", "Macro 3", "Macro 4", "Macro 5", "Macro 6", "Macro 7", "Macro 8"];
var norms = [0, 0, 0, 0, 0, 0, 0, 0, 0.78, 0, 0, 0.78, 0, 1.0];

// Patch selector / discard-confirm state
var confirmTarget = null;   // { bank, patch } while asking about unsaved edits
var pendingGoto = null;     // { bank, patch } chosen/stepped, waiting for strip_patch
var dialsIgnored = false;
var pressTarget = null;
var hoverTarget = null;

// ---------- Small helpers ----------
function _rr(mg, x, y, w, h, r) { mg.rectangle_rounded(x, y, w, h, r, r); }

function _tw(mg, txt) {
    var tm = mg.text_measure(txt);
    return tm ? tm[0] : txt.length * 5.5;
}

function _cText(mg, txt, cx, y) {
    var tw = _tw(mg, txt);
    mg.move_to(Math.round(cx - tw * 0.5), y);
    mg.show_text(txt);
}

function _rText(mg, txt, rx, y) {
    var tw = _tw(mg, txt);
    mg.move_to(Math.round(rx - tw), y);
    mg.show_text(txt);
}

function _short(s, n) {
    s = String(s === undefined || s === null ? "" : s);
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

/** Fits the status line: a longer port name like "Hydrasynth Deluxe · Ready" drops the
 * "Hydrasynth " prefix ("Deluxe · Ready") so the model and "Ready" still show. */
function _statusFit(s, n) {
    s = String(s === undefined || s === null ? "" : s);
    if (s.length <= n) return s;
    var shorter = s.replace(/^Hydrasynth\s+/i, "");
    return _short(shorter, n);
}

function _pad3(n) {
    n = Math.max(0, Math.round(Number(n) || 0));
    return n < 10 ? "00" + n : (n < 100 ? "0" + n : String(n));
}

function _slotLabel(bank, patch) {
    return BANK_LETTERS.charAt(bank) + _pad3(patch + 1);
}

function _in(x, y, r) {
    return x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
}

function _setColor(mg, c, a) {
    mg.set_source_rgba(c[0], c[1], c[2], a === undefined ? c[3] : a);
}

// ---------- Messages from Max (node / build script) ----------
function bridge_status(state, port) {
    statusState = String(state || "waiting");
    statusText = (statusState === "ready") ? ((port ? String(port) : "Hydrasynth") + " · Ready") : "Waiting USB…";
    mgraphics.redraw();
}

function url_ready() { /* informational only */ }

function strip_patch(name, slot) {
    patchName = String(name || "---");
    slotLabel = String(slot || "");
    var m = /^([A-H])([0-9]{3})$/.exec(slotLabel);
    if (m) {
        curBank = BANK_LETTERS.indexOf(m[1]);
        curPatch = parseInt(m[2], 10) - 1;
    } else {
        curBank = -1;
        curPatch = -1;
    }
    // Any reported slot ends the optimistic "opening …" state (the reported slot is the truth).
    if (pendingGoto && curBank >= 0) {
        pendingGoto = null;
        if (pendingTask) pendingTask.cancel();
    }
    mgraphics.redraw();
}

function strip_mnames() {
    for (var i = 0; i < 8 && i < arguments.length; i++) {
        macroNames[i] = String(arguments[i] || ("M" + (i + 1)));
    }
    mgraphics.redraw();
}

function strip_vals() {
    for (var i = 0; i < 14 && i < arguments.length; i++) {
        norms[i] = Math.max(0, Math.min(1, parseFloat(arguments[i]) || 0));
    }
    mgraphics.redraw();
}

function set_norm(idx, val) {
    idx = parseInt(idx, 10);
    if (idx >= 0 && idx < 14) {
        norms[idx] = Math.max(0, Math.min(1, parseFloat(val) || 0));
        mgraphics.redraw();
    }
}

// Native NSMenu selection came back from node: show it as pending until strip_patch confirms.
function strip_picked(bank, patch) {
    bank = parseInt(bank, 10);
    patch = parseInt(patch, 10);
    if (!(bank >= 0 && bank < 8) || !(patch >= 0 && patch < 128)) return;
    if (confirmTarget) return;
    pendingGoto = { bank: bank, patch: patch };
    if (pendingTask) {
        pendingTask.cancel();
        pendingTask.schedule(6000);
    }
    mgraphics.redraw();
}

// The editor app asks the strip to confirm discarding unsaved edits before opening a slot.
function strip_confirm(bank, patch) {
    bank = parseInt(bank, 10);
    patch = parseInt(patch, 10);
    if (!(bank >= 0 && bank < 8) || !(patch >= 0 && patch < 128)) return;
    pendingGoto = null;
    if (pendingTask) pendingTask.cancel();
    confirmTarget = { bank: bank, patch: patch };
    pressTarget = null;
    _setDialsActive(false);
    mgraphics.redraw();
}

function loadbang() {
    // Make sure the native dials respond to clicks after a reload, whatever was ignored before.
    for (var i = 0; i < DIAL_VARS.length; i++) outlet(0, "script", "respondtoclick", DIAL_VARS[i]);
}

// ---------- Native live.dial overlay hit toggling ([thispatcher] script messages) ----------
function _setDialsActive(active) {
    if (dialsIgnored === !active) return;
    dialsIgnored = !active;
    var cmd = active ? "respondtoclick" : "ignoreclick";
    for (var i = 0; i < DIAL_VARS.length; i++) outlet(0, "script", cmd, DIAL_VARS[i]);
}

// ---------- Pending goto timeout (Task is a Max JS global) ----------
function _pendingTimeout() {
    if (pendingGoto) {
        pendingGoto = null;
        mgraphics.redraw();
    }
}
var pendingTask = (typeof Task !== "undefined") ? new Task(_pendingTimeout, 6000) : null;

// ---------- Patch menu / confirm actions ----------
function _sendGoto(bank, patch, force) {
    pendingGoto = { bank: bank, patch: patch };
    if (force) outlet(0, "strip_goto", bank, patch, 1);
    else outlet(0, "strip_goto", bank, patch);
    if (pendingTask) {
        pendingTask.cancel();
        pendingTask.schedule(6000);
    }
    mgraphics.redraw();
}

function _stepPatch(dir) {
    if (curBank >= 0 && curPatch >= 0) {
        var p = curPatch + (dir > 0 ? 1 : -1), b = curBank;
        if (p > 127) { p = 0; b = (b + 1) % 8; }
        if (p < 0) { p = 127; b = (b + 7) % 8; }
        pendingGoto = { bank: b, patch: p };
        if (pendingTask) {
            pendingTask.cancel();
            pendingTask.schedule(6000);
        }
        mgraphics.redraw();
    }
    outlet(0, "strip_step", dir);
}

function _openPatchMenu() {
    if (confirmTarget) return;
    pressTarget = null;
    hoverTarget = null;
    outlet(0, "strip_menu");
}

function _confirmYes() {
    var t = confirmTarget;
    confirmTarget = null;
    pressTarget = null;
    _setDialsActive(true);
    if (t) _sendGoto(t.bank, t.patch, true);
    mgraphics.redraw();
}

function _confirmNo() {
    confirmTarget = null;
    pressTarget = null;
    _setDialsActive(true);
    mgraphics.redraw();
}

// ---------- Hit testing / mouse ----------
function _inPanel(x, y) {
    if (x >= OV_X && x <= OV_X + OV_W && y >= OV_Y && y <= OV_Y + OV_TOPH) return true;
    if (x >= OV_X && x <= OV_X + OV_LEFTW && y >= OV_Y && y <= OV_BOT) return true;
    return false;
}

function _hit(x, y) {
    if (!confirmTarget) return { kind: "outside" };
    if (_in(x, y, CONF_CANCEL)) return { kind: "cancel" };
    if (_in(x, y, CONF_OK)) return { kind: "confirm" };
    return _inPanel(x, y) ? { kind: "inside" } : { kind: "outside" };
}

function _idleHit(x, y) {
    if (confirmTarget) {
        var hc = _hit(x, y);
        return (hc.kind === "cancel" || hc.kind === "confirm") ? hc : null;
    }
    if (_in(x, y, OPEN_BTN)) return { kind: "open" };
    if (_in(x, y, RECON_BTN)) return { kind: "recon" };
    if (_in(x, y, PREV_BTN)) return { kind: "prev" };
    if (_in(x, y, NEXT_BTN)) return { kind: "next" };
    if (_in(x, y, NAME_BTN)) return { kind: "name" };
    return null;
}

function _sameTarget(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return a.kind === b.kind && a.idx === b.idx && a.bank === b.bank && a.ch === b.ch && a.y === b.y;
}

function onclick(x, y, but, cmd, shift, capslock, option, ctrl) {
    if (confirmTarget) {
        _press(x, y);
        return;
    }
    // Max jsui reports a right/context click via the button number (2) or the ctrl modifier
    // (Control-click on macOS). NAME_BTN also accepts a plain left click as a fallback: the
    // inline strip's old jsui picker is gone, so any click on the name opens the native menu.
    var context = (typeof but === "number" && but !== 0 && but !== 1) || ctrl === 1;
    if (_in(x, y, NAME_BTN)) {
        _openPatchMenu();
        return;
    }
    if (context) return; // don't let right-clicks trigger OPEN/RECON/◀/▶
    if (_in(x, y, OPEN_BTN)) { outlet(0, "open"); return; }
    if (_in(x, y, RECON_BTN)) { outlet(0, "restart_bridge"); return; }
    if (_in(x, y, PREV_BTN)) { _stepPatch(-1); return; }
    if (_in(x, y, NEXT_BTN)) { _stepPatch(1); return; }
}

function ondrag(x, y, but) {
    if (!confirmTarget) return;
    if (but) {
        if (!pressTarget) _press(x, y);
    } else {
        _release(x, y);
    }
}

function onidle(x, y) {
    if (pressTarget) return; // don't fight a press in progress
    var h = _idleHit(x, y);
    if (!_sameTarget(h, hoverTarget)) {
        hoverTarget = h;
        mgraphics.redraw();
    }
}

function onidleout() {
    if (hoverTarget && !pressTarget) {
        hoverTarget = null;
        mgraphics.redraw();
    }
}

function _press(x, y) {
    if (!confirmTarget) return;
    pressTarget = _hit(x, y);
    mgraphics.redraw();
}

function _release(x, y) {
    var pt = pressTarget;
    pressTarget = null;
    if (!pt) return;
    if (!confirmTarget) { mgraphics.redraw(); return; }
    var hc = _hit(x, y);
    if (pt.kind === "cancel" && hc.kind === "cancel") { _confirmNo(); return; }
    if (pt.kind === "confirm" && hc.kind === "confirm") { _confirmYes(); return; }
    if (pt.kind === "outside") { _confirmNo(); return; }
    mgraphics.redraw();
}

// ---------- Strip painting ----------
function _drawKnob(mg, idx, cx, cy, label) {
    var r = KNOB_R;
    var norm = norms[idx] || 0;
    var a0 = Math.PI * 0.75;
    var a1 = Math.PI * 2.25;
    var sw = a1 - a0;
    var arcR = r + KNOB_ARC;

    mg.set_line_width(KNOB_LW);
    _setColor(mg, C_TRACK, 1.0);
    mg.arc(cx, cy, arcR, a0, a1); mg.stroke();

    if (norm > 0.004) {
        _setColor(mg, C_AMBER, 0.96);
        mg.arc(cx, cy, arcR, a0, a0 + norm * sw); mg.stroke();
    }

    _setColor(mg, C_KNOB, 1.0);
    mg.arc(cx, cy, r - 0.5, 0, Math.PI * 2); mg.fill();
    mg.set_line_width(0.8);
    _setColor(mg, C_RIM, 1.0);
    mg.arc(cx, cy, r - 0.5, 0, Math.PI * 2); mg.stroke();

    var ang = a0 + norm * sw;
    mg.set_line_width(1.6);
    _setColor(mg, C_AMBER, 1.0);
    mg.move_to(cx + Math.cos(ang) * 2.2, cy + Math.sin(ang) * 2.2);
    mg.line_to(cx + Math.cos(ang) * (r - 1.6), cy + Math.sin(ang) * (r - 1.6));
    mg.stroke();

    // Label above the knob
    mg.select_font_face("Ableton Sans Medium", "normal", "normal");
    mg.set_font_size(7.0);
    _setColor(mg, C_TEXT, 0.86);
    _cText(mg, _short(label, 10), cx, cy + KNOB_LABEL_DY);

    // Value below the knob, on its own line, clear of the arc
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(7.4);
    _setColor(mg, C_AMBER, 0.95);
    _cText(mg, String(Math.round(norm * 127)), cx, cy + KNOB_VALUE_DY);
}

function _drawChevronDown(mg, cx, cy, hw, hh) {
    mg.move_to(cx - hw, cy - hh * 0.5);
    mg.line_to(cx + hw, cy - hh * 0.5);
    mg.line_to(cx, cy + hh * 0.5);
    mg.close_path();
    mg.fill();
}

function paint() {
    var mg = mgraphics;
    var W = box.rect[2] - box.rect[0];
    var H = box.rect[3] - box.rect[1];
    var modal = !!confirmTarget;
    var hv = hoverTarget ? hoverTarget.kind : "";

    // Background + header bar
    _setColor(mg, C_BG, 1.0);
    _rr(mg, 0, 0, W, H, 5); mg.fill();
    _setColor(mg, C_HDR, 1.0);
    _rr(mg, 1, 1, W - 2, HDR_H - 2, 4); mg.fill();
    _setColor(mg, C_BORDER, 1.0);
    mg.set_line_width(1);
    mg.move_to(0, HDR_H - 0.5); mg.line_to(W, HDR_H - 0.5); mg.stroke();
    _rr(mg, 0.5, 0.5, W - 1, H - 1, 5); mg.stroke();

    // Header text
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(10.5);
    _setColor(mg, C_AMBER, 1.0);
    mg.move_to(10, HDR_H - 9.2); mg.show_text("HYDRASYNTH");
    var hw2 = _tw(mg, "HYDRASYNTH");
    _setColor(mg, C_TEXT, 0.72);
    mg.move_to(10 + hw2 + 6, HDR_H - 9.2); mg.show_text("· SYSEX");

    mg.select_font_face("Ableton Sans Medium", "normal", "normal");
    mg.set_font_size(6.6);
    _setColor(mg, C_DIM, 0.85);
    _rText(mg, "MACROS · F1/F2 · PATCH", W - 10, HDR_H - 9.2);

    // Status dot & text
    var dot = (statusState === "ready") ? C_TEAL : C_AMBER;
    _setColor(mg, dot, 0.95);
    mg.arc(STATUS_DOT[0], STATUS_DOT[1], STATUS_DOT[2], 0, Math.PI * 2); mg.fill();
    mg.select_font_face("Ableton Sans Medium", "normal", "normal");
    mg.set_font_size(8.0);
    _setColor(mg, C_MUTED, 1.0);
    mg.move_to(23, STATUS_DOT[1] + 2.8); mg.show_text(_statusFit(statusText, 21));

    // Patch selector box
    var boxHover = !modal && hv === "name";
    _setColor(mg, C_CARD, 1.0);
    _rr(mg, PATCH_BOX[0], PATCH_BOX[1], PATCH_BOX[2], PATCH_BOX[3], 4); mg.fill();
    _setColor(mg, boxHover ? C_AMBER : C_BORDER, boxHover ? 0.75 : 0.95);
    mg.set_line_width(boxHover ? 1.0 : 0.8);
    _rr(mg, PATCH_BOX[0] + 0.5, PATCH_BOX[1] + 0.5, PATCH_BOX[2] - 1, PATCH_BOX[3] - 1, 4); mg.stroke();

    // Prev / Next zones
    if (!modal && (hv === "prev" || hv === "next")) {
        var zr = (hv === "prev") ? PREV_BTN : NEXT_BTN;
        _setColor(mg, C_AMBER, 0.16);
        _rr(mg, zr[0] + 1, zr[1] + 1, zr[2] - 2, zr[3] - 2, 3); mg.fill();
    }
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(9.2);
    _setColor(mg, C_AMBER, 0.95);
    _cText(mg, "◀", PREV_BTN[0] + PREV_BTN[2] * 0.5, 81.8);
    _cText(mg, "▶", NEXT_BTN[0] + NEXT_BTN[2] * 0.5, 81.8);

    // Patch name + slot line (with a "▾" hint that the name opens the patch menu)
    var cxMid = PATCH_BOX[0] + PATCH_BOX[2] * 0.5;
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(8.8);
    _setColor(mg, C_TEXT, 0.95);
    _cText(mg, _short(patchName, 15), cxMid, 77.6);

    var pend = pendingGoto !== null;
    var slotTxt = pend ? (_slotLabel(pendingGoto.bank, pendingGoto.patch) + " …") : slotLabel;
    mg.select_font_face("Ableton Sans Medium", "normal", "normal");
    mg.set_font_size(6.8);
    var slotW = slotTxt ? _tw(mg, slotTxt) : 0;
    var totalW = slotW + (slotTxt ? 4 : 0) + 6;
    var sx = cxMid - totalW * 0.5;
    if (slotTxt) {
        _setColor(mg, pend ? C_AMBER : C_MUTED, pend ? 0.95 : 1.0);
        mg.move_to(Math.round(sx), 89.6); mg.show_text(slotTxt);
    }
    _setColor(mg, C_AMBER, pend ? 0.6 : 0.85);
    _drawChevronDown(mg, sx + slotW + (slotTxt ? 4 : 0) + 3, 87.2, 2.6, 3.2);

    // OPEN EDITOR + RECON (compact row)
    var openHover = !modal && hv === "open";
    _setColor(mg, C_AMBER, openHover ? 0.26 : 0.16);
    _rr(mg, OPEN_BTN[0], OPEN_BTN[1], OPEN_BTN[2], OPEN_BTN[3], 4); mg.fill();
    _setColor(mg, C_AMBER, openHover ? 1.0 : 0.8);
    mg.set_line_width(1.0);
    _rr(mg, OPEN_BTN[0] + 0.5, OPEN_BTN[1] + 0.5, OPEN_BTN[2] - 1, OPEN_BTN[3] - 1, 4); mg.stroke();
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(8.2);
    _setColor(mg, C_AMBER, 1.0);
    _cText(mg, "OPEN EDITOR", OPEN_BTN[0] + OPEN_BTN[2] * 0.5, OPEN_BTN[1] + OPEN_BTN[3] * 0.5 + 2.9);

    var reconHover = !modal && hv === "recon";
    _setColor(mg, reconHover ? [0.150, 0.150, 0.168, 1.0] : C_CARD, 1.0);
    _rr(mg, RECON_BTN[0], RECON_BTN[1], RECON_BTN[2], RECON_BTN[3], 4); mg.fill();
    _setColor(mg, reconHover ? C_AMBER : C_BORDER, reconHover ? 0.6 : 1.0);
    mg.set_line_width(1.0);
    _rr(mg, RECON_BTN[0] + 0.5, RECON_BTN[1] + 0.5, RECON_BTN[2] - 1, RECON_BTN[3] - 1, 4); mg.stroke();
    mg.select_font_face("Ableton Sans Medium", "normal", "normal");
    mg.set_font_size(7.4);
    _setColor(mg, reconHover ? C_TEXT : C_MUTED, 1.0);
    _cText(mg, "RECON", RECON_BTN[0] + RECON_BTN[2] * 0.5, RECON_BTN[1] + RECON_BTN[3] * 0.5 + 2.6);

    // Hint at the bottom of the left column
    mg.select_font_face("Ableton Sans Medium", "normal", "normal");
    mg.set_font_size(6.0);
    _setColor(mg, C_DIM, 0.85);
    _cText(mg, "RIGHT-CLICK NAME FOR PATCHES", cxMid, 152);

    // MACROS 1-8 card
    _setColor(mg, C_CARD, 1.0);
    _rr(mg, MACRO_CARD[0], MACRO_CARD[1], MACRO_CARD[2], MACRO_CARD[3], 4); mg.fill();
    _setColor(mg, C_BORDER, 0.65);
    mg.set_line_width(0.8);
    _rr(mg, MACRO_CARD[0] + 0.5, MACRO_CARD[1] + 0.5, MACRO_CARD[2] - 1, MACRO_CARD[3] - 1, 4); mg.stroke();
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(6.8);
    _setColor(mg, C_DIM, 1.0);
    mg.move_to(170, 41.0); mg.show_text("MACROS 1–8");
    // faint divider between the two macro rows
    _setColor(mg, C_BORDER, 0.45);
    mg.set_line_width(0.7);
    mg.move_to(170, 102); mg.line_to(402, 102); mg.stroke();

    for (var m = 0; m < 8; m++) {
        _drawKnob(mg, m, KNOBS[m].cx, KNOBS[m].cy, macroNames[m]);
    }

    // FILTER 1 card
    _setColor(mg, C_CARD, 1.0);
    _rr(mg, FLT1_CARD[0], FLT1_CARD[1], FLT1_CARD[2], FLT1_CARD[3], 4); mg.fill();
    _setColor(mg, C_BORDER, 0.65);
    mg.set_line_width(0.8);
    _rr(mg, FLT1_CARD[0] + 0.5, FLT1_CARD[1] + 0.5, FLT1_CARD[2] - 1, FLT1_CARD[3] - 1, 4); mg.stroke();
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(6.8);
    _setColor(mg, C_DIM, 1.0);
    mg.move_to(426, 41.0); mg.show_text("FILTER 1");

    // FILTER 2 card
    _setColor(mg, C_CARD, 1.0);
    _rr(mg, FLT2_CARD[0], FLT2_CARD[1], FLT2_CARD[2], FLT2_CARD[3], 4); mg.fill();
    _setColor(mg, C_BORDER, 0.65);
    _rr(mg, FLT2_CARD[0] + 0.5, FLT2_CARD[1] + 0.5, FLT2_CARD[2] - 1, FLT2_CARD[3] - 1, 4); mg.stroke();
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(6.8);
    _setColor(mg, C_DIM, 1.0);
    mg.move_to(426, 110.5); mg.show_text("FILTER 2");

    for (var f = 0; f < 6; f++) {
        _drawKnob(mg, 8 + f, KNOBS[8 + f].cx, KNOBS[8 + f].cy, FLT_LABELS[f]);
    }

    // Discard-confirm overlay (drawn last, over the left column + top band only)
    if (confirmTarget) _drawConfirm(mg);
}

// ---------- Overlay painting ----------
function _drawOvPanel(mg) {
    _setColor(mg, C_OV, 1.0);
    _rr(mg, OV_X, OV_Y, OV_W, OV_TOPH, 4); mg.fill();
    _rr(mg, OV_X, OV_Y, OV_LEFTW, OV_BOT - OV_Y, 4); mg.fill();
    _setColor(mg, C_BORDER, 0.95);
    mg.set_line_width(1.0);
    _rr(mg, OV_X + 0.5, OV_Y + 0.5, OV_W - 1, OV_TOPH - 1, 4); mg.stroke();
    _rr(mg, OV_X + 0.5, OV_Y + 0.5, OV_LEFTW - 1, OV_BOT - OV_Y - 1, 4); mg.stroke();
    // erase the two internal seam segments so the L-shaped panel reads as one popup
    _setColor(mg, C_OV, 1.0);
    mg.rectangle(OV_X + 1.2, OV_Y + OV_TOPH - 1.9, OV_LEFTW - 2.4, 2.8); mg.fill();
    mg.rectangle(OV_X + OV_LEFTW - 2.0, OV_Y + 0.7, 2.6, OV_TOPH - 2.2); mg.fill();
}

function _drawSmallBtn(mg, r, label, flags, fs) {
    var x = r[0], y = r[1], w = r[2], h = r[3];
    if (flags.active) {
        _setColor(mg, C_AMBER, flags.pressed ? 0.38 : 0.22);
        _rr(mg, x, y, w, h, 3); mg.fill();
        _setColor(mg, C_AMBER, 0.9);
        mg.set_line_width(0.9);
        _rr(mg, x + 0.45, y + 0.45, w - 0.9, h - 0.9, 3); mg.stroke();
    } else {
        if (flags.pressed) _setColor(mg, C_AMBER, 0.28);
        else if (flags.hover) _setColor(mg, [1, 1, 1, 1], 0.10);
        else _setColor(mg, C_CARD, 1.0);
        _rr(mg, x, y, w, h, 3); mg.fill();
        if (flags.hover || flags.pressed) _setColor(mg, C_AMBER, 0.65);
        else _setColor(mg, C_BORDER, 0.75);
        mg.set_line_width(0.8);
        _rr(mg, x + 0.4, y + 0.4, w - 0.8, h - 0.8, 3); mg.stroke();
    }
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(fs);
    if (flags.active) _setColor(mg, C_AMBER, 1.0);
    else if (flags.hover || flags.pressed) _setColor(mg, C_TEXT, 1.0);
    else if (flags.dim) _setColor(mg, C_DIM, 0.6);
    else _setColor(mg, C_MUTED, 1.0);
    _cText(mg, label, x + w * 0.5, y + h * 0.5 + fs * 0.36);
}

function _drawConfirm(mg) {
    _drawOvPanel(mg);
    var bank = confirmTarget.bank, patch = confirmTarget.patch;
    var nm = "";
    var sl = _slotLabel(bank, patch);

    // Title (top band left)
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(8.6);
    _setColor(mg, C_AMBER, 1.0);
    mg.move_to(11, 17.5); mg.show_text("UNSAVED EDITS");

    // Message (top band right, two lines)
    mg.select_font_face("Ableton Sans Medium", "normal", "normal");
    mg.set_font_size(8.0);
    _setColor(mg, C_TEXT, 0.95);
    mg.move_to(180, 18.0);
    mg.show_text(_short("\u201C" + patchName + "\u201D hasn\u2019t been written to the synth.", 64));
    mg.set_font_size(7.2);
    _setColor(mg, C_MUTED, 1.0);
    mg.move_to(180, 36.5);
    mg.show_text(_short("Opening " + sl + (nm ? " \u201C" + nm + "\u201D" : "") + " replaces it and discards those changes.", 84));
    mg.set_font_size(6.4);
    _setColor(mg, C_DIM, 0.9);
    _rText(mg, "click outside to cancel", OV_X + OV_W - 8, 36.5);

    // Left panel: target slot, its name, explanation, buttons
    mg.select_font_face("Ableton Sans Bold", "normal", "bold");
    mg.set_font_size(15.0);
    _setColor(mg, C_AMBER, 1.0);
    mg.move_to(12, 74); mg.show_text(sl);
    mg.select_font_face("Ableton Sans Medium", "normal", "normal");
    mg.set_font_size(8.2);
    _setColor(mg, C_TEXT, 0.95);
    mg.move_to(12, 90); mg.show_text(_short(nm || "Stored patch", 26));
    mg.set_font_size(6.8);
    _setColor(mg, C_MUTED, 1.0);
    mg.move_to(12, 109); mg.show_text("The patch open in the editor has");
    mg.move_to(12, 119); mg.show_text("unsaved changes. They will be lost.");

    _drawSmallBtn(mg, CONF_CANCEL, "CANCEL", {
        active: false,
        hover: !!(hoverTarget && hoverTarget.kind === "cancel"),
        pressed: !!(pressTarget && pressTarget.kind === "cancel"),
        dim: false
    }, 6.8);
    _drawSmallBtn(mg, CONF_OK, "DISCARD & OPEN", {
        active: true,
        hover: false,
        pressed: !!(pressTarget && pressTarget.kind === "confirm"),
        dim: false
    }, 6.6);
}
