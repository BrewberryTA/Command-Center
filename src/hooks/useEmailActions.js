// src/hooks/useEmailActions.js
// Email Actions column — reads action items straight from the work Gmail
// inbox (steve@darkskycapital.com).
//
// How the bridge works:
//   • The weekday 8:30 AM "Daily Email Brief" run puts the Gmail label
//     `Action` on every thread that needs something from Steve, and embeds
//     a base64 JSON ledger in the brief email between the markers
//     EMAIL-ACTIONS-B64-START / EMAIL-ACTIONS-B64-END. The ledger gives each
//     thread a one-line "what to do", project, priority and due date.
//   • This hook lists the threads labeled `Action`, joins them with the
//     newest ledger, and exposes markDone(), which swaps `Action` for
//     `Action/Done` on the thread. The next brief sees that and drops it.
//
// This hook stores nothing in Firestore or in the repo — Gmail is the source
// of truth. The OAuth token lives in sessionStorage only. Notes, attachments
// and status/priority/due edits per thread live in useEmailActionMeta.js.

import { useState, useEffect, useCallback, useRef } from 'react';
import { GOOGLE_CLIENT_ID } from '../../firebaseConfig.js';

export const WORK_EMAIL = 'steve@darkskycapital.com';
const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const TOKEN_KEY = 'cc_email_actions_token';
const CONNECTED_KEY = 'cc_email_actions_connected';
const ACTION_LABEL = 'Action';
const DONE_LABEL = 'Action/Done';
const LEDGER_START = 'EMAIL-ACTIONS-B64-START';
const LEDGER_END = 'EMAIL-ACTIONS-B64-END';

function loadGis() {
  return new Promise((resolve) => {
    if (window.google?.accounts?.oauth2) { resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = resolve;
    document.head.appendChild(s);
  });
}

function requestToken(interactive) {
  return loadGis().then(() => new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPE,
      hint: WORK_EMAIL,
      prompt: interactive ? 'consent' : '',
      callback: (r) => (r.error ? reject(new Error(r.error)) : resolve(r)),
      error_callback: (e) => reject(new Error(e?.type || 'popup_failed')),
    });
    client.requestAccessToken();
  }));
}

function readStoredToken() {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw);
    return t.expiresAt > Date.now() + 60_000 ? t.token : null;
  } catch { return null; }
}

// base64url → UTF-8 string
function decodeB64Url(data) {
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function collectBodies(part, out = []) {
  if (!part) return out;
  if (part.body?.data && /^text\//.test(part.mimeType || '')) out.push(decodeB64Url(part.body.data));
  (part.parts || []).forEach((p) => collectBodies(p, out));
  return out;
}

export function parseLedger(text) {
  const i = text.indexOf(LEDGER_START);
  const j = text.indexOf(LEDGER_END, i + 1);
  if (i < 0 || j < 0) return null;
  const b64 = text.slice(i + LEDGER_START.length, j).replace(/<[^>]*>/g, '').replace(/[^A-Za-z0-9+/=]/g, '');
  try {
    const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    const arr = JSON.parse(json);
    return Array.isArray(arr) ? arr : null;
  } catch { return null; }
}

const header = (msg, name) =>
  msg?.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

export function useEmailActions() {
  const [token, setToken] = useState(() => readStoredToken());
  const [account, setAccount] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [briefDate, setBriefDate] = useState(null);
  const labelIds = useRef({});

  const saveToken = (r) => {
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify({
      token: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) || 3600) * 1000,
    }));
    localStorage.setItem(CONNECTED_KEY, 'true');
    setToken(r.access_token);
  };

  const connect = useCallback(async (interactive = true) => {
    setError(null);
    try {
      saveToken(await requestToken(interactive));
    } catch (e) {
      if (interactive && e.message !== 'popup_closed') setError(`Couldn't connect Gmail: ${e.message}`);
    }
  }, []);

  // Silent reconnect on load if previously connected.
  useEffect(() => {
    if (!token && localStorage.getItem(CONNECTED_KEY) === 'true' && GOOGLE_CLIENT_ID) connect(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const api = useCallback(async (path, opts = {}) => {
    const res = await fetch(`${API}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    if (res.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY);
      setToken(null);
      throw new Error('Gmail session expired — reconnect');
    }
    if (!res.ok) throw new Error(`Gmail ${res.status}`);
    return res.json();
  }, [token]);

  const refresh = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const profile = await api('/profile');
      setAccount(profile.emailAddress);

      const { labels = [] } = await api('/labels');
      const action = labels.find((l) => l.name === ACTION_LABEL);
      const done = labels.find((l) => l.name === DONE_LABEL);
      labelIds.current = { action: action?.id, done: done?.id };
      if (!action) { setItems([]); return; }

      // Newest brief ledger (one-line action text per thread)
      const ledger = {};
      const briefs = await api(`/messages?maxResults=1&q=${encodeURIComponent('subject:"Daily Email Brief" newer_than:14d')}`);
      if (briefs.messages?.length) {
        const m = await api(`/messages/${briefs.messages[0].id}?format=full`);
        setBriefDate(new Date(Number(m.internalDate)));
        const parsed = collectBodies(m.payload).map(parseLedger).find(Boolean) || [];
        parsed.forEach((it) => { if (it.threadId) ledger[it.threadId] = it; });
      }

      const list = await api(`/threads?maxResults=100&labelIds=${action.id}`);
      const threads = await Promise.all((list.threads || []).map((t) =>
        api(`/threads/${t.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`)
          .catch(() => null)));

      const out = threads.filter(Boolean).map((t) => {
        const first = t.messages?.[0];
        const last = t.messages?.[t.messages.length - 1];
        const l = ledger[t.id] || {};
        return {
          threadId: t.id,
          action: l.action || header(first, 'Subject') || '(no subject)',
          subject: header(first, 'Subject'),
          from: l.from || header(last, 'From').replace(/<.*>/, '').trim(),
          project: l.project || '',
          priority: l.priority || 'Med',
          due: l.due || '',
          added: l.added || '',
          fromBrief: !!ledger[t.id],
          lastDate: last ? new Date(Number(last.internalDate)) : null,
          url: `https://mail.google.com/mail/?authuser=${encodeURIComponent(WORK_EMAIL)}#all/${t.id}`,
        };
      });
      const rank = { High: 0, Med: 1, Low: 2 };
      out.sort((a, b) =>
        (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1)
        || (a.due || '9999').localeCompare(b.due || '9999'));
      setItems(out);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [token, api]);

  useEffect(() => { refresh(); }, [refresh]);

  const markDone = useCallback(async (threadId) => {
    const { action, done } = labelIds.current;
    if (!action) return;
    setItems((prev) => prev.filter((i) => i.threadId !== threadId));
    try {
      let doneId = done;
      if (!doneId) {
        const created = await api('/labels', { method: 'POST', body: JSON.stringify({ name: DONE_LABEL }) });
        doneId = created.id;
        labelIds.current.done = doneId;
      }
      await api(`/threads/${threadId}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds: [doneId], removeLabelIds: [action] }),
      });
    } catch (e) {
      setError(`Couldn't mark done: ${e.message}`);
      refresh();
    }
  }, [api, refresh]);

  return {
    connected: !!token, account, items, loading, error, briefDate,
    connect, refresh, markDone,
    wrongAccount: !!account && account.toLowerCase() !== WORK_EMAIL,
  };
}
