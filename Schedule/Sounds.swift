import AVFoundation
import AudioToolbox
import UserNotifications

/// Eigene Töne für die Mitteilungen. Die Dateien liegen in `www/sounds/<name>.wav`.
///
/// iOS spielt für eine Mitteilung nur Töne aus dem Hauptordner der App oder aus `Library/Sounds`.
/// Deshalb werden sie beim Start dorthin kopiert. „std“ ist der normale Ton von iOS, „none“ heißt ohne Ton.
enum Sounds {

    static let names = ["glocke", "kristall", "aufwaerts", "sanft", "puls", "tropfen", "fanfare"]

    @MainActor private static var player: AVAudioPlayer?

    /// Töne nach Library/Sounds kopieren (nur wenn sie fehlen oder sich geändert haben)
    static func install() {
        let fm = FileManager.default
        guard let lib = fm.urls(for: .libraryDirectory, in: .userDomainMask).first else { return }
        let dir = lib.appendingPathComponent("Sounds", isDirectory: true)
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        for name in names {
            guard let src = source(name) else { continue }
            let dst = dir.appendingPathComponent(name + ".wav")
            let a = (try? fm.attributesOfItem(atPath: src.path)[.size] as? NSNumber)?.intValue ?? -1
            let b = (try? fm.attributesOfItem(atPath: dst.path)[.size] as? NSNumber)?.intValue ?? -2
            if a == b { continue }
            try? fm.removeItem(at: dst)
            try? fm.copyItem(at: src, to: dst)
        }
    }

    private static func source(_ name: String) -> URL? {
        Bundle.main.url(forResource: name, withExtension: "wav", subdirectory: "www/sounds")
    }

    /// Ton für eine Mitteilung
    static func notificationSound(_ name: String) -> UNNotificationSound? {
        if name == "none" { return nil }
        if names.contains(name) { return UNNotificationSound(named: UNNotificationSoundName(name + ".wav")) }
        return .default
    }

    /// Ton zum Vorhören in den Einstellungen. Folgt dem Lautlos-Schalter wie eine Mitteilung.
    @MainActor static func preview(_ name: String) {
        if name == "none" { return }
        guard names.contains(name), let url = source(name) else {
            AudioServicesPlaySystemSound(1007)   // ähnlich dem normalen Mitteilungston
            return
        }
        try? AVAudioSession.sharedInstance().setCategory(.ambient, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        player?.stop()
        player = try? AVAudioPlayer(contentsOf: url)
        player?.volume = 1
        player?.play()
    }
}
