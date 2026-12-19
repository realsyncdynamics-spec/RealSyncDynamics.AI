/**
 * Öffentlicher, cookiefreier Edge-Endpunkt für das einbettbare Live-Avatar-Widget
 * (`/live-avatar.js` und `/sdk/live-avatar.js`).
 *
 * - Ausschliesslich lesend (`GET` / `OPTIONS`), kein Set-Cookie, kein Tracking.
 * - Nutzt dieselben kuratierten Fakten (`curatedFacts`) und Preisgrenzen
 *   (`answerCompanyQuestion`) wie `/api/company-voice` — keine erfundenen Angaben.
 * - Ordnet bestätigten Themenbereichen die vorproduzierten 22,05-kHz-Neural-HD-
 *   Sprachclips unter `/live-avatar/*.wav` zu (0 € Laufzeit-Inferenzkosten am Edge).
 */
import { answerCompanyQuestion, normalizeQuestion } from '../company-voice/answer';
import { takeRateLimit } from '../company-voice/endpoint';
import { curatedFacts } from '../company-voice/facts';
import { CONTACT_PATH } from '../company-voice/types';

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'Content-Type',
  'cross-origin-resource-policy': 'cross-origin',
};

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

function sanitizeId(raw: string | null, fallback: string): string {
  const trimmed = (raw ?? '').trim();
  return SAFE_ID_RE.test(trimmed) ? trimmed : fallback;
}

function jsonCors(status: number, body: unknown, cacheControl = 'no-store'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheControl,
    },
  });
}

function clientKey(request: Request): string {
  return (request.headers.get('cf-connecting-ip') ?? 'local').slice(0, 64);
}

function selectNeuralAudioClip(origin: string, normQ: string, usedFactIds: readonly string[]): string {
  if (
    /\b(termin|anfrage|rueckruf|kontakt|beratung|formular)\b/.test(normQ)
  ) {
    return `${origin}/live-avatar/contact.wav`;
  }
  if (
    usedFactIds.includes('company.founder') ||
    usedFactIds.includes('company.seat') ||
    usedFactIds.includes('company.legalForm')
  ) {
    return `${origin}/live-avatar/founder.wav`;
  }
  if (
    usedFactIds.includes('product.summary') ||
    usedFactIds.includes('service.webdesign')
  ) {
    return `${origin}/live-avatar/services.wav`;
  }
  return '';
}

export async function handleLiveAvatarRequest(
  request: Request,
  deps?: {
    now?: () => number;
    store?: Map<string, number[]>;
  },
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...CORS_HEADERS, 'cache-control': 'public, max-age=86400' },
    });
  }
  if (method !== 'GET') {
    return jsonCors(405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'use GET' } });
  }

  const now = deps?.now?.() ?? Date.now();
  if (!takeRateLimit(`live-av:${clientKey(request)}`, now, deps?.store, 30, 60_000)) {
    return jsonCors(429, { ok: false, error: { code: 'RATE_LIMIT', message: 'Zu viele Anfragen. Bitte kurz warten.' } });
  }

  const url = new URL(request.url);
  const origin = url.origin;
  const action = (url.searchParams.get('action') ?? 'config').toLowerCase();
  const projectId = sanitizeId(url.searchParams.get('project'), 'prj_default');
  const tenantId = sanitizeId(url.searchParams.get('tenant'), 'realsync_main');

  if (action === 'config') {
    return jsonCors(
      200,
      {
        ok: true,
        project_id: projectId,
        tenant_id: tenantId,
        title: 'RealSync Dynamics AI',
        subtitle: 'Digitaler Mitarbeiter · Natürliche Stimme',
        greeting:
          'Hallo und herzlich willkommen! Ich bin Ihr digitaler Mitarbeiter von RealSync Dynamics AI. Wie darf ich Ihnen heute weiterhelfen?',
        greeting_audio_url: `${origin}/live-avatar/greeting.wav`,
        avatar_url: `${origin}/live-avatar/founder-avatar.jpg`,
        contact_url: `${origin}${CONTACT_PATH}`,
        ai_disclosure: 'KI-Assistent gemäß Art. 50 EU AI Act · Kein menschlicher Gesprächspartner',
        quick_questions: [
          'Welche Leistungen bieten Sie an?',
          'Wer steht hinter dem Unternehmen?',
          'Wie kann ich einen Termin oder Rückruf anfragen?',
        ],
      },
      'public, max-age=60, s-maxage=300',
    );
  }

  if (action === 'ask') {
    const question = (url.searchParams.get('q') ?? '').trim().slice(0, 400);
    if (!question) {
      return jsonCors(400, { ok: false, error: { code: 'EMPTY_QUESTION', message: 'Bitte eine Frage eingeben.' } });
    }

    const normQ = normalizeQuestion(question);

    if (/\b(termin|rueckruf|anfrage|kontaktformular)\b/.test(normQ)) {
      return jsonCors(200, {
        ok: true,
        covered: true,
        answer:
          'Sehr gerne! Wechseln Sie oben kurz auf „Termin / Anfrage“ oder nutzen Sie direkt unser Kontaktformular – wir melden uns persönlich bei Ihnen zurück.',
        sources: ['contact.form'],
        audio_url: `${origin}/live-avatar/contact.wav`,
        link: { href: `${origin}${CONTACT_PATH}`, label: 'Kontaktformular öffnen' },
      });
    }

    if (/\b(hallo|guten tag|servus|moin|begruessung)\b/.test(normQ)) {
      return jsonCors(200, {
        ok: true,
        covered: true,
        answer:
          'Hallo und herzlich willkommen! Ich beantworte Ihnen gerne Fragen zu unseren Leistungen, zum Unternehmen oder zum Ablauf einer Anfrage.',
        sources: ['widget.greeting'],
        audio_url: `${origin}/live-avatar/greeting.wav`,
      });
    }

    const facts = curatedFacts();
    const qMapped = /\b(wer steht|unternehmen|inhaber|gruender)\b/.test(normQ)
      ? 'Wer ist der Gründer und wo ist der Sitz?'
      : /\b(welche leistungen|angebot|was bietet)\b/.test(normQ)
        ? 'Was macht die RealSync Plattform?'
        : question;

    const ans = answerCompanyQuestion(qMapped, facts);
    let fullText = ans.text;
    const usedIds = [...ans.usedFactIds];

    if (usedIds.includes('company.founder') && !usedIds.includes('company.seat')) {
      const seatFact = facts.find((f) => f.id === 'company.seat');
      if (seatFact) {
        fullText = `${fullText} ${seatFact.text}`;
        usedIds.push('company.seat');
      }
    }

    const audioUrl = selectNeuralAudioClip(origin, normQ, usedIds);
    const link = ans.link
      ? {
          href: ans.link.href.startsWith('http') ? ans.link.href : `${origin}${ans.link.href}`,
          label: ans.link.label,
        }
      : undefined;

    return jsonCors(200, {
      ok: true,
      covered: ans.covered,
      answer: fullText,
      sources: usedIds,
      audio_url: audioUrl,
      link,
    });
  }

  return jsonCors(400, { ok: false, error: { code: 'UNKNOWN_ACTION', message: 'Nutze action=config oder action=ask' } });
}
