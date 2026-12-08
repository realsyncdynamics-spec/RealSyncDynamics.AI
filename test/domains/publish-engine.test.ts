import { createServer, type Server } from 'node:http';
import { describe, expect, it } from 'vitest';
import { disableSite, publishSite, rollbackSite, type SiteRecord, type SiteStore } from '../../src/features/domains/publish/engine';
import { visibleBody } from '../../src/features/domains/publish/serve';
import { saasHostnameFeeUsd } from '../../src/features/domains/publish/setup';

function memoryStore(): SiteStore & { records: Map<string, SiteRecord> } {
  const records = new Map<string, SiteRecord>();
  return {
    records,
    async get(hostname) {
      return records.get(hostname) ?? null;
    },
    async save(record) {
      records.set(record.hostname, record);
    },
  };
}

async function listen(store: { records: Map<string, SiteRecord> }): Promise<{ server: Server; port: number }> {
  const server = createServer((request, response) => {
    const host = decodeURIComponent((request.url ?? '/').slice(1));
    const body = visibleBody(store.records.get(host) ?? null);
    if (body === null) {
      response.writeHead(404);
      response.end('not found');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return { server, port: address.port };
}

describe('platform publish', () => {
  it('goes live only after the address serves the new version', async () => {
    const store = memoryStore();
    const { server, port } = await listen(store);
    const probe = async (hostname: string, _marker: string) => {
      const response = await fetch(`http://127.0.0.1:${port}/${encodeURIComponent(hostname)}`);
      return { status: response.status, body: await response.text() };
    };
    try {
      const first = await publishSite(store, probe, {
        actorTenantId: 'tenant-a',
        projectId: 'project-1',
        slug: 'atelier-nord',
        html: '<h1>Atelier Nord</h1>',
        entitled: true,
        approved: true,
        hostReady: true,
      });
      expect(first.phase).toBe('live');
      expect(first.hostname).toBe('atelier-nord.sites.realsyncdynamicsai.de');
      const seen = await probe(first.hostname, '');
      expect(seen.status).toBe(200);
      expect(seen.body).toContain('Atelier Nord');
      expect(seen.body).toContain('<!--site-version:v1-->');

      const second = await publishSite(store, probe, {
        actorTenantId: 'tenant-a',
        projectId: 'project-1',
        slug: 'atelier-nord',
        html: '<h1>Atelier Nord, neu</h1>',
        entitled: true,
        approved: true,
        hostReady: true,
      });
      expect(second.phase).toBe('live');
      expect((await probe(second.hostname, '')).body).toContain('neu');

      const rolled = await rollbackSite(store, probe, second.hostname, 'tenant-a');
      expect(rolled?.phase).toBe('live');
      expect(rolled?.liveVersionId).toBe('v1');
      expect((await probe(second.hostname, '')).body).not.toContain('neu');

      const hidden = await disableSite(store, probe, second.hostname, 'tenant-a');
      expect(hidden?.phase).toBe('disabled');
      expect((await probe(second.hostname, '')).status).toBe(404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('does not claim live when the probe fails, and does not hand the name to another tenant', async () => {
    const store = memoryStore();
    const down = async () => ({ status: 503, body: '' });
    const missed = await publishSite(store, down, {
      actorTenantId: 'tenant-a',
      projectId: 'project-1',
      slug: 'atelier-nord',
      html: '<h1>Atelier</h1>',
      entitled: true,
      approved: true,
      hostReady: true,
    });
    expect(missed.phase).toBe('failed');
    expect(missed.liveVersionId).toBeNull();

    const intruder = await publishSite(store, down, {
      actorTenantId: 'tenant-b',
      projectId: 'project-2',
      slug: 'atelier-nord',
      html: '<h1>Fremd</h1>',
      entitled: true,
      approved: true,
      hostReady: true,
    });
    expect(intruder.phase).toBe('failed');
    expect(intruder.tenantId).toBe('tenant-a');
    expect(store.records.get(intruder.hostname)?.versions.some((version) => version.body.includes('Fremd'))).toBe(false);
  });

  it('stops before any address when the zone, the approval, or the markup is missing', async () => {
    const store = memoryStore();
    const probe = async () => ({ status: 200, body: '<!--site-version:v1-->' });
    const pending = await publishSite(store, probe, {
      actorTenantId: 'tenant-a',
      projectId: 'project-1',
      slug: 'atelier-nord',
      html: '<h1>Atelier</h1>',
      entitled: true,
      approved: true,
      hostReady: false,
    });
    expect(pending.phase).toBe('action_required');
    expect(pending.liveVersionId).toBeNull();

    const unapproved = await publishSite(store, probe, {
      actorTenantId: 'tenant-a',
      projectId: 'project-1',
      slug: 'atelier-sued',
      html: '<h1>Süd</h1>',
      entitled: true,
      approved: false,
      hostReady: true,
    });
    expect(unapproved.phase).toBe('approval_required');

    const scripted = await publishSite(store, probe, {
      actorTenantId: 'tenant-a',
      projectId: 'project-1',
      slug: 'atelier-west',
      html: '<script>alert(1)</script>',
      entitled: true,
      approved: true,
      hostReady: true,
    });
    expect(scripted.phase).toBe('failed');
    expect(scripted.versions).toEqual([]);
  });

  it('prices later customer hostnames separately from the platform wildcard', () => {
    expect(saasHostnameFeeUsd(100)).toBe(0);
    expect(saasHostnameFeeUsd(1000)).toBe(90);
    expect(saasHostnameFeeUsd(50_001)).toBeNull();
  });
});
