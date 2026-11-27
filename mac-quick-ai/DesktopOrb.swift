import AppKit

struct DesktopOrbAppearance: Decodable, Equatable {
    enum Material: String, Decodable, CaseIterable {
        case particles = "particles-orb", siri = "siri-sheet", aura = "aura-field"
        case galaxy = "galaxy-orb", grain = "grain-orb", coral, pearl, wave
    }

    enum Density: String, Decodable {
        case low, medium, high

        var count: Int {
            switch self {
            case .low: 145
            case .medium: 235
            case .high: 350
            }
        }
    }

    static let standard = Self(material: .particles, size: 110, response: 20,
                               color: "#a58cff", density: .medium, motion: true)

    let material: Material
    let size: Double
    let response: Double
    let color: String
    let density: Density
    let motion: Bool

    var windowSide: CGFloat { 60 * min(max(size, 90), 120) / 100 + 16 }
    var responseAmount: CGFloat { min(max(response, 0), 35) / 35 }
    var animates: Bool { material != .particles || motion }

    var accent: NSColor {
        guard color.count == 7, color.hasPrefix("#"),
              let rgb = UInt32(color.dropFirst(), radix: 16) else { return Self.standard.accent }
        return NSColor(srgbRed: CGFloat(rgb >> 16) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
                       blue: CGFloat(rgb & 255) / 255, alpha: 1)
    }

    private struct Response: Decodable {
        let appearance: DesktopOrbAppearance
    }

    static func fetch(using session: URLSession) async -> Self? {
        let url = URL(string: "http://127.0.0.1:8799/api/ui/orb")!
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 2)
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return (try? JSONDecoder().decode(Response.self, from: data))?.appearance
    }
}

final class DesktopOrbArtwork: NSView {
    private struct Particle {
        let x: Double
        let y: Double
        let z: Double
        let seed: Double
        let warmth: Double
    }

    private struct Palette {
        let body: NSColor
        let light: NSColor
        let dark: NSColor
    }

    var appearanceStyle: DesktopOrbAppearance = .standard {
        didSet { needsDisplay = true }
    }
    var phase: Double = 0.6 {
        didSet { needsDisplay = true }
    }
    var emphasis: CGFloat = 0 {
        didSet { needsDisplay = true }
    }
    var voiceLevel: CGFloat = 0
    private let srgb = CGColorSpace(name: CGColorSpace.sRGB)!
    private let particles: [Particle] = (0..<350).map { index in
        // The golden angle distributes visible points without a latitude grid.
        let i = Double(index)
        let goldenAngle = Double.pi * (3 - sqrt(5.0))
        let azimuth = i * goldenAngle
        let height = 2 * ((i * (sqrt(2) - 1)).truncatingRemainder(dividingBy: 1)) - 1
        let latitudeRadius = sqrt(1 - height * height)
        let seed = (sin(i * 8.138 + 1.43) * 33_459.171).truncatingRemainder(dividingBy: 1)
        let warmth = (cos(i * 4.432 + 0.8) * 56_914.827).truncatingRemainder(dividingBy: 1)
        let depth = 0.70 + 0.27 * abs(warmth)
        return Particle(x: cos(azimuth) * latitudeRadius * depth, y: height * depth,
                        z: sin(azimuth) * latitudeRadius * depth, seed: abs(seed), warmth: abs(warmth))
    }

    override var isOpaque: Bool { false }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override func draw(_ dirtyRect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        let options = appearanceStyle
        let palette = palette(for: options)
        let rhythm = options.responseAmount * emphasis
        let idleRadius = min(bounds.width, bounds.height) / 2 - 8
        let expansion = 0.061 * rhythm + options.responseAmount * 0.35 * voiceLevel
        let radius = idleRadius + min(7, idleRadius * expansion)
        let center = CGPoint(x: bounds.midX, y: bounds.midY + 0.9 * sin(phase * 1.3))
        let sphere = CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2)

        let floor = CGPoint(x: center.x, y: center.y - radius * 0.18)
        radial(context, center: floor, radius: radius + 7,
               colors: [palette.dark.withAlphaComponent(0.22), palette.dark.withAlphaComponent(0.12),
                        palette.dark.withAlphaComponent(0)], stops: [0, 0.75, 1])
        context.saveGState()
        context.addEllipse(in: sphere)
        context.clip()
        let light = CGPoint(x: center.x - radius * 0.36, y: center.y + radius * 0.41)
        radial(context, center: light, radius: radius * 1.58,
               colors: [palette.body, blend(palette.body, palette.dark, 0.55),
                        palette.dark.withAlphaComponent(0.98)], stops: [0, 0.59, 1], extends: true)

        switch options.material {
        case .particles:
            drawParticles(context, center: center, radius: radius, palette: palette, kind: .particles)
        case .galaxy:
            drawParticles(context, center: center, radius: radius, palette: palette, kind: .galaxy)
        case .grain:
            drawParticles(context, center: center, radius: radius, palette: palette, kind: .grain)
        case .siri, .wave:
            drawRibbons(context, center: center, radius: radius, palette: palette, material: options.material)
        case .aura:
            drawCloud(context, center: center, radius: radius, palette: palette, strength: 0.66)
        case .coral:
            drawCloud(context, center: center, radius: radius, palette: palette, strength: 0.46)
            drawRibbons(context, center: center, radius: radius, palette: palette, material: .coral)
        case .pearl:
            drawCloud(context, center: center, radius: radius, palette: palette, strength: 0.26)
        }

        drawReflections(context, center: center, radius: radius, palette: palette, material: options.material)
        context.restoreGState()
    }

    private static func rgb(_ value: UInt32) -> NSColor {
        NSColor(srgbRed: CGFloat(value >> 16) / 255, green: CGFloat((value >> 8) & 255) / 255,
                blue: CGFloat(value & 255) / 255, alpha: 1)
    }

    private func palette(for options: DesktopOrbAppearance) -> Palette {
        let accent = options.accent
        switch options.material {
        case .particles:
            return Palette(body: blend(Self.rgb(0x32227d), accent, 0.14),
                           light: Self.rgb(0xc4e5ff), dark: Self.rgb(0x0b082b))
        case .siri:
            return Palette(body: blend(Self.rgb(0x243355), accent, 0.33),
                           light: Self.rgb(0x9af6ff), dark: Self.rgb(0x100a24))
        case .aura:
            return Palette(body: blend(Self.rgb(0x1d695c), accent, 0.19),
                           light: Self.rgb(0x50ffc8), dark: Self.rgb(0x0d1925))
        case .galaxy:
            return Palette(body: blend(Self.rgb(0x2a1743), accent, 0.19),
                           light: Self.rgb(0xfac9ff), dark: Self.rgb(0x12081e))
        case .grain:
            return Palette(body: blend(Self.rgb(0x9b345f), accent, 0.27),
                           light: Self.rgb(0xffa668), dark: Self.rgb(0x321140))
        case .coral:
            return Palette(body: blend(Self.rgb(0xf3759a), accent, 0.18),
                           light: Self.rgb(0xffc4b0), dark: Self.rgb(0x70174f))
        case .pearl:
            return Palette(body: blend(Self.rgb(0xe2eff4), accent, 0.20),
                           light: Self.rgb(0xf8ffff), dark: Self.rgb(0x667899))
        case .wave:
            return Palette(body: blend(Self.rgb(0x3556c0), accent, 0.25),
                           light: Self.rgb(0x69edff), dark: Self.rgb(0x182144))
        }
    }

    private func blend(_ a: NSColor, _ b: NSColor, _ fraction: CGFloat) -> NSColor {
        a.blended(withFraction: fraction, of: b) ?? a
    }

    private func radial(_ context: CGContext, center: CGPoint, radius: CGFloat, colors: [NSColor],
                        stops: [CGFloat], extends: Bool = false) {
        guard let gradient = CGGradient(colorsSpace: srgb, colors: colors.map(\.cgColor) as CFArray,
                                        locations: stops)
        else { return }
        context.drawRadialGradient(gradient, startCenter: center, startRadius: 0, endCenter: center,
                                   endRadius: radius, options: extends ? .drawsAfterEndLocation : [])
    }

    private func drawParticles(_ context: CGContext, center: CGPoint, radius: CGFloat,
                               palette: Palette, kind: DesktopOrbAppearance.Material) {
        let accent = appearanceStyle.accent
        let colors = [palette.light, blend(accent, palette.light, 0.28), blend(accent, .white, 0.58),
                      blend(accent, Self.rgb(0xffb7d8), 0.65)].map(\.cgColor)
        let spin = phase * 0.39
        let cosine = cos(spin)
        let sine = sin(spin)
        let count = appearanceStyle.density.count

        context.saveGState()
        context.setBlendMode(.plusLighter)
        for (index, point) in particles.prefix(count).enumerated() {
            let projection = project(point, index: index, cosine: cosine, sine: sine, kind: kind)
            let near = (projection.z + 1) / 2
            let flicker = 0.84 + 0.16 * sin(phase * 2.05 + point.seed * 20)
            let bright = point.seed > 0.92
            let diameter = kind == .grain ? 0.35 + point.seed * 0.70
                : (0.52 + point.seed * 0.64 + (bright ? 0.47 : 0)) * (0.79 + 0.37 * near)
            let power = (kind == .grain ? 0.23 + near * 0.37 : 0.24 + near * 0.58) * flicker
            context.setFillColor(colors[index % colors.count])
            context.setAlpha(power)
            let x = center.x + projection.x * radius
            let y = center.y + projection.y * radius
            context.fillEllipse(in: CGRect(x: x - diameter / 2, y: y - diameter / 2,
                                           width: diameter, height: diameter))
        }
        context.restoreGState()

        if kind == .galaxy {
            radial(context, center: center, radius: radius * 0.48,
                   colors: [palette.light.withAlphaComponent(0.53), palette.light.withAlphaComponent(0)],
                   stops: [0, 1])
        }
    }

    private func project(_ point: Particle, index: Int, cosine: Double, sine: Double,
                         kind: DesktopOrbAppearance.Material) -> (x: Double, y: Double, z: Double) {
        if kind == .galaxy {
            let distance = sqrt(max(0.015, point.seed)) * 0.94
            let angle = Double(index % 3) * 2 * .pi / 3 + distance * 4.2 + point.warmth * 0.8
            let x = cos(angle) * distance
            let y = sin(angle) * distance * 0.67
            return (x * cosine - y * sine, x * sine + y * cosine, sin(angle) * distance)
        }
        let x = point.x * cosine - point.z * sine
        let z = point.x * sine + point.z * cosine
        let tiltedY = point.y * 0.96 - z * 0.28
        let depth = z * 0.96 + point.y * 0.28
        let scale = 1.01 / (1.10 - depth * 0.14)
        return (x * scale, tiltedY * scale, depth)
    }

    private func drawCloud(_ context: CGContext, center: CGPoint, radius: CGFloat,
                           palette: Palette, strength: CGFloat) {
        let drift = 0.12 * sin(phase * 0.9)
        let stops: [CGFloat] = [0, 0.52, 1]
        radial(context, center: CGPoint(x: center.x - radius * (0.33 + drift), y: center.y - radius * 0.1),
               radius: radius * 0.77, colors: [palette.light.withAlphaComponent(strength),
                                               palette.light.withAlphaComponent(strength * 0.47),
                                               palette.light.withAlphaComponent(0)], stops: stops)
        let accent = appearanceStyle.accent
        radial(context, center: CGPoint(x: center.x + radius * 0.41, y: center.y - radius * (0.30 - drift)),
               radius: radius * 0.96, colors: [accent.withAlphaComponent(strength * 0.87),
                                               accent.withAlphaComponent(strength * 0.34),
                                               accent.withAlphaComponent(0)], stops: stops)
    }

    private func drawRibbons(_ context: CGContext, center: CGPoint, radius: CGFloat,
                             palette: Palette, material: DesktopOrbAppearance.Material) {
        let flowing = material == .siri
        let colors = [appearanceStyle.accent, palette.light, blend(palette.light, .white, 0.32)]
        context.saveGState()
        context.setLineCap(.round)
        for layer in 0..<3 {
            let band = CGFloat(layer - 1) * (flowing ? 0.12 : 0.27)
            let path = CGMutablePath()
            for step in 0...36 {
                let x = CGFloat(step) / 18 - 1
                let curve = sin(x * (flowing ? 3.95 : 2.35) + phase * 1.15 + Double(layer) * 0.82)
                let slope = material == .coral ? -0.23 : 0.13
                let y = curve * (flowing ? 0.19 : 0.35) + x * slope + band
                let point = CGPoint(x: center.x + x * radius, y: center.y + y * radius)
                if step == 0 { path.move(to: point) } else { path.addLine(to: point) }
            }
            let color = colors[layer]
            context.setStrokeColor(color.withAlphaComponent(flowing ? 0.35 : 0.26).cgColor)
            context.setLineWidth(radius * (flowing ? 0.23 : 0.37))
            context.addPath(path)
            context.strokePath()
            context.setStrokeColor(color.withAlphaComponent(flowing ? 0.78 : 0.51).cgColor)
            context.setLineWidth(radius * (flowing ? 0.044 : 0.11))
            context.addPath(path)
            context.strokePath()
        }
        context.restoreGState()
    }

    private func drawReflections(_ context: CGContext, center: CGPoint, radius: CGFloat,
                                 palette: Palette, material: DesktopOrbAppearance.Material) {
        let focus = CGPoint(x: center.x - radius * 0.47, y: center.y + radius * 0.59)
        let soft = material == .particles ? 0.25 : 0.44
        radial(context, center: focus, radius: radius * 0.63,
               colors: [NSColor.white.withAlphaComponent(soft), palette.light.withAlphaComponent(soft * 0.45),
                        palette.light.withAlphaComponent(0)], stops: [0, 0.35, 1])
        let reflection = CGPoint(x: center.x + radius * 0.79, y: center.y - radius * 0.60)
        radial(context, center: reflection, radius: radius * 0.53,
               colors: [appearanceStyle.accent.withAlphaComponent(0.45),
                        appearanceStyle.accent.withAlphaComponent(0)], stops: [0, 1])
    }
}
