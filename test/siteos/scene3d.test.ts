import { beforeAll, describe, expect, it } from 'vitest';
import {
  SCENE3D_WORLDS,
  SCENE3D_WORLD_IDS,
  analyzeObservation,
  applyPageEdits,
  buildBlock,
  buildDeploymentArtifact,
  buildSiteFromPrompt,
  contrastRatio,
  parseBrief,
  renderPage,
  renderScene3dCss,
  resolveScene3dPalette,
  sanitizeScene3dColor,
  scene3dWorldForIndustry,
  type SiteBlueprint,
  type SiteObservation,
  type SitePage,
} from '../../packages/siteos-core/src/index';

/**
 * 3D-Bühne (`scene3d`, P1-02). Der Block wird als statisches Standbild
 * ausgeliefert — ohne Skript, ohne externe Quelle. Diese Tests sichern den
 * Fallback-Pfad (er ist der einzige Pfad der veröffentlichten Seite), die
 * Bereinigung der redaktionellen Felder und die Byte-Stabilität aller Seiten
 * ohne Bühne.
 */

async function site(prompt = 'Erstelle eine Website für eine Tischlerei in Erfurt.'): Promise<SiteBlueprint> {
  return (await buildSiteFromPrompt(prompt, { model: 'test-model', createdAt: '2026-12-07T00:00:00.000Z' })).blueprint;
}

/** Fügt hinter der Navigation der Startseite eine Bühne ein. */
function withScene(bp: SiteBlueprint, content: Record<string, unknown> = {}): SiteBlueprint {
  const home = bp.pages.find((p) => p.path === '/')!;
  const result = applyPageEdits(bp, [{
    path: '/',
    blocks: [
      ...home.blocks.filter((b) => b.kind === 'navigation').map((b) => ({ id: b.id, kind: b.kind })),
      { kind: 'scene3d', content },
      ...home.blocks.filter((b) => b.kind !== 'navigation').map((b) => ({ id: b.id, kind: b.kind })),
    ],
  }]);
  expect(result.rejected).toEqual([]);
  return result.blueprint;
}

function home(bp: SiteBlueprint): SitePage {
  return bp.pages.find((p) => p.path === '/')!;
}

function sceneSection(html: string): string {
  const start = html.indexOf('<section id="root--scene3d');
  expect(start).toBeGreaterThan(-1);
  return html.slice(start, html.indexOf('</section>', start) + '</section>'.length);
}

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

let SITE_BASE: SiteBlueprint;

beforeAll(async () => {
  SITE_BASE = await site();
});

describe('scene3d — Welten-Katalog', () => {
  it('führt die drei Welten Handwerk, Gastro, Gesundheit', () => {
    expect(SCENE3D_WORLD_IDS).toEqual(['handwerk', 'gastro', 'gesundheit']);
    expect(SCENE3D_WORLDS.handwerk.name).toBe('Atelier');
    expect(SCENE3D_WORLDS.gastro.name).toBe('Terroir');
    expect(SCENE3D_WORLDS.gesundheit.name).toBe('Praxis Lumen');
  });

  it('hat in jeder Welt lesbare Grundfarben (WCAG AA)', () => {
    for (const id of SCENE3D_WORLD_IDS) {
      const palette = resolveScene3dPalette(SCENE3D_WORLDS[id], {});
      expect(contrastRatio(palette.ink, palette.background)!, id).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.accentInk, palette.accent)!, id).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('ordnet Branchen einer Welt zu', () => {
    expect(scene3dWorldForIndustry('gastronomie')).toBe('gastro');
    expect(scene3dWorldForIndustry('zahnarzt')).toBe('gesundheit');
    expect(scene3dWorldForIndustry('arztpraxis')).toBe('gesundheit');
    expect(scene3dWorldForIndustry('handwerk')).toBe('handwerk');
    expect(scene3dWorldForIndustry('sonstiges')).toBe('handwerk');
  });
});

describe('scene3d — Block-Bauer und Bearbeitung', () => {
  it('baut die Bühne mit Vorbelegung der passenden Welt, ohne Datenverarbeitung', () => {
    const block = buildBlock('scene3d', 3, '/', parseBrief('Restaurant in Leipzig mit Weinkarte'), false);
    expect(block.id).toBe('root--scene3d--3');
    expect(block.content.world).toBe('gastro');
    expect(block.content.headline).toBe(SCENE3D_WORLDS.gastro.defaults.headline);
    expect(block.content.colors).toEqual({ background: '', ink: '', accent: '' });
    expect(block.processesPersonalData).toBe(false);
    expect(block.thirdPartyHosts).toEqual([]);
    expect(block.aiGenerated).toBe(false);
  });

  it('bereinigt Farben auf #rrggbb und verwirft alles andere', () => {
    expect(sanitizeScene3dColor('#AABBCC')).toBe('#aabbcc');
    expect(sanitizeScene3dColor('red')).toBe('');
    expect(sanitizeScene3dColor('#fff')).toBe('');
    expect(sanitizeScene3dColor('#000000;}body{display:none')).toBe('');
    expect(sanitizeScene3dColor(42)).toBe('');

    const bp = withScene(SITE_BASE, {
      world: 'gesundheit',
      colors: { background: '#FFFFFF', ink: 'url(https://evil.example)', accent: '#123456' },
    });
    const block = home(bp).blocks.find((b) => b.kind === 'scene3d')!;
    expect(block.content.world).toBe('gesundheit');
    expect(block.content.colors).toEqual({ background: '#ffffff', ink: '', accent: '#123456' });
  });

  it('fällt bei unbekannter Welt auf Handwerk', () => {
    const bp = withScene(SITE_BASE, { world: 'mond' });
    expect(home(bp).blocks.find((b) => b.kind === 'scene3d')!.content.world).toBe('handwerk');
  });
});

describe('scene3d — Auslieferung (Standbild ohne WebGL und ohne Skript)', () => {
  it('rendert Standbild, Text und Schaltfläche als statisches HTML', () => {
    const bp = withScene(SITE_BASE, { world: 'handwerk', headline: 'Möbel nach Maß' });
    const html = renderPage(bp, home(bp), { baseUrl: 'https://beispiel.de' });
    const section = sceneSection(html);

    expect(section).toContain('data-scene3d="handwerk"');
    expect(section).toContain('<div class="s3d-stage" aria-hidden="true"><svg');
    expect(section).toContain('<h1>Möbel nach Maß</h1>');
    expect(section).toMatch(/<a class="s3d-cta" href="\/[a-z-]*">Projekt anfragen<\/a>/);
    // Kein Skript, kein Bild-Request, keine externe Quelle.
    expect(section).not.toMatch(/<script|<img|<canvas|<iframe/i);
    expect(section).not.toMatch(/https?:\/\//);
    // Einziges Skript-Element der Seite ist JSON-LD (Groß-/Kleinschreibung egal).
    expect(html.match(/<script\b[^>]*>/gi) ?? []).toEqual(['<script type="application/ld+json">']);
  });

  it('vergibt weiter genau eine H1 und besteht die Live-Analyse', () => {
    const bp = withScene(SITE_BASE);
    const html = renderPage(bp, home(bp), { baseUrl: 'https://beispiel.de' });
    expect((html.match(/<h1\b/g) ?? []).length).toBe(1);
    expect(analyzeObservation(observationOf(html), { expectsAiDisclosure: true, expectedLang: 'de' })).toEqual([]);
  });

  it('nimmt das Stylesheet nur auf Seiten mit Bühne auf — andere Seiten bleiben byte-gleich', () => {
    const bp = withScene(SITE_BASE);
    const css = renderScene3dCss();
    expect(renderPage(bp, home(bp))).toContain(css);

    for (const page of SITE_BASE.pages) {
      const before = renderPage(SITE_BASE, page);
      expect(before).not.toContain('s3d-');
      if (page.path !== '/') expect(renderPage(bp, bp.pages.find((p) => p.path === page.path)!)).toBe(before);
    }
  });

  it('schaltet die Bewegung bei prefers-reduced-motion ab', () => {
    expect(renderScene3dCss()).toContain('@media (prefers-reduced-motion:reduce){section[data-scene3d] .s3d-float{animation:none;}}');
  });

  it('escaped Texte und verwirft unsichere Links', () => {
    const bp = withScene(SITE_BASE, {
      headline: '<script>alert(1)</script>',
      eyebrow: '"><img src=x onerror=alert(1)>',
      primaryCta: { label: 'Los', href: 'javascript:alert(1)' },
    });
    const section = sceneSection(renderPage(bp, home(bp)));
    expect(section).not.toContain('<script>');
    expect(section).not.toContain('<img');
    expect(section).toContain('&lt;script&gt;');
    expect(section).not.toContain('class="s3d-cta"');
  });

  it('setzt im style-Attribut nur geprüfte Farben und erzwingt lesbaren Text', () => {
    const bp = withScene(SITE_BASE, { colors: { background: '#ffffff', ink: '#fefefe', accent: '#ffff00' } });
    const section = sceneSection(renderPage(bp, home(bp)));
    const style = section.match(/style="([^"]+)"/)![1];
    for (const decl of style.split(';')) expect(decl).toMatch(/^--s3d-[a-z-]+:#[0-9a-f]{6}$/);
    // #fefefe auf Weiß wäre unlesbar → lesbare Ersatzfarbe.
    const ink = style.match(/--s3d-ink:(#[0-9a-f]{6})/)![1];
    expect(contrastRatio(ink, '#ffffff')!).toBeGreaterThanOrEqual(4.5);
    expect(section).toContain('data-scene3d-mode="light"');
  });

  it('hält Verlaufs-IDs je Bühne eindeutig', () => {
    const a = buildBlock('scene3d', 1, '/', parseBrief('Tischlerei'), false);
    const b = buildBlock('scene3d', 2, '/', parseBrief('Tischlerei'), false);
    const page: SitePage = { ...home(SITE_BASE), blocks: [a, b] };
    const html = renderPage(SITE_BASE, page);
    const ids = [...html.matchAll(/<radialGradient id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(4);
  });

  it('liefert jede Welt als Standbild aus', () => {
    for (const world of SCENE3D_WORLD_IDS) {
      const bp = withScene(SITE_BASE, { world });
      const section = sceneSection(renderPage(bp, home(bp)));
      expect(section).toContain(`data-scene3d="${world}"`);
      expect(section).toMatch(/<svg viewBox="0 0 1200 800"[^>]*>.*<polygon|<path|<circle/s);
    }
  });

  it('exportiert die Bühne deterministisch als reines HTML-Bündel', async () => {
    const bp = withScene(SITE_BASE, { world: 'gastro' });
    const first = await buildDeploymentArtifact(bp, { baseUrl: 'https://beispiel.de' });
    const second = await buildDeploymentArtifact(bp, { baseUrl: 'https://beispiel.de' });
    expect(first.artifactSha256).toBe(second.artifactSha256);
    expect(first.files.every((f) => f.path.endsWith('.html'))).toBe(true);
    const index = first.files.find((f) => f.path === '/index.html')!;
    expect(index.content).toContain('data-scene3d="gastro"');
    expect(index.content).toContain('<svg');
  });
});
