// src/components/EmailActionsColumn.jsx
// Dashboard column listing work-email action items (Gmail label `Action`).
// See src/hooks/useEmailActions.js for how the brief and this column connect.

import { useState } from 'react';
import { useEmailActions, WORK_EMAIL } from '../hooks/useEmailActions.js';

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

function ActionCard({ item, onDone }) {
  const due = fmtDue(item.due);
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
  return (
    <div style={{
      background: 'white', border: '1px solid var(--border)',
      borderLeft: `3px solid ${PRI_COLOR[item.priority] || 'var(--accent)'}`,
      borderRadius: 'var(--radius)', padding: '10px 12px', marginBottom: '8px',
      boxShadow: 'var(--shadow-sm)', display: 'flex', gap: '10px', alignItems: 'flex-start',
    }}>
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
          {due && (
            <span className={`badge ${due.overdue ? 'badge-red' : 'badge-amber'}`} style={{ fontSize: '10px' }}>
              {due.overdue ? 'Overdue ' : 'Due '}{due.text}
            </span>
          )}
          {!item.fromBrief && <span className="badge" style={{ fontSize: '10px' }}>labeled manually</span>}
        </div>
        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {item.from}{item.subject && item.subject !== item.action ? ` · ${item.subject}` : ''}
        </div>
      </div>
      <a href={item.url} target="_blank" rel="noreferrer" title="Open in Gmail"
        style={{ fontSize: '11px', color: 'var(--accent)', textDecoration: 'none', whiteSpace: 'nowrap', marginTop: '2px' }}>
        Open ↗
      </a>
    </div>
  );
}

export function EmailActionsColumn() {
  const { connected, account, items, loading, error, briefDate, connect, refresh, markDone, wrongAccount } = useEmailActions();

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
          {error && (
            <div style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '10px' }}>
              ⚠ {error}{' '}
              {/expired/.test(error) && <button className="btn btn-ghost btn-sm" onClick={() => connect(true)}>Reconnect</button>}
            </div>
          )}
          {items.length === 0 && !loading
            ? <div className="empty-state"><span className="icon">◌</span>No open email actions</div>
            : items.map((it) => <ActionCard key={it.threadId} item={it} onDone={markDone} />)}
          {briefDate && (
            <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px' }}>
              From brief of {briefDate.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
