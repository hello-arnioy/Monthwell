import { currencies, decimalPlaces, monthPattern } from './budget.js';
import { recordRevision, updateSheetValues, withDriveLock } from './ledger.js';

export const balanceTypes = {
  debt: { debt: 'Debt', due: 'Due', loan: 'Loan', emi: 'EMI plan' },
  savings: { savings: 'Regular savings', dps: 'DPS', fdr: 'FDR', prizebond: '৳100 prize bond' },
};

export const bondValue = 10000;
const marker = 'Monthwell debt and savings v1';
const headers = ['ID', 'List', 'Type', 'Name', 'Currency', 'Current balance', 'Monthly installment or deposit', 'Due or maturity date', 'DPS history and prize bonds'];
const range = 'A1:I503';
const idPattern = /^[a-z0-9-]{1,60}$/;
const bondSeriesPattern = /^(?:[A-Z]{2,4}|[\u0995-\u09B9]{2,4})$/u;

function validAmount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 1e10;
}

function validDate(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function balanceAmount(entry) {
  return (entry.payments ?? []).reduce((balance, payment) => balance + payment.amount, entry.balance);
}

export function validBalance(entry) {
  if (!entry || typeof entry.id !== 'string' || !idPattern.test(entry.id) || !Object.hasOwn(balanceTypes, entry.kind) ||
      !Object.hasOwn(balanceTypes[entry.kind], entry.type) || typeof entry.name !== 'string' ||
      !entry.name.trim() || entry.name.length > 100 || !currencies.includes(entry.currency) ||
      !validAmount(entry.balance) || !validAmount(entry.monthly) || !validDate(entry.date)) return false;
  if (entry.type === 'prizebond') {
    return entry.currency === 'BDT' && entry.balance === bondValue && entry.monthly === 0 && !entry.date &&
      bondSeriesPattern.test(entry.series ?? '') && /^\d{7}$/.test(entry.serial ?? '') && entry.serial !== '0000000';
  }
  if (entry.type === 'dps') {
    const { starts = '', payments = [] } = entry;
    return (starts === '' || (monthPattern.test(starts) && (!entry.date || starts <= entry.date.slice(0, 7)))) &&
      Array.isArray(payments) && payments.length <= 600 &&
      payments.every(payment => payment && monthPattern.test(payment.month ?? '') &&
        validAmount(payment.amount) && payment.amount > 0) &&
      new Set(payments.map(payment => payment.month)).size === payments.length && validAmount(balanceAmount(entry));
  }
  return (entry.kind === 'debt' || entry.monthly === 0) && (entry.type !== 'savings' || entry.date === '');
}

export function dpsDue(entry, month) {
  return entry.type === 'dps' && entry.monthly > 0 && (!entry.starts || month >= entry.starts) &&
    (!entry.date || month <= entry.date.slice(0, 7)) && !entry.payments?.some(payment => payment.month === month);
}

export function changeDpsPayment(entry, month, amount, today) {
  if (entry.type !== 'dps' || !monthPattern.test(month) || month > today ||
      (amount !== null && (!validAmount(amount) || amount === 0))) {
    throw new Error('Choose a valid installment month and payment amount.');
  }
  const existing = (entry.payments ?? []).find(payment => payment.month === month);
  if (!existing && amount !== null && !dpsDue(entry, month)) {
    throw new Error('Choose a month within the DPS plan’s active period.');
  }
  const payments = (entry.payments ?? []).filter(payment => payment.month !== month);
  if (amount !== null) payments.push({ month, amount });
  const updated = { ...entry, payments: payments.sort((a, b) => a.month.localeCompare(b.month)) };
  if (!validBalance(updated)) throw new Error('The DPS balance or payment list exceeds its limit.');
  return updated;
}

export function liabilityGroup(type) {
  return type === 'due' ? 'dues' : type === 'loan' || type === 'emi' ? 'loans' : 'debt';
}

export function balanceTotals(entries) {
  const totals = { debt: new Map(), dues: new Map(), loans: new Map(), installments: new Map(), savings: new Map(), bonds: new Map() };
  const add = (map, currency, value) => map.set(currency, (map.get(currency) ?? 0) + value);
  for (const entry of entries) {
    const { kind, type, currency, balance, monthly } = entry;
    add(totals[kind === 'debt' ? liabilityGroup(type) : 'savings'], currency, balanceAmount(entry));
    if (type === 'prizebond') add(totals.bonds, currency, balance);
    if (kind === 'debt' && balance > 0 && monthly > 0) add(totals.installments, currency, monthly);
  }
  return totals;
}

function validateList(entries) {
  if (entries.length > 500 || !entries.every(validBalance)) return false;
  const bonds = entries.filter(entry => entry.type === 'prizebond');
  return new Set(entries.map(entry => entry.id)).size === entries.length &&
    new Set(bonds.map(entry => entry.series + ':' + entry.serial)).size === bonds.length;
}

function baseCells({ id, kind, type, name, currency, balance, monthly, date }) {
  const scale = 10 ** decimalPlaces(currency);
  return [id, kind, type, name, currency, balance / scale, monthly / scale, date];
}

function balanceCells(entries) {
  const base = entries.filter(entry => entry.type !== 'prizebond').map(baseCells);
  // Column I is an independent list keyed by ID. Earlier builds can edit A:H
  // without moving or deleting new DPS payment history or prize bonds.
  const extensions = entries.flatMap(entry => {
    if (entry.type === 'prizebond') return [entry];
    if (entry.type === 'dps' && (entry.starts || entry.payments?.length)) {
      return [{ id: entry.id, type: 'dps', currency: entry.currency, starts: entry.starts ?? '', payments: entry.payments ?? [] }];
    }
    return [];
  }).sort((a, b) => a.id.localeCompare(b.id));
  return Array.from({ length: Math.max(base.length, extensions.length) }, (_, index) => [
    ...(base[index] ?? Array(8).fill('')), ...(extensions[index] ? [JSON.stringify(extensions[index])] : []),
  ]);
}

async function readBalances(drive, id, sheet = {}) {
  const { values, range: address } = await drive.readCells(id, sheet.title, undefined, range);
  if ((values == null && typeof address === 'string') || (Array.isArray(values) && !values.length)) {
    return { entries: [], revision: null, rows: 0 };
  }
  if (!Array.isArray(values) || values[0]?.[0] !== marker) {
    throw new Error('The debt and savings spreadsheet could not be read. Check its first row in Google Drive.');
  }
  const entries = [];
  const extensions = new Map();
  for (const row of values.slice(2)) {
    if (row[8]) {
      let extension;
      try { extension = JSON.parse(row[8]); } catch {}
      if (!extension || !idPattern.test(extension.id ?? '') || !['prizebond', 'dps'].includes(extension.type) || extensions.has(extension.id)) {
        throw new Error('Some DPS or prize bond records could not be read. Review the spreadsheet in Google Drive.');
      }
      extensions.set(extension.id, extension);
    }
    if (!row.slice(0, 8).some(cell => cell != null && cell !== '')) continue;
    const [id, kind, type, name, currency, balance, monthly = 0, date = ''] = row;
    const scale = 10 ** decimalPlaces(currency);
    entries.push({ id, kind, type, name, currency, balance: typeof balance === 'number' ? Math.round(balance * scale) : NaN,
      monthly: typeof monthly === 'number' || monthly === '' ? Math.round(Number(monthly) * scale) : NaN, date });
  }
  for (const entry of entries) {
    const saved = extensions.get(entry.id);
    if (saved?.type === 'dps' && entry.type === 'dps') {
      if (saved.currency !== entry.currency) throw new Error('A DPS currency changed outside Monthwell. Restore its original currency in Google Drive.');
      entry.starts = saved.starts;
      entry.payments = saved.payments;
    }
  }
  entries.push(...[...extensions.values()].filter(entry => entry.type === 'prizebond'));
  if (!validateList(entries)) throw new Error('Some debt or savings rows are invalid. Review the spreadsheet in Google Drive.');
  return { entries, revision: await recordRevision(balanceCells(entries)), rows: values.length };
}

export async function loadBalances(drive) {
  const folder = await drive.getFolder();
  const id = folder && await drive.findBalances(folder.id);
  return id ? readBalances(drive, id) : { entries: [], revision: null };
}

export async function saveBalances(drive, entries, baseRevision) {
  if (!validateList(entries)) throw new Error('Check your amounts and prize bond numbers. This list supports 500 distinct records.');
  const cells = balanceCells(entries);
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
