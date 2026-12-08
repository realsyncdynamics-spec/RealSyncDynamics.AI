import { createServer, request as httpsRequest, type Server } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLATFORM_SITE_SUFFIX } from '../../src/features/domains/platformHost';
import { disableSite, publishSite, rollbackSite, type SiteRecord, type SiteStore } from '../../src/features/domains/publish/engine';
import { evaluateHostReady, STAGING_OBSERVATION } from '../../src/features/domains/publish/readiness';
import { saasHostnameFeeUsd } from '../../src/features/domains/publish/setup';
import { memoryBucket, routeCustomer } from '../../src/features/domains/publish/workerRoute';
import { simulatedSandbox, unconfiguredSandbox } from '../../src/features/domains/registrar/sandbox';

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

function localCert(): { cert: string; key: string } {
  const dir = mkdtempSync(join(tmpdir(), 'sync-stage-'));
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
    '-days', '1', '-nodes', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ], { stdio: 'ignore' });
  return { cert: readFileSync(join(dir, 'cert.pem'), 'utf8'), key: readFileSync(join(dir, 'key.pem'), 'utf8') };
}

function listen(store: { records: Map<string, SiteRecord> }, bucket: ReturnType<typeof memoryBucket>, cert: { cert: string; key: string }): Promise<{ server: Server; port: number }> {
  const server = createServer(cert, (incoming, response) => {
    const host = decodeURIComponent((incoming.url ?? '/').slice(1));
    void routeCustomer({
      host,
      baseDomain: PLATFORM_SITE_SUFFIX,
      record: store.records.get(host) ?? null,
      bucket,
      cookieHeader: incoming.headers.cookie ?? null,
    }).then((result) => {
      response.writeHead(result.status, result.headers);
      response.end(result.body);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('no port');
      resolve({ server, port: address.port });
    });
  });
}

function probeFor(port: number, cert: string) {
  return (hostname: string) => new Promise<{ status: number; body: string; headers: Record<string, string> }>((resolve, reject) => {
    const req = httpsRequest({
      host: '127.0.0.1',
      port,
      path: `/${encodeURIComponent(hostname)}`,
      method: 'GET',
      ca: cert,
      servername: 'localhost',
      headers: { cookie: 'sb-access-token=platform-session' },
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk) => chunks.push(chunk as Buffer));
      response.on('end', () => {
        const headers: Record<string, string> = {};
        for (const [key, value] of Object.entries(response.headers)) {
          if (typeof value === 'string') headers[key] = value;
        }
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

describe('platform publish over https', () => {
  it('publishes, updates, rolls back and disables only after the worker serves the R2 object', async () => {
    const store = memoryStore();
    const bucket = memoryBucket();
    const cert = localCert();
    const { server, port } = await listen(store, bucket, cert);
    const probe = probeFor(port, cert.cert);
    try {
      const first = await publishSite(store, bucket, probe, {
        actorTenantId: 'tenant-a',
        projectId: 'project-1',
        slug: 'atelier-nord',
        html: '<h1>Atelier Nord</h1>',
        entitled: true,
        approved: true,
        hostReady: true,
      });
      expect(first.phase).toBe('live');
      const seen = await probe(first.hostname);
      expect(seen.status).toBe(200);
      expect(seen.body).toContain('Atelier Nord');
      expect(seen.headers['x-site-host']).toBe(first.hostname);
      expect(seen.headers['set-cookie']).toBeUndefined();
      expect(seen.body).not.toContain('platform-session');

      const second = await publishSite(store, bucket, probe, {
        actorTenantId: 'tenant-a',
        projectId: 'project-1',
        slug: 'atelier-nord',
        html: '<h1>Atelier Nord, neu</h1>',
        entitled: true,
        approved: true,
        hostReady: true,
      });
      expect(second.phase).toBe('live');
      expect((await probe(second.hostname)).body).toContain('neu');

      const rolled = await rollbackSite(store, probe, second.hostname, 'tenant-a');
      expect(rolled?.phase).toBe('live');
      expect(rolled?.liveVersionId).toBe('v1');
      expect((await probe(second.hostname)).body).not.toContain('neu');

      const hidden = await disableSite(store, probe, second.hostname, 'tenant-a');
      expect(hidden?.phase).toBe('disabled');
      expect((await probe(second.hostname)).status).toBe(404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('does not claim live on a wrong header, a missing zone, or another tenant', async () => {
    const store = memoryStore();
    const bucket = memoryBucket();
    const lying = async () => ({ status: 200, body: '<h1>Atelier</h1>', headers: { 'x-site-version': 'fremd' } });
    const missed = await publishSite(store, bucket, lying, {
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

    const intruder = await publishSite(store, bucket, lying, {
      actorTenantId: 'tenant-b',
      projectId: 'project-2',
      slug: 'atelier-nord',
      html: '<h1>Fremd</h1>',
      entitled: true,
      approved: true,
      hostReady: true,
    });
    expect(intruder.tenantId).toBe('tenant-a');
    expect(bucket.objects.get('tenant-b/project-2/v1.html')).toBeUndefined();

    const pending = await publishSite(memoryStore(), memoryBucket(), lying, {
      actorTenantId: 'tenant-a',
      projectId: 'project-1',
      slug: 'atelier-sued',
      html: '<h1>Süd</h1>',
      entitled: true,
      approved: true,
      hostReady: false,
    });
    expect(pending.phase).toBe('action_required');
  });

  it('treats a child zone and a platform-wide route as not ready', () => {
    expect(evaluateHostReady(STAGING_OBSERVATION).ready).toBe(false);
    expect(evaluateHostReady({
      ...STAGING_OBSERVATION,
      baseDomain: PLATFORM_SITE_SUFFIX,
      childZone: true,
    }).ready).toBe(false);
    expect(evaluateHostReady({
      baseDomain: PLATFORM_SITE_SUFFIX,
      childZone: false,
      dnsWildcardName: '*.sites',
      dnsProxied: true,
      workerRoute: '*.realsyncdynamicsai.de/*',
      tlsNames: [`*.${PLATFORM_SITE_SUFFIX}`],
      tlsIssued: true,
      r2Bucket: 'customer-sites',
    }).ready).toBe(false);
    expect(evaluateHostReady({
      baseDomain: PLATFORM_SITE_SUFFIX,
      childZone: false,
      dnsWildcardName: '*.sites',
      dnsProxied: true,
      workerRoute: `*.${PLATFORM_SITE_SUFFIX}/*`,
      tlsNames: [`*.${PLATFORM_SITE_SUFFIX}`],
      tlsIssued: true,
      r2Bucket: 'customer-sites',
    }).ready).toBe(true);
    expect(saasHostnameFeeUsd(1000)).toBe(90);
  });

  it('keeps availability, price and simulated registration apart', async () => {
    expect((await unconfiguredSandbox.check('atelier.de')).available).toBeNull();
    expect((await unconfiguredSandbox.quote('atelier.de')).registerCents).toBeNull();
    expect((await unconfiguredSandbox.simulateRegister('atelier.de')).registered).toBe(false);

    const sandbox = simulatedSandbox({ 'atelier.de': { registerCents: 900, renewCents: 1200 } });
    expect(await sandbox.check('atelier.de')).toMatchObject({ status: 'simulated', available: true });
    expect(await sandbox.quote('atelier.de')).toMatchObject({ registerCents: 900, renewCents: 1200 });
    const registration = await sandbox.simulateRegister('atelier.de');
    expect(registration.simulated).toBe(true);
    expect(registration.registered).toBe(false);
    expect((await sandbox.check('frei.com')).available).toBe(false);
  });
});
