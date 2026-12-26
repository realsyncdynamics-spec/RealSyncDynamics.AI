// Local-only pilot. Node 24 (--experimental-transform-types); no dependencies or provider.
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { buildCinematicWalkInPreview, renderSite } from '../../packages/siteos-core/src/index.ts';

const [input, output] = process.argv.slice(2);
if (!input || !output || process.argv.length !== 4) {
  console.error('Usage: node --experimental-transform-types scripts/qa/siteos-cinematic-preview.mjs <studio-export.json> <empty-output-folder>');
  process.exit(2);
}
if ((await stat(input)).size > 64 * 1024) throw Error('cinematic.export-too-large');
const result = await buildCinematicWalkInPreview(JSON.parse(await readFile(input, 'utf8')));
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
