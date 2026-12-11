// Fester erster Satz für den Twilio-Telefonpfad und den JSON-Testkanal.
// Weder Bot-Konfiguration noch Request-Daten dürfen ihn ersetzen.
// Die Ansage steht außerhalb von <Gather>, die Begrüßung danach darin.
export const VOICE_DISCLOSURE_TEXT = 'Sie sprechen mit einem KI-Assistenten.';

export function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** TwiML für Begrüßung oder Folgeschritt, jeweils mit Spracheingabe. */
export function gatherTurnBody(actionUrl: string, text: string): string {
  return (
    `<Gather input="speech" language="de-DE" speechTimeout="auto" timeout="5" method="POST" action="${xmlEscape(actionUrl)}">` +
    `<Say language="de-DE">${xmlEscape(text)}</Say>` +
    `</Gather>` +
    `<Say language="de-DE">Ich habe nichts gehört. Auf Wiederhören.</Say>` +
    `<Hangup/>`
  );
}

/** Erster Gesprächsschritt: Offenlegung, dann Begrüßung. Offenlegung ist Pflicht. */
export function firstTurnBody(actionUrl: string, greeting: string): string {
  return `<Say language="de-DE">${VOICE_DISCLOSURE_TEXT}</Say>` + gatherTurnBody(actionUrl, greeting);
}
