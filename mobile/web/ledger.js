import { decimalPlaces, validateMonth, summarize, recommend } from './budget.js';
import { sha256 } from '@noble/hashes/sha2.js';

const PREFIX = 'Monthwell · ';
const MARKER = 'Monthwell monthly ledger v2';
const LEGACY_MARKER = 'Monthwell monthly ledger v1';
const DRIVE_ID = /^[A-Za-z0-9_-]{3,160}$/;
const urlFor = id => 'https://docs.google.com/spreadsheets/d/' + id + '/edit';

class LedgerError extends Error {
  constructor(message, status = 'invalid_month') {
    super(message);
    this.status = status;
  }
}

async function readMonth(drive, id, month, sheet = {}, signal) {
  const data = await drive.readCells(id, sheet.title, signal);
  const values = data.values;
  if ((values == null && typeof data.range !== 'string') || (values != null && !Array.isArray(values))) throw new LedgerError('The monthly spreadsheet returned unreadable rows.');
  if (!values?.length) return { ...sheet, record: null, revision: null, rows: 0 };
  const [marker, savedMonth, currency, revision] = values[0];
  if (marker !== MARKER && marker !== LEGACY_MARKER) throw new LedgerError('This report’s first row was changed. Open the spreadsheet to review it.');
  const [, essentials, emergency, debt] = values[1] ?? [];
  const record = { month: savedMonth, currency, priorities: { essentials: Number(essentials), emergency, debt }, entries: [] };
  for (const row of values.slice(8)) {
    if (!row.some(cell => cell !== '' && cell != null)) continue;
    const [date, name, type, category, amount, entryId, receivedAs, taxBasis] = row;
    const minor = Math.round(Number(amount) * 10 ** decimalPlaces(currency));
    const entry = { id: entryId, date, name, type, category, amount: minor };
    if (marker === MARKER && receivedAs) entry.receivedAs = receivedAs;
    if (marker === MARKER && taxBasis !== '' && taxBasis != null) entry.taxBasisBdt = Math.round(Number(taxBasis) * 100);
    record.entries.push(entry);
  }
  if (!validateMonth(record, month) || typeof revision !== 'string') {
    throw new LedgerError('The monthly sheet was changed and its rows could not be read. Review the spreadsheet before saving.');
  }
  return { ...sheet, record, revision: await recordRevision(record), rows: values.length };
}

function sheetRows(record, revision) {
  const totals = summarize(record.entries);
  const plan = recommend(totals, record.priorities);
  const amount = cents => cents / 10 ** decimalPlaces(record.currency);
  return [
    [MARKER, record.month, record.currency, revision],
    ['Priorities', record.priorities.essentials, record.priorities.emergency, record.priorities.debt],
    [],
    ['Take-home income', 'Expenses', 'Saved & invested', 'Unallocated', 'Investment target'],
    [amount(totals.income), amount(totals.expenses), amount(totals.savings), amount(totals.balance), amount(plan.investment)],
    ['Suggested rule', plan.percentages.join(' / '), plan.title],
    [],
    ['Date', 'Description', 'Type', 'Category', 'Amount', 'Entry ID', 'Source', 'Tax basis (BDT)'],
    ...record.entries.map(e => [e.date, e.name, e.type, e.category, amount(e.amount), e.id,
      e.receivedAs ?? '', e.taxBasisBdt === undefined ? '' : e.taxBasisBdt / 100]),
  ];
}

export function updateSheetValues(sheet, rows, previousRows, columns) {
  const cell = value => ({ userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value } });
  return { updateCells: {
    range: { sheetId: sheet.sheetId, startRowIndex: 0, endRowIndex: Math.max(rows.length, previousRows), startColumnIndex: 0, endColumnIndex: columns },
    rows: rows.map(row => ({ values: row.map(cell) })),
    fields: 'userEnteredValue',
  } };
}

function writeRequests(sheet, rows, currency) {
  const range = (startRowIndex, endRowIndex, startColumnIndex, endColumnIndex) => ({ sheetId: sheet.sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex });
  const dark = { red: 0.08, green: 0.20, blue: 0.15 };
  const white = { red: 1, green: 1, blue: 1 };
  const header = row => ({ repeatCell: { range: range(row, row + 1, 0, 8), cell: { userEnteredFormat: { backgroundColor: dark, textFormat: { bold: true, foregroundColor: white } } }, fields: 'userEnteredFormat(backgroundColor,textFormat)' } });
  const width = (startIndex, endIndex, pixelSize) => ({ updateDimensionProperties: { range: { sheetId: sheet.sheetId, dimension: 'COLUMNS', startIndex, endIndex }, properties: { pixelSize }, fields: 'pixelSize' } });
  const monetary = (target, formatCurrency = currency) => ({ repeatCell: { range: target, cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: decimalPlaces(formatCurrency) ? '#,##0.00' : '#,##0' } } }, fields: 'userEnteredFormat.numberFormat' } });
  return [
    updateSheetValues(sheet, rows, sheet.rows, 8),
    header(0), header(3), header(7),
    width(0, 1, 220), width(1, 2, 250), width(2, 8, 145),
    monetary(range(4, 5, 0, 5)),
    monetary(range(8, Math.max(9, rows.length), 4, 5)),
    monetary(range(8, Math.max(9, rows.length), 7, 8), 'BDT'),
  ];
}

export async function recordRevision(record) {
  const digest = sha256(new TextEncoder().encode(JSON.stringify(record)));
  return 'v1-' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function withDriveLock(drive, action) {
  return globalThis.navigator?.locks?.request
    ? navigator.locks.request('monthwell:' + drive.profile.id, action)
    : action();
}


export async function loadReport(drive, folder, month) {
  const id = await drive.findMonth(folder.id, month);
  if (!id) return { record: null, revision: null };
  return loadSavedReport(drive, { id, month });
}

export async function loadSavedReport(drive, { id, month }, signal) {
  if (!DRIVE_ID.test(id ?? '')) throw new LedgerError('This monthly report could not be opened.');
  const saved = await readMonth(drive, id, month, undefined, signal);
  return { record: saved.record, revision: saved.revision, url: urlFor(id) };
}

function normalizeReport(record) {
  const { month, currency, priorities } = record;
  if (!validateMonth(record, month)) throw new LedgerError('Review your entries and try saving again.');
  return { month, currency, priorities: {
    essentials: priorities.essentials, emergency: priorities.emergency, debt: priorities.debt,
  }, entries: record.entries.map(({ id, date, name, type, category, amount, receivedAs, taxBasisBdt }) => ({
    id, date, name, type, category, amount,
    ...(receivedAs === undefined ? {} : { receivedAs }),
    ...(taxBasisBdt === undefined ? {} : { taxBasisBdt }),
  })) };
}

export function monthlyRevision(record) {
  return recordRevision(normalizeReport(record));
}

export async function saveReport(drive, record, baseRevision, retryRevisions = []) {
  const { month } = record;
  const normalized = normalizeReport(record);
  const revision = await recordRevision(normalized);
  const save = async () => {
    const folder = await drive.getFolder(true);
    let id = await drive.findMonth(folder.id, month);
    let current;
    if (id) {
      current = await readMonth(drive, id, month, await drive.sheetInfo(id));
      if (current.revision === revision) return { folder, revision, url: urlFor(id) };
      if (current.revision !== (baseRevision ?? null) && !retryRevisions.includes(current.revision)) {
        throw new LedgerError('The Drive copy changed. Export your draft or load the latest copy.', 'conflict');
      }
    } else {
      if (baseRevision) throw new LedgerError('The saved spreadsheet is missing. Check your Monthwell folder before saving.', 'conflict');
      id = await drive.createMonth(folder.id, month, PREFIX + month);
      if (!DRIVE_ID.test(id ?? '')) throw new LedgerError('Drive did not confirm the spreadsheet. Check your Monthwell folder before trying again.');
      current = { ...await drive.sheetInfo(id), rows: 0 };
    }
    await drive.writeCells(id, writeRequests(current, sheetRows(normalized, revision), normalized.currency));
    return { folder, revision, url: urlFor(id) };
  };
  return withDriveLock(drive, save);
}
