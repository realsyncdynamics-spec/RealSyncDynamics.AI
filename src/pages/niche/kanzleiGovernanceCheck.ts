export const PROFESSIONS = [
  { id: 'law', label: 'Rechtsanwälte', focus: 'Vertragsanalyse, Schriftsatzentwürfe und Recherche: nur freigegebene Werkzeuge und erforderliche Informationen verwenden.' },
  { id: 'tax', label: 'Steuerberater', focus: 'Belege, Steuerunterlagen und Kommunikation: Datenflüsse, Zugriffe und Freigaben nachvollziehbar organisieren.' },
  { id: 'audit', label: 'Wirtschaftsprüfer', focus: 'Prüfungsunterlagen und Arbeitspapiere: den Einsatz von KI dokumentieren und fachliche Ergebnisse prüfen.' },
  { id: 'health', label: 'Ärzte', focus: 'Praxisprozesse und Dokumentationshilfen: besonders sensible Gesundheitsdaten und medizinische Entscheidungen getrennt absichern.' },
  { id: 'notary', label: 'Notare', focus: 'Urkundenentwürfe und vertrauliche Vorgänge: berufsspezifische Anforderungen an Zugriff und Geheimhaltung beachten.' },
] as const;

export const QUESTIONS = [
  { id: 'inventory', title: 'KI-Inventar', question: 'Sind alle eingesetzten KI-Tools, Zwecke und verantwortlichen Personen erfasst?', action: 'KI-Tools, Zwecke und Zuständigkeiten inventarisieren.' },
  { id: 'secrecy', title: 'Verschwiegenheit', question: 'Sind Anbieter und mitwirkende Personen geprüft und erforderliche Verschwiegenheitsverpflichtungen dokumentiert?', action: 'Erforderlichkeit, Verpflichtungen und Unterauftragnehmer fachlich prüfen und dokumentieren.' },
  { id: 'contract', title: 'Verträge und Datenschutz', question: 'Sind Rechtsgrundlage, gegebenenfalls AVV, Datenflüsse und Speicher-/Löschfristen geprüft?', action: 'Verträge, Datenschutz und Datenverarbeitung für jedes Tool prüfen.' },
  { id: 'provider', title: 'Modellverarbeitung', question: 'Sind Trainingsnutzung, Aufbewahrung, Verarbeitungsorte und mögliche Fallbacks für die konkrete API verbindlich geprüft?', action: 'Anbietereinstellungen, Trainingsausschluss und Speicher-/Residenzbedingungen belegen.' },
  { id: 'access', title: 'Zugriff und Freigaben', question: 'Sind minimal erforderliche Zugriffe, fallbezogene Trennung, menschliche Prüfung und Sperren bei Fehlern eingerichtet und getestet?', action: 'Zugriffsgrenzen, Fallbezug, menschliche Freigabe und sichere Fehlerpfade testen.' },
  { id: 'evidence', title: 'Prüfpfad', question: 'Lassen sich KI-Aktivitäten und Entscheidungen nachvollziehen, ohne unnötige Geheimnisse mit zu protokollieren?', action: 'Datensparsamen Prüfpfad und exportierbare Nachweise einrichten.' },
  { id: 'literacy', title: 'KI-Kompetenz', question: 'Wird die Entwicklung der KI-Kompetenz des Teams unterstützt und werden Maßnahmen dokumentiert?', action: 'Maßnahmen zur KI-Kompetenz planen, umsetzen und dokumentieren.' },
] as const;

export type Answer = 'yes' | 'no' | 'unknown';
export type Answers = Partial<Record<(typeof QUESTIONS)[number]['id'], Answer>>;
export const ANSWER_LABELS: Record<Answer, string> = { yes: 'Dokumentiert', no: 'Nicht umgesetzt', unknown: 'Unklar' };

export function summarize(answers: Answers) {
  const answered = QUESTIONS.filter((q) => answers[q.id] !== undefined).length;
  const documented = QUESTIONS.filter((q) => answers[q.id] === 'yes').length;
  const open = QUESTIONS.filter((q) => answers[q.id] !== 'yes');
  return { answered, documented, open, complete: answered === QUESTIONS.length };
}

export function buildChecklist(answers: Answers, profession: string) {
  const result = summarize(answers);
  return [
    'RealSync Dynamics AI — § 203-Orientierungscheck',
    'Berufsgruppe: ' + profession,
    'Selbstauskunft: ' + result.documented + ' von ' + QUESTIONS.length + ' Punkten als dokumentiert angegeben.',
    'Kein Rechtsgutachten, kein technischer Audit und keine Freigabe für vertrauliche Daten.',
    '',
    ...QUESTIONS.map((q) => q.title + ': ' + (answers[q.id] ? ANSWER_LABELS[answers[q.id]!] : 'Nicht beantwortet')),
    '',
    'Offene Maßnahmen:',
    ...result.open.map((q) => '- ' + q.action),
  ].join('\n');
}
