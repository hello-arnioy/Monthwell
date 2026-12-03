import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balanceTotals, loadBalances, saveBalances, validBalance } from '../public/balances.js';

const entry = { id: 'test-one', kind: 'debt', type: 'loan', name: 'Training loan', currency: 'BDT', balance: 2_500_000,
  monthly: 235_000, date: '2027-01-03' };

test('Totals outstanding debts and active installments separately from savings, by currency', () => {
  const entries = [
    entry,
    { ...entry, id: 'emi', type: 'emi', balance: 950_000, monthly: 75_000 },
    { ...entry, id: 'closed', type: 'debt', balance: 0, monthly: 500_000 },
    { ...entry, id: 'one-time', type: 'due', currency: 'USD', balance: 10_000, monthly: 0 },
    { ...entry, id: 'regular', kind: 'savings', type: 'savings', balance: 250_000, date: '', monthly: 0 },
    { ...entry, id: 'dps', kind: 'savings', type: 'dps', balance: 200_000, monthly: 50_000 },
    { ...entry, id: 'fdr', kind: 'savings', type: 'fdr', currency: 'USD', balance: 98_745, monthly: 0 },
  ];
  assert(entries.every(validBalance));
  assert.deepEqual(balanceTotals(entries), {
    debt: new Map([['BDT', 3_450_000], ['USD', 10_000]]),
    installments: new Map([['BDT', 310_000]]),
    savings: new Map([['BDT', 450_000], ['USD', 98_745]]),
  });
});

test('Validates amounts, real dates, and the fields that apply to each record type', () => {
  assert(validBalance({ ...entry, balance: 0, date: '2028-02-29' }));
  for (const change of [
    { balance: -1 }, { monthly: 0.25 }, { date: '2027-02-29' }, { currency: 'BTC' }, { type: 'fdr' },
    { kind: 'savings', type: 'fdr', monthly: 50_000 }, { kind: 'savings', type: 'savings', monthly: 0 },
  ]) assert(!validBalance({ ...entry, ...change }));
});

test('Creates, reloads, edits, and deletes balances in a dedicated private spreadsheet', async () => {
  let values;
  let found = false;
  let writes = 0;
  const folder = { id: 'folder-one' };
  const drive = {
    profile: { id: 'balance-owner' },
    getFolder: async () => folder,
    findBalances: async id => { assert.equal(id, folder.id); return found ? 'sheet-balances' : null; },
    createBalances: async () => { found = true; return 'sheet-balances'; },
    sheetInfo: async () => ({ title: 'Sheet1', sheetId: 0 }),
    readCells: async (id, _title, _signal, range) => {
      assert.equal(id, 'sheet-balances');
      assert.equal(range, 'A1:H503');
      return { values, range };
    },
    writeCells: async (id, [request]) => {
      assert.equal(id, 'sheet-balances');
      assert(request.updateCells.range.endRowIndex >= (values?.length ?? 0));
      writes++;
      values = request.updateCells.rows.map(row => row.values.map(({ userEnteredValue: cell }) => cell.numberValue ?? cell.stringValue));
    },
  };
  assert.deepEqual(await loadBalances(drive), { entries: [], revision: null });
  const fdr = { id: 'yen-fdr', kind: 'savings', type: 'fdr', name: 'Fixed deposit', currency: 'JPY',
    balance: 4800, monthly: 0, date: '' };
  const original = await saveBalances(drive, [entry, fdr], null);
  assert.equal(values[2][5], 25_000);
  assert.equal(values[3][5], 4800);
  assert.deepEqual((await loadBalances(drive)).entries, [entry, fdr]);
  assert.equal((await saveBalances(drive, [entry, fdr], null)).revision, original.revision);
  assert.equal(writes, 1);
  const updated = [{ ...entry, balance: 0 }];
  await assert.rejects(saveBalances(drive, updated, null), { status: 'balance_conflict' });
  const edited = await saveBalances(drive, updated, original.revision);
  assert.deepEqual((await loadBalances(drive)).entries, updated);
  await saveBalances(drive, [], edited.revision);
  assert.deepEqual((await loadBalances(drive)).entries, []);
});
