// ── Firebase ──────────────────────────────────────────────
import { initializeApp }                                         from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signOut, updateProfile,
         signInWithPopup, signInWithRedirect, getRedirectResult,
         GoogleAuthProvider,
         signInWithEmailAndPassword,
         createUserWithEmailAndPassword,
         sendPasswordResetEmail,
         EmailAuthProvider, reauthenticateWithCredential,
         updatePassword, reauthenticateWithPopup, deleteUser }   from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, deleteDoc, onSnapshot, getDocFromServer,
         collection, addDoc, serverTimestamp, getDocs, arrayUnion, arrayRemove } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL, deleteObject, listAll } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

import { UndoHistory } from './undo.js?v=undo1';

// ── Midnight, the pixel-cat on the sign-in screen ─────────
import { mountMidnight, midnightOn, setMidnightOn, onMidnightChange,
         midnightPrefs, midnightAdopt, mountMidnightRoam,
         midnightRoamOn, setMidnightRoamOn,
         buildPoseSvg, poseLounge, poseSleep } from './midnight.js?v=midnight13';

const firebaseConfig = {
  apiKey:            'AIzaSyDgU4B_06t6V6x6bBnfSvKTGSnNDgTMQo8',
  authDomain:        'homework-tracker-761e1.firebaseapp.com',
  projectId:         'homework-tracker-761e1',
  storageBucket:     'homework-tracker-761e1.firebasestorage.app',
  messagingSenderId: '1026373078825',
  appId:             '1:1026373078825:web:73e00e3cbc647583c97138',
  measurementId:     'G-Y67CG1QKTZ',
};

const fbApp   = initializeApp(firebaseConfig);
const auth    = getAuth(fbApp);
const db      = getFirestore(fbApp);
const storage = getStorage(fbApp);
let currentUser = null;

// ── Default Subjects ─────────────────────────────────────
// New users start with no classes — they add their own via the 📋 Classes button
const DEFAULT_SUBJECTS = [];

const DEFAULT_SETTINGS = {
  dailyHours: { mon: 2, tue: 2, wed: 2, thu: 2, fri: 2, sat: 3, sun: 3 },
  workHours:  { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null },
  devMode: false,
  lockColumns: false,
};

/* Colours a board card can be tinted with (set via the ✏️ button).
   Stored on the board's meta as a plain hex string, so an unknown or removed
   colour just falls back to an untinted card rather than breaking. */
const BOARD_COLORS = [
  { id: 'none',   label: 'No colour', hex: ''        },
  { id: 'purple', label: 'Purple',    hex: '#8B5CF6' },
  { id: 'blue',   label: 'Blue',      hex: '#3B82F6' },
  { id: 'teal',   label: 'Teal',      hex: '#14B8A6' },
  { id: 'green',  label: 'Green',     hex: '#22C55E' },
  { id: 'amber',  label: 'Amber',     hex: '#F59E0B' },
  { id: 'rose',   label: 'Rose',      hex: '#F43F5E' },
];

const CLUBS = {
  theater:     { label: 'Theater',          color: '#8B5CF6' },
  ace:         { label: 'ACE',              color: '#3B82F6' },
  sciolympiad: { label: 'Science Olympiad', color: '#F59E0B' },
  other:       { label: 'Other Club',       color: '#6B7280' },
};
const PERSONAL_COLOR = '#EC4899';

// ── Columns ───────────────────────────────────────────────
// New boards start empty — user picks a template on first open
const DEFAULT_COLUMNS = [];

// ── State ─────────────────────────────────────────────────
// (populated from Firestore after login — defaults shown until then)
let columns  = DEFAULT_COLUMNS.map(c => ({ ...c }));
let subjects = DEFAULT_SUBJECTS.map(s => ({ ...s }));
let tasks    = [];
let events   = [];
// Your saved choice, or — until you pick one — whatever your computer uses
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
let theme    = localStorage.getItem('hw-theme') || (systemDark.matches ? 'dark' : 'light');

let activeView  = 'board';
let planSubView = 'ranked';   // 'ranked' | 'schedule' | 'stats'

// ── Canvas state ──────────────────────────────────────────
let canvasZoom  = 1;
let canvasPanX  = 40;
let canvasPanY  = 40;
const ZOOM_MIN  = 0.25;
const ZOOM_MAX  = 2.0;
const ZOOM_STEP = 0.15;

// ── Column z-order (in-memory, not persisted) ─────────────
// Clicking any column brings it to the front above overlapping ones
const colZOrder   = new Map(); // colId → z-index number
let   colZCounter = 1;

// ── Canvas annotations ────────────────────────────────────
let stickyNotes = [];          // {id, text, x, y, color}
let connections = [];          // {id, fromId, fromType, toId, toType}

// Connect-mode state (in-memory, never persisted)
let connectMode                   = false;
let connectSource                 = null;  // {id, type}
let selectedConnectionId          = null;
let connectModeListenersInitialized = false;

// ── Multi-board state ─────────────────────────────────────
let currentBoardId = null;         // ID of the board currently open
let boardsMeta     = [];           // [{id, name, emoji, createdAt}] — lives in users/{uid}

// ── Canvas objects ────────────────────────────────────────
let canvasTables = [];   // {id, x, y, rows, cols, data: [["cell",...], ...], folded}
let canvasImages  = [];  // {id, x, y, url, w, h}
let appSetupDone   = false;        // guard: one-time canvas/toolbar init per session

let calView     = 'monthly';
let calDate     = new Date();
let selectedDay = null;
let editingClassId  = null;
let editingEventId  = null;
let prefilterDay    = null;
let pendingReflectId  = null;  // task id waiting for reflection
const expandedSubtasks = new Set(); // task IDs with checklist panel open
const collapsedLegendSections = new Set(); // section IDs the user has folded in the legend

// ── Persist (Firestore) ───────────────────────────────────
function userDocRef()  { return doc(db, 'users', currentUser.uid); }
// Each board lives in its own sub-doc: users/{uid}/boards/{boardId}
function boardDocRef(id) { return doc(db, 'users', currentUser.uid, 'boards', id || currentBoardId); }

// Board-level saves (only when a board is open). Undo hears about every one.
function saveBoardField(field) {
  if (!currentUser || !currentBoardId) return;
  noteUndoable(field);
  cloudSave(boardDocRef(), { [field]: currentBoardValue(field) }, { merge: true });
}
function saveTasks() { saveBoardField('tasks'); }
function saveSubjects() { saveBoardField('subjects'); }
function saveEvents() { saveBoardField('events'); }
function saveColumns() { saveBoardField('columns'); }
function saveStickyNotes() { saveBoardField('stickyNotes'); }
function saveConnections() { saveBoardField('connections'); }

// User-level saves (always at users/{uid})
async function saveBoardsMeta() { if (currentUser) await cloudSave(userDocRef(), { boardsMeta }, { merge: true }); }
function saveCanvasTables() { saveBoardField('canvasTables'); }
function saveCanvasImages() { saveBoardField('canvasImages'); }
function getSettings()  { return JSON.parse(localStorage.getItem('hw-settings') || 'null') || { ...DEFAULT_SETTINGS, dailyHours: { ...DEFAULT_SETTINGS.dailyHours } }; }
function saveSettings(s){ localStorage.setItem('hw-settings', JSON.stringify(s)); if (currentUser) cloudSave(userDocRef(), { settings: s }, { merge: true }); }

// ── Save status (top bar) ─────────────────────────────────
/* Every save goes through cloudSave(), which counts how many are still on
   their way to Firebase. The little status in the top bar shows:
     Saving…   right away on every change (kept up for at least a short
               moment, because real saves are often too fast to see)
     Saved ✓   everything has reached Firebase; the check gives a small pop
     Offline   no internet — changes are kept on this device and sent later
     Not saved Firebase said no (a real error) — hover for details
   setDoc's promise only finishes once Firebase has the data, which is
   exactly the "it's really saved" moment we want to show. */
const SAVING_MIN_MS = 600;   // "Saving…" stays at least this long so you can see it
let savesInFlight = 0;
let saveFailed    = false;
let savingSince   = 0;       // when the current "Saving…" first appeared
let savedTimer    = null;
const CLOUD_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.5 12.5h7a3 3 0 0 0 .4-5.97A4 4 0 0 0 4.2 6.6 3 3 0 0 0 4.5 12.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
const CLOUD_CHECK_SVG = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.5 12.5h7a3 3 0 0 0 .4-5.97A4 4 0 0 0 4.2 6.6 3 3 0 0 0 4.5 12.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path class="save-check" d="M6 9.2l1.4 1.3L10 7.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function paintSaveStatus(justSaved) {
  const el = document.getElementById('saveStatus');
  if (!el) return;
  let state, text;
  if (!navigator.onLine)      { state = 'offline'; text = 'Offline<span class="save-status-more">: will save later</span>'; }
  else if (saveFailed)        { state = 'error';   text = 'Not saved'; }
  else if (savesInFlight > 0) { state = 'saving';  text = 'Saving…'; }
  else                        { state = 'saved';   text = 'Saved'; }
  if (el.dataset.state === state && !justSaved) return;          // nothing new to show
  el.dataset.state = state;
  el.innerHTML = `${state === 'saved' ? CLOUD_CHECK_SVG : CLOUD_SVG}<span class="save-status-text">${text}</span>`;
  el.classList.toggle('just-saved', !!justSaved && state === 'saved');
  el.title = state === 'error'
    ? 'TaskNest couldn’t save your last change. Check your internet, then refresh the page.'
    : state === 'offline' ? 'You’re offline. Your changes are kept on this device and will be saved when the internet comes back.'
    : state === 'saving' ? 'Saving your changes…' : 'All changes saved';
}
// Set while an account is being deleted, so nothing saves the data back.
let accountDeleting = false;

function cloudSave(ref, data, opts) {
  if (accountDeleting) return Promise.resolve();
  if (!savesInFlight) savingSince = Date.now();
  savesInFlight++;
  clearTimeout(savedTimer);
  paintSaveStatus();
  const p = setDoc(ref, data, opts);
  p.then(() => { saveFailed = false; })
   .catch(err => { saveFailed = true; console.error('Save failed:', err); })
   .finally(() => {
     savesInFlight = Math.max(0, savesInFlight - 1);
     if (savesInFlight) return;
     // Keep "Saving…" up for a moment, then show "Saved ✓" with a little pop
     const wait = Math.max(0, SAVING_MIN_MS - (Date.now() - savingSince));
     clearTimeout(savedTimer);
     savedTimer = setTimeout(() => { if (!savesInFlight) paintSaveStatus(true); }, wait);
   });
  return p;
}
window.addEventListener('online',  () => paintSaveStatus());
window.addEventListener('offline', () => paintSaveStatus());

// ── Helpers ───────────────────────────────────────────────
function genId()   { return Math.random().toString(36).slice(2, 10); }
function subjectMap() { return Object.fromEntries(subjects.map(s => [s.id, s])); }
function todayStr()   { return fmtDate(new Date()); }

function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function prettyDate(str) {
  if (!str) return '';
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m-1, d).toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
}

function daysUntil(str) {
  const today = new Date(); today.setHours(0,0,0,0);
  const due   = new Date(str + 'T00:00:00');
  return Math.ceil((due - today) / 86400000);
}

/* Shared by the status line inside a board and the greeting on the boards
   screen, so the two can never drift out of step. Uses the device's own clock,
   so it follows whatever timezone the phone is set to. The emoji roughly
   tracks Midnight's own sunny/evening/night looks. */
function greetingLine() {
  const hour = new Date().getHours();
  const g = hour < 6  ? { text: "You're up early", emoji: 'moon' }    // 12am–5:59am
          : hour < 12 ? { text: 'Good morning',    emoji: 'sunrise' }
          : hour < 17 ? { text: 'Good afternoon',  emoji: 'sun' }
          :             { text: 'Good evening',    emoji: 'moon' };
  const firstName = currentUser?.displayName?.split(' ')[0] || '';
  return { text: firstName ? `${g.text}, ${firstName}` : g.text, emoji: g.emoji };
}

function dueLabel(str) {
  if (!str) return { text: '', cls: '' };
  const d = daysUntil(str);
  // Colors: red = overdue, orange = due today, green = any later day.
  // A finished task's date turns grey in CSS (.kanban-card.done .card-due).
  if (d <  0) return { text: 'Overdue!',               cls: 'overdue' };
  if (d === 0) return { text: 'Due today',              cls: 'today' };
  return { text: `Due ${prettyDate(str)}`, cls: 'later' };
}

function fmtMins(m) {
  if (!m) return '';
  if (m < 60)  return `${m}m`;
  const h = Math.floor(m/60), r = m%60;
  return r ? `${h}h ${r}m` : `${h}h`;
}

function starsHtml(n, max=5) {
  if (!n) return '';
  return '★'.repeat(n) + '☆'.repeat(max - n);
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Theme ─────────────────────────────────────────────────
// save=false just shows the theme without remembering it as YOUR choice,
// so people who never pick one keep following their computer.
function applyTheme(t, save = true) {
  theme = t;
  document.documentElement.setAttribute('data-theme', t);
  document.getElementById('themeToggle').textContent = t === 'dark' ? '☀️' : '🌙';
  if (save) localStorage.setItem('hw-theme', t);
}
document.getElementById('themeToggle').addEventListener('click', () => applyTheme(theme === 'dark' ? 'light' : 'dark'));
// computer switches light/dark (e.g. at sunset) → follow it, unless you've picked
systemDark.addEventListener('change', e => {
  if (!localStorage.getItem('hw-theme')) applyTheme(e.matches ? 'dark' : 'light', false);
});

// ── Board emoji (optional) ────────────────────────────────
// Boards have no emoji unless the person picks one. 📋 and 📚 were the old
// automatic picks, so they count as "none" (anyone can still choose them —
// pick it again in Edit board and it shows, as long as it's typed in).
const OLD_AUTO_EMOJIS = ['📋', '📚'];
function boardEmoji(b) {
  const e = (b?.emoji || '').trim();
  return e && !(OLD_AUTO_EMOJIS.includes(e) && !b.emojiChosen) ? e : '';
}
function boardLabel(b) { const e = boardEmoji(b); return e ? `${e} ${b.name}` : b.name; }

// ── Profile Menu ──────────────────────────────────────────
function getInitials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0].toUpperCase()).slice(0, 2).join('');
}

function setAvatarPhoto(url) {
  const btnImg  = document.getElementById('profileAvatarImg');
  const ddImg   = document.getElementById('dropdownAvatarImg');
  const btnWrap = document.getElementById('profileAvatarBtn');
  const ddWrap  = document.querySelector('.profile-photo-label');
  if (url) {
    // If the picture can't load (expired link, offline), show initials
    // instead of a broken-image icon with "avatar" written in it.
    btnImg.onerror = ddImg.onerror = () => setAvatarPhoto(null);
    btnImg.src = url; ddImg.src = url;
    btnWrap.classList.add('has-photo');
    ddWrap.classList.add('has-photo');
  } else {
    btnImg.removeAttribute('src'); ddImg.removeAttribute('src');
    btnWrap.classList.remove('has-photo');
    ddWrap.classList.remove('has-photo');
  }
}

function renderProfileInfo() {
  if (!currentUser) return;
  const name = currentUser.displayName || currentUser.email || 'You';
  const initials = getInitials(name);
  document.getElementById('profileAvatarInitial').textContent = initials;
  document.getElementById('dropdownAvatarInitial').textContent = initials;
  document.getElementById('profileDisplayName').textContent = name;
  const saved = localStorage.getItem('profilePhoto_' + currentUser.uid);
  setAvatarPhoto(saved || currentUser.photoURL || null);
}

function renderProfileGreeting() {
  const el = document.getElementById('profileGreeting');
  if (!el) return;
  const remaining = tasks.filter(t => !t.done).length;
  // the name is typed by the person (rename), so escape it before it goes into HTML
  const name = escHtml(currentUser?.displayName?.split(' ')[0] || 'there');
  const taskWord = remaining === 1 ? 'task' : 'tasks';
  el.innerHTML = remaining > 0
    ? `Hello <strong>${name}</strong>! You have <strong>${remaining} ${taskWord}</strong> left to complete.`
    : `Hello <strong>${name}</strong>! You're all caught up — nice work!`;
}

function openProfileDropdown() {
  renderProfileGreeting();
  document.getElementById('profileDropdown').classList.remove('hidden');
  document.getElementById('profileAvatarBtn').setAttribute('aria-expanded', 'true');
}
function closeProfileDropdown() {
  document.getElementById('profileDropdown').classList.add('hidden');
  document.getElementById('profileAvatarBtn').setAttribute('aria-expanded', 'false');
}

document.getElementById('profileAvatarBtn').addEventListener('click', e => {
  e.stopPropagation();
  const dd = document.getElementById('profileDropdown');
  if (dd.classList.contains('hidden')) openProfileDropdown();
  else closeProfileDropdown();
});

document.addEventListener('click', e => {
  if (!document.getElementById('profileMenuWrap').contains(e.target)) {
    closeProfileDropdown();
  }
});

// Dropdown menu items → delegate to hidden originals
document.getElementById('ddThemeToggle').addEventListener('click', () => {
  document.getElementById('themeToggle').click();
  closeProfileDropdown();
});
document.getElementById('ddOpenCustomize').addEventListener('click', () => {
  document.getElementById('openCustomize').click();
  closeProfileDropdown();
});
// ── Suggest a feature ──
// Goes to the top-level "suggestions" collection, NOT under users/{uid}, so a
// suggestion really is anonymous unless the person ticks "include my email".
// firestore.rules lets signed-in people add one but nobody read them back.
const suggestOverlay = document.getElementById('suggestOverlay');
const suggestText    = document.getElementById('suggestText');
const suggestMsg     = document.getElementById('suggestMsg');
const SUGGEST_GAP_MS = 60 * 1000;        // one idea a minute — stops accidental double-sends and spam
function openSuggest() {
  closeProfileDropdown();
  document.getElementById('suggestForm').reset();
  document.getElementById('suggestCount').textContent = '0';
  document.getElementById('suggestEmailShow').textContent = currentUser?.email || '';
  suggestMsg.classList.add('hidden');
  document.getElementById('sendSuggest').disabled = false;
  suggestOverlay.classList.remove('hidden');
  suggestText.focus();
}
function closeSuggest() { suggestOverlay.classList.add('hidden'); }
function showSuggestMsg(text, ok) {
  suggestMsg.textContent = text;
  suggestMsg.classList.toggle('ok', ok);
  suggestMsg.classList.remove('hidden');
}
document.getElementById('ddWhatsNew').addEventListener('click', () => { location.href = 'updates.html'; });
document.getElementById('ddFaq').addEventListener('click', () => { location.href = 'faq.html'; });
document.getElementById('ddSuggest').addEventListener('click', openSuggest);
document.getElementById('closeSuggest').addEventListener('click', closeSuggest);
document.getElementById('cancelSuggest').addEventListener('click', closeSuggest);
suggestOverlay.addEventListener('click', e => { if (e.target === suggestOverlay) closeSuggest(); });
suggestText.addEventListener('input', () => {
  document.getElementById('suggestCount').textContent = suggestText.value.length;
});
document.getElementById('suggestForm').addEventListener('submit', async e => {
  e.preventDefault();
  const text = suggestText.value.trim();
  if (!currentUser) return showSuggestMsg('Sign in to send a suggestion.', false);
  if (!text) return showSuggestMsg('Write your idea first.', false);
  const last = Number(localStorage.getItem('hw-lastSuggest') || 0);
  if (Date.now() - last < SUGGEST_GAP_MS) return showSuggestMsg('Thanks! Give it a minute before sending another idea.', false);

  const idea = {
    kind: document.getElementById('suggestKind').value,
    text,
    createdAt: serverTimestamp(),
  };
  if (document.getElementById('suggestIncludeEmail').checked && currentUser.email) idea.email = currentUser.email;

  const btn = document.getElementById('sendSuggest');
  btn.disabled = true;
  try {
    await withTimeout(addDoc(collection(db, 'suggestions'), idea), 15000);
    localStorage.setItem('hw-lastSuggest', String(Date.now()));
    showSuggestMsg('Thank you! Your idea was sent.', true);
    setTimeout(closeSuggest, 1800);
  } catch (err) {
    console.error('Suggestion failed:', err);
    showSuggestMsg("Couldn't send your idea right now. Please try again later.", false);
    btn.disabled = false;
  }
});

document.getElementById('ddOpenSettings').addEventListener('click', () => {
  document.getElementById('openSettings').click();
  closeProfileDropdown();
});
document.getElementById('ddOpenClasses').addEventListener('click', () => {
  document.getElementById('openClasses').click();
  closeProfileDropdown();
});
document.getElementById('ddSignOut').addEventListener('click', () => {
  document.getElementById('signOutBtn').click();
  closeProfileDropdown();
});

// Profile photo upload
document.getElementById('profilePhotoInput').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file || !currentUser) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const url = ev.target.result;
    localStorage.setItem('profilePhoto_' + currentUser.uid, url);
    setAvatarPhoto(url);
  };
  reader.readAsDataURL(file);
});

// Edit display name
// Edit name — a TaskNest modal instead of the browser's prompt()
function openNameEdit() {
  const input = document.getElementById('nameEditInput');
  input.value = currentUser?.displayName || '';
  document.getElementById('nameEditError').classList.add('hidden');
  document.getElementById('nameEditOverlay').classList.remove('hidden');
  input.focus();
  input.select();
}

function closeNameEdit() {
  document.getElementById('nameEditOverlay').classList.add('hidden');
}

document.getElementById('editNameBtn').addEventListener('click', openNameEdit);
document.getElementById('closeNameEdit').addEventListener('click', closeNameEdit);
document.getElementById('cancelNameEdit').addEventListener('click', closeNameEdit);
document.getElementById('nameEditOverlay').addEventListener('click', e => {
  if (e.target === e.currentTarget) closeNameEdit();
});
document.getElementById('nameEditOverlay').addEventListener('keydown', e => {
  if (e.key === 'Escape') closeNameEdit();
});

document.getElementById('nameEditForm').addEventListener('submit', async e => {
  e.preventDefault();
  const newName = document.getElementById('nameEditInput').value.trim();
  const errEl   = document.getElementById('nameEditError');
  if (!newName) return;
  if (newName === (currentUser?.displayName || '')) return closeNameEdit();
  const saveBtn = document.getElementById('saveNameEdit');
  saveBtn.disabled = true;
  try {
    await updateProfile(currentUser, { displayName: newName });
    renderProfileInfo();
    renderProfileGreeting();
    closeNameEdit();
  } catch (err) {
    errEl.textContent = 'Could not update your name. Try again.';
    errEl.classList.remove('hidden');
  } finally {
    saveBtn.disabled = false;
  }
});

// ── Status Line ───────────────────────────────────────────
// Returns true only if today's work window has already ended.
// If no work window is set for today, returns false (never "past the window").
function isTodayWindowPassed() {
  const s    = getSettings();
  const days = ['sun','mon','tue','wed','thu','fri','sat'];
  const wh   = s.workHours?.[days[new Date().getDay()]] || null;
  if (!wh) return false;
  const [eh, em] = wh.end.split(':').map(Number);
  const now = new Date();
  return (now.getHours() * 60 + now.getMinutes()) >= (eh * 60 + em);
}

function renderStatusLine() {
  const el = document.getElementById('statusLine');
  if (!el) return;

  const greetingText = greetingLine().text;

  const today     = todayStr();
  const todayDate = new Date(today + 'T00:00:00');

  // Week = Sun–Sat of the current week
  const weekStart = new Date(todayDate);
  weekStart.setDate(todayDate.getDate() - todayDate.getDay());
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 7);

  // Month = rest of the current calendar month beyond this week
  const monthEnd = new Date(todayDate.getFullYear(), todayDate.getMonth() + 1, 1);

  const incomplete = tasks.filter(t => !t.done && t.due);

  // Split urgent tasks into overdue vs due today
  const overdue    = incomplete.filter(t => daysUntil(t.due) < 0);
  const dueToday   = incomplete.filter(t => daysUntil(t.due) === 0);
  const weekTasks  = incomplete.filter(t => {
    const d = new Date(t.due + 'T00:00:00');
    return d > todayDate && d < weekEnd;
  });
  const monthTasks = incomplete.filter(t => {
    const d = new Date(t.due + 'T00:00:00');
    return d >= weekEnd && d < monthEnd;
  });

  // Events: only if no tasks at all
  const todayEvts = events.filter(e => e.date === today);
  const weekEvts  = events.filter(e => {
    if (!e.date || e.date === today) return false;
    const d = new Date(e.date + 'T00:00:00');
    return d > todayDate && d < weekEnd;
  });

  let msg;
  let urgent = false;
  const tw = (n, w) => `<strong>${n}</strong>&nbsp;${n === 1 ? w : w + 's'}`;
  const windowPassed = isTodayWindowPassed();

  if (overdue.length > 0) {
    // Overdue tasks are always urgent, no matter the time
    urgent = true;
    const parts = [`${tw(overdue.length, 'task')} overdue`];
    // Also mention due-today count in the same urgent message
    if (dueToday.length > 0) parts.push(`${tw(dueToday.length, 'task')} due today`);
    msg = parts.join(' · ');
  } else if (dueToday.length > 0 && windowPassed) {
    // Due today AND the work window has ended → urgent
    urgent = true;
    msg = `${tw(dueToday.length, 'task')} due today`;
  } else if (dueToday.length > 0) {
    // Due today but there's still time in the work window → calm gray
    msg = `${tw(dueToday.length, 'task')} due today`;
  } else if (weekTasks.length > 0) {
    msg = `${tw(weekTasks.length, 'task')} this week`;
  } else if (monthTasks.length > 0) {
    msg = `${tw(monthTasks.length, 'task')} this month`;
  } else if (todayEvts.length === 1) {
    msg = `You have <strong>${escHtml(todayEvts[0].title)}</strong> today`;
  } else if (todayEvts.length > 1) {
    msg = `You have ${tw(todayEvts.length, 'event')} today`;
  } else if (weekEvts.length === 1) {
    msg = `<strong>${escHtml(weekEvts[0].title)}</strong> coming up this week`;
  } else if (weekEvts.length > 1) {
    msg = `${tw(weekEvts.length, 'event')} coming up this week`;
  } else {
    msg = `You're all caught up!`;
  }

  const parts = [
    { cls: 'status-item', html: escHtml(greetingText) },
    { cls: 'status-item' + (urgent ? ' status-urgent' : ''), html: msg },
  ];
  const items = el.querySelectorAll('.status-item');

  // First paint after opening a board: the greeting, dot and message float
  // in one after another instead of popping up all at once.
  if (el.dataset.enter === '1' || items.length !== 2) {
    delete el.dataset.enter;
    el.innerHTML =
      `<span class="${parts[0].cls} status-enter">${parts[0].html}</span>` +
      `<span class="status-dot status-enter"></span>` +
      `<span class="${parts[1].cls} status-enter">${parts[1].html}</span>`;
    return;
  }
  // Later updates (checking off a task, the clock passing 5pm…): only the
  // part that changed fades out and the new words fade back in.
  items.forEach((span, i) => swapStatusItem(span, parts[i].cls, parts[i].html));
}

function swapStatusItem(span, cls, html) {
  const target = span._statusNext || { cls: span.className.replace(/\s*status-(enter|swap-in|swap-out)/g, ''), html: span.innerHTML };
  if (target.cls === cls && target.html === html) return;      // nothing new
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) { span.className = cls; span.innerHTML = html; return; }
  span._statusNext = { cls, html };
  if (span._statusTimer) return;                    // already fading; it'll pick up the newest words
  span.classList.remove('status-enter', 'status-swap-in');
  span.classList.add('status-swap-out');
  span._statusTimer = setTimeout(() => {
    const next = span._statusNext;
    span._statusTimer = null;
    span._statusNext = null;
    span.className = next.cls + ' status-swap-in';
    span.innerHTML = next.html;
  }, 280);
}

// ── View Switching ────────────────────────────────────────
function showView(v) {
  activeView = v;
  if (v !== 'calendar') stopSelectingEvents();
  ['board','calendar','plan'].forEach(name => {
    document.getElementById(name + 'View').classList.toggle('hidden', v !== name);
    document.getElementById('btn' + name.charAt(0).toUpperCase() + name.slice(1)).classList.toggle('active', v === name);
  });
  playEntrance(document.getElementById(v + 'View'), 'view-switching', 300);  // ease the new tab in
  if (v === 'board')    renderBoard();
  if (v === 'calendar') renderCalendar();
  if (v === 'plan')     renderPlan();
  // she has to re-learn the page after the new view has painted
  midnightRelayout();
}
document.getElementById('btnBoard').addEventListener('click',    () => showView('board'));
document.getElementById('btnCalendar').addEventListener('click', () => showView('calendar'));
document.getElementById('btnPlan').addEventListener('click',     () => showView('plan'));

// ── Subject dropdown (Add Task form) ──────────────────────
function populateSubjectDropdown() {
  const sel = document.getElementById('taskSubject');
  const prev = sel.value;
  sel.innerHTML = subjects.map(s => {
    const col = columns.find(c => c.id === s.day);
    return `<option value="${s.id}">${escHtml(s.label)} (${col ? escHtml(col.label) : s.day})</option>`;
  }).join('');
  if (prev && subjects.find(s => s.id === prev)) sel.value = prev;
}


// ── Canvas helpers ────────────────────────────────────────
function initColumnPositions() {
  columns.forEach((col, i) => {
    if (typeof col.x !== 'number') col.x = 40 + i * 330;
    if (typeof col.y !== 'number') col.y = 40;
  });
}

function applyCanvasTransform() {
  const canvas = document.getElementById('boardCanvas');
  if (canvas) canvas.style.transform = `translate(${canvasPanX}px, ${canvasPanY}px) scale(${canvasZoom})`;
  // the background dot grid (paper.css) follows the board as it moves and zooms
  const view = document.getElementById('boardView');
  if (view) {
    view.style.setProperty('--pan-x', canvasPanX + 'px');
    view.style.setProperty('--pan-y', canvasPanY + 'px');
    view.style.setProperty('--zoom', canvasZoom);
  }
  const label = document.getElementById('canvasZoomLabel');
  if (label) label.textContent = Math.round(canvasZoom * 100) + '%';
  // panning or zooming moves every column, so her map is now stale
  if (typeof midnightRelayout === 'function') midnightRelayout();
}

// Phones and computers remember their own zoom (a computer's zoom makes no
// sense on a 375px-wide screen).
const isPhoneBoard = () => (document.getElementById('boardView')?.clientWidth || window.innerWidth) < 700;
const canvasKey = () => `hw-canvas-${isPhoneBoard() ? 'm-' : ''}${currentUser.uid}-${currentBoardId}`;

// Phone: zoom so the leftmost column fills the screen width (with a small
// edge), lined up at the top-left, so you start out reading your tasks.
function fitPhoneView() {
  const view = document.getElementById('boardView');
  if (!view || !columns.length) { canvasZoom = 1; canvasPanX = 12; canvasPanY = 12; return; }
  const first = columns.reduce((a, c) => ((c.x ?? 0) < (a.x ?? 0) ? c : a), columns[0]);
  const colEl = document.querySelector(`.board-column[data-col="${CSS.escape(String(first.id))}"]`);
  const colW  = colEl?.offsetWidth || 270;
  const edge  = 12;
  canvasZoom = Math.min(1, Math.max(0.4, (view.clientWidth - edge * 2) / colW));
  canvasPanX = edge - (first.x ?? 40) * canvasZoom;
  canvasPanY = edge - (first.y ?? 40) * canvasZoom;
}

function saveCanvasState() {
  if (!currentUser || !currentBoardId) return;
  localStorage.setItem(canvasKey(),
    JSON.stringify({ zoom: canvasZoom, panX: canvasPanX, panY: canvasPanY }));
}

function loadCanvasState() {
  if (!currentUser || !currentBoardId) return;
  // Try board-specific key first, fall back to old per-user key (migration)
  const key = canvasKey();
  const fallback = isPhoneBoard() ? null : `hw-canvas-${currentUser.uid}`;
  let s = null;
  try { s = JSON.parse(localStorage.getItem(key) || (fallback && localStorage.getItem(fallback)) || 'null'); } catch {}
  if (!s && isPhoneBoard()) {
    // First time on this phone: fit after the columns are drawn
    canvasZoom = 1; canvasPanX = 12; canvasPanY = 12;
    requestAnimationFrame(() => { fitPhoneView(); applyCanvasTransform(); });
    return;
  }
  if (s) {
    canvasZoom = typeof s.zoom  === 'number' ? s.zoom  : 1;
    canvasPanX = typeof s.panX  === 'number' ? s.panX  : 40;
    canvasPanY = typeof s.panY  === 'number' ? s.panY  : 40;
  } else {
    canvasZoom = 1; canvasPanX = 40; canvasPanY = 40;
  }
}

function bringColToFront(colId) {
  colZCounter++;
  colZOrder.set(colId, colZCounter);
  // Update the live element directly — no re-render needed
  const el = document.querySelector(`.board-column[data-col="${colId}"]`);
  if (el) el.style.zIndex = colZCounter;
}

// ── Canvas coordinate utilities ───────────────────────────
// Convert screen pixel coords → canvas-space coords (accounting for pan + zoom)
function screenToCanvas(screenX, screenY) {
  const rect = document.getElementById('boardView').getBoundingClientRect();
  return {
    x: (screenX - rect.left - canvasPanX) / canvasZoom,
    y: (screenY - rect.top  - canvasPanY) / canvasZoom,
  };
}

// Return the anchor point (in canvas space) for a connection endpoint
function getAnchorPoint(id, type) {
  if (type === 'column') {
    const c = columns.find(c => c.id === id);
    return c ? { x: c.x + 155, y: c.y } : { x: 0, y: 0 };
  }
  if (type === 'note') {
    const n = stickyNotes.find(n => n.id === id);
    return n ? { x: n.x + 100, y: n.y + 70 } : { x: 0, y: 0 };
  }
  if (type === 'floatTask') {
    const t = tasks.find(t => t.id === id);
    return t ? { x: (t.floatX || 0) + 140, y: (t.floatY || 0) + 35 } : { x: 0, y: 0 };
  }
  if (type === 'floatSubject') {
    const s = subjects.find(s => s.id === id);
    return s ? { x: (s.floatX || 0) + 140, y: (s.floatY || 0) + 30 } : { x: 0, y: 0 };
  }
  if (type === 'table') {
    const t = canvasTables.find(t => t.id === id);
    return t ? { x: (t.x || 0) + 150, y: (t.y || 0) + 40 } : { x: 0, y: 0 };
  }
  return { x: 0, y: 0 };
}

function zoomAtPoint(newZoom, px, py) {
  newZoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, newZoom));
  const cx = (px - canvasPanX) / canvasZoom;
  const cy = (py - canvasPanY) / canvasZoom;
  canvasZoom = newZoom;
  canvasPanX = px - cx * newZoom;
  canvasPanY = py - cy * newZoom;
  applyCanvasTransform();
  saveCanvasState();
}

// ── Drag-vs-pan intent on touch ───────────────────────────
// On a phone one finger is used both to *pan the board* and to *move an item*.
// We tell them apart by intent: a quick swipe pans (even if it starts on a
// column/card), while pressing-and-holding an item for a moment "picks it up"
// to move it. On a mouse there's no conflict, so dragging stays immediate.
let touchItemDragging = false;          // true while an item is held & dragging by touch
const TOUCH_HOLD_MS   = 320;            // press-and-hold time to pick an item up
const TOUCH_MOVE_TOL  = 10;             // px of finger drift allowed before it counts as a swipe

// Gate the start of an item drag. Mouse → begin immediately. Touch → begin only
// after a long-press; if the finger moves first, we bail so the board can pan.
function gateDrag(e, el, begin) {
  if (e.pointerType !== 'touch') { begin(e.clientX, e.clientY); return; }
  const sx = e.clientX, sy = e.clientY;
  let settled = false;
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true; cleanup();
    touchItemDragging = true;
    if (el) el.classList.add('touch-lifted');
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) {} }
    begin(sx, sy);
  }, TOUCH_HOLD_MS);
  function onMove(ev) {
    if (settled) return;
    if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > TOUCH_MOVE_TOL) { settled = true; cleanup(); }
  }
  function onEnd() { if (!settled) { settled = true; cleanup(); } }
  function cleanup() {
    clearTimeout(timer);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onEnd);
    window.removeEventListener('pointercancel', onEnd);
  }
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
}

function initCanvasInteractions() {
  const boardView = document.getElementById('boardView');

  // When any drag finishes, clear the "held" state and the lifted look.
  const clearTouchDrag = () => {
    if (!touchItemDragging) return;
    touchItemDragging = false;
    document.querySelectorAll('.touch-lifted').forEach(el => el.classList.remove('touch-lifted'));
  };
  window.addEventListener('pointerup', clearTouchDrag);
  window.addEventListener('pointercancel', clearTouchDrag);

  // ── Wheel: pinch → zoom, scroll → pan (like Milanote) ──
  boardView.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.ctrlKey) {
      // Pinch-to-zoom (trackpad) or Ctrl+scroll (mouse)
      // deltaY is negative when pinching out (zoom in)
      const rect   = boardView.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      // Use a smaller sensitivity for pinch (deltaY is in pixels, not lines)
      const delta  = -e.deltaY * 0.005;
      zoomAtPoint(canvasZoom + delta, mouseX, mouseY);
    } else {
      // Regular scroll → pan the canvas
      canvasPanX -= e.deltaX;
      canvasPanY -= e.deltaY;
      applyCanvasTransform();
      saveCanvasState();
    }
  }, { passive: false });

  // ── Drag on empty space to pan ────────────────────────
  boardView.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('.board-column')     ||
        e.target.closest('.column-add-col')   ||
        e.target.closest('.canvas-controls')  ||
        e.target.closest('.tool-sidebar')     ||
        e.target.closest('.sticky-note')      ||
        e.target.closest('.floating-task')    ||
        e.target.closest('.floating-subject') ||
        e.target.closest('.canvas-table')     ||
        e.target.closest('.canvas-image')) return;

    e.preventDefault();
    const startX = e.clientX - canvasPanX;
    const startY = e.clientY - canvasPanY;
    boardView.style.cursor = 'grabbing';

    function onMove(ev) {
      canvasPanX = ev.clientX - startX;
      canvasPanY = ev.clientY - startY;
      applyCanvasTransform();
    }
    function onUp() {
      boardView.style.cursor = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup',   onUp);
      saveCanvasState();
    }
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup',   onUp);
  });

  // ── Touch: one finger pans, two fingers pinch-to-zoom (mobile) ──
  // Mirrors the mouse-drag pan above. A touch that starts on a card,
  // column, note, or control is left alone so taps and buttons still work.
  // Panning may start almost anywhere now (so a swipe traverses the board even
  // if it lands on a column or card). We only refuse to pan when the finger is
  // on a real control that needs the tap itself — buttons, inputs, checkboxes.
  const onControl = t =>
    t.closest('button, input, textarea, select, a, label, .card-checkbox, .sticky-note-color-swatch') ||
    t.closest('.canvas-controls') || t.closest('.tool-sidebar');

  let touchMode = null;                 // 'pan' | 'pinch' | null
  let tStartX = 0, tStartY = 0;         // pan reference (offset form)
  let panFromX = 0, panFromY = 0;       // raw finger start, for the swipe threshold
  let panActive = false;                // becomes true once the finger has moved enough to pan
  let pinchDist0 = 0, pinchZoom0 = 1, pinchCX = 0, pinchCY = 0;
  const twoFingerDist = (a, b) => Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);

  function beginPinch(e) {
    const [a, b] = e.touches;
    const rect = boardView.getBoundingClientRect();
    touchMode   = 'pinch';
    pinchDist0  = twoFingerDist(a, b) || 1;
    pinchZoom0  = canvasZoom;
    pinchCX     = (a.clientX + b.clientX) / 2 - rect.left;
    pinchCY     = (a.clientY + b.clientY) / 2 - rect.top;
  }

  function armPan(touch) {
    touchMode = 'pan';
    panActive = false;
    panFromX = touch.clientX; panFromY = touch.clientY;
    tStartX = touch.clientX - canvasPanX;
    tStartY = touch.clientY - canvasPanY;
  }

  boardView.addEventListener('touchstart', e => {
    if (e.touches.length === 2) {
      beginPinch(e);
      e.preventDefault();
    } else if (e.touches.length === 1) {
      if (connectMode) { touchMode = null; return; }            // connect mode draws its own line
      if (onControl(e.target)) { touchMode = null; return; }    // let taps / buttons work
      armPan(e.touches[0]);
    }
  }, { passive: false });

  boardView.addEventListener('touchmove', e => {
    if (touchMode === 'pinch' && e.touches.length === 2) {
      const dist = twoFingerDist(e.touches[0], e.touches[1]);
      zoomAtPoint(pinchZoom0 * (dist / pinchDist0), pinchCX, pinchCY);
      e.preventDefault();
    } else if (touchMode === 'pan' && e.touches.length === 1) {
      if (touchItemDragging) return;    // an item is being long-pressed & moved — don't pan
      const cx = e.touches[0].clientX, cy = e.touches[0].clientY;
      if (!panActive) {
        // Wait until the finger clearly swipes; this leaves room for a
        // press-and-hold on an item (which arms an item drag instead).
        if (Math.hypot(cx - panFromX, cy - panFromY) < TOUCH_MOVE_TOL) return;
        panActive = true;
        tStartX = cx - canvasPanX;      // reset origin so the pan doesn't jump
        tStartY = cy - canvasPanY;
      }
      canvasPanX = cx - tStartX;
      canvasPanY = cy - tStartY;
      applyCanvasTransform();
      e.preventDefault();
    }
  }, { passive: false });

  boardView.addEventListener('touchend', e => {
    if (touchMode === 'pan' && panActive || touchMode === 'pinch') saveCanvasState();
    if (e.touches.length === 0) {
      touchMode = null;                 // all fingers up
    } else if (e.touches.length === 1) {
      // A finger lifted after a pinch — hand off to a fresh pan so it doesn't jump.
      if (connectMode || onControl(e.target)) { touchMode = null; return; }
      armPan(e.touches[0]);
    }
  }, { passive: false });

  // ── Zoom control buttons ──────────────────────────────
  // The + and − buttons snap to fixed steps that always include 100%
  // (… 70%, 85%, 100%, 115%, 130% …), so from an in-between zoom like 93%
  // the next click lands on 100% or 85% instead of skipping 100%.
  const zoomStepFrom = (z, dir) => {
    const k = (z - 1) / ZOOM_STEP;
    const next = dir > 0 ? Math.floor(k + 1e-6) + 1 : Math.ceil(k - 1e-6) - 1;
    return Math.round((1 + next * ZOOM_STEP) * 100) / 100;
  };
  document.getElementById('canvasZoomIn').addEventListener('click', () => {
    const v = document.getElementById('boardView').getBoundingClientRect();
    zoomAtPoint(zoomStepFrom(canvasZoom, +1), v.width / 2, v.height / 2);
  });
  document.getElementById('canvasZoomOut').addEventListener('click', () => {
    const v = document.getElementById('boardView').getBoundingClientRect();
    zoomAtPoint(zoomStepFrom(canvasZoom, -1), v.width / 2, v.height / 2);
  });
  document.getElementById('canvasReset').addEventListener('click', () => {
    if (isPhoneBoard()) fitPhoneView();
    else { canvasZoom = 1; canvasPanX = 40; canvasPanY = 40; }
    applyCanvasTransform();
    saveCanvasState();
  });
}

// ── Board ─────────────────────────────────────────────────
function renderBoard() {
  // Show/hide the empty-board template picker
  const emptyState = document.getElementById('boardEmptyState');
  if (emptyState) emptyState.classList.toggle('hidden', columns.length > 0);

  initColumnPositions();
  const container = document.getElementById('boardColumns');

  container.innerHTML = columns.map(col => {
    const zIdx     = colZOrder.get(col.id) || 1;
    return `
      <div class="board-column" data-col="${col.id}"
           style="--col-accent:${col.color};--col-tint:${col.tint === 'none' ? 'transparent' : (col.tint || col.color)};left:${col.x}px;top:${col.y}px;z-index:${zIdx}">
        <div class="column-header">
          <div class="column-title-row">
            <h2 class="column-title" data-id="${col.id}" title="Double-click to rename">${escHtml(col.label)}</h2>
            <div class="column-header-actions">
              <button class="column-header-btn customize-col-color-btn" data-id="${col.id}" title="Colors" aria-label="Column colors" style="background:${col.color}"></button>
              <button class="column-header-btn rename-col-btn" data-id="${col.id}" title="Rename" aria-label="Rename">${tnIcon('edit')}</button>
              <button class="column-header-btn danger delete-col-btn" data-id="${col.id}" title="Delete" aria-label="Delete">${tnIcon('trash')}</button>
            </div>
          </div>
        </div>
        <div class="column-body" id="col-${col.id}"></div>
        <button class="column-add-class-btn" data-day="${col.id}">＋ Add group</button>
      </div>`;
  }).join('');

  // Place the "+ Add column" button to the right of all existing columns.
  // A brand-new board has none yet: it stays hidden so the layout picker is
  // the only choice (picking "Blank" brings up its form instead).
  const addColX = columns.length > 0 ? Math.max(...columns.map(c => c.x + 310)) + 24 : 40;
  const addColY = columns.length > 0 ? Math.min(...columns.map(c => c.y)) : 40;
  container.innerHTML += `
    <div class="column-add-col${columns.length ? '' : ' hidden'}" id="addColumnBtn" style="left:${addColX}px;top:${addColY}px">
      <span class="column-add-col-icon">＋</span>
      <span class="column-add-col-label">Add column</span>
    </div>`;

  columns.forEach(col => renderColumnTasks(col.id));

  container.querySelectorAll('.column-add-class-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      openClasses();
      document.getElementById('newClassDay').value = btn.dataset.day;
      document.querySelector('.add-class-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  container.querySelectorAll('.customize-col-color-btn').forEach(btn =>
    btn.addEventListener('click', () => openColumnColors(btn.dataset.id, btn))
  );
  container.querySelectorAll('.column-title').forEach(h =>
    h.addEventListener('dblclick', e => { e.preventDefault(); renameColumn(h.dataset.id); })
  );
  container.querySelectorAll('.rename-col-btn').forEach(btn =>
    btn.addEventListener('click', () => renameColumn(btn.dataset.id))
  );
  container.querySelectorAll('.delete-col-btn').forEach(btn =>
    btn.addEventListener('click', () => deleteColumn(btn.dataset.id))
  );
  document.getElementById('addColumnBtn').addEventListener('click', showAddColumnForm);

  // ── Column free-drag on infinite canvas ────────────────
  container.querySelectorAll('.board-column').forEach(colEl => {
    const colId  = colEl.dataset.col;

    // Clicking anywhere on a column brings it in front of any overlapping ones.
    // Uses capture phase so it fires before children stop propagation.
    colEl.addEventListener('pointerdown', e => {
      if (connectMode) return;  // handled by boardView capture in initConnectMode
      bringColToFront(colId);
    }, { capture: true });

    // Drag column by clicking blank space in the header (not buttons or the rename box)
    const colHeader = colEl.querySelector('.column-header');
    colHeader.addEventListener('pointerdown', e => {
      if (connectMode) return;
      if (e.button && e.button !== 0) return;   // ignore right/middle mouse buttons
      if (e.target.closest('.column-header-actions, button, input')) return;
      if (getSettings().lockColumns) return;     // "Lock columns in place" is on in Settings

      const col = columns.find(c => c.id === colId);
      if (!col) return;

      e.stopPropagation();
      if (e.pointerType !== 'touch') e.preventDefault();

      gateDrag(e, colEl, (sx, sy) => {          // touch: hold to pick up; mouse: immediate
        colEl.classList.add('col-dragging');
        colEl.style.zIndex = 9999; // on top of everything while dragging

        const startMouseX = sx;
        const startMouseY = sy;
        const startColX   = col.x;
        const startColY   = col.y;

        function onMove(ev) {
          const dx = (ev.clientX - startMouseX) / canvasZoom;
          const dy = (ev.clientY - startMouseY) / canvasZoom;
          col.x = startColX + dx;
          col.y = startColY + dy;
          colEl.style.left = col.x + 'px';
          colEl.style.top  = col.y + 'px';
        }

        function onUp() {
          colEl.classList.remove('col-dragging');
          // Restore to its bring-to-front z-index (already the highest from click)
          colEl.style.zIndex = colZOrder.get(colId) || 1;
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup',   onUp);
          saveColumns();
          // Nudge the "Add column" button to follow
          const addBtn = document.getElementById('addColumnBtn');
          if (addBtn) {
            addBtn.style.left = (Math.max(...columns.map(c => c.x + 310)) + 24) + 'px';
            addBtn.style.top  = Math.min(...columns.map(c => c.y)) + 'px';
          }
        }

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup',   onUp);
      });
    });
  });

  container.classList.toggle('cols-locked', !!getSettings().lockColumns);
  applyCanvasTransform();
  renderStatusLine();
  // Render canvas annotations — always after innerHTML is set above
  renderStickyNotes();
  renderFloatingItems();
  renderCanvasTables();
  renderCanvasImages();
  renderConnections();
  paintSelection();
}

// ──────────────────────────────────────────────────────────
// SHARED UTILITIES
// ──────────────────────────────────────────────────────────
// Auto-resize a textarea to fit its content (call after appending to DOM)
function autoResizeTA(ta) {
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}

// ──────────────────────────────────────────────────────────
// STICKY NOTES
// ──────────────────────────────────────────────────────────
const NOTE_COLORS = ['#FFF9C4', '#FFD6E0', '#C8E6FF', '#C8F5D8', '#E8D6FF'];
const CHEVRON_SVG = `<svg width="10" height="10" viewBox="0 0 10 10" fill="none">
  <path d="M2 3.5l3 3 3-3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
const GRIP_SVG = `<svg width="8" height="12" viewBox="0 0 8 12" fill="currentColor">
  <circle cx="2" cy="2"  r="1.3"/><circle cx="6" cy="2"  r="1.3"/>
  <circle cx="2" cy="6"  r="1.3"/><circle cx="6" cy="6"  r="1.3"/>
  <circle cx="2" cy="10" r="1.3"/><circle cx="6" cy="10" r="1.3"/>
</svg>`;
const ARROW_SVG = `<svg width="11" height="11" viewBox="0 0 11 11" fill="none">
  <path d="M2 5.5h7M6 2.5l3 3-3 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

function renderStickyNotes() {
  document.querySelectorAll('#boardColumns .sticky-note').forEach(el => el.remove());
  const container = document.getElementById('boardColumns');
  if (!container) return;

  stickyNotes.forEach(note => {
    const el = document.createElement('div');
    el.className = 'sticky-note';
    el.dataset.noteId = note.id;
    el.style.left      = (note.x || 200) + 'px';
    el.style.top       = (note.y || 200) + 'px';
    el.style.background = note.color || NOTE_COLORS[0];
    el.style.zIndex    = '10';

    const swatches = NOTE_COLORS.map(c =>
      `<span class="sticky-note-color-swatch${c === note.color ? ' active' : ''}"
             style="background:${c}" data-color="${c}"></span>`
    ).join('');

    if (note.folded) el.classList.add('folded');

    el.innerHTML = `
      <div class="sticky-note-header">
        <div class="sticky-note-colors">${swatches}</div>
        <button class="sticky-note-fold" title="${note.folded ? 'Expand note' : 'Collapse note'}">${CHEVRON_SVG}</button>
        <button class="sticky-note-delete" title="Delete note">✕</button>
      </div>
      <textarea class="sticky-note-textarea" placeholder="Write something…"></textarea>`;

    // Set textarea value safely (avoid HTML injection)
    el.querySelector('textarea').value = note.text || '';

    container.appendChild(el);

    // Auto-resize textarea to fit content (called after append so scrollHeight is accurate)
    autoResizeTA(el.querySelector('textarea'));

    // ── Textarea: debounced save + auto-resize + prevent canvas pan
    const ta = el.querySelector('textarea');
    let debounceTimer;
    ta.addEventListener('input', () => {
      note.text = ta.value;
      autoResizeTA(ta);
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => saveStickyNotes(), 800);
    });
    // Leaving the box saves straight away, so live sync can't swap in an
    // older copy of the note before the delayed save above has gone out.
    ta.addEventListener('blur', () => { if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; saveStickyNotes(); } });
    ta.addEventListener('mousedown', e => e.stopPropagation());

    // ── Color swatches
    el.querySelectorAll('.sticky-note-color-swatch').forEach(sw => {
      sw.addEventListener('click', () => {
        note.color = sw.dataset.color;
        el.style.background = note.color;
        el.querySelectorAll('.sticky-note-color-swatch').forEach(s =>
          s.classList.toggle('active', s.dataset.color === note.color));
        saveStickyNotes();
      });
    });

    // ── Fold / collapse toggle
    el.querySelector('.sticky-note-fold').addEventListener('click', e => {
      e.stopPropagation();
      note.folded = !note.folded;
      el.classList.toggle('folded', note.folded);
      e.currentTarget.title = note.folded ? 'Expand note' : 'Collapse note';
      saveStickyNotes();
    });

    // ── Delete
    el.querySelector('.sticky-note-delete').addEventListener('click', e => {
      e.stopPropagation();
      deleteStickyNote(note.id);
    });

    // ── Drag: click anywhere on the note except textarea / buttons / swatches
    el.addEventListener('pointerdown', e => {
      if (connectMode) return;  // let boardView capture handle connect
      if (e.button && e.button !== 0) return;   // ignore right/middle mouse buttons
      if (e.target.closest('textarea, button, .sticky-note-color-swatch')) return;
      e.stopPropagation();
      if (e.pointerType !== 'touch') e.preventDefault();
      gateDrag(e, el, (sx, sy) => {             // touch: hold to pick up; mouse: immediate
        const startMX = sx, startMY = sy;
        const startNX = note.x, startNY = note.y;
        el.style.cursor = 'grabbing';
        function onMove(ev) {
          note.x = startNX + (ev.clientX - startMX) / canvasZoom;
          note.y = startNY + (ev.clientY - startMY) / canvasZoom;
          el.style.left = note.x + 'px';
          el.style.top  = note.y + 'px';
          renderConnections();
        }
        function onUp() {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup',   onUp);
          el.style.cursor = '';
          saveStickyNotes();
          renderConnections();
        }
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup',   onUp);
      });
    });
  });
}

// ──────────────────────────────────────────────────────────
// CANVAS TABLES
// ──────────────────────────────────────────────────────────
function renderCanvasTables() {
  document.querySelectorAll('#boardColumns .canvas-table').forEach(el => el.remove());
  const container = document.getElementById('boardColumns');
  if (!container) return;

  canvasTables.forEach(tbl => {
    const el = document.createElement('div');
    el.className = 'canvas-table';
    el.dataset.tableId = tbl.id;
    el.style.left   = (tbl.x || 400) + 'px';
    el.style.top    = (tbl.y || 300) + 'px';
    el.style.zIndex = '10';
    if (tbl.folded) el.classList.add('folded');

    // Header row
    const header = document.createElement('div');
    header.className = 'canvas-table-header';
    header.innerHTML = `
      <div class="canvas-table-drag">${GRIP_SVG}</div>
      <span class="canvas-table-label">Table</span>
      <button class="canvas-table-fold"   title="${tbl.folded ? 'Expand' : 'Collapse'}">${CHEVRON_SVG}</button>
      <button class="canvas-table-delete" title="Delete table">✕</button>`;
    el.appendChild(header);

    // Cell grid
    const grid = document.createElement('div');
    grid.className = 'canvas-table-grid';
    grid.style.gridTemplateColumns = `repeat(${tbl.cols}, 100px)`;
    for (let ri = 0; ri < tbl.rows; ri++) {
      for (let ci = 0; ci < tbl.cols; ci++) {
        const idx = ri * tbl.cols + ci;
        const inp = document.createElement('input');
        inp.type  = 'text';
        inp.className = 'canvas-table-cell';
        inp.value = tbl.data[idx] || '';
        inp.placeholder = '…';
        inp.addEventListener('mousedown', e => e.stopPropagation());
        inp.addEventListener('input', () => {
          tbl.data[idx] = inp.value;
          clearTimeout(inp._saveTimer);
          inp._saveTimer = setTimeout(() => saveCanvasTables(), 600);
        });
        inp.addEventListener('blur', () => { if (inp._saveTimer) { clearTimeout(inp._saveTimer); inp._saveTimer = null; saveCanvasTables(); } });
        grid.appendChild(inp);
      }
    }
    el.appendChild(grid);

    // + Add row button
    const addRow = document.createElement('button');
    addRow.className = 'canvas-table-add-row';
    addRow.textContent = '+ row';
    addRow.addEventListener('click', () => {
      tbl.rows++;
      for (let c = 0; c < tbl.cols; c++) tbl.data.push('');
      saveCanvasTables();
      renderCanvasTables();
    });
    el.appendChild(addRow);

    // + Add col button (inside the header)
    const addCol = document.createElement('button');
    addCol.className = 'canvas-table-add-col';
    addCol.textContent = '+ col';
    addCol.addEventListener('click', () => {
      const oldCols = tbl.cols;
      tbl.cols++;
      // Rebuild flat array with the new column inserted at the end of each row
      const newData = [];
      for (let ri = 0; ri < tbl.rows; ri++) {
        for (let ci = 0; ci < tbl.cols; ci++) {
          newData.push(ci < oldCols ? (tbl.data[ri * oldCols + ci] || '') : '');
        }
      }
      tbl.data = newData;
      saveCanvasTables();
      renderCanvasTables();
    });
    header.appendChild(addCol);

    container.appendChild(el);

    // ── Fold toggle
    header.querySelector('.canvas-table-fold').addEventListener('click', e => {
      e.stopPropagation();
      tbl.folded = !tbl.folded;
      el.classList.toggle('folded', tbl.folded);
      saveCanvasTables();
    });

    // ── Delete
    header.querySelector('.canvas-table-delete').addEventListener('click', e => {
      e.stopPropagation();
      canvasTables = canvasTables.filter(t => t.id !== tbl.id);
      saveCanvasTables();
      el.remove();
    });

    // ── Drag via grip handle
    const grip = header.querySelector('.canvas-table-drag');
    grip.addEventListener('pointerdown', e => {
      if (e.button && e.button !== 0) return;   // ignore right/middle mouse buttons
      e.stopPropagation();
      if (e.pointerType !== 'touch') e.preventDefault();
      gateDrag(e, el, (sx, sy) => {             // touch: hold to pick up; mouse: immediate
        const startMX = sx, startMY = sy;
        const startX  = tbl.x, startY = tbl.y;
        function onMove(ev) {
          tbl.x = startX + (ev.clientX - startMX) / canvasZoom;
          tbl.y = startY + (ev.clientY - startMY) / canvasZoom;
          el.style.left = tbl.x + 'px';
          el.style.top  = tbl.y + 'px';
        }
        function onUp() {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup',   onUp);
          saveCanvasTables();
        }
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup',   onUp);
      });
    });

  });
}

// ──────────────────────────────────────────────────────────
// CANVAS IMAGES
// ──────────────────────────────────────────────────────────
// Remove a picture's file from Firebase Storage, not just from the board.
// A download link works as a pointer to the file. If it fails (offline, or
// the file is already gone) the board still updates; we just log it.
// Returns true once the file is gone.
async function deleteStoredImage(url) {
  if (!url) return true;
  try { await deleteObject(storageRef(storage, url)); }
  catch (err) {
    if (err.code !== 'storage/object-not-found') { console.warn('Could not delete picture file:', err); return false; }
  }
  return true;
}

function renderCanvasImages() {
  document.querySelectorAll('#boardColumns .canvas-image').forEach(el => el.remove());
  const container = document.getElementById('boardColumns');
  if (!container) return;

  canvasImages.forEach(img => {
    const el = document.createElement('div');
    el.className = 'canvas-image';
    el.dataset.imgId = img.id;
    el.style.left   = (img.x || 500) + 'px';
    el.style.top    = (img.y || 300) + 'px';
    el.style.width  = (img.w || 240) + 'px';
    el.style.zIndex = '10';

    el.innerHTML = `
      <div class="canvas-image-header">
        <div class="canvas-image-drag">${GRIP_SVG}</div>
        <button class="canvas-image-delete" title="Remove image">✕</button>
      </div>
      <img class="canvas-image-img" src="${escHtml(img.url)}" alt="Canvas image" draggable="false" />`;
    container.appendChild(el);

    // ── Delete
    el.querySelector('.canvas-image-delete').addEventListener('click', e => {
      e.stopPropagation();
      canvasImages = canvasImages.filter(i => i.id !== img.id);
      saveCanvasImages();             // the file itself is erased once Undo can't need it (see sweepPictures)
      el.remove();
    });

    // ── Drag via grip
    const grip = el.querySelector('.canvas-image-drag');
    grip.addEventListener('pointerdown', e => {
      if (e.button && e.button !== 0) return;   // ignore right/middle mouse buttons
      e.stopPropagation();
      if (e.pointerType !== 'touch') e.preventDefault();
      gateDrag(e, el, (sx, sy) => {             // touch: hold to pick up; mouse: immediate
        const startMX = sx, startMY = sy;
        const startX = img.x, startY = img.y;
        function onMove(ev) {
          img.x = startX + (ev.clientX - startMX) / canvasZoom;
          img.y = startY + (ev.clientY - startMY) / canvasZoom;
          el.style.left = img.x + 'px';
          el.style.top  = img.y + 'px';
        }
        function onUp() {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup',   onUp);
          saveCanvasImages();
        }
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup',   onUp);
      });
    });
  });
}

// ──────────────────────────────────────────────────────────
// CONNECTION LINES
// ──────────────────────────────────────────────────────────
function renderConnections() {
  const container = document.getElementById('boardColumns');
  if (!container) return;

  let svg = document.getElementById('connectionsSvg');
  if (!svg) {
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'connectionsSvg';
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    container.insertBefore(svg, container.firstChild);
    // Add arrowhead markers once
    svg.innerHTML = `<defs>
      <marker id="conn-arrow" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
        <polygon points="0 0, 10 3.5, 0 7" fill="var(--accent)" fill-opacity="0.8"/>
      </marker>
      <marker id="conn-arrow-sel" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
        <polygon points="0 0, 10 3.5, 0 7" fill="#DC2626"/>
      </marker>
    </defs>`;
  }

  // Remove old paths only (keep <defs>)
  svg.querySelectorAll('path').forEach(p => p.remove());

  connections.forEach(conn => {
    const from = getAnchorPoint(conn.fromId, conn.fromType);
    const to   = getAnchorPoint(conn.toId,   conn.toType);
    const cpY  = Math.max(60, Math.abs(to.y - from.y) * 0.4);
    const d    = `M ${from.x} ${from.y} C ${from.x} ${from.y + cpY}, ${to.x} ${to.y - cpY}, ${to.x} ${to.y}`;
    const isSel = conn.id === selectedConnectionId;

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('class', `connection-line${isSel ? ' selected' : ''}`);
    path.setAttribute('marker-end', isSel ? 'url(#conn-arrow-sel)' : 'url(#conn-arrow)');
    path.dataset.connId = conn.id;

    // Click: first click selects (turns red), second click deletes
    path.addEventListener('click', async e => {
      e.stopPropagation();
      if (selectedConnectionId === conn.id) {
        if (await tnConfirm({ title: 'Delete this connection?', message: 'The arrow between these two things will be removed.', confirmText: 'Delete', danger: true })) {
          connections = connections.filter(c => c.id !== conn.id);
          selectedConnectionId = null;
          saveConnections();
        } else {
          selectedConnectionId = null;
        }
        renderConnections();
      } else {
        selectedConnectionId = conn.id;
        renderConnections();
      }
    });

    svg.appendChild(path);
  });
}



function enterConnectMode() {
  connectMode   = true;
  connectSource = null;
  document.getElementById('toolbarConnectMode')?.classList.add('active');
  document.getElementById('boardView')?.classList.add('connect-mode-active');
}

function exitConnectMode() {
  connectMode   = false;
  connectSource = null;
  document.getElementById('toolbarConnectMode')?.classList.remove('active');
  document.getElementById('boardView')?.classList.remove('connect-mode-active');
  document.getElementById('connectionsSvg')?.querySelector('.preview-line')?.remove();
  document.querySelectorAll('.connect-source-highlight').forEach(el =>
    el.classList.remove('connect-source-highlight'));
}

// ── getConnectTarget: find the connectable element wrapping a DOM node ──────
function getConnectTarget(el) {
  const col   = el?.closest('.board-column');
  const note  = el?.closest('.sticky-note');
  const table = el?.closest('.canvas-table');
  const fTask = el?.closest('.floating-task');
  const fSubj = el?.closest('.floating-subject');
  if (col)   return { el: col,   id: col.dataset.col,       type: 'column' };
  if (note)  return { el: note,  id: note.dataset.noteId,   type: 'note' };
  if (table) return { el: table, id: table.dataset.tableId, type: 'table' };
  if (fTask) return { el: fTask, id: fTask.dataset.taskId,  type: 'floatTask' };
  if (fSubj) return { el: fSubj, id: fSubj.dataset.subjId,  type: 'floatSubject' };
  return null;
}

function initConnectMode() {
  if (connectModeListenersInitialized) return;
  connectModeListenersInitialized = true;

  const boardView = document.getElementById('boardView');

  // ── Drag-to-connect: pointerdown on any connectable element starts a line ──
  // (pointer events → works with both mouse and touch)
  boardView.addEventListener('pointerdown', e => {
    if (!connectMode || (e.button && e.button !== 0)) return;
    const source = getConnectTarget(e.target);
    if (!source) return;

    e.preventDefault();
    e.stopPropagation();   // capture fires first — prevents element's own handlers

    connectSource = { id: source.id, type: source.type };
    source.el.classList.add('connect-source-highlight');
    let hoveredDrop = null;

    function drawPreview(clientX, clientY) {
      const svg = document.getElementById('connectionsSvg');
      if (!svg) return;
      svg.querySelector('.preview-line')?.remove();
      const pos  = screenToCanvas(clientX, clientY);
      const from = getAnchorPoint(source.id, source.type);
      const dy   = pos.y - from.y;
      const cpY  = Math.max(60, Math.abs(dy) * 0.4);
      const d    = `M ${from.x} ${from.y} C ${from.x} ${from.y + cpY}, ${pos.x} ${pos.y - cpY}, ${pos.x} ${pos.y}`;
      const preview = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      preview.setAttribute('d', d);
      preview.setAttribute('class', 'preview-line');
      svg.appendChild(preview);
    }

    function onMove(ev) {
      drawPreview(ev.clientX, ev.clientY);
      // Highlight potential drop target as user hovers over it
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const drop  = getConnectTarget(under);
      if (hoveredDrop && hoveredDrop.el !== source.el) {
        hoveredDrop.el.classList.remove('connect-drop-highlight');
      }
      if (drop && drop.id !== source.id) {
        drop.el.classList.add('connect-drop-highlight');
        hoveredDrop = drop;
      } else {
        hoveredDrop = null;
      }
    }

    function onUp(ev) {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup',   onUp);
      // Clean up visual state
      document.getElementById('connectionsSvg')?.querySelector('.preview-line')?.remove();
      document.querySelectorAll('.connect-source-highlight, .connect-drop-highlight')
        .forEach(el => el.classList.remove('connect-source-highlight', 'connect-drop-highlight'));

      // Find element under release point
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const drop  = getConnectTarget(under);
      if (drop && drop.id !== source.id) {
        const dupe = connections.some(c =>
          (c.fromId === source.id && c.toId === drop.id) ||
          (c.fromId === drop.id   && c.toId === source.id)
        );
        if (!dupe) {
          connections.push({
            id:       genId(),
            fromId:   source.id,
            fromType: source.type,
            toId:     drop.id,
            toType:   drop.type,
          });
          saveConnections();
        }
      }
      connectSource = null;
      renderConnections();
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup',   onUp);
  }, { capture: true });

  // Escape cancels connect mode entirely
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && connectMode) exitConnectMode();
  });
}

function initToolbar() {
  const bv = document.getElementById('boardView');

  // ── Sidebar toggle ────────────────────────────────────
  document.getElementById('toolSidebarToggle')?.addEventListener('click', e => {
    e.stopPropagation();
    document.getElementById('toolSidebar')?.classList.toggle('open');
  });
  // Close sidebar when clicking elsewhere on board
  bv.addEventListener('mousedown', e => {
    if (!e.target.closest('#toolSidebar')) {
      document.getElementById('toolSidebar')?.classList.remove('open');
    }
  }, { capture: true });

  // ── Add sticky note ───────────────────────────────────
  document.getElementById('toolbarAddNote')?.addEventListener('click', () => {
    document.getElementById('toolSidebar')?.classList.remove('open');
    const r   = bv.getBoundingClientRect();
    const pos = screenToCanvas(r.left + bv.offsetWidth / 2, r.top + bv.offsetHeight / 2);
    const note = { id: genId(), text: '', x: pos.x - 100, y: pos.y - 70, color: NOTE_COLORS[0] };
    stickyNotes.push(note);
    saveStickyNotes();
    renderStickyNotes();
    document.querySelector(`.sticky-note[data-note-id="${note.id}"] textarea`)?.focus();
  });

  // ── Connect mode toggle ───────────────────────────────
  document.getElementById('toolbarConnectMode')?.addEventListener('click', () => {
    document.getElementById('toolSidebar')?.classList.remove('open');
    if (connectMode) exitConnectMode(); else enterConnectMode();
  });

  // ── Add table ─────────────────────────────────────────
  document.getElementById('toolbarAddTable')?.addEventListener('click', () => {
    document.getElementById('toolSidebar')?.classList.remove('open');
    const r   = bv.getBoundingClientRect();
    const pos = screenToCanvas(r.left + bv.offsetWidth / 2, r.top + bv.offsetHeight / 2);
    const rows = 3, cols = 3;
    const tbl = {
      id:     genId(),
      x:      pos.x - 170,
      y:      pos.y - 60,
      rows, cols,
      data:   Array(rows * cols).fill(''),   // flat: index = ri*cols + ci
      folded: false,
    };
    canvasTables.push(tbl);
    saveCanvasTables();
    renderCanvasTables();
  });

  // ── Add image (file picker) ───────────────────────────
  document.getElementById('toolbarAddImage')?.addEventListener('click', () => {
    document.getElementById('toolSidebar')?.classList.remove('open');
    document.getElementById('imageFileInput')?.click();
  });
  document.getElementById('imageFileInput')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file || !currentUser || !currentBoardId) return;
    e.target.value = ''; // reset so same file can be re-selected
    try {
      const path = `users/${currentUser.uid}/boards/${currentBoardId}/${genId()}_${file.name}`;
      const imgRef = storageRef(storage, path);
      await uploadBytes(imgRef, file);
      const url = await getDownloadURL(imgRef);
      const r   = bv.getBoundingClientRect();
      const pos = screenToCanvas(r.left + bv.offsetWidth / 2, r.top + bv.offsetHeight / 2);
      const img = { id: genId(), x: pos.x - 120, y: pos.y - 80, url, w: 240, h: 0 };
      canvasImages.push(img);
      saveCanvasImages();
      renderCanvasImages();
    } catch (err) {
      console.error('Image upload failed:', err);
      tnAlert({ title: "Couldn't add that picture", message: 'Something went wrong while uploading it. Please try again in a moment.' });
    }
  });

  // Clicking the background deselects the active connection line
  bv.addEventListener('mousedown', e => {
    if (connectMode) return; // handled by initConnectMode
    if (selectedConnectionId && !e.target.closest('#connectionsSvg')) {
      selectedConnectionId = null;
      renderConnections();
    }
  });
}

// ──────────────────────────────────────────────────────────
// FLOATING TASKS & SUBJECTS
// ──────────────────────────────────────────────────────────

// Shared drag logic for floating items (tasks and subjects)
// ── Find the closest column within `threshold` screen pixels ─
function findNearestColumn(clientX, clientY, threshold) {
  let nearest = null, minDist = threshold;
  document.querySelectorAll('.board-column').forEach(col => {
    const r = col.getBoundingClientRect();
    const dx = Math.max(r.left - clientX, 0, clientX - r.right);
    const dy = Math.max(r.top  - clientY, 0, clientY - r.bottom);
    const d  = Math.sqrt(dx * dx + dy * dy);
    if (d < minDist) { minDist = d; nearest = col; }
  });
  return nearest;
}

// ── Attach a floating item back to a column ───────────────
function attachFloatToColumn(colId, dataObj, kind) {
  if (kind === 'task') {
    const subj = subjects.find(s => s.id === dataObj.subject);
    if (subj) subj.day = colId;
    dataObj.floated = false; dataObj.floatX = null; dataObj.floatY = null;
    saveTasks(); saveSubjects();
  } else {
    dataObj.day = colId;
    dataObj.floated = false; dataObj.floatX = null; dataObj.floatY = null;
    saveSubjects();
  }
}

// ── Shared drag engine for any floating canvas item ───────
// Call with the current mouse position to start a drag immediately
// (works both from mousedown on handle AND from drag-out of column)
function startActiveDrag(el, dataObj, kind, initMX, initMY) {
  const startX = dataObj.floatX || 0;
  const startY = dataObj.floatY || 0;
  el.classList.add('floating-dragging');

  function onMove(ev) {
    dataObj.floatX = startX + (ev.clientX - initMX) / canvasZoom;
    dataObj.floatY = startY + (ev.clientY - initMY) / canvasZoom;
    el.style.left = dataObj.floatX + 'px';
    el.style.top  = dataObj.floatY + 'px';
    // Highlight nearest column (direct hit or within 70px proximity)
    el.style.pointerEvents = 'none';
    const under = document.elementFromPoint(ev.clientX, ev.clientY);
    el.style.pointerEvents = '';
    const directCol  = under?.closest('.board-column');
    const nearestCol = directCol || findNearestColumn(ev.clientX, ev.clientY, 70);
    document.querySelectorAll('.board-column').forEach(col =>
      col.classList.toggle('drop-target-highlight', col === nearestCol));
    renderConnections();
  }

  function onUp(ev) {
    el.classList.remove('floating-dragging');
    document.querySelectorAll('.board-column').forEach(col =>
      col.classList.remove('drop-target-highlight'));
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup',   onUp);

    // Direct hit test
    el.style.pointerEvents = 'none';
    const dropColEl = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.board-column');
    el.style.pointerEvents = '';

    // Proximity snap fallback: if not directly on a column, check within 70px
    const targetCol = dropColEl || findNearestColumn(ev.clientX, ev.clientY, 70);
    if (targetCol) {
      attachFloatToColumn(targetCol.dataset.col, dataObj, kind);
      renderBoard();
    } else {
      if (kind === 'task') saveTasks(); else saveSubjects();
      renderConnections();
    }
  }

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup',   onUp);
}

// ── Wire drag handle on a floating element ────────────────
function initFloatDrag(el, dataObj, kind) {
  const handle = el.querySelector('.floating-drag-handle');
  if (!handle) return;
  handle.addEventListener('pointerdown', e => {
    if (e.button && e.button !== 0) return;   // ignore right/middle mouse buttons
    e.stopPropagation();
    if (e.pointerType !== 'touch') e.preventDefault();
    gateDrag(e, el, (sx, sy) => startActiveDrag(el, dataObj, kind, sx, sy));
  });
}

// ── Drag a card OUT of its column by grabbing blank area ──
function addCardDragOut(cardEl, colEl) {
  // NOTE: no preventDefault here — a tap must still open the card. On a mouse a
  // 50px drag tells a real drag from a tap; on touch the press-and-hold already
  // did, so any movement then floats the card out.
  cardEl.addEventListener('pointerdown', e => {
    if (e.button && e.button !== 0) return;   // ignore right/middle mouse buttons
    // Only blank card area — skip interactive elements
    if (e.target.closest('input, button, label, .card-due, .card-notes')) return;
    if (connectMode) return;
    const touch = e.pointerType === 'touch';

    gateDrag(e, cardEl, (sx, sy) => {         // touch: hold to pick up; mouse: immediate
      const startMX = sx, startMY = sy;
      const floatAfter = touch ? 0 : 50;      // hold already confirmed intent on touch
      let triggered = false;

      function onMove(ev) {
        if (triggered) return;
        const dist = Math.hypot(ev.clientX - startMX, ev.clientY - startMY);
        if (dist < floatAfter) return;
        triggered = true;

        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);

        const taskId = cardEl.dataset.taskId;
        const task   = tasks.find(t => t.id === taskId);
        if (!task || task.floated) return;

        const pos    = screenToCanvas(ev.clientX, ev.clientY);
        task.floated = true;
        task.floatX  = pos.x - 140;
        task.floatY  = pos.y - 22;
        saveTasks();
        renderBoard();

        // Continue drag on the new floating element
        requestAnimationFrame(() => {
          const floatEl = document.querySelector(`.floating-task[data-task-id="${taskId}"]`);
          if (floatEl) startActiveDrag(floatEl, task, 'task', ev.clientX, ev.clientY);
        });
      }
      function onUp() {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  });
}

// ── Drag a subject OUT of its column by grabbing header ───
function addSubjectDragOut(headerEl, colEl) {
  // No preventDefault — a tap must still work. Mouse uses a 50px threshold;
  // touch uses press-and-hold, then any movement floats the subject out.
  headerEl.addEventListener('pointerdown', e => {
    if (e.button && e.button !== 0) return;   // ignore right/middle mouse buttons
    if (e.target.closest('button')) return;
    if (connectMode) return;
    const touch = e.pointerType === 'touch';

    gateDrag(e, headerEl.closest('.subject-group') || headerEl, (sx, sy) => {
      const startMX = sx, startMY = sy;
      const floatAfter = touch ? 0 : 50;
      let triggered = false;

      function onMove(ev) {
        if (triggered) return;
        const dist = Math.hypot(ev.clientX - startMX, ev.clientY - startMY);
        if (dist < floatAfter) return;
        triggered = true;

        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);

        const subjId = headerEl.closest('.subject-group')?.dataset.subj;
        const subj   = subjects.find(s => s.id === subjId);
        if (!subj || subj.floated) return;

        const pos     = screenToCanvas(ev.clientX, ev.clientY);
        subj.floated  = true;
        subj.floatX   = pos.x - 155;
        subj.floatY   = pos.y - 22;
        saveSubjects();
        renderBoard();

        requestAnimationFrame(() => {
          const floatEl = document.querySelector(`.floating-subject[data-subj-id="${subjId}"]`);
          if (floatEl) startActiveDrag(floatEl, subj, 'subject', ev.clientX, ev.clientY);
        });
      }
      function onUp() {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  });
}

function renderFloatingItems() {
  document.querySelectorAll('#boardColumns .floating-task, #boardColumns .floating-subject').forEach(el => el.remove());
  const container = document.getElementById('boardColumns');
  if (!container) return;

  // ── Floating subjects ─────────────────────────────────
  subjects.filter(s => s.floated).forEach(subj => {
    const el = document.createElement('div');
    el.className = 'floating-subject';
    el.dataset.subjId = subj.id;
    el.style.left = (subj.floatX || 500) + 'px';
    el.style.top  = (subj.floatY || 200) + 'px';
    el.style.zIndex = '10';
    el.style.setProperty('--subject-color', subj.color);

    const subjTasks = tasks.filter(t => t.subject === subj.id && !t.floated);
    const taskRows = subjTasks.map(t => {
      const due = dueLabel(t.due);
      return `
        <div class="kanban-card${t.done ? ' done' : ''}" style="--subject-color:${subj.color}">
          <div class="card-main-row">
            <input type="checkbox" class="card-checkbox" ${t.done ? 'checked' : ''}
                   style="--subject-color:${subj.color}" data-id="${t.id}" />
            <div class="card-body">
              <div class="card-title"><span class="card-title-text">${escHtml(t.name)}</span></div>
              ${t.due ? `<div class="card-meta"><span class="card-due ${due.cls}">${due.text}</span></div>` : ''}
            </div>
            <button class="card-delete" data-id="${t.id}" title="Delete">✕</button>
          </div>
        </div>`;
    }).join('');

    el.innerHTML = `
      <div class="floating-subject-header">
        <div class="floating-drag-handle" title="Drag">${GRIP_SVG}</div>
        <span class="floating-subject-label">${escHtml(subj.label)}</span>
        <button class="floating-subject-unpin" title="Return to column">↩</button>
      </div>
      <div class="floating-subject-body">
        ${taskRows || '<p class="floating-subject-empty">No tasks yet</p>'}
      </div>`;

    container.appendChild(el);

    // Events
    el.querySelector('.floating-subject-unpin').addEventListener('click', e => {
      e.stopPropagation();
      subj.floated = false; subj.floatX = null; subj.floatY = null;
      saveSubjects(); renderBoard();
    });
    el.querySelectorAll('.card-checkbox').forEach(cb =>
      cb.addEventListener('change', () => handleCheck(cb.dataset.id)));
    el.querySelectorAll('.card-delete').forEach(btn =>
      btn.addEventListener('click', () => deleteTask(btn.dataset.id)));

    initFloatDrag(el, subj, 'subject');
  });

  // ── Floating tasks ────────────────────────────────────
  tasks.filter(t => t.floated).forEach(task => {
    const subj = subjects.find(s => s.id === task.subject) || { label: '?', color: '#aaa' };
    const due  = dueLabel(task.due);

    const el = document.createElement('div');
    el.className = 'floating-task';
    el.dataset.taskId = task.id;
    el.style.left = (task.floatX || 600) + 'px';
    el.style.top  = (task.floatY || 300) + 'px';
    el.style.zIndex = '10';

    el.innerHTML = `
      <div class="floating-task-header">
        <div class="floating-drag-handle" title="Drag">${GRIP_SVG}</div>
        <span class="floating-task-label" style="color:${subj.color}">${escHtml(subj.label)}</span>
        <button class="floating-task-unpin" title="Return to column">↩</button>
      </div>
      <div class="floating-task-body">
        <div class="kanban-card${task.done ? ' done' : ''}" style="--subject-color:${subj.color}">
          <div class="card-main-row">
            <input type="checkbox" class="card-checkbox" ${task.done ? 'checked' : ''}
                   style="--subject-color:${subj.color}" data-id="${task.id}" />
            <div class="card-body">
              <div class="card-title"><span class="card-title-text">${escHtml(task.name)}</span></div>
              ${task.due ? `<div class="card-meta"><span class="card-due ${due.cls}">${due.text}</span></div>` : ''}
              ${task.notes ? `<div class="card-notes">${escHtml(task.notes)}</div>` : ''}
            </div>
          </div>
        </div>
      </div>`;

    container.appendChild(el);

    el.querySelector('.card-checkbox').addEventListener('change', () => handleCheck(task.id));
    el.querySelector('.floating-task-unpin').addEventListener('click', e => {
      e.stopPropagation();
      task.floated = false; task.floatX = null; task.floatY = null;
      saveTasks(); renderBoard();
    });

    initFloatDrag(el, task, 'task');
  });
}

function renderColumnTasks(colId) {
  const container = document.getElementById('col-' + colId);
  if (!container) return;
  // Only show subjects that belong here and are NOT floating on the canvas
  const daySubs = subjects.filter(s => s.day === colId && !s.floated);

  if (!daySubs.length) {
    container.innerHTML = `<p class="group-empty" style="padding:16px 13px">Nothing here yet!<br>Tap <strong>＋ Add group</strong> below to start.</p>`;
    return;
  }

  container.innerHTML = daySubs.map(subj => {
    // Only show non-floated tasks for this subject. Finished tasks keep their
    // spot (they just fade) — jumping to the bottom made it unclear whether
    // the click worked.
    const subTasks = tasks
      .filter(t => t.subject === subj.id && !t.floated)
      .sort((a, b) => (a.due||'').localeCompare(b.due||''));
    const cards = subTasks.map(t => renderCard(t, subj)).join('');
    const addLabel = !isClassic() ? 'Add a task…'
                   : subTasks.length ? '+ Add task' : 'No tasks yet — click to add';
    return `
      <div class="subject-group" style="--subject-color:${subj.color}" data-subj="${subj.id}">
        <div class="subject-color-bar"></div>
        <div class="subject-group-header">
          <span class="subject-group-label">${escHtml(subj.label)}</span>
          <span class="subject-group-count">${subTasks.filter(t=>!t.done).length} left</span>
        </div>
        ${cards}
        <div class="inline-add-trigger" data-subj="${subj.id}">${addLabel}</div>
      </div>`;
  }).join('');

  container.querySelectorAll('.card-checkbox').forEach(cb =>
    cb.addEventListener('change', () => handleCheck(cb.dataset.id))
  );
  container.querySelectorAll('.card-delete').forEach(btn =>
    btn.addEventListener('click', () => deleteTask(btn.dataset.id))
  );
  container.querySelectorAll('.card-subtask-btn').forEach(btn =>
    btn.addEventListener('click', () => toggleSubtaskPanel(btn.dataset.id))
  );
  container.querySelectorAll('.subtask-check').forEach(cb =>
    cb.addEventListener('change', () => toggleSubtask(cb.dataset.taskId, cb.dataset.subId))
  );
  container.querySelectorAll('.subtask-del').forEach(btn =>
    btn.addEventListener('click', e => { e.stopPropagation(); deleteSubtask(btn.dataset.taskId, btn.dataset.subId); })
  );
  container.querySelectorAll('.subtask-add-input').forEach(input => {
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); const v = input.value.trim(); if (v) addSubtask(input.dataset.taskId, v); }
      if (e.key === 'Escape') { e.preventDefault(); toggleSubtaskPanel(input.dataset.taskId); }
      // Backspace in an empty step box closes it (not while holding it down to erase text)
      if (e.key === 'Backspace' && !input.value && !e.repeat) { e.preventDefault(); toggleSubtaskPanel(input.dataset.taskId); }
    });
  });
  container.querySelectorAll('.card-due').forEach(span =>
    span.addEventListener('click', e => { e.stopPropagation(); editDueDate(span); })
  );
  container.querySelectorAll('.inline-add-trigger').forEach(btn =>
    btn.addEventListener('click', () => showInlineAdd(btn.dataset.subj))
  );

  // ── Drag cards OUT by grabbing blank area of card ────────
  const colEl = container.closest('.board-column');
  container.querySelectorAll('.kanban-card').forEach(cardEl => addCardDragOut(cardEl, colEl));

  // ── Drag subjects OUT by grabbing blank area of header ───
  container.querySelectorAll('.subject-group-header').forEach(h => addSubjectDragOut(h, colEl));
}

// The Add-a-Task extras drop down smoothly: the space opens up (0.32s) while
// each row fades + slides in a moment after the one above it (like the
// check-off animation: small staged steps, under half a second in total).
function revealInlineExtras(more) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const h = more.scrollHeight;
  more.style.overflow = 'hidden';
  const grow = more.animate(
    [{ height: '0px', marginTop: '-6px' }, { height: h + 'px', marginTop: '0px' }],
    { duration: 320, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)' });
  grow.onfinish = grow.oncancel = () => { more.style.overflow = ''; };
  [...more.children].forEach((row, i) => row.animate(
    [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }],
    { duration: 240, delay: 60 + i * 70, easing: 'ease-out', fill: 'backwards' }));
}

function showInlineAdd(subjId) {
  const group = document.querySelector(`.subject-group[data-subj="${subjId}"]`);
  if (!group || group.querySelector('.inline-add-form')) return;
  const subj = subjects.find(s => s.id === subjId);
  if (!subj) return;

  const trigger = group.querySelector('.inline-add-trigger');
  const form = document.createElement('div');
  form.className = 'inline-add-form';
  form.innerHTML = `
    <input class="inline-add-name" type="text" placeholder="Task name…" aria-label="Task name" autocomplete="off" />
    <div class="inline-add-more" hidden>
      <div class="inline-add-meta">
        <input class="inline-add-date" type="date" value="${todayStr()}" aria-label="Due date (optional)" />
        <select class="inline-add-est" aria-label="How long will it take?">
          <option value="">How long?</option>
          <option value="15">15 min</option>
          <option value="30">30 min</option>
          <option value="45">45 min</option>
          <option value="60">1 hour</option>
          <option value="90">1.5 hours</option>
          <option value="120">2 hours</option>
          <option value="180">3 hours</option>
          <option value="240">4+ hours</option>
        </select>
      </div>
      <input class="inline-add-notes" type="text" placeholder="Notes (optional)…" aria-label="Notes (optional)" autocomplete="off" />
      <div class="inline-add-bottom">
        <div class="inline-add-stars-row" role="group" aria-label="How hard is it? (optional)">
          <div class="inline-star-btns">
            <button type="button" class="inline-star" data-val="1" aria-label="1 of 5 — Easy">★</button>
            <button type="button" class="inline-star" data-val="2" aria-label="2 of 5 — Easy-ish">★</button>
            <button type="button" class="inline-star" data-val="3" aria-label="3 of 5 — Medium">★</button>
            <button type="button" class="inline-star" data-val="4" aria-label="4 of 5 — Hard">★</button>
            <button type="button" class="inline-star" data-val="5" aria-label="5 of 5 — Very Hard">★</button>
          </div>
          <span class="inline-star-hint">How hard?</span>
        </div>
        <div class="inline-add-actions">
          <button type="button" class="inline-cancel-btn">Cancel</button>
          <button type="button" class="inline-save-btn">Add</button>
        </div>
      </div>
    </div>`;
  trigger.replaceWith(form);
  form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  const nameInput  = form.querySelector('.inline-add-name');
  const dateInput  = form.querySelector('.inline-add-date');
  const estInput   = form.querySelector('.inline-add-est');
  const notesInput = form.querySelector('.inline-add-notes');
  const starBtns   = form.querySelectorAll('.inline-star');
  const starHint   = form.querySelector('.inline-star-hint');
  let difficulty   = null;
  const diffLabels = ['','Easy','Easy-ish','Medium','Hard','Very Hard'];

  starBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      // Clicking the star that's already picked clears it (back to "optional")
      const val = parseInt(btn.dataset.val);
      difficulty = difficulty === val ? null : val;
      starBtns.forEach(b => b.classList.toggle('active', difficulty && parseInt(b.dataset.val) <= difficulty));
      starHint.textContent = difficulty ? diffLabels[difficulty] : 'How hard?';
    });
    btn.addEventListener('mouseenter', () => {
      starBtns.forEach(b => b.classList.toggle('hover', parseInt(b.dataset.val) <= parseInt(btn.dataset.val)));
    });
  });
  form.querySelector('.inline-star-btns').addEventListener('mouseleave', () => {
    starBtns.forEach(b => b.classList.remove('hover'));
  });

  nameInput.focus();

  // Start as one slim line; the extras (date, how long, notes, stars) slide
  // in once you start typing, and stay open after that.
  const more = form.querySelector('.inline-add-more');
  nameInput.addEventListener('input', () => {
    if (more.hidden && nameInput.value.trim()) {
      more.hidden = false;
      form.classList.add('is-open');
      revealInlineExtras(more);
      setTimeout(() => form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 200);
    }
  });

  // Clicking somewhere else while the box is still empty closes it.
  const onOutside = e => {
    if (!form.isConnected) { document.removeEventListener('pointerdown', onOutside, true); return; }
    if (form.contains(e.target) || e.target.closest?.('.tn-pop')) return;
    if (!nameInput.value.trim()) { document.removeEventListener('pointerdown', onOutside, true); cancel(); }
  };
  setTimeout(() => document.addEventListener('pointerdown', onOutside, true), 0);

  function save() {
    const name = nameInput.value.trim();
    if (!name) { cancel(); return; }
    const est = parseInt(estInput.value) || null;
    addTask(name, subjId, dateInput.value || null, notesInput.value.trim(), est, difficulty);
  }
  function cancel() { renderColumnTasks(subj.day); }

  form.querySelector('.inline-save-btn').addEventListener('click', save);
  form.querySelector('.inline-cancel-btn').addEventListener('click', cancel);

  nameInput.addEventListener('keydown', e => {
    if (e.key === 'Enter')  { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
  });
  [dateInput, notesInput].forEach(inp => inp.addEventListener('keydown', e => {
    if (e.key === 'Enter')  { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
  }));
}

function showAddColumnForm() {
  const addBtn = document.getElementById('addColumnBtn');
  const form = document.createElement('div');
  form.className = 'new-column-form';
  // Carry over the absolute canvas position from the button being replaced
  form.style.position = 'absolute';
  form.style.left = addBtn.style.left;
  form.style.top  = addBtn.style.top;
  form.innerHTML = `
    <span class="new-column-form-title">New Column</span>
    <div class="new-column-form-row">
      <input type="color" id="newColColor" value="#6366F1" class="color-picker" />
      <input type="text" id="newColName" placeholder="e.g. Weekend, Projects…" />
    </div>
    <div class="new-column-form-actions">
      <button class="btn-cancel" id="cancelNewCol" style="padding:7px 14px;font-size:13px">Cancel</button>
      <button class="btn-save"   id="saveNewCol"   style="padding:7px 14px;font-size:13px">Add</button>
    </div>`;
  addBtn.replaceWith(form);
  document.getElementById('newColName').focus();

  document.getElementById('cancelNewCol').addEventListener('click', renderBoard);
  document.getElementById('saveNewCol').addEventListener('click', () => {
    const name = document.getElementById('newColName').value.trim();
    if (!name) { document.getElementById('newColName').focus(); return; }
    columns.push({ id: genId(), label: name, color: document.getElementById('newColColor').value });
    saveColumns();
    renderBoard();
    populateColumnDropdowns();
  });
  document.getElementById('newColName').addEventListener('keydown', e => {
    if (e.key === 'Enter')  document.getElementById('saveNewCol').click();
    if (e.key === 'Escape') renderBoard();
  });
}

// Rename a column right in its header: double-click the name (or the pencil).
// Enter or clicking away saves, Esc cancels, an empty name keeps the old one.
function renameColumn(id) {
  const col = columns.find(c => c.id === id);
  const title = document.querySelector(`.column-title[data-id="${CSS.escape(String(id))}"]`);
  if (!col || !title) return;
  window.getSelection()?.removeAllRanges();
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'column-title-input';
  input.value = col.label;
  input.maxLength = 60;
  input.setAttribute('aria-label', 'Column name');
  title.replaceWith(input);
  input.focus();
  input.select();

  let finished = false;
  const clickedAway = ev => { if (ev.target !== input) finish(true); };
  document.addEventListener('pointerdown', clickedAway, true);
  function finish(save) {
    if (finished) return;
    finished = true;
    document.removeEventListener('pointerdown', clickedAway, true);
    const name = input.value.trim();
    if (save && name && name !== col.label) {
      col.label = name;
      saveColumns();
      populateColumnDropdowns();
      if (activeView === 'calendar') renderLegend();
    }
    renderBoard();
  }
  input.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter')  { ev.preventDefault(); finish(true); }
    if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
  });
  input.addEventListener('pointerdown', ev => ev.stopPropagation());  // typing, not dragging the column
  input.addEventListener('blur', () => setTimeout(() => finish(true), 0));
}

async function deleteColumn(id) {
  const col = columns.find(c => c.id === id);
  if (!col) return;
  const colSubjects = subjects.filter(s => s.day === id);
  const colSubjectIds = colSubjects.map(s => s.id);
  const taskCount = tasks.filter(t => colSubjectIds.includes(t.subject)).length;
  const msg = colSubjects.length
    ? `This also removes ${colSubjects.length} group${colSubjects.length>1?'s':''} and ${taskCount} task${taskCount!==1?'s':''} inside it.`
    : 'The column is empty, so nothing else will be removed.';
  if (!await tnConfirm({ title: `Delete column "${col.label}"?`, message: msg, confirmText: 'Delete', danger: true })) return;
  tasks    = tasks.filter(t => !colSubjectIds.includes(t.subject));
  subjects = subjects.filter(s => s.day !== id);
  columns  = columns.filter(c => c.id !== id);
  saveTasks(); saveSubjects(); saveColumns();
  renderBoard();
  populateColumnDropdowns();
  populateSubjectDropdown();
  renderColumnsList();
}

function renderSubtaskPanel(t) {
  const subs = t.subtasks || [];
  const rows = subs.map(s => `
    <label class="subtask-item ${s.done ? 'done' : ''}">
      <input type="checkbox" class="subtask-check" data-task-id="${t.id}" data-sub-id="${s.id}" ${s.done ? 'checked' : ''} />
      <span class="subtask-text">${escHtml(s.text)}</span>
      <button type="button" class="subtask-del" data-task-id="${t.id}" data-sub-id="${s.id}" title="Remove">✕</button>
    </label>`).join('');
  return `<div class="subtask-panel">
    ${rows}
    <div class="subtask-add-row">
      <input class="subtask-add-input" type="text" placeholder="Add a step… (Enter to save)" data-task-id="${t.id}" />
    </div>
  </div>`;
}

function renderCard(t, subj) {
  const due  = dueLabel(t.due);
  const subs = t.subtasks || [];
  const done = subs.filter(s => s.done).length;
  const hasSubs = subs.length > 0;
  const isOpen  = expandedSubtasks.has(t.id);
  const countBadge = hasSubs
    ? `<span class="subtask-count">${done}/${subs.length}</span>`
    : '';
  return `
    <div class="kanban-card ${t.done?'done':''}" data-task-id="${t.id}" style="--subject-color:${subj.color}">
      <div class="card-main-row">
        <input type="checkbox" class="card-checkbox" ${t.done?'checked':''} style="--subject-color:${subj.color}" data-id="${t.id}" />
        <div class="card-body">
          <div class="card-title"><span class="card-title-text">${escHtml(t.name)}</span></div>
          <div class="card-meta">
            ${t.due
              ? `<span class="card-due ${due.cls}" data-id="${t.id}" data-due="${t.due}" title="Click to change date">${due.text}</span>`
              : `<span class="card-due card-due-empty" data-id="${t.id}" data-due="" title="Click to set a due date">No due date</span>`
            }
          </div>
          ${t.notes ? `<div class="card-notes">${escHtml(t.notes)}</div>` : ''}
        </div>
        <button class="card-subtask-btn ${hasSubs?'has-subs':''}" data-id="${t.id}" title="Checklist">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><rect x="1" y="2" width="4" height="1.5" rx="0.75" fill="currentColor"/><rect x="1" y="5.75" width="4" height="1.5" rx="0.75" fill="currentColor"/><rect x="1" y="9.5" width="4" height="1.5" rx="0.75" fill="currentColor"/><rect x="7" y="2" width="5" height="1.5" rx="0.75" fill="currentColor"/><rect x="7" y="5.75" width="5" height="1.5" rx="0.75" fill="currentColor"/><rect x="7" y="9.5" width="5" height="1.5" rx="0.75" fill="currentColor"/></svg>
          ${countBadge}
        </button>
        <button class="card-delete" data-id="${t.id}" title="Delete">✕</button>
      </div>
      ${isOpen ? renderSubtaskPanel(t) : ''}
    </div>`;
}

function editDueDate(span) {
  // Opens the TaskNest calendar right under the date tag
  const taskId = span.dataset.id;
  window.TNPicker.openDatePopover(span, {
    value: span.dataset.due || '',
    allowClear: true,
    title: 'Due date',
    onPick: v => {
      const t = tasks.find(t => t.id === taskId);
      if (!t || (t.due || '') === v) return;
      t.due = v || null;
      saveTasks();
      renderBoard();
      if (activeView === 'calendar') renderCalendar();
      if (activeView === 'plan') renderPlan();
    },
  });
}

// ── Edit a task in place ──────────────────────────────────
// Double-click a task's name or notes (on the board or a floating card) and
// they turn into typing boxes right on the card. Enter or clicking away saves,
// Esc cancels. An empty name is not allowed (it goes back to the old one).
document.addEventListener('dblclick', e => {
  const body = e.target.closest('.card-body');
  if (!body || body.classList.contains('is-editing')) return;
  if (e.target.closest('input, button, .card-due')) return;
  const holder = body.closest('[data-task-id]');
  if (!holder) return;
  e.preventDefault();
  window.getSelection()?.removeAllRanges();          // double-click selects a word; clear it
  startTaskEdit(body, holder.dataset.taskId, e.target.closest('.card-notes') ? 'notes' : 'name');
});

function startTaskEdit(body, taskId, focusWhich) {
  const t = tasks.find(x => String(x.id) === String(taskId));
  if (!t) return;
  body.classList.add('is-editing');
  const titleEl = body.querySelector('.card-title');
  const notesEl = body.querySelector('.card-notes');

  const nameIn = document.createElement('input');
  nameIn.type = 'text';
  nameIn.className = 'card-edit-name';
  nameIn.value = t.name;
  nameIn.maxLength = 300;
  nameIn.setAttribute('aria-label', 'Task name');

  const notesIn = document.createElement('input');
  notesIn.type = 'text';
  notesIn.className = 'card-edit-notes';
  notesIn.value = t.notes || '';
  notesIn.placeholder = 'Notes (optional)…';
  notesIn.maxLength = 1000;
  notesIn.setAttribute('aria-label', 'Notes');

  titleEl.replaceWith(nameIn);
  if (notesEl) notesEl.replaceWith(notesIn);
  else (body.querySelector('.card-meta') || nameIn).after(notesIn);

  const target = focusWhich === 'notes' ? notesIn : nameIn;
  target.focus();
  target.setSelectionRange(target.value.length, target.value.length);

  let finished = false;
  // A click or tap ANYWHERE else (even the empty board, which doesn't move
  // the typing focus) closes the boxes and keeps what was typed.
  const clickedAway = ev => { if (!body.contains(ev.target)) finish(true); };
  document.addEventListener('pointerdown', clickedAway, true);
  function finish(save) {
    if (finished) return;
    finished = true;
    document.removeEventListener('pointerdown', clickedAway, true);
    if (save) {
      const name = nameIn.value.trim();
      const notes = notesIn.value.trim();
      if (name && (name !== t.name || notes !== (t.notes || ''))) {
        t.name = name;
        t.notes = notes;
        saveTasks();
      }
    }
    renderBoard();
    if (activeView === 'calendar') renderCalendar();
    if (activeView === 'plan') renderPlan();
  }
  [nameIn, notesIn].forEach(inp => {
    inp.addEventListener('keydown', ev => {
      ev.stopPropagation();                            // don't trigger board shortcuts while typing
      if (ev.key === 'Enter')  { ev.preventDefault(); finish(true); }
      if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    inp.addEventListener('pointerdown', ev => ev.stopPropagation()); // typing box, not a drag handle
    // Clicking away saves — but moving between the two boxes (Tab) doesn't
    inp.addEventListener('blur', () => setTimeout(() => {
      if (!body.contains(document.activeElement)) finish(true);
    }, 0));
  });
}

// ── Task Actions ──────────────────────────────────────────
function addTask(name, subject, due, notes, estimatedMins, difficulty) {
  tasks.push({ id: genId(), name, subject, due, notes, estimatedMins, difficulty, done: false, created: new Date().toISOString() });
  saveTasks(); renderBoard();
  if (activeView === 'calendar') renderCalendar();
  if (activeView === 'plan')     renderPlan();
}

function handleCheck(id) {
  const t = tasks.find(t => t.id === id);
  if (!t) return;
  markCheckAnimation();
  t.done = !t.done;
  if (t.done) {
    t.completedAt = new Date().toISOString();
    const s = getSettings();
    if (s.devMode) { pendingReflectId = id; openReflection(t); }
  } else {
    t.completedAt = null;
    const doneMins = (t.piecesDone || []).reduce((s, p) => s + (p.mins || 0), 0);
    if (doneMins >= (t.estimatedMins || 60)) t.piecesDone = [];
  }
  saveTasks(); renderBoard();
  if (t.done) playDoneAnimation(id); else playUndoAnimation(id);
  if (activeView === 'plan') renderPlan();
  if (t.done) midnightNoticedTick();   // she looks up when you finish something
  midnightRelayout();                  // the card moved, so her map changed
}

// The board re-draws when a task is checked, so the freshly drawn card plays
// the "finished" animation once: checkbox pops → line draws across → card fades.
// Unchecking plays it backwards: checkbox pops → card brightens back up →
// the line pulls back from right to left.
function playUndoAnimation(id) {
  document.querySelectorAll(`.card-checkbox[data-id="${id}"]`).forEach(cb => {
    const card = cb.closest('.kanban-card');
    if (!card) return;
    card.classList.add('just-undone');
    card.addEventListener('animationend', e => {
      if (e.target === card) card.classList.remove('just-undone');
    });
  });
}

function playDoneAnimation(id) {
  document.querySelectorAll(`.card-checkbox[data-id="${id}"]`).forEach(cb => {
    const card = cb.closest('.kanban-card');
    if (!card) return;
    card.classList.add('just-done');
    card.addEventListener('animationend', e => {
      if (e.target === card) card.classList.remove('just-done');
    });
  });
}

function deleteStickyNote(id) {
  stickyNotes = stickyNotes.filter(n => n.id !== id);
  connections = connections.filter(c => c.fromId !== id && c.toId !== id);
  saveStickyNotes();
  saveConnections();
  document.querySelector(`.sticky-note[data-note-id="${id}"]`)?.remove();
  renderConnections();
}

// ── Click to select, Backspace to delete ──────────────────
/* Like Milanote: click a column, a pulled-out task or a sticky note and it
   gets an outline. Press Backspace (or Delete) and TaskNest asks before
   removing it. A click on empty board space, or Esc, un-selects. Never fires
   while typing in a box, so Backspace still erases letters as normal. */
let selectedItem = null;   // { type: 'column' | 'task' | 'note', id }

function selectableFrom(target) {
  if (target.closest('.floating-task')) return { type: 'task', id: target.closest('.floating-task').dataset.taskId };
  if (target.closest('.sticky-note'))   return { type: 'note', id: target.closest('.sticky-note').dataset.noteId };
  const col = target.closest('.board-column');
  // A task inside a column is its own thing — clicking it shouldn't pick the whole column
  if (col && !target.closest('.kanban-card, .subtask-panel')) return { type: 'column', id: col.dataset.col };
  return null;
}
function selectedEl(sel) {
  if (!sel) return null;
  if (sel.type === 'column') return document.querySelector(`.board-column[data-col="${sel.id}"]`);
  if (sel.type === 'task')   return document.querySelector(`.floating-task[data-task-id="${sel.id}"]`);
  if (sel.type === 'note')   return document.querySelector(`.sticky-note[data-note-id="${sel.id}"]`);
  return null;
}
function paintSelection() {
  document.querySelectorAll('.is-selected').forEach(el => el.classList.remove('is-selected'));
  const el = selectedEl(selectedItem);
  if (el) el.classList.add('is-selected');
  else selectedItem = null;          // it's gone (deleted, or changed on another device)
}
function setSelection(sel) { selectedItem = sel; paintSelection(); }

document.addEventListener('pointerdown', e => {
  if (connectMode || activeView !== 'board') return;
  const board = document.getElementById('boardView');
  if (!board || !board.contains(e.target)) return;   // toolbar, menus, pop-ups: leave it alone
  setSelection(selectableFrom(e.target));
}, true);

document.addEventListener('keydown', async e => {
  if (!selectedItem) return;
  if (e.key === 'Escape') { setSelection(null); return; }
  if (e.key !== 'Backspace' && e.key !== 'Delete') return;
  const a = document.activeElement;
  if (a && a.matches('input, textarea, select, [contenteditable="true"]')) return;   // typing — just erase letters
  if (activeView !== 'board' || document.querySelector('.modal-overlay:not(.hidden), .tn-pop')) return;
  e.preventDefault();
  const sel = selectedItem;
  if (sel.type === 'column') {
    await deleteColumn(sel.id);
  } else if (sel.type === 'task') {
    const t = tasks.find(x => x.id === sel.id);
    if (t && await tnConfirm({ title: `Delete "${t.name}"?`, message: 'This task will be removed from your board.', confirmText: 'Delete', danger: true })) deleteTask(t.id);
  } else if (sel.type === 'note') {
    const n = stickyNotes.find(x => x.id === sel.id);
    // An empty note has nothing to lose, so it goes straight away
    if (n && (!(n.text || '').trim() || await tnConfirm({ title: 'Delete this sticky note?', message: 'Its writing will be removed too.', confirmText: 'Delete', danger: true }))) deleteStickyNote(n.id);
  }
  paintSelection();
});

function deleteTask(id) {
  expandedSubtasks.delete(id);
  tasks = tasks.filter(t => t.id !== id);
  saveTasks(); renderBoard();
  if (activeView === 'calendar') { renderCalendar(); if (selectedDay) showDayDetail(selectedDay); }
  if (activeView === 'plan') renderPlan();
}

// ── Subtask Actions ───────────────────────────────────────
function toggleSubtaskPanel(taskId) {
  if (expandedSubtasks.has(taskId)) {
    expandedSubtasks.delete(taskId);
  } else {
    expandedSubtasks.add(taskId);
  }
  renderBoard();
  if (expandedSubtasks.has(taskId)) {
    const input = document.querySelector(`.kanban-card[data-task-id="${taskId}"] .subtask-add-input`);
    if (input) input.focus();
  }
}

function addSubtask(taskId, text) {
  const t = tasks.find(t => t.id === taskId);
  if (!t) return;
  if (!t.subtasks) t.subtasks = [];
  t.subtasks.push({ id: genId(), text, done: false });
  saveTasks(); renderBoard();
  const input = document.querySelector(`.kanban-card[data-task-id="${taskId}"] .subtask-add-input`);
  if (input) input.focus();
}

function toggleSubtask(taskId, subId) {
  const t = tasks.find(t => t.id === taskId);
  if (!t || !t.subtasks) return;
  const s = t.subtasks.find(s => s.id === subId);
  if (s) s.done = !s.done;
  saveTasks(); renderBoard();
}

function deleteSubtask(taskId, subId) {
  const t = tasks.find(t => t.id === taskId);
  if (!t || !t.subtasks) return;
  t.subtasks = t.subtasks.filter(s => s.id !== subId);
  saveTasks(); renderBoard();
  const input = document.querySelector(`.kanban-card[data-task-id="${taskId}"] .subtask-add-input`);
  if (input) input.focus();
}

// ── Column dropdown helpers ───────────────────────────────
function populateColumnDropdowns() {
  const opts = columns.map(c => `<option value="${c.id}">${escHtml(c.label)}</option>`).join('');
  document.getElementById('newClassDay').innerHTML = opts;
}

// ── Star Rating (task form difficulty) ───────────────────
function initStarRow(rowId, inputId, hintId) {
  const row   = document.getElementById(rowId);
  const input = document.getElementById(inputId);
  const hint  = hintId ? document.getElementById(hintId) : null;
  const btns  = row.querySelectorAll('.star-btn');
  const labels = ['','Easy','Easy-ish','Medium','Hard','Very Hard'];

  function setVal(val) {
    input.value = val || '';
    btns.forEach(b => b.classList.toggle('active', parseInt(b.dataset.val) <= val));
    if (hint) hint.textContent = val ? labels[val] : 'Tap a star';
  }
  btns.forEach(btn => {
    btn.addEventListener('click',       () => setVal(parseInt(btn.dataset.val)));
    btn.addEventListener('mouseenter',  () => btns.forEach(b => b.classList.toggle('hover', parseInt(b.dataset.val) <= parseInt(btn.dataset.val))));
  });
  row.addEventListener('mouseleave', () => btns.forEach(b => b.classList.remove('hover')));
  return { reset: () => setVal(0), set: setVal };
}

const difficultyStars = initStarRow('difficultyRow', 'taskDifficulty', 'difficultyHint');

// ── Priority Algorithm ────────────────────────────────────

// Net available study minutes for one day, respecting:
//   • Work time window (if set): only the hours between start→end count
//   • Events: time blocked by events is subtracted (overlap with window when window is set)
//   • Today only: minutes already elapsed inside the work window are subtracted
function computeDayAvailMins(dateStr, settings, dayEvs, now) {
  const dayKeys = ['sun','mon','tue','wed','thu','fri','sat'];
  const d       = new Date(dateStr + 'T00:00:00');
  const dayKey  = dayKeys[d.getDay()];
  const isToday = dateStr === fmtDate(now);
  const wh      = settings.workHours?.[dayKey] || null;

  if (wh) {
    const [wsh, wsm] = wh.start.split(':').map(Number);
    const [weh, wem] = wh.end.split(':').map(Number);
    const winStart = wsh * 60 + wsm;
    const winEnd   = weh * 60 + wem;

    let windowMins;
    if (isToday) {
      const nowMins = now.getHours() * 60 + now.getMinutes();
      if (nowMins >= winEnd) {
        windowMins = 0; // work window has fully passed for today
      } else {
        windowMins = winEnd - Math.max(nowMins, winStart);
      }
    } else {
      windowMins = Math.max(0, winEnd - winStart);
    }

    // Subtract time that events overlap with the work window
    let evBlocked = 0;
    for (const e of dayEvs) {
      if (e.startTime) {
        const [esh, esm] = e.startTime.split(':').map(Number);
        const evStart      = esh * 60 + esm;
        const evEnd        = evStart + effectiveDuration(e);
        const overlapStart = Math.max(evStart, winStart);
        const overlapEnd   = Math.min(evEnd,   winEnd);
        evBlocked += Math.max(0, overlapEnd - overlapStart);
      } else {
        // No start time — treat the full duration as blocked within the window
        evBlocked += Math.min(effectiveDuration(e), windowMins);
      }
    }
    return Math.max(0, windowMins - evBlocked);
  }

  // No work window — use the daily hours setting minus total event time (existing behaviour)
  const hoursAvail = settings.dailyHours[dayKey] ?? 2;
  const eventMins  = dayEvs.reduce((s, e) => s + effectiveDuration(e), 0);
  return Math.max(0, hoursAvail * 60 - eventMins);
}

// Compute total available study hours from today up to (and including) dueStr.
function availableHoursUntil(dueStr) {
  const settings = getSettings();
  const evMap    = eventsByDay();
  const today    = new Date(); today.setHours(0,0,0,0);
  const due      = new Date(dueStr + 'T00:00:00');
  const now      = new Date();
  let total = 0;
  for (let d = new Date(today); d <= due; d.setDate(d.getDate() + 1)) {
    const ds = fmtDate(d);
    total += computeDayAvailMins(ds, settings, evMap[ds] || [], now) / 60;
  }
  return total;
}

function priorityScore(task, subject) {
  const dueStr      = task.due || todayStr();
  const daysLeft    = daysUntil(dueStr);
  const estHours    = task.estimatedMins ? task.estimatedMins / 60 : 1;
  const avail       = availableHoursUntil(dueStr);

  // Slack: how many spare hours remain after accounting for the work needed.
  // Negative = already in danger (can't finish in time with current schedule).
  const slack       = avail - estHours;

  // Slack score: 0 slack → 100 pts; 10 hrs slack → 0 pts. Capped 0–100.
  const slackScore  = Math.max(0, Math.min(100, Math.round(100 - slack * 9)));

  // Overdue tasks always score 100 urgency regardless of slack.
  const urgencyScore = daysLeft < 0 ? 100 : slackScore;

  // Weight score: hard AND important tasks float to the top (multiplicative).
  // Defaults: difficulty 3/5, subject priority 3/5 if not set.
  const diff        = task.difficulty   ?? 3;
  const prio        = subject?.priority ?? 3;
  const weightScore = Math.round((diff / 5) * (prio / 5) * 100);

  return Math.round(0.60 * urgencyScore + 0.40 * weightScore);
}

// ── Spreading a task across days ──────────────────────────
// How a task is planned: 'auto' (TaskNest spreads it out), 'once' (all on one
// day) or 'custom' (the days the person picked). Old tasks have no planMode.
function planModeOf(t) { return t.planMode === 'once' || t.planMode === 'custom' ? t.planMode : 'auto'; }

// Biggest piece for one day, by difficulty: hard work goes in short sessions,
// easy work can be done in longer ones. No stars counts as medium.
function pieceSizeFor(t) {
  if (t.difficulty >= 4) return 45;
  if (t.difficulty && t.difficulty <= 2) return 90;
  return 60;
}

// Split `total` minutes into `n` even pieces, rounded to 5 minutes.
// Any leftover minutes go on the first pieces so nothing is lost.
function evenPieces(total, n) {
  const base   = Math.floor(total / n / 5) * 5;
  const pieces = Array(n).fill(base);
  let left = total - base * n;
  for (let i = 0; left > 0; i = (i + 1) % n) {
    const add = Math.min(5, left);
    pieces[i] += add;
    left -= add;
  }
  return pieces.filter(m => m > 0);
}

// The short "why" line shown under a task in the Daily Schedule.
const PLAN_WHY = {
  spread:        n => `Split into ${n} pieces with a break day between`,
  backToBack:    () => 'Back-to-back days so it gets done in time',
  weekend:       () => 'Uses the weekend because weekdays didn’t have room',
  safety:        () => 'No room to keep a free day before it’s due',
  dueDay:        () => 'Squeezed in on the day it’s due',
  tight:         () => 'Not enough free time, so these days are extra full',
  overdue:       () => 'Overdue, so it’s on the soonest days',
  once:          () => 'All at once, like you picked',
  custom:        () => 'On the days you picked',
  pickedPartial: () => 'Some of your picked days have passed, so it’s on the ones left',
};

function priorityLabel(score) {
  if (score >= 80) return { emoji:'🔴', text:'Do First', cls:'priority-critical' };
  if (score >= 60) return { emoji:'🟠', text:'Do Next',  cls:'priority-high'     };
  if (score >= 40) return { emoji:'🟡', text:'Plan For', cls:'priority-medium'   };
  return                   { emoji:'🟢', text:'Later',   cls:'priority-low'      };
}

// ── Plan View ─────────────────────────────────────────────
function renderPlan() {
  const settings = getSettings();
  const devOn = settings.devMode;

  document.getElementById('btnStats').classList.toggle('hidden', !devOn);
  document.getElementById('devBadge').classList.toggle('hidden', !devOn);

  if (planSubView === 'ranked')   renderRankedList();
  else if (planSubView === 'schedule') renderDailySchedule();
  else if (planSubView === 'stats')    renderStats();
}

document.getElementById('btnRanked').addEventListener('click', () => {
  planSubView = 'ranked';
  document.getElementById('btnRanked').classList.add('active');
  document.getElementById('btnSchedule').classList.remove('active');
  document.getElementById('btnStats').classList.remove('active');
  renderPlan();
});
document.getElementById('btnSchedule').addEventListener('click', () => {
  planSubView = 'schedule';
  document.getElementById('btnSchedule').classList.add('active');
  document.getElementById('btnRanked').classList.remove('active');
  document.getElementById('btnStats').classList.remove('active');
  renderPlan();
});
document.getElementById('btnStats').addEventListener('click', () => {
  planSubView = 'stats';
  document.getElementById('btnStats').classList.add('active');
  document.getElementById('btnRanked').classList.remove('active');
  document.getElementById('btnSchedule').classList.remove('active');
  renderPlan();
});

// ── Ranked List ───────────────────────────────────────────
function renderRankedList() {
  const content = document.getElementById('planContent');
  const sMap    = subjectMap();
  const incomplete = tasks.filter(t => !t.done && t.due);

  if (!incomplete.length) {
    content.innerHTML = `<div class="plan-empty">All caught up!<br><br>Add some tasks with due dates and they'll appear here, ranked by what to do first.</div>`;
    return;
  }

  const scored = incomplete
    .map(t => ({ ...t, score: priorityScore(t, sMap[t.subject]) }))
    .sort((a, b) => b.score - a.score);

  content.innerHTML = scored.map((t, i) => {
    const subj  = sMap[t.subject] || { label: t.subject, color: '#aaa' };
    const lbl   = priorityLabel(t.score);
    const due   = dueLabel(t.due);
    const est   = t.estimatedMins ? fmtMins(t.estimatedMins) : '';
    // Classic design keeps the original stars + score; Paper drops them
    const classic = isClassic();
    const stars = classic && t.difficulty ? starsHtml(t.difficulty) : '';
    return `
      <div class="priority-card" data-task-id="${escHtml(String(t.id))}">
        <input type="checkbox" class="card-checkbox priority-check" style="--subject-color:${subj.color}"
               data-id="${escHtml(String(t.id))}" aria-label="${escHtml(t.name)} done" />
        <span class="priority-rank">#${i+1}</span>
        <div class="priority-badge">
          <span class="priority-label ${lbl.cls}">${lbl.text}</span>
        </div>
        <div class="priority-body">
          <div class="priority-title"><span class="card-title-text">${escHtml(t.name)}</span></div>
          <div class="priority-meta">
            <span class="priority-subject" style="--chip:${subj.color}">${escHtml(subj.label)}</span>
            ${t.due ? `<span class="priority-due ${due.cls}">${due.text}</span>` : ''}
            ${est && !classic ? `<span class="priority-time">${tnIcon('clock')} ${est}</span>` : ''}
          </div>
          ${classic && (est || stars) ? `<div class="priority-details">
            ${est   ? `<span class="priority-time">${tnIcon('clock')} ${est}</span>` : ''}
            ${stars ? `<span class="priority-stars">${stars}</span>` : ''}
          </div>` : ''}
        </div>
        ${classic ? `<span class="priority-score" title="Score ${t.score} out of 100. Higher means do it sooner.">${t.score}</span>` : ''}
      </div>`;
  }).join('');

  // Checking here finishes the whole task: play the finish animation, then
  // it leaves the list (and is checked off on the board too).
  content.querySelectorAll('.priority-check').forEach(cb => {
    cb.addEventListener('change', () => {
      if (!cb.checked) return;
      cb.disabled = true;
      const card = cb.closest('.priority-card');
      card.classList.add('just-done');
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTimeout(() => handleCheck(cb.dataset.id), reduce ? 150 : 850);
    });
  });
}

// Daily Schedule checkbox: finish (or un-finish) one part of a task. When
// every part's time is done, the whole task is checked off everywhere.
function togglePlanPiece(cb) {
  const t = tasks.find(x => String(x.id) === cb.dataset.taskId);
  if (!t) return;
  markCheckAnimation();
  const pieces = [...(t.piecesDone || [])];
  if (cb.checked) {
    pieces.push({ day: cb.dataset.day, mins: parseInt(cb.dataset.mins) || 0 });
    t.piecesDone = pieces;
    const doneMins = pieces.reduce((s, p) => s + (p.mins || 0), 0);
    if (!t.done && doneMins >= (t.estimatedMins || 60)) {
      handleCheck(t.id);                 // last part → whole task done (saves + redraws)
    } else {
      saveTasks(); renderBoard(); renderPlan();
    }
    const card = document.querySelector(
      `.schedule-check[data-task-id="${CSS.escape(String(t.id))}"][data-day="${cb.dataset.day}"]:checked`)?.closest('.schedule-task');
    card?.classList.add('just-done');
  } else {
    pieces.splice(parseInt(cb.dataset.doneIdx), 1);
    t.piecesDone = pieces;
    if (t.done) { t.done = false; t.completedAt = null; }
    saveTasks(); renderBoard(); renderPlan();
    const card = document.querySelector(
      `.schedule-check[data-task-id="${CSS.escape(String(t.id))}"][data-day="${cb.dataset.day}"]:not(:checked)`)?.closest('.schedule-task');
    card?.classList.add('just-undone');
  }
}

// ── Daily Schedule ────────────────────────────────────────
function buildDailySchedule() {
  const settings   = getSettings();
  const dayKeys    = ['sun','mon','tue','wed','thu','fri','sat'];
  const sMap       = subjectMap();
  const evMap      = eventsByDay();
  const incomplete = tasks.filter(t => !t.done && t.due);
  // Parts checked off in the Plan stay on their day (crossed out), even once
  // the whole task is finished — so checking something never makes it vanish.
  const todayKey   = fmtDate(new Date());
  const withDone   = tasks.filter(t => t.due && (t.piecesDone || []).some(p => p.day >= todayKey));
  if (!incomplete.length && !withDone.length) return [];

  // Only schedule up to 75% of available time — leaves breathing room.
  const BUFFER = 0.75;
  // When a task is too big for one day, split it into pieces — but never
  // leave a piece smaller than this (avoids tiny 5-minute slivers).
  const MIN_CHUNK = 30;

  const now      = new Date();
  const today    = new Date(now); today.setHours(0,0,0,0);
  const todayStr = fmtDate(today);
  const maxDue   = new Date([...incomplete, ...withDone].reduce((m, t) => t.due > m ? t.due : m, todayStr) + 'T00:00:00');
  // Always build at least 7 days ahead so tasks whose window already passed
  // today can be rescheduled to an upcoming day.
  const buildEnd = new Date(Math.max(maxDue.getTime(), today.getTime() + 7 * 86400000));

  // Build per-day info for every day from today → buildEnd
  const dayInfo = {};
  for (let d = new Date(today); d <= buildEnd; d.setDate(d.getDate() + 1)) {
    const ds      = fmtDate(d);
    const dayKey  = dayKeys[d.getDay()];
    const dayEvs  = evMap[ds] || [];
    const rawAvail = computeDayAvailMins(ds, settings, dayEvs, now);
    // hoursAvail is the raw budget shown in the header badge:
    //   • Work window set → window duration in hours
    //   • No work window  → the dailyHours setting
    const wh = settings.workHours?.[dayKey] || null;
    let hoursAvail;
    if (wh) {
      const [wsh, wsm] = wh.start.split(':').map(Number);
      const [weh, wem] = wh.end.split(':').map(Number);
      hoursAvail = Math.max(0, (weh * 60 + wem) - (wsh * 60 + wsm)) / 60;
    } else {
      hoursAvail = settings.dailyHours[dayKey] ?? 2;
    }
    dayInfo[ds] = {
      hoursAvail,
      events: dayEvs,
      eventMins: dayEvs.reduce((s, e) => s + effectiveDuration(e), 0),
      availMins: rawAvail,
      bufferMins: Math.floor(rawAvail * BUFFER),
      scheduledMins: 0,
    };
  }

  // Sort: soonest due first, then highest priority score. Tasks where the
  // person chose "all at once" or their own days go first, so the automatic
  // spread fills in around their choices.
  const doneMinsOf = t => (t.piecesDone || []).reduce((s, p) => s + (p.mins || 0), 0);
  const scored = incomplete
    .map(t => ({ ...t, score: priorityScore(t, sMap[t.subject]),
                 fullMins: t.estimatedMins || 60,
                 minsNeeded: Math.max(0, (t.estimatedMins || 60) - doneMinsOf(t)) }))
    .filter(t => t.minsNeeded > 0)
    .sort((a, b) => (planModeOf(b) !== 'auto') - (planModeOf(a) !== 'auto')
                 || a.due.localeCompare(b.due) || b.score - a.score);

  const taskDayMap = {};

  // Place part of a task on a given day. For tasks that fit in one day,
  // partCount is 1 (no "Part X of Y" label). For split tasks, each piece
  // carries its own chunk minutes plus which part it is. `why` is the reason
  // code for the line under the task (see PLAN_WHY) — display only, not saved.
  function placeChunk(ds, t, mins, partIndex, partCount, why) {
    if (!taskDayMap[ds]) taskDayMap[ds] = [];
    taskDayMap[ds].push({
      ...t,
      minsNeeded:    mins,   // this piece's minutes (keeps day totals correct)
      estimatedMins: mins,   // so the schedule shows this piece's time
      fullMins:      t.fullMins ?? t.minsNeeded,
      partIndex,
      partCount,
      why,
    });
    if (dayInfo[ds]) dayInfo[ds].scheduledMins += mins;
  }
  function placeAll(days, pieces, t, why) {
    days.forEach((ds, i) => placeChunk(ds, t, pieces[i], i + 1, pieces.length, why));
  }

  const addDays   = (ds, n) => { const d = new Date(ds + 'T00:00:00'); d.setDate(d.getDate() + n); return fmtDate(d); };
  const isWeekend = ds => { const g = new Date(ds + 'T00:00:00').getDay(); return g === 0 || g === 6; };
  // Minutes still free on a day — inside the 75% buffer, or (last resort) all of it
  const roomOn    = (ds, overBuffer) => dayInfo[ds]
    ? (overBuffer ? dayInfo[ds].availMins : dayInfo[ds].bufferMins) - dayInfo[ds].scheduledMins
    : 0;

  // Put each piece on its own day, earliest first (so work starts soon).
  // Returns the chosen days, or null if the pieces don't all fit.
  function tryPlace(pieces, days, needGap) {
    const chosen = [];
    for (const ds of days) {
      if (chosen.length === pieces.length) break;
      if (needGap && chosen.length && ds <= addDays(chosen[chosen.length - 1], 1)) continue;
      if (roomOn(ds) >= pieces[chosen.length]) chosen.push(ds);
    }
    return chosen.length === pieces.length ? chosen : null;
  }

  // Not enough room for the pieces anywhere: pack the time into the days in
  // order (inside the buffer first, then past it), and if it STILL doesn't
  // fit, share the rest evenly over those days so no single day gets buried.
  function squeeze(total, days) {
    const got = {};
    let left = total;
    for (const over of [false, true]) {
      for (const ds of days) {
        if (left <= 0) break;
        const room = roomOn(ds, over) - (got[ds] || 0);
        if (room < Math.min(MIN_CHUNK, left)) continue;
        const take = Math.min(room, left);
        got[ds] = (got[ds] || 0) + take;
        left -= take;
      }
    }
    if (left > 0) {
      const spill = days.length ? days
        : [dayInfo[todayStr]?.availMins > 0 ? todayStr : addDays(todayStr, 1)];
      evenPieces(left, spill.length).forEach((m, i) => { got[spill[i]] = (got[spill[i]] || 0) + m; });
    }
    const out = Object.keys(got).sort();
    return { days: out, pieces: out.map(ds => got[ds]) };
  }

  // Ideal first, then loosen one rule at a time — getting it done always wins:
  // break day between pieces → back-to-back → weekends → the free day before
  // it's due ("safety day") → the due day itself → past the buffer.
  const LEVELS = [
    { gap: true,  weekend: false, safety: false, dueDay: false },
    { gap: false, weekend: false, safety: false, dueDay: false },
    { gap: false, weekend: true,  safety: false, dueDay: false },
    { gap: false, weekend: true,  safety: true,  dueDay: false },
    { gap: false, weekend: true,  safety: true,  dueDay: true  },
  ];

  // Spread `pieces` of task t over the days from today → due date.
  function spread(t, pieces, okWhy) {
    const todayAvailMins = dayInfo[todayStr]?.availMins ?? 0;

    // Overdue, or due today after today's work time is over: no rules to keep,
    // just the soonest days in the next week.
    if (t.due < todayStr || (t.due === todayStr && todayAvailMins === 0)) {
      const days = [];
      for (let i = 0; i <= 7; i++) { const ds = addDays(todayStr, i); if (roomOn(ds, true) > 0) days.push(ds); }
      const placed = tryPlace(pieces, days, false);
      if (placed) return placeAll(placed, pieces, t, 'overdue');
      const sq = squeeze(pieces.reduce((s, m) => s + m, 0), days);
      return placeAll(sq.days, sq.pieces, t, 'overdue');
    }

    const all = [];
    for (let ds = todayStr; ds <= t.due; ds = addDays(ds, 1)) all.push(ds);
    // Only a real safety day if there's at least one other day to work on
    const safetyDay = addDays(t.due, -1) > todayStr ? addDays(t.due, -1) : null;

    for (const lvl of LEVELS) {
      const days = all.filter(ds =>
        (lvl.dueDay  || ds !== t.due) &&
        (lvl.safety  || ds !== safetyDay) &&
        (lvl.weekend || !isWeekend(ds)));
      const placed = tryPlace(pieces, days, lvl.gap);
      if (!placed) continue;
      // Say which rule had to give, the most important one first
      let why = okWhy;
      if (placed.includes(t.due))                                          why = 'dueDay';
      else if (safetyDay && placed.includes(safetyDay))                    why = 'safety';
      else if (placed.some(isWeekend) && all.some(ds => !isWeekend(ds)))   why = 'weekend';
      else if (placed.some((ds, i) => i && ds === addDays(placed[i - 1], 1))) why = 'backToBack';
      return placeAll(placed, pieces, t, why);
    }

    const sq = squeeze(pieces.reduce((s, m) => s + m, 0), all);
    placeAll(sq.days, sq.pieces, t, 'tight');
  }

  withDone.forEach(t => {
    (t.piecesDone || []).forEach((p, k) => {
      if (p.day < todayStr || !dayInfo[p.day]) return;
      if (!taskDayMap[p.day]) taskDayMap[p.day] = [];
      taskDayMap[p.day].push({ ...t, score: priorityScore(t, sMap[t.subject]),
        minsNeeded: p.mins, estimatedMins: p.mins, fullMins: t.estimatedMins || 60,
        pieceDone: true, doneIdx: k, why: '' });
      dayInfo[p.day].scheduledMins += p.mins;
    });
  });

  for (const t of scored) {
    const mode = planModeOf(t);

    // "Choose my days": share the time evenly across the picked days that are
    // still ahead. If they've all passed, TaskNest spreads it out instead.
    if (mode === 'custom') {
      const picked = [...new Set(t.planDays || [])].sort();
      const left   = picked.filter(ds => ds >= todayStr && ds <= t.due && dayInfo[ds]
                                     && !(t.piecesDone || []).some(p => p.day === ds));
      if (left.length) {
        const pieces = evenPieces(t.minsNeeded, left.length);
        placeAll(left.slice(0, pieces.length), pieces, t,
          left.length < picked.length ? 'pickedPartial' : 'custom');
        continue;
      }
    }

    // Due today AND time still remains → force to today (skip buffer).
    // Due-today work always happens today, even if it's a big task.
    if (t.due === todayStr && (dayInfo[todayStr]?.availMins ?? 0) > 0) {
      placeChunk(todayStr, t, t.minsNeeded, 1, 1, mode === 'once' ? 'once' : '');
      continue;
    }

    if (mode === 'once') { spread(t, [t.minsNeeded], 'once'); continue; }

    const pieces = evenPieces(t.minsNeeded, Math.max(1, Math.ceil(t.minsNeeded / pieceSizeFor(t))));
    spread(t, pieces, pieces.length > 1 ? 'spread' : '');
  }

  // Number every task's parts in date order, counting parts finished on
  // earlier days, so "Part 2 of 3" still makes sense after checking one off.
  const partsByTask = {};
  Object.keys(taskDayMap).sort().forEach(ds =>
    taskDayMap[ds].forEach(e => (partsByTask[e.id] = partsByTask[e.id] || []).push(e)));
  Object.values(partsByTask).forEach(list => {
    const pastDone = (list[0].piecesDone || []).filter(p => p.day < todayStr || !dayInfo[p.day]).length;
    list.forEach((e, i) => { e.partIndex = pastDone + i + 1; e.partCount = pastDone + list.length; });
  });

  // Build final schedule in date order. Free days stay in too (shown as a
  // slim "Free day" row), so a piece can be dragged onto them.
  const schedule = [];
  for (const ds of Object.keys(dayInfo).sort()) {
    const info      = dayInfo[ds];
    const dayTasks  = (taskDayMap[ds] || []).sort((a, b) => b.score - a.score);
    const totalMins = dayTasks.reduce((s, t) => s + t.minsNeeded, 0);
    {
      schedule.push({
        date: ds,
        tasks: dayTasks,
        events: info.events,
        hoursAvail: info.hoursAvail,
        availMins: info.availMins,
        totalMins,
        eventMins: info.eventMins,
      });
    }
  }
  return schedule;
}

// Returns a map of dateStr → task[] for the planned study days (from the schedule).
// Used by the calendar to show "study day" markers distinct from "due date" markers.
function buildWorkDayMap() {
  const map = {};
  buildDailySchedule().forEach(({ date, tasks }) => {
    const open = tasks.filter(t => !t.pieceDone);
    if (open.length) map[date] = open;
  });
  return map;
}

function renderDailySchedule() {
  const content  = document.getElementById('planContent');
  const sMap     = subjectMap();
  const today    = todayStr();
  const schedule = buildDailySchedule();

  if (!schedule.length) {
    content.innerHTML = `<div class="plan-empty">No tasks with due dates yet.<br><br>Add tasks and come back to see your daily plan!</div>`;
    return;
  }

  const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

  const rows = schedule.map(({ date, tasks: dayTasks, events: dayEvs, hoursAvail, availMins, totalMins, eventMins }) => {
    const d        = new Date(date + 'T00:00:00');
    const dayName  = DAYS[d.getDay()];
    const isToday  = date === today;
    // availMins is the net usable time (after work window + event deductions);
    // freeLeft = how much of that remains after scheduled tasks
    const freeLeft = Math.max(0, (availMins ?? Math.max(0, hoursAvail*60 - eventMins)) - totalMins);

    // Sort events by start time so they appear in chronological order
    const sortedEvs = [...dayEvs].sort((a,b) => (a.startTime||'').localeCompare(b.startTime||''));

    // Compute latest event end time (for "study after X" hint)
    let lastEventEnd = null;
    sortedEvs.forEach(e => {
      const end = eventEndTimeStr(e);
      if (end && (!lastEventEnd || end > lastEventEnd)) lastEventEnd = end;
    });

    const evHtml = sortedEvs.map(e => {
      const color   = eventColor(e);
      const label   = eventLabel(e);
      const endT    = eventEndTimeStr(e);
      const timeStr = e.startTime ? fmtTimeRange(e.startTime, endT) : '';
      const durStr  = !e.startTime && effectiveDuration(e) ? fmtMins(effectiveDuration(e)) : '';
      return `
        <div class="schedule-task schedule-event" style="--subject-color:${color}">
          <div class="schedule-task-name">${escHtml(e.title)}</div>
          <div class="schedule-task-meta">
            <span class="schedule-task-subject" style="--chip:${color}">${label}</span>
            ${timeStr ? `<span class="schedule-task-time">${tnIcon('clock')} ${timeStr}</span>` : ''}
            ${durStr  ? `<span class="schedule-task-time">${tnIcon('clock')} ${durStr}</span>`  : ''}
          </div>
        </div>`;
    }).join('');

    const taskHtml = dayTasks.map(t => {
      const subj = sMap[t.subject] || { label:'?', color:'#aaa' };
      const isPart   = t.partCount > 1;
      const partHtml = isPart
        ? `<span class="schedule-task-part">Part ${t.partIndex} of ${t.partCount}</span>`
        : '';
      // For a split task, also show the whole-task size as a hint.
      const fullHint = isPart && t.fullMins
        ? `<span class="schedule-task-full">${fmtMins(t.fullMins)} total</span>`
        : '';
      const whyText = !t.pieceDone && t.why && PLAN_WHY[t.why] ? PLAN_WHY[t.why](t.partCount) : '';
      const what    = isPart ? `Part ${t.partIndex} of ${t.partCount} of ${t.name}` : t.name;
      // Checkbox finishes just this part. Clicking the rest of the card
      // (or Enter/Space) opens "Plan this task".
      return `
        <div class="schedule-task schedule-task-plannable ${isPart ? 'is-multiday' : ''} ${t.pieceDone ? 'is-piece-done' : ''}" style="--subject-color:${subj.color}"
             data-task-id="${escHtml(String(t.id))}" data-day="${date}" role="button" tabindex="0"
             aria-label="Plan ${escHtml(t.name)}: change which days it's on">
          <input type="checkbox" class="schedule-check card-checkbox" style="--subject-color:${subj.color}"
                 ${t.pieceDone ? 'checked' : ''} aria-label="${escHtml(what)} done"
                 data-task-id="${escHtml(String(t.id))}" data-day="${date}" data-mins="${t.minsNeeded}"
                 ${t.pieceDone ? `data-done-idx="${t.doneIdx}"` : ''} />
          <div class="schedule-task-main">
            <div class="schedule-task-name"><span class="card-title-text">${escHtml(t.name)}</span>${partHtml}</div>
            ${whyText ? `<div class="schedule-task-why">${whyText}</div>` : ''}
          </div>
          <div class="schedule-task-meta">
            <span class="schedule-task-subject" style="--chip:${subj.color}">${escHtml(subj.label)}</span>
            ${t.estimatedMins ? `<span class="schedule-task-time">${tnIcon('clock')} ${fmtMins(t.estimatedMins)}</span>` : ''}
            ${fullHint}
          </div>
        </div>`;
    }).join('');

    // Study-window divider: if there are events with known end times and also tasks to do
    const studyDivider = (evHtml && taskHtml && lastEventEnd)
      ? `<div class="schedule-study-window">${tnIcon('book')} Study time — after ${fmtTime(lastEventEnd)}</div>`
      : (evHtml && taskHtml)
      ? `<div class="schedule-study-window">${tnIcon('book')} Study time</div>`
      : '';

    const allHtml = evHtml + studyDivider + taskHtml || `<p class="schedule-free">Free day — nothing scheduled</p>`;

    const isFree = !dayTasks.length && !dayEvs.length;
    return `
      <div class="schedule-day${isFree ? ' is-free' : ''}" data-date="${date}">
        <div class="schedule-day-header ${isToday?'is-today':''}">
          <div>
            <div class="schedule-day-name">${isToday ? 'Today — ' : ''}${dayName}</div>
            <div class="schedule-day-date">${prettyDate(date)}</div>
          </div>
          <span class="schedule-time-badge">
            ${fmtMins(totalMins)} / ${fmtMins(hoursAvail*60)}
            ${freeLeft > 0 ? ` · ${fmtMins(freeLeft)} free` : ''}
          </span>
        </div>
        <div class="schedule-day-tasks">${allHtml}</div>
      </div>`;
  }).join('');

  content.innerHTML = `
    <div class="schedule-header-row">
      <span style="font-size:12px;color:var(--muted)">Based on your available hours per day. Drag a task to another day to move it.</span>
      <button class="schedule-settings-btn" id="scheduleSettingsBtn">${tnIcon('gear')} Edit Hours</button>
    </div>
    ${rows}`;

  document.getElementById('scheduleSettingsBtn').addEventListener('click', openSettings);

  content.querySelectorAll('.schedule-check').forEach(cb => {
    cb.addEventListener('click', e => e.stopPropagation());     // don't open "Plan this task"
    cb.addEventListener('keydown', e => e.stopPropagation());
    cb.addEventListener('change', () => togglePlanPiece(cb));
  });

  enablePieceDrag(content);

  content.querySelectorAll('.schedule-task-plannable').forEach(el => {
    el.addEventListener('click', () => {
      if (pieceDragJustEnded) return;            // that was a drag, not a click
      openPlanTask(el.dataset.taskId, el);
    });
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPlanTask(el.dataset.taskId, el); }
    });
  });
}

// ── Drag a piece to another day (Daily Schedule) ─────────
// Grab a task in the Daily Schedule and drop it on another day. Mouse: just
// drag. Touch: press and hold for a moment, then drag (so scrolling still
// works). Moving a piece switches the task to "Choose my days" with that day
// swapped, the same as picking days in "Plan this task" by hand.
let pieceDragJustEnded = false;

function movePlanPiece(taskId, fromDay, toDay) {
  const t = tasks.find(x => String(x.id) === taskId);
  if (!t || fromDay === toDay) return;
  // the days this task's open pieces are on right now
  const now = buildDailySchedule()
    .filter(d => d.tasks.some(e => String(e.id) === taskId && !e.pieceDone))
    .map(d => d.date);
  const days = [...new Set(now.map(ds => ds === fromDay ? toDay : ds))].sort();
  t.planMode = 'custom';
  t.planDays = days;
  saveTasks();
  renderPlan();
  const status = document.getElementById('planDragStatus');
  if (status) status.textContent = `Moved ${t.name} to ${prettyDate(toDay)}.`;
}

function enablePieceDrag(content) {
  const scroller = content.closest('.plan-view') || document.scrollingElement;
  const today = todayStr();

  content.querySelectorAll('.schedule-task-plannable:not(.is-piece-done)').forEach(card => {
    card.addEventListener('pointerdown', down => {
      if (down.button !== 0 || down.target.closest('input, button')) return;
      const t = tasks.find(x => String(x.id) === card.dataset.taskId);
      if (!t || !t.due || t.due < today) return;          // overdue: no days to move to
      const fromDay = card.dataset.day;
      const isTouch = down.pointerType !== 'mouse';
      let dragging = false, ghost = null, target = null, holdTimer = null, scrollTimer = null;
      let lastX = down.clientX, lastY = down.clientY;
      const startX = down.clientX, startY = down.clientY;

      const okDay = ds => ds >= today && ds <= t.due && ds !== fromDay;

      function start() {
        dragging = true;
        card.setPointerCapture?.(down.pointerId);
        const r = card.getBoundingClientRect();
        ghost = card.cloneNode(true);
        ghost.classList.add('schedule-drag-ghost');
        ghost.removeAttribute('tabindex');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.style.width = r.width + 'px';
        ghost.dataset.offX = startX - r.left;
        ghost.dataset.offY = startY - r.top;
        document.body.appendChild(ghost);
        card.classList.add('is-drag-source');
        document.body.classList.add('plan-dragging');
        content.querySelectorAll('.schedule-day').forEach(day =>
          day.classList.add(okDay(day.dataset.date) ? 'drop-ok' : 'drop-no'));
        moveGhost(lastX, lastY);
        scrollTimer = setInterval(autoScroll, 30);
      }
      function moveGhost(x, y) {
        ghost.style.left = (x - ghost.dataset.offX) + 'px';
        ghost.style.top  = (y - ghost.dataset.offY) + 'px';
        ghost.style.display = 'none';                      // look underneath it
        const day = document.elementFromPoint(x, y)?.closest('.schedule-day');
        ghost.style.display = '';
        if (target && target !== day) target.classList.remove('drop-hover');
        target = day && content.contains(day) ? day : null;
        target?.classList.add('drop-hover');
      }
      function autoScroll() {                              // near the top/bottom edge → scroll
        const r = scroller.getBoundingClientRect?.() || { top: 0, bottom: innerHeight };
        const edge = 60;
        if (lastY < r.top + edge)         scroller.scrollBy(0, -12);
        else if (lastY > r.bottom - edge) scroller.scrollBy(0, 12);
        else return;
        moveGhost(lastX, lastY);
      }
      function onMove(e) {
        lastX = e.clientX; lastY = e.clientY;
        if (!dragging) {
          const far = Math.hypot(lastX - startX, lastY - startY) > 6;
          if (isTouch) { if (far) cleanup(); return; }     // moved before the hold: it's a scroll
          if (far) start();
          return;
        }
        e.preventDefault();
        moveGhost(lastX, lastY);
      }
      function onTouchMove(e) { if (dragging) e.preventDefault(); }   // stop the page scrolling
      function onUp() {
        const drop = dragging && target && okDay(target.dataset.date) ? target.dataset.date : null;
        const wasDragging = dragging;
        cleanup();
        if (wasDragging) {
          pieceDragJustEnded = true;
          setTimeout(() => { pieceDragJustEnded = false; }, 0);
        }
        if (drop) movePlanPiece(card.dataset.taskId, fromDay, drop);
      }
      function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); cleanup(); } }
      function cleanup() {
        clearTimeout(holdTimer); clearInterval(scrollTimer);
        ghost?.remove();
        card.classList.remove('is-drag-source', 'is-holding');
        document.body.classList.remove('plan-dragging');
        content.querySelectorAll('.drop-ok, .drop-no, .drop-hover').forEach(d =>
          d.classList.remove('drop-ok', 'drop-no', 'drop-hover'));
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', cleanup);
        document.removeEventListener('touchmove', onTouchMove);
        document.removeEventListener('keydown', onKey, true);
        dragging = false;
      }

      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', cleanup);
      document.addEventListener('touchmove', onTouchMove, { passive: false });
      document.addEventListener('keydown', onKey, true);
      if (isTouch) {
        card.classList.add('is-holding');
        holdTimer = setTimeout(() => { navigator.vibrate?.(15); start(); }, 350);
      }
    });
  });
}

// ── Plan this task ────────────────────────────────────────
// Lets someone override the automatic spread for one task: spread it out
// (TaskNest picks), do it all at once, or choose their own days. Saved on the
// task as planMode / planDays; tasks without them are spread automatically.
let planTaskId = null;
let planTaskReturnFocus = null;
const planTaskOverlay = document.getElementById('planTaskOverlay');
const planDayPicker   = document.getElementById('planDayPicker');

function openPlanTask(taskId, fromEl) {
  const t = tasks.find(x => String(x.id) === taskId);
  if (!t) return;
  planTaskId = t.id;
  planTaskReturnFocus = fromEl || null;

  const total = t.estimatedMins || 60;
  document.getElementById('planTaskInfo').textContent =
    `${t.name} · ${fmtMins(total)} in total · due ${prettyDate(t.due)}`;
  document.getElementById('planTaskError').classList.add('hidden');

  // Day buttons from today to the due date (none if it's already overdue)
  const today  = todayStr();
  const picked = new Set(t.planDays || []);
  const btns   = [];
  for (let d = new Date(today + 'T00:00:00'); fmtDate(d) <= t.due; d.setDate(d.getDate() + 1)) {
    const ds = fmtDate(d);
    const wd = d.toLocaleDateString('en-US', { weekday: 'short' });
    const label = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    btns.push(`
      <button type="button" class="plan-day-btn${d.getDay() % 6 === 0 ? ' is-weekend' : ''}" data-day="${ds}"
              aria-pressed="${picked.has(ds)}" aria-label="${label}${ds === t.due ? ' (due)' : ''}">
        <span class="plan-day-wd">${wd}</span>
        <span class="plan-day-num">${d.getDate()}</span>
        ${ds === t.due ? '<span class="plan-day-due">due</span>' : ''}
      </button>`);
  }
  planDayPicker.innerHTML = btns.join('');
  planDayPicker.querySelectorAll('.plan-day-btn').forEach(b => b.addEventListener('click', () => {
    b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
    updatePlanTaskShare();
  }));

  const customRadio = planTaskOverlay.querySelector('input[value="custom"]');
  customRadio.disabled = !btns.length;
  document.getElementById('planCustomNote').textContent = btns.length
    ? 'You pick the days, and the time is shared evenly'
    : 'Not available because the due date has passed';

  let mode = planModeOf(t);
  if (mode === 'custom' && !btns.length) mode = 'auto';
  planTaskOverlay.querySelector(`input[value="${mode}"]`).checked = true;
  updatePlanTaskPicker();

  planTaskOverlay.classList.remove('hidden');
  planTaskOverlay.querySelector('input[name="planMode"]:checked').focus();
}

function closePlanTask() {
  planTaskOverlay.classList.add('hidden');
  planTaskId = null;
  // Back to the task that opened it (if it's still on screen)
  if (planTaskReturnFocus?.isConnected) planTaskReturnFocus.focus();
  planTaskReturnFocus = null;
}

// Show the day picker only for "Choose my days"
function updatePlanTaskPicker() {
  const custom = planTaskOverlay.querySelector('input[value="custom"]').checked;
  planDayPicker.classList.toggle('hidden', !custom);
  document.getElementById('planDayShare').classList.toggle('hidden', !custom);
  updatePlanTaskShare();
}

// "About 40 min a day" under the picker, so the even split isn't a surprise
function updatePlanTaskShare() {
  const t = tasks.find(x => x.id === planTaskId);
  const n = planDayPicker.querySelectorAll('[aria-pressed="true"]').length;
  document.getElementById('planDayShare').textContent = !t ? '' : n
    ? `${n} day${n > 1 ? 's' : ''} picked · about ${fmtMins(Math.round((t.estimatedMins || 60) / n / 5) * 5 || 5)} a day`
    : 'Pick the days you want to work on it.';
}

planTaskOverlay.querySelectorAll('input[name="planMode"]').forEach(r => r.addEventListener('change', updatePlanTaskPicker));
document.getElementById('closePlanTask').addEventListener('click', closePlanTask);
document.getElementById('cancelPlanTask').addEventListener('click', closePlanTask);
planTaskOverlay.addEventListener('click', e => { if (e.target === e.currentTarget) closePlanTask(); });
planTaskOverlay.addEventListener('keydown', e => { if (e.key === 'Escape') closePlanTask(); });

document.getElementById('planTaskForm').addEventListener('submit', e => {
  e.preventDefault();
  const t = tasks.find(x => x.id === planTaskId);
  if (!t) return closePlanTask();
  const mode = planTaskOverlay.querySelector('input[name="planMode"]:checked').value;
  const days = [...planDayPicker.querySelectorAll('[aria-pressed="true"]')].map(b => b.dataset.day);
  if (mode === 'custom' && !days.length) {
    const err = document.getElementById('planTaskError');
    err.textContent = 'Pick at least one day.';
    err.classList.remove('hidden');
    return;
  }
  // 'auto' is the default, so leave nothing behind for it
  delete t.planMode; delete t.planDays;
  if (mode !== 'auto') t.planMode = mode;
  if (mode === 'custom') t.planDays = days;
  saveTasks();
  closePlanTask();
  renderPlan();
});

// ── Stats (Dev Mode) ──────────────────────────────────────
function renderStats() {
  const content = document.getElementById('planContent');
  const sMap    = subjectMap();
  const done    = tasks.filter(t => t.done && t.completedAt);

  const oneWeekAgo = new Date(); oneWeekAgo.setDate(oneWeekAgo.getDate()-7);
  const thisWeek   = done.filter(t => new Date(t.completedAt) >= oneWeekAgo).length;
  const withBoth   = done.filter(t => t.estimatedMins && t.actualMins);

  // Overall accuracy
  let accuracyHtml = `<p class="stats-no-data">No completed tasks with time data yet. Check off tasks in Dev Mode to build this up!</p>`;
  if (withBoth.length) {
    const bySubject = {};
    withBoth.forEach(t => {
      if (!bySubject[t.subject]) bySubject[t.subject] = { est: 0, act: 0, n: 0 };
      bySubject[t.subject].est += t.estimatedMins;
      bySubject[t.subject].act += t.actualMins;
      bySubject[t.subject].n++;
    });
    const rows = Object.entries(bySubject).map(([id, { est, act, n }]) => {
      const subj = sMap[id] || { label: id, color: '#aaa' };
      const ratio = act / est;                          // >1 = took longer
      const pct   = Math.min(200, Math.round(ratio*100));
      const cls   = ratio <= 1.1 ? 'good' : ratio <= 1.5 ? 'warn' : 'over';
      const label = ratio <= 1.0 ? '✓ On target' : ratio <= 1.5 ? `+${Math.round((ratio-1)*100)}% longer` : `+${Math.round((ratio-1)*100)}% longer`;
      return `
        <div class="stat-bar-row">
          <span class="stat-bar-label">${escHtml(subj.label)}</span>
          <div class="stat-bar-track"><div class="stat-bar-fill ${cls}" style="width:${Math.min(100,pct/2)}%"></div></div>
          <span class="stat-bar-value">${label}</span>
        </div>`;
    }).join('');
    accuracyHtml = rows;
  }

  // Difficulty per subject
  const withDiff = tasks.filter(t => t.difficulty);
  let diffHtml = `<p class="stats-no-data">No tasks with difficulty ratings yet. Add difficulty when creating tasks!</p>`;
  if (withDiff.length) {
    const bySubj = {};
    withDiff.forEach(t => {
      if (!bySubj[t.subject]) bySubj[t.subject] = { sum: 0, n: 0 };
      bySubj[t.subject].sum += t.difficulty; bySubj[t.subject].n++;
    });
    const sorted = Object.entries(bySubj).sort((a,b) => (b[1].sum/b[1].n) - (a[1].sum/a[1].n));
    diffHtml = sorted.map(([id, { sum, n }]) => {
      const subj = sMap[id] || { label: id };
      const avg  = sum/n;
      const pct  = (avg/5)*100;
      const cls  = avg <= 2 ? 'good' : avg <= 3.5 ? 'warn' : 'over';
      return `
        <div class="stat-bar-row">
          <span class="stat-bar-label">${escHtml(subj.label)}</span>
          <div class="stat-bar-track"><div class="stat-bar-fill ${cls}" style="width:${pct}%"></div></div>
          <span class="stat-bar-value">${starsHtml(Math.round(avg))}</span>
        </div>`;
    }).join('');
  }

  content.innerHTML = `
    <div class="stats-grid">
      <div class="stat-card"><div class="stat-value">${thisWeek}</div><div class="stat-label">Done this week</div></div>
      <div class="stat-card"><div class="stat-value">${done.length}</div><div class="stat-label">Total completed</div></div>
      <div class="stat-card"><div class="stat-value">${withBoth.length}</div><div class="stat-label">With time data</div></div>
    </div>

    <p class="stats-section-title">Estimate accuracy (actual vs estimated)</p>
    ${accuracyHtml}

    <p class="stats-section-title" style="margin-top:20px">Difficulty by group</p>
    ${diffHtml}`;
}

// ── Calendar ──────────────────────────────────────────────
function tasksByDay() {
  const map = {};
  tasks.forEach(t => { if (t.due) (map[t.due] = map[t.due]||[]).push(t); });
  return map;
}

function eventsByDay() {
  const map = {};
  events.forEach(e => { if (e.date) (map[e.date] = map[e.date]||[]).push(e); });
  return map;
}

function renderCalendar() {
  document.getElementById('calTitle').textContent = calView === 'monthly'
    ? calDate.toLocaleDateString('en-US', { month:'long', year:'numeric' })
    : weekRangeLabel();
  renderLegend();
  calView === 'monthly' ? renderMonthly() : renderWeekly();
}

function renderLegend() {
  const container = document.getElementById('calLegend');

  function makeSection(id, label, itemsHtml) {
    const collapsed = collapsedLegendSections.has(id);
    const count = (itemsHtml.match(/class="legend-item"/g) || []).length;
    return `
      <button class="legend-section-toggle${collapsed ? ' is-collapsed' : ''}" data-section="${id}">
        <span class="legend-toggle-label">${escHtml(label)}</span>
        <span class="legend-toggle-right">
          ${collapsed ? `<span class="legend-count">${count}</span>` : ''}
          <span class="legend-chevron"></span>
        </span>
      </button>
      ${collapsed ? '' : `<div class="legend-items-group">${itemsHtml}</div>`}`;
  }

  let html = '';

  columns.forEach(col => {
    const colSubjects = subjects.filter(s => s.day === col.id);
    if (!colSubjects.length) return;
    html += makeSection(`col-${col.id}`, col.label, colSubjects.map(s =>
      `<div class="legend-item"><div class="legend-dot" style="background:${s.color}"></div><span>${escHtml(s.label)}</span></div>`
    ).join(''));
  });

  const unassigned = subjects.filter(s => !columns.find(c => c.id === s.day));
  if (unassigned.length) {
    html += makeSection('other', 'Other', unassigned.map(s =>
      `<div class="legend-item"><div class="legend-dot" style="background:${s.color}"></div><span>${escHtml(s.label)}</span></div>`
    ).join(''));
  }

  const clubMap = {};
  events.filter(e => e.category === 'club' && e.club).forEach(e => {
    if (!clubMap[e.club]) clubMap[e.club] = eventColor(e);
  });
  const hasPersonal = events.some(e => e.category === 'personal');
  if (Object.keys(clubMap).length || hasPersonal) {
    let evHtml = Object.entries(clubMap).map(([name, color]) =>
      `<div class="legend-item"><div class="legend-dot" style="background:${color}"></div><span>${escHtml(name)}</span></div>`
    ).join('');
    if (hasPersonal) evHtml += `<div class="legend-item"><div class="legend-dot" style="background:${PERSONAL_COLOR}"></div><span>Personal</span></div>`;
    html += makeSection('events', 'Events', evHtml);
  }

  html += makeSection('key', 'Key', `
    <div class="legend-item"><div class="legend-dot" style="background:#6366f1"></div><span>Due that day</span></div>
    <div class="legend-item"><div class="legend-dot legend-dot-work" style="border-color:#6366f1"></div><span>Day to work on it</span></div>`);

  container.innerHTML = html;

  container.querySelectorAll('.legend-section-toggle').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.section;
      collapsedLegendSections.has(id) ? collapsedLegendSections.delete(id) : collapsedLegendSections.add(id);
      renderLegend();
    });
  });
}

function renderMonthly() {
  const grid  = document.getElementById('calendarGrid');
  const tMap  = tasksByDay();
  const evMap = eventsByDay();
  const wMap  = buildWorkDayMap();
  const sMap  = subjectMap();
  const today = todayStr();
  const year  = calDate.getFullYear(), month = calDate.getMonth();
  const first = new Date(year, month, 1), last = new Date(year, month+1, 0);
  const days  = [];

  for (let i = first.getDay()-1; i >= 0; i--) days.push({ date: fmtDate(new Date(year,month,-i)), other: true });
  for (let d = 1; d <= last.getDate(); d++) days.push({ date: fmtDate(new Date(year,month,d)), other: false });
  for (let d = 1; days.length < 42; d++) days.push({ date: fmtDate(new Date(year,month+1,d)), other: true });

  grid.innerHTML = `
    <div class="cal-weekdays">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>`<div class="cal-weekday">${d}</div>`).join('')}</div>
    <div class="cal-days">
      ${days.map(({date,other})=>{
        // Due tasks: solid chip/dot
        const dueItems = (tMap[date]||[])
          .sort((a, b) => priorityScore(b, sMap[b.subject]) - priorityScore(a, sMap[a.subject]))
          .map(t => ({ name: t.name, color: sMap[t.subject]?.color || '#aaa', type: 'due', done: t.done }));

        // Study tasks: outline chip/dot — only when the study day ≠ due date
        const workItems = (wMap[date]||[])
          .filter(t => t.due !== date)
          .map(t => ({ name: t.name, color: sMap[t.subject]?.color || '#aaa', type: 'work' }));

        const eventItems = (evMap[date]||[]).map(e => ({
          name: e.title, color: eventColor(e), type: 'event', evId: e.id,
        }));
        const items = [...dueItems, ...workItems, ...eventItems];

        // Every day is the same size: up to 3 items fit; past that, 2 items
        // and a "+N more" line (click the day to see them all).
        const shown = items.length > 3 ? items.slice(0, 2) : items;
        const more  = items.length - shown.length;
        let innerHtml = '';
        if (items.length) {
          innerHtml = `<div class="day-chips">${shown.map(it => {
            // Soft chips (Dec 4): --chip is the subject color; CSS makes a
            // light see-through background + a colored left edge from it.
            if (it.type === 'work')
              return `<div class="day-chip day-chip-work" style="--chip:${it.color}" title="Study: ${escHtml(it.name)}">${escHtml(it.name)}</div>`;
            if (it.done)
              return `<div class="day-chip day-chip-done" style="--chip:${it.color}" title="Completed: ${escHtml(it.name)}">✓ ${escHtml(it.name)}</div>`;
            return `<div class="day-chip"${it.evId ? ` data-ev-id="${escHtml(String(it.evId))}"` : ''} style="--chip:${it.color}" title="${escHtml(it.name)}">${escHtml(it.name)}</div>`;
          }).join('')}${more ? `<div class="day-more">+${more} more</div>` : ''}</div>`;
        }

        return `<div class="cal-day ${other?'other-month':''} ${date===today?'today':''} ${date===selectedDay?'selected':''}" data-date="${date}">
          <div class="day-num">${parseInt(date.split('-')[2])}</div>
          ${innerHtml}
        </div>`;
      }).join('')}
    </div>`;

  grid.querySelectorAll('.cal-day:not(.other-month)').forEach(el =>
    el.addEventListener('click', () => { selectedDay=el.dataset.date; renderMonthly(); showDayDetail(selectedDay); })
  );
  refreshEventSelection();
}

function weekStart(d) { const r=new Date(d); r.setDate(r.getDate()-r.getDay()); return r; }
function weekRangeLabel() {
  const s = weekStart(calDate), e = new Date(s); e.setDate(e.getDate()+6);
  return `${s.toLocaleDateString('en-US',{month:'short',day:'numeric'})} – ${e.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}`;
}

function renderWeekly() {
  const grid  = document.getElementById('calendarGrid');
  const tMap  = tasksByDay();
  const evMap = eventsByDay();
  const wMap  = buildWorkDayMap();
  const sMap  = subjectMap();
  const today = todayStr();
  const start = weekStart(calDate);
  const NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

  const rows = Array.from({length:7}, (_,i) => {
    const d = new Date(start); d.setDate(d.getDate()+i);
    const ds = fmtDate(d);
    const dayTasks    = (tMap[ds] || []).sort((a, b) => priorityScore(b, sMap[b.subject]) - priorityScore(a, sMap[a.subject]));
    const workTasks   = (wMap[ds] || []).filter(t => t.due !== ds); // study-only (not due today)
    const dayEvents   = evMap[ds] || [];
    const clubEvs     = dayEvents.filter(e => e.category === 'club');
    const persEvs     = dayEvents.filter(e => e.category === 'personal');

    const hwHtml = (dayTasks.length || workTasks.length)
      ? [
          ...dayTasks.map(t => {
            const s = sMap[t.subject] || { color:'#aaa', label: t.subject };
            if (t.done) {
              return `<div class="weekly-item weekly-item-done">
                <div class="weekly-item-dot weekly-item-dot-done" style="border-color:${s.color}"></div>
                <span class="weekly-item-name" title="Completed: ${escHtml(t.name)}">✓ ${escHtml(t.name)}</span>
                <span class="weekly-item-badge" style="--chip:${s.color}">${escHtml(s.label)}</span>
              </div>`;
            }
            return `<div class="weekly-item">
              <div class="weekly-item-dot" style="background:${s.color}"></div>
              <span class="weekly-item-name" title="${escHtml(t.name)}">${escHtml(t.name)}</span>
              <span class="weekly-item-badge" style="--chip:${s.color}">${escHtml(s.label)}</span>
            </div>`;
          }),
          ...workTasks.map(t => {
            const s = sMap[t.subject] || { color:'#aaa', label: t.subject };
            return `<div class="weekly-item weekly-item-work">
              <div class="weekly-item-dot weekly-item-dot-work" style="border-color:${s.color}"></div>
              <span class="weekly-item-name" title="Study: ${escHtml(t.name)}">${escHtml(t.name)}</span>
              <span class="weekly-item-badge weekly-item-badge-work" style="--chip:${s.color}">${escHtml(s.label)}</span>
            </div>`;
          }),
        ].join('')
      : `<span class="weekly-nothing">—</span>`;

    const clubHtml = clubEvs.length
      ? clubEvs.map(e => {
          return `<div class="weekly-item" data-ev-id="${escHtml(String(e.id))}">
            <div class="weekly-item-dot" style="background:${eventColor(e)}"></div>
            <span class="weekly-item-name" title="${escHtml(e.title)}">${escHtml(e.title)}</span>
          </div>`;
        }).join('')
      : `<span class="weekly-nothing">—</span>`;

    const persHtml = persEvs.length
      ? persEvs.map(e => `<div class="weekly-item" data-ev-id="${escHtml(String(e.id))}">
          <div class="weekly-item-dot" style="background:${PERSONAL_COLOR}"></div>
          <span class="weekly-item-name" title="${escHtml(e.title)}">${escHtml(e.title)}</span>
        </div>`).join('')
      : `<span class="weekly-nothing">—</span>`;

    return `<div class="weekly-row ${ds===today?'today':''}" data-date="${ds}">
      <div class="weekly-day-cell">
        <div class="weekly-day-name">${NAMES[i]}</div>
        <div class="weekly-day-date">${d.toLocaleDateString('en-US',{month:'short',day:'numeric'})}</div>
      </div>
      <div class="weekly-data-cell">${hwHtml}</div>
      <div class="weekly-data-cell">${clubHtml}</div>
      <div class="weekly-data-cell">${persHtml}</div>
    </div>`;
  }).join('');

  grid.innerHTML = `
    <div class="weekly-table">
      <div class="weekly-header-row">
        <div class="weekly-th">Day</div>
        <div class="weekly-th">Homework</div>
        <div class="weekly-th">Clubs</div>
        <div class="weekly-th">Personal</div>
      </div>
      ${rows}
    </div>`;

  grid.querySelectorAll('.weekly-row').forEach(el =>
    el.addEventListener('click', () => { selectedDay=el.dataset.date; showDayDetail(selectedDay); })
  );
  refreshEventSelection();
}

function showDayDetail(dateStr) {
  const sMap = subjectMap();

  // Tasks due today — sorted by priority
  const dt = tasks
    .filter(t => t.due === dateStr)
    .sort((a, b) => priorityScore(b, sMap[b.subject]) - priorityScore(a, sMap[a.subject]));

  // Plan pieces for this day that are NOT due today. Finished pieces stay
  // (crossed out) so they can be unchecked again, like in the Daily Schedule.
  const schedDay = buildDailySchedule().find(d => d.date === dateStr);
  const dw = (schedDay?.tasks || []).filter(t => t.due !== dateStr);

  const de = events.filter(e => e.date === dateStr);

  const taskHtml = dt.map(t => {
    const s    = sMap[t.subject] || { label: t.subject, color: '#aaa' };
    const subs = t.subtasks || [];
    const subsDone = subs.filter(s => s.done).length;

    const meta = [];
    meta.push(`<span class="detail-badge" style="border-left:3px solid ${s.color}">${escHtml(s.label)}</span>`);
    if (t.estimatedMins) meta.push(`<span class="detail-badge">${tnIcon('clock')} ${t.estimatedMins >= 60 ? (t.estimatedMins/60 % 1 === 0 ? t.estimatedMins/60 + 'h' : (t.estimatedMins/60).toFixed(1) + 'h') : t.estimatedMins + ' min'}</span>`);
    if (t.difficulty && isClassic()) meta.push(`<span class="detail-stars">${'★'.repeat(t.difficulty)}${'☆'.repeat(5-t.difficulty)}</span>`);
    if (t.done) meta.push(`<span class="detail-badge detail-done-badge">✓ Done</span>`);
    if (subs.length) meta.push(`<span class="detail-badge">☰ ${subsDone}/${subs.length} steps</span>`);

    return `
      <div class="detail-card is-due${t.done ? ' detail-card-done' : ''}" style="--subject-color:${s.color}">
        <div class="detail-color-bar" style="background:${t.done ? '#16a34a' : s.color}"></div>
        <input type="checkbox" class="card-checkbox detail-check" style="--subject-color:${s.color}"
               data-kind="due" data-task-id="${escHtml(String(t.id))}" ${t.done ? 'checked' : ''}
               aria-label="${escHtml(t.name)} done" />
        <div class="detail-card-body">
          <div class="detail-card-title ${t.done ? 'done-title' : ''}"><span class="card-title-text">${escHtml(t.name)}</span></div>
          <div class="detail-card-meta">${meta.join('')}</div>
          ${t.notes ? `<div class="detail-card-notes">${escHtml(t.notes)}</div>` : ''}
          ${subs.length ? `<div class="detail-card-subs">${subs.map(s => `<span style="opacity:${s.done?0.5:1}">${s.done?'✓':'○'} ${escHtml(s.text)}</span>`).join(' · ')}</div>` : ''}
        </div>
      </div>`;
  }).join('');

  // Study plan cards — shown when the work day is different from the due date
  const studyHtml = dw.map(t => {
    const s = sMap[t.subject] || { label: t.subject, color: '#aaa' };
    const meta = [];
    meta.push(`<span class="detail-badge" style="border-left:3px solid ${s.color}">${escHtml(s.label)}</span>`);
    meta.push(`<span class="detail-badge">${tnIcon('calendar')} Due ${prettyDate(t.due)}</span>`);
    if (t.estimatedMins) meta.push(`<span class="detail-badge">${tnIcon('clock')} ${fmtMins(t.estimatedMins)}</span>`);
    if (t.difficulty && isClassic()) meta.push(`<span class="detail-stars">${'★'.repeat(t.difficulty)}${'☆'.repeat(5-t.difficulty)}</span>`);
    const what = t.partCount > 1 ? `Part ${t.partIndex} of ${t.partCount} of ${t.name}` : t.name;
    return `
      <div class="detail-card detail-card-study${t.pieceDone ? ' detail-card-done' : ''}" style="--subject-color:${s.color}">
        <div class="detail-color-bar" style="background:${s.color}"></div>
        <input type="checkbox" class="card-checkbox detail-check" style="--subject-color:${s.color}"
               data-kind="piece" data-task-id="${escHtml(String(t.id))}" data-day="${dateStr}"
               data-mins="${t.minsNeeded}" ${t.pieceDone ? `checked data-done-idx="${t.doneIdx}"` : ''}
               aria-label="${escHtml(what)} done" />
        <div class="detail-card-body">
          <div class="detail-card-title ${t.pieceDone ? 'done-title' : ''}"><span class="card-title-text">${escHtml(t.name)}</span>${t.partCount > 1 ? ` <span class="detail-part">Part ${t.partIndex} of ${t.partCount}</span>` : ''}</div>
          <div class="detail-card-meta">${meta.join('')}</div>
          ${t.notes ? `<div class="detail-card-notes">${escHtml(t.notes)}</div>` : ''}
        </div>
      </div>`;
  }).join('');

  const eventHtml = de.map(e => {
    const color     = eventColor(e);
    const typeLabel = eventLabel(e);

    const meta = [];
    meta.push(`<span class="detail-badge event-badge" style="background:${color}">${escHtml(typeLabel)}</span>`);
    const evEnd = eventEndTimeStr(e);
    if (e.startTime) meta.push(`<span class="detail-badge">${tnIcon('clock')} ${fmtTimeRange(e.startTime, evEnd)}</span>`);
    else if (effectiveDuration(e)) meta.push(`<span class="detail-badge">${tnIcon('clock')} ${fmtMins(effectiveDuration(e))}</span>`);

    return `
      <div class="detail-card" data-event-id="${e.id}">
        <div class="detail-color-bar" style="background:${color}"></div>
        ${selectingEvents ? `<input type="checkbox" class="card-checkbox detail-ev-select" style="--subject-color:var(--accent)"
               data-id="${escHtml(String(e.id))}" aria-label="Select ${escHtml(e.title)}" />` : ''}
        <div class="detail-card-body">
          <div class="detail-card-title">${escHtml(e.title)}</div>
          <div class="detail-card-meta">${meta.join('')}</div>
          ${e.notes ? `<div class="detail-card-notes">${escHtml(e.notes)}</div>` : ''}
        </div>
        <div class="detail-event-actions">
          <button class="detail-event-btn edit-event-btn" data-id="${e.id}" title="Edit" aria-label="Edit">${tnIcon('edit')}</button>
          <button class="detail-event-btn danger delete-event-btn" data-id="${e.id}" title="Delete" aria-label="Delete">${tnIcon('trash')}</button>
        </div>
      </div>`;
  }).join('');

  // Combine with section labels when both "due" and "study" sections exist
  let combinedHtml = '';
  if (taskHtml && studyHtml) {
    combinedHtml =
      `<div class="detail-section-label">${tnIcon('calendar')} Due today</div>${taskHtml}` +
      `<div class="detail-section-label">${tnIcon('book')} Study plan</div>${studyHtml}`;
  } else if (studyHtml) {
    combinedHtml = `<div class="detail-section-label">${tnIcon('book')} Study plan</div>${studyHtml}`;
  } else {
    combinedHtml = taskHtml;
  }
  combinedHtml += eventHtml;

  document.getElementById('dayDetailTitle').textContent = prettyDate(dateStr);
  document.getElementById('dayDetailTasks').innerHTML = combinedHtml ||
    `<div class="detail-empty">Nothing on this day.</div>`;
  document.getElementById('dayDetail').classList.remove('hidden');
  placeDayPopup(dateStr);
  document.querySelectorAll('#dayDetailTasks .detail-ev-select').forEach(cb =>
    cb.addEventListener('change', () => toggleEventSelected(cb.dataset.id)));
  refreshEventSelection();

  document.querySelectorAll('.edit-event-btn').forEach(btn =>
    btn.addEventListener('click', () => openEditEvent(btn.dataset.id))
  );
  document.querySelectorAll('.delete-event-btn').forEach(btn =>
    btn.addEventListener('click', () => deleteEvent(btn.dataset.id))
  );

  // #20: check things off right in the calendar. A due task finishes the
  // whole task (like the board); a study piece finishes just that piece
  // (like the Daily Schedule). Then the calendar and this pop-up redraw.
  // The finish animation plays first (checkbox pops, a line draws across the
  // name, like on the board); then the calendar and pop-up redraw.
  document.querySelectorAll('#dayDetailTasks .detail-check').forEach(cb => {
    cb.addEventListener('change', () => {
      const done = cb.checked;
      if (cb.dataset.kind === 'due') handleCheck(cb.dataset.taskId);
      else togglePlanPiece(cb);
      document.querySelectorAll('#dayDetailTasks .detail-check').forEach(c => { c.disabled = true; });
      const card = cb.closest('.detail-card');
      card?.classList.add(done ? 'just-done' : 'just-undone');
      // A due task also gets its "✓ Done" label, which fades in with the green
      // (or fades out when unchecked).
      if (card?.classList.contains('is-due')) {
        const meta = card.querySelector('.detail-card-meta');
        if (done && meta && !meta.querySelector('.detail-done-badge'))
          meta.insertAdjacentHTML('beforeend', '<span class="detail-badge detail-done-badge is-new">✓ Done</span>');
        if (!done) card.querySelector('.detail-done-badge')?.classList.add('is-leaving');
      }
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTimeout(() => {
        selectedDay = dateStr;
        renderCalendar();
        if (document.getElementById('dayDetail').classList.contains('hidden')) return;  // closed meanwhile
        showDayDetail(dateStr);
        document.querySelector(`#dayDetailTasks .detail-check[data-task-id="${CSS.escape(cb.dataset.taskId)}"]`)?.focus();
      }, reduce ? 150 : (done ? 1350 : 650));
    });
  });
}

// ── Day pop-up (Dec 4) ────────────────────────────────────
// The day's details open as a small window right next to the clicked day
// (on phones: a sheet from the bottom). Closes with ✕, Esc, a click outside,
// or when the calendar scrolls.
function placeDayPopup(dateStr) {
  const pop = document.getElementById('dayDetail');
  if (isClassic()) {                       // Classic: the original panel below the calendar
    pop.classList.remove('is-popup'); pop.removeAttribute('role');
    pop.style.left = pop.style.top = '';
    return;
  }
  pop.classList.add('is-popup');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', `Details for ${prettyDate(dateStr)}`);
  if (window.innerWidth <= 640) { pop.style.left = pop.style.top = ''; return; }   // phone: CSS sheet
  const anchor = document.querySelector(`.cal-day[data-date="${dateStr}"], .weekly-row[data-date="${dateStr}"]`);
  const r = anchor ? anchor.getBoundingClientRect() : { left: 200, right: 300, top: 150, bottom: 250 };
  const w = pop.offsetWidth, h = pop.offsetHeight, gap = 8, pad = 10;
  let left = r.right + gap;                                   // to the right of the day…
  if (left + w > window.innerWidth - pad) left = r.left - gap - w;   // …or the left if no room
  if (left < pad) left = Math.max(pad, Math.min(window.innerWidth - w - pad, r.left));
  let top = r.top;
  if (top + h > window.innerHeight - pad) top = window.innerHeight - h - pad;
  pop.style.left = left + 'px';
  pop.style.top  = Math.max(pad, top) + 'px';
}
function closeDayPopup() {
  const pop = document.getElementById('dayDetail');
  if (pop.classList.contains('hidden')) return;
  selectedDay = null;
  pop.classList.add('hidden');
  renderCalendar();
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;                // Esc already closed something else
  if (document.querySelector('.modal-overlay:not(.hidden)')) return;   // a window on top closes first
  if (!isClassic() && !document.getElementById('dayDetail').classList.contains('hidden')) closeDayPopup();
  else if (selectingEvents) stopSelectingEvents();
});
document.addEventListener('pointerdown', e => {
  const pop = document.getElementById('dayDetail');
  if (isClassic() || pop.classList.contains('hidden') || pop.contains(e.target)) return;
  // Opening Edit / Add Event: hide for now but remember the day, so the
  // pop-up comes back with the updated list after saving.
  if (e.target.closest('.modal-overlay, .tn-pop')) return;
  if (e.target.closest('.cal-day, .weekly-row, #calSelectBar')) return;   // clicking another day just moves it
  closeDayPopup();
}, true);
document.getElementById('calendarView').addEventListener('scroll', () => { if (!isClassic()) closeDayPopup(); }, { passive: true });

// ── Repeating events: just this one / this and later / all ─
// Every date of a repeating event is its own event; they share a
// recurringGroupId. Asks which ones to change and returns their ids,
// or null if the person cancels.
async function askWhichRepeats(ev, { title, message, kind, lastKind = kind }) {
  const series = events.filter(e => e.recurringGroupId === ev.recurringGroupId);
  if (!ev.recurringGroupId || series.length < 2) return [ev.id];
  const later = series.filter(e => e.date >= ev.date);
  const buttons = [
    { label: 'Cancel', value: null },
    { label: 'Just this one', value: 'one', kind },
  ];
  // On the first date "later" would mean all of them; on the last, just this one.
  if (later.length > 1 && later.length < series.length)
    buttons.push({ label: `This and later (${later.length})`, value: 'later', kind });
  buttons.push({ label: `All ${series.length}`, value: 'all', kind: lastKind });
  const choice = await tnChoose({ title, message, buttons });
  if (!choice) return null;
  return (choice === 'all' ? series : choice === 'later' ? later : [ev]).map(e => e.id);
}

async function deleteEvent(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  const count = events.filter(e => ev.recurringGroupId && e.recurringGroupId === ev.recurringGroupId).length;
  let ids = [id];
  if (count > 1) {
    ids = await askWhichRepeats(ev, {
      title: `Delete "${ev.title}"?`,
      message: `It repeats (${count} events in total).`,
      kind: 'danger-soft', lastKind: 'danger',
    });
    if (!ids) return;
  } else if (!await tnConfirm({ title: `Delete "${ev.title}"?`, message: 'This event will be removed from your calendar.', confirmText: 'Delete', danger: true })) return;
  const gone = new Set(ids);
  events = events.filter(e => !gone.has(e.id));
  saveEvents();
  renderCalendar();
  if (selectedDay) showDayDetail(selectedDay);
}

// ── Editing one event, a repeating event, or several at once ─
// The form is read once when it opens and again on Save. Only what is
// different gets changed, so details that differ between events survive.
let bulkEditIds    = null;        // ids being edited together (null = normal add/edit)
let eventFormStart = null;        // what the form said when it opened
let eventFormMixed = new Set();   // boxes left blank because the events differ

function readEventForm() {
  const val = id => document.getElementById(id).value;
  const category = val('eventCategory');
  const durSel   = val('eventDuration');
  return {
    title:     val('eventTitle').trim(),
    date:      val('eventDate'),
    startTime: val('eventTime')    || null,
    endTime:   val('eventEndTime') || null,
    category,
    club:      category === 'club' ? val('eventClub').trim() : null,
    color:     category === 'club' ? val('eventClubColor') : PERSONAL_COLOR,
    durationMins: durSel === 'custom'
      ? (((parseInt(val('eventDurationHours')) || 0) * 60 + (parseInt(val('eventDurationMins')) || 0)) || null)
      : durSel === 'keep' ? 'keep' : (parseInt(durSel) || null),
    notes:     val('eventNotes').trim(),
    rawColor:  val('eventClubColor'),
  };
}

function fillEventForm(ev) {
  document.getElementById('eventTitle').value    = ev.title;
  document.getElementById('eventDate').value     = ev.date;
  document.getElementById('eventTime').value     = ev.startTime || '';
  document.getElementById('eventEndTime').value  = ev.endTime   || '';
  document.getElementById('eventCategory').value = ev.category;
  document.getElementById('eventNotes').value    = ev.notes || '';

  document.getElementById('clubGroup').classList.toggle('hidden', ev.category !== 'club');
  if (ev.category === 'club') {
    document.getElementById('eventClub').value      = ev.club || '';
    document.getElementById('eventClubColor').value = ev.color || '#8B5CF6';
  }

  const durSel = document.getElementById('eventDuration');
  const knownVals = ['','30','60','90','120','180'];
  if (ev.durationMins && !knownVals.includes(String(ev.durationMins))) {
    durSel.value = 'custom';
    document.getElementById('eventDurationCustom').classList.remove('hidden');
    document.getElementById('eventDurationHours').value = Math.floor(ev.durationMins / 60);
    document.getElementById('eventDurationMins').value  = ev.durationMins % 60;
  } else {
    durSel.value = ev.durationMins ? String(ev.durationMins) : '';
    document.getElementById('eventDurationCustom').classList.add('hidden');
  }
  document.getElementById('eventRepeatGroup').classList.add('hidden');
  document.getElementById('eventRepeatConsecutiveGroup').classList.add('hidden');
  document.getElementById('eventRepeatWeeklyGroup').classList.add('hidden');
}

const dayNum   = ds => { const [y, m, d] = ds.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
const minsOf   = t  => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const timeOf   = n  => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');

// Returns a copy of `ev` with only the edited details changed.
function applyEventEdits(ev, was, now, mixed) {
  const out = { ...ev };
  const changed = k => now[k] !== was[k];
  if (changed('title')) out.title = now.title;
  if (changed('notes')) out.notes = now.notes;

  // Moving the date moves every chosen event by the same number of days
  if (changed('date') && was.date && now.date) {
    const d = new Date(ev.date + 'T00:00:00');
    d.setDate(d.getDate() + dayNum(now.date) - dayNum(was.date));
    out.date = fmtDate(d);
  }

  if (changed('category')) {
    const already = ev.category === now.category;
    out.category = now.category;
    // Already a club? Keep its own name and color unless new ones were given.
    if (!already || now.club)                             out.club  = now.club;
    if (!already || now.rawColor !== was.rawColor)        out.color = now.color;
  } else {
    if (changed('club'))  out.club  = now.club;
    if (changed('color')) out.color = now.color;
  }

  // Start, end and duration belong together, so they change together.
  const TIMES = ['startTime', 'endTime', 'durationMins'];
  if (TIMES.some(changed)) {
    TIMES.forEach(k => { if (changed(k) || !mixed.has(k)) out[k] = now[k]; });
    // New start, but the end times differ: keep each event's own length
    if (changed('startTime') && out.startTime && ev.startTime && ev.endTime && mixed.has('endTime') && !changed('endTime')) {
      const length = minsOf(ev.endTime) - minsOf(ev.startTime);
      if (length > 0) out.endTime = timeOf(Math.min(minsOf(out.startTime) + length, 23 * 60 + 59));
    }
  }
  return out;
}

function openEditEvent(id) {
  const ev = events.find(e => e.id === id);
  if (!ev) return;
  editingEventId = id;
  fillEventForm(ev);
  document.querySelector('#eventOverlay .modal-header h3').textContent = 'Edit Event';
  const seriesNote = document.getElementById('eventSeriesNote');
  const groupCount = ev.recurringGroupId ? events.filter(e => e.recurringGroupId === ev.recurringGroupId).length : 0;
  if (groupCount > 1) {
    seriesNote.textContent = `This event repeats (${groupCount} in total). When you save, you can choose which ones to change.`;
    seriesNote.classList.remove('hidden');
  } else {
    seriesNote.classList.add('hidden');
  }
  eventFormMixed = new Set();
  eventFormStart = readEventForm();
  document.getElementById('eventOverlay').classList.remove('hidden');
  document.getElementById('eventTitle').focus();
}

// Boxes whose details differ between the chosen events say "Keep as is".
// Called with an empty set to put the normal form back.
const MIXED_BOXES = { title: 'eventTitle', club: 'eventClub', startTime: 'eventTime', endTime: 'eventEndTime', notes: 'eventNotes' };
function showKeepAsIs(mixed) {
  Object.entries(MIXED_BOXES).forEach(([k, id]) => {
    // date/time boxes: picker.js hides the real input and shows its own box
    const group = document.getElementById(id).closest('.form-group');
    group.querySelectorAll('input:not([type="color"])').forEach(box => {
      if (box.dataset.hint === undefined) box.dataset.hint = box.placeholder;
      box.placeholder = mixed.has(k) ? 'Keep as is' : box.dataset.hint;
    });
  });
  [['category', 'eventCategory'], ['durationMins', 'eventDuration']].forEach(([k, id]) => {
    const sel = document.getElementById(id);
    sel.querySelector('option[value="keep"]')?.remove();
    if (!mixed.has(k)) return;
    sel.insertAdjacentHTML('afterbegin', '<option value="keep">Keep as is</option>');
    sel.value = 'keep';
  });
}

// Several events in one form: a detail they share is filled in, a detail that
// differs says "Keep as is" and stays that way unless something is typed there.
function openBulkEdit(ids) {
  const list = events.filter(e => ids.includes(e.id));
  if (!list.length) return;
  if (list.length === 1) { openEditEvent(list[0].id); return; }
  const norm = e => ({
    title: e.title, startTime: e.startTime || null, endTime: e.endTime || null, category: e.category,
    club: e.club || '', color: eventColor(e), durationMins: e.durationMins || null, notes: e.notes || '',
  });
  const first = norm(list[0]);
  eventFormMixed = new Set(Object.keys(first).filter(k => list.some(e => norm(e)[k] !== first[k])));
  const shared = { ...first, date: list[0].date };
  eventFormMixed.forEach(k => { shared[k] = k === 'color' ? '#888888' : ''; });
  bulkEditIds = list.map(e => e.id);
  fillEventForm(shared);
  showKeepAsIs(eventFormMixed);

  // Dates stay as they are, so the date box is not shown here
  document.getElementById('eventDate').closest('.form-group').classList.add('hidden');
  document.getElementById('eventTitle').required = !eventFormMixed.has('title');
  document.querySelector('#eventOverlay .modal-header h3').textContent = `Edit ${list.length} events`;
  document.querySelector('#eventForm .btn-save').textContent = `Save ${list.length} events`;
  const note = document.getElementById('eventSeriesNote');
  note.textContent = 'Only what you change here is updated. Dates stay the same.';
  note.classList.remove('hidden');
  eventFormStart = readEventForm();
  document.getElementById('eventOverlay').classList.remove('hidden');
  document.getElementById('eventTitle').focus();
}

// ── Select mode: pick several events, then edit or delete them ─
let selectingEvents = false;
const selectedEventIds = new Set();

function selectedEvents() { return events.filter(e => selectedEventIds.has(e.id)); }
function unpickedRepeats() {       // other dates of the repeating events picked so far
  const groups = new Set(selectedEvents().map(e => e.recurringGroupId).filter(Boolean));
  return events.filter(e => groups.has(e.recurringGroupId) && !selectedEventIds.has(e.id));
}
function startSelectingEvents() {
  selectingEvents = true;
  selectedEventIds.clear();
  renderCalendar();
  if (selectedDay && !document.getElementById('dayDetail').classList.contains('hidden')) showDayDetail(selectedDay);
}
function stopSelectingEvents() {
  if (!selectingEvents) return;
  selectingEvents = false;
  selectedEventIds.clear();
  renderCalendar();
  if (selectedDay && !document.getElementById('dayDetail').classList.contains('hidden')) showDayDetail(selectedDay);
}
function toggleEventSelected(id) {
  selectedEventIds.has(id) ? selectedEventIds.delete(id) : selectedEventIds.add(id);
  refreshEventSelection();
}

// Paints the current picks onto the calendar, the day pop-up and the bar.
function refreshEventSelection() {
  const view = document.getElementById('calendarView');
  view.classList.toggle('is-selecting', selectingEvents);
  // On phones the month shows thin color bars, too small to tap: there you
  // tap the day and pick from the list instead.
  const tappable = selectingEvents && !(calView === 'monthly' && window.innerWidth <= 768);
  document.querySelectorAll('#calendarGrid [data-ev-id]').forEach(el => {
    const on = selectingEvents && selectedEventIds.has(el.dataset.evId);
    el.classList.toggle('is-picked', on);
    if (tappable && !el.closest('.other-month')) {
      el.setAttribute('role', 'checkbox');
      el.setAttribute('aria-checked', on);
      el.tabIndex = 0;
    } else ['role', 'aria-checked', 'tabindex'].forEach(a => el.removeAttribute(a));
  });
  document.querySelectorAll('#dayDetailTasks .detail-ev-select').forEach(cb => { cb.checked = selectedEventIds.has(cb.dataset.id); });

  const n = selectedEvents().length;
  const repeats = selectingEvents ? unpickedRepeats().length : 0;
  document.getElementById('calSelectBtn').textContent = selectingEvents ? 'Done' : 'Select';
  document.getElementById('calSelectBar').classList.toggle('hidden', !selectingEvents);
  document.getElementById('calSelectCount').textContent = n
    ? `${n} event${n === 1 ? '' : 's'} selected`
    : window.innerWidth <= 768 ? 'Tap a day, then pick events.' : 'Click the events you want to change.';
  const rep = document.getElementById('calSelectRepeats');
  rep.classList.toggle('hidden', !repeats);
  rep.textContent = `Add ${repeats} repeat${repeats === 1 ? '' : 's'}`;
  document.getElementById('calSelectEdit').disabled   = !n;
  document.getElementById('calSelectDelete').disabled = !n;
}

document.getElementById('calSelectBtn').addEventListener('click', () => selectingEvents ? stopSelectingEvents() : startSelectingEvents());
document.getElementById('calSelectRepeats').addEventListener('click', () => {
  unpickedRepeats().forEach(e => selectedEventIds.add(e.id));
  refreshEventSelection();
  document.getElementById('calSelectEdit').focus();   // this button just disappeared
});
document.getElementById('calSelectEdit').addEventListener('click', () => openBulkEdit(selectedEvents().map(e => e.id)));
document.getElementById('calSelectDelete').addEventListener('click', async () => {
  const list = selectedEvents();
  if (!list.length) return;
  const names = [...new Set(list.map(e => e.title))];
  const ok = await tnConfirm({
    title: list.length === 1 ? `Delete "${list[0].title}"?` : `Delete ${list.length} events?`,
    message: (list.length === 1 ? '' : names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '') + '. ')
      + "This can't be undone.",
    confirmText: 'Delete', danger: true,
  });
  if (!ok) return;
  const gone = new Set(list.map(e => e.id));
  events = events.filter(e => !gone.has(e.id));
  saveEvents();
  stopSelectingEvents();
});
// Capture = runs before the day's own click, so picking an event doesn't open the day
document.getElementById('calendarGrid').addEventListener('click', e => {
  const el = e.target.closest('[data-ev-id][role="checkbox"]');
  if (!el) return;
  e.stopPropagation();
  toggleEventSelected(el.dataset.evId);
}, true);
document.getElementById('calendarGrid').addEventListener('keydown', e => {
  if (e.key !== ' ' && e.key !== 'Enter') return;
  const el = e.target.closest('[data-ev-id][role="checkbox"]');
  if (!el) return;
  e.preventDefault();
  toggleEventSelected(el.dataset.evId);
});

function calNav(dir) {
  if (calView==='monthly') calDate=new Date(calDate.getFullYear(),calDate.getMonth()+dir,1);
  else calDate.setDate(calDate.getDate()+dir*7);
  selectedDay=null; document.getElementById('dayDetail').classList.add('hidden'); renderCalendar();
}
document.getElementById('calPrev').addEventListener('click', () => calNav(-1));
document.getElementById('calNext').addEventListener('click', () => calNav(1));
document.getElementById('btnMonthly').addEventListener('click', () => { calView='monthly'; document.getElementById('btnMonthly').classList.add('active'); document.getElementById('btnWeekly').classList.remove('active'); selectedDay=null; document.getElementById('dayDetail').classList.add('hidden'); renderCalendar(); });
document.getElementById('btnWeekly').addEventListener('click',  () => { calView='weekly';  document.getElementById('btnWeekly').classList.add('active');  document.getElementById('btnMonthly').classList.remove('active'); selectedDay=null; document.getElementById('dayDetail').classList.add('hidden'); renderCalendar(); });
document.getElementById('closeDayDetail').addEventListener('click', () => { selectedDay=null; document.getElementById('dayDetail').classList.add('hidden'); renderCalendar(); });
document.getElementById('dayAddEventBtn').addEventListener('click', () => { if (selectedDay) openEvent(selectedDay); });

// ── Add Task Modal ────────────────────────────────────────
function openModal()  { document.getElementById('modalOverlay').classList.remove('hidden'); document.getElementById('taskName').focus(); }
function closeModal() { document.getElementById('modalOverlay').classList.add('hidden'); document.getElementById('taskForm').reset(); difficultyStars.reset(); prefilterDay=null; }

document.getElementById('closeModal').addEventListener('click', closeModal);
document.getElementById('cancelModal').addEventListener('click', closeModal);
document.getElementById('modalOverlay').addEventListener('click', e => { if (e.target===document.getElementById('modalOverlay')) closeModal(); });

document.getElementById('taskForm').addEventListener('submit', e => {
  e.preventDefault();
  const name     = document.getElementById('taskName').value.trim();
  const subject  = document.getElementById('taskSubject').value;
  const due      = document.getElementById('taskDue').value || null; // #17: no date is fine
  const notes    = document.getElementById('taskNotes').value.trim();
  const est      = parseInt(document.getElementById('taskEstimate').value) || null;
  const diff     = parseInt(document.getElementById('taskDifficulty').value) || null;
  if (!name || !subject) return;
  addTask(name, subject, due, notes, est, diff);
  closeModal();
});

// ── Settings Modal ────────────────────────────────────────
function openSettings() {
  const s = getSettings();
  document.querySelectorAll('.hours-input').forEach(inp => {
    inp.value = s.dailyHours[inp.dataset.day] ?? 2;
  });

  // Work hours — populate and wire up toggles
  const workHours = s.workHours || {};
  document.querySelectorAll('.work-hours-enabled').forEach(cb => {
    const day    = cb.dataset.day;
    const wh     = workHours[day] || null;
    const times  = document.querySelector(`.work-hours-times[data-day="${day}"]`);
    cb.checked   = !!wh;
    if (times) times.classList.toggle('hidden', !wh);
    if (wh) {
      const s = document.querySelector(`.work-start-input[data-day="${day}"]`);
      const e = document.querySelector(`.work-end-input[data-day="${day}"]`);
      if (s) s.value = wh.start || '15:00';
      if (e) e.value = wh.end   || '22:00';
    }
    cb.addEventListener('change', () => {
      const times = document.querySelector(`.work-hours-times[data-day="${cb.dataset.day}"]`);
      if (times) {
        times.classList.toggle('hidden', !cb.checked);
        if (cb.checked) {
          const si = document.querySelector(`.work-start-input[data-day="${cb.dataset.day}"]`);
          const ei = document.querySelector(`.work-end-input[data-day="${cb.dataset.day}"]`);
          if (si && !si.value) si.value = '15:00';
          if (ei && !ei.value) ei.value = '22:00';
        }
      }
    });
  });

  document.getElementById('devModeToggle').checked = s.devMode;
  document.getElementById('lockColumnsToggle').checked = !!s.lockColumns;
  // "Line up my columns" only makes sense with a board open
  const onBoard = !!currentBoardId && !document.getElementById('boardView')?.classList.contains('hidden');
  document.getElementById('lineUpColumnsBtn').disabled = !onBoard || columns.length < 2;
  document.getElementById('lineUpHint').textContent = onBoard
    ? 'Put the columns on this board in one neat row, left to right.'
    : 'Open a board first, then come back here to put its columns in one neat row.';
  document.getElementById('settingsOverlay').classList.remove('hidden');
}
function closeSettings() {
  // catch a number that was typed but not "changed" yet (closed with Esc or ✕)
  if (document.activeElement?.closest?.('#settingsOverlay .hours-grid')) saveSettingsFromForm();
  document.getElementById('settingsOverlay').classList.add('hidden');
}

document.getElementById('openSettings').addEventListener('click', openSettings);
document.getElementById('closeSettings').addEventListener('click', closeSettings);
document.getElementById('settingsOverlay').addEventListener('click', e => { if (e.target===document.getElementById('settingsOverlay')) closeSettings(); });

// Settings save the moment something changes (no Save button to forget).
function saveSettingsFromForm() {
  const s = getSettings();
  document.querySelectorAll('.hours-input').forEach(inp => {
    s.dailyHours[inp.dataset.day] = parseFloat(inp.value) || 0;
  });

  // Work hours
  if (!s.workHours) s.workHours = {};
  document.querySelectorAll('.work-hours-enabled').forEach(cb => {
    const day = cb.dataset.day;
    const si  = document.querySelector(`.work-start-input[data-day="${day}"]`);
    const ei  = document.querySelector(`.work-end-input[data-day="${day}"]`);
    s.workHours[day] = (cb.checked && si?.value && ei?.value)
      ? { start: si.value, end: ei.value }
      : null;
  });

  s.devMode = document.getElementById('devModeToggle').checked;
  s.lockColumns = document.getElementById('lockColumnsToggle').checked;
  saveSettings(s);
  document.getElementById('boardColumns')?.classList.toggle('cols-locked', s.lockColumns);
  document.getElementById('devBadge').classList.toggle('hidden', !s.devMode);
  document.getElementById('btnStats').classList.toggle('hidden', !s.devMode);
  if (activeView==='plan') renderPlan();
}
let settingsSavedTimer;
document.getElementById('settingsOverlay').addEventListener('change', e => {
  if (!e.target.closest('.hours-grid, .work-hours-grid, #devModeToggle, #lockColumnsToggle')) return;
  saveSettingsFromForm();
  const note = document.getElementById('settingsSaved');
  note.textContent = 'Saved ✓';
  note.classList.add('show');
  clearTimeout(settingsSavedTimer);
  settingsSavedTimer = setTimeout(() => note.classList.remove('show'), 1600);
});
document.getElementById('saveSettingsBtn').addEventListener('click', closeSettings);

// "Line up my columns": keeps their left-to-right order, starts where the
// leftmost one is now, and puts them side by side along the highest top edge.
// Works even when columns are locked (you asked for it on purpose).
document.getElementById('lineUpColumnsBtn').addEventListener('click', () => {
  if (!currentBoardId || columns.length < 2) return;
  initColumnPositions();
  const startX = Math.min(...columns.map(c => c.x));
  const startY = Math.min(...columns.map(c => c.y));
  [...columns].sort((a, b) => a.x - b.x || a.y - b.y).forEach((col, i) => {
    col.x = startX + i * 330;               // 310px column + 20px gap, same as a new board
    col.y = startY;
  });
  saveColumns();
  renderBoard();
  const note = document.getElementById('settingsSaved');
  note.textContent = 'Lined up ✓';
  note.classList.add('show');
  clearTimeout(settingsSavedTimer);
  settingsSavedTimer = setTimeout(() => note.classList.remove('show'), 1600);
});

// ── Reflection Popup ──────────────────────────────────────
function openReflection(task) {
  document.getElementById('reflectionTaskName').textContent = `"${task.name}"`;
  document.getElementById('actualMinsInput').value   = '';
  document.getElementById('reflectionNotesInput').value = '';
  document.getElementById('reflectionOverlay').classList.remove('hidden');
}
function closeReflection() {
  document.getElementById('reflectionOverlay').classList.add('hidden');
  pendingReflectId = null;
}
function saveReflection() {
  if (!pendingReflectId) return;
  const t = tasks.find(t => t.id === pendingReflectId);
  if (t) {
    const mins  = parseInt(document.getElementById('actualMinsInput').value) || null;
    const notes = document.getElementById('reflectionNotesInput').value.trim();
    if (mins)  t.actualMins  = mins;
    if (notes) t.reflection  = notes;
    saveTasks();
  }
  closeReflection();
}

document.getElementById('closeReflection').addEventListener('click', closeReflection);
document.getElementById('skipReflection').addEventListener('click',  closeReflection);
document.getElementById('reflectionOverlay').addEventListener('click', e => { if (e.target===document.getElementById('reflectionOverlay')) closeReflection(); });
document.getElementById('reflectionForm').addEventListener('submit', e => { e.preventDefault(); saveReflection(); });

// ── Manage Columns (inside Classes modal) ─────────────────
function renderColumnsList() {
  const container = document.getElementById('columnsList');
  if (!container) return;
  container.innerHTML = columns.map(col => `
    <div class="column-manage-row" data-id="${col.id}">
      <input type="color" class="color-picker col-edit-color" value="${col.color}" data-id="${col.id}" style="width:34px;height:32px;flex-shrink:0" />
      <input type="text"  class="col-edit-name" value="${escHtml(col.label)}" data-id="${col.id}" placeholder="Column name" />
      <button class="btn-save col-save-btn" data-id="${col.id}">Save</button>
      <button class="btn-icon danger col-delete-btn" data-id="${col.id}" title="Delete column" aria-label="Delete column">${tnIcon('trash')}</button>
    </div>
  `).join('');

  container.querySelectorAll('.col-save-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id  = btn.dataset.id;
      const row = container.querySelector(`.column-manage-row[data-id="${id}"]`);
      const name = row.querySelector('.col-edit-name').value.trim();
      if (!name) return;
      const col = columns.find(c => c.id === id);
      if (col) { col.label = name; col.color = row.querySelector('.col-edit-color').value; }
      saveColumns();
      renderBoard();
      populateColumnDropdowns();
      renderClassesList();
      if (activeView === 'calendar') renderLegend();
    });
  });

  container.querySelectorAll('.col-delete-btn').forEach(btn =>
    btn.addEventListener('click', () => deleteColumn(btn.dataset.id))
  );
}

document.getElementById('addColumnModalBtn').addEventListener('click', () => {
  const n = document.getElementById('newColNameModal');
  const name = n.value.trim();
  if (!name) { n.focus(); return; }
  columns.push({ id: genId(), label: name, color: document.getElementById('newColColorModal').value });
  saveColumns();
  n.value = '';
  document.getElementById('newColColorModal').value = '#6366F1';
  renderBoard();
  populateColumnDropdowns();
  renderColumnsList();
});
document.getElementById('newColNameModal').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('addColumnModalBtn').click();
});

// ── Manage Classes ────────────────────────────────────────
function openClasses()  { editingClassId=null; populateColumnDropdowns(); renderColumnsList(); renderClassesList(); document.getElementById('classesOverlay').classList.remove('hidden'); }
function closeClasses() { document.getElementById('classesOverlay').classList.add('hidden'); editingClassId=null; }

document.getElementById('openClasses').addEventListener('click', openClasses);
document.getElementById('closeClasses').addEventListener('click', closeClasses);
document.getElementById('classesOverlay').addEventListener('click', e => { if (e.target===document.getElementById('classesOverlay')) closeClasses(); });

function miniStarsHtml(val, id) {
  return [1,2,3,4,5].map(n =>
    `<button class="class-edit-star ${n<=val?'active':''}" data-sid="${id}" data-n="${n}" type="button" title="Priority ${n}">★</button>`
  ).join('');
}

function renderClassesList() {
  const container = document.getElementById('classesList');
  container.innerHTML = subjects.map(s => {
    const count = tasks.filter(t => t.subject===s.id).length;
    const pri   = s.priority || 3;

    if (editingClassId === s.id) {
      return `
        <div class="class-edit-row" data-id="${s.id}">
          <input type="color" class="color-picker edit-color" value="${s.color}" />
          <input type="text"  class="edit-name" value="${escHtml(s.label)}" placeholder="Group name" style="flex:1;min-width:80px" />
          <select class="edit-day" style="padding:6px 8px;border:1px solid var(--border);border-radius:7px;font-size:12px;background:var(--surface);color:var(--text)">
            ${columns.map(c=>`<option value="${c.id}" ${s.day===c.id?'selected':''}>${escHtml(c.label)}</option>`).join('')}
          </select>
          <div class="class-edit-stars">${miniStarsHtml(pri, s.id)}</div>
          <input type="hidden" class="edit-priority" value="${pri}" />
          <button class="btn-save btn-icon-save" data-id="${s.id}" style="padding:6px 12px;font-size:12px">Save</button>
          <button class="btn-cancel btn-icon-cancel" style="padding:6px 10px;font-size:12px">Cancel</button>
        </div>`;
    }
    return `
      <div class="class-row" data-id="${s.id}">
        <div class="class-color-dot" style="background:${s.color}"></div>
        <span class="class-name">${escHtml(s.label)}</span>
        <span class="class-priority-stars" title="Group importance">${'★'.repeat(pri)}</span>
        <span class="class-day-badge" style="background:${columns.find(c=>c.id===s.day)?.color||'#999'}">${escHtml(columns.find(c=>c.id===s.day)?.label||s.day)}</span>
        <span class="class-task-count">${count} task${count!==1?'s':''}</span>
        <div class="class-actions">
          <button class="btn-icon edit-class-btn" data-id="${s.id}" title="Edit" aria-label="Edit">${tnIcon('edit')}</button>
          <button class="btn-icon danger delete-class-btn" data-id="${s.id}" title="Delete" aria-label="Delete">${tnIcon('trash')}</button>
        </div>
      </div>`;
  }).join('');

  container.querySelectorAll('.edit-class-btn').forEach(btn =>
    btn.addEventListener('click', () => { editingClassId=btn.dataset.id; renderClassesList(); })
  );
  container.querySelectorAll('.delete-class-btn').forEach(btn =>
    btn.addEventListener('click', async () => {
      const id=btn.dataset.id, count=tasks.filter(t=>t.subject===id).length;
      const subj=subjects.find(s=>s.id===id);
      if (!await tnConfirm({ title: `Delete "${subj.label}"?`, message: count>0 ? `This also removes its ${count} task${count>1?'s':''}.` : 'It has no tasks, so nothing else will be removed.', confirmText: 'Delete', danger: true })) return;
      tasks=tasks.filter(t=>t.subject!==id); subjects=subjects.filter(s=>s.id!==id);
      saveTasks(); saveSubjects(); populateSubjectDropdown(); renderBoard(); renderClassesList();
    })
  );

  // Edit-row star clicks
  container.querySelectorAll('.class-edit-star').forEach(star => {
    star.addEventListener('click', () => {
      const val = parseInt(star.dataset.n);
      const row = star.closest('.class-edit-row');
      row.querySelector('.edit-priority').value = val;
      row.querySelectorAll('.class-edit-star').forEach(s => s.classList.toggle('active', parseInt(s.dataset.n)<=val));
    });
  });

  container.querySelectorAll('.btn-icon-save').forEach(btn =>
    btn.addEventListener('click', () => {
      const id  = btn.dataset.id;
      const row = container.querySelector(`.class-edit-row[data-id="${id}"]`);
      const name = row.querySelector('.edit-name').value.trim(); if (!name) return;
      const subj = subjects.find(s=>s.id===id);
      if (subj) {
        subj.label    = name;
        subj.color    = row.querySelector('.edit-color').value;
        subj.day      = row.querySelector('.edit-day').value;
        subj.priority = parseInt(row.querySelector('.edit-priority').value)||3;
      }
      saveSubjects(); populateSubjectDropdown(); renderBoard();
      editingClassId=null; renderClassesList();
    })
  );
  container.querySelectorAll('.btn-icon-cancel').forEach(btn =>
    btn.addEventListener('click', () => { editingClassId=null; renderClassesList(); })
  );
}

document.getElementById('addClassBtn').addEventListener('click', () => {
  const n = document.getElementById('newClassName'), c = document.getElementById('newClassColor'), d = document.getElementById('newClassDay');
  const name = n.value.trim(); if (!name) { n.focus(); return; }
  subjects.push({ id:genId(), label:name, color:c.value, day:d.value, priority:3 });
  saveSubjects(); populateSubjectDropdown();
  n.value=''; c.value='#6366F1';
  renderClassesList(); renderBoard();
});
document.getElementById('newClassName').addEventListener('keydown', e => { if (e.key==='Enter') document.getElementById('addClassBtn').click(); });

function eventColor(e) { return e.color || (e.category === 'club' ? '#8B5CF6' : PERSONAL_COLOR); }
function eventLabel(e) { return e.category === 'club' ? (e.club || 'Club') : 'Personal'; }
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const ampm = h >= 12 ? 'pm' : 'am';
  return `${h % 12 || 12}:${String(m).padStart(2,'0')}${ampm}`;
}

// Total minutes an event occupies (uses endTime if set, falls back to durationMins)
function effectiveDuration(e) {
  if (e.startTime && e.endTime) {
    const [sh, sm] = e.startTime.split(':').map(Number);
    const [eh, em] = e.endTime.split(':').map(Number);
    const diff = (eh * 60 + em) - (sh * 60 + sm);
    return diff > 0 ? diff : 0;
  }
  return e.durationMins || 0;
}

// Returns the end time string for an event — explicit endTime, or computed from startTime+duration
function eventEndTimeStr(e) {
  if (e.endTime) return e.endTime;
  if (e.startTime && e.durationMins) {
    const [h, m] = e.startTime.split(':').map(Number);
    const total  = h * 60 + m + e.durationMins;
    return String(Math.floor(total / 60) % 24).padStart(2,'0') + ':' + String(total % 60).padStart(2,'0');
  }
  return null;
}

// "3:30pm → 4:30pm" or just "3:30pm" if no end
function fmtTimeRange(startT, endT) {
  if (!startT) return '';
  return fmtTime(startT) + (endT ? ' → ' + fmtTime(endT) : '');
}

// ── Add Event Modal ───────────────────────────────────────
function openEvent(prefillDate) {
  document.getElementById('eventDate').value = prefillDate || todayStr();
  document.getElementById('clubGroup').classList.remove('hidden');
  document.getElementById('eventOverlay').classList.remove('hidden');
  document.getElementById('eventTitle').focus();
}
function closeEvent() {
  editingEventId = null;
  bulkEditIds = null;
  eventFormStart = null;
  eventFormMixed = new Set();
  showKeepAsIs(eventFormMixed);
  document.getElementById('eventDate').closest('.form-group').classList.remove('hidden');
  document.getElementById('eventTitle').required = true;
  document.querySelector('#eventForm .btn-save').textContent = 'Save Event';
  document.getElementById('eventOverlay').classList.add('hidden');
  document.querySelector('#eventOverlay .modal-header h3').textContent = 'Add an Event';
  document.getElementById('eventForm').reset();
  document.getElementById('clubGroup').classList.remove('hidden');
  document.getElementById('eventClubColor').value = '#8B5CF6';
  const customInput = document.getElementById('eventDurationCustom');
  customInput.classList.add('hidden');
  document.getElementById('eventDurationHours').value = '';
  document.getElementById('eventDurationMins').value  = '';
  document.getElementById('eventRepeat').value = 'none';
  document.getElementById('eventRepeatGroup').classList.remove('hidden');
  document.getElementById('eventRepeatConsecutiveGroup').classList.add('hidden');
  document.getElementById('eventRepeatWeeklyGroup').classList.add('hidden');
  document.getElementById('eventSeriesNote').classList.add('hidden');
}

document.getElementById('openEvent').addEventListener('click', () => openEvent());
document.getElementById('closeEvent').addEventListener('click', closeEvent);
document.getElementById('cancelEvent').addEventListener('click', closeEvent);
document.getElementById('eventOverlay').addEventListener('click', e => { if (e.target===document.getElementById('eventOverlay')) closeEvent(); });

document.getElementById('eventCategory').addEventListener('change', e => {
  document.getElementById('clubGroup').classList.toggle('hidden', e.target.value !== 'club');
});

document.getElementById('eventRepeat').addEventListener('change', e => {
  document.getElementById('eventRepeatConsecutiveGroup').classList.toggle('hidden', e.target.value !== 'consecutive');
  document.getElementById('eventRepeatWeeklyGroup').classList.toggle('hidden', e.target.value !== 'weekly');
});

document.getElementById('eventDuration').addEventListener('change', e => {
  const customInput = document.getElementById('eventDurationCustom');
  if (e.target.value === 'custom') {
    customInput.classList.remove('hidden');
    document.getElementById('eventDurationHours').focus();
  } else {
    customInput.classList.add('hidden');
    document.getElementById('eventDurationHours').value = '';
    document.getElementById('eventDurationMins').value  = '';
  }
});

document.getElementById('eventForm').addEventListener('submit', async e => {
  e.preventDefault();
  const form = readEventForm();
  const { title, date, startTime, endTime, category, club, color, durationMins: duration, notes } = form;
  if ((!title && !eventFormMixed.has('title')) || !date) return;
  if (editingEventId || bulkEditIds) {
    const was = eventFormStart, mixed = eventFormMixed;
    if (JSON.stringify(form) === JSON.stringify(was)) { closeEvent(); return; }   // nothing changed
    let ids = bulkEditIds;
    if (!ids) {
      const ev = events.find(x => x.id === editingEventId);
      if (!ev) { closeEvent(); return; }
      ids = await askWhichRepeats(ev, {
        title: 'Which ones should change?',
        message: `"${ev.title}" repeats. Only what you changed is updated; everything else stays the same.`,
        kind: 'primary',
      });
      if (!ids) return;                       // Cancel = back to the form
    }
    const chosen = new Set(ids);
    events = events.map(x => chosen.has(x.id) ? applyEventEdits(x, was, form, mixed) : x);
  } else {
    const repeatType = document.getElementById('eventRepeat').value;
    const baseEvent  = { title, startTime, endTime, category, club, color, durationMins: duration, notes };
    const datesToAdd = [];

    if (repeatType === 'consecutive') {
      const extra = parseInt(document.getElementById('eventRepeatDays').value) || 1;
      for (let i = 0; i <= extra; i++) {
        const d = new Date(date + 'T00:00:00');
        d.setDate(d.getDate() + i);
        datesToAdd.push(fmtDate(d));
      }
    } else if (repeatType === 'weekly') {
      const endStr = document.getElementById('eventRepeatEnd').value;
      if (!endStr) { document.getElementById('eventRepeatEnd').focus(); return; }
      const endDate = new Date(endStr + 'T00:00:00');
      for (let d = new Date(date + 'T00:00:00'); d <= endDate; d.setDate(d.getDate() + 7)) {
        datesToAdd.push(fmtDate(new Date(d)));
      }
    } else {
      datesToAdd.push(date);
    }

    const groupId = datesToAdd.length > 1 ? genId() : null;
    datesToAdd.forEach(d => {
      events.push({ id: genId(), ...baseEvent, date: d, ...(groupId ? { recurringGroupId: groupId } : {}) });
    });
  }
  const wasEditing = !!editingEventId, wasBulk = !!bulkEditIds;
  saveEvents();
  closeEvent();
  if (wasBulk) { stopSelectingEvents(); return; }
  if (activeView === 'calendar') { renderCalendar(); if (wasEditing && selectedDay) showDayDetail(selectedDay); }
  if (activeView === 'plan')     renderPlan();
});

// ── Customize ─────────────────────────────────────────────
const GRADIENTS = [
  { name: 'Indigo',    value: 'linear-gradient(135deg,#6366f1,#8b5cf6)' },
  { name: 'Sunrise',   value: 'linear-gradient(135deg,#f97316,#ec4899)' },
  { name: 'Ocean',     value: 'linear-gradient(135deg,#0ea5e9,#14b8a6)' },
  { name: 'Forest',    value: 'linear-gradient(135deg,#22c55e,#059669)' },
  { name: 'Rose',      value: 'linear-gradient(135deg,#f43f5e,#fb7185)' },
  { name: 'Slate',     value: 'linear-gradient(135deg,#475569,#1e293b)' },
  { name: 'Peach',     value: 'linear-gradient(135deg,#fbbf24,#f87171)' },
  { name: 'Night',     value: 'linear-gradient(135deg,#1e1b4b,#7c3aed)' },
  // #14 (Dec 13): softer ones that fit the Paper look
  { name: 'Dawn',      value: 'linear-gradient(135deg,#fde68a,#fca5a5)' },
  { name: 'Lagoon',    value: 'linear-gradient(135deg,#a5f3fc,#c4b5fd)' },
  { name: 'Meadow',    value: 'linear-gradient(135deg,#d9f99d,#86efac)' },
  { name: 'Dusk',      value: 'linear-gradient(135deg,#fbcfe8,#a78bfa)' },
  { name: 'Sand',      value: 'linear-gradient(135deg,#f5e6c8,#e8c9a0)' },
  { name: 'Mint',      value: 'linear-gradient(135deg,#ccfbf1,#bae6fd)' },
  { name: 'Berry',     value: 'linear-gradient(135deg,#9d174d,#4c1d95)' },
  { name: 'Deep sea',  value: 'linear-gradient(135deg,#0f172a,#0e7490)' },
];

// #14: ready-made solid backgrounds (calm, a few light and a few dark)
const SOLID_COLORS = [
  { name: 'Paper',    value: '#f4f1ea' },
  { name: 'Sand',     value: '#e9dfcc' },
  { name: 'Sage',     value: '#dfe7dc' },
  { name: 'Mist',     value: '#dde6ee' },
  { name: 'Lavender', value: '#e7e1f3' },
  { name: 'Blush',    value: '#f3e1e1' },
  { name: 'Stone',    value: '#d9d6cf' },
  { name: 'Slate',    value: '#3a3f47' },
  { name: 'Forest',   value: '#26352b' },
  { name: 'Ink',      value: '#1f2233' },
];
const customGradient = (a, b) => `linear-gradient(135deg,${a},${b})`;

function getStyle() {
  return JSON.parse(localStorage.getItem('hw-style') || 'null') || { bg: null, font: 'Inter', boardTitle: 'Homework Tracker', boardEmoji: '📚' };
}
function saveStyle(s) { localStorage.setItem('hw-style', JSON.stringify(s)); }

function detectBgBrightness(bg) {
  if (!bg) return null;
  if (bg.startsWith('url(')) return 'image';
  const hex = bg.match(/#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map(c => c+c).join('');
    const r = parseInt(h.substr(0,2),16), g = parseInt(h.substr(2,2),16), b = parseInt(h.substr(4,2),16);
    return (0.299*r + 0.587*g + 0.114*b) > 140 ? 'light' : 'dark';
  }
  const rgb = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (rgb) {
    const [,r,g,b] = rgb.map(Number);
    return (0.299*r + 0.587*g + 0.114*b) > 140 ? 'light' : 'dark';
  }
  return 'dark';
}

function applyBg(bg) {
  const boardView = document.getElementById('boardView');

  // Always clear both targets
  document.body.style.background = '';
  document.body.style.backgroundSize = '';
  document.body.style.backgroundPosition = '';
  document.body.style.backgroundAttachment = '';
  if (boardView) {
    boardView.style.background = '';
    boardView.style.backgroundSize = '';
    boardView.style.backgroundPosition = '';
  }
  document.body.removeAttribute('data-bg');

  if (!bg) return;

  if (bg.startsWith('url(')) {
    // Photo/image → full page, fixed to the viewport so it stays still
    // as the canvas pans and zooms (columns float over it like cards on a desk)
    document.body.style.background = bg;
    document.body.style.backgroundSize = 'cover';
    document.body.style.backgroundPosition = 'center';
    document.body.style.backgroundAttachment = 'fixed';
  } else {
    document.body.style.background = bg;
  }
  document.body.setAttribute('data-bg', detectBgBrightness(bg));
}

// Fonts. "Serif" (the default, Dec 2026) = fancy serif titles (column +
// subject names, Paper design) with clean Inter for everything else.
// Other choices use one font for everything. People who never picked a font
// get Serif; s.fontPicked marks a real choice. (Old saves stored 'Inter'
// as the default, so 'Inter' without the flag counts as "never picked".
// 'Classic' was this option's name for a few hours on Dec 4 — same thing.)
function currentFont(s = getStyle()) {
  let f = 'Serif';
  if (s.fontPicked && s.font) f = s.font;
  else if (s.font && s.font !== 'Inter') f = s.font;
  return f === 'Classic' ? 'Serif' : f;
}
function applyFont(font) {
  const root = document.documentElement.style;
  if (font === 'Serif') {
    root.setProperty('--font-family', `'Inter', sans-serif`);
    root.setProperty('--title-font', `'Source Serif 4', Georgia, serif`);
  } else {
    root.setProperty('--font-family', `'${font}', sans-serif`);
    root.setProperty('--title-font', `'${font}', sans-serif`);
  }
}

// Column colors: 'flat' (default) = plain columns; 'tinted' = the older look
// with each column softly tinted + a colored top line. Column data is never
// changed, so switching back brings every column's colors right back.
function applyColLook(look) {
  document.documentElement.classList.toggle('cols-tinted', look === 'tinted');
  document.querySelectorAll('.customize-col-look').forEach(b => {
    b.classList.toggle('active', b.dataset.look === look);
    b.setAttribute('aria-pressed', b.dataset.look === look ? 'true' : 'false');
  });
}

// Design (Dec 2026): 'paper' (default, TaskNest 2.7) or 'classic' (the
// original look). Classic switches paper.css off and draws a few things the
// old way (see isClassic() uses). Saved per computer, like the other choices.
const isClassic = () => document.documentElement.classList.contains('design-classic');
function applyDesign(design) {
  const classic = design === 'classic';
  const css = document.getElementById('paperCss');
  if (css) css.disabled = classic;
  document.documentElement.classList.toggle('design-classic', classic);
  document.getElementById('colLookSection')?.classList.toggle('hidden', classic);
  document.querySelectorAll('.customize-design').forEach(b => {
    b.classList.toggle('active', b.dataset.design === (classic ? 'classic' : 'paper'));
    b.setAttribute('aria-pressed', b.dataset.design === (classic ? 'classic' : 'paper') ? 'true' : 'false');
  });
}

function applyStyle() {
  const s = getStyle();
  applyBg(s.bg);
  applyFont(currentFont(s));
  applyDesign(s.design || 'paper');
  // Classic always shows column tints (that's how the original looked)
  applyColLook(s.design === 'classic' ? 'tinted' : (s.colLook || 'flat'));
}

let customizeMode = false;

function toggleCustomizeMode() {
  customizeMode = !customizeMode;
  document.body.classList.toggle('customize-mode', customizeMode);
  document.getElementById('openCustomize').classList.toggle('customize-active', customizeMode);
  const panel = document.getElementById('customizePanel');
  panel.classList.toggle('hidden', !customizeMode);
  if (customizeMode) syncCustomizePanelToStyle();
}

function syncCustomizePanelToStyle() {
  const s = getStyle();
  document.querySelectorAll('.customize-font-pill[data-font]').forEach(p =>
    p.classList.toggle('active', p.dataset.font === currentFont(s))
  );
  const bg = s.bg || '';
  document.querySelectorAll('.gradient-swatch').forEach(sw =>
    sw.classList.toggle('active', sw.dataset.gradient === bg)
  );
  if (!bg || bg.match(/^#|^rgb/)) {
    activateBgTab('color');
    if (bg) document.getElementById('bgColorPicker').value = bg.slice(0, 7);
  } else if (bg.match(/^linear-gradient|^radial-gradient/)) {
    activateBgTab('gradient');
    // a homemade gradient: put its two colors back in the pickers
    const hexes = bg.match(/#[0-9a-fA-F]{6}/g);
    if (hexes && hexes.length >= 2 && !GRADIENTS.some(g => g.value === bg)) {
      document.getElementById('gradFrom').value = hexes[0];
      document.getElementById('gradTo').value   = hexes[1];
      updateGradPreview();
    }
  } else if (bg.startsWith('url(')) {
    activateBgTab('image');
  }
}

function activateBgTab(tab) {
  document.querySelectorAll('.customize-tab').forEach(t =>
    t.classList.toggle('active', t.dataset.tab === tab)
  );
  document.getElementById('bgTabColor').classList.toggle('hidden',    tab !== 'color');
  document.getElementById('bgTabGradient').classList.toggle('hidden', tab !== 'gradient');
  document.getElementById('bgTabImage').classList.toggle('hidden',    tab !== 'image');
}

// Build the solid and gradient swatches. Both use .gradient-swatch, so
// "only one is picked" and Reset work the same for both.
function buildBgSwatches(gridId, list, kind) {
  const grid = document.getElementById(gridId);
  list.forEach(g => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gradient-swatch' + (kind === 'solid' ? ' solid-swatch' : '');
    btn.style.background = g.value;
    btn.dataset.gradient = g.value;
    btn.title = g.name;
    btn.setAttribute('aria-label', `${g.name} ${kind} background`);
    btn.addEventListener('click', () => {
      const s = getStyle(); s.bg = g.value; saveStyle(s); applyBg(g.value);
      document.querySelectorAll('.gradient-swatch').forEach(sw => sw.classList.toggle('active', sw === btn));
      if (kind === 'solid') document.getElementById('bgColorPicker').value = g.value;
    });
    grid.appendChild(btn);
  });
}
buildBgSwatches('solidSwatches', SOLID_COLORS, 'solid');
buildBgSwatches('gradientSwatches', GRADIENTS, 'gradient');

// #14: make your own gradient from two colors
function updateGradPreview() {
  document.getElementById('gradPreview').style.background =
    customGradient(document.getElementById('gradFrom').value, document.getElementById('gradTo').value);
}
updateGradPreview();
['gradFrom', 'gradTo'].forEach(id => document.getElementById(id).addEventListener('input', () => {
  const bg = customGradient(document.getElementById('gradFrom').value, document.getElementById('gradTo').value);
  updateGradPreview();
  const s = getStyle(); s.bg = bg; saveStyle(s); applyBg(bg);
  document.querySelectorAll('.gradient-swatch').forEach(sw => sw.classList.remove('active'));
}));

// Background tab switching
document.querySelectorAll('.customize-tab').forEach(tab =>
  tab.addEventListener('click', () => activateBgTab(tab.dataset.tab))
);

// Color picker
document.getElementById('bgColorPicker').addEventListener('input', e => {
  const s = getStyle(); s.bg = e.target.value; saveStyle(s); applyBg(e.target.value);
  document.querySelectorAll('.gradient-swatch').forEach(sw => sw.classList.remove('active'));
});

// Image URL
document.getElementById('bgImageUrl').addEventListener('change', e => {
  const url = e.target.value.trim();
  if (!url) return;
  const bg = `url(${url})`;
  const s = getStyle(); s.bg = bg; saveStyle(s); applyBg(bg);
});
document.getElementById('bgImageUrl').addEventListener('keydown', e => {
  if (e.key === 'Enter') e.target.dispatchEvent(new Event('change'));
});

// File upload
document.getElementById('bgImageUpload').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const bg = `url(${ev.target.result})`;
    const s = getStyle(); s.bg = bg; saveStyle(s); applyBg(bg);
  };
  reader.readAsDataURL(file);
});

// BG reset
document.getElementById('bgReset').addEventListener('click', () => {
  const s = getStyle(); s.bg = null; saveStyle(s); applyBg(null);
  document.getElementById('bgColorPicker').value = '#ecebe8';
  document.querySelectorAll('.gradient-swatch').forEach(sw => sw.classList.remove('active'));
  document.getElementById('bgImageUrl').value = '';
});

// Font pills
document.querySelectorAll('.customize-font-pill[data-font]').forEach(pill =>
  pill.addEventListener('click', () => {
    const font = pill.dataset.font;
    const s = getStyle(); s.font = font; s.fontPicked = true; saveStyle(s);
    applyFont(font);
    document.querySelectorAll('.customize-font-pill[data-font]').forEach(p => p.classList.toggle('active', p === pill));
  })
);

// Design: Paper / Classic — redraw whatever is on screen in the new design
document.querySelectorAll('.customize-design').forEach(btn =>
  btn.addEventListener('click', () => {
    const s = getStyle(); s.design = btn.dataset.design; saveStyle(s);
    applyStyle();
    closeDayPopup();
    if (currentBoardId) renderBoard();
    if (activeView === 'calendar') renderCalendar();
    if (activeView === 'plan') renderPlan();
  })
);

// Column colors: Flat / Tinted
document.querySelectorAll('.customize-col-look').forEach(btn =>
  btn.addEventListener('click', () => {
    const s = getStyle(); s.colLook = btn.dataset.look; saveStyle(s);
    applyColLook(s.colLook);
  })
);

// Close panel
document.getElementById('openCustomize').addEventListener('click', toggleCustomizeMode);
document.getElementById('closeCustomizePanel').addEventListener('click', toggleCustomizeMode);

// Column colors — one small window with both choices (the letter badge that
// used to open "Column color" is gone, so it lives here now):
//   • Column color: the colored line on top (and the tint follows it)
//   • Background tint: a different background shade, or none
function openColumnColors(colId, btn) {
  const col = columns.find(c => c.id === colId);
  if (!col) return;
  document.querySelectorAll('.col-tint-popup').forEach(p => p.remove());

  const colEl = btn.closest('.board-column');
  const tintOf = () => col.tint === 'none' ? col.color : (col.tint || col.color);
  const popup = document.createElement('div');
  popup.className = 'col-tint-popup';
  popup.innerHTML = `
    <label class="col-tint-popup-label">Column color
      <input type="color" class="col-tint-input col-main-input" value="${col.color}" />
    </label>
    <label class="col-tint-popup-label">Background tint
      <input type="color" class="col-tint-input col-bg-input" value="${tintOf()}" />
    </label>
    <button type="button" class="col-tint-reset-btn">${col.tint === 'none' ? 'Add tint' : 'Remove tint'}</button>
    <p class="col-tint-note"${document.documentElement.classList.contains('cols-tinted') ? ' hidden' : ''}>Tints show when Customize → Column colors is set to <strong>Tinted</strong>.</p>`;
  const rect = btn.getBoundingClientRect();
  popup.style.top  = (rect.bottom + 8) + 'px';
  popup.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 200)) + 'px';
  document.body.appendChild(popup);

  const mainIn = popup.querySelector('.col-main-input');
  const bgIn   = popup.querySelector('.col-bg-input');
  mainIn.addEventListener('input', e => {
    col.color = e.target.value;
    if (col.tint !== 'none') col.tint = undefined;     // tint follows the color unless removed
    btn.style.background = col.color;
    bgIn.value = tintOf();
    colEl?.style.setProperty('--col-accent', col.color);
    if (col.tint !== 'none') colEl?.style.setProperty('--col-tint', col.color);
  });
  const tintBtn = popup.querySelector('.col-tint-reset-btn');
  bgIn.addEventListener('input', e => {
    col.tint = e.target.value;                       // picking a tint color always turns the tint on
    colEl?.style.setProperty('--col-tint', col.tint);
    tintBtn.textContent = 'Remove tint';
  });
  [mainIn, bgIn].forEach(i => i.addEventListener('change', () => saveColumns()));
  // One button that switches: "Remove tint" ↔ "Add tint" (Add brings back
  // the color shown in the Background tint box). Before Dec 4 there was only
  // "Remove tint", and picking the same color again couldn't bring it back.
  tintBtn.addEventListener('click', () => {
    if (col.tint === 'none') {
      col.tint = bgIn.value.toLowerCase() === String(col.color).toLowerCase() ? undefined : bgIn.value;   // undefined = follows the column color
      colEl?.style.setProperty('--col-tint', tintOf());
    } else {
      col.tint = 'none';
      colEl?.style.setProperty('--col-tint', 'transparent');
    }
    close();
  });

  function close() {
    popup.remove();
    document.removeEventListener('mousedown', onOutside, true);
    document.removeEventListener('keydown', onEsc, true);
    saveColumns();
    renderBoard();
    if (activeView === 'calendar') renderLegend();
  }
  function onOutside(e) { if (!popup.contains(e.target) && e.target !== btn) close(); }
  function onEsc(e) { if (e.key === 'Escape') { e.stopPropagation(); close(); } }
  setTimeout(() => {
    document.addEventListener('mousedown', onOutside, true);
    document.addEventListener('keydown', onEsc, true);
  }, 0);
}

// ── Firebase Auth + Init ──────────────────────────────────
function mergeSubjects(raw) {
  return raw.map(s => {
    const def = DEFAULT_SUBJECTS.find(d => d.id === s.id);
    return { priority: 3, ...(def || {}), ...s, day: s.day || (def ? def.day : 'a') };
  });
}

// ── One-time "we've added a Privacy Policy and Terms" notice ──
// Shown once per ACCOUNT (remembered in their user doc, so it doesn't come
// back on their phone after they dismiss it on their laptop). Brand-new
// accounts skip it: they just agreed to both while signing up.
const LEGAL_NOTICE_ID = 'legal-2026-10';
let userNotices = {};
function maybeShowLegalNotice() {
  if (!currentUser || userNotices[LEGAL_NOTICE_ID]) return;
  const { creationTime, lastSignInTime } = currentUser.metadata || {};
  const brandNew = creationTime && lastSignInTime &&
    Math.abs(Date.parse(lastSignInTime) - Date.parse(creationTime)) < 2 * 60 * 1000;
  if (brandNew) { dismissLegalNotice(); return; }
  document.getElementById('legalNotice').classList.remove('hidden');
}
function dismissLegalNotice() {
  document.getElementById('legalNotice').classList.add('hidden');
  userNotices[LEGAL_NOTICE_ID] = true;
  if (currentUser) setDoc(userDocRef(), { notices: { [LEGAL_NOTICE_ID]: true } }, { merge: true }).catch(() => {});
}
document.getElementById('legalNoticeOk').addEventListener('click', dismissLegalNotice);

async function loadUserData() {
  const ref  = doc(db, 'users', currentUser.uid);
  const snap = await getDoc(ref);
  const d = snap.exists() ? snap.data() : {};
  eraseOldRemovedPictures(d.removedPictures);   // no need to wait for it
  userNotices = d.notices || {};   // one-time notices this account has already dismissed

  // Load settings (user-level)
  if (d.settings) localStorage.setItem('hw-settings', JSON.stringify(d.settings));
  // …and Midnight's own preferences, so she looks the same on every device
  if (d.midnight) restoreMidnightPrefs(d.midnight);

  if (d.boardsMeta && d.boardsMeta.length > 0) {
    // Multi-board user — just load the board list; board data loaded on openBoard()
    boardsMeta = d.boardsMeta;
  } else {
    // ── First time with multi-board system: migrate existing data → "My Board" ──
    const boardId = genId();

    // Gather existing data (either from old Firestore fields or localStorage)
    const lsTasks    = JSON.parse(localStorage.getItem('hw-tasks')    || '[]');
    const lsSubjects = JSON.parse(localStorage.getItem('hw-subjects') || 'null');
    const lsColumns  = JSON.parse(localStorage.getItem('hw-columns')  || 'null');
    const lsEvents   = JSON.parse(localStorage.getItem('hw-events')   || '[]');
    const lsSettings = JSON.parse(localStorage.getItem('hw-settings') || 'null');

    const migratedColumns  = d.columns  || (lsColumns  ? lsColumns  : DEFAULT_COLUMNS.map(c => ({ ...c })));
    const migratedSubjects = d.subjects ? mergeSubjects(d.subjects)
                           : lsSubjects ? mergeSubjects(lsSubjects)
                           : DEFAULT_SUBJECTS.map(s => ({ ...s }));
    const migratedTasks       = d.tasks       || lsTasks    || [];
    const migratedEvents      = d.events      || lsEvents   || [];
    const migratedStickyNotes = d.stickyNotes || [];
    const migratedConnections = d.connections || [];

    // Save board data to sub-collection
    await setDoc(doc(db, 'users', currentUser.uid, 'boards', boardId), {
      columns:     migratedColumns,
      subjects:    migratedSubjects,
      tasks:       migratedTasks,
      events:      migratedEvents,
      stickyNotes: migratedStickyNotes,
      connections: migratedConnections,
    });

    // Save boards meta + settings to user doc
    boardsMeta = [{ id: boardId, name: 'My Board', emoji: '', createdAt: Date.now() }];
    await setDoc(ref, {
      boardsMeta,
      settings: d.settings || lsSettings || { ...DEFAULT_SETTINGS, dailyHours: { ...DEFAULT_SETTINGS.dailyHours } },
    }, { merge: true });
  }
}

// ── Board layout templates ────────────────────────────────
const BOARD_TEMPLATES = {
  school: [
    { label: 'A-Day', color: '#6366F1' },
    { label: 'B-Day', color: '#059669' },
  ],
  weekly: [
    { label: 'Monday',    color: '#6366F1' },
    { label: 'Tuesday',   color: '#059669' },
    { label: 'Wednesday', color: '#F59E0B' },
    { label: 'Thursday',  color: '#EC4899' },
    { label: 'Friday',    color: '#8B5CF6' },
  ],
  kanban: [
    { label: 'To Do',       color: '#6366F1' },
    { label: 'In Progress', color: '#F59E0B' },
    { label: 'Done',        color: '#059669' },
  ],
};

function applyBoardTemplate(tplKey) {
  if (tplKey === 'blank') {
    // Swap the picker for the add-column form so they can name their first
    // column. Cancel re-renders the board, which brings the picker back.
    document.getElementById('boardEmptyState')?.classList.add('hidden');
    showAddColumnForm();
    return;
  }
  const tpl = BOARD_TEMPLATES[tplKey];
  if (!tpl) return;
  const startX = 40, gap = 334;
  columns = tpl.map((col, i) => ({
    id:    genId(),
    label: col.label,
    color: col.color,
    x:     startX + i * gap,
    y:     40,
  }));
  saveColumns();
  renderBoard();
}

// ── One-time app setup (called once per login session) ────
function initApp() {
  if (appSetupDone) return;
  appSetupDone = true;
  applyStyle();
  applyTheme(theme, !!localStorage.getItem('hw-theme'));
  renderProfileInfo();
  initCanvasInteractions();
  initToolbar();
  initConnectMode();

  // Wire up the empty-board template picker (event delegation — safe to call once)
  document.getElementById('boardEmptyState')?.addEventListener('click', e => {
    const btn = e.target.closest('.board-empty-tpl');
    if (btn) applyBoardTemplate(btn.dataset.tpl);
  });
}

// ── Open a board ──────────────────────────────────────────
async function openBoard(boardId) {
  // Load board data from sub-collection
  const snap = await getDoc(boardDocRef(boardId));
  if (snap.exists()) {
    const d = snap.data();
    columns     = d.columns     || DEFAULT_COLUMNS.map(c => ({ ...c }));
    subjects    = d.subjects    ? mergeSubjects(d.subjects) : DEFAULT_SUBJECTS.map(s => ({ ...s }));
    tasks       = d.tasks       || [];
    events      = d.events      || [];
    stickyNotes  = d.stickyNotes  || [];
    connections  = d.connections  || [];
    canvasTables = d.canvasTables || [];
    canvasImages  = d.canvasImages  || [];
  } else {
    // Brand-new board — start completely empty; user picks a template
    columns = []; subjects = []; tasks = []; events = [];
    stickyNotes = []; connections = []; canvasTables = []; canvasImages = [];
    await setDoc(boardDocRef(boardId), { columns, subjects, tasks, events, stickyNotes, connections, canvasTables, canvasImages });
  }

  currentBoardId = boardId;
  localStorage.setItem(`hw-lastBoard-${currentUser.uid}`, boardId);

  // Update board name in header
  const meta = boardsMeta.find(b => b.id === boardId);
  const nameEl = document.getElementById('currentBoardName');
  if (nameEl && meta) nameEl.textContent = boardLabel(meta);

  // Switch views: hide home, show board UI
  document.getElementById('homeView').classList.add('hidden');
  const boardViewEl = document.getElementById('boardView');
  boardViewEl.classList.remove('hidden');
  playEntrance(boardViewEl, 'board-entering', 400);   // board rises into view
  document.getElementById('leaveBoardBtn').classList.remove('hidden');
  document.getElementById('viewNav').classList.remove('hidden');
  const statusLineEl = document.getElementById('statusLine');
  statusLineEl.classList.remove('hidden');
  statusLineEl.dataset.enter = '1';                  // greeting floats in on the next paint
  document.getElementById('currentBoardName').classList.remove('hidden');

  // Activate Board tab (in case we're returning to board from cal/plan)
  stopSelectingEvents();
  activeView = 'board';
  document.querySelectorAll('.view-tab').forEach(t => t.classList.remove('active'));
  document.getElementById('btnBoard')?.classList.add('active');
  document.getElementById('calendarView').classList.add('hidden');
  document.getElementById('planView').classList.add('hidden');

  // Per-board rendering
  const s = getSettings();
  document.getElementById('devBadge').classList.toggle('hidden', !s.devMode);
  document.getElementById('btnStats')?.classList.toggle('hidden', !s.devMode);
  populateSubjectDropdown();
  populateColumnDropdowns();
  loadCanvasState();
  resetUndo(Object.fromEntries(BOARD_FIELDS.map(f => [f, currentBoardValue(f)])));
  renderBoard();
  startBoardSync(boardId);
}

// ── Live sync ─────────────────────────────────────────────
/* TaskNest saves a whole list at a time (all the tasks, all the columns…).
   Before live sync, each tab read the board ONCE when it opened, so a tab left
   open for days still had Monday's list — and the next save from it would
   quietly write Monday's list over everything done since on other devices.

   Now every open tab listens to its board. When another tab or device saves,
   Firestore pushes the new data here and we redraw. Our own saves come back
   too; they match what we already have, so nothing changes on screen.

   One rule: never swap data out from under someone mid-action (dragging,
   typing in a box, a window open). Then the update waits until they're done. */
const BOARD_FIELDS = ['columns', 'subjects', 'tasks', 'events', 'stickyNotes',
                      'connections', 'canvasTables', 'canvasImages'];
let boardUnsub = null;        // stops listening to the open board
let userUnsub  = null;        // stops listening to the user doc (board list)
let pendingBoardSnap = null;  // an update that arrived while the person was busy
let pointerHeld = false;
window.addEventListener('pointerdown',   () => { pointerHeld = true;  }, true);
window.addEventListener('pointerup',     () => { pointerHeld = false; setTimeout(flushPendingSync, 150); }, true);
window.addEventListener('pointercancel', () => { pointerHeld = false; setTimeout(flushPendingSync, 150); }, true);
document.addEventListener('focusout', () => setTimeout(flushPendingSync, 150));

// Live sync waits while a check-off animation plays, so a redraw doesn't cut
// it off halfway. (Firebase sends saved data back with its keys in a different
// order, which can look like a change and redraw the board.)
let checkAnimUntil = 0;
function markCheckAnimation() { checkAnimUntil = Date.now() + 1500; }

function userIsBusy() {
  if (pointerHeld || touchItemDragging) return true;
  if (Date.now() < checkAnimUntil) return true;
  const a = document.activeElement;
  if (a && (a.matches('input, textarea, select, [contenteditable="true"]'))) return true;
  if (document.querySelector('.modal-overlay:not(.hidden), .tn-pop, .card-body.is-editing')) return true;
  return false;
}

function boardFieldValue(field, d) {
  return field === 'subjects' ? mergeSubjects(d.subjects) : d[field];
}
function currentBoardValue(field) {
  return { columns, subjects, tasks, events, stickyNotes, connections, canvasTables, canvasImages }[field];
}
function setBoardValue(field, v) {
  switch (field) {
    case 'columns':      columns      = v; break;
    case 'subjects':     subjects     = v; break;
    case 'tasks':        tasks        = v; break;
    case 'events':       events       = v; break;
    case 'stickyNotes':  stickyNotes  = v; break;
    case 'connections':  connections  = v; break;
    case 'canvasTables': canvasTables = v; break;
    case 'canvasImages': canvasImages = v; break;
  }
}

/* Copies anything that changed into memory and redraws. Returns true if
   something changed. Fields missing from the saved board are left alone. */
function applyBoardData(d) {
  const changed = [];
  for (const f of BOARD_FIELDS) {
    if (d[f] === undefined) continue;
    const incoming = boardFieldValue(f, d);
    if (JSON.stringify(incoming) !== JSON.stringify(currentBoardValue(f))) {
      setBoardValue(f, incoming);
      undoHistory.sync(f, incoming);                   // from another device: not ours to undo
      changed.push(f);
    }
  }
  if (!changed.length) return false;
  if (changed.includes('subjects')) populateSubjectDropdown();
  if (changed.includes('columns'))  populateColumnDropdowns();
  renderBoard();
  if (activeView === 'calendar') renderCalendar();
  if (activeView === 'plan')     renderPlan();
  return true;
}

function handleBoardSnap(boardId, snap) {
  if (boardId !== currentBoardId) return;              // left this board already
  if (!snap.exists()) return;                          // deleted elsewhere — keep what's on screen
  if (userIsBusy()) { pendingBoardSnap = { boardId, data: snap.data() }; return; }
  pendingBoardSnap = null;
  applyBoardData(snap.data());
}

function flushPendingSync() {
  if (!pendingBoardSnap || userIsBusy()) return;
  const { boardId, data } = pendingBoardSnap;
  pendingBoardSnap = null;
  if (boardId === currentBoardId) applyBoardData(data);
}
setInterval(flushPendingSync, 1500);   // catches the end of anything we can't hear (e.g. a window closing)

function startBoardSync(boardId) {
  stopBoardSync();
  boardUnsub = onSnapshot(boardDocRef(boardId),
    snap => handleBoardSnap(boardId, snap),
    err  => console.warn('Live sync paused:', err));
}
function stopBoardSync() {
  if (boardUnsub) { boardUnsub(); boardUnsub = null; }
  pendingBoardSnap = null;
}

/* The board list (names, new boards, deleted boards) lives on the user doc. */
function startUserSync() {
  if (userUnsub) userUnsub();
  userUnsub = onSnapshot(userDocRef(), snap => {
    if (!snap.exists()) return;
    const d = snap.data();
    if (d.settings && !snap.metadata.hasPendingWrites) localStorage.setItem('hw-settings', JSON.stringify(d.settings));
    if (Array.isArray(d.boardsMeta) && d.boardsMeta.length &&
        JSON.stringify(d.boardsMeta) !== JSON.stringify(boardsMeta)) {
      boardsMeta = d.boardsMeta;
      if (!currentBoardId) renderHomeScreen();
      else {
        const meta = boardsMeta.find(b => b.id === currentBoardId);
        const nameEl = document.getElementById('currentBoardName');
        if (nameEl && meta) nameEl.textContent = boardLabel(meta);
      }
    }
  }, err => console.warn('Live sync (board list) paused:', err));
}
function stopUserSync() { if (userUnsub) { userUnsub(); userUnsub = null; } }

/* Belt and braces: when a tab that's been in the background comes back, ask
   the server directly instead of trusting what it had — in case the browser
   put the tab to sleep and the live connection hasn't caught up yet. */
let lastServerCheck = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !currentUser || !currentBoardId) return;
  // At most once every 5 minutes: each check is one Firebase "read", and
  // flipping between tabs shouldn't use up the free daily allowance.
  if (Date.now() - lastServerCheck < 5 * 60 * 1000) return;
  lastServerCheck = Date.now();
  const id = currentBoardId;
  try {
    const snap = await getDocFromServer(boardDocRef(id));
    handleBoardSnap(id, snap);
  } catch (_) { /* offline — the live listener will catch up when we're back online */ }
});

// ── Undo + Redo ───────────────────────────────────────────
/* undo.js does the remembering; this part connects it to the page. Every
   board save goes through saveBoardField(), which reports here. */
const undoHistory = new UndoHistory(20);
let undoRunning = false;
let undoCloseTimer = null;

function noteUndoable(field) {
  const before = undoHistory.base.canvasImages || [];
  if (!undoHistory.record(field, currentBoardValue(field))) return;
  // Saves made in the same moment (deleting a column saves 3 lists) are one change
  clearTimeout(undoCloseTimer);
  undoCloseTimer = setTimeout(() => undoHistory.close(), 0);
  if (field === 'canvasImages') trackPictures(before, canvasImages);
  sweepPictures();
  paintUndoButtons();
}
function resetUndo(state) {
  undoHistory.reset(state);
  sweepPictures();
  paintUndoButtons();
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
function paintUndoButtons() {
  document.getElementById('undoGroup').classList.toggle('hidden', !currentBoardId);
  [['undoBtn', 'Undo', undoHistory.canUndo, isMac ? '⌘Z' : 'Ctrl+Z'],
   ['redoBtn', 'Redo', undoHistory.canRedo, isMac ? '⇧⌘Z' : 'Ctrl+Y']].forEach(([id, name, on, keys]) => {
    const btn = document.getElementById(id);
    btn.setAttribute('aria-disabled', !on);      // not "disabled": that would drop the keyboard focus
    btn.title = on ? `${name} (${keys})` : `Nothing to ${name.toLowerCase()}`;
  });
}

const TYPING_BOX = 'textarea, select, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="color"]):not([type="button"])';

async function runUndo(way) {                    // way = 'undo' or 'redo'
  if (undoRunning || !currentUser || !currentBoardId || pointerHeld || touchItemDragging) return;
  undoRunning = true;
  try {
    // Finish typing first, so what was just typed is saved (and is what gets undone)
    const a = document.activeElement;
    if (a && a.matches(TYPING_BOX)) { a.blur(); await new Promise(r => setTimeout(r, 40)); }
    if (!currentBoardId) return;
    flushPendingSync();
    sweepPictures();
    if (way === 'undo' ? !undoHistory.canUndo : !undoHistory.canRedo) return;
    const picturesBefore = undoHistory.base.canvasImages || [];
    const result = undoHistory[way]();
    if (!result) {
      paintUndoButtons();
      await tnAlert({ title: `Can't ${way} that`, message: 'It was changed again on another device, so TaskNest kept the newer version.' });
      return;
    }
    Object.entries(result.lists).forEach(([f, list]) => setBoardValue(f, list));
    cloudSave(boardDocRef(), result.lists, { merge: true });
    if (result.lists.canvasImages) trackPictures(picturesBefore, result.lists.canvasImages);
    sweepPictures();
    showUndone(result);
    paintUndoButtons();
    document.getElementById('undoStatus').textContent = '';
    setTimeout(() => { document.getElementById('undoStatus').textContent = way === 'undo' ? 'Undone' : 'Redone'; }, 50);
  } finally { undoRunning = false; }
}

// Redraws everything, on a tab where the change can be seen.
function showUndone({ lists, diff }) {
  checkAnimUntil = 0;
  setSelection(null);
  selectedConnectionId = null;
  if (lists.subjects) populateSubjectDropdown();
  if (lists.columns)  populateColumnDropdowns();

  // Events live on the Calendar and Plan. Tasks with a date show everywhere
  // (unless they were only dragged around). The rest is only on the Board.
  const touched  = d => [...d.gone, ...d.came].map(x => x.item);
  const onlyMove = c => c.leaves.every(l => ['floated', 'floatX', 'floatY'].includes(l.path[0]));
  const datedTask = !!diff.tasks && (touched(diff.tasks).some(t => t.due) || diff.tasks.changed.some(c =>
    !onlyMove(c) && (c.leaves.some(l => l.path[0] === 'due') || lists.tasks.find(t => t.id === c.id)?.due)));
  let view = activeView;
  if (activeView === 'board') { if (diff.events && Object.keys(diff).length === 1) view = 'calendar'; }
  else if (!diff.events && !datedTask) view = 'board';

  if (view === 'calendar' && diff.events) {      // turn to the month or week the event is in
    const ids   = diff.events.changed.map(c => c.id);
    const dates = [...touched(diff.events), ...lists.events.filter(e => ids.includes(e.id))].map(e => e.date).filter(Boolean).sort();
    const visible = d => calView === 'monthly'
      ? d.slice(0, 7) === fmtDate(calDate).slice(0, 7)
      : fmtDate(weekStart(new Date(d + 'T00:00:00'))) === fmtDate(weekStart(calDate));
    if (dates.length && !dates.some(visible)) calDate = new Date(dates[0] + 'T00:00:00');
  }
  if (view !== activeView) { if (view === 'calendar') renderBoard(); showView(view); return; }
  renderBoard();
  if (activeView === 'calendar') {
    renderCalendar();
    if (selectedDay && !document.getElementById('dayDetail').classList.contains('hidden')) showDayDetail(selectedDay);
  }
  if (activeView === 'plan') renderPlan();
}

document.getElementById('undoBtn').addEventListener('click', () => runUndo('undo'));
document.getElementById('redoBtn').addEventListener('click', () => runUndo('redo'));
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || !currentBoardId) return;
  const key = e.key.toLowerCase();
  const way = key === 'z' ? (e.shiftKey ? 'redo' : 'undo') : key === 'y' && !e.shiftKey ? 'redo' : null;
  if (!way) return;
  if (document.activeElement?.matches(TYPING_BOX)) return;      // the browser undoes the typing itself
  if (document.querySelector('.modal-overlay:not(.hidden), .tn-dialog-overlay, .tn-pop')) return;
  e.preventDefault();
  runUndo(way);
});

/* Removed pictures. The picture leaves the board right away, but its file has
   to stay while Undo or Redo could still bring it back. Files that are waiting
   are also listed on the account, so if the tab is closed early the next
   sign-in (on any device) erases them once they are a day old. */
const removedPictures = new Map();               // url → { url, boardId, at }
const HOUR = 60 * 60 * 1000;

function listRemovedPicture(change, entry) {
  if (!currentUser || accountDeleting) return;
  setDoc(userDocRef(), { removedPictures: change(entry) }, { merge: true }).catch(err => console.warn('Picture list not saved:', err));
}
function trackPictures(before, after) {
  const now = new Set(after.map(i => i.url)), was = new Set(before.map(i => i.url));
  before.filter(i => i.url && !now.has(i.url) && !removedPictures.has(i.url)).forEach(i => {
    const entry = { url: i.url, boardId: currentBoardId, at: Date.now() };
    removedPictures.set(i.url, entry);
    listRemovedPicture(arrayUnion, entry);
  });
  after.filter(i => !was.has(i.url) && removedPictures.has(i.url)).forEach(i => {      // it's back
    listRemovedPicture(arrayRemove, removedPictures.get(i.url));
    removedPictures.delete(i.url);
  });
}
function sweepPictures() {
  if (!currentUser || accountDeleting || !removedPictures.size) return;
  // Another device may erase the file after 24 hours, so stop offering it before that
  removedPictures.forEach(p => { if (Date.now() - p.at > 23 * HOUR) undoHistory.forgetPicture(p.url); });
  const needed = undoHistory.pictureUrls();
  removedPictures.forEach(async p => {
    if (needed.has(p.url)) return;
    removedPictures.delete(p.url);
    if (await deleteStoredImage(p.url)) listRemovedPicture(arrayRemove, p);
  });
}
async function eraseOldRemovedPictures(list) {
  for (const p of Array.isArray(list) ? list : []) {
    if (!p?.url || Date.now() - p.at < 24 * HOUR) continue;
    try {
      const snap = await getDoc(boardDocRef(p.boardId));        // never erase one that's on the board
      const used = snap.exists() && (snap.data().canvasImages || []).some(i => i.url === p.url);
      if (used || await deleteStoredImage(p.url)) listRemovedPicture(arrayRemove, p);
    } catch (err) { console.warn('Could not tidy a removed picture:', err); }
  }
}

// ── "A new version is ready" note ─────────────────────────
/* index.html loads app.js?v=landingNN, and we bump that tag on every release.
   So: fetch a fresh copy of index.html and compare its tag with the one this
   tab is running. Different → a newer TaskNest is live; offer a refresh.
   Checked when the tab comes back into view and every 15 minutes. */
const RUNNING_VERSION = new URL(import.meta.url).searchParams.get('v');
let updateNoticeSnoozed = false;
async function checkForNewVersion() {
  if (!RUNNING_VERSION || updateNoticeSnoozed || document.visibilityState !== 'visible') return;
  try {
    const res  = await fetch('/?check=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const live = (await res.text()).match(/app\.js\?v=([\w.-]+)/)?.[1];
    if (live && live !== RUNNING_VERSION) document.getElementById('updateNotice').classList.remove('hidden');
  } catch (_) { /* offline — try again later */ }
}
document.getElementById('updateNoticeOk').addEventListener('click', () => location.reload());
document.getElementById('updateNoticeLater').addEventListener('click', () => {
  document.getElementById('updateNotice').classList.add('hidden');
  updateNoticeSnoozed = true;                                   // ask again in an hour
  setTimeout(() => { updateNoticeSnoozed = false; }, 60 * 60 * 1000);
});
document.addEventListener('visibilitychange', checkForNewVersion);
setInterval(checkForNewVersion, 15 * 60 * 1000);

// ── Leave board → go back to home screen ─────────────────
function leaveBoard() {
  // Exit connect mode cleanly
  if (connectMode) exitConnectMode();

  /* Seed this board's card count from the copy we already have in memory, so
     pressing "Boards" shows the right number straight away instead of waiting
     on a round trip (the background refresh still runs and confirms it). */
  if (currentBoardId) boardStats.set(currentBoardId, statsFromTasks(tasks));

  stopBoardSync();
  currentBoardId = null;
  resetUndo({});

  // Reset board-level state
  columns  = DEFAULT_COLUMNS.map(c => ({ ...c }));
  subjects = DEFAULT_SUBJECTS.map(s => ({ ...s }));
  tasks = []; events = []; stickyNotes = []; connections = [];
  canvasTables = []; canvasImages = [];
  connectMode = false; connectSource = null; selectedConnectionId = null;

  // Hide board UI elements
  document.getElementById('boardView').classList.add('hidden');
  document.getElementById('calendarView').classList.add('hidden');
  document.getElementById('planView').classList.add('hidden');
  document.getElementById('leaveBoardBtn').classList.add('hidden');
  document.getElementById('viewNav').classList.add('hidden');
  document.getElementById('statusLine').classList.add('hidden');
  document.getElementById('currentBoardName').classList.add('hidden');

  showHomeScreen();
}

// ── Board stats on the home cards ─────────────────────────
/* Each board's tasks live in its own Firestore doc, so the home screen has to
   go and fetch them. Two decisions worth knowing:

   1. Cards render immediately and the counts drop in when they arrive. A slow
      connection delays a line of small text, never the whole screen.
   2. We cache the open tasks' DUE DATES, not a finished count. The label is
      worked out from today's date every time it's painted, so "2 overdue"
      is still right tomorrow morning without anyone reopening the board — a
      stored count would quietly rot, which is the one thing a deadline app
      must not do. */
const boardStats = new Map();       // boardId → { total, open, due: [dateStr] }

function statsFromTasks(list) {
  const all  = list || [];
  const open = all.filter(t => !t.done);
  return { total: all.length, open: open.length, due: open.filter(t => t.due).map(t => t.due) };
}

function boardStatLabel(s) {
  if (!s) return null;                                   // not fetched yet
  if (s.total === 0) return { text: 'Empty board',        cls: 'quiet' };
  const overdue = s.due.filter(d => daysUntil(d) <  0).length;
  const today   = s.due.filter(d => daysUntil(d) === 0).length;
  const week    = s.due.filter(d => { const n = daysUntil(d); return n > 0 && n <= 7; }).length;
  if (overdue) return { text: `${overdue} overdue`,       cls: 'overdue' };
  if (today)   return { text: `${today} due today`,       cls: 'soon' };
  if (week)    return { text: `${week} due this week`,    cls: '' };
  if (s.open)  return { text: `${s.open} to do`,          cls: '' };
  return { text: 'All caught up',                       cls: 'clear' };
}

function paintBoardStats() {
  document.querySelectorAll('.home-board-card').forEach(card => {
    const el = card.querySelector('.home-board-stat');
    if (!el) return;
    const label = boardStatLabel(boardStats.get(card.dataset.boardId));
    el.textContent = label ? label.text : '';
    el.className   = 'home-board-stat' + (label && label.cls ? ' ' + label.cls : '');
  });
}

async function refreshBoardStats() {
  const ids = boardsMeta.map(b => b.id);
  await Promise.all(ids.map(async id => {
    try {
      const snap = await getDoc(boardDocRef(id));
      boardStats.set(id, statsFromTasks(snap.exists() ? snap.data().tasks : []));
    } catch (_) {
      /* Offline or a permissions hiccup — leave whatever we had. The line just
         stays blank rather than showing a wrong number. */
    }
  }));
  paintBoardStats();
}

// ── Home screen ───────────────────────────────────────────
function showHomeScreen() {
  const homeViewEl = document.getElementById('homeView');
  homeViewEl.classList.remove('hidden');
  playEntrance(homeViewEl, 'home-entering', 380);   // home screen eases back in
  renderHomeGreeting();
  renderHomeScreen();
  midnightRelayout();      // no cat on the boards picker
}

function renderHomeScreen() {
  const grid = document.getElementById('homeBoardsGrid');
  if (!grid) return;
  grid.innerHTML = '';

  boardsMeta.forEach(board => {
    const card = document.createElement('div');
    card.className = 'home-board-card';
    card.dataset.boardId = board.id;
    // A colour is optional — without one the card keeps its plain surface.
    if (board.color) {
      card.classList.add('tinted');
      card.style.setProperty('--board-color', board.color);
    }
    card.innerHTML = `
      <div class="home-board-actions">
        <button class="home-board-action-btn home-board-edit" title="Edit board" aria-label="Edit board" data-board-id="${board.id}">${tnIcon('edit')}</button>
        <button class="home-board-action-btn home-board-delete" title="Delete board" aria-label="Delete board" data-board-id="${board.id}">${tnIcon('trash')}</button>
      </div>
      <div class="home-board-emoji${boardEmoji(board) ? '' : ' is-icon'}">${boardEmoji(board) ? escHtml(boardEmoji(board)) : tnIcon('board', 40)}</div>
      <div class="home-board-name">${escHtml(board.name)}</div>
      <div class="home-board-stat"></div>
    `;

    // Open on click (not on action buttons)
    card.addEventListener('click', e => {
      if (e.target.closest('.home-board-action-btn')) return;
      openBoard(board.id);
    });

    // Edit — name, icon and colour, in one small panel
    card.querySelector('.home-board-edit').addEventListener('click', e => {
      e.stopPropagation();
      openBoardEdit(board.id);
    });

    // Delete
    card.querySelector('.home-board-delete').addEventListener('click', async e => {
      e.stopPropagation();
      if (boardsMeta.length === 1) {
        tnAlert({ title: "You can't delete your only board", message: 'Make a new board first, then you can delete this one.' });
        return;
      }
      if (!await tnConfirm({ title: `Delete "${boardLabel(board)}"?`, message: 'Everything on this board will be gone forever.', confirmText: 'Delete board', danger: true })) return;
      boardsMeta = boardsMeta.filter(b => b.id !== board.id);
      // its pictures live in Storage, separately from the board — delete those too
      try {
        const snap = await getDoc(boardDocRef(board.id));
        const imgs = snap.exists() ? (snap.data().canvasImages || []) : [];
        await Promise.all(imgs.map(i => deleteStoredImage(i.url)));
      } catch (_) {}
      try { await deleteDoc(boardDocRef(board.id)); } catch(_) {}
      await saveBoardsMeta();
      renderHomeScreen();
    });

    grid.appendChild(card);
  });

  paintBoardStats();      // anything already cached shows instantly…
  refreshBoardStats();    // …and the rest fills in when it lands
}

/* The greeting above "My Boards". Repainted on every visit so it's right if
   the app has been left open past midnight. */
function renderHomeGreeting() {
  const el = document.getElementById('homeGreeting');
  if (!el) return;
  const g = greetingLine();
  // The emoji goes in its own span — most emoji glyphs carry almost no right
  // side-bearing, so a plain space renders too tight against the text.
  el.innerHTML = `<span class="home-greeting-emoji">${tnIcon(g.emoji, 22)}</span>${escHtml(g.text)}`;
}

async function createNewBoard() {
  // Ask for the name first, so Cancel doesn't leave an empty "New Board" behind
  const name = await tnPrompt({ title: 'Name your new board', label: 'Board name', value: 'New Board', confirmText: 'Create', maxLength: 60 });
  if (!name) return;
  const boardId = genId();
  const meta = { id: boardId, name, emoji: '', createdAt: Date.now() };
  boardsMeta.push(meta);
  await saveBoardsMeta();
  await openBoard(boardId);
}

// ── Edit Board panel (the ✏️ on a board card) ─────────────
let editingBoardId  = null;
let editingBoardHex = '';

function renderBoardColorRow() {
  const row = document.getElementById('boardColorRow');
  if (!row) return;
  row.innerHTML = BOARD_COLORS.map(c => `
    <button type="button" class="board-color-swatch${c.hex === editingBoardHex ? ' active' : ''}${c.hex ? '' : ' none'}"
            style="${c.hex ? `--swatch:${c.hex}` : ''}" data-hex="${c.hex}"
            title="${c.label}" aria-label="${c.label}"></button>`).join('');
}

function openBoardEdit(boardId) {
  const board = boardsMeta.find(b => b.id === boardId);
  if (!board) return;
  editingBoardId  = boardId;
  editingBoardHex = board.color || '';
  document.getElementById('boardEditName').value  = board.name  || '';
  document.getElementById('boardEditEmoji').value = boardEmoji(board);
  renderBoardColorRow();
  document.getElementById('boardEditOverlay').classList.remove('hidden');
  document.getElementById('boardEditName').focus();
}

function closeBoardEdit() {
  document.getElementById('boardEditOverlay').classList.add('hidden');
  editingBoardId = null;
}

document.getElementById('boardColorRow')?.addEventListener('click', e => {
  const sw = e.target.closest('.board-color-swatch');
  if (!sw) return;
  editingBoardHex = sw.dataset.hex || '';
  renderBoardColorRow();
});

document.getElementById('boardEditForm')?.addEventListener('submit', async e => {
  e.preventDefault();
  const board = boardsMeta.find(b => b.id === editingBoardId);
  if (!board) return closeBoardEdit();

  const name = document.getElementById('boardEditName').value.trim();
  if (!name) return;                                   // the field is required anyway
  board.name  = name;
  board.emoji = document.getElementById('boardEditEmoji').value.trim();   // empty = no emoji
  board.emojiChosen = !!board.emoji;
  // Empty string means "no colour" — drop the key rather than storing "".
  if (editingBoardHex) board.color = editingBoardHex; else delete board.color;

  closeBoardEdit();
  renderHomeScreen();
  await saveBoardsMeta();

  // The header shows the name too, if this board happens to be open.
  const nameEl = document.getElementById('currentBoardName');
  if (nameEl && currentBoardId === board.id) nameEl.textContent = boardLabel(board);
});

document.getElementById('closeBoardEdit')?.addEventListener('click', closeBoardEdit);
document.getElementById('cancelBoardEdit')?.addEventListener('click', closeBoardEdit);
document.getElementById('boardEditOverlay')?.addEventListener('click', e => {
  if (e.target === document.getElementById('boardEditOverlay')) closeBoardEdit();
});

// ── Sign-out button ───────────────────────────────────────
document.getElementById('signOutBtn').addEventListener('click', () => signOut(auth));

// ── Leave Board button ────────────────────────────────────
document.getElementById('leaveBoardBtn')?.addEventListener('click', () => leaveBoard());
// Clicking the TaskNest logo goes back to My Boards (like most sites' logos go "home")
document.getElementById('logoHomeBtn')?.addEventListener('click', () => { if (currentBoardId) leaveBoard(); });

// ── New Board button (on home screen) ────────────────────
document.getElementById('btnNewBoard')?.addEventListener('click', () => createNewBoard());

// ── Login screen logic ────────────────────────────────────
const loginOverlay  = document.getElementById('loginOverlay');
const mainApp       = document.getElementById('mainApp');
const loginError    = document.getElementById('loginError');
const loginEmailSec = document.getElementById('loginEmailSection');
const welcomeScreen = document.getElementById('welcomeScreen');
const loginCard     = document.querySelector('.login-card');
const googleProvider = new GoogleAuthProvider();

// Play a one-shot entrance animation on an element, then clean the class up
function playEntrance(el, animClass, duration) {
  if (!el) return;
  el.classList.remove(animClass);
  // force reflow so the animation restarts even if the class was just removed
  void el.offsetWidth;
  el.classList.add(animClass);
  setTimeout(() => el.classList.remove(animClass), duration);
}

// Midnight lives on her ledge above BOTH cards, so she carries straight over
// from the welcome screen to the sign-in card without skipping a beat. No
// picker here — that lives in Settings; this scene just follows the choice.
// The page tints itself to match whatever her window is showing.
// Her room is only built if it's switched on — a user who turns it off never
// pays for drawing it. Toggling later takes effect straight away.
function applyMidnightVisibility() {
  const on = midnightOn();
  loginOverlay.classList.toggle('no-midnight', !on);
  if (on) {
    mountMidnight(document.getElementById('midnightScene'), {
      mode: 'full',                   // her room IS the page, not a picture on it
      onPhase: p => { loginOverlay.dataset.phase = p; }
    });                               // no-ops if it's already built
    // and a second, boxed copy of her for the entry page's "Meet Midnight"
    mountMidnight(document.getElementById('landingMidnightScene'), {});
  }
}
applyMidnightVisibility();

/* ══ Midnight roaming the app ═══════════════════════════════
   Inside the app she isn't a background — she's a cat on the page, walking
   the empty parts of it and going around whatever you're reading.

   What counts as "solid" is chosen per view, on purpose. On the board the
   columns ARE the content, so she goes round them. On the calendar the panel
   is just a container that fills the whole window — treat that as solid and
   she'd have nowhere at all to stand — so instead only the days that actually
   have homework in them are walls, and she pads across the empty ones. */
const ROAM_VIEWS = ['board', 'calendar', 'plan'];
let midnightRoamer = null;

// always solid, on every view: the app's own furniture
const ROAM_ALWAYS = '.header, .status-line, .canvas-controls';

function roamObstacles() {
  const rects = [];
  const push = el => { if (el) { const r = el.getBoundingClientRect();
                                 if (r.width > 0 && r.height > 0) rects.push(r); } };
  document.querySelectorAll(ROAM_ALWAYS).forEach(push);

  if (activeView === 'board') {
    document.querySelectorAll(
      '#boardView .board-column, #boardView .sticky-note, #boardView .canvas-table,' +
      '#boardView .canvas-image, #boardView .board-empty-state').forEach(push);

  } else if (activeView === 'calendar') {
    // the frame around the grid, but NOT the big panel itself
    document.querySelectorAll(
      '#calendarView .cal-top, #calendarView .cal-weekdays,' +
      '#calendarView .cal-sidebar').forEach(push);
    // …and only the days with something on them. Collected via the markers
    // themselves rather than :has(), which is newer than this app supports.
    const busy = new Set();
    document.querySelectorAll('#calendarView .day-chip, #calendarView .day-dot')
      .forEach(el => { const d = el.closest('.cal-day'); if (d) busy.add(d); });
    busy.forEach(push);

  } else if (activeView === 'plan') {
    document.querySelectorAll(
      '#planView .plan-top, #planView .priority-card, #planView .plan-empty').forEach(push);
  }
  return rects;
}

/* How her homework is going, which tips her mood (but never nags). */
function roamMood() {
  const withDue    = tasks.filter(t => t.due);
  const incomplete = withDue.filter(t => !t.done);
  if (tasks.length && !incomplete.length) return 'alldone';
  if (incomplete.filter(t => daysUntil(t.due) < 0).length >= 4) return 'busy';
  return 'normal';
}

// Paused: Midnight stays out of the boards until we've decided how she should
// live in there. Flip to true (and un-hide the Settings switch) to bring her back.
const MIDNIGHT_ROAM_READY = false;

function applyMidnightRoam() {
  const signedIn = !mainApp.classList.contains('hidden');
  const wanted   = MIDNIGHT_ROAM_READY && midnightOn() && midnightRoamOn();

  // switched off, or signed out — take her down completely and stop her timers
  if (!wanted || !signedIn) {
    if (midnightRoamer) { midnightRoamer.stop(); midnightRoamer.stage.remove();
                          delete document.body.dataset.midnightRoam; midnightRoamer = null; }
    return;
  }
  if (!midnightRoamer) {
    midnightRoamer = mountMidnightRoam(document.body, {
      getObstacles: roamObstacles,
      size: 60                       // her sign-in pace is tied to this width
    });
  }
  if (!midnightRoamer) return;

  /* Ask the page what's actually on screen rather than trusting activeView:
     showHomeScreen() un-hides the boards picker WITHOUT changing activeView,
     so going by activeView alone would let her wander the home screen — which
     is the one place inside the app we agreed to keep cat-free. Hide rather
     than tear down, so hopping between views doesn't rebuild her every time. */
  const viewEl = document.getElementById(activeView + 'View');
  const homeUp = !document.getElementById('homeView').classList.contains('hidden');
  const show = ROAM_VIEWS.includes(activeView) && !homeUp
            && viewEl && !viewEl.classList.contains('hidden');
  midnightRoamer.stage.style.display = show ? '' : 'none';
  if (show) { midnightRoamer.setMood(roamMood()); midnightRoamer.rebuild(); }
}

/* The page moves under her constantly — view switches, re-renders, panning and
   zooming the board canvas, resizing the window. Re-read the layout after it
   settles rather than on every single event. */
let roamSettle = 0;
function midnightRelayout() {
  clearTimeout(roamSettle);
  roamSettle = setTimeout(applyMidnightRoam, 180);
}
addEventListener('resize', midnightRelayout);
addEventListener('scroll', midnightRelayout, true);

/* she notices you ticking something off */
function midnightNoticedTick() {
  if (midnightRoamer) { midnightRoamer.setMood(roamMood()); midnightRoamer.perkUp(); }
}

// ── Midnight's preferences follow the account ──
// localStorage stays the working copy (the sign-in screen has to draw her
// before anyone is signed in); Firestore is the copy that travels between
// devices. loadUserData() pulls it back down on sign-in.
let midnightRestoring = false;
onMidnightChange(() => {
  applyMidnightVisibility();
  applyMidnightRoam();
  if (midnightRestoring || !currentUser) return;   // don't echo the restore straight back
  cloudSave(userDocRef(), { midnight: midnightPrefs() }, { merge: true });
});
function restoreMidnightPrefs(prefs) {
  midnightRestoring = true;
  try { midnightAdopt(prefs); } finally { midnightRestoring = false; }
  applyMidnightVisibility();
}

// ── Midnight's window panel (Settings → "Choose her window…") ──
// Built on first open, so a user who never looks doesn't pay for it.
const midnightOverlay = document.getElementById('midnightOverlay');
function openMidnightPanel() {
  midnightOverlay.classList.remove('hidden');
  mountMidnight(document.getElementById('midnightSettingsScene'), { picker: true });
  const box = document.getElementById('midnightEnabled');
  box.checked = midnightOn();
  document.getElementById('midnightRoam').checked = midnightRoamOn();
  midnightOverlay.classList.toggle('midnight-off', !box.checked);
}
document.getElementById('midnightEnabled').addEventListener('change', e => {
  setMidnightOn(e.target.checked);          // applyMidnightVisibility runs via the watcher
  midnightOverlay.classList.toggle('midnight-off', !e.target.checked);
});
document.getElementById('midnightRoam').addEventListener('change', e => {
  setMidnightRoamOn(e.target.checked);       // applyMidnightRoam runs via the watcher
});
function closeMidnightPanel() { midnightOverlay.classList.add('hidden'); }
document.getElementById('openMidnightSettings').addEventListener('click', openMidnightPanel);
document.getElementById('closeMidnight').addEventListener('click', closeMidnightPanel);
document.getElementById('doneMidnight').addEventListener('click', closeMidnightPanel);
midnightOverlay.addEventListener('click', e => {
  if (e.target === midnightOverlay) closeMidnightPanel();
});

// Sign in ↔ Create account. Used by the toggle under the email form and by
// the entry page's "Create your free account" buttons.
function setLoginMode(mode) {
  const isSignUp = mode === 'signup';
  const btn = document.getElementById('loginModeToggle');
  btn.dataset.mode = isSignUp ? 'signup' : 'signin';
  btn.textContent  = isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Create one";
  document.getElementById('loginSubmitBtn').textContent = isSignUp ? 'Create Account' : 'Sign In';
  // lets password managers offer to make up a strong new password
  document.getElementById('loginPassword').autocomplete = isSignUp ? 'new-password' : 'current-password';
  updatePwMeter();
  document.getElementById('signupChecks').classList.toggle('hidden', !isSignUp);
  document.querySelector('.login-subtitle').textContent = isSignUp
    ? 'Create your free account to save your tasks across all your devices.'
    : 'Sign in to save your tasks across all your devices.';
  clearLoginError();
}

// ── Password strength meter (only when creating an account) ──
// Length matters most (that's what security experts recommend now), with a
// bonus for mixing letters, numbers and symbols, and a veto for passwords
// everyone guesses first.
const COMMON_PASSWORDS = ['password', '12345678', '123456789', '1234567890', 'qwertyui',
  'qwerty123', 'iloveyou', 'password1', 'abc12345', '11111111', 'tasknest', 'homework'];
function passwordStrength(pw) {
  if (pw.length < 8) return { level: 0, text: `At least 8 characters (${pw.length}/8)` };
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter(r => r.test(pw)).length;
  const lower = pw.toLowerCase();
  if (COMMON_PASSWORDS.some(c => lower.includes(c)) || /^(.)\1+$/.test(pw))
    return { level: 1, text: 'Weak: that one is too easy to guess' };
  if (pw.length >= 14 || (pw.length >= 11 && kinds >= 3)) return { level: 3, text: 'Strong' };
  if (pw.length >= 10 || kinds >= 3) return { level: 2, text: 'Okay. A little longer makes it strong' };
  return { level: 1, text: 'Weak. Try making it longer' };
}
const pwInput = document.getElementById('loginPassword');
const pwMeter = document.getElementById('pwMeter');
function updatePwMeter() {
  const isSignUp = document.getElementById('loginModeToggle').dataset.mode === 'signup';
  pwMeter.classList.toggle('hidden', !isSignUp);
  if (!isSignUp) return;
  const { level, text } = passwordStrength(pwInput.value);
  pwMeter.dataset.level = level;
  pwMeter.querySelector('.pw-meter-text').textContent = text;
}
pwInput.addEventListener('input', updatePwMeter);

// ── Change password (Settings → Password) ──
// Firebase wants proof it's really you before it changes a password, so we
// check the current password first ("re-authenticate"), then save the new one.
// Google sign-in accounts have no TaskNest password, so they just get a note.
const pwOverlay   = document.getElementById('passwordOverlay');
const pwForm      = document.getElementById('pwChangeForm');
const pwNewInput  = document.getElementById('pwNew');
const pwChangeMsg = document.getElementById('pwChangeMsg');
const hasPassword = () => !!currentUser?.providerData.some(p => p.providerId === 'password');

function showPwChangeMsg(text, ok) {
  pwChangeMsg.textContent = text;
  pwChangeMsg.classList.toggle('ok', !!ok);
  pwChangeMsg.classList.remove('hidden');
}
function updatePwChangeMeter() {
  const meter = document.getElementById('pwChangeMeter');
  const { level, text } = passwordStrength(pwNewInput.value);
  meter.dataset.level = level;
  meter.querySelector('.pw-meter-text').textContent = text;
}
function openPasswordSettings() {
  pwForm.reset();
  pwChangeMsg.classList.add('hidden');
  document.getElementById('pwChangeUser').value = currentUser?.email || '';
  document.getElementById('pwGoogleNote').classList.toggle('hidden', hasPassword());
  pwForm.classList.toggle('hidden', !hasPassword());
  updatePwChangeMeter();
  pwOverlay.classList.remove('hidden');
  if (hasPassword()) document.getElementById('pwCurrent').focus();
}
function closePasswordSettings() {
  pwForm.reset();                                   // never leave passwords sitting in the page
  pwOverlay.classList.add('hidden');
}
pwNewInput.addEventListener('input', updatePwChangeMeter);
document.getElementById('openPasswordSettings').addEventListener('click', openPasswordSettings);
document.getElementById('closePassword').addEventListener('click', closePasswordSettings);
document.getElementById('cancelPassword').addEventListener('click', closePasswordSettings);
pwOverlay.addEventListener('click', e => { if (e.target === pwOverlay) closePasswordSettings(); });

pwForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (!currentUser || !hasPassword()) return;
  const current = document.getElementById('pwCurrent').value;
  const next    = pwNewInput.value;
  const again   = document.getElementById('pwConfirm').value;
  if (!current)                 return showPwChangeMsg('Type your current password first.');
  if (next.length < 8)          return showPwChangeMsg('Your new password needs at least 8 characters.');
  if (next !== again)           return showPwChangeMsg("The two new passwords don't match. Try typing them again.");
  if (next === current)         return showPwChangeMsg("That's the same as your current password. Pick a new one.");
  if (passwordStrength(next).level < 2)
    return showPwChangeMsg('That password is a bit weak. Try making it longer.');

  const btn = document.getElementById('savePassword');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    await reauthenticateWithCredential(currentUser,
      EmailAuthProvider.credential(currentUser.email, current));
    await updatePassword(currentUser, next);
    pwForm.reset();
    updatePwChangeMeter();
    showPwChangeMsg('Password changed! Use your new one next time you sign in.', true);
  } catch (err) {
    const msgs = {
      'auth/wrong-password':     "Your current password isn't right. Try again.",
      'auth/invalid-credential': "Your current password isn't right. Try again.",
      'auth/too-many-requests':  'Too many tries. Wait a few minutes, then try again.',
      'auth/weak-password':      'Your new password needs at least 8 characters.',
      'auth/network-request-failed': "Couldn't reach TaskNest. Check your internet and try again.",
    };
    showPwChangeMsg(msgs[err.code] || 'Something went wrong. Your password was not changed.');
  } finally {
    btn.disabled = false; btn.textContent = 'Change password';
  }
});

// the backup plan: forgot the current one? email a reset link instead
document.getElementById('pwSendReset').addEventListener('click', async () => {
  if (!currentUser?.email) return;
  try {
    await sendPasswordResetEmail(auth, currentUser.email);
    showPwChangeMsg(`✅ Reset link sent to ${currentUser.email}. Check your inbox (and spam).`, true);
  } catch (e) {
    showPwChangeMsg(e.code === 'auth/too-many-requests'
      ? 'Too many tries. Wait a few minutes, then try again.'
      : 'Could not send the reset email. Try again in a moment.');
  }
});

// ── Your account: Download my data + Delete my account (Settings) ──
// Everything a person has lives in three places: their user doc
// (users/{uid}: board list, settings, notices), one doc per board
// (users/{uid}/boards/{id}: tasks, events, notes…) and their pictures in
// Storage (users/{uid}/boards/{id}/…). Both features read all three.
const myBoardsCol = () => collection(db, 'users', currentUser.uid, 'boards');

// Firestore dates become readable text like "2026-12-13T18:00:00.000Z".
function exportReplacer(key, value) {
  const raw = this[key];
  if (raw && typeof raw.toDate === 'function') return raw.toDate().toISOString();
  return value;
}

async function downloadMyData(msgEl) {
  if (!currentUser) return;
  const show = (text) => { if (msgEl) { msgEl.textContent = text; msgEl.classList.remove('hidden'); } };
  show('Getting your data ready…');
  try {
    const [userSnap, boardsSnap] = await withTimeout(
      Promise.all([getDoc(userDocRef()), getDocs(myBoardsCol())]), 20000);
    const data = {
      about: 'Everything TaskNest has saved for your account. Pictures are included as links.',
      exportedAt: new Date().toISOString(),
      account: {
        email:      currentUser.email,
        name:       currentUser.displayName || null,
        created:    currentUser.metadata?.creationTime || null,
        signInWith: currentUser.providerData.map(p => p.providerId === 'password' ? 'email and password' : p.providerId),
      },
      profileAndSettings: userSnap.exists() ? userSnap.data() : {},
      boards: boardsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    };
    const blob = new Blob([JSON.stringify(data, exportReplacer, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tasknest-data-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    show(`Downloaded ${a.download}. It's a text file you can open with any text editor.`);
  } catch (err) {
    console.error('Download my data failed:', err);
    show("Couldn't get your data. Check your internet and try again.");
  }
}
document.getElementById('downloadMyData').addEventListener('click', () =>
  downloadMyData(document.getElementById('downloadDataMsg')));

// Pictures: delete every file in the person's Storage folder. listAll finds
// leftovers too; if listing isn't allowed we still delete the pictures the
// boards point to.
async function deleteAllMyPictures(boardDocs) {
  const urls = boardDocs.flatMap(d => (d.data().canvasImages || []).map(i => i.url));
  await Promise.all(urls.map(deleteStoredImage));
  async function sweep(folder) {
    const res = await listAll(folder);
    await Promise.all(res.items.map(item => deleteObject(item).catch(() => {})));
    await Promise.all(res.prefixes.map(sweep));
  }
  try { await sweep(storageRef(storage, `users/${currentUser.uid}`)); }
  catch (err) { console.warn('Could not list picture folder:', err.code || err); }
}

const delOverlay = document.getElementById('deleteAccountOverlay');
const delForm    = document.getElementById('deleteAccountForm');
const delWord    = document.getElementById('deleteConfirmWord');
const delBtn     = document.getElementById('confirmDeleteAccount');
const delMsg     = document.getElementById('deleteAccountMsg');
function showDelMsg(text, ok) {
  delMsg.textContent = text;
  delMsg.classList.toggle('ok', !!ok);
  delMsg.classList.remove('hidden');
}
function openDeleteAccount() {
  delForm.reset();
  delMsg.classList.add('hidden');
  delBtn.disabled = true;
  document.getElementById('deleteAccountUser').value = currentUser?.email || '';
  document.getElementById('deletePasswordGroup').classList.toggle('hidden', !hasPassword());
  document.getElementById('deleteGoogleNote').classList.toggle('hidden', hasPassword());
  delOverlay.classList.remove('hidden');
  (hasPassword() ? document.getElementById('deletePassword') : delWord).focus();
}
function closeDeleteAccount() {
  if (delBtn.textContent === 'Deleting…') return;   // don't close halfway through
  delForm.reset();                                   // never leave a password in the page
  delOverlay.classList.add('hidden');
}
delWord.addEventListener('input', () => { delBtn.disabled = delWord.value.trim().toUpperCase() !== 'DELETE'; });
document.getElementById('openDeleteAccount').addEventListener('click', openDeleteAccount);
document.getElementById('closeDeleteAccount').addEventListener('click', closeDeleteAccount);
document.getElementById('cancelDeleteAccount').addEventListener('click', closeDeleteAccount);
document.getElementById('deleteDownloadFirst').addEventListener('click', () => downloadMyData(delMsg));
delOverlay.addEventListener('click', e => { if (e.target === delOverlay) closeDeleteAccount(); });

delForm.addEventListener('submit', async e => {
  e.preventDefault();
  if (!currentUser || delWord.value.trim().toUpperCase() !== 'DELETE') return;
  const user     = currentUser;
  const password = document.getElementById('deletePassword').value;
  if (hasPassword() && !password) return showDelMsg('Type your password first.');

  delBtn.disabled = true; delBtn.textContent = 'Deleting…';
  // Step 1: prove it's really you. Nothing is deleted if this fails.
  try {
    if (hasPassword()) {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
    } else {
      await reauthenticateWithPopup(user, new GoogleAuthProvider());
    }
  } catch (err) {
    const msgs = {
      'auth/wrong-password':         "That password isn't right. Nothing was deleted.",
      'auth/invalid-credential':     "That password isn't right. Nothing was deleted.",
      'auth/too-many-requests':      'Too many tries. Wait a few minutes, then try again.',
      'auth/popup-closed-by-user':   'The Google sign-in window was closed. Nothing was deleted.',
      'auth/popup-blocked':          'Your browser blocked the Google sign-in window. Allow pop-ups for TaskNest, then try again.',
      'auth/user-mismatch':          'That was a different Google account. Sign in with the one you use for TaskNest.',
      'auth/network-request-failed': "Couldn't reach TaskNest. Check your internet. Nothing was deleted.",
    };
    showDelMsg(msgs[err.code] || 'Something went wrong. Nothing was deleted.');
    delBtn.textContent = 'Delete my account'; delBtn.disabled = false;
    return;
  }

  // Step 2: stop saving and syncing, then delete pictures, boards, the user
  // doc, and last of all the sign-in account itself.
  accountDeleting = true;
  stopBoardSync();
  stopUserSync();
  try {
    const boardsSnap = await getDocs(myBoardsCol());
    await deleteAllMyPictures(boardsSnap.docs);
    await Promise.all(boardsSnap.docs.map(d => deleteDoc(d.ref)));
    await deleteDoc(userDocRef());
    await deleteUser(user);     // signs them out; the sign-in screen comes back
  } catch (err) {
    console.error('Delete account failed:', err);
    showDelMsg('Something went wrong partway through. Reload the page and try again, or email tasknesthelpdesk@gmail.com and we’ll finish it for you.');
    delBtn.textContent = 'Delete my account';
    return;   // accountDeleting stays on so nothing gets saved back
  }

  // Step 3: forget this account on this device too.
  ['hw-tasks', 'hw-subjects', 'hw-columns', 'hw-events', 'hw-settings', 'hw-lastSuggest',
   `hw-lastBoard-${user.uid}`].forEach(k => { try { localStorage.removeItem(k); } catch (_) {} });
  delBtn.textContent = 'Delete my account';
  delForm.reset();
  delOverlay.classList.add('hidden');
  document.getElementById('settingsOverlay').classList.add('hidden');
  await tnAlert({ title: 'Your account is deleted', message: 'Your boards, tasks and pictures are gone, and your TaskNest account is closed. Thanks for trying TaskNest.' });
  accountDeleting = false;   // safe now: signed out, nothing left to save
});

// Entry page → smoothly fade into the sign-in card.
// "signup" also opens the email form, ready to create an account.
function openLoginCard(mode) {
  setLoginMode(mode);
  if (mode === 'signup') loginEmailSec.classList.remove('hidden');
  welcomeScreen.classList.add('leaving');       // fade out
  setTimeout(() => {
    welcomeScreen.classList.add('hidden');
    welcomeScreen.classList.remove('leaving');
    loginOverlay.classList.remove('landing-mode');
    loginOverlay.scrollTop = 0;
    loginCard.classList.remove('hidden');
    loginCard.classList.add('entering');        // fade the sign-in card in
    setTimeout(() => loginCard.classList.remove('entering'), 450);
  }, 320);                                       // matches the 0.32s fade-out
}

// …and back again, to the top of the entry page
function showLanding() {
  loginCard.classList.add('hidden');
  loginOverlay.classList.add('landing-mode');
  welcomeScreen.classList.remove('hidden');
  loginOverlay.scrollTop = 0;
}

document.querySelectorAll('[data-open-login]').forEach(btn =>
  btn.addEventListener('click', () => openLoginCard(btn.dataset.openLogin)));
document.getElementById('btnLoginBack').addEventListener('click', showLanding);

// The logo in the entry page's top bar just scrolls back to the top
document.querySelector('.landing-bar-logo').addEventListener('click', e => {
  e.preventDefault();
  loginOverlay.scrollTo({ top: 0, behavior: 'smooth' });
});

// Midnight lying along the top of the "Create your free account" buttons (the
// one at the top of the front page and the one at the bottom). She lounges,
// and every so often curls up for a nap. Only if she's switched on; with
// reduced motion she just sits.
const buttonCatTimers = {};
function perchButtonCat(spotId) {
  const spot = document.getElementById(spotId);
  if (!spot) return;
  clearTimeout(buttonCatTimers[spotId]);
  spot.replaceChildren();
  if (!midnightOn()) return;
  const poses = [poseLounge, poseSleep].map(fn => {
    const svg = buildPoseSvg(fn);
    svg.setAttribute('class', 'button-cat-pose');
    spot.appendChild(svg);
    return svg;
  });
  const show = i => poses.forEach((p, j) => p.classList.toggle('on', i === j));
  show(0);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // mostly lounging, with the odd nap
  const next = () => {
    const i = Math.random() < 0.7 ? 0 : 1;
    show(i);
    buttonCatTimers[spotId] = setTimeout(next, i === 1 ? 9000 : 5000 + Math.random() * 4000);
  };
  buttonCatTimers[spotId] = setTimeout(next, 5000 + Math.random() * 3000);
}
function applyButtonCat() {
  perchButtonCat('buttonCat');
  perchButtonCat('ctaCat');
}
applyButtonCat();
onMidnightChange(applyButtonCat);

// Loading skeleton: "page" while we wait to hear who you are, "board" while a
// signed-in person's boards load. Call doneBooting() once there's a real screen.
function doneBooting() { document.body.classList.remove('booting'); }

function showLoginError(msg) {
  loginError.textContent = msg;
  loginError.classList.remove('hidden');
}
function clearLoginError() { loginError.classList.add('hidden'); }

document.getElementById('btnGoogleSignIn').addEventListener('click', async () => {
  clearLoginError();
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (e) {
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/popup-closed-by-user') {
      // Safari/mobile blocks popups — fall back to redirect
      await signInWithRedirect(auth, googleProvider);
    } else {
      showLoginError('Google sign-in failed. Try again.');
    }
  }
});

// Handle the redirect result when returning from Google on mobile
getRedirectResult(auth).catch(e => {
  if (e && e.code) showLoginError('Google sign-in failed. Try again.');
});

document.getElementById('btnShowEmail').addEventListener('click', () => {
  loginEmailSec.classList.toggle('hidden');
  clearLoginError();
});

document.getElementById('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  clearLoginError();
  const email    = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const isSignUp = document.getElementById('loginModeToggle').dataset.mode === 'signup';
  if (isSignUp && password.length < 8) {
    showLoginError('Your password needs at least 8 characters.');
    return;
  }
  // the meter has to say at least "Okay" — same rule as Change password
  if (isSignUp && passwordStrength(password).level < 2) {
    showLoginError('That password is too weak. Make it longer, or mix in numbers and symbols, until the meter says "Okay" or "Strong".');
    return;
  }
  if (isSignUp && !document.getElementById('signupAge').checked) {
    showLoginError("Please confirm you're old enough to use TaskNest.");
    return;
  }
  if (isSignUp && !document.getElementById('signupAgree').checked) {
    showLoginError('Please agree to the Terms of Use and Privacy Policy to create an account.');
    return;
  }
  try {
    if (isSignUp) {
      await createUserWithEmailAndPassword(auth, email, password);
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (e) {
    const msgs = {
      'auth/user-not-found':   'No account found with that email.',
      'auth/wrong-password':   'Wrong password. Try again.',
      'auth/email-already-in-use': 'That email is already registered. Sign in instead.',
      'auth/weak-password':    'Your password needs at least 8 characters.',
      'auth/too-many-requests': 'Too many tries. Wait a few minutes, then try again.',
      'auth/invalid-email':    'Please enter a valid email address.',
      'auth/invalid-credential': 'Wrong email or password.',
    };
    showLoginError(msgs[e.code] || 'Something went wrong. Try again.');
  }
});

document.getElementById('btnForgotPassword').addEventListener('click', async () => {
  const email = document.getElementById('loginEmail').value.trim();
  const msg   = document.getElementById('forgotMsg');
  if (!email) { msg.textContent = 'Type your email above first, then click Forgot password.'; msg.classList.remove('hidden'); return; }
  try {
    await sendPasswordResetEmail(auth, email);
    msg.textContent = '✅ Reset email sent! Check your inbox.';
  } catch (e) {
    msg.textContent = 'Could not send reset email. Check the address and try again.';
  }
  msg.classList.remove('hidden');
});

document.getElementById('loginModeToggle').addEventListener('click', e => {
  setLoginMode(e.currentTarget.dataset.mode === 'signup' ? 'signin' : 'signup');
});

// Reject if a promise takes too long, so the UI never hangs forever.
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
  ]);
}

// ── Auth state watcher (runs the whole app) ───────────────
onAuthStateChanged(auth, async user => {
  if (user) {
    currentUser = user;
    document.body.dataset.boot = 'board';   // skeleton turns board-shaped while we load
    try {
      await withTimeout(loadUserData(), 20000);  // loads boardsMeta (migrates if needed)
    } catch (err) {
      // Signed in, but couldn't load data (no connection, blocked, etc.).
      // Without this, the screen would just freeze and look like nothing happened.
      console.error('Failed to load user data after sign-in:', err);
      showLoginError("Signed in, but couldn't load your data. Check your internet connection and try again.");
      await signOut(auth);
      return;
    }
    startUserSync();                    // board list stays up to date across devices
    paintSaveStatus();                  // top-bar save status starts at "Saved"
    loginOverlay.classList.add('hidden');
    mainApp.classList.remove('hidden');
    doneBooting();
    playEntrance(mainApp, 'app-entering', 500);   // gently fade the app in
    initApp();                          // one-time canvas/toolbar setup (guarded)

    // Auto-open last board, or the sole board, otherwise show home screen
    const lastBoardId = localStorage.getItem(`hw-lastBoard-${user.uid}`);
    const hasLast = lastBoardId && boardsMeta.find(b => b.id === lastBoardId);
    if (hasLast) {
      await openBoard(lastBoardId);
    } else if (boardsMeta.length === 1) {
      await openBoard(boardsMeta[0].id);
    } else {
      showHomeScreen();
    }
    midnightRelayout();                 // she can come out now the app is up
    maybeShowLegalNotice();
  } else {
    stopBoardSync();
    stopUserSync();
    currentUser = null;
    currentBoardId = null;
    removedPictures.clear();            // still on the account's list; erased after the next sign-in
    resetUndo({});
    boardsMeta = [];
    appSetupDone = false;
    mainApp.classList.add('hidden');
    document.getElementById('legalNotice').classList.add('hidden');
    applyMidnightRoam();                // signed out — she goes back to her room
    loginOverlay.classList.remove('hidden');
    // Show the entry page first again (hide the sign-in card)
    showLanding();
    doneBooting();
    // Reset state so next user starts fresh
    columns  = DEFAULT_COLUMNS.map(c => ({ ...c }));
    subjects = DEFAULT_SUBJECTS.map(s => ({ ...s }));
    tasks        = [];
    events       = [];
    stickyNotes  = [];
    connections  = [];
    canvasTables = [];
    canvasImages  = [];
    connectMode = false;
    connectSource = null;
  }
});

// ── Check-up screen (?debug=1) ────────────────────────────
// Only appears when the address ends in ?debug=1. Shows what this device
// loaded and where the top bar is, so phone-only problems can be diagnosed
// from a screenshot. Shows no personal info (no names, emails or tasks).
if (/[?&]debug=1\b/.test(location.search)) {
  const show = () => {
    const q = s => document.querySelector(s);
    const box = el => { if (!el) return 'missing'; const r = el.getBoundingClientRect(), c = getComputedStyle(el);
      return `top ${Math.round(r.top)} h ${Math.round(r.height)} ${c.display}/${c.visibility}/${c.position} z${c.zIndex}`; };
    const css = q('#paperCss');
    let rules = '?'; try { rules = css?.sheet ? css.sheet.cssRules.length : 'no sheet'; } catch (e) { rules = 'blocked'; }
    let saved = '?'; try { saved = localStorage.getItem('hw-style') || 'none'; } catch (e) { saved = 'blocked'; }
    const vv = window.visualViewport;
    const lines = [
      `TaskNest check-up · ${document.querySelector('script[src*="app.js"]')?.src.split('?')[1] || ''}`,
      `screen ${innerWidth}×${innerHeight} · zoom ${vv ? vv.scale.toFixed(2) : '?'} · vv top ${vv ? Math.round(vv.offsetTop) : '?'} · scrollY ${Math.round(scrollY)}`,
      `html: "${document.documentElement.className}" theme ${document.documentElement.dataset.theme}`,
      `paper.css: ${css ? (css.disabled ? 'OFF' : 'on') : 'missing'} · rules ${rules}`,
      `saved style: ${saved.replace(/"bg":"[^"]*"/, '"bg":"…"').slice(0, 140)}`,
      `header: ${box(q('.header'))}`,
      `tabs: ${box(q('.view-nav'))}`,
      `greeting: ${box(q('.status-line'))}`,
      `board: ${box(q('#boardView'))}`,
      `mainApp: ${box(q('#mainApp'))}`,
      `touch-only ${matchMedia('not all and (any-pointer: fine)').matches} · ${navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 110)}`,
    ];
    let el = q('#tnDebug');
    if (!el) {
      el = document.createElement('pre'); el.id = 'tnDebug';
      el.style.cssText = 'position:fixed;left:6px;right:6px;bottom:90px;z-index:99999;margin:0;padding:8px 10px;border-radius:8px;background:#000c;color:#7CFC9A;font:10px/1.45 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent = lines.join('\n');
  };
  setInterval(show, 1000);
}
