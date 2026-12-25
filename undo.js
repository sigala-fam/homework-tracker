// ─────────────────────────────────────────────────────────────
// TaskNest undo + redo: the thinking part (no page or Firebase code here).
//
// The board is a set of lists (tasks, events, columns…) whose items have ids.
// UndoHistory keeps a copy of each list as it was last saved. When a list is
// saved again it compares the two and remembers only what is different.
//
// Undoing reverses just those details. It never puts back an old copy of the
// whole board, so changes made on another device in the meantime survive.
// ─────────────────────────────────────────────────────────────

const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const isObj = v => v !== null && typeof v === 'object';
const hasIds = a => Array.isArray(a) && a.every(x => isObj(x) && x.id !== undefined);

// Same content = same text, no matter what order the details are stored in
// (Firebase sends them back in a different order).
export function canon(v) {
  if (v === undefined) return 'undefined';
  if (!isObj(v)) return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(x => canon(x === undefined ? null : x)).join(',') + ']';
  return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
    .map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}
const same = (a, b) => canon(a) === canon(b);

// ── Finding what changed ──────────────────────────────────
// Lists every small detail that differs: [{ path, from, to }].
// Things inside an item that have ids (like steps) are found by id, not by
// position, so a step added on another device can't mix them up.
function leaves(from, to, path = [], out = []) {
  if (same(from, to)) return out;
  if (isObj(from) && isObj(to) && Array.isArray(from) === Array.isArray(to)) {
    if (!Array.isArray(from)) {
      new Set([...Object.keys(from), ...Object.keys(to)]).forEach(k => leaves(from[k], to[k], [...path, k], out));
      return out;
    }
    if (from.length === to.length && from.length) {
      if (hasIds(from) && hasIds(to)) {
        if (from.every((x, i) => x.id === to[i].id)) {
          from.forEach((x, i) => leaves(x, to[i], [...path, { id: x.id }], out));
          return out;
        }
      } else {
        from.forEach((x, i) => leaves(x, to[i], [...path, i], out));
        return out;
      }
    }
  }
  out.push({ path, from: clone(from), to: clone(to) });
  return out;
}

function diffList(from, to) {
  const a = new Map(from.map(x => [x.id, x])), b = new Map(to.map(x => [x.id, x]));
  const d = {
    gone:    from.map((item, index) => ({ item, index })).filter(x => !b.has(x.item.id)).map(clone),
    came:    to.map((item, index) => ({ item, index })).filter(x => !a.has(x.item.id)).map(clone),
    changed: from.filter(x => b.has(x.id)).map(x => ({ id: x.id, leaves: leaves(x, b.get(x.id)) })).filter(c => c.leaves.length),
    order:   null,
  };
  const shared = from.filter(x => b.has(x.id)).map(x => x.id);
  const now    = to.filter(x => a.has(x.id)).map(x => x.id);
  if (!same(shared, now)) d.order = { from: shared, to: now };
  return d.gone.length || d.came.length || d.changed.length || d.order ? d : null;
}

const flip = d => ({
  gone: d.came, came: d.gone,
  changed: d.changed.map(c => ({ id: c.id, leaves: c.leaves.map(l => ({ path: l.path, from: l.to, to: l.from })) })),
  order: d.order && { from: d.order.to, to: d.order.from },
});

// ── Applying a change ─────────────────────────────────────
const step = (node, seg) => !isObj(node) ? undefined
  : isObj(seg) ? (Array.isArray(node) ? node.find(x => x && x.id === seg.id) : undefined) : node[seg];

function setLeaf(item, { path, from, to }) {
  let node = item;
  for (const seg of path.slice(0, -1)) node = step(node, seg);
  const last = path[path.length - 1];
  if (!isObj(node) || isObj(last) || !same(step(node, last), from)) return false;   // changed since: leave it
  if (to === undefined) delete node[last]; else node[last] = clone(to);
  return true;
}

// Groups live in columns (day) and tasks live in groups (subject)
const CHILDREN = { subjects: ['tasks', 'subject'], columns: ['subjects', 'day'] };
const FIELD_ORDER = ['tasks', 'subjects', 'columns'];

function applyList(list, d, inUse) {
  let out = clone(list), applied = 0, skipped = 0;
  for (const { item } of d.gone) {
    const i = out.findIndex(x => x.id === item.id);
    if (i < 0) continue;
    if (!same(out[i], item) || inUse(item.id)) { skipped++; continue; }
    out.splice(i, 1); applied++;
  }
  for (const c of d.changed) {
    const i = out.findIndex(x => x.id === c.id);
    if (i < 0) { skipped++; continue; }
    const item = clone(out[i]);
    const missed = c.leaves.filter(l => !setLeaf(item, l));
    skipped += missed.length;
    // A whole list inside the item (a table's cells) couldn't go back: leave
    // the item alone, or its row count and its cells would stop matching.
    if (missed.length === c.leaves.length || missed.some(l => Array.isArray(l.from) || Array.isArray(l.to))) continue;
    out[i] = item; applied++;
  }
  if (d.order) {
    const known = new Set(d.order.from);
    if (same(out.filter(x => known.has(x.id)).map(x => x.id), d.order.from)) {
      const byId = new Map(out.map(x => [x.id, x]));
      const queue = d.order.to.map(id => byId.get(id));
      out = out.map(x => known.has(x.id) ? queue.shift() : x);
      applied++;
    } else skipped++;
  }
  for (const { item, index } of d.came) {
    if (out.some(x => x.id === item.id)) { skipped++; continue; }
    out.splice(Math.min(index, out.length), 0, clone(item)); applied++;
  }
  return { out, applied, skipped };
}

// ── The history ───────────────────────────────────────────
const TYPING_MS = 3000;   // pauses shorter than this count as the same typing

export class UndoHistory {
  constructor(limit = 20) { this.limit = limit; this.base = {}; this.clear(); }

  clear() { this.undos = []; this.redos = []; this.last = null; }

  // A board was opened: remember it as it is, with nothing to undo yet
  reset(state) { this.base = clone(state); this.clear(); }

  // Something arrived from another device: not our change, so not undoable
  sync(field, list) {
    if (same(this.base[field], list)) return;
    this.base[field] = clone(list);
    this.last = null;
  }

  // A list was saved here. Saves before the next close() are one change.
  record(field, list, now = Date.now()) {
    const before = this.base[field] || [];
    const d = diffList(before, list);
    if (!d) return false;
    this.base[field] = clone(list);
    this.redos = [];
    const typing = this.typingKey(field, d);
    const L = this.last;
    if (L && (L.open || (typing && typing === L.typing && now - L.at < TYPING_MS))) {
      if (!(field in L.before)) L.before[field] = clone(before);
      const whole = diffList(L.before[field], list);
      if (whole) L.step[field] = whole; else delete L.step[field];
      if (L.open && L.typing !== typing) L.typing = null;
      L.at = now;
      if (!Object.keys(L.step).length) { this.undos.pop(); this.last = null; }   // changed and changed back
      return true;
    }
    const s = { [field]: d };
    this.undos.push(s);
    if (this.undos.length > this.limit) this.undos.shift();
    this.last = { step: s, before: { [field]: clone(before) }, open: true, typing, at: now };
    return true;
  }
  close() { if (this.last) this.last.open = false; }

  // One text box changed (a sticky note or one table cell)? Which one?
  typingKey(field, d) {
    if (field !== 'stickyNotes' && field !== 'canvasTables') return null;
    if (d.gone.length || d.came.length || d.order || d.changed.length !== 1 || d.changed[0].leaves.length !== 1) return null;
    const l = d.changed[0].leaves[0];
    if (typeof (l.from ?? '') !== 'string' || typeof l.to !== 'string') return null;
    if (field === 'stickyNotes' && l.path[0] !== 'text') return null;
    return canon([field, d.changed[0].id, l.path]);
  }

  get canUndo() { return this.undos.length > 0; }
  get canRedo() { return this.redos.length > 0; }

  undo() { return this.move(this.undos, this.redos, true); }
  redo() { return this.move(this.redos, this.undos, false); }

  // Returns { lists, diff } with the new lists to save, or null when every
  // detail was changed somewhere else since.
  move(source, target, backwards) {
    const s = source.pop();
    this.last = null;
    if (!s) return null;
    const next = { ...this.base }, diff = {};
    const fields = Object.keys(s).sort((a, b) => (FIELD_ORDER.indexOf(a) + 9) % 9 - (FIELD_ORDER.indexOf(b) + 9) % 9);
    for (const f of fields) {
      const kids = CHILDREN[f];
      const inUse = id => !!kids && (next[kids[0]] || []).some(x => x[kids[1]] === id);
      const r = applyList(this.base[f] || [], backwards ? flip(s[f]) : s[f], inUse);
      if (!r.applied) continue;
      const d = diffList(this.base[f] || [], r.out);
      if (d) { next[f] = r.out; diff[f] = d; }
    }
    if (!Object.keys(diff).length) return null;
    // Remember what really happened, so going the other way fits exactly
    target.push(Object.fromEntries(Object.entries(diff).map(([f, d]) => [f, backwards ? flip(d) : d])));
    this.base = next;
    return { lists: Object.fromEntries(Object.keys(diff).map(f => [f, clone(next[f])])), diff };
  }

  // Picture files that an undo or redo could still bring back
  pictureUrls() {
    const urls = new Set();
    [...this.undos, ...this.redos].forEach(s => s.canvasImages &&
      [...s.canvasImages.gone, ...s.canvasImages.came].forEach(x => urls.add(x.item.url)));
    return urls;
  }
  // Forget changes that need this picture (its file is about to be erased)
  forgetPicture(url) {
    const keep = s => !s.canvasImages || ![...s.canvasImages.gone, ...s.canvasImages.came].some(x => x.item.url === url);
    this.undos = this.undos.filter(keep);
    this.redos = this.redos.filter(keep);
    this.last = null;
  }
}
