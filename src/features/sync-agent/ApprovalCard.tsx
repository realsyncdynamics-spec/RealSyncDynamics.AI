// Freigabekarte (AP-WS2): gemeinsame Komponente für jede Änderung oder
// externe Aktion des SYNC Agent. Zeigt Ziel, Inhalt, Datenklassen und dass
// die Freigabe genau einmal und nur für diesen Inhalt gilt.
// Vorlage: approvalCard im Browser-OS-Prototyp.
import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { OS_FOCUS_RING } from '../../components/governance-os/osChrome';

export interface ApprovalCardProps {
  /** Was passiert, in einem Satz. */
  title: string;
  /** Ziel der Aktion, z. B. „Bot Empfang – Begrüßung“. */
  target: string;
  /** Bisheriger Inhalt, nur zur Anzeige. */
  previous?: string | null;
  /** Neuer Inhalt (Anzeige oder Eingabefeld). */
  content: ReactNode;
  dataClasses: readonly string[];
  state: 'proposed' | 'approved' | 'executing';
  notice?: string | null;
  /** Freigabe wird gerade auf dem Server angelegt. */
  busy?: boolean;
  onApprove: () => void;
  onExecute: () => void;
  onCancel: () => void;
}

export function ApprovalCard({
  title,
  target,
  previous,
  content,
  dataClasses,
  state,
  notice,
  busy = false,
  onApprove,
  onExecute,
  onCancel,
}: ApprovalCardProps) {
  return (
    <section
      className="border border-titanium-800 bg-obsidian-950 p-3 space-y-3 text-sm"
      aria-labelledby="approval-card-title"
      data-testid="approval-card"
      data-state={state}
    >
      <header className="flex items-start gap-2">
        <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0 text-[var(--brand-champ,#F2C98A)]" aria-hidden="true" />
        <div>
          <h3 id="approval-card-title" className="font-semibold text-titanium-50">{title}</h3>
          <p className="text-xs text-titanium-400">Freigabe nötig. Ohne deine Freigabe passiert nichts.</p>
        </div>
      </header>

      <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1.5 text-xs">
        <dt className="font-mono uppercase tracking-wider text-titanium-500">Ziel</dt>
        <dd className="text-titanium-100" data-testid="approval-target">{target}</dd>
        {previous !== undefined && (
          <>
            <dt className="font-mono uppercase tracking-wider text-titanium-500">Bisher</dt>
            <dd className="text-titanium-300 break-words">{previous || '(leer)'}</dd>
          </>
        )}
        <dt className="font-mono uppercase tracking-wider text-titanium-500">Neu</dt>
        <dd className="text-titanium-100 break-words">{content}</dd>
        <dt className="font-mono uppercase tracking-wider text-titanium-500">Daten</dt>
        <dd className="text-titanium-300" data-testid="approval-data-classes">
          {dataClasses.length > 0 ? dataClasses.join(', ') : 'keine übernommenen Daten'}
        </dd>
      </dl>

      <p className="text-[11px] text-titanium-400">
        Die Freigabe gilt genau einmal und nur für diesen Inhalt. Ändert sich der Inhalt, frage ich erneut.
      </p>
      {notice && (
        <p role="status" className="text-xs text-[var(--brand-champ,#F2C98A)]" data-testid="approval-notice">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {state === 'proposed' && (
          <button
            type="button"
            onClick={onApprove}
            disabled={busy}
            aria-busy={busy}
            className={`border border-[var(--brand-champ,#F2C98A)] px-3 py-1.5 text-xs text-titanium-50 disabled:opacity-40 ${OS_FOCUS_RING}`}
          >
            {busy ? 'Wird freigegeben …' : 'Freigeben'}
          </button>
        )}
        {state === 'approved' && (
          <button
            type="button"
            onClick={onExecute}
            className={`bg-[var(--brand-champ,#F2C98A)] px-3 py-1.5 text-xs font-medium text-obsidian-950 ${OS_FOCUS_RING}`}
          >
            Jetzt speichern
          </button>
        )}
        {state !== 'executing' ? (
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className={`border border-titanium-700 disabled:opacity-40 px-3 py-1.5 text-xs text-titanium-300 hover:text-titanium-100 ${OS_FOCUS_RING}`}
          >
            {state === 'approved' ? 'Freigabe widerrufen' : 'Abbrechen'}
          </button>
        ) : (
          <span role="status" className="text-xs text-titanium-300">Wird gespeichert …</span>
        )}
      </div>
    </section>
  );
}
