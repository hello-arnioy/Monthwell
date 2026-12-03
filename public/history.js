import { loadSavedReport } from './ledger.js';

export async function findSavedReports(drive, folderId, signal) {
  const reports = new Map();
  const duplicates = new Set();
  const pageTokens = new Set();
  let unavailable = 0;
  let token = null;
  do {
    signal?.throwIfAborted();
    const page = await drive.listReports(folderId, token, signal);
    unavailable += page.unavailable;
    for (const report of page.reports) {
      if (duplicates.has(report.month)) continue;
      const previous = reports.get(report.month);
      if (previous && previous.id !== report.id) {
        duplicates.add(report.month);
        reports.delete(report.month);
      } else {
        reports.set(report.month, report);
      }
    }
    token = page.next;
    if (token && pageTokens.has(token)) throw new Error('Google repeated a page of reports. Refresh to try again.');
    if (token) pageTokens.add(token);
  } while (token);
  signal?.throwIfAborted();
  return { reports: [...reports.values()].sort((a, b) => b.month.localeCompare(a.month)), duplicates, unavailable };
}

function backoff(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export async function readSavedReports(drive, reports, { signal, onBatch, wait = backoff }) {
  const batchSize = 4;
  for (let index = 0; index < reports.length; index += batchSize) {
    let pending = reports.slice(index, index + batchSize);
    for (let attempt = 0; pending.length > 0; attempt++) {
      signal?.throwIfAborted();
      const results = await Promise.allSettled(pending.map(report => loadSavedReport(drive, report, signal)));
      signal?.throwIfAborted();
      const next = [];
      const finished = [];
      for (const [i, result] of results.entries()) {
        const report = pending[i];
        if (result.status === 'fulfilled') finished.push({ report, saved: result.value });
        else if (result.reason?.status === 'rate_limited' && attempt < 6) next.push(report);
        else finished.push({ report, error: result.reason });
      }
      onBatch(finished);
      const expired = finished.find(item => item.error?.status === 'reauthentication_required');
      if (expired) throw expired.error;
      pending = next;
      if (pending.length) await wait(2 ** attempt * 1000, signal);
    }
  }
}
