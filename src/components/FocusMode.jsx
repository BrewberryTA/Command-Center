// src/components/FocusMode.jsx
// Full-screen focus view: one task, a hard block (25 min commitment, can
// extend to 50), then a sweep block (15–20 min of quick items, follow-ups
// and parked thoughts), with a 10-minute screen break after every 2 rounds.
// Leaving a hard block always asks "where do I pick up?" — that answer
// becomes the card's next step, and the minutes are logged to the card.

import { useEffect, useRef, useState } from 'react';
import {
  isLiveOpen, isWaiting, isFollowUpDue, hasNextStep,
  lsGet, lsSet,
} from '../lib/workflow.js';

const STATE_KEY = 'cc.focus';
const PARKED_KEY = 'cc.parked';
const HARD_MIN = 25;
const HARD_MAX = 50;
const BREAK_MIN = 10;

function fmtClock(totalSec) {
  const s = Math.abs(Math.round(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function chime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.25, 0.5].forEach((t, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = [660, 880, 990][i];
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.22);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.25);
    });
    setTimeout(() => ctx.close?.(), 1200);
  } catch { /* audio unavailable */ }
}

export function loadFocusState() {
  return lsGet(STATE_KEY, null);
}

export function FocusMode({
  initialTaskId,
  tasks = [],
  todayTasks = {},
  onUpdate,
  onAddNote,
  onToggleComplete,
  authorName,
  upNext = [],
  onClose,
}) {
  const [state, setState] = useState(() => {
    const saved = lsGet(STATE_KEY, null);
    if (saved && (!initialTaskId || saved.taskId === initialTaskId)) return saved;
    return { taskId: initialTaskId, phase: 'hard', phaseStart: Date.now(), target: HARD_MIN, round: 1 };
  });
  const [now, setNow] = useState(Date.now());
  const [resumePrompt, setResumePrompt] = useState(null); // 'toSweep' | 'exit'
  const [resumeText, setResumeText] = useState('');
  const [parked, setParked] = useState(() => lsGet(PARKED_KEY, []));
  const [parkDraft, setParkDraft] = useState('');
  const [confirmDoneId, setConfirmDoneId] = useState(null);
  const chimedRef = useRef(false);

  useEffect(() => { lsSet(STATE_KEY, state); }, [state]);
  useEffect(() => { lsSet(PARKED_KEY, parked); }, [parked]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { chimedRef.current = false; }, [state.phase, state.phaseStart, state.target]);

  const task = tasks.find((t) => t.id === state.taskId) || null;
  const elapsedSec = (now - state.phaseStart) / 1000;
  const remaining = state.target * 60 - elapsedSec;
  const over = remaining < 0;

  useEffect(() => {
    if (over && !chimedRef.current) {
      chimedRef.current = true;
      chime();
    }
  }, [over]);

  // Escape closes only when not mid-prompt
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !resumePrompt) requestExit();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const hardMinutes = () => Math.max(0, Math.round(elapsedSec / 60));

  const logHardBlock = async (pickUp) => {
    if (!task) return;
    const mins = hardMinutes();
    const updates = {};
    if (mins > 0) updates.focusMinutes = (Number(task.focusMinutes) || 0) + mins;
    if (pickUp && pickUp !== (task.nextStep || '')) updates.nextStep = pickUp;
    if (Object.keys(updates).length) await onUpdate(task.id, updates);
    if (mins > 0 || pickUp) {
      await onAddNote(task.id, `◎ Focus block: ${mins} min.${pickUp ? ` Pick up: ${pickUp}` : ''}`, authorName);
    }
  };

  const startPhase = (phase, target, extra = {}) =>
    setState((s) => ({ ...s, ...extra, phase, target, phaseStart: Date.now() }));

  const endHard = () => {
    setResumeText(task?.nextStep || '');
    setResumePrompt('toSweep');
  };

  const requestExit = () => {
    if (state.phase === 'hard' && task && elapsedSec >= 60) {
      setResumeText(task?.nextStep || '');
      setResumePrompt('exit');
      return;
    }
    lsSet(STATE_KEY, null);
    onClose();
  };

  const confirmResume = async () => {
    const pickUp = resumeText.trim();
    await logHardBlock(pickUp);
    const mode = resumePrompt;
    setResumePrompt(null);
    if (mode === 'exit') {
      lsSet(STATE_KEY, null);
      onClose();
      return;
    }
    startPhase('sweep', 15);
  };

  const endSweep = () => {
    if (state.round % 2 === 0) startPhase('break', BREAK_MIN);
    else startPhase('chooser', 0);
  };

  const startNextHard = (taskId) =>
    startPhase('hard', HARD_MIN, { taskId, round: state.phase === 'chooser' || state.phase === 'break' ? state.round + 1 : state.round });

  const addParked = () => {
    const v = parkDraft.trim();
    if (!v) return;
    setParked((p) => [...p, v]);
    setParkDraft('');
  };

  // ── Sweep lists ───────────────────────────────────────────────────────────
  const followUps = tasks.filter((t) => isFollowUpDue(t));
  const quick = tasks
    .filter((t) => isLiveOpen(t) && !isWaiting(t) && t.id !== state.taskId && (Number(t.duration) || 30) <= 20)
    .slice(0, 8);
  const recurring = [...(todayTasks.daily || []), ...(todayTasks.weekly || []), ...(todayTasks.monthly || [])]
    .filter((t) => !t.completed);

  // ── Next-hard-task chooser candidates ───────────────────────────────────
  const live = tasks.filter((t) => isLiveOpen(t) && !isWaiting(t));
  // Next cards in the work queue (priority → due date → your rank)
  const picks = upNext.filter((t) => isLiveOpen(t) && !isWaiting(t));
  const pickIds = new Set(picks.map((t) => t.id));
  const others = live
    .filter((t) => !pickIds.has(t.id))
    .sort((a, b) => ({ High: 0, Med: 1, Low: 2 }[a.priority] ?? 1) - ({ High: 0, Med: 1, Low: 2 }[b.priority] ?? 1));

  const phaseLabel = {
    hard: `Hard block · round ${state.round}`,
    sweep: `Sweep · round ${state.round}`,
    break: 'Break — step away from the screen',
    chooser: 'Pick the next hard task',
  }[state.phase];

  const doneBtn = (t, isOpenTask) => (
    <button
      className="btn btn-ghost btn-sm"
      style={{ padding: '2px 8px' }}
      onClick={() => {
        if (isOpenTask && confirmDoneId !== t.id) { setConfirmDoneId(t.id); setTimeout(() => setConfirmDoneId(null), 4000); return; }
        setConfirmDoneId(null);
        onToggleComplete(t.id, t.completed);
      }}
    >
      {isOpenTask && confirmDoneId === t.id ? 'Sure? ✓' : '✓'}
    </button>
  );

  return (
    <div className={`focus-overlay ${state.phase}`}>
      <div className="focus-inner">
        <div className="focus-phase">
          <span>◎ {phaseLabel}</span>
          <span style={{ marginLeft: 'auto' }}>
            <button className="btn btn-ghost btn-sm" onClick={requestExit}>✕ Exit focus</button>
          </span>
        </div>

        {/* Task header (hard + sweep) */}
        {(state.phase === 'hard' || state.phase === 'sweep') && (
          task ? (
            <div>
              <div className="focus-title">{task.title}</div>
              <div className="focus-step" style={{ marginTop: '6px' }}>
                {hasNextStep(task) ? `→ ${task.nextStep}` : 'No next step yet — your first move is deciding the next physical action.'}
              </div>
            </div>
          ) : (
            <div className="focus-step">That task is no longer on the board.</div>
          )
        )}

        {/* Clock */}
        {state.phase !== 'chooser' && (
          <div className={`focus-clock${over ? ' over' : ''}`}>
            {over ? `+${fmtClock(-remaining)}` : fmtClock(remaining)}
          </div>
        )}

        {/* Resume prompt */}
        {resumePrompt && (
          <div className="focus-box">
            <label>Where do I pick up next time? (saved as the card's next step)</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                className="input"
                value={resumeText}
                onChange={(e) => setResumeText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') confirmResume(); }}
                placeholder="e.g. Finish section 3 of the rezone narrative, then send to Jenn"
                autoFocus
              />
              <button className="btn btn-primary" onClick={confirmResume}>SAVE</button>
              <button className="btn btn-ghost" onClick={() => setResumePrompt(null)}>BACK</button>
            </div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '6px' }}>
              Logs {hardMinutes()} min to this card.
            </div>
          </div>
        )}

        {/* Hard block controls */}
        {state.phase === 'hard' && !resumePrompt && (
          <>
            <div style={{ textAlign: 'center', fontSize: '13px', color: '#94a3b8' }}>
              {over
                ? 'Commitment done. Keep going if it\'s flowing, or switch to a sweep.'
                : `Commit to ${state.target} minutes. Phone out of reach, email tab closed.`}
            </div>
            <div className="focus-btns">
              {state.target < HARD_MAX && (
                <button className="btn btn-secondary" onClick={() => setState((s) => ({ ...s, target: Math.min(HARD_MAX, s.target + 25) }))}>
                  +25 min (up to {HARD_MAX})
                </button>
              )}
              <button className="btn btn-primary" onClick={endHard}>End hard block → sweep</button>
            </div>
            <div className="focus-box">
              <label>Parking lot — jot a distraction here and deal with it in the sweep</label>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  className="input"
                  value={parkDraft}
                  onChange={(e) => setParkDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addParked(); }}
                  placeholder="e.g. Call the linen company"
                />
                <button className="btn btn-secondary" onClick={addParked}>PARK</button>
              </div>
              {parked.length > 0 && (
                <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '6px' }}>{parked.length} parked for the sweep</div>
              )}
            </div>
          </>
        )}

        {/* Sweep */}
        {state.phase === 'sweep' && (
          <>
            <div className="focus-btns">
              {[15, 20].map((m) => (
                <button key={m} className={`btn btn-sm ${state.target === m ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setState((s) => ({ ...s, target: m }))}>{m} min sweep</button>
              ))}
              <button className="btn btn-primary" onClick={endSweep}>End sweep →</button>
            </div>

            {parked.length > 0 && (
              <div className="focus-box">
                <label>Parked thoughts</label>
                {parked.map((p, i) => (
                  <div className="focus-list-item" key={`${p}-${i}`}>
                    <span style={{ flex: 1 }}>{p}</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => setParked((list) => list.filter((_, j) => j !== i))}>✓ handled</button>
                  </div>
                ))}
              </div>
            )}

            {followUps.length > 0 && (
              <div className="focus-box">
                <label>Follow-ups due (use ✉ in the Waiting strip after you exit to email them in one go)</label>
                {followUps.map((t) => (
                  <div className="focus-list-item" key={t.id}>
                    <span style={{ flex: 1 }}>{t.title}</span>
                    <span style={{ color: '#fbbf24', fontSize: '12px' }}>{t.waitingOn || '?'}{t.waitingFor ? ` — ${t.waitingFor}` : ''}</span>
                  </div>
                ))}
              </div>
            )}

            {recurring.length > 0 && (
              <div className="focus-box">
                <label>Recurring items left today</label>
                {recurring.map((t) => (
                  <div className="focus-list-item" key={t.id}>
                    <span style={{ flex: 1 }}>{t.title}</span>
                    {doneBtn(t, false)}
                  </div>
                ))}
              </div>
            )}

            {quick.length > 0 && (
              <div className="focus-box">
                <label>Quick wins (20 min or less)</label>
                {quick.map((t) => (
                  <div className="focus-list-item" key={t.id}>
                    <span style={{ flex: 1 }}>{t.title}</span>
                    <span style={{ fontSize: '11px', color: '#94a3b8' }}>{t.duration || 30}m</span>
                    {doneBtn(t, true)}
                  </div>
                ))}
              </div>
            )}

            {parked.length === 0 && followUps.length === 0 && recurring.length === 0 && quick.length === 0 && (
              <div className="focus-box" style={{ fontSize: '13px' }}>
                Nothing queued — use this time for calls, email, and anything the restaurant needs.
              </div>
            )}
          </>
        )}

        {/* Break */}
        {state.phase === 'break' && (
          <>
            <div style={{ textAlign: 'center', fontSize: '14px', color: '#cbd5e1' }}>
              Two rounds done. Get up, get water, look out a window for {BREAK_MIN} minutes.
            </div>
            <div className="focus-btns">
              <button className="btn btn-primary" onClick={() => startPhase('chooser', 0)}>Done with break → pick next task</button>
            </div>
          </>
        )}

        {/* Chooser */}
        {state.phase === 'chooser' && (
          <div className="focus-box">
            {task && isLiveOpen(task) && (
              <div className="focus-list-item">
                <span style={{ flex: 1 }}><strong>Same task:</strong> {task.title}</span>
                <button className="btn btn-primary btn-sm" onClick={() => startNextHard(task.id)}>Start</button>
              </div>
            )}
            {picks.filter((t) => t.id !== task?.id).map((t) => (
              <div className="focus-list-item" key={t.id}>
                <span style={{ flex: 1 }}>▶ {t.title}</span>
                <button className="btn btn-secondary btn-sm" onClick={() => startNextHard(t.id)}>Start</button>
              </div>
            ))}
            <div style={{ marginTop: '10px' }}>
              <label>Or any task</label>
              <select className="input" defaultValue="" onChange={(e) => e.target.value && startNextHard(e.target.value)}>
                <option value="">Choose…</option>
                {others.filter((t) => t.id !== task?.id).map((t) => (
                  <option key={t.id} value={t.id}>[{t.priority || 'Med'}] {t.title}</option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
