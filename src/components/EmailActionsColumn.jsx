// src/components/EmailActionsColumn.jsx
// Dashboard column listing work-email action items (Gmail label `Action`).
// See src/hooks/useEmailActions.js for how the brief and this column connect.

import { useState } from 'react';
import { useEmailActions, WORK_EMAIL } from '../hooks/useEmailActions.js';
import { useEmailActionMeta } from '../hooks/useEmailActionMeta.js';
import { NotesLog } from './NotesLog.jsx';
import { FileUpload } from './FileUpload.jsx';
import { ClaudeAssist } from './ClaudeAssist.jsx';
import { InboxFeed } from './InboxTab.jsx';

const STATUS_BADGE = { 'Working on it': 'badge-blue', 'No progress': 'badge-gray', Stuck: 'badge-amber', 'Waiting on': 'badge-amber' };
const PRI_COLOR = { High: 'var(--red)', Med: 'var(--amber)', Low: 'var(--text-secondary)' };

function fmtDue(due) {
  if (!due) return null;
  const [y, m, d] = due.split('-').map(Number);
  if (!y || !m || !d) return due;
  const dt = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const overdue = dt < today;
  return {
    text: dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
    overdue,
  };
}

export function ActionCard({ item, onDone, uid, authorName, onUpdate, onAddNote, onAddAttachment, defaultExpanded = false }) {
  const due = fmtDue(item.due);
  const [expanded, setExpanded] = useState(defaultExpanded);
  // Same "Mark done? YES / CANCEL" confirmation as the priority columns
  // (TaskCard) — a mis-tap would otherwise move the email to Action/Done.
  const [confirmDone, setConfirmDone] = useState(false);
  const handleCheckboxClick = (e) => {
    e.stopPropagation();
    if (!confirmDone) {
      setConfirmDone(true);
      setTimeout(() => setConfirmDone(false), 4000);
      return;
    }
    setConfirmDone(false);
    onDone(item.threadId);
  };
  const noteCount = item.notes.length;
  const attachCount = item.attachments.length;
  // ClaudeAssist / NotesLog build their prompt from these task-shaped fields.
  const taskLike = {
    title: `${item.action}${item.from ? ` (email from ${item.from}${item.subject ? `, subject "${item.subject}"` : ''})` : ''}`,
    type: 'email action',
    priority: item.priority,
    notes: item.notes,
  };
  return (
    <div style={{
      background: 'white', border: '1px solid var(--border)',
      borderLeft: `3px solid ${PRI_COLOR[item.priority] || 'var(--accent)'}`,
      borderRadius: 'var(--radius)', marginBottom: '8px',
      boxShadow: 'var(--shadow-sm)',
    }}>
      <div
        onClick={() => setExpanded((x) => !x)}
        style={{ padding: '10px 12px', display: 'flex', gap: '10px', alignItems: 'flex-start', cursor: 'pointer' }}
      >
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <button
            onClick={handleCheckboxClick}
            title="Mark done (moves the email to Action/Done)"
            aria-label="Mark done"
            style={{
              width: '18px', height: '18px', minWidth: '18px', marginTop: '2px',
              border: `2px solid ${confirmDone ? 'var(--accent)' : 'var(--border-active)'}`, borderRadius: '4px',
              background: 'white', cursor: 'pointer', padding: 0,
            }}
          />
          {confirmDone && (
            <div className="confirm-complete-popover" onClick={(e) => e.stopPropagation()}>
              <span>Mark done?</span>
              <button
                className="btn btn-primary"
                style={{ padding: '2px 7px', fontSize: '10px' }}
                onClick={handleCheckboxClick}
              >
                YES
              </button>
              <button
                className="btn btn-ghost"
                style={{ padding: '2px 7px', fontSize: '10px' }}
                onClick={() => setConfirmDone(false)}
              >
                CANCEL
              </button>
            </div>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.35 }}>
            {item.action}
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '5px' }}>
            {item.project && <span className="badge badge-blue" style={{ fontSize: '10px' }}>{item.project}</span>}
            {item.status && (
              <span className={`badge ${STATUS_BADGE[item.status] || 'badge-gray'}`} style={{ fontSize: '10px' }}>{item.status}</span>
            )}
            {due && (
              <span className={`badge ${due.overdue ? 'badge-red' : 'badge-amber'}`} style={{ fontSize: '10px' }}>
                {due.overdue ? 'Overdue ' : 'Due '}{due.text}
              </span>
            )}
            {!item.fromBrief && <span className="badge" style={{ fontSize: '10px' }}>labeled manually</span>}
            {noteCount > 0 && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>💬 {noteCount}</span>
            )}
            {attachCount > 0 && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>📎 {attachCount}</span>
            )}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {item.from}{item.subject && item.subject !== item.action ? ` · ${item.subject}` : ''}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px', flexShrink: 0 }}>
          <a href={item.url} target="_blank" rel="noreferrer" title="Open in Gmail"
            onClick={(e) => e.stopPropagation()}
            style={{ fontSize: '11px', color: 'var(--accent)', textDecoration: 'none', whiteSpace: 'nowrap', marginTop: '2px' }}>
            Open ↗
          </a>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
            {expanded ? '▲' : '▼'}
          </span>
        </div>
      </div>

      {expanded && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ borderTop: '1px solid var(--border)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '14px' }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px' }}>
            <div>
              <label>Priority</label>
              <select className="input" value={item.priority || 'Med'}
                onChange={(e) => onUpdate(item.threadId, { priority: e.target.value })}>
                <option>High</option>
                <option>Med</option>
                <option>Low</option>
              </select>
            </div>
            <div>
              <label>Status</label>
              <select className="input" value={item.status === 'Stuck' ? 'Waiting on' : (item.status || 'No progress')}
                onChange={(e) => onUpdate(item.threadId, { status: e.target.value })}>
                <option>Working on it</option>
                <option>No progress</option>
                <option>Waiting on</option>
              </select>
            </div>
            <div>
              <label>Due Date</label>
              <input className="input" type="date" value={item.due || ''}
                onChange={(e) => onUpdate(item.threadId, { due: e.target.value })} />
            </div>
          </div>
          {item.overridden && (
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '-6px' }}>
              Changes here show in Command Center only; the daily brief email keeps its own priority and due date.
            </div>
          )}

          <ClaudeAssist task={taskLike} />

          <div>
            <div className="section-header" style={{ marginBottom: '8px' }}>
              💬 Notes
              <span className="count">{noteCount}</span>
            </div>
            <NotesLog
              task={taskLike}
              notes={item.notes}
              onAddNote={(text, author) => onAddNote(item.threadId, text, author)}
              authorName={authorName}
            />
          </div>

          <div>
            <div className="section-header" style={{ marginBottom: '8px' }}>
              📎 Attachments
              <span className="count">{attachCount}</span>
            </div>
            <FileUpload
              uid={uid}
              taskId={`email-${item.threadId}`}
              attachments={item.attachments}
              onAttachmentAdded={(att) => onAddAttachment(item.threadId, att)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// One place that loads the email action items (Gmail) and layers Steve's own
// edits (notes, status, priority/due overrides, waiting / revisit) on top.
// The Dashboard calls this once and shares it with this column and the
// Now / Up next queue.
export function useMergedEmailActions(uid) {
  const gmail = useEmailActions();
  const { meta, error: metaError, update, addNote, addAttachment } = useEmailActionMeta(uid);
  const rank = { High: 0, Med: 1, Low: 2 };
  const items = gmail.items.map((it) => {
    const m = meta[it.threadId] || {};
    return {
      ...it,
      priority: m.priority || it.priority,
      due: m.due !== undefined ? m.due : it.due,
      status: m.status || '',
      waitingOn: m.waitingOn || '',
      waitingFor: m.waitingFor || '',
      fallback: m.fallback || '',
      followUpDate: m.followUpDate || null,   // ms since epoch
      revisitAt: m.revisitAt || null,         // ms since epoch
      notes: m.notes || [],
      attachments: m.attachments || [],
      overridden: (m.priority && m.priority !== it.priority) || (m.due !== undefined && m.due !== it.due),
    };
  }).sort((a, b) =>
    (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1)
    || (a.due || '9999').localeCompare(b.due || '9999'));
  return { ...gmail, items, meta, metaError, update, addNote, addAttachment };
}

export function EmailActionsColumn({ uid, authorName, email, inbox }) {
  const { connected, account, items, loading, error, briefDate, connect, refresh, markDone, wrongAccount,
    metaError, update, addNote, addAttachment } = email;
  return (
    <div className="dashboard-column">
      <div className="dashboard-column-title" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
        color: 'var(--accent)', borderBottomColor: 'var(--accent)',
      }}>
        <span>Email Actions</span>
        <span style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {connected && (
            <button onClick={refresh} title="Refresh" disabled={loading}
              style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: '12px', color: 'var(--text-secondary)', padding: 0 }}>
              {loading ? '…' : '↻'}
            </button>
          )}
          <span className="count" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{items.length}</span>
        </span>
      </div>

      {!connected ? (
        <div className="empty-state" style={{ flexDirection: 'column', gap: '10px' }}>
          <span>Connect your work inbox to see email action items.</span>
          <button className="btn btn-secondary btn-sm" onClick={() => connect(true)}>
            Connect {WORK_EMAIL}
          </button>
        </div>
      ) : (
        <>
          {wrongAccount && (
            <div style={{ fontSize: '12px', color: 'var(--amber)', marginBottom: '10px' }}>
              ⚠ Connected as {account}. Reconnect with {WORK_EMAIL}.{' '}
              <button className="btn btn-ghost btn-sm" onClick={() => connect(true)}>Switch</button>
            </div>
          )}
          {metaError && (
            <div style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '10px' }}>⚠ Couldn't save: {metaError}</div>
          )}
          {error && (
            <div style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '10px' }}>
              ⚠ {error}{' '}
              {/expired/.test(error) && <button className="btn btn-ghost btn-sm" onClick={() => connect(true)}>Reconnect</button>}
            </div>
          )}
          {items.length === 0 && !loading
            ? <div className="empty-state"><span className="icon">◌</span>No open email actions</div>
            : items.map((it) => (
                <ActionCard key={it.threadId} item={it} onDone={markDone} uid={uid} authorName={authorName}
                  onUpdate={update} onAddNote={addNote} onAddAttachment={addAttachment} />
              ))}
          {briefDate && (
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px' }}>
              From brief of {briefDate.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
            </div>
          )}
        </>
      )}

      <InboxFeed
        box={inbox}
        excludeIds={new Set(items.map((i) => i.threadId))}
        cardMeta={{ meta: email.meta || {}, update, addNote, addAttachment, uid, authorName }}
      />
    </div>
  );
}
