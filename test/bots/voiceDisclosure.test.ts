import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  VOICE_DISCLOSURE_TEXT,
  firstTurnBody,
  gatherTurnBody,
} from '../../supabase/functions/_shared/voice-disclosure';

const ACTION = 'https://example.supabase.co/functions/v1/bot-voice-webhook';
const NOTICE = '<Say language="de-DE">Sie sprechen mit einem KI-Assistenten.</Say>';

describe('KI-Offenlegung: erster Twilio-Schritt', () => {
  it('spricht exakt den festen Hinweis zuerst und außerhalb von Gather', () => {
    expect(VOICE_DISCLOSURE_TEXT).toBe('Sie sprechen mit einem KI-Assistenten.');
    const body = firstTurnBody(ACTION, 'Guten Tag, Muster Bau.');
    expect(body.startsWith(NOTICE + '<Gather')).toBe(true);
    expect(body.slice(body.indexOf('<Gather'), body.indexOf('</Gather>')))
      .toContain('<Say language="de-DE">Guten Tag, Muster Bau.</Say>');
  });

  it.each(['', 'Willkommen beim KI-Service.', 'Guten Tag, Muster Bau.'])(
    'lässt die Begrüßung den festen Hinweis nicht ersetzen (%s)', (greeting) => {
      expect(firstTurnBody(ACTION, greeting).startsWith(NOTICE + '<Gather')).toBe(true);
    },
  );

  it('escapet die konfigurierte Begrüßung und die Action-URL', () => {
    const body = firstTurnBody(`${ACTION}?a=1&b=2`, 'A & B <Team>');
    expect(body).toContain('A &amp; B &lt;Team&gt;');
    expect(body).toContain(`action="${ACTION}?a=1&amp;b=2"`);
  });

  it('fügt den Hinweis in Folgeschritten nicht erneut hinzu', () => {
    const body = gatherTurnBody(ACTION, 'Antwort');
    expect(body.startsWith('<Gather')).toBe(true);
    expect(body).not.toContain(VOICE_DISCLOSURE_TEXT);
  });
});

describe('bot-voice-webhook verdrahtet die feste Offenlegung', () => {
  const src = readFileSync(resolve(__dirname, '../../supabase/functions/bot-voice-webhook/index.ts'), 'utf8');

  it('nutzt firstTurnBody nur für den ersten Telefon-Schritt', () => {
    const block = src.slice(src.indexOf('if (!speech) {'), src.indexOf('// SpeechResult vorhanden'));
    expect(block).toContain('firstTurnBody(actionUrl, greeting)');
    expect(block).not.toContain('speakAndGather(');
  });

  it('liefert im JSON-Testkanal zuerst denselben festen Hinweis', () => {
    const block = src.slice(src.indexOf('if (!message) {'), src.indexOf('const reply = await replyForVoice('));
    expect(block).toContain('reply: `${VOICE_DISCLOSURE_TEXT} ${greeting}`');
    expect(block).toContain('disclosure: VOICE_DISCLOSURE_TEXT');
  });

  it('liest den Wortlaut weder aus der Datenbank noch aus dem Request', () => {
    expect(src).not.toContain('loadVoiceDisclosure');
    expect(src).not.toContain('disclosure_text');
    expect(src).not.toMatch(/params\.get\(['"]disclosure/);
    expect(src).not.toMatch(/body\.disclosure/);
  });
});
