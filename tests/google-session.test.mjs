import assert from 'node:assert/strict';
import { test } from 'node:test';
import { googleSession } from '../worker/google-session.js';
import { createGoogleDrive } from '../public/google.js';

const origin = 'https://monthwell.test';
const clientId = '1234-test.apps.googleusercontent.com';
const env = { GOOGLE_OAUTH_CLIENT_SECRET: 'fake-test-secret', MONTHWELL_SESSION_KEY: Buffer.alloc(32, 7).toString('base64url') };
const token = { access_token: 'fake-access-token', expires_in: 3600, scope: 'openid email https://www.googleapis.com/auth/drive.file' };
const cookie = (response, name) => response.headers.getSetCookie().find(value => value.startsWith(name + '=')).split(';')[0];

test('Restores Google Drive from an encrypted cookie and rejects cross-origin and mismatched state', async () => {
  const start = await googleSession(new Request(origin + '/auth/google/start'), env, clientId);
  const authorize = new URL(start.headers.get('Location'));
  assert.equal(authorize.searchParams.get('access_type'), 'offline');
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
  const savedState = cookie(start, '__Host-monthwell-google');
  const callBack = origin + '/auth/google/callback?code=fake-code&state=';
  const cookies = { Cookie: savedState };
  const wrong = await googleSession(new Request(callBack + 'wrong', { headers: cookies }), env, clientId, () => assert.fail('Wrong state was exchanged'));
  assert.equal(wrong.headers.get('Location'), '/?google=cancelled');
  const connected = await googleSession(new Request(callBack + authorize.searchParams.get('state'), { headers: cookies }),
    env, clientId, async (address, { body }) => {
      assert.equal(address, 'https://oauth2.googleapis.com/token');
      assert.equal(body.get('grant_type'), 'authorization_code');
      assert.equal(body.get('code_verifier').length, 43);
      return Response.json({ ...token, refresh_token: 'fake-private-refresh' });
    });
  assert.equal(connected.headers.get('Location'), '/?google=connected');
  const secretCookie = cookie(connected, '__Host-monthwell-drive');
  assert(!secretCookie.includes('fake-private-refresh'));
  assert.match(connected.headers.getSetCookie().at(-1), /Secure; HttpOnly; SameSite=Lax/);
  const request = (path, source = origin, value = secretCookie) => new Request(origin + '/auth/google/' + path, {
    method: 'POST', headers: { Origin: source, 'X-Monthwell-Session': '1', Cookie: value },
  });
  const denied = await googleSession(request('token', 'https://other.test'), env, clientId);
  assert.equal(denied.status, 403);
  const invalid = await googleSession(request('token', origin, secretCookie.slice(0, -5) + 'wrong'), env, clientId);
  assert.equal(invalid.status, 401);
  const renewed = await googleSession(request('token'), env, clientId, async (_address, { body }) => {
    assert.equal(body.get('refresh_token'), 'fake-private-refresh');
    return Response.json(token);
  });
  assert.equal((await renewed.json()).accessToken, token.access_token);
  const logout = await googleSession(request('logout'), env, clientId);
  assert.match(logout.headers.getSetCookie()[0], /Max-Age=0/);
});

test('Refreshes an expired Google access token once and checks the account before retrying Drive', async () => {
  const requests = [];
  let renewed = 0;
  const drive = await createGoogleDrive({
    accessToken: 'first', expiresAt: Date.now() + 60000, renew: async () => {
      renewed++;
      return { accessToken: 'second', expiresAt: Date.now() + 60000 };
    },
  }, async (url, { headers }) => {
    const bearer = headers.Authorization;
    requests.push([new URL(url).hostname, bearer]);
    if (url.includes('/userinfo')) return Response.json({ sub: 'owner', email: 'user@example.test', email_verified: true });
    return bearer === 'Bearer first' ? Response.json({}, { status: 401 }) : Response.json({ files: [] });
  });
  await Promise.all([drive.getFolder(), drive.getFolder()]);
  assert.equal(renewed, 1);
  assert.equal(requests.filter(([host, bearer]) => host === 'openidconnect.googleapis.com' && bearer === 'Bearer second').length, 1);
});
