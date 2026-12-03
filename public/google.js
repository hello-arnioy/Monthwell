import { monthPattern } from './budget.js';

const FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const USER_INFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';
const SHEET_TYPE = 'application/vnd.google-apps.spreadsheet';
const FILE_FIELDS = 'id,name,mimeType,ownedByMe,shared,trashed,appProperties,webViewLink,parents,version';
const FOLDER_PROPERTY = { monthwell: 'reports-v1' };
const DRIVE_ID = /^[A-Za-z0-9_-]{3,160}$/;

export class GoogleError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function loadGoogleProvider(clientId) {
  if (!clientId) throw new GoogleError('Google account setup is pending.', 'unconfigured');
  if (window.google?.accounts?.oauth2) return Promise.resolve(window.google.accounts.oauth2);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    const unavailable = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new GoogleError('Google sign-in couldn’t load. Reopen the site in your browser and try again.', 'sdk_unavailable'));
    };
    const timeout = setTimeout(unavailable, 12000);
    script.addEventListener('error', unavailable, { once: true });
    script.addEventListener('load', () => {
      clearTimeout(timeout);
      const provider = window.google?.accounts?.oauth2;
      if (provider) resolve(provider);
      else unavailable();
    }, { once: true });
    document.head.append(script);
  });
}

export function authorizeGoogle(provider, clientId) {
  return new Promise((resolve, reject) => {
    const fail = () => {
      clearTimeout(timeout);
      reject(new GoogleError('Google sign-in ended before Drive was connected. Try again to choose an account and grant access.', 'authorization_incomplete'));
    };
    const timeout = setTimeout(fail, 120000);
    try {
      provider.initTokenClient({
        client_id: clientId,
        scope: 'openid email ' + FILE_SCOPE,
        include_granted_scopes: false,
        callback: response => {
          if (response.error || !response.access_token || !provider.hasGrantedAllScopes(response, FILE_SCOPE)) return fail();
          clearTimeout(timeout);
          resolve({ accessToken: response.access_token, expiresAt: Date.now() + Number(response.expires_in || 3600) * 1000 });
        },
        error_callback: fail,
      }).requestAccessToken({ prompt: 'select_account' });
    } catch {
      fail();
    }
  });
}


const browserPermission = 'monthwell.google.session';
const browserSignedOut = 'monthwell.google.signed-out';

function storage(method, key, value, lasting = false) {
  try {
    return (lasting ? localStorage : sessionStorage)[method](key, value);
  } catch {
    return null;
  }
}

export function rememberGoogle(credentials) {
  storage('removeItem', browserSignedOut, undefined, true);
  if (!credentials.renew) storage('setItem', browserPermission, JSON.stringify(credentials));
}

async function oauthRequest(action) {
  return fetch('/auth/google/' + action, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: { 'X-Monthwell-Session': '1' }, signal: AbortSignal.timeout(20000),
  });
}

async function renewBrowserGoogle() {
  let result;
  try { result = await oauthRequest('token'); } catch {}
  if (result?.status === 401) throw new GoogleError('Your Google session expired. Reconnect to continue.', 'reauthentication_required');
  if (!result?.ok) throw new GoogleError('Google Drive could not be reached. Try again in a moment.', 'upstream_error');
  return result.json();
}

export async function restoreGoogle({ persistent = false, connected = false } = {}) {
  if (storage('getItem', browserSignedOut, undefined, true) === '1' && !connected) return null;
  if (persistent) {
    try { return { ...await renewBrowserGoogle(), renew: renewBrowserGoogle }; } catch (error) {
      if (error.status !== 'reauthentication_required') throw error;
      return null;
    }
  }
  let credentials;
  try { credentials = JSON.parse(storage('getItem', browserPermission)); } catch {}
  if (typeof credentials?.accessToken === 'string' && credentials.expiresAt > Date.now()) return credentials;
  storage('removeItem', browserPermission);
  return null;
}

export async function signOutGoogle(persistent = false) {
  storage('setItem', browserSignedOut, '1', true);
  storage('removeItem', browserPermission);
  if (persistent && !(await oauthRequest('logout')).ok) {
    throw new GoogleError('Google Drive sign-out could not be confirmed. Try again when you are online.', 'upstream_error');
  }
}

function queryUrl(base, parameters) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(parameters)) if (value != null) url.searchParams.set(key, value);
  return url.href;
}

const filterProperty = (key, value) => "appProperties has { key='" + key + "' and value='" + value + "' }";
const encoding = encodeURIComponent;
const isPrivate = file => file?.ownedByMe === true && file.shared === false && file.trashed === false && DRIVE_ID.test(file.id ?? '');

export async function createGoogleDrive(initial, request = fetch) {
  let credentials = initial;
  let refreshing;
  let accountId;
  const expired = () => new GoogleError('Your Google session expired. Reconnect to continue.', 'reauthentication_required');

  async function refresh(attempted) {
    if (attempted !== credentials) return;
    if (!initial.renew) throw expired();
    if (!refreshing) {
      refreshing = (async () => {
        const next = await initial.renew();
        if (!next?.accessToken || !(next.expiresAt > Date.now())) throw expired();
        // Never reuse this client's folder or report IDs after an account change.
        const identity = await send(next, USER_INFO);
        if (identity.status === 401 || !identity.ok) throw expired();
        const profile = await identity.json();
        if (profile.sub !== accountId || profile.email_verified !== true) throw expired();
        credentials = next;
      })().finally(() => { refreshing = null; });
    }
    await refreshing;
  }

  async function send(current, url, method = 'GET', body, signal) {
    let response;
    try {
      response = await request(url, {
        method, redirect: 'error', cache: 'no-store', signal,
        headers: { Authorization: 'Bearer ' + current.accessToken, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      signal?.throwIfAborted();
      throw new GoogleError('Google Drive didn’t confirm the request. Check your connection and reload the month before trying again.', 'upstream_error');
    }
    return response;
  }

  async function google(url, method = 'GET', body, signal) {
    signal?.throwIfAborted();
    if (Date.now() >= credentials.expiresAt) await refresh(credentials);
    signal?.throwIfAborted();
    const attempted = credentials;
    let response = await send(attempted, url, method, body, signal);
    if (response.status === 401 && initial.renew && accountId) {
      await refresh(attempted);
      signal?.throwIfAborted();
      response = await send(credentials, url, method, body, signal);
    }
    const data = await response.json().catch(() => null);
    if (response.ok && data) return data;
    const status = data?.error?.status;
    if (response.status === 401) throw new GoogleError('Your Google session expired. Reconnect to continue.', 'reauthentication_required');
    if (response.status === 429 || status === 'RESOURCE_EXHAUSTED') throw new GoogleError('Google Drive is busy. Try again in a moment.', 'rate_limited');
    if (status === 'PERMISSION_DENIED' || response.status === 403) throw new GoogleError('Google did not grant access for this action. Check your account and Drive permissions.', 'access_denied');
    if (response.status === 404) throw new GoogleError('This file is no longer available in your Drive.', 'file_missing');
    throw new GoogleError('Google Drive could not confirm this action. Reload the month before trying again.', 'upstream_error');
  }
  const info = await google(USER_INFO);
  if (typeof info.sub !== 'string' || typeof info.email !== 'string' || info.email_verified !== true) {
    throw new GoogleError('Google could not confirm this account’s email address. Choose another account.', 'access_denied');
  }

  accountId = info.sub;
  const profile = { id: info.sub, email: info.email };
  let folderId = null;
  const folderFilter = "trashed = false and 'me' in owners and mimeType = '" + FOLDER_TYPE + "' and " + filterProperty('monthwell', FOLDER_PROPERTY.monthwell);
  const reportsFilter = folder => "trashed = false and 'me' in owners and mimeType = '" + SHEET_TYPE + "' and '" + folder + "' in parents and " + filterProperty('monthwell', 'report-v1');

  const list = (q, pageSize, pageToken, signal) => google(queryUrl(DRIVE_FILES, {
    q, pageSize, pageToken, fields: 'nextPageToken,incompleteSearch,files(' + FILE_FIELDS + ')', spaces: 'drive',
  }), 'GET', undefined, signal);
  const file = id => google(queryUrl(DRIVE_FILES + '/' + encoding(id), { fields: FILE_FIELDS }));
  const createFile = properties => google(queryUrl(DRIVE_FILES, { fields: FILE_FIELDS }), 'POST', properties);

  function checkedFolder(candidate) {
    if (!isPrivate(candidate) || candidate.mimeType !== FOLDER_TYPE || candidate.appProperties?.monthwell !== FOLDER_PROPERTY.monthwell) {
      throw new GoogleError('Your Monthwell folder must be private to this Google account. Check its Drive sharing settings.', 'folder_not_private');
    }
    folderId = candidate.id;
    return { id: candidate.id, name: candidate.name, url: 'https://drive.google.com/drive/folders/' + candidate.id };
  }

  async function getFolder(create = false) {
    if (folderId) {
      try { return checkedFolder(await file(folderId)); } catch (error) {
        if (error.status !== 'file_missing') throw error;
        folderId = null;
      }
    }
    const page = await list(folderFilter, 5);
    if (page.files?.length > 1 || page.nextPageToken) {
      throw new GoogleError('Google Drive contains more than one Monthwell report folder. Check your folders before saving.', 'duplicate_folder');
    }
    if (page.files?.length) return checkedFolder(page.files[0]);
    if (!create) return null;
    return checkedFolder(await createFile({ name: 'Monthwell', mimeType: FOLDER_TYPE, parents: ['root'], appProperties: FOLDER_PROPERTY }));
  }

  async function listReports(folder, pageToken, signal) {
    if (!DRIVE_ID.test(folder)) throw new GoogleError('The Monthwell folder could not be opened.', 'invalid_folder');
    const page = await list(reportsFilter(folder), 100, pageToken, signal);
    if (page.incompleteSearch) throw new GoogleError('Google Drive returned an incomplete list. Refresh your reports to try again.', 'incomplete_search');
    const reports = [];
    let unavailable = 0;
    for (const item of page.files ?? []) {
      const month = item.appProperties?.month;
      if (item.mimeType === SHEET_TYPE && item.parents?.includes(folder) && item.appProperties?.monthwell === 'report-v1' &&
          isPrivate(item) && monthPattern.test(month ?? '')) {
        reports.push({ id: item.id, month, version: item.version ?? null });
      } else {
        unavailable++;
      }
    }
    return { reports, unavailable, next: page.nextPageToken ?? null };
  }

  async function findMonth(folder, month) {
    if (!DRIVE_ID.test(folder) || !monthPattern.test(month)) throw new GoogleError('Choose a valid month.', 'invalid_month');
    const page = await list(reportsFilter(folder) + ' and ' + filterProperty('month', month), 5);
    if (page.files?.length > 1 || page.nextPageToken) throw new GoogleError('More than one Drive report exists for this month. Check the Monthwell folder before saving.', 'duplicate_month');
    const report = page.files?.[0];
    if (!report) return null;
    if (!isPrivate(report)) throw new GoogleError('This report has been shared. Make the report private in Drive before opening it in Monthwell.', 'report_not_private');
    return report.id;
  }

  async function createMonth(folder, month, name) {
    if (!DRIVE_ID.test(folder) || !monthPattern.test(month)) throw new GoogleError('Choose a valid month.', 'invalid_month');
    const report = await createFile({ name, mimeType: SHEET_TYPE, parents: [folder], appProperties: { monthwell: 'report-v1', month } });
    if (!isPrivate(report) || !report.parents?.includes(folder)) throw new GoogleError('Drive did not create a private report in your Monthwell folder.', 'report_not_private');
    return report.id;
  }

  async function findPersonalSheet(folder, marker, label) {
    if (!DRIVE_ID.test(folder)) throw new GoogleError('The Monthwell folder could not be opened.', 'invalid_folder');
    const page = await list("trashed = false and 'me' in owners and mimeType = '" + SHEET_TYPE + "' and '" + folder +
      "' in parents and " + filterProperty('monthwell', marker), 5);
    if (page.incompleteSearch || page.nextPageToken || page.files?.length > 1) {
      throw new GoogleError('Drive could not identify a single ' + label + ' spreadsheet. Check the Monthwell folder and refresh.', 'sheet_ambiguous');
    }
    const report = page.files?.[0];
    if (!report) return null;
    if (!isPrivate(report) || report.mimeType !== SHEET_TYPE || !report.parents?.includes(folder) || report.appProperties?.monthwell !== marker) {
      throw new GoogleError('Make the ' + label + ' spreadsheet private in your Monthwell folder before opening it.', 'report_not_private');
    }
    return report.id;
  }

  async function createPersonalSheet(folder, marker, title) {
    if (!DRIVE_ID.test(folder)) throw new GoogleError('The Monthwell folder could not be opened.', 'invalid_folder');
    const report = await createFile({
      name: 'Monthwell · ' + title, mimeType: SHEET_TYPE, parents: [folder], appProperties: { monthwell: marker },
    });
    if (!isPrivate(report) || report.mimeType !== SHEET_TYPE || !report.parents?.includes(folder) || report.appProperties?.monthwell !== marker) {
      throw new GoogleError('Drive did not create a private ' + title.toLowerCase() + ' spreadsheet in your Monthwell folder.', 'report_not_private');
    }
    return report.id;
  }

  async function sheetInfo(id) {
    const spreadsheet = await google(queryUrl(SHEETS + '/' + encoding(id), { fields: 'sheets(properties(sheetId,title))' }));
    const item = spreadsheet.sheets?.[0]?.properties;
    if (!Number.isInteger(item?.sheetId) || typeof item.title !== 'string') {
      throw new GoogleError('The spreadsheet could not be read.', 'invalid_sheet');
    }
    return { sheetId: item.sheetId, title: item.title };
  }

  function readCells(id, title, signal, address = 'A1:H509') {
    const range = (title ? "'" + title.replaceAll("'", "''") + "'!" : '') + address;
    return google(queryUrl(SHEETS + '/' + encoding(id) + '/values/' + encoding(range), { valueRenderOption: 'UNFORMATTED_VALUE' }),
      'GET', undefined, signal);
  }

  const writeCells = (id, requests) => google(SHEETS + '/' + encoding(id) + ':batchUpdate', 'POST', { requests });
  return { profile, getFolder, listReports, findMonth, createMonth, sheetInfo, readCells, writeCells,
    findBills: folder => findPersonalSheet(folder, 'bills-v1', 'recurring bills'),
    createBills: folder => createPersonalSheet(folder, 'bills-v1', 'Recurring bills'),
    findBalances: folder => findPersonalSheet(folder, 'balances-v1', 'debt and savings'),
    createBalances: folder => createPersonalSheet(folder, 'balances-v1', 'Debt and savings'),
  };
}
