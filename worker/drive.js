const DRIVE = 'connector_5f3c8c41a1e54ad7a76272c89e2554fa';
const FOLDER = 'application/vnd.google-apps.folder';
const SHEET = 'application/vnd.google-apps.spreadsheet';
const PREFIX = 'Monthwell · ';
const MARKER = 'Monthwell monthly ledger v1';
const driveId = /^[A-Za-z0-9_-]{3,160}$/;
const saveLocks = new Set();

class DriveError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function reply(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function providerData(result) {
  if (result.structuredContent != null) return result.structuredContent;
  for (const block of result.content ?? []) {
    if (block.type !== 'text') continue;
    try { return JSON.parse(block.text); } catch { /* Try the next content block. */ }
  }
  throw new DriveError('upstream_error', 'Google Drive returned an unreadable response.');
}

async function invoke(binding, action, args) {
  let result;
  try { result = await binding.invoke(DRIVE, action, args); } catch {
    throw new DriveError('upstream_error', 'Google Drive did not confirm the request. Reload the month before trying again.');
  }
  if (result?.status !== 'success' || !result.result) {
    const status = result?.status ?? 'upstream_error';
    const messages = {
      reauthentication_required: 'Connect your Google Drive account to continue.',
      rate_limited: 'Google Drive is busy. Try again in a moment.',
      request_context_expired: 'This Drive request expired. Reload the month and try again.',
      tool_not_allowed: 'Google Drive permissions did not allow this action.',
      connector_access_disabled: 'Google Drive access is disabled for this site.',
    };
    throw new DriveError(status, messages[status] ?? 'Google Drive did not complete the request. Check your connection and folder access.', {
      ...(typeof result?.requestId === 'string' ? { requestId: result.requestId } : {}),
      ...(Number.isSafeInteger(result?.retryAfterMs) ? { retryAfterMs: result.retryAfterMs } : {}),
    });
  }
  return providerData(result.result);
}

function queryString(value) {
  return "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
}

async function find(binding, filter, limit = 30, token) {
  const result = await invoke(binding, 'search', {
    topn: limit, special_filter_query_str: filter,
    ...(token ? { page_token: token } : {}),
  });
  if (!Array.isArray(result?.results)) throw new DriveError('upstream_error', 'Google Drive returned an unreadable file list.');
  return result;
}

function folderResult(file) {
  return { id: file.id, name: file.title, shared: file.shared === true };
}

async function folders(binding, body) {
  const name = typeof body.query === 'string' ? body.query.trim().slice(0, 100) : '';
  const token = typeof body.token === 'string' && body.token.length <= 2048 ? body.token : undefined;
  const query = "trashed = false and 'me' in owners and mimeType = '" + FOLDER + "'" + (name ? ' and name contains ' + queryString(name) : '');
  const page = await find(binding, query, 25, token);
  const results = page.results.filter(f => driveId.test(f.id) && typeof f.title === 'string').map(folderResult);
  return { folders: results, next: page.next_page_token ?? null };
}

async function selectedFolder(binding, folderId, folderName) {
  if (!driveId.test(folderId ?? '') || typeof folderName !== 'string' || !folderName || folderName.length > 250) {
    throw new DriveError('invalid_request', 'Choose a folder from your Google Drive.');
  }
  const match = await find(binding, "trashed = false and 'me' in owners and mimeType = '" + FOLDER + "' and name = " + queryString(folderName), 100);
  const selected = match.results.find(f => f.id === folderId);
  if (!selected) throw new DriveError('folder_unavailable', 'This folder may have moved or been renamed. Choose it again in Drive settings.');
  return folderResult(selected);
}

function monthFilter(folder, nameFilter) {
  return "trashed = false and 'me' in owners and mimeType = '" + SHEET + "' and " + queryString(folder.id) + ' in parents and ' + nameFilter;
}

async function locate(bind, folder, month) {
  const title = PREFIX + month;
  const { results } = await find(bind, monthFilter(folder, 'name = ' + queryString(title)), 3);
  const matches = results.filter(f => f.title === title && driveId.test(f.id));
  if (matches.length > 1) throw new DriveError('duplicate_month', 'More than one sheet has this month’s name. Keep one Monthwell sheet for this month in the selected folder, then reload.');
  return matches[0]?.id ?? null;
}

const sheetUrl = id => 'https://docs.google.com/spreadsheets/d/' + id + '/edit';

async function sheetInfo(binding, id) {
  const meta = await invoke(binding, 'get_spreadsheet_metadata', { spreadsheet_id: id });
  const sheet = meta.sheets?.[0]?.properties ?? meta.sheets?.[0];
  const sheetId = sheet?.sheetId ?? sheet?.sheet_id;
  const title = sheet?.title;
  if (!Number.isInteger(sheetId) || typeof title !== 'string') throw new DriveError('upstream_error', 'The monthly spreadsheet could not be read.');
  return { sheetId, title };
}

async function readMonth(binding, id, month) {
  const sheet = await sheetInfo(binding, id);
  const data = await invoke(binding, 'get_spreadsheet_range', {
    spreadsheet_id: id, sheet_name: sheet.title, range: 'A1:I509', value_render_option: 'UNFORMATTED_VALUE',
  });
  const values = data.values ?? data.rows ?? data.data?.values;
  if ((values == null && typeof data.range !== 'string') || (values != null && !Array.isArray(values))) throw new DriveError('upstream_error', 'The monthly spreadsheet returned unreadable rows.');
  if (!values?.length) return { ...sheet, record: null, revision: null, rows: 0 };
  if (values[0]?.[0] !== MARKER) throw new DriveError('name_in_use', 'A different spreadsheet uses this month’s name. Rename that file before saving here.');
  const [_, savedMonth, currency, revision] = values[0];
  const [__, essentials, emergency, debt] = values[1] ?? [];
  const record = { month: savedMonth, currency, priorities: { essentials: Number(essentials), emergency, debt }, entries: [] };
  for (const row of values.slice(8)) {
    if (!row.some(cell => cell !== '' && cell != null)) continue;
    const [date, name, type, category, amount, entryId] = row;
    const minor = Math.round(Number(amount) * 10 ** decimalPlaces(currency));
    record.entries.push({ id: entryId, date, name, type, category, amount: minor });
  }
  if (!validateMonth(record, month) || typeof revision !== 'string') {
    throw new DriveError('invalid_month', 'The monthly sheet was changed and its rows could not be read. Review the spreadsheet before saving.');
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
    ['Date', 'Description', 'Type', 'Category', 'Amount', 'Entry ID'],
    ...record.entries.map(e => [e.date, e.name, e.type, e.category, amount(e.amount), e.id]),
  ];
}

function writeRequests(sheet, rows, currency) {
  const cell = value => ({ userEnteredValue: typeof value === 'number' ? { numberValue: value } : { stringValue: value } });
  const range = (startRowIndex, endRowIndex, startColumnIndex, endColumnIndex) => ({ sheetId: sheet.sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex });
  const dark = { red: 0.08, green: 0.20, blue: 0.15 };
  const white = { red: 1, green: 1, blue: 1 };
  const header = row => ({ repeatCell: { range: range(row, row + 1, 0, 6), cell: { userEnteredFormat: { backgroundColor: dark, textFormat: { bold: true, foregroundColor: white } } }, fields: 'userEnteredFormat(backgroundColor,textFormat)' } });
  const width = (startIndex, endIndex, pixelSize) => ({ updateDimensionProperties: { range: { sheetId: sheet.sheetId, dimension: 'COLUMNS', startIndex, endIndex }, properties: { pixelSize }, fields: 'pixelSize' } });
  const monetary = target => ({ repeatCell: { range: target, cell: { userEnteredFormat: { numberFormat: { type: 'NUMBER', pattern: decimalPlaces(currency) ? '#,##0.00' : '#,##0' } } }, fields: 'userEnteredFormat.numberFormat' } });
  return [
    { updateCells: {
      range: range(0, Math.max(rows.length, sheet.rows), 0, 6),
      rows: rows.map(row => ({ values: row.map(cell) })),
      fields: 'userEnteredValue',
    }},
    header(0), header(3), header(7),
    width(0, 1, 220), width(1, 2, 250), width(2, 6, 145),
    monetary(range(4, 5, 0, 5)),
    monetary(range(8, Math.max(9, rows.length), 4, 5)),
  ];
}

async function recordRevision(record) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(record)));
  return 'v1-' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function saveMonth(binding, folder, body) {
  const { month, record } = body;
  if (!validateMonth(record, month)) throw new DriveError('invalid_request', 'Review your entries and try saving again.');
  const normalized = { month, currency: record.currency, priorities: {
    essentials: record.priorities.essentials, emergency: record.priorities.emergency, debt: record.priorities.debt,
  }, entries: record.entries.map(({ id, date, name, type, category, amount }) => ({ id, date, name, type, category, amount })) };
  const revision = await recordRevision(normalized);
  let id = await locate(binding, folder, month);
  let current;
  if (id) {
    current = await readMonth(binding, id, month);
    if (current.revision === revision && JSON.stringify(current.record) === JSON.stringify(normalized)) return { revision, url: sheetUrl(id) };
    if (current.revision !== (body.baseRevision ?? null)) {
      throw new DriveError('conflict', 'The Drive copy changed. Load it or keep a local export before replacing your draft.');
    }
  } else {
    if (body.baseRevision) throw new DriveError('conflict', 'The saved spreadsheet is missing from this folder. Refresh Drive before saving.');
    const created = await invoke(binding, 'create_file', { mime_type: SHEET, title: PREFIX + month, parent_folder_id: folder.id });
    id = created.id ?? created.file_id ?? created.spreadsheet_id ?? created.spreadsheetId ?? created.file?.id;
    if (!driveId.test(id ?? '')) throw new DriveError('upstream_error', 'Drive did not return a spreadsheet ID. Reload the month before saving again.');
    current = { ...await sheetInfo(binding, id), rows: 0 };
  }
  await invoke(binding, 'batch_update_spreadsheet', {
    spreadsheet_id: id, requests: writeRequests(current, sheetRows(normalized, revision), normalized.currency),
  });
  return { revision, url: sheetUrl(id) };
}

async function driveRequest(request, binding) {
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin ||
    !request.headers.get('Content-Type')?.startsWith('application/json')) {
    return reply({ status: 'invalid_request', message: 'Open Monthwell to use Google Drive.' }, 403);
  }
  if (!binding) return reply({ status: 'binding_unavailable', message: 'Google Drive is available on the hosted site. You can keep using the tracker here.' }, 503);
  if (!request.headers.get('oai-authenticated-user-id') || !request.headers.get('oai-authenticated-user-email')) {
    return reply({ status: 'reauthentication_required', message: 'Sign in to connect Google Drive.', connect: '/signin-with-chatgpt?return_to=%2F%3Fdrive%3D1' }, 401);
  }
  try {
    const raw = await request.text();
    if (raw.length > 220_000) throw new DriveError('invalid_request', 'This request is too large.');
    let body;
    try { body = JSON.parse(raw); } catch { throw new DriveError('invalid_request', 'This Drive request could not be read.'); }
    if (!body || !['folders', 'months', 'load', 'save'].includes(body.action)) throw new DriveError('invalid_request', 'This Drive action is unavailable.');
    if (body.action === 'folders') return reply({ status: 'success', ...await folders(binding, body) });
    const folder = await selectedFolder(binding, body.folderId, body.folderName);
    if (body.action === 'months') {
      const token = typeof body.token === 'string' && body.token.length <= 2048 ? body.token : undefined;
      const page = await find(binding, monthFilter(folder, 'name contains ' + queryString(PREFIX)), 50, token);
      return reply({ status: 'success', months: page.results.map(f => f.title?.startsWith(PREFIX) ? f.title.slice(PREFIX.length) : '').filter(m => monthPattern.test(m)), next: page.next_page_token ?? null });
    }
    if (typeof body.month !== 'string' || !monthPattern.test(body.month)) throw new DriveError('invalid_request', 'Choose a valid month.');
    if (body.action === 'load') {
      const id = await locate(binding, folder, body.month);
      if (!id) return reply({ status: 'success', record: null, revision: null });
      const month = await readMonth(binding, id, body.month);
      return reply({ status: 'success', record: month.record, revision: month.revision, url: sheetUrl(id) });
    }
    const lock = request.headers.get('oai-authenticated-user-id') + ':' + folder.id + ':' + body.month;
    if (saveLocks.has(lock)) throw new DriveError('conflict', 'This month is already saving. Wait and reload it before trying again.');
    saveLocks.add(lock);
    try { return reply({ status: 'success', ...await saveMonth(binding, folder, body) }); }
    finally { saveLocks.delete(lock); }
  } catch (error) {
    if (error instanceof DriveError) {
      const connect = error.status === 'reauthentication_required' ? '/signin-with-chatgpt?return_to=%2F%3Fdrive%3D1' : null;
      return reply({ status: error.status, message: error.message, ...error.details, ...(connect ? { connect } : {}) }, error.status === 'conflict' ? 409 : error.status === 'invalid_request' ? 400 : 422);
    }
    return reply({ status: 'upstream_error', message: 'The Drive request could not be completed. Reload the month before trying again.' }, 502);
  }
}

export default {
  async fetch(request, _env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/drive') return driveRequest(request, ctx.props?.CONNECTORS);
    const asset = Object.hasOwn(assets, pathname) ? assets[pathname] : null;
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return new Response('Not found', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : asset[1], { headers: {
      'Content-Type': asset[0],
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'",
    } });
  },
};
