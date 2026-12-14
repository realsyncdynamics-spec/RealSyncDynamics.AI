// DataForSEO-Adapter — STUB, Status IN ENTWICKLUNG (nur Zugangs- und Budgetprüfung).
// Echte Requests folgen in Slice S-2 (docs/local-growth/PILOT_UND_BLOCKER.md).
//
// SERVERSEITIG. Wird nicht im Browser instanziiert; die UI zeigt nur den
// Status `blocked_missing_credentials`. Ohne Login/Passwort und ohne
// freigegebenes Budget erfolgt KEIN Netzwerkaufruf und es werden KEINE Daten
// erzeugt. Die eigentliche Abfrage (Keywords Data / SERP API) folgt erst nach
// Owner-Freigabe von Zugang und Budget (docs/local-growth/BLOCKER.md, E-LG-1).

import type {
  KeywordData,
  KeywordProvider,
  KeywordQuery,
  ProviderBudget,
  ProviderCredentials,
  ProviderResult,
  SerpProvider,
  SerpQuery,
  SerpSnapshot,
} from './types';

export { DATAFORSEO_PROVIDER_ID } from './status';
import { DATAFORSEO_PROVIDER_ID } from './status';

export class DataForSeoAdapter implements KeywordProvider, SerpProvider {
  readonly id = DATAFORSEO_PROVIDER_ID;

  constructor(
    private readonly credentials: ProviderCredentials | null,
    private readonly budget: ProviderBudget | null,
  ) {}

  private precheck(): ProviderResult<never> | null {
    const missing: string[] = [];
    if (!this.credentials?.login) missing.push('DATAFORSEO_LOGIN');
    if (!this.credentials?.password) missing.push('DATAFORSEO_PASSWORD');
    if (missing.length) return { status: 'blocked_missing_credentials', provider: this.id, missing };
    if (!this.budget || !(this.budget.maxEurPerRun > 0)) {
      return { status: 'budget_exceeded', provider: this.id, limitEur: 0 };
    }
    return null;
  }

  async keywordData(_queries: readonly KeywordQuery[]): Promise<ProviderResult<KeywordData[]>> {
    const blocked = this.precheck();
    if (blocked) return blocked;
    return { status: 'error', provider: this.id, message: 'Abfrage im MVP nicht implementiert (wartet auf Freigabe E-LG-1).' };
  }

  async serp(_query: SerpQuery): Promise<ProviderResult<SerpSnapshot>> {
    const blocked = this.precheck();
    if (blocked) return blocked;
    return { status: 'error', provider: this.id, message: 'Abfrage im MVP nicht implementiert (wartet auf Freigabe E-LG-1).' };
  }
}
