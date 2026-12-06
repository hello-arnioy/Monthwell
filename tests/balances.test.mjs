import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balanceTotals, changeDpsPayment, dpsDue, loadBalances, saveBalances, validBalance } from '../public/balances.js';

const entry = { id: 'test-one', kind: 'debt', type: 'loan', name: 'Training loan', currency: 'BDT', balance: 2_500_000,
  monthly: 235_000, date: '2027-01-03' };

test('Separates debt, dues, loans, installments, and savings by currency', () => {
  const entries = [
    entry,
    { ...entry, id: 'emi', type: 'emi', balance: 950_000, monthly: 75_000 },
    { ...entry, id: 'credit', type: 'debt', balance: 29_000, monthly: 0 },
    { ...entry, id: 'closed', type: 'debt', balance: 0, monthly: 500_000 },
    { ...entry, id: 'one-time', type: 'due', currency: 'USD', balance: 10_000, monthly: 0 },
    { ...entry, id: 'regular', kind: 'savings', type: 'savings', balance: 250_000, date: '', monthly: 0 },
    { ...entry, id: 'dps', kind: 'savings', type: 'dps', balance: 200_000, monthly: 50_000 },
    { ...entry, id: 'fdr', kind: 'savings', type: 'fdr', currency: 'USD', balance: 98_745, monthly: 0 },
  ];
  assert(entries.every(validBalance));
  assert.deepEqual(balanceTotals(entries), {
    debt: new Map([['BDT', 29_000]]),
    dues: new Map([['USD', 10_000]]),
    loans: new Map([['BDT', 3_450_000]]),
    installments: new Map([['BDT', 310_000]]),
    savings: new Map([['BDT', 450_000], ['USD', 98_745]]),
    bonds: new Map(),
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
      assert.equal(range, 'A1:I503');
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
  const plan = { ...entry, id: 'dps', kind: 'savings', type: 'dps', starts: '2026-12', monthly: 5000, balance: 1000, date: '' };
  const bond = { id: 'bond', kind: 'savings', type: 'prizebond', name: '৳100 prize bond', balance: 10000,
    monthly: 0, currency: 'BDT', date: '', series: 'কখ', serial: '0012345' };
  const paid = changeDpsPayment(plan, '2026-12', plan.monthly, '2026-12');
  const extra = await saveBalances(drive, [bond, paid, ...updated], edited.revision);
  const loaded = await loadBalances(drive);
  assert.equal(loaded.revision, extra.revision);
  assert.deepEqual(loaded.entries, [paid, ...updated, bond]);
  assert.equal(balanceTotals(loaded.entries).savings.get('BDT'), 16000);
  assert(!dpsDue(loaded.entries[0], '2026-12'));
  assert(dpsDue(loaded.entries[0], '2027-01'));
  await assert.rejects(saveBalances(drive, [bond, { ...bond, id: 'different' }], extra.revision), /distinct records/);
  await saveBalances(drive, [], extra.revision);
  assert.deepEqual((await loadBalances(drive)).entries, []);
});

test('Edits or removes a single DPS installment without counting it twice', () => {
  const plan = { ...entry, kind: 'savings', type: 'dps', starts: '2026-12', balance: 35000, monthly: 5000, date: '2027-02-02' };
  assert(!dpsDue(plan, '2026-11'));
  assert(!dpsDue(plan, '2027-03'));
  assert.throws(() => changeDpsPayment(plan, '2027-01', 5000, '2026-12'), /valid installment/);
  const paid = changeDpsPayment(plan, '2026-12', 5000, '2026-12');
  const corrected = changeDpsPayment(paid, '2026-12', 4500, '2026-12');
  assert.deepEqual(corrected.payments, [{ month: '2026-12', amount: 4500 }]);
  assert.equal(balanceTotals([corrected]).savings.get('BDT'), 39500);
  const cleared = changeDpsPayment(corrected, '2026-12', null, '2026-12');
  assert(dpsDue(cleared, '2026-12'));
  assert.equal(balanceTotals([cleared]).savings.get('BDT'), 35000);
});
