/**
 * Vier getrennte Prüfungen. Eine davon darf die andere nicht beantworten.
 * `/domain-check` bleibt der Website-Audit (`/audit`) und wird hier nicht umgebogen.
 */

export const DOMAIN_CHECK_KINDS = [
  'website_audit',
  'registration_availability',
  'ownership',
  'dns_tls_hosting',
] as const;

export type DomainCheckKind = (typeof DOMAIN_CHECK_KINDS)[number];

export interface WebsiteReachability {
  httpStatus: number | null;
  reachable: boolean;
}

export interface RegistrationAvailability {
  registrable: null;
  source: 'not_a_registrar';
  reason: string;
}

/** Ob eine Website antwortet, ist kein Nachweis, dass der Name frei ist. */
export function registrationFromWebsiteReachability(
  _probe: WebsiteReachability,
): RegistrationAvailability {
  return {
    registrable: null,
    source: 'not_a_registrar',
    reason: 'Ob eine Adresse antwortet, sagt nicht, ob der Name frei registrierbar ist.',
  };
}
