/* ══ Front page demo board + guided tour ════════════════════
   The big board at the top of the front page is a live demo: made-up tasks
   drawn with HTML, no real account, nothing is saved.

   You can check tasks off (click the box or the card) and switch between
   Board, Calendar and Plan. Calendar and Plan are copied from the big
   pictures further down the page, so there's only one copy to keep updated.

   A small bubble walks first-time visitors through it:
     1. "Click to check this off"   (points at one task)
     2. "Now open Calendar"         (points at the Calendar tab)
     3. "See your plan"             (points at the Plan tab)
     4. "That's TaskNest"           (offers the sign-up button)
   Each step ends when you do the thing, in any order. The ✕ or Esc closes
   the tour; the board keeps working without it. Nothing moves by itself,
   and the pulsing ring stays still for people who turn off motion. */
(function () {
  const demo = document.getElementById('heroDemo');
  if (!demo) return;
  const $ = sel => demo.querySelector(sel);

  /* ── checkboxes ── */
  function taskName(card) { return card.querySelector('p').textContent.trim(); }

  // swap each card's drawn box for a real button, so mouse, touch and
  // keyboard all work; wrap the words in a <span> so the strike line is
  // only as long as the words
  function makeCheckable(card) {
    const p = card.querySelector('p');
    if (!p.querySelector('span')) p.innerHTML = '<span>' + p.innerHTML + '</span>';
    const old = card.querySelector('.bp-box');
    if (old.tagName === 'BUTTON') return;
    const box = document.createElement('button');
    box.type = 'button';
    box.className = 'bp-box';
    old.replaceWith(box);
    syncBox(card);
  }
  function syncBox(card) {
    const box = card.querySelector('button.bp-box');
    const done = card.classList.contains('is-checked');
    box.setAttribute('aria-pressed', done ? 'true' : 'false');
    box.setAttribute('aria-label', (done ? 'Uncheck ' : 'Check off ') + taskName(card));
  }
  // the "3 left" counts in the column headers follow the checkboxes
  function updateCounts() {
    demo.querySelectorAll('.bp-col').forEach(col => {
      const label = col.querySelector('.bp-head small');
      if (label) label.textContent = col.querySelectorAll('.bp-card:not(.is-checked)').length + ' left';
    });
  }

  let savedTimer = null, savedDelay = null;
  function saved(delay) {
    const tag = $('[data-demo="saved"]');
    clearTimeout(savedDelay); clearTimeout(savedTimer);
    savedDelay = setTimeout(() => {
      tag.classList.add('is-on');
      savedTimer = setTimeout(() => tag.classList.remove('is-on'), 1300);
    }, delay || 0);
  }

  demo.querySelectorAll('#demoPanelBoard .bp-card').forEach(makeCheckable);

  // clicking anywhere on a card works too (bigger target), not just the box
  demo.addEventListener('click', e => {
    const card = e.target.closest('#demoPanelBoard .bp-card');
    if (!card) return;
    const done = !card.classList.contains('is-checked');
    card.classList.toggle('is-checked', done);
    syncBox(card);
    updateCounts();
    saved(done ? 900 : 0);         // after the check-off animation
    if (done) stepDone('check');
  });

  /* ── Calendar and Plan views, copied from the pictures further down ── */
  function fillPanel(panelId, sourceSel) {
    const panel = document.getElementById(panelId);
    const source = document.querySelector(sourceSel);
    if (!panel || !source) return;
    panel.innerHTML = source.innerHTML;
    panel.querySelectorAll('[aria-hidden]').forEach(el => el.removeAttribute('aria-hidden'));
  }
  fillPanel('demoPanelCal', '.sp-cal');
  fillPanel('demoPanelPlan', '.sp-plan');

  /* ── Calendar: click a day for a small pop-up, like the real calendar ──
     It opens next to the day (or under it on phones) and lists what's on
     that day. ✕, Esc, or clicking anywhere else closes it. */
  const MONTH = 'March';
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const calPanel = document.getElementById('demoPanelCal');
  const dayPop = document.createElement('div');
  dayPop.className = 'demo-daypop';
  dayPop.setAttribute('role', 'dialog');
  dayPop.hidden = true;
  demo.appendChild(dayPop);
  let openDay = null;

  calPanel.querySelectorAll('.spc-day:not(.spc-off)').forEach(day => {
    const n = parseInt(day.textContent, 10);
    const items = day.querySelectorAll('i').length;
    day.dataset.day = n;
    day.tabIndex = 0;
    day.setAttribute('role', 'button');
    day.setAttribute('aria-label', MONTH + ' ' + n + (items ? ', ' + items + (items === 1 ? ' item' : ' items') : ', nothing planned'));
  });

  function esc(s) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function openDayPop(day) {
    const n = +day.dataset.day;
    const title = WEEKDAYS[n % 7] + ', ' + MONTH + ' ' + n;     // in this made-up month, the 1st is a Monday
    const rows = [...day.querySelectorAll('i')].map(i =>
      '<div class="demo-daypop-item" style="--c:' + i.style.getPropertyValue('--c') + '">' +
        '<b>' + esc(i.dataset.full || i.textContent) + '</b><span>' + esc(i.dataset.kind || '') + '</span></div>'
    ).join('');
    dayPop.innerHTML =
      '<div class="demo-daypop-head"><b>' + title + '</b>' +
      '<button type="button" class="demo-daypop-close" aria-label="Close">✕</button></div>' +
      '<div class="demo-daypop-list">' + (rows || '<p class="demo-daypop-empty">Nothing on this day.</p>') + '</div>';
    dayPop.setAttribute('aria-label', 'Details for ' + title);
    dayPop.hidden = false;
    calPanel.querySelectorAll('.spc-day.is-picked').forEach(d => d.classList.remove('is-picked'));
    day.classList.add('is-picked');
    openDay = day;
    placeDayPop();
    dayPop.querySelector('.demo-daypop-close').focus({ preventScroll: true });
  }
  function closeDayPop(returnFocus) {
    if (dayPop.hidden) return;
    dayPop.hidden = true;
    if (openDay) {
      openDay.classList.remove('is-picked');
      if (returnFocus) openDay.focus({ preventScroll: true });
    }
    openDay = null;
  }
  // next to the day: to the right if there's room, otherwise to the left;
  // on phones it's a sheet from the bottom of the screen instead
  function placeDayPop() {
    if (!openDay || dayPop.hidden) return;
    const box = demo.getBoundingClientRect(), r = openDay.getBoundingClientRect();
    const w = dayPop.offsetWidth, h = dayPop.offsetHeight, gap = 8;
    let left, top;
    if (window.innerWidth <= 640) return;           // phones: a sheet from the bottom (CSS)
    {
      left = r.right - box.left + gap;
      if (left + w > box.width - 8) left = r.left - box.left - gap - w;
      top = r.top - box.top;
    }
    top = Math.min(top, box.height - h - 8);
    dayPop.style.left = Math.max(8, left) + 'px';
    dayPop.style.top = Math.max(8, top) + 'px';
  }
  calPanel.addEventListener('click', e => {
    const day = e.target.closest('.spc-day[data-day]');
    if (!day) return;
    if (openDay === day) closeDayPop(); else openDayPop(day);
  });
  calPanel.addEventListener('keydown', e => {
    const day = e.target.closest('.spc-day[data-day]');
    if (!day || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    openDayPop(day);
  });
  dayPop.addEventListener('click', e => {
    if (e.target.closest('.demo-daypop-close')) closeDayPop(true);
  });
  document.addEventListener('pointerdown', e => {
    if (dayPop.hidden || dayPop.contains(e.target) || e.target.closest('.spc-day[data-day]')) return;
    closeDayPop();
  }, true);
  window.addEventListener('resize', placeDayPop);
  // the phone sheet is stuck to the screen, so close it once its day scrolls out of sight
  // (capture: the front page scrolls inside its own box, not the window)
  document.addEventListener('scroll', () => {
    if (dayPop.hidden || !openDay || window.innerWidth > 640) return;
    const r = openDay.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) closeDayPop();
  }, { capture: true, passive: true });

  /* ── Plan: the pieces can be checked off too ── */
  const planPanel = document.getElementById('demoPanelPlan');
  planPanel.querySelectorAll('.spp-item').forEach(item => {
    const name = item.querySelector('b').textContent.trim() +
      (item.querySelector('.bp-part') ? ', ' + item.querySelector('.bp-part').textContent.trim() : '');
    const old = item.querySelector('.bp-box');
    const box = document.createElement('button');
    box.type = 'button';
    box.className = 'bp-box';
    box.dataset.name = name;
    old.replaceWith(box);
    syncPlanBox(item);
  });
  function syncPlanBox(item) {
    const box = item.querySelector('button.bp-box');
    const isDone = item.classList.contains('is-checked');
    box.setAttribute('aria-pressed', isDone ? 'true' : 'false');
    box.setAttribute('aria-label', (isDone ? 'Uncheck ' : 'Check off ') + box.dataset.name);
  }
  planPanel.addEventListener('click', e => {
    const item = e.target.closest('.spp-item');
    if (!item) return;
    const isDone = !item.classList.contains('is-checked');
    item.classList.toggle('is-checked', isDone);
    syncPlanBox(item);
    saved(isDone ? 900 : 0);
  });

  /* ── tabs ── */
  const tabs = [...demo.querySelectorAll('[role="tab"]')];
  function selectTab(tab, focus) {
    // keep the box at least as tall as it was so the page doesn't jump
    // (wide screens only: on phones the board is much taller than the rest)
    demo.style.minHeight = window.innerWidth > 860 ? demo.offsetHeight + 'px' : '';
    tabs.forEach(t => {
      const on = t === tab;
      t.classList.toggle('on', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    closeDayPop();
    if (focus) tab.focus();
    if (tab.id === 'demoTabCal') stepDone('cal');
    if (tab.id === 'demoTabPlan') stepDone('plan');
    placeTip();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(tab));
    // arrow keys move between tabs (the usual way tabs work with a keyboard)
    tab.addEventListener('keydown', e => {
      let j = null;
      if (e.key === 'ArrowRight') j = (i + 1) % tabs.length;
      if (e.key === 'ArrowLeft') j = (i - 1 + tabs.length) % tabs.length;
      if (e.key === 'Home') j = 0;
      if (e.key === 'End') j = tabs.length - 1;
      if (j === null) return;
      e.preventDefault();
      selectTab(tabs[j], true);
    });
  });

  /* ── the guided tour ── */
  const tip = document.getElementById('demoTip');
  const tipStep = document.getElementById('demoTipStep');
  const tipText = document.getElementById('demoTipText');
  const tipActions = document.getElementById('demoTipActions');
  const ping = document.getElementById('demoPing');
  const done = { check: false, cal: false, plan: false };
  let tourOn = false;      // showing right now
  let tourOver = false;    // closed or finished: don't come back on this visit

  const STEPS = [
    { key: 'check', text: 'Click to check this off.',          target: () => $('[data-demo="check"]') },
    { key: 'cal',   text: 'Now open Calendar. Tasks show up on their due dates.', target: () => document.getElementById('demoTabCal') },
    { key: 'plan',  text: 'Then see your Plan, made from your tasks.',  target: () => document.getElementById('demoTabPlan') },
  ];

  function currentStep() { return STEPS.findIndex(s => !done[s.key]); }

  function stepDone(key) {
    if (done[key]) return;
    done[key] = true;
    if (tourOn) showStep();
  }

  function showStep() {
    const i = currentStep();
    tipActions.innerHTML = '';
    if (i === -1) {
      // all three done: the last bubble offers to sign up
      tipStep.textContent = 'All done';
      tipText.textContent = "That's TaskNest. Make your own board, it's free.";
      const signUp = document.createElement('button');
      signUp.type = 'button';
      signUp.className = 'demo-tip-primary';
      signUp.textContent = 'Create your free account';
      signUp.addEventListener('click', () => { endTour(); document.getElementById('btnGetStarted').click(); });
      const stay = document.createElement('button');
      stay.type = 'button';
      stay.className = 'demo-tip-secondary';
      stay.textContent = 'Keep exploring';
      stay.addEventListener('click', endTour);
      tipActions.append(signUp, stay);
    } else {
      tipStep.textContent = 'Try it · ' + (i + 1) + ' of ' + STEPS.length;
      tipText.textContent = STEPS[i].text;
    }
    tip.hidden = false;
    placeTip();
  }

  // put the bubble under (or above) the thing it points at, inside the demo
  function placeTip() {
    if (!tourOn || tip.hidden) return;
    const i = currentStep();
    const box = demo.getBoundingClientRect();
    let target = i === -1 ? null : STEPS[i].target();
    // the task to check is on the Board view; if you're on another view, point at the Board tab
    if (i === 0 && document.getElementById('demoPanelBoard').hidden) target = document.getElementById('demoTabBoard');
    if (!target) {
      ping.hidden = true;
      tip.classList.remove('is-above');
      tip.style.left = Math.max(12, (box.width - tip.offsetWidth) / 2) + 'px';
      tip.style.top = Math.max(60, box.height / 2 - tip.offsetHeight / 2) + 'px';
      tip.classList.add('no-arrow');
      return;
    }
    const r = target.getBoundingClientRect();
    const x = r.left - box.left, y = r.top - box.top;
    ping.hidden = false;
    ping.style.left = (x - 3) + 'px';
    ping.style.top = (y - 3) + 'px';
    ping.style.width = (r.width + 6) + 'px';
    ping.style.height = (r.height + 6) + 'px';

    const w = tip.offsetWidth, h = tip.offsetHeight;
    const center = x + r.width / 2;
    const left = Math.min(Math.max(8, center - w / 2), box.width - w - 8);
    let top = y + r.height + 12;
    const above = top + h > box.height + 40 && y - h - 12 > 0;
    if (above) top = y - h - 12;
    tip.classList.remove('no-arrow');
    tip.classList.toggle('is-above', above);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    tip.style.setProperty('--arrow-x', Math.min(Math.max(16, center - left), w - 16) + 'px');
  }

  function startTour() {
    if (tourOn || tourOver) return;
    tourOn = true;
    showStep();
  }
  function endTour() {
    tourOn = false;
    tourOver = true;
    tip.hidden = true;
    ping.hidden = true;
  }
  document.getElementById('demoTipClose').addEventListener('click', endTour);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!dayPop.hidden) { closeDayPop(true); return; }   // the pop-up closes first
    if (tourOn) endTour();
  });
  window.addEventListener('resize', placeTip);

  // start the tour the first time the board is mostly on screen
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      if (entries[entries.length - 1].isIntersecting) {
        setTimeout(startTour, 700);
        io.disconnect();
      }
    }, { threshold: 0.5 });
    io.observe(demo);
  } else {
    startTour();
  }
})();

/* ══ Front page fade-ins ════════════════════════════════════
   As you scroll, each section's words and pictures fade in and slide up a
   little the first time they come into view. Cards in a row come in one
   after another. Skipped completely for people who turn off motion, and
   if the browser can't tell what's on screen, everything just shows. */
(function () {
  const page = document.getElementById('welcomeScreen');
  if (!page || !('IntersectionObserver' in window)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const groups = [
    ['.showcase-text', 0], ['.showcase-pic', 0.12],          // picture follows its words
    ['.landing-section-alt .landing-h2', 0],
    ['.landing-feature', 'stagger'],
    ['#landingGoal .landing-eyebrow', 0], ['#landingGoal .landing-h2', 0.05], ['.landing-story', 0.12],
    ['.landing-midnight-scene', 0], ['.landing-midnight-inner > div:last-child', 0.12],
    ['.landing-cta .landing-inner', 0],
  ];
  const items = [];
  groups.forEach(([sel, delay]) => {
    page.querySelectorAll(sel).forEach((el, i) => {
      el.classList.add('reveal');
      el.style.setProperty('--reveal-delay', (delay === 'stagger' ? i * 0.1 : delay) + 's');
      items.push(el);
    });
  });
  document.documentElement.classList.add('reveal-ready');

  const io = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-shown');
      io.unobserve(entry.target);
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
  items.forEach(el => io.observe(el));
})();
