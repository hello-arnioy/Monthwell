import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultPriorities } from '../public/budget.js';
import { loadReport, monthlyRevision, saveReport } from '../public/ledger.js';
import { clearMonthDraft, readMonthDrafts, writeMonthDraft } from '../public/month-drafts.js';

const month = '2026-12';
const account = 'test-account';
const record = {
  month, currency: 'BDT', priorities: defaultPriorities,
  entries: [{ id: 'payment', date: month + '-05', name: 'Payday', type: 'Income', category: 'Salary', receivedAs: 'bank', amount: 75000 }],
};

test('Keeps pending transactions across reloads and restores them for the same account', () => {
  const device = new Map();
  const storage = {
    get length() { return device.size; },
    key: index => [...device.keys()][index],
    getItem: key => device.get(key),
    setItem: (key, value) => device.set(key, value),
    removeItem: key => device.delete(key),
  };
  const draft = { record, draftId: 'original', revision: 'old', retryRevisions: ['pending'] };
  assert(writeMonthDraft(account, draft, null, storage));
  assert.deepEqual(readMonthDrafts(account, storage), {
    [month]: { ...draft, dirty: true, backedUp: true },
  });
  assert.deepEqual(readMonthDrafts('different-account', storage), {});

  const replacement = { ...draft, draftId: 'replacement', record: { ...record, entries: [] } };
  assert(!writeMonthDraft(account, replacement, null, storage));
  assert(writeMonthDraft(account, replacement, draft.draftId, storage));
  clearMonthDraft(account, month, draft.draftId, storage);
  assert.deepEqual(readMonthDrafts(account, storage)[month].record.entries, []);
  clearMonthDraft(account, month, replacement.draftId, storage);
  assert.deepEqual(readMonthDrafts(account, storage), {});
});

test('Retries the exact revision an unconfirmed Drive save committed and preserves other edits', async () => {
  const folder = { id: 'test-folder' };
  const id = 'test-sheet';
  let values;
  let exists = false;
  let loseResponse = true;
  const drive = {
    profile: { id: account },
    getFolder: async () => folder,
    findMonth: async () => exists ? id : null,
    createMonth: async () => { exists = true; return id; },
    sheetInfo: async () => ({ title: 'Sheet1', sheetId: 0 }),
    readCells: async () => ({ values, range: 'A1:H509' }),
    writeCells: async (_, [request]) => {
      values = request.updateCells.rows.map(row => row.values.map(({ userEnteredValue: value }) => value.numberValue ?? value.stringValue));
      if (loseResponse) {
        loseResponse = false;
        throw Object.assign(new Error('Connection closed after commit'), { status: 'upstream_error' });
      }
    },
  };
  await assert.rejects(saveReport(drive, record, null), { status: 'upstream_error' });
  const corrected = { ...record, entries: [{ ...record.entries[0], amount: 76000 }] };
  await assert.rejects(saveReport(drive, corrected, null), { status: 'conflict' });
  const revision = await monthlyRevision(record);
  assert.equal((await loadReport(drive, folder, month)).revision, revision);
  await saveReport(drive, corrected, null, [revision]);
  assert.deepEqual((await loadReport(drive, folder, month)).record, corrected);
});
