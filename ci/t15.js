// 4.1: Mitteilungen mit allen Optionen (Blocker, To-Dos, Deadlines, Tagesüberblick, Töne), Ton vorspielen
(function () {
  const out = { step: 't15' };
  try {
    __skipTut();
    Object.assign(D.set.push, { on: 1, td: 1, dl: 1, day: 1, snd: 'glocke', dls: 'kristall', days: 'sanft' });
    save();
    ui.sub = ['push']; switchTab('set');
    out.text = document.querySelector('#page').innerText.replace(/\s+/g, ' ').slice(0, 400);
    setTimeout(function () { try { playTone('glocke'); } catch (e) {} }, 800);
    setTimeout(function () {
      scroller.scrollTop = 520;
      __log({ step: 't15-later', status: pushStatus(), plan: notifyPlan(2).slice(0, 4).map(function (x) { return x.kind + ' ' + x.snd + ' ' + x.title; }) });
    }, 1500);
  } catch (e) { out.error = String((e && e.stack) || e); }
  __log(out);
})();
