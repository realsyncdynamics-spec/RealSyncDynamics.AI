import { describe, expect, it } from 'vitest';
import { BUSINESS_OS_PRESETS, businessPresetFor, createPreviewManifest, validatePreviewLayoutPatch } from '../../../src/features/business-os/dashboardTemplates';

describe('Business OS preview templates (#2666)', () => {
  it('provides four unique, bounded industry presets', () => {
    expect(BUSINESS_OS_PRESETS.map((preset) => preset.id)).toEqual([
      'handwerk', 'gastronomie', 'arztpraxis', 'kanzlei',
    ]);
    for (const preset of BUSINESS_OS_PRESETS) {
      expect(preset.widgets.length).toBeGreaterThan(0);
      expect(preset.widgets.length).toBeLessThanOrEqual(8);
      expect(new Set(preset.widgets.map((widget) => widget.id)).size).toBe(preset.widgets.length);
      expect(preset.widgets.every((widget) => widget.capability !== undefined)).toBe(true);
    }
    expect(businessPresetFor('unknown')).toBeUndefined();
  });

  it('does not expose healthcare or legal data as preview integrations', () => {
    for (const industry of ['arztpraxis', 'kanzlei']) {
      const preset = businessPresetFor(industry)!;
      expect(preset.sensitiveDomain).toBe(true);
      expect(preset.widgets.every((widget) => widget.capability === 'requires-integration')).toBe(true);
    }
  });

  it('creates detached synthetic-only manifests', () => {
    const first = createPreviewManifest('handwerk');
    const second = createPreviewManifest('handwerk');
    expect(first.mode).toBe('synthetic-preview');
    expect(first).toEqual(second);
    expect(first.widgets).not.toBe(second.widgets);
    first.widgets[0]!.title = 'Veraendert';
    expect(createPreviewManifest('handwerk').widgets[0]!.title).toBe('Neue Anfragen');
  });

  it('rejects unknown, duplicate and malicious AI-patch keys', () => {
    expect(validatePreviewLayoutPatch('handwerk', { widgetOrder: ['bots', 'calendar'] }))
      .toEqual({ widgetOrder: ['bots', 'calendar'] });
    for (const patch of [
      null, 'bots', [], { widgetOrder: 'bots' },
      { widgetOrder: ['bots', 'bots'] },
      { widgetOrder: ['secrets'] },
      { widgetOrder: ['bots'], execute: 'send-message' },
      { widgetOrder: ['bots'], tenantId: 'other-tenant' },
      { widgetOrder: ['bots'], permissions: ['admin'] },
      { widgetOrder: [42] },
    ]) {
      expect(validatePreviewLayoutPatch('handwerk', patch)).toBeNull();
    }
  });

  it('never promotes synthetic preview metadata into a runtime entitlement', () => {
    const manifest = createPreviewManifest('gastronomie');
    expect(Object.keys(manifest).sort()).toEqual(['industry','mode','schemaVersion','widgets','workflowLabels']);
    expect(manifest.widgets.every((w) => w.capability === 'requires-integration')).toBe(true);
  });
});
