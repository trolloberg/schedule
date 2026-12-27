
/* ================= Bearbeiten-Modus der Woche ================= */
// Wie „Home-Bildschirm anpassen“: Blocker gedrückt halten, dann ziehen, an den Griffen kürzen/verlängern,
// duplizieren, aufteilen oder löschen. Alles gilt nur für die angezeigte Woche (Abweichungen pro Tag).
const LONG = 450, LONG_ED = 500, SLOP = 8;
let G = null;             // laufende Geste
let swallow = 0;          // den Klick, den eine beendete Geste noch auslöst, schlucken (bis zum nächsten Antippen)

function edEnter(k, id){
  if (!ED.on) histReset(JSON.stringify(D));   // neue Sitzung, neuer Verlauf
  ED.on = true; ED.sel = k && id ? { k, id } : null; ED.cut = ED.dup = null;
}
function edExit(r = true){
  if (!ED.on) return;
  ED.on = false; ED.sel = ED.cut = ED.dup = null; histReset(null);
  if (r && ui.tab === 'week') keepView(render);
}
function histReset(cur){ HIST.past = []; HIST.next = []; HIST.cur = cur; }
// Rückgängig und Wiederholen: springt im Verlauf der Sitzung einen Stand zurück oder vor
function histGo(back){
  const from = back ? HIST.past : HIST.next, to = back ? HIST.next : HIST.past;
  if (!ED.on || G || HIST.cur === null || !from.length) return;
  to.push(HIST.cur); HIST.cur = from.pop();
  HIST.mute = true;
  try { replaceData(migrate(JSON.parse(HIST.cur))); } finally { HIST.mute = false; }
  HIST.cur = JSON.stringify(D);   // so wie gespeichert, sonst zählt der nächste Speichervorgang als Änderung
  ED.cut = ED.dup = null;
  if (ED.sel && !findOcc(ED.sel.k, ED.sel.id)) ED.sel = null;
  keepView(refreshAll);
  toast(back ? L('Rückgängig gemacht', 'Undone') : L('Wiederhergestellt', 'Redone'));
}
A.edUndo = () => histGo(true);
A.edRedo = () => histGo(false);
A.edStart = () => { edEnter(); keepView(render); };
A.edDone = () => edExit();
A.edAdd = () => insertPicker();
A.edTap = el => {
  if (ED.cut || ED.dup) return;
  const k = el.dataset.d, id = el.dataset.id;
  if (ED.sel && ED.sel.k === k && ED.sel.id === id) blockMenu(k, id);
  else { ED.sel = { k, id }; render(); }
};
A.edBg = () => { if (ED.cut || ED.dup || !ED.sel) return; ED.sel = null; render(); };
A.edDel = el => applyDelete(el.dataset.d, el.dataset.id);
A.edCutGo = () => applyCut();
A.edCutX = () => { ED.cut = null; render(); };
A.edDupX = () => { ED.dup = null; render(); };

// Beim Neuzeichnen bleibt die Uhrzeit unter der Kopfzeile an derselben Stelle (der Zeitraum kann sich ändern)
function keepView(fn){
  const wb = ui.tab === 'week' && WK && $('.wk-b', page), hd = wb && $('.wk-h', page);
  if (!wb || !hd){ fn(); return; }
  const ref = hd.getBoundingClientRect().bottom, m = WK.H0 * 60 + (ref - wb.getBoundingClientRect().top - TOP) / PPM;
  fn();
  const wb2 = ui.tab === 'week' && WK && $('.wk-b', page), hd2 = wb2 && $('.wk-h', page);
  if (!wb2 || !hd2) return;
  scroller.scrollTop += wb2.getBoundingClientRect().top + TOP + (m - WK.H0 * 60) * PPM - hd2.getBoundingClientRect().bottom;
  onScroll();
}

/* ---------- Geometrie ---------- */
const blockEl = (k, id) => [...page.querySelectorAll('.blk')].find(b => b.dataset.d === k && b.dataset.id === id) || null;
const yToMin = y => WK.H0 * 60 + (y - $('.wk-b', page).getBoundingClientRect().top - TOP) / PPM;
const snapM = m => Math.round(m / D.set.snap) * D.set.snap;
const snapFrom = (base, m) => Math.abs(m - base) < D.set.snap / 2 ? base : snapM(m);   // kleine Bewegungen ändern nichts
function colAt(x){
  let best = null, bd = Infinity;
  for (const c of page.querySelectorAll('.wk-c')){ const r = c.getBoundingClientRect(), d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0; if (d < bd){ bd = d; best = c; } }
  return best;
}

/* ---------- Regeln für einen Tag ---------- */
// Bearbeitbare Termine eines Tages (ausgefallene bleiben außen vor).
// p = Aussehen für Kopien, src = Master-Blocker, rt = Kopien zeigen dessen wiederkehrende To-Dos
function dayList(k){
  const xs = D.ov[k] ? D.ov[k].x : [];
  return occ(k).filter(o => !o.skipped).map(o => ({
    id: o.id, s: tmin(o.start), e: tmin(o.end), extra: o.extra, src: o.extra ? o.src : o.id,
    rt: o.extra ? !!(xs.find(x => x.id === o.id) || {}).rt : true,
    p: { title: o.title, desc: o.desc || '', color: o.color, icon: o.icon }
  }));
}
// Bereich [s, e) beanspruchen: Überlappende werden gekürzt oder geteilt, ganz überdeckte gesammelt
function carve(list, s, e){
  const out = [], covered = [];
  for (const x of list){
    if (x.e <= s || x.s >= e){ out.push(x); continue; }
    const head = s - x.s >= MINP, tail = x.e - e >= MINP;
    if (head) out.push({ ...x, e: s });
    if (tail) out.push(head ? { ...x, id: uid(), s: e, add: true, rt: false } : { ...x, s: e });
    if (!head && !tail) covered.push(x);
  }
  return { out, covered };
}
// Überschreiben (seit 4.2): Ein Blocker, der an eine Stelle gezogen, länger gezogen oder eingesetzt wird, überschreibt,
// was dort liegt. Niemand rückt weg oder nach: Teilweise überdeckte werden gekürzt (oder geteilt), ganz überdeckte fallen aus.
// x0 = alter Stand des bearbeiteten Blockers am selben Tag. Was sich schon vorher mit ihm überlappte (zum Beispiel Mittag
// in Arbeit), bleibt, wie es war. So verändert ein kleiner Zug nicht die Blocker, die schon in ihm lagen.
// force = Id eines Blockers, der auf jeden Fall überschrieben wird (2 Sek. halten, seit 4.3), auch wenn er schon vorher im Blocker lag
const hits = (y, s, e) => y.s < e && y.e > s;
function overwrite(list, s, e, x0, force){
  const keep = x0 ? list.filter(y => hits(y, x0.s, x0.e) && y.id !== force) : [];
  const fresh = list.filter(y => !keep.includes(y)), c = carve(fresh, s, e);
  return { out: [...keep, ...c.out], covered: c.covered, part: fresh.filter(y => hits(y, s, e) && !c.covered.includes(y)), keep };
}
// Was von einem Blocker übrig bleibt, wenn [s, e) überschrieben wird (wie carve), für die Vorschau.
// null = ganz überschrieben, k: 0 unberührt, 1 oben bleibt, 2 unten bleibt, 3 geteilt
function carveOne(y, s, e){
  if (!hits(y, s, e)) return { s: y.s, e: y.e, k: 0 };
  const head = s - y.s >= MINP, tail = y.e - e >= MINP;
  if (head && tail) return { s: y.s, e: y.e, k: 3 };
  if (head) return { s: y.s, e: s, k: 1 };
  if (tail) return { s: e, e: y.e, k: 2 };
  return null;
}
// Text für die Meldung: wer überschrieben und wer gekürzt wurde
function overInfo(r){
  const n = r.covered.length, p = r.part.length, names = r.covered.map(y => q(y.p.title));
  let t = '';
  if (n) t += n <= 2 ? L(`, überschreibt ${names.join(' und ')}`, `, replaces ${names.join(' and ')}`) : L(`, überschreibt ${n} Blocker`, `, replaces ${n} blocks`);
  if (p) t += p === 1 ? L(', kürzt 1 Blocker', ', shortens 1 block') : L(`, kürzt ${p} Blocker`, `, shortens ${p} blocks`);
  return t;
}
// Alles muss in den Tag passen; was nicht mehr hineinpasst, fällt aus
function fitDay(list, lim = [0, DAY_END]){
  const keep = [], lost = [];
  for (const x of list){ const s = Math.max(lim[0], x.s), e = Math.min(lim[1], x.e); if (e - s >= MINP) keep.push(s === x.s && e === x.e ? x : { ...x, s, e }); else lost.push(x); }
  return { keep, lost };
}

/* ---------- Änderungen übernehmen (nur für diesen Tag) ---------- */
function dropOcc(k, b){
  if (b.extra){
    const o = D.ov[k]; if (o) o.x = o.x.filter(s => s.id !== b.id);
    unassign(t => t.at.date === k && t.at.slot === b.id);
    if (D.chk[k]){ delete D.chk[k][b.id]; if (!Object.keys(D.chk[k]).length) delete D.chk[k]; }
    if (D.rto[k]){ delete D.rto[k][b.id]; if (!Object.keys(D.rto[k]).length) delete D.rto[k]; }
  } else { const r = ensureOs(k, b.id); r.skip = 1; delete r.e; }
}
function setOccTime(k, b, s, e){
  if (b.extra){ const x = D.ov[k] && D.ov[k].x.find(y => y.id === b.id); if (x){ x.start = fmtT(s); x.end = fmtT(e); } return; }
  const m = baseAt(k, b.id); if (!m) return;   // Stand der Master-Woche an diesem Tag
  const r = ensureOs(k, b.id), ed = { ...(r.e || {}), start: fmtT(s), end: fmtT(e) };
  if (ed.start === m.start) delete ed.start;
  if (ed.end === m.end) delete ed.end;
  if (Object.keys(ed).length) r.e = ed; else delete r.e;
}
// Neuer Termin an einem Tag. Fiel derselbe Master-Blocker an diesem Tag aus, wird er einfach wieder eingeplant.
function placeNew(k, x){
  const m = x.src ? baseAt(k, x.src) : null, p = x.p;
  if (m && x.rt && m.days.includes(wdOf(k))){
    const r = D.ov[k] && D.ov[k].s[m.id];
    if (r && r.skip){
      delete r.skip;
      const v = { ...p, start: fmtT(x.s), end: fmtT(x.e) }, ed = {};
      for (const f of FIELDS) if (!same(v[f] ?? '', m[f] ?? '')) ed[f] = v[f];
      if (Object.keys(ed).length) r.e = ed; else delete r.e;
      return m.id;
    }
  }
  const id = uid();
  ensureOv(k).x.push({ id, title: p.title, desc: m && p.desc === m.desc ? '' : p.desc, start: fmtT(x.s), end: fmtT(x.e), color: p.color, icon: p.icon,
    ...(x.src ? { src: x.src } : {}), ...(x.src && x.rt ? { rt: true } : {}) });
  return id;
}
// To-Dos und Haken wandern mit, wenn ein Termin an einen anderen Tag zieht
function moveLinks(k1, id1, k2, id2){
  for (const t of D.todos) if (t.at && t.at.date === k1 && t.at.slot === id1) t.at = { date: k2, slot: id2 };
  const ro = D.rto[k1] && D.rto[k1][id1];
  if (ro){ delete D.rto[k1][id1]; if (!Object.keys(D.rto[k1]).length) delete D.rto[k1]; const d = D.rto[k2] || (D.rto[k2] = {}); d[id2] = { ...(d[id2] || {}), ...ro }; }
  const c = D.chk[k1] && D.chk[k1][id1]; if (!c) return;
  delete D.chk[k1][id1]; if (!Object.keys(D.chk[k1]).length) delete D.chk[k1];
  const d = D.chk[k2] || (D.chk[k2] = {}); d[id2] = { ...(d[id2] || {}), ...c };
}
// Neue Tagesliste übernehmen: Fehlende fallen aus, geänderte Zeiten werden Abweichungen, neue werden Einzeltermine
function commitDay(k, plan, lim){
  const before = new Map(dayList(k).map(x => [x.id, x]));
  const { keep, lost } = fitDay(plan, lim), ids = {};
  const stay = new Set(keep.filter(x => !x.add).map(x => x.id));
  for (const [id, b] of before) if (!stay.has(id)) dropOcc(k, b);
  for (const x of keep){
    if (x.add){ ids[x.id] = placeNew(k, x); continue; }
    const b = before.get(x.id); if (!b) continue;
    if (b.s !== x.s || b.e !== x.e) setOccTime(k, b, x.s, x.e);
    ids[x.id] = x.id;
  }
  cleanOv(k); OCC.delete(k);
  return { ids, lost };
}

/* ---------- Aktionen ---------- */
// Verschieben (auch an einen anderen Tag) oder Kopie ablegen. Der Blocker überschreibt am Ziel, was dort liegt (overwrite),
// alle anderen bleiben, wo sie sind. Am alten Platz bleibt die Zeit frei.
// e2x = eigenes Ende (Kopie mit geänderter Länge oder 1:1-Ersetzen), force = Id des Blockers, der 1:1 ersetzt wird
function placeMove(k1, id, k2, s2, copy, e2x, force){
  const l1 = dayList(k1), x = l1.find(y => y.id === id);
  if (!x){ keepView(render); return; }
  const e2 = e2x != null ? e2x : s2 + (x.e - x.s), sameDay = k1 === k2;
  const others = (sameDay ? l1 : dayList(k2)).filter(y => copy || y.id !== id);
  const r = overwrite(others, s2, e2, sameDay && !copy ? x : null, force);
  const t = x.p.title, isNew = copy || !sameDay, nx = { ...x, id: isNew ? uid() : x.id, s: s2, e: e2, add: isNew };
  const tg = force ? others.find(y => y.id === force) : null, rest = tg ? { covered: r.covered.filter(y => y.id !== force), part: r.part } : r;
  const msg = (tg ? L(`${q(t)}${copy ? ' (Kopie)' : ''} ersetzt ${q(tg.p.title)}: ${fD(k2)}, ${fR(s2, e2)}`, `${q(t)}${copy ? ' (copy)' : ''} replaces ${q(tg.p.title)}: ${fD(k2)}, ${fR(s2, e2)}`)
    : copy ? L(`${q(t)} dupliziert: ${fD(k2)}, ${fR(s2, e2)}`, `${q(t)} duplicated: ${fD(k2)}, ${fR(s2, e2)}`)
    : sameDay ? L(`${q(t)} jetzt ${fR(s2, e2)}`, `${q(t)} now ${fR(s2, e2)}`)
    : L(`${q(t)} verschoben: ${fD(k2)}, ${fR(s2, e2)}`, `${q(t)} moved: ${fD(k2)}, ${fR(s2, e2)}`)) + overInfo(rest);
  keepView(() => withUndo(msg, () => {
    const c = commitDay(k2, [...r.out, nx]), nid = c.ids[nx.id] || nx.id;
    if (!copy && !sameDay){ moveLinks(k1, id, k2, nid); commitDay(k1, l1.filter(y => y.id !== id)); }
    ED.sel = { k: k2, id: nid }; ED.dup = null;
  }));
  if (r.covered.length && !tg) haptic('warn');
}
// Dauer ändern: Länger überschreibt die Nachbarn bis zur neuen Uhrzeit, kürzer lässt die Zeit frei. Niemand rückt nach.
function applyResize(k, id, ns, ne){
  const list = dayList(k), x = list.find(y => y.id === id);
  if (!x || (ns === x.s && ne === x.e)){ keepView(render); return; }
  const r = overwrite(list.filter(y => y.id !== id), ns, ne, x);
  keepView(() => withUndo(L(`${q(x.p.title)} jetzt ${fR(ns, ne)}`, `${q(x.p.title)} now ${fR(ns, ne)}`) + overInfo(r), () => { commitDay(k, [...r.out, { ...x, s: ns, e: ne }]); ED.sel = { k, id }; }));
  if (r.covered.length) haptic('warn');
}
// Löschen: Die Zeit bleibt frei, kein anderer Blocker rückt nach
function applyDelete(k, id){
  const list = dayList(k), x = list.find(y => y.id === id); if (!x) return;
  if (ED.sel && ED.sel.k === k && ED.sel.id === id) ED.sel = null;
  keepView(() => withUndo(L(`${q(x.p.title)} gelöscht, die Zeit bleibt frei`, `${q(x.p.title)} deleted, the time stays free`), () => { commitDay(k, list.filter(y => y.id !== id)); }));
}
// Aufteilen: Schnittlinie setzen, dann teilen. Der untere Teil wird ein eigener Termin.
function cutRange(x){ const st = Math.max(MINP, Math.min(D.set.snap, Math.floor((x.e - x.s) / 2))); return [x.s + st, x.e - st]; }
function startCut(k, id){
  const x = dayList(k).find(y => y.id === id); if (!x) return;
  const [lo, hi] = cutRange(x);
  if (hi < lo){ toast(L('Zu kurz zum Aufteilen.', 'Too short to split.')); return; }
  ED.sel = { k, id }; ED.dup = null; ED.cut = { k, id, at: clamp(snapM((x.s + x.e) / 2), lo, hi) };
  render();
}
function applyCut(){
  const c = ED.cut; if (!c) return;
  const list = dayList(c.k), x = list.find(y => y.id === c.id);
  ED.cut = null;
  if (!x){ render(); return; }
  const [lo, hi] = cutRange(x), at = clamp(c.at, lo, hi), piece = { ...x, id: uid(), s: at, add: true, rt: false };
  keepView(() => withUndo(L(`${q(x.p.title)} um ${fT(at)} aufgeteilt`, `${q(x.p.title)} split at ${fT(at)}`), () => {
    const r = commitDay(c.k, list.map(y => y.id === x.id ? { ...y, e: at } : y).concat(piece));
    ED.sel = { k: c.k, id: r.ids[piece.id] };
  }));
}
// Kontextmenü wie bei iOS (gedrückt halten oder ausgewählten Blocker antippen)
function blockMenu(k, id, pt){
  const o = findOcc(k, id); if (!o) return null;
  const el = blockEl(k, id), r = el ? el.getBoundingClientRect() : null;
  const items = [
    { label: L('Duplizieren', 'Duplicate'), icon: 'copy', fn: () => { const x = findOcc(k, id); ED.dup = { k, id, s: x ? tmin(x.start) : null, e: x ? tmin(x.end) : null }; ED.sel = ED.cut = null; render(); } },
    { label: L('Aufteilen', 'Split'), icon: 'cutO', fn: () => startCut(k, id) },
    { label: L('To-Do hinzufügen', 'Add to-do'), icon: 'todoAdd', fn: () => todoPicker(k, id) },
    { label: 'Details', icon: 'info', fn: () => openOcc(k, id) },
    { label: L('Als eigenen Blocker merken', 'Save as your block'), icon: 'star', fn: () => rememberTpl(k, id) },
    '-',
    { label: L('Löschen', 'Delete'), icon: 'trash', danger: true, fn: () => applyDelete(k, id) }
  ];
  if (tmin(o.end) - tmin(o.start) < 2 * MINP) items.splice(1, 1);
  return popMenu({ title: `${o.title} · ${fR(o.start, o.end)}`, items, dim: true, rect: r, x: pt && pt.x, y: pt && pt.y,
    preview: r ? { r, cls: cc(o.color), html: I(o.icon) } : null, onClose: () => { if (!G && ui.tab === 'week') render(); } });
}

/* ---------- Gesten ---------- */
// Während einer Geste: Zeiger festhalten und die Scroll-Position halten. Das Scrollen selbst verhindert
// touchmove (unten). overflow wird bewusst nicht umgeschaltet, das lässt die Ansicht auf iOS leer werden.
let lockY = null;
function capture(g){ try { page.setPointerCapture(g.pid); } catch (e) {} lockScroll(true); }
function lockScroll(on){ lockY = on ? scroller.scrollTop : null; }
scroller.addEventListener('scroll', () => { if (lockY !== null && G && Math.abs(scroller.scrollTop - lockY) > 1) scroller.scrollTop = lockY; }, { passive: true });
// Geste abbrechen, z. B. wenn die App in den Hintergrund geht oder ein Ende nie ankommt
function cancelGesture(){ const g = G; if (g) endG({ pointerId: g.pid }, true); lockScroll(false); stopAuto(); }
page.addEventListener('pointerdown', e => {
  if (G && e.isPrimary && e.pointerId !== G.pid) cancelGesture();   // alte Geste ohne Ende
  if (G || ui.tab !== 'week' || ui.assign || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const t = e.target;
  if (t.closest('.edel')) return;
  const g = { pid: e.pointerId, pt: e.pointerType, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY, t: Date.now() };
  if (ED.on){
    const h = t.closest('.hdl'), c = t.closest('.cutl'), gh = t.closest('.ghost.pend');
    // Griffe an der Kopie (Duplizieren): nur die Kopie wird länger oder kürzer, das Original bleibt
    if (h && gh && ED.dup){ G = { ...g, kind: 'dupsize', edge: h.dataset.e, gh, k: ED.dup.k, id: ED.dup.id }; startDupSize(G); e.preventDefault(); return; }
    if (h){ const b = h.closest('.blk'); if (!b) return; G = { ...g, kind: 'resize', edge: h.dataset.e, blk: b, k: b.dataset.d, id: b.dataset.id }; startResize(G); e.preventDefault(); return; }
    if (c && ED.cut){ G = { ...g, kind: 'cut' }; capture(G); e.preventDefault(); return; }
    if (gh && ED.dup){ G = { ...g, kind: 'dup0', gh, k: ED.dup.k, id: ED.dup.id }; e.preventDefault(); return; }
    if (ED.cut || ED.dup) return;
  }
  const b = t.closest('.blk');
  if (!b || b.classList.contains('skip')) return;
  G = { ...g, kind: 'press', blk: b, k: b.dataset.d, id: b.dataset.id, sel: ED.on && (b.classList.contains('sel') || e.pointerType === 'mouse') };
  G.timer = setTimeout(onLong, ED.on ? LONG_ED : LONG);
});
function onLong(){
  const g = G; if (!g || g.kind !== 'press') return;
  if (!ED.on){
    // Bearbeiten sofort sichtbar machen, ohne neu zu zeichnen: Der Finger liegt noch auf dem Element
    edEnter(g.k, g.id); g.enter = true; g.kind = 'ready'; lockScroll(true);
    const wk = $('.wk', page); if (wk) wk.classList.add('editing');
    g.blk.classList.add('sel');
    navT.textContent = L('Bearbeiten', 'Edit');
  } else {
    ED.sel = { k: g.k, id: g.id };
    for (const b of page.querySelectorAll('.blk.sel')) if (b !== g.blk) b.classList.remove('sel');
    g.blk.classList.add('sel');
    g.kind = 'menu'; lockScroll(true);
    g.close = blockMenu(g.k, g.id, { x: g.x0, y: g.y0 });
  }
}
window.addEventListener('pointermove', e => {
  const g = G; if (!g || e.pointerId !== g.pid) return;
  g.lx = e.clientX; g.ly = e.clientY;
  const far = Math.hypot(g.lx - g.x0, g.ly - g.y0) > SLOP;
  if (g.kind === 'press'){ if (far){ clearTimeout(g.timer); if (g.sel) startMove(g); else G = null; } return; }   // sonst scrollt die Seite
  if (g.kind === 'ready' || g.kind === 'menu'){ if (far){ if (g.close){ g.close(); g.close = null; } startMove(g); } return; }
  if (g.kind === 'dup0'){ if (Math.hypot(g.lx - g.x0, g.ly - g.y0) > 3) startGhost(g); return; }
  if (g.kind === 'move' || g.kind === 'dup'){ holdWatch(g); if (g.snap) return; }
  step(g); autoEdge(g);
}, { passive: true });
function endG(e, cancel){
  const g = G; if (!g || e.pointerId !== g.pid) return;
  G = null; clearTimeout(g.timer); clearTimeout(g.htimer); stopAuto(); lockScroll(false);
  if (g.kind === 'press') return;
  swallow = Date.now() + 700;
  if (cancel && g.kind !== 'menu'){ cleanG(g); keepView(render); return; }
  if (g.kind === 'ready') keepView(render);
  else if (g.kind === 'move' || g.kind === 'dup') dropMove(g);
  else if (g.kind === 'resize'){ cleanG(g); applyResize(g.k, g.id, g.ns, g.ne); }
  else if (g.kind === 'dupsize'){ cleanG(g); if (ED.dup){ ED.dup.s = g.ns; ED.dup.e = g.ne; } keepView(render); }
}
window.addEventListener('pointerup', e => endG(e, false));
window.addEventListener('pointercancel', e => endG(e, true));
// Sicherheitsnetz: Ist der letzte Finger weg, aber kein pointerup angekommen, die Geste trotzdem beenden
for (const [ev, cancel] of [['touchend', false], ['touchcancel', true]]) document.addEventListener(ev, e => {
  const g = G; if (!g || g.pt !== 'touch' || e.touches.length) return;
  setTimeout(() => { if (G === g) endG({ pointerId: g.pid }, cancel); }, 120);
}, { passive: true });
// Während einer Geste darf die Seite nicht scrollen
document.addEventListener('touchmove', e => { if (G && G.kind !== 'press' && e.cancelable) e.preventDefault(); }, { passive: false });
page.addEventListener('contextmenu', e => { if (ui.tab === 'week' && e.target.closest('.blk')) e.preventDefault(); });
document.addEventListener('pointerdown', () => { swallow = 0; }, true);
document.addEventListener('click', e => { if (swallow && Date.now() < swallow){ swallow = 0; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
function step(g){ if (g.kind === 'move' || g.kind === 'dup') moveTo(g); else if (g.kind === 'resize') resizeTo(g); else if (g.kind === 'dupsize') dupSizeTo(g); else if (g.kind === 'cut') cutTo(g); }
function cleanG(g){
  if (g.cmap) for (const k of g.cmap.keys()) showPlan(g, k, null);   // Vorschau zurücksetzen
  const wk = $('.wk', page); if (wk) wk.classList.remove('drag');
  clearTimeout(g.htimer);
  if (g.ghost) g.ghost.remove(); if (g.bub) g.bub.remove(); if (g.blk) g.blk.classList.remove('moving'); g.ghost = g.bub = null;
}
function bubble(g, text, cx, y){
  const b = g.bub; b.textContent = text;
  const w = b.offsetWidth, W = g.wb.clientWidth;
  b.style.left = `${clamp(cx, w / 2 + 4, Math.max(w / 2 + 4, W - w / 2 - 4))}px`; b.style.top = `${y}px`;
}
function makeGhost(g, o){
  g.wb = $('.wk-b', page);
  g.ghost = document.createElement('div'); g.ghost.className = `ghost ${cc(o.color)}`; g.ghost.innerHTML = I(o.icon);
  g.ghost.style.height = `${Math.max((g.e0 - g.s0) * PPM, MINH) - 2}px`;
  g.bub = document.createElement('div'); g.bub.className = 'tbub glass';
  g.wb.append(g.ghost, g.bub);
  const wk = $('.wk', page); if (wk) wk.classList.add('drag');
}
// Verschieben: Kopie folgt dem Finger, Ziel rastet an Tag und Raster ein. Die Vorschau zeigt live, was überschrieben wird.
function startMove(g){
  const o = findOcc(g.k, g.id), el = g.blk;
  if (!o || !el || !el.isConnected){ G = null; keepView(render); return; }
  g.kind = 'move'; g.s0 = tmin(o.start); g.e0 = tmin(o.end);
  g.offM = (g.y0 - el.getBoundingClientRect().top) / PPM;
  el.classList.add('moving');
  makeGhost(g, o); capture(g); moveTo(g);
}
function startGhost(g){
  const o = findOcc(g.k, g.id); if (!o){ G = null; return; }
  // Die Kopie behält die Länge, die sie an ihren Griffen bekommen hat
  g.kind = 'dup'; g.copy = true; g.s0 = ED.dup && ED.dup.s != null ? ED.dup.s : tmin(o.start); g.e0 = ED.dup && ED.dup.e != null ? ED.dup.e : tmin(o.end);
  g.offM = (g.y0 - g.gh.getBoundingClientRect().top) / PPM;
  g.gh.style.visibility = 'hidden';
  makeGhost(g, o); capture(g); moveTo(g);
}
// Die anderen Blocker einer Spalte (ohne den bewegten) mit ihren Elementen, einmal pro Geste gelesen.
// x0 = alter Stand des bewegten Blockers, wenn er an diesem Tag liegt (siehe overwrite)
function colOf(g, k){
  if (!g.cmap) g.cmap = new Map();
  let c = g.cmap.get(k);
  if (!c){
    const el = [...page.querySelectorAll('.wk-c')].find(x => x.dataset.d === k), all = dayList(k);
    const home = !g.copy && k === g.k, x0 = home ? all.find(y => y.id === g.id) || null : null;
    c = { list: all.filter(y => !home || y.id !== g.id), x0, els: new Map(el ? [...el.querySelectorAll('.blk')].map(b => [b.dataset.id, b]) : []) };
    g.cmap.set(k, c);
  }
  return c;
}
// Vorschau: cover = [s, e), die der bewegte oder verlängerte Blocker überschreibt (null = alles wie gespeichert).
// Teilweise überdeckte werden gekürzt gezeichnet, ganz überdeckte blass. Was schon vorher in ihm lag, bleibt.
function showPlan(g, k, cover, force){
  const c = colOf(g, k);
  for (const y of c.list){
    const el = c.els.get(y.id); if (!el) continue;
    const old = c.x0 && hits(y, c.x0.s, c.x0.e) && y.id !== force, r = cover && !old ? carveOne(y, cover[0], cover[1]) : { s: y.s, e: y.e, k: 0 };
    const n = r || y, s = Math.max(n.s, WK.H0 * 60);
    el.style.top = `${WK.Y(s)}px`; el.style.height = `${Math.max((n.e - s) * PPM, MINH) - 2}px`;
    el.classList.toggle('cov', !r);
    el.classList.toggle('part', !!r && r.k > 0);
  }
}
function moveTo(g){
  if (g.snap) return;   // eingerastet (2 Sek. gehalten): erst wieder bewegen
  const col = colAt(g.lx); if (!col) return;
  const k = col.dataset.d, dur = g.e0 - g.s0;
  const lo = WK.H0 * 60, hi = Math.max(lo, Math.min(WK.H1 * 60, DAY_END) - dur);
  const s = clamp(snapFrom(g.s0, yToMin(g.ly) - g.offM), lo, hi), home = k === g.k && s === g.s0 && !g.copy;
  if (g.pk && g.pk !== k) showPlan(g, g.pk, null);
  g.pk = k; g.k2 = k; g.s2 = s;
  showPlan(g, k, home ? null : [s, s + dur]);
  const l = col.offsetLeft, w = col.offsetWidth;
  Object.assign(g.ghost.style, { left: `${l + 2}px`, width: `${w - 4}px`, top: `${WK.Y(s)}px` });
  bubble(g, (g.k2 !== g.k ? WD_S()[wdOf(g.k2) - 1] + ' · ' : '') + fR(s, s + dur), l + w / 2, WK.Y(s) - 4);
}
function dropMove(g){
  const sn = g.snap;
  cleanG(g);
  if (sn){ placeMove(g.k, g.id, sn.k, sn.s, !!g.copy, sn.e, sn.id); return; }   // 1:1 ersetzen
  if (g.k2 == null){ keepView(render); return; }
  const unchanged = g.k2 === g.k && g.s2 === g.s0;
  if (g.copy && unchanged){ if (g.gh) g.gh.style.visibility = ''; return; }   // Kopie nur angetippt
  if (unchanged){ if (g.enter) keepView(render); return; }
  placeMove(g.k, g.id, g.k2, g.s2, !!g.copy, g.s2 + (g.e0 - g.s0));
}
// 1:1 ersetzen (seit 4.3): Ruht der Finger beim Ziehen 2 Sekunden über einem Blocker, übernimmt der gezogene Blocker
// (oder die Kopie) genau dessen Zeit. Beim Loslassen ersetzt er ihn. Eine Bewegung löst das Einrasten wieder.
const HOLD = 2000, HOLD_SLOP = 10;
function holdWatch(g){
  if (g.hx != null && Math.hypot(g.lx - g.hx, g.ly - g.hy) <= HOLD_SLOP) return;   // Finger ruht noch
  g.hx = g.lx; g.hy = g.ly; clearTimeout(g.htimer);
  if (g.snap){ g.snap = null; if (g.ghost) g.ghost.classList.remove('snap'); }
  g.htimer = setTimeout(() => holdSnap(g), HOLD);
}
function holdSnap(g){
  if (G !== g || (g.kind !== 'move' && g.kind !== 'dup') || !g.ghost) return;
  if (autoV){ g.htimer = setTimeout(() => holdSnap(g), 400); return; }   // die Woche scrollt gerade am Rand
  const col = colAt(g.lx); if (!col) return;
  const k = col.dataset.d, m = yToMin(g.ly), c = colOf(g, k);
  // Der kleinste Blocker unter dem Finger (liegt Mittag in Arbeit, ist Mittag gemeint)
  const y = c.list.filter(b => b.s <= m && m < b.e).sort((a, b) => (a.e - a.s) - (b.e - b.s))[0];
  if (!y) return;
  g.snap = { k, id: y.id, s: y.s, e: y.e };
  if (g.pk && g.pk !== k) showPlan(g, g.pk, null);
  g.pk = k; g.k2 = k; g.s2 = y.s;
  showPlan(g, k, [y.s, y.e], y.id);
  const l = col.offsetLeft, w = col.offsetWidth, s = Math.max(y.s, WK.H0 * 60);
  Object.assign(g.ghost.style, { left: `${l + 2}px`, width: `${w - 4}px`, top: `${WK.Y(s)}px`, height: `${Math.max((y.e - s) * PPM, MINH) - 2}px` });
  g.ghost.classList.add('snap');
  bubble(g, L(`ersetzt ${q(y.p.title)} · ${fR(y.s, y.e)}`, `replaces ${q(y.p.title)} · ${fR(y.s, y.e)}`), l + w / 2, WK.Y(s) - 4);
  haptic('ok');
}
// Kopie länger oder kürzer ziehen, bevor sie abgelegt wird (seit 4.3). Nur die Kopie ändert sich, nichts wird überschrieben.
function startDupSize(g){
  const o = findOcc(g.k, g.id); if (!o || !ED.dup){ G = null; return; }
  g.s0 = g.ns = ED.dup.s != null ? ED.dup.s : tmin(o.start); g.e0 = g.ne = ED.dup.e != null ? ED.dup.e : tmin(o.end);
  g.off = yToMin(g.y0) - (g.edge === 'top' ? g.s0 : g.e0);
  g.wb = $('.wk-b', page);
  g.bub = document.createElement('div'); g.bub.className = 'tbub glass'; g.wb.appendChild(g.bub);
  capture(g); dupSizeTo(g);
}
function dupSizeTo(g){
  const m = yToMin(g.ly) - g.off, mn = Math.max(MINP, Math.min(D.set.snap, 15)), Y = WK.Y;
  if (g.edge === 'top') g.ns = clamp(snapFrom(g.s0, m), Math.min(WK.H0 * 60, g.s0), g.ne - mn);
  else g.ne = clamp(snapFrom(g.e0, m), g.ns + mn, Math.max(g.e0, Math.min(WK.H1 * 60, DAY_END)));
  const s = Math.max(g.ns, WK.H0 * 60);
  Object.assign(g.gh.style, { top: `${Y(s) + 6}px`, height: `${Math.max((g.ne - s) * PPM, MINH) - 2}px` });
  const col = g.gh.parentElement;
  bubble(g, fR(g.ns, g.ne) + ' · ' + fmtDur(g.ne - g.ns), col.offsetLeft + col.offsetWidth / 2, Y(g.edge === 'top' ? g.ns : g.ne) - 24);
}
// Dauer an den Griffen ändern. Länger überschreibt live die Nachbarn bis zur neuen Uhrzeit, kürzer lässt die Zeit frei.
// Grenze ist nur der sichtbare Tag, kein Blocker wird geschoben oder gestaucht.
function startResize(g){
  const x = dayList(g.k).find(y => y.id === g.id);
  if (!x){ G = null; return; }
  g.s0 = g.ns = x.s; g.e0 = g.ne = x.e;
  g.off = yToMin(g.y0) - (g.edge === 'top' ? x.s : x.e);   // Kante bewegt sich mit dem Finger, springt nicht zu ihm
  g.wb = $('.wk-b', page);
  g.bub = document.createElement('div'); g.bub.className = 'tbub glass'; g.wb.appendChild(g.bub);
  capture(g); resizeTo(g);
}
function resizeTo(g){
  const m = yToMin(g.ly) - g.off, mn = Math.max(MINP, Math.min(D.set.snap, 15)), Y = WK.Y;
  if (g.edge === 'top') g.ns = clamp(snapFrom(g.s0, m), Math.min(WK.H0 * 60, g.s0), g.e0 - mn);
  else g.ne = clamp(snapFrom(g.e0, m), g.s0 + mn, Math.max(g.e0, Math.min(WK.H1 * 60, DAY_END)));
  Object.assign(g.blk.style, { top: `${Y(Math.max(g.ns, WK.H0 * 60))}px`, height: `${Math.max((g.ne - Math.max(g.ns, WK.H0 * 60)) * PPM, MINH) - 2}px` });
  showPlan(g, g.k, [g.ns, g.ne]);
  const col = g.blk.parentElement;
  bubble(g, fR(g.ns, g.ne), col.offsetLeft + col.offsetWidth / 2, Y(g.edge === 'top' ? g.ns : g.ne) - 30);
}
/* ---------- Bibliothek (＋): Blocker auswählen, dann Tag und Uhrzeit angeben ---------- */
// In der Bibliothek stehen Blocker ohne Zeit und Tag. Gleicher Name (ohne Groß/klein) mit gleichem Symbol steht nur einmal da,
// auch wenn er in der Master-Woche mehrmals vorkommt. Steht ein eigener Blocker schon in der Master-Woche, zeigt ihn nur diese.
const libKey = o => `${String(o.title).trim().toLowerCase()}|${o.icon}`;
function libItems(){
  const all = new Map(), master = [], own = [];
  for (const m of D.slots){
    const key = libKey(m); let it = all.get(key);
    if (!it){ it = { key, title: m.title.trim(), desc: m.desc || '', color: m.color, icon: m.icon, dur: tmin(m.end) - tmin(m.start), slots: [], tpl: null }; all.set(key, it); master.push(it); }
    it.slots.push(m.id);
  }
  for (const t of D.tpl){   // zuletzt benutzte zuerst
    const key = libKey(t); if (all.has(key)) continue;
    const it = { key, title: t.title.trim(), desc: t.desc || '', color: t.color, icon: t.icon, dur: t.dur, slots: [], tpl: t.id };
    all.set(key, it); own.push(it);
  }
  master.sort((a, b) => a.title.localeCompare(b.title, LANG));
  return { all, own, master };
}
function insertPicker(){
  const ks = WK ? WK.days : weekKeys(ui.week);
  const row = it => `<div class="cell"><button class="cg pick" data-a="pick" data-key="${esc(it.key)}">${tile(it)}<span class="cg"><span class="ct">${esc(it.title)}</span></span></button>${it.tpl ? `<button class="ib" data-a="tmore" data-id="${esc(it.tpl)}" aria-label="${L('Mehr', 'More')}">${I('more')}</button>` : ''}</div>`;
  const body = () => {
    const B = libItems();
    let h = `<div class="grp" style="margin-top:4px"><button class="cell tap tint" data-a="new">${I('plus')}<span class="cg">${L('Neuen Blocker anlegen', 'Create a new block')}</span></button></div>`;
    h += `<div class="gh">${L('Eigene Blocker', 'Your blocks')}</div><div class="grp">${B.own.map(row).join('') || `<div class="cell"><span class="cg muted">${L('Noch keine. Blocker, die du nur für einen Tag anlegst, landen automatisch hier.', 'None yet. Blocks you create for a single day show up here automatically.')}</span></div>`}</div>`;
    if (B.master.length) h += `<div class="gh">${L('Aus der Master-Woche', 'From your master week')}</div><div class="grp">${B.master.map(row).join('')}</div>`;
    h += `<div class="gf">${L('Antippen, dann Tag und Uhrzeit wählen. Der Blocker überschreibt, was in dieser Zeit liegt, und verschiebt nichts.', 'Tap one, then pick the day and time. The block replaces whatever is there and moves nothing.')}</div>`;
    return h;
  };
  const S = sheet({ title: L('Blocker einsetzen', 'Insert a block'), body: body(), on: {
    new: () => {
      S.close();
      const k = ED.sel && ks.includes(ED.sel.k) ? ED.sel.k : ks.includes(today()) ? today() : ks[0];
      slotEditor({ mode: 'newWeek', day: k, week: ks, onAdd: (k2, id) => { if (ED.on) ED.sel = { k: k2, id }; } });
    },
    pick: el => { const it = libItems().all.get(el.dataset.key); if (it) insertWhen(it, ks, S); },
    tmore: el => {
      const id = el.dataset.id;
      popMenu({ anchor: el, items: [{ label: L('Aus der Liste löschen', 'Remove from the list'), icon: 'trash', danger: true, fn: () => { D.tpl = D.tpl.filter(x => x.id !== id); save(); S.set(body()); } }] });
    }
  } });
  return S;
}
// Vorschlag für die Zeit: ein Blocker der Master-Woche an seiner gewohnten Zeit (an diesem Wochentag, sonst die erste),
// ein eigener Blocker an der nächsten freien Stelle des Tages (heute frühestens ab jetzt).
function insertGuess(it, k){
  const ms = it.slots.map(slotById).filter(Boolean), m = ms.find(x => x.days.includes(wdOf(k))) || ms[0];
  if (m) return [tmin(m.start), tmin(m.end)];
  const dur = clamp(it.dur || 60, MINP, DAY_END);
  let from = Math.max(dayS(), 8 * 60); if (k === today()) from = Math.max(from, Math.ceil((nowMin() + 1) / 15) * 15);
  const st = freeStart(dayList(k).map(y => [y.s, y.e]), Math.min(from, DAY_END - dur), dur);
  return [st, Math.min(DAY_END, st + dur)];
}
// Abfrage nach Tag und Uhrzeit. Darunter steht live, was dort überschrieben wird. lib = Sheet der Bibliothek (wird mit geschlossen).
function insertWhen(it, ks, lib){
  const f = { k: ED.sel && ks.includes(ED.sel.k) ? ED.sel.k : ks.includes(today()) ? today() : ks[0], own: false };
  [f.s, f.e] = insertGuess(it, f.k);
  let busy = false;
  const valid = () => f.s != null && f.e != null && f.e - f.s >= MINP;
  const durTxt = () => f.s == null || f.e == null ? '' : f.e > f.s ? fmtDur(f.e - f.s) : L('Ende vor Beginn', 'Ends before start');
  const info = () => {
    if (!valid()) return `<div class="gf">${L('Wähle Beginn und Ende. Das Ende muss nach dem Beginn liegen.', 'Pick a start and an end. The end must be after the start.')}</div>`;
    const r = overwrite(dayList(f.k), f.s, f.e), nm = l => l.map(y => q(y.p.title)).join(', ');
    if (!r.covered.length && !r.part.length) return `<div class="gf">${L('Dort ist frei, es wird nichts überschrieben.', 'That time is free, nothing gets replaced.')}</div>`;
    return `<div class="gf ins${r.covered.length ? ' warn' : ''}">${r.covered.length ? `<span>${L(`Wird komplett überschrieben: ${nm(r.covered)}`, `Replaced completely: ${nm(r.covered)}`)}</span>` : ''}${r.part.length ? `<span>${L(`Wird gekürzt: ${nm(r.part)}`, `Shortened: ${nm(r.part)}`)}</span>` : ''}<span class="muted">${L('Es wird nichts verschoben. Gilt nur für diesen Tag.', 'Nothing gets moved. This day only.')}</span></div>`;
  };
  const body = () => `<div class="grp" style="margin-top:4px"><div class="cell">${tile(it)}<span class="cg"><span class="ct">${esc(it.title)}</span></span></div></div>`
    + `<div class="gh">${L('Tag', 'Day')}</div><div class="grp"><div class="daypick">${ks.map(k => `<button class="${k === f.k ? 'on' : ''}" data-a="pday" data-v="${k}">${WD_S()[wdOf(k) - 1]}<b>${pd(k).getDate()}</b></button>`).join('')}</div></div>`
    + `<div class="gh">${L('Uhrzeit', 'Time')}</div><div class="grp"><div class="cell"><span class="cg">${L('Beginn', 'Starts')}</span><input type="time" name="start" value="${f.s == null ? '' : fmtT(f.s)}" required></div><div class="cell"><span class="cg">${L('Ende', 'Ends')}</span><input type="time" name="end" value="${f.e == null ? '' : fmtT(f.e)}" required></div><div class="cell"><span class="cg muted">${L('Dauer', 'Duration')}</span><span class="cv" id="idur">${durTxt()}</span></div></div>`
    + `<div id="iinfo">${info()}</div>`;
  const live = () => { const d = $('#idur', S.el), n = $('#iinfo', S.el); if (d) d.textContent = durTxt(); if (n) n.innerHTML = info(); };
  const go = async () => {
    if (busy) return;
    if (!valid()){ toast(L('Das Ende muss nach dem Beginn liegen.', 'The end must be after the start.')); const g = $('[name=end]', S.el), gg = g && g.closest('.grp'); if (gg){ gg.classList.add('shake'); setTimeout(() => gg.classList.remove('shake'), 400); } return; }
    busy = true;
    try { if (await applyInsert(it, f.k, f.s, f.e)){ S.close(); if (lib) lib.close(); } }
    finally { busy = false; }
  };
  const S = sheet({ title: L(`${it.title} einsetzen`, `Insert ${it.title}`), rightLabel: L('Einsetzen', 'Insert'), body: body(), onRight: go,
    onInput: (name, v) => {
      if (name !== 'start' && name !== 'end') return;
      const m = isTime(v) ? tmin(v) : null;
      if (name === 'start'){
        // Wie im Kalender: Ein neuer Beginn nimmt die Dauer mit
        const dur = f.s != null && f.e != null && f.e > f.s ? f.e - f.s : clamp(it.dur || 60, MINP, DAY_END);
        f.s = m; if (m != null){ f.e = Math.min(DAY_END, m + dur); const e = $('[name=end]', S.el); if (e) e.value = fmtT(f.e); }
      } else f.e = m;
      f.own = true; live();
    },
    on: { pday: el => { f.k = el.dataset.v; if (!f.own) [f.s, f.e] = insertGuess(it, f.k); S.set(body()); } } });
  return S;
}
// Einsetzen: überschreibt, was in [s, e) liegt, und verschiebt nichts. Wird ein Blocker komplett überschrieben, kommt vorher ein Hinweis.
async function applyInsert(it, k, s, e){
  e = Math.min(DAY_END, e);
  const list = dayList(k), r = overwrite(list, s, e), t = it.title, n = r.covered.length, names = r.covered.map(y => q(y.p.title)).join(', ');
  if (n){
    haptic('warn');
    const ok = await choose({
      title: n === 1 ? L(`${names} wird komplett überschrieben`, `${names} will be replaced completely`) : L(`${n} Blocker werden komplett überschrieben`, `${n} blocks will be replaced completely`),
      msg: L(`${n === 1 ? '' : names + ': '}${n === 1 ? 'Er fällt' : 'Sie fallen'} am ${fD(k, { wd: 'long' })} weg, ${q(t)} kommt an ${n === 1 ? 'seine' : 'ihre'} Stelle. Es wird nichts verschoben, und es gilt nur für diesen Tag.`,
        `${n === 1 ? '' : names + ': '}${n === 1 ? 'It is' : 'They are'} removed on ${fD(k, { wd: 'long' })}, ${q(t)} takes ${n === 1 ? 'its' : 'their'} place. Nothing gets moved, and it applies to this day only.`),
      buttons: [{ label: L('Überschreiben', 'Replace'), v: 1, cls: 'b' }, { label: L('Abbrechen', 'Cancel'), v: null }] });
    if (!ok) return false;
  }
  // Steht der Blocker in der Master-Woche, gehört die Kopie zu ihm (dann zeigt sie seine wiederkehrenden To-Dos)
  const ms = it.slots.map(slotById).filter(Boolean), m = ms.find(x => x.days.includes(wdOf(k))) || ms[0] || null;
  const nx = { id: uid(), s, e, add: true, src: m ? m.id : null, rt: !!m, p: { title: it.title, desc: it.desc, color: it.color, icon: it.icon } };
  const msg = L(`${q(t)} eingesetzt: ${fD(k)}, ${fR(s, e)}`, `${q(t)} inserted: ${fD(k)}, ${fR(s, e)}`) + overInfo(r);
  if (!ED.on) edEnter();
  ED.cut = ED.dup = null;
  keepView(() => withUndo(msg, () => {
    const c = commitDay(k, [...r.out, nx]);
    ED.sel = { k, id: c.ids[nx.id] || nx.id };
    if (it.tpl){ const x = D.tpl.find(y => y.id === it.tpl); if (x){ x.at = Date.now(); D.tpl.sort((a, b) => b.at - a.at); } }
  }));
  haptic('ok');
  revealSel();
  return true;
}
// Den ausgewählten Blocker in der Woche sichtbar machen, falls er außerhalb des Bildschirms liegt
function revealSel(){
  const el = ED.sel && blockEl(ED.sel.k, ED.sel.id), hd = $('.wk-h', page); if (!el || !hd) return;
  const r = el.getBoundingClientRect(), top = hd.getBoundingClientRect().bottom + 16, bot = Math.min(tabsEl.getBoundingClientRect().top, innerHeight) - 24;
  if (r.top >= top && r.bottom <= bot) return;
  scroller.scrollTop += r.top - top - Math.max(0, (bot - top - r.height) / 3);
  onScroll();
}
// Einen Blocker als eigenen Blocker merken, damit er später schnell eingesetzt werden kann
function rememberTpl(k, id){
  const o = findOcc(k, id); if (!o) return;
  tplAdd(D.tpl, { title: o.title, desc: o.desc || '', color: o.color, icon: o.icon, dur: tmin(o.end) - tmin(o.start) });
  save(); toast(L(`${q(o.title)} liegt jetzt unter ＋ bei deinen eigenen Blockern`, `${q(o.title)} is now under ＋ with your blocks`));
}
function cutTo(g){
  const c = ED.cut; if (!c) return;
  const x = dayList(c.k).find(y => y.id === c.id); if (!x) return;
  const [lo, hi] = cutRange(x);
  c.at = clamp(snapM(yToMin(g.ly)), lo, hi);
  const el = blockEl(c.k, c.id), cl = el && $('.cutl', el);
  if (cl){ cl.style.top = `${(c.at - Math.max(x.s, WK.H0 * 60)) * PPM}px`; const b = $('.tbub', cl); if (b) b.textContent = fT(c.at); }
}
// Automatisch scrollen, wenn der Finger an den oberen oder unteren Rand kommt
let autoV = 0, autoR = 0;
function autoEdge(g){
  const hd = $('.wk-h', page); if (!hd) return;
  const top = hd.getBoundingClientRect().bottom, bar = $('.edbar', edbar), Z = 56;
  const bot = Math.min(tabsEl.getBoundingClientRect().top, bar ? bar.getBoundingClientRect().top : innerHeight);
  autoV = g.ly < top + Z ? -Math.min(18, Math.ceil((top + Z - g.ly) / Z * 12)) : g.ly > bot - Z ? Math.min(18, Math.ceil((g.ly - bot + Z) / Z * 12)) : 0;
  if (autoV && !autoR) autoR = requestAnimationFrame(autoTick);
}
function autoTick(){
  autoR = 0;
  if (!G || !autoV) return;
  const before = scroller.scrollTop;
  scroller.scrollTop += autoV;
  if (lockY !== null) lockY = scroller.scrollTop;
  if (scroller.scrollTop !== before){ onScroll(); step(G); }
  autoR = requestAnimationFrame(autoTick);
}
function stopAuto(){ autoV = 0; if (autoR) cancelAnimationFrame(autoR); autoR = 0; }
