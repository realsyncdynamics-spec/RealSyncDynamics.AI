// Local-only pilot. Node 24 (--experimental-transform-types); no dependencies or provider.
import { mkdir, open, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { buildCinematicWalkInPreview, renderSite } from '../../packages/siteos-core/src/index.ts';

const [input, output] = process.argv.slice(2);
if (!input || !output || process.argv.length !== 4) {
  console.error('Usage: node --experimental-transform-types scripts/qa/siteos-cinematic-preview.mjs <studio-export.json> <empty-output-folder>');
  process.exit(2);
}
// Validate and read the same open file. Bound the actual read too: another
// process can grow the file after the initial size check.
const maxExportBytes = 64 * 1024;
const file = await open(input, 'r');
let raw;
try {
  const info = await file.stat();
  if (!info.isFile()) throw Error('cinematic.export-not-file');
  if (info.size > maxExportBytes) throw Error('cinematic.export-too-large');
  const bytes = Buffer.alloc(maxExportBytes + 1);
  let length = 0;
  while (length < bytes.length) {
    const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
    if (!bytesRead) break;
    length += bytesRead;
  }
  if (length > maxExportBytes) throw Error('cinematic.export-too-large');
  raw = bytes.subarray(0, length).toString('utf8');
} finally {
  await file.close();
}
const result = await buildCinematicWalkInPreview(JSON.parse(raw));
const dir = resolve(output);
await mkdir(dir, { recursive: true });
if ((await readdir(dir)).length) throw Error('cinematic.output-folder-not-empty');
for (const page of renderSite(result.blueprint, { presentation: 'showcase' })) {
  const target = join(dir, page.path.replace(/^\//, ''));
  await mkdir(target, { recursive: true });
  await writeFile(join(target, 'index.html'), page.html, { flag: 'wx' });
}
// Result data stays local; the artifact contains no provider consent or publish approval.
await writeFile(join(dir, 'blueprint.json'), JSON.stringify(result, null, 2), { flag: 'wx' });
console.log(JSON.stringify({ previewOnly: true, hash: result.blueprintSha256, pages: result.blueprint.pages.length, mediaStatus: result.mediaStatus, findings: result.findings.map(f => f.code) }));
