import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPageEdits, buildCinematicWalkInPreview, buildSiteFromPrompt, canonicalHash, renderBlockHtml, renderSite } from '../../packages/siteos-core/src/index.ts';

const studioExport = {
  version: 1, name: 'Rennwerk Barber Club', industry: 'Barbershop',
  location: 'Neuhaus am Rennweg', mode: 'walk', mood: 'amber', goal: 'Terminanfrage',
  offers: ['Haarschnitt & Styling', 'Bartpflege', 'Rasur & Konturen'],
  headline: 'Ein Ort mit Charakter.', media: 'KI-Konzeptmotiv (Barbershop)',
  palette: { bg: '#171410' }, scenePlan: ['Ankommen', 'Eintreten', 'Erleben'], mediaEmbeddedInHTML: true,
};

test('Studio-Export → kanonischer SiteOS-Blueprint mit nativer Walk-In-Vorlage', async () => {
  const p = await buildCinematicWalkInPreview(studioExport);
  assert.equal(p.previewOnly, true);
  assert.equal(p.blueprint.schemaVersion, 1);
  assert.equal(p.blueprint.name, studioExport.name);
  assert.equal(p.blueprint.seo.locality, studioExport.location);
  assert.deepEqual(p.brief.services, studioExport.offers);
  assert.equal(p.blueprint.theme.accent, '#D9AF77');
  assert.equal(p.blueprint.pages.find(x => x.path === '/').blocks.filter(x => x.kind === 'hero').length, 1);
  assert.equal(await canonicalHash(p.blueprint), p.blueprintSha256);
});

test('native Ausgabe: drei Szenen, genau eine H1, Pflichtseiten und Vorschaukennzeichnung', async () => {
  const p = await buildCinematicWalkInPreview(studioExport);
  const rendered = renderSite(p.blueprint, { presentation: 'showcase' });
  const home = rendered.find(x => x.path === '/').html;
  for (const word of ['Ankommen', 'Eintreten', 'Erleben', 'Konzeptdemo']) assert.ok(home.includes(word));
  assert.equal((home.match(/<h1(?:\s|>)/g)||[]).length, 1);
  for (const path of ['/kontakt','/impressum','/datenschutz','/barrierefreiheit']) assert.ok(rendered.some(x=>x.path === path));
  for (const page of rendered) {
    assert.ok(page.html.includes('name="robots" content="noindex"'));
    assert.doesNotMatch(page.html, /<form\b|data-site-inbox/);
  }
  assert.ok(p.blueprint.pages.every(x => x.blocks.every(b => !b.processesPersonalData && b.thirdPartyHosts.length === 0)));
  assert.equal((home.match(/class="walk-in-scene"/g)||[]).length, 3);
  assert.doesNotMatch(home, /<article id="[^"]*--hero--/);
  assert.equal((home.match(/<img src="data:image\/webp;base64,/g)||[]).length, 3);
  assert.equal((home.match(/<figcaption data-ai-label>/g)||[]).length, 3);
  assert.ok(home.includes('prefers-reduced-motion:reduce'));
  assert.equal(p.mediaStatus, 'first-party-concept-only');
});

test('kein Vertrauen in HTML, Anbieter-, Medien- oder Palettendaten der JSON-Datei', async () => {
  const p = await buildCinematicWalkInPreview({
    ...studioExport, name:'<script>alert(1)</script>', headline:'<img src=x onerror=alert(1)>',
    palette:{bg:'url(https://evil.invalid)'}, media:'https://evil.invalid/image.jpg', html:'<iframe></iframe>',
    origin:{source:'ai-builder'}, scenePlan:['https://evil.invalid'],
  });
  const html = renderSite(p.blueprint).map(x=>x.html).join('');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&lt;img'));
  assert.doesNotMatch(html, /<img src=x|<script>alert|evil\.invalid|<iframe/);
  assert.equal(p.blueprint.origin.source,'import');
});

test('Ablehnung nicht freigegebener Modi, Branchen, Größen und Versionen', async () => {
  for (const bad of [null, {}, {...studioExport,version:2}, {...studioExport,mode:'scroll'},
      {...studioExport,industry:'Arztpraxis'}, {...studioExport,mood:'forest'},
      {...studioExport,goal:'Kontaktanfrage'}, {...studioExport,name:'x'.repeat(81)},
      {...studioExport,offers:Array(9).fill('x')}, {...studioExport,offers:[42]}]) {
    await assert.rejects(() => buildCinematicWalkInPreview(bad), /cinematic\./);
  }
});

test('deterministischer Hash und keine Veränderung des vorhandenen Standard-Builders', async () => {
  const standardBefore = await buildSiteFromPrompt('Website für eine Zahnarztpraxis in Hamburg.');
  const first = await buildCinematicWalkInPreview(studioExport);
  const second = await buildCinematicWalkInPreview(studioExport);
  assert.equal(first.blueprintSha256, second.blueprintSha256);
  const standardAfter = await buildSiteFromPrompt('Website für eine Zahnarztpraxis in Hamburg.');
  assert.equal(standardBefore.blueprintSha256, standardAfter.blueprintSha256);
  assert.deepEqual(renderSite(standardBefore.blueprint), renderSite(standardAfter.blueprint));
  assert.equal(standardAfter.blueprint.industry, 'zahnarzt');
});


test('bestehende Galerie-Übergabe: Rennwerk bleibt im nativen Builder und Editor', async () => {
  const built = await buildSiteFromPrompt('Website für den fiktiven Salon in Neuhaus am Rennweg.\n[RealSync-Vorlage: rennwerk]');
  const bp = built.blueprint;
  const page = bp.pages.find(p => p.path === '/');
  const hero = page.blocks.find(b => b.kind === 'hero');
  assert.equal(hero.content.galleryArtwork, 'rennwerk');
  assert.equal(bp.theme.accent, '#D9AF77');
  assert.equal((renderBlockHtml(bp, hero, 'h1').match(/class="walk-in-scene"/g)||[]).length, 3);
  const oldForms = bp.pages.flatMap(p => p.blocks).filter(b => b.processesPersonalData);
  const result = applyPageEdits(bp, [{
    path: '/', blocks: page.blocks.map(b=>b.id === hero.id
      ? {id:b.id, kind:b.kind, content: {headline:'Mein Salon',galleryArtwork:'https://evil.invalid'}}
      : {id:b.id,kind:b.kind}),
  }]);
  const edited = result.blueprint.pages.find(p=>p.path==='/').blocks.find(b=>b.id===hero.id);
  assert.equal(edited.content.headline,'Mein Salon');
  assert.equal(edited.content.galleryArtwork,'rennwerk');
  assert.equal((renderBlockHtml(result.blueprint,edited,'h1').match(/class="walk-in-scene"/g)||[]).length,3);
  assert.deepEqual(result.blueprint.pages.flatMap(p=>p.blocks).filter(b=>b.processesPersonalData),oldForms);
  assert.doesNotMatch(renderSite(result.blueprint)[0].html,/evil\.invalid/);
});

test('alle neun bisherigen Galerievorschläge bleiben ohne Walk-In-Darstellung', async () => {
  const ids = ['aurum','ignite','kinetik','paragraf','torque','salon-nuance','praxis-lumen','terroir','atelier'];
  for (const id of ids) {
    const bp = (await buildSiteFromPrompt('Website für einen Beispielbetrieb.\n[RealSync-Vorlage: '+id+']')).blueprint;
    const html = renderSite(bp)[0].html;
    assert.equal((html.match(/<img src="data:image\/webp;base64,/g)||[]).length,1,id);
    assert.doesNotMatch(html,/data-cinematic-walk-in/,id);
  }
  const invalid = (await buildSiteFromPrompt('Website.\n[RealSync-Vorlage: fremdes-motiv]')).blueprint;
  assert.doesNotMatch(renderSite(invalid)[0].html,/data-cinematic-walk-in/);
});

test('nicht als Platzhalter gespeicherte Hero-Medien verhindern Konzeptgalerie', async () => {
  const bp=(await buildSiteFromPrompt('Website.\n[RealSync-Vorlage: rennwerk]')).blueprint;
  const page=bp.pages.find(p=>p.path==='/');
  const hero=page.blocks.find(b=>b.kind==='hero');
  // A non-placeholder value must never fall back to gallery artwork; malformed
  // generated media renders the existing safe placeholder without scene CSS.
  const malformed={...hero,content:{...hero.content,media:{kind:'generated',src:'https://evil.invalid'}}};
  assert.doesNotMatch(renderBlockHtml(bp,malformed,'h1'),/data-cinematic-walk-in|evil\.invalid/);
});


test('synthetisch formgültiges bestehendes Hero-Medium bleibt vorrangig', async () => {
  const bp=(await buildSiteFromPrompt('Website.\n[RealSync-Vorlage: rennwerk]')).blueprint;
  const hero=bp.pages.find(p=>p.path==='/').blocks.find(b=>b.kind==='hero');
  // Test fixture only: no real provider event or tenant provenance is claimed.
  const media={kind:'generated',src:'data:image/jpeg;base64,/9j/2Q==',sha256:'a'.repeat(64),
    width:64,height:64,alt:'Synthetische Testdatei',ratio:'1:1',
    provenance:{digitalSourceType:'trainedAlgorithmicMedia',provider:'unit-test',model:'fixture',
      requestId:'synthetic-fixture',createdAt:'2026-01-01T00:00:00Z'}};
  const html=renderBlockHtml(bp,{...hero,content:{...hero.content,media}},'h1');
  assert.match(html,/data:image\/jpeg;base64,\/9j\/2Q==/);
  assert.doesNotMatch(html,/data-cinematic-walk-in/);
});


// Exercise the real CLI and renderer. A deterministic preload makes a JSON
// file grow after either form of the initial stat, not by timing a real race.
const previewCli = fileURLToPath(new URL('./siteos-cinematic-preview.mjs', import.meta.url));
const exportLimit = 64 * 1024;
const exportJson = JSON.stringify(studioExport);
const paddedExport = exportJson.padEnd(exportLimit, ' ');

test('lokaler CLI-Import: 64 KiB erlaubt, größere JSON-Datei ohne Ausgabe abgelehnt', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'siteos-walkin-limit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = join(dir, 'input.json');
  const output = join(dir, 'output');
  await writeFile(input, paddedExport);
  const accepted = spawnSync(process.execPath, ['--experimental-transform-types', previewCli, input, output], { encoding: 'utf8' });
  assert.equal(accepted.status, 0, accepted.stderr);
  const json = JSON.parse(await readFile(join(output, 'blueprint.json'), 'utf8'));
  assert.equal(json.previewOnly, true);
  assert.equal(json.blueprintSha256, (await buildCinematicWalkInPreview(studioExport)).blueprintSha256);
  const deniedOutput = join(dir, 'denied');
  await writeFile(input, paddedExport + ' ');
  const denied = spawnSync(process.execPath, ['--experimental-transform-types', previewCli, input, deniedOutput], { encoding: 'utf8' });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /cinematic\.export-too-large/);
  await assert.rejects(() => stat(deniedOutput), { code: 'ENOENT' });
});

test('lokaler CLI-Import: Wachstum nach Größenprüfung wird ohne Ausgabe abgelehnt', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'siteos-walkin-race-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = join(dir, 'input.json');
  const output = join(dir, 'output');
  const hook = join(dir, 'grow.mjs');
  await writeFile(input, exportJson);
  await writeFile(hook, `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const target = process.env.RACE_INPUT;
    const originalStat = fs.promises.stat.bind(fs.promises);
    const originalOpen = fs.promises.open.bind(fs.promises);
    let injected = false;
    async function grow(path) {
      if (!injected && String(path) === target) {
        injected = true;
        await fs.promises.appendFile(target, ' '.repeat(64 * 1024));
      }
    }
    fs.promises.stat = async (path, ...args) => {
      const result = await originalStat(path, ...args);
      await grow(path);
      return result;
    };
    fs.promises.open = async (path, ...args) => {
      const handle = await originalOpen(path, ...args);
      if (String(path) === target) {
        const originalHandleStat = handle.stat.bind(handle);
        handle.stat = async (...statArgs) => {
          const result = await originalHandleStat(...statArgs);
          await grow(path);
          return result;
        };
      }
      return handle;
    };
    syncBuiltinESMExports();
  `);
  const result = spawnSync(process.execPath, ['--experimental-transform-types', '--import', hook, previewCli, input, output], {
    encoding: 'utf8', env: { ...process.env, RACE_INPUT: input },
  });
  assert.ok((await stat(input)).size > exportLimit, 'fixture must really grow');
  assert.notEqual(result.status, 0, 'must reject even when the file grows after stat');
  assert.match(result.stderr, /cinematic\.export-too-large/);
  await assert.rejects(() => stat(output), { code: 'ENOENT' });
});
