import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const clientIdPattern = /^\d+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;
const plistPath = 'ios/App/App/Info.plist';
const googleStart = '<!-- Monthwell Google OAuth -->';
const googleEnd = '<!-- End Monthwell Google OAuth -->';

async function readIfPresent(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

const raw = await readIfPresent('google.config.json');
const config = raw ? JSON.parse(raw) : {};
const settings = {};
for (const key of ['webClientId', 'iosClientId']) {
  const id = config[key] ?? '';
  if (typeof id !== 'string' || (id.trim() && !clientIdPattern.test(id.trim()))) {
    throw new Error('Invalid Google OAuth client ID in ' + key + '. Copy the public client ID from Google Cloud.');
  }
  settings[key] = id.trim();
}

const info = await readIfPresent(plistPath);
if (info && settings.iosClientId) {
  const scheme = settings.iosClientId.split('.').reverse().join('.');
  const callback = [
    googleStart,
    '<key>GIDClientID</key><string>' + settings.iosClientId + '</string>',
    '<key>CFBundleURLTypes</key><array><dict>',
    '<key>CFBundleTypeRole</key><string>Editor</string>',
    '<key>CFBundleURLSchemes</key><array><string>' + scheme + '</string></array>',
    '</dict></array>',
    googleEnd,
  ].join('\n\t');
  const start = info.indexOf(googleStart);
  const end = info.indexOf(googleEnd);
  if (start < 0 || end < start) throw new Error('The Google callback markers are missing from the iOS Info.plist.');
  await writeFile(plistPath, info.slice(0, start) + callback + info.slice(end + googleEnd.length));
} else if (info?.includes('<key>GIDClientID</key>')) {
  const start = info.indexOf(googleStart);
  const end = info.indexOf(googleEnd);
  if (start >= 0 && end > start) {
    await writeFile(plistPath, info.slice(0, start) + googleStart + '\n\t' + googleEnd + info.slice(end + googleEnd.length));
  }
}

await rm('www', { recursive: true, force: true });
await mkdir('www', { recursive: true });
for (const file of ['index.html', 'styles.css', 'privacy.html', 'fonts']) {
  await cp('web/' + file, 'www/' + file, { recursive: true });
}
await build({
  entryPoints: ['web/app.js'],
  outfile: 'www/app.js',
  bundle: true,
  format: 'esm',
  target: ['safari16', 'chrome105'],
  minify: true,
  legalComments: 'linked',
  define: { __MONTHWELL_GOOGLE_CONFIG__: JSON.stringify(settings) },
});
console.log('Built Monthwell’s mobile assets.');
