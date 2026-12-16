import { describe, expect, it } from 'vitest';
import { DASHBOARD_PRODUCT_IDS, dashboardProductHref, parseDashboardProduct } from '../../src/product/dashboardProductEntry';
import { PRODUCTS } from '../../src/components/landing/v3/landingV3Data';
import { STRATEGIC_SYNC_PRODUCTS } from '../../src/features/unified-dashboard/unifiedCatalog';

describe('public product entry contract', () => {
  it('covers exactly the nine existing landing and dashboard products', () => {
    expect([...DASHBOARD_PRODUCT_IDS].sort()).toEqual(PRODUCTS.map(p => p.key).sort());
    expect([...DASHBOARD_PRODUCT_IDS].sort()).toEqual(STRATEGIC_SYNC_PRODUCTS.map(p => p.id).sort());
  });
  it.each(DASHBOARD_PRODUCT_IDS)('builds a protected dashboard deep link: %s', product => {
    const href = dashboardProductHref(product);
    expect(href).toBe('/app/dashboard?product=' + product);
    expect(parseDashboardProduct(product)).toBe(product);
  });
  it.each([null, '', 'unknown', '__proto__', 'constructor', '//evil.example', 'https://evil.example', 'pages&admin=true'])('rejects unknown or injected intent: %s', value => {
    expect(parseDashboardProduct(value)).toBeNull();
    if (value !== null) expect(dashboardProductHref(value)).toBeNull();
  });
});
