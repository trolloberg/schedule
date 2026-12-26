// Tests für 4.3: die neun Punkte aus Nicks Briefing vom 26.12.2026
// 1 Zuordnen öffnet den Blocker · 2 To-Dos sortieren · 3 Halten 2 s ersetzt 1:1 · 4 Kopie länger/kürzer · 5 „!“ statt Punkt
// 6 Heute ohne „Nur heute“ · 7 Widget-Daten · 8 Feld für neue To-Dos immer leer · 9 „Diese Woche“
const { chromium } = require('playwright');
const fs = require('fs');
const URL = 'http://localhost:8099/stundenplan/';
const SHOTS = process.env.SHOTS || '/tmp/s43/shots';
fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n, extra = '') => { if (c) pass++; else { fail++; console.log('FAIL:', n, extra); } };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  // Mittwoch, 09.12.2026, 10:20 Uhr: „Arbeit“ läuft gerade, die Uhr läuft weiter
  await ctx.clock.install({ time: new Date('2026-12-09T10:20:00+01:00') });
  const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message + '\n' + e.stack));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const cdp = await ctx.newCDPSession(p);
  const W = ms => p.waitForTimeout(ms);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  async function glide(x0, y0, x1, y1, steps = 12){ for (let i = 1; i <= steps; i++){ await touch('touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await W(16); } }
  async function drag(x0, y0, x1, y1, hold = 30, rest = 60){ await touch('touchStart', x0, y0); await W(hold); await glide(x0, y0, x1, y1); await W(rest); await touch('touchEnd'); await W(450); }
  async function press(x, y, hold){ await touch('touchStart', x, y); await W(hold); await touch('touchEnd'); await W(400); }
  const shot = n => p.screenshot({ path: `${SHOTS}/${n}.png` });
  const top = '.layer:last-of-type';
  const tap = async (sel, w = 500) => { await p.click(sel); await W(w); };
  const D = () => p.evaluate(() => JSON.parse(JSON.stringify(D)));
  const occT = (k, id) => p.evaluate(([k, id]) => { const o = findOcc(k, id); return o ? (o.skipped ? 'skip' : o.start + '-' + o.end) : null; }, [k, id]);
  const dayL = k => p.evaluate(k => occ(k).filter(o => !o.skipped).map(o => o.title + ' ' + o.start + '-' + o.end + (o.extra ? '*' : '')), k);
  const rect = (k, id) => p.evaluate(([k, id]) => { const e = blockEl(k, id); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, h: r.height }; }, [k, id]);
  const colX = k => p.evaluate(k => { const c = [...document.querySelectorAll('.wk-c')].find(c => c.dataset.d === k).getBoundingClientRect(); return c.left + c.width / 2; }, k);
  const yOf = m => p.evaluate(m => $('.wk-b', page).getBoundingClientRect().top + WK.Y(m), m);
  const show = m => p.evaluate(m => { scroller.scrollTop = 0; const y = $('.wk-b', page).getBoundingClientRect().top + WK.Y(m); scroller.scrollTop = y - 420; onScroll(); }, m);
  const closeAll = async () => { await p.evaluate(() => closeSheets()); await W(500); };
  const rows = () => p.evaluate(() => [...document.querySelectorAll('.layer:last-of-type .tdr .tdi')].map(i => i.value));
  const rowAt = v => p.evaluate(v => { const r = [...document.querySelectorAll('.layer:last-of-type .tdr')].find(x => x.querySelector('.tdi').value === v); if (!r) return null; const b = r.getBoundingClientRect(); return { x: b.left + b.width * 0.55, y: b.top + b.height / 2, h: b.height }; }, v);

  await p.addInitScript(() => { if (!localStorage.getItem('sp.data.v1')) localStorage.setItem('sp.data.v1', JSON.stringify({ v: 3, slots: [], ov: {}, chk: {}, todos: [], set: { tut: 3 } })); });
  await p.goto(URL); await W(600);
  await p.evaluate(() => loadSample()); await W(300);
  ok(await p.evaluate(() => APP_VERSION === '4.3.0' && D.v === 7 && Array.isArray(D.log) && typeof D.ord === 'object'), 'Version 4.3.0, Datenformat 7 mit log und ord');
  ok(await p.evaluate(() => today()) === '2026-12-09', 'Testuhr steht auf Mittwoch, 09.12.2026');
  const sid = t => p.evaluate(t => D.slots.find(s => s.title === t).id, t);
  const arbeit = await sid('Arbeit'), heim = await sid('Heimweg'), sport = await sid('Sport'), essen = await sid('Abendessen'), lernen = await sid('Lernen'), side = await sid('Side-Hustle'), abend = await sid('Abendroutine');
  const wk = await p.evaluate(() => weekKeys(wkStart(today())));
  const [mon, tue, wed, thu, fri, sat, sun] = wk;

  /* ---------- 5: nur „priorisieren“ (an/aus) und Deadlines ---------- */
  const mg = await p.evaluate(() => { const d = migrate({ v: 6, slots: [], ov: {}, chk: {}, set: {}, todos: [
    { id: 'a', title: 'A', prio: 3, flag: 0, created: 1 }, { id: 'b', title: 'B', prio: 0, flag: 1, created: 2 }, { id: 'c', title: 'C', prio: 1, created: 3 }, { id: 'd', title: 'D', prio: 0, created: 4 }] });
    return { v: d.v, p: d.todos.map(t => t.prio).join(''), fl: d.todos.some(t => 'flag' in t), log: Array.isArray(d.log), ord: !!d.ord }; });
  ok(mg.v === 7 && mg.p === '1110' && !mg.fl && mg.log && mg.ord, 'Migration 6 → 7: Prioritäten und Markierung werden „priorisiert“, Feld flag fällt weg', JSON.stringify(mg));

  /* ---------- 1: Zuordnen öffnet danach den Blocker ---------- */
  await tap('#tabs [data-t="prod"]', 450);
  await p.fill('#newTodo', 'Steuererklärung'); await p.press('#newTodo', 'Enter'); await W(300);
  let d = await D(); const steuer = d.todos.find(x => x.title === 'Steuererklärung');
  ok(await p.evaluate(() => document.getElementById('newTodo').value === '' && document.getElementById('newTodo').getAttribute('writingsuggestions') === 'false'), 'Eingabefeld in Productivity leer, ohne iOS-Textvorschläge');
  await tap(`[data-a="assignTodo"][data-id="${steuer.id}"]`, 650);
  ok(await p.evaluate(() => ui.tab === 'week' && !!ui.assign), 'Zuordnen öffnet die Woche');
  ok(/freie Stelle/.test(await p.locator('#edbar').innerText()), 'Hinweis nennt auch die freie Stelle für einen neuen Blocker', await p.locator('#edbar').innerText());
  await show(17 * 60); await W(200);
  await shot('v43-zuordnen');
  await tap(`.blk[data-a="asPick"][data-d="${thu}"][data-id="${lernen}"]`, 700);
  d = await D();
  ok(d.todos.find(x => x.id === steuer.id).at && d.todos.find(x => x.id === steuer.id).at.date === thu && d.todos.find(x => x.id === steuer.id).at.slot === lernen, 'To-Do liegt in „Lernen“ am Donnerstag');
  ok(await p.evaluate(() => ui.tab === 'week' && !ui.assign && stack.length === 1), 'danach ist der Blocker offen, nicht die To-Do-Übersicht');
  ok((await p.locator(`${top} .dt`).innerText()) === 'Lernen', 'offen ist „Lernen“', await p.locator(`${top} .dt`).innerText().catch(() => ''));
  ok((await rows()).includes('Steuererklärung'), 'das neue To-Do steht im Blocker');
  await shot('v43-zuordnen-blocker');
  await closeAll();

  // Freie Stelle antippen: neuer Blocker an genau dieser Uhrzeit, To-Do hinein, Blocker öffnet sich
  await tap('#tabs [data-t="prod"]', 450);
  await p.fill('#newTodo', 'Geschenke kaufen'); await p.press('#newTodo', 'Enter'); await W(300);
  d = await D(); const gesch = d.todos.find(x => x.title === 'Geschenke kaufen');
  await tap(`[data-a="assignTodo"][data-id="${gesch.id}"]`, 650);
  await show(12 * 60); await W(200);
  const sx = await colX(sun), sy = await yOf(12 * 60 + 5);
  ok(await p.evaluate(k => document.querySelector(`.wk-c[data-d="${k}"]`).dataset.a === 'asNew', sun), 'Spalten sind im Zuordnen-Modus antippbar');
  await p.mouse.click(sx, sy); await W(650);
  ok(await p.locator(`${top} [name="title"]`).count() === 1, 'Tipp auf eine freie Stelle öffnet „Neuer Blocker“');
  ok(await p.evaluate(() => $('.layer:last-of-type [name="start"]').value) === '12:00', 'Beginn ist die angetippte Uhrzeit', await p.evaluate(() => { const e = $('.layer:last-of-type [name="start"]'); return e ? e.value : null; }));
  await p.fill(`${top} [name="title"]`, 'Stadt');
  await tap(`${top} [data-a="_right"]`, 900);
  d = await D();
  const stadt = (d.ov[sun] && d.ov[sun].x || []).find(x => x.title === 'Stadt');
  ok(stadt && stadt.start === '12:00', 'neuer Blocker „Stadt“ am Sonntag ab 12:00', JSON.stringify(d.ov[sun] && d.ov[sun].x));
  ok(stadt && d.todos.find(x => x.id === gesch.id).at && d.todos.find(x => x.id === gesch.id).at.slot === stadt.id, 'das To-Do liegt im neuen Blocker');
  ok(await p.evaluate(() => stack.length === 1 && !ui.assign) && (await p.locator(`${top} .dt`).innerText()) === 'Stadt', 'der neue Blocker ist offen');
  ok((await rows()).includes('Geschenke kaufen'), 'mit dem To-Do darin');
  await closeAll();

  /* ---------- 8 + 2: im Blocker schreiben (Feld immer leer) und sortieren ---------- */
  await p.evaluate(([k, id]) => openOcc(k, id), [wed, sport]); await W(500);
  const tn = `${top} [name="tnew"]`;
  ok(await p.locator(tn).count() === 1, 'Blocker hat ein eigenes Feld für neue To-Dos');
  ok(await p.evaluate(() => { const i = $('.layer:last-of-type [name="tnew"]'); return i.value === '' && i.getAttribute('writingsuggestions') === 'false' && i.getAttribute('autocomplete') === 'off'; }), 'Feld ist leer, ohne Textvorschläge und Autovervollständigen');
  const r0 = await rows();
  for (const t of ['Hantel', 'Dehnen', 'Protein']){
    await p.fill(tn, t); await p.press(tn, 'Enter'); await W(350);
    ok(await p.evaluate(() => $('.layer:last-of-type [name="tnew"]').value) === '', `Feld nach „${t}“ wieder leer`);
  }
  ok(await p.evaluate(() => document.activeElement && document.activeElement.name === 'tnew'), 'Feld behält den Fokus für das nächste To-Do');
  let rs = await rows();
  ok(rs.slice(-3).join() === 'Hantel,Dehnen,Protein' && rs.length === r0.length + 3, 'drei To-Dos angehängt', rs.join());
  await p.fill(tn, '   '); await p.press(tn, 'Enter'); await W(250);
  ok((await rows()).length === rs.length, 'leeres Feld legt nichts an');
  await p.evaluate(() => document.activeElement.blur()); await W(200);
  // Picker (Liste-Knopf): auch dort ist das Feld leer
  await tap(`${top} [data-a="addTd"]`, 500);
  ok(await p.evaluate(() => { const i = $('.layer:last-of-type input.fi'); return !!i && i.value === '' && i.getAttribute('writingsuggestions') === 'false'; }), 'Auswahl-Feld ist leer und ohne Textvorschläge');
  await p.evaluate(() => stack[stack.length - 1].close()); await W(450);
  await shot('v43-blocker-todos');
  // Sortieren: „Protein“ gedrückt halten und ganz nach oben ziehen
  let a = await rowAt('Protein'), first = await rowAt(rs[0]);
  await touch('touchStart', a.x, a.y); await W(560);
  ok(await p.evaluate(() => !!document.querySelector('.layer:last-of-type .tdr.lift')), 'gedrückt halten hebt die Zeile an');
  await glide(a.x, a.y, a.x, first.y - 4, 14); await W(120);
  await shot('v43-sortieren');
  await touch('touchEnd'); await W(600);
  rs = await rows();
  ok(rs[0] === 'Protein', '„Protein“ steht jetzt oben', rs.join());
  d = await D();
  ok(d.ord[wed] && Array.isArray(d.ord[wed][sport]) && d.ord[wed][sport][0] === 't:' + d.todos.find(x => x.title === 'Protein').id, 'Reihenfolge gespeichert (pro Termin)', JSON.stringify(d.ord));
  ok(!d.todos.some(x => x.title === 'Protein' && x.done) && !(await p.locator(`${top} .tdr.ed`).count()), 'Loslassen hakt nichts ab und öffnet kein Feld');
  // Kurz antippen bearbeitet den Text weiterhin
  a = await rowAt('Dehnen');
  await p.mouse.click(a.x, a.y); await W(250);
  ok(await p.evaluate(() => document.activeElement && document.activeElement.value === 'Dehnen'), 'kurz antippen bearbeitet den Text');
  await p.evaluate(() => document.activeElement.blur()); await W(200);
  // Ein wiederkehrendes To-Do nach unten ziehen
  rs = await rows(); a = await rowAt(rs[1]); const last = await rowAt(rs[rs.length - 1]);
  await touch('touchStart', a.x, a.y); await W(560); await glide(a.x, a.y, a.x, last.y + 6, 14); await W(100); await touch('touchEnd'); await W(600);
  const rs2 = await rows();
  ok(rs2[rs2.length - 1] === rs[1] && rs2.length === rs.length, 'auch wiederkehrende To-Dos lassen sich verschieben', rs.join() + ' -> ' + rs2.join());
  // Reihenfolge gilt nur für diesen Termin
  await closeAll();
  ok(await p.evaluate(([k, id]) => todoItems(findOcc(k, id)).map(x => x.title).join(), [fri, sport]) !== rs2.join(), 'andere Termine behalten ihre Reihenfolge');
  // Neu hinzugefügt nach dem Sortieren: kommt ans Ende
  await p.evaluate(([k, id]) => openOcc(k, id), [wed, sport]); await W(450);
  await p.fill(tn, 'Wasser'); await p.press(tn, 'Enter'); await W(350);
  rs = await rows(); ok(rs[rs.length - 1] === 'Wasser' && rs[0] === 'Protein', 'neues To-Do nach dem Sortieren hinten, Reihenfolge bleibt', rs.join());
  await closeAll();

  // Heute: To-Dos des laufenden Blockers per Halten und Ziehen sortieren
  await p.evaluate(([k, id]) => { for (const t of ['Mails', 'Bericht', 'Meeting']) D.todos.push(newTodo(t, { date: k, slot: id })); save(); }, [wed, arbeit]);
  await tap('#tabs [data-t="day"]', 600);
  const fl = () => p.evaluate(() => [...document.querySelectorAll('.fsort .srt .tx')].map(x => x.textContent));
  let f0 = await fl();
  ok(f0.join() === 'Mails,Bericht,Meeting', 'Heute zeigt die To-Dos von „Arbeit“', f0.join());
  const fr = t => p.evaluate(t => { const e = [...document.querySelectorAll('.fsort .srt')].find(x => x.querySelector('.tx').textContent === t); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, t);
  a = await fr('Meeting'); first = await fr('Mails');
  await touch('touchStart', a.x, a.y); await W(560); await glide(a.x, a.y, a.x, first.y - 4, 12); await W(100); await touch('touchEnd'); await W(600);
  f0 = await fl();
  ok(f0.join() === 'Meeting,Mails,Bericht', 'Heute: „Meeting“ nach oben gezogen', f0.join());
  ok(!(await D()).todos.some(x => x.title === 'Meeting' && x.done), 'Heute: Loslassen hakt nichts ab');
  await shot('v43-heute');

  /* ---------- 6: Heute zeigt nicht mehr, ob ein Blocker einmalig oder regelmäßig ist ---------- */
  await p.evaluate(k => { ensureOv(k).x.push({ id: 'xtra1', title: 'Arzt', desc: '', start: '16:45', end: '17:00', color: 'red', icon: 'time' }); save(); }, wed);
  await p.evaluate(([k, id]) => { ensureOs(k, id).e = { start: '22:05' }; save(); }, [wed, abend]);
  await tap('[data-a="dayAll"]', 500);
  const tl = await p.evaluate(() => page.innerText), tags = await p.locator('.tlb .tag').count();
  ok(/Arzt/.test(tl) && !/Nur heute|Heute geändert|Fällt heute aus|Nur an diesem Tag/.test(tl) && !tags, 'Ganzer Tag: kein „Nur heute“ oder „Heute geändert“ unter den Blockern', tl.slice(0, 300));
  await shot('v43-ganzer-tag');
  await tap('[data-a="dayFocus"]', 400).catch(() => {});
  await p.evaluate(() => dayMode(false)); await W(300);

  /* ---------- 5: „!“ statt Punkt, keine anderen Markierungen in der Woche ---------- */
  await p.evaluate(([k, id]) => { const t = newTodo('Unterlagen', { date: k, slot: id }); t.prio = 1; D.todos.push(t); const t2 = newTodo('Abgabe', null); t2.due = k; t2.dueT = '20:00'; D.todos.push(t2); save(); }, [tue, essen]);
  await p.evaluate(([k, id]) => { D.todos.push(newTodo('Bücher', { date: k, slot: id })); save(); }, [tue, lernen]);
  await tap('#tabs [data-t="week"]', 600);
  await show(19 * 60); await W(200);
  const cls = (k, id) => p.evaluate(([k, id]) => { const e = blockEl(k, id); return e ? [e.classList.contains('td'), e.classList.contains('tdx')] : null; }, [k, id]);
  ok((await cls(tue, essen)).join() === 'false,true', 'Blocker mit priorisiertem To-Do: „!“ statt Punkt', JSON.stringify(await cls(tue, essen)));
  ok((await cls(tue, lernen)).join() === 'true,false', 'Blocker mit normalem To-Do: Punkt', JSON.stringify(await cls(tue, lernen)));
  ok((await cls(thu, lernen)).join() === 'true,false', 'Blocker mit „Steuererklärung“ (ohne Deadline): Punkt');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.blk.tdx'), '::after').content) === '"!"', '„!“ wird gezeichnet');
  ok(await p.locator('.dlm, .dlf, .hdf, .blk.dlb, .flg').count() === 0, 'keine Fahnen oder Deadline-Marken in der Woche');
  // Deadline-To-Do im Blocker: auch „!“
  await p.evaluate(([k, id]) => { const t = D.todos.find(x => x.title === 'Abgabe'); t.at = { date: k, slot: id }; save(); refreshAll(); }, [thu, abend]); await W(300);
  ok((await cls(thu, abend)).join() === 'false,true', 'Blocker mit To-Do, das eine Deadline hat: „!“');
  await shot('v43-woche-markierung');
  // Productivity: keine roten Texte, Restzeit + „!“
  await tap('#tabs [data-t="prod"]', 500);
  const red = await p.evaluate(() => [...page.querySelectorAll('*')].filter(e => { const c = getComputedStyle(e).color; return /rgb\((2[0-5]\d|1[6-9]\d), (\d|[1-5]\d), (\d|[1-5]\d)\)/.test(c) && e.textContent.trim() && !e.children.length; }).map(e => e.textContent.trim()).slice(0, 5));
  ok(!red.length, 'keine roten Texte in Productivity', red.join(' | '));
  ok(await p.locator('.topc.soon, .topc.late, .cs.soon, .cell.fgd, .flg, .prio.p1, .prio.p3').count() === 0, 'keine Dringlichkeits-Klassen');
  ok(await p.locator('[data-a="ntFlag"]').count() === 0 && /Priorisieren/.test(await p.locator('[data-a="ntPrio"]').innerText()), 'beim Anlegen nur „Priorisieren“ und Deadline');
  // Menü eines To-Dos: Priorisieren an/aus statt Stufen
  await p.evaluate(([k, id]) => openOcc(k, id), [tue, lernen]); await W(450);
  await tap(`${top} [data-a="tmore"]`, 450);
  const mt = await p.locator(`${top}`).innerText();
  ok(/Priorisieren/.test(mt) && !/Hoch|Mittel|Niedrig|Markieren/.test(mt), 'Menü: „Priorisieren“ ohne Stufen und ohne Markieren', mt.replace(/\n/g, ' | '));
  await p.click(`${top} button:has-text("Priorisieren")`); await W(450);
  ok((await D()).todos.find(x => x.title === 'Bücher').prio === 1, '„Priorisieren“ setzt prio 1');
  await closeAll();
  // Widget-Daten (7): „!“ statt Fahne
  const wd = await p.evaluate(() => widgetData());
  ok(JSON.stringify(wd).indexOf('"f":1') < 0, 'Widget-Daten ohne Fahnen');
  const tdA = wd.days[0].td.filter(x => x.b === 'Arbeit').map(x => x.t).join();
  ok(tdA === 'Meeting,Mails,Bericht', 'Widget übernimmt die eigene Reihenfolge der To-Dos', tdA);
  ok(wd.days[1].b.some(x => x.t === 'Lernen' && x.dl === 0) && wd.days[1].b.some(x => x.t === 'Abendroutine' && x.dl === 1), 'Widget: „!“ nur bei To-Do mit Deadline oder Priorität, sonst nicht', JSON.stringify(wd.days[1].b.map(x => x.t + x.dl)));
  // Selbstdiagnose in den Einstellungen (7): Widgets liegen auf dem Home-Bildschirm, iOS hat sie aber nie gestartet
  const wst = await p.evaluate(() => {
    const out = [];
    for (const r of [{ ok: true, ext: true, group: 'g', seen: 0, placed: 2 }, { ok: true, ext: true, group: 'g', seen: Date.now() - 60000, placed: 2 }, { ok: false, why: 'group', ext: true }, { ok: false, why: 'group', ext: false }]){
      window.__nativeWidget(r); const h = SUB.widgets().body; out.push({ l: widgetLabel(), h: h.replace(/<[^>]+>/g, ' ') });
    }
    return out;
  });
  ok(wst[0].l === 'Startet nicht' && /iOS startet die Widgets nicht/.test(wst[0].h) && /graue Kästen/.test(wst[0].h) && /AltStore oder SideStore/.test(wst[0].h) && /Backup/.test(wst[0].h), 'Einstellungen erkennen: iOS startet das Widget nicht (graue Kästen) und nennen die Abhilfe', wst[0].h.slice(0, 300));
  ok(wst[1].l === 'Verbunden' && /Zuletzt gezeichnet: Heute, 1\d:\d\d/.test(wst[1].h) && !/AltStore/.test(wst[1].h), 'Einstellungen: Verbunden mit Zeitpunkt der letzten Zeichnung', wst[1].h.slice(0, 300));
  ok(wst[2].l === 'Keine Verbindung' && /AltStore oder SideStore/.test(wst[2].h), 'Einstellungen: ohne App-Gruppe mit Abhilfe');
  ok(wst[3].l === 'Nicht enthalten' && !/AltStore/.test(wst[3].h), 'Einstellungen: Fassung ohne Widgets ohne AltStore-Hinweis');

  /* ---------- 3: 2 Sekunden über einem Blocker halten ersetzt ihn 1:1 ---------- */
  await tap('#tabs [data-t="week"]', 600);
  await p.click('[data-a="edStart"]'); await W(400);
  await show(17 * 60 + 30); await W(200);
  await p.evaluate(([k, id]) => { ED.sel = { k, id }; render(); }, [mon, heim]); await W(200);
  let r = await rect(mon, heim), tgt = await rect(mon, essen);
  let gx = r.x + 6, off = Math.round(r.h / 2);
  await touch('touchStart', gx, r.top + off); await W(40);
  await glide(gx, r.top + off, tgt.x + 4, tgt.y, 14);
  await W(900);
  ok(await p.locator('.ghost.snap').count() === 0, 'vor Ablauf der 2 Sekunden rastet nichts ein');
  await W(1500);
  ok(await p.locator('.ghost.snap').count() === 1, 'nach 2 Sekunden rastet die Kopie auf „Abendessen“ ein');
  ok(/ersetzt „Abendessen“ · 18:45\s*–\s*19:30/.test(await p.evaluate(() => { const b = document.querySelector('.tbub'); return b ? b.innerText : ''; })), 'Blase: „ersetzt „Abendessen“ · 18:45–19:30“', await p.evaluate(() => { const b = document.querySelector('.tbub'); return b ? b.innerText : ''; }));
  ok(await p.evaluate(([k, id]) => { const e = blockEl(k, id); return e && e.classList.contains('cov'); }, [mon, essen]), 'Vorschau zeigt „Abendessen“ als ersetzt');
  await shot('v43-ersetzen');
  await touch('touchEnd'); await W(600);
  ok(await occT(mon, heim) === '18:45-19:30', 'Heimweg hat genau die Zeit von „Abendessen“', await occT(mon, heim));
  ok(await occT(mon, essen) === 'skip' || await occT(mon, essen) === null, '„Abendessen“ ist am Montag weg', await occT(mon, essen));
  ok(await occT(tue, essen) === '18:45-19:30', 'Dienstag bleibt unverändert');
  ok(/ersetzt „Abendessen“/.test(await p.evaluate(() => $('#toast').innerText)), 'Meldung nennt den ersetzten Blocker', await p.evaluate(() => $('#toast').innerText));
  const dl1 = await dayL(mon);
  ok(!dl1.some(x => /^Heimweg 16:00/.test(x)) && dl1.includes('Sport 17:00-18:30'), 'alte Zeit ist frei, Nachbarn unberührt', dl1.join(' | '));
  // Bewegung löst das Einrasten wieder
  await p.evaluate(([k, id]) => { ED.sel = { k, id }; render(); }, [tue, heim]); await W(200);
  r = await rect(tue, heim); tgt = await rect(tue, lernen);
  gx = r.x + 6; off = Math.round(r.h / 2);
  await touch('touchStart', gx, r.top + off); await W(40);
  await glide(gx, r.top + off, tgt.x + 4, tgt.y, 12); await W(2300);
  ok(await p.locator('.ghost.snap').count() === 1, 'eingerastet auf „Lernen“');
  await glide(tgt.x + 4, tgt.y, tgt.x + 4, tgt.y + 60, 6); await W(200);
  ok(await p.locator('.ghost.snap').count() === 0, 'weiterziehen löst das Einrasten');
  await touch('touchEnd'); await W(600);
  ok(await occT(tue, lernen) !== '19:30-21:00' || (await occT(tue, heim)) !== '19:30-21:00', 'ohne Einrasten keine 1:1-Übernahme');
  await p.click('[data-a="edUndo"]'); await W(400);
  ok(await occT(tue, heim) === '16:00-16:30' && await occT(tue, lernen) === '19:30-21:00', 'Rückgängig stellt Dienstag wieder her', await occT(tue, heim) + ' ' + await occT(tue, lernen));

  /* ---------- 4 + 3: Kopie länger/kürzer ziehen, dann 1:1 über einem Blocker ablegen ---------- */
  await p.evaluate(([k, id]) => { ED.sel = { k, id }; render(); }, [wed, sport]); await W(200);
  r = await rect(wed, sport);
  await press(r.x, r.y, 750);
  await p.click('.layer.pl button:has-text("Duplizieren")'); await W(500);
  ok(await p.locator('.ghost.pend .hdl').count() === 2, 'Kopie hat Griffe oben und unten');
  const gr = () => p.evaluate(() => { const g = document.querySelector('.ghost.pend'); const r = g.getBoundingClientRect(), hb = g.querySelector('.hdl.bot').getBoundingClientRect(), ht = g.querySelector('.hdl.top').getBoundingClientRect(); return { x: r.left + r.width / 2, top: r.top, h: r.height, bx: hb.left + hb.width / 2, by: hb.top + hb.height / 2, tx: ht.left + ht.width / 2, ty: ht.top + ht.height / 2 }; });
  let g0 = await gr();
  const ppm = await p.evaluate(() => PPM);
  await drag(g0.bx, g0.by, g0.bx, g0.by - 30 * ppm, 40, 80);
  g0 = await gr();
  ok(await p.evaluate(() => ED.dup && ED.dup.s === 17 * 60 && ED.dup.e === 18 * 60), 'unterer Griff: Kopie 17:00–18:00', await p.evaluate(() => JSON.stringify(ED.dup)));
  ok(await occT(wed, sport) === '17:00-18:30', 'Original bleibt 17:00–18:30', await occT(wed, sport));
  ok(Math.abs(g0.h - (60 * ppm - 2)) < 3, 'Kopie ist sichtbar kürzer', g0.h);
  await drag(g0.tx, g0.ty, g0.tx, g0.ty + 15 * ppm, 40, 80);
  ok(await p.evaluate(() => ED.dup && ED.dup.s === 17 * 60 + 15 && ED.dup.e === 18 * 60), 'oberer Griff: Kopie 17:15–18:00', await p.evaluate(() => JSON.stringify(ED.dup)));
  await drag((await gr()).bx, (await gr()).by, (await gr()).bx, (await gr()).by + 45 * ppm, 40, 80);
  ok(await p.evaluate(() => ED.dup && ED.dup.e === 18 * 60 + 45), 'Kopie wieder länger: bis 18:45', await p.evaluate(() => JSON.stringify(ED.dup)));
  ok(await occT(wed, sport) === '17:00-18:30' && await occT(wed, essen) === '18:45-19:30', 'Original und Nachbarn unverändert');
  await shot('v43-kopie-griffe');
  // Kopie auf Donnerstag 17:30 ziehen: behält ihre neue Länge (1:30)
  g0 = await gr();
  const tx = await colX(thu), ty = await yOf(17 * 60 + 30);
  await drag(g0.x, g0.top + 14, tx, ty + 14 - 6, 40, 80);
  let tl4 = await dayL(thu);
  ok(tl4.includes('Sport 17:30-19:00*'), 'Kopie mit neuer Länge am Donnerstag abgelegt', tl4.join(' | '));
  ok(await occT(wed, sport) === '17:00-18:30', 'Original am Mittwoch unverändert');
  // Kopie per Halten auf „Side-Hustle“ (Freitag hat keinen, Montag schon): 1:1 ersetzen
  await p.evaluate(([k, id]) => { ED.sel = { k, id }; render(); }, [wed, sport]); await W(200);
  r = await rect(wed, sport);
  await press(r.x, r.y, 750);
  await p.click('.layer.pl button:has-text("Duplizieren")'); await W(500);
  g0 = await gr();
  await show(20 * 60); await W(200);
  g0 = await gr(); tgt = await rect(mon, side);
  await touch('touchStart', g0.x, g0.top + 14); await W(40);
  await glide(g0.x, g0.top + 14, tgt.x + 4, tgt.y, 14); await W(2400);
  ok(await p.locator('.ghost.snap').count() === 1, 'Kopie rastet auf „Side-Hustle“ ein');
  await touch('touchEnd'); await W(600);
  const ml = await dayL(mon);
  ok(ml.includes('Sport 19:30-21:00*') && !ml.some(x => /^Side-Hustle/.test(x)), 'Kopie übernimmt 1:1 die Zeit von „Side-Hustle“', ml.join(' | '));
  ok(await occT(wed, sport) === '17:00-18:30' && await occT(wed, side) === '19:30-21:00', 'Mittwoch bleibt unverändert');
  await p.click('[data-a="edDone"]').catch(() => p.evaluate(() => edExit(true))); await W(500);

  /* ---------- 9: „Diese Woche“ ---------- */
  await tap('#tabs [data-t="prod"]', 500);
  // Ein To-Do erledigen, damit es unter „Erledigt“ steht
  await p.evaluate(() => doneTodo(D.todos.find(x => x.title === 'Mails').id)); await W(600);
  d = await D();
  ok(d.log.some(x => x.t === 'Mails' && x.b === 'Arbeit'), 'Erledigtes steht im Protokoll (mit Blocker)', JSON.stringify(d.log).slice(0, 300));
  ok(await p.locator('.kpi[data-a="weekSheet"]').count() === 1, '„Diese Woche“ ist antippbar');
  await tap('.kpi[data-a="weekSheet"]', 600);
  ok((await p.locator(`${top} .sht`).innerText()) === 'Diese Woche', 'Übersicht „Diese Woche“ öffnet sich');
  const wsec = () => p.evaluate(() => { const S = document.querySelector('.layer:last-of-type .sb'); return { gh: [...S.querySelectorAll('.gh')].map(x => x.textContent), open: [...S.querySelectorAll('[data-a="wOpen"] .ct')].map(x => x.textContent.replace(/^!/, '')), done: [...S.querySelectorAll('.wdn .ct')].map(x => x.textContent), sum: S.querySelector('.wss').textContent }; });
  const ws = await wsec();
  ok(ws.gh.some(x => /^Offen/.test(x)) && ws.gh.some(x => /^Erledigt/.test(x)), 'Abschnitte „Offen“ und „Erledigt“', ws.gh.join(' | '));
  ok(ws.done.includes('Mails') && !ws.open.includes('Mails'), '„Mails“ steht unter „Erledigt“', ws.done.join());
  ok(['Bericht', 'Steuererklärung', 'Geschenke kaufen', 'Hantel', 'Unterlagen'].every(x => ws.open.includes(x)), 'offene To-Dos der Woche (auch verpasste) stehen unter „Offen“', ws.open.join());
  ok(ws.gh.some(x => /^Gestern · verpasst/.test(x)) && ws.gh.some(x => /^Heute/.test(x)) && ws.gh.some(x => /^Morgen/.test(x)) && ws.gh.some(x => /^Sonntag/.test(x)), 'offene sind nach Tag geordnet, vergangene als „verpasst“', ws.gh.join(' | '));
  ok(/1 erledigt, \d+ offen/.test(ws.sum), 'Kopf zählt erledigt und offen', ws.sum);
  const kpi0 = await p.evaluate(() => weekCount());
  await shot('v43-diese-woche');
  // Abhaken in der Übersicht
  const bericht = await p.evaluate(() => D.todos.find(x => x.title === 'Bericht').id);
  await tap(`${top} [data-a="wDone"][data-id="${bericht}"]`, 800);
  const kpi1 = await p.evaluate(() => weekCount());
  ok(kpi1.done === kpi0.done + 1 && kpi1.open === kpi0.open - 1, 'abhaken in der Übersicht zählt um', JSON.stringify([kpi0, kpi1]));
  const ws2 = await wsec();
  ok(ws2.done.includes('Bericht') && !ws2.open.includes('Bericht'), '„Bericht“ wandert unter „Erledigt“', JSON.stringify(ws2.done));
  // Antippen öffnet den Blocker
  await tap(`${top} [data-a="wOpen"][data-id="${steuer.id}"]`, 600);
  ok((await p.locator(`${top} .dt`).innerText()) === 'Lernen', 'Antippen öffnet den Blocker mit dem To-Do');
  await closeAll();
  // Neustart: Protokoll bleibt
  await p.reload(); await W(800);
  ok((await D()).log.filter(x => x.t === 'Mails' || x.t === 'Bericht').length === 2, 'Protokoll übersteht einen Neustart');
  // Wiederkehrendes To-Do abhaken und wieder lösen: Protokoll folgt
  const rtc = await p.evaluate(([k, id]) => { const o = findOcc(k, id), r = o.rt[0]; checkRt(k, id, r.id, true); const n1 = D.log.length; checkRt(k, id, r.id, false); return [n1, D.log.length]; }, [wed, sport]);
  ok(rtc[0] === rtc[1] + 1, 'wiederkehrendes To-Do: abhaken schreibt ins Protokoll, lösen nimmt es wieder heraus', JSON.stringify(rtc));

  /* ---------- Bildschirmgrößen und Fehler ---------- */
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nichts ragt seitlich heraus');
  ok(!errs.length, 'keine Fehler im Browser', errs.join('\n').slice(0, 800));
  console.log(`pass ${pass} fail ${fail}`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
