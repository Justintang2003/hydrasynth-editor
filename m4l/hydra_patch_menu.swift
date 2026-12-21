import AppKit
import Foundation

// hydra_patch_menu — Ultra-light native macOS NSMenu patch picker for the Hydrasynth inline strip.
// A windowless accessory app that pops up an NSMenu at the current mouse location:
//   Hydrasynth category (19 categories) -> preset "A017 Name"
//   Browse by Bank -> Bank A..H -> preset
//   Refresh Patch Categories
// Menu data is read as JSON from stdin (written by hydra_sysex_node.js) so no temp files or
// paths are needed. Prints one JSON object to stdout when an item is selected:
//   {"bank":B,"patch":P}  or  {"action":"refresh"}
// Cancelling prints nothing and exits 0.

struct PatchItem: Decodable {
    let bank: Int
    let patch: Int
    let name: String?
    let cat: Int?
}

struct CurrentSlot: Decodable {
    let bank: Int
    let patch: Int
}

struct MenuPayload: Decodable {
    let categories: [String]?
    let patches: [PatchItem]?
    let current: CurrentSlot?
    let connected: Bool?
    let loading: Bool?
    let done: Int?
    let total: Int?
    let error: String?
}

final class MenuTarget: NSObject {
    var selected: [String: Any]? = nil

    @objc func pick(_ sender: NSMenuItem) {
        if let info = sender.representedObject as? [String: Any] {
            selected = info
        }
    }

    @objc func refresh(_ sender: NSMenuItem) {
        selected = ["action": "refresh"]
    }
}

let fallbackCategories = [
    "Ambient", "Arp", "Bass", "BassLead", "Brass", "Chord", "Drum", "E-piano", "FX",
    "FxMusic", "Keys", "Lead", "Organ", "Pad", "Perc", "Rhythmic", "Sequence",
    "Strings", "Vocal"
]
let bankLetters = ["A", "B", "C", "D", "E", "F", "G", "H"]

func slotLabel(_ bank: Int, _ patch: Int) -> String {
    let letter = (bank >= 0 && bank < bankLetters.count) ? bankLetters[bank] : "?"
    return String(format: "%@%03d", letter, patch + 1)
}

func addHeader(_ menu: NSMenu, _ title: String, color: NSColor = .secondaryLabelColor) {
    let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    item.isEnabled = false
    let attrs: [NSAttributedString.Key: Any] = [
        .font: NSFont.boldSystemFont(ofSize: 11.0),
        .foregroundColor: color
    ]
    item.attributedTitle = NSAttributedString(string: title, attributes: attrs)
    menu.addItem(item)
}

func addDisabledLine(_ menu: NSMenu, _ title: String) {
    let item = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    item.isEnabled = false
    let attrs: [NSAttributedString.Key: Any] = [
        .font: NSFont.systemFont(ofSize: 12.0),
        .foregroundColor: NSColor.tertiaryLabelColor
    ]
    item.attributedTitle = NSAttributedString(string: title, attributes: attrs)
    menu.addItem(item)
}

func makePatchItem(_ patch: PatchItem, target: MenuTarget, current: CurrentSlot?) -> NSMenuItem {
    let nm = patch.name ?? ""
    let title = slotLabel(patch.bank, patch.patch) + (nm.isEmpty ? " —" : " " + nm)
    let item = NSMenuItem(title: title, action: #selector(MenuTarget.pick(_:)), keyEquivalent: "")
    item.target = target
    item.isEnabled = true
    item.representedObject = ["bank": patch.bank, "patch": patch.patch]
    if let cur = current, cur.bank == patch.bank && cur.patch == patch.patch {
        item.state = .on
    }
    return item
}

let input = FileHandle.standardInput.readDataToEndOfFile()
guard let payload = try? JSONDecoder().decode(MenuPayload.self, from: input) else {
    fputs("hydra_patch_menu: invalid JSON on stdin\n", stderr)
    exit(2)
}

let catNames = (payload.categories?.isEmpty == false) ? payload.categories! : fallbackCategories
let patches = (payload.patches ?? []).filter {
    $0.bank >= 0 && $0.bank < 8 && $0.patch >= 0 && $0.patch < 128
}
let current = payload.current
let connected = payload.connected ?? true
let loading = payload.loading ?? false
let done = payload.done ?? 0
let total = payload.total ?? 1024
let errorText = (payload.error ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
app.activate(ignoringOtherApps: true)

let target = MenuTarget()
let rootMenu = NSMenu(title: "Hydrasynth Patches")
rootMenu.autoenablesItems = false

// ---------- Status header(s) ----------
if !errorText.isEmpty {
    addHeader(rootMenu, "⚠ \(errorText)", color: .systemOrange)
}
if loading {
    addHeader(rootMenu, "Loading categories… \(done)/\(total)")
} else if !connected && patches.isEmpty {
    addHeader(rootMenu, "Synth not connected")
}

// ---------- Categories ----------
// A patch belongs in the category menu when it has a name and a valid category byte.
var byCategory: [Int: [PatchItem]] = [:]
for p in patches {
    guard let c = p.cat, c >= 0 && c < catNames.count else { continue }
    let nm = (p.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if nm.isEmpty { continue }
    byCategory[c, default: []].append(p)
}
for key in byCategory.keys {
    byCategory[key]!.sort { $0.bank != $1.bank ? $0.bank < $1.bank : $0.patch < $1.patch }
}
let hasCategoryData = !byCategory.isEmpty

if hasCategoryData || !loading {
    if !hasCategoryData && !loading {
        if !errorText.isEmpty || !connected {
            // Offline/error state already explained by the header; still expose the bank browser.
        } else if !patches.isEmpty {
            addDisabledLine(rootMenu, "Categories not loaded — use Browse by Bank")
        }
    }
    if hasCategoryData || loading {
        for (idx, name) in catNames.enumerated() {
            let items = byCategory[idx] ?? []
            if items.isEmpty {
                // While loading, hide empty categories; once complete show the full 19-category list.
                if loading { continue }
                let empty = NSMenuItem(title: "\(name) (0)", action: nil, keyEquivalent: "")
                empty.isEnabled = false
                let attrs: [NSAttributedString.Key: Any] = [
                    .font: NSFont.systemFont(ofSize: 12.0),
                    .foregroundColor: NSColor.tertiaryLabelColor
                ]
                empty.attributedTitle = NSAttributedString(string: "\(name) (0)", attributes: attrs)
                rootMenu.addItem(empty)
                continue
            }
            let catItem = NSMenuItem(title: "\(name) (\(items.count))", action: nil, keyEquivalent: "")
            catItem.isEnabled = true
            let subMenu = NSMenu(title: name)
            subMenu.autoenablesItems = false
            var lastBank = -1
            for p in items {
                if p.bank != lastBank {
                    if lastBank >= 0 { subMenu.addItem(NSMenuItem.separator()) }
                    addHeader(subMenu, "BANK \(bankLetters[p.bank])")
                    lastBank = p.bank
                }
                subMenu.addItem(makePatchItem(p, target: target, current: current))
            }
            if loading {
                subMenu.addItem(NSMenuItem.separator())
                addDisabledLine(subMenu, "Loading remaining patches…")
            }
            catItem.submenu = subMenu
            rootMenu.addItem(catItem)
        }
    }
}

// ---------- Fallback: Browse by Bank ----------
if !patches.isEmpty || !loading || !connected {
    rootMenu.addItem(NSMenuItem.separator())
    var byBank: [Int: [PatchItem]] = [:]
    for p in patches {
        byBank[p.bank, default: []].append(p)
    }
    for key in byBank.keys {
        byBank[key]!.sort { $0.patch < $1.patch }
    }
    let browseItem = NSMenuItem(title: "Browse by Bank", action: nil, keyEquivalent: "")
    let browseMenu = NSMenu(title: "Browse by Bank")
    browseMenu.autoenablesItems = false
    if byBank.isEmpty {
        addDisabledLine(browseMenu, loading ? "Loading patch names…" : "No patch names loaded")
    } else {
        for bank in 0..<8 {
            guard let bankPatches = byBank[bank], !bankPatches.isEmpty else { continue }
            let bankItem = NSMenuItem(title: "Bank \(bankLetters[bank])", action: nil, keyEquivalent: "")
            bankItem.isEnabled = true
            let bankMenu = NSMenu(title: "Bank \(bankLetters[bank])")
            bankMenu.autoenablesItems = false
            for p in bankPatches {
                bankMenu.addItem(makePatchItem(p, target: target, current: current))
            }
            bankItem.submenu = bankMenu
            browseMenu.addItem(bankItem)
        }
    }
    browseItem.submenu = browseMenu
    browseItem.isEnabled = !(byBank.isEmpty && !loading)
    rootMenu.addItem(browseItem)
}

// ---------- Refresh action ----------
rootMenu.addItem(NSMenuItem.separator())
let refreshItem = NSMenuItem(title: "Refresh Patch Categories", action: #selector(MenuTarget.refresh(_:)), keyEquivalent: "")
refreshItem.target = target
refreshItem.isEnabled = connected
refreshItem.representedObject = ["action": "refresh"]
rootMenu.addItem(refreshItem)

if rootMenu.items.isEmpty {
    addDisabledLine(rootMenu, "No patches available")
}

let mouseLoc = NSEvent.mouseLocation
_ = rootMenu.popUp(positioning: nil, at: mouseLoc, in: nil)

if let sel = target.selected,
   let out = try? JSONSerialization.data(withJSONObject: sel, options: []),
   let str = String(data: out, encoding: .utf8) {
    print(str)
    fflush(stdout)
}
