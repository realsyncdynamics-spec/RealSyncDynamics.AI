/**
 * RealSync Gov OS — Demo-Katalog für die öffentliche Verwaltung.
 *
 * Fiktive, aber fachlich plausible Daten einer Landesbehörde (Thüringen).
 * Keine echten Bürgerdaten. Status-Werte sind Laufzeit-Startwerte;
 * die Automatisierungs-Engine mutiert sie im GovOsContext.
 */

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'ok';
export type RunStatus = 'running' | 'waiting' | 'idle' | 'failed' | 'done';
export type CaseStatus = 'eingang' | 'pruefung' | 'mitzeichnung' | 'bescheid' | 'archiv';

export interface GovApp {
  id: string;
  path: string;
  label: string;
  short: string;
  group: 'lage' | 'lauf' | 'pflicht' | 'ressource';
  description: string;
}

export const TENANT = {
  name: 'Thüringer Landesverwaltung',
  unit: 'Innenministerium · Referat Digitale Souveränität',
  code: 'THL-IM-DS',
  classification: 'VS-NfD',
  residency: 'EU-DE · Frankfurt',
  classificationFull: 'VS — Nur für den Dienstgebrauch',
  operator: 'RealSync Gov OS',
  version: '1.0',
} as const;

export const GOV_APPS: GovApp[] = [
  { id: 'lagebild', path: '/gov/os', label: 'Lagebild', short: 'Lage', group: 'lage', description: 'Lagezentrum der Behörde — Fristen, Automationen, Vorgänge.' },
  { id: 'automatisierung', path: '/gov/os/automatisierung', label: 'Automatisierung', short: 'Auto', group: 'lauf', description: 'Prozessfabrik: OZG, NIS2, DSGVO, Aktenlauf, Haushalt.' },
  { id: 'vorgaenge', path: '/gov/os/vorgaenge', label: 'Vorgänge', short: 'Vorg.', group: 'lauf', description: 'Elektronische Akte, Mitzeichnung, Fristen, Zuständigkeit.' },
  { id: 'buergerdienste', path: '/gov/os/buergerdienste', label: 'Bürgerdienste', short: 'OZG', group: 'lauf', description: 'OZG-Leistungen, Anträge, BundID, Bescheidversand.' },
  { id: 'compliance', path: '/gov/os/compliance', label: 'Compliance', short: 'Pfl.', group: 'pflicht', description: 'DSGVO, NIS2, EU AI Act, BSI IT-Grundschutz, BITV.' },
  { id: 'pruefpfad', path: '/gov/os/pruefpfad', label: 'Prüfpfad', short: 'Pfad', group: 'pflicht', description: 'Hash-Kette, Evidence, Export an Aufsicht.' },
  { id: 'ki-register', path: '/gov/os/ki-register', label: 'KI-Register', short: 'KI', group: 'pflicht', description: 'AI-Act-Register, Risikoklasse, Human Oversight.' },
  { id: 'krisenstab', path: '/gov/os/krisenstab', label: 'Krisenstab', short: 'Krise', group: 'lage', description: 'NIS2-Meldeketten, Lage, Alarmstufen.' },
  { id: 'beschaffung', path: '/gov/os/beschaffung', label: 'Beschaffung', short: 'VgV', group: 'ressource', description: 'UVgO / VgV, EVB-IT, Zuschlag, Vergabevermerk.' },
  { id: 'haushalt', path: '/gov/os/haushalt', label: 'Haushalt', short: 'HH', group: 'ressource', description: 'Titel, Bindung, Freigabe, Mittelabfluss.' },
  { id: 'identitaet', path: '/gov/os/identitaet', label: 'Identität', short: 'eID', group: 'pflicht', description: 'BundID, eIDAS, Dienstausweis, Rollen.' },
  { id: 'interop', path: '/gov/os/interop', label: 'Interoperabilität', short: 'XÖV', group: 'lauf', description: 'XÖV, FITKO, DVDV, OZG-Hub.' },
  { id: 'agenten', path: '/gov/os/agenten', label: 'Agenten', short: 'Agt.', group: 'lauf', description: 'Kontrollierte Agenten mit Freigabe-Gate.' },
  { id: 'dokumente', path: '/gov/os/dokumente', label: 'Dokumente', short: 'Dok.', group: 'ressource', description: 'Vorlagen, Bescheide, TOM, VVT, AVV.' },
  { id: 'einstellungen', path: '/gov/os/einstellungen', label: 'Einstellungen', short: 'Cfg', group: 'ressource', description: 'Residenz, MFA, Klassifizierung, Mandant.' },
];

export const NAV_GROUPS: { id: GovApp['group']; label: string }[] = [
  { id: 'lage', label: 'Lage' },
  { id: 'lauf', label: 'Lauf' },
  { id: 'pflicht', label: 'Pflicht' },
  { id: 'ressource', label: 'Ressource' },
];

export interface AutomationDef {
  id: string;
  name: string;
  law: string;
  domain: string;
  status: RunStatus;
  sla: string;
  owner: string;
  steps: string[];
  currentStep: number;
  runsToday: number;
  humanGate: boolean;
  description: string;
}

export const AUTOMATIONS: AutomationDef[] = [
  {
    id: 'nis2-24h',
    name: 'NIS2-Frühwarnung',
    law: 'NIS2 Art. 23 · 24 h',
    domain: 'Krisenstab',
    status: 'waiting',
    sla: '24 h',
    owner: 'CISO',
    steps: ['Erkennen', 'Klassifizieren', 'Meldung vorbereiten', 'Human Gate', 'An BSI senden', 'Prüfpfad'],
    currentStep: 3,
    runsToday: 1,
    humanGate: true,
    description: 'Sicherheitsvorfall erkennt, klassifiziert und legt die 24-Stunden-Meldung an das BSI vor. Versand nur nach menschlicher Freigabe.',
  },
  {
    id: 'dsr-art15',
    name: 'Betroffenenanfrage Art. 15',
    law: 'DSGVO Art. 15 · 30 Tage',
    domain: 'Datenschutz',
    status: 'running',
    sla: '30 d',
    owner: 'DSB',
    steps: ['Eingang', 'Identität prüfen', 'Daten zusammenführen', 'Schwärzung', 'Bescheid', 'Zustellung'],
    currentStep: 2,
    runsToday: 14,
    humanGate: true,
    description: 'Auskunftsersuchen aus BundID oder Posteingang. Identität über eIDAS, Daten aus Fachverfahren, Versand mit Prüfpfad.',
  },
  {
    id: 'ozg-wohngeld',
    name: 'OZG Wohngeld-Antrag',
    law: 'OZG · WoGG',
    domain: 'Bürgerdienste',
    status: 'running',
    sla: '6 Wo',
    owner: 'Abt. Soziales',
    steps: ['Antrag', 'Vollständigkeit', 'Einkommensprüfung', 'Mitzeichnung', 'Bescheid', 'Auszahlung'],
    currentStep: 1,
    runsToday: 86,
    humanGate: true,
    description: 'Online-Antrag mit BundID, Vorprüfung durch Agent, Entscheidung und Bescheid nur durch Sachbearbeitung.',
  },
  {
    id: 'aktenlauf',
    name: 'Elektronischer Aktenlauf',
    law: 'ThürVwVfG · eAkte',
    domain: 'Vorgänge',
    status: 'running',
    sla: '5 d',
    owner: 'Registratur',
    steps: ['Eingang', 'Zuständigkeit', 'Verfügung', 'Mitzeichnung', 'Schlusszeichnung', 'Ablage'],
    currentStep: 3,
    runsToday: 41,
    humanGate: true,
    description: 'Verfügungsketten mit Zeichnungsstufen. Kein Schritt ohne Rollenprüfung. Jede Zeichnung landet im Prüfpfad.',
  },
  {
    id: 'hh-freigabe',
    name: 'Haushaltsfreigabe',
    law: 'LHO · § 34',
    domain: 'Haushalt',
    status: 'idle',
    sla: '10 d',
    owner: 'HKR',
    steps: ['Antrag', 'Titelprüfung', 'Mittelbindung', 'Anordnungsbefugnis', 'Freigabe', 'Buchung'],
    currentStep: 0,
    runsToday: 7,
    humanGate: true,
    description: 'Mittelbindung und Anordnung nur mit Anordnungsbefugnis. Automatische Sperre bei überschrittenem Titel.',
  },
  {
    id: 'uvgo-vergabe',
    name: 'UVgO-Vergabe unter Schwelle',
    law: 'UVgO · EVB-IT',
    domain: 'Beschaffung',
    status: 'waiting',
    sla: '21 d',
    owner: 'Vergabestelle',
    steps: ['Bedarf', 'Schwellenwert', 'Bekanntmachung', 'Wertung', 'Zuschlag', 'Vergabevermerk'],
    currentStep: 4,
    runsToday: 3,
    humanGate: true,
    description: 'Unterschwellenvergabe mit automatischer Schwellenprüfung, Wertungsmatrix und revisionssicherem Vermerk.',
  },
  {
    id: 'ai-act-class',
    name: 'AI-Act-Klassifizierung',
    law: 'EU AI Act Art. 6 · Annex III',
    domain: 'KI-Register',
    status: 'running',
    sla: '14 d',
    owner: 'KI-Beauftragte',
    steps: ['Inventar', 'Annex-III-Check', 'Hochrisiko-Gate', 'Dokumentation', 'Freigabe', 'Register'],
    currentStep: 2,
    runsToday: 4,
    humanGate: true,
    description: 'Jedes neue KI-System wird gegen Annex III geprüft. Behörden-Entscheidungen gelten als Hochrisiko bis zur Entlastung.',
  },
  {
    id: 'bitv-scan',
    name: 'BITV-/BFSG-Scan',
    law: 'BITV 2.0 · BFSG',
    domain: 'Compliance',
    status: 'idle',
    sla: '7 d',
    owner: 'Barrierefreiheit',
    steps: ['Crawl', 'WCAG-Prüfung', 'PDF-Check', 'Leichte Sprache', 'Bericht', 'Nachbesserung'],
    currentStep: 0,
    runsToday: 2,
    humanGate: false,
    description: 'Nachtlauf über OZG-Leistungen und Bescheid-PDFs. Findings gehen als Vorgang an die Fachstelle.',
  },
  {
    id: 'eidas-ident',
    name: 'eIDAS-Identitätsprüfung',
    law: 'eIDAS · BundID',
    domain: 'Identität',
    status: 'running',
    sla: '2 min',
    owner: 'IAM',
    steps: ['Antrag', 'BundID', 'LoA prüfen', 'Rollenmapping', 'Sitzung', 'Protokoll'],
    currentStep: 2,
    runsToday: 312,
    humanGate: false,
    description: 'Hoch-vertrauenswürdige Identifizierung für OZG-Leistungen. Substantial/High nach eIDAS, mit Sitzungsprotokoll.',
  },
  {
    id: 'xoev-versand',
    name: 'XÖV-Nachrichtenaustausch',
    law: 'FITKO · DVDV',
    domain: 'Interoperabilität',
    status: 'running',
    sla: '15 min',
    owner: 'IT-Steuerung',
    steps: ['Schema', 'Validierung', 'DVDV-Lookup', 'Versand', 'Quittung', 'Archiv'],
    currentStep: 3,
    runsToday: 128,
    humanGate: false,
    description: 'Fachnachrichten nach XÖV-Schema, Adressauflösung über DVDV, Quittung in die eAkte.',
  },
  {
    id: 'evidence-export',
    name: 'Aufsichts-Export',
    law: 'DSGVO Art. 31 · NIS2',
    domain: 'Prüfpfad',
    status: 'idle',
    sla: '48 h',
    owner: 'DSB',
    steps: ['Scope', 'Hash-Kette', 'Bundle', 'Signatur', 'Übergabe', 'Empfang'],
    currentStep: 0,
    runsToday: 0,
    humanGate: true,
    description: 'Signiertes Evidence-Bundle für TLfDI oder BSI. Kein Export ohne DSB-Freigabe.',
  },
  {
    id: 'krisen-alarm',
    name: 'Krisenstab-Alarmkette',
    law: 'KatSG · BSI-Lage',
    domain: 'Krisenstab',
    status: 'idle',
    sla: '15 min',
    owner: 'Lagezentrum',
    steps: ['Auslöser', 'Stufe', 'Erreichbarkeit', 'Lagebild', 'Anweisung', 'Nachbereitung'],
    currentStep: 0,
    runsToday: 0,
    humanGate: true,
    description: 'Alarmiert den Krisenstab nach Stufe. Erreichbarkeitsprüfung, Lagebild-Update, Anweisung mit Prüfpfad.',
  },
];

export interface GovCase {
  id: string;
  title: string;
  service: string;
  status: CaseStatus;
  owner: string;
  due: string;
  citizen: string;
  automation: string;
}

export const CASES: GovCase[] = [
  { id: 'VG-2026-18421', title: 'Wohngeld — Haushalt 3 Personen', service: 'Wohngeld', status: 'pruefung', owner: 'S. Keller', due: '24.09.2026', citizen: 'BundID · LoA high', automation: 'ozg-wohngeld' },
  { id: 'VG-2026-18408', title: 'Auskunft nach Art. 15 DSGVO', service: 'DSR', status: 'mitzeichnung', owner: 'DSB', due: '18.09.2026', citizen: 'eIDAS substantial', automation: 'dsr-art15' },
  { id: 'VG-2026-18390', title: 'Führerschein-Umtausch', service: 'Fahrerlaubnis', status: 'bescheid', owner: 'K. Bode', due: '12.09.2026', citizen: 'BundID', automation: 'aktenlauf' },
  { id: 'VG-2026-18371', title: 'NIS2-Vorfall #4 — Phishing', service: 'NIS2', status: 'eingang', owner: 'CISO', due: '11.09.2026 18:00', citizen: 'intern', automation: 'nis2-24h' },
  { id: 'VG-2026-18355', title: 'Vergabe Cloud-Arbeitsplatz', service: 'UVgO', status: 'mitzeichnung', owner: 'Vergabe', due: '30.09.2026', citizen: '—', automation: 'uvgo-vergabe' },
  { id: 'VG-2026-18340', title: 'Elterngeld — Folgeantrag', service: 'Elterngeld', status: 'eingang', owner: 'M. Roth', due: '02.10.2026', citizen: 'BundID', automation: 'aktenlauf' },
  { id: 'VG-2026-18312', title: 'BAföG — Leistungsänderung', service: 'BAföG', status: 'pruefung', owner: 'Amt f. Ausbildungsförderung', due: '28.09.2026', citizen: 'BundID', automation: 'ozg-wohngeld' },
  { id: 'VG-2026-18288', title: 'KI-System Bürgerchat — Klassifizierung', service: 'AI Act', status: 'pruefung', owner: 'KI-Beauftragte', due: '20.09.2026', citizen: '—', automation: 'ai-act-class' },
];

export interface CitizenService {
  id: string;
  name: string;
  ozg: string;
  channel: string;
  sla: string;
  open: number;
  done30d: number;
  bitv: 'ok' | 'gap';
}

export const CITIZEN_SERVICES: CitizenService[] = [
  { id: 'wohngeld', name: 'Wohngeld', ozg: 'OZG-LE 105', channel: 'BundID + Online', sla: '6 Wochen', open: 214, done30d: 391, bitv: 'ok' },
  { id: 'elterngeld', name: 'Elterngeld', ozg: 'OZG-LE 112', channel: 'BundID + Online', sla: '4 Wochen', open: 88, done30d: 142, bitv: 'ok' },
  { id: 'bafoeg', name: 'BAföG', ozg: 'OZG-LE 118', channel: 'BundID + PDF', sla: '8 Wochen', open: 67, done30d: 73, bitv: 'gap' },
  { id: 'fahrerlaubnis', name: 'Fahrerlaubnis', ozg: 'OZG-LE 041', channel: 'Behördengang + Online', sla: '3 Wochen', open: 41, done30d: 119, bitv: 'ok' },
  { id: 'melderegister', name: 'Meldebescheinigung', ozg: 'OZG-LE 001', channel: 'BundID', sla: '1 Tag', open: 12, done30d: 804, bitv: 'ok' },
  { id: 'gewerbe', name: 'Gewerbeanzeige', ozg: 'OZG-LE 022', channel: 'ELSTER + Online', sla: '3 Tage', open: 19, done30d: 56, bitv: 'ok' },
];

export interface Framework {
  id: string;
  name: string;
  coverage: number;
  open: number;
  next: string;
}

export const FRAMEWORKS: Framework[] = [
  { id: 'gdpr', name: 'DSGVO', coverage: 86, open: 7, next: 'VVT-Aktualisierung Q3' },
  { id: 'nis2', name: 'NIS2', coverage: 71, open: 4, next: '24h-Meldungstest 12.09.' },
  { id: 'ai-act', name: 'EU AI Act', coverage: 64, open: 5, next: 'Hochrisiko-Dossier Bürgerchat' },
  { id: 'grundschutz', name: 'BSI IT-Grundschutz', coverage: 78, open: 11, next: 'Baustein SYS.1.6' },
  { id: 'bitv', name: 'BITV 2.0 / BFSG', coverage: 81, open: 3, next: 'PDF-Bescheide Leichte Sprache' },
  { id: 'ozg', name: 'OZG / EFRE', coverage: 69, open: 6, next: 'Leistung 118 online' },
];

export interface EvidenceRow {
  id: string;
  title: string;
  hash: string;
  at: string;
  source: string;
  frameworks: string[];
}

export const EVIDENCE: EvidenceRow[] = [
  { id: 'EV-8841', title: 'NIS2-Klassifikation Vorfall #4', hash: 'sha256:7c91…a2e4', at: '10.09.2026 14:22', source: 'nis2-24h', frameworks: ['NIS2', 'IT-Grundschutz'] },
  { id: 'EV-8837', title: 'Art.-15-Auskunft VG-18408', hash: 'sha256:1b0e…77c1', at: '10.09.2026 11:04', source: 'dsr-art15', frameworks: ['DSGVO'] },
  { id: 'EV-8829', title: 'Wohngeld-Bescheid VG-18421', hash: 'sha256:a91d…04b8', at: '10.09.2026 09:41', source: 'ozg-wohngeld', frameworks: ['OZG', 'DSGVO'] },
  { id: 'EV-8812', title: 'AI-Act Annex-III Bürgerchat', hash: 'sha256:55e2…c90a', at: '09.09.2026 16:18', source: 'ai-act-class', frameworks: ['EU AI Act'] },
  { id: 'EV-8790', title: 'XÖV-Quittung DVDV 4412', hash: 'sha256:0c77…19af', at: '09.09.2026 08:02', source: 'xoev-versand', frameworks: ['FITKO'] },
  { id: 'EV-8764', title: 'BITV-Nachtlauf ozg.thueringen.de', hash: 'sha256:d3aa…81f0', at: '09.09.2026 03:14', source: 'bitv-scan', frameworks: ['BITV', 'BFSG'] },
];

export interface AiSystem {
  id: string;
  name: string;
  purpose: string;
  risk: 'unannehmbar' | 'hoch' | 'begrenzt' | 'minimal';
  oversight: string;
  residency: string;
  status: string;
}

export const AI_SYSTEMS: AiSystem[] = [
  { id: 'KI-014', name: 'Bürgerchat Antrags-Voranalyse', purpose: 'Vollständigkeitsprüfung von OZG-Anträgen', risk: 'hoch', oversight: 'Sachbearbeitung entscheidet', residency: 'EU-lokal · Ollama', status: 'in Bewertung' },
  { id: 'KI-011', name: 'Aktenklassifikation', purpose: 'Sachgebietsvorschlag für Eingangspost', risk: 'hoch', oversight: 'Registratur bestätigt', residency: 'EU-lokal · Ollama', status: 'freigegeben' },
  { id: 'KI-008', name: 'Leichte-Sprache-Umschreibung', purpose: 'Bescheide in Leichte Sprache', risk: 'begrenzt', oversight: 'Fachstelle Barrierefreiheit', residency: 'EU-lokal', status: 'freigegeben' },
  { id: 'KI-004', name: 'Vergabe-Wertungshilfe', purpose: 'K.O.-Kriterien vorprüfen', risk: 'hoch', oversight: 'Vergabestelle', residency: 'EU-DE', status: 'gesperrt' },
];

export interface CrisisItem {
  id: string;
  title: string;
  level: 'grün' | 'gelb' | 'orange' | 'rot';
  eta: string;
  owner: string;
}

export const CRISIS: CrisisItem[] = [
  { id: 'KR-04', title: 'Phishing-Welle auf Dienstkonten', level: 'orange', eta: 'NIS2 24h bis 11.09. 18:00', owner: 'CISO' },
  { id: 'KR-03', title: 'OZG-Hub Latenz > 2 s', level: 'gelb', eta: 'FITKO-Ticket offen', owner: 'IT-Steuerung' },
  { id: 'KR-02', title: 'Hochwasser-Lage Ostthüringen', level: 'gelb', eta: 'Lage 06:00 nächster Bericht', owner: 'Katastrophenschutz' },
  { id: 'KR-01', title: 'Routinebetrieb', level: 'grün', eta: '—', owner: 'Lagezentrum' },
];

export interface Procurement {
  id: string;
  title: string;
  procedure: string;
  value: string;
  status: string;
  due: string;
}

export const PROCUREMENTS: Procurement[] = [
  { id: 'VGABE-26-118', title: 'Souveräne Cloud-Arbeitsplätze', procedure: 'UVgO Beschränkte Ausschreibung', value: '184.000 €', status: 'Wertung', due: '30.09.2026' },
  { id: 'VGABE-26-109', title: 'EVB-IT Cloud Ollama-Cluster', procedure: 'VgV Verhandlung', value: '410.000 €', status: 'Bekanntmachung', due: '18.10.2026' },
  { id: 'VGABE-26-094', title: 'BITV-Audit Dienstleister', procedure: 'UVgO Direktauftrag', value: '18.400 €', status: 'Zuschlag', due: '12.09.2026' },
];

export interface BudgetLine {
  id: string;
  title: string;
  planned: string;
  bound: string;
  spent: string;
  rest: string;
  status: Severity;
}

export const BUDGET: BudgetLine[] = [
  { id: '53301', title: 'Digitale Verwaltung · Betrieb', planned: '2,40 Mio €', bound: '1,12 Mio €', spent: '0,84 Mio €', rest: '0,44 Mio €', status: 'ok' },
  { id: '53304', title: 'OZG-Leistungen · Umsetzung', planned: '1,10 Mio €', bound: '0,91 Mio €', spent: '0,40 Mio €', rest: '0,19 Mio €', status: 'medium' },
  { id: '81201', title: 'KI-Souveränität · Hardware', planned: '0,62 Mio €', bound: '0,58 Mio €', spent: '0,21 Mio €', rest: '0,04 Mio €', status: 'high' },
  { id: '54701', title: 'Barrierefreiheit · BFSG', planned: '0,18 Mio €', bound: '0,07 Mio €', spent: '0,05 Mio €', rest: '0,06 Mio €', status: 'ok' },
];

export interface IdentityRow {
  id: string;
  subject: string;
  loa: string;
  role: string;
  mfa: boolean;
  last: string;
}

export const IDENTITIES: IdentityRow[] = [
  { id: 'IAM-2001', subject: 'S. Keller · Sachbearbeitung Soziales', loa: 'eIDAS high', role: 'Sachbearbeiterin', mfa: true, last: '10.09. 14:11' },
  { id: 'IAM-1988', subject: 'DSB Landesverwaltung', loa: 'Dienstausweis', role: 'Datenschutzbeauftragte', mfa: true, last: '10.09. 13:02' },
  { id: 'IAM-1760', subject: 'CISO', loa: 'Dienstausweis', role: 'CISO', mfa: true, last: '10.09. 14:20' },
  { id: 'IAM-B-441', subject: 'Bürger · BundID', loa: 'eIDAS high', role: 'Antragsteller', mfa: true, last: '10.09. 14:33' },
];

export interface InteropLink {
  id: string;
  peer: string;
  schema: string;
  last: string;
  status: Severity;
  messages: number;
}

export const INTEROP: InteropLink[] = [
  { id: 'X-01', peer: 'FITKO OZG-Hub', schema: 'xoev-ozg-1.4', last: 'vor 2 Min.', status: 'ok', messages: 128 },
  { id: 'X-02', peer: 'DVDV', schema: 'dvdv-lookup', last: 'vor 1 Min.', status: 'ok', messages: 312 },
  { id: 'X-03', peer: 'ELSTER / ERiC', schema: 'elster-gewerbe', last: 'vor 18 Min.', status: 'medium', messages: 19 },
  { id: 'X-04', peer: 'BSI Meldestelle', schema: 'nis2-early-warning', last: 'wartet auf Gate', status: 'high', messages: 1 },
];

export interface AgentDef {
  id: string;
  name: string;
  mandate: string;
  status: 'aktiv' | 'gate' | 'pause';
  last: string;
}

export const AGENTS: AgentDef[] = [
  { id: 'AGT-01', name: 'Fristen-Agent', mandate: 'SLA-Uhr für NIS2, DSR, OZG. Eskalation an Lagebild.', status: 'aktiv', last: 'vor 40 s' },
  { id: 'AGT-02', name: 'Akten-Agent', mandate: 'Zuständigkeit vorschlagen, nie selbst zeichnen.', status: 'aktiv', last: 'vor 2 Min.' },
  { id: 'AGT-03', name: 'Evidence-Agent', mandate: 'Jede Entscheidung hashen und verketten.', status: 'aktiv', last: 'vor 12 s' },
  { id: 'AGT-04', name: 'Melde-Agent', mandate: 'NIS2-Entwurf, Versand nur nach CISO-Gate.', status: 'gate', last: 'wartet' },
  { id: 'AGT-05', name: 'Barriere-Agent', mandate: 'Nacht-Scan BITV, Findings als Vorgang.', status: 'pause', last: '03:14' },
];

export interface DocumentDef {
  id: string;
  title: string;
  kind: string;
  updated: string;
  status: string;
}

export const DOCUMENTS: DocumentDef[] = [
  { id: 'DOK-01', title: 'VVT Landesverwaltung 2026', kind: 'Verzeichnis', updated: '01.09.2026', status: 'gültig' },
  { id: 'DOK-02', title: 'TOM — Souveräne KI-Inferenz', kind: 'TOM', updated: '22.08.2026', status: 'gültig' },
  { id: 'DOK-03', title: 'Wohngeld-Bescheid Vorlage', kind: 'Bescheid', updated: '04.09.2026', status: 'gültig' },
  { id: 'DOK-04', title: 'AVV Hosting EU-DE', kind: 'AVV', updated: '15.07.2026', status: 'Prüfung' },
  { id: 'DOK-05', title: 'AI-Act Technische Dokumentation KI-014', kind: 'Annex IV', updated: '09.09.2026', status: 'Entwurf' },
];

export interface LiveEvent {
  id: string;
  at: string;
  title: string;
  detail: string;
  severity: Severity;
  href: string;
}

export const SEED_EVENTS: LiveEvent[] = [
  { id: 'e1', at: '14:33', title: 'OZG-Antrag Wohngeld eingegangen', detail: 'VG-2026-18421 · BundID high', severity: 'ok', href: '/gov/os/vorgaenge' },
  { id: 'e2', at: '14:22', title: 'NIS2-Gate wartet auf CISO', detail: 'Vorfall #4 · Frist 11.09. 18:00', severity: 'high', href: '/gov/os/krisenstab' },
  { id: 'e3', at: '14:11', title: 'Mitzeichnung Aktenlauf', detail: 'VG-2026-18408 · DSB', severity: 'medium', href: '/gov/os/vorgaenge' },
  { id: 'e4', at: '13:58', title: 'XÖV-Quittung FITKO', detail: '128 Nachrichten heute', severity: 'ok', href: '/gov/os/interop' },
  { id: 'e5', at: '13:40', title: 'AI-Act Annex-III Treffer', detail: 'Bürgerchat bleibt Hochrisiko', severity: 'high', href: '/gov/os/ki-register' },
  { id: 'e6', at: '13:02', title: 'Art.-15-Schwärzung fertig', detail: 'Human Gate DSB', severity: 'medium', href: '/gov/os/automatisierung' },
];

export const METRICS = {
  openCases: 482,
  runningAutomations: 6,
  waitingGates: 3,
  nis2HoursLeft: 27,
  citizenOpen: 441,
  budgetRisk: 1,
};

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  eingang: 'Eingang',
  pruefung: 'Prüfung',
  mitzeichnung: 'Mitzeichnung',
  bescheid: 'Bescheid',
  archiv: 'Archiv',
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Läuft',
  waiting: 'Gate',
  idle: 'Bereit',
  failed: 'Fehler',
  done: 'Fertig',
};
