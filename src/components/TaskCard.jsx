// src/components/TaskCard.jsx
import { useState } from 'react';
import { NotesLog } from './NotesLog.jsx';
import { FileUpload } from './FileUpload.jsx';
import { ClaudeAssist } from './ClaudeAssist.jsx';
import {
  WAITING, normalizeStatus, isWaiting, isFollowUpDue, daysWaiting,
  hasNextStep, fmtShortDate, toDate,
} from '../lib/workflow.js';

const PRIORITY_COLORS = { High: 'red', Med: 'amber', Low: 'green' };
const STATUS_COLORS = {
  'Working on it': 'cyan',
  'No progress': 'muted',
  Stuck: 'amber',
  [WAITING]: 'amber',
  Done: 'green',
};

// One-line inline text editor used for Next step and the Waiting on fields.
function InlineText({ label, value, placeholder, onSave, list, wide }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value || '');
  const save = async () => {
    const v = draft.trim();
    if (v !== (value || '')) await onSave(v);
    setEditing(false);
  };
  return (
    <div style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <label>{label}</label>
      {editing ? (
        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            className="input"
            value={draft}
            list={list}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }}
            autoFocus
          />
          <button className="btn btn-primary" onClick={save}>OK</button>
        </div>
      ) : (
        <div
          style={{ cursor: 'text', padding: '8px 0', fontSize: '13px', color: value ? 'var(--text-primary)' : 'var(--text-muted)' }}
          onClick={() => { setDraft(value || ''); setEditing(true); }}
          title="Click to edit"
        >
          {value || placeholder} <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>✎</span>
        </div>
      )}
    </div>
  );
}
const TYPE_COLORS = {
  open: 'purple',
  event: 'cyan',
  daily: 'green',
  weekly: 'magenta',
  monthly: 'amber',
};

function formatTime(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

// Local (not UTC) date/time strings for <input type="date"> and
// <input type="datetime-local"> values — toISOString shifts to UTC and can
// land on the wrong calendar day depending on the viewer's timezone.
function toLocalDateInputValue(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toLocalDateTimeInputValue(date) {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function formatDuration(min) {
  if (!min) return '–';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

// How long a task has been sitting on the board, based on createdAt.
// Compares calendar days (not raw ms/24h) so a task added yesterday afternoon
// correctly reads "1 day" this morning instead of "0 days".
function formatAge(createdAt) {
  if (!createdAt) return null;
  const d = createdAt instanceof Date ? createdAt : new Date(createdAt);
  if (isNaN(d.getTime())) return null;

  const startOfDay = (dt) => {
    const x = new Date(dt);
    x.setHours(0, 0, 0, 0);
    return x;
  };

  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);

  if (days <= 0) return 'Today';
  if (days === 1) return '1 day';
  if (days < 30) return `${days} days`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? '1 mo' : `${months} mo`;
  const years = Math.floor(months / 12);
  return years === 1 ? '1 yr' : `${years} yr`;
}

// Collapsed-header due-date badge for open tasks: "Due today" / "Overdue Nd" /
// "Due tomorrow" / "Due <month day>". Compares calendar days (not raw ms) so
// a task due earlier today still reads "Due today" rather than "Overdue 0d".
function formatDueBadge(dueDate) {
  if (!dueDate) return null;
  const d = dueDate instanceof Date ? dueDate : new Date(dueDate);
  if (isNaN(d.getTime())) return null;

  const startOfDay = (dt) => {
    const x = new Date(dt);
    x.setHours(0, 0, 0, 0);
    return x;
  };

  const diffDays = Math.round((startOfDay(d) - startOfDay(new Date())) / 86400000);

  if (diffDays === 0) return { text: 'Due today', overdue: false };
  if (diffDays === 1) return { text: 'Due tomorrow', overdue: false };
  if (diffDays < 0) return { text: `Overdue ${Math.abs(diffDays)}d`, overdue: true };
  return { text: `Due ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, overdue: false };
}

export function TaskCard({
  task,
  uid,
  onUpdate,
  onToggleComplete,
  onAddNote,
  onAddAttachment,
  onDelete,
  authorName,
  onFocus,
  people = [],
  defaultExpanded = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [askNextStep, setAskNextStep] = useState(false);
  const [nextStepDraft, setNextStepDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [editField, setEditField] = useState(null); // which field is being edited inline
  const [editValue, setEditValue] = useState('');

  const handleFieldEdit = (field, currentValue) => {
    setEditField(field);
    setEditValue(currentValue ?? '');
  };

  const handleFieldSave = async () => {
    if (editField === null) return;

    if (editField === 'dueDate') {
      if (!editValue) {
        await onUpdate(task.id, { dueDate: null });
        setEditField(null);
        return;
      }
      let dueDateValue;
      if (task.type === 'event') {
        const [datePart, timePart] = editValue.split('T');
        const [y, m, d] = datePart.split('-').map(Number);
        const [hh, mm] = (timePart || '00:00').split(':').map(Number);
        dueDateValue = new Date(y, m - 1, d, hh, mm, 0);
      } else {
        const [y, m, d] = editValue.split('-').map(Number);
        // Noon local avoids the date rolling back a day when later rendered
        // near a timezone boundary.
        dueDateValue = new Date(y, m - 1, d, 12, 0, 0);
      }
      await onUpdate(task.id, { dueDate: dueDateValue });
      setEditField(null);
      return;
    }

    await onUpdate(task.id, { [editField]: editField === 'duration' ? parseInt(editValue) || 0 : editValue });
    setEditField(null);
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 4000);
      return;
    }
    await onDelete(task.id);
  };

  // Open tasks require a confirmation before being marked complete — a mis-tap
  // otherwise silently removes the task from the visible Open Tasks list.
  const requiresCompleteConfirm = task.type === 'open' && !task.completed;

  const handleCheckboxClick = (e) => {
    e.stopPropagation();
    if (requiresCompleteConfirm) {
      if (!confirmComplete) {
        setConfirmComplete(true);
        setTimeout(() => setConfirmComplete(false), 4000);
        return;
      }
      setConfirmComplete(false);
    }
    onToggleComplete(task.id, task.completed);
  };

  const noteCount = task.notes?.length || 0;
  const attachCount = task.attachments?.length || 0;
  const age = formatAge(task.createdAt);
  const ageIsStale = (() => {
    if (!task.createdAt) return false;
    const d = task.createdAt instanceof Date ? task.createdAt : new Date(task.createdAt);
    if (isNaN(d.getTime())) return false;
    return (new Date() - d) / 86400000 >= 14; // flag anything 2+ weeks old
  })();
  const dueBadge = task.type === 'open' ? formatDueBadge(task.dueDate) : null;
  const status = normalizeStatus(task.status);
  // Only show "Rolled" while the card is actually past due — the stored flag
  // can be stale after the due date is moved forward.
  const isRolled = (() => {
    if (!task.rolledOver || task.completed) return false;
    const d = toDate(task.dueDate);
    if (!d) return false;
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    return d < t0;
  })();
  const waiting = isWaiting(task);
  const followUpDue = isFollowUpDue(task);
  const waitDays = waiting ? daysWaiting(task) : null;
  const liveOpen = task.type === 'open' && !task.completed && status !== 'Done';
  const showNoNextStep = liveOpen && !waiting && !hasNextStep(task);
  const peopleListId = `people-${task.id}`;

  // After a note is added, offer to update the next step so the card
  // always says what happens next.
  const handleAddNote = async (text, author) => {
    await onAddNote(task.id, text, author);
    if (task.type === 'open') {
      setNextStepDraft(task.nextStep || '');
      setAskNextStep(true);
    }
  };
  const saveNextStepPrompt = async () => {
    const v = nextStepDraft.trim();
    if (v !== (task.nextStep || '')) await onUpdate(task.id, { nextStep: v });
    setAskNextStep(false);
  };

  const handleStatusChange = async (value) => {
    await onUpdate(task.id, { status: value });
  };

  return (
    <div
      className={`card ${isRolled ? 'rolled-over-card' : ''}`}
      style={{
        marginBottom: '8px',
        opacity: task.completed ? 0.55 : 1,
        transition: 'opacity 200ms ease',
      }}
    >
      {/* Card Header Row */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: '10px',
          padding: '12px 14px',
          cursor: 'pointer',
        }}
        onClick={() => setExpanded((e) => !e)}
      >
        {/* Checkbox (for completable types) */}
        <div style={{ position: 'relative', flexShrink: 0 }}>
          <div
            onClick={handleCheckboxClick}
            style={{
              width: '16px',
              height: '16px',
              minWidth: '16px',
              border: `1px solid ${confirmComplete ? 'var(--accent)' : (task.completed ? 'var(--green)' : 'var(--border-active)')}`,
              borderRadius: 'var(--radius-sm)',
              background: task.completed ? 'var(--green)' : 'var(--bg-input)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '10px',
              color: 'var(--bg-primary)',
              fontWeight: 'bold',
              marginTop: '1px',
              transition: 'all 200ms ease',
              flexShrink: 0,
            }}
          >
            {task.completed ? '✓' : ''}
          </div>

          {confirmComplete && (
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
                onClick={() => setConfirmComplete(false)}
              >
                CANCEL
              </button>
            </div>
          )}
        </div>

        {/* Title + badges */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '6px' }}>
            <span
              style={{
                fontWeight: 600,
                fontSize: '13px',
                color: task.completed ? 'var(--text-muted)' : 'var(--text-primary)',
                textDecoration: task.completed ? 'line-through' : 'none',
                wordBreak: 'break-word',
              }}
            >
              {task.title}
            </span>
            {isRolled && (
              <span className="badge badge-amber">↩ Rolled</span>
            )}
          </div>

          {/* Next step (or waiting summary) line */}
          {liveOpen && waiting && (
            <div style={{ fontSize: '12px', color: 'var(--amber)', marginBottom: '6px', wordBreak: 'break-word' }}>
              ⏳ {task.waitingOn || 'Who? (not set)'}{task.waitingFor ? ` — ${task.waitingFor}` : ''}
            </div>
          )}
          {liveOpen && !waiting && hasNextStep(task) && (
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '6px', wordBreak: 'break-word' }}>
              → {task.nextStep}
            </div>
          )}

          {/* Meta badges row */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center' }}>
            <span className={`badge badge-${TYPE_COLORS[task.type] || 'muted'}`}>
              {task.type}
            </span>
            {task.type === 'daily' && task.weekdaysOnly && (
              <span className="badge badge-muted">Mon–Fri</span>
            )}
            {task.priority && (
              <span className={`badge badge-${PRIORITY_COLORS[task.priority] || 'muted'}`}>
                {task.priority}
              </span>
            )}
            {task.status && (
              <span className={`badge badge-${STATUS_COLORS[status] || 'muted'}`}>
                {status}
              </span>
            )}
            {waiting && waitDays !== null && !task.completed && (
              <span className="badge badge-amber" title="Days waiting">{waitDays}d waiting</span>
            )}
            {followUpDue && (
              <span className="badge badge-red" title={`Follow-up was set for ${fmtShortDate(task.followUpDate)}`}>Follow up</span>
            )}
            {waiting && !task.completed && !toDate(task.followUpDate) && (
              <span className="badge badge-gray">No follow-up date</span>
            )}
            {showNoNextStep && (
              <span className="badge badge-gray" title="Open the card and add the next physical action">No next step</span>
            )}
            {task.focusMinutes > 0 && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--accent)' }} title="Total focus time logged">
                ◎ {formatDuration(task.focusMinutes)} focused
              </span>
            )}
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '10px',
                color: 'var(--text-muted)',
                marginLeft: '2px',
              }}
            >
              ⏱ {formatDuration(task.duration)}
            </span>
            {age && !task.completed && (
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '10px',
                  color: ageIsStale ? 'var(--red, #ff5c5c)' : 'var(--text-muted)',
                }}
                title={
                  task.createdAt
                    ? `Added ${(task.createdAt instanceof Date ? task.createdAt : new Date(task.createdAt)).toLocaleDateString()}`
                    : undefined
                }
              >
                📌 {age} on board
              </span>
            )}
            {dueBadge && (
              <span
                className={dueBadge.overdue ? 'badge badge-red' : 'badge badge-gray'}
                title={
                  task.dueDate
                    ? `Due ${(task.dueDate instanceof Date ? task.dueDate : new Date(task.dueDate)).toLocaleDateString()}`
                    : undefined
                }
              >
                {dueBadge.text}
              </span>
            )}
            {task.dueDate && task.type === 'event' && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-secondary)' }}>
                @ {formatTime(task.dueDate)}
              </span>
            )}
            {noteCount > 0 && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
                💬 {noteCount}
              </span>
            )}
            {attachCount > 0 && (
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
                📎 {attachCount}
              </span>
            )}
          </div>
        </div>

        {/* Focus button */}
        {liveOpen && onFocus && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={(e) => { e.stopPropagation(); onFocus(task); }}
            title="Start a focus block on this task"
            style={{ padding: '2px 6px', fontSize: '11px', flexShrink: 0 }}
          >
            ◎
          </button>
        )}

        {/* Expand indicator */}
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '10px',
            color: 'var(--text-muted)',
            paddingTop: '2px',
            flexShrink: 0,
          }}
        >
          {expanded ? '▲' : '▼'}
        </div>
      </div>

      {/* Expanded Detail */}
      {expanded && (
        <div
          style={{
            borderTop: '1px solid var(--border)',
            padding: '14px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Editable Fields */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '10px' }}>
            {/* Title */}
            <div style={{ gridColumn: '1 / -1' }}>
              <label>Title</label>
              {editField === 'title' ? (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    className="input"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleFieldSave(); if (e.key === 'Escape') setEditField(null); }}
                    autoFocus
                  />
                  <button className="btn btn-primary" onClick={handleFieldSave}>OK</button>
                </div>
              ) : (
                <div
                  style={{ cursor: 'text', padding: '8px 0', color: 'var(--text-primary)', fontSize: '13px' }}
                  onClick={() => handleFieldEdit('title', task.title)}
                  title="Click to edit"
                >
                  {task.title} <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>✎</span>
                </div>
              )}
            </div>

            {/* Next step (open tasks) */}
            {task.type === 'open' && (
              <InlineText
                wide
                label="Next step"
                value={task.nextStep || ''}
                placeholder="The next physical action (e.g. Call Rick at Ardurra re: survey date)"
                onSave={(v) => onUpdate(task.id, { nextStep: v })}
              />
            )}

            {/* Duration */}
            <div>
              <label>Duration (min)</label>
              {editField === 'duration' ? (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    className="input"
                    type="number"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') handleFieldSave(); if (e.key === 'Escape') setEditField(null); }}
                    autoFocus
                    min={1}
                  />
                  <button className="btn btn-primary" onClick={handleFieldSave}>OK</button>
                </div>
              ) : (
                <div
                  style={{ cursor: 'text', padding: '8px 0', color: 'var(--text-primary)', fontSize: '13px', fontFamily: 'var(--font-mono)' }}
                  onClick={() => handleFieldEdit('duration', task.duration)}
                  title="Click to edit"
                >
                  {task.duration || 0} min <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>✎</span>
                </div>
              )}
            </div>

            {/* On board since (read-only) */}
            {task.createdAt && (
              <div>
                <label>On Board Since</label>
                <div
                  style={{ padding: '8px 0', color: 'var(--text-secondary)', fontSize: '13px', fontFamily: 'var(--font-mono)' }}
                >
                  {(task.createdAt instanceof Date ? task.createdAt : new Date(task.createdAt)).toLocaleDateString()}
                  {' '}
                  <span style={{ color: 'var(--text-muted)' }}>({age})</span>
                </div>
              </div>
            )}

            {/* Due Date (open tasks: date only, stored at local noon; events: local date+time) */}
            {task.type === 'open' && (
              <div>
                <label>Due Date</label>
                {editField === 'dueDate' ? (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      className="input"
                      type="date"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleFieldSave(); if (e.key === 'Escape') setEditField(null); }}
                      autoFocus
                    />
                    <button className="btn btn-primary" onClick={handleFieldSave}>OK</button>
                  </div>
                ) : (
                  <div
                    style={{ cursor: 'text', padding: '8px 0', color: 'var(--text-primary)', fontSize: '13px', fontFamily: 'var(--font-mono)' }}
                    onClick={() => handleFieldEdit('dueDate', toLocalDateInputValue(task.dueDate))}
                    title="Click to edit"
                  >
                    {task.dueDate
                      ? (task.dueDate instanceof Date ? task.dueDate : new Date(task.dueDate)).toLocaleDateString()
                      : 'Not set'}
                    {' '}
                    <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>✎</span>
                  </div>
                )}
              </div>
            )}
            {task.type === 'event' && (
              <div>
                <label>Due Date</label>
                {editField === 'dueDate' ? (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      className="input"
                      type="datetime-local"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleFieldSave(); if (e.key === 'Escape') setEditField(null); }}
                      autoFocus
                    />
                    <button className="btn btn-primary" onClick={handleFieldSave}>OK</button>
                  </div>
                ) : (
                  <div
                    style={{ cursor: 'text', padding: '8px 0', color: 'var(--text-primary)', fontSize: '13px', fontFamily: 'var(--font-mono)' }}
                    onClick={() => handleFieldEdit('dueDate', toLocalDateTimeInputValue(task.dueDate))}
                    title="Click to edit"
                  >
                    {task.dueDate
                      ? `${(task.dueDate instanceof Date ? task.dueDate : new Date(task.dueDate)).toLocaleDateString()} ${formatTime(task.dueDate)}`
                      : 'Not set'}
                    {' '}
                    <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>✎</span>
                  </div>
                )}
              </div>
            )}

            {/* Priority (open tasks) */}
            {task.type === 'open' && (
              <div>
                <label>Priority</label>
                <select
                  className="input"
                  value={task.priority || 'Med'}
                  onChange={(e) => onUpdate(task.id, { priority: e.target.value })}
                >
                  <option>High</option>
                  <option>Med</option>
                  <option>Low</option>
                </select>
              </div>
            )}

            {/* Status (open tasks) */}
            {task.type === 'open' && (
              <div>
                <label>Status</label>
                <select
                  className="input"
                  value={status}
                  onChange={(e) => handleStatusChange(e.target.value)}
                >
                  <option>Working on it</option>
                  <option>No progress</option>
                  <option>{WAITING}</option>
                  <option>Done</option>
                </select>
              </div>
            )}

            {/* Waiting on details */}
            {waiting && (
              <>
                <datalist id={peopleListId}>
                  {people.map((p) => <option key={p} value={p} />)}
                </datalist>
                <InlineText
                  label="Waiting on (who)"
                  value={task.waitingOn || ''}
                  placeholder="e.g. Matt"
                  list={peopleListId}
                  onSave={(v) => onUpdate(task.id, { waitingOn: v })}
                />
                <InlineText
                  wide
                  label="Waiting for (what exactly)"
                  value={task.waitingFor || ''}
                  placeholder="e.g. Decision on cabinet bid, signed survey, grading cert"
                  onSave={(v) => onUpdate(task.id, { waitingFor: v })}
                />
                <InlineText
                  wide
                  label="If no answer by then, I'll…"
                  value={task.fallback || ''}
                  placeholder="e.g. Go with the lower bid and order Monday"
                  onSave={(v) => onUpdate(task.id, { fallback: v })}
                />
                <div style={{ gridColumn: '1 / -1' }}>
                  <label>Follow-up date <span style={{ textTransform: 'none', color: 'var(--text-muted)' }}>(moves card to the Waiting strip until then)</span></label>
                  <input
                    className="input"
                    type="date"
                    value={toLocalDateInputValue(task.followUpDate)}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (!v) { onUpdate(task.id, { followUpDate: null }); return; }
                      const [y, m, d] = v.split('-').map(Number);
                      onUpdate(task.id, { followUpDate: new Date(y, m - 1, d, 12, 0, 0) });
                    }}
                  />
                </div>
              </>
            )}

            {/* Schedule (daily) */}
            {task.type === 'daily' && (
              <div>
                <label>Schedule</label>
                <select
                  className="input"
                  value={task.weekdaysOnly ? 'weekdays' : 'everyday'}
                  onChange={(e) => onUpdate(task.id, { weekdaysOnly: e.target.value === 'weekdays' })}
                >
                  <option value="everyday">Every day</option>
                  <option value="weekdays">Weekdays only (Mon–Fri)</option>
                </select>
              </div>
            )}

            {/* Recurring day (weekly) */}
            {task.type === 'weekly' && (
              <div>
                <label>Day</label>
                <select
                  className="input"
                  value={task.recurringDay || 'Monday'}
                  onChange={(e) => onUpdate(task.id, { recurringDay: e.target.value })}
                >
                  {['Monday','Tuesday','Wednesday','Thursday','Friday'].map(d => (
                    <option key={d}>{d}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Recurring time (weekly) */}
            {task.type === 'weekly' && (
              <div>
                <label>Time</label>
                <input
                  className="input"
                  type="time"
                  value={task.recurringTime || '09:00'}
                  onChange={(e) => onUpdate(task.id, { recurringTime: e.target.value })}
                />
              </div>
            )}

            {/* Day of month (monthly) */}
            {task.type === 'monthly' && (
              <div>
                <label>Day of Month</label>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={31}
                  value={task.recurringDayOfMonth || 1}
                  onChange={(e) => onUpdate(task.id, { recurringDayOfMonth: parseInt(e.target.value) })}
                />
              </div>
            )}
          </div>

          {/* Claude Assistant */}
          <ClaudeAssist task={task} />

          {/* Notes Log */}
          <div>
            <div className="section-header" style={{ marginBottom: '8px' }}>
              💬 Notes
              <span className="count">{noteCount}</span>
            </div>
            <NotesLog
              task={task}
              notes={task.notes || []}
              onAddNote={handleAddNote}
              authorName={authorName}
            />
            {askNextStep && (
              <div style={{ marginTop: '8px', padding: '10px', background: 'var(--accent-light)', borderRadius: 'var(--radius-sm)' }}>
                <label>Note saved — what's the next step now?</label>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <input
                    className="input"
                    value={nextStepDraft}
                    onChange={(e) => setNextStepDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveNextStepPrompt(); if (e.key === 'Escape') setAskNextStep(false); }}
                    placeholder="Next physical action"
                    autoFocus
                  />
                  <button className="btn btn-primary" onClick={saveNextStepPrompt}>SAVE</button>
                  <button className="btn btn-ghost" onClick={() => setAskNextStep(false)}>SKIP</button>
                </div>
              </div>
            )}
          </div>

          {/* File Attachments */}
          <div>
            <div className="section-header" style={{ marginBottom: '8px' }}>
              📎 Attachments
              <span className="count">{attachCount}</span>
            </div>
            <FileUpload
              uid={uid}
              taskId={task.id}
              attachments={task.attachments || []}
              onAttachmentAdded={(att) => onAddAttachment(task.id, att)}
            />
          </div>

          {/* Delete */}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            {confirmDelete ? (
              <div className="confirm-delete">
                <span>Delete this task?</span>
                <button
                  className="btn btn-danger"
                  style={{ padding: '2px 8px', fontSize: '10px' }}
                  onClick={handleDelete}
                >
                  YES, DELETE
                </button>
                <button
                  className="btn btn-ghost"
                  style={{ padding: '2px 8px', fontSize: '10px' }}
                  onClick={() => setConfirmDelete(false)}
                >
                  CANCEL
                </button>
              </div>
            ) : (
              <button className="btn btn-danger" onClick={handleDelete}>
                🗑 DELETE
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
