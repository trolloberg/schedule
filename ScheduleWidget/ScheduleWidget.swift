import SwiftUI
import WidgetKit

// Die Widgets für den Home-Bildschirm. Sie lesen den Plan, den die App in der App-Gruppe ablegt,
// und zeichnen sich zu jedem Beginn und Ende eines Blockers selbst neu, auch wenn die App zu ist.

struct WProvider: TimelineProvider {

    func placeholder(in context: Context) -> WEntry {
        WEntry(date: Date(), snap: WSample.snap())
    }

    func getSnapshot(in context: Context, completion: @escaping (WEntry) -> Void) {
        WStore.markSeen()
        let snap = WStore.read()
        completion(WEntry(date: Date(), snap: snap ?? (context.isPreview ? WSample.snap() : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<WEntry>) -> Void) {
        let now = Date()
        WStore.markSeen()
        let snap = WStore.read()
        let nowMs = now.timeIntervalSince1970 * 1000
        let horizon = nowMs + 36 * 3_600_000
        var stamps: [Double] = []
        for day in snap?.days ?? [] {
            for b in day.b {
                stamps.append(b.s)
                stamps.append(b.e)
            }
        }
        // Tageswechsel: neuer Tag, neue Liste
        var midnight = Calendar.current.startOfDay(for: now)
        for _ in 0..<2 {
            midnight = Calendar.current.date(byAdding: .day, value: 1, to: midnight) ?? midnight.addingTimeInterval(86_400)
            stamps.append(midnight.timeIntervalSince1970 * 1000)
        }
        let later = Array(Set(stamps)).filter { $0 > nowMs && $0 <= horizon }.sorted().prefix(80)
        var entries = [WEntry(date: now, snap: snap)]
        entries += later.map { WEntry(date: Date(timeIntervalSince1970: $0 / 1000), snap: snap) }
        let reload = entries.count > 1 ? entries[entries.count - 1].date.addingTimeInterval(60) : now.addingTimeInterval(1800)
        completion(Timeline(entries: entries, policy: .after(reload)))
    }
}

private var german: Bool { Locale.preferredLanguages.first?.hasPrefix("de") ?? true }

struct NowWidget: Widget {
    let kind = "ScheduleNow"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: WProvider()) { entry in
            NowWidgetView(entry: entry)
        }
        .configurationDisplayName(german ? "Jetzt" : "Now")
        .description(german ? "Der Blocker, in dem du gerade bist, mit Restzeit und dem nächsten Blocker." : "The block you are in right now, with time left and what comes next.")
        .supportedFamilies([.systemMedium])
    }
}

struct DayWidget: Widget {
    let kind = "ScheduleDay"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: WProvider()) { entry in
            DayWidgetView(entry: entry)
        }
        .configurationDisplayName(german ? "Heute" : "Today")
        .description(german ? "Zeitstrahl und Aufgaben des Tages." : "Timeline and tasks of the day.")
        .supportedFamilies([.systemLarge])
    }
}

@main
struct ScheduleWidgets: WidgetBundle {
    var body: some Widget {
        NowWidget()
        DayWidget()
    }
}
