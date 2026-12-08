/**
 * Drei Kundenpfade vor dem bestehenden Builder.
 * Die Ziele sind vorhandene Routen. Kein neues Programm, kein Tarif.
 */

export type CustomerPath = 'website' | 'modernize' | 'application';

export interface PathChoice {
  id: CustomerPath;
  title: string;
  audience: string;
  href: string;
  /** Was heute nicht behauptet werden darf. */
  limit: string;
}

export const PATH_CHOICES: readonly PathChoice[] = [
  {
    id: 'website',
    title: 'Ich benötige eine Webseite',
    audience: 'Unternehmenswebsite, Landingpage oder ein einfacher Internetauftritt.',
    href: '/build?kind=landing',
    limit: 'Es entsteht ein Entwurf im bestehenden Studio. Eine öffentliche Adresse ist noch nicht freigegeben.',
  },
  {
    id: 'modernize',
    title: 'Ich möchte meine bestehende Anwendung modernisieren',
    audience: 'Neues Frontend für ein vorhandenes Backend, eine Datenbank oder eine Schnittstelle.',
    href: '/app/siteos/modernize',
    limit: 'Enterprise+ · frontend.modernization. Ohne diesen Tarif sperrt der bestehende Wizard. Der Tarif wird hier nicht geändert.',
  },
  {
    id: 'application',
    title: 'Ich möchte eine vollständige Anwendung entwickeln',
    audience: 'Frontend, Backend, Daten und Geschäftslogik neu. Nichts davon ist schon vorhanden.',
    href: '/build?kind=web_app',
    limit: 'Öffnet den Code-Builder. Speichern als Projekt und Veröffentlichen sind nicht freigegeben.',
  },
];

export interface PathRecommendation {
  path: CustomerPath | null;
  reason: string;
}

const MIN_BRIEF = 12;

function has(text: string, pattern: RegExp): boolean {
  return pattern.test(text);
}

/**
 * Empfehlung aus dem Freitext. Der Kunde muss sie bestätigen.
 * Kein Modellaufruf und keine Behauptung, der Weg sei schon live.
 */
export function recommendPath(raw: string): PathRecommendation {
  const text = raw.trim().toLowerCase();
  if (text.length < MIN_BRIEF) {
    return { path: null, reason: 'Bitte beschreiben Sie das Vorhaben in einem Satz.' };
  }

  const existingSystem = has(text, /modernis|frontend erneuern|oberfläche erneuern|oberflaeche erneuern/)
    || (has(text, /bestehend|vorhanden|legacy|anbinden|beibehalten/)
      && has(text, /backend|api|datenbank|schnittstelle|anwendung|system/));
  if (existingSystem) {
    return {
      path: 'modernize',
      reason: 'Das beschreibt eine vorhandene Anwendung. Dafür gibt es den Modernisierungs-Weg, keinen Neubau des Backends.',
    };
  }

  const application = has(
    text,
    /benutzerkonto|benutzerkonten|anmeldung|\blogin\b|\bsaas\b|zahlung|bezahl|datenbank|geschäftslogik|geschaeftslogik|full-stack|fullstack|vollständige anwendung|vollstaendige anwendung/,
  );
  if (application) {
    return {
      path: 'application',
      reason: 'Konten, Daten oder Zahlungen sprechen für eine Anwendung. Speichern und Veröffentlichen sind dabei nicht freigegeben.',
    };
  }

  if (has(text, /webseite|website|landingpage|landing page|visitenkarte|internetauftritt|homepage|firmenauftritt/)) {
    return { path: 'website', reason: 'Das klingt nach einer Website oder Landingpage.' };
  }

  return { path: null, reason: 'Daraus lässt sich kein Weg sicher ableiten. Bitte wählen Sie selbst.' };
}

export function pathChoice(id: CustomerPath): PathChoice {
  const found = PATH_CHOICES.find((choice) => choice.id === id);
  if (!found) throw new Error(`unknown path ${id}`);
  return found;
}
