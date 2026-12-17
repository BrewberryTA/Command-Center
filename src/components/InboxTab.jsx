// src/components/InboxTab.jsx
// Inbox tab — every connected Gmail inbox in one place, with a Spam button
// that moves the email to Spam, blocks the sender with a Gmail filter and
// unsubscribes when it can. See src/hooks/useInboxes.js.

import { useEffect, useState } from 'react';
import { useInboxes } from '../hooks/useInboxes.js';
import { EmailCardDetails } from './EmailCardDetails.jsx';

const PRI_COLOR = { High: 'var(--red)', Med: 'var(--amber)', Low: 'var(--text-secondary)' };
const STATUS_BADGE = { 'Working on it': 'badge-blue', 'No progress': 'badge-gray', Stuck: 'badge-amber', 'Waiting on': 'badge-amber' };

function fmtDue(due) {
  if (!due) return null;
  const [y, m, d] = String(due).split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return { text: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), overdue: dt < today };
}

function fmtDate(d) {
  if (!d) return '';
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// cardMeta (Dashboard only) turns the row into a to-do card: click to open
// priority / status / due / notes / attachments, plus ✓ Done (archives it).
function ThreadRow({ t, result, selected, onSelect, onSpam, onUndo, compact, cardMeta, onArchive }) {
  const [confirm, setConfirm] = useState(false);
  const [confirmDone, setConfirmDone] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const done = result?.status === 'done';
  const working = result?.status === 'working';
  const isCard = !!cardMeta && !done;
  const m = (cardMeta && cardMeta.meta?.[t.id]) || {};
  const due = fmtDue(m.due);
  const noteCount = (m.notes || []).length;
  const attachCount = (m.attachments || []).length;
  const status = m.status === 'Stuck' ? 'Waiting on' : m.status;
  const doDone = () => {
    if (!confirmDone) { setConfirmDone(true); setTimeout(() => setConfirmDone(false), 4000); return; }
    setConfirmDone(false);
    onArchive?.(t);
  };
  return (
    <div style={{
      background: done ? 'var(--bg-primary)' : 'white',
      border: '1px solid var(--border)', borderRadius: 'var(--radius)',
      ...(isCard ? { borderLeft: `3px solid ${PRI_COLOR[m.priority] || PRI_COLOR.Med}`, boxShadow: 'var(--shadow-sm)' } : {}),
      padding: '10px 12px', marginBottom: '6px', opacity: done ? 0.75 : 1,
    }}>
      <div
        onClick={isCard ? () => setExpanded((x) => !x) : undefined}
        style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', cursor: isCard ? 'pointer' : undefined }}
      >
        {!done && (
          <input type="checkbox" checked={selected} onChange={() => onSelect(t.id)}
            onClick={(e) => e.stopPropagation()}
            aria-label="Select" style={{ marginTop: '3px', flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'baseline' }}>
            <span style={{ fontWeight: t.unread ? 700 : 500, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t.fromName}
            </span>
            {!compact && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {t.sender}
              </span>
            )}
            <span style={{ marginLeft: 'auto', fontSize: '11px', color: 'var(--text-muted)', flexShrink: 0 }}>{fmtDate(t.date)}</span>
          </div>
          <div style={{ fontSize: '13px', fontWeight: t.unread ? 600 : 400, marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t.subject}
          </div>
          {!compact && (
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t.snippet}
            </div>
          )}
          {isCard && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', marginTop: '5px' }}>
              {m.priority && <span className="badge" style={{ fontSize: '10px', color: PRI_COLOR[m.priority] }}>{m.priority}</span>}
              {status && <span className={`badge ${STATUS_BADGE[status] || 'badge-gray'}`} style={{ fontSize: '10px' }}>{status}</span>}
              {due && (
                <span className={`badge ${due.overdue ? 'badge-red' : 'badge-amber'}`} style={{ fontSize: '10px' }}>
                  {due.overdue ? 'Overdue ' : 'Due '}{due.text}
                </span>
              )}
              {noteCount > 0 && <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>💬 {noteCount}</span>}
              {attachCount > 0 && <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>📎 {attachCount}</span>}
            </div>
          )}
        </div>
        {isCard && (
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)', flexShrink: 0, marginTop: '2px' }}>
            {expanded ? '▲' : '▼'}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '8px', paddingLeft: done ? 0 : '24px' }}>
        <a href={t.url} target="_blank" rel="noreferrer" style={{ fontSize: '12px', color: 'var(--accent)', textDecoration: 'none' }}>Open ↗</a>
        {isCard && !working && onArchive && (
          <button className="btn btn-secondary btn-sm" onClick={doDone} title="Done — archives the email (takes it out of the inbox)">
            {confirmDone ? 'Sure? ✓ Done' : '✓ Done'}
          </button>
        )}
        {!done && !working && (confirm ? (
          <>
            <span style={{ fontSize: '12px', wordBreak: 'break-all' }}>Spam &amp; block {t.sender}?</span>
            <button className="btn btn-danger btn-sm" onClick={() => { setConfirm(false); onSpam(t); }}>YES</button>
            <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>CANCEL</button>
          </>
        ) : (
          <button className="btn btn-secondary btn-sm" onClick={() => setConfirm(true)}>🚫 Spam</button>
        ))}
        {result && (
          <span style={{ fontSize: '12px', color: result.status === 'error' ? 'var(--red)' : 'var(--text-secondary)' }}>
            {result.status === 'done' ? '✓ ' : ''}{result.text}
          </span>
        )}
        {result?.link && (
          <a href={result.link} target="_blank" rel="noreferrer noopener" style={{ fontSize: '12px', color: 'var(--accent)' }}>Open unsubscribe page ↗</a>
        )}
        {done && <button className="btn btn-ghost btn-sm" onClick={() => onUndo(t)}>Undo</button>}
      </div>
      {isCard && expanded && <EmailCardDetails t={t} m={m} cardMeta={cardMeta} />}
    </div>
  );
}

function AccountSection({ acct, box, compact = false, excludeIds, cardMeta }) {
  const { tokens, threads, pageTokens, loading, errors, results, connect, removeAccount, load, spam, undo, archive } = box;
  const connected = !!tokens[acct];
  const list = (threads[acct] || []).filter((t) => !excludeIds?.has(t.id));
  const [selected, setSelected] = useState(() => new Set());
  const [bulkConfirm, setBulkConfirm] = useState(false);

  useEffect(() => { if (connected && !threads[acct]) load(acct); }, [connected]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const open = list.filter((t) => results[t.id]?.status !== 'done');
  const spamSelected = async () => {
    setBulkConfirm(false);
    const picks = open.filter((t) => selected.has(t.id));
    setSelected(new Set());
    for (const t of picks) { await spam(t); } // one at a time, so each gets its filter
  };

  return (
    <section style={{ marginBottom: compact ? '16px' : '28px' }}>
      <div className="section-header" style={{ display: 'flex', alignItems: 'center', gap: compact ? '6px' : '10px', flexWrap: 'wrap', marginBottom: compact ? '6px' : '10px' }}>
        <span title={acct} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{compact ? acct.split('@')[0] : acct}</span>
        {connected && <span className="count">{open.length}</span>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          {connected ? (
            <button className="btn btn-ghost btn-sm" onClick={() => load(acct)} disabled={loading[acct]} title="Refresh">{loading[acct] ? '…' : (compact ? '↻' : '↻ Refresh')}</button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={() => connect(acct)}>Connect</button>
          )}
          {!compact && <button className="btn btn-ghost btn-sm" onClick={() => removeAccount(acct)} title="Remove this inbox from Command Center">Remove</button>}
        </span>
      </div>

      {errors[acct] && <div style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '8px' }}>⚠ {errors[acct]}</div>}

      {connected && selected.size > 0 && (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '8px', fontSize: '12px' }}>
          {bulkConfirm ? (
            <>
              <span>Spam &amp; block {selected.size} sender{selected.size > 1 ? 's' : ''}?</span>
              <button className="btn btn-danger btn-sm" onClick={spamSelected}>YES</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setBulkConfirm(false)}>CANCEL</button>
            </>
          ) : (
            <>
              <button className="btn btn-secondary btn-sm" onClick={() => setBulkConfirm(true)}>🚫 Spam selected ({selected.size})</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setSelected(new Set())}>Clear</button>
            </>
          )}
        </div>
      )}

      {!connected ? (
        <div className="empty-state" style={{ fontSize: compact ? '11px' : undefined }}>Not connected this session. Click Connect and pick this account in Google's popup.</div>
      ) : list.length === 0 && !loading[acct] ? (
        <div className="empty-state"><span className="icon">◌</span>Inbox is empty</div>
      ) : (
        <>
          {list.map((t) => (
            <ThreadRow key={t.id} t={t} result={results[t.id]} selected={selected.has(t.id)}
              onSelect={toggle} onSpam={spam} onUndo={undo} compact={compact}
              cardMeta={cardMeta} onArchive={cardMeta ? archive : undefined} />
          ))}
          {pageTokens[acct] && (
            <button className="btn btn-ghost btn-sm" onClick={() => load(acct, true)} disabled={loading[acct]}>Load more</button>
          )}
        </>
      )}
    </section>
  );
}

export function InboxTab() {
  const box = useInboxes();
  return (
    <div style={{ maxWidth: '900px', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '6px' }}>
        <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0 }}>Inboxes</h2>
        <button className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} onClick={() => box.connect()}>+ Add Gmail account</button>
      </div>
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: 0, marginBottom: '18px', lineHeight: 1.5 }}>
        🚫 Spam moves the email to Spam, adds a Gmail filter so that sender goes straight to Trash from now on,
        and unsubscribes when the email offers a way. Filters live in Gmail (Settings → Filters and Blocked Addresses), so they keep working with this app closed.
      </p>
      {box.errors._add && <div style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '12px' }}>⚠ {box.errors._add}</div>}
      {box.accounts.length === 0 ? (
        <div className="empty-state">No inboxes yet. Click "Add Gmail account" and pick an account in Google's popup.</div>
      ) : box.accounts.map((acct) => <AccountSection key={acct} acct={acct} box={box} />)}
    </div>
  );
}

// Compact version for the Dashboard's Email Actions column: every inbox email
// from each connected account, with the Spam button. excludeIds hides threads
// already shown above as action items. `box` is the Dashboard's shared
// useInboxes() so the Now queue sees the same threads.
export function InboxFeed({ box, excludeIds, cardMeta }) {
  return (
    <div style={{ marginTop: '14px', borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
        <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>Inboxes</span>
        <button className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={() => box.connect()}>+ Add account</button>
      </div>
      {box.errors._add && <div style={{ fontSize: '12px', color: 'var(--red)', marginBottom: '8px' }}>⚠ {box.errors._add}</div>}
      {box.accounts.length === 0 ? (
        <div className="empty-state" style={{ fontSize: '11px' }}>Click "+ Add account" and pick a Gmail account to see its inbox here.</div>
      ) : box.accounts.map((acct) => <AccountSection key={acct} acct={acct} box={box} compact excludeIds={excludeIds} cardMeta={cardMeta} />)}
    </div>
  );
}
