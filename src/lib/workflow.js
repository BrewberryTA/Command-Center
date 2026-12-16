// src/lib/workflow.js
// Shared helpers for the Waiting on / Next step / Focus / Plan My Day features.

export const WAITING = 'Waiting on';

// "Stuck" was merged into "Waiting on". Older cards still store "Stuck" in
// Firestore; everywhere in the UI they are treated as Waiting on (with no
// person / follow-up set yet) until the card is edited.
export function normalizeStatus(status) {
  if (status === 'Stuck') return WAITING;
  return status || 'No progress';
}

export function isWaiting(task) {
  return task?.type === 'open' && normalizeStatus(task.status) === WAITING;
}

export function isDoneStatus(task) {
  return task?.status === 'Done';
}

// An open task that is still live on the board: not completed, not parked as Done.
export function isLiveOpen(task) {
  return task?.type === 'open' && !task.completed && !isDoneStatus(task);
}

export function startOfDay(d) {
  const x = d instanceof Date ? new Date(d) : new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function todayKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function toDate(v) {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

// Days between two dates by calendar day (b - a).
export function dayDiff(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
}

// A waiting card is "due for follow-up" on/after its follow-up date.
export function isFollowUpDue(task, now = new Date()) {
  if (!isWaiting(task) || task.completed) return false;
  const f = toDate(task.followUpDate);
  if (!f) return false;
  return startOfDay(f) <= startOfDay(now);
}

export function daysWaiting(task, now = new Date()) {
  const since = toDate(task.waitingSince) || toDate(task.statusChangedAt) || toDate(task.createdAt);
  if (!since) return null;
  return Math.max(0, dayDiff(since, now));
}

export function fmtShortDate(d) {
  const x = toDate(d);
  if (!x) return '';
  return x.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function fmtLongDate(d) {
  const x = toDate(d);
  if (!x) return '';
  return x.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function hasNextStep(task) {
  return !!(task?.nextStep && String(task.nextStep).trim());
}

export function isPickedToday(task, now = new Date()) {
  return task?.pickedFor === todayKey(now);
}

// ── Small localStorage wrapper (per-browser conveniences only) ──────────────
export function lsGet(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function lsSet(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — ignore */
  }
}

// ── Plan My Day suggestions ────────────────────────────────────────────────
const PRI = { High: 0, Med: 1, Low: 2 };

function byUrgency(a, b) {
  const pa = PRI[a.priority] ?? 1;
  const pb = PRI[b.priority] ?? 1;
  if (pa !== pb) return pa - pb;
  const far = 8640000000000000;
  const da = toDate(a.dueDate)?.getTime() ?? far;
  const db = toDate(b.dueDate)?.getTime() ?? far;
  if (da !== db) return da - db;
  const ca = toDate(a.createdAt)?.getTime() ?? far;
  const cb = toDate(b.createdAt)?.getTime() ?? far;
  return ca - cb;
}

export const SLOTS = [
  { key: 'hard', label: 'Hard task', hint: 'Your hardest High item — do it in the first hard block' },
  { key: 'next', label: 'Next up', hint: 'The next most important card you can work on now' },
  { key: 'quick', label: 'Quick win', hint: 'Something short to finish in a sweep' },
];

// Candidate lists for each slot, best first. Excludes ids in `exclude`.
export function slotCandidates(slotKey, tasks, exclude = new Set()) {
  const live = tasks.filter((t) => isLiveOpen(t) && !exclude.has(t.id));
  if (slotKey === 'hard') {
    return live
      .filter((t) => !isWaiting(t))
      .sort((a, b) => {
        // Prefer cards that already have a next step (easier to start)
        const r = byUrgency(a, b);
        if ((PRI[a.priority] ?? 1) !== (PRI[b.priority] ?? 1)) return r;
        if (hasNextStep(a) !== hasNextStep(b)) return hasNextStep(a) ? -1 : 1;
        return r;
      });
  }
  // Every slot only offers cards you can act on now. A Waiting on card counts
  // only when its follow-up is due (the action is the follow-up itself).
  // Hard task is reserved for real work, so follow-ups go in Next up / Quick win.
  const followUps = live.filter((t) => isFollowUpDue(t)).sort(byUrgency);
  const notWaiting = live.filter((t) => !isWaiting(t));
  if (slotKey === 'next') return [...followUps, ...notWaiting].sort(byUrgency);
  // quick: due follow-ups first (a follow-up is quick), then cards of 20 min or
  // less, then the shortest remaining cards.
  const dur = (t) => Number(t.duration) || 30;
  const short = notWaiting.filter((t) => dur(t) <= 20).sort(byUrgency);
  const rest = notWaiting
    .filter((t) => dur(t) > 20)
    // Same length → lower priority first (a High card is rarely a quick win)
    .sort((a, b) => (dur(a) - dur(b)) || ((PRI[b.priority] ?? 1) - (PRI[a.priority] ?? 1)) || byUrgency(a, b));
  return [...followUps, ...short, ...rest];
}

export function suggestPlan(tasks) {
  const used = new Set();
  const plan = {};
  for (const s of SLOTS) {
    const pick = slotCandidates(s.key, tasks, used)[0] || null;
    plan[s.key] = pick;
    if (pick) used.add(pick.id);
  }
  return plan;
}

// ── Waiting-on email ───────────────────────────────────────────────────────
export function buildWaitingEmail(person, items, senderName = 'Steve') {
  const first = (person || '').split(/\s+/)[0] || person || 'there';
  const lines = [];
  lines.push(`Hi ${first},`);
  lines.push('');
  lines.push(
    "Here's everything I need from you to keep these moving. If I don't hear back by the date listed, I'll go with the fallback shown."
  );
  lines.push('');
  items.forEach((t, i) => {
    lines.push(`${i + 1}. ${t.title}`);
    lines.push(`   Need: ${t.waitingFor?.trim() || '[what you need]'}`);
    lines.push(`   Needed by: ${t.followUpDate ? fmtLongDate(t.followUpDate) : '[date]'}`);
    lines.push(`   If I don't hear back: ${t.fallback?.trim() || '[what you will do]'}`);
    lines.push('');
  });
  lines.push('Thanks,');
  lines.push(senderName);
  const subject = `Open items needing your input — ${fmtLongDate(new Date())}`;
  return { subject, body: lines.join('\n') };
}

export function gmailComposeUrl({ to = '', subject = '', body = '', account = '' }) {
  const params = new URLSearchParams({ view: 'cm', fs: '1', to, su: subject, body });
  const auth = account ? `authuser=${encodeURIComponent(account)}&` : '';
  return `https://mail.google.com/mail/?${auth}${params.toString()}`;
}

// A waiting card is "parked" (hidden from the priority columns, shown only in
// the Waiting strip) once it has a follow-up date that hasn't arrived yet.
// No date set → it stays in its priority column so it can't quietly vanish.
export function isParkedWaiting(task, now = new Date()) {
  if (!isWaiting(task) || task.completed) return false;
  const f = toDate(task.followUpDate);
  return !!f && startOfDay(f) > startOfDay(now);
}

// ── Work queue (Now + Up next) ─────────────────────────────────────────────
// Order:
//   1. Weekly / monthly items that are due today (top of the morning)
//   2. Daily items, in Recurring-column order
//   3. Open cards you can act on now: priority (High→Low), then due date
//      (overdue / soonest first, no date last), then your manual rank
//      (queueRank, set with ▲▼), then oldest first.
// Waiting on cards are left out until their follow-up date arrives; then the
// follow-up itself joins the line at the card's priority.
export function dueDayKey(t) {
  const d = toDate(t.dueDate);
  return d ? startOfDay(d).getTime() : Number.MAX_SAFE_INTEGER;
}

// Follow-up key: due follow-ups sort by their follow-up date (oldest first);
// cards with no follow-up due come after them within the same priority.
function followUpKey(t) {
  if (!isFollowUpDue(t)) return Number.MAX_SAFE_INTEGER;
  return startOfDay(toDate(t.followUpDate)).getTime();
}

// Order: 1 priority, 2 follow-up date, 3 due date, then your ▲▼ rank, then age.
export function compareWork(a, b) {
  const pa = PRI[a.priority] ?? 1;
  const pb = PRI[b.priority] ?? 1;
  if (pa !== pb) return pa - pb;
  const fa = followUpKey(a);
  const fb = followUpKey(b);
  if (fa !== fb) return fa - fb;
  const da = dueDayKey(a);
  const db = dueDayKey(b);
  if (da !== db) return da - db;
  const ra = Number.isFinite(a.queueRank) ? a.queueRank : Number.MAX_SAFE_INTEGER;
  const rb = Number.isFinite(b.queueRank) ? b.queueRank : Number.MAX_SAFE_INTEGER;
  if (ra !== rb) return ra - rb;
  const ca = toDate(a.createdAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  const cb = toDate(b.createdAt)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return ca - cb;
}

// Two work cards share a tie group when only your rank decides between them.
export function sameTieGroup(a, b) {
  return (PRI[a.priority] ?? 1) === (PRI[b.priority] ?? 1)
    && followUpKey(a) === followUpKey(b)
    && dueDayKey(a) === dueDayKey(b)
    && isRevisit(a) === isRevisit(b);
}

// "↻ Revisit next pass": a skipped card carries revisitAt and goes to the
// back of the line (in the order you skipped). When every card in the line
// has been skipped, the pass is over and the skips are cleared, so the next
// pass starts again in normal order.
export function isRevisit(t) {
  return !!toDate(t.revisitAt);
}

export function isWorkable(t) {
  return isLiveOpen(t) && (!isWaiting(t) || isFollowUpDue(t));
}

// Email action items (from Gmail + Steve's edits) shaped like open tasks so
// the same rules (priority, follow-up, due, waiting, revisit) apply.
export function emailToTask(it) {
  let due = null;
  if (it.due) {
    const [y, m, d] = String(it.due).split('-').map(Number);
    if (y && m && d) due = new Date(y, m - 1, d, 12, 0, 0);
  }
  return {
    id: `email:${it.threadId}`,
    type: 'open',
    completed: false,
    title: it.action,
    priority: it.priority || 'Med',
    dueDate: due,
    status: it.status || 'No progress',
    waitingOn: it.waitingOn,
    waitingFor: it.waitingFor,
    fallback: it.fallback,
    followUpDate: it.followUpDate ? new Date(it.followUpDate) : null,
    revisitAt: it.revisitAt ? new Date(it.revisitAt) : null,
    nextStep: it.from ? `Email from ${it.from}${it.subject && it.subject !== it.action ? ` · ${it.subject}` : ''}` : '',
    createdAt: it.lastDate || null,
    _email: it,
  };
}

// Every email in a connected inbox (Inbox feed), shaped like an open task.
// m = Steve's saved extras for that thread (users/{uid}/emailActions), so
// Waiting on / Revisit / priority work the same as for action items.
export function inboxToTask(t, m = {}) {
  let due = null;
  if (m.due) {
    const [y, mo, d] = String(m.due).split('-').map(Number);
    if (y && mo && d) due = new Date(y, mo - 1, d, 12, 0, 0);
  }
  const acct = (t.account || '').split('@')[0];
  return {
    id: `inbox:${t.id}`,
    type: 'open',
    completed: false,
    title: t.subject || '(no subject)',
    priority: m.priority || 'Med',
    dueDate: due,
    status: m.status || 'No progress',
    waitingOn: m.waitingOn || '',
    waitingFor: m.waitingFor || '',
    fallback: m.fallback || '',
    followUpDate: m.followUpDate ? new Date(m.followUpDate) : null,
    revisitAt: m.revisitAt ? new Date(m.revisitAt) : null,
    nextStep: `Email from ${t.fromName || t.sender}${acct ? ` · ${acct} inbox` : ''}`,
    createdAt: t.date || null,
    _email: { threadId: t.id, url: t.url, inbox: true, account: t.account, acctName: acct, thread: t },
  };
}

// Line order: recurring → email items → everything else. Cards and emails
// sent back with "Revisit next pass" go to the very end, in the order skipped.
export function buildQueue(tasks = [], todayTasks = {}, emailItems = [], inboxItems = []) {
  const recurring = [
    ...(todayTasks.weekly || []),
    ...(todayTasks.monthly || []),
    ...(todayTasks.daily || []),
  ]
    .filter((t) => !t.completed)
    .map((t) => ({ kind: 'recurring', task: t }));
  const toItem = (t) => ({
    kind: isWaiting(t) ? 'followup' : 'work',
    email: !!t._email,
    revisit: isRevisit(t),
    task: t,
  });
  const emails = [...emailItems.map(emailToTask), ...inboxItems].filter(isWorkable);
  const cards = tasks.filter(isWorkable);
  const freshEmails = emails.filter((t) => !isRevisit(t)).sort(compareWork);
  const freshCards = cards.filter((t) => !isRevisit(t)).sort(compareWork);
  const revisit = [...emails, ...cards]
    .filter(isRevisit)
    .sort((a, b) => toDate(a.revisitAt) - toDate(b.revisitAt));
  return [...recurring, ...[...freshEmails, ...freshCards, ...revisit].map(toItem)];
}
