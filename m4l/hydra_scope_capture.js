/*
 * hydra_scope_capture.js  (Max js — inside the companion Hydrasynth_Scope audio effect)
 *
 * Banged ~28 times a second after record~ has written a fresh, contiguous 1024-sample window
 * into buffer~ hydra_scope_buf: reads all samples (no decimation, so saw edges and other
 * harmonics stay intact) and sends them as "wave <samples…>" to [node.script
 * hydra_scope_node.js], which forwards them over a local WebSocket to the oscilloscope card.
 */
var BUF_NAME = "hydra_scope_buf";

var buf = null;

function openBuffer() {
  try {
    buf = new Buffer(BUF_NAME);
  } catch (e) {
    buf = null;
  }
}

function loadbang() {
  openBuffer();
}

function bang() {
  if (!buf) openBuffer();
  if (!buf) return;
  var total = 0;
  try {
    total = buf.framecount();
  } catch (e) {
    total = 0;
  }
  if (!total) return;
  var all = null;
  try {
    all = buf.peek(1, 0, total);
  } catch (e) {
    all = null;
  }
  if (!all || !all.length) return;
  var msg = ["wave"];
  for (var i = 0; i < all.length; i++) {
    var v = all[i];
    if (typeof v !== "number" || !isFinite(v)) v = 0;
    msg.push(Math.round(v * 10000) / 10000);
  }
  outlet(0, msg);
}
