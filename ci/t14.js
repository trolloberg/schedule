// 4.1: Woche bearbeiten, „Sport“ über die Auswahl einsetzen (Leiste unten), Deadline-Markierung in der Woche
(function () {
  const out = { step: 't14' };
  try {
    __skipTut();
    if (!D.slots.length) loadSample();
    __clock(1, 15, 40);
    switchTab('week');
    setTimeout(function () {
      try {
        edEnter();
        const sp = D.slots.find(function (s) { return s.title === 'Sport'; });
        if (sp) ED.place = { p: { title: sp.title, desc: '', color: sp.color, icon: sp.icon }, src: sp.id, tpl: null, dur: 90, dur0: 90 };
        render();
        scroller.scrollTop = Math.max(0, (15 * 60 - WK.H0 * 60) * PPM - 120);
        __log({ step: 't14-later', on: ED.on, place: !!ED.place, bar: !!document.querySelector('.edbar.plc'), marks: document.querySelectorAll('.dlm').length });
      } catch (e) { __log({ step: 't14-later', error: String((e && e.stack) || e) }); }
    }, 600);
  } catch (e) { out.error = String((e && e.stack) || e); }
  __log(out);
})();
