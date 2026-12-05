/* ---------- Productivity: erledigte To-Dos und alle offenen To-Dos ---------- */
const PRIO = () => [[0, L('Keine', 'None')], [1, L('Niedrig', 'Low')], [2, L('Mittel', 'Medium')], [3, L('Hoch', 'High')]];
const prioMark = p => p ? `<span class="prio p${p}" aria-label="${L('Priorität', 'Priority')} ${p}">${'!'.repeat(p)}</span>` : '';
const flagMark = f => f ? `<span class="flg" aria-label="${L('Markiert', 'Flagged')}">${I('flag')}</span>` : '';
const wkLabel = ws => { const n = kw(addD(ws, D.set.ws === 7 ? 1 : 0)); return LANG === 'en' ? `Week ${n}` : `KW ${n}`; };
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const ring = (p, c, txt) => `<div class="ring" style="--p:${clamp(p, 0, 100)};--c:${c}"><b>${txt}</b></div>`;

// Diese Woche: erledigt (gezählt, nicht gespeichert) und noch offen in den Blockern ab heute
function weekCount(){
  const t = today(), days = weekKeys(wkStart(t)), done = doneIn(days);
  let open = 0;
  for (const k of days){
    if (k < t) { for (const o of occ(k)) if (!o.skipped) open += todosAt(k, o.id).length; continue; }
    for (const o of occ(k)) if (!o.skipped) for (const it of todoItems(o)) if (!it.done) open++;
  }
  return { done, open };
}
VIEWS.prod = () => {
  const w = weekCount(), all = D.stat.n, td = doneIn([today()]);
  let h = `<h1 class="lt">Productivity</h1>`;
  h += `<div class="kpis">`
    + `<div class="kpi">${ring(pct(w.done, w.done + w.open), 'var(--tint)', w.done + w.open ? `${w.done}<small>/${w.done + w.open}</small>` : '0')}<div class="kl">${L('Diese Woche', 'This week')}</div><div class="ks">${w.done + w.open ? L(`${pct(w.done, w.done + w.open)} % erledigt`, `${pct(w.done, w.done + w.open)}% done`) : L('Noch nichts geplant', 'Nothing planned yet')}</div></div>`
    + `<div class="kpi"><div class="big">${all}</div><div class="kl">${L('Insgesamt erledigt', 'Done in total')}</div><div class="ks">${td ? L(`Heute ${td}`, `Today ${td}`) : L('Heute noch keins', 'None today yet')}</div></div></div>`;
  h += `<div class="gf">${L('Erledigte To-Dos werden nur gezählt und danach gelöscht.', 'Completed to-dos are only counted, then deleted.')}</div>`;
  h += topCard();
  h += todoPane();
  return { title: 'Productivity', body: h };
};
// Wie dringend eine Deadline ist: rot = überfällig oder unter 24 Std., orange = unter 3 Tagen
const dlCls = (ms, now = Date.now()) => ms - now < 864e5 ? 'late' : ms - now < 3 * 864e5 ? 'soon' : '';
const dlWhen = t => `${rel(t.due)}${t.dueT ? ', ' + fT(t.dueT) : ''}`;
// Die wichtigste offene Aufgabe groß oben: Priorität, Markierung und Deadline zusammen gewichtet
function topCard(){
  const now = Date.now(), t = D.todos.slice().sort((a, b) => byImp(a, b, now))[0];
  if (!t || !imp(t, now)) return '';
  const d = dueAt(t), o = atOcc(t);
  let sub = d ? `Deadline ${dlWhen(t)}` : o ? `${rel(o.date)} · ${fT(o.start)} · ${esc(o.title)}` : t.prio ? L(`Priorität ${PRIO()[t.prio][1].toLowerCase()}`, `${PRIO()[t.prio][1]} priority`) : L('Markiert', 'Flagged');
  const fr = d && d > t.created ? clamp((now - t.created) / (d - t.created), 0, 1) : 0;
  return `<div class="topc glass ${d ? dlCls(d, now) : ''}"><div class="tk">${L('Am wichtigsten', 'Most important')}</div>`
    + `<div class="tr2"><button class="ck gray" data-a="todoDone" data-id="${t.id}" aria-label="${L('Erledigt', 'Done')}">${I('check', 'cm')}</button>`
    + `<button class="cg" data-a="openTodo" data-id="${t.id}"><span class="tt">${flagMark(t.flag)}${prioMark(t.prio)}${esc(t.title)}</span><span class="ts">${sub}</span></button></div>`
    + (d ? `<div class="tl2"><b>${leftTxt(d, now)}</b>${fr ? `<span class="bar"><i style="width:${Math.round(fr * 100)}%"></i></span>` : ''}</div>` : '') + `</div>`;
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
A.asPick = el => {
  const a = ui.assign; if (!a) return;
  const o = findOcc(el.dataset.d, el.dataset.id); if (!o || o.skipped) return;
  if (!D.todos.find(x => x.id === a.id)){ ui.assign = null; render(); return; }
  ui.assign = null;
  assignTo(a.id, { date: o.date, slot: o.id });
  switchTab('prod');
};
A.asCancel = () => { ui.assign = null; switchTab('prod'); };

/* ---------- To-Dos (Deadlines, nach Woche und nach Wichtigkeit) ---------- */
// Optionen für das nächste neue To-Do: Priorität, Markierung, Deadline
ui.nt = { prio: 0, flag: 0, dl: false };
function todoPane(){
  const n = ui.nt;
  return `<div class="grp ntg" style="margin-top:16px"><div class="cell"><span class="ck dash"></span><input class="fi" id="newTodo" placeholder="${L('Neues To-Do', 'New to-do')}" maxlength="200" enterkeyhint="done" autocomplete="off" data-enter="addTodo"><button class="nb" data-a="addTodo">${L('Hinzufügen', 'Add')}</button></div>`
    + `<div class="nto"><button class="chip2${n.prio ? ' on' : ''}" data-a="ntPrio">${n.prio ? `<span class="prio p${n.prio}">${'!'.repeat(n.prio)}</span>${PRIO()[n.prio][1]}` : `${I('flash')}${L('Priorität', 'Priority')}`}</button>`
    + `<button class="chip2 fl${n.flag ? ' on' : ''}" data-a="ntFlag">${I('flag')}${L('Markieren', 'Flag')}</button>`
    + `<button class="chip2${n.dl ? ' on' : ''}" data-a="ntDl">${I('alarm')}Deadline</button></div>`
    + `<div class="ntd${n.dl ? ' on' : ''}"><input type="date" id="ntDue" value="${n.due || addD(today(), 1)}"><input type="time" id="ntDueT" value="${n.dueT || '18:00'}"></div></div>`
    + `<div id="tdl">${todoList()}</div>`;
}
A.ntPrio = el => { ui.nt.prio = (ui.nt.prio + 1) % 4; const p = ui.nt.prio; el.classList.toggle('on', !!p); el.innerHTML = p ? `<span class="prio p${p}">${'!'.repeat(p)}</span>${PRIO()[p][1]}` : `${I('flash')}${L('Priorität', 'Priority')}`; };
A.ntFlag = el => { ui.nt.flag = ui.nt.flag ? 0 : 1; el.classList.toggle('on', !!ui.nt.flag); };
A.ntDl = el => { ui.nt.dl = !ui.nt.dl; el.classList.toggle('on', ui.nt.dl); const r = $('.ntd', page); if (r) r.classList.toggle('on', ui.nt.dl); };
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
  else h += `<div class="gf">${L(`Tippe auf ${I('wstart', 'xs')} und dann in der Woche auf einen Blocker. Priorität, Markierung, Deadline und Notiz setzt du per Antippen.`, `Tap ${I('wstart', 'xs')}, then tap a block in the week. Tap a to-do to set its priority, flag, deadline and note.`)}</div>`;
  return h;
}
function todoRow(t, o){
  let sub = '', cls = '';
  const d = dueAt(t), now = Date.now();
  if (o){ const dd = diffD(today(), o.date); sub = `${rel(o.date)} · ${fT(o.start)} · ${esc(o.title)}`; cls = dd < 0 ? 'late' : dd === 0 ? 'today' : ''; if (dd < 0) sub = L('Verpasst: ', 'Missed: ') + sub; }
  else if (t.at){ sub = L('Blocker fällt aus, neu einplanen', 'Block was cancelled, plan again'); cls = 'warn'; }
  if (d){ const x = `${dlWhen(t)} · ${leftTxt(d, now, true)}`; sub = sub && !t.due ? sub : o ? `${x} · ${fT(o.start)} ${esc(o.title)}` : x; cls = dlCls(d, now); }
  if (!sub && t.note) sub = esc(t.note.split('\n')[0]);
  return `<div class="cell${t.flag ? ' fgd' : ''}" data-row="${t.id}"><button class="ck gray" data-a="todoDone" data-id="${t.id}" aria-label="${L('Erledigt', 'Done')}">${I('check', 'cm')}</button><button class="cg" data-a="openTodo" data-id="${t.id}"><span class="ct">${flagMark(t.flag)}${prioMark(t.prio)}${esc(t.title)}</span>${sub ? `<span class="cs ${cls}">${sub}</span>` : ''}</button><button class="ib t" data-a="assignTodo" data-id="${t.id}" aria-label="${L('Blocker zuweisen', 'Assign block')}">${I('wstart')}</button></div>`;
}
const refreshTodos = () => render();
A.addTodo = () => {
  const inp = $('#newTodo'); if (!inp) return;
  const v = inp.value.trim();
  if (!v){ inp.focus(); return; }
  const n = ui.nt, due = n.dl && $('#ntDue') ? $('#ntDue').value : '', dueT = n.dl && $('#ntDueT') ? $('#ntDueT').value : '';
  if (n.dl && !isKey(due)){ toast(L('Bitte ein Datum für die Deadline wählen.', 'Please choose a date for the deadline.')); return; }
  D.todos.push(newTodo(v.slice(0, 200), null, n.prio, { flag: n.flag, due: n.dl ? due : null, dueT: n.dl && isTime(dueT) ? dueT : null })); save();
  if (n.dl){ n.due = due; n.dueT = isTime(dueT) ? dueT : null; }
  ui.nt = { prio: 0, flag: 0, dl: false, due: n.due, dueT: n.dueT };
  inp.value = ''; refreshTodos();
  const f = $('#newTodo'); if (f) f.focus();
};
A.todoDone = el => { if (el.dataset.busy) return; el.dataset.busy = '1'; el.classList.add('on'); const c = el.closest('.cell'); if (c) c.classList.add('bye'); setTimeout(() => doneTodo(el.dataset.id), 300); };
A.openTodo = el => todoSheet(el.dataset.id);
A.assignTodo = el => startAssign(el.dataset.id);
// To-Do einem Termin zuordnen (oder mit null lösen) und Bescheid geben
function assignTo(id, at){
  const t = D.todos.find(x => x.id === id); if (!t) return;
  t.at = at; save(); refreshAll();
  if (at){ const o = atOcc(t); if (o) toast(L(`Eingeplant: ${rel(at.date)}, ${fT(o.start)} ${o.title}`, `Planned: ${rel(at.date)}, ${fT(o.start)} ${o.title}`)); }
}
