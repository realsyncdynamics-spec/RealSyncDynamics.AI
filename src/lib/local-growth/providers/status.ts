// Browser-tauglicher Status ohne Adapter-Code und ohne Zugangsdaten.
// Die UI importiert nur diese Datei, nie `dataforseo.ts` (serverseitig).
export const DATAFORSEO_PROVIDER_ID = 'dataforseo';

export const DATAFORSEO_BROWSER_STATUS = {
  status: 'blocked_missing_credentials' as const,
  provider: DATAFORSEO_PROVIDER_ID,
  missing: ['DATAFORSEO_LOGIN', 'DATAFORSEO_PASSWORD'] as const,
};
