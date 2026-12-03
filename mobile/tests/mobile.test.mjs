import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { googleApiRequest, googleCredentials } from '../web/native-google.js';
import { recordRevision } from '../web/ledger.js';
import { newEntryId } from '../web/ids.js';

test('Mobile reports calculate the same revision identifiers as the web app', async () => {
  const report = { month: '2026-12', entries: [{ name: 'ভাড়া', amount: 2500000 }] };
  const expected = 'v1-' + createHash('sha256').update(JSON.stringify(report)).digest('hex');
  assert.equal(await recordRevision(report), expected);
  assert.match(newEntryId(), /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});

test('Native Google requests use HTTPS, block redirects, and preserve JSON and errors', async () => {
  const headers = { Authorization: 'Bearer mock-token', 'Content-Type': 'application/json' };
  const http = { request: async request => {
    assert.equal(request.url, 'https://sheets.googleapis.com/v4/spreadsheets/mock-sheet:batchUpdate');
    assert.equal(request.disableRedirects, true);
    assert.deepEqual(request.data, { requests: [] });
    assert.deepEqual(request.headers, headers);
    return { status: 403, data: '{"error":{"status":"PERMISSION_DENIED"}}' };
  } };
  const options = { method: 'POST', headers, body: '{"requests":[]}' };
  const result = await googleApiRequest(http, 'https://sheets.googleapis.com/v4/spreadsheets/mock-sheet:batchUpdate', options);
  assert.equal(result.ok, false);
  assert.deepEqual(await result.json(), { error: { status: 'PERMISSION_DENIED' } });
  await assert.rejects(googleApiRequest(http, 'https://example.test/', options), /Unsupported/);
  await assert.rejects(googleApiRequest(http, 'http://sheets.googleapis.com/', options), /Unsupported/);
  await assert.rejects(googleApiRequest(http, 'https://sheets.googleapis.com:444/', options), /Unsupported/);
});

test('Native Google requests discard late responses after switching accounts', async () => {
  const controller = new AbortController();
  const http = { request: async () => {
    controller.abort();
    return { status: 200, data: {} };
  } };
  await assert.rejects(googleApiRequest(http, 'https://openidconnect.googleapis.com/v1/userinfo', {
    method: 'GET', headers: {}, signal: controller.signal,
  }), { name: 'AbortError' });
  assert.deepEqual(googleCredentials({ token: 'mock' }, 100), { accessToken: 'mock', expiresAt: 3_300_100 });
});
