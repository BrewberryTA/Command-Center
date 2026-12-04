// src/hooks/useEmailActionMeta.js
// Per-thread extras for Email Actions tiles: notes, attachments, status, and
// priority / due-date overrides — the same things a TaskCard can hold.
//
// Gmail stays the source of truth for *which* items are open (the `Action`
// label). This only stores what Steve adds on top, in Firestore at
// users/{uid}/emailActions/{threadId} (covered by the existing
// users/{uid}/** rule). Attachments go to Storage under
// users/{uid}/attachments/email-{threadId}/ (covered by storage.rules).
//
// Note: the daily brief runs in the cloud and can't read Firestore, so
// overrides made here show in Command Center only, not in the brief email.

import { useState, useEffect, useCallback } from 'react';
import { collection, onSnapshot, doc, setDoc, arrayUnion, Timestamp } from 'firebase/firestore';
import { db } from '../lib/firebase.js';

const toDate = (v) => (v?.toDate ? v.toDate() : v ? new Date(v) : null);

export function useEmailActionMeta(uid) {
  const [meta, setMeta] = useState({});
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!uid) { setMeta({}); return undefined; }
    const ref = collection(db, 'users', uid, 'emailActions');
    return onSnapshot(ref, (snap) => {
      const out = {};
      snap.forEach((d) => {
        const data = d.data();
        out[d.id] = {
          ...data,
          notes: (data.notes || []).map((n) => ({ ...n, timestamp: toDate(n.timestamp) })),
          attachments: data.attachments || [],
          createdAt: toDate(data.createdAt),
        };
      });
      setMeta(out);
    }, (err) => setError(err.message));
  }, [uid]);

  const write = useCallback(async (threadId, fields) => {
    if (!uid || !threadId) return;
    try {
      await setDoc(doc(db, 'users', uid, 'emailActions', threadId), {
        ...fields,
        lastTouchedAt: Timestamp.now(),
      }, { merge: true });
    } catch (err) {
      setError(err.message);
    }
  }, [uid]);

  const update = useCallback((threadId, fields) => write(threadId, fields), [write]);

  const addNote = useCallback((threadId, text, author) => {
    if (!text?.trim()) return Promise.resolve();
    return write(threadId, {
      notes: arrayUnion({ text: text.trim(), timestamp: Timestamp.now(), author: author || 'User' }),
    });
  }, [write]);

  const addAttachment = useCallback(
    (threadId, attachment) => write(threadId, { attachments: arrayUnion(attachment) }),
    [write],
  );

  return { meta, error, update, addNote, addAttachment };
}
