// Tests für 4.1/4.2: Überschreiben statt Schieben, Einsetzen aus der Bibliothek mit Tag und Uhrzeit, Heute ohne Lücken gelöschter Blocker,
// Aufgaben mit Priorität, Markierung und Deadline, Mitteilungsplan (Arten, Töne, Vorrang für Deadlines), Widget-Daten, Daten v6
const { chromium } = require('playwright');
const URL = 'http://localhost:8099/stundenplan/';
const SH = '/tmp/shots41/';
let pass = 0, fail = 0;
const ok = (c, n, extra = '') => { if (c) pass++; else { fail++; console.log('FAIL:', n, extra); } };
(async () => {
  require('fs').mkdirSync(SH, { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  // Montag, 7.12.2026, 10:00 Uhr: Die Uhr steht, die Timer laufen normal weiter
  await ctx.clock.setFixedTime(new Date('2026-12-07T10:00:00+01:00'));
  const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message + '\n' + e.stack));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const cdp = await ctx.newCDPSession(p);
  const W = ms => p.waitForTimeout(ms);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  await p.addInitScript(() => { if (!localStorage.getItem('sp.data.v1')) localStorage.setItem('sp.data.v1', JSON.stringify({ v: 3, slots: [], ov: {}, chk: {}, todos: [], set: { tut: 3 } })); });
  await p.goto(URL); await W(500);
  await p.evaluate(() => loadSample()); await W(300);
  const mon = '2026-12-07', tue = '2026-12-08', thu = '2026-12-10';
  ok(await p.evaluate(() => today()) === mon, 'clock: monday', await p.evaluate(() => today()));
  const sid = t => p.evaluate(t => D.slots.find(s => s.title === t).id, t);
  const tmin2 = v => +v.slice(0, 2) * 60 + +v.slice(3, 5);
  const occT = (k, id) => p.evaluate(([k, id]) => { const o = findOcc(k, id); return o ? (o.skipped ? 'skip' : o.start + '-' + o.end) : null; }, [k, id]);
  const dayT = k => p.evaluate(k => occ(k).filter(o => !o.skipped).map(o => o.title + ' ' + o.start + '-' + o.end + (o.extra ? '*' : '')), k);
  const heim = await sid('Heimweg'), sport = await sid('Sport'), arbeit = await sid('Arbeit'), essen = await sid('Abendessen');

  /* ---------- 1. Regeln als reine Funktionen (4.2: überschreiben, nichts schieben oder stauchen) ---------- */
  const R = await p.evaluate(() => {
    const T = l => l.map(y => y.id + ' ' + y.s + '-' + y.e).sort().join(', ');
    const o = [{ id: 'A', s: 600, e: 660 }, { id: 'B', s: 700, e: 760 }, { id: 'C', s: 800, e: 830 }], x = { id: 'x', s: 540, e: 600 };
    const nest = [{ id: 'M', s: 720, e: 780 }, { id: 'H', s: 1020, e: 1050 }], arb = { id: 'arb', s: 480, e: 1020 };   // Mittag liegt in Arbeit
    return {
      longer: T(overwrite(o, 540, 720, x).out),
      shorter: T(overwrite(o, 540, 570, x).out),
      nest: T(overwrite(nest, 480, 1035, arb).out),
      nestMove: T(overwrite(nest, 510, 1050, arb).out),
      dup: overwrite(nest, 700, 800).covered.map(y => y.id).join()
    };
  });
  ok(R.longer === 'B 720-760, C 800-830', 'longer: A replaced, B shortened at its start, C stays', R.longer);
  ok(R.shorter === 'A 600-660, B 700-760, C 800-830', 'shorter: nobody else changes', R.shorter);
  ok(R.nest === 'H 1035-1050, M 720-780', 'longer arbeit: mittag inside stays, heimweg shortened', R.nest);
  ok(R.nestMove === 'M 720-780', 'moved arbeit: mittag inside stays, heimweg replaced', R.nestMove);
  ok(R.dup === 'M', 'a new block replaces what lies inside it', R.dup);

  /* ---------- 2. Aufgaben: priorisieren (seit 4.3 nur an/aus, kein Markieren) und Deadline ---------- */
  await p.click('#tabs [data-t="prod"]'); await W(400);
  await p.fill('#newTodo', 'Steuer abgeben');
  ok(await p.locator('[data-a="ntFlag"]').count() === 0, '4.3: no flag chip any more');
  await p.click('[data-a="ntPrio"]'); await W(60);
  ok(await p.locator('[data-a="ntPrio"].on').count() === 1 && /Priorisieren/.test(await p.locator('[data-a="ntPrio"]').innerText()), 'prioritize chip is on', await p.locator('[data-a="ntPrio"]').innerText());
  await p.click('[data-a="ntDl"]'); await W(100);
  ok(await p.locator('.ntd.on').count() === 1, 'deadline fields shown');
  await p.fill('#ntDue', mon); await p.fill('#ntDueT', '17:30');
  await p.click('[data-a="addTodo"]'); await W(400);
  await p.fill('#newTodo', 'Unwichtig'); await p.click('[data-a="addTodo"]'); await W(300);
  const t1 = await p.evaluate(() => D.todos.find(x => x.title === 'Steuer abgeben'));
  ok(t1 && t1.prio === 1 && !('flag' in t1) && t1.due === '2026-12-07' && t1.dueT === '17:30', 'to-do prioritized with deadline saved', JSON.stringify(t1));
  ok(await p.evaluate(() => D.todos.find(x => x.title === 'Unwichtig').prio === 0), 'options reset for the next to-do');
  const top = await p.locator('.topc').innerText().catch(() => '');
  ok(/Am wichtigsten/i.test(top) && /Steuer abgeben/.test(top) && /7 Std\. 30 Min\./.test(top), 'productivity: most important task with time left', top);
  ok(await p.locator('.topc.late, .topc.soon').count() === 0 && await p.locator('#tdl .cs.late, #tdl .cs.soon').count() === 0, '4.3: no red text for deadlines');
  const dlRow = await p.locator('#tdl .cell', { hasText: 'Steuer abgeben' }).innerText();
  ok(/17:30/.test(dlRow) && /noch/.test(dlRow) && await p.locator('#tdl .cell', { hasText: 'Steuer abgeben' }).locator('.prio').count() === 1, 'deadline row shows when, how long and one "!"', dlRow);
  await p.screenshot({ path: SH + 'a1-prod.png' });
  // Woche (seit 4.3): keine Fahnen und Marken mehr, nur das „!“ an Blockern mit wichtigen To-Dos
  await p.click('#tabs [data-t="week"]'); await W(500);
  ok(await p.locator('.dlm, .dlf, .hdf, .blk.dlb').count() === 0, '4.3: no deadline markers or flags in the week');
  ok(await p.locator('.blk.tdx').count() === 0, 'deadline without block: no block gets a "!"');
  await p.evaluate(() => { scroller.scrollTop = (16 * 60 - WK.H0 * 60) * PPM - 250; }); await W(200);
  await p.screenshot({ path: SH + 'a2-week-deadline.png' });

  /* ---------- 3. Widget-Daten ---------- */
  const wd = await p.evaluate(() => widgetData());
  ok(wd.v === 1 && wd.days.length === 7 && wd.days[0].k === '2026-12-07', 'widget: 7 days from today');
  const wsp = wd.days[0].b.find(x => x.t === 'Sport');
  ok(wsp && wsp.dl === 0 && /^#/.test(wsp.c) && /^#/.test(wsp.cd) && wsp.e - wsp.s === 90 * 6e4, 'widget: block with colors and times (no "!" without an assigned to-do)', JSON.stringify(wsp));
  ok(wd.days[0].dl.length === 1 && wd.days[0].dl[0].p === 1 && wd.days[0].dl[0].f === 0 && wd.days[0].dl[0].tm === 1, 'widget: deadline of the day', JSON.stringify(wd.days[0].dl));
  ok(wd.days[2].td.length === 0, 'widget: to-dos only for today and tomorrow');

  /* ---------- 4. Mitteilungsplan ---------- */
  const N = await p.evaluate(sp => {
    Object.assign(D.set.push, { on: 1, td: 1, dl: 1, dlL: [60, 0], day: 1, dayT: '07:30', snd: 'glocke', dls: 'kristall', days: 'sanft', tds: 'puls', off: [sp] });
    const l = notifyPlan(7);
    const big = Array.from({ length: 100 }, (_, i) => ({ t: Date.now() + (i + 1) * 6e4, kind: 'blk' })), late = [1, 2, 3].map(i => ({ t: Date.now() + 864e5 * 5 + i, kind: 'dl' }));
    const pk = pickPlan([], [...big, ...late], 59);
    const expi = [{ t: Date.now() + 9e6, kind: 'exp' }], pk2 = pickPlan(expi, [...big, ...late], 59);
    return {
      kinds: [...new Set(l.map(x => x.kind))].sort().join(),
      blkSnd: l.filter(x => x.kind === 'blk').every(x => x.snd === 'glocke'),
      sportBlk: l.some(x => x.kind === 'blk' && x.tag.includes(sp)),
      dl: l.filter(x => x.kind === 'dl').map(x => new Date(x.t).toTimeString().slice(0, 5) + ' ' + x.title + ' ' + x.snd),
      day: l.filter(x => x.kind === 'day').slice(0, 1).map(x => x.tag + ' ' + new Date(x.t).toTimeString().slice(0, 5) + ' ' + x.snd + ' | ' + x.body)[0],
      pick: { n: pk.chosen.length, dl: pk.chosen.filter(x => x.kind === 'dl').length, sorted: pk.chosen.every((x, i) => !i || pk.chosen[i - 1].t <= x.t), hint: pk.hintAt === big[56].t },
      pick2: { n: pk2.chosen.length, exp: pk2.chosen.filter(x => x.kind === 'exp').length, dl: pk2.chosen.filter(x => x.kind === 'dl').length }
    };
  }, sport);
  ok(N.kinds === 'blk,day,dl,td', 'plan has block, to-do, deadline and daily overview reminders', N.kinds);
  ok(N.blkSnd, 'block reminders use the chosen sound');
  ok(!N.sportBlk, 'switched-off block gets no reminder');
  ok(N.dl.join(' | ') === '16:30 Deadline in 1 Std.: Steuer abgeben kristall | 17:30 Deadline jetzt: Steuer abgeben kristall', 'deadline reminders 1 h before and at the time', N.dl.join(' | '));
  ok(N.day && N.day.startsWith('day-2026-12-08 07:30 sanft') && /Los geht es um 07:30 mit Arbeit/.test(N.day) && /\d Blocker/.test(N.day), 'daily overview tomorrow 07:30 with its own sound', N.day);
  ok(N.pick.n === 59 && N.pick.dl === 3 && N.pick.sorted && N.pick.hint, 'deadlines always get a place, hint at the first left-out one', JSON.stringify(N.pick));
  ok(N.pick2.exp === 1 && N.pick2.dl === 3 && N.pick2.n === 59, 'expiry reminders first, then deadlines', JSON.stringify(N.pick2));
  // Seite der Mitteilungen im Browser: nur die Web-Fassung (Push-Server), die App-Seite prüft tnative
  await p.evaluate(() => { Object.assign(D.set.push, { on: 0, td: 0, dl: 0, day: 0, off: [] }); save(); });

  /* ---------- 5. Einsetzen aus der Bibliothek (4.2): ohne Zeit und Tag, jeder Blocker einmal, dann Tag und Uhrzeit wählen ---------- */
  // Doppelte zum Prüfen: Sport ein zweites Mal in der Master-Woche, „sport“ als eigener Blocker, Sport mit anderem Symbol
  await p.evaluate(() => {
    D.slots.push({ id: 'sp2', title: 'Sport', desc: '', start: '09:00', end: '10:00', days: [6], color: 'green', icon: 'barbell', rt: [] });
    tplAdd(D.tpl, { title: 'sport ', desc: '', color: 'red', icon: 'barbell', dur: 45 });
    tplAdd(D.tpl, { title: 'Sport', desc: '', color: 'blue', icon: 'football', dur: 60 });
    tplAdd(D.tpl, { title: 'Lesen', desc: '', color: 'purple', icon: 'book', dur: 30 });
    tplAdd(D.tpl, { title: 'Lesen', desc: '', color: 'teal', icon: 'book', dur: 40 });
    D.tpl.forEach((x, i) => { x.at = 1e12 - i; });   // feste Reihenfolge (die Uhr steht im Test)
    save(); ui.week = wkStart(today()); render();
  }); await W(200);
  await p.click('[data-a="edStart"]'); await W(400);
  await p.click('#navR [data-a="edAdd"]'); await W(650);
  const pk = await p.locator('.layer:last-of-type').innerText();
  ok(/Blocker einsetzen/.test(pk) && /Aus der Master-Woche/i.test(pk) && /Eigene Blocker/i.test(pk) && /Neuen Blocker anlegen/.test(pk), 'library with both groups', pk.slice(0, 200));
  ok(!/\d\d:\d\d/.test(pk) && !/\b(Mo|Di|Mi|Do|Fr|Sa|So)\b/.test(pk) && !/\d+ Min/.test(pk) && !/\d+ Std/.test(pk), 'no time, day or length in the library', pk);
  const rows = await p.evaluate(() => [...document.querySelectorAll('.layer:last-of-type [data-a="pick"]')].map(b => b.dataset.key));
  ok(rows.filter(k => k === 'sport|barbell').length === 1, 'sport with the same symbol only once (twice in master week + own)', rows.join(' '));
  ok(rows.includes('sport|football') && rows.filter(k => k === 'lesen|book').length === 1, 'other symbol stays separate, own blocks only once', rows.join(' '));
  ok(rows.length === new Set(rows).size, 'no duplicates at all', rows.join(' '));
  const ownKeys = await p.evaluate(() => libItems().own.map(x => x.key).join());
  ok(!ownKeys.includes('sport|barbell'), 'own block that is in the master week shows only there', ownKeys);
  await p.screenshot({ path: SH + 'a3-picker.png' });
  await p.click(`.layer:last-of-type [data-a="pick"][data-key="sport|barbell"]`); await W(600);
  const wh = await p.locator('.layer:last-of-type').innerText();
  ok(/Sport einsetzen/.test(wh) && /Tag/.test(wh) && /Beginn/.test(wh) && /Ende/.test(wh), 'asks for day and time', wh.slice(0, 200));
  ok(await p.locator('.layer:last-of-type .daypick button').count() === 7, 'all 7 days of the week to choose');
  ok(await p.evaluate(() => stack.length) === 2, 'library stays open underneath');
  ok(await p.inputValue('.layer:last-of-type [name=start]') === '17:00' && await p.inputValue('.layer:last-of-type [name=end]') === '18:30', 'master block: its usual time as suggestion', await p.inputValue('.layer:last-of-type [name=start]'));
  await p.click(`.layer:last-of-type .daypick [data-v="${tue}"]`); await W(300);
  await p.fill('.layer:last-of-type [name=start]', '16:00'); await W(200);
  ok(await p.inputValue('.layer:last-of-type [name=end]') === '17:30', 'new start keeps the length', await p.inputValue('.layer:last-of-type [name=end]'));
  const inf = await p.locator('.layer:last-of-type #iinfo').innerText();
  ok(/komplett überschrieben: „Heimweg“/.test(inf) && /nichts verschoben/.test(inf), 'live info names the replaced block', inf);
  await p.screenshot({ path: SH + 'a3b-when.png' });
  await p.click('.layer:last-of-type [data-a="_right"]'); await W(600);
  const al = await p.locator('.layer.al').innerText().catch(() => '');
  ok(/„Heimweg“ wird komplett überschrieben/.test(al) && /nur für diesen Tag/.test(al), 'hint when a whole block gets replaced', al);
  await p.screenshot({ path: SH + 'a4-cover-hint.png' });
  await p.click('.layer.al button:has-text("Überschreiben")'); await W(800);
  ok(await occT(tue, heim) === 'skip', 'replaced block skipped that day');
  const tl = await dayT(tue);
  ok(tl.includes('Sport 16:00-17:30*') && tl.includes('Arbeit 07:30-16:00') && tl.includes('Abendessen 18:45-19:30'), 'inserted block replaces, nothing moves', tl.join(' | '));
  ok(/überschreibt „Heimweg“/.test(await p.locator('#toast').innerText()), 'toast names the replaced block', await p.locator('#toast').innerText());
  ok(await occT(mon, heim) === '16:00-16:30', 'other days untouched');
  ok(await p.evaluate(() => stack.length) === 0, 'library and question closed');
  ok(await p.evaluate(k => ED.on && ED.sel && ED.sel.k === k && findOcc(k, ED.sel.id).title === 'Sport', tue), 'inserted block is selected');
  await p.screenshot({ path: SH + 'a5-inserted.png' });
  // teilweise überdeckt: wird geteilt, keine Rückfrage
  await p.evaluate(k => applyInsert(libItems().all.get('sport|barbell'), k, 12 * 60, 13 * 60 + 30), thu); await W(600);
  ok(await p.locator('.layer.al').count() === 0, 'no prompt for partial cover');
  const tl2 = (await dayT(thu)).filter(x => x.startsWith('Arbeit') || x.startsWith('Sport'));
  ok(tl2.join(' | ') === 'Arbeit 07:30-12:00 | Sport 12:00-13:30* | Arbeit 13:30-16:00*', 'partly covered block split around it', tl2.join(' | '));
  ok(/kürzt 1 Blocker/.test(await p.locator('#toast').innerText()), 'toast: shortened', await p.locator('#toast').innerText());
  // Eigener Blocker: Vorschlag am Tag des ausgewählten Blockers (Do) an der nächsten freien Stelle, zuletzt benutzt wandert nach oben
  ok(await p.evaluate(() => libItems().own[0].key) !== 'lesen|book', 'lesen not first yet');
  await p.click('#navR [data-a="edAdd"]'); await W(650);
  await p.click(`.layer:last-of-type [data-a="pick"][data-key="lesen|book"]`); await W(600);
  const ls = await p.inputValue('.layer:last-of-type [name=start]'), le = await p.inputValue('.layer:last-of-type [name=end]');
  const ldur = await p.evaluate(() => libItems().all.get('lesen|book').dur);
  ok(ls === '16:30' && tmin2(le) - tmin2(ls) === ldur, 'own block: next free time today, its last length', ls + '-' + le + ' ' + ldur);

  ok(/frei/.test(await p.locator('.layer:last-of-type #iinfo').innerText()), 'info: nothing gets replaced');
  // Ende vor Beginn: Hinweis, nichts passiert
  await p.fill('.layer:last-of-type [name=end]', '16:00'); await W(200);
  await p.click('.layer:last-of-type [data-a="_right"]'); await W(500);
  ok(await p.evaluate(() => stack.length) === 2 && /Ende muss nach dem Beginn/.test(await p.locator('#toast').innerText()), 'end before start is refused');
  await p.fill('.layer:last-of-type [name=end]', '17:10'); await W(200);
  await p.click('.layer:last-of-type [data-a="_right"]'); await W(700);

  ok((await dayT(thu)).includes('Lesen 16:30-17:10*') && await p.evaluate(() => stack.length) === 0, 'own block inserted on thursday (day of the selected block)', (await dayT(thu)).join(' | '));
  ok(await p.evaluate(() => libItems().own[0].key) === 'lesen|book', 'last used own block first');
  // Abbrechen bei der Rückfrage ändert nichts
  const before = await p.evaluate(() => JSON.stringify(D.ov));
  const res = p.evaluate(k => applyInsert({ key: 'kurz|star', title: 'Kurz', desc: '', color: 'blue', icon: 'star', dur: 30, slots: [], tpl: null }, k, 16 * 60, 16 * 60 + 30), mon); await W(600);
  await p.click('.layer.al button:has-text("Abbrechen")'); await W(400);
  ok(await res === false && await p.evaluate(() => JSON.stringify(D.ov)) === before, 'cancel keeps the day as it was');
  await p.click('[data-a="edDone"]'); await W(400);
  await p.evaluate(() => { D.slots = D.slots.filter(s => s.id !== 'sp2'); D.tpl = []; save(); });

  /* ---------- 6. Heute: gelöschte Blocker ohne Lücke und ohne Strich ---------- */
  await p.evaluate(([k, id]) => { ensureOs(k, id).skip = 1; save(); }, [mon, sport]);
  await p.click('#tabs [data-t="day"]'); await W(400);
  await p.click('.fhint[data-a="dayAll"]'); await W(500);
  const tday = await p.locator('#page').innerText();
  ok(!/Sport/.test(tday.replace(/Steuer abgeben/g, '')) && await p.locator('.tlr.skip').count() === 0, 'deleted block not shown in today', tday.slice(0, 300));
  ok(!/2 Std\. 15 Min\. frei/.test(tday) && /30 Min\. frei/.test(tday), 'no visible gap where it was, normal gaps stay', (tday.match(/[^\n]*frei/g) || []).join(' | '));
  await p.screenshot({ path: SH + 'a5-today-nogap.png', fullPage: false });

  /* ---------- 7. Daten v5 -> v6 ---------- */
  const M = await p.evaluate(() => {
    const v5 = { v: 5, slots: [{ id: 's1', title: 'Arbeit', start: '08:00', end: '16:00', days: [1, 2, 3, 4, 5], color: 'blue', icon: 'briefcase' }],
      ov: { '2026-11-03': { s: {}, x: [{ id: 'e1', title: 'Zahnarzt', desc: '', start: '09:00', end: '10:00', color: 'red', icon: 'medkit' }] }, '2026-11-10': { s: {}, x: [{ id: 'e2', title: 'Zahnarzt', desc: '', start: '14:00', end: '14:45', color: 'red', icon: 'medkit' }] } },
      chk: {}, todos: [{ id: 't1', title: 'A', note: '', done: false, at: null, created: 1, prio: 2, due: '2026-12-10' }], rto: {}, rev: {}, stat: { n: 4, d: {} },
      set: { theme: 'dark', push: { on: 1, lead: 10, exp: 1, off: ['s1'] } } };
    const m = migrate(JSON.parse(JSON.stringify(v5)));
    return { v: m.v, td: m.todos[0], push: m.set.push, tpl: m.tpl, slots: m.slots.length, n: m.stat.n, theme: m.set.theme, again: JSON.stringify(migrate(JSON.parse(JSON.stringify(m)))) === JSON.stringify(m) };
  });
  ok(M.v === 7 && M.slots === 1 && M.n === 4 && M.theme === 'dark', 'v5 -> v7 keeps everything');
  ok(M.td.prio === 1 && M.td.due === '2026-12-10' && M.td.dueT === null && !('flag' in M.td), 'to-do gets dueT, priority becomes on/off', JSON.stringify(M.td));
  ok(M.push.on === 1 && M.push.lead === 10 && M.push.exp === 1 && M.push.off.join() === 's1' && M.push.snd === 'std' && M.push.dl === 0 && M.push.dlL.join() === '60,0' && M.push.day === 0, 'notification settings kept, new ones default', JSON.stringify(M.push));
  ok(M.tpl.length === 1 && M.tpl[0].title === 'Zahnarzt' && M.tpl[0].dur === 45, 'one-off blocks become your blocks (newest length)', JSON.stringify(M.tpl));
  ok(M.again, 'migrate is stable on v7');

  console.log(errs.length ? errs.join('\n') : 'NO ERRORS');
  console.log(`pass ${pass} fail ${fail}`);
  await b.close();
})();
