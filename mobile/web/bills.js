import { categories, currencies, decimalPlaces, monthPattern } from './budget.js';
import { recordRevision, updateSheetValues, withDriveLock } from './ledger.js';

const marker = 'Monthwell recurring bills v1';
const columns = ['Bill ID', 'Starts', 'Ends before', 'Description', 'Amount', 'Currency', 'Type', 'Category', 'Source', 'Due day', 'Remind days before'];
const range = 'A1:K503';
const billIdPattern = /^[a-z0-9-]{1,55}$/;
const dayMillis = 86_400_000;

export const reminderDays = [0, 1, 3, 7, 14];
export const billEntryId = id => 'bill-' + id;

export function dueDate(month, day) {
  const [year, number] = month.split('-').map(Number);
  return month + '-' + String(Math.min(day, new Date(Date.UTC(year, number, 0)).getUTCDate())).padStart(2, '0');
}

export function nextBillMonth(month) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
}

export function billsForMonth(schedule, month, entries, today) {
  const entriesById = new Map(entries.map(entry => [entry.id, entry]));
  return schedule.filter(bill => bill.from <= month && (!bill.until || month < bill.until)).map(bill => {
    const date = dueDate(month, bill.day);
    const payment = entriesById.get(billEntryId(bill.id));
    const daysLeft = (Date.parse(date) - Date.parse(today)) / dayMillis;
    return { bill, month, date, payment, daysLeft,
      reminds: !payment && bill.remindDays !== null && daysLeft <= bill.remindDays };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.bill.name.localeCompare(b.bill.name));
}

export function changeBill(schedule, id, month, updated) {
  const history = schedule.flatMap(bill => {
    if (bill.id !== id || (bill.until && bill.until <= month)) return [bill];
    return bill.from < month ? [{ ...bill, until: month }] : [];
  });
  return updated ? [...history, { ...updated, id, from: month, until: '' }] : history;
}

function validateSchedule(schedule) {
  if (schedule.length > 500) return false;
  const periods = new Map();
  for (const bill of schedule) {
    if (typeof bill.id !== 'string' || !billIdPattern.test(bill.id) || !monthPattern.test(bill.from) ||
        (bill.until !== '' && (!monthPattern.test(bill.until) || bill.until <= bill.from)) ||
        typeof bill.name !== 'string' || !bill.name.trim() || bill.name.length > 100 ||
        !Number.isSafeInteger(bill.amount) || bill.amount <= 0 || bill.amount > 1e10 ||
        !currencies.includes(bill.currency) || !['Needs', 'Wants'].includes(bill.type) ||
        !categories[bill.type].includes(bill.category) || !['bank', 'cash'].includes(bill.source) ||
        !Number.isInteger(bill.day) || bill.day < 1 || bill.day > 31 ||
        (bill.remindDays !== null && !reminderDays.includes(bill.remindDays))) return false;
    if (!periods.has(bill.id)) periods.set(bill.id, []);
    periods.get(bill.id).push(bill);
  }
  return [...periods.values()].every(versions => versions.sort((a, b) => a.from.localeCompare(b.from))
    .every((bill, index) => index === 0 || (versions[index - 1].until && versions[index - 1].until <= bill.from)));
}

const revisionOf = (schedule) => recordRevision(schedule.map(bill => [
  bill.id, bill.from, bill.until, bill.name, bill.amount, bill.currency, bill.type, bill.category, bill.source, bill.day, bill.remindDays,
]));

async function readSchedule(drive, id, sheet = {}) {
  const data = await drive.readCells(id, sheet.title, undefined, range);
  const { values } = data;
  if (values == null && typeof data.range === 'string') return { schedule: [], revision: null, rows: 0 };
  if (!Array.isArray(values)) throw new Error('The recurring bills spreadsheet could not be read.');
  if (!values.length) return { schedule: [], revision: null, rows: 0 };
  if (values[0]?.[0] !== marker) throw new Error('The recurring bills spreadsheet was changed. Check the first row in Google Drive.');
  const schedule = values.slice(2).filter(row => row.some(value => value != null && value !== '')).map(row => {
    const [id, from, until, name, amount, currency, type, category, source, day, remindDays] = row;
    return { id, from, until: until ?? '', name, amount: Math.round(Number(amount) * 10 ** decimalPlaces(currency)), currency, type, category, source, day,
      remindDays: remindDays == null || remindDays === '' ? null : remindDays };
  });
  if (!validateSchedule(schedule)) throw new Error('Some recurring bill rows are invalid. Review the spreadsheet in Google Drive.');
  return { schedule, revision: await revisionOf(schedule), rows: values.length };
}

export async function loadBills(drive, folder) {
  const id = folder && await drive.findBills(folder.id);
  if (!id) return { schedule: [], revision: null };
  return readSchedule(drive, id);
}

export async function saveBills(drive, schedule, baseRevision) {
  if (!validateSchedule(schedule)) throw new Error('Check the bill details. The schedule can hold up to 500 current and past versions.');
  const revision = await revisionOf(schedule);
  return withDriveLock(drive, async () => {
    const folder = await drive.getFolder(true);
    let id = await drive.findBills(folder.id);
    if (!id && baseRevision) throw new Error('The saved bill list is missing from your Monthwell folder.');
    if (!id) id = await drive.createBills(folder.id);
    const sheet = await drive.sheetInfo(id);
    const saved = await readSchedule(drive, id, sheet);
    if (saved.revision === revision) return { folder, schedule, revision };
    if (saved.revision !== baseRevision) {
      const error = new Error('Your bill list changed in Google Drive. Close this form, refresh the list, and try again.');
      error.status = 'bill_conflict';
      throw error;
    }
    const rows = [[marker], columns, ...schedule.map(bill => [
      bill.id, bill.from, bill.until, bill.name, bill.amount / 10 ** decimalPlaces(bill.currency),
      bill.currency, bill.type, bill.category, bill.source, bill.day, bill.remindDays ?? '',
    ])];
    await drive.writeCells(id, [
      updateSheetValues(sheet, rows, saved.rows, columns.length),
      { repeatCell: {
        range: { sheetId: sheet.sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: columns.length },
        cell: { userEnteredFormat: { textFormat: { bold: true }, wrapStrategy: 'WRAP' } },
        fields: 'userEnteredFormat(textFormat,wrapStrategy)',
      } },
      { updateDimensionProperties: {
        range: { sheetId: sheet.sheetId, dimension: 'COLUMNS', startIndex: 3, endIndex: 4 },
        properties: { pixelSize: 240 },
        fields: 'pixelSize',
      } },
    ]);
    return { folder, schedule, revision };
  });
}

function calendarText(value) {
  return value.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,');
}

function foldLine(line) {
  const encoder = new TextEncoder();
  const parts = [''];
  let bytes = 0;
  for (const character of line) {
    const length = encoder.encode(character).length;
    if (bytes + length > 75) {
      parts.push(' ');
      bytes = 1;
    }
    parts[parts.length - 1] += character;
    bytes += length;
  }
  return parts.join('\r\n');
}

export function billCalendar(bill, today, now = new Date()) {
  const month = today.slice(0, 7);
  let first = dueDate(bill.from > month ? bill.from : month, bill.day);
  if (first < today) first = dueDate(nextBillMonth(month), bill.day);
  const recurrence = bill.day <= 28 ? String(bill.day) : bill.day + ',-1;BYSETPOS=1';
  const label = calendarText('Bill due: ' + bill.name);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Monthwell//Bill reminders//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', 'UID:' + bill.id + '@monthwell',
    'DTSTAMP:' + now.toISOString().replace(/[-:]|\.\d{3}/g, ''),
    'DTSTART;VALUE=DATE:' + first.replaceAll('-', ''), 'RRULE:FREQ=MONTHLY;BYMONTHDAY=' + recurrence,
    'SUMMARY:' + label, 'TRANSP:TRANSPARENT', 'BEGIN:VALARM',
    'TRIGGER:' + (bill.remindDays ? '-P' + bill.remindDays + 'D' : 'PT0S'),
    'ACTION:DISPLAY', 'DESCRIPTION:' + label, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '',
  ].map(foldLine).join('\r\n');
}
