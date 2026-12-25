// ─────────────────────────────────────────────────────────────
// TaskNest line icons — thin outline icons that replace emojis.
// They use the text color around them, so they work in light and dark mode.
//   In HTML:  <span class="tn-icon" data-icon="edit"></span>  (filled in automatically)
//   In code:  tnIcon('edit')
// ─────────────────────────────────────────────────────────────
(function () {
  'use strict';
  const PATHS = {
    board: '<rect x="1.5" y="1.5" width="5" height="13" rx="1.5"/><rect x="9.5" y="1.5" width="5" height="8.5" rx="1.5"/>',
    edit: '<path d="M11 2.5l2.5 2.5L6 12.5H3.5V10z"/>',
    trash: '<path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9"/>',
    gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>',
    clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.2 1.5"/>',
    calendar: '<rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3"/>',
    book: '<path d="M2 3.5c2-.8 4-.8 6 .5 2-1.3 4-1.3 6-.5v9c-2-.8-4-.8-6 .5-2-1.3-4-1.3-6-.5zM8 4v9"/>',
    repeat: '<path d="M3 7V6a2 2 0 0 1 2-2h7l-2-2M13 9v1a2 2 0 0 1-2 2H4l2 2"/>',
    bulb: '<path d="M6 12.5h4M6.5 14.5h3M8 1.5a4.5 4.5 0 0 0-2.5 8.2V11h5V9.7A4.5 4.5 0 0 0 8 1.5z"/>',
    sparkle: '<path d="M8 1.5l1.5 4.5 4.5 1.5-4.5 1.5L8 13.5 6.5 9 2 7.5 6.5 6z"/>',
    palette: '<path d="M8 1.5a6.5 6.5 0 1 0 0 13c1 0 1.5-.7 1.2-1.6-.4-1 .3-1.9 1.3-1.9h1.5a2.5 2.5 0 0 0 2.5-2.5c0-3.9-2.9-7-6.5-7z"/><circle cx="5" cy="7.2" r=".7"/><circle cx="8" cy="4.8" r=".7"/><circle cx="11" cy="7.2" r=".7"/>',
    list: '<path d="M6 4h7.5M6 8h7.5M6 12h7.5M2.5 4h.01M2.5 8h.01M2.5 12h.01"/>',
    moon: '<path d="M13.5 9.5A5.5 5.5 0 1 1 6.5 2.5a4.5 4.5 0 0 0 7 7z"/>',
    sun: '<circle cx="8" cy="8" r="3"/><path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1"/>',
    sunrise: '<path d="M3 11.5a5 5 0 0 1 10 0M1 11.5h14M8 2.5v3M5.5 4.5L8 2l2.5 2.5M2.7 7l1 .8M13.3 7l-1 .8"/>',
    signout: '<path d="M6 2.5H3.5v11H6M10 5l3 3-3 3M13 8H6"/>',
    upload: '<path d="M8 10.5V3M5 5.5l3-3 3 3M2.5 10v3.5h11V10"/>',
    chart: '<path d="M2.5 13.5h11M4.5 11V8M8 11V4M11.5 11V6.5"/>',
    doc: '<path d="M4 1.5h5.5l3 3v10H4zM9.5 1.5v3h3M6 8h4.5M6 10.5h4.5"/>',
    cap: '<path d="M1.5 6L8 2.5 14.5 6 8 9.5zM4 7.5v4c2.5 1.7 5.5 1.7 8 0v-4"/>',
    check: '<rect x="2" y="2" width="12" height="12" rx="2.5"/><path d="M5 8.2l2 2 4-4.4"/>',
    plus: '<path d="M8 3v10M3 8h10"/>',
    alert: '<path d="M8 2l6.5 11.5h-13zM8 6.5v3M8 11.6v.01"/>',
    undo: '<path d="M5 3.5L2.5 6 5 8.5M2.5 6h7a4 4 0 0 1 0 8H6"/>',
    redo: '<path d="M11 3.5L13.5 6 11 8.5M13.5 6h-7a4 4 0 0 0 0 8H8"/>',
    help: '<circle cx="8" cy="8" r="6.5"/><path d="M6.2 6.2a1.9 1.9 0 0 1 3.6.7c0 1.3-1.8 1.6-1.8 2.8M8 11.6v.01"/>',
    flask: '<path d="M6 1.5h4M6.5 1.5v4.5L2.8 12.6a1.3 1.3 0 0 0 1.1 1.9h8.2a1.3 1.3 0 0 0 1.1-1.9L9.5 6V1.5M4.5 10h7"/>',
  };
  function tnIcon(name, size) {
    const p = PATHS[name];
    if (!p) return '';
    const s = size || 14;
    return `<svg class="tn-icon-svg" width="${s}" height="${s}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${p}</svg>`;
  }
  function fill(root) {
    (root || document).querySelectorAll('[data-icon]:empty').forEach(el => {
      el.innerHTML = tnIcon(el.dataset.icon, +el.dataset.iconSize || 0);
    });
  }
  window.tnIcon = tnIcon;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => fill());
  else fill();
})();
