// src/components/NowQueue.jsx
// Top-of-Dashboard work queue: one "Now" card and the next 5 behind it.
// Order (see buildQueue in lib/workflow.js): weekly/monthly items due today,
// then daily items, then open cards you can act on now by priority → due
// date → your ▲▼ rank → age. The Now card stays on top until it's done or
// flagged Waiting on; then the next card moves up automatically.

import { useEffect, useState } from 'react';
import { TaskCard } from './TaskCard.jsx';
import { ActionCard } from './EmailActionsColumn.jsx';
import { EmailCardDetails } from './EmailCardDetails.jsx';
import {
  buildQueue, sameTieGroup, isRevisit, todayKey, isLiveOpen, isWaiting, hasNextStep,
  isFollowUpDue, toDate, lsGet, lsSet, fmtShortDate, WAITING,
} from '../lib/workflow.js';

const PRI_BADGE = { High: 'red', Med: 'amber', Low: 'green' };

function dueText(t) {
  const d = toDate(t.dueDate);
  if (!d) return null;
  const a = new Date(); a.setHours(0, 0, 0, 0);
  const b = new Date(d); b.setHours(0, 0, 0, 0);
  const diff = Math.round((b - a) / 86400000);
  if (diff < 0) return { text: `Overdue ${-diff}d`, red: true };
  if (diff === 0) return { text: 'Due today', red: false };
  if (diff === 1) return { text: 'Due tomorrow', red: false };
  return { text: `Due ${fmtShortDate(d)}`, red: false };
}

function dateInputToNoon(v) {
  if (!v) return null;
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

function defaultFollowUp(days = 3) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Inline "Waiting on others" form (also used for "Followed up → next date")
function WaitingForm({ task, people, onSave, onCancel, followUpOnly }) {
  const [who, setWho] = useState(task.waitingOn || '');
  const [what, setWhat] = useState(task.waitingFor || '');
  const [date, setDate] = useState(defaultFollowUp());
  const [fallback, setFallback] = useState(task.fallback || '');
  const canSave = !!date && (followUpOnly || who.trim());
  const save = () => {
    if (!canSave) return;
    const updates = { followUpDate: dateInputToNoon(date) };
    if (!followUpOnly) {
      updates.status = WAITING;
      updates.waitingOn = who.trim();
      updates.waitingFor = what.trim();
      updates.fallback = fallback.trim();
    }
    onSave(updates);
  };
  return (
    <div className="now-form">
      <datalist id="now-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
      {!followUpOnly && (
        <div className="now-form-row">
          <div>
            <label>Waiting on (who)</label>
            <input className="input" list="now-people" value={who} onChange={(e) => setWho(e.target.value)} placeholder="e.g. Matt" autoFocus />
          </div>
          <div style={{ flex: 2 }}>
            <label>For what</label>
            <input className="input" value={what} onChange={(e) => setWhat(e.target.value)} placeholder="e.g. The CDs" />
          </div>
        </div>
      )}
      <div className="now-form-row">
        <div>
          <label>{followUpOnly ? 'Next follow-up date' : 'Follow up on'}</label>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {!followUpOnly && (
          <div style={{ flex: 2 }}>
            <label>If no answer by then, I'll… (optional)</label>
            <input className="input" value={fallback} onChange={(e) => setFallback(e.target.value)} placeholder="e.g. Call him directly" />
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
        <button className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary btn-sm" disabled={!canSave} onClick={save}>
          {followUpOnly ? 'Save — next card' : 'Flag waiting — next card'}
        </button>
      </div>
    </div>
  );
}

function ShutdownChecklist({ tasks, onClose }) {
  const key = `cc.shutdown.${todayKey()}`;
  const [checked, setChecked] = useState(() => lsGet(key, {}));
  const toggle = (id) => {
    const next = { ...checked, [id]: !checked[id] };
    setChecked(next);
    lsSet(key, next);
  };

  const today = new Date(); today.setHours(0, 0, 0, 0);
  const touchedToday = tasks.filter((t) => isLiveOpen(t) && toDate(t.lastTouchedAt) >= today);
  const touchedNoStep = touchedToday.filter((t) => !isWaiting(t) && !hasNextStep(t));
  const waitingNoDate = tasks.filter((t) => isLiveOpen(t) && isWaiting(t) && !toDate(t.followUpDate));
  const followUpsDue = tasks.filter((t) => isFollowUpDue(t));
  const stale = tasks.filter((t) => {
    if (!isLiveOpen(t)) return false;
    const c = toDate(t.createdAt);
    return c && (Date.now() - c.getTime()) / 86400000 >= 14;
  });
  const isFriday = new Date().getDay() === 5;

  const items = [
    {
      id: 'notes',
      text: `Update notes + next step on every card you touched today (${touchedToday.length} touched)`,
      detail: touchedNoStep.length ? `Still missing a next step: ${touchedNoStep.map((t) => t.title).join(' · ')}` : null,
    },
    {
      id: 'followups',
      text: followUpsDue.length
        ? `Send follow-ups that are due (${followUpsDue.length}) — ✉ in the Waiting strip`
        : 'No follow-ups due — nothing to send',
    },
    {
      id: 'dates',
      text: waitingNoDate.length
        ? `Give a follow-up date to ${waitingNoDate.length} waiting card${waitingNoDate.length === 1 ? '' : 's'}`
        : 'Every waiting card has a follow-up date',
      detail: waitingNoDate.length ? waitingNoDate.map((t) => t.title).join(' · ') : null,
    },
    { id: 'tomorrow', text: "Glance at tomorrow's calendar and the first hard task you'll start with" },
  ];
  if (isFriday) {
    items.push({
      id: 'weekly',
      text: `Friday cleanup: for each card 14+ days old (${stale.length}), either do it, park it as Done, or give it an honest due date`,
    });
  }

  return (
    <div style={{ marginTop: '12px', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: '6px' }}>
        <strong style={{ fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Shutdown checklist</strong>
        <button className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={onClose}>hide</button>
      </div>
      {items.map((it) => (
        <label key={it.id} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', color: 'var(--text-primary)', marginBottom: '6px', cursor: 'pointer' }}>
          <input type="checkbox" checked={!!checked[it.id]} onChange={() => toggle(it.id)} style={{ marginTop: '3px' }} />
          <span>
            <span style={{ textDecoration: checked[it.id] ? 'line-through' : 'none' }}>{it.text}</span>
            {it.detail && <span style={{ display: 'block', fontSize: '11px', color: 'var(--text-muted)' }}>{it.detail}</span>}
          </span>
        </label>
      ))}
    </div>
  );
}


export function NowQueue({
  queue, tasks, onUpdate, onToggleComplete, onFocus, cardProps, people = [],
  dimRest, onToggleDim, email, inbox, inboxOffline = [], uid, authorName,
}) {
  // Email items live in Gmail + users/{uid}/emailActions, not in tasks, so
  // their writes go through the email hook. Dates are stored as ms there.
  const emailWrite = (q, updates) => {
    const out = { ...updates };
    ['followUpDate', 'revisitAt'].forEach((k) => {
      if (out[k] instanceof Date) out[k] = out[k].getTime();
    });
    return email?.update(q.task._email.threadId, out);
  };
  const writeItem = (q, updates, opts) => (q.email ? emailWrite(q, updates) : onUpdate(q.task.id, updates, opts));
  const [openEmailId, setOpenEmailId] = useState(null);
  const [openInbox, setOpenInbox] = useState(null); // inbox thread shown as a full card
  const openItem = (q) => {
    if (q.email && q.task._email.inbox) setOpenInbox(q.task._email.thread);
    else if (q.email) setOpenEmailId(q.task._email.threadId);
    else if (cardProps) setOpenTaskId(q.task.id);
  };
  const [openTaskId, setOpenTaskId] = useState(null);
  const [form, setForm] = useState(null); // 'waiting' | 'followup' | null
  const [confirmDone, setConfirmDone] = useState(false);
  const [showShutdown, setShowShutdown] = useState(() => {
    const h = new Date();
    return h.getHours() * 60 + h.getMinutes() >= 16 * 60 + 15;
  });
  const [collapsed, setCollapsed] = useState(false);

  const now = queue[0] || null;
  const nowId = now?.task.id;
  // A new card moved up: close any half-filled form from the previous one
  const [confirmSpam, setConfirmSpam] = useState(false);
  useEffect(() => { setForm(null); setConfirmDone(false); setConfirmSpam(false); }, [nowId]);
  const spamNow = async () => {
    if (!now?.task._email?.inbox) return;
    if (!confirmSpam) { setConfirmSpam(true); setTimeout(() => setConfirmSpam(false), 4000); return; }
    setConfirmSpam(false);
    await inbox?.spam(now.task._email.thread);
  };

  // Pass bookkeeping: once every card in the line has been sent to the back,
  // the pass is complete — clear the skips so the next pass starts in order.
  const workItemsAll = queue.filter((q) => q.kind !== 'recurring');
  const skippedCount = workItemsAll.filter((q) => q.revisit).length;
  const passDone = workItemsAll.length > 0 && skippedCount === workItemsAll.length;
  useEffect(() => {
    if (!passDone) return;
    workItemsAll.forEach((q) => writeItem(q, { revisitAt: null }, { silent: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passDone]);

  const revisitNow = async () => {
    if (!now) return;
    await writeItem(now, { revisitAt: new Date() }, { silent: true });
  };
  const upNext = queue.slice(1, 6);
  const openTask = openTaskId ? tasks.find((x) => x.id === openTaskId) : null;
  const recurringLeft = queue.filter((q) => q.kind === 'recurring').length;
  const workItems = queue.filter((q) => q.kind !== 'recurring');

  const doneNow = async () => {
    if (!now) return;
    if (now.kind !== 'recurring' && !confirmDone) {
      setConfirmDone(true);
      setTimeout(() => setConfirmDone(false), 4000);
      return;
    }
    setConfirmDone(false);
    setForm(null);
    if (now.email && now.task._email.inbox) { await inbox?.archive(now.task._email.thread); return; }
    if (now.email) { await email?.markDone(now.task._email.threadId); return; }
    await onToggleComplete(now.task.id, now.task.completed);
  };

  const saveForm = async (updates) => {
    await writeItem(now, { ...updates, revisitAt: null });
    setForm(null);
  };

  // ▲▼ reorder within a tie group (same priority + same due date).
  // Writes queueRank to every card in that group so the order sticks.
  const move = async (item, dir) => {
    const idx = workItems.findIndex((q) => q.task.id === item.task.id);
    const other = workItems[idx + dir];
    if (!other || other.email || !sameTieGroup(item.task, other.task)) return;
    const group = workItems.filter((q) => !q.email && sameTieGroup(q.task, item.task)).map((q) => q.task);
    const gi = group.findIndex((t) => t.id === item.task.id);
    const reordered = [...group];
    [reordered[gi], reordered[gi + dir]] = [reordered[gi + dir], reordered[gi]];
    await Promise.all(reordered.map((t, i) => onUpdate(t.id, { queueRank: i }, { silent: true })));
  };
  const canMove = (item, dir) => {
    if (item.kind === 'recurring' || item.email) return false;
    const idx = workItems.findIndex((q) => q.task.id === item.task.id);
    const other = workItems[idx + dir];
    return !!other && !other.email && sameTieGroup(item.task, other.task);
  };

  const describe = (q) => {
    const t = q.task;
    if (q.kind === 'recurring') return `${t.type === 'daily' ? 'Daily' : t.type === 'weekly' ? 'Weekly' : 'Monthly'} item`;
    if (q.kind === 'followup') return `✉ Follow up with ${t.waitingOn || '?'}${t.waitingFor ? ` — ${t.waitingFor}` : ''}`;
    return hasNextStep(t) ? `→ ${t.nextStep}` : 'No next step yet';
  };

  const badges = (t, q) => {
    if (q.kind === 'recurring') return <span className="badge badge-green">{t.type}</span>;
    const due = dueText(t);
    return (
      <>
        {q.email && (q.task._email.inbox
          ? <span className="badge badge-blue" title={q.task._email.account}>✉ {q.task._email.acctName}</span>
          : <span className="badge badge-blue" title="Email action item">✉ Email</span>)}
        <span className={`badge badge-${PRI_BADGE[t.priority] || 'amber'}`}>{t.priority || 'Med'}</span>
        {due && <span className={`badge ${due.red ? 'badge-red' : 'badge-gray'}`}>{due.text}</span>}
      </>
    );
  };

  return (
    <div className="plan-panel now-panel">
      <div className="plan-head">
        <span>▶ Now</span>
        {recurringLeft > 0
          ? <span className="badge badge-green">{recurringLeft} recurring item{recurringLeft === 1 ? '' : 's'} first</span>
          : <span className="badge badge-gray">{workItems.length} in line{skippedCount ? ` · ${skippedCount} sent to back this pass` : ''}</span>}
        {email && !email.connected && (
          <span className="badge badge-amber" title="Connect the Email Actions column to include email items">Email items not included — Gmail not connected</span>
        )}
        {inboxOffline.length > 0 && (
          <span className="badge badge-amber" title={`Not connected: ${inboxOffline.join(', ')} — click Connect in the Email Actions column`}>
            {inboxOffline.length} inbox{inboxOffline.length === 1 ? '' : 'es'} not connected — not in line
          </span>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button className="btn btn-ghost btn-sm" onClick={onToggleDim} title="Dim everything except Now and Up next">
            {dimRest ? 'Show full board' : 'Dim the rest'}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowShutdown((v) => !v)}>Shutdown checklist</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setCollapsed((v) => !v)}>{collapsed ? '▼' : '▲'}</button>
        </span>
      </div>

      {!collapsed && (
        <>
          {now ? (
            <div className={`now-card ${now.kind}`}>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '6px' }}>
                {badges(now.task, now)}
              </div>
              <div
                className="now-title"
                onClick={() => openItem(now)}
                title="Open card — notes, status, next step"
              >
                {now.task.title}
              </div>
              <div className="now-step">{describe(now)}</div>

              {!form && (
                <div className="now-actions">
                  {now.kind === 'work' && !now.email && (
                    <button className="btn btn-primary" onClick={() => onFocus(now.task)}>◎ Focus</button>
                  )}
                  {now.email && (
                    <a className="btn btn-primary" href={now.task._email.url} target="_blank" rel="noreferrer">Open in Gmail ↗</a>
                  )}
                  <button className={`btn ${now.kind === 'recurring' ? 'btn-primary' : 'btn-secondary'}`} onClick={doneNow}
                    title={now.task._email?.inbox ? 'Archive this email (takes it out of the inbox)' : undefined}>
                    {confirmDone ? 'Sure? ✓ Done' : '✓ Done'}
                  </button>
                  {now.task._email?.inbox && (
                    <button className="btn btn-danger" onClick={spamNow} title="Move to Spam, block the sender, unsubscribe">
                      {confirmSpam ? `Sure? Spam & block ${now.task._email.thread.sender}` : '🚫 Spam'}
                    </button>
                  )}
                  {now.kind === 'work' && (
                    <button className="btn btn-secondary" onClick={() => setForm('waiting')}>⏳ Waiting on others</button>
                  )}
                  {now.kind === 'followup' && (
                    <button className="btn btn-primary" onClick={() => setForm('followup')}>✉ Followed up</button>
                  )}
                  {now.kind !== 'recurring' && (
                    <button className="btn btn-secondary" onClick={revisitNow} title="Can't act on it right now — send it to the back of the line">↻ Revisit next pass</button>
                  )}
                  {now.kind !== 'recurring' && (
                    <button className="btn btn-ghost" onClick={() => openItem(now)}>Open card</button>
                  )}
                </div>
              )}
              {form && (
                <WaitingForm
                  key={`${now.task.id}-${form}`}
                  task={now.task}
                  people={people}
                  followUpOnly={form === 'followup'}
                  onSave={saveForm}
                  onCancel={() => setForm(null)}
                />
              )}
            </div>
          ) : (
            <div className="now-card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
              Nothing in line — everything is done or waiting on someone.
            </div>
          )}

          {upNext.length > 0 && (
            <div className="up-next">
              <div className="plan-slot-label" style={{ marginBottom: '6px' }}>Up next</div>
              {upNext.map((q, i) => (
                <div key={q.task.id} className="up-next-row">
                  <span className="up-next-num">{i + 2}</span>
                  <span style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>{badges(q.task, q)}</span>
                  <span className="up-next-title" onClick={() => openItem(q)} title="Open card">
                    {q.task.title}
                  </span>
                  <span className="up-next-step">{q.revisit ? '↻ ' : ''}{describe(q)}</span>
                  <span style={{ display: 'flex', gap: '2px', marginLeft: 'auto', flexShrink: 0, visibility: canMove(q, -1) || canMove(q, 1) ? 'visible' : 'hidden' }}>
                    <button className="btn btn-ghost btn-sm" style={{ padding: '1px 6px', opacity: canMove(q, -1) ? 1 : 0.25 }} disabled={!canMove(q, -1)} onClick={() => move(q, -1)} title="Move up (only among cards with the same priority and due date)">▲</button>
                    <button className="btn btn-ghost btn-sm" style={{ padding: '1px 6px', opacity: canMove(q, 1) ? 1 : 0.25 }} disabled={!canMove(q, 1)} onClick={() => move(q, 1)} title="Move down (only among cards with the same priority and due date)">▼</button>
                  </span>
                </div>
              ))}
            </div>
          )}

          {showShutdown && <ShutdownChecklist tasks={tasks} onClose={() => setShowShutdown(false)} />}
        </>
      )}

      {openTask && cardProps && (
        <div className="modal-overlay" onClick={() => setOpenTaskId(null)}>
          <div className="modal-box" style={{ maxWidth: '640px', padding: '12px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setOpenTaskId(null)}>✕ Close</button>
            </div>
            <TaskCard
              {...cardProps(openTask)}
              key={openTask.id}
              defaultExpanded
              onFocus={(x) => { setOpenTaskId(null); onFocus(x); }}
            />
          </div>
        </div>
      )}

      {openInbox && email && (
        <div className="modal-overlay" onClick={() => setOpenInbox(null)}>
          <div className="modal-box" style={{ maxWidth: '640px', padding: '16px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)' }}>{openInbox.subject}</div>
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                  {openInbox.fromName} · {openInbox.account}
                </div>
              </div>
              <a href={openInbox.url} target="_blank" rel="noreferrer" style={{ fontSize: '12px', color: 'var(--accent)', whiteSpace: 'nowrap' }}>Open in Gmail ↗</a>
              <button className="btn btn-ghost btn-sm" onClick={() => setOpenInbox(null)}>✕ Close</button>
            </div>
            <EmailCardDetails
              t={openInbox}
              m={email.meta?.[openInbox.id] || {}}
              cardMeta={{ update: email.update, addNote: email.addNote, addAttachment: email.addAttachment, uid, authorName }}
            />
          </div>
        </div>
      )}

      {openEmailId && email && (() => {
        const it = email.items.find((x) => x.threadId === openEmailId);
        if (!it) return null;
        return (
          <div className="modal-overlay" onClick={() => setOpenEmailId(null)}>
            <div className="modal-box" style={{ maxWidth: '640px', padding: '12px' }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn btn-ghost btn-sm" onClick={() => setOpenEmailId(null)}>✕ Close</button>
              </div>
              <ActionCard
                item={it}
                defaultExpanded
                uid={uid}
                authorName={authorName}
                onDone={(id) => { setOpenEmailId(null); email.markDone(id); }}
                onUpdate={email.update}
                onAddNote={email.addNote}
                onAddAttachment={email.addAttachment}
              />
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export { buildQueue };
