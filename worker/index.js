const javascript = 'text/javascript; charset=utf-8';
const clientIdPattern = /^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const configuredId = env?.GOOGLE_OAUTH_CLIENT_ID?.trim();
    const clientId = clientIdPattern.test(configuredId ?? '') ? configuredId : '';
    const asset = pathname === '/config.js'
      ? [javascript, 'export const googleClientId = ' + JSON.stringify(clientId) + ';']
      : Object.hasOwn(assets, pathname) ? assets[pathname] : null;
    if (!asset || !['GET', 'HEAD'].includes(request.method)) return new Response('Not found', { status: 404 });
    const [mime, content] = asset;
    const body = request.method === 'HEAD' ? null :
      mime === 'font/woff2' ? Uint8Array.from(atob(content), character => character.charCodeAt(0)) : content;
    return new Response(body, { headers: {
      'Content-Type': mime,
      'Cache-Control': pathname === '/config.js' ? 'no-store' : 'public, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
      'Content-Security-Policy': [
        "default-src 'self'",
        "script-src 'self' https://accounts.google.com/gsi/client",
        "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
        "connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://sheets.googleapis.com https://openidconnect.googleapis.com",
        'frame-src https://accounts.google.com/gsi/',
        "img-src 'self' data:",
        "object-src 'none'",
        "base-uri 'none'",
      ].join('; '),
    } });
  },
};
