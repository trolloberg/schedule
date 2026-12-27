import Security
import SwiftUI
import UIKit
import WidgetKit

// Gemeinsamer Teil von App und Widgets: Datenmodell, Ablage in der App-Gruppe und die Ansichten.
// Die App schreibt den Plan der nächsten Tage, die Widgets lesen ihn. Beide Ziele kompilieren diese Datei.

// MARK: - Datenmodell (so schreibt es die Oberfläche, siehe widgetData() in web-src/p7_app.js)

struct WSnap: Codable {
    var v: Int
    var gen: Double          // erzeugt um (ms)
    var lang: String         // "de" oder "en"
    var h12: Bool            // 12-Stunden-Uhr
    var days: [WDay]
}

struct WDay: Codable {
    var k: String            // Datum "2026-12-05"
    var b: [WBlock]          // Blocker des Tages (ohne ausgefallene), nach Beginn sortiert
    var td: [WTodo]          // offene To-Dos in den Blockern des Tages
    var dl: [WDeadline]      // Deadlines an diesem Tag
}

struct WBlock: Codable, Hashable {
    var s: Double            // Beginn (ms)
    var e: Double            // Ende (ms)
    var t: String            // Titel
    var c: String            // Farbe hell "#rrggbb"
    var cd: String           // Farbe dunkel
    var i: String            // Symbol (Ionicons-Name)
    var n: Int               // offene To-Dos
    var dl: Int              // 1 = ein To-Do darin ist priorisiert oder hat eine Deadline („!“ wie in der Woche)
}

struct WTodo: Codable, Hashable {
    var t: String
    var p: Int               // 1 = priorisiert oder mit Deadline („!“), seit 4.3 nur noch an/aus
    var f: Int               // seit 4.3 immer 0 (früher: markiert), bleibt für ältere Daten
    var b: String            // Titel des Blockers
    var s: Double            // Beginn des Blockers (ms)
    var c: String            // Farbe des Blockers
}

struct WDeadline: Codable, Hashable {
    var t: String
    var at: Double           // fällig um (ms)
    var p: Int
    var f: Int
    var tm: Int              // 1 = mit Uhrzeit, 0 = bis Tagesende
}

// MARK: - Ablage in der App-Gruppe

enum WStore {
    static let defaultGroup = "group.io.github.trolloberg.schedule"
    static let fileName = "schedule-widget.json"

    /// Mögliche App-Gruppen. Beim Signieren auf dem Computer kann die Gruppe umbenannt werden
    /// (AltStore hängt zum Beispiel die Team-ID an), deshalb wird zuerst nachgesehen, was wirklich vergeben wurde.
    static func groupCandidates() -> [String] {
        var list: [String] = []
        list += WSign.altGroups
        list += profileGroups()
        list.append(defaultGroup)
        var seen = Set<String>()
        let unique = list.filter { !$0.isEmpty && !$0.contains("*") && seen.insert($0).inserted }
        let ours = unique.filter { $0.contains("trolloberg.schedule") }
        return ours + unique.filter { !$0.contains("trolloberg.schedule") }
    }

    /// App-Gruppen aus dem Bereitstellungsprofil und aus der Signatur (so, wie das Werkzeug zum Laden sie vergeben hat)
    static func profileGroups() -> [String] {
        WSign.profileGroups + WSign.signedGroups
    }

    /// Gemeinsamer Ordner, falls diese App (oder dieses Widget) für eine der Gruppen freigegeben ist
    static func container() -> (url: URL, group: String)? {
        for group in groupCandidates() {
            if let url = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) {
                return (url, group)
            }
        }
        return nil
    }

    static func decode(_ data: Data) -> WSnap? {
        try? JSONDecoder().decode(WSnap.self, from: data)
    }

    /// Den Plan lesen: aus der App-Gruppe, sonst (ohne App-Gruppe, seit 4.4) aus dem gemeinsamen Schlüsselbund
    static func read() -> WSnap? {
        if let box = container() {
            guard let data = try? Data(contentsOf: box.url.appendingPathComponent(fileName)) else { return nil }
            return decode(data)
        }
        guard let hit = WKeychain.read(account: "plan") else { return nil }
        return decode(hit.data)
    }

    static let seenName = "schedule-widget-seen.txt"

    /// Das Widget meldet, dass iOS es gestartet hat. Die App zeigt das in den Einstellungen an:
    /// So lässt sich unterscheiden, ob nur die Daten fehlen oder iOS das Widget gar nicht startet (graue Kästen).
    static func markSeen() {
        let stamp = Data(String(Int(Date().timeIntervalSince1970 * 1000)).utf8)
        if let box = container() {
            try? stamp.write(to: box.url.appendingPathComponent(seenName), options: .atomic)
        } else {
            WKeychain.write(stamp, account: "seen")
        }
    }

    /// Wann iOS das Widget zuletzt gestartet hat (ms), 0 = noch nie
    static func lastSeen() -> Double {
        let raw: Data?
        if let box = container() {
            raw = try? Data(contentsOf: box.url.appendingPathComponent(seenName))
        } else {
            raw = WKeychain.read(account: "seen")?.data
        }
        guard let data = raw,
              let text = String(data: data, encoding: .utf8),
              let v = Double(text.trimmingCharacters(in: .whitespacesAndNewlines))
        else { return 0 }
        return v
    }
}

// MARK: - Was das Werkzeug zum Laden vergeben hat (seit 4.4)

/// Liest die Berechtigungen, mit denen App und Widget auf dem iPhone signiert wurden. Je nach Werkzeug
/// (Sideloadly, AltStore, SideStore, Impactor, Xcode) bekommen sie eine App-Gruppe, eine umbenannte App-Gruppe
/// oder keine. Die App zeigt das unter Einstellungen › Widgets an, damit klar ist, woran es liegt.
enum WSign {
    /// Berechtigungen aus dem Bereitstellungsprofil (embedded.mobileprovision im Paket)
    static func profile() -> [String: Any] {
        guard let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
              let data = try? Data(contentsOf: url),
              let start = data.range(of: Data("<?xml".utf8)),
              let end = data.range(of: Data("</plist>".utf8), options: [], in: start.lowerBound..<data.endIndex)
        else { return [:] }
        let xml = data.subdata(in: start.lowerBound..<end.upperBound)
        guard let plist = try? PropertyListSerialization.propertyList(from: xml, options: [], format: nil),
              let dict = plist as? [String: Any]
        else { return [:] }
        var ent = dict["Entitlements"] as? [String: Any] ?? [:]
        if ent["com.apple.developer.team-identifier"] == nil, let teams = dict["TeamIdentifier"] as? [String], let t = teams.first {
            ent["com.apple.developer.team-identifier"] = t
        }
        return ent
    }

    /// Berechtigungen aus der Code-Signatur des laufenden Programms (Entitlements-Blob 0xFADE7171 am Ende der Datei)
    static func signed() -> [String: Any] {
        guard let path = Bundle.main.executablePath,
              let data = try? Data(contentsOf: URL(fileURLWithPath: path), options: .alwaysMapped)
        else { return [:] }
        let magic = Data([0xFA, 0xDE, 0x71, 0x71])
        var upper = data.endIndex
        while let r = data.range(of: magic, options: .backwards, in: data.startIndex..<upper) {
            upper = r.lowerBound
            let lenAt = r.upperBound
            guard lenAt + 4 <= data.endIndex else { continue }
            var len = 0
            for b in data[lenAt..<(lenAt + 4)] { len = (len << 8) | Int(b) }
            let xmlStart = lenAt + 4
            let xmlEnd = r.lowerBound + len
            guard len > 8, len < 1_000_000, xmlEnd <= data.endIndex else { continue }
            if let plist = try? PropertyListSerialization.propertyList(from: data.subdata(in: xmlStart..<xmlEnd), options: [], format: nil),
               let dict = plist as? [String: Any] {
                return dict
            }
        }
        return [:]
    }

    static let signedEnt = signed()
    static let profileEnt = profile()

    static let profileGroups: [String] = profileEnt["com.apple.security.application-groups"] as? [String] ?? []
    static let signedGroups: [String] = signedEnt["com.apple.security.application-groups"] as? [String] ?? []
    /// Schlüsselbund-Gruppen laut Signatur, sonst laut Profil
    static let keychainGroups: [String] = {
        let s = signedEnt["keychain-access-groups"] as? [String] ?? []
        return s.isEmpty ? (profileEnt["keychain-access-groups"] as? [String] ?? []) : s
    }()
    static let appIdentifier: String = signedEnt["application-identifier"] as? String ?? profileEnt["application-identifier"] as? String ?? ""
    static let team: String = signedEnt["com.apple.developer.team-identifier"] as? String ?? profileEnt["com.apple.developer.team-identifier"] as? String ?? ""
    /// AltStore und SideStore tragen ihre umbenannten Gruppen zusätzlich in die Info.plist ein
    static let altGroups: [String] = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
}

// MARK: - Ersatzweg ohne App-Gruppe: der Schlüsselbund (seit 4.4)

/// Ohne App-Gruppe haben App und Widget keinen gemeinsamen Ordner. Einen gemeinsamen Eintrag im Schlüsselbund
/// können sie trotzdem haben, wenn beide mit derselben Schlüsselbund-Gruppe signiert sind (manche Werkzeuge
/// übernehmen dafür die Gruppe „TEAMID.*“ aus dem Profil). Die App schreibt in jede Gruppe, die sie hat,
/// das Widget liest aus jeder, die es hat. Passt keine zusammen, zeigt die App das in den Einstellungen.
enum WKeychain {
    static let service = "io.github.trolloberg.schedule.widget"

    /// Gruppen zum Schreiben und Lesen, die eigene (nur für dieses Programm) zuletzt
    static let groups: [String] = {
        let own = WSign.appIdentifier
        var seen = Set<String>()
        let list = WSign.keychainGroups.filter { !$0.isEmpty && seen.insert($0).inserted }
        return list.filter { $0 != own } + list.filter { $0 == own }
    }()

    /// Schreibt in jede Gruppe und gibt die erste zurück, in die es geklappt hat
    @discardableResult
    static func write(_ data: Data, account: String) -> String? {
        var used: String?
        for g in groups {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: account,
                kSecAttrAccessGroup as String: g
            ]
            let attrs: [String: Any] = [
                kSecValueData as String: data,
                kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock
            ]
            var status = SecItemUpdate(query as CFDictionary, attrs as CFDictionary)
            if status == errSecItemNotFound {
                var add = query
                for (k, v) in attrs { add[k] = v }
                status = SecItemAdd(add as CFDictionary, nil)
            }
            if status == errSecSuccess, used == nil { used = g }
        }
        return used
    }

    static func read(account: String) -> (data: Data, group: String)? {
        for g in groups {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: account,
                kSecAttrAccessGroup as String: g,
                kSecReturnData as String: true,
                kSecMatchLimit as String: kSecMatchLimitOne
            ]
            var out: CFTypeRef?
            if SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let d = out as? Data {
                return (d, g)
            }
        }
        return nil
    }
}

// MARK: - Was gerade dran ist

struct WEntry: TimelineEntry {
    let date: Date
    let snap: WSnap?
}

/// Der Stand zu einem Zeitpunkt: laufender Blocker, nächster Blocker, Blocker und Aufgaben des Tages
struct WState {
    let date: Date
    let snap: WSnap?
    let day: WDay?
    let current: WBlock?
    let next: WBlock?

    init(_ entry: WEntry) {
        date = entry.date
        snap = entry.snap
        let ms = entry.date.timeIntervalSince1970 * 1000
        let key = WFormat.key(entry.date)
        let today = entry.snap?.days.first { $0.k == key }
        day = today
        // Bei Überschneidungen zählt der zuletzt begonnene Blocker, wie in der App
        current = today?.b.filter { $0.s <= ms && ms < $0.e }.max { $0.s < $1.s }
        let later = (entry.snap?.days ?? []).flatMap { $0.b }.filter { $0.s > ms }.sorted { $0.s < $1.s }
        next = later.first
    }

    var lang: String { snap?.lang ?? (Locale.preferredLanguages.first?.hasPrefix("de") == false ? "en" : "de") }
    func tr(_ de: String, _ en: String) -> String { lang == "en" ? en : de }
    var ms: Double { date.timeIntervalSince1970 * 1000 }
    var known: Bool { day != nil }
    func time(_ ms: Double) -> String { WFormat.time(ms, h12: snap?.h12 ?? false) }
    func range(_ b: WBlock) -> String { "\(time(b.s)) – \(time(b.e))" }
    func when(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }
    /// Zeitraum für den Countdown bis zum Ende eines Blockers (nie verkehrt herum)
    func left(_ b: WBlock) -> ClosedRange<Date> {
        let end = when(b.e)
        let from = min(max(date, when(b.s)), end)
        return from...end
    }
    /// Der nächste Blocker beginnt noch heute
    var nextToday: Bool {
        guard let n = next else { return false }
        return WFormat.key(when(n.s)) == WFormat.key(date)
    }

    /// Nächster Blocker, beschrieben mit Tag, wenn er nicht heute ist
    func nextText(_ b: WBlock) -> String {
        let k = WFormat.key(Date(timeIntervalSince1970: b.s / 1000))
        let today = WFormat.key(date)
        let tomorrow = WFormat.key(Calendar.current.date(byAdding: .day, value: 1, to: date) ?? date)
        let when = k == today ? "" : k == tomorrow ? tr("Morgen ", "Tomorrow ") : WFormat.weekday(b.s, lang: lang) + " "
        return "\(when)\(time(b.s)) · \(b.t)"
    }

    /// Aufgaben für heute: zuerst Deadlines (nach Uhrzeit), dann offene To-Dos der Blocker ab jetzt.
    /// Die To-Dos stehen wie in der App: Blocker nach Uhrzeit, darin in der eigenen Reihenfolge (priorisierte stehen dort schon oben).
    var tasks: [WTask] {
        guard let d = day else { return [] }
        var out = d.dl.sorted { $0.at < $1.at }.map { WTask(title: $0.t, marked: true, deadline: $0.tm == 1 ? $0.at : -1, color: nil, block: "") }
        let current = self.current
        let now = ms
        let todos = d.td.enumerated().filter { item in
            // Nur To-Dos aus Blockern, die noch laufen oder kommen
            let t = item.element
            if let c = current, t.s == c.s { return true }
            return d.b.contains { $0.s == t.s && $0.e > now }
        }
        .sorted { ($0.element.s, $0.offset) < ($1.element.s, $1.offset) }
        .map { $0.element }
        out += todos.map { WTask(title: $0.t, marked: $0.p > 0 || $0.f > 0, deadline: 0, color: $0.c, block: $0.b) }
        return out
    }
}

struct WTask: Hashable {
    let title: String
    let marked: Bool         // „!“: priorisiert oder mit Deadline
    let deadline: Double     // 0 = keine, -1 = bis Tagesende
    let color: String?
    let block: String
}

enum WFormat {
    static func key(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func time(_ ms: Double, h12: Bool) -> String {
        let d = Date(timeIntervalSince1970: ms / 1000)
        let c = Calendar.current.dateComponents([.hour, .minute], from: d)
        let h = c.hour ?? 0, m = c.minute ?? 0
        if !h12 { return String(format: "%02d:%02d", h, m) }
        return String(format: "%d:%02d %@", h % 12 == 0 ? 12 : h % 12, m, h < 12 ? "AM" : "PM")
    }

    static func weekday(_ ms: Double, lang: String) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: lang == "en" ? "en_US" : "de_DE")
        f.dateFormat = "EEE"
        return f.string(from: Date(timeIntervalSince1970: ms / 1000))
    }

    static func dayTitle(_ d: Date, lang: String) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: lang == "en" ? "en_US" : "de_DE")
        f.dateFormat = lang == "en" ? "EEEE, MMM d" : "EEEE, d. MMMM"
        return f.string(from: d)
    }
}

// MARK: - Farben und Symbole

enum WLook {
    static func rgb(_ hex: String) -> (Double, Double, Double)? {
        var s = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
        return (Double((v >> 16) & 0xff) / 255, Double((v >> 8) & 0xff) / 255, Double(v & 0xff) / 255)
    }

    static func color(_ hex: String) -> Color {
        guard let v = rgb(hex) else { return .blue }
        return Color(red: v.0, green: v.1, blue: v.2)
    }

    /// Farbe eines Blockers passend zu Hell oder Dunkel
    static func block(_ b: WBlock, _ scheme: ColorScheme) -> Color { color(scheme == .dark ? b.cd : b.c) }

    /// Schrift auf der Farbe: dunkel auf hellen Farben (wie in der App), sonst weiß
    static func onColor(_ hex: String) -> Color {
        guard let v = rgb(hex) else { return .white }
        func lin(_ c: Double) -> Double { c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
        let lum = 0.2126 * lin(v.0) + 0.7152 * lin(v.1) + 0.0722 * lin(v.2)
        return lum > 0.45 ? Color.black.opacity(0.72) : .white
    }

    static let symbols: [String: String] = [
        "briefcase": "briefcase.fill", "business": "building.2.fill", "laptop": "laptopcomputer", "desktop": "desktopcomputer",
        "school": "graduationcap.fill", "book": "book.fill", "library": "books.vertical.fill", "create": "square.and.pencil",
        "document-text": "doc.text.fill", "calendar": "calendar", "bulb": "lightbulb.fill", "code-slash": "chevron.left.forwardslash.chevron.right",
        "call": "phone.fill", "mail": "envelope.fill", "chatbubbles": "bubble.left.and.bubble.right.fill", "bar-chart": "chart.bar.fill",
        "easel": "rectangle.and.pencil.and.ellipsis", "language": "character.bubble.fill", "calculator": "plus.forwardslash.minus", "newspaper": "newspaper.fill",
        "football": "soccerball", "basketball": "basketball.fill", "tennisball": "tennisball.fill", "american-football": "football.fill",
        "bicycle": "bicycle", "walk": "figure.walk", "barbell": "dumbbell.fill", "fitness": "bolt.heart.fill", "body": "figure.stand",
        "boat": "sailboat.fill", "golf": "figure.golf", "trophy": "trophy.fill", "stopwatch": "stopwatch.fill", "medal": "medal.fill",
        "medkit": "cross.case.fill", "medical": "cross.fill", "heart": "heart.fill", "nutrition": "carrot.fill", "water": "drop.fill",
        "bed": "bed.double.fill", "sunny": "sun.max.fill", "partly-sunny": "cloud.sun.fill", "moon": "moon.fill", "restaurant": "fork.knife",
        "fast-food": "takeoutbag.and.cup.and.straw.fill", "pizza": "takeoutbag.and.cup.and.straw.fill", "cafe": "cup.and.saucer.fill",
        "cart": "cart.fill", "bag-handle": "bag.fill", "home": "house.fill", "shirt": "tshirt.fill", "cut": "scissors", "paw": "pawprint.fill",
        "cash": "banknote.fill", "card": "creditcard.fill", "sparkles": "sparkles", "construct": "wrench.and.screwdriver.fill",
        "hammer": "hammer.fill", "key": "key.fill", "umbrella": "umbrella.fill", "car": "car.fill", "bus": "bus.fill", "train": "tram.fill",
        "airplane": "airplane", "musical-notes": "music.note", "game-controller": "gamecontroller.fill", "film": "film.fill", "tv": "tv.fill",
        "videocam": "video.fill", "camera": "camera.fill", "brush": "paintbrush.fill", "color-palette": "paintpalette.fill",
        "people": "person.2.fill", "person": "person.fill", "happy": "face.smiling.fill", "beer": "mug.fill", "wine": "wineglass.fill",
        "gift": "gift.fill", "leaf": "leaf.fill", "flower": "camera.macro", "map": "map.fill", "headset": "headphones", "mic": "mic.fill",
        "star": "star.fill", "dice": "dice.fill", "extension-puzzle": "puzzlepiece.extension.fill", "rocket": "paperplane.fill",
        "flag": "flag.fill", "balloon": "balloon.fill", "time": "clock.fill", "alarm": "alarm.fill", "hourglass": "hourglass",
        "notifications": "bell.fill", "flash": "bolt.fill", "flame": "flame.fill", "diamond": "diamond.fill"
    ]

    static func symbol(_ ionicon: String) -> String { symbols[ionicon] ?? "circle.fill" }
}

// MARK: - Ansichten

/// Hintergrund: im Widget über containerBackground, beim Vorschaubild für die Prüfung selbst gezeichnet
extension View {
    @ViewBuilder
    func wBackground<B: View>(_ framed: Bool, @ViewBuilder _ bg: () -> B) -> some View {
        if framed {
            self.padding(16).background(bg()).clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        } else {
            self.containerBackground(for: .widget) { bg() }
        }
    }
}

/// Das dezente „!“ wie in der App: priorisiert oder mit Deadline (seit 4.3 statt Fahnen und Stufen)
private func wMark(_ size: CGFloat) -> some View {
    Text("!").font(.system(size: size, weight: .heavy)).foregroundStyle(Color.accentColor).widgetAccentable()
}

/// Mittleres Widget (4x2): der Blocker, in dem du gerade bist, mit Restzeit und dem nächsten Blocker
struct NowWidgetView: View {
    let entry: WEntry
    var framed = false
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetRenderingMode) private var mode

    var body: some View {
        let st = WState(entry)
        Group {
            if let b = st.current {
                running(st, b)
            } else {
                free(st)
            }
        }
        .widgetURL(URL(string: "schedule://today"))
    }

    private func running(_ st: WState, _ b: WBlock) -> some View {
        let hex = scheme == .dark ? b.cd : b.c
        // Getönter oder klarer Home-Bildschirm: iOS färbt das Widget selbst ein, dann ohne eigene Schriftfarbe
        let fg = mode == .fullColor ? WLook.onColor(hex) : Color.primary
        let start = st.when(b.s), end = max(st.when(b.e), start)
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: WLook.symbol(b.i))
                    .font(.system(size: 15, weight: .semibold))
                    .frame(width: 30, height: 30)
                    .background(fg.opacity(0.18), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                    .widgetAccentable()
                Text(st.tr("JETZT", "NOW"))
                    .font(.system(size: 12, weight: .bold))
                    .opacity(0.8)
                Spacer(minLength: 4)
                Text(st.range(b))
                    .font(.system(size: 13, weight: .semibold))
                    .monospacedDigit()
                    .opacity(0.85)
            }
            Spacer(minLength: 4)
            Text(b.t)
                .font(.system(size: 24, weight: .bold))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .widgetAccentable()
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(st.tr("noch", "left"))
                    .font(.system(size: 15, weight: .medium))
                    .opacity(0.8)
                Text(timerInterval: st.left(b), countsDown: true)
                    .font(.system(size: 17, weight: .bold, design: .rounded))
                    .monospacedDigit()
            }
            ProgressView(timerInterval: start...end, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                .progressViewStyle(.linear)
                .tint(fg)
                .padding(.top, 6)
            Spacer(minLength: 4)
            HStack(spacing: 6) {
                if let n = st.next {
                    Image(systemName: "arrow.forward.circle.fill")
                    Text("\(st.tr("Danach", "Next")) \(st.nextText(n))").lineLimit(1)
                }
                Spacer(minLength: 4)
                if b.dl == 1 { Text("!").font(.system(size: 13, weight: .heavy)) }
                if b.n > 0 {
                    Image(systemName: "checklist")
                    Text("\(b.n)").monospacedDigit()
                }
            }
            .font(.system(size: 12, weight: .semibold))
            .opacity(0.85)
        }
        .foregroundStyle(fg)
        .wBackground(framed) {
            LinearGradient(colors: [Color.white.opacity(0.18), Color.white.opacity(0)], startPoint: .top, endPoint: .center)
                .background(WLook.color(hex))
        }
    }

    private func free(_ st: WState) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: !st.known ? "calendar" : st.nextToday ? "cup.and.saucer.fill" : "moon.stars.fill")
                    .font(.system(size: 15, weight: .semibold))
                    .frame(width: 30, height: 30)
                    .background(Color.primary.opacity(0.08), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                Text("SCHEDULE").font(.system(size: 12, weight: .bold)).foregroundStyle(.secondary)
                Spacer()
            }
            Spacer(minLength: 4)
            if !st.known {
                Text(st.tr("Öffne Schedule", "Open Schedule")).font(.system(size: 22, weight: .bold))
                Text(st.tr("Dann kennt das Widget deinen Plan.", "Then the widget knows your plan."))
                    .font(.system(size: 14)).foregroundStyle(.secondary)
            } else if st.nextToday, let n = st.next {
                Text(st.tr("Frei", "Free")).font(.system(size: 24, weight: .bold))
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(st.tr("bis", "until")).font(.system(size: 15, weight: .medium)).foregroundStyle(.secondary)
                    Text(st.time(n.s)).font(.system(size: 17, weight: .bold, design: .rounded)).monospacedDigit()
                    Text("·").foregroundStyle(.secondary)
                    Text(timerInterval: st.date...max(st.date, st.when(n.s)), countsDown: true)
                        .font(.system(size: 15, weight: .semibold, design: .rounded)).monospacedDigit().foregroundStyle(.secondary)
                }
            } else {
                Text(st.tr("Feierabend", "Done for today")).font(.system(size: 24, weight: .bold))
                Text(st.tr("Heute steht nichts mehr an.", "Nothing else today."))
                    .font(.system(size: 14)).foregroundStyle(.secondary)
            }
            Spacer(minLength: 4)
            if let n = st.next {
                HStack(spacing: 8) {
                    RoundedRectangle(cornerRadius: 2).fill(WLook.block(n, scheme)).frame(width: 4, height: 16)
                    Image(systemName: WLook.symbol(n.i)).foregroundStyle(WLook.block(n, scheme))
                    Text(st.nextText(n)).lineLimit(1)
                }
                .font(.system(size: 13, weight: .semibold))
            }
        }
        .foregroundStyle(.primary)
        .wBackground(framed) {
            ZStack {
                Color(uiColor: .systemBackground)
                if let n = st.next { WLook.block(n, scheme).opacity(scheme == .dark ? 0.22 : 0.14) }
            }
        }
    }
}

/// Großes Widget (4x4): Zeitstrahl und Aufgaben des Tages
struct DayWidgetView: View {
    let entry: WEntry
    var framed = false
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let st = WState(entry)
        let tasks = st.tasks
        let blocks = rows(st, max: tasks.isEmpty ? 8 : 5)
        VStack(alignment: .leading, spacing: 7) {
            HStack(alignment: .firstTextBaseline) {
                Text(WFormat.dayTitle(st.date, lang: st.lang))
                    .font(.system(size: 15, weight: .bold))
                    .lineLimit(1)
                Spacer(minLength: 4)
                if let b = st.current {
                    Text(timerInterval: st.left(b), countsDown: true)
                        .font(.system(size: 13, weight: .semibold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(WLook.block(b, scheme))
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 70, alignment: .trailing)
                }
            }
            if !st.known {
                Spacer()
                Text(st.tr("Öffne Schedule, dann kennt das Widget deinen Plan.", "Open Schedule so the widget knows your plan."))
                    .font(.system(size: 15)).foregroundStyle(.secondary)
                Spacer()
            } else if blocks.isEmpty {
                Text(st.tr("Heute ist nichts geplant.", "Nothing planned today."))
                    .font(.system(size: 14)).foregroundStyle(.secondary)
            } else {
                VStack(alignment: .leading, spacing: 3) {
                    ForEach(Array(blocks.enumerated()), id: \.offset) { item in row(st, item.element) }
                }
            }
            if st.known {
                Divider().padding(.vertical, 1)
                HStack {
                    Text(st.tr("Aufgaben", "Tasks")).font(.system(size: 13, weight: .bold)).foregroundStyle(.secondary)
                    Spacer()
                    if !tasks.isEmpty { Text("\(tasks.count)").font(.system(size: 13, weight: .bold)).foregroundStyle(.secondary).monospacedDigit() }
                }
                if tasks.isEmpty {
                    Text(st.tr("Alles erledigt für heute.", "All done for today."))
                        .font(.system(size: 13)).foregroundStyle(.secondary)
                } else {
                    VStack(alignment: .leading, spacing: 3) {
                        ForEach(Array(tasks.prefix(4).enumerated()), id: \.offset) { item in task(st, item.element) }
                    }
                    if tasks.count > 4 {
                        Text(st.tr("und \(tasks.count - 4) mehr", "and \(tasks.count - 4) more"))
                            .font(.system(size: 12)).foregroundStyle(.secondary)
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .foregroundStyle(.primary)
        .widgetURL(URL(string: "schedule://today"))
        .wBackground(framed) { Color(uiColor: .systemBackground) }
    }

    /// Blocker ab dem laufenden (davor höchstens einer, der schon vorbei ist)
    private func rows(_ st: WState, max: Int) -> [WBlock] {
        guard let d = st.day else { return [] }
        let list = d.b
        guard !list.isEmpty else { return [] }
        let firstOpen = list.firstIndex { $0.e > st.ms } ?? list.count
        let from = Swift.max(0, Swift.min(firstOpen - 1, list.count - max))
        return Array(list[from..<Swift.min(list.count, from + max)])
    }

    private func row(_ st: WState, _ b: WBlock) -> some View {
        let now = st.current.map { $0 == b } ?? false
        let past = b.e <= st.ms
        let c = WLook.block(b, scheme)
        return HStack(spacing: 8) {
            Text(st.time(b.s))
                .font(.system(size: 12, weight: now ? .bold : .medium))
                .monospacedDigit()
                .foregroundStyle(now ? c : Color.secondary)
                .frame(width: st.snap?.h12 == true ? 58 : 40, alignment: .trailing)
            RoundedRectangle(cornerRadius: 2.5).fill(c).frame(width: 5, height: 20).widgetAccentable()
            Image(systemName: WLook.symbol(b.i))
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(c)
                .frame(width: 16)
                .widgetAccentable()
            Text(b.t)
                .font(.system(size: 14, weight: now ? .bold : .regular))
                .lineLimit(1)
            Spacer(minLength: 4)
            if b.dl == 1 { wMark(13) }
            if b.n > 0 {
                Text("\(b.n)")
                    .font(.system(size: 11, weight: .bold))
                    .monospacedDigit()
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 6).padding(.vertical, 1)
                    .background(Color.secondary.opacity(0.15), in: Capsule())
            }
        }
        .padding(.vertical, 1)
        .padding(.horizontal, 4)
        .background(now ? c.opacity(scheme == .dark ? 0.28 : 0.16) : Color.clear, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
        .opacity(past ? 0.45 : 1)
    }

    private func task(_ st: WState, _ t: WTask) -> some View {
        HStack(spacing: 7) {
            if t.deadline != 0 {
                Image(systemName: "alarm.fill").font(.system(size: 11)).foregroundStyle(.secondary).frame(width: 16)
            } else {
                Circle().strokeBorder(t.color.map { WLook.color($0) } ?? Color.secondary, lineWidth: 1.6).frame(width: 14, height: 14).frame(width: 16)
                    .widgetAccentable()
            }
            if t.marked && t.deadline == 0 { wMark(13) }
            Text(t.title).font(.system(size: 13)).lineLimit(1)
            Spacer(minLength: 4)
            if t.deadline > 0 {
                Text(st.time(t.deadline)).font(.system(size: 12, weight: .semibold)).monospacedDigit().foregroundStyle(.secondary)
            } else if t.deadline < 0 {
                Text(st.tr("heute", "today")).font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary)
            } else if !t.block.isEmpty {
                Text(t.block).font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1).frame(maxWidth: 90, alignment: .trailing)
            }
        }
    }
}

// MARK: - Beispiel (Vorschau in der Widget-Galerie)

enum WSample {
    static func snap(_ now: Date = Date()) -> WSnap {
        let cal = Calendar.current
        let day = cal.startOfDay(for: now)
        func at(_ h: Int, _ m: Int) -> Double { (day.addingTimeInterval(Double(h * 3600 + m * 60))).timeIntervalSince1970 * 1000 }
        let h = cal.component(.hour, from: now)
        let s = max(7, min(h, 20))
        let blocks = [
            WBlock(s: at(s - 1, 0), e: at(s, 0), t: "Lernen", c: "#5856d6", cd: "#5e5ce6", i: "book", n: 0, dl: 0),
            WBlock(s: at(s, 0), e: at(s + 1, 30), t: "Arbeit", c: "#007aff", cd: "#0a84ff", i: "briefcase", n: 2, dl: 1),
            WBlock(s: at(s + 1, 30), e: at(s + 2, 0), t: "Sport", c: "#34c759", cd: "#30d158", i: "barbell", n: 0, dl: 0),
            WBlock(s: at(s + 2, 15), e: at(s + 3, 0), t: "Abendessen", c: "#ffcc00", cd: "#ffd60a", i: "restaurant", n: 1, dl: 0)
        ]
        let todos = [
            WTodo(t: "Präsentation fertig machen", p: 1, f: 0, b: "Arbeit", s: at(s, 0), c: "#007aff"),
            WTodo(t: "Mails beantworten", p: 0, f: 0, b: "Arbeit", s: at(s, 0), c: "#007aff")
        ]
        let deadlines = [WDeadline(t: "Bewerbung abschicken", at: at(s + 1, 0), p: 1, f: 0, tm: 1)]
        return WSnap(v: 1, gen: now.timeIntervalSince1970 * 1000, lang: Locale.preferredLanguages.first?.hasPrefix("de") == false ? "en" : "de",
                     h12: false, days: [WDay(k: WFormat.key(now), b: blocks, td: todos, dl: deadlines)])
    }
}
