import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billCalendar, billEntryId, billsForMonth, changeBill, dueDate, loadBills, nextBillMonth, saveBills } from '../public/bills.js';
import { validateMonth, defaultPriorities } from '../public/budget.js';

const rent = {
  id: 'rent-one', from: '2026-12', until: '', name: 'Rent', amount: 1_250_000, currency: 'BDT',
  type: 'Needs', category: 'Housing', source: 'bank', day: 31, remindDays: 3,
};

test('Repeats monthly, clamps due dates, and suppresses reminders for the paid month only', () => {
  assert.equal(nextBillMonth('2026-12'), '2027-01');
  assert.equal(dueDate('2027-02', 31), '2027-02-28');
  assert.equal(dueDate('2028-02', 31), '2028-02-29');
  assert.equal(billsForMonth([rent], '2026-11', [], '2026-11-28').length, 0);
  assert.equal(billsForMonth([rent], '2026-12', [], '2026-12-27')[0].reminds, false);
  assert.equal(billsForMonth([rent], '2026-12', [], '2026-12-28')[0].reminds, true);
  assert.equal(billsForMonth([{ ...rent, remindDays: null }], '2026-12', [], '2027-01-01')[0].reminds, false);
  const payment = {
    id: billEntryId(rent.id), name: rent.name, date: '2026-12-29', type: rent.type, category: rent.category,
    amount: rent.amount, receivedAs: rent.source,
  };
  assert(validateMonth({ month: '2026-12', currency: 'BDT', priorities: defaultPriorities, entries: [payment] }, '2026-12'));
  assert.equal(billsForMonth([rent], '2026-12', [payment], '2026-12-29')[0].reminds, false);
  assert.equal(billsForMonth([rent], '2026-12', [], '2026-12-29')[0].reminds, true);
  assert.equal(billsForMonth([rent], '2027-01', [], '2027-01-29')[0].reminds, true);
});

test('Edits and deletions preserve earlier bill versions', () => {
  const edited = changeBill([rent], rent.id, '2027-01', { ...rent, amount: 1_300_000 });
  assert.equal(billsForMonth(edited, '2026-12', [], '2027-01-01')[0].bill.amount, rent.amount);
  assert.equal(billsForMonth(edited, '2027-01', [], '2027-01-01')[0].bill.amount, 1_300_000);
  const removed = changeBill(edited, rent.id, '2027-02', null);
  assert.equal(billsForMonth(removed, '2027-02', [], '2027-02-01').length, 0);
  assert.equal(billsForMonth(removed, '2027-01', [], '2027-02-01').length, 1);
});

test('Round-trips bill settings in Drive and rejects conflicting writes', async () => {
  const folder = { id: 'monthwell-folder' };
  let id = null;
  let values = [];
  let writes = 0;
  const drive = {
    profile: { id: 'test-user' },
    getFolder: async () => folder,
    findBills: async () => id,
    createBills: async () => { id = 'my-bills'; return id; },
    sheetInfo: async () => ({ sheetId: 0, title: 'Sheet1' }),
    readCells: async (_id, _title, _signal, range) => ({ range, values }),
    writeCells: async (_id, [request]) => {
      writes++;
      const { range, rows } = request.updateCells;
      assert.equal(range.endColumnIndex, 11);
      assert(range.endRowIndex >= values.length);
      values = rows.map(row => row.values.map(({ userEnteredValue: value }) => value.numberValue ?? value.stringValue));
    },
  };
  assert.deepEqual(await loadBills(drive, folder), { schedule: [], revision: null });
  const saved = await saveBills(drive, [rent], null);
  assert.deepEqual((await loadBills(drive, folder)).schedule, [rent]);
  assert.equal((await saveBills(drive, [rent], null)).revision, saved.revision);
  assert.equal(writes, 1);
  await assert.rejects(saveBills(drive, [], null), { status: 'bill_conflict' });
  const edited = changeBill([rent], rent.id, '2027-01', { ...rent, remindDays: 0, source: 'cash' });
  const changed = await saveBills(drive, edited, saved.revision);
  assert.deepEqual((await loadBills(drive, folder)).schedule, edited);
  await saveBills(drive, changeBill(edited, rent.id, '2027-01', null), changed.revision);
  assert.equal((await loadBills(drive, folder)).schedule.length, 1);
});

test('Calendar export includes a monthly event, reminder offset, and escaped bill names', () => {
  const name = 'ভাড়া, বাড়ি; ' + '৳'.repeat(40) + '\nSample';
  const file = billCalendar({ ...rent, name }, '2027-01-31', new Date('2027-01-30T10:00:00Z'));
  assert(file.split('\r\n').every(line => Buffer.byteLength(line) <= 75));
  const unfolded = file.replaceAll('\r\n ', '');
  assert(unfolded.includes('DTSTART;VALUE=DATE:20270131'));
  assert(unfolded.includes('RRULE:FREQ=MONTHLY;BYMONTHDAY=31,-1;BYSETPOS=1'));
  assert(unfolded.includes('TRIGGER:-P3D'));
  assert(unfolded.includes('ভাড়া\\, বাড়ি\\;'));
  assert(unfolded.includes('\\nSample'));
  assert(billCalendar({ ...rent, day: 15, remindDays: 0 }, '2027-01-31').includes('DTSTART;VALUE=DATE:20270215'));
});
