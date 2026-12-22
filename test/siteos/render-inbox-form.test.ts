/**
 * P1-01: Renderer-Anbindung der Formulare an den Anfragen-Eingang `site-inbox`.
 *
 *   R1  Ohne `inbox`-Option byte-identisch (Artefakt-Hashes bleiben gültig)
 *   R2  Mit Option: action auf den Endpoint, site_ref, form_ref, Honeypot,
 *       Skript nur auf Seiten mit Formular; keine Mandanten-IDs im Markup
 *   R3  Turnstile nur mit Site-Key, hinter Einwilligungsschranke: der
 *       Seitenaufruf lädt nichts von Cloudflare (§ 25 Abs. 1 TDDDG)
 *   R4  Ungültige Optionen (http, kaputte site_ref) → keine Anbindung
 *   R5  Bestehende Prüfungen (Labels, H1) bleiben grün
 *   R6  Turnstile-Container trägt data-action="site-inbox" (Server prüft sie)
 *   R7  Reservierte Hüllfeldnamen kollidieren nicht (nur mit Anbindung gefiltert)
 *   R8  Alle Publish-Pfade nutzen denselben Helfer (G6, gleicher Artefakt-Hash)
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  INBOX_HONEYPOT_FIELD,
  INBOX_RESERVED_FIELD_NAMES,
  INBOX_TURNSTILE_ACTION,
  buildDeploymentArtifact,
  TURNSTILE_SCRIPT_SRC,
  TURNSTILE_SCRIPT_SRC_EXPLICIT,
  INBOX_TURNSTILE_NOTICE,
  analyzeObservation,
  normalizeInboxOptions,
  parseBrief,
  renderPage,
  renderSite,
  synthesizeBlueprint,
  type SiteBlueprint,
  type SiteObservation,
} from '../../packages/siteos-core/src/index';
import { HONEYPOT_FIELD, RESERVED_FIELD_NAMES, TURNSTILE_FIELD } from '../../supabase/functions/site-inbox/logic';
import { SITE_INBOX_TURNSTILE_ACTION } from '../../supabase/functions/site-inbox/turnstile';

const SITE_REF = 'AbCdEfGhIjKlMnOpQrStUvWx';
const ENDPOINT = 'https://proj.supabase.co/functions/v1/site-inbox';

function observationOf(html: string): SiteObservation {
  return {
    url: 'https://beispiel.de/',
    observedAt: '2026-12-07T10:00:00.000Z',
    statusCode: 200,
    headers: {
      'strict-transport-security': 'max-age=31536000',
      'content-security-policy': "default-src 'self'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
    },
    html,
    cookiesBeforeConsent: [],
    thirdPartyHosts: [],
    ttfbMs: 90,
    transferBytes: 40_000,
  };
}

function blueprint(): SiteBlueprint {
  return synthesizeBlueprint(parseBrief('Erstelle eine Website für einen Zahnarzt in Hamburg mit Terminbuchung.'), {
    model: 'claude-opus-4',
  });
}

function pageWithForm(bp: SiteBlueprint) {
  const page = bp.pages.find((p) => p.blocks.some((b) => b.kind === 'contact-form' || b.kind === 'booking'));
  if (!page) throw new Error('Blueprint ohne Formular');
  return page;
}

describe('renderForm mit Anfragen-Eingang', () => {
  it('R1 ohne Option unverändert', () => {
    const bp = blueprint();
    const page = pageWithForm(bp);
    const plain = renderPage(bp, page);
    expect(renderPage(bp, page, { inbox: undefined })).toBe(plain);
    expect(plain).not.toContain('action=');
    expect(plain).not.toContain('data-site-inbox');
    expect(plain).not.toContain(INBOX_HONEYPOT_FIELD);
  });

  it('R2 setzt action, Site-Schlüssel, Formular-Kennung und Honeypot', () => {
    const bp = blueprint();
    const page = pageWithForm(bp);
    const form = page.blocks.find((b) => b.kind === 'contact-form' || b.kind === 'booking')!;
    const html = renderPage(bp, page, { inbox: { siteRef: SITE_REF, endpoint: ENDPOINT } });

    expect(html).toContain(`<form method="post" action="${ENDPOINT}"`);
    expect(html).toContain(`<input type="hidden" name="site_ref" value="${SITE_REF}">`);
    expect(html).toContain(`<input type="hidden" name="form_ref" value="${form.id}">`);
    expect(html).toContain('<input type="hidden" name="nonce" value="">');
    expect(html).toContain(`name="${INBOX_HONEYPOT_FIELD}"`);
    expect(INBOX_HONEYPOT_FIELD).toBe(HONEYPOT_FIELD);
    expect(html).toContain('form[data-site-inbox]');
    expect(html).not.toMatch(/tenant_id|website_project_id/);
    // Ohne Site-Key kein Turnstile-Host im Markup.
    expect(html).not.toContain('challenges.cloudflare.com');
    expect(html).not.toContain('cf-turnstile');

    // Seiten ohne Formular bleiben unverändert.
    const other = bp.pages.find((p) => !p.blocks.some((b) => b.kind === 'contact-form' || b.kind === 'booking'));
    if (other) {
      expect(renderPage(bp, other, { inbox: { siteRef: SITE_REF, endpoint: ENDPOINT } })).toBe(renderPage(bp, other));
    }
  });

  it('R3 Turnstile nur mit Site-Key', () => {
    const bp = blueprint();
    const page = pageWithForm(bp);
    const html = renderPage(bp, page, { inbox: { siteRef: SITE_REF, endpoint: ENDPOINT, turnstileSiteKey: '0x4AAAAAAAtestKey' } });
    expect(html).toContain('<div class="inbox-ts" data-inbox-turnstile data-sitekey="0x4AAAAAAAtestKey" data-action="site-inbox">');
    expect(html).toContain('<button type="button" data-turnstile-consent>Sicherheitsprüfung laden</button>');
    expect(html).toContain('Cloudflare (Turnstile)');
    expect(INBOX_TURNSTILE_NOTICE).toContain('IP-Adresse');
    // Einwilligungsschranke: kein Skript-Tag auf Cloudflare, kein Auto-Render-Container.
    expect(html).not.toMatch(/<script[^>]+src=["']https:\/\/challenges\.cloudflare\.com/);
    expect(html).not.toContain('class="cf-turnstile"');
    // Nachladen nur explizit und erst auf Klick (im Inline-Skript).
    expect(TURNSTILE_SCRIPT_SRC_EXPLICIT).toBe(`${TURNSTILE_SCRIPT_SRC}?render=explicit`);
    expect(html).toContain(JSON.stringify(TURNSTILE_SCRIPT_SRC_EXPLICIT));
    expect(html).toContain('[data-turnstile-consent]');
    // Absenden ohne Token wird im Browser abgefangen (Server lehnt ohnehin ab).
    expect(html).toContain('Bitte zuerst die Sicherheitsprüfung laden und abschließen.');
    const injected = renderPage(bp, page, { inbox: { siteRef: SITE_REF, endpoint: ENDPOINT, turnstileSiteKey: '"><script>' } });
    expect(injected).not.toContain('data-inbox-turnstile');
    expect(injected).not.toContain('"><script>');
  });

  it('R9 nonce als UUID, Widget-Reset gezielt je Formular (Siteverify-Vertrag)', () => {
    const bp = blueprint();
    const page = pageWithForm(bp);
    const html = renderPage(bp, page, { inbox: { siteRef: SITE_REF, endpoint: ENDPOINT, turnstileSiteKey: '0x4AAAAAAAtestKey' } });
    // Siteverify verlangt idempotency_key als UUID → nonce als UUID v4 (mit Fallback ohne randomUUID).
    expect(html).toContain('crypto.randomUUID');
    expect(html).toContain('a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;');
    // Kein globales reset() ohne Kennung mehr: das würde auf Seiten mit mehreren Formularen das erste Widget treffen.
    expect(html).not.toContain('window.turnstile.reset();');
    expect(html).toContain('box.setAttribute("data-ts-id",String(wid))');
    expect(html).toContain('window.turnstile.reset(id)');
    // Erfolg und Fehler setzen beide das Widget des eigenen Formulars zurück.
    expect(html.match(/tsReset\(f\);/g)?.length).toBe(2);
  });

  it('R4 ungültige Optionen → keine Anbindung (fail-closed)', () => {
    expect(normalizeInboxOptions({ siteRef: SITE_REF, endpoint: 'http://unsicher.example/x' })).toBeUndefined();
    expect(normalizeInboxOptions({ siteRef: 'kaputt"', endpoint: ENDPOINT })).toBeUndefined();
    expect(normalizeInboxOptions({ siteRef: SITE_REF, endpoint: 'javascript:alert(1)' })).toBeUndefined();
    const bp = blueprint();
    const page = pageWithForm(bp);
    expect(renderPage(bp, page, { inbox: { siteRef: SITE_REF, endpoint: 'http://unsicher.example/x' } })).toBe(renderPage(bp, page));
  });

  it('R5 Live-Analyse bleibt ohne Befund (Labels, H1, Datenschutz, KI-Kennzeichnung)', () => {
    const bp = blueprint();
    for (const page of renderSite(bp, { baseUrl: 'https://beispiel.de', inbox: { siteRef: SITE_REF, endpoint: ENDPOINT } })) {
      const findings = analyzeObservation(observationOf(page.html), { expectsAiDisclosure: true, expectedLang: 'de' });
      expect({ path: page.path, findings: findings.map((f) => f.code) }).toEqual({ path: page.path, findings: [] });
    }
  });

  it('R6 Turnstile-Action identisch zur Serverprüfung', () => {
    expect(INBOX_TURNSTILE_ACTION).toBe(SITE_INBOX_TURNSTILE_ACTION);
    expect(INBOX_TURNSTILE_ACTION).toBe('site-inbox');
  });

  it('R7 reservierte Feldnamen kollidieren nicht mit den Hüllfeldern', () => {
    expect([...INBOX_RESERVED_FIELD_NAMES].sort()).toEqual([...RESERVED_FIELD_NAMES].sort());
    expect(INBOX_RESERVED_FIELD_NAMES).toContain(HONEYPOT_FIELD);
    expect(INBOX_RESERVED_FIELD_NAMES).toContain(TURNSTILE_FIELD);
    const bp = blueprint();
    const page = pageWithForm(bp);
    const form = page.blocks.find((b) => b.kind === 'contact-form' || b.kind === 'booking')!;
    form.content = { ...form.content, fields: ['name', 'site_ref', 'nonce', 'consent', 'company_website', 'Form_Ref'] };
    const full = renderPage(bp, page, { inbox: { siteRef: SITE_REF, endpoint: ENDPOINT } });
    // Nur den Abschnitt dieses Formulars betrachten (Seiten können mehrere Formulare haben).
    const start = full.indexOf(`<section id="${form.id}">`);
    const html = full.slice(start, full.indexOf('</section>', start));
    expect(start).toBeGreaterThan(-1);
    for (const name of ['site_ref', 'nonce', 'company_website']) {
      expect(html.match(new RegExp(`name="${name}"`, 'g'))?.length, name).toBe(1);
    }
    expect(html).not.toMatch(/name="consent" type="text"|name="Form_Ref"/);
    expect(html).toContain(`id="${form.id}--name" name="name"`);
    // Ohne Anbindung bleibt die Ausgabe wie bisher (kein Filtern, gleiche Hashes).
    const plain = renderPage(bp, page);
    expect(plain).toContain(`name="site_ref" type="text"`);
  });

  it('R8 Gate, Preview und Produktion bauen das Artefakt mit demselben Helfer', async () => {
    for (const f of ['handlers/publish-gate.ts', 'handlers/publish-preview.ts', 'handlers/publish-production.ts']) {
      const src = readFileSync(resolve('supabase/functions/siteos', f), 'utf8');
      expect(src, f).toContain("from '../inbox-binding.ts'");
      const calls = src.match(/buildDeploymentArtifact\([^;]*?\}\)/gs) ?? [];
      expect(calls.length, f).toBeGreaterThan(0);
      for (const c of calls) expect(c, f).toContain('inbox: await loadInboxOptions(');
    }
    const bp = blueprint();
    const inbox = { siteRef: SITE_REF, endpoint: ENDPOINT, turnstileSiteKey: '0x4AAAAAAAtestKey' };
    const a = await buildDeploymentArtifact(bp, { baseUrl: 'https://beispiel.de', presentation: 'showcase', inbox });
    const b = await buildDeploymentArtifact(bp, { baseUrl: 'https://beispiel.de', presentation: 'showcase', inbox: { ...inbox } });
    expect(a.artifactSha256).toBe(b.artifactSha256);
    expect(a.files.some((f) => f.content.includes('data-action="site-inbox"'))).toBe(true);
  });
});
