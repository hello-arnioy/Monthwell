import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultPriorities, validateMonth } from '../public/budget.js';
import { loadReport, saveReport } from '../public/ledger.js';
import { bangladeshIncomeYear, defaultTaxProfile, estimateBangladeshTax, summarizeBankIncome } from '../public/tax.js';

const taka = value => value * 100;
const month = '2026-12';

function income(id, amount, attributes = {}) {
  return { id, date: month + '-01', name: id, type: 'Income', category: 'Salary', amount: taka(amount), ...attributes };
}

test('Maps June and July to the assessment years that follow their income years', () => {
  assert.equal(bangladeshIncomeYear('2026-06').assessment, 2026);
  const period = bangladeshIncomeYear('2026-07');
  assert.equal(period.assessment, 2027);
  assert.equal(period.months[0], '2026-07');
  assert.equal(period.months[11], '2027-06');
  assert.equal(bangladeshIncomeYear('2024-12').supported, false);
  assert.equal(bangladeshIncomeYear('2030-07').supported, false);
});

test('Applies the enacted threshold and both minimum tax amounts', () => {
  const tax = (value, options = {}) => estimateBangladeshTax({ salary: 0, ordinary: taka(value) }, 2027, { ...defaultTaxProfile, ...options }).tax;
  assert.equal(tax(400_000), 0);
  assert.equal(tax(400_001), taka(5_000));
  assert.equal(tax(400_001, { newTaxpayer: true }), taka(1_000));
  assert.equal(tax(700_000), taka(30_000));
  assert.equal(tax(1_100_000), taka(90_000));
  assert.equal(tax(1_600_000), taka(190_000));
  assert.equal(tax(3_600_000), taka(690_000));
  assert.equal(tax(3_600_100), taka(690_030));
});

test('Uses employment exemption, higher thresholds and the dependent allowance', () => {
  const profile = { category: 'disabled', dependents: 1, newTaxpayer: false };
  const tax = estimateBangladeshTax({ salary: taka(1_800_000), ordinary: taka(100_000) }, 2027, profile);
  assert.equal(tax.salaryExemption, taka(500_000));
  assert.equal(tax.taxable, taka(1_400_000));
  assert.equal(tax.threshold, taka(575_000));
  assert.equal(tax.tax, taka(115_000));
  const senior = estimateBangladeshTax({ salary: taka(630_000), ordinary: 0 }, 2026, { ...profile, category: 'senior', dependents: 0 });
  assert.equal(senior.salaryExemption, taka(210_000));
  assert.equal(senior.tax, 0);
});

test('Applies the future rates only to the assessment years covered by the Finance Act', () => {
  const tax = (value, year) => estimateBangladeshTax({ salary: 0, ordinary: taka(value) }, year);
  assert.equal(tax(450_000, 2028).tax, 0);
  assert.equal(tax(500_000, 2030).tax, 0);
  assert.equal(tax(30_000_100, 2029).tax - tax(30_000_000, 2029).tax, taka(35));
  assert.equal(tax(30_000_100, 2030).tax - tax(30_000_000, 2030).tax, taka(35));
  assert.equal(tax(500_000, 2031), null);
});

test('Counts only bank income already received and respects BDT overrides', () => {
  const receipts = [
    income('bank', 70_000, { receivedAs: 'bank' }),
    income('cash', 200_000, { receivedAs: 'cash' }),
    income('unclassified', 80_000),
    income('gross', 80_000, { receivedAs: 'bank', taxBasisBdt: taka(100_000) }),
    income('ordinary', 50_000, { receivedAs: 'bank', category: 'Business', taxBasisBdt: taka(25_000) }),
    income('transfer', 50_000, { receivedAs: 'bank', category: 'Other income', taxBasisBdt: 0 }),
    income('groceries', 4_000, { type: 'Needs', category: 'Groceries', receivedAs: 'bank' }),
    income('future', 50_000, { receivedAs: 'bank', date: month + '-09' }),
  ];
  const record = { month, currency: 'BDT', priorities: defaultPriorities, entries: receipts };
  assert(validateMonth(record, month));
  assert.deepEqual(summarizeBankIncome(record, month + '-05'), {
    salary: taka(170_000), ordinary: taka(25_000), cash: 1, unclassified: 1, noBdt: 0, usedDeposit: 1,
  });
  const foreign = summarizeBankIncome({ ...record, currency: 'USD' }, month + '-05');
  assert.equal(foreign.salary, taka(100_000));
  assert.equal(foreign.noBdt, 1);
  assert(!validateMonth({ ...record, entries: [income('cash', 3, { receivedAs: 'cash', taxBasisBdt: 0 })] }, month));
  assert(!validateMonth({
    ...record, entries: [{ ...receipts.find(entry => entry.type === 'Needs'), taxBasisBdt: 0 }],
  }, month));
});

test('Keeps older reports readable and round-trips sources for income, spending, and savings', async () => {
  const bank = income('salary', 80_000);
  let cells = [
    ['Monthwell monthly ledger v1', month, 'BDT', 'old-revision'],
    ['Priorities', 0, 'unknown', 'unknown'],
    [], [], [], [], [],
    ['Date', 'Description', 'Type', 'Category', 'Amount', 'Entry ID'],
    [bank.date, bank.name, bank.type, bank.category, 80_000, bank.id],
  ];
  const folder = { id: 'folder-one' };
  let writes = 0;
  const drive = {
    profile: { id: 'test-user' },
    getFolder: async () => folder,
    findMonth: async () => 'sheet-one',
    sheetInfo: async () => ({ title: 'Sheet1', sheetId: 0 }),
    readCells: async () => ({ values: cells }),
    writeCells: async (_id, requests) => {
      writes++;
      const update = requests[0].updateCells;
      assert.equal(update.range.endColumnIndex, 8);
      cells = update.rows.map(row => row.values.map(cell => cell.userEnteredValue.numberValue ?? cell.userEnteredValue.stringValue));
    },
  };
  const legacy = await loadReport(drive, folder, month);
  assert.deepEqual(legacy.record.entries, [bank]);
  assert.equal(summarizeBankIncome(legacy.record).unclassified, 1);
  const record = { ...legacy.record, entries: [
    { ...bank, receivedAs: 'bank', taxBasisBdt: 0 },
    income('groceries', 2_000, { type: 'Needs', category: 'Groceries', receivedAs: 'cash' }),
    income('investing', 3_000, { type: 'Savings', category: 'Investment', receivedAs: 'bank' }),
    income('previous', 2_500, { type: 'Wants', category: 'Shopping' }),
    income('other-income', 4_000, { receivedAs: 'other' }),
  ] };
  const saved = await saveReport(drive, record, legacy.revision);
  assert.equal(cells[0][0], 'Monthwell monthly ledger v2');
  assert.equal(cells[7][6], 'Source');
  assert.deepEqual(cells.slice(8).map(row => row.slice(6)), [
    ['bank', 0], ['cash', ''], ['bank', ''], ['', ''], ['other', ''],
  ]);
  assert.deepEqual((await loadReport(drive, folder, month)).record, record);
  assert.equal((await saveReport(drive, record, saved.revision)).revision, saved.revision);
  assert.equal(writes, 1);
});
