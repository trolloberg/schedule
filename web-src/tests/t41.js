// Tests für 4.1: Stange und Stauchen an den Grenzen, Einsetzen aus der Auswahl, Heute ohne Lücken gelöschter Blocker,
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
  const occT = (k, id) => p.evaluate(([k, id]) => { const o = findOcc(k, id); return o ? (o.skipped ? 'skip' : o.start + '-' + o.end) : null; }, [k, id]);
  const dayT = k => p.evaluate(k => occ(k).filter(o => !o.skipped).map(o => o.title + ' ' + o.start + '-' + o.end + (o.extra ? '*' : '')), k);
  const heim = await sid('Heimweg'), sport = await sid('Sport'), arbeit = await sid('Arbeit'), essen = await sid('Abendessen');

  /* ---------- 1. Regeln als reine Funktionen ---------- */
  const R = await p.evaluate(() => {
    const T = l => l.map(y => y.id + ' ' + y.s + '-' + y.e).join(', ');
    const o = [{ id: 'A', s: 600, e: 660 }, { id: 'B', s: 700, e: 760 }, { id: 'C', s: 800, e: 830 }], x = { id: 'x', s: 540, e: 600 };
    const up = [{ id: 'P', s: 400, e: 460 }, { id: 'Q', s: 480, e: 520 }], y = { id: 'y', s: 600, e: 660 };
    const same = resizePlan(o, x, 540, 570, [360, 1350]);
    return {
      fr: dayFrame(today(), dayList(today())),
      rod: T(resizePlan(o, x, 540, 620, [360, 1350])),
      wall: T(resizePlan(o, x, 540, 620, [360, 840])),
      sq: T(resizePlan(o, x, 540, 700, [360, 800])),
      shorten: same.every((z, i) => z === o[i]),
      cap: fitResize(o, x, 540, 2000, [360, 800]),
      top: T(resizePlan(up, y, 500, 660, [360, 1350]).filter(z => z.id === 'P' || z.id === 'Q')),
      topSq: T(resizePlan(up, y, 375, 660, [360, 1350])),
      capTop: fitResize(up, y, 0, 660, [360, 1350]),
      full: movePlan([{ id: 'a', s: 600, e: 610 }, { id: 'b', s: 610, e: 620 }, { id: 'c', s: 620, e: 630 }], 600, 630, [600, 630]),
      wday: dayFrame('2026-12-12', [])   // Samstag: dieselbe Grenze wie unter der Woche
    };
  });
  ok(R.fr[0] === 390 && R.fr[1] === 1350, 'limits 06:30 and 22:30 from the master week', JSON.stringify(R.fr));
  ok(R.wday[0] === 390 && R.wday[1] === 1350, 'same limits on saturday', JSON.stringify(R.wday));
  ok(R.rod === 'A 620-680, B 720-780, C 820-850', 'longer: all blocks below move together like a rod', R.rod);
  ok(R.wall === 'A 620-680, B 720-780, C 810-840', 'at the sleep limit the gap next to the wall is used first', R.wall);
  ok(R.sq === 'A 700-760, B 760-795, C 795-800', 'then the last block is squeezed to 5 min first, then the one before', R.sq);
  ok(R.shorten, 'shorter: nobody else moves');
  ok(R.cap[1] === 785, 'longer only while every pushed block still fits with 5 min', JSON.stringify(R.cap));
  ok(R.top === 'P 360-420, Q 420-460', 'top edge: blocks above move up, stop at the wake-up limit', R.top);
  ok(R.topSq === 'P 360-365, Q 365-375', 'top edge to the limit: first block squeezed first, order kept', R.topSq);
  ok(R.capTop[0] === 370, 'top edge stops at limit + 5 min per block', JSON.stringify(R.capTop));
  ok(R.full === null, 'no room even squeezed -> null');

  /* ---------- 2. Aufgaben: Priorität, Markierung, Deadline ---------- */
  await p.click('#tabs [data-t="prod"]'); await W(400);
  await p.fill('#newTodo', 'Steuer abgeben');
  for (let i = 0; i < 3; i++){ await p.click('[data-a="ntPrio"]'); await W(60); }
  ok(/Hoch/.test(await p.locator('[data-a="ntPrio"]').innerText()), 'priority chip cycles to high', await p.locator('[data-a="ntPrio"]').innerText());
  await p.click('[data-a="ntFlag"]'); await p.click('[data-a="ntDl"]'); await W(100);
  ok(await p.locator('.ntd.on').count() === 1, 'deadline fields shown');
  await p.fill('#ntDue', mon); await p.fill('#ntDueT', '17:30');
  await p.click('[data-a="addTodo"]'); await W(400);
  await p.fill('#newTodo', 'Unwichtig'); await p.click('[data-a="addTodo"]'); await W(300);
  const t1 = await p.evaluate(() => D.todos.find(x => x.title === 'Steuer abgeben'));
  ok(t1 && t1.prio === 3 && t1.flag === 1 && t1.due === '2026-12-07' && t1.dueT === '17:30', 'to-do with priority, flag and deadline saved', JSON.stringify(t1));
  ok(await p.evaluate(() => D.todos.find(x => x.title === 'Unwichtig').prio === 0), 'options reset for the next to-do');
  const top = await p.locator('.topc').innerText().catch(() => '');
  ok(/Am wichtigsten/i.test(top) && /Steuer abgeben/.test(top) && /7 Std\. 30 Min\./.test(top), 'productivity: most important task with time left', top);
  ok(await p.locator('.topc.late').count() === 1, 'less than a day left -> red');
  ok(await p.locator('.cell.fgd').count() === 1, 'flagged row marked');
  const dlRow = await p.locator('.cell.fgd').innerText();
  ok(/17:30/.test(dlRow) && /noch/.test(dlRow), 'deadline row shows when and how long', dlRow);
  await p.screenshot({ path: SH + 'a1-prod.png' });
  // Woche: Markierung zur Deadline-Zeit, Fahne im Blocker, der dann läuft (Sport 17:00-18:30)
  await p.click('#tabs [data-t="week"]'); await W(500);
  ok(await p.locator(`.wk-c[data-d="${mon}"] .dlm.hi, .dlm.hi`).count() >= 1, 'deadline marker in the week');
  ok(await p.evaluate(([k, id]) => { const e = blockEl(k, id); return !!(e && e.querySelector('.dlf')); }, [mon, sport]), 'flag inside the block at the deadline time');
  ok(await p.evaluate(([k, id]) => { const e = blockEl(k, id); return !!(e && !e.querySelector('.dlf')); }, [mon, arbeit]), 'no flag in other blocks');
  await p.evaluate(() => { scroller.scrollTop = (16 * 60 - WK.H0 * 60) * PPM - 250; }); await W(200);
  await p.screenshot({ path: SH + 'a2-week-deadline.png' });

  /* ---------- 3. Widget-Daten ---------- */
  const wd = await p.evaluate(() => widgetData());
  ok(wd.v === 1 && wd.days.length === 7 && wd.days[0].k === '2026-12-07', 'widget: 7 days from today');
  const wsp = wd.days[0].b.find(x => x.t === 'Sport');
  ok(wsp && wsp.dl === 1 && /^#/.test(wsp.c) && /^#/.test(wsp.cd) && wsp.e - wsp.s === 90 * 6e4, 'widget: block with colors, times and deadline flag', JSON.stringify(wsp));
  ok(wd.days[0].dl.length === 1 && wd.days[0].dl[0].p === 3 && wd.days[0].dl[0].f === 1 && wd.days[0].dl[0].tm === 1, 'widget: deadline of the day', JSON.stringify(wd.days[0].dl));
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

  /* ---------- 5. Einsetzen aus der Auswahl ---------- */
  await p.evaluate(() => { ui.week = wkStart(today()); render(); }); await W(200);
  await p.click('[data-a="edStart"]'); await W(400);
  await p.click('#navR [data-a="edAdd"]'); await W(650);
  const pk = await p.locator('.layer:last-of-type').innerText();
  ok(/Blocker einsetzen/.test(pk) && /Aus der Master-Woche/i.test(pk) && /Neuen Blocker anlegen/.test(pk), 'picker lists master blocks', pk.slice(0, 200));
  await p.screenshot({ path: SH + 'a3-picker.png' });
  await p.click(`.layer:last-of-type [data-a="pick"][data-id="${sport}"]`); await W(500);
  ok(await p.evaluate(() => !!ED.place && ED.place.dur === 90), 'place mode with 90 min');
  ok(await p.locator('.edbar.plc').count() === 1, 'place bar shown');
  await p.evaluate(() => { scroller.scrollTop = (16 * 60 - WK.H0 * 60) * PPM - 250; }); await W(250);
  const tp = await p.evaluate(k => { const c = [...document.querySelectorAll('.wk-c')].find(c => c.dataset.d === k).getBoundingClientRect(); return { x: c.left + c.width / 2, y: $('.wk-b', page).getBoundingClientRect().top + WK.Y(16 * 60) + 2 }; }, tue);
  await touch('touchStart', tp.x, tp.y); await W(60); await touch('touchEnd'); await W(600);
  const al = await p.locator('.layer.al').innerText().catch(() => '');
  ok(/„Heimweg“ wird ganz überdeckt/.test(al) && /nur für diesen Tag/.test(al), 'hint when a whole block gets covered', al);
  await p.screenshot({ path: SH + 'a4-cover-hint.png' });
  await p.click('.layer.al button:has-text("Einsetzen")'); await W(600);
  ok(await occT(tue, heim) === 'skip', 'covered block skipped that day');
  const tl = await dayT(tue);
  ok(tl.includes('Sport 16:00-17:30*') && tl.includes('Arbeit 07:30-16:00') && tl.includes('Abendessen 18:45-19:30'), 'inserted block covers, nothing moves', tl.join(' | '));
  ok(/ersetzt „Heimweg“/.test(await p.locator('#toast').innerText()), 'toast names the replaced block', await p.locator('#toast').innerText());
  ok(await occT(mon, heim) === '16:00-16:30', 'other days untouched');
  // teilweise überdeckt: wird geteilt, keine Rückfrage
  await p.evaluate(k => applyPlace(k, 12 * 60), thu); await W(600);
  ok(await p.locator('.layer.al').count() === 0, 'no prompt for partial cover');
  const tl2 = (await dayT(thu)).filter(x => x.startsWith('Arbeit') || x.startsWith('Sport'));
  ok(tl2.join(' | ') === 'Arbeit 07:30-12:00 | Sport 12:00-13:30* | Arbeit 13:30-16:00*', 'partly covered block split around it', tl2.join(' | '));
  ok(/überdeckt 1 Blocker teilweise/.test(await p.locator('#toast').innerText()), 'toast: partly covered', await p.locator('#toast').innerText());
  await p.click('[data-a="plDone"]').catch(async () => p.evaluate(() => A.plDone())); await W(300);
  ok(await p.evaluate(() => !ED.place), 'place mode ends');
  // Abbrechen bei der Rückfrage ändert nichts
  const before = await p.evaluate(() => JSON.stringify(D.ov));
  await p.evaluate(() => { ED.place = { p: { title: 'Kurz', desc: '', color: 'blue', icon: 'star' }, src: null, tpl: null, dur: 30, dur0: 30 }; });
  p.evaluate(k => applyPlace(k, 16 * 60), mon); await W(600);
  await p.click('.layer.al button:has-text("Abbrechen")'); await W(400);
  ok(await p.evaluate(() => JSON.stringify(D.ov)) === before, 'cancel keeps the day as it was');
  await p.evaluate(() => A.plDone()); await W(200);
  await p.click('[data-a="edDone"]'); await W(400);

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
  ok(M.v === 6 && M.slots === 1 && M.n === 4 && M.theme === 'dark', 'v5 -> v6 keeps everything');
  ok(M.td.prio === 2 && M.td.due === '2026-12-10' && M.td.dueT === null && M.td.flag === 0, 'to-do gets dueT and flag', JSON.stringify(M.td));
  ok(M.push.on === 1 && M.push.lead === 10 && M.push.exp === 1 && M.push.off.join() === 's1' && M.push.snd === 'std' && M.push.dl === 0 && M.push.dlL.join() === '60,0' && M.push.day === 0, 'notification settings kept, new ones default', JSON.stringify(M.push));
  ok(M.tpl.length === 1 && M.tpl[0].title === 'Zahnarzt' && M.tpl[0].dur === 45, 'one-off blocks become your blocks (newest length)', JSON.stringify(M.tpl));
  ok(M.again, 'migrate is stable on v6');

  console.log(errs.length ? errs.join('\n') : 'NO ERRORS');
  console.log(`pass ${pass} fail ${fail}`);
  await b.close();
})();
