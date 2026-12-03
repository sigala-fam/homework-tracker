// ─────────────────────────────────────────────────────────────
// TaskNest date + time pickers
// Replaces the browser's own date/time pop-ups (which look different on every
// browser) with TaskNest-styled ones.
//
// How it works: every <input type="date"> / <input type="time"> on the page is
// kept (the rest of the app still reads and writes its .value in the usual
// "2026-12-02" / "15:30" format) but hidden. A friendly box is shown in its
// place, and clicking it opens a TaskNest calendar or time list.
// New date/time boxes added later are picked up automatically.
// ─────────────────────────────────────────────────────────────
(function () {
  'use strict';

  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const MON3   = MONTHS.map(m => m.slice(0, 3));
  const WD3    = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const WD1    = ['S','M','T','W','T','F','S'];
  const STEP   = 15; // minutes between choices in the time list

  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayYmd = () => ymd(new Date());
  function parseYmd(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  // "Wed, Dec 2" (adds the year when it isn't this year)
  function prettyDate(s) {
    const d = parseYmd(s);
    if (!d) return '';
    const yr = d.getFullYear() !== new Date().getFullYear() ? `, ${d.getFullYear()}` : '';
    return `${WD3[d.getDay()]}, ${MON3[d.getMonth()]} ${d.getDate()}${yr}`;
  }
  // "15:30" → "3:30 PM"
  function prettyTime(s) {
    const m = /^(\d{1,2}):(\d{2})/.exec(s || '');
    if (!m) return '';
    const h = +m[1];
    return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
  }
  // Understands what people type: "4:20", "420", "4pm", "4:20 p", "16:20", "8".
  // With no AM/PM, 1–6 o'clock means afternoon (homework time), 7–11 morning.
  function parseTime(text) {
    const t = String(text || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!t) return '';
    const m = /^(\d{1,2})(?::?(\d{2}))?(a|am|p|pm)?$/.exec(t);
    if (!m) return null;
    let h = +m[1];
    const min = m[2] ? +m[2] : 0;
    if (min > 59 || h > 23) return null;
    const ap = m[3] ? m[3][0] : '';
    if (ap) {
      if (h < 1 || h > 12) return null;
      if (ap === 'p' && h !== 12) h += 12;
      if (ap === 'a' && h === 12) h = 0;
    } else if (h <= 12 && !/^0/.test(m[1])) {
      if (h >= 1 && h <= 6) h += 12;      // "4:20" → 4:20 PM
    }
    return `${pad(h)}:${pad(min)}`;
  }

  // Changes the hidden input's value and tells the app, like a real pick would
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  function setAndNotify(input, v) {
    nativeValue.set.call(input, v);
    input._tnRefresh && input._tnRefresh();
    input.dispatchEvent(new Event('input',  { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // ── One pop-up at a time ───────────────────────────────────
  let openPop = null;  // { el, anchor, close }
  function closePop(returnFocus) {
    if (!openPop) return;
    const p = openPop;
    openPop = null;
    p.el.remove();
    p.anchor.setAttribute('aria-expanded', 'false');
    window.removeEventListener('resize', p.reposition);
    window.removeEventListener('scroll', p.reposition, true);
    p.onClose && p.onClose();
    if (returnFocus && p.anchor.isConnected) p.anchor.focus({ preventScroll: true });
  }
  // Click anywhere else closes it
  document.addEventListener('pointerdown', e => {
    if (openPop && !openPop.el.contains(e.target) && !openPop.anchor.contains(e.target)) closePop(false);
  }, true);

  // Sit just under the box (or above it when there's no room), never off-screen
  function place(pop, anchor) {
    const r  = anchor.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const w  = pop.offsetWidth, h = pop.offsetHeight;
    let left = Math.min(Math.max(8, r.left), vw - w - 8);
    let top  = r.bottom + 6;
    if (top + h > vh - 8 && r.top - h - 6 > 8) top = r.top - h - 6;
    top = Math.max(8, Math.min(top, vh - h - 8));
    pop.style.left = `${Math.max(8, left)}px`;
    pop.style.top  = `${top}px`;
  }

  function mountPop(pop, anchor, onClose) {
    closePop(false);
    document.body.appendChild(pop);
    const reposition = () => {
      if (!anchor.isConnected) return closePop(false);
      place(pop, anchor);
    };
    openPop = { el: pop, anchor, onClose, reposition };
    anchor.setAttribute('aria-expanded', 'true');
    place(pop, anchor);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
  }

  // ── Calendar pop-up ────────────────────────────────────────
  // anchor: the element it opens under. opts: { value, min, max, allowClear,
  // onPick(v), onClose(), title }
  function openDatePopover(anchor, opts) {
    const o = opts || {};
    const sel = parseYmd(o.value);
    let view  = sel ? new Date(sel) : new Date();
    view.setDate(1);
    let focusDay = o.value && sel ? o.value : todayYmd();

    const pop = document.createElement('div');
    pop.className = 'tn-pop tn-datepop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', o.title || 'Choose a date');

    const inRange = ds => (!o.min || ds >= o.min) && (!o.max || ds <= o.max);

    function render() {
      const y = view.getFullYear(), m = view.getMonth();
      const start = new Date(y, m, 1 - new Date(y, m, 1).getDay()); // Sunday on/before the 1st
      const today = todayYmd();
      let cells = '';
      for (let i = 0; i < 42; i++) {
        const d  = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const ds = ymd(d);
        const cls = ['tn-day'];
        if (d.getMonth() !== m) cls.push('is-other');
        if (ds === today) cls.push('is-today');
        if (ds === o.value) cls.push('is-selected');
        cells += `<button type="button" class="${cls.join(' ')}" data-day="${ds}"
          tabindex="${ds === focusDay ? 0 : -1}" ${inRange(ds) ? '' : 'disabled'}
          aria-label="${WD3[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}${ds === today ? ' (today)' : ''}"
          ${ds === o.value ? 'aria-pressed="true"' : ''}>${d.getDate()}</button>`;
      }
      pop.innerHTML = `
        <div class="tn-cal-head">
          <button type="button" class="tn-cal-nav" data-nav="-1" aria-label="Previous month">‹</button>
          <span class="tn-cal-title" aria-live="polite">${MONTHS[m]} ${y}</span>
          <button type="button" class="tn-cal-nav" data-nav="1" aria-label="Next month">›</button>
        </div>
        <div class="tn-cal-grid" role="group" aria-label="${MONTHS[m]} ${y}">
          ${WD1.map((w, i) => `<span class="tn-cal-wd" aria-hidden="true" title="${WD3[i]}">${w}</span>`).join('')}
          ${cells}
        </div>
        <div class="tn-cal-foot">
          <button type="button" class="tn-cal-link" data-act="today" ${inRange(today) ? '' : 'disabled'}>Today</button>
          ${o.allowClear ? '<button type="button" class="tn-cal-link" data-act="clear">Clear</button>' : ''}
        </div>`;
    }
    function focusCurrent() {
      const b = pop.querySelector(`.tn-day[data-day="${focusDay}"]`);
      b && b.focus({ preventScroll: true });
    }
    function moveTo(ds) {
      focusDay = ds;
      const d = parseYmd(ds);
      if (d.getMonth() !== view.getMonth() || d.getFullYear() !== view.getFullYear()) {
        view = new Date(d.getFullYear(), d.getMonth(), 1);
      }
      render(); focusCurrent();
    }
    function pick(v) {
      closePop(true);
      o.onPick && o.onPick(v);
    }

    pop.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.dataset.nav) {
        view.setMonth(view.getMonth() + +b.dataset.nav);
        const d = parseYmd(focusDay);
        const last = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
        focusDay = ymd(new Date(view.getFullYear(), view.getMonth(), Math.min(d.getDate(), last)));
        render();
        pop.querySelector(`[data-nav="${b.dataset.nav}"]`).focus();
        place(pop, anchor);
      } else if (b.dataset.day) pick(b.dataset.day);
      else if (b.dataset.act === 'today') pick(todayYmd());
      else if (b.dataset.act === 'clear') pick('');
    });
    pop.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(true); return; }
      if (e.key === 'Tab') {                         // keep Tab inside the calendar
        const f = [...pop.querySelectorAll('button:not([disabled])')].filter(b => b.tabIndex !== -1);
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
        return;
      }
      if (!e.target.classList.contains('tn-day')) return;
      const d = parseYmd(focusDay);
      const jump = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
      if (jump) { e.preventDefault(); d.setDate(d.getDate() + jump); return moveTo(ymd(d)); }
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault(); d.setMonth(d.getMonth() + (e.key === 'PageUp' ? -1 : 1)); return moveTo(ymd(d));
      }
      if (e.key === 'Home') { e.preventDefault(); d.setDate(d.getDate() - d.getDay()); return moveTo(ymd(d)); }
      if (e.key === 'End')  { e.preventDefault(); d.setDate(d.getDate() + 6 - d.getDay()); return moveTo(ymd(d)); }
    });

    render();
    mountPop(pop, anchor, o.onClose);
    focusCurrent();
    return pop;
  }

  // ── Time list pop-up ───────────────────────────────────────
  // Opens under a typeable box. The list follows what you type; Enter, a click,
  // or clicking away saves.
  function openTimeList(box, input) {
    const pop = document.createElement('div');
    pop.className = 'tn-pop tn-timepop';
    pop.id = `tn-times-${Math.random().toString(36).slice(2, 8)}`;
    pop.setAttribute('role', 'listbox');
    pop.setAttribute('aria-label', 'Times');
    let html = '';
    for (let mins = 0; mins < 24 * 60; mins += STEP) {
      const v = `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
      html += `<div class="tn-time-opt" role="option" id="${pop.id}-${v.replace(':', '')}" data-v="${v}">${prettyTime(v)}</div>`;
    }
    pop.innerHTML = html;
    box.setAttribute('aria-controls', pop.id);
    pop.style.width = `${Math.max(box.offsetWidth, 120)}px`;
    // Keep focus in the box when choosing with the mouse
    pop.addEventListener('pointerdown', e => e.preventDefault());
    pop.addEventListener('click', e => {
      const opt = e.target.closest('.tn-time-opt');
      if (!opt) return;
      box._tnCommit(opt.dataset.v);
      closePop(false);
    });
    mountPop(pop, box, () => box.removeAttribute('aria-activedescendant'));
    highlightNear(pop, box, input.value || parseTime(box.value) || nowRounded(), true);
  }
  function nowRounded() {
    const d = new Date();
    const m = Math.round((d.getHours() * 60 + d.getMinutes()) / STEP) * STEP % (24 * 60);
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }
  function highlightNear(pop, box, v, scroll) {
    if (!v) return;
    const [h, m] = v.split(':').map(Number);
    const near = Math.round((h * 60 + m) / STEP) * STEP % (24 * 60);
    const key = `${pad(Math.floor(near / 60))}:${pad(near % 60)}`;
    pop.querySelectorAll('.is-active').forEach(el => el.classList.remove('is-active'));
    pop.querySelectorAll('[aria-selected]').forEach(el => el.removeAttribute('aria-selected'));
    const opt = pop.querySelector(`[data-v="${key}"]`);
    if (!opt) return;
    opt.classList.add('is-active');
    opt.setAttribute('aria-selected', 'true');
    box.setAttribute('aria-activedescendant', opt.id);
    if (scroll) pop.scrollTop = opt.offsetTop - pop.clientHeight / 2 + opt.offsetHeight / 2;
    else opt.scrollIntoView({ block: 'nearest' });
  }

  // ── Turning plain inputs into TaskNest ones ────────────────
  function labelFor(input) {
    return input.id ? document.querySelector(`label[for="${CSS.escape(input.id)}"]`) : null;
  }
  // Hides the original input but keeps it in the page (forms, required, .value)
  function wrap(input, visible) {
    const field = document.createElement('span');
    field.className = 'tn-field';
    input.parentNode.insertBefore(field, input);
    field.append(visible, input);
    input.classList.add('tn-native');
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    // Copy the look of the box it replaces
    visible.className = `${input.className.replace('tn-native', '').trim()} ${visible.className}`.trim();
    if (input.style.cssText) visible.style.cssText = input.style.cssText;
    const lbl = labelFor(input);
    if (lbl) { visible.id = `${input.id}-tn`; lbl.htmlFor = visible.id; }
    // The app sets .value directly sometimes — keep the friendly box in sync
    Object.defineProperty(input, 'value', {
      configurable: true,
      get() { return nativeValue.get.call(this); },
      set(v) { nativeValue.set.call(this, v); this._tnRefresh && this._tnRefresh(); },
    });
    input.form && input.form.addEventListener('reset', () => setTimeout(() => input._tnRefresh(), 0));
    // A "this box is required" warning shows the TaskNest box as the problem
    input.addEventListener('invalid', () => {
      visible.classList.add('tn-invalid');
      visible.focus();
    });
    // If the app focuses the hidden input, focus the friendly one instead
    input.addEventListener('focus', () => visible.focus());
  }

  function enhanceDate(input) {
    if (input._tnDone) return;
    input._tnDone = true;
    const box = document.createElement('input');
    box.type = 'text';
    box.readOnly = true;
    box.className = 'tn-date-box';
    box.setAttribute('role', 'combobox');
    box.setAttribute('aria-haspopup', 'dialog');
    box.setAttribute('aria-expanded', 'false');
    box.placeholder = 'Pick a date';
    input.type = 'text';
    wrap(input, box);

    input._tnRefresh = () => {
      box.value = prettyDate(nativeValue.get.call(input));
      if (box.value) box.classList.remove('tn-invalid');
    };
    input._tnRefresh();

    const open = () => {
      if (openPop && openPop.anchor === box) return closePop(true);
      openDatePopover(box, {
        value: nativeValue.get.call(input),
        min: input.min || '', max: input.max || '',
        allowClear: !input.required,
        title: labelFor(input)?.textContent?.trim() || 'Choose a date',
        onPick: v => setAndNotify(input, v),
      });
    };
    box.addEventListener('click', open);
    box.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); open(); }
      if ((e.key === 'Backspace' || e.key === 'Delete') && !input.required) { e.preventDefault(); setAndNotify(input, ''); }
    });
  }

  function enhanceTime(input) {
    if (input._tnDone) return;
    input._tnDone = true;
    const box = document.createElement('input');
    box.type = 'text';
    box.className = 'tn-time-box';
    box.autocomplete = 'off';
    box.inputMode = 'text';
    box.placeholder = 'Pick a time';
    box.setAttribute('role', 'combobox');
    box.setAttribute('aria-haspopup', 'listbox');
    box.setAttribute('aria-expanded', 'false');
    box.setAttribute('aria-autocomplete', 'list');
    input.type = 'text';
    wrap(input, box);

    input._tnRefresh = () => {
      if (document.activeElement !== box || !openPop) box.value = prettyTime(nativeValue.get.call(input));
      if (box.value) box.classList.remove('tn-invalid');
    };
    input._tnRefresh();

    box._tnCommit = v => {
      if (v !== nativeValue.get.call(input)) setAndNotify(input, v);
      box.value = prettyTime(v);
    };
    // Save whatever was typed; nonsense goes back to the last good time
    const commitTyped = () => {
      const v = parseTime(box.value);
      if (v === null) box.value = prettyTime(nativeValue.get.call(input));
      else box._tnCommit(v);
    };
    const isOpen = () => openPop && openPop.anchor === box;

    box.addEventListener('click', () => { if (!isOpen()) openTimeList(box, input); });
    box.addEventListener('focus', () => { if (!isOpen()) { openTimeList(box, input); box.select(); } });
    box.addEventListener('input', () => {
      if (!isOpen()) openTimeList(box, input);
      const v = parseTime(box.value);
      if (v) highlightNear(openPop.el, box, v, false);
    });
    box.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen()) return openTimeList(box, input);
        const cur  = openPop.el.querySelector('.is-active');
        const next = cur ? (e.key === 'ArrowDown' ? cur.nextElementSibling : cur.previousElementSibling)
                         : openPop.el.firstElementChild;
        if (next) { highlightNear(openPop.el, box, next.dataset.v, false); box.value = prettyTime(next.dataset.v); }
      } else if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        commitTyped(); closePop(false);
      } else if (e.key === 'Escape' && isOpen()) {
        e.preventDefault(); e.stopPropagation();
        box.value = prettyTime(nativeValue.get.call(input));
        closePop(false);
      } else if (e.key === 'Tab') {
        commitTyped(); closePop(false);
      }
    });
    box.addEventListener('blur', () => { commitTyped(); if (isOpen()) closePop(false); });
  }

  function enhanceAll(root) {
    (root || document).querySelectorAll('input[type="date"]').forEach(enhanceDate);
    (root || document).querySelectorAll('input[type="time"]').forEach(enhanceTime);
  }

  // Pick up date/time boxes that get added later (like the quick "add task" form)
  function watch() {
    enhanceAll(document);
    new MutationObserver(list => {
      for (const rec of list) for (const n of rec.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches('input[type="date"]')) enhanceDate(n);
        else if (n.matches('input[type="time"]')) enhanceTime(n);
        else if (n.firstElementChild) enhanceAll(n);
      }
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();

  window.TNPicker = { openDatePopover, enhanceAll, prettyDate, prettyTime, parseTime, close: closePop };
})();
