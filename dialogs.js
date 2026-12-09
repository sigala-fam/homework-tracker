// ─────────────────────────────────────────────────────────────
// TaskNest pop-ups — replace the browser's gray prompt()/confirm()/alert()
//
//   await tnConfirm({ title, message, confirmText, danger })  → true / false
//   await tnChoose({ title, message, buttons: [{ label, value, kind }] }) → value / null
//   await tnPrompt({ title, label, value, confirmText })       → text / null
//   await tnAlert({ title, message })                          → (nothing)
//
// Also: Esc closes the top TaskNest window (any .modal-overlay with a ✕ button).
// ─────────────────────────────────────────────────────────────
(function () {
  const FOCUSABLE = 'button, input, [tabindex]:not([tabindex="-1"])';
  let uid = 0;

  // Builds the window and returns a Promise that settles when it closes.
  // `buttons` go left → right; Esc / clicking outside / ✕ = cancelValue.
  function openDialog({ title, message, input, buttons, cancelValue, focus }) {
    return new Promise(resolve => {
      const id = 'tnd' + (++uid);
      const returnFocus = document.activeElement;

      const overlay = document.createElement('div');
      overlay.className = 'tn-dialog-overlay';
      overlay.innerHTML = `
        <div class="modal modal-sm tn-dialog" role="${input ? 'dialog' : 'alertdialog'}" aria-modal="true"
             aria-labelledby="${id}-t"${message ? ` aria-describedby="${id}-m"` : ''}>
          <div class="modal-header">
            <h3 id="${id}-t"></h3>
            <button type="button" class="modal-close" aria-label="Close">✕</button>
          </div>
          ${message ? `<p class="tn-dialog-msg" id="${id}-m"></p>` : ''}
          <form class="tn-dialog-form" novalidate>
            ${input ? `<label class="tn-dialog-label" for="${id}-i"></label>
                       <input type="text" id="${id}-i" class="tn-dialog-input" maxlength="${input.maxLength || 60}" autocomplete="off" />` : ''}
            <div class="form-actions tn-dialog-actions"></div>
          </form>
        </div>`;

      // Text goes in with textContent so names like <b> show as typed, never as code.
      overlay.querySelector('h3').textContent = title;
      if (message) overlay.querySelector('.tn-dialog-msg').textContent = message;
      const field = input ? overlay.querySelector('input') : null;
      if (field) {
        overlay.querySelector('label').textContent = input.label || '';
        field.value = input.value || '';
      }

      const actions = overlay.querySelector('.tn-dialog-actions');
      buttons.forEach((b, i) => {
        const btn = document.createElement('button');
        btn.type = b.submit ? 'submit' : 'button';
        btn.className = { danger: 'btn-danger', 'danger-soft': 'btn-danger-soft', primary: 'btn-save' }[b.kind] || 'btn-cancel';
        btn.textContent = b.label;
        btn.dataset.i = i;
        if (!b.submit) btn.addEventListener('click', () => close(b.value));
        actions.appendChild(btn);
      });

      let done = false;
      function close(value) {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        overlay.classList.add('closing');
        const finish = () => { overlay.remove(); if (returnFocus && returnFocus.focus) returnFocus.focus(); };
        // fade out quickly; skip waiting if animations are off
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) finish(); else setTimeout(finish, 120);
        resolve(value);
      }

      overlay.querySelector('form').addEventListener('submit', e => {
        e.preventDefault();
        const submitBtn = buttons.find(b => b.submit);
        if (!submitBtn) return;
        if (field) {
          const v = field.value.trim();
          if (!v) { field.focus(); field.classList.add('tn-dialog-shake'); setTimeout(() => field.classList.remove('tn-dialog-shake'), 300); return; }
          close(v);
        } else close(submitBtn.value);
      });
      overlay.querySelector('.modal-close').addEventListener('click', () => close(cancelValue));
      overlay.addEventListener('pointerdown', e => { if (e.target === overlay) close(cancelValue); });

      // Captured first so Esc closes ONLY this pop-up, not the window behind it.
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(cancelValue); return; }
        if (e.key === 'Tab') {  // keep Tab inside the pop-up
          const items = [...overlay.querySelectorAll(FOCUSABLE)];
          const first = items[0], last = items[items.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      }
      document.addEventListener('keydown', onKey, true);

      document.body.appendChild(overlay);
      if (field) { field.focus(); field.select(); }
      else actions.querySelector(`[data-i="${focus ?? 0}"]`).focus();
    });
  }

  window.tnConfirm = ({ title, message = '', confirmText = 'OK', cancelText = 'Cancel', danger = false }) =>
    openDialog({
      title, message, cancelValue: false, focus: 0,  // Cancel gets focus: Enter never deletes by accident
      buttons: [
        { label: cancelText, value: false },
        { label: confirmText, value: true, kind: danger ? 'danger' : 'primary' },
      ],
    });

  window.tnChoose = ({ title, message = '', buttons }) =>
    openDialog({ title, message, buttons, cancelValue: null, focus: 0 });

  window.tnPrompt = ({ title, label = '', value = '', confirmText = 'OK', maxLength }) =>
    openDialog({
      title, input: { label, value, maxLength }, cancelValue: null,
      buttons: [
        { label: 'Cancel', value: null },
        { label: confirmText, kind: 'primary', submit: true },
      ],
    });

  window.tnAlert = ({ title, message = '' }) =>
    openDialog({ title, message, cancelValue: undefined, focus: 0, buttons: [{ label: 'OK', value: undefined, kind: 'primary' }] });

  // ── Esc closes the top TaskNest window ──
  // Pressing ✕ for it means each window's own closing code still runs.
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    // a window that already closed itself on this same key press
    const owner = e.target.closest && e.target.closest('.modal-overlay');
    if (owner && owner.classList.contains('hidden')) return;
    const open = [...document.querySelectorAll('.modal-overlay:not(.hidden)')];
    const top = open[open.length - 1];
    const x = top && top.querySelector('.modal-close');
    if (x) { e.preventDefault(); x.click(); }
  });
})();
