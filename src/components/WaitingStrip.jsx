// src/components/WaitingStrip.jsx
// Compact strip across the top of the Dashboard listing every card that is
// "Waiting on" someone, grouped by person, sorted by follow-up date. Each
// person gets an Email button that builds one numbered request email.

import { useState } from 'react';
import { TaskCard } from './TaskCard.jsx';
import {
  isWaiting, isFollowUpDue, daysWaiting, fmtShortDate, toDate,
  buildWaitingEmail, gmailComposeUrl, lsGet, lsSet,
} from '../lib/workflow.js';

const SEND_FROM = 'steve@darkskycapital.com';

function EmailModal({ person, items, authorName, onAddNote, onClose }) {
  const firstName = (authorName || 'Steve').split(/\s+/)[0];
  const initial = buildWaitingEmail(person, items, firstName);
  const toKey = `cc.contactEmail.${person.toLowerCase()}`;
  const [to, setTo] = useState(lsGet(toKey, ''));
  const [subject, setSubject] = useState(initial.subject);
  const [body, setBody] = useState(initial.body);
  const [logNotes, setLogNotes] = useState(true);
  const [copied, setCopied] = useState(false);
  const missing = items.filter((t) => !t.waitingFor || !t.followUpDate || !t.fallback).length;

  const open = async () => {
    lsSet(toKey, to.trim());
    window.open(gmailComposeUrl({ to: to.trim(), subject, body, account: SEND_FROM }), '_blank');
    if (logNotes) {
      const stamp = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      await Promise.all(items.map((t) => onAddNote(t.id, `Emailed ${person} about this (${stamp}).`, authorName)));
    }
    onClose();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked */ }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: '680px', padding: '20px 22px' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h3 style={{ fontSize: '16px', fontWeight: 700 }}>✉ Email {person} — {items.length} item{items.length === 1 ? '' : 's'}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
        </div>
        {missing > 0 && (
          <div style={{ fontSize: '12px', color: 'var(--amber)', background: 'var(--amber-light)', padding: '8px 10px', borderRadius: 'var(--radius-sm)', marginBottom: '12px' }}>
            {missing} item{missing === 1 ? ' is' : 's are'} missing a "what", follow-up date or fallback — look for the [brackets] and fill them in below, or on the card.
          </div>
        )}
        <label>To</label>
        <input className="input" value={to} onChange={(e) => setTo(e.target.value)} placeholder={`${person}'s email (remembered on this browser)`} style={{ marginBottom: '10px' }} />
        <label>Subject</label>
        <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} style={{ marginBottom: '10px' }} />
        <label>Body</label>
        <textarea className="input" value={body} onChange={(e) => setBody(e.target.value)} rows={14} style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', marginBottom: '10px' }} />
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', textTransform: 'none', fontSize: '12px', marginBottom: '14px' }}>
          <input type="checkbox" checked={logNotes} onChange={(e) => setLogNotes(e.target.checked)} />
          Add an "Emailed {person}" note to each card
        </label>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button className="btn btn-ghost" onClick={copy}>{copied ? 'Copied ✓' : 'Copy text'}</button>
          <button className="btn btn-primary" onClick={open}>Open in Gmail ({SEND_FROM})</button>
        </div>
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '10px' }}>
          Opens a Gmail compose window — nothing is sent until you hit Send there.
        </p>
      </div>
    </div>
  );
}

export function WaitingStrip({ tasks, cardProps, authorName, onAddNote }) {
  const [openTask, setOpenTask] = useState(null);
  const [emailFor, setEmailFor] = useState(null);
  const [collapsed, setCollapsed] = useState(lsGet('cc.waitingCollapsed', false));

  const waiting = tasks.filter((t) => isWaiting(t) && !t.completed);
  if (waiting.length === 0) return null;

  const far = 8640000000000000;
  const groups = {};
  waiting.forEach((t) => {
    const who = (t.waitingOn || '').trim() || 'Who? (not set)';
    (groups[who] = groups[who] || []).push(t);
  });
  Object.values(groups).forEach((list) =>
    list.sort((a, b) => (toDate(a.followUpDate)?.getTime() ?? far) - (toDate(b.followUpDate)?.getTime() ?? far))
  );
  const people = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  const dueCount = waiting.filter((t) => isFollowUpDue(t)).length;
  const liveOpenTask = openTask ? tasks.find((t) => t.id === openTask) : null;

  const toggle = () => { lsSet('cc.waitingCollapsed', !collapsed); setCollapsed(!collapsed); };

  return (
    <div className="waiting-strip">
      <div className="waiting-strip-head" onClick={toggle}>
        <span>⏳ Waiting on others</span>
        <span className="count">{waiting.length}</span>
        {dueCount > 0 && <span className="badge badge-red">{dueCount} to follow up</span>}
        <span style={{ marginLeft: 'auto', fontSize: '11px', color: 'var(--text-muted)' }}>{collapsed ? '▼ show' : '▲ hide'}</span>
      </div>

      {!collapsed && (
        <div className="waiting-strip-groups">
          {people.map((who) => (
            <div className="waiting-group" key={who}>
              <div className="waiting-group-head">
                <strong>{who}</strong>
                <span className="count">{groups[who].length}</span>
                {who !== 'Who? (not set)' && (
                  <button className="btn btn-secondary btn-sm" style={{ marginLeft: 'auto', padding: '2px 8px', fontSize: '11px' }} onClick={() => setEmailFor(who)}>
                    ✉ Email {who.split(/\s+/)[0]}
                  </button>
                )}
              </div>
              {groups[who].map((t) => {
                const due = isFollowUpDue(t);
                const days = daysWaiting(t);
                return (
                  <div key={t.id} className={`waiting-item${due ? ' due' : ''}`} onClick={() => setOpenTask(t.id)} title="Open card">
                    <div className="waiting-item-title">{t.title}</div>
                    <div className="waiting-item-meta">
                      {t.waitingFor ? <span>{t.waitingFor}</span> : <span style={{ color: 'var(--text-muted)' }}>what? (not set)</span>}
                      <span>· {days ?? '?'}d</span>
                      <span className={due ? 'waiting-due' : ''}>
                        · {t.followUpDate ? (due ? `follow up (${fmtShortDate(t.followUpDate)})` : `f/u ${fmtShortDate(t.followUpDate)}`) : 'no f/u date'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {liveOpenTask && (
        <div className="modal-overlay" onClick={() => setOpenTask(null)}>
          <div className="modal-box" style={{ maxWidth: '640px', padding: '12px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost btn-sm" onClick={() => setOpenTask(null)}>✕ Close</button>
            </div>
            <TaskCard {...cardProps(liveOpenTask)} key={liveOpenTask.id} defaultExpanded />
          </div>
        </div>
      )}

      {emailFor && (
        <EmailModal
          person={emailFor}
          items={groups[emailFor] || []}
          authorName={authorName}
          onAddNote={onAddNote}
          onClose={() => setEmailFor(null)}
        />
      )}
    </div>
  );
}
