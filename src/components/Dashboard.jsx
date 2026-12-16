// src/components/Dashboard.jsx
import { useState } from 'react';
import { TaskCard } from './TaskCard.jsx';
import { exportTodayToPDF } from '../lib/pdfExport.js';
import { ClaudeAssist } from './ClaudeAssist.jsx';
import { BriefMe } from './BriefMe.jsx';
import { EmailActionsColumn, useMergedEmailActions } from './EmailActionsColumn.jsx';
import { WaitingStrip } from './WaitingStrip.jsx';
import { NowQueue } from './NowQueue.jsx';
import { FocusMode, loadFocusState } from './FocusMode.jsx';
import { isParkedWaiting, buildQueue, inboxToTask, lsGet, lsSet } from '../lib/workflow.js';
import { useInboxes } from '../hooks/useInboxes.js';

function SectionHeader({ title, color, count }) {
  return (
    <div className="section-header" style={{ color: color || 'var(--text-secondary)' }}>
      <span>{title}</span>
      <span className="count">{count}</span>
    </div>
  );
}

function EmptySection({ message }) {
  return (
    <div className="empty-state">
      <span className="icon">◌</span>
      {message}
    </div>
  );
}

function SkeletonCard() {
  return <div className="skeleton" style={{ height: '62px', marginBottom: '8px', borderRadius: 'var(--radius)' }} />;
}

// Shown on the Dashboard itself when a linked Google account's session has
// expired and silent auto-reconnect (see useCalendar.js) failed or was
// blocked by the browser. Previously this state was only surfaced in the
// Calendar tab's side panel, which is easy to miss if you work Dashboard-first.
function CalendarReconnectBanner({ accounts, onReconnect }) {
  if (accounts.length === 0) return null;
  return (
    <div style={{
      background: 'rgba(217, 119, 6, 0.08)', border: '1px solid var(--amber)',
      borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: '16px',
      fontSize: '13px', color: 'var(--amber)', display: 'flex', gap: '10px',
      alignItems: 'center', flexWrap: 'wrap',
    }}>
      <span>
        ⚠ Google Calendar {accounts.length === 1 ? 'session' : 'sessions'} expired
        {accounts.length === 1 ? ` for ${accounts[0]}` : ` for ${accounts.length} accounts`}
      </span>
      {accounts.map((email) => (
        <button
          key={email}
          className="btn btn-secondary btn-sm"
          onClick={() => onReconnect?.(email)}
          style={{ fontSize: '11px', padding: '3px 10px' }}
        >
          Reconnect {email}
        </button>
      ))}
    </div>
  );
}

function GCalEventCard({ evt, isComplete, onToggle }) {
  const time = evt.startDate
    ? new Date(evt.startDate).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
    : '';

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const evtDate = evt.startDate ? new Date(evt.startDate) : null;
  const isPast = evtDate && evtDate < today;

  return (
    <div style={{
      background: 'white',
      border: '1px solid var(--border)',
      borderLeft: `3px solid ${isComplete ? 'var(--green)' : (evt._color || 'var(--accent)')}`,
      borderRadius: 'var(--radius)',
      padding: '10px 14px',
      marginBottom: '8px',
      boxShadow: 'var(--shadow-sm)',
      display: 'flex',
      alignItems: 'center',
      gap: '12px',
      opacity: isComplete ? 0.6 : 1,
      transition: 'all 200ms ease',
    }}>
      <div
        onClick={() => onToggle(evt.id, evt.title, isComplete)}
        style={{
          width: '18px', height: '18px', minWidth: '18px',
          border: `2px solid ${isComplete ? 'var(--green)' : 'var(--border-active)'}`,
          borderRadius: '4px',
          background: isComplete ? 'var(--green)' : 'white',
          cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '11px', color: 'white', fontWeight: 'bold',
          transition: 'all 150ms ease', flexShrink: 0,
        }}
      >
        {isComplete ? '✓' : ''}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{
            fontWeight: 600, fontSize: '13px',
            color: isComplete ? 'var(--text-muted)' : 'var(--text-primary)',
            textDecoration: isComplete ? 'line-through' : 'none',
          }}>
            {evt.title}
          </span>
          <span className="badge badge-blue" style={{ fontSize: '10px' }}>GCal</span>
          {isPast && !isComplete && (
            <span className="badge badge-amber" style={{ fontSize: '10px' }}>↩ From {evtDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
          )}
          {time && (
            <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>@ {time}</span>
          )}
          {evt.duration && (
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>⏱ {evt.duration}m</span>
          )}
        </div>
        {evt._accountEmail && (
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
            {evt._accountEmail}
          </div>
        )}
      </div>
      <ClaudeAssist task={{ title: evt.title, type: 'calendar event', notes: [] }} />
    </div>
  );
}

export function Dashboard({
  todayTasks,
  allTasks = [],
  calendarEvents = [],
  gcalCompletions = {},
  onGCalToggle,
  loading,
  uid,
  onUpdate,
  onToggleComplete,
  onAddNote,
  onAddAttachment,
  onDelete,
  authorName,
  linkedAccounts = [],
  accountTokens = {},
  onRefreshToken,
}) {
  const { open = [], events = [], daily = [], weekly = [], monthly = [], rolledOver = [] } = todayTasks || {};

  const [taskSort, setTaskSort] = useState('dueDate');
  // Reopen an in-progress focus block after a page refresh
  const [focusTaskId, setFocusTaskId] = useState(() => loadFocusState()?.taskId || null);
  const [dimRest, setDimRest] = useState(() => lsGet('cc.dimRest', true));
  const toggleDim = () => { lsSet('cc.dimRest', !dimRest); setDimRest(!dimRest); };
  // Now + Up next: recurring items due today first, then workable cards in priority order
  const email = useMergedEmailActions(uid);
  // Every email in each connected inbox joins the email slot too (threads
  // already listed as action items are skipped so nothing shows twice).
  const inbox = useInboxes();
  const actionIds = new Set(email.items.map((i) => i.threadId));
  const inboxItems = inbox.accounts
    .filter((a) => inbox.tokens[a])
    .flatMap((a) => inbox.threads[a] || [])
    .filter((t) => !actionIds.has(t.id) && !['done', 'working'].includes(inbox.results[t.id]?.status))
    .map((t) => inboxToTask(t, email.meta?.[t.id]));
  const inboxOffline = inbox.accounts.filter((a) => !inbox.tokens[a]);
  const queue = buildQueue(allTasks, todayTasks, email.connected ? email.items : [], inboxItems);
  const queueTopIds = new Set(queue.slice(0, 6).map((q) => q.task.id));

  // Names already used in "Waiting on" (for autocomplete), Matt first
  const people = Array.from(new Set(['Matt', ...allTasks.map((t) => (t.waitingOn || '').trim()).filter(Boolean)]));

  const startFocus = () => {
    const first = queue.find((q) => q.kind === 'work');
    if (first) setFocusTaskId(first.task.id);
  };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const seen = new Set();
  const relevantGCalEvents = calendarEvents.filter((e) => {
    if (!e.startDate) return false;
    if (!e.title || e.title === '(No title)') return false;
    const d = new Date(e.startDate);
    const isToday = d >= today && d < tomorrow;
    const isPastAndIncomplete = d < today && !gcalCompletions[e.id];
    if (!isToday && !isPastAndIncomplete) return false;
    const uniqueKey = `${e.title}__${d.toISOString()}`;
    if (seen.has(uniqueKey)) return false;
    seen.add(uniqueKey);
    return true;
  }).sort((a, b) => new Date(a.startDate) - new Date(b.startDate));

  const sortByPriority = (tasks) => {
    const order = { High: 0, Med: 1, Low: 2 };
    return [...tasks].sort((a, b) => (order[a.priority] ?? 1) - (order[b.priority] ?? 1));
  };

  const sortByDateAdded = (tasks) => {
    return [...tasks].sort((a, b) => {
      const ca = a.createdAt ? new Date(a.createdAt) : new Date(8640000000000000);
      const cb = b.createdAt ? new Date(b.createdAt) : new Date(8640000000000000);
      return ca - cb;
    });
  };

  // Open Tasks now includes future-dated and no-due-date items alongside
  // today's, so a due-date sort is what actually surfaces "what's next"
  // once today's list is cleared. No due date sorts to the end.
  const sortByDueDate = (tasks) => {
    const far = new Date(8640000000000000);
    return [...tasks].sort((a, b) => {
      const da = a.dueDate ? new Date(a.dueDate) : far;
      const db = b.dueDate ? new Date(b.dueDate) : far;
      return da - db;
    });
  };

  const sortByTime = (tasks) => {
    return [...tasks].sort((a, b) => {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return new Date(a.dueDate) - new Date(b.dueDate);
    });
  };

  const sortTasksColumn = (tasks) => {
    if (taskSort === 'dateAdded') return sortByDateAdded(tasks);
    return sortByDueDate(tasks);
  };

  // Priority columns: every open task plus anything in the (rarely used)
  // past-due Rolled Over bucket, de-duplicated, split by priority. Rolled
  // tasks keep their orange Rolled badge/border from TaskCard. A task with
  // no priority set lands in Med, matching sortByPriority's fallback.
  const priorityPool = [];
  const poolIds = new Set();
  [...rolledOver, ...open].forEach((t) => {
    if (poolIds.has(t.id)) return;
    // Waiting cards with a future follow-up date live in the Waiting strip;
    // they come back to their column on the follow-up date.
    if (isParkedWaiting(t)) return;
    poolIds.add(t.id);
    priorityPool.push(t);
  });
  const priorityOf = (t) => (t.priority === 'High' || t.priority === 'Low' ? t.priority : 'Med');
  const priorityColumns = [
    { key: 'Low', title: 'Low Priority', color: 'var(--text-secondary)' },
    { key: 'Med', title: 'Med Priority', color: 'var(--amber)' },
    { key: 'High', title: 'High Priority', color: 'var(--red)' },
  ].map((col) => ({
    ...col,
    tasks: sortTasksColumn(priorityPool.filter((t) => priorityOf(t) === col.key)),
  }));

  const handleExportPDF = async () => {
    try {
      await exportTodayToPDF({
        rolledOver, openTasks: sortByPriority(open),
        events: sortByTime(events), dailyItems: daily,
        weeklyItems: weekly, monthlyItems: monthly,
      });
    } catch (err) {
      console.error('PDF export failed:', err);
    }
  };

  const taskCardProps = (task) => ({
    key: task.id, task, uid, onUpdate, onToggleComplete,
    onAddNote, onAddAttachment, onDelete, authorName,
    onFocus: (t) => setFocusTaskId(t.id), people,
  });

  if (loading) {
    return <div>{[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}</div>;
  }

  const gcalEventCount = relevantGCalEvents.filter(e => !gcalCompletions[e.id]).length;
  const disconnectedAccounts = linkedAccounts.filter((email) => !accountTokens[email]);

  return (
    <div>
      <CalendarReconnectBanner accounts={disconnectedAccounts} onReconnect={onRefreshToken} />

      <NowQueue
        queue={queue}
        tasks={allTasks}
        onUpdate={onUpdate}
        onToggleComplete={onToggleComplete}
        onFocus={(t) => setFocusTaskId(t.id)}
        cardProps={taskCardProps}
        people={people}
        dimRest={dimRest}
        onToggleDim={toggleDim}
        email={email}
        inbox={inbox}
        inboxOffline={inboxOffline}
        uid={uid}
        authorName={authorName}
      />

      <WaitingStrip
        tasks={allTasks}
        cardProps={taskCardProps}
        authorName={authorName}
        onAddNote={onAddNote}
      />

      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <select
          className="input"
          value={taskSort}
          onChange={(e) => setTaskSort(e.target.value)}
          title="Sort tasks within each priority column"
          style={{
            fontSize: '11px',
            padding: '4px 8px',
            minWidth: 0,
            width: 'auto',
            marginRight: 'auto',
            fontFamily: 'var(--font-mono)',
            textTransform: 'none',
          }}
        >
          <option value="dueDate">Sort tasks: Due Date</option>
          <option value="dateAdded">Sort tasks: Date Added</option>
        </select>
        <button className="btn btn-primary" onClick={startFocus} title="Start a focus block on today's hard task">◎ START FOCUS</button>
        <button className="btn btn-ghost" onClick={handleExportPDF}>📄 EXPORT TO PDF</button>
        <BriefMe allTasks={allTasks} todayTasks={todayTasks} calendarEvents={calendarEvents} />
      </div>

      <div className="dashboard-swipe-hint">
        <span>← swipe between Low / Med / High / Email / Recurring / Calendar →</span>
      </div>

      <div className="dashboard-columns">
        {priorityColumns.map((col) => (
          <div className="dashboard-column" key={col.key}>
            <div
              className="dashboard-column-title"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', color: col.color, borderBottomColor: col.color }}
            >
              <span>{col.title}</span>
              <span className="count" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{col.tasks.length}</span>
            </div>
            {col.tasks.length === 0
              ? <EmptySection message={`No ${col.key.toLowerCase()} priority tasks`} />
              : col.tasks.map((task) => {
                  const dim = dimRest && !queueTopIds.has(task.id) && !task.completed;
                  return (
                    <div key={task.id} className={dim ? 'dimmed-card' : undefined}>
                      <TaskCard {...taskCardProps(task)} />
                    </div>
                  );
                })
            }
          </div>
        ))}

        <EmailActionsColumn uid={uid} authorName={authorName} email={email} inbox={inbox} />

        <div className="dashboard-column">
          <div className="dashboard-column-title">Recurring</div>

          <section style={{ marginBottom: '24px' }}>
            <SectionHeader title="Daily Items" color="var(--green)" count={daily.length} />
            {daily.length === 0
              ? <EmptySection message="No daily items configured — add them in the Tasks tab" />
              : daily.map((task) => <TaskCard {...taskCardProps(task)} />)
            }
          </section>

          <section style={{ marginBottom: '24px' }}>
            <SectionHeader title="Weekly Items" color="var(--accent-2)" count={weekly.length} />
            {weekly.length === 0
              ? <EmptySection message="No weekly items for today — add them in the Tasks tab" />
              : weekly.map((task) => <TaskCard {...taskCardProps(task)} />)
            }
          </section>

          <section style={{ marginBottom: '24px' }}>
            <SectionHeader title="Monthly Items" color="var(--amber)" count={monthly.length} />
            {monthly.length === 0
              ? <EmptySection message="No monthly items for today — add them in the Tasks tab" />
              : monthly.map((task) => <TaskCard {...taskCardProps(task)} />)
            }
          </section>
        </div>

        <div className="dashboard-column">
          <div className="dashboard-column-title">Calendar</div>

          <section style={{ marginBottom: '24px' }}>
            <SectionHeader
              title="Calendar Events"
              color="var(--accent)"
              count={events.length + gcalEventCount}
            />
            {events.length === 0 && relevantGCalEvents.length === 0 ? (
              <EmptySection message="No events scheduled today" />
            ) : (
              <>
                {sortByTime(events).map((task) => <TaskCard {...taskCardProps(task)} />)}
                {relevantGCalEvents
                  .filter((evt) => !gcalCompletions[evt.id])
                  .map((evt) => (
                    <GCalEventCard
                      key={`${evt._accountEmail}__${evt.id}`}
                      evt={evt}
                      isComplete={false}
                      onToggle={onGCalToggle}
                    />
                  ))}
              </>
            )}
          </section>
        </div>
      </div>

      {focusTaskId && (
        <FocusMode
          initialTaskId={focusTaskId}
          tasks={allTasks}
          todayTasks={todayTasks}
          onUpdate={onUpdate}
          onAddNote={onAddNote}
          onToggleComplete={onToggleComplete}
          authorName={authorName}
          upNext={queue.filter((q) => q.kind === 'work').slice(0, 6).map((q) => q.task)}
          onClose={() => setFocusTaskId(null)}
        />
      )}
    </div>
  );
}
