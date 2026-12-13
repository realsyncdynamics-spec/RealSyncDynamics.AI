// Preisrechner (MA-01): Block `price-calculator`.
//
// Der Betrieb trägt Leistungen mit Preisspanne je Einheit ein. Besucher
// wählen eine Leistung und eine Menge und sehen eine unverbindliche
// Schätzung. Der Block erhebt keine personenbezogenen Daten: „Anfrage mit
// dieser Schätzung" überträgt die Auswahl als Text in das Nachrichtenfeld
// des Kontaktformulars derselben Seite. Die Anfrage selbst läuft unverändert
// über `contact-form` und den Anfragen-Eingang (`site-inbox`).
//
// Ohne JavaScript bleibt die Preisliste lesbar (Tabelle); nur die
// Berechnung entfällt.

import { attr, escapeHtml } from './escape.ts';

/** Fester Hinweis. Keine Redaktion: die Schätzung darf nicht als Angebot erscheinen. */
export const PRICE_CALCULATOR_DISCLAIMER =
  'Unverbindliche Schätzung. Der endgültige Preis hängt vom tatsächlichen Umfang ab und wird im Angebot festgelegt.';

/** Höchstbetrag je Einheit — schützt vor Tippfehlern wie 1e12. */
const MAX_AMOUNT = 10_000_000;

export interface PriceItem {
  label: string;
  unit: string;
  /** Betrag in Euro, höchstens zwei Nachkommastellen. */
  from: number;
  to: number;
}

/**
 * Liest einen Betrag aus redaktionellem Text: „1.250,50", „1250.5", „80".
 * Alles andere (leer, negativ, Buchstaben, mehr als zwei Nachkommastellen)
 * ergibt null — ungültige Einträge werden nicht gerendert.
 */
export function parseAmount(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  let text = String(raw).trim().replace(/\s|€/g, '');
  if (text === '') return null;
  // Deutsches Format: Punkt als Tausendertrenner, Komma als Dezimalzeichen.
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^\d+,\d{1,2}$/.test(text)) text = text.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_AMOUNT) return null;
  return value;
}

/** Gültige Einträge: Bezeichnung vorhanden, Von ≤ Bis (fehlt Bis, gilt Von). */
export function priceItemsFrom(content: Record<string, unknown>): PriceItem[] {
  const items = Array.isArray(content.items) ? content.items : [];
  const out: PriceItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    const from = parseAmount(entry.priceFrom);
    const to = entry.priceTo === undefined || entry.priceTo === null || String(entry.priceTo).trim() === ''
      ? from
      : parseAmount(entry.priceTo);
    if (label === '' || from === null || to === null || to < from) continue;
    const unit = typeof entry.unit === 'string' && entry.unit.trim() !== '' ? entry.unit.trim() : 'Pauschal';
    out.push({ label, unit, from, to });
  }
  return out;
}

export function formatEuro(value: number): string {
  return `${value.toLocaleString('de-DE', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;
}

function rangeText(item: PriceItem): string {
  return item.from === item.to ? formatEuro(item.from) : `${formatEuro(item.from)} – ${formatEuro(item.to)}`;
}

/**
 * Markup des Blocks. Leer, wenn kein gültiger Eintrag existiert — ein
 * Rechner ohne Preise wird nicht ausgeliefert (keine erfundenen Beträge).
 */
export function renderPriceCalculator(id: string, content: Record<string, unknown>, heading: string): string {
  const items = priceItemsFrom(content);
  if (items.length === 0) return '';
  const note = typeof content.note === 'string' && content.note.trim() !== '' ? content.note : null;

  return [
    `<section id="${id}" data-price-calculator>`,
    `<${heading}>${escapeHtml(content.heading ?? 'Preisrechner')}</${heading}>`,
    note ? `<p>${escapeHtml(note)}</p>` : '',
    '<table>',
    '<thead><tr><th scope="col">Leistung</th><th scope="col">Einheit</th><th scope="col">Preis je Einheit</th></tr></thead>',
    '<tbody>',
    ...items.map((item) => `<tr><td>${escapeHtml(item.label)}</td><td>${escapeHtml(item.unit)}</td><td>${escapeHtml(rangeText(item))}</td></tr>`),
    '</tbody>',
    '</table>',
    `<form class="pc-form" data-pc-form hidden>`,
    `<label for="${id}--service">Leistung</label>`,
    `<select id="${id}--service" name="service">`,
    ...items.map((item, i) =>
      `<option value="${i}"${attr('data-from', String(item.from))}${attr('data-to', String(item.to))}${attr('data-unit', item.unit)}>${escapeHtml(item.label)}</option>`),
    '</select>',
    `<label for="${id}--qty">Menge</label>`,
    `<input id="${id}--qty" name="qty" type="number" min="1" max="100000" step="1" value="1" inputmode="numeric">`,
    `<p class="pc-result" data-pc-result aria-live="polite"></p>`,
    '<button type="button" data-pc-request>Anfrage mit dieser Schätzung</button>',
    '</form>',
    `<p class="pc-disclaimer"><small>${escapeHtml(PRICE_CALCULATOR_DISCLAIMER)}</small></p>`,
    '</section>',
  ].filter((l) => l !== '').join('\n');
}

/**
 * Inline-Skript ohne Bibliothek, ohne Cookies, ohne Netzwerkzugriff. Zeigt
 * den Rechner (ohne Skript bleibt er verborgen), berechnet die Spanne und
 * überträgt die Auswahl in das Nachrichtenfeld des ersten Formulars der
 * Seite, das eines hat.
 */
export function renderPriceCalculatorScript(): string {
  return [
    '<script>',
    '(function(){',
    'function eur(v){return v.toLocaleString("de-DE",{maximumFractionDigits:2})+" \\u20ac";}',
    'Array.prototype.forEach.call(document.querySelectorAll("[data-price-calculator]"),function(sec){',
    'var f=sec.querySelector("[data-pc-form]");if(!f)return;f.hidden=false;',
    'var sel=f.querySelector("select");var qty=f.querySelector("input[name=qty]");var out=f.querySelector("[data-pc-result]");var btn=f.querySelector("[data-pc-request]");',
    'function calc(){var o=sel.options[sel.selectedIndex];var q=Math.min(100000,Math.max(1,Math.floor(Number(qty.value)||1)));',
    'var a=Number(o.getAttribute("data-from"))*q;var b=Number(o.getAttribute("data-to"))*q;',
    'var t=a===b?eur(a):eur(a)+" \\u2013 "+eur(b);out.textContent="Geschätzt: "+t+" (unverbindlich)";',
    'return o.textContent+", Menge "+q+" ("+o.getAttribute("data-unit")+"), unverbindliche Schätzung "+t;}',
    'sel.addEventListener("change",calc);qty.addEventListener("input",calc);calc();',
    'btn.addEventListener("click",function(){var text="Anfrage aus dem Preisrechner: "+calc();',
    'var msg=document.querySelector("form [name=message]");',
    'if(msg){msg.value=text;var form=msg.form;if(form&&form.scrollIntoView)form.scrollIntoView({behavior:"smooth",block:"start"});try{msg.focus({preventScroll:true});}catch(e){msg.focus();}}',
    'else{out.textContent=out.textContent+" – bitte nutzen Sie das Kontaktformular.";}',
    '});});',
    '})();',
    '</script>',
  ].join('\n');
}
