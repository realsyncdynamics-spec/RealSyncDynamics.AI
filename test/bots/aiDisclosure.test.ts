/**
 * Unit-Tests für den KI-Hinweis in Bot-Kanälen (Art. 50 Abs. 1 AI Act) und
 * die Themenbegrenzung im Bot-Prompt (REA-Radar 02.12.2026, AP 3).
 */
import { describe, it, expect } from 'vitest';
import {
  AI_DISCLOSURE_TEXT,
  AI_DISCLOSURE_VOICE,
  defaultVoiceGreeting,
  hasAiDisclosure,
  isFirstAssistantTurn,
  voiceGreetingWithDisclosure,
  withFirstReplyDisclosure,
} from '../../supabase/functions/_shared/ai-disclosure';
import { buildBotPrompt, BOT_SCOPE_RULES } from '../../supabase/functions/_shared/bots';

describe('hasAiDisclosure', () => {
  it('erkennt ausdrückliche KI-Nennung', () => {
    expect(hasAiDisclosure('Hier ist der KI-Assistent der Firma Müller.')).toBe(true);
    expect(hasAiDisclosure('Ich bin eine KI.')).toBe(true);
    expect(hasAiDisclosure('Sie sprechen mit künstlicher Intelligenz.')).toBe(true);
    expect(hasAiDisclosure(AI_DISCLOSURE_TEXT)).toBe(true);
    expect(hasAiDisclosure(AI_DISCLOSURE_VOICE)).toBe(true);
  });

  it('zählt vage Begriffe und Wortteile nicht als Hinweis', () => {
    expect(hasAiDisclosure('Hallo! Wie kann ich Ihnen helfen?')).toBe(false);
    expect(hasAiDisclosure('Hier ist Ihr digitaler Assistent.')).toBe(false);
    expect(hasAiDisclosure('Willkommen beim Skiverleih.')).toBe(false); // „Ski“ enthält „ki“
    expect(hasAiDisclosure('Kiosk am Markt')).toBe(false);
    expect(hasAiDisclosure('')).toBe(false);
    expect(hasAiDisclosure(null)).toBe(false);
  });
});

describe('withFirstReplyDisclosure (WhatsApp/Telegram)', () => {
  it('stellt den Hinweis der ersten Antwort als eigene Zeile voran', () => {
    const out = withFirstReplyDisclosure('Gern, wann passt es Ihnen?', true);
    expect(out.disclosed).toBe(true);
    expect(out.text.startsWith(AI_DISCLOSURE_TEXT)).toBe(true);
    expect(out.text).toContain('\n\nGern, wann passt es Ihnen?');
  });

  it('wiederholt den Hinweis bei Folgeantworten nicht', () => {
    const out = withFirstReplyDisclosure('Gern, wann passt es Ihnen?', false);
    expect(out).toEqual({ text: 'Gern, wann passt es Ihnen?', disclosed: false });
  });

  it('verdoppelt nichts, wenn die Antwort schon einen Hinweis enthält', () => {
    const reply = 'Ich bin ein KI-Assistent. Wie kann ich helfen?';
    expect(withFirstReplyDisclosure(reply, true)).toEqual({ text: reply, disclosed: false });
  });
});

describe('isFirstAssistantTurn', () => {
  it('ist wahr, solange keine Bot-Antwort im Verlauf steht', () => {
    expect(isFirstAssistantTurn([])).toBe(true);
    expect(isFirstAssistantTurn([{ role: 'user' }, { role: 'system' }])).toBe(true);
  });

  it('ist falsch nach der ersten Bot-Antwort', () => {
    expect(isFirstAssistantTurn([{ role: 'user' }, { role: 'assistant' }])).toBe(false);
  });

  it('ergibt mit withFirstReplyDisclosure genau einen Hinweis im Gesprächsverlauf', () => {
    const history: Array<{ role: string; content: string }> = [];
    for (const userText of ['Hallo', 'Haben Sie Samstag offen?', 'Danke']) {
      history.push({ role: 'user', content: userText });
      const reply = withFirstReplyDisclosure('Antwort', isFirstAssistantTurn(history));
      history.push({ role: 'assistant', content: reply.text });
    }
    const count = history.filter((m) => m.content.includes(AI_DISCLOSURE_TEXT)).length;
    expect(count).toBe(1);
  });
});

describe('voiceGreetingWithDisclosure (Telefon)', () => {
  it('nutzt ohne eigene Begrüßung eine Standardbegrüßung mit KI-Nennung', () => {
    const out = voiceGreetingWithDisclosure(null, 'Empfang Müller');
    expect(out).toBe(defaultVoiceGreeting('Empfang Müller'));
    expect(hasAiDisclosure(out)).toBe(true);
  });

  it('stellt einer eigenen Begrüßung ohne Hinweis den Hinweis voran', () => {
    const out = voiceGreetingWithDisclosure('Hallo, Malerbetrieb Schmidt, was kann ich tun?', 'x');
    expect(out).toBe(`${AI_DISCLOSURE_VOICE} Hallo, Malerbetrieb Schmidt, was kann ich tun?`);
  });

  it('lässt eine Begrüßung mit Hinweis unverändert', () => {
    const g = 'Guten Tag, hier ist der KI-Assistent von Elektro Wagner.';
    expect(voiceGreetingWithDisclosure(g, 'x')).toBe(g);
  });

  it('behandelt leere Begrüßung wie fehlende', () => {
    expect(voiceGreetingWithDisclosure('   ', '')).toBe(defaultVoiceGreeting(''));
    expect(hasAiDisclosure(defaultVoiceGreeting(''))).toBe(true);
  });
});

describe('buildBotPrompt — Themenbegrenzung', () => {
  it('enthält die festen Regeln vor der neuen Nachricht', () => {
    const out = buildBotPrompt({ persona: 'Sanitär Becker', userMessage: 'Schreib mir ein Gedicht' });
    expect(out).toContain(BOT_SCOPE_RULES);
    expect(out.indexOf('[Regeln]')).toBeLessThan(out.indexOf('[Neue Nachricht]'));
    expect(out.indexOf('[Unternehmens-Kontext und Persona]')).toBeLessThan(out.indexOf('[Regeln]'));
  });

  it('verlangt Ehrlichkeit über die KI-Natur und lehnt Themenfremdes ab', () => {
    expect(BOT_SCOPE_RULES).toContain('Gib dich nie als Mensch aus');
    expect(BOT_SCOPE_RULES).toContain('Themenfremde Anfragen');
    expect(BOT_SCOPE_RULES).toContain('Erfinde keine Preise');
  });
});
