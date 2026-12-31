export const stages = [
  'Lead',
  'Kampagne',
  'Anfrage',
  'Angebot',
  'Umsetzung',
  'Abnahme',
  'Rechnung',
  'Bezahlt',
];
const extensions = {
  account: '',
  campaign: '',
  channel: '',
  product: '',
  domain: '',
  registrar: '',
  renewal: '',
  followUp: '',
};
export const blank = {
  ...extensions,
  id: '',
  customer: '',
  contact: '',
  address: '',
  project: '',
  site: '',
  url: '',
  notes: '',
  stage: 'Anfrage',
  service: 'Webdesign',
  net: '',
  vat: '',
  seller: '',
  number: '',
  date: '',
  period: '',
  due: '',
  terms: '',
  paid: '',
  cost: '',
  expenseDate: '',
};
export type Job = typeof blank;
export function cents(value: string) {
  if (!/^\d{1,8}([.,]\d{1,2})?$/.test(value)) throw Error('Betrag prüfen');
  const [a, b = ''] = value.replace(',', '.').split('.');
  return Number(a) * 100 + Number(b.padEnd(2, '0'));
}
export function amounts(j: Job) {
  const net = cents(j.net || '0'),
    rate = cents(j.vat || '0');
  if (rate > 10000) throw Error('Steuersatz prüfen');
  const tax = Math.round((net * rate) / 10000);
  return { net, tax, total: net + tax };
}
export function validate(rows: Job[]) {
  if (!Array.isArray(rows) || rows.length > 5000) throw Error('Datenformat');
  // Backfill only fields added after the original encrypted v1 format.
  rows = rows.map((row) => ({ ...extensions, ...row }));
  const nums = new Set<string>(),
    ids = new Set<string>();
  for (const j of rows) {
    if (
      !j ||
      Object.keys(blank).some((k) => typeof j[k as keyof Job] !== 'string') ||
      !j.id ||
      ids.has(j.id) ||
      !j.customer.trim() ||
      !stages.includes(j.stage)
    )
      throw Error('Kundendaten prüfen');
    ids.add(j.id);
    if (
      j.domain &&
      !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
        j.domain,
      )
    )
      throw Error('Domain ohne https:// und Pfad eingeben');
    if (j.renewal && !j.domain) throw Error('Domain zur Verlängerung fehlt');
    if (j.url && new URL(j.url).protocol !== 'https:')
      throw Error('HTTPS verwenden');
    if (j.number.trim() && nums.has(j.number.trim()))
      throw Error('Nummer bereits vergeben');
    nums.add(j.number.trim());
    amounts(j);
    cents(j.cost || '0');
    if (j.cost && !j.expenseDate) throw Error('Ausgabedatum fehlt');
    if ((j.stage === 'Bezahlt') !== Boolean(j.paid))
      throw Error('Zahlungsdatum und Status abgleichen');
    if (
      ['Rechnung', 'Bezahlt'].includes(j.stage) &&
      (!j.address.trim() ||
        !j.seller.trim() ||
        !j.number.trim() ||
        !j.date ||
        !j.period.trim() ||
        !j.service.trim() ||
        !j.vat ||
        !amounts(j).net ||
        !j.terms.trim())
    )
      throw Error('Rechnungsfelder ausfüllen');
  }
  const campaigns = new Set(
    rows.filter((j) => j.stage === 'Kampagne').map((j) => j.id),
  );
  if (
    rows.some(
      (j) =>
        j.campaign && (!campaigns.has(j.campaign) || j.stage === 'Kampagne'),
    )
  )
    throw Error('Verknüpfte Kampagne prüfen');
  return rows;
}
const enc = new TextEncoder();
const pack = (a: Uint8Array) => {
  let s = '';
  for (let i = 0; i < a.length; i += 8192)
    s += String.fromCharCode(...a.subarray(i, i + 8192));
  return btoa(s);
};
const unpack = (s: string) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
export async function unlock(pass: string, scope: string, data: string | null) {
  const salt = data
    ? unpack(JSON.parse(data).salt)
    : crypto.getRandomValues(new Uint8Array(16));
  const raw = await crypto.subtle.importKey(
    'raw',
    enc.encode(pass),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const additionalData = enc.encode('sales-v1:' + scope);
  const seal = async (rows: Job[]) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData },
      key,
      enc.encode(JSON.stringify(validate(rows))),
    );
    return JSON.stringify({
      salt: pack(salt),
      iv: pack(iv),
      body: pack(new Uint8Array(bytes)),
    });
  };
  let rows: Job[] = [];
  if (data) {
    const { iv, body } = JSON.parse(data);
    rows = validate(
      JSON.parse(
        new TextDecoder().decode(
          await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: unpack(iv), additionalData },
            key,
            unpack(body),
          ),
        ),
      ),
    );
  }
  return { rows, seal };
}
