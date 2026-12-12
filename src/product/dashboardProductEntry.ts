/** Public product intent only. Never grants entitlements or executes a tool. */
export const DASHBOARD_PRODUCT_IDS = [
  'pages', 'app-builder', 'bots', 'ads', 'insights', 'creatorseal', 'governance', 'workflow', 'agent-api',
] as const;
export type DashboardProductId = typeof DASHBOARD_PRODUCT_IDS[number];

export function parseDashboardProduct(value: string | null): DashboardProductId | null {
  return DASHBOARD_PRODUCT_IDS.find(id => id === value) ?? null;
}

export function dashboardProductHref(value: string): string | null {
  const product = parseDashboardProduct(value);
  return product === null ? null : '/app/dashboard?product=' + encodeURIComponent(product);
}
