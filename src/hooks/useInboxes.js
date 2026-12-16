// src/hooks/useInboxes.js
// Inbox tab — reads the inbox of each connected Gmail account and kills spam.
//
// Accounts are added at runtime: "Add Gmail account" opens Google's account
// picker, and whichever account Steve picks is remembered (localStorage list
// of addresses). Each account signs in separately; its token lives in
// sessionStorage only, keyed by the account's address.
//
// "Spam" on a thread does three things in that account's Gmail:
//   1. moves the thread to Spam (labels: +SPAM, -INBOX)
//   2. creates a Gmail filter: from <sender> → skip inbox, send to trash.
//      The filter lives in Gmail, so it keeps working with this app closed.
//   3. unsubscribes when the email says how (List-Unsubscribe header):
//      one-click link → POSTed directly; mailto → an unsubscribe email is sent
//      from that account; plain web link → shown so Steve can open it.
// Undo moves the thread back to the inbox and deletes the filter
// (an unsubscribe can't be taken back).

import { useState, useCallback, useRef } from 'react';
import { GOOGLE_CLIENT_ID } from '../../firebaseConfig.js';

const SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',          // read, labels, spam
  'https://www.googleapis.com/auth/gmail.settings.basic',  // create filters
  'https://www.googleapis.com/auth/gmail.send',            // mailto unsubscribes
].join(' ');
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const ACCOUNTS_KEY = 'cc_inbox_accounts';
const TOKEN_KEY = (acct) => `cc_inbox_token:${acct}`;
const BLOCK_LABEL = 'CC Blocked';
const HEADERS = ['From', 'Subject', 'Date', 'List-Unsubscribe', 'List-Unsubscribe-Post'];

function loadGis() {
  return new Promise((resolve) => {
    if (window.google?.accounts?.oauth2) { resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = resolve;
    document.head.appendChild(s);
  });
}

function requestToken(hint) {
  return loadGis().then(() => new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: SCOPES,
      ...(hint ? { hint } : {}),
      // No hint = new account: show the picker. Known account: consent screen.
      prompt: hint ? 'consent' : 'select_account consent',
      callback: (r) => (r.error ? reject(new Error(r.error)) : resolve(r)),
      error_callback: (e) => reject(new Error(e?.type || 'popup_failed')),
    });
    client.requestAccessToken();
  }));
}

function readAccounts() {
  try {
    const a = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]');
    return Array.isArray(a) ? a : [];
  } catch { return []; }
}

function readTokens(accounts) {
  const out = {};
  accounts.forEach((acct) => {
    try {
      const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY(acct)) || 'null');
      if (t && t.expiresAt > Date.now() + 60_000) out[acct] = t;
    } catch { /* ignore */ }
  });
  return out;
}

const header = (msg, name) =>
  msg?.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';

export function senderAddress(from) {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}

// "<mailto:a@b.com?subject=x>, <https://...>" → { mailto, https }
export function parseListUnsubscribe(value) {
  const out = { mailto: null, https: null };
  (value.match(/<[^>]+>/g) || []).forEach((part) => {
    const url = part.slice(1, -1).trim();
    if (/^mailto:/i.test(url) && !out.mailto) out.mailto = url;
    if (/^https:/i.test(url) && !out.https) out.https = url;
  });
  return out;
}

function b64url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function useInboxes() {
  const [accounts, setAccounts] = useState(() => readAccounts());
  const [tokens, setTokens] = useState(() => readTokens(readAccounts()));
  const [threads, setThreads] = useState({});      // account → thread[]
  const [pageTokens, setPageTokens] = useState({}); // account → nextPageToken
  const [loading, setLoading] = useState({});
  const [errors, setErrors] = useState({});         // account (or '_add') → message
  const [results, setResults] = useState({});       // threadId → { status, text, link, undo }
  const blockLabelId = useRef({});

  const setErr = (key, msg) => setErrors((e) => ({ ...e, [key]: msg }));

  const saveAccounts = (list) => {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list));
    setAccounts(list);
  };

  const api = useCallback(async (acct, path, opts = {}) => {
    const t = tokens[acct];
    if (!t) throw new Error('Not connected');
    const res = await fetch(`${API}${path}`, {
      ...opts,
      headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    if (res.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY(acct));
      setTokens((prev) => { const n = { ...prev }; delete n[acct]; return n; });
      throw new Error('Gmail session expired — reconnect');
    }
    if (!res.ok) {
      let msg = `Gmail ${res.status}`;
      try { const j = await res.json(); if (j?.error?.message) msg += `: ${j.error.message}`; } catch { /* ignore */ }
      const err = new Error(msg); err.status = res.status; throw err;
    }
    return res.status === 204 ? {} : res.json().catch(() => ({}));
  }, [tokens]);

  // hint = an already-added account to reconnect; omit to add a new one.
  const connect = useCallback(async (hint) => {
    const key = hint || '_add';
    setErr(key, null);
    try {
      const r = await requestToken(hint);
      const prof = await fetch(`${API}/profile`, { headers: { Authorization: `Bearer ${r.access_token}` } }).then((x) => x.json());
      const acct = (prof.emailAddress || '').toLowerCase();
      if (!acct) { setErr(key, "Couldn't read which account signed in."); return; }
      if (hint && acct !== hint) setErr(hint, `Signed in as ${acct} instead — it was added as its own inbox.`);
      const t = { token: r.access_token, expiresAt: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
      sessionStorage.setItem(TOKEN_KEY(acct), JSON.stringify(t));
      setTokens((prev) => ({ ...prev, [acct]: t }));
      const list = readAccounts();
      if (!list.includes(acct)) saveAccounts([...list, acct]);
    } catch (e) {
      if (e.message !== 'popup_closed') setErr(key, `Couldn't connect: ${e.message}`);
    }
  }, []);

  const removeAccount = useCallback((acct) => {
    sessionStorage.removeItem(TOKEN_KEY(acct));
    setTokens((prev) => { const n = { ...prev }; delete n[acct]; return n; });
    setThreads((prev) => { const n = { ...prev }; delete n[acct]; return n; });
    saveAccounts(readAccounts().filter((a) => a !== acct));
  }, []);

  const load = useCallback(async (acct, more = false) => {
    if (!tokens[acct]) return;
    setLoading((l) => ({ ...l, [acct]: true }));
    setErr(acct, null);
    try {
      const pt = more ? pageTokens[acct] : null;
      const list = await api(acct, `/threads?maxResults=25&labelIds=INBOX${pt ? `&pageToken=${pt}` : ''}`);
      const meta = HEADERS.map((h) => `metadataHeaders=${encodeURIComponent(h)}`).join('&');
      const full = await Promise.all((list.threads || []).map((t) =>
        api(acct, `/threads/${t.id}?format=metadata&${meta}`).catch(() => null)));
      const rows = full.filter(Boolean).map((t) => {
        const msgs = t.messages || [];
        const first = msgs[0];
        const last = msgs[msgs.length - 1];
        const from = header(last, 'From') || header(first, 'From');
        return {
          id: t.id,
          account: acct,
          from,
          fromName: from.replace(/<.*>/, '').replace(/"/g, '').trim() || senderAddress(from),
          sender: senderAddress(from),
          subject: header(first, 'Subject') || '(no subject)',
          snippet: last?.snippet || '',
          date: last ? new Date(Number(last.internalDate)) : null,
          unread: msgs.some((m) => (m.labelIds || []).includes('UNREAD')),
          unsub: parseListUnsubscribe(header(last, 'List-Unsubscribe')),
          oneClick: /one-click/i.test(header(last, 'List-Unsubscribe-Post')),
          url: `https://mail.google.com/mail/?authuser=${encodeURIComponent(acct)}#all/${t.id}`,
        };
      });
      setThreads((prev) => ({ ...prev, [acct]: more ? [...(prev[acct] || []), ...rows] : rows }));
      setPageTokens((p) => ({ ...p, [acct]: list.nextPageToken || null }));
    } catch (e) {
      setErr(acct, e.message);
    } finally {
      setLoading((l) => ({ ...l, [acct]: false }));
    }
  }, [tokens, pageTokens, api]);

  // Fallback when Gmail won't let a filter send straight to Trash:
  // skip the inbox, mark read and file under "CC Blocked".
  const getBlockLabel = useCallback(async (acct) => {
    if (blockLabelId.current[acct]) return blockLabelId.current[acct];
    const { labels = [] } = await api(acct, '/labels');
    let l = labels.find((x) => x.name === BLOCK_LABEL);
    if (!l) l = await api(acct, '/labels', { method: 'POST', body: JSON.stringify({ name: BLOCK_LABEL }) });
    blockLabelId.current[acct] = l.id;
    return l.id;
  }, [api]);

  const createFilter = useCallback(async (acct, sender) => {
    const make = (action) => api(acct, '/settings/filters', {
      method: 'POST', body: JSON.stringify({ criteria: { from: sender }, action }),
    });
    try {
      const f = await make({ addLabelIds: ['TRASH'], removeLabelIds: ['INBOX'] });
      return { id: f.id, how: 'future mail goes to Trash' };
    } catch (e) {
      if (/exist/i.test(e.message)) return { id: null, how: 'a filter for this sender already existed' };
      if (e.status !== 400) throw e;
      const labelId = await getBlockLabel(acct);
      try {
        const f = await make({ addLabelIds: [labelId], removeLabelIds: ['INBOX', 'UNREAD'] });
        return { id: f.id, how: `future mail skips the inbox (filed under "${BLOCK_LABEL}")` };
      } catch (e2) {
        if (/exist/i.test(e2.message)) return { id: null, how: 'a filter for this sender already existed' };
        throw e2;
      }
    }
  }, [api, getBlockLabel]);

  const unsubscribe = useCallback(async (acct, t) => {
    const { https, mailto } = t.unsub;
    if (https && t.oneClick) {
      // RFC 8058 one-click. The sender's server doesn't answer cross-origin,
      // so the request goes out but its reply can't be read.
      await fetch(https, {
        method: 'POST', mode: 'no-cors',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      });
      return { text: 'unsubscribe request sent (one-click)' };
    }
    if (mailto) {
      const u = new URL(mailto);
      const to = decodeURIComponent(u.pathname);
      const subject = u.searchParams.get('subject') || 'unsubscribe';
      const body = u.searchParams.get('body') || 'unsubscribe';
      const raw = b64url(`To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}\r\n`);
      await api(acct, '/messages/send', { method: 'POST', body: JSON.stringify({ raw }) });
      return { text: `unsubscribe email sent to ${to}` };
    }
    if (https) return { text: 'this sender only offers an unsubscribe page', link: https };
    return { text: 'no unsubscribe option in this email' };
  }, [api]);

  const spam = useCallback(async (t) => {
    const acct = t.account;
    // Never block one of Steve's own connected addresses by mistake.
    if (!t.sender || accounts.includes(t.sender)) {
      setResults((r) => ({ ...r, [t.id]: { status: 'error', text: `Won't block ${t.sender || 'an empty sender'}.` } }));
      return;
    }
    setResults((r) => ({ ...r, [t.id]: { status: 'working', text: 'Working…' } }));
    const parts = [];
    let filterId = null;
    let link = null;
    try {
      await api(acct, `/threads/${t.id}/modify`, {
        method: 'POST', body: JSON.stringify({ addLabelIds: ['SPAM'], removeLabelIds: ['INBOX'] }),
      });
      parts.push('moved to Spam');
    } catch (e) {
      setResults((r) => ({ ...r, [t.id]: { status: 'error', text: `Couldn't move to Spam: ${e.message}` } }));
      return;
    }
    try {
      const f = await createFilter(acct, t.sender);
      filterId = f.id;
      parts.push(`blocked ${t.sender}, ${f.how}`);
    } catch (e) {
      parts.push(`filter failed (${e.message})`);
    }
    try {
      const u = await unsubscribe(acct, t);
      parts.push(u.text);
      link = u.link || null;
    } catch (e) {
      parts.push(`unsubscribe failed (${e.message})`);
    }
    setResults((r) => ({ ...r, [t.id]: { status: 'done', text: parts.join(' · '), link, undo: { filterId } } }));
  }, [api, accounts, createFilter, unsubscribe]);

  const undo = useCallback(async (t) => {
    const res = results[t.id];
    setResults((r) => ({ ...r, [t.id]: { ...res, status: 'working', text: 'Undoing…' } }));
    try {
      await api(t.account, `/threads/${t.id}/modify`, {
        method: 'POST', body: JSON.stringify({ addLabelIds: ['INBOX'], removeLabelIds: ['SPAM'] }),
      });
      if (res?.undo?.filterId) await api(t.account, `/settings/filters/${res.undo.filterId}`, { method: 'DELETE' });
      setResults((r) => { const n = { ...r }; delete n[t.id]; return n; });
    } catch (e) {
      setResults((r) => ({ ...r, [t.id]: { ...res, status: 'error', text: `Undo failed: ${e.message}` } }));
    }
  }, [api, results]);

  // Done from the Now queue: archive the thread (take it out of the inbox) and
  // drop it from the list. It stays in All Mail.
  const archive = useCallback(async (t) => {
    try {
      await api(t.account, `/threads/${t.id}/modify`, {
        method: 'POST', body: JSON.stringify({ removeLabelIds: ['INBOX'] }),
      });
      setThreads((prev) => ({ ...prev, [t.account]: (prev[t.account] || []).filter((x) => x.id !== t.id) }));
    } catch (e) {
      setErr(t.account, `Couldn't archive: ${e.message}`);
    }
  }, [api]);

  return { accounts, tokens, threads, pageTokens, loading, errors, results, connect, removeAccount, load, spam, undo, archive };
}
