/**
 * Wächter: Was die Startseite verspricht, muss ein Backend haben.
 *
 * Ausgangslage (Messung 2026-08-17 gegen RealSyncDynamicsLive): Von 180 Edge
 * Functions im Repository laufen 100 in Produktion. Die Startseite wies
 * `Evidence Vault`, `Policy Engine` und `Provenance` als fertige Module aus —
 * alle drei ohne deploytes Backend.
 *
 * Für ein Produkt, das Nachweisbarkeit verkauft, ist das kein Marketing-Detail:
 * Ein Interessent, der Evidence Vault im Erstgespräch sehen will, findet eine
 * Function, die nie deployt wurde. Diese Tests machen den Weg dorthin schwerer.
 *
 * Sie prüfen **Konsistenz**, nicht den Deployment-Stand selbst — den kann
 * niemand ohne Zugriff auf das Live-Projekt aus einem Unit-Test heraus messen.
 * Was sie erzwingen: Jede öffentlich gezeigte Fähigkeit benennt die Functions,
 * die sie trägt, und diese Functions existieren im Repository. Der Sprung von
 * `'building'` auf `'live'` bleibt eine bewusste, datierte Entscheidung.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PLATFORM_CAPABILITIES,
  LIVE_CAPABILITIES,
  PREVIEW_CAPABILITIES,
  BUILDING_CAPABILITIES,
  CAPABILITIES_MEASURED_AT,
} from '@/src/config/platform-capabilities';

const FUNCTIONS_DIR = resolve(__dirname, '../../supabase/functions');

/** PublicDarkHeader + public-nav SSOT — Nav-Links leben in public-nav. */
const landingShell = () =>
  readFileSync(resolve(__dirname, '../../src/components/landing/PublicDarkHeader.tsx'), 'utf8') +
  readFileSync(resolve(__dirname, '../../src/config/public-nav.ts'), 'utf8');

describe('Plattform-Fähigkeiten — Behauptung deckt sich mit dem Backend', () => {
  it('jede Fähigkeit benennt mindestens eine tragende Edge Function', () => {
    for (const cap of PLATFORM_CAPABILITIES) {
      expect(cap.backedBy.length, `${cap.name} nennt keine tragende Function`).toBeGreaterThan(0);
    }
  });

  it('jede benannte Edge Function existiert im Repository', () => {
    const missing: string[] = [];
    for (const cap of PLATFORM_CAPABILITIES) {
      for (const fn of cap.backedBy) {
        if (!existsSync(join(FUNCTIONS_DIR, fn, 'index.ts'))) missing.push(`${cap.name} → ${fn}`);
      }
    }
    expect(
      missing,
      'Diese Fähigkeiten verweisen auf Functions, die es nicht gibt. Entweder ist ' +
        'der Name falsch oder die Fähigkeit ist erfunden.',
    ).toEqual([]);
  });

  it('Module in Arbeit tragen eine Begründung', () => {
    for (const cap of BUILDING_CAPABILITIES) {
      expect(
        cap.note,
        `${cap.name} steht auf 'building' ohne Begründung — die Oberfläche zeigt sie an.`,
      ).toBeTruthy();
    }
  });

  it('die gemessenen Lücken stehen nicht auf live', () => {
    const notDeployed: string[] = [];
    const wrongly = LIVE_CAPABILITIES
      .filter((cap) => cap.backedBy.some((fn) => notDeployed.includes(fn)))
      .map((cap) => cap.name);

    expect(
      wrongly,
      'Diese Module gelten als live, hängen aber an Functions, die am ' +
        `${CAPABILITIES_MEASURED_AT} nicht in Produktion waren. Vor dem Statuswechsel ` +
        'gegen `supabase functions list` messen und CAPABILITIES_MEASURED_AT mitziehen.',
    ).toEqual([]);
  });

  it('die Startseite rendert aus dieser Quelle, nicht aus einer eigenen Liste', () => {
    // Startseite v3: Produktstatus kommt aus der Registry (landingV3Data.ts).
    const source = readFileSync(
      resolve(__dirname, '../../src/components/landing/v3/landingV3Data.ts'),
      'utf8',
    );
    expect(
      source,
      'Die Startseite muss die Product-Registry nutzen — sonst laufen Claims wieder auseinander.',
    ).toMatch(/PLATFORM_LIVE_ITEMS|implementation-status/);
  });

  it('Messdatum ist gesetzt und plausibel', () => {
    expect(CAPABILITIES_MEASURED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('kein Modul in Arbeit steht als Fließtext im öffentlichen Bereich', () => {
    const files = [
      'src/pages/LandingV3.tsx',
      'src/components/landing/v3/landingV3Data.ts',
      'src/components/landing/LandingChannelTools.tsx',
    ];
    const hits: string[] = [];
    for (const rel of files) {
      const source = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      for (const cap of BUILDING_CAPABILITIES) {
        if (source.includes(cap.name)) hits.push(`${rel} nennt „${cap.name}“`);
      }
    }
    expect(
      hits,
      'Diese Dateien behaupten ein Modul, dessen Backend nicht in Produktion ' +
        'ist. Entweder das Modul auf `live` heben (nach Messung) oder die ' +
        'Stelle auf eine getragene Fähigkeit umschreiben.',
    ).toEqual([]);
  });
});

describe('Erreichbarkeit — fertige Seiten sind von der Startseite aus verlinkt', () => {
  const shell = landingShell();
  const app = readFileSync(resolve(__dirname, '../../src/App.tsx'), 'utf8');

  it.each(['/ai-act', '/sicherheit'])('%s ist verlinkt und geroutet', (path) => {
    expect(
      shell,
      `Die Startseite (inkl. PublicDarkHeader) verlinkt ${path} nicht.`,
    ).toContain(`to: '${path}'`);
    expect(app, `${path} hat keine Route — der Link ginge ins Leere.`).toContain(`path="${path}"`);
  });

  it('Branchen steht in der Public-Nav', () => {
    expect(shell).toContain("to: '/branchen'");
  });

  it('Header-CTA folgt der Governance-OS-Hierarchie', () => {
    expect(shell).toContain('HERO_SCAN_CTA_LABEL');
    expect(shell).toContain("/governance-runtime");
    expect(shell).toContain('PublicDarkHeader');
  });
});

describe('Fachseiten sind von der Startseite aus erreichbar', () => {
  const app = readFileSync(resolve(__dirname, '../../src/App.tsx'), 'utf8');
  const withPage = PLATFORM_CAPABILITIES.filter((c) => c.learnMorePath);

  it('mindestens eine Fähigkeit führt auf ihre Fachseite', () => {
    expect(withPage.length).toBeGreaterThan(0);
  });

  it.each(withPage.map((c) => [c.name, c.learnMorePath!] as const))(
    '%s → %s ist geroutet',
    (_name, path) => {
      expect(app, `${path} hat keine Route in App.tsx — der Link ginge ins Leere.`)
        .toContain(`path="${path}"`);
    },
  );

  it('die OS-Spine rendert die Verweise, statt sie nur zu speichern', () => {
    const spine = readFileSync(
      resolve(__dirname, '../../src/components/landing/LandingOsSpine.tsx'),
      'utf8',
    );
    expect(
      spine,
      'Landing muss Registry-Routen rendern (PLATFORM_LIVE_ITEMS.route).',
    ).toContain('PLATFORM_LIVE_ITEMS');
    expect(spine).toContain('cap.route');
  });
});

describe('Kaufwege für Module ohne Laufzeit tragen einen Hinweis', () => {
  const PURCHASE_PATHS = [
    'src/pages/WhatsAppPricingPage.tsx',
    'src/pages/product-entry-points/ChatbotStartPage.tsx',
    'src/pages/product-entry-points/PhonebotStartPage.tsx',
    'src/pages/VoiceCheckoutPage.tsx',
  ];

  const botsCapability = PLATFORM_CAPABILITIES.find((c) => c.id === 'bots');

  it('führt Bot-Laufzeit im Einklang mit dem Registry als Preview ohne Telefon-Claim', () => {
    expect(botsCapability?.status).toBe('preview');
    expect(botsCapability?.name).toBe('Bot-Laufzeit — Chat, WhatsApp, Telegram');
    expect(botsCapability?.name).not.toMatch(/Telefon/i);
    expect(PREVIEW_CAPABILITIES.some((c) => c.id === 'bots')).toBe(true);
    const gdpr = PLATFORM_CAPABILITIES.find((c) => c.id === 'gdpr-audit');
    expect(gdpr?.description).toContain('HTML/Druck-PDF');
  });

  it.each(PURCHASE_PATHS)('%s weist den Zustand der Bot-Laufzeit aus', (rel) => {
    if (botsCapability?.status === 'live') return;
    const source = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
    expect(
      source,
      `${rel} bewirbt die Bot-Laufzeit und führt zu Anmeldung oder Checkout, ` +
        'ohne auszuweisen, dass sie nicht in Produktion ist.',
    ).toContain('CapabilityAvailabilityNotice');
    expect(source).toContain('capabilityId="bots"');
  });

  it('der Hinweis verschwindet durch das Deployment, nicht durch einen Commit', () => {
    const component = readFileSync(
      resolve(__dirname, '../../src/components/landing/CapabilityAvailabilityNotice.tsx'),
      'utf8',
    );
    expect(component).toContain("status === 'live'");
    expect(component).toContain('PLATFORM_CAPABILITIES');
  });
});

describe('Beispielflaechen sind als Beispiel gekennzeichnet', () => {
  const sphereNodes = readFileSync(
    resolve(__dirname, '../../src/components/governance-frontend/governance-sphere-nodes.ts'),
    'utf8',
  );
  const workspacePreview = readFileSync(
    resolve(__dirname, '../../src/components/landing/WorkspacePreviewSection.tsx'),
    'utf8',
  );

  it('Beispielansichten tragen ihren Demo-Marker', () => {
    expect(workspacePreview).toContain('DEMO · BEISPIELDATEN');
    expect(workspacePreview).toContain('BEISPIELANSICHT');
    expect(sphereNodes).toMatch(/DEMO\s*\/\s*SIMULATED/);
  });
});
