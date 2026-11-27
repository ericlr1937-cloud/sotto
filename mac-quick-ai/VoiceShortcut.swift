import Carbon.HIToolbox
import Foundation

struct VoiceShortcut: Equatable {
    static let preferenceKey = "sottoDictationShortcut"
    static let standard = VoiceShortcut(code: "KeyD", modifiers: ["control", "shift"])
    private static let handySettings: URL = {
        let defaultPath = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/com.pais.handy").path
        let path = ProcessInfo.processInfo.environment["VOICE_HANDY_DIR"] ?? defaultPath
        return URL(fileURLWithPath: (path as NSString).expandingTildeInPath)
            .appendingPathComponent("settings_store.json")
    }()

    private static let keyCodes: [String: Int] = [
        "KeyA": kVK_ANSI_A, "KeyB": kVK_ANSI_B, "KeyC": kVK_ANSI_C, "KeyD": kVK_ANSI_D,
        "KeyE": kVK_ANSI_E, "KeyF": kVK_ANSI_F, "KeyG": kVK_ANSI_G, "KeyH": kVK_ANSI_H,
        "KeyI": kVK_ANSI_I, "KeyJ": kVK_ANSI_J, "KeyK": kVK_ANSI_K, "KeyL": kVK_ANSI_L,
        "KeyM": kVK_ANSI_M, "KeyN": kVK_ANSI_N, "KeyO": kVK_ANSI_O, "KeyP": kVK_ANSI_P,
        "KeyQ": kVK_ANSI_Q, "KeyR": kVK_ANSI_R, "KeyS": kVK_ANSI_S, "KeyT": kVK_ANSI_T,
        "KeyU": kVK_ANSI_U, "KeyV": kVK_ANSI_V, "KeyW": kVK_ANSI_W, "KeyX": kVK_ANSI_X,
        "KeyY": kVK_ANSI_Y, "KeyZ": kVK_ANSI_Z,
        "Digit0": kVK_ANSI_0, "Digit1": kVK_ANSI_1, "Digit2": kVK_ANSI_2, "Digit3": kVK_ANSI_3,
        "Digit4": kVK_ANSI_4, "Digit5": kVK_ANSI_5, "Digit6": kVK_ANSI_6, "Digit7": kVK_ANSI_7,
        "Digit8": kVK_ANSI_8, "Digit9": kVK_ANSI_9, "Space": kVK_Space,
        "F1": kVK_F1, "F2": kVK_F2, "F3": kVK_F3, "F4": kVK_F4, "F5": kVK_F5, "F6": kVK_F6,
        "F7": kVK_F7, "F8": kVK_F8, "F9": kVK_F9, "F10": kVK_F10, "F11": kVK_F11, "F12": kVK_F12
    ]
    private static let modifierOrder = ["control", "option", "shift", "command"]
    private static let modifierBits: [String: Int] = [
        "control": controlKey, "option": optionKey, "shift": shiftKey, "command": cmdKey
    ]

    let code: String
    let modifiers: [String]
    let keyCode: UInt32

    private init(code: String, modifiers: [String]) {
        self.code = code
        self.modifiers = modifiers
        keyCode = UInt32(Self.keyCodes[code]!)
    }

    init?(_ payload: [String: Any]) {
        guard let code = payload["code"] as? String, Self.keyCodes[code] != nil,
              let modifiers = payload["modifiers"] as? [String], !modifiers.isEmpty,
              modifiers.count <= Self.modifierOrder.count, Set(modifiers).count == modifiers.count,
              modifiers.allSatisfy({ Self.modifierBits[$0] != nil }),
              modifiers.contains(where: { $0 != "shift" }) else { return nil }
        self.init(code: code, modifiers: Self.modifierOrder.filter(modifiers.contains))
    }

    var carbonModifiers: UInt32 {
        modifiers.reduce(0) { result, modifier in result | UInt32(Self.modifierBits[modifier]!) }
    }

    var publicValue: [String: Any] { ["code": code, "modifiers": modifiers] }
    var isQuickAI: Bool { code == "Space" && modifiers == ["option", "shift"] }

    func conflictsWithHandy() -> Bool {
        guard let settingsFile = try? Data(contentsOf: Self.handySettings),
              let document = try? JSONSerialization.jsonObject(with: settingsFile) as? [String: Any],
              let bindings = ((document["settings"] as? [String: Any]) ?? document)["bindings"] as? [String: Any] else {
            return false
        }
        let handyAliases = ["alt": "option", "ctrl": "control", "cmd": "command", "super": "command",
                            "meta": "command", "spacebar": "space"]
        let key = code.replacingOccurrences(of: #"^(Key|Digit)"#, with: "", options: .regularExpression).lowercased()
        let expected = Set(modifiers + [key])
        return bindings.values.contains { value in
            guard let binding = (value as? [String: Any])?["current_binding"] as? String else { return false }
            let parts = binding.lowercased().split(separator: "+").map { token in
                let name = token.trimmingCharacters(in: .whitespaces)
                return handyAliases[name] ?? name
            }
            return Set(parts) == expected
        }
    }
}
