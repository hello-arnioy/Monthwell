import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const paths = {
  '/': ['text/html; charset=utf-8', 'index.html'],
  '/styles.css': ['text/css; charset=utf-8', 'styles.css'],
  '/app.js': ['text/javascript; charset=utf-8', 'app.js'],
  '/budget.js': ['text/javascript; charset=utf-8', 'budget.js'],
  '/google.js': ['text/javascript; charset=utf-8', 'google.js'],
  '/history.js': ['text/javascript; charset=utf-8', 'history.js'],
  '/tax.js': ['text/javascript; charset=utf-8', 'tax.js'],
  '/ledger.js': ['text/javascript; charset=utf-8', 'ledger.js'],
  '/month-drafts.js': ['text/javascript; charset=utf-8', 'month-drafts.js'],
  '/bills.js': ['text/javascript; charset=utf-8', 'bills.js'],
  '/balances.js': ['text/javascript; charset=utf-8', 'balances.js'],
  '/balances-view.js': ['text/javascript; charset=utf-8', 'balances-view.js'],
  '/prize-bonds.js': ['text/javascript; charset=utf-8', 'prize-bonds.js'],
  '/prize-bond-draws.js': ['text/javascript; charset=utf-8', 'prize-bond-draws.js'],
  '/prize-bonds-view.js': ['text/javascript; charset=utf-8', 'prize-bonds-view.js'],
  '/privacy': ['text/html; charset=utf-8', 'privacy.html'],
  '/fonts/plus-jakarta-sans.woff2': ['font/woff2', 'fonts/plus-jakarta-sans.woff2'],
  '/fonts/plus-jakarta-sans-OFL.txt': ['text/plain; charset=utf-8', 'fonts/plus-jakarta-sans-OFL.txt'],
};

const assets = Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([route, [mime, file]]) =>
  [route, [mime, await readFile('public/' + file, mime === 'font/woff2' ? 'base64' : 'utf8')]]
)));
const session = await readFile('worker/google-session.js', 'utf8');
const entry = await readFile('worker/index.js', 'utf8');
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await writeFile('dist/server/index.js', 'const assets = ' + JSON.stringify(assets) + ';\n' + session + '\n' + entry);
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');

const worker = await import(pathToFileURL(resolve('dist/server/index.js')));
assert.equal(typeof worker.default.fetch, 'function');
for (const [route, [mime, file]] of Object.entries(paths)) {
  const response = await worker.default.fetch(new Request('https://preview.test' + route), {}, {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), mime);
  if (mime === 'font/woff2') {
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0, 4).toString(), 'wOF2');
    assert.deepEqual(bytes, await readFile('public/' + file));
  }
}
const invalid = await worker.default.fetch(new Request('https://preview.test/config.js'), { GOOGLE_OAUTH_CLIENT_ID: '"bad id"' });
assert.equal(await invalid.text(), 'export const googleClientId = "";');
const testId = '123456789-preview.apps.googleusercontent.com';
const config = await worker.default.fetch(new Request('https://preview.test/config.js'), { GOOGLE_OAUTH_CLIENT_ID: testId });
assert.equal(await config.text(), 'export const googleClientId = ' + JSON.stringify(testId) + ';');
assert.equal(config.headers.get('Cache-Control'), 'no-store');
console.log('Built and checked the Monthwell application.');
