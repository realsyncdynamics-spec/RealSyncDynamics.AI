// Preisrechner (MA-01) — reine Berechnung, ohne Abhängigkeiten.
//
// Ein Betrieb pflegt im Block-Editor Leistungen mit Einheit und Preisspanne
// je Einheit. Besucher wählen Leistung und Menge und sehen einen Richtpreis
// mit dem festen Hinweis „Unverbindliche Schätzung".
//
// Dieselbe Funktion rechnet an drei Stellen:
//   • im Renderer für die Erstanzeige (ohne Skript sichtbar),
//   • im Inline-Skript der Seite (`PRICE_FORMAT_JS` ist dessen Spiegel),
//   • in der Edge Function `site-inbox`, die den Richtpreis einer Anfrage
//     aus dem veröffentlichten Blueprint NEU berechnet. Ein Richtpreis aus
//     dem Request-Body wird nie übernommen.
//
// Gerechnet wird ganzzahlig in Cent und Hundertstel-Mengen. Die Preise sind
// Angaben des Betriebs (Nutzerdaten), keine Tarife der Plattform.

/** Fester Hinweis am Richtpreis. Nicht redaktionell änderbar. */
export const PRICE_ESTIMATE_NOTICE = 'Unverbindliche Schätzung';

/** Erläuterung unter dem Richtpreis. Nicht redaktionell änderbar. */
export const PRICE_ESTIMATE_DETAIL =
  'Berechnet aus den Preisspannen des Betriebs. Kein verbindliches Angebot; der tatsächliche Preis wird nach Ihrer Anfrage ermittelt.';

/** Sichtbare Kennzeichnung KI-formulierter Texte (Art. 50 EU AI Act). */
export const AI_TEXT_LABEL = 'KI-formuliert';

export const PRICE_CALCULATOR_LIMITS = Object.freeze({
  items: 24,
  labelMax: 160,
  unitMax: 40,
  /** Obergrenze je Einheit in Euro. */
  priceMaxEuro: 1_000_000,
  /** Menge in Einheiten, zwei Nachkommastellen. */
  quantityMax: 100_000,
});

/** Feldnamen im Formular — identisch in Renderer und `site-inbox`. */
export const PRICE_FIELD_SERVICE = 'leistung';
export const PRICE_FIELD_QUANTITY = 'menge';

export interface PriceItem {
  label: string;
  unit: string;
  /** Untergrenze je Einheit in Cent. */
  minCents: number;
  /** Obergrenze je Einheit in Cent. */
  maxCents: number;
}

export interface PriceEstimate {
  item: PriceItem;
  /** Menge in Hundertstel-Einheiten (1,5 m² ⇒ 150). */
  quantityHundredths: number;
  minCents: number;
  maxCents: number;
}

function euroToCents(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value.replace(',', '.')) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > PRICE_CALCULATOR_LIMITS.priceMaxEuro) return null;
  return Math.round(n * 100);
}

function cleanLine(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, max);
}

/**
 * Liest die gepflegten Leistungen eines Blocks. Unvollständige oder
 * widersprüchliche Einträge (ohne Bezeichnung, Untergrenze über Obergrenze,
 * Obergrenze 0) fallen heraus — fail-closed: lieber kein Richtpreis als ein
 * falscher. Reihenfolge und Index bleiben die des Blueprints, damit der
 * Server die Auswahl eines Besuchers eindeutig zuordnen kann.
 */
export function normalizePriceItems(items: unknown): Array<PriceItem | null> {
  if (!Array.isArray(items)) return [];
  return items.slice(0, PRICE_CALCULATOR_LIMITS.items).map((raw) => {
    if (typeof raw !== 'object' || raw === null) return null;
    const entry = raw as { label?: unknown; unit?: unknown; priceMin?: unknown; priceMax?: unknown };
    const label = cleanLine(entry.label, PRICE_CALCULATOR_LIMITS.labelMax);
    const unit = cleanLine(entry.unit, PRICE_CALCULATOR_LIMITS.unitMax) || 'Einheit';
    const minCents = euroToCents(entry.priceMin);
    const maxCents = euroToCents(entry.priceMax);
    if (!label || minCents === null || maxCents === null) return null;
    if (maxCents === 0 || minCents > maxCents) return null;
    return { label, unit, minCents, maxCents };
  });
}

/** Gibt es mindestens eine gültige Leistung? Sonst wird der Block nicht ausgeliefert. */
export function hasValidPriceItems(items: unknown): boolean {
  return normalizePriceItems(items).some((item) => item !== null);
}

/**
 * Menge aus einer Eingabe („12", „12,5", „12.50"). Höchstens zwei
 * Nachkommastellen, größer 0, höchstens `quantityMax`. Sonst `null`.
 */
export function parseQuantity(value: unknown): number | null {
  let text: string;
  if (typeof value === 'number') text = String(value);
  else if (typeof value === 'string') text = value.trim().replace(',', '.');
  else return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return null;
  const hundredths = Math.round(Number(text) * 100);
  if (!Number.isFinite(hundredths) || hundredths <= 0) return null;
  if (hundredths > PRICE_CALCULATOR_LIMITS.quantityMax * 100) return null;
  return hundredths;
}

/** Index der gewählten Leistung („0" … „23"). Sonst `null`. */
export function parseServiceIndex(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (!/^\d{1,2}$/.test(text)) return null;
  const index = Number(text);
  return index < PRICE_CALCULATOR_LIMITS.items ? index : null;
}

/**
 * Richtpreis für Leistung und Menge. `null`, wenn der Index auf keine
 * gültige Leistung zeigt oder die Menge ungültig ist.
 */
export function estimatePrice(items: unknown, serviceIndex: unknown, quantity: unknown): PriceEstimate | null {
  const index = parseServiceIndex(serviceIndex);
  const hundredths = parseQuantity(quantity);
  if (index === null || hundredths === null) return null;
  const item = normalizePriceItems(items)[index] ?? null;
  if (!item) return null;
  return {
    item,
    quantityHundredths: hundredths,
    minCents: Math.round((item.minCents * hundredths) / 100),
    maxCents: Math.round((item.maxCents * hundredths) / 100),
  };
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Deutsches Euro-Format ohne `Intl` (bit-identisch in Browser, Deno, Node):
 * 1234567 ⇒ „12.345,67 €".
 */
export function formatEuroCents(cents: number): string {
  const safe = Math.max(0, Math.round(cents));
  const euros = Math.floor(safe / 100);
  const rest = safe % 100;
  return `${groupThousands(String(euros))},${rest < 10 ? '0' : ''}${rest} €`;
}

/** Spanne „1.200,00 € – 1.800,00 €", bei gleichen Grenzen nur ein Betrag. */
export function formatPriceRange(minCents: number, maxCents: number): string {
  return minCents === maxCents
    ? formatEuroCents(minCents)
    : `${formatEuroCents(minCents)} – ${formatEuroCents(maxCents)}`;
}

/** Menge in Hundertstel ⇒ „12,5". */
export function formatQuantity(hundredths: number): string {
  const whole = Math.floor(hundredths / 100);
  const rest = hundredths % 100;
  if (rest === 0) return groupThousands(String(whole));
  const frac = rest < 10 ? `0${rest}` : String(rest);
  return `${groupThousands(String(whole))},${frac.replace(/0$/, '')}`;
}

/**
 * Spiegel von `formatEuroCents`/`formatPriceRange` für das Inline-Skript der
 * ausgelieferten Seite (ES5, keine Bibliothek). Ein Test prüft, dass beide
 * Fassungen dasselbe liefern.
 */
export const PRICE_FORMAT_JS = [
  'function rsdEur(c){c=Math.max(0,Math.round(c));var e=String(Math.floor(c/100)).replace(/\\B(?=(\\d{3})+(?!\\d))/g,".");var r=c%100;return e+","+(r<10?"0":"")+r+"\\u00a0\\u20ac";}',
  'function rsdRange(a,b){return a===b?rsdEur(a):rsdEur(a)+" \\u2013 "+rsdEur(b);}',
].join('\n');
