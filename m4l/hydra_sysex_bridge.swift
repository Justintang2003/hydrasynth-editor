/*
 * hydra_sysex_bridge.swift
 * Lightweight macOS CoreMIDI line-delimited bridge for ASM Hydrasynth SysEx + NRPN + Channel MIDI.
 * Bypasses Ableton Live's M4L SysEx restrictions by talking directly to the Hydrasynth's USB MIDI
 * port: any model whose port name contains "Hydrasynth" ("Hydrasynth DR" = Desktop, "Hydrasynth
 * Deluxe", "Hydrasynth Explorer", "Hydrasynth Keyboard"). The port's own name is reported in
 * `ready`, so the editor shows what is actually connected.
 *
 * stdout (one JSON line per event):
 *   {"type":"ready","in":"Hydrasynth DR","out":"Hydrasynth DR"}      (or "Hydrasynth Deluxe", ...)
 *   {"type":"waiting","reason":"hydrasynth_not_found"}
 *   {"type":"midi","hex":"f000202b...f7"}
 *   {"type":"error","msg":"..."}
 *
 * stdin (one line per command):
 *   SEND <hex string>
 *   STATUS
 *   QUIT
 */

import Foundation
import CoreMIDI

setbuf(stdout, nil)

func emit(_ dict: [String: String]) {
    if let data = try? JSONSerialization.data(withJSONObject: dict),
       let s = String(data: data, encoding: .utf8) {
        print(s)
    }
}

func hexFromBytes(_ bytes: [UInt8]) -> String {
    let lut: [Character] = Array("0123456789abcdef")
    var out = String()
    out.reserveCapacity(bytes.count * 2)
    for b in bytes {
        out.append(lut[Int(b >> 4)])
        out.append(lut[Int(b & 0x0F)])
    }
    return out
}

func bytesFromHex(_ hex: String) -> [UInt8] {
    var out: [UInt8] = []
    out.reserveCapacity(hex.count / 2)
    var chars = hex.makeIterator()
    while let c1 = chars.next(), let c2 = chars.next() {
        if let b = UInt8(String([c1, c2]), radix: 16) {
            out.append(b)
        }
    }
    return out
}

func endpointName(_ ep: MIDIEndpointRef) -> String {
    var disp: Unmanaged<CFString>?
    if MIDIObjectGetStringProperty(ep, kMIDIPropertyDisplayName, &disp) == noErr, let s = disp?.takeRetainedValue() {
        return s as String
    }
    var nm: Unmanaged<CFString>?
    if MIDIObjectGetStringProperty(ep, kMIDIPropertyName, &nm) == noErr, let s = nm?.takeRetainedValue() {
        return s as String
    }
    return ""
}

var client = MIDIClientRef()
var outPort = MIDIPortRef()
var inPort = MIDIPortRef()
var destEP = MIDIEndpointRef()
var srcEP = MIDIEndpointRef()
var sysexBuf: [UInt8] = []
var inSysex = false

let sendLock = NSLock()

func emitMessage(_ bytes: [UInt8]) {
    guard !bytes.isEmpty else { return }
    if bytes[0] >= 0xF8 { return } // ignore MIDI realtime clock/active sensing
    emit(["type": "midi", "hex": hexFromBytes(bytes)])
}

func handleIncomingBytes(_ bytes: [UInt8]) {
    var i = 0
    while i < bytes.count {
        let b = bytes[i]
        // Realtime bytes can appear anywhere, ignore them
        if b >= 0xF8 {
            i += 1
            continue
        }
        if inSysex {
            sysexBuf.append(b)
            if b == 0xF7 {
                emitMessage(sysexBuf)
                sysexBuf.removeAll(keepingCapacity: true)
                inSysex = false
            } else if b >= 0x80 && b != 0xF7 {
                // Aborted sysex by another status byte
                sysexBuf.removeAll(keepingCapacity: true)
                inSysex = false
                continue // reprocess b
            }
            i += 1
            continue
        }
        if b == 0xF0 {
            inSysex = true
            sysexBuf.removeAll(keepingCapacity: true)
            sysexBuf.append(b)
            i += 1
            continue
        }
        // Standard channel voice messages
        let status = b & 0xF0
        var len = 0
        switch status {
        case 0x80, 0x90, 0xA0, 0xB0, 0xE0: len = 3
        case 0xC0, 0xD0: len = 2
        default: len = 1
        }
        if b == 0xF1 || b == 0xF3 { len = 2 }
        else if b == 0xF2 { len = 3 }

        if i + len <= bytes.count {
            emitMessage(Array(bytes[i..<(i + len)]))
            i += len
        } else {
            break
        }
    }
}

/// Any Hydrasynth model's USB MIDI port has "hydrasynth" in its name: "Hydrasynth DR" (Desktop),
/// "Hydrasynth Deluxe", "Hydrasynth Explorer", "Hydrasynth Keyboard".
func isHydrasynthName(_ name: String) -> Bool {
    name.range(of: "hydrasynth", options: .caseInsensitive) != nil
}

/// The first Hydrasynth destination and source. When more than one Hydrasynth is connected, a
/// source with the same port name as the destination is preferred, so both belong to one synth.
func findHydrasynthEndpoints() -> (dest: MIDIEndpointRef, destName: String, src: MIDIEndpointRef, srcName: String) {
    var foundDest: MIDIEndpointRef = 0
    var foundDestName = ""
    for idx in 0..<MIDIGetNumberOfDestinations() {
        let ep = MIDIGetDestination(idx)
        let nm = endpointName(ep)
        if isHydrasynthName(nm) {
            foundDest = ep
            foundDestName = nm
            break
        }
    }

    var foundSrc: MIDIEndpointRef = 0
    var foundSrcName = ""
    for idx in 0..<MIDIGetNumberOfSources() {
        let ep = MIDIGetSource(idx)
        let nm = endpointName(ep)
        if !isHydrasynthName(nm) { continue }
        if foundSrc == 0 {
            foundSrc = ep
            foundSrcName = nm
        }
        if foundDest != 0 && nm == foundDestName {
            foundSrc = ep
            foundSrcName = nm
            break
        }
    }
    return (foundDest, foundDestName, foundSrc, foundSrcName)
}

/// Last status sent to stdout; CoreMIDI sends many notifications in bursts and each one
/// calls findAndConnect, but the node bridge only needs to hear about actual changes.
var lastStatusLine = ""

func findAndConnect(force: Bool = false) {
    let found = findHydrasynthEndpoints()

    if srcEP != 0 && srcEP != found.src {
        MIDIPortDisconnectSource(inPort, srcEP)
        srcEP = 0
    }
    destEP = found.dest

    if found.src != 0 && srcEP != found.src {
        let st = MIDIPortConnectSource(inPort, found.src, nil)
        if st == noErr {
            srcEP = found.src
        }
    }

    let ready = destEP != 0 && srcEP != 0
    let line = ready ? "ready|\(found.srcName)|\(found.destName)" : "waiting|hydrasynth_not_found"
    if !force && line == lastStatusLine { return }
    lastStatusLine = line
    if ready {
        emit(["type": "ready", "in": found.srcName, "out": found.destName])
    } else {
        emit(["type": "waiting", "reason": "hydrasynth_not_found"])
    }
}

// Create client
var st = MIDIClientCreateWithBlock("HydraSysExBridge" as CFString, &client) { _ in
    DispatchQueue.main.async {
        findAndConnect()
    }
}
guard st == noErr else {
    emit(["type": "error", "msg": "MIDIClientCreate failed \(st)"])
    exit(1)
}

st = MIDIOutputPortCreate(client, "HydraOut" as CFString, &outPort)
guard st == noErr else {
    emit(["type": "error", "msg": "MIDIOutputPortCreate failed \(st)"])
    exit(1)
}

st = MIDIInputPortCreateWithBlock(client, "HydraIn" as CFString, &inPort) { pktList, _ in
    var packet = pktList.pointee.packet
    for _ in 0..<pktList.pointee.numPackets {
        let len = Int(packet.length)
        if len > 0 {
            let bytes: [UInt8] = withUnsafePointer(to: &packet.data) { ptr in
                ptr.withMemoryRebound(to: UInt8.self, capacity: len) { buf in
                    Array(UnsafeBufferPointer(start: buf, count: len))
                }
            }
            handleIncomingBytes(bytes)
        }
        packet = MIDIPacketNext(&packet).pointee
    }
}
guard st == noErr else {
    emit(["type": "error", "msg": "MIDIInputPortCreate failed \(st)"])
    exit(1)
}

// Send SysEx / raw MIDI using MIDISend directly (reliable for rapid sequential SysEx on macOS)
func sendRaw(_ bytes: [UInt8]) {
    guard !bytes.isEmpty, destEP != 0 else { return }
    sendLock.lock()
    defer { sendLock.unlock() }

    // Allocate a contiguous buffer large enough for MIDIPacketList header + payload
    let maxBytes = bytes.count + 64
    let rawBuf = UnsafeMutablePointer<UInt8>.allocate(capacity: maxBytes)
    defer { rawBuf.deallocate() }

    rawBuf.withMemoryRebound(to: MIDIPacketList.self, capacity: 1) { pktListPtr in
        let pkt = MIDIPacketListInit(pktListPtr)
        let added = MIDIPacketListAdd(pktListPtr, maxBytes, pkt, 0, bytes.count, bytes)
        if added != nil {
            let s = MIDISend(outPort, destEP, pktListPtr)
            if s != noErr {
                emit(["type": "error", "msg": "MIDISend failed \(s)"])
            }
        } else {
            emit(["type": "error", "msg": "MIDIPacketListAdd failed len=\(bytes.count)"])
        }
    }
}

findAndConnect()

// Read stdin commands on background thread
DispatchQueue.global(qos: .userInteractive).async {
    while let line = readLine(strippingNewline: true) {
        if line.hasPrefix("SEND ") {
            let hex = String(line.dropFirst(5)).trimmingCharacters(in: .whitespaces)
            sendRaw(bytesFromHex(hex))
        } else if line == "STATUS" {
            DispatchQueue.main.async { findAndConnect(force: true) }
        } else if line == "QUIT" {
            exit(0)
        }
    }
    exit(0)
}

RunLoop.main.run()
