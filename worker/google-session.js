const sessionCookie = '__Host-monthwell-drive';
const stateCookie = '__Host-monthwell-google';
const googleScope = 'openid email https://www.googleapis.com/auth/drive.file';
const sessionSeconds = 60 * 60 * 24 * 30;
const oauthSeconds = 10 * 60;

const encodeBytes = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const decodeBytes = data => Uint8Array.from(atob(data.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
const randomValue = () => encodeBytes(crypto.getRandomValues(new Uint8Array(32)));

export function googleSessionConfigured(env) {
  return Boolean(env?.GOOGLE_OAUTH_CLIENT_SECRET?.trim() && /^[A-Za-z0-9_-]{43}$/.test(env?.MONTHWELL_SESSION_KEY ?? ''));
}

function cookie(name, value, age) {
  return name + '=' + value + '; Path=/; Max-Age=' + age + '; Secure; HttpOnly; SameSite=Lax';
}

function cookieValue(request, name) {
  const field = request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='));
  return field?.slice(name.length + 1);
}

async function sessionCipher(env) {
  return crypto.subtle.importKey('raw', decodeBytes(env.MONTHWELL_SESSION_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function seal(secret, name, origin, env) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const settings = { name: 'AES-GCM', iv: nonce, additionalData: new TextEncoder().encode(name + origin) };
  const content = await crypto.subtle.encrypt(settings, await sessionCipher(env), new TextEncoder().encode(JSON.stringify(secret)));
  return encodeBytes(nonce) + '.' + encodeBytes(new Uint8Array(content));
}

async function unseal(request, name, env) {
  const value = cookieValue(request, name);
  if (!value || !/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{1,3700}$/.test(value)) return null;
  try {
    const [nonce, content] = value.split('.').map(decodeBytes);
    const settings = { name: 'AES-GCM', iv: nonce, additionalData: new TextEncoder().encode(name + new URL(request.url).origin) };
    const raw = await crypto.subtle.decrypt(settings, await sessionCipher(env), content);
    const payload = JSON.parse(new TextDecoder().decode(raw));
    return payload.until > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

function response(status, body, cookies = []) {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

function redirect(url, cookies) {
  const headers = new Headers({ Location: url, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
}

async function exchange(parameters, env, clientId, send) {
  const body = new URLSearchParams({ client_id: clientId, client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET.trim(), ...parameters });
  try {
    const result = await send('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'error', body, signal: AbortSignal.timeout(15000),
    });
    return await result.json();
  } catch {
    return {};
  }
}

function hasDriveScope(scope) {
  return typeof scope === 'string' && scope.split(/\s+/).includes('https://www.googleapis.com/auth/drive.file');
}

export async function googleSession(request, env, clientId, send = fetch) {
  const url = new URL(request.url);
  if (!clientId || !googleSessionConfigured(env)) return response(404, { error: 'unavailable' });
  const redirectUri = url.origin + '/auth/google/callback';
  const clearState = cookie(stateCookie, '', 0);
  const clearSession = cookie(sessionCookie, '', 0);
  if (request.method === 'GET' && url.pathname === '/auth/google/start') {
    // A separate top-level navigation is intentional for Google sign-in.
    if (request.headers.get('Sec-Fetch-Site') === 'cross-site') return response(403, { error: 'origin' });
    const verifier = randomValue();
    const state = randomValue();
    const challenge = encodeBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorize.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
      scope: googleScope, access_type: 'offline', prompt: 'consent select_account',
      code_challenge: challenge, code_challenge_method: 'S256', state });
    const saved = await seal({ verifier, state, until: Date.now() + oauthSeconds * 1000 }, stateCookie, url.origin, env);
    return redirect(authorize.href, [cookie(stateCookie, saved, oauthSeconds)]);
  }
  if (request.method === 'GET' && url.pathname === '/auth/google/callback') {
    const pending = await unseal(request, stateCookie, env);
    const code = url.searchParams.get('code');
    if (!pending || pending.state !== url.searchParams.get('state') || !code || code.length > 2048) {
      return redirect('/?google=cancelled', [clearState]);
    }
    const token = await exchange({ grant_type: 'authorization_code', redirect_uri: redirectUri,
      code, code_verifier: pending.verifier }, env, clientId, send);
    if (!hasDriveScope(token.scope) || typeof token.refresh_token !== 'string' || token.refresh_token.length > 2000 ||
        typeof token.access_token !== 'string' || token.access_token.length > 2000 ||
        !Number.isFinite(Number(token.expires_in)) || Number(token.expires_in) <= 0) {
      return redirect('/?google=failed', [clearState]);
    }
    const session = await seal({ refresh: token.refresh_token, until: Date.now() + sessionSeconds * 1000 },
      sessionCookie, url.origin, env);
    return redirect('/?google=connected', [clearState, cookie(sessionCookie, session, sessionSeconds)]);
  }
  if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin ||
      request.headers.get('X-Monthwell-Session') !== '1') return response(403, { error: 'origin' });
  if (url.pathname === '/auth/google/logout') return response(204, null, [clearSession, clearState]);
  if (url.pathname !== '/auth/google/token') return response(404, { error: 'missing' });
  const session = await unseal(request, sessionCookie, env);
  if (!session) return response(401, { error: 'session_expired' });
  const token = await exchange({ grant_type: 'refresh_token', refresh_token: session.refresh }, env, clientId, send);
  if (token.error === 'invalid_grant') return response(401, { error: 'session_expired' }, [clearSession]);
  if (!token.access_token || !(Number(token.expires_in) > 0) || (token.scope != null && !hasDriveScope(token.scope))) {
    return response(502, { error: 'google_unavailable' });
  }
  return response(200, { accessToken: token.access_token, expiresAt: Date.now() + Number(token.expires_in) * 1000 });
}
