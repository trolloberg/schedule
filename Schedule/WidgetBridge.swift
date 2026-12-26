import SwiftUI
import UIKit
import WidgetKit

/// Verbindung zu den Widgets: Die Oberfläche schickt den Plan der nächsten Tage, hier wird er in der
/// App-Gruppe abgelegt und die Widgets zeichnen sich neu.
///
/// Klappt nur, wenn die App beim Laden aufs iPhone eine App-Gruppe bekommen hat (je nach Werkzeug und Apple-ID).
/// Die Antwort sagt der Oberfläche, ob es geklappt hat, damit sie es in den Einstellungen zeigen kann.
enum WidgetBridge {

    /// Steckt das Widget in dieser App? (In der Fassung ohne Widgets fehlt es.)
    static var hasExtension: Bool {
        guard let dir = Bundle.main.builtInPlugInsURL,
              let items = try? FileManager.default.contentsOfDirectory(atPath: dir.path)
        else { return false }
        return items.contains { $0.hasSuffix(".appex") }
    }

    /// Wie viele Schedule-Widgets auf dem Home-Bildschirm liegen (-1 = noch unbekannt). Wird bei jedem Schreiben neu erfragt
    /// und beim nächsten Mal mitgeschickt.
    @MainActor private static var placed = -1

    @MainActor
    static func write(_ json: String) -> [String: Any] {
        var out: [String: Any] = ["ext": hasExtension]
        let data = Data(json.utf8)
        guard let snap = WStore.decode(data) else {
            out["ok"] = false
            out["why"] = "data"
            return out
        }
        #if DEBUG
        // Prüfung im Simulator: Bilder der Widgets auch dann, wenn es keine App-Gruppe gibt
        renderPreviews(snap)
        #endif
        guard let box = WStore.container() else {
            out["ok"] = false
            out["why"] = "group"
            out["groups"] = WStore.groupCandidates().joined(separator: ", ")
            return out
        }
        do {
            try data.write(to: box.url.appendingPathComponent(WStore.fileName), options: .atomic)
        } catch {
            out["ok"] = false
            out["why"] = "write"
            return out
        }
        WidgetCenter.shared.reloadAllTimelines()
        out["ok"] = true
        out["group"] = box.group
        out["days"] = snap.days.count
        // Selbstdiagnose für die Einstellungen: Liegen Widgets auf dem Home-Bildschirm, und hat iOS sie schon gestartet?
        // Liegen welche dort, wurden aber nie gestartet, lässt iOS die Widget-Erweiterung nicht laufen (graue Kästen).
        out["seen"] = WStore.lastSeen()
        out["placed"] = placed
        WidgetCenter.shared.getCurrentConfigurations { result in
            guard case .success(let infos) = result else { return }
            let n = infos.count
            Task { @MainActor in WidgetBridge.placed = n }
        }
        return out
    }

    #if DEBUG
    /// Automatische Prüfung im Simulator: Beide Widgets als Bild in Library/Caches ablegen (hell und dunkel)
    @MainActor
    static func renderPreviews(_ snap: WSnap) {
        guard let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return }
        // Zeitpunkt aus den Daten (die Prüfung stellt die Uhr der Oberfläche), damit Bild und Daten zusammenpassen
        let now = Date(timeIntervalSince1970: snap.gen / 1000)
        let ms = snap.gen
        let entry = WEntry(date: now, snap: snap)
        let free = WEntry(date: now, snap: WSnap(v: snap.v, gen: snap.gen, lang: snap.lang, h12: snap.h12, days: snap.days.map { d in
            var x = d
            x.b = d.b.filter { $0.s > ms + 3_600_000 || $0.e < ms }
            return x
        }))
        let jobs: [(String, AnyView, CGSize)] = [
            ("widget-jetzt", AnyView(NowWidgetView(entry: entry, framed: true)), CGSize(width: 364, height: 170)),
            ("widget-jetzt-frei", AnyView(NowWidgetView(entry: free, framed: true)), CGSize(width: 364, height: 170)),
            ("widget-heute", AnyView(DayWidgetView(entry: entry, framed: true)), CGSize(width: 364, height: 382))
        ]
        for (name, view, size) in jobs {
            for dark in [false, true] {
                let content = view
                    .frame(width: size.width, height: size.height)
                    .environment(\.colorScheme, dark ? .dark : .light)
                    .padding(12)
                    .background(dark ? Color.black : Color(white: 0.9))
                let renderer = ImageRenderer(content: content)
                renderer.scale = 2
                if let png = renderer.uiImage?.pngData() {
                    try? png.write(to: dir.appendingPathComponent("\(name)\(dark ? "-dunkel" : "").png"))
                }
            }
        }
        TestLog.write("widget previews")
    }
    #endif
}
