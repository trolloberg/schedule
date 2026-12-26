/* ---------- Productivity: erledigte To-Dos und alle offenen To-Dos ---------- */
// Seit 4.3: Priorität ist nur an oder aus, Markieren gibt es nicht mehr. Ein dezentes „!“ steht bei priorisierten To-Dos
// und bei To-Dos mit Deadline (t = To-Do oder Eintrag aus todoItems mit mk)
const impMark = t => (t && (t.mk ?? marked(t))) ? `<span class="prio" aria-label="${t.prio ? L('Priorisiert', 'Prioritized') : 'Deadline'}">!</span>` : '';
const wkLabel = ws => { const n = kw(addD(ws, D.set.ws === 7 ? 1 : 0)); return LANG === 'en' ? `Week ${n}` : `KW ${n}`; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const ring = (p, c, txt) => `<div class="ring" style="--p:${clamp(p, 0, 100)};--c:${c}"><b>${txt}</b></div>`;

// Diese Woche: erledigt (gezählt) und noch offen: in den Blockern ab heute, verpasste einmalige der letzten Tage
// und (seit 4.3) To-Dos mit Deadline in dieser Woche, die in keinem Blocker der Woche liegen
function weekOpen(){
  const t = today(), days = weekKeys(wkStart(t)), out = [], seen = new Set();
  for (const k of days) for (const o of occ(k)){
    if (o.skipped) continue;
    const its = k < t ? todosAt(k, o.id).map(x => ({ kind: 't', id: x.id, title: x.title, prio: x.prio ? 1 : 0, mk: marked(x) })) : todoItems(o).filter(x => !x.done);
    for (const it of its){ out.push({ k, o, it }); if (it.kind === 't') seen.add(it.id); }
  }
  for (const x of D.todos) if (x.due && days.includes(x.due) && !seen.has(x.id)) out.push({ k: x.due, o: null, it: { kind: 't', id: x.id, title: x.title, prio: x.prio ? 1 : 0, mk: true }, t: x });
  return out;
}
function weekCount(){ return { done: doneIn(weekKeys(wkStart(today()))), open: weekOpen().length }; }
VIEWS.prod = () => {
  const w = weekCount(), all = D.stat.n, td = doneIn([today()]);
  let h = `<h1 class="lt">Productivity</h1>`;
  h += `<div class="kpis">`
    + `<button class="kpi tap" data-a="weekSheet" aria-label="${L('Diese Woche: offene und erledigte To-Dos', 'This week: open and completed to-dos')}">${ring(pct(w.done, w.done + w.open), 'var(--tint)', w.done + w.open ? `${w.done}<small>/${w.done + w.open}</small>` : '0')}<div class="kl">${L('Diese Woche', 'This week')}${I('chevR', 'kc')}</div><div class="ks">${w.done + w.open ? L(`${pct(w.done, w.done + w.open)} % erledigt`, `${pct(w.done, w.done + w.open)}% done`) : L('Noch nichts geplant', 'Nothing planned yet')}</div></button>`
    + `<div class="kpi"><div class="big">${all}</div><div class="kl">${L('Insgesamt erledigt', 'Done in total')}</div><div class="ks">${td ? L(`Heute ${td}`, `Today ${td}`) : L('Heute noch keins', 'None today yet')}</div></div></div>`;
  h += `<div class="gf">${L('Erledigte To-Dos werden nur gezählt und danach gelöscht.', 'Completed to-dos are only counted, then deleted.')}</div>`;
  h += topCard();
  h += todoPane();
  return { title: 'Productivity', body: h };
};
const dlWhen = t => `${rel(t.due)}${t.dueT ? ', ' + fT(t.dueT) : ''}`;
// Die wichtigste offene Aufgabe groß oben: priorisiert und Deadline zusammen gewichtet. Seit 4.3 ohne rote Schrift:
// die Restzeit und ein „!“ reichen.
function topCard(){
  const now = Date.now(), t = D.todos.slice().sort((a, b) => byImp(a, b, now))[0];
  if (!t || !imp(t, now)) return '';
  const d = dueAt(t), o = atOcc(t);
  let sub = d ? `Deadline ${dlWhen(t)}` : o ? `${rel(o.date)} · ${fT(o.start)} · ${esc(o.title)}` : L('Priorisiert', 'Prioritized');
  const fr = d && d > t.created ? clamp((now - t.created) / (d - t.created), 0, 1) : 0;
  return `<div class="topc glass"><div class="tk">${L('Am wichtigsten', 'Most important')}</div>`
    + `<div class="tr2"><button class="ck gray" data-a="todoDone" data-id="${t.id}" aria-label="${L('Erledigt', 'Done')}">${I('check', 'cm')}</button>`
    + `<button class="cg" data-a="openTodo" data-id="${t.id}"><span class="tt">${impMark(t)}${esc(t.title)}</span><span class="ts">${sub}</span></button></div>`
    + (d ? `<div class="tl2"><b>${leftTxt(d, now)}</b>${fr ? `<span class="bar"><i style="width:${Math.round(fr * 100)}%"></i></span>` : ''}</div>` : '') + `</div>`;
}
A.weekSheet = () => weekSheet();
// „Diese Woche“ antippen: alle offenen und erledigten To-Dos der laufenden Woche, offene nach Tag geordnet
function weekSheet(){
  const body = () => {
    const t = today(), ws = wkStart(t), days = weekKeys(ws), open = weekOpen(), w = weekCount(), now = Date.now();
    const done = D.log.filter(x => days.includes(dkey(new Date(x.at)))).sort((a, b) => b.at - a.at), extra = Math.max(0, w.done - done.length);
    const all = w.done + w.open;
    let h = `<div class="wsum glass">${ring(pct(w.done, all), 'var(--tint)', all ? `${w.done}<small>/${all}</small>` : '0')}<div class="cg"><div class="wst">${wkLabel(ws)} · ${fD(days[0], { wd: false })} – ${fD(days[6], { wd: false })}</div>`
      + `<div class="wss">${all ? L(`${w.done} erledigt, ${w.open} offen`, `${w.done} done, ${w.open} open`) : L('In dieser Woche stehen noch keine To-Dos.', 'No to-dos this week yet.')}</div></div></div>`;
    h += `<div class="gh">${L('Offen', 'Open')}<span>${w.open}</span></div>`;
    if (!open.length) h += `<div class="grp"><div class="cell"><span class="cg muted">${all ? L('Alles erledigt. Stark!', 'All done. Nice!') : L('Nichts offen.', 'Nothing open.')}</span></div></div>`;
    for (const k of days){
      const l = open.filter(x => x.k === k); if (!l.length) continue;
      h += `<div class="gh sm">${rel(k, { wd: 'long' })}${k < t ? ` · ${L('verpasst', 'missed')}` : ''}</div><div class="grp">` + l.map(x => {
        const sub = x.o ? `${fT(x.o.start)} · ${esc(x.o.title)}` : `Deadline ${x.t.dueT ? fT(x.t.dueT) : L('bis Tagesende', 'end of day')} · ${leftTxt(dueAt(x.t), now, true)}`;
        return `<div class="cell"><button class="ck gray" data-a="wDone" data-k="${x.it.kind}" data-d="${x.k}" data-o="${x.o ? esc(x.o.id) : ''}" data-id="${esc(x.it.id)}" aria-label="${L('Erledigt', 'Done')}">${I('check', 'cm')}</button>`
          + `<button class="cg" data-a="wOpen" data-d="${x.k}" data-o="${x.o ? esc(x.o.id) : ''}" data-id="${esc(x.it.id)}"><span class="ct">${impMark(x.it)}${esc(x.it.title)}</span><span class="cs">${sub}</span></button>`
          + (x.o ? `<span class="wdot ${cc(x.o.color)}"></span>` : '') + `</div>`;
      }).join('') + `</div>`;
    }
    h += `<div class="gh">${L('Erledigt', 'Done')}<span>${w.done}</span></div><div class="grp">`;
    h += done.map(x => `<div class="cell wdn"><span class="ck on">${I('check', 'cm')}</span><span class="cg"><span class="ct">${esc(x.t)}</span><span class="cs">${WD_S()[wdOf(dkey(new Date(x.at))) - 1]}, ${fT(new Date(x.at).getHours() * 60 + new Date(x.at).getMinutes())}${x.b ? ` · ${esc(x.b)}` : ''}</span></span></div>`).join('');
    if (extra) h += `<div class="cell"><span class="cg muted">${L(extra === 1 ? '1 weiteres erledigt (vor dem Update nur gezählt)' : `${extra} weitere erledigt (vor dem Update nur gezählt)`, extra === 1 ? '1 more done (only counted before the update)' : `${extra} more done (only counted before the update)`)}</span></div>`;
    if (!w.done) h += `<div class="cell"><span class="cg muted">${L('Noch nichts erledigt.', 'Nothing done yet.')}</span></div>`;
    h += `</div><div class="gf">${L('Erledigte To-Dos bleiben hier bis zum Ende der Woche sichtbar. Antippen öffnet den Blocker.', 'Completed to-dos stay visible here until the end of the week. Tap to open the block.')}</div>`;
    return h;
  };
  const S = sheet({ title: L('Diese Woche', 'This week'), body: body(), on: {
    wDone: el => {
      const k = el.dataset.d, oid = el.dataset.o, id = el.dataset.id;
      el.classList.add('on'); const c = el.closest('.cell'); if (c) c.classList.add('bye');
      setTimeout(() => { if (el.dataset.k === 'r'){ checkRt(k, oid, id, true); save(); refreshAll(); } else doneTodo(id); }, 260);
    },
    wOpen: el => { if (el.dataset.o && findOcc(el.dataset.d, el.dataset.o)) openOcc(el.dataset.d, el.dataset.o); else todoSheet(el.dataset.id); }
  } });
  S.refresh = () => S.set(body());
}
A.goTodos = () => switchTab('prod');

/* ---------- To-Do einem Blocker zuordnen: Wochenansicht, ein Tipp auf einen Blocker ---------- */
function startAssign(id){
  const t = D.todos.find(x => x.id === id); if (!t) return;
  if (ED.on) edExit(false);
  ui.assign = { id };
  const o = t.at ? atOcc(t) : null;
  ui.week = o ? wkStart(o.date) : wkStart(today());
  if (ui.tab !== 'week') switchTab('week'); else render();
  scrollWeekToNow();
}
// Seit 4.3: Nach dem Zuordnen öffnet sich der Blocker (mit dem To-Do darin), nicht mehr die To-Do-Übersicht
A.asPick = el => {
  const a = ui.assign; if (!a) return;
  const o = findOcc(el.dataset.d, el.dataset.id); if (!o || o.skipped) return;
  if (!D.todos.find(x => x.id === a.id)){ ui.assign = null; render(); return; }
  ui.assign = null;
  assignTo(a.id, { date: o.date, slot: o.id }, false);
  openOcc(o.date, o.id);
};
// Freie Stelle antippen: neuer Blocker an diesem Tag ab dieser Uhrzeit, das To-Do kommt hinein, danach öffnet er sich
A.asNew = (el, e) => {
  if (!ui.assign || !WK) return;
  const m = e && e.clientY != null && $('.wk-b', page) ? clamp(snapM(yToMin(e.clientY)), 0, DAY_END - 15) : null;
  slotEditor({ mode: 'newWeek', day: el.dataset.d, at: m, ...asAdd() });
};
// Für neue Blocker im Zuordnen-Modus: Nach dem Anlegen das To-Do hineinlegen und den Blocker öffnen
function asAdd(){
  const a = ui.assign; if (!a) return {};
  const id = a.id;
  return { onAdd: (k, sid) => { ui.assign = null; if (D.todos.find(x => x.id === id)) assignTo(id, { date: k, slot: sid }, false); setTimeout(() => openOcc(k, sid), 80); } };
}
A.asCancel = () => { ui.assign = null; switchTab('prod'); };

/* ---------- To-Dos (Deadlines, nach Woche und nach Wichtigkeit) ---------- */
// Optionen für das nächste neue To-Do: priorisiert (an/aus) und Deadline
ui.nt = { prio: 0, dl: false };
function todoPane(){
  const n = ui.nt;
  return `<div class="grp ntg" style="margin-top:16px"><div class="cell"><span class="ck dash"></span><input class="fi" id="newTodo" placeholder="${L('Neues To-Do', 'New to-do')}" maxlength="200" enterkeyhint="done" autocomplete="off" writingsuggestions="false" data-enter="addTodo"><button class="nb" data-a="addTodo">${L('Hinzufügen', 'Add')}</button></div>`
    + `<div class="nto"><button class="chip2${n.prio ? ' on' : ''}" data-a="ntPrio" aria-pressed="${!!n.prio}"><span class="prio">!</span>${L('Priorisieren', 'Prioritize')}</button>`
    + `<button class="chip2${n.dl ? ' on' : ''}" data-a="ntDl" aria-pressed="${!!n.dl}">${I('alarm')}Deadline</button></div>`
    + `<div class="ntd${n.dl ? ' on' : ''}"><input type="date" id="ntDue" value="${n.due || addD(today(), 1)}"><input type="time" id="ntDueT" value="${n.dueT || '18:00'}"></div></div>`
    + `<div id="tdl">${todoList()}</div>`;
}
A.ntPrio = el => { ui.nt.prio = ui.nt.prio ? 0 : 1; el.classList.toggle('on', !!ui.nt.prio); el.setAttribute('aria-pressed', String(!!ui.nt.prio)); };
A.ntDl = el => { ui.nt.dl = !ui.nt.dl; el.classList.toggle('on', ui.nt.dl); el.setAttribute('aria-pressed', String(ui.nt.dl)); const r = $('.ntd', page); if (r) r.classList.toggle('on', ui.nt.dl); };
function todoList(){
  const cur = wkStart(today()), now = Date.now(), open = D.todos, un = [], wk = new Map(), dl = [];
  for (const t of open){
    if (t.due){ dl.push(t); continue; }
    const o = atOcc(t); if (o){ const w = wkStart(o.date); if (!wk.has(w)) wk.set(w, []); wk.get(w).push({ t, o }); } else un.push(t);
  }
  let h = '';
  // Deadlines: was zuerst fällig ist, steht oben, mit der Zeit, die noch bleibt
  if (dl.length){
    dl.sort((a, b) => dueAt(a) - dueAt(b) || byImp(a, b, now));
    h += `<div class="gh">Deadlines<span>${dl.length}</span></div><div class="grp">${dl.map(t => todoRow(t, atOcc(t))).join('')}</div>`;
  }
  for (const w of [...wk.keys()].sort()){
    const l = wk.get(w).sort((a, b) => byImp(a.t, b.t, now) || a.o.date.localeCompare(b.o.date) || tmin(a.o.start) - tmin(b.o.start));
    const name = w < cur ? `${L('Verpasst', 'Missed')} · ${wkLabel(w)}` : w === cur ? L('Diese Woche', 'This week') : w === addD(cur, 7) ? L('Nächste Woche', 'Next week') : `${wkLabel(w)} · ${fD(w, { wd: false })}`;
    h += `<div class="gh">${name}<span>${l.length}</span></div><div class="grp">${l.map(x => todoRow(x.t, x.o)).join('')}</div>`;
  }
  un.sort((a, b) => byImp(a, b, now));
  if (un.length) h += `<div class="gh">${L('Ohne Blocker', 'No block yet')}<span>${un.length}</span></div><div class="grp">${un.map(t => todoRow(t, null)).join('')}</div>`;
  if (!open.length) h += `<div class="empty"><b>${D.stat.n ? L('Alles erledigt', 'All done') : L('Noch keine To-Dos', 'No to-dos yet')}</b>${D.stat.n ? L('Stark!', 'Nice!') : L('Schreib oben auf, was ansteht. Danach ordnest du jedes To-Do einem Blocker zu oder gibst ihm eine Deadline.', 'Write down what’s coming up. Then assign each to-do to a block or give it a deadline.')}</div>`;
  else h += `<div class="gf">${L(`Tippe auf ${I('wstart', 'xs')} und dann in der Woche auf einen Blocker oder eine freie Stelle. Priorisieren, Deadline und Notiz setzt du per Antippen.`, `Tap ${I('wstart', 'xs')}, then tap a block or an empty spot in the week. Tap a to-do to prioritize it, set a deadline or a note.`)}</div>`;
  return h;
}
// Eine Zeile der To-Do-Liste. Seit 4.3 ohne rote Schrift: Deadlines zeigen die Restzeit, Wichtiges ein „!“
function todoRow(t, o){
  let sub = '', cls = '';
  const d = dueAt(t), now = Date.now();
  if (o){ const dd = diffD(today(), o.date); sub = `${rel(o.date)} · ${fT(o.start)} · ${esc(o.title)}`; cls = dd === 0 ? 'today' : ''; if (dd < 0) sub = L('Verpasst: ', 'Missed: ') + sub; }
  else if (t.at){ sub = L('Blocker fällt aus, neu einplanen', 'Block was cancelled, plan again'); cls = 'warn'; }
  if (d){ const x = `${dlWhen(t)} · ${leftTxt(d, now, true)}`; sub = o ? `${x} · ${fT(o.start)} ${esc(o.title)}` : x; cls = ''; }
  if (!sub && t.note) sub = esc(t.note.split('\n')[0]);
  return `<div class="cell" data-row="${t.id}"><button class="ck gray" data-a="todoDone" data-id="${t.id}" aria-label="${L('Erledigt', 'Done')}">${I('check', 'cm')}</button><button class="cg" data-a="openTodo" data-id="${t.id}"><span class="ct">${impMark(t)}${esc(t.title)}</span>${sub ? `<span class="cs ${cls}">${sub}</span>` : ''}</button><button class="ib t" data-a="assignTodo" data-id="${t.id}" aria-label="${L('Blocker zuweisen', 'Assign block')}">${I('wstart')}</button></div>`;
}
const refreshTodos = () => render();
A.addTodo = () => {
  const inp = $('#newTodo'); if (!inp) return;
  const v = inp.value.trim();
  if (!v){ inp.focus(); return; }
  const n = ui.nt, due = n.dl && $('#ntDue') ? $('#ntDue').value : '', dueT = n.dl && $('#ntDueT') ? $('#ntDueT').value : '';
  if (n.dl && !isKey(due)){ toast(L('Bitte ein Datum für die Deadline wählen.', 'Please choose a date for the deadline.')); return; }
  D.todos.push(newTodo(v.slice(0, 200), null, n.prio, { due: n.dl ? due : null, dueT: n.dl && isTime(dueT) ? dueT : null })); save();
  if (n.dl){ n.due = due; n.dueT = isTime(dueT) ? dueT : null; }
  ui.nt = { prio: 0, dl: false, due: n.due, dueT: n.dueT };
  inp.value = ''; refreshTodos();
  const f = $('#newTodo'); if (f) f.focus();
};
A.todoDone = el => { if (el.dataset.busy) return; el.dataset.busy = '1'; el.classList.add('on'); const c = el.closest('.cell'); if (c) c.classList.add('bye'); setTimeout(() => doneTodo(el.dataset.id), 300); };
A.openTodo = el => todoSheet(el.dataset.id);
A.assignTodo = el => startAssign(el.dataset.id);
// To-Do einem Termin zuordnen (oder mit null lösen) und Bescheid geben
function assignTo(id, at, say = true){
  const t = D.todos.find(x => x.id === id); if (!t) return;
  t.at = at; save(); refreshAll();
  if (at && say){ const o = atOcc(t); if (o) toast(L(`Eingeplant: ${rel(at.date)}, ${fT(o.start)} ${o.title}`, `Planned: ${rel(at.date)}, ${fT(o.start)} ${o.title}`)); }
}
