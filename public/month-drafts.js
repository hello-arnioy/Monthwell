import { monthPattern, validateMonth } from './budget.js';

const prefixFor = account => 'monthwell:pending-report:' + encodeURIComponent(account) + ':';
const keyFor = (account, month) => prefixFor(account) + month;

function decode(text, month) {
  if (!text) return null;
  try {
    const draft = JSON.parse(text);
    return typeof draft?.draftId === 'string' && validateMonth(draft.record, month) ? {
      record: draft.record,
      draftId: draft.draftId,
      revision: typeof draft.revision === 'string' ? draft.revision : null,
      retryRevisions: Array.isArray(draft.retryRevisions)
        ? draft.retryRevisions.filter(value => typeof value === 'string').slice(-8) : [],
      dirty: true,
      backedUp: true,
    } : null;
  } catch {
    return null;
  }
}

export function readMonthDrafts(account, storage = undefined) {
  const drafts = {};
  try {
    const device = storage ?? globalThis.localStorage;
    const prefix = prefixFor(account);
    for (let index = 0; index < device.length; index++) {
      const key = device.key(index);
      if (!key?.startsWith(prefix)) continue;
      const month = key.slice(prefix.length);
      if (!monthPattern.test(month)) continue;
      const draft = decode(device.getItem(key), month);
      if (draft) drafts[month] = draft;
    }
  } catch {
    // A private browsing profile or OS policy can disable device storage.
  }
  return drafts;
}

export function writeMonthDraft(account, draft, expectedId, storage = undefined) {
  try {
    const device = storage ?? globalThis.localStorage;
    const key = keyFor(account, draft.record.month);
    const existingId = decode(device.getItem(key), draft.record.month)?.draftId ?? null;
    if (existingId !== expectedId) return false;
    const { record, draftId, revision, retryRevisions } = draft;
    device.setItem(key, JSON.stringify({ record, draftId, revision, retryRevisions }));
    return true;
  } catch {
    return false;
  }
}

export function clearMonthDraft(account, month, expectedId, storage = undefined) {
  if (!expectedId) return;
  try {
    const device = storage ?? globalThis.localStorage;
    const key = keyFor(account, month);
    if (decode(device.getItem(key), month)?.draftId === expectedId) device.removeItem(key);
  } catch {
    // Retried saves are idempotent if the local copy could not be removed.
  }
}
