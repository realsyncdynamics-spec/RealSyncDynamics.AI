/**
 * Registrar-Vertrag ohne Anbieter.
 * Solange keiner konfiguriert ist, gibt es keine Verfügbarkeit und keinen Preis.
 */

export type DomainTld = 'de' | 'com' | 'eu';

export interface DomainQuote {
  domain: string;
  registrable: boolean;
  registerCents: number;
  renewCents: number;
  currency: 'EUR';
}

export type ProviderAnswer<T> =
  | { status: 'not_configured'; provider: string; message: string }
  | { status: 'ok'; provider: string; data: T };

export interface DomainProvider {
  readonly id: string;
  checkAvailability(name: string, tld: DomainTld): Promise<ProviderAnswer<DomainQuote>>;
}

export const unconfiguredDomainProvider: DomainProvider = {
  id: 'none',
  checkAvailability(name, tld) {
    return Promise.resolve({
      status: 'not_configured',
      provider: 'none',
      message: `${name}.${tld} wurde nicht geprüft. Kein Registrar ist angebunden, das ist keine Verfügbarkeitsauskunft.`,
    });
  },
};
