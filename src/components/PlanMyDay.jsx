// src/components/PlanMyDay.jsx
// Top-of-Dashboard panel: suggests today's 3 workable cards (hard task, next up, quick win),
// lets you swap any of them, and locks them in by stamping pickedFor/pickSlot
// on the task docs (so the picks follow you across devices). Once locked, the
// rest of the board dims until the 3 are handled. After 4:15pm (or on demand)
// it shows the shutdown checklist.

import { useEffect, useMemo, useState } from 'react';
import { TaskCard } from './TaskCard.jsx';
import {
  SLOTS, slotCandidates, suggestPlan, todayKey, isLiveOpen, isWaiting,
  hasNextStep, isFollowUpDue, toDate, lsGet, lsSet, fmtShortDate,
} from '../lib/workflow.js';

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

export function PlanMyDay({ tasks, onUpdate, onFocus, dimRest, onToggleDim, cardProps }) {
  // Clicking a pick opens its full card (notes, status, next step, complete)
  const [openTaskId, setOpenTaskId] = useState(null);
  const openTask = openTaskId ? tasks.find((x) => x.id === openTaskId) : null;
  const tk = todayKey();
  const picked = tasks.filter((t) => t.type === 'open' && t.pickedFor === tk);
  const locked = picked.length > 0;

  const suggestion = useMemo(() => suggestPlan(tasks), [tasks]);
  const [overrides, setOverrides] = useState({}); // slot -> taskId (before locking)
  const [showShutdown, setShowShutdown] = useState(() => {
    const h = new Date();
    return h.getHours() * 60 + h.getMinutes() >= 16 * 60 + 15;
  });
  const [collapsed, setCollapsed] = useState(false);

  const byId = (id) => tasks.find((t) => t.id === id) || null;

  // Draft plan (before locking): suggestion with any swaps applied
  const draft = {};
  SLOTS.forEach((s) => { draft[s.key] = overrides[s.key] ? byId(overrides[s.key]) : suggestion[s.key]; });

  // Locked plan: from the task docs
  const lockedPlan = {};
  SLOTS.forEach((s) => { lockedPlan[s.key] = picked.find((t) => t.pickSlot === s.key) || null; });
  // Picks stamped without a slot (shouldn't happen) fill empty slots
  picked.filter((t) => !SLOTS.some((s) => s.key === t.pickSlot)).forEach((t) => {
    const empty = SLOTS.find((s) => !lockedPlan[s.key]);
    if (empty) lockedPlan[empty.key] = t;
  });

  const plan = locked ? lockedPlan : draft;

  const lockIn = async () => {
    await Promise.all(
      SLOTS.map((s) => draft[s.key] && onUpdate(draft[s.key].id, { pickedFor: tk, pickSlot: s.key, pickedAsFollowUp: isFollowUpDue(draft[s.key]) }, { silent: true }))
    );
    setOverrides({});
  };

  const reset = async () => {
    // Not locked yet: drop any swaps and start from a fresh suggestion.
    // Locked: clear today's picks so a new 3 can be chosen and locked.
    setOverrides({});
    if (!locked) return;
    await Promise.all(picked.map((t) => onUpdate(t.id, { pickedFor: null, pickSlot: null }, { silent: true })));
  };

  const swapLocked = async (slotKey, newId) => {
    const old = lockedPlan[slotKey];
    if (old) await onUpdate(old.id, { pickedFor: null, pickSlot: null }, { silent: true });
    if (newId) await onUpdate(newId, { pickedFor: tk, pickSlot: slotKey, pickedAsFollowUp: isFollowUpDue(byId(newId)) }, { silent: true });
  };

  // A pick that was chosen as a follow-up and is no longer due has been
  // followed up (its date was pushed out) — that's handled, not blocked.
  const followedUp = (t) => !!t && t.pickedAsFollowUp && isWaiting(t) && !isFollowUpDue(t);
  const isBlockedPick = (t) => !!t && !t.completed && t.status !== 'Done'
    && isWaiting(t) && !isFollowUpDue(t) && !followedUp(t);

  // If a locked pick gets marked Waiting on, it's no longer workable:
  // take it out of today's 3 and fill the slot with the next workable card.
  const blockedPickIds = SLOTS.map((sl) => lockedPlan[sl.key])
    .filter(isBlockedPick).map((t) => t.id).join(',');
  useEffect(() => {
    if (!locked || !blockedPickIds) return;
    const used = new Set(SLOTS.map((sl) => lockedPlan[sl.key]?.id).filter(Boolean));
    SLOTS.forEach((sl) => {
      const t = lockedPlan[sl.key];
      if (!isBlockedPick(t)) return;
      const replacement = slotCandidates(sl.key, tasks, used)[0];
      if (replacement) used.add(replacement.id);
      swapLocked(sl.key, replacement?.id || null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked, blockedPickIds]);

  // Due follow-ups that didn't make today's 3 (the ones in a slot are already shown)
  const pickIds = new Set(SLOTS.map((sl) => plan[sl.key]?.id).filter(Boolean));
  const otherFollowUpsDue = tasks.filter((t) => isFollowUpDue(t) && !pickIds.has(t.id));

  // A pick is handled when it's completed or parked as Done.
  const handled = (t) => !t || t.completed || t.status === 'Done' || followedUp(t);
  const allHandled = locked && SLOTS.every((s) => handled(lockedPlan[s.key]));

  const usedIds = new Set(SLOTS.map((s) => plan[s.key]?.id).filter(Boolean));

  return (
    <div className="plan-panel">
      <div className="plan-head">
        <span>☀ Today's 3 — work you can do now</span>
        {locked && allHandled && <span className="badge badge-green">All 3 handled — pick from the board</span>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {locked && (
            <button className="btn btn-ghost btn-sm" onClick={onToggleDim} title="Dim everything except today's 3">
              {dimRest ? 'Show full board' : 'Dim the rest'}
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={reset} title={locked ? "Clear today's 3 and pick again" : 'Reset to a fresh suggestion'}>Re-plan</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowShutdown((v) => !v)}>Shutdown checklist</button>
          <button className="btn btn-ghost btn-sm" onClick={() => setCollapsed((v) => !v)}>{collapsed ? '▼' : '▲'}</button>
        </span>
      </div>

      {!collapsed && (
        <>
          {otherFollowUpsDue.length > 0 && (
            <div style={{ fontSize: '12px', color: 'var(--amber)', marginBottom: '8px' }}>
              ⏳ {otherFollowUpsDue.length} more follow-up{otherFollowUpsDue.length === 1 ? '' : 's'} due — ✉ in the Waiting strip sends them all to one person at once
            </div>
          )}
          <div className="plan-slots">
            {SLOTS.map((s) => {
              const t = plan[s.key];
              const candidates = slotCandidates(s.key, tasks, new Set([...usedIds].filter((id) => id !== t?.id)));
              const done = locked && !!t && handled(t);
              return (
                <div key={s.key} className={`plan-slot${done ? ' done' : ''}`}>
                  <div className="plan-slot-label" title={s.hint}>{s.label}</div>
                  {t ? (
                    <>
                      <div
                        className="plan-slot-title"
                        onClick={() => cardProps && setOpenTaskId(t.id)}
                        title="Open card — notes, status, next step, mark done"
                        style={{ cursor: cardProps ? 'pointer' : 'default', textDecoration: cardProps ? 'underline dotted' : 'none', textUnderlineOffset: '3px' }}
                      >
                        {done ? '✓ ' : ''}{t.title}
                      </div>
                      <div className="plan-slot-step">
                        {followedUp(t)
                          ? `Followed up — waiting on ${t.waitingOn || '?'} until ${fmtShortDate(t.followUpDate)}`
                          : isWaiting(t)
                          ? `✉ Follow up with ${t.waitingOn || 'who?'}${t.waitingFor ? ` — ${t.waitingFor}` : ''}`
                          : hasNextStep(t) ? `→ ${t.nextStep}` : 'No next step — first job is to write one'}
                      </div>
                    </>
                  ) : (
                    <div className="plan-slot-step">Nothing fits this slot right now.</div>
                  )}
                  <div style={{ display: 'flex', gap: '6px', marginTop: 'auto', flexWrap: 'wrap' }}>
                    {t && !done && !isWaiting(t) && (
                      <button className="btn btn-primary btn-sm" onClick={() => onFocus(t)}>◎ Focus</button>
                    )}
                    <select
                      className="input"
                      value=""
                      onChange={(e) => {
                        const id = e.target.value;
                        if (!id) return;
                        if (locked) swapLocked(s.key, id);
                        else setOverrides((o) => ({ ...o, [s.key]: id }));
                      }}
                      style={{ fontSize: '11px', padding: '3px 6px', width: 'auto', flex: 1, minWidth: 0 }}
                    >
                      <option value="">Swap…</option>
                      {candidates.slice(0, 25).map((c) => (
                        <option key={c.id} value={c.id}>[{c.priority || 'Med'}] {c.title}</option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
          {!locked && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px' }}>
              <button className="btn btn-primary btn-sm" onClick={lockIn} disabled={!SLOTS.some((s) => draft[s.key])}>
                Lock in today's 3
              </button>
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
    </div>
  );
}
