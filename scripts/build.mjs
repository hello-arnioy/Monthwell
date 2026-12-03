import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile, copyFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const paths = {
  '/': ['text/html; charset=utf-8', 'index.html'],
  '/styles.css': ['text/css; charset=utf-8', 'styles.css'],
  '/app.js': ['text/javascript; charset=utf-8', 'app.js'],
  '/budget.js': ['text/javascript; charset=utf-8', 'budget.js'],
};

const assets = Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([route, [mime, file]]) =>
  [route, [mime, await readFile('public/' + file, 'utf8')]]
)));
const logic = assets['/budget.js'][1].replace(/^export /gm, '');
const drive = await readFile('worker/drive.js', 'utf8');
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await writeFile('dist/server/index.js', 'const assets = ' + JSON.stringify(assets) + ';\n' + logic + '\n' + drive);
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');

const worker = await import(pathToFileURL(resolve('dist/server/index.js')));
assert.equal(typeof worker.default.fetch, 'function');
for (const [route, [mime]] of Object.entries(paths)) {
  const response = await worker.default.fetch(new Request('https://preview.test' + route), {}, {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), mime);
}
console.log('Built and checked the Monthwell application.');
