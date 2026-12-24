/*
 * hydra_sysex_node.js (Node for Max)
 * 1. Serves dist/ on http://127.0.0.1:<port>/ for Max jweb (zero CORS / ES module issues).
 * 2. Provides a zero-dependency RFC 6455 WebSocket endpoint (/midi) for rock-solid,
 *    full-duplex, arbitrary-length SysEx streaming between jweb and Swift CoreMIDI.
 * 3. Spawns ./hydra_sysex_bridge to talk directly to the connected Hydrasynth (any model whose
 *    port name contains "Hydrasynth": "Hydrasynth DR" Desktop, "Hydrasynth Deluxe", ...) via CoreMIDI.
 */

const maxApi = require("max-api");
const { spawn } = require("child_process");
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const os = require("os");

const BASE_DIR = __dirname;
const DIST_DIR = path.join(BASE_DIR, "dist");
const BRIDGE_BIN = path.join(BASE_DIR, "hydra_sysex_bridge");
const PATCH_MENU_BIN = path.join(BASE_DIR, "hydra_patch_menu");
/** Shown when the bridge is ready but didn't report the port's name. */
const DEFAULT_PORT_NAME = "Hydrasynth";
/**
 * Persistent patch-name + category cache. Kept outside the device folder so reinstalling
 * Hydrasynth_Editor does not wipe it; categories are reused while a slot's name is unchanged
 * and only user patches whose name changed are re-read from the synth.
 */
const META_CACHE_FILE = path.join(
    os.homedir(), "Library", "Application Support", "Hydrasynth Editor", "patch-meta-cache.json"
);
let metaCacheDisk = null;
let metaCacheLastSaved = "";
let metaCacheWriteTimer = null;

function getMetaCacheData() {
    if (metaCacheDisk !== null) return metaCacheDisk;
    metaCacheDisk = { v: 1, banks: {} };
    try {
        const raw = fs.readFileSync(META_CACHE_FILE, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && parsed.v === 1 && parsed.banks && typeof parsed.banks === "object") {
            metaCacheDisk = parsed;
            metaCacheLastSaved = raw;
        }
    } catch (_) { /* no cache yet */ }
    return metaCacheDisk;
}

function writeMetaCacheNow() {
    if (!metaCacheDisk) return;
    const text = JSON.stringify(metaCacheDisk);
    if (text === metaCacheLastSaved) return;
    try {
        fs.mkdirSync(path.dirname(META_CACHE_FILE), { recursive: true });
        const tmp = META_CACHE_FILE + ".tmp";
        fs.writeFileSync(tmp, text, "utf8");
        fs.renameSync(tmp, META_CACHE_FILE);
        metaCacheLastSaved = text;
    } catch (err) {
        maxApi.post(`[meta_cache] write failed: ${err && err.message ? err.message : err}`);
    }
}

function saveMetaCacheFromApp(data) {
    if (!data || typeof data !== "object" || data.v !== 1 || !data.banks || typeof data.banks !== "object") return;
    metaCacheDisk = data;
    if (metaCacheWriteTimer) return;
    metaCacheWriteTimer = setTimeout(() => {
        metaCacheWriteTimer = null;
        writeMetaCacheNow();
    }, 800);
}

/**
 * Persistent Expressive Sources customization (global custom CC library + per-patch visible
 * sources). Kept outside the device folder so reloading or reinstalling Hydrasynth_Editor
 * (which binds a new localhost port and resets WebView localStorage) does not wipe it.
 */
const EXPR_PREFS_FILE = path.join(
    os.homedir(), "Library", "Application Support", "Hydrasynth Editor", "expressive-sources.json"
);
let exprPrefsDisk = null;
let exprPrefsLastSaved = "";
let exprPrefsWriteTimer = null;

function getExprPrefsData() {
    if (exprPrefsDisk !== null) return exprPrefsDisk;
    exprPrefsDisk = { v: 1, savedCcs: [], byPatch: {} };
    try {
        const raw = fs.readFileSync(EXPR_PREFS_FILE, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && parsed.v === 1 && Array.isArray(parsed.savedCcs) && parsed.byPatch && typeof parsed.byPatch === "object") {
            exprPrefsDisk = parsed;
            exprPrefsLastSaved = raw;
        }
    } catch (_) { /* no prefs file yet */ }
    return exprPrefsDisk;
}

function writeExprPrefsNow() {
    if (!exprPrefsDisk) return;
    const text = JSON.stringify(exprPrefsDisk);
    if (text === exprPrefsLastSaved) return;
    try {
        fs.mkdirSync(path.dirname(EXPR_PREFS_FILE), { recursive: true });
        const tmp = EXPR_PREFS_FILE + ".tmp";
        fs.writeFileSync(tmp, text, "utf8");
        fs.renameSync(tmp, EXPR_PREFS_FILE);
        exprPrefsLastSaved = text;
    } catch (err) {
        maxApi.post(`[expr_prefs] write failed: ${err && err.message ? err.message : err}`);
    }
}

function saveExprPrefsFromApp(data) {
    if (!data || typeof data !== "object" || data.v !== 1 || !Array.isArray(data.savedCcs) || !data.byPatch || typeof data.byPatch !== "object") return;
    exprPrefsDisk = data;
    if (exprPrefsWriteTimer) return;
    exprPrefsWriteTimer = setTimeout(() => {
        exprPrefsWriteTimer = null;
        writeExprPrefsNow();
    }, 300);
}
/** Hydrasynth patch categories (patch byte 8; CHOICE_TABLES[3] in the editor). */
const PATCH_CATEGORY_NAMES = [
    "Ambient", "Arp", "Bass", "BassLead", "Brass", "Chord", "Drum", "E-piano", "FX",
    "FxMusic", "Keys", "Lead", "Organ", "Pad", "Perc", "Rhythmic", "Sequence",
    "Strings", "Vocal",
];

const MIME = {
    ".html": "text/html; charset=utf-8",
    ".js":   "application/javascript; charset=utf-8",
    ".mjs":  "application/javascript; charset=utf-8",
    ".css":  "text/css; charset=utf-8",
    ".svg":  "image/svg+xml",
    ".png":  "image/png",
    ".jpg":  "image/jpeg",
    ".woff": "font/woff",
    ".woff2":"font/woff2",
    ".ttf":  "font/ttf",
    ".json": "application/json",
    ".ico":  "image/x-icon",
};

let server = null;
let serverUrl = "";
let liveTempo = null;
let bridgeProc = null;
let bridgeReady = false;
let bridgePortName = "";
let stdoutBuf = "";
const wsClients = new Set();

// ---------- Inline strip: patch metadata + native NSMenu patch picker ----------
// The 640x169 strip (hydra_editor_ui.js) opens a native macOS NSMenu on the patch name
// (hydra_patch_menu, spawned asynchronously with stdin JSON data). The jweb app sends its
// cached patch metadata ({bank -> names + categories}, loading progress, connection state)
// as `strip_meta`; node keeps the latest snapshot, asks the app for a fresh snapshot when the
// strip requests the menu (`strip_menu_req <reqId>`), and turns a selected patch into the
// existing `strip_goto <bank> <patch>` flow (the app answers `strip_confirm` if edits are dirty).
const stripMetaBanks = new Map(); // bank -> { names: string[128], categories: number[128] }
let stripMetaStatus = {
    connected: false,
    loading: false,
    done: 0,
    total: 1024,
    error: null,
    current: null, // { bank, patch } | null
};
let menuSeq = 0;
let pendingMenu = null; // { reqId, timer } while waiting briefly for a fresh strip_meta
let menuProc = null;

function parseBankMeta(bm) {
    if (!bm || typeof bm !== "object") return null;
    const bank = Number(bm.bank);
    if (!Number.isInteger(bank) || bank < 0 || bank > 7) return null;
    const names = Array.from({ length: 128 }, (_, i) => {
        const v = Array.isArray(bm.names) ? bm.names[i] : "";
        return typeof v === "string" ? v : String(v == null ? "" : v);
    });
    const categories = Array.from({ length: 128 }, (_, i) => {
        const c = Number(Array.isArray(bm.categories) ? bm.categories[i] : -1);
        return Number.isInteger(c) && c >= 0 && c <= 18 ? c : -1;
    });
    return { bank, names, categories };
}

function applyStripMeta(msg) {
    const s = { ...stripMetaStatus };
    if (typeof msg.connected === "boolean") s.connected = msg.connected;
    if (typeof msg.loading === "boolean") s.loading = msg.loading;
    if (Number.isFinite(Number(msg.done))) s.done = Math.max(0, Math.floor(Number(msg.done)));
    if (Number.isFinite(Number(msg.total))) s.total = Math.max(0, Math.floor(Number(msg.total)));
    s.error = (typeof msg.error === "string" && msg.error.trim()) ? msg.error.trim() : null;
    if (Object.prototype.hasOwnProperty.call(msg, "current")) {
        const cur = msg.current;
        const bank = cur ? Number(cur.bank) : NaN;
        const patch = cur ? Number(cur.patch) : NaN;
        s.current = (Number.isInteger(bank) && bank >= 0 && bank <= 7 &&
                     Number.isInteger(patch) && patch >= 0 && patch <= 127)
            ? { bank, patch }
            : null;
    }
    if (Array.isArray(msg.banks)) {
        const next = new Map();
        for (const bm of msg.banks) {
            const parsed = parseBankMeta(bm);
            if (parsed) next.set(parsed.bank, parsed);
        }
        stripMetaBanks.clear();
        for (const [bank, meta] of next) stripMetaBanks.set(bank, meta);
    }
    stripMetaStatus = s;
}

function buildMenuPayload() {
    const patches = [];
    const banks = [...stripMetaBanks.keys()].sort((a, b) => a - b);
    for (const bank of banks) {
        const meta = stripMetaBanks.get(bank);
        for (let p = 0; p < 128; p++) {
            patches.push({
                bank,
                patch: p,
                name: meta.names[p] || "",
                cat: meta.categories[p],
            });
        }
    }
    let error = stripMetaStatus.error;
    if (!error && !stripMetaStatus.loading && stripMetaBanks.size === 0) {
        error = wsClients.size === 0
            ? "Open the editor window to load patches"
            : "No patch metadata yet — try again";
    }
    return {
        categories: PATCH_CATEGORY_NAMES,
        patches,
        current: stripMetaStatus.current,
        connected: stripMetaStatus.connected,
        loading: stripMetaStatus.loading,
        done: stripMetaStatus.done,
        total: stripMetaStatus.total,
        error,
    };
}

function launchPatchMenu() {
    if (menuProc) return;
    if (!fs.existsSync(PATCH_MENU_BIN)) {
        maxApi.post(`ERROR: missing ${PATCH_MENU_BIN}`);
        return;
    }
    try { fs.chmodSync(PATCH_MENU_BIN, 0o755); } catch (_) {}

    let proc;
    try {
        proc = spawn(PATCH_MENU_BIN, [], { stdio: ["pipe", "pipe", "pipe"] });
    } catch (err) {
        maxApi.post(`[hydra_patch_menu] spawn error: ${err.message}`);
        return;
    }
    menuProc = proc;
    let stdout = "";
    let stderr = "";
    const killTimer = setTimeout(() => {
        try { proc.kill("SIGTERM"); } catch (_) {}
    }, 180000);
    const cleanup = () => {
        clearTimeout(killTimer);
        if (menuProc === proc) menuProc = null;
    };

    proc.stdout.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
        if (stdout.length > 65536) stdout = stdout.slice(-65536);
    });
    proc.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
        if (stderr.length > 8192) stderr = stderr.slice(-8192);
    });
    proc.stdin.on("error", () => {});
    proc.on("error", (err) => {
        cleanup();
        maxApi.post(`[hydra_patch_menu] spawn error: ${err.message}`);
    });
    proc.on("close", () => {
        cleanup();
        if (stderr.trim()) maxApi.post(`[hydra_patch_menu] ${stderr.trim().slice(0, 500)}`);
        const trimmed = stdout.trim();
        if (!trimmed) return; // user cancelled (Esc / click outside)
        let picked;
        try {
            picked = JSON.parse(trimmed);
        } catch (err) {
            maxApi.post(`[hydra_patch_menu] parse error: ${err.message}`);
            return;
        }
        if (picked && picked.action === "refresh") {
            wsBroadcast({ type: "strip_categories_refresh" });
            return;
        }
        const bank = Number(picked && picked.bank);
        const patch = Number(picked && picked.patch);
        if (!Number.isInteger(bank) || bank < 0 || bank > 7 ||
            !Number.isInteger(patch) || patch < 0 || patch > 127) return;
        broadcastStripGoto(bank, patch, 0);
        maxApi.outlet("strip_picked", bank, patch);
    });

    try {
        proc.stdin.end(JSON.stringify(buildMenuPayload()));
    } catch (err) {
        maxApi.post(`[hydra_patch_menu] stdin error: ${err.message}`);
        try { proc.kill("SIGKILL"); } catch (_) {}
    }
}

// ---------- Minimal RFC 6455 WebSocket helpers (text frames) ----------
function wsSendText(socket, text) {
    if (!socket || socket.destroyed || !socket.writable) return;
    const payload = Buffer.from(text, "utf8");
    const len = payload.length;
    let header;
    if (len < 126) {
        header = Buffer.alloc(2);
        header[0] = 0x81; // FIN + text
        header[1] = len;
    } else if (len < 65536) {
        header = Buffer.alloc(4);
        header[0] = 0x81;
        header[1] = 126;
        header.writeUInt16BE(len, 2);
    } else {
        header = Buffer.alloc(10);
        header[0] = 0x81;
        header[1] = 127;
        header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
        socket.write(Buffer.concat([header, payload]));
    } catch (_) {}
}

function wsBroadcast(obj) {
    const text = JSON.stringify(obj);
    for (const sock of wsClients) {
        wsSendText(sock, text);
    }
}

/** The one path a chosen slot takes to the editor app (strip menu + strip < > step). */
function broadcastStripGoto(bank, patch, force) {
    wsBroadcast({ type: "strip_goto", bank, patch, force: force ? 1 : 0 });
}

function handleWsUpgrade(req, socket) {
    const key = req.headers["sec-websocket-key"];
    if (!key) { socket.destroy(); return; }
    const accept = crypto
        .createHash("sha1")
        .update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
        .digest("base64");

    socket.write(
        "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    wsClients.add(socket);
    // Send current bridge state immediately
    wsSendText(socket, JSON.stringify(
        bridgeReady
            ? { type: "status", status: "ready", port: bridgePortName || DEFAULT_PORT_NAME }
            : { type: "status", status: "waiting", port: "" }
    ));
    if (liveTempo !== null) wsSendText(socket, JSON.stringify({ type: "tempo", bpm: liveTempo }));
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 2) {
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            let len = buf[1] & 0x7f;
            let off = 2;
            if (len === 126) {
                if (buf.length < 4) return;
                len = buf.readUInt16BE(2);
                off = 4;
            } else if (len === 127) {
                if (buf.length < 10) return;
                len = Number(buf.readBigUInt64BE(2));
                off = 10;
            }
            const maskLen = masked ? 4 : 0;
            if (buf.length < off + maskLen + len) return;
            const mask = masked ? buf.subarray(off, off + 4) : null;
            off += maskLen;
            const payload = Buffer.from(buf.subarray(off, off + len));
            buf = buf.subarray(off + len);
            if (masked && mask) {
                for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
            }
            if (opcode === 0x08) { // close
                socket.end();
                return;
            } else if (opcode === 0x09) { // ping -> pong
                const pong = Buffer.concat([Buffer.from([0x8a, payload.length]), payload]);
                try { socket.write(pong); } catch (_) {}
            } else if (opcode === 0x01) { // text
                try {
                    const msg = JSON.parse(payload.toString("utf8"));
                    if (msg.type === "midi_send" && typeof msg.hex === "string") {
                        if (bridgeProc && bridgeProc.stdin.writable) {
                            bridgeProc.stdin.write(`SEND ${msg.hex}\n`);
                        }
                    } else if (msg.type === "status_req") {
                        if (!bridgeProc) startBridge();
                        else if (bridgeReady) {
                            wsSendText(socket, JSON.stringify({ type: "status", status: "ready", port: bridgePortName || DEFAULT_PORT_NAME }));
                        } else {
                            bridgeProc.stdin.write("STATUS\n");
                        }
                    } else if (msg.type === "strip_state") {
                        // Forward compact inline strip state (patch name, macro names, 14 knob values) to Max UI
                        maxApi.outlet("strip_patch", String(msg.patchName || "---"), String(msg.slotLabel || ""));
                        if (Array.isArray(msg.macroNames)) {
                            maxApi.outlet("strip_mnames", ...msg.macroNames.map(s => String(s || "")));
                        }
                        if (Array.isArray(msg.norms)) {
                            maxApi.outlet("strip_vals", ...msg.norms.map(n => Number(n) || 0));
                        }
                    } else if (msg.type === "strip_meta") {
                        // Patch metadata snapshot from the editor app (bank names + categories).
                        applyStripMeta(msg);
                        if (pendingMenu && msg.reqId === pendingMenu.reqId) {
                            clearTimeout(pendingMenu.timer);
                            pendingMenu = null;
                            launchPatchMenu();
                        }
                    } else if (msg.type === "meta_cache_req") {
                        wsSendText(socket, JSON.stringify({ type: "meta_cache", data: getMetaCacheData() }));
                    } else if (msg.type === "meta_cache_save") {
                        saveMetaCacheFromApp(msg.data);
                    } else if (msg.type === "expr_prefs_req") {
                        wsSendText(socket, JSON.stringify({ type: "expr_prefs", data: getExprPrefsData() }));
                    } else if (msg.type === "expr_prefs_save") {
                        saveExprPrefsFromApp(msg.data);
                    } else if (msg.type === "strip_confirm") {
                        // The strip asked to open a slot while the open patch has unsaved edits:
                        // ask the strip to confirm (it shows an in-strip discard prompt).
                        const bank = Number(msg.bank);
                        const patch = Number(msg.patch);
                        if (Number.isInteger(bank) && bank >= 0 && bank <= 7 && Number.isInteger(patch) && patch >= 0 && patch <= 127) {
                            maxApi.outlet("strip_confirm", bank, patch);
                        }
                    }
                } catch (_) {}
            }
        }
    });

    const cleanup = () => wsClients.delete(socket);
    socket.on("close", cleanup);
    socket.on("error", cleanup);
}

// ---------- Static HTTP Server ----------
function startStaticServer() {
    if (server) {
        if (serverUrl) maxApi.outlet("url", serverUrl);
        return;
    }
    server = http.createServer((req, res) => {
        const cleanPath = (req.url || "/").split("?")[0];
        let filePath = path.join(DIST_DIR, cleanPath === "/" ? "index.html" : cleanPath);
        if (!filePath.startsWith(DIST_DIR)) {
            res.writeHead(403); res.end("Forbidden"); return;
        }
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            filePath = path.join(DIST_DIR, "index.html");
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
    });
    server.on("upgrade", (req, socket) => {
        if ((req.url || "").startsWith("/midi")) {
            handleWsUpgrade(req, socket);
        } else {
            socket.destroy();
        }
    });
    server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        serverUrl = `http://127.0.0.1:${addr.port}/`;
        maxApi.post(`HydraEditor server listening at ${serverUrl}`);
        maxApi.outlet("url", serverUrl);
    });
}

// ---------- Swift CoreMIDI Bridge ----------
function stopBridge() {
    const proc = bridgeProc;
    bridgeProc = null;
    bridgeReady = false;
    bridgePortName = "";
    if (!proc) return;
    // Detach first: a replaced/exited bridge must never broadcast stale state or MIDI.
    try { proc.stdout.removeAllListeners(); } catch (_) {}
    try { proc.stderr.removeAllListeners(); } catch (_) {}
    try { proc.removeAllListeners(); } catch (_) {}
    try { proc.stdin.end("QUIT\n"); } catch (_) {}
    try { proc.kill("SIGKILL"); } catch (_) {}
}

function startBridge() {
    if (bridgeProc) return;
    if (!fs.existsSync(BRIDGE_BIN)) {
        maxApi.post(`ERROR: missing ${BRIDGE_BIN}`);
        maxApi.outlet("bridge_status", "waiting", "bridge_missing");
        return;
    }
    try { fs.chmodSync(BRIDGE_BIN, 0o755); } catch (_) {}

    stdoutBuf = "";
    const proc = spawn(BRIDGE_BIN, [], { stdio: ["pipe", "pipe", "pipe"] });
    bridgeProc = proc;

    proc.stdout.on("data", (chunk) => {
        if (proc !== bridgeProc) return;
        stdoutBuf += chunk.toString("utf8");
        let nl;
        while ((nl = stdoutBuf.indexOf("\n")) !== -1) {
            const line = stdoutBuf.slice(0, nl).trim();
            stdoutBuf = stdoutBuf.slice(nl + 1);
            if (!line) continue;
            try {
                const msg = JSON.parse(line);
                if (msg.type === "midi" && msg.hex) {
                    wsBroadcast({ type: "midi", hex: msg.hex });
                } else if (msg.type === "ready") {
                    const changed = !bridgeReady || bridgePortName !== (msg.out || msg.in || DEFAULT_PORT_NAME);
                    bridgeReady = true;
                    bridgePortName = msg.out || msg.in || DEFAULT_PORT_NAME;
                    if (changed) {
                        maxApi.post(`HydraSysExBridge connected: ${bridgePortName}`);
                        maxApi.outlet("bridge_status", "ready", bridgePortName);
                        wsBroadcast({ type: "status", status: "ready", port: bridgePortName });
                    }
                } else if (msg.type === "waiting") {
                    const changed = bridgeReady;
                    bridgeReady = false;
                    bridgePortName = "";
                    if (changed) {
                        maxApi.outlet("bridge_status", "waiting", msg.reason || "not_found");
                        wsBroadcast({ type: "status", status: "waiting", port: "" });
                    }
                } else if (msg.type === "error") {
                    maxApi.post(`HydraSysExBridge error: ${msg.msg}`);
                }
            } catch (e) {
                maxApi.post(`HydraSysExBridge parse err: ${e.message}`);
            }
        }
    });

    proc.stderr.on("data", (chunk) => {
        if (proc !== bridgeProc) return;
        maxApi.post(`HydraSysExBridge stderr: ${chunk.toString("utf8").trim()}`);
    });

    proc.on("close", (code) => {
        if (proc !== bridgeProc) return;
        maxApi.post(`HydraSysExBridge exited (${code})`);
        bridgeProc = null;
        bridgeReady = false;
        bridgePortName = "";
        maxApi.outlet("bridge_status", "waiting", "exited");
        wsBroadcast({ type: "status", status: "waiting", port: "" });
    });

    proc.on("error", (err) => {
        if (proc !== bridgeProc) return;
        maxApi.post(`HydraSysExBridge spawn error: ${err.message}`);
    });
}

maxApi.addHandler("strip_set", (idx, norm) => {
    wsBroadcast({ type: "strip_set", idx: Number(idx), norm: Number(norm) });
});

maxApi.addHandler("strip_step", (dir) => {
    wsBroadcast({ type: "strip_step", dir: Number(dir) });
});

// Inline strip patch picker: open the native NSMenu at the mouse. Ask the editor app for a
// fresh metadata snapshot first (bounded wait; cached metadata or fallback menu if it is slow).
maxApi.addHandler("strip_menu", () => {
    if (menuProc || pendingMenu) return;
    const reqId = ++menuSeq;
    const waitMs = stripMetaBanks.size > 0 ? 450 : 1200;
    const timer = setTimeout(() => {
        if (!pendingMenu || pendingMenu.reqId !== reqId) return;
        pendingMenu = null;
        launchPatchMenu();
    }, waitMs);
    pendingMenu = { reqId, timer };
    if (wsClients.size > 0) {
        wsBroadcast({ type: "strip_menu_req", reqId });
    } else {
        clearTimeout(timer);
        pendingMenu = null;
        setImmediate(launchPatchMenu);
    }
});

// Inline strip patch picker: slot chosen by the user (force=1 after confirming discard) -> jweb app
maxApi.addHandler("strip_goto", (bank, patch, force) => {
    bank = Number(bank);
    patch = Number(patch);
    if (!Number.isInteger(bank) || bank < 0 || bank > 7 || !Number.isInteger(patch) || patch < 0 || patch > 127) return;
    broadcastStripGoto(bank, patch, Number(force) ? 1 : 0);
});

maxApi.addHandler("restart_bridge", () => {
    stopBridge();
    startBridge();
});

maxApi.addHandler("get_url", () => {
    if (serverUrl) maxApi.outlet("url", serverUrl);
    else startStaticServer();
});

// Live's project tempo from the Max patch (LOM live_set tempo) -> WebSocket -> BPM-synced timing.
maxApi.addHandler("live_tempo", (bpm) => {
    const value = Number(bpm);
    if (!Number.isFinite(value) || value < 1 || value > 1000) return;
    liveTempo = value;
    wsBroadcast({ type: "tempo", bpm: value });
});

// Live track MIDI (notes / CC / aftertouch / pitch bend) -> WebSocket -> live modulation rings.
// The Max patch parses incoming MIDI with [midiparse] and sends "live_<kind> a b" here.
for (const kind of ["note", "polyat", "cc", "at", "bend"]) {
    maxApi.addHandler("live_" + kind, (a, b) => {
        wsBroadcast({
            type: "live_midi",
            kind,
            a: Number(a) || 0,
            b: Number(b) || 0,
        });
    });
}

process.on("exit", () => {
    if (metaCacheWriteTimer) {
        clearTimeout(metaCacheWriteTimer);
        metaCacheWriteTimer = null;
    }
    writeMetaCacheNow();
    if (pendingMenu) {
        try { clearTimeout(pendingMenu.timer); } catch (_) {}
        pendingMenu = null;
    }
    if (menuProc) {
        try { menuProc.kill(); } catch (_) {}
        menuProc = null;
    }
    if (bridgeProc) {
        try { bridgeProc.kill(); } catch (_) {}
    }
    if (server) {
        try { server.close(); } catch (_) {}
    }
});

for (const sig of ["SIGTERM", "SIGINT"]) {
    process.on(sig, () => {
        if (metaCacheWriteTimer) {
            clearTimeout(metaCacheWriteTimer);
            metaCacheWriteTimer = null;
        }
        writeMetaCacheNow();
        process.exit(0);
    });
}

startStaticServer();
startBridge();
