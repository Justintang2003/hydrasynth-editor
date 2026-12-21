/*
 * hydra_scope_node.js  (Node for Max — inside the companion Hydrasynth_Scope audio effect)
 *
 * The oscilloscope card in the Hydrasynth_Editor window connects to this local WebSocket:
 *     ws://127.0.0.1:39888/scope   (39888..39892, first free port)
 * and receives the newest audio waveform as { type: "scope", samples: [...] } (~30 fps).
 *
 * The capture js sends "wave <samples…>" to this script. When run under plain node (no
 * max-api) the same messages can be piped on stdin for testing.
 */
const http = require("http");
const crypto = require("crypto");

let maxApi = null;
try {
  maxApi = require("max-api");
} catch (e) {
  maxApi = null;
}

const PORTS = [39888, 39889, 39890, 39891, 39892];
const clients = new Set();
let lastFrame = null;

function wsSendText(socket, text) {
  if (!socket || socket.destroyed || !socket.writable) return;
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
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

function handleUpgrade(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }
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
  clients.add(socket);
  if (lastFrame) wsSendText(socket, lastFrame);
  socket.on("data", (chunk) => {
    // Reply to close/ping frames minimally; we don't expect data from the page.
    if (chunk.length && (chunk[0] & 0x0f) === 0x08) {
      try {
        socket.end();
      } catch (_) {}
    } else if (chunk.length && (chunk[0] & 0x0f) === 0x09) {
      try {
        socket.write(Buffer.concat([Buffer.from([0x8a, 0]), Buffer.alloc(0)]));
      } catch (_) {}
    }
  });
  const cleanup = () => clients.delete(socket);
  socket.on("close", cleanup);
  socket.on("error", cleanup);
}

function broadcastWave(args) {
  const samples = [];
  for (const a of args) {
    if (typeof a === "number" && Number.isFinite(a)) samples.push(Math.round(a * 1000) / 1000);
    else if (Array.isArray(a)) {
      for (const v of a) if (typeof v === "number" && Number.isFinite(v)) samples.push(Math.round(v * 1000) / 1000);
    }
  }
  if (!samples.length) return;
  lastFrame = JSON.stringify({ type: "scope", samples });
  for (const sock of clients) wsSendText(sock, lastFrame);
}

if (maxApi) {
  maxApi.addHandler("wave", (...args) => broadcastWave(args));
}

function listenFrom(idx) {
  if (idx >= PORTS.length) {
    if (maxApi) maxApi.post("Hydrasynth Scope: no free local port in " + PORTS.join(","));
    return;
  }
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Hydrasynth Scope WebSocket ready\n");
  });
  srv.on("upgrade", (req, socket) => handleUpgrade(req, socket));
  srv.once("error", () => {
    try {
      srv.close();
    } catch (_) {}
    listenFrom(idx + 1);
  });
  srv.listen(PORTS[idx], "127.0.0.1", () => {
    const msg = "Hydrasynth Scope: WebSocket on ws://127.0.0.1:" + PORTS[idx] + "/scope";
    if (maxApi) maxApi.post(msg);
    else console.log(msg);
  });
}

listenFrom(0);

if (!maxApi) {
  // Standalone test mode: feed "wave 0.1 -0.2 …" lines on stdin.
  process.stdin.setEncoding("utf8");
  let buf = "";
  process.stdin.on("data", (chunk) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const parts = line.split(/\s+/);
      if (parts[0] === "wave") broadcastWave(parts.slice(1).map(Number));
    }
  });
}
