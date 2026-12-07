// website-domain-manager — reine Domain-Logik (kein Deno, kein Netz).
// Getestet in test/edge/website-domain-manager.test.ts und
// test/security/domain-managed-zone.test.ts.

/** Die Zone, deren Subdomains wir selbst betreiben. Nie Kundendomain. */
export const MANAGED_ZONE = 'realsyncdynamicsai.de';

/**
 * Gehoert diese Domain zu unserer eigenen Zone?
 *
 * Die Punkt-Grenze ist der ganze Punkt: `xrealsyncdynamicsai.de` oder
 * `meine-realsyncdynamicsai.de` kann jeder registrieren und gehoert NICHT
 * dazu (Befund vom 2026-09-20, siehe test/security/domain-managed-zone.test.ts).
 * Kleingeschrieben verglichen, weil DNS nicht zwischen Gross- und
 * Kleinschreibung unterscheidet, `endsWith` aber schon.
 */
export function isManagedDomain(domain: string): boolean {
  const host = domain.trim().toLowerCase();
  return host === MANAGED_ZONE || host.endsWith(`.${MANAGED_ZONE}`);
}

/**
 * Kanonische Schreibweise fuer alle DB-Lese- und Schreibzugriffe.
 * `website_domains.domain` ist case-sensitiv UNIQUE, DNS nicht. Ein
 * abschliessender Punkt (FQDN-Schreibweise) wird entfernt.
 */
export function normalizeDomain(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().replace(/\.$/, '');
}

/** Hosts, die nie als Kundendomain angelegt werden duerfen. */
const RESERVED_SUFFIXES: readonly string[] = Object.freeze([
  '.pages.dev',
  '.workers.dev',
  '.supabase.co',
  '.supabase.in',
  '.cloudflare.com',
  '.localhost',
  '.local',
  '.internal',
  '.invalid',
  '.test',
  '.example',
]);

export type DomainCheck =
  | { ok: true; domain: string }
  | { ok: false; code: 'INVALID_DOMAIN' | 'MANAGED_ZONE_NOT_ALLOWED' | 'RESERVED_DOMAIN'; message: string };

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

/**
 * Prueft eine Kundendomain (bereits normalisiert). Nur Hostnamen, keine
 * Wildcards, keine IP-Adressen, keine URL-Bestandteile, keine eigene Zone,
 * keine Plattform-Domains (pages.dev & Co.).
 */
export function validateCustomDomain(raw: unknown): DomainCheck {
  const domain = normalizeDomain(raw);
  if (!domain || domain.length > 253) {
    return { ok: false, code: 'INVALID_DOMAIN', message: 'Bitte einen gueltigen Domainnamen angeben, z. B. www.beispiel.de.' };
  }
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l)) || !TLD.test(labels[labels.length - 1]!)) {
    return { ok: false, code: 'INVALID_DOMAIN', message: 'Bitte einen gueltigen Domainnamen ohne https://, Pfad oder Port angeben, z. B. www.beispiel.de.' };
  }
  if (isManagedDomain(domain)) {
    return {
      ok: false,
      code: 'MANAGED_ZONE_NOT_ALLOWED',
      message: `Domains unter ${MANAGED_ZONE} werden nicht als Kundendomain vergeben.`,
    };
  }
  if (RESERVED_SUFFIXES.some((s) => domain === s.slice(1) || domain.endsWith(s))) {
    return { ok: false, code: 'RESERVED_DOMAIN', message: 'Diese Domain kann nicht als Kundendomain verbunden werden.' };
  }
  return { ok: true, domain };
}

/**
 * Zweistufige oeffentliche Suffixe, bei denen `<name>.<suffix>` die Apex-Domain
 * ist. Bewusst kurze Liste (DACH/UK/AU) — nur fuer den DNS-Hinweis, nicht fuer
 * eine Sicherheitsentscheidung.
 */
const TWO_LEVEL_SUFFIXES: readonly string[] = Object.freeze([
  'co.uk', 'org.uk', 'me.uk', 'ltd.uk', 'plc.uk',
  'co.at', 'or.at', 'ac.at', 'gv.at',
  'com.au', 'net.au', 'org.au',
  'co.nz', 'com.br', 'com.tr', 'co.za',
]);

/** Ist die Domain (vermutlich) die Apex-Domain, also ohne Subdomain davor? */
export function isApexDomain(domain: string): boolean {
  const d = normalizeDomain(domain);
  const labels = d.split('.');
  if (labels.length <= 2) return true;
  const lastTwo = labels.slice(-2).join('.');
  return labels.length === 3 && TWO_LEVEL_SUFFIXES.includes(lastTwo);
}

export interface DnsRecordHint {
  type: 'CNAME' | 'TXT';
  name: string;
  value: string;
  ttl: 'Auto';
}

export interface DnsInstructions {
  kind: 'subdomain' | 'apex';
  records: DnsRecordHint[];
  hints: string[];
}

/**
 * DNS-Anleitung fuer die Kundin/den Kunden. Ziel ist immer die
 * Produktionsadresse des Pages-Projekts (`<projekt>.pages.dev`) aus der
 * Cloudflare-Antwort bzw. dem serverseitig gespeicherten Projektnamen —
 * nie ein Wert aus dem Request.
 */
export function dnsInstructions(
  domain: string,
  pagesTarget: string,
  txt?: { name: string | null; value: string | null } | null,
): DnsInstructions {
  const apex = isApexDomain(domain);
  const records: DnsRecordHint[] = [
    { type: 'CNAME', name: domain, value: pagesTarget, ttl: 'Auto' },
  ];
  if (txt?.name && txt.value) {
    records.push({ type: 'TXT', name: txt.name, value: txt.value, ttl: 'Auto' });
  }
  const hints: string[] = [
    `Beim DNS-Anbieter der Domain einen CNAME-Eintrag fuer ${domain} auf ${pagesTarget} anlegen. Bestehende A-/AAAA-Eintraege fuer genau diesen Namen vorher entfernen.`,
    'Danach „Status pruefen“ waehlen. Die Pruefung und das SSL-Zertifikat stellt Cloudflare aus; das kann von wenigen Minuten bis zu 48 Stunden dauern.',
  ];
  if (apex) {
    hints.push(
      `Hinweis Apex-Domain: Fuer ${domain} ohne „www“ erlauben viele DNS-Anbieter keinen CNAME. Cloudflare Pages verbindet Apex-Domains nur, wenn die DNS-Zone der Domain bei Cloudflare liegt. Empfehlung: www.${domain} verbinden und ${domain} beim Anbieter per Weiterleitung auf www.${domain} lenken.`,
    );
  }
  return { kind: apex ? 'apex' : 'subdomain', records, hints };
}

// ─────────────────────────────────────────────────────────────────────
// Cloudflare-Status → gespeicherter Status
// ─────────────────────────────────────────────────────────────────────

/** Relevanter Ausschnitt eines Cloudflare-Pages-Domain-Objekts. */
export interface CloudflarePagesDomain {
  id?: string | null;
  name?: string | null;
  status?: string | null;
  verification_data?: { status?: string | null; error_message?: string | null } | null;
  validation_data?: {
    status?: string | null;
    method?: string | null;
    txt_name?: string | null;
    txt_value?: string | null;
    error_message?: string | null;
  } | null;
}

export type StoredCloudflareStatus = 'pending' | 'validating' | 'active' | 'failed';
export type StoredSslStatus = 'pending' | 'pending_validation' | 'active' | 'expired' | 'failed';

export interface MappedDomainStatus {
  cloudflare_status: StoredCloudflareStatus;
  ssl_status: StoredSslStatus;
  /** Nur true, wenn Cloudflare Domain UND Eigentumsnachweis als aktiv meldet. */
  verified: boolean;
  status_message: string | null;
}

const FAILED = new Set(['error', 'blocked', 'deactivated']);

/**
 * Bildet die Cloudflare-Antwort fail-closed ab: „verifiziert“ nur bei
 * `status = active` und (falls gemeldet) `verification_data.status = active`.
 * Unbekannte Werte gelten als „in Pruefung“, nie als aktiv.
 */
export function mapCloudflareDomain(cf: CloudflarePagesDomain | null | undefined): MappedDomainStatus {
  const status = String(cf?.status ?? '').toLowerCase();
  const verification = cf?.verification_data?.status ? String(cf.verification_data.status).toLowerCase() : null;
  const validation = cf?.validation_data?.status ? String(cf.validation_data.status).toLowerCase() : null;

  let cloudflare_status: StoredCloudflareStatus;
  if (FAILED.has(status) || (verification !== null && FAILED.has(verification))) {
    cloudflare_status = 'failed';
  } else if (status === 'active' && (verification === null || verification === 'active')) {
    cloudflare_status = 'active';
  } else {
    cloudflare_status = 'validating';
  }

  let ssl_status: StoredSslStatus;
  if (validation === 'active') ssl_status = 'active';
  else if (validation !== null && FAILED.has(validation)) ssl_status = 'failed';
  else if (validation === 'pending' || validation === 'initializing') ssl_status = 'pending_validation';
  else ssl_status = 'pending';

  const message = cf?.verification_data?.error_message || cf?.validation_data?.error_message || null;
  return {
    cloudflare_status,
    ssl_status,
    verified: cloudflare_status === 'active',
    status_message: message ? String(message).slice(0, 500) : null,
  };
}
