import { afterEach, expect, it, vi } from 'vitest';
import * as Sentry from '@sentry/react';
import { initWebVitals } from '../../src/lib/performance/webVitals';
import { initResourceMonitoring } from '../../src/lib/performance/resourceMonitoring';

vi.mock('@sentry/react', () => ({ captureMessage: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('meldet bereits vor dem asynchronen Start gepufferte Vital- und Ressourcenereignisse', () => {
  const earlierEntries: Record<string, object[]> = {
    'largest-contentful-paint': [{ renderTime: 5000, id: 'hero' }],
    event: [{ name: 'click', duration: 700 }],
    'layout-shift': [{ value: 0.2, hadRecentInput: false }],
    resource: [{ entryType: 'resource', name: 'https://example.test/api/check', duration: 4000, transferSize: 1024, decodedBodySize: 1024 }],
  };
  vi.spyOn(Math, 'random').mockReturnValue(1);
  vi.stubGlobal('PerformanceObserver', class {
    constructor(private callback: PerformanceObserverCallback) {}
    observe(options: PerformanceObserverInit) {
      // Wie im Browser sind frühere Einträge nur mit buffered verfügbar.
      if (options.buffered && options.type) {
        this.callback({ getEntries: () => earlierEntries[options.type!] ?? [] } as unknown as PerformanceObserverEntryList, this as unknown as PerformanceObserver);
      }
    }
  });

  initWebVitals();
  initResourceMonitoring();

  expect(vi.mocked(Sentry.captureMessage).mock.calls.map(([message]) => message)).toEqual([
    'Web Vital: LCP', 'Web Vital: INP', 'Web Vital: CLS', 'Resource: https://example.test/api/check',
  ]);
});
