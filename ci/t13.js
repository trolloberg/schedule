// 4.3: Aufgaben priorisiert und mit Deadline, zwei davon im laufenden Blocker, Productivity zeigen, Widget-Daten an die App schicken
// (die App legt im Debug-Build Bilder beider Widgets in Library/Caches ab: „!“ statt Fahnen)
(function () {
  const out = { step: 't13' };
  try {
    __skipTut();
    if (!D.slots.length) loadSample();
    __clock(1, 15, 40);
    if (!D.todos.some(function (t) { return t.title === 'Steuererklärung abgeben'; })) {
      D.todos.push(newTodo('Steuererklärung abgeben', null, 1, { due: today(), dueT: '17:30' }));
      D.todos.push(newTodo('Geschenk für Lena', null, 0, { due: addD(today(), 3) }));
      const o = occ(today()).filter(function (x) { return !x.skipped && tmin(x.start) <= 15 * 60 + 40 && tmin(x.end) > 15 * 60 + 40; })[0];
      if (o) {
        D.todos.push(newTodo('Präsentation fertig machen', { date: today(), slot: o.id }, 1));
        D.todos.push(newTodo('Mails beantworten', { date: today(), slot: o.id }));
      }
      save();
    }
    switchTab('prod');
    out.todos = D.todos.length; out.top = !!document.querySelector('.topc'); out.red = document.querySelectorAll('.topc.soon, .topc.late, .cs.soon').length;
    widgetSync();
    setTimeout(function () { __log({ step: 't13-later', widget: widgetStat(), top: (document.querySelector('.topc') || {}).innerText }); }, 2500);
  } catch (e) { out.error = String((e && e.stack) || e); }
  __log(out);
})();
