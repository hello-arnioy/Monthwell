import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';

execFileSync(process.execPath, ['scripts/build.mjs'], { stdio: 'inherit' });
const port = Number(process.env.MONTHWELL_PORT || 4173);
const origin = 'http://127.0.0.1:' + port;
const { default: worker } = await import('../dist/server/index.js');
createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const result = await worker.fetch(new Request(origin + request.url, {
      method: request.method, headers: request.headers, ...(body.length ? { body } : {}),
    }), { GOOGLE_OAUTH_CLIENT_ID: process.env.GOOGLE_OAUTH_CLIENT_ID });
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    response.writeHead(500).end('Preview failed');
  }
}).listen(port, '127.0.0.1', () => console.log('Local preview ' + origin));
