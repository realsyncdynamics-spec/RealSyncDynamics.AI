// Hinweis im Builder, wenn das Recht zum Veröffentlichen (`siteos.publish`)
// fehlt — M1 L3, Variante A. Nur Führung: Die Prüfung bleibt serverseitig im
// Publish-Gate. Kein Preis, kein Betrag in dieser Datei; Plan und Link kommen
// aus `decidePublishAction()` (shared/pricing.ts).

import type { ReactElement } from 'react';
import { ArrowRight, Loader2, Lock, RefreshCw, X } from 'lucide-react';
import type { Plan } from '@/shared/pricing';

export interface PublishUpsellNoticeProps {
  plan: Plan;
  /** Ziel aus `publishCheckoutHref()` — Abo-Checkout oder Anfrage. */
  href: string;
  /** Das Publish-Gate hat die Anfrage mit „siteos.publish fehlt" abgelehnt. */
  deniedByServer: boolean;
  /** Rückkehr aus dem Checkout, Recht aber noch nicht aktiv. */
  returnedFromCheckout: boolean;
  reloading: boolean;
  onStartCheckout: () => void;
  onReload: () => void;
  onDismiss: () => void;
}

export function PublishUpsellNotice({
  plan, href, deniedByServer, returnedFromCheckout, reloading, onStartCheckout, onReload, onDismiss,
}: PublishUpsellNoticeProps): ReactElement {
  const isCheckout = href.startsWith('/checkout/');
  const ctaLabel = isCheckout
    ? `${plan.name}-Abo abschließen, um zu veröffentlichen`
    : `${plan.name} anfragen, um zu veröffentlichen`;

  return (
    <section
      role="status"
      aria-live="polite"
      data-testid="publish-upsell"
      data-plan={plan.id}
      data-server-denied={deniedByServer ? 'true' : 'false'}
      className="border-b border-amber-200 bg-amber-50 px-3 py-3 text-[#111827] sm:px-6"
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          <Lock size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
          <div className="min-w-0">
            <h2 className="text-sm font-bold">
              {returnedFromCheckout
                ? 'Veröffentlichen ist noch nicht freigeschaltet'
                : 'Zum Veröffentlichen fehlt ein Recht'}
            </h2>
            {returnedFromCheckout ? (
              <p className="mt-1 text-xs leading-5 text-black/70">
                Sie kommen aus dem Checkout zurück, das Recht <code className="font-mono">siteos.publish</code> ist
                in diesem Workspace aber noch nicht aktiv. Die Abo-Synchronisierung kann einen Moment dauern —
                laden Sie die Rechte dann neu.
              </p>
            ) : (
              <p className="mt-1 text-xs leading-5 text-black/70">
                {deniedByServer ? 'Das Publish Gate hat die Anfrage abgelehnt: ' : ''}
                Ihrem Workspace fehlt das Recht <code className="font-mono">siteos.publish</code>. Der Builder-Kauf
                (Governance Launch) enthält es nicht; es gehört zum {plan.name}-Abo. Bearbeiten, Speichern und Ihre
                Versionen bleiben unverändert. Preis und Bedingungen sehen Sie im Checkout, bevor Sie abschließen;
                danach geht es zurück in diesen Builder.
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {returnedFromCheckout && (
            <button
              type="button"
              onClick={onReload}
              disabled={reloading}
              data-testid="publish-upsell-reload"
              className="inline-flex items-center gap-2 rounded-lg border border-black/[.12] bg-white px-3 py-2 text-xs font-bold disabled:opacity-40"
            >
              {reloading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Rechte neu laden
            </button>
          )}
          <button
            type="button"
            onClick={onStartCheckout}
            data-testid="publish-upsell-cta"
            data-href={href}
            className="inline-flex items-center gap-2 rounded-lg bg-[#111827] px-3 py-2 text-xs font-bold text-white"
          >
            {ctaLabel} <ArrowRight size={14} />
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Hinweis schließen"
            className="rounded-lg p-2 text-black/55 hover:bg-black/[.05]"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </section>
  );
}
