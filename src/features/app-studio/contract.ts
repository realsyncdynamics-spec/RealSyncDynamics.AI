/**
 * App Studio — Vertrag jeder App im Dashboard (ADR 0012, Phase 2).
 *
 * Ein Manifest beschreibt, wie eine App im gemeinsamen Studio erscheint:
 * Assistent links, Vorschau rechts, Kopfzeile mit Status, Workspace,
 * KI-Verbrauch und Freigaben. Es VERWEIST auf bestehende Quellen statt sie zu
 * kopieren:
 *   - Status     → `src/product/implementation-status.ts` (`statusRef`)
 *   - Rechte     → Entitlement-Keys aus `shared/pricing.ts`
 *   - Preise     → gar nicht; Kosten kommen gemessen aus dem Verbrauch
 *
 * Sicherheitsrelevanz: Der Mandant kommt immer aus der Sitzung
 * (`useTenant().activeTenantId`), nie aus URL oder Query. Die Sperre im
 * Browser ist Anzeige — durchgesetzt wird serverseitig (Entitlement-Gates der
 * Edge Functions).
 *
 * Reine Datei ohne React, damit sie direkt testbar ist.
 */

import type { EntitlementKey } from '@/shared/pricing';
import type { BuildProjectKind } from '../build-studio/contract';

/** Modi des Assistenten. Eine App bietet nur, was sie wirklich kann. */
export type StudioMode = 'chat' | 'research' | 'agent' | 'build';

/**
 * Womit der Assistent arbeitet.
 *  - `siteos-refine`: regelbasierte SiteOS-Engine (`packages/siteos-core`),
 *    kein KI-Modell — die Oberfläche sagt das so.
 *  - `ai-gateway`: Modellaufruf über die Edge Function `ai-gateway`
 *    (PDP, Evidence, Verbrauchszähler). Profil statt Anbieter-Key.
 *  - `bot-runtime`: echte Bot-Laufzeit (`bot-chat`): Regelprüfung vor jeder
 *    Antwort, Monatskontingent, KI-Budget, Speicherung in der Bot-Inbox.
 */
export type StudioAssistantEngine =
  | { kind: 'siteos-refine' }
  | { kind: 'ai-gateway'; promptKey: string; defaultProfile: 'auto' | string }
  | { kind: 'bot-runtime' }
  /** Registrierte Governance-Agenten (`enterprise-ai-os-agents-run`). */
  | { kind: 'agent-runtime' }
  /** Regelbasierte Berichtserzeugung ohne KI-Modell. */
  | { kind: 'report' }
  /** Nachweisablage mit lokal berechnetem Hash und Ketten-Prüfung. */
  | { kind: 'evidence-chain' };

/** Datenklasse der App — maßgeblich ist die serverseitige Einstufung. */
export type StudioDataClass = 'public' | 'internal' | 'personal';

export type StudioPreview =
  | { kind: 'site'; buildKind: BuildProjectKind }
  | { kind: 'code'; buildKind: BuildProjectKind }
  | { kind: 'external'; origin: string; mode: 'link' | 'api' }
  /** Testchat gegen die Bot-Laufzeit. */
  | { kind: 'bot-chat' }
  /** Ergebnis eines Agenten-Laufs. */
  | { kind: 'agent-result' }
  /** Vorschau eines erzeugten Berichts vor dem Download. */
  | { kind: 'report-preview' }
  /** Zeitleiste und Ketten-Prüfung des Evidence Vault. */
  | { kind: 'evidence-timeline' }
  | { kind: 'planned' };

export interface StudioApproval {
  /** Was freigegeben werden muss, in Worten für die Kopfzeile. */
  label: string;
  /** Wer freigibt. */
  by: 'owner_admin' | 'policy' | 'none';
}

export interface StudioAppManifest {
  id: string;
  name: string;
  /** Kurzer Satz unter dem Namen. */
  summary: string;
  /** Eintrag in `IMPLEMENTATION_ITEMS` — einzige Statusquelle. */
  statusRef: string;
  assistant: {
    engine: StudioAssistantEngine;
    modes: readonly StudioMode[];
    dataClass: StudioDataClass;
  };
  preview: StudioPreview;
  /** Jeder Key muss gewährt sein, sonst sichtbar gesperrt. */
  entitlements: readonly EntitlementKey[];
  approvals: readonly StudioApproval[];
  /** Bestehende Vollansicht der App, falls es eine gibt. */
  fullViewHref?: string;
}

export const STUDIO_ROUTE_PREFIX = '/app/studio';
/** Höchstens so viele Apps nebeneinander (Auftrag: „bis zu drei“). */
export const STUDIO_MAX_SPLIT = 3;

export function studioHref(appId: string, withIds: readonly string[] = []): string {
  const base = `${STUDIO_ROUTE_PREFIX}/${encodeURIComponent(appId)}`;
  return withIds.length > 0
    ? `${base}?with=${withIds.map(encodeURIComponent).join(',')}`
    : base;
}

/**
 * Welche Apps nebeneinander stehen. Die Haupt-App aus dem Pfad steht immer
 * vorn; `?with=` ergänzt bekannte Apps, ohne Duplikate, höchstens bis
 * `STUDIO_MAX_SPLIT`. Unbekannte IDs fallen still weg — sie sind kein Fehler
 * des Nutzers, sondern ein veralteter Link.
 */
export function resolveStudioColumns(
  primaryId: string,
  withParam: string | null,
  isKnown: (id: string) => boolean,
): string[] {
  const columns: string[] = [primaryId];
  const extra = (withParam ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  for (const id of extra) {
    if (columns.length >= STUDIO_MAX_SPLIT) break;
    if (columns.includes(id) || !isKnown(id)) continue;
    columns.push(id);
  }
  return columns;
}

/**
 * Mandant des Studios. Absichtlich ohne Parameter für URL oder Query: Eine
 * Mandanten-ID im Link (`?tenant=…`) hat hier keinen Weg hinein.
 */
export function studioTenantFromSession(session: { activeTenantId: string | null }): string | null {
  const id = session.activeTenantId?.trim() ?? '';
  return id === '' ? null : id;
}
