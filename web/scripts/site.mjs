// Collect the static website: the standalone editor plus the licence notices of its bundled code.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const site = path.resolve(webRoot, '../outputs/site');
const notices = await Promise.all(['yaml/LICENSE', 'fflate/LICENSE'].map(async name =>
  `${name}\n${await readFile(path.join(webRoot, 'node_modules', name), 'utf8')}`));

await mkdir(site, { recursive: true });
await copyFile(path.resolve(webRoot, '../prototypes/wavecraft-web-prototype.html'), path.join(site, 'index.html'));
await copyFile(path.resolve(webRoot, '../LICENSE'), path.join(site, 'LICENSE.txt'));
await writeFile(path.join(site, 'THIRD_PARTY_NOTICES.txt'), notices.join('\n\n'));
console.log(site);
