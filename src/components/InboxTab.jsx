// src/components/InboxTab.jsx
// Inbox tab — every connected Gmail inbox in one place, with a Spam button
// that moves the email to Spam, blocks the sender with a Gmail filter and
// unsubscribes when it can. See src/hooks/useInboxes.js.

import { useEffect, useState } from 'react';
import { useInboxes } from '../hooks/useInboxes.js';

function fmtDate(d) {
  if (!d) return '';
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function ThreadRow({ t, result, selected, onSelect, onSpam, onUndo }) {
  const [confirm, setConfirm] = useState(false);
  const done = result?.status === 'done';
  const working = result?.status === 'working';
  return (
    <div style={{
      background: done ? 'var(--bg-primary)' : 'white',
      border: '1px solid var(--border)', borderRadius: 'var(--radius)',
      padding: '10px 12px', marginBottom: '6px', opacity: done ? 0.75 : 1,
    }}>
      <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
        {!done && (
          <input type="checkbox" checked={selected} onChange={() => onSelect(t.id)}
            aria-label="Select" style={{ marginTop: '3px', flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'baseline' }}>
            <span style={{ fontWeight: t.unread ? 700 : 500, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t.fromName}
            </span>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {t.sender}
            </span>
            <span style={{ marginLeft: 'auto', fontSize: '11px', color: 'var(--text-muted)', flexShrink: 0 }}>{fmtDate(t.date)}</span>
          </div>
          <div style={{ fontSize: '13px', fontWeight: t.unread ? 600 : 400, marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t.subject}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {t.snippet}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '8px', paddingLeft: done ? 0 : '24px' }}>
        <a href={t.url} target="_blank" rel="noreferrer" style={{ fontSize: '12px', color: 'var(--accent)', textDecoration: 'none' }}>Open ↗</a>
        {!done && !working && (confirm ? (
          <>
            <span style={{ fontSize: '12px' }}>Spam &amp; block {t.sender}?</span>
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
    </div>
  );
}

function AccountSection({ acct, box }) {
  const { tokens, threads, pageTokens, loading, errors, results, connect, removeAccount, load, spam, undo } = box;
  const connected = !!tokens[acct];
  const list = threads[acct] || [];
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
    <section style={{ marginBottom: '28px' }}>
      <div className="section-header" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
        <span>{acct}</span>
        {connected && <span className="count">{open.length}</span>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          {connected ? (
            <button className="btn btn-ghost btn-sm" onClick={() => load(acct)} disabled={loading[acct]}>{loading[acct] ? 'Loading…' : '↻ Refresh'}</button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={() => connect(acct)}>Connect</button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={() => removeAccount(acct)} title="Remove this inbox from Command Center">Remove</button>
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
        <div className="empty-state">Not connected this session. Click Connect and pick this account in Google's popup.</div>
      ) : list.length === 0 && !loading[acct] ? (
        <div className="empty-state"><span className="icon">◌</span>Inbox is empty</div>
      ) : (
        <>
          {list.map((t) => (
            <ThreadRow key={t.id} t={t} result={results[t.id]} selected={selected.has(t.id)}
              onSelect={toggle} onSpam={spam} onUndo={undo} />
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
