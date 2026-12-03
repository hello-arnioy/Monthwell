import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGoogleDrive } from '../public/google.js';
import { findSavedReports, readSavedReports } from '../public/history.js';

const folder = 'private-folder';
const sheetType = 'application/vnd.google-apps.spreadsheet';

function driveFile(id, month, options = {}) {
  return {
    id, ownedByMe: true, shared: false, trashed: false, mimeType: sheetType, parents: [folder],
    appProperties: { monthwell: 'report-v1', month }, version: '2', ...options,
  };
}

function savedRows(month, description) {
  return [
    ['Monthwell monthly ledger v2', month, 'BDT', 'saved'],
    ['Priorities', 0, 'unknown', 'unknown'],
    [], [], [], [], [],
    ['Date', 'Description', 'Type', 'Category', 'Amount', 'Entry ID'],
    [month + '-01', description, 'Income', 'Salary', 61000, 'entry-1', 'bank', 63000],
  ];
}

test('Paginates app reports, including empty pages, and excludes other accounts and folders', async () => {
  let sheetReads = 0;
  const request = async (url, { headers }) => {
    assert.equal(headers.Authorization, 'Bearer test-token');
    const address = new URL(url);
    if (address.hostname === 'openidconnect.googleapis.com') {
      return Response.json({ sub: 'account-one', email: 'sample@example.test', email_verified: true });
    }
    if (address.hostname === 'www.googleapis.com') {
      const query = address.searchParams.get('q');
      assert(query.includes("'me' in owners"));
      assert(query.includes("'private-folder' in parents"));
      assert(query.includes("value='report-v1'"));
      const token = address.searchParams.get('pageToken');
      const pages = {
        first: { files: [driveFile('valid-old', '2025-08'), driveFile('not-private', '2025-09', { shared: true })], nextPageToken: 'empty' },
        empty: { files: [], nextPageToken: 'last' },
        last: { files: [
          driveFile('valid-new', '2026-12'),
          driveFile('not-owned', '2026-11', { ownedByMe: false }),
          driveFile('other-folder', '2026-10', { parents: ['away-folder'] }),
          driveFile('unrelated', '2026-09', { appProperties: {} }),
        ] },
      };
      return Response.json(pages[token ?? 'first']);
    }
    sheetReads++;
    const pathname = address.pathname;
    assert(pathname.includes('/values/'));
    assert(pathname.endsWith(encodeURIComponent('A1:H509')));
    const newer = pathname.includes('valid-new');
    return Response.json({ values: savedRows(newer ? '2026-12' : '2025-08', newer ? 'New salary' : 'Old salary') });
  };
  const client = await createGoogleDrive({ accessToken: 'test-token', expiresAt: Date.now() + 10_000 }, request);
  const inventory = await findSavedReports(client, folder);
  assert.deepEqual(inventory.reports.map(item => item.month), ['2026-12', '2025-08']);
  assert.equal(inventory.unavailable, 4);
  const loaded = [];
  await readSavedReports(client, inventory.reports, { onBatch: results => loaded.push(...results) });
  assert.deepEqual(loaded.map(item => item.saved.record.entries[0].name), ['New salary', 'Old salary']);
  assert.equal(sheetReads, 2);
});

test('Omits ambiguous months and deduplicates overlapping pages', async () => {
  const drive = {
    async listReports(_id, token) {
      return token
        ? { reports: [{ id: 'repeated', month: '2026-12' }, { id: 'duplicate-b', month: '2026-11' }], unavailable: 0 }
        : { reports: [{ id: 'repeated', month: '2026-12' }, { id: 'duplicate-a', month: '2026-11' }], unavailable: 0, next: 'second' };
    },
  };
  const result = await findSavedReports(drive, folder);
  assert.deepEqual(result.reports.map(item => item.id), ['repeated']);
  assert.deepEqual([...result.duplicates], ['2026-11']);
});

test('Retries a throttled report and keeps the rest of the history available', async () => {
  const calls = new Map();
  const drive = {
    async readCells(id) {
      const count = (calls.get(id) ?? 0) + 1;
      calls.set(id, count);
      if (id === 'retry' && count === 1) throw Object.assign(new Error('Try again'), { status: 'rate_limited' });
      if (id === 'broken') throw new Error('Unreadable');
      return { values: savedRows('2026-12', 'Salary') };
    },
  };
  const loaded = [];
  const waited = [];
  await readSavedReports(drive, ['retry', 'broken', 'loaded'].map(id => ({ id, month: '2026-12' })), {
    onBatch: batch => loaded.push(...batch),
    wait: async delay => waited.push(delay),
  });
  assert.equal(calls.get('retry'), 2);
  assert.equal(calls.get('loaded'), 1);
  assert.equal(loaded.filter(result => result.saved?.record).length, 2);
  assert.equal(loaded.find(result => result.report.id === 'broken').error.message, 'Unreadable');
  assert.deepEqual(waited, [1000]);
});

test('Stops returning reports when the account session is cancelled', async () => {
  const controller = new AbortController();
  const loaded = [];
  const drive = {
    async readCells() {
      controller.abort();
      return { values: savedRows('2026-12', 'Salary') };
    },
  };
  await assert.rejects(() => readSavedReports(drive, [{ id: 'account-one', month: '2026-12' }], {
    signal: controller.signal, onBatch: batch => loaded.push(...batch),
  }), { name: 'AbortError' });
  assert.deepEqual(loaded, []);
});
