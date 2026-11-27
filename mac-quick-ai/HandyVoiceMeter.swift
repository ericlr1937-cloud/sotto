import AppKit
import CoreAudio

@MainActor
final class HandyVoiceMeter {
    private static let bundleID = "com.pais.handy"
    private let settingsURL = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Application Support/com.pais.handy/settings_store.json")
    private let levels = InputLevel()
    private let diagnostic = CommandLine.arguments.contains("--handy-diagnostics") ? HandyVoiceDiagnostic() : nil
    private var handy: NSRunningApplication?
    private var timer: Timer?
    private var inputProc: AudioDeviceIOProcID?
    private var inputDevice = AudioDeviceID(kAudioObjectUnknown)

    static var isSupported: Bool {
        if #available(macOS 14.2, *) { return true }
        return false
    }

    var level: CGFloat { CGFloat(levels.current) }

    func authorize() async -> Bool {
        if SottoMicrophoneIsAuthorized() { return true }
        return await withCheckedContinuation { continuation in
            SottoRequestMicrophoneAccess { continuation.resume(returning: $0) }
        }
    }

    func setMonitoring(_ enabled: Bool) {
        if enabled, Self.isSupported, SottoMicrophoneIsAuthorized() {
            guard timer == nil else { return }
            refresh()
            let timer = Timer(timeInterval: 0.2, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.refresh() }
            }
            timer.tolerance = 0.04
            RunLoop.main.add(timer, forMode: .common)
            self.timer = timer
        } else {
            timer?.invalidate()
            timer = nil
            handy = nil
            pause(!enabled ? "disabled" : !Self.isSupported ? "unsupported-macos" : "permission-required")
        }
    }

    private struct Preferences: Decodable {
        struct Settings: Decodable {
            let always_on_microphone: Bool
            let lazy_stream_close: Bool
        }

        let settings: Settings
    }

    private func refresh() {
        if handy?.isTerminated != false {
            handy = NSRunningApplication.runningApplications(withBundleIdentifier: Self.bundleID).first
        }
        guard SottoMicrophoneIsAuthorized() else { pause("permission-required"); return }
        guard #available(macOS 14.2, *) else { pause("unsupported-macos"); return }
        guard let pid = handy?.processIdentifier else { pause("handy-not-running"); return }
        switch HandyInputDevice.activity(processID: pid) {
        case .dormant:
            pause("dormant")
        case .unresolved:
            pause("handy-active-device-unavailable")
        case .active(let device):
            guard let data = try? Data(contentsOf: settingsURL),
                  let settings = try? JSONDecoder().decode(Preferences.self, from: data).settings else {
                pause("handy-settings-unavailable")
                return
            }
            guard !settings.always_on_microphone, !settings.lazy_stream_close else {
                pause("handy-settings-keep-input-open")
                return
            }
            selectDevice(device)
            if inputProc != nil {
                diagnostic?.observe(levels.recentValue)
            }
        }
    }

    private func pause(_ stage: String) {
        selectDevice(AudioDeviceID(kAudioObjectUnknown))
        diagnostic?.transition(stage)
    }

    private func selectDevice(_ device: AudioDeviceID) {
        guard inputDevice != device else { return }
        if let inputProc {
            AudioDeviceStop(inputDevice, inputProc)
            AudioDeviceDestroyIOProcID(inputDevice, inputProc)
            self.inputProc = nil
            diagnostic?.end()
        }
        inputDevice = device
        levels.reset()
        guard device != AudioDeviceID(kAudioObjectUnknown) else { return }
        diagnostic?.transition("handy-active")
        guard firstInputIsFloatPCM(on: device) else {
            diagnostic?.transition("tap-format-unavailable")
            return
        }
        var proc: AudioDeviceIOProcID?
        let status = AudioDeviceCreateIOProcIDWithBlock(&proc, device, nil) { [levels] _, input, _, _, _ in
            levels.record(input.pointee)
        }
        guard status == noErr, let proc else {
            diagnostic?.transition("tap-create-failed \(status)")
            return
        }
        let start = AudioDeviceStart(device, proc)
        guard start == noErr else {
            AudioDeviceDestroyIOProcID(device, proc)
            diagnostic?.transition("tap-start-failed \(start)")
            return
        }
        inputProc = proc
        diagnostic?.transition("tap-started")
    }

    private func firstInputIsFloatPCM(on device: AudioDeviceID) -> Bool {
        var address = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams,
                                                 mScope: kAudioObjectPropertyScopeInput,
                                                 mElement: kAudioObjectPropertyElementMain)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(device, &address, 0, nil, &size) == noErr,
              size >= MemoryLayout<AudioStreamID>.size else { return false }
        let streams = [AudioStreamID](unsafeUninitializedCapacity: Int(size) / MemoryLayout<AudioStreamID>.size) {
            guard AudioObjectGetPropertyData(device, &address, 0, nil, &size, $0.baseAddress!) == noErr else { return }
            $1 = Int(size) / MemoryLayout<AudioStreamID>.size
        }
        guard let first = streams.first else { return false }
        address.mSelector = kAudioStreamPropertyVirtualFormat
        address.mScope = kAudioObjectPropertyScopeGlobal
        var format = AudioStreamBasicDescription()
        size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        return AudioObjectGetPropertyData(first, &address, 0, nil, &size, &format) == noErr
            && format.mFormatID == kAudioFormatLinearPCM && format.mBitsPerChannel == 32
            && format.mFormatFlags & kAudioFormatFlagIsFloat != 0
            && format.mFormatFlags & kAudioFormatFlagIsBigEndian == 0
    }
}

@available(macOS 14.2, *)
enum HandyInputDevice {
    enum Activity {
        case dormant, unresolved, active(AudioDeviceID)
    }

    static func activity(processID: pid_t) -> Activity {
        var processID = processID
        var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyTranslatePIDToProcessObject,
                                                 mScope: kAudioObjectPropertyScopeGlobal,
                                                 mElement: kAudioObjectPropertyElementMain)
        var object = AudioObjectID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address,
                                         UInt32(MemoryLayout<pid_t>.size), &processID, &size, &object) == noErr,
              object != AudioObjectID(kAudioObjectUnknown) else { return .dormant }
        address.mSelector = kAudioProcessPropertyIsRunningInput
        var running: UInt32 = 0
        size = UInt32(MemoryLayout<UInt32>.size)
        guard AudioObjectGetPropertyData(object, &address, 0, nil, &size, &running) == noErr,
              running != 0 else { return .dormant }

        address.mSelector = kAudioProcessPropertyDevices
        address.mScope = kAudioObjectPropertyScopeInput
        var device = AudioDeviceID(kAudioObjectUnknown)
        size = UInt32(MemoryLayout<AudioDeviceID>.size)
        guard AudioObjectGetPropertyData(object, &address, 0, nil, &size, &device) == noErr,
              size == MemoryLayout<AudioDeviceID>.size, device != AudioDeviceID(kAudioObjectUnknown) else { return .unresolved }
        return .active(device)
    }
}

// This diagnostic is enabled by a launch argument and emits only coarse transitions to stderr.
private final class HandyVoiceDiagnostic {
    private var lastStage = ""
    private var bands: Set<String> = []
    private let output = FileHandle.standardError

    init() {
        let descriptor = output.fileDescriptor
        // A detached observer should never terminate or stall the app.
        _ = fcntl(descriptor, F_SETNOSIGPIPE, 1)
        let flags = fcntl(descriptor, F_GETFL)
        if flags >= 0 { _ = fcntl(descriptor, F_SETFL, flags | O_NONBLOCK) }
    }

    func transition(_ stage: String) {
        guard stage != lastStage else { return }
        lastStage = stage
        emit(stage)
    }

    func observe(_ level: Float?) {
        guard let level else { return }
        let band: String
        if level < 0.12 {
            band = "quiet"
        } else if level < 0.55 {
            band = "speaking"
        } else {
            band = "loud"
        }
        if bands.insert(band).inserted { emit(band) }
    }

    func end() {
        transition("released")
        bands.removeAll()
    }

    private func emit(_ stage: String) {
        let line = "[sotto-handy] \(stage)\n"
        try? output.write(contentsOf: Data(line.utf8))
    }
}

// The real-time tap hands off one level. Raw samples never leave the callback.
private final class InputLevel: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Float = 0
    private var updatedAt: TimeInterval = 0

    var current: Float { recentValue ?? 0 }

    var recentValue: Float? {
        lock.lock()
        defer { lock.unlock() }
        return updatedAt > 0 && ProcessInfo.processInfo.systemUptime - updatedAt < 0.25 ? value : nil
    }

    func reset() {
        lock.lock()
        updatedAt = 0
        value = 0
        lock.unlock()
    }

    func record(_ list: AudioBufferList) {
        guard list.mNumberBuffers > 0 else { return }
        let buffer = list.mBuffers
        guard let channel = buffer.mData?.assumingMemoryBound(to: Float.self),
              buffer.mNumberChannels > 0 else { return }
        let stride = Int(buffer.mNumberChannels)
        let frames = Int(buffer.mDataByteSize) / (MemoryLayout<Float>.size * stride)
        guard frames > 1 else { return }
        let next = voiceAmplitude(channel, frames: frames, stride: stride)
        // The audio callback can skip a sample if the animation is reading the level.
        guard lock.try() else { return }
        value = next
        updatedAt = ProcessInfo.processInfo.systemUptime
        lock.unlock()
    }
}

func voiceAmplitude(_ samples: UnsafePointer<Float>, frames: Int, stride: Int) -> Float {
    var sum: Float = 0
    var energy: Float = 0
    for index in 0..<frames {
        let amplitude = samples[index * stride]
        sum += amplitude
        energy += amplitude * amplitude
    }
    let mean = sum / Float(frames)
    let power = max(energy / Float(frames) - mean * mean, 0.000_000_01)
    let db = 10 * log10(power)
    return min(max((db + 50) / 38, 0), 1)
}
