// Tests für 4.4: Feedback vom 27.12.2026
// 1 Änderungen an der Master-Woche gelten ab heute (Verlauf, vergangene Wochen bleiben)
// 2 Uhrzeit einer Deadline: das Feld wird beim Einstellen nicht neu gezeichnet
// 3 Widgets: Ersatzweg über den Schlüsselbund, Diagnose mit technischen Details
const { chromium } = require('playwright');
const fs = require('fs');
const URL = 'http://localhost:8099/stundenplan/';
const SHOTS = process.env.SHOTS || '/tmp/s44/shots';
fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const ok = (c, n, extra = '') => { if (c) pass++; else { fail++; console.log('FAIL:', n, extra); } };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  // Mittwoch, 09.12.2026, 10:20 Uhr
  await ctx.clock.install({ time: new Date('2026-12-09T10:20:00+01:00') });
  const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message + '\n' + e.stack));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const W = ms => p.waitForTimeout(ms);
  const shot = n => p.screenshot({ path: `${SHOTS}/${n}.png` });
  const top = '.layer:last-of-type';
  const tap = async (sel, w = 500) => { await p.click(sel); await W(w); };
  const occT = (k, id) => p.evaluate(([k, id]) => { const o = findOcc(k, id); return o ? (o.skipped ? 'skip' : o.start + '-' + o.end) : null; }, [k, id]);
  const occRt = (k, id) => p.evaluate(([k, id]) => { const o = findOcc(k, id); return o ? (o.rt || []).map(r => r.title).join('|') : null; }, [k, id]);
  const titles = k => p.evaluate(k => occ(k).filter(o => !o.skipped).map(o => o.title), k);
  const closeAll = async () => { await p.evaluate(() => closeSheets()); await W(500); };
  const sid = t => p.evaluate(t => D.slots.find(s => s.title === t).id, t);
  const setVal = (sel, v) => p.evaluate(([sel, v]) => { const e = document.querySelector(sel); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
  const MON = '2026-12-07', TUE = '2026-12-08', WED = '2026-12-09', THU = '2026-12-10', FRI = '2026-12-11', NMON = '2026-12-14';

  await p.addInitScript(() => { if (!localStorage.getItem('sp.data.v1')) localStorage.setItem('sp.data.v1', JSON.stringify({ v: 3, slots: [], ov: {}, chk: {}, todos: [], set: { tut: 3 } })); });
  await p.goto(URL); await W(600);
  ok(await p.evaluate(() => APP_VERSION === '4.4.0' && D.v === 8 && Array.isArray(D.mh)), 'Version 4.4.0, Datenformat 8 mit Verlauf der Master-Woche');
  await p.evaluate(() => loadSample()); await W(300);
  ok(await p.evaluate(() => D.mh.length) === 0, 'Erste Einrichtung (leere Master-Woche) legt keinen Verlauf an');

  console.log('step 1');
  /* ---------- 1. Master-Woche: Änderungen gelten ab heute ---------- */
  const sport = await sid('Sport'), lernen = await sid('Lernen');
  ok(await occT(MON, sport) === '17:00-18:30' && await occT(FRI, sport) === '17:00-18:30', 'vorher: Sport Mo und Fr 17:00-18:30');
  // To-Do an einem vergangenen Lernen-Termin (Dienstag) und an einem kommenden (Donnerstag)
  await p.evaluate(([t, th, id]) => { D.todos.push(newTodo('Vokabeln Di', { date: t, slot: id })); D.todos.push(newTodo('Vokabeln Do', { date: th, slot: id })); save(); }, [TUE, THU, lernen]);

  // Master-Blocker „Sport“ über die Einstellungen bearbeiten: 18:00-19:30 statt 17:00-18:30
  await p.click('#tabs [data-t="set"]'); await W(400);
  await tap('[data-a="go"][data-p="master"]', 600);
  await shot('01-master-woche');
  await p.evaluate(id => slotEditor({ mode: 'tpl', slotId: id }), sport); await W(600);
  await setVal(`${top} [name=start]`, '18:00'); await setVal(`${top} [name=end]`, '19:30');
  await tap(`${top} [data-a="_right"]`, 700);
  let d = await p.evaluate(() => ({ mh: D.mh.map(h => ({ u: h.u, n: h.s.length, sp: (h.s.find(s => s.title === 'Sport') || {}).start })), sp: D.slots.find(s => s.title === 'Sport').start }));
  ok(d.sp === '18:00', 'Master-Woche hat die neue Zeit', JSON.stringify(d));
  ok(d.mh.length === 1 && d.mh[0].u === TUE && d.mh[0].n === 11 && d.mh[0].sp === '17:00', 'alter Stand gemerkt, gilt bis gestern', JSON.stringify(d.mh));
  ok(await occT(MON, sport) === '17:00-18:30', 'vergangener Montag bleibt 17:00-18:30', await occT(MON, sport));
  ok(await occT(WED, sport) === '18:00-19:30', 'heute (Mittwoch) gilt schon die Änderung', await occT(WED, sport));
  ok(await occT(FRI, sport) === '18:00-19:30' && await occT(NMON, sport) === '18:00-19:30', 'Freitag und nächste Woche geändert');
  const lastWeek = await p.evaluate(() => occ('2026-11-30').find(o => o.title === 'Sport'));
  ok(lastWeek && lastWeek.start === '17:00', 'Woche davor bleibt auch, wie sie war');

  // Zweite Änderung am selben Tag: kein zweiter Eintrag, der Stand bis gestern bleibt
  await p.evaluate(id => slotEditor({ mode: 'tpl', slotId: id }), sport); await W(600);
  await setVal(`${top} [name=start]`, '18:15'); await setVal(`${top} [name=end]`, '19:45');
  await tap(`${top} [data-a="_right"]`, 700);
  d = await p.evaluate(() => D.mh.map(h => h.u + ':' + h.s.find(s => s.title === 'Sport').start));
  ok(d.length === 1 && d[0] === `${TUE}:17:00`, 'zweite Änderung am selben Tag: Verlauf unverändert', JSON.stringify(d));
  ok(await occT(MON, sport) === '17:00-18:30' && await occT(WED, sport) === '18:15-19:45', 'Montag alt, heute neueste Zeit');

  // Wochentage ändern: Sport nur noch Di/Do. Montag (vergangen) behält Sport, Freitag verliert ihn.
  await p.evaluate(id => { const s = slotById(id); s.days = [2, 4]; save(); }, sport);
  ok((await titles(MON)).includes('Sport') && !(await titles(FRI)).includes('Sport') && (await titles(THU)).includes('Sport'), 'neue Wochentage gelten ab heute, Montag behält Sport');
  ok(!(await titles(TUE)).includes('Sport'), 'vergangener Dienstag bekommt den neuen Tag nicht');

  // Wiederkehrendes To-Do „bei jedem Termin“ ergänzen: nur ab heute
  await p.evaluate(id => { slotById(id).rt.push({ id: uid(), title: 'Handtuch' }); save(); }, sport);
  ok(!(await occRt(MON, sport)).includes('Handtuch') && (await occRt(THU, sport)).includes('Handtuch'), 'neues wiederkehrendes To-Do erst ab heute');

  // Master-Blocker löschen (mit Rückgängig): vergangene Tage behalten ihn samt To-Do, ab heute ist er weg
  await closeAll();
  await p.evaluate(id => slotEditor({ mode: 'tpl', slotId: id }), lernen); await W(600);
  await tap(`${top} [data-a="del"]`, 700);
  ok(!(await p.evaluate(id => !!slotById(id), lernen)), 'Lernen aus der Master-Woche gelöscht');
  ok((await titles(TUE)).includes('Lernen') && !(await titles(THU)).includes('Lernen'), 'Dienstag (vergangen) behält Lernen, Donnerstag nicht');
  d = await p.evaluate(() => D.todos.map(t => t.title + '=' + (t.at ? t.at.date : '-')).join(','));
  ok(/Vokabeln Di=2026-12-08/.test(d) && /Vokabeln Do=-/.test(d), 'To-Do am vergangenen Termin bleibt dort, das kommende wird gelöst', d);
  await p.evaluate(() => { const b = document.querySelector('#toast button'); if (b) b.click(); }); await W(500);
  ok(await p.evaluate(id => !!slotById(id), lernen) && (await titles(THU)).includes('Lernen'), 'Rückgängig holt Lernen zurück');
  d = await p.evaluate(() => D.mh.length + '|' + D.todos.map(t => t.title + '=' + (t.at ? t.at.date : '-')).join(','));
  ok(d.startsWith('1|') && /Vokabeln Do=2026-12-10/.test(d), 'nach Rückgängig: Verlauf und Zuordnung wie vorher', d);
  await p.evaluate(() => { D.set.snap = D.set.snap; save(); });
  ok(await p.evaluate(() => D.mh.length) === 1, 'Speichern nach Rückgängig legt keinen falschen Verlauf an');

  // Einen vergangenen Tag einzeln bearbeiten: die Abweichung bezieht sich auf den damaligen Stand
  await p.evaluate(([k, id]) => slotEditor({ mode: 'occ', date: k, id }), [MON, sport]); await W(600);
  ok(await p.locator(`${top} .seg button`).count() === 2, 'vergangener Tag: Auswahl nur dieser Tag / jede Woche');
  await setVal(`${top} [name=start]`, '16:30');
  await tap(`${top} [data-a="_right"]`, 700);
  d = await p.evaluate(k => JSON.stringify(D.ov[k]), MON);
  ok(await occT(MON, sport) === '16:30-18:30', 'Montag einzeln: 16:30 bis zum damaligen Ende 18:30', await occT(MON, sport) + ' ' + d);
  ok(/"start":"16:30"/.test(d) && !/"end"/.test(d), 'gespeichert wird nur die Abweichung vom damaligen Stand', d);

  console.log('step 1b');
  // Neuer Tag: nächste Änderung legt einen zweiten Stand an (bis Mittwoch)
  await ctx.clock.setSystemTime(new Date('2026-12-10T10:20:00+01:00')); await p.evaluate(() => OCC.clear()); await W(300);
  ok(await p.evaluate(() => today()) === THU, 'Uhr steht auf Donnerstag');
  await p.evaluate(id => { slotById(id).start = '07:00'; save(); }, await sid('Arbeit'));
  d = await p.evaluate(() => D.mh.map(h => h.u));
  ok(d.length === 2 && d[0] === TUE && d[1] === WED, 'zweiter Stand gilt bis Mittwoch', JSON.stringify(d));
  const arb = await sid('Arbeit');
  ok(await occT(MON, arb) === '07:30-16:00' && await occT(WED, arb) === '07:30-16:00' && await occT(THU, arb) === '07:00-16:00', 'Arbeit: Mo und Mi alt, ab Do neu');
  ok(await occT(WED, sport) === null && await occT(THU, sport) === '18:15-19:45' && await occT(MON, sport) === '16:30-18:30', 'Mittwoch behält den Stand vom Ende des Mittwochs (Sport schon Di/Do), Montag seinen', [await occT(WED, sport), await occT(THU, sport)].join(' '));

  console.log('step 1c');
  // Neu laden: alles bleibt (Verlauf und Abweichungen für Blocker, die es nur noch im Verlauf gibt)
  await p.evaluate(id => { slotEditor({ mode: 'tpl', slotId: id }); }, lernen); await W(600);
  await tap(`${top} [data-a="del"]`, 700);
  await p.evaluate(k => { const id = D.mh[0].s.find(s => s.title === 'Lernen').id; ensureOs(k, id).skip = 1; save(); }, TUE);
  await p.reload(); await W(800);
  ok((await titles(MON)).includes('Sport') && await occT(MON, sport) === '16:30-18:30', 'nach Neustart: Montag unverändert');
  ok(await p.evaluate(() => D.mh.length) === 2 && !(await titles(TUE)).includes('Lernen') && (await p.evaluate(k => occ(k).some(o => o.title === 'Lernen' && o.skipped), TUE)), 'nach Neustart: Ausfall eines nur noch früheren Blockers bleibt erhalten');
  ok(!(await titles(THU)).includes('Lernen'), 'nach Neustart: gelöschter Blocker ab heute weg');
  // Woche zeichnen: vergangene Woche alt, kommende neu
  await p.click('#tabs [data-t="week"]'); await W(500);
  await p.evaluate(() => { scroller.scrollTop = 0; const y = $('.wk-b', page).getBoundingClientRect().top + WK.Y(15 * 60); scroller.scrollTop = y - 300; onScroll(); }); await W(300);
  await shot('02-woche-mit-verlauf');
  ok(await p.evaluate(([k, id]) => !!blockEl(k, id), [MON, sport]) && !(await p.evaluate(([k, id]) => !!blockEl(k, id), [FRI, sport])), 'Woche: Sport am Montag gezeichnet, am Freitag nicht mehr');
  // Migration: v7-Daten ohne Verlauf bekommen einen leeren Verlauf
  const mg = await p.evaluate(() => { const o = migrate({ v: 7, slots: [{ id: 'a', title: 'A', start: '08:00', end: '09:00', days: [1] }], ov: { '2026-12-01': { s: { a: { skip: 1 }, zz: { skip: 1 } }, x: [] } } }); return { v: o.v, mh: o.mh.length, ov: Object.keys(o.ov['2026-12-01'].s).join(',') }; });
  ok(mg.v === 8 && mg.mh === 0 && mg.ov === 'a', 'Migration 7 → 8: leerer Verlauf, unbekannte Blocker fallen weg', JSON.stringify(mg));
  const mg2 = await p.evaluate(() => { const o = migrate({ v: 8, slots: [], mh: [{ u: '2026-12-02', s: [{ id: 'z', title: 'Z', start: '08:00', end: '09:00', days: [2] }] }, { u: 'kaputt', s: [] }, { u: '2026-12-01', s: [] }], ov: { '2026-12-01': { s: { z: { skip: 1 } }, x: [] } } }); return o.mh.map(h => h.u).join(',') + '|' + Object.keys(o.ov['2026-12-01'].s).join(','); });
  ok(mg2 === '2026-12-01,2026-12-02|z', 'Migration: Verlauf sortiert und geprüft, Abweichungen früherer Blocker bleiben', mg2);

  console.log('step 2');
  /* ---------- 2. Deadline mit Uhrzeit ---------- */
  await closeAll();
  const tid = await p.evaluate(() => { const t = newTodo('Bericht abgeben'); D.todos.push(t); save(); return t.id; });
  await p.evaluate(id => todoSheet(id), tid); await W(600);
  ok(await p.locator(`${top} #tdTime`).isHidden(), 'ohne Deadline: keine Zeile für die Uhrzeit');
  await p.evaluate(() => { document.querySelector('.layer:last-of-type [name=due]').__mark = 1; document.querySelector('.layer:last-of-type [name=dueT]').__mark = 1; });
  await setVal(`${top} [name=due]`, '2026-12-12');
  ok(await p.locator(`${top} #tdTime`).isVisible() && await p.locator(`${top} #tdNoDue`).isVisible(), 'mit Deadline: Uhrzeit und Entfernen-Knopf erscheinen');
  // Wie die Auswahl von iOS beim Drehen: viele Änderungen hintereinander, das Feld muss dasselbe bleiben
  for (const v of ['13:00', '13:15', '13:30', '14:00', '14:15', '14:30']) await setVal(`${top} [name=dueT]`, v);
  const same = await p.evaluate(() => [document.querySelector('.layer:last-of-type [name=due]').__mark, document.querySelector('.layer:last-of-type [name=dueT]').__mark]);
  ok(same[0] === 1 && same[1] === 1, 'Datum und Uhrzeit werden beim Einstellen nicht neu gezeichnet (Auswahl bleibt offen)', JSON.stringify(same));
  ok(/noch 2 Tg\. 4 Std\./.test(await p.locator(`${top} #tdLeft`).innerText()), 'Restzeit steht sofort da', await p.locator(`${top} #tdLeft`).innerText());
  await shot('03-deadline-uhrzeit');
  await tap(`${top} [data-a="_right"]`, 600);
  d = await p.evaluate(id => { const t = D.todos.find(x => x.id === id); return t.due + ' ' + t.dueT; }, tid);
  ok(d === '2026-12-12 14:30', 'Deadline mit Uhrzeit gespeichert', d);
  // Priorisieren zeichnet das Sheet neu: Werte bleiben
  await p.evaluate(id => todoSheet(id), tid); await W(600);
  await setVal(`${top} [name=dueT]`, '09:45');
  await tap(`${top} [data-a="prio"]`, 300);
  ok(await p.inputValue(`${top} [name=dueT]`) === '09:45' && await p.inputValue(`${top} [name=due]`) === '2026-12-12', 'nach Neuzeichnen stehen Datum und Uhrzeit noch da');
  // Deadline entfernen
  await tap(`${top} [data-a="nodue"]`, 300);
  ok(await p.locator(`${top} #tdTime`).isHidden() && await p.inputValue(`${top} [name=due]`) === '', 'Deadline entfernt: Felder leer, Uhrzeit ausgeblendet');
  await tap(`${top} [data-a="_right"]`, 600);
  d = await p.evaluate(id => { const t = D.todos.find(x => x.id === id); return t.due + ' ' + t.dueT + ' ' + t.prio; }, tid);
  ok(d === 'null null 1', 'gespeichert ohne Deadline, priorisiert', d);

  console.log('step 3');
  /* ---------- 3. Widgets: Diagnose ---------- */
  const st = r => p.evaluate(r => { window.__nativeWidget(r); const h = SUB.widgets().body; return { l: widgetLabel(), h: h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') }; }, r);
  const base = { ext: true, team: 'ABCDE12345', pg: '', sg: '', kc: 'ABCDE12345.*' };
  let r = await st({ ...base, ok: false, why: 'group' });
  ok(r.l === 'Keine Verbindung' && /weder eine App-Gruppe noch einen gemeinsamen Schlüsselbund/.test(r.h) && /Impactor, AltStore oder SideStore/.test(r.h), 'ohne App-Gruppe und Schlüsselbund: Keine Verbindung mit Abhilfe', r.h.slice(0, 300));
  ok(/Technische Details/.test(r.h) && /ABCDE12345\.\*/.test(r.h) && /Werkzeug ohne App-Gruppe/.test(r.h), 'technische Details zeigen Team und Schlüsselbund-Gruppen');
  r = await st({ ...base, ok: true, via: 'keychain', group: 'ABCDE12345.*', placed: 2, seen: 0 });
  ok(r.l === 'Kein Zugriff' && /Das Widget kommt nicht an den Plan/.test(r.h), 'Schlüsselbund, aber Widget liest nicht: Kein Zugriff', r.l);
  r = await st({ ...base, ok: true, via: 'keychain', group: 'ABCDE12345.*', placed: 0, seen: 0 });
  ok(r.l === 'Verbunden' && /Bereit, noch kein Widget gesehen/.test(r.h) && !/Impactor/.test(r.h), 'Schlüsselbund, noch kein Widget: Bereit');
  r = await st({ ...base, ok: true, via: 'keychain', group: 'ABCDE12345.*', placed: 1, seen: Date.now() - 60000 });
  ok(r.l === 'Verbunden' && /Verbunden über den Schlüsselbund/.test(r.h) && /Zuletzt gezeichnet/.test(r.h) && /Schlüsselbund/.test(r.h), 'Schlüsselbund und Widget gestartet: verbunden', r.h.slice(0, 200));
  r = await st({ ...base, ok: true, via: 'group', group: 'group.io.github.trolloberg.schedule.ABCDE12345', pg: 'group.io.github.trolloberg.schedule.ABCDE12345', alt: true, placed: 1, seen: Date.now() - 60000 });
  ok(r.l === 'Verbunden' && /App-Gruppe/.test(r.h) && /AltStore \/ SideStore/.test(r.h) && !/Impactor, AltStore/.test(r.h), 'App-Gruppe (AltStore): verbunden ohne Hinweis');
  r = await st({ ...base, ok: true, via: 'group', group: 'group.x', placed: 2, seen: 0 });
  ok(r.l === 'Startet nicht' && /iOS startet die Widgets nicht/.test(r.h), 'App-Gruppe, Widget nie gestartet: Startet nicht');
  r = await st({ ok: false, why: 'group', ext: false });
  ok(r.l === 'Nicht enthalten' && !/Technische Details/.test(r.h), 'Fassung ohne Widgets: keine Details');
  // Seite zeichnen (wie in der App: NATIVE vortäuschen)
  await p.evaluate(() => { window.__nativeWidget({ ok: false, why: 'group', ext: true, team: 'ABCDE12345', pg: '', sg: '', kc: 'ABCDE12345.io.github.trolloberg.schedule' }); ui.tab = 'set'; ui.sub = ['widgets']; render(); }); await W(500);
  await shot('04-widgets-diagnose');
  await p.evaluate(() => { scroller.scrollTop = 99999; onScroll(); }); await W(300);
  await shot('05-widgets-details');

  ok(errs.length === 0, 'keine Fehler', errs.join('\n').slice(0, 800));
  console.log(errs.length ? errs.join('\n').slice(0, 1500) : 'NO ERRORS');
  console.log('pass', pass, 'fail', fail);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
