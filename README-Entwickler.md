# Schedule 4.4 – Überblick für Entwickler

Schedule ist eine private Stundenplan-App fürs iPhone: eine feste **Master-Woche** aus wiederkehrenden Blöcken („Blocker“),
dazu Abweichungen pro Tag, To-Dos und eine kleine Statistik. Die App ist nicht im App Store, sie wird per Sideloading
aufs eigene iPhone geladen. Sie braucht kein Internet, hat keinen Server und keine Abhängigkeiten von Drittanbietern.

> **Wichtig beim Öffnen des Repos:** Der Standard-Zweig ist `gh-pages` (die alte Web-App 3.3.0).
> Der Code der iPhone-App liegt im Zweig **`ios-app`**, also hier.

| | |
|---|---|
| Version | 4.4.0 (Build 5), Datenformat `DATA_V = 8` (seit 4.4: `mh` = Verlauf der Master-Woche; seit 4.3: `ord`, `log`, `prio` nur 0/1) |
| Plattform | iOS 17 oder neuer, nur iPhone, nur Hochformat |
| Kennung | `io.github.trolloberg.schedule`, Widget `io.github.trolloberg.schedule.widget`, App-Gruppe `group.io.github.trolloberg.schedule` |
| Sprachen | Swift (UIKit, SwiftUI und WidgetKit für die Widgets, Swift-5-Sprachmodus) und HTML/CSS/JavaScript ohne Framework |
| Abhängigkeiten | keine (kein CocoaPods, kein SPM, kein npm in der App) |
| Gebaut mit | Xcode 26.6, iOS-SDK 26.5, Swift 6.3 auf GitHub Actions (`macos-latest`) |
| Tests | 1207 automatische Prüfungen der Oberfläche (Playwright) und 16 Starts im Simulator |

## Wo anfangen?

1. Dieses Dokument (Architektur, Brücke, Datenmodell).
2. [`Schedule/WebViewController.swift`](Schedule/WebViewController.swift): das Herz der iPhone-Hülle.
3. [`web-src/p2_core.js`](web-src/p2_core.js): Datenmodell, Laden und Speichern, Brücke auf der JavaScript-Seite.
4. [`web-src/p7_app.js`](web-src/p7_app.js): Mitteilungen, Backup und der Start der Oberfläche (ganz unten).
5. [`.github/workflows/ios.yml`](.github/workflows/ios.yml): wie die App ohne eigenen Mac gebaut wird.

## Architektur

Schedule ist eine **Hybrid-App**: Eine schlanke native Hülle in Swift zeigt die Oberfläche in einer `WKWebView`.
Die Oberfläche ist eine einzige, gebündelte Datei (`Schedule/www/index.html`), die im App-Paket liegt.
Was eine Webseite nicht kann (lokale Mitteilungen, Dateien, Teilen-Menü, Haptik, Statusleiste), erledigt die Hülle über eine Nachrichten-Brücke.

```mermaid
flowchart TB
  subgraph web["Oberfläche in WKWebView · Schedule/www/index.html"]
    UI["HTML + CSS + JavaScript<br/>Heute · Woche · Productivity · Einstellungen"]
    LS[("localStorage<br/>sp.data.v1")]
    UI --- LS
  end
  subgraph native["iPhone-App · Swift, UIKit"]
    WVC["WebViewController<br/>WKWebView und Brücke"]
    BSH["BundleSchemeHandler<br/>app://schedule/"]
    DS["DataStore<br/>Datenkopie, Sicherungen"]
    RM["Reminders<br/>lokale Mitteilungen"]
    SUP["Support<br/>Look, Haptik, AppInfo"]
    SND["Sounds<br/>eigene Töne"]
    WB["WidgetBridge<br/>Plan für die Widgets"]
    WVC --> BSH & DS & RM & SUP & SND & WB
  end
  subgraph wx["Widget-Erweiterung · SwiftUI, WidgetKit"]
    NOW["Jetzt (4x2)"]
    DAY["Heute (4x4)"]
  end
  UI <-->|"postMessage ⇄ evaluateJavaScript"| WVC
  DS --> FILES[("Dateien-App<br/>Schedule › Sicherungen")]
  WB --> GRP[("App-Gruppe<br/>schedule-widget.json")]
  GRP --> NOW & DAY
```

Gestartet wird über `AppDelegate` → `SceneDelegate` → `WebViewController`.

**Warum so gebaut?** Schedule war bis 3.3 eine Web-App (PWA). Für 4.0 wurde derselbe Code in eine echte App gepackt,
statt alles neu zu schreiben. Dieselben Quellen laufen weiterhin im Browser: Dort ist `NATIVE` falsch und die Brücke wird nicht benutzt.

### Ablauf beim Start

1. `SceneDelegate` setzt Fensterfarbe und Hell/Dunkel des letzten Starts (kein weißes Aufblitzen) und erzeugt den `WebViewController`.
2. Sobald die Safe-Area-Ränder bekannt sind (`viewDidLayoutSubviews`), ruft er `loadApp()` auf und legt ein Skript an, das **vor** jedem anderen Skript der Seite läuft:
   `window.__nativeBoot = { info: { version, build, lang, ios, exp, safe: {t, b} }, env: "<letzte Datenkopie>" }`.
3. Die `WKWebView` lädt `app://schedule/index.html`. Der `BundleSchemeHandler` liefert die Datei aus dem Ordner `www` im App-Paket.
   Das eigene Schema sorgt für eine feste Herkunft, damit `localStorage` erhalten bleibt (bei `file://` wäre das nicht verlässlich).
4. `load()` in `p2_core.js` vergleicht den Web-Speicher (`sp.data.v1`, Zeitstempel `sp.mod`) mit der Kopie der App (`env.mod`). Der neuere Stand gewinnt.
   Alte Formate (v1 bis v4) werden dabei mit `migrate()` ins aktuelle Format gebracht.
5. Die Seite meldet `ready`. Die Hülle blendet die bis dahin unsichtbare Web-Ansicht ein.
   Meldet sich die Seite nicht, zeigt die Hülle sie nach 1,5 s trotzdem und lädt nach 10 s neu (höchstens zwei weitere Versuche).
6. Bei jedem `save()` schreibt die Oberfläche in den Web-Speicher **und** schickt den Stand an die App (`save`), die ihn in eine Datei schreibt.

### Die Brücke

Oberfläche → App: `post(t, …)` in `p2_core.js` ruft `window.webkit.messageHandlers.schedule.postMessage({ t, … })` auf.
Die App nimmt nur Nachrichten aus dem Hauptframe mit Schema `app` an.

| `t` | Felder | Was die App tut |
|---|---|---|
| `ready` | `v` | Oberfläche steht: einblenden, ggf. „Heute“ öffnen, Prüfskript (nur Debug) |
| `save` | `mod`, `env` | Datenkopie und Tagessicherung schreiben (`DataStore`) |
| `bar` | `bg`, `light`, `theme` | Hintergrund hinter der Seite und Farbe der Statusleiste |
| `haptic` | `k` (`sel`, `light`, `medium`, `ok`, `warn`) | Tippgefühl |
| `notify` | `on`, `ask`, `rid`, `plan[]`, `hint` | geplante Mitteilungen komplett ersetzen (`Reminders`) |
| `notifyTest` | `title`, `body` | Test-Mitteilung in 5 Sekunden |
| `export` | `name`, `text` | Backup-Datei schreiben und Teilen-Menü öffnen |
| `copy` | `text` | Zwischenablage |
| `settings` | | Mitteilungs-Einstellungen von iOS öffnen |
| `backups` | | Dateien-App im Ordner „Sicherungen“ öffnen |
| `reload` | | Oberfläche neu laden |
| `log` | `m` | Zeile ins Prüfprotokoll (nur Debug) |

App → Oberfläche: `evaluateJavaScript`, Werte immer als JSON (nie als zusammengesetzter Text).

| Aufruf | Wann |
|---|---|
| `window.__nativeBoot` | vor dem ersten Skript (siehe oben) |
| `__nativeResume()` | App ist wieder im Vordergrund oder die Uhrzeit hat sich sprunghaft geändert |
| `__nativeNotify({status, granted, n, until, rid})` | Ergebnis eines Mitteilungs-Abgleichs |
| `__nativeGo('day')` | eine Mitteilung wurde angetippt |
| `__nativeExported(bool)` | Teilen-Menü wurde geschlossen |
| `__nativeBackups(false)` | Dateien-App ließ sich nicht öffnen |

### Speicherung und Sicherungen

| Ort | Inhalt |
|---|---|
| `localStorage` `sp.data.v1` + `sp.mod` | Hauptstand der Oberfläche und Zeitstempel |
| `Application Support/Schedule/daten.json` | Kopie der App, wird beim Start mitgegeben |
| `Documents/Sicherungen/schedule-JJJJ-MM-TT.json` | eine Sicherung pro Tag, die letzten 14 (in der Dateien-App sichtbar) |
| `Documents/Sicherungen/schedule-…-HHMM-vorher.json` | alter Stand, wenn der neue plötzlich weniger als halb so groß ist (die letzten 3) |

Alle Dateien haben das Format eines Backups und lassen sich über „Backup laden“ wieder einlesen:
`{"app":"schedule","version":"4.0.0","mod":<ms>,"data":{…}}`. Geschrieben wird im Hintergrund auf einer eigenen Queue,
beim Wechsel in den Hintergrund wartet `flush()`, bis alles auf der Platte ist.

### Mitteilungen

Lokale Mitteilungen (`UNCalendarNotificationTrigger`), kein Push-Server. iOS hält höchstens 64 geplante Mitteilungen pro App.
Die Oberfläche berechnet bei jedem Öffnen und nach jeder Änderung die nächsten Termine (bis 28 Tage, `notifyPlan()`),
schickt höchstens 59 Mitteilungen (Termine plus bis zu 3 Hinweise vor dem Ablauf der Signatur) und dahinter einen Hinweis „bitte öffnen“. `Reminders` ersetzt den alten Plan
(Kennungen `plan.*`) komplett. Abgleiche laufen nacheinander auf einer eigenen Queue, damit sich zwei nicht vermischen.

### Mitteilungen ab 4.1

Fünf Arten, jede mit eigenem Schalter und eigenem Ton (Einstellungen › Mitteilungen):

| Art | Kennung | Wann | Ton (Feld in `set.push`) |
|---|---|---|---|
| Blocker | `blk-<Datum>-<Id>` | zu Beginn (oder `lead` Minuten vorher), nur für eingeschaltete Blocker (`off` = ausgeschaltete Master-Blocker, `x` = einmalige Blocker) | `snd` |
| To-Dos | `td-<Datum>-<Id>` | zu Beginn eines Blockers mit offenen To-Dos, der selbst keine Mitteilung bekommt (sonst stehen die To-Dos in dessen Text) | `tds` |
| Deadlines | `dl-<To-Do>-<Minuten>` | zu den Zeiten in `dlL` vor der Deadline (z. B. 1 Tag, 1 Std., zur Zeit), mit `dlP` nur wichtige (Priorität ab mittel oder markiert) | `dls` |
| Tagesüberblick | `day-<Datum>` | jeden Morgen um `dayT`: Zahl der Blocker, To-Dos und Deadlines, erster Blocker | `days` |
| Ablauf der App | `exp-48/24/3` | vor dem Ende der 7 Tage | iOS-Standard |

`pickPlan()` wählt aus allem höchstens 59 Einträge: zuerst die Ablauf-Hinweise, dann bis zu 12 Deadlines, dann der Rest nach Zeit.
Fällt etwas weg, kommt der Hinweis „bitte öffnen“ eine Minute vor dem ersten fehlenden Eintrag (`hintAt`).
Töne: `web-src/sounds/gen.py` erzeugt sieben WAV-Dateien (`Schedule/www/sounds/`). `Sounds.install()` kopiert sie beim Start nach
`Library/Sounds`, nur dort (oder im Hauptordner) spielt iOS eigene Töne für Mitteilungen. `std` = Ton von iOS, `none` = ohne Ton.

### Widgets

Zwei Widgets in der Erweiterung `ScheduleWidget` (`StaticConfiguration`): **Jetzt** (`systemMedium`, 4x2: laufender Blocker mit Countdown und
Fortschritt, sonst „Frei bis …“, dazu der nächste Blocker) und **Heute** (`systemLarge`, 4x4: Zeitstrahl ab dem laufenden Blocker, Deadlines und offene To-Dos).
Die Oberfläche schickt nach jeder Änderung `widgetData()` (7 Tage, To-Dos für heute und morgen) per `post('widget')`, `WidgetBridge` legt die Datei
`schedule-widget.json` in der App-Gruppe ab und ruft `WidgetCenter.reloadAllTimelines()`. Die Timeline hat einen Eintrag an jedem Beginn und Ende
eines Blockers und an Mitternacht (36 Stunden voraus), Countdowns laufen über `Text(timerInterval:)` ohne Neuzeichnen. Ein Tipp öffnet `schedule://today`.

Die App-Gruppe wird zur Laufzeit gesucht (`WStore.groupCandidates()`): zuerst `ALTAppGroups` aus der Info.plist (setzt AltStore beim Signieren),
dann die Gruppen aus `embedded.mobileprovision` und (seit 4.4) aus der eingebetteten Signatur der laufenden Datei (`WSign.signed()` sucht den
Entitlements-Blob `FA DE 71 71`), zuletzt `group.io.github.trolloberg.schedule`. **Seit 4.4 gibt es einen Ersatzweg ohne App-Gruppe:** Findet
`WidgetBridge` keinen Gruppen-Container, legt es die Daten als Schlüsselbund-Eintrag ab (`WKeychain`, Dienst `io.github.trolloberg.schedule.widget`,
Konten `plan` und `seen`, `kSecAttrAccessibleAfterFirstUnlock`), und zwar in jeder `keychain-access-groups`-Gruppe aus der Signatur (sonst aus dem Profil).
Das Widget liest dort, wenn es keine Gruppe findet. Das klappt nur, wenn App und Widget eine Schlüsselbund-Gruppe teilen (etwa `TEAMID.*` aus dem Profil);
ob Sideloadly so signiert, ist auf echtem Gerät ungeprüft. `__nativeWidget` meldet `via` (`group`/`keychain`), `team`, `pg`/`sg` (App-Gruppen in Profil/Signatur),
`kc` (Schlüsselbund-Gruppen) und `alt`; Einstellungen › Widgets zeigt sie unter „Technische Details“. Ohne passende Gruppe meldet `__nativeWidget` den Grund,
Einstellungen › Widgets zeigt ihn an. Seit 4.3 meldet das Widget außerdem bei jedem Start einen Zeitstempel (`WStore.markSeen`, Datei
`schedule-widget-seen.txt` in der App-Gruppe), und `WidgetBridge` fragt `WidgetCenter.getCurrentConfigurations` ab. Liegen Widgets auf dem Home-Bildschirm,
die iOS nie gestartet hat (`placed > 0`, `seen = 0`), zeigt Einstellungen › Widgets „iOS startet die Widgets nicht“: Dann bleibt das Widget ein grauer Platzhalter,
weil iOS die Erweiterung wegen der Signatur nicht laufen lässt (Sideloadly mit kostenloser Apple-ID vergibt keine App-Gruppe). Abhilfe: AltStore oder SideStore
(registrieren App-Gruppen auch mit kostenloser ID) oder ein bezahltes Konto, siehe `ANLEITUNG.md`. Im getönten oder klaren Home-Bildschirm (`widgetRenderingMode`
nicht `.fullColor`) nehmen die Widgets keine eigene Schriftfarbe, Farbbalken und Symbole sind `.widgetAccentable()`. Wichtiges zeigt ein dezentes „!“ statt Fahnen.
Der Bau liefert deshalb zwei App-Dateien: `Schedule.ipa` (mit Widget, ad hoc signiert mit `Schedule/AppGroup.entitlements`)
und `Schedule-ohne-Widgets.ipa`. Im Debug-Build zeichnet `WidgetBridge.renderPreviews` beide Widgets als PNG nach `Library/Caches` (Prüfung im Simulator).

### Ablauf der Signatur

Mit einer kostenlosen Apple-ID läuft eine selbst geladene App 7 Tage. `AppInfo.expiry` liest das Datum aus
`embedded.mobileprovision` (`ExpirationDate`), die Oberfläche zeigt es unter Einstellungen › Über Schedule und warnt zwei Tage vorher.

## Datenmodell (`DATA_V = 8`)

Beschrieben am Anfang des Abschnitts „Daten“ in [`web-src/p2_core.js`](web-src/p2_core.js). Gekürztes Beispiel:

```jsonc
{
  "v": 8,
  // Master-Woche: wiederkehrende Blocker, days 1 = Montag … 7 = Sonntag, rt = To-Dos bei jedem Termin
  "slots": [{ "id": "m3k9a1", "title": "Training", "desc": "", "start": "18:00", "end": "19:30",
              "days": [2, 4], "color": "green", "icon": "barbell", "rt": [{ "id": "r1", "title": "Tasche packen" }] }],
  // Abweichungen nur für ein Datum: s = geänderte oder ausfallende Blocker, x = Blocker nur an diesem Tag
  "ov":   { "2026-11-17": { "s": { "m3k9a1": { "skip": 1 } }, "x": [] } },
  // abgehakte wiederkehrende To-Dos: chk[Datum][Termin-Id][To-Do-Id] = 1
  "chk":  { "2026-11-13": { "m3k9a1": { "r1": 1 } } },
  // offene einmalige To-Dos (erledigte werden gelöscht und nur gezählt), at = einem Termin zugeordnet
  // prio 1 = priorisiert (seit v7 nur an/aus, kein flag mehr), due/dueT = Deadline (Datum, Uhrzeit oder null = Tagesende)
  "todos": [{ "id": "t7", "title": "Rechnung zahlen", "note": "", "prio": 1, "due": "2026-11-20", "dueT": "18:00",
              "at": { "date": "2026-11-14", "slot": "m3k9a1" }, "created": 1794560000000, "done": false, "doneAt": null }],
  // eigene Blocker zum schnellen Einsetzen in der Woche (aus einmaligen Blockern), zuletzt benutzte zuerst
  "tpl":  [{ "id": "p1", "title": "Zahnarzt", "desc": "", "color": "red", "icon": "medkit", "dur": 45, "at": 1794560000000 }],
  // wiederkehrende To-Dos nur an einem Tag anders (t) oder entfernt (x)
  "rto":  {},
  // Wochenbewertungen aus 3.2, werden nur aufbewahrt
  "rev":  {},
  // Zähler erledigter To-Dos: gesamt und pro Tag (ein Jahr)
  "stat": { "n": 42, "d": { "2026-11-13": 3 } },
  // eigene Reihenfolge der To-Dos pro Termin (seit v7): ord[Datum][Termin-Id] = ["t:Id", "r:Id", …], 14 Tage aufbewahrt
  "ord":  { "2026-11-13": { "m3k9a1": ["r:r1", "t:t7"] } },
  // erledigte To-Dos für „Diese Woche“ (seit v7): t Titel, at erledigt um, k Termin-Datum, b/c/i Blocker, r 1 = wiederkehrend; 42 Tage, höchstens 600
  "log":  [{ "t": "Mails", "at": 1794560000000, "k": "2026-11-13", "o": "m3k9a1", "id": "t9", "b": "Training", "c": "green", "i": "barbell", "r": 0 }],
  // Verlauf der Master-Woche (seit v8): u = letzter Tag, an dem dieser Stand galt, s = Blocker wie in "slots"; älteste zuerst, höchstens 60
  "mh":   [{ "u": "2026-12-26", "s": [{ "id": "m3k9a1", "title": "Training", "start": "17:00", "end": "18:30", "days": [1, 3], "color": "green", "icon": "barbell", "rt": [] }] }],
  "set":  { "theme": "auto", "lang": "auto", "clock": "auto", "ws": 1, "snap": 15, "dur": 60, "dayS": 7, "dayE": 23,
            "push": { "on": 0, "url": "", "lead": 0, "exp": 0, "snd": "std", "off": [], "x": 1, "td": 0, "tds": "std",
                      "dl": 0, "dlL": [60, 0], "dlP": 0, "dls": "kristall", "day": 0, "dayT": "07:30", "days": "sanft" }, "tut": 3 }
}
```

Grundidee: Die Master-Woche wird beim Bearbeiten einer konkreten Woche **nie** verändert. Änderungen landen als Abweichung in `ov[Datum]`.
`occ(datum)` setzt daraus die Termine eines Tages zusammen (mit Zwischenspeicher `OCC`, der bei jedem `save()` geleert wird).
`migrate()` hebt alte Stände an (4.0 → 4.1: `dueT` und `flag` für To-Dos, neue Felder in `push`, `tpl` aus den bisherigen einmaligen Blockern;
4.2 → 4.3: jede Priorität 1–3 und jede Markierung wird `prio: 1`, `flag` fällt weg, `ord` und `log` kommen leer dazu;
4.3 → 4.4: `mh` kommt leer dazu).

### Neu in 4.4

- **Verlauf der Master-Woche** (`D.mh`, `p2_core.js`): `[{ u: "JJJJ-MM-TT", s: [Blocker] }]`, älteste zuerst, höchstens 60 (`MH_MAX`). `u` ist der letzte Tag,
  an dem dieser Stand galt. `save()` ruft zuerst `noteMaster()`: Hat sich `D.slots` gegenüber `MASTER_J` geändert, wird der alte Stand mit `u = gestern` abgelegt
  (mehrere Änderungen am selben Tag ergeben einen Eintrag). `slotsAt(datum)` liefert den Stand eines Tages, `occ()` baut darauf, `baseAt(datum, id)` ersetzt
  `slotById` überall, wo ein konkreter Tag gemeint ist (Bearbeiten nur an diesem Tag, Verschieben, Einsetzen, Überspringen von Zeiträumen).
  Löschen eines Master-Blockers entfernt nur Abweichungen und Zuordnungen ab heute. Ein neuer Master-Blocker gilt ab heute (beim allerersten Einrichten ab sofort).
  `replaceData()` setzt `MASTER_J` neu, damit ein geladenes Backup nicht als Änderung gilt.
- **Deadline-Uhrzeit** (`todoSheet` in `p6_sheets.js`): Datum- und Uhrzeitfeld werden nicht mehr neu gezeichnet, wenn sich ihr Wert ändert. iOS meldet `change`
  schon während das Rad dreht; das Neuzeichnen ersetzte das Feld und schloss die Auswahl. Jetzt schaltet `dueUI()` nur Sichtbarkeit und Texte um (`#tdTime`, `#tdNoDue`, `#tdLeft`).
- **Widgets ohne App-Gruppe:** Schlüsselbund-Ersatzweg und Signatur-Leser (siehe „Widgets“), neue Zustände und „Technische Details“ in Einstellungen › Widgets
  (`widgetState`, `widgetLabel` in `p4_views.js`).

### Neu in 4.3

- **Zuordnen öffnet den Blocker** (`A.asPick` in `p4b_prod.js`): Nach dem Tipp auf einen Blocker kommt `openOcc`, nicht mehr die To-Do-Übersicht.
  Im Zuordnen-Modus ist auch eine freie Stelle antippbar (`A.asNew`, Spalten mit `data-a="asNew"`): Neuer Blocker ab der angetippten Uhrzeit (`slotEditor` mit `at`),
  `asAdd().onAdd` legt das To-Do hinein und öffnet ihn. Dasselbe gilt für „Neuer Blocker“ aus dem Menü am Tageskopf.
- **To-Dos sortieren** (`sortable` in `p3_ui.js`): Gedrückt halten (420 ms) hebt eine Zeile an, Ziehen sortiert, Loslassen speichert die Reihenfolge pro Termin (`setOrder` → `D.ord`).
  Gilt im Blocker-Fenster (`.tdo`/`.tdr`) und in Heute (`.fsort`/`.srt`). Ein kurzer Tipp bearbeitet weiter den Text (`editRow`). `todoItems` wendet `D.ord` an, unbekannte hinten.
- **1:1 ersetzen** (`holdWatch`/`holdSnap` in `p5_edit.js`): Ruht der Finger beim Verschieben oder Duplizieren 2 Sekunden (`HOLD`, Toleranz `HOLD_SLOP` = 10 px) über einem Blocker,
  rastet der gezogene Blocker auf dessen Zeit ein (`.ghost.snap`, Blase „ersetzt …“). Loslassen ruft `placeMove(…, force)` mit genau dieser Zeit, `overwrite` lässt ihn dabei nicht stehen.
  Weiterziehen löst das Einrasten. Bei Überlappung zählt der kleinste Blocker unter dem Finger.
- **Kopie länger oder kürzer** (`startDupSize`/`dupSizeTo`): Die wartende Kopie beim Duplizieren hat Griffe. Sie ändern nur `ED.dup.s/e`, das Original bleibt.
- **„!“ statt Punkt** (`marked`, `impMark`): Hat ein Blocker ein To-Do mit Priorität oder Deadline, zeigt die Woche ein dezentes „!“ (`.blk.tdx`) statt des Punkts (`.blk.td`).
  Sonst keine Markierungen mehr (keine Fahnen, keine Deadline-Marken). Priorität ist nur noch an/aus, Productivity ohne rote Texte.
- **Heute** zeigt unter den Blockern nicht mehr „Nur heute“ oder „Heute geändert“.
- **Feld für neue To-Dos** im Blocker (`.tnew`, `addNew`): immer leer, nach jedem Hinzufügen geleert, mit `writingsuggestions="false"` und `autocomplete="off"`
  (iOS-Textvorschläge in WKWebView konnten alten Text anbieten). Gilt auch für Productivity, Auswahl und „Neuer Blocker“.
- **Diese Woche** (`weekSheet` in `p4b_prod.js`): Tipp auf die erste Kennzahl. Offene To-Dos der Woche nach Tag (vergangene als „verpasst“, aus `weekOpen()`),
  erledigte aus `D.log` (`logDone` in `finishTodo`/`checkRt`). Abhaken und Öffnen direkt dort.

### Regeln der Wochenbearbeitung (4.2, `web-src/p5_edit.js`)

Seit 4.2 wird nichts mehr geschoben oder gestaucht. Ein bearbeiteter Blocker **überschreibt**, was an seiner neuen Stelle liegt (`overwrite`, darunter `carve`):
teilweise überdeckte Blocker werden gekürzt (oder um ihn herum geteilt), ganz überdeckte fallen an diesem Tag aus. Reste unter 5 Minuten (`MINP`) zählen als ganz überdeckt.

- **Verschieben** (`placeMove`) und **Duplizieren**: überschreibt am Ziel. Am alten Platz bleibt die Zeit frei. Keine Rückfrage, die Meldung nennt, wer überschrieben oder gekürzt wurde.
- **Verlängern** (`applyResize`): überschreibt die Nachbarn bis zur neuen Uhrzeit. **Kürzen** und **Löschen** lassen die Zeit frei, nichts rückt nach.
- Was sich schon vorher mit dem bearbeiteten Blocker überlappte (zum Beispiel Mittag in Arbeit), bleibt beim Verschieben am selben Tag und beim Verlängern unberührt (`x0` in `overwrite`).
- Grenze ist nur noch der sichtbare Tag (`WK.H0`/`WK.H1`, höchstens 23:59). Die Aufsteh- und Schlafgrenze aus 4.1 (`dayFrame`) gibt es nicht mehr.
- Vorschau beim Ziehen (`showPlan` mit `carveOne`): Gekürzte Blocker werden live gekürzt gezeichnet (`.part`), ganz überschriebene blass (`.cov`).
- **Einsetzen** über **+** (`insertPicker`): Die Bibliothek zeigt Blocker ohne Zeit und Tag. Gleicher Name (ohne Groß/klein) mit gleichem Symbol steht nur einmal da (`libItems`, `libKey`),
  ein eigener Blocker (`tpl`), der auch in der Master-Woche steht, nur dort. Nach dem Antippen fragt `insertWhen` nach Tag (Woche) und Beginn/Ende,
  mit Vorschlag (`insertGuess`: Master-Blocker zu seiner gewohnten Zeit, eigener an der nächsten freien Stelle) und Live-Hinweis, was überschrieben wird.
  `applyInsert` fragt nach, wenn ein Blocker komplett überschrieben würde, und setzt dann ein. Die Kopie eines Master-Blockers gehört zu ihm (`src`, zeigt seine wiederkehrenden To-Dos).

## Die Oberfläche (`web-src/`)

Die Oberfläche ist reines HTML, CSS und JavaScript ohne Framework und ohne Build-Werkzeug. [`web-src/build.py`](web-src/build.py) hängt die Teile
in fester Reihenfolge aneinander, setzt die Symbole ein und schreibt `Schedule/www/index.html`.

> `Schedule/www/index.html` wird erzeugt. Änderungen immer in `web-src/` machen und danach `python3 web-src/build.py` ausführen.
> Der Bau auf GitHub führt `build.py` ohnehin vorher aus.

| Datei | Zeilen | Inhalt |
|---|---:|---|
| `p1_head.html` | 679 | HTML-Gerüst, das gesamte CSS (iOS-Stil, Glas-Effekte, Hell/Dunkel), kleine Start-Skripte (Theme vor dem ersten Bild, Safe-Area-Ränder, Notbremse mit „Neu laden“) |
| `p2_core.js` | 472 | Version, Brücke (`NB`, `NATIVE`, `post`), Sprache DE/EN, Symbole, Farben, Datum und Zeit, Datenmodell, `migrate()`, `load()`, `save()`, Termine eines Tages (`occ`), To-Do-Logik mit Priorität und Deadline |
| `p3_ui.js` | 285 | UI-Grundlagen: Tabs, Blätter (Sheets), Menüs, Hinweise mit Rückgängig, Zeichnen (`render`, `softRender`, `morph`), Selbstheilung (`heal`), Fehlerprotokoll |
| `p4_views.js` | 472 | Ansichten: Heute (Vollbild mit Countdown-Ring, ganzer Tag nur über den Knopf, keine Lücken gelöschter Blocker), Woche (Raster mit Deadline-Markierungen), Einstellungen, Mitteilungen mit Tönen |
| `p4b_prod.js` | 135 | Tab „Productivity“: erledigte To-Dos pro Woche, „Am wichtigsten“, Deadlines mit Restzeit, offene To-Dos mit Priorität und Markierung, Zuordnen zu Blockern |
| `p5_edit.js` | 625 | Bearbeiten-Modus der Woche: lange drücken, ziehen, Länge ändern (überschreiben statt schieben), duplizieren, teilen, löschen, Einsetzen über **+** mit Tag und Uhrzeit, Rückgängig/Wiederholen |
| `p6_sheets.js` | 381 | Blätter: Details eines Blockers, Blocker-Editor, Ausfallen lassen, To-Do-Blatt, Auswahllisten |
| `p7_app.js` | 575 | Mitteilungen (Web-Push im Browser, lokale Mitteilungen in der App, fünf Arten mit eigenen Tönen), Widget-Daten, Ablauf-Hinweis, Einführung, Backup, Beispieldaten, Wischen zwischen Wochen, Uhr-Takt, Rückkehr aus dem Hintergrund, Start |
| `icons.js` | 3 | Symbole (Ionicons 7.4.0, MIT-Lizenz) als SVG-Pfade |

**Regeln für Stabilität** (aus Fehlern in 3.x gelernt): Zeitgesteuerte Aktualisierungen nur über `softRender`/`morph` und nie, solange
`busy()` wahr ist (Finger auf dem Bildschirm, Scrollen). `heal()` ohne `display:none`. Beim Ziehen `lockY` statt einer Overflow-Sperre.

## Bauen

### Auf GitHub (ohne Mac)

[`.github/workflows/ios.yml`](.github/workflows/ios.yml) läuft bei jedem Push auf `ios-app` (außer reinen `.md`-Änderungen oder `[skip ci]`)
oder von Hand unter **Actions › iOS-App bauen › Run workflow**. Ein Lauf dauert etwa 15 Minuten.

1. Oberfläche aus `web-src/` bauen.
2. App für den Simulator bauen (Debug, mit App-Gruppe; klappt das nicht, ohne).
3. App-Datei fürs iPhone bauen (Release, arm64) und zweimal packen: `Schedule.ipa` mit Widget (ad hoc signiert, damit die App-Gruppe in der Datei steht)
   und `Schedule-ohne-Widgets.ipa` (unsigniert, ohne Erweiterung).
4. Ergebnis sofort im Zweig `ios-build` ablegen ([`ci/ablegen.sh`](ci/ablegen.sh)).
5. Simulator „iPhone 17 Pro“ starten und die App mehrmals starten und prüfen ([`ci/simtest.sh`](ci/simtest.sh), Prüfskripte `ci/t*.js`).
   Weil der Simulator auf GitHub manchmal hängt, läuft jede Prüfung losgelöst mit fester Zeitgrenze ([`ci/wachhund.sh`](ci/wachhund.sh)).
6. Bildschirmfotos und Protokolle erneut in `ios-build` ablegen.

Signiert wird die App erst beim Laden aufs iPhone (z. B. mit Sideloadly und einer Apple-ID). Schritt für Schritt: [`ANLEITUNG.md`](ANLEITUNG.md).

### Auf einem Mac mit Xcode

`Schedule.xcodeproj` öffnen, unter *Signing & Capabilities* das eigene Team wählen, iPhone anschließen, ▶ drücken.
In Debug-Builds lässt sich die Web-Ansicht mit Safari untersuchen (`isInspectable`).

### Oberfläche im Browser und Tests

Die Oberfläche läuft auch in jedem Browser (dann ohne App-Funktionen). Die Tests brauchen Node.js und Playwright (`npm i playwright`, `npx playwright install chromium`)
und erwarten die Seite unter `http://localhost:8099/stundenplan/`. Im Browser-Modus meldet sich die Seite als Web-App an, deshalb kommen
Service Worker, Manifest und Symbole aus dem Zweig `gh-pages` dazu (sonst schlägt die Prüfung „keine Fehler in der Konsole“ an):

```bash
W=/tmp/www/stundenplan
mkdir -p $W /tmp/claude-0/shots3 /tmp/claude-0/shots33 /tmp/claude-0/shots40 /tmp/shots41   # dort legen die Tests Bildschirmfotos ab (t43: $SHOTS, sonst /tmp/s43/shots)
python3 web-src/build.py $W/index.html
cp Schedule/www/apple-touch-icon.png $W/
git fetch origin gh-pages
for f in sw.js manifest.webmanifest icon-192.png icon-512.png; do git show origin/gh-pages:$f > $W/$f; done
(cd /tmp/www && python3 -m http.server 8099) &
node web-src/tests/tnative.js                    # gibt am Ende "pass N fail M" aus
```

So nachgeprüft am 27.12.2026 (4.4.0): alle 1207 Prüfungen grün.
`tstab` läuft länger als sechs Minuten. `tmigrate.js` braucht die alte Web-App 3.3.0 (Adresse über die Umgebungsvariable `OLD`,
sonst `http://localhost:8099/repos/schedule/index.html`). Die Backups, die `tfull.js` lädt, liegen im Repo unter `web-src/tests/fixtures/`.

| Test | Prüfungen | Thema |
|---|---:|---|
| `t44.js` | 50 | Neu in 4.4: Verlauf der Master-Woche (Bearbeiten, zweimal am selben Tag, Tage ändern, To-Dos, Löschen mit Rückgängig, nur an einem vergangenen Tag, neuer Tag, Neuladen, Woche), Umzug v7 → v8 und Prüfung von `mh`, Deadline-Felder bleiben beim Ändern dieselben, Restzeit, Widget-Diagnose in allen Zuständen |
| `t43.js` | 96 | Neu in 4.3: Zuordnen öffnet den Blocker (auch neuer Blocker an freier Stelle), To-Dos sortieren (Blocker und Heute), 2 Sekunden halten ersetzt 1:1 (Verschieben und Kopie), Kopie länger/kürzer, „!“ statt Punkt, Heute ohne „Nur heute“, Feld für neue To-Dos immer leer, „Diese Woche“, Widget-Daten und Selbstdiagnose, Umzug v6 → v7 |
| `t41.js` | 63 | Neu in 4.1/4.2: Wochenregeln (überschreiben), Einsetzen aus der Bibliothek mit Tag und Uhrzeit, Heute ohne Lücken, Aufgaben mit Priorität und Deadline, Mitteilungen, Widget-Daten, Umzug v5 → v6 |
| `tnative.js` | 115 | Zusammenspiel mit der App (Brücke nachgestellt): Datenkopie, Mitteilungen, Backup, Statusleiste, Ränder |
| `tmigrate.js` | 49 | Umzug: Backup aus der Web-App 3.3.0 laden |
| `tfull.js` | 128 | Gesamtablauf der Oberfläche, Backups aus v1 und v2 |
| `t33.js`, `t32.js` | 89, 47 | Funktionen aus 3.3 und 3.2 |
| `tedit.js`, `tmove.js` | 68, 69 | Bearbeiten-Modus und Verschieben in der Woche (überschreiben statt schieben) |
| `tstab.js` | 431 | Stabilität mit Zufallsschritten |
| `tboot.js` | 2 | Start ohne Fehler |

## Swift-Hülle (`Schedule/`)

| Datei | Zeilen | Aufgabe |
|---|---:|---|
| [`AppDelegate.swift`](Schedule/AppDelegate.swift) | 29 | Einstieg (`@main`), Mitteilungs-Delegate, Aufräumen, Selbsttest in Debug |
| [`SceneDelegate.swift`](Schedule/SceneDelegate.swift) | 40 | Fenster anlegen, beim Wechsel in den Hintergrund Daten sichern, Widgets auffrischen |
| [`WebViewController.swift`](Schedule/WebViewController.swift) | 408 | `WKWebView` einrichten, Start-Daten mitgeben, Brücke, Statusleiste, Teilen-Menü, Neuladen bei Absturz des Web-Prozesses, kein Zoomen |
| [`BundleSchemeHandler.swift`](Schedule/BundleSchemeHandler.swift) | 63 | liefert `app://schedule/…` aus dem Ordner `www` (nur Dateien darin, kein Netz) |
| [`DataStore.swift`](Schedule/DataStore.swift) | 144 | zweite Datenkopie, Tagessicherungen, Aufräumen alter Sicherungen |
| [`Reminders.swift`](Schedule/Reminders.swift) | 232 | lokale Mitteilungen planen (mit eigenem Ton), Erlaubnis, Antwort auf angetippte Mitteilungen |
| [`Sounds.swift`](Schedule/Sounds.swift) | 57 | kopiert die Töne nach `Library/Sounds`, Vorhören |
| [`WidgetBridge.swift`](Schedule/WidgetBridge.swift) | 114 | schreibt die Widget-Daten in die App-Gruppe (sonst in den Schlüsselbund) und frischt die Widgets auf, zeichnet in Debug Vorschaubilder |
| [`Support.swift`](Schedule/Support.swift) | 137 | feste Werte, Hell/Dunkel, Farben aus Hex, Haptik, App-Infos und Ablaufdatum, Prüfprotokoll und Selbsttest (Debug) |
| [`Info.plist`](Schedule/Info.plist) | 84 | Name, Version, Hochformat, Ordner der App in „Dateien“ sichtbar (`UIFileSharingEnabled`) |
| [`AppGroup.entitlements`](Schedule/AppGroup.entitlements) | 10 | App-Gruppe für die Widgets |

Widget-Erweiterung (`ScheduleWidget/`):

| Datei | Zeilen | Aufgabe |
|---|---:|---|
| [`ScheduleWidget.swift`](ScheduleWidget/ScheduleWidget.swift) | 76 | die zwei Widgets „Jetzt“ (mittel) und „Heute“ (groß), Zeitleiste der Einträge |
| [`WidgetShared.swift`](ScheduleWidget/WidgetShared.swift) | 728 | Datenformat, Lesen aus der App-Gruppe oder dem Schlüsselbund, Signatur-Leser, Ansichten beider Widgets (hell und dunkel); auch Teil der App |
| [`Info.plist`](ScheduleWidget/Info.plist) | 29 | Erweiterung `com.apple.widgetkit-extension` |

Sicherheit: Die Web-Ansicht lädt nur `app://`, `about:` und `blob:`. Links nach draußen öffnen sich in Safari. Die Brücke nimmt nur Nachrichten der eigenen Seite an.
Der Schema-Handler lässt keine Pfade außerhalb von `www` zu.

## Alle Dateien

| Datei | Zeilen | Inhalt |
|---|---:|---|
| `README.md` | 41 | Kurzbeschreibung |
| `README-Entwickler.md` | | dieses Dokument |
| `ANLEITUNG.md` | 365 | Installation aufs iPhone (Windows mit Sideloadly, Mac), Update, Widgets |
| `.github/workflows/ios.yml` | 163 | Bau und Prüfung auf GitHub |
| `Schedule.xcodeproj/project.pbxproj` | 479 | Xcode-Projekt (Ziele `Schedule` und `ScheduleWidget`) |
| `Schedule.xcodeproj/xcshareddata/xcschemes/Schedule.xcscheme` | 76 | Schema „Schedule“ |
| `Schedule/*.swift` | 1212 | Swift-Hülle (9 Dateien, siehe oben) |
| `Schedule/Info.plist`, `Schedule/AppGroup.entitlements` | 94 | App-Einstellungen, App-Gruppe |
| `Schedule/Assets.xcassets/` | | App-Symbol und Startfarbe |
| `Schedule/www/index.html` | 3848 | gebündelte Oberfläche (erzeugt, 390 KB) |
| `Schedule/www/sounds/*.wav` | | sieben Töne für Mitteilungen (erzeugt) |
| `Schedule/www/apple-touch-icon.png` | | Symbol für die Oberfläche |
| `ScheduleWidget/` | 678 | Widget-Erweiterung (siehe oben) |
| `web-src/build.py` | 13 | baut `index.html` aus den Teilen |
| `web-src/sounds/gen.py` | 87 | berechnet die Töne (keine fremden Aufnahmen) |
| `web-src/icons.js` | 3 | Symbole |
| `web-src/p1_head.html` | 680 | HTML und CSS |
| `web-src/p2_core.js` | 500 | Kern, Daten, Umzug |
| `web-src/p3_ui.js` | 358 | UI-Grundlagen |
| `web-src/p4_views.js` | 486 | Ansichten |
| `web-src/p4b_prod.js` | 186 | Productivity |
| `web-src/p5_edit.js` | 656 | Bearbeiten-Modus |
| `web-src/p6_sheets.js` | 403 | Blätter |
| `web-src/p7_app.js` | 577 | Mitteilungen, Widgets, Backup, Start |
| `web-src/tests/*.js` | 2835 | 12 Testdateien, 1207 Prüfungen |
| `web-src/tests/fixtures/` | | Backups der Versionen 1 und 2 für `tfull.js` |
| `ci/simtest.sh` | 149 | Prüfung im Simulator |
| `ci/wachhund.sh` | 42 | Zeitgrenze für die Prüfung |
| `ci/ablegen.sh` | 16 | Ergebnisse im Zweig `ios-build` ablegen |
| `ci/pick_device.py` | 14 | passenden Simulator wählen |
| `ci/prelude.js`, `ci/t1.js` … `ci/t16.js` | 263 | kleine Prüfskripte, die in der App im Simulator laufen |

Zusammen: rund **1 900 Zeilen Swift** (davon 700 für die Widgets) und **3 850 Zeilen Oberfläche** (davon 680 HTML/CSS), dazu 2 650 Zeilen Tests.

## Zweige

| Zweig | Inhalt |
|---|---|
| `ios-app` | iPhone-App 4.4 (dieser Code) |
| `ios-build` | nur Bau-Ergebnisse (App-Datei, Bildschirmfotos, Protokolle), wird bei jedem Bau neu geschrieben |
| `gh-pages` | Web-App 3.3.0 unter https://trolloberg.github.io/schedule/ (Standard-Zweig, nur noch für den Umzug der Daten) |

## Offen

- Noch nicht auf einem echten iPhone geprüft: Signieren mit Sideloadly, Haptik, Mitteilungen auf dem Sperrbildschirm, echtes Ablaufdatum,
  eigene Töne. Widgets: Sideloadly mit kostenloser Apple-ID vergibt keine App-Gruppe (das Widget läuft, zeigt aber „Öffne Schedule“).
  4.4 versucht den Schlüsselbund als Ersatz (ungeprüft); sicher gehen Impactor, AltStore oder SideStore (registrieren App-Gruppen) oder ein bezahltes Konto.
  Einstellungen › Widgets zeigt, welcher Fall vorliegt, samt technischer Details.
- Mit kostenloser Apple-ID muss die App alle 7 Tage neu geladen werden (die Daten bleiben erhalten).
