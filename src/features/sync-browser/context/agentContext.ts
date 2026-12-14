// SYNC Browser — Kontext für SYNC aus der Arbeitsfläche (AP-01, Ebene 1).
//
// Eigene Programme melden ihren Zustand strukturiert an: aktives Produkt,
// ausgewähltes Objekt, Version, zulässige Felder und registrierte Aktionen.
// Daraus baut SYNC den Modellkontext. Zwei Regeln sind fest:
//
//   1. Nur der aktive Produkt-Tab liefert Kontext. Ein geöffneter Tab allein
//      macht weder seine Daten noch andere Tabs zum Modellkontext.
//   2. Externe Tabs liefern ohne serverseitige Freigabe nichts: keine URL,
//      keinen Seiteninhalt, keinen Screenshot. Ihr `agentAccess` ist in AP-01
//      immer `none`.
//
// Dies ist Ebene 1 (Schutz in SYNC). Sie ersetzt keine serverseitige Prüfung:
// Jede registrierte Aktion wird im Backend mit denselben fachlichen Rechten
// geprüft wie eine menschliche Bedienung (Ebene 2, AP-03). Die Anbindung an
// den Assistenten folgt mit dem Pilotprogramm.

import type { ProgramId } from '../../../core/workspace/programs';
import type { SyncTabsState } from '../tabs/syncTabs';

/** Eine registrierte Programmfunktion, die SYNC vorschlagen darf. */
export interface RegisteredProductAction {
  /** Stabiler Bezeichner, serverseitig im Aktionskatalog hinterlegt. */
  readonly id: string;
  readonly label: string;
}

export interface ProductContext {
  /** Programm aus dem gemeinsamen Programmregister (`programs.ts`). */
  readonly product: ProgramId;
  /** Route, zu der dieser Kontext gehört; Kontext anderer Routen wird ignoriert. */
  readonly route: string;
  readonly objectType?: string;
  readonly objectId?: string;
  readonly objectVersion?: string;
  /** Feldnamen, die SYNC lesen darf. Werte bleiben im Programm. */
  readonly readableFields: readonly string[];
  readonly actions: readonly RegisteredProductAction[];
}

export type AgentWorkspaceContext =
  | { readonly kind: 'product'; readonly context: ProductContext | null }
  | { readonly kind: 'remote'; readonly agentAccess: 'none' };

/**
 * Kontext, den SYNC für die aktuelle Arbeitsfläche erhalten darf.
 *
 * `productContexts` ist nach Route geschlüsselt; nur der Eintrag der aktuellen
 * Route zählt. Ein externer aktiver Tab ergibt nie Inhalt oder Adresse.
 */
export function buildAgentWorkspaceContext(
  tabs: SyncTabsState,
  currentRoute: string,
  productContexts: ReadonlyMap<string, ProductContext>,
): AgentWorkspaceContext {
  if (tabs.active.kind === 'remote') {
    return { kind: 'remote', agentAccess: 'none' };
  }
  const context = productContexts.get(currentRoute);
  if (!context || context.route !== currentRoute) {
    return { kind: 'product', context: null };
  }
  return {
    kind: 'product',
    context: {
      product: context.product,
      route: context.route,
      objectType: context.objectType,
      objectId: context.objectId,
      objectVersion: context.objectVersion,
      readableFields: [...context.readableFields],
      actions: context.actions.map((a) => ({ id: a.id, label: a.label })),
    },
  };
}
