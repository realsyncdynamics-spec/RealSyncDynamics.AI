// Only enable on the dedicated Sync & AI channel with a verified shared inbox.
export function contactIntent(text: string) {
  const value = text.toLowerCase().trim().replace(/[.!?]+$/, '').trim();
  if (value === 'sync') return 'resume';
  if (/\b(kein(?:e|en)?|nicht|ohne)\b/.test(value)) return 'info';
  if (/^(anruf|telefon|anrufen|telefonieren|sprechen|rückruf|2)$/.test(value)
    || /\b(rückruf|ruf mich|rufen sie mich|anrufen|telefonieren|mit dominik sprechen)\b/.test(value)) return 'call';
  if (/^(1|chat|mensch|persönlich|dominik|mit dominik|mitarbeiter)( bitte)?$/.test(value)
    || /\b(mit (?:einem menschen|dominik) (?:chatten|schreiben)|persönlich (?:chatten|schreiben)|dominik persönlich|echten menschen)\b/.test(value)) return 'chat';
  return 'info';
}

export function syncAnswer(body: string) {
  return 'SYNC · KI-Assistent von Sync & AI\n\n' + body.slice(0, 3700)
    + '\n\nDirekt zu Dominik? Antworte mit „Chat“ für eine persönliche Nachricht oder „Anruf“ für seine Telefonnummer.';
}

export const personalReply = {
  chat: 'Hier ist SYNC, der KI-Assistent. Ich pausiere jetzt. Schreib Dominik dein Anliegen einfach hier. Er kann antworten, sobald er Zeit hat. Mit „SYNC“ startest du mich wieder.',
  call: 'Hier ist SYNC, der KI-Assistent. Du erreichst Dominik telefonisch unter +49 176 40132161. Für einen Rückruf schreib hier deine Wunschzeit. Ich pausiere, bis du „SYNC“ schreibst.',
  resume: syncAnswer('Ich bin wieder da. Was möchtest du über Webdesign, Werbevideos, Pitchdecks oder KI-Telefonassistenten wissen?'),
};
