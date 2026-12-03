const googleHosts = new Set(['www.googleapis.com', 'sheets.googleapis.com', 'openidconnect.googleapis.com']);

export function googleCredentials(token, now = Date.now()) {
  const expires = token.expires ? Date.parse(token.expires) : NaN;
  return { accessToken: token.token, expiresAt: Number.isFinite(expires) ? expires : now + 55 * 60 * 1000 };
}

export async function googleApiRequest(http, url, { method, headers, body, signal }) {
  signal?.throwIfAborted();
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || !googleHosts.has(endpoint.hostname) || endpoint.port || endpoint.username || endpoint.password) {
    throw new Error('Unsupported Google API address.');
  }
  const response = await http.request({
    url: endpoint.href,
    method,
    headers,
    ...(body ? { data: JSON.parse(body) } : {}),
    disableRedirects: true,
    connectTimeout: 15000,
    readTimeout: 30000,
    responseType: 'json',
  });
  signal?.throwIfAborted();
  return {
    status: response.status,
    ok: response.status >= 200 && response.status < 300,
    json: async () => typeof response.data === 'string' ? JSON.parse(response.data) : response.data,
  };
}
