import { currencies, decimalPlaces } from './budget.js';
import { recordRevision, updateSheetValues, withDriveLock } from './ledger.js';

export const balanceTypes = {
  debt: { debt: 'Debt', due: 'Due', loan: 'Loan', emi: 'EMI plan' },
  savings: { savings: 'Regular savings', dps: 'DPS', fdr: 'FDR' },
};

const marker = 'Monthwell debt and savings v1';
const headers = ['ID', 'List', 'Type', 'Name', 'Currency', 'Current balance', 'Monthly installment or deposit', 'Due or maturity date'];
const range = 'A1:H503';

function validAmount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 1e10;
}

function validDate(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validBalance(entry) {
  return entry && typeof entry.id === 'string' && /^[a-z0-9-]{1,60}$/.test(entry.id) &&
    Object.hasOwn(balanceTypes, entry.kind) && Object.hasOwn(balanceTypes[entry.kind], entry.type) &&
    typeof entry.name === 'string' && Boolean(entry.name.trim()) && entry.name.length <= 100 &&
    currencies.includes(entry.currency) && validAmount(entry.balance) && validAmount(entry.monthly) &&
    (entry.kind === 'debt' || entry.type === 'dps' || entry.monthly === 0) &&
    validDate(entry.date) && (entry.type !== 'savings' || entry.date === '');
}

export function balanceTotals(entries) {
  const totals = { debt: new Map(), installments: new Map(), savings: new Map() };
  const add = (map, currency, value) => map.set(currency, (map.get(currency) ?? 0) + value);
  for (const { kind, currency, balance, monthly } of entries) {
    add(totals[kind], currency, balance);
    if (kind === 'debt' && balance > 0 && monthly > 0) add(totals.installments, currency, monthly);
  }
  return totals;
}

function validateList(entries) {
  return entries.length <= 500 && entries.every(validBalance) && new Set(entries.map(entry => entry.id)).size === entries.length;
}

function asCells({ id, kind, type, name, currency, balance, monthly, date }) {
  const scale = 10 ** decimalPlaces(currency);
  return [id, kind, type, name, currency, balance / scale, monthly / scale, date];
}

async function readBalances(drive, id, sheet = {}) {
  const { values, range: address } = await drive.readCells(id, sheet.title, undefined, range);
  if ((values == null && typeof address === 'string') || (Array.isArray(values) && !values.length)) {
    return { entries: [], revision: null, rows: 0 };
  }
  if (!Array.isArray(values) || values[0]?.[0] !== marker) {
    throw new Error('The debt and savings spreadsheet could not be read. Check its first row in Google Drive.');
  }
  const entries = values.slice(2).filter(row => row.some(cell => cell != null && cell !== '')).map(row => {
    const [id, kind, type, name, currency, balance, monthly = 0, date = ''] = row;
    const scale = 10 ** decimalPlaces(currency);
    return { id, kind, type, name, currency, balance: typeof balance === 'number' ? Math.round(balance * scale) : NaN,
      monthly: typeof monthly === 'number' || monthly === '' ? Math.round(Number(monthly) * scale) : NaN, date };
  });
  if (!validateList(entries)) throw new Error('Some debt or savings rows are invalid. Review the spreadsheet in Google Drive.');
  return { entries, revision: await recordRevision(entries.map(asCells)), rows: values.length };
}

export async function loadBalances(drive) {
  const folder = await drive.getFolder();
  const id = folder && await drive.findBalances(folder.id);
  return id ? readBalances(drive, id) : { entries: [], revision: null };
}

export async function saveBalances(drive, entries, baseRevision) {
  if (!validateList(entries)) throw new Error('Check your balances and amounts. The list can hold up to 500 records.');
  const cells = entries.map(asCells);
  const revision = await recordRevision(cells);
  return withDriveLock(drive, async () => {
    const folder = await drive.getFolder(true);
    let id = await drive.findBalances(folder.id);
    if (!id && baseRevision) throw new Error('The debt and savings spreadsheet is missing from your Monthwell folder.');
    if (!id) id = await drive.createBalances(folder.id);
    const sheet = await drive.sheetInfo(id);
    const saved = await readBalances(drive, id, sheet);
    if (saved.revision === revision) return { entries, revision, folder };
    if (saved.revision !== baseRevision) {
      const error = new Error('The list changed in Google Drive. Close the form, refresh, and try again.');
      error.status = 'balance_conflict';
      throw error;
    }
    await drive.writeCells(id, [
      updateSheetValues(sheet, [[marker], headers, ...cells], saved.rows, headers.length),
      { repeatCell: {
        range: { sheetId: sheet.sheetId, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: headers.length },
        cell: { userEnteredFormat: { textFormat: { bold: true }, wrapStrategy: 'WRAP' } },
        fields: 'userEnteredFormat(textFormat,wrapStrategy)',
      } },
      { updateDimensionProperties: {
        range: { sheetId: sheet.sheetId, dimension: 'COLUMNS', startIndex: 3, endIndex: 4 },
        properties: { pixelSize: 240 },
        fields: 'pixelSize',
      } },
    ]);
    return { entries, revision, folder };
  });
}
