// Tests für 3.1/4.2: Verschieben überschreibt (nichts weicht aus, nichts wird gestaucht), Rückgängig/Wiederholen, keine Reste
const { chromium } = require('playwright');
const URL = 'http://localhost:8099/stundenplan/';
let pass = 0, fail = 0;
const ok = (c, n, extra = '') => { if (c) pass++; else { fail++; console.log('FAIL:', n, extra); } };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  const errs = [];
  p.on('pageerror', e => errs.push('pageerror: ' + e.message + '\n' + e.stack));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const cdp = await ctx.newCDPSession(p);
  const W = ms => p.waitForTimeout(ms);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  async function glide(x0, y0, x1, y1, steps = 10){ for (let i = 1; i <= steps; i++){ await touch('touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await W(16); } }
  await p.addInitScript(() => { if (!localStorage.getItem('sp.data.v1')) localStorage.setItem('sp.data.v1', JSON.stringify({ v: 3, slots: [], ov: {}, chk: {}, todos: [], set: { tut: 3 } })); });
  await p.goto(URL); await W(500);
  await p.evaluate(() => loadSample()); await W(300);
  await p.click('#tabs [data-t="week"]'); await W(500);
  const wk = await p.evaluate(() => WK.days);
  const [mon, tue, wed, thu] = wk;
  const sid = t => p.evaluate(t => D.slots.find(s => s.title === t).id, t);
  const occT = (k, id) => p.evaluate(([k, id]) => { const o = findOcc(k, id); return o ? (o.skipped ? 'skip' : o.start + '-' + o.end) : null; }, [k, id]);
  const rect = (k, id) => p.evaluate(([k, id]) => { const e = blockEl(k, id); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, h: r.height }; }, [k, id]);
  const colX = k => p.evaluate(k => { const c = [...document.querySelectorAll('.wk-c')].find(c => c.dataset.d === k).getBoundingClientRect(); return c.left + c.width / 2; }, k);
  const yOf = m => p.evaluate(m => $('.wk-b', page).getBoundingClientRect().top + WK.Y(m), m);
  const topOf = (k, id) => p.evaluate(([k, id]) => { const e = blockEl(k, id); return e ? parseFloat(e.style.top) : null; }, [k, id]);
  const Yv = m => p.evaluate(m => WK.Y(m), m);
  const show = m => p.evaluate(m => { scroller.scrollTop = 0; const y = $('.wk-b', page).getBoundingClientRect().top + WK.Y(m); scroller.scrollTop = y - 420; onScroll(); }, m);
  const sel = (k, id) => p.evaluate(([k, id]) => { ED.sel = { k, id }; render(); }, [k, id]);
  const snapN = () => p.evaluate(() => JSON.stringify(migrate(JSON.parse(JSON.stringify(D)))));
  const dis = a => p.evaluate(a => { const e = document.querySelector(`[data-a="${a}"]`); return e ? e.disabled : null; }, a);
  const heim = await sid('Heimweg'), sport = await sid('Sport'), essen = await sid('Abendessen'), side = await sid('Side-Hustle'), abend = await sid('Abendroutine'), arbeit = await sid('Arbeit'), morgen = await sid('Morgenroutine');

  // --- Regel als reine Funktion (4.2: überschreiben statt ausweichen) ---
  const pa = await p.evaluate(() => {
    const M = l => Object.fromEntries(l.map(x => [x.id + (x.add ? '+' : ''), x.s + '-' + x.e]));
    const L0 = [{ id: 'a', s: 600, e: 660 }, { id: 'b', s: 660, e: 720 }, { id: 'c', s: 750, e: 780 }, { id: 'o1', s: 900, e: 960 }, { id: 'o2', s: 920, e: 940 }];
    const r1 = overwrite(L0, 630, 690), r2 = overwrite(L0, 590, 730), r4 = overwrite([{ id: 'z', s: 600, e: 720 }], 630, 660);
    const r3 = overwrite(L0.filter(x => x.id !== 'o1'), 930, 990, L0[3]);   // o1 bewegt: o2 lag schon in ihm und bleibt
    const r5 = overwrite([{ id: 'y', s: 600, e: 660 }], 603, 657);           // Reste unter 5 Min. zählen nicht
    return { m1: M(r1.out), c1: r1.covered.length, p1: r1.part.length, m2: M(r2.out), c2: r2.covered.map(x => x.id).join(), m3: M(r3.out), k3: r3.keep.map(x => x.id).join(),
      m4: M(r4.out), c5: r5.covered.length, one: [carveOne({ s: 600, e: 660 }, 630, 700), carveOne({ s: 600, e: 660 }, 500, 630), carveOne({ s: 600, e: 660 }, 610, 650), carveOne({ s: 600, e: 660 }, 600, 660), carveOne({ s: 600, e: 660 }, 700, 760)].map(r => r ? r.s + '-' + r.e + ':' + r.k : 'x').join(' '),
      fns: ['pushAside', 'movePlan', 'packDown', 'resizePlan', 'fitResize', 'dayFrame'].filter(f => typeof window[f] === 'function') };
  });
  ok(pa.m1.a === '600-630' && pa.m1.b === '690-720' && pa.m1.c === '750-780' && pa.c1 === 0 && pa.p1 === 2, 'overwrite: neighbours shortened, nobody moves', JSON.stringify(pa.m1));
  ok(pa.c2 === 'a,b' && !pa.m2.a && !pa.m2.b && pa.m2.c === '750-780', 'overwrite: completely covered blocks drop out', JSON.stringify(pa));
  ok(pa.k3 === 'o2' && pa.m3.o2 === '920-940', 'old overlaps of the moved block stay as they were', JSON.stringify(pa.m3));
  ok(pa.m4.z === '600-630' && Object.entries(pa.m4).some(([k, v]) => k.endsWith('+') && v === '660-720'), 'block in the middle: the other one is split around it', JSON.stringify(pa.m4));
  ok(pa.c5 === 1, 'rests under 5 min count as covered');
  ok(pa.one === '600-630:1 630-660:2 600-660:3 x 600-660:0', 'carveOne for the preview', pa.one);
  ok(!pa.fns.length, 'old push and squeeze rules are gone', pa.fns.join());

  // --- Bearbeiten an, Knöpfe ---
  await p.click('[data-a="edStart"]'); await W(400);
  ok(await p.evaluate(() => ED.on), 'edit on');
  ok(await dis('edUndo') === true && await dis('edRedo') === true, 'undo/redo disabled at start');
  ok(await p.evaluate(() => document.getElementById('navT').textContent) === 'Bearbeiten', 'nav title');
  const navOk = await p.evaluate(() => { const l = $('#navL').getBoundingClientRect(), t = $('#navT').getBoundingClientRect(), r = $('#navR').getBoundingClientRect(); return l.right <= t.left + 1 && t.right <= r.left + 1 && r.right <= innerWidth; });
  ok(navOk, 'nav buttons do not overlap title');
  const D0 = await snapN();

  // 1) Heimweg (Mo) nach unten auf 17:00: Sport wird oben gekürzt (17:30–18:30), nichts weicht aus, die alte Zeit bleibt frei
  await show(17 * 60); await W(150);
  await sel(mon, heim);
  let r = await rect(mon, heim), cx = await colX(mon);
  let gx = r.x + 8, off = Math.round(r.h / 2);
  await touch('touchStart', gx, r.top + off); await W(40);
  let ty = await yOf(17 * 60) + off;
  await glide(gx, r.top + off, cx + 8, ty);
  await W(300);
  ok(await topOf(mon, sport) === await Yv(17 * 60 + 30), 'preview: sport shown shortened from 17:30', await topOf(mon, sport));
  ok(await topOf(mon, essen) === await Yv(18 * 60 + 45), 'preview: abendessen stays', await topOf(mon, essen));
  ok(await p.locator('.blk.part').count() === 1 && await p.locator('.blk.cov').count() === 0, 'preview marks the shortened block', await p.locator('.blk.part').count());
  ok(await p.locator('.wk.drag').count() === 1 && await p.locator('.blk.moving').count() === 1, 'drag state');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.blk.moving')).opacity) === '0', 'original spot is empty while dragging');
  await p.screenshot({ path: '/tmp/claude-0/shots33/m1-overwrite-preview.png' });
  await touch('touchEnd'); await W(500);
  ok(await p.locator('.layer.al').count() === 0, 'no prompt');
  ok(await occT(mon, heim) === '17:00-17:30', 'heimweg at 17:00', await occT(mon, heim));
  ok(await occT(mon, sport) === '17:30-18:30', 'sport shortened, not moved', await occT(mon, sport));
  ok(await occT(mon, essen) === '18:45-19:30', 'abendessen stays', await occT(mon, essen));
  ok(await occT(mon, side) === '19:30-21:00', 'side hustle stays', await occT(mon, side));
  ok(await occT(mon, abend) === '22:00-22:30', 'abendroutine stays', await occT(mon, abend));
  ok(await occT(mon, arbeit) === '07:30-16:00', 'nothing moves into the free time', await occT(mon, arbeit));
  ok(/kürzt 1 Blocker/.test(await p.locator('#toast').innerText()) && !/verschoben,/.test(await p.locator('#toast').innerText()), 'toast says shortened', await p.locator('#toast').innerText());
  ok(await dis('edUndo') === false && await dis('edRedo') === true, 'undo enabled after change');
  const D1 = await snapN();

  // 2) Abendroutine (Mo) nach oben auf 20:30: Side-Hustle wird unten gekürzt, bleibt aber an seinem Platz
  await show(21 * 60); await W(150);
  await sel(mon, abend);
  r = await rect(mon, abend);
  gx = r.x + 8; off = Math.round(r.h / 2);
  await touch('touchStart', gx, r.top + off); await W(40);
  ty = await yOf(20 * 60 + 30) + off;
  await glide(gx, r.top + off, gx, ty);
  await W(80); await touch('touchEnd'); await W(500);
  ok(await occT(mon, abend) === '20:30-21:00', 'abendroutine at 20:30', await occT(mon, abend));
  ok(await occT(mon, side) === '19:30-20:30', 'side hustle shortened at its end', await occT(mon, side));
  ok(await occT(mon, essen) === '18:45-19:30', 'abendessen untouched', await occT(mon, essen));
  const D2 = await snapN();

  // 3) Heimweg (Di) mitten in Arbeit (12:00): Arbeit wird um ihn herum geteilt, nichts weicht aus, keine Rückfrage
  await show(13 * 60); await W(150);
  await sel(tue, heim);
  await show(13 * 60); await W(150);
  r = await rect(tue, heim);
  gx = r.x + 8; off = Math.round(r.h / 2);
  const startY = r.top + off;
  await touch('touchStart', gx, startY); await W(40);
  ty = await yOf(12 * 60) + off;
  await glide(gx, startY, gx, ty, 14);
  await W(900);
  ok(await p.locator('.blk.tgt').count() === 0, 'no insert by holding long');
  ok(await topOf(tue, arbeit) === await Yv(7 * 60 + 30), 'arbeit stays where it is', await topOf(tue, arbeit));
  ok(await p.locator('.blk.part').count() === 1, 'preview marks arbeit as affected');
  ok(!/In Arbeit/.test(await p.locator('.tbub').innerText()), 'bubble shows only the time', await p.locator('.tbub').innerText());
  await p.screenshot({ path: '/tmp/claude-0/shots33/m2-split-preview.png' });
  await W(80); await touch('touchEnd'); await W(500);
  ok(await p.locator('.layer.al').count() === 0, 'no prompt when dropping on a block');
  const tl = await p.evaluate(k => occ(k).filter(o => !o.skipped).map(o => o.title + ' ' + o.start + '-' + o.end + (o.extra ? '*' : '')), tue);
  ok(tl.includes('Arbeit 07:30-12:00') && tl.includes('Heimweg 12:00-12:30') && tl.includes('Arbeit 12:30-16:00*'), 'arbeit split around heimweg', tl.join(' | '));
  ok(tl.includes('Morgenroutine 06:30-07:00') && tl.includes('Abendessen 18:45-19:30'), 'rest untouched', tl.join(' | '));
  const D3 = await snapN();

  // 4) Über Arbeit (Mi) halten, in eine andere Spalte und zurück an den Start = keine Änderung
  await show(12 * 60); await W(150);
  await sel(wed, heim); await show(14 * 60); await W(150);
  r = await rect(wed, heim);
  gx = r.x + 8; off = Math.round(r.h / 2);
  await touch('touchStart', gx, r.top + off); await W(40);
  await glide(gx, r.top + off, gx, await yOf(11 * 60) + off, 14); await W(1100);
  ok(await p.locator('.blk.tgt').count() === 0, 'no insert on wednesday');
  const tx = await colX(thu);
  await glide(gx, await yOf(11 * 60) + off, tx, await yOf(11 * 60) + off, 6); await W(150);
  ok(await topOf(wed, arbeit) === await Yv(7 * 60 + 30), 'leaving the column puts arbeit back', await topOf(wed, arbeit));
  await glide(tx, await yOf(11 * 60) + off, gx, r.top + off, 14); await W(80);
  await touch('touchEnd'); await W(500);
  ok(await occT(wed, heim) === '16:00-16:30' && await occT(wed, arbeit) === '07:30-16:00', 'back home = nothing changed', await occT(wed, heim));
  ok(await snapN() === D3, 'data unchanged');

  // 5) Rückgängig über die ganze Sitzung und wieder vor
  await p.click('[data-a="edUndo"]'); await W(300);
  ok(await snapN() === D2, 'undo 1 -> state 2');
  ok(await dis('edRedo') === false, 'redo enabled');
  await p.click('[data-a="edUndo"]'); await W(300);
  ok(await snapN() === D1, 'undo 2 -> state 1');
  await p.click('[data-a="edUndo"]'); await W(300);
  ok(await snapN() === D0, 'undo 3 -> start');
  ok(await dis('edUndo') === true, 'undo disabled at start of session');
  ok(await p.evaluate(() => JSON.stringify(migrate(JSON.parse(localStorage.getItem('sp.data.v1'))))) === D0, 'undo is saved');
  for (let i = 0; i < 3; i++){ await p.click('[data-a="edRedo"]'); await W(300); }
  ok(await snapN() === D3, 'redo x3 -> state 3');
  ok(await dis('edRedo') === true, 'redo disabled at the end');
  await p.click('[data-a="edUndo"]'); await W(300);
  // neue Änderung nach Rückgängig löscht das Wiederholen
  await p.evaluate(([k, id]) => applyDelete(k, id), [thu, morgen]); await W(400);
  ok(await dis('edRedo') === true && await dis('edUndo') === false, 'new change clears redo');
  ok(await p.locator('#toast [data-a="_undo"]').count() === 0, 'toast without undo in edit mode');
  // Änderungen aus Blättern zählen auch (Details: ausfallen lassen)
  const nPast = await p.evaluate(() => HIST.past.length);
  const thuHeim = await occT(thu, heim);
  await p.evaluate(([k, id]) => withUndo('x', () => { ensureOs(k, id).skip = 1; }), [thu, heim]); await W(300);
  ok(await p.evaluate(() => HIST.past.length) === nPast + 1, 'other changes recorded too');
  ok(await p.evaluate(([k, id]) => !blockEl(k, id), [thu, heim]), 'skipped block not drawn in edit mode');
  await p.click('[data-a="edUndo"]'); await W(300);
  ok(await occT(thu, heim) === thuHeim, 'undo brings it back', await occT(thu, heim));
  ok(await p.evaluate(() => { const n = HIST.past.length; save(); return HIST.past.length === n; }), 'saving without change after undo adds no step');

  // 6) Fertig beendet die Sitzung, neuer Modus = neuer Verlauf
  await p.click('[data-a="edDone"]'); await W(400);
  ok(await p.evaluate(() => HIST.cur === null && !HIST.past.length && !HIST.next.length), 'history cleared on done');
  await p.click('[data-a="edStart"]'); await W(400);
  ok(await dis('edUndo') === true, 'fresh history on next session');
  await p.click('[data-a="edDone"]'); await W(400);

  // 7) Keine gestrichelten Reste: manuell ausfallen lassen (Details) -> Block verschwindet aus der Woche
  await show(17 * 60); await W(150);
  r = await rect(wed, sport);
  await p.touchscreen.tap(r.x, r.y); await W(600);
  await p.click('.layer [data-a="skip"]'); await W(700);
  ok(await occT(wed, sport) === 'skip', 'sport skipped on wednesday');
  ok(await p.evaluate(([k, id]) => !blockEl(k, id), [wed, sport]), 'no dashed remnant in week');
  ok(await p.locator('.blk.skip').count() === 0, 'no skip blocks at all');
  ok(!/Gestrichelt/.test(await p.locator('.gf').innerText()), 'hint no longer mentions dashed');
  ok(await p.locator('#toast [data-a="_undo"]').count() === 1, 'normal mode keeps toast undo');
  // Tagesansicht zeigt es weiter als ausgefallen (zum Wiedereinplanen)
  await p.screenshot({ path: '/tmp/claude-0/shots33/m3-noghost.png' });

  // 8) 4.2: Ganz überdeckte fallen weg (ohne Rückfrage, mit Meldung), teilweise überdeckte werden gekürzt oder geteilt.
  //    Was vorher schon mit dem bewegten Blocker überlappte (Lernen), bleibt unberührt.
  await p.evaluate(k => { const o = ensureOv(k); o.x.push({ id: 'xA', title: 'Spät A', desc: '', start: '22:00', end: '23:30', color: 'blue', icon: 'moon' }, { id: 'xB', title: 'Spät B', desc: '', start: '20:00', end: '21:00', color: 'red', icon: 'star' }); save(); edEnter(); render(); }, thu); await W(300);
  const lern = await sid('Lernen');
  await p.evaluate(k => { placeMove(k, 'xB', k, 22 * 60 + 15, false); }, thu); await W(500);
  ok(await p.locator('.layer.al').count() === 0, 'no prompt');
  const t8 = await p.evaluate(k => occ(k).filter(o => !o.skipped).map(o => o.title + ' ' + o.start + '-' + o.end).join(' | '), thu);
  ok(await occT(thu, 'xB') === '22:15-23:15' && await occT(thu, 'xA') === '22:00-22:15' && /Spät A 23:15-23:30/.test(t8), 'spät A split around spät B', t8);
  ok(await occT(thu, abend) === '22:00-22:15', 'abendroutine shortened', await occT(thu, abend));
  ok(await occT(thu, lern) === '19:30-21:00', 'old overlap (lernen) untouched', await occT(thu, lern));
  ok(/kürzt 2 Blocker/.test(await p.locator('#toast').innerText()), 'toast counts shortened blocks', await p.locator('#toast').innerText());
  await p.evaluate(k => { placeMove(k, 'xB', k, 18 * 60 + 30, false); }, thu); await W(500);
  ok(await occT(thu, essen) === 'skip' && await occT(thu, 'xB') === '18:30-19:30', 'abendessen completely covered drops out that day', await occT(thu, essen));
  ok(await occT(thu, lern) === '19:30-21:00', 'lernen right after stays', await occT(thu, lern));
  ok(/überschreibt „Abendessen“/.test(await p.locator('#toast').innerText()), 'toast names the replaced block', await p.locator('#toast').innerText());
  ok(await occT(wk[4], essen) === '18:45-19:30', 'other days untouched');
  await p.click('[data-a="edDone"]'); await W(300);

  console.log(errs.length ? errs.join('\n') : 'NO ERRORS');
  console.log(`pass ${pass} fail ${fail}`);
  await b.close();
})();
