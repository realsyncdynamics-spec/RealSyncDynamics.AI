// scripts/prerender.mjs — Static HTML pre-rendering fuer die Vite-SPA.
//
// Headless-Tuning:
//   ein Browser + ein Context fuer alle Routen (kein Context-Spawn je URL)
//   CI-Flags: no-sandbox, disable-dev-shm-usage, disable-gpu
//   Request-Block: media/websocket + Analytics/Sentry/Tag-Manager
//   serviceWorkers: block
//
// Timeouts: siehe PRERENDER_* Env (GOTO / HYDRATE / PREVIEW / MAX / CONCURRENCY).

import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIST = join(ROOT, 'dist');
const SITEMAP = join(DIST, 'sitemap.xml');

// Paket-CLIs direkt mit Node starten statt über `npx`: Unter Windows heißt
// npx `npx.cmd`, und .cmd-Dateien lassen sich seit Node 18.20/20.12 nicht
// ohne Shell starten (spawn ENOENT/EINVAL) — der Prerender fiel dort still aus.
// So läuft derselbe Befehl auf allen Plattformen, ohne Shell.
const BIN = {
  vite: join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
  playwright: join(ROOT, 'node_modules', 'playwright', 'cli.js'),
};

function spawnBin(name, args, options = {}) {
  return spawn(process.execPath, [BIN[name], ...args], { windowsHide: true, ...options });
}

const PORT = parseInt(process.env.PRERENDER_PORT ?? '4173', 10);
const BASE_URL = `http://localhost:${PORT}`;
const GOTO_MS = parseInt(process.env.PRERENDER_GOTO_MS ?? process.env.PRERENDER_TIMEOUT ?? '10000', 10);
const HYDRATE_MS = parseInt(process.env.PRERENDER_HYDRATE_MS ?? '3500', 10);
const PREVIEW_MS = parseInt(process.env.PRERENDER_PREVIEW_MS ?? '10000', 10);
const CONCURRENCY = parseInt(process.env.PRERENDER_CONCURRENCY ?? '6', 10);
// 0.4 = niedrigste vergebene Sitemap-Priority: ALLE Sitemap-Routen bekommen
// statisches HTML. Grund ist der SPA-Fallback in public/_redirects — jede
// nicht prerenderte Route bekommt dist/index.html, und das ist die gerenderte
// STARTSEITE samt `<link rel="canonical" href=".../">`. Bei 0.6 lieferten so
// u. a. /ai-act-klassifikator, /avv-generator und /presse in der Produktion
// Startseiten-Inhalt (gemessen 2026-09: identische Bytes wie /), Suchmaschinen
// werten sie als Duplikate von `/`. Die 301-Regeln in _redirects decken nur
// Aliasse ab, keine eigenstaendigen Inhaltsseiten.
//
// Watchdog: loadRoutes() sortiert nach Priority absteigend, der Worker-Pool
// verteilt in dieser Reihenfolge — geschrieben wird aber erst, wenn eine
// Route fertig gerendert ist. Bricht MAX_MS den Lauf ab, fehlen deshalb die
// noch nicht verteilten Routen vom Ende der Liste PLUS bis zu CONCURRENCY
// gerade laufende, die auch hoeher priorisiert sein koennen. Die Schwelle
// 0.4 verlaengert den Lauf und macht einen Abbruch damit wahrscheinlicher;
// am Cloudflare-Preview lief er mit allen 119 Routen vollstaendig durch.
//
// Den Fallback auf eine inhaltsleere Shell umzubiegen wurde versucht und
// verworfen (PR #966): auf Cloudflare Pages erzeugt jedes andere Ziel als
// /index.html entweder eine 308-Schleife oder haengt die statische
// Auslieferung samt JS-Bundles aus.
const PRIORITY_MIN = parseFloat(process.env.PRERENDER_PRIORITY_MIN ?? '0.4');
const MAX_MS = parseInt(process.env.PRERENDER_MAX_MS ?? '360000', 10);

const BLOCKED_HOST = /google-analytics|googletagmanager|googleadservices|doubleclick|facebook\.net|hotjar|intercom|sentry\.io|ingest\.sentry/i;
const BLOCKED_TYPE = new Set(['media', 'websocket', 'eventsource', 'manifest']);

const LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
  '--mute-audio',
  '--no-first-run',
  '--disable-background-networking',
  '--disable-extensions',
  '--disable-sync',
  '--disable-translate',
  '--disable-default-apps',
  '--disable-hang-monitor',
  '--disable-popup-blocking',
  '--metrics-recording-only',
  '--hide-scrollbars',
];

function launchOptions() {
  return { headless: true, args: LAUNCH_ARGS };
}

if (process.env.SKIP_PRERENDER === '1') {
  console.log('[prerender] SKIP_PRERENDER=1 — exit 0 without work');
  process.exit(0);
}

async function loadRoutes() {
  let xml;
  try { xml = await readFile(SITEMAP, 'utf8'); }
  catch {
    console.error(`[prerender] FATAL: ${SITEMAP} nicht gefunden. Run vite build first.`);
    process.exit(2);
  }
  const entries = [];
  const urlBlocks = xml.matchAll(/<url>([\s\S]*?)<\/url>/g);
  for (const block of urlBlocks) {
    const loc = /<loc>(.*?)<\/loc>/.exec(block[1])?.[1];
    const prio = parseFloat(/<priority>(.*?)<\/priority>/.exec(block[1])?.[1] ?? '0.5');
    if (!loc) continue;
    const route = new URL(loc).pathname;
    if (prio >= PRIORITY_MIN) entries.push({ route, prio });
  }
  entries.sort((a, b) => b.prio - a.prio);
  return entries;
}

let activePreview = null;

function killPreview(signal) {
  const proc = activePreview;
  if (!proc?.pid) return;
  activePreview = null;
  try { process.kill(-proc.pid, signal); } catch {
    try { proc.kill(signal); } catch { /* gone */ }
  }
}

async function startPreviewServer() {
  console.log(`[prerender] starting vite preview on port ${PORT}...`);
  // detached nur unter POSIX: dort beendet killPreview die ganze Prozessgruppe.
  // Unter Windows gibt es keine Gruppe; killPreview fällt auf proc.kill zurück.
  const proc = spawnBin('vite', ['preview', `--port=${PORT}`, '--host=127.0.0.1'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32',
  });
  activePreview = proc;
  proc.stdout.on('data', (d) => process.stdout.write(`[vite-preview] ${d}`));
  proc.stderr.on('data', (d) => process.stderr.write(`[vite-preview] ${d}`));
  const deadline = Date.now() + PREVIEW_MS;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(BASE_URL + '/');
      if (r.ok) {
        console.log(`[prerender] vite preview ready after ${PREVIEW_MS - (deadline - Date.now())}ms`);
        return proc;
      }
    } catch { /* wait */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  killPreview('SIGKILL');
  throw new Error(`vite preview did not respond within ${PREVIEW_MS}ms`);
}

async function stripRuntimeOnlyState(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-reveal-root]')) el.removeAttribute('data-reveal-root');
    for (const el of document.querySelectorAll('[data-reveal]')) {
      el.classList.remove('is-revealed');
      el.style.removeProperty('--reveal-delay');
      if (el.getAttribute('style') === '') el.removeAttribute('style');
    }
    // Landing v4 (`/`): Einblenden setzt `v3-rv` (verborgen) erst zur Laufzeit —
    // im statischen Stand muss alles sichtbar bleiben.
    for (const el of document.querySelectorAll('.gv4 .v3-rv')) el.classList.remove('v3-rv', 'v3-in');
  });
}

async function attachPageGuards(page) {
  await page.route('**/*', (route) => {
    const req = route.request();
    const type = req.resourceType();
    const url = req.url();
    if (BLOCKED_TYPE.has(type) || BLOCKED_HOST.test(new URL(url).hostname)) return route.abort();
    return route.continue();
  });
}

async function renderRoute(page, route) {
  await page.goto(BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: GOTO_MS });
  await page.waitForSelector('#root', { state: 'attached', timeout: HYDRATE_MS }).catch(() => {});
  await page.waitForFunction(
    () => {
      const root = document.querySelector('#root');
      return Boolean(root && root.childElementCount > 0 && (document.title || '').length > 0);
    },
    { timeout: HYDRATE_MS },
  ).catch(() => {});
  await page.waitForLoadState('networkidle', { timeout: HYDRATE_MS }).catch(() => {});
  await stripRuntimeOnlyState(page);
  return await page.content();
}

/**
 * Titel-Waechter: `<SEOHead />` faellt ohne Eintrag in `src/config/seo.ts`
 * still auf DEFAULT_SEO zurueck — derselbe Titel wie die SPA-Shell in
 * index.html. So lieferten 2026-10 zwanzig Sitemap-Seiten (/status,
 * /api-docs, …) „KI-Governance & Kontrollschicht“ aus. Der Lauf meldet jede
 * Route, deren gerenderter Titel dem Shell-Titel gleicht; strikt ein Fehler.
 */
function titleOf(html) {
  // index.html traegt `&` roh, page.content() serialisiert `&amp;` — entitaetsfrei vergleichen.
  const raw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  return raw
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

/**
 * dist/__not-found.html: die NotFoundPage, gerendert für einen Pfad ohne Route.
 * `functions/_middleware.ts` liefert sie mit HTTP 404 für unbekannte Pfade
 * aus (src/lib/spaNotFound.ts). Canonical und og:url zeigten sonst auf den
 * Hilfspfad; eine 404-Seite hat keine kanonische URL.
 *
 * NICHT `404.html`: Liegt die im Root, liefert Cloudflare Pages sie für jeden
 * Pfad ohne Datei mit 404 aus und ignoriert `/* /index.html 200` — auch für
 * echte SPA-Routen (/app/dashboard, gemessen an der Preview von PR #1969).
 */
export const NOT_FOUND_FILE = '__not-found.html';
const NOT_FOUND_PROBE = '/__rsd-404';
async function writeNotFoundPage(page) {
  const html = (await renderRoute(page, NOT_FOUND_PROBE))
    .replace(/<link rel="canonical"[^>]*>/gi, '')
    .replace(/<meta property="og:url"[^>]*>/gi, '');
  await writeFile(join(DIST, NOT_FOUND_FILE), html, 'utf8');
  console.log(`[prerender] ✓ ${NOT_FOUND_FILE} (${titleOf(html)})`);
}

async function writeRoute(route, html) {
  const cleanRoute = route === '/' ? '' : route.replace(/\/$/, '');
  const target = cleanRoute === '' ? join(DIST, 'index.html') : join(DIST, `${cleanRoute}.html`);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, html, 'utf8');
}

async function runWithPool(items, worker, concurrency) {
  const queue = [...items];
  const stats = { done: 0, failed: 0, skipped: 0 };
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;
      try {
        const result = await worker(item);
        if (result === 'skipped') stats.skipped++;
        else stats.done++;
      } catch (e) {
        stats.failed++;
        console.error(`[prerender] FAIL ${item.route}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }));
  return stats;
}

async function ensurePlaywrightBrowsers() {
  try {
    const browser = await chromium.launch(launchOptions());
    await browser.close();
    console.log('[prerender] ✓ Playwright Chromium ready');
  } catch (e) {
    console.log(`[prerender] Chromium nicht startbar (${e instanceof Error ? e.message.split('\n')[0] : e}) — Installation...`);
    const variants = [
      ['playwright', 'install', 'chromium'],
      ['playwright', 'install', '--with-deps', 'chromium'],
    ];
    const errors = [];
    for (const args of variants) {
      const label = args.includes('--with-deps') ? 'mit --with-deps' : 'ohne --with-deps';
      const code = await new Promise((resolve) => {
        const proc = spawnBin('playwright', args.slice(1), { stdio: ['ignore', 'inherit', 'inherit'] });
        proc.on('close', resolve);
        proc.on('error', () => resolve(-1));
      });
      if (code !== 0) { errors.push(`${label}: exit ${code}`); continue; }
      try {
        const browser = await chromium.launch(launchOptions());
        await browser.close();
        console.log(`[prerender] ✓ Chromium installiert (${label})`);
        return;
      } catch (launchErr) {
        errors.push(`${label}: Launch scheiterte (${launchErr instanceof Error ? launchErr.message.split('\n')[0] : launchErr})`);
      }
    }
    throw new Error(`Chromium nicht verfuegbar — ${errors.join(' | ')}`);
  }
}

async function writeStatus(fields) {
  const sanitize = (s) => String(s ?? '').split('\n')[0].replaceAll(ROOT, '.').slice(0, 300);
  const payload = { ...fields, at: new Date().toISOString() };
  if (payload.reason) payload.reason = sanitize(payload.reason);
  try {
    await mkdir(DIST, { recursive: true });
    await writeFile(join(DIST, 'prerender-status.json'), JSON.stringify(payload, null, 2), 'utf8');
  } catch { /* diagnose */ }
}

async function main() {
  try { await access(join(DIST, 'index.html')); }
  catch {
    console.error(`[prerender] FATAL: ${DIST}/index.html missing — run vite build first`);
    await writeStatus({ ok: false, rendered: 0, reason: 'dist/index.html fehlt — vite build lief nicht' });
    process.exit(2);
  }

  // Vor dem ersten Schreiben lesen: `/` ueberschreibt dist/index.html.
  const shellTitle = titleOf(await readFile(join(DIST, 'index.html'), 'utf8'));
  const fallbackTitleRoutes = [];

  await ensurePlaywrightBrowsers();
  const routes = await loadRoutes();
  console.log(`[prerender] ${routes.length} routes (priority >= ${PRIORITY_MIN})`);
  console.log(`[prerender] timeouts goto=${GOTO_MS}ms hydrate=${HYDRATE_MS}ms preview=${PREVIEW_MS}ms max=${MAX_MS}ms concurrency=${CONCURRENCY}`);
  console.log('[prerender] headless: shared context, block analytics/media, --disable-dev-shm-usage');

  await startPreviewServer();
  let stats = { done: 0, failed: 0, skipped: 0 };
  const browser = await chromium.launch(launchOptions());
  const context = await browser.newContext({
    viewport: { width: 1366, height: 900 },
    javaScriptEnabled: true,
    serviceWorkers: 'block',
    ignoreHTTPSErrors: true,
  });
  try {
    stats = await runWithPool(routes, async (item) => {
      const page = await context.newPage();
      try {
        await attachPageGuards(page);
        const html = await renderRoute(page, item.route);
        if (item.route !== '/' && shellTitle && titleOf(html) === shellTitle) {
          fallbackTitleRoutes.push(item.route);
          console.warn(`[prerender] ! ${item.route}: Shell-Titel „${shellTitle}“ — Eintrag in src/config/seo.ts fehlt`);
        }
        await writeRoute(item.route, html);
        console.log(`[prerender] ✓ ${item.route} (priority ${item.prio})`);
      } finally {
        await page.close();
      }
    }, CONCURRENCY);
    const page = await context.newPage();
    try {
      await attachPageGuards(page);
      await writeNotFoundPage(page);
    } catch (e) {
      stats.failed++;
      console.error(`[prerender] FAIL ${NOT_FOUND_FILE}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      await page.close();
    }
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    killPreview('SIGTERM');
    await new Promise((r) => setTimeout(r, 200));
  }

  console.log(`[prerender] done: ${stats.done} rendered, ${stats.failed} failed, ${stats.skipped} skipped`);
  if (fallbackTitleRoutes.length > 0) {
    console.error(`[prerender] ${fallbackTitleRoutes.length} Route(n) mit Shell-Titel: ${fallbackTitleRoutes.sort().join(', ')}`);
  }
  await writeStatus({
    ok: stats.failed === 0 && fallbackTitleRoutes.length === 0,
    fallbackTitleRoutes,
    rendered: stats.done,
    failed: stats.failed,
    skipped: stats.skipped,
    timeouts: { gotoMs: GOTO_MS, hydrateMs: HYDRATE_MS, previewMs: PREVIEW_MS, maxMs: MAX_MS, concurrency: CONCURRENCY },
    headless: { sharedContext: true, blockedHosts: true, args: LAUNCH_ARGS.length },
  });
  if ((stats.failed > 0 || fallbackTitleRoutes.length > 0) && process.env.PRERENDER_STRICT === '1') process.exit(1);
}

const watchdog = setTimeout(() => {
  console.error(`[prerender] ABBRUCH: ${MAX_MS}ms Zeitlimit ueberschritten (PRERENDER_MAX_MS).`);
  killPreview('SIGKILL');
  process.exit(process.env.PRERENDER_STRICT === '1' ? 1 : 0);
}, MAX_MS);
watchdog.unref();

main()
  .then(() => process.exit(0))
  .catch(async (e) => {
    console.error('[prerender] FATAL:', e);
    await writeStatus({ ok: false, rendered: 0, reason: e instanceof Error ? e.message : String(e) });
    process.exit(1);
  });
