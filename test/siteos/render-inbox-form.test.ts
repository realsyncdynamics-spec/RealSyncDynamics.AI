/**
 * P1-01: Renderer-Anbindung der Formulare an den Anfragen-Eingang `site-inbox`.
 *
 *   R1  Ohne `inbox`-Option byte-identisch (Artefakt-Hashes bleiben gültig)
 *   R2  Mit Option: action auf den Endpoint, site_ref, form_ref, Honeypot,
 *       Skript nur auf Seiten mit Formular; keine Mandanten-IDs im Markup
 *   R3  Turnstile-Container + Skript nur mit Site-Key
 *   R4  Ungültige Optionen (http, kaputte site_ref) → keine Anbindung
 *   R5  Bestehende Prüfungen (Labels, H1) bleiben grün
 */
import { describe, expect, it } from 'vitest';
import {
  INBOX_HONEYPOT_FIELD,
  TURNSTILE_SCRIPT_SRC,
  analyzeObservation,
  normalizeInboxOptions,
  parseBrief,
  renderPage,
  renderSite,
  synthesizeBlueprint,
  type SiteBlueprint,
  type SiteObservation,
} from '../../packages/siteos-core/src/index';
import { HONEYPOT_FIELD } from '../../supabase/functions/site-inbox/logic';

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
    expect(html).toContain('<div class="cf-turnstile" data-sitekey="0x4AAAAAAAtestKey"></div>');
    expect(html).toContain(`<script src="${TURNSTILE_SCRIPT_SRC}" async defer></script>`);
    const injected = renderPage(bp, page, { inbox: { siteRef: SITE_REF, endpoint: ENDPOINT, turnstileSiteKey: '"><script>' } });
    expect(injected).not.toContain('cf-turnstile"');
    expect(injected).not.toContain('"><script>');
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
});
