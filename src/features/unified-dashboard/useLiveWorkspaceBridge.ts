import { useCallback, useEffect, useState } from 'react';
import { useOptionalTenant } from '../../core/access/TenantProvider';
import { readPendingAudit } from '../../core/onboarding/claimAudit';
import { readLeadContext } from '../audit/leadContext';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { sha256Hex } from '../../lib/provenance';
import { registerProvenance } from '../provenance/provenanceApi';
import {
  approveAgentRun,
  buildSite,
  errorMessage as siteOsErrorMessage,
  generateHeroImage,
  listAgentRuns,
  listScans,
  listSites,
  runAgent,
  runScan,
  type AgentRunRow,
  type HeroImageResult,
  type ScanRow,
  type SiteOverviewRow,
} from '../siteos/siteOsApi';
import { createBot, listBots, listConversations } from '../bots/api';
import type { Bot } from '../bots/types';
import { listWebsitesForTenant } from '../governance/scans/scansApi';
import { loadGovernanceActivation } from '../activation/activationApi';
import { fetchTenantDocuments } from '../governance/documents/documentsApi';
import { SITEOS_AI_IMAGE_ENABLED } from '../../config/siteosAiImage';
import type { HeroMediaRatio } from '../../../packages/siteos-core/src/index';

export interface SavedWorkflowSummary {
  id: string;
  title: string;
  is_active: boolean;
  run_count: number;
}

export interface FunnelHandoffContext {
  domain: string | null;
  auditId: string | null;
}

export interface LiveWorkspaceInventory {
  loading: boolean;
  hasTenant: boolean;
  tenantId: string | null;
  tenantName: string | null;
  activationComplete: boolean;
  guidePercent: number | null;
  sites: SiteOverviewRow[];
  siteScans: ScanRow[];
  siteAgentRuns: AgentRunRow[];
  bots: Bot[];
  inboxConversationCount: number | null;
  workflows: SavedWorkflowSummary[];
  websiteCount: number | null;
  generatedDocCount: number | null;
  funnel: FunnelHandoffContext;
}

export function useLiveWorkspaceBridge() {
  const tenantCtx = useOptionalTenant();
  const activeTenantId = tenantCtx?.activeTenantId ?? null;
  const tenantSummary = tenantCtx?.tenants.find((t) => t.tenantId === activeTenantId) ?? null;

  const [loading, setLoading] = useState(false);
  const [activationComplete, setActivationComplete] = useState(false);
  const [guidePercent, setGuidePercent] = useState<number | null>(null);
  const [sites, setSites] = useState<SiteOverviewRow[]>([]);
  const [siteScans, setSiteScans] = useState<ScanRow[]>([]);
  const [siteAgentRuns, setSiteAgentRuns] = useState<AgentRunRow[]>([]);
  const [bots, setBots] = useState<Bot[]>([]);
  const [inboxConversationCount, setInboxConversationCount] = useState<number | null>(null);
  const [workflows, setWorkflows] = useState<SavedWorkflowSummary[]>([]);
  const [websiteCount, setWebsiteCount] = useState<number | null>(null);
  const [generatedDocCount, setGeneratedDocCount] = useState<number | null>(null);

  const [funnel] = useState<FunnelHandoffContext>(() => {
    const lead = readLeadContext();
    const pending = readPendingAudit();
    let urlDomain: string | null = null;
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      urlDomain = sp.get('domain')?.trim() || null;
    }
    return {
      domain: urlDomain ?? pending?.domain ?? lead?.domain ?? null,
      auditId: pending?.audit_id ?? null,
    };
  });

  const refreshInventory = useCallback(async () => {
    if (!activeTenantId || !isSupabaseConfigured()) {
      setSites([]);
      setSiteScans([]);
      setSiteAgentRuns([]);
      setBots([]);
      setInboxConversationCount(null);
      setWorkflows([]);
      setWebsiteCount(null);
      setGeneratedDocCount(null);
      setActivationComplete(false);
      setGuidePercent(null);
      return;
    }

    setLoading(true);
    const sb = getSupabase();

    const [
      sitesRes,
      scansRes,
      runsRes,
      botsRes,
      convRes,
      wfRes,
      webRes,
      docRes,
      actRes,
      guideRes,
    ] = await Promise.allSettled([
      listSites(activeTenantId),
      listScans(activeTenantId, 8),
      listAgentRuns(activeTenantId),
      listBots(activeTenantId),
      listConversations(activeTenantId, 50),
      sb
        .from('workflows')
        .select('id,title,is_active,run_count')
        .eq('tenant_id', activeTenantId)
        .order('created_at', { ascending: false })
        .limit(12),
      listWebsitesForTenant(activeTenantId),
      fetchTenantDocuments(activeTenantId),
      loadGovernanceActivation(activeTenantId),
      sb
        .from('workspace_onboarding_state')
        .select('completed_steps')
        .eq('tenant_id', activeTenantId)
        .limit(1)
        .maybeSingle(),
    ]);

    setSites(sitesRes.status === 'fulfilled' ? sitesRes.value : []);
    setSiteScans(scansRes.status === 'fulfilled' ? scansRes.value : []);
    setSiteAgentRuns(runsRes.status === 'fulfilled' ? runsRes.value : []);
    setBots(botsRes.status === 'fulfilled' ? botsRes.value : []);
    setInboxConversationCount(convRes.status === 'fulfilled' ? convRes.value.length : null);

    if (wfRes.status === 'fulfilled' && !wfRes.value.error) {
      setWorkflows((wfRes.value.data as SavedWorkflowSummary[]) ?? []);
    } else {
      setWorkflows([]);
    }

    setWebsiteCount(webRes.status === 'fulfilled' ? webRes.value.length : null);
    setGeneratedDocCount(docRes.status === 'fulfilled' ? docRes.value.length : null);
    setActivationComplete(
      actRes.status === 'fulfilled' && actRes.value?.status === 'activated',
    );

    if (
      guideRes.status === 'fulfilled' &&
      !guideRes.value.error &&
      Array.isArray(guideRes.value.data?.completed_steps)
    ) {
      const done = guideRes.value.data.completed_steps.length;
      setGuidePercent(Math.min(100, Math.round((done / 5) * 100)));
    } else {
      setGuidePercent(null);
    }

    setLoading(false);
  }, [activeTenantId]);

  useEffect(() => {
    void refreshInventory();
  }, [refreshInventory]);

  /** Speichert einen SiteOS-Entwurf real im Mandanten (`siteos/builder` Edge Function) → `/builder/:slug`. */
  const saveSiteToTenant = useCallback(
    async (
      prompt: string,
    ): Promise<{ ok: true; slug: string; version: number } | { ok: false; message: string }> => {
      if (!activeTenantId || !isSupabaseConfigured()) {
        return { ok: false, message: 'Bitte anmelden, um die Seite dauerhaft im Workspace zu speichern.' };
      }
      const res = await buildSite({ tenant_id: activeTenantId, prompt: prompt.trim() });
      if (res.kind !== 'ok') {
        return { ok: false, message: siteOsErrorMessage(res) };
      }
      await refreshInventory();
      return { ok: true, slug: res.data.slug, version: res.data.version };
    },
    [activeTenantId, refreshInventory],
  );

  /** Legt einen echten Konversations-/Empfangs-Bot in `public.bots` für den aktiven Mandanten an. */
  const createBotInTenant = useCallback(
    async (
      name: string,
      description: string,
    ): Promise<{ ok: true; botId: string } | { ok: false; message: string }> => {
      if (!activeTenantId || !isSupabaseConfigured()) {
        return { ok: false, message: 'Bitte anmelden, um einen Bot im Workspace anzulegen.' };
      }
      try {
        const created = await createBot({
          tenant_id: activeTenantId,
          name: name.trim(),
          description: description.trim() || null,
          channel: 'chat',
          capabilities: { appointments: true, orders: false },
        });
        await refreshInventory();
        return { ok: true, botId: created.id };
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : 'Bot-Anlage fehlgeschlagen.' };
      }
    },
    [activeTenantId, refreshInventory],
  );

  /** Legt einen echten Workflow-Entwurf in `public.workflows` für den aktiven Mandanten an. */
  const createWorkflowInTenant = useCallback(
    async (
      title: string,
      description: string,
    ): Promise<{ ok: true } | { ok: false; message: string }> => {
      if (!activeTenantId || !isSupabaseConfigured()) {
        return { ok: false, message: 'Bitte anmelden, um den Workflow im Workspace zu speichern.' };
      }
      try {
        const sb = getSupabase();
        const { data: auth } = await sb.auth.getUser();
        if (!auth.user) {
          return { ok: false, message: 'Keine aktive Benutzersitzung gefunden.' };
        }
        const { error } = await sb.from('workflows').insert({
          tenant_id: activeTenantId,
          owner_id: auth.user.id,
          title: title.trim(),
          description: description.trim() || null,
          trigger_config: { source: 'unified-dashboard' },
          actions_config: [],
          is_active: false,
        });
        if (error) return { ok: false, message: error.message };
        await refreshInventory();
        return { ok: true };
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : 'Workflow konnte nicht angelegt werden.' };
      }
    },
    [activeTenantId, refreshInventory],
  );

  /** Berechnet echten Web-Crypto SHA-256 Hash im Browser und registriert ihn optional in CreatorSeal (`provenanceApi`). */
  const hashAndRegisterAsset = useCallback(
    async (
      assetRef: string,
      bytes: Uint8Array,
    ): Promise<{ digest: string; registered: boolean; note: string }> => {
      const digest = await sha256Hex(bytes);
      if (!activeTenantId || !isSupabaseConfigured()) {
        return {
          digest,
          registered: false,
          note: 'SHA-256 lokal per Web Crypto berechnet. Nach Anmeldung im CreatorSeal-Register speicherbar.',
        };
      }
      const r = await registerProvenance({
        tenant_id: activeTenantId,
        asset_ref: assetRef.trim(),
        content_sha256: digest,
      });
      if (r.kind === 'ok') {
        return {
          digest,
          registered: true,
          note: `Im Mandanten registriert (Seq. ${r.data.seq} · Event-Hash ${r.data.event_hash.slice(0, 14)}…).`,
        };
      }
      const errNote = 'message' in r && r.message ? r.message : r.kind;
      return {
        digest,
        registered: false,
        note: `SHA-256 berechnet (${errNote}). Öffnen Sie /app/provenance für Details.`,
      };
    },
    [activeTenantId],
  );

  /**
   * KI-Bild für die Studio-Kachel „Bilder“ (AP-GS-02): derselbe Gateway-Weg wie
   * das Hero-Bildfeld (`op: 'generate_image'`). Ohne Schalter nicht angeboten.
   */
  const generateStudioImage = useCallback(
    async (args: { prompt: string; ratio: HeroMediaRatio; alt: string }): Promise<HeroImageResult> => {
      if (!activeTenantId || !isSupabaseConfigured()) {
        return { kind: 'error', code: 'NO_TENANT', message: 'Bitte anmelden, um Bilder im Workspace zu erzeugen.' };
      }
      return generateHeroImage({ tenantId: activeTenantId, ...args });
    },
    [activeTenantId],
  );

  /** Führt einen echten Live-Website-Scan (`siteos/scan`) für den aktiven Mandanten aus. */
  const runLiveSiteScan = useCallback(
    async (
      url: string,
    ): Promise<{ ok: true; health: number; findingsCount: number } | { ok: false; message: string }> => {
      if (!activeTenantId || !isSupabaseConfigured()) {
        return { ok: false, message: 'Bitte anmelden, um einen Live-Scan im Mandanten zu speichern.' };
      }
      const res = await runScan({
        tenant_id: activeTenantId,
        url: url.trim(),
        trigger: 'manual',
      });
      if (res.kind !== 'ok') {
        return { ok: false, message: siteOsErrorMessage(res) };
      }
      await refreshInventory();
      return {
        ok: true,
        health: res.data.scores.health,
        findingsCount: res.data.findings.length,
      };
    },
    [activeTenantId, refreshInventory],
  );

  /** Gibt einen wartenden SiteOS-Agentenlauf frei (falls nötig) und führt ihn aus. */
  const executeSiteAgentRun = useCallback(
    async (
      run: AgentRunRow,
    ): Promise<{ ok: true; note: string } | { ok: false; message: string }> => {
      if (!activeTenantId || !isSupabaseConfigured()) {
        return { ok: false, message: 'Kein aktiver Mandant.' };
      }
      if (run.status === 'awaiting_approval') {
        const approval = await approveAgentRun(activeTenantId, run.id);
        if (approval.kind !== 'ok') {
          return { ok: false, message: siteOsErrorMessage(approval) };
        }
      }
      const res = await runAgent(activeTenantId, run.id);
      if (res.kind !== 'ok') {
        return { ok: false, message: siteOsErrorMessage(res) };
      }
      await refreshInventory();
      const fixed = res.data.applied?.length ?? 0;
      return {
        ok: true,
        note:
          fixed > 0
            ? `${fixed} Befund(e) behoben und neue Version gespeichert.`
            : 'Agentenlauf abgeschlossen.',
      };
    },
    [activeTenantId, refreshInventory],
  );

  const inventory: LiveWorkspaceInventory = {
    loading,
    hasTenant: Boolean(activeTenantId),
    tenantId: activeTenantId,
    tenantName: tenantSummary?.name ?? null,
    activationComplete,
    guidePercent,
    sites,
    siteScans,
    siteAgentRuns,
    bots,
    inboxConversationCount,
    workflows,
    websiteCount,
    generatedDocCount,
    funnel,
  };

  return {
    inventory,
    refreshInventory,
    saveSiteToTenant,
    runLiveSiteScan,
    executeSiteAgentRun,
    createBotInTenant,
    createWorkflowInTenant,
    hashAndRegisterAsset,
    generateStudioImage: SITEOS_AI_IMAGE_ENABLED ? generateStudioImage : undefined,
  };
}
