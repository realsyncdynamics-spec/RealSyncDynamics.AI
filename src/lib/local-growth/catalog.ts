// SYNC Local Growth Engine — Leistungs- und Standortkatalog (erweiterbar).
//
// Der Katalog enthält KEINE Marktdaten. Suchvolumen, CPC usw. kommen nur aus
// Providern (providers/) und sind bis dahin `unknown`.
//
// Risikoflags sind Prüfhinweise, keine rechtliche Bewertung: Ein Flag sperrt die
// Klassen A/B, bis eine dokumentierte Prüfung vorliegt (siehe scoring.ts).

export type ServiceRiskFlag =
  /** Tätigkeit ist möglicherweise zulassungs-/meisterpflichtig (Anlage A HwO) — prüfen. */
  | 'possibly_licensed_trade'
  /** Sachkunde-/Genehmigungsanforderungen möglich (z. B. Biozide, Kältemittel, Baumschutz). */
  | 'special_permit'
  /** Gesundheits- oder Versicherungsbezug, erhöhter Verbraucherschutz. */
  | 'consumer_protection'
  /** Branche mit bekannt hohem Anteil unseriöser Anbieter/Lockangebote — Partnerprüfung verschärfen. */
  | 'abuse_prone';

export interface LocalService {
  id: string;
  label: string;
  risk: readonly ServiceRiskFlag[];
}

export interface LocalCity {
  id: string;
  name: string;
  state: 'TH' | 'BY' | 'HE' | 'SN' | 'ST';
  /** Teil der im Masterprompt priorisierten Pilotregion (§28). */
  pilotRegion: boolean;
}

const s = (id: string, label: string, ...risk: ServiceRiskFlag[]): LocalService => ({ id, label, risk });

export const LOCAL_SERVICES: readonly LocalService[] = [
  s('entruempelung', 'Entrümpelung', 'abuse_prone'),
  s('haushaltsaufloesung', 'Haushaltsauflösung', 'abuse_prone'),
  s('wohnungsaufloesung', 'Wohnungsauflösung', 'abuse_prone'),
  s('kellerentruempelung', 'Kellerentrümpelung', 'abuse_prone'),
  s('gebaeudereinigung', 'Gebäudereinigung'),
  s('bueroreinigung', 'Büroreinigung'),
  s('dachreinigung', 'Dachreinigung', 'abuse_prone'),
  s('dachsanierung', 'Dachsanierung', 'possibly_licensed_trade'),
  s('dachdeckerei', 'Dachdeckerei', 'possibly_licensed_trade'),
  s('fassadenreinigung', 'Fassadenreinigung'),
  s('photovoltaik', 'Photovoltaik', 'possibly_licensed_trade', 'consumer_protection'),
  s('waermepumpen', 'Wärmepumpen', 'possibly_licensed_trade', 'special_permit', 'consumer_protection'),
  s('badsanierung', 'Badsanierung', 'possibly_licensed_trade'),
  s('schaedlingsbekaempfung', 'Schädlingsbekämpfung', 'special_permit', 'consumer_protection', 'abuse_prone'),
  s('kammerjaeger', 'Kammerjäger', 'special_permit', 'consumer_protection', 'abuse_prone'),
  s('gartenpflege', 'Gartenpflege'),
  s('baumpflege', 'Baumpflege', 'special_permit'),
  s('baumfaellung', 'Baumfällung', 'special_permit'),
  s('pflasterarbeiten', 'Pflasterarbeiten'),
  s('galabau', 'Garten- und Landschaftsbau'),
  s('umzugsunternehmen', 'Umzugsunternehmen', 'abuse_prone'),
  s('kuechenmontage', 'Küchenmontage'),
  s('moebelmontage', 'Möbelmontage'),
  s('fensterbau', 'Fensterbau', 'possibly_licensed_trade'),
  s('tuerenbau', 'Türenbau', 'possibly_licensed_trade'),
  s('bodenverlegung', 'Bodenverlegung', 'possibly_licensed_trade'),
  s('parkettarbeiten', 'Parkettarbeiten', 'possibly_licensed_trade'),
  s('malerarbeiten', 'Malerarbeiten', 'possibly_licensed_trade'),
  s('trockenbau', 'Trockenbau'),
  s('renovierung', 'Renovierung'),
  s('sanierung', 'Sanierung', 'possibly_licensed_trade'),
  s('wasserschadensanierung', 'Wasserschadensanierung', 'consumer_protection', 'abuse_prone'),
  s('bautrocknung', 'Bautrocknung', 'consumer_protection'),
  s('schimmelbeseitigung', 'Schimmelbeseitigung', 'consumer_protection', 'abuse_prone'),
  s('geruestbau', 'Gerüstbau', 'possibly_licensed_trade'),
  s('steinreinigung', 'Steinreinigung'),
  s('winterdienst', 'Winterdienst'),
  s('hausmeisterservice', 'Hausmeisterservice'),
  s('objektpflege', 'Objektpflege'),
  s('immobilienfotografie', 'Immobilienfotografie'),
  s('immobilienbewertung', 'Immobilienbewertung', 'consumer_protection'),
  s('fahrzeugaufbereitung', 'Fahrzeugaufbereitung'),
  s('smart-repair', 'Smart Repair'),
  s('autoglas', 'Autoglas', 'abuse_prone'),
  s('klimaanlageninstallation', 'Klimaanlageninstallation', 'possibly_licensed_trade', 'special_permit'),
  s('markisenmontage', 'Markisenmontage', 'possibly_licensed_trade'),
  s('terrassenbau', 'Terrassenbau'),
  s('zaunbau', 'Zaunbau'),
];

const c = (id: string, name: string, state: LocalCity['state'], pilotRegion = false): LocalCity => ({ id, name, state, pilotRegion });

/** 42 Städte, Thüringen und angrenzende Regionen zuerst (§7). Erweiterbar. */
export const LOCAL_CITIES: readonly LocalCity[] = [
  c('neuhaus-am-rennweg', 'Neuhaus am Rennweg', 'TH'),
  c('lauscha', 'Lauscha', 'TH'),
  c('sonneberg', 'Sonneberg', 'TH', true),
  c('saalfeld', 'Saalfeld', 'TH', true),
  c('rudolstadt', 'Rudolstadt', 'TH'),
  c('ilmenau', 'Ilmenau', 'TH', true),
  c('suhl', 'Suhl', 'TH', true),
  c('meiningen', 'Meiningen', 'TH', true),
  c('erfurt', 'Erfurt', 'TH', true),
  c('jena', 'Jena', 'TH', true),
  c('weimar', 'Weimar', 'TH'),
  c('gotha', 'Gotha', 'TH'),
  c('gera', 'Gera', 'TH'),
  c('eisenach', 'Eisenach', 'TH'),
  c('nordhausen', 'Nordhausen', 'TH'),
  c('muehlhausen', 'Mühlhausen', 'TH'),
  c('altenburg', 'Altenburg', 'TH'),
  c('arnstadt', 'Arnstadt', 'TH'),
  c('sondershausen', 'Sondershausen', 'TH'),
  c('apolda', 'Apolda', 'TH'),
  c('poessneck', 'Pößneck', 'TH'),
  c('greiz', 'Greiz', 'TH'),
  c('hildburghausen', 'Hildburghausen', 'TH'),
  c('schmalkalden', 'Schmalkalden', 'TH'),
  c('bad-salzungen', 'Bad Salzungen', 'TH'),
  c('soemmerda', 'Sömmerda', 'TH'),
  c('coburg', 'Coburg', 'BY', true),
  c('kronach', 'Kronach', 'BY'),
  c('lichtenfels', 'Lichtenfels', 'BY'),
  c('bamberg', 'Bamberg', 'BY'),
  c('hof', 'Hof', 'BY'),
  c('bayreuth', 'Bayreuth', 'BY'),
  c('schweinfurt', 'Schweinfurt', 'BY'),
  c('nuernberg', 'Nürnberg', 'BY'),
  c('wuerzburg', 'Würzburg', 'BY'),
  c('kassel', 'Kassel', 'HE', true),
  c('fulda', 'Fulda', 'HE'),
  c('leipzig', 'Leipzig', 'SN'),
  c('zwickau', 'Zwickau', 'SN'),
  c('plauen', 'Plauen', 'SN'),
  c('magdeburg', 'Magdeburg', 'ST'),
  c('halle-saale', 'Halle (Saale)', 'ST'),
];

export interface KeywordCombination {
  id: string;
  serviceId: string;
  cityId: string;
  /** Primäres Leistung-Ort-Keyword. Synonyme/Varianten werden separat erfasst. */
  keyword: string;
}

/** Erzeugt alle primären Leistung-Ort-Kombinationen (48 × 42 = 2.016 beim Standardkatalog). */
export function buildKeywordCombinations(
  services: readonly LocalService[] = LOCAL_SERVICES,
  cities: readonly LocalCity[] = LOCAL_CITIES,
): KeywordCombination[] {
  const out: KeywordCombination[] = [];
  for (const svc of services) {
    for (const city of cities) {
      out.push({
        id: `${svc.id}__${city.id}`,
        serviceId: svc.id,
        cityId: city.id,
        keyword: `${svc.label} ${city.name}`.toLowerCase(),
      });
    }
  }
  return out;
}

/** Katalog erweitern, ohne Duplikate (IDs eindeutig). */
export function extendCatalog<T extends { id: string }>(base: readonly T[], additions: readonly T[]): T[] {
  const seen = new Set(base.map((x) => x.id));
  const out = [...base];
  for (const a of additions) {
    if (seen.has(a.id)) throw new Error(`Doppelte Katalog-ID: ${a.id}`);
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

export function serviceById(id: string): LocalService | undefined {
  return LOCAL_SERVICES.find((x) => x.id === id);
}

export function cityById(id: string): LocalCity | undefined {
  return LOCAL_CITIES.find((x) => x.id === id);
}
