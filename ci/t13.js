// 4.1: Aufgabe mit Priorität, Markierung und Deadline, Productivity zeigen, Widget-Daten an die App schicken
// (die App legt im Debug-Build Bilder beider Widgets in Library/Caches ab)
(function () {
  const out = { step: 't13' };
  try {
    __skipTut();
    if (!D.slots.length) loadSample();
    __clock(1, 15, 40);
    if (!D.todos.some(function (t) { return t.title === 'Steuererklärung abgeben'; })) {
      D.todos.push(newTodo('Steuererklärung abgeben', null, 3, { flag: 1, due: today(), dueT: '17:30' }));
      D.todos.push(newTodo('Geschenk für Lena', null, 2, { due: addD(today(), 3) }));
      save();
    }
    switchTab('prod');
    out.todos = D.todos.length; out.top = !!document.querySelector('.topc');
    widgetSync();
    setTimeout(function () { __log({ step: 't13-later', widget: widgetStat(), top: (document.querySelector('.topc') || {}).innerText }); }, 2500);
  } catch (e) { out.error = String((e && e.stack) || e); }
  __log(out);
})();
