// 4.2: Woche bearbeiten, „Sport“ aus der Bibliothek einsetzen (Abfrage nach Tag und Uhrzeit). 4.3: „!“ statt Punkt bei wichtigen To-Dos
(function () {
  const out = { step: 't14' };
  try {
    __skipTut();
    if (!D.slots.length) loadSample();
    __clock(1, 15, 40);
    switchTab('week');
    setTimeout(function () {
      try {
        edEnter(); render();
        scroller.scrollTop = Math.max(0, (15 * 60 - WK.H0 * 60) * PPM - 120);
        const lib = insertPicker(), it = libItems().all.get('sport|barbell');
        const S = it ? insertWhen(it, WK.days, lib) : null;
        __log({ step: 't14-later', on: ED.on, lib: !!lib, when: !!S, sheets: stack.length, info: ((document.querySelector('#iinfo') || {}).textContent || '').slice(0, 120), marks: document.querySelectorAll('.blk.tdx').length, old: document.querySelectorAll('.dlm, .dlf, .hdf').length });
      } catch (e) { __log({ step: 't14-later', error: String((e && e.stack) || e) }); }
    }, 600);
  } catch (e) { out.error = String((e && e.stack) || e); }
  __log(out);
})();
