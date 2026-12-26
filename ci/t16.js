// 4.3: „Diese Woche“ in Productivity: offene To-Dos nach Tag, erledigte darunter (ein To-Do wird vorher erledigt)
(function () {
  const out = { step: 't16' };
  try {
    __skipTut();
    if (!D.slots.length) loadSample();
    __clock(1, 15, 40);
    const done = D.todos.find(function (t) { return t.title === 'Mails beantworten'; });
    if (done) doneTodo(done.id);
    switchTab('prod');
    setTimeout(function () {
      try {
        weekSheet();
        const S = document.querySelector('.layer:last-of-type .sb');
        __log({ step: 't16-later', sheets: stack.length, count: weekCount(), log: D.log.length, text: S ? S.innerText.replace(/\s+/g, ' ').slice(0, 300) : '' });
      } catch (e) { __log({ step: 't16-later', error: String((e && e.stack) || e) }); }
    }, 900);
  } catch (e) { out.error = String((e && e.stack) || e); }
  __log(out);
})();
