/*
 * hydra_window_fit.js  (Max js — lives inside the floating "Hydrasynth SysEx Editor" subpatcher)
 *
 * Max does not move or resize presentation objects when a patcher window is resized, so the
 * embedded jweb keeps its initial 1280x760 box and any extra window area shows up as empty
 * background below / right of the page.
 *
 * This script polls the subpatcher window's real content size (Patcher.wind.size) and keeps
 * the jweb box's presentation_rect equal to it, so the web editor always fills the whole
 * window and follows the user dragging the window edges.
 */

var POLL_MS = 70;
var MIN_W = 240;
var MIN_H = 180;

var pollTask = null;
var lastW = 0;
var lastH = 0;

function loadbang() {
    start();
}

function start() {
    if (pollTask) return;
    pollTask = new Task(poll, this);
    pollTask.interval = POLL_MS;
    pollTask.repeat();
    poll();
}

function stop() {
    if (!pollTask) return;
    pollTask.cancel();
    pollTask = null;
}

function poll() {
    var p = this.patcher;
    if (!p) return;
    var w = 0;
    var h = 0;
    try {
        var sz = p.wind.size;
        w = Math.round(sz[0]);
        h = Math.round(sz[1]);
    } catch (e) {
        return; // window not ready yet
    }
    if (w < MIN_W || h < MIN_H) return; // collapsed / minimized / not laid out yet
    if (w === lastW && h === lastH) return;
    var jb = p.getnamed("ed-jweb");
    if (!jb) return;
    try {
        jb.setboxattr("presentation_rect", [0, 0, w, h]);
        lastW = w;
        lastH = h;
    } catch (e) {
        // keep polling; the box may not be ready yet
    }
}
