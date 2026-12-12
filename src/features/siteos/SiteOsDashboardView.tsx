import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Loader2,
  Radar,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import { AuthGate } from '../kodee/connections/AuthGate';
import { useTenant } from '../../core/access/TenantProvider';
import { Button } from '../../enterprise-os/components/Button';
import { Card, CardHeader, CardBody } from '../../enterprise-os/components/Card';
import { UnifiedEinklangWorkspace } from '../unified-dashboard/UnifiedEinklangWorkspace';
import {
  approveAgentRun,
  buildSite,
  errorMessage,
  listAgentRuns,
  listScans,
  listSites,
  runAgent,
  runScan,
  type AgentRunRow,
  type ScanRow,
  type SiteOverviewRow,
} from './siteOsApi';

/**
 * /app/siteos — Integriert in das minimalistische Grok · Browser · Terminal Studio (#050506)
 * mit ausklappbarer zentraler SiteOS-Übersicht in Graphit/Anthrazit/Bernstein.
 *
 * Websites, Landingpages und Apps werden direkt über Grok, den Minimal-Browser
 * (inkl. gespeicherter Mandanten-Sites, Live-Scan & Agentenläufen) und das
 * SYNC-Terminal gesteuert; darunter liegen Projekte, Kennzahlen, Aufgaben,
 * Verbindungszustände und Aktivitäten mit nachgewiesenen Mandantendaten.
 * Kanonische Übergänge zu /build?kind=website und /app/siteos/modernize bleiben erhalten.
 */
export function SiteOsDashboardView() {
  return (
    <AuthGate>
      {() => (
        <>
          <UnifiedEinklangWorkspace
            embedded
            initialCapability="website"
            headerActions={
              <>
                <Link to="/build?kind=website" className="rsu-min-btn">
                  <span>Build Studio</span>
                  <ArrowUpRight size={12} />
                </Link>
                <Link
                  to="/app/siteos/modernize"
                  data-testid="fmt-modernize-entry"
                  className="rsu-min-btn"
                >
                  <span>Modernisieren</span>
                  <ArrowUpRight size={12} />
                </Link>
              </>
            }
          />
          <details className="sync-detail-section" data-testid="siteos-overview-details">
            <summary>Projekte, Kennzahlen &amp; Direktaktionen (SiteOS)</summary>
            <SiteOsInner />
          </details>
        </>
      )}
    </AuthGate>
  );
}

function SiteOsInner() {
  const { activeTenantId } = useTenant();

  const [sites, setSites] = useState<SiteOverviewRow[]>([]);
  const [runs, setRuns] = useState<AgentRunRow[]>([]);
  const [scans, setScans] = useState<ScanRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const [prompt, setPrompt] = useState('');
  const [scanUrl, setScanUrl] = useState('');

  const reload = useCallback(async () => {
    if (!activeTenantId) {
      setLoading(false);
      return;
    }
    try {
      const [siteRows, runRows, scanRows] = await Promise.all([
        listSites(activeTenantId),
        listAgentRuns(activeTenantId),
        listScans(activeTenantId, 10),
      ]);
      setSites(siteRows);
      setRuns(runRows);
      setScans(scanRows);
      setError(null);
    } catch (e) {
      setError((e as Error).message || 'Daten konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const onBuild = useCallback(async () => {
    if (!activeTenantId || prompt.trim() === '') return;
    setBusy('build');
    setError(null);
    setNotice(null);
    const result = await buildSite({ tenant_id: activeTenantId, prompt: prompt.trim() });
    if (result.kind !== 'ok') {
      setError(errorMessage(result));
    } else if (result.data.unchanged) {
      setNotice('Der erzeugte Blueprint ist identisch zur letzten Version — keine neue Version angelegt.');
    } else {
      setNotice(
        `Version ${result.data.version} von „${result.data.slug}" angelegt — ` +
        `${result.data.findings.length} Befund(e).`,
      );
      setPrompt('');
    }
    setBusy(null);
    await reload();
  }, [activeTenantId, prompt, reload]);

  const onScan = useCallback(async () => {
    if (!activeTenantId || scanUrl.trim() === '') return;
    setBusy('scan');
    setError(null);
    setNotice(null);
    const result = await runScan({ tenant_id: activeTenantId, url: scanUrl.trim() });
    if (result.kind !== 'ok') {
      setError(errorMessage(result));
    } else {
      setNotice(`Scan abgeschlossen — ${result.data.findings.length} Befund(e).`);
      setScanUrl('');
    }
    setBusy(null);
    await reload();
  }, [activeTenantId, scanUrl, reload]);

  const onRunAgent = useCallback(async (run: AgentRunRow) => {
    if (!activeTenantId) return;
    setBusy(run.id);
    setError(null);
    setNotice(null);
    if (run.status === 'awaiting_approval') {
      const approval = await approveAgentRun(activeTenantId, run.id);
      if (approval.kind !== 'ok') {
        setError(errorMessage(approval));
        setBusy(null);
        return;
      }
    }
    const result = await runAgent(activeTenantId, run.id);
    if (result.kind !== 'ok') setError(errorMessage(result));
    else if (result.data.applied && result.data.applied.length > 0) {
      setNotice(`Agent hat ${result.data.applied.length} Befund(e) behoben.`);
    } else {
      setNotice('Agent abgeschlossen.');
    }
    setBusy(null);
    await reload();
  }, [activeTenantId, reload]);

  const aggregate = aggregateScores(sites);
  const openRuns = runs.filter((r) => r.status === 'queued' || r.status === 'awaiting_approval');

  return (
    <div className="mt-4 border border-[#333] bg-[#1a1a1a] text-[#e5e5e5]">
      <div className="mx-auto max-w-6xl px-4 py-6 md:py-8">
        {/* Navigation */}
        <nav className="mb-6 flex flex-wrap items-center gap-4 text-sm">
          <Link to="/app" className="inline-flex items-center gap-1 text-[#a3a3a3] hover:text-[#d4a574]">
            <ArrowLeft size={16} /> Übersicht
          </Link>
          <Link to="/app/siteos" className="font-medium text-[#d4a574]">SiteOS</Link>
          <Link to="/app/siteos/modernize" className="text-[#a3a3a3] hover:text-[#d4a574]">Modernisieren</Link>
          <Link to="/settings" className="ml-auto inline-flex items-center gap-1 text-[#a3a3a3] hover:text-[#d4a574]">
            <Settings size={16} /> Einstellungen
          </Link>
        </nav>

        <header className="mb-8">
          <p className="font-mono text-xs uppercase tracking-widest text-[#d4a574]">Zentrales Dashboard</p>
          <h2 className="mt-1 text-2xl font-semibold text-white md:text-3xl">Sync &amp; AI Arbeitsfläche</h2>
          <p className="mt-2 max-w-2xl text-sm text-[#a3a3a3]">
            Projekte, Aufgaben, Verbindungen und Aktivitäten an einem Ort. Nur echte Daten.
          </p>
        </header>

        {error && (
          <div role="alert" className="mb-4 border border-red-900 bg-red-950/40 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="mb-4 border border-[#d4a574]/40 bg-[#d4a574]/10 px-4 py-3 text-sm text-[#d4a574]">
            {notice}
          </div>
        )}

        {/* Kennzahlen — nur wenn Daten vorhanden */}
        <section aria-label="Kennzahlen" className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-5">
          <ScoreTile label="Health" value={aggregate.health} />
          <ScoreTile label="Compliance" value={aggregate.compliance} />
          <ScoreTile label="Performance" value={aggregate.performance} />
          <ScoreTile label="Risk" value={aggregate.risk} higherIsBetter={false} />
          <ScoreTile label="AI Risk" value={aggregate.aiRisk} higherIsBetter={false} />
        </section>

        {/* Projekte / Sites */}
        <Card className="mb-6 border-[#333] bg-[#222]">
          <CardHeader
            title={`Projekte (${sites.length})`}
            subtitle="Websites und Blueprints des aktuellen Mandanten"
            action={
              <Button variant="ghost" size="sm" onClick={() => void reload()} disabled={loading} className="text-[#d4a574]">
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                <span className="ml-1">Aktualisieren</span>
              </Button>
            }
          />
          <CardBody className="p-0">
            {loading ? (
              <p className="px-5 py-6 text-sm text-[#a3a3a3]">Wird geladen …</p>
            ) : !activeTenantId ? (
              <p className="px-5 py-6 text-sm text-[#a3a3a3]">Noch nicht verbunden — kein Mandant ausgewählt.</p>
            ) : sites.length === 0 ? (
              <p className="px-5 py-6 text-sm text-[#a3a3a3]">Noch keine Projekte. Erzeugen Sie oben eine Website.</p>
            ) : (
              <ul className="divide-y divide-[#333]">
                {sites.map((site) => (
                  <li key={site.blueprint_id} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium text-white">{site.name || site.slug}</p>
                      <p className="text-xs text-[#a3a3a3]">{site.status} · v{site.version}</p>
                    </div>
                    <div className="text-xs text-[#a3a3a3]">
                      Health: {site.health ?? '—'} · Risk: {site.risk ?? '—'}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        {/* Aufgaben / Agenten */}
        <Card className="mb-6 border-[#333] bg-[#222]">
          <CardHeader title={`Aufgaben (${openRuns.length} offen)`} subtitle="Agenten-Läufe und Freigaben" />
          <CardBody className="p-0">
            {loading ? (
              <p className="px-5 py-6 text-sm text-[#a3a3a3]">Wird geladen …</p>
            ) : runs.length === 0 ? (
              <p className="px-5 py-6 text-sm text-[#a3a3a3]">Keine Aufgaben. Noch nicht verbunden oder keine Läufe vorhanden.</p>
            ) : (
              <ul className="divide-y divide-[#333]">
                {runs.slice(0, 8).map((run) => (
                  <li key={run.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm text-white">{run.agent}</p>
                      <p className="text-xs text-[#a3a3a3]">{run.status} · {run.severity_max || '—'}</p>
                    </div>
                    {(run.status === 'queued' || run.status === 'awaiting_approval') && (
                      <Button size="sm" onClick={() => void onRunAgent(run)} disabled={busy !== null} className="bg-[#d4a574] text-black hover:bg-[#e0b589]">
                        {busy === run.id ? <Loader2 size={14} className="animate-spin" /> : 'Ausführen'}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        {/* Verbindungen */}
        <Card className="mb-6 border-[#333] bg-[#222]">
          <CardHeader title="Verbindungen" subtitle="Externe Dienste und Integrationen" />
          <CardBody>
            <div className="grid gap-3 sm:grid-cols-2">
              <ConnectionStatus name="Supabase" status={activeTenantId ? 'Verbunden' : 'Noch nicht verbunden'} />
              <ConnectionStatus name="GitHub" status="Noch nicht verbunden" />
              <ConnectionStatus name="Stripe" status="Noch nicht verbunden" />
              <ConnectionStatus name="Cloudflare" status="Noch nicht verbunden" />
            </div>
          </CardBody>
        </Card>

        {/* AI Builder */}
        <Card className="mb-6 border-[#333] bg-[#222]">
          <CardHeader
            title="Website erzeugen"
            subtitle="Beschreibung eingeben — Compliance-Gerüst wird regelbasiert erzeugt."
            action={
              <Link to="/build?kind=website">
                <Button variant="ghost" size="sm" className="text-[#d4a574]">
                  Builder öffnen
                </Button>
              </Link>
            }
          />
          <CardBody>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Erstelle eine Website für einen Zahnarzt in Hamburg."
                className="flex-1 border border-[#444] bg-[#1a1a1a] px-3 py-2 text-sm text-white placeholder:text-[#666] focus:border-[#d4a574] focus:outline-none"
              />
              <Button onClick={() => void onBuild()} disabled={busy !== null || prompt.trim() === ''} className="bg-[#d4a574] text-black hover:bg-[#e0b589]">
                {busy === 'build' ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                <span className="ml-2">Erzeugen</span>
              </Button>
            </div>
          </CardBody>
        </Card>

        {/* Runtime-Scan */}
        <Card className="mb-6 border-[#333] bg-[#222]">
          <CardHeader title="Live-Analyse" subtitle="Adresse scannen auf Compliance, Sicherheit, Performance." />
          <CardBody>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="url"
                value={scanUrl}
                onChange={(e) => setScanUrl(e.target.value)}
                placeholder="https://beispiel.de"
                className="flex-1 border border-[#444] bg-[#1a1a1a] px-3 py-2 text-sm text-white placeholder:text-[#666] focus:border-[#d4a574] focus:outline-none"
              />
              <Button onClick={() => void onScan()} disabled={busy !== null || scanUrl.trim() === ''} className="border border-[#d4a574] text-[#d4a574] hover:bg-[#d4a574]/10">
                {busy === 'scan' ? <Loader2 size={14} className="animate-spin" /> : <Radar size={14} />}
                <span className="ml-2">Scannen</span>
              </Button>
            </div>
          </CardBody>
        </Card>

        {/* Aktivitäten */}
        <Card className="border-[#333] bg-[#222]">
          <CardHeader title="Aktivitäten" subtitle="Letzte Scans" />
          <CardBody className="p-0">
            {scans.length === 0 ? (
              <p className="px-5 py-6 text-sm text-[#a3a3a3]">Keine Aktivitäten. Noch nicht verbunden oder keine Scans.</p>
            ) : (
              <ul className="divide-y divide-[#333]">
                {scans.map((s) => (
                  <li key={s.id} className="px-5 py-3 text-sm">
                    <p className="text-white">{s.url || 'Blueprint-Scan'}</p>
                    <p className="text-xs text-[#a3a3a3]">{s.finding_count} Befunde · {s.status}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function ScoreTile({ label, value, higherIsBetter = true }: { label: string; value: number | null; higherIsBetter?: boolean }) {
  const display = value == null ? '—' : String(Math.round(value));
  return (
    <div className="border border-[#333] bg-[#222] p-3 text-center">
      <p className="text-xs uppercase tracking-wider text-[#a3a3a3]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${value == null ? 'text-[#666]' : higherIsBetter ? 'text-[#d4a574]' : 'text-red-400'}`}>{display}</p>
    </div>
  );
}

function ConnectionStatus({ name, status }: { name: string; status: string }) {
  const connected = status === 'Verbunden';
  return (
    <div className="flex items-center justify-between border border-[#333] bg-[#1a1a1a] px-3 py-2 text-sm">
      <span className="text-white">{name}</span>
      <span className={connected ? 'text-[#d4a574]' : 'text-[#a3a3a3]'}>{status}</span>
    </div>
  );
}

function aggregateScores(sites: SiteOverviewRow[]) {
  const nums = (key: keyof SiteOverviewRow) =>
    sites.map((s) => s[key]).filter((v): v is number => typeof v === 'number');
  const avg = (arr: number[]) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  return {
    health: avg(nums('health')),
    compliance: avg(nums('compliance')),
    performance: avg(nums('performance')),
    risk: avg(nums('risk')),
    aiRisk: avg(nums('ai_risk')),
  };
}
