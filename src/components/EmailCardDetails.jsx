// src/components/EmailCardDetails.jsx
// The to-do part of an inbox email: priority, status, due date, Claude assist,
// notes and attachments. Stored in users/{uid}/emailActions/{threadId} through
// useEmailActionMeta (the same place action items keep theirs), so the Now
// queue reads the same priority / due / notes.
//
// `t` is an inbox thread (useInboxes), `m` its saved extras, `cardMeta` the
// Dashboard's { update, addNote, addAttachment, uid, authorName }.

import { NotesLog } from './NotesLog.jsx';
import { FileUpload } from './FileUpload.jsx';
import { ClaudeAssist } from './ClaudeAssist.jsx';

export function inboxTaskLike(t, m = {}) {
  return {
    title: `${t.subject || '(no subject)'} (email from ${t.fromName || t.sender} to ${t.account})`,
    type: 'email',
    priority: m.priority || 'Med',
    notes: m.notes || [],
  };
}

export function EmailCardDetails({ t, m = {}, cardMeta }) {
  const { update, addNote, addAttachment, uid, authorName } = cardMeta;
  const notes = m.notes || [];
  const attachments = m.attachments || [];
  const taskLike = inboxTaskLike(t, m);
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      style={{ borderTop: '1px solid var(--border)', paddingTop: '12px', marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '14px' }}
    >
      {t.snippet && (
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>{t.snippet}</div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '10px' }}>
        <div>
          <label>Priority</label>
          <select className="input" value={m.priority || 'Med'}
            onChange={(e) => update(t.id, { priority: e.target.value })}>
            <option>High</option>
            <option>Med</option>
            <option>Low</option>
          </select>
        </div>
        <div>
          <label>Status</label>
          <select className="input" value={m.status === 'Stuck' ? 'Waiting on' : (m.status || 'No progress')}
            onChange={(e) => update(t.id, { status: e.target.value })}>
            <option>Working on it</option>
            <option>No progress</option>
            <option>Waiting on</option>
          </select>
        </div>
        <div>
          <label>Due Date</label>
          <input className="input" type="date" value={m.due || ''}
            onChange={(e) => update(t.id, { due: e.target.value })} />
        </div>
      </div>

      <ClaudeAssist task={taskLike} />

      <div>
        <div className="section-header" style={{ marginBottom: '8px' }}>
          💬 Notes
          <span className="count">{notes.length}</span>
        </div>
        <NotesLog
          task={taskLike}
          notes={notes}
          onAddNote={(text, author) => addNote(t.id, text, author)}
          authorName={authorName}
        />
      </div>

      <div>
        <div className="section-header" style={{ marginBottom: '8px' }}>
          📎 Attachments
          <span className="count">{attachments.length}</span>
        </div>
        <FileUpload
          uid={uid}
          taskId={`email-${t.id}`}
          attachments={attachments}
          onAttachmentAdded={(att) => addAttachment(t.id, att)}
        />
      </div>
    </div>
  );
}
