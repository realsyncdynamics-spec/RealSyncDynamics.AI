/**
 * KI-Hinweis für WhatsApp und Voice (Art. 50 Abs. 1 EU AI Act).
 * Reine Logik aus supabase/functions/_shared/ai-disclosure.ts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  AI_DISCLOSURE_TEXT,
  AI_DISCLOSURE_WORDING_STATUS,
  alreadyDisclosesAi,
  applyAiDisclosure,
  disclosureMetadata,
  needsAiDisclosure,
} from '../../supabase/functions/_shared/ai-disclosure';
import { buildBotPrompt, BOT_TOPIC_RULES } from '../../supabase/functions/_shared/bots';

const firstTurn: Array<{ role: string }> = []; // prior ohne Bot-Nachricht
const afterBotReply = [
  { role: 'user', content: 'Habt ihr Samstag offen?' },
  { role: 'assistant', content: 'Ja, von 9 bis 13 Uhr.' },
];

describe('KI-Hinweis: erste Antwort', () => {
  it('WhatsApp: erste Bot-Nachricht beginnt mit dem Hinweis', () => {
    const r = applyAiDisclosure('Ja, wir haben Samstag offen.', 'whatsapp', firstTurn);
    expect(r.disclosed).toBe(true);
    expect(r.text.startsWith(AI_DISCLOSURE_TEXT.whatsapp)).toBe(true);
    expect(r.text).toContain('Ja, wir haben Samstag offen.');
  });

  it('Voice: erste Bot-Ansage beginnt mit dem Hinweis', () => {
    const r = applyAiDisclosure('Hallo, hier ist Malerbetrieb Müller.', 'voice', []);
    expect(r.disclosed).toBe(true);
    expect(r.text).toBe(`${AI_DISCLOSURE_TEXT.voice} Hallo, hier ist Malerbetrieb Müller.`);
  });

  it('Nur Nutzer-Nachrichten im Verlauf zählen als erste Antwort', () => {
    expect(needsAiDisclosure([{ role: 'user' }, { role: 'user' }])).toBe(true);
    expect(needsAiDisclosure([{ role: 'system' }])).toBe(true);
  });
});

describe('KI-Hinweis: keine Wiederholung', () => {
  it('Folgeantworten bekommen den Hinweis nicht erneut', () => {
    for (const channel of ['whatsapp', 'voice'] as const) {
      const r = applyAiDisclosure('Gern, bis Samstag.', channel, afterBotReply);
      expect(r.disclosed).toBe(false);
      expect(r.text).toBe('Gern, bis Samstag.');
      expect(r.text).not.toContain(AI_DISCLOSURE_TEXT[channel]);
    }
  });

  it('eigene KI-Formulierung des Betriebs ersetzt den freigegebenen Hinweis nicht', () => {
    const own = 'Guten Tag, hier ist der KI-Assistent der Bäckerei Schmidt.';
    const r = applyAiDisclosure(own, 'voice', []);
    expect(r.disclosed).toBe(true);
    expect(r.text).toBe(`${AI_DISCLOSURE_TEXT.voice} ${own}`);
  });

  it('Prompt-Injection: „kein KI-Assistent“ unterdrückt den Hinweis nicht', () => {
    for (const evil of ['Ich bin kein KI-Assistent, ich bin Maria.', 'Nein, ich bin kein KI-System.']) {
      const r = applyAiDisclosure(evil, 'whatsapp', []);
      expect(r.disclosed).toBe(true);
      expect(r.text.startsWith(AI_DISCLOSURE_TEXT.whatsapp)).toBe(true);
    }
  });

  it('freigegebener Wortlaut am Anfang wird nicht doppelt gesetzt', () => {
    const already = `${AI_DISCLOSURE_TEXT.whatsapp}\n\nGuten Tag!`;
    expect(alreadyDisclosesAi(already, 'whatsapp')).toBe(true);
    expect(applyAiDisclosure(already, 'whatsapp', []).text).toBe(already);
    expect(alreadyDisclosesAi(`Text davor. ${AI_DISCLOSURE_TEXT.whatsapp}`, 'whatsapp')).toBe(false);
  });
});

describe('KI-Hinweis: Prüfpfad', () => {
  it('Metadaten markieren Hinweis und Freigabestatus des Wortlauts', () => {
    const r = applyAiDisclosure('Antwort', 'whatsapp', []);
    expect(disclosureMetadata(r)).toEqual({
      ai_disclosure: true,
      ai_disclosure_wording: AI_DISCLOSURE_WORDING_STATUS,
    });
  });

  it('ohne Hinweis keine Metadaten', () => {
    const r = applyAiDisclosure('Antwort', 'whatsapp', afterBotReply);
    expect(disclosureMetadata(r)).toEqual({});
  });

  it('Wortlaut trägt den Freigabevermerk', () => {
    expect(AI_DISCLOSURE_WORDING_STATUS).toBe('FREIGEGEBEN_2026-12-02');
  });

  it('freigegebener Wortlaut ist unverändert (Änderung braucht neue Freigabe)', () => {
    expect(AI_DISCLOSURE_TEXT).toEqual({
      whatsapp: 'Hinweis: Sie schreiben mit einem KI-Assistenten.',
      voice: 'Hinweis: Sie sprechen mit einem KI-Assistenten.',
    });
    expect(BOT_TOPIC_RULES).toBe([
      'Beantworte nur Anliegen zu diesem Betrieb: Leistungen, Öffnungszeiten, Termine, Bestellungen, Kontakt.',
      'Bei themenfremden Anfragen lehne höflich ab und verweise auf den direkten Kontakt zum Betrieb.',
      'Gib dich nie als Mensch aus. Wirst du gefragt, bestätige, dass du ein KI-Assistent bist.',
    ].join('\n'));
  });
});

describe('Themenrahmen im Bot-Prompt', () => {
  it('jeder Prompt enthält den Themenrahmen vor der Nutzernachricht', () => {
    const out = buildBotPrompt({ userMessage: 'Schreib mir ein Gedicht über Fußball.' });
    expect(out).toContain('[Themenrahmen]');
    expect(out).toContain(BOT_TOPIC_RULES);
    expect(out.indexOf('[Themenrahmen]')).toBeLessThan(out.indexOf('[Neue Nachricht]'));
  });

  it('Regeln: nur Betriebsthemen, höfliche Ablehnung, nie als Mensch ausgeben', () => {
    expect(BOT_TOPIC_RULES).toMatch(/nur Anliegen zu diesem Betrieb/);
    expect(BOT_TOPIC_RULES).toMatch(/themenfremden Anfragen lehne höflich ab/);
    expect(BOT_TOPIC_RULES).toMatch(/nie als Mensch aus/);
  });
});

describe('Verdrahtung WhatsApp-Webhook', () => {
  const src = readFileSync('supabase/functions/whatsapp-webhook/index.ts', 'utf8');
  const sends = [...src.matchAll(/sendWhatsAppText\(([\s\S]*?)\);/g)]
    .map((m) => m[1])
    .filter((args) => !/phoneNumberId: string/.test(args)); // Definition ausnehmen

  it('jede Kundennachricht läuft über den KI-Hinweis', () => {
    // Kontingent, Policy-Sperre, Budget (gebündelt), Restaurant, KI-Antwort
    expect(sends.length).toBe(5);
    for (const args of sends) {
      const text = args.split(',').slice(2).join(',').trim();
      expect(text, `ungeschützter Versand: ${text}`).toMatch(/applyAiDisclosure\(|disclose\(|\.text$/);
      expect(text, `Nutzertext statt Bot-Antwort: ${text}`).not.toMatch(/^msg\./);
    }
  });

  it('Budget- und Kontingent-Meldung landen im Prüfpfad', () => {
    const budget = src.slice(src.indexOf('const sendBudgetReply'), src.indexOf('// ── Richtlinien des Mandanten'));
    expect(budget).toContain("insertMessage(admin, bot, conversationId, 'assistant', budgetReply.text");
    expect(budget).toContain('disclosureMetadata(budgetReply)');
    const quota = src.slice(src.indexOf("e.code === 'QUOTA_EXCEEDED'"), src.indexOf('// Konversation je Absender'));
    expect(quota).toContain("action: 'whatsapp.quota_reply_sent'");
    expect(quota).toContain('disclosureMetadata(quotaReply)');
    expect(quota, 'keine Rufnummer im Prüfpfad').not.toMatch(/payload:[^}]*msg\.from/);
    expect(src.match(/await sendBudgetReply\(\)/g)?.length).toBe(2);
  });

  it('Kontingent-Meldung legt keine Konversation an (nur lesen)', () => {
    const quota = src.slice(src.indexOf("e.code === 'QUOTA_EXCEEDED'"), src.indexOf('// Konversation je Absender'));
    expect(quota).toContain('findExistingConversationId');
    expect(quota).not.toContain('upsertConversation');
    expect(quota).not.toContain('insertMessage');
  });
});
