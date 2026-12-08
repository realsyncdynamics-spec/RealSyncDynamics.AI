/**
 * Openprovider-Sandbox, ohne Netz und ohne Bestellung.
 * Nicht konfiguriert ist keine Verfügbarkeit und keine Registrierung.
 */

export interface Availability {
  status: 'not_configured' | 'simulated';
  domain: string;
  available: boolean | null;
}

export interface Quote {
  status: 'not_configured' | 'simulated';
  domain: string;
  registerCents: number | null;
  renewCents: number | null;
  currency: 'EUR' | null;
}

export interface SimulatedRegistration {
  status: 'not_configured' | 'simulated';
  domain: string;
  simulated: boolean;
  registered: false;
}

export interface RegistrarSandbox {
  check(domain: string): Promise<Availability>;
  quote(domain: string): Promise<Quote>;
  simulateRegister(domain: string): Promise<SimulatedRegistration>;
}

export const unconfiguredSandbox: RegistrarSandbox = {
  async check(domain) {
    return { status: 'not_configured', domain, available: null };
  },
  async quote(domain) {
    return { status: 'not_configured', domain, registerCents: null, renewCents: null, currency: null };
  },
  async simulateRegister(domain) {
    return { status: 'not_configured', domain, simulated: false, registered: false };
  },
};

/** Nur für Tests. Das Ergebnis ist als Simulation gekennzeichnet und registriert nichts. */
export function simulatedSandbox(prices: Record<string, { registerCents: number; renewCents: number }>): RegistrarSandbox {
  const taken = new Set<string>();
  return {
    async check(domain) {
      return { status: 'simulated', domain, available: !taken.has(domain) && domain in prices };
    },
    async quote(domain) {
      const price = prices[domain];
      if (!price) return { status: 'simulated', domain, registerCents: null, renewCents: null, currency: null };
      return { status: 'simulated', domain, ...price, currency: 'EUR' };
    },
    async simulateRegister(domain) {
      if (!(domain in prices) || taken.has(domain)) {
        return { status: 'simulated', domain, simulated: true, registered: false };
      }
      taken.add(domain);
      return { status: 'simulated', domain, simulated: true, registered: false };
    },
  };
}
