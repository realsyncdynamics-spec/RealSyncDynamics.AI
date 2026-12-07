// Aktionen des SYNC Agent im rechten Panel (AP-WS2). Erste Aktion über eine
// vorhandene Produkt-API: Begrüßung eines Bots aus ausgewählten
// Landingpage-Angaben vorschlagen und erst nach Freigabe speichern.
//
// Übergabe nur per sichtbarer Auswahl: Gelesen werden ausschließlich die
// Felder, die der Kunde ankreuzt. Andere Tabs werden nicht mitgelesen.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useOptionalTenant } from '../../core/access/TenantProvider';
import { useWorkspaceTasks } from '../../core/workspace/useWorkspaceTasks';
import { HANDOFF_FIELD_LABELS, buildHandoffPreview, handoffAllowedFields } from '../../core/workspace/handoff';
import { listBots, updateBot } from '../bots/api';
import type { Bot } from '../bots/types';
import { OS_FOCUS_RING } from '../../components/governance-os/osChrome';
import { ApprovalCard } from './ApprovalCard';
import {
  GREETING_FIELDS,
  GREETING_MAX_CHARS,
  buildGreetingProposal,
  createTaskFrame,
  runApproved,
  syncActionReducer,
  type SyncActionRequest,
  type SyncActionState,
} from './syncAction';

const PROPOSAL_FIELDS: readonly string[] = handoffAllowedFields('pages', 'voice').filter((f) =>
  (GREETING_FIELDS as readonly string[]).includes(f),
);

let frameCounter = 0;

export function SyncActionsSection() {
  const tenantId = useOptionalTenant()?.activeTenantId ?? null;
  const { tasks, available } = useWorkspaceTasks();
  const sources = useMemo(() => tasks.filter((t) => t.product === 'pages'), [tasks]);
  const [sourceId, setSourceId] = useState('');
  const source = sources.find((t) => t.id === sourceId) ?? sources[0];
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bots, setBots] = useState<Bot[] | null>(null);
  const [botsError, setBotsError] = useState(false);
  const [botId, setBotId] = useState('');
  const [state, dispatch] = useReducer(syncActionReducer, { status: 'idle' } as SyncActionState);
  // Schutz gegen doppeltes Ausführen, unabhängig vom Render-Zeitpunkt.
  const running = useRef(false);

  useEffect(() => setSelected(new Set()), [source?.id]);

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    listBots(tenantId)
      .then((list) => {
        if (!cancelled) setBots(list);
      })
      .catch(() => {
        if (!cancelled) setBotsError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  const preview = source
    ? buildHandoffPreview(source.context ?? {}, 'pages', 'voice').filter((f) => PROPOSAL_FIELDS.includes(f.field))
    : [];
  const bot = bots?.find((b) => b.id === botId) ?? bots?.[0];

  const toggle = (field: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(field)) next.delete(field);
      else next.add(field);
      return next;
    });

  const propose = () => {
    if (!source || !bot) return;
    const fields = PROPOSAL_FIELDS.filter((f) => selected.has(f));
    // Nur die ausgewählten Felder werden gelesen.
    const values: Record<string, unknown> = {};
    for (const f of fields) values[f] = source.context?.[f];
    frameCounter += 1;
    if (!tenantId) return;
    const frame = createTaskFrame({
      id: `frame-${frameCounter}`,
      tenantId,
      purpose: 'Begrüßung des Bots aus Landingpage-Angaben vorschlagen',
      targetProgram: 'voice',
      sources: [{ taskId: source.id, taskTitle: source.title, fields }],
      allowedActions: ['bot.update_greeting'],
    });
    const request: SyncActionRequest = {
      frameId: frame.id,
      tenantId,
      action: 'bot.update_greeting',
      target: { kind: 'bot', id: bot.id, label: bot.name },
      payload: { greeting: buildGreetingProposal(values) },
      previous: bot.greeting,
      dataClasses: fields.map((f) => HANDOFF_FIELD_LABELS[f] ?? f),
    };
    dispatch({ type: 'propose', frame, request });
  };

  const execute = async () => {
    if (running.current) return;
    const next = syncActionReducer(state, { type: 'start' });
    dispatch({ type: 'start' });
    if (next.status !== 'executing') return;
    running.current = true;
    try {
      // Gespeichert wird im freigegebenen Mandanten; runApproved bricht ab,
      // wenn der aktuelle Mandant ein anderer ist.
      const event = await runApproved(
        next,
        async (request) => {
          const saved = await updateBot(request.tenantId, request.target.id, { greeting: request.payload.greeting });
          setBots((list) => list?.map((b) => (b.id === saved.id ? saved : b)) ?? list);
        },
        tenantId,
      );
      dispatch(event);
    } finally {
      running.current = false;
    }
  };

  if (!tenantId) {
    return <p className="p-4 text-xs text-titanium-400">Kein aktiver Workspace. Aktionen brauchen einen Mandanten.</p>;
  }

  return (
    <div className="space-y-4 p-4 text-sm" data-testid="sync-actions">
      <div>
        <h2 className="text-sm font-semibold text-titanium-100">Bot-Begrüßung aus Landingpage</h2>
        <p className="text-xs text-titanium-400">
          Wähle Angaben aus deiner Landingpage-Aufgabe. SYNC schlägt daraus eine Begrüßung vor. Gespeichert wird erst nach
          deiner Freigabe.
        </p>
      </div>

      {(state.status === 'idle' || state.status === 'rejected') && (
        <>
          {!available || !source ? (
            <p className="text-xs text-titanium-400" data-testid="sync-actions-no-source">
              Keine offene Landingpage-Aufgabe mit Angaben gefunden.
            </p>
          ) : (
            <>
              {sources.length > 1 && (
                <label className="block text-xs text-titanium-300">
                  Aus Aufgabe
                  <select
                    className="mt-1 block w-full bg-obsidian-900 border border-titanium-800 p-1.5 text-sm"
                    value={source.id}
                    onChange={(e) => setSourceId(e.target.value)}
                  >
                    {sources.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <fieldset className="space-y-1.5">
                <legend className="text-xs text-titanium-300">Aus „{source.title}“ übernehmen</legend>
                {preview.map((f) => (
                  <label key={f.field} className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      disabled={f.state !== 'ok'}
                      checked={selected.has(f.field)}
                      onChange={() => toggle(f.field)}
                      className="mt-1"
                    />
                    <span className="flex-1">
                      <span className="text-titanium-200">{f.label}</span>
                      <span className="block text-xs text-titanium-400 break-words">
                        {f.state === 'ok' ? f.display : f.state === 'empty' ? '(leer)' : '(nicht übertragbar)'}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            </>
          )}

          {botsError ? (
            <p className="text-xs text-titanium-400">Die Bots konnten nicht geladen werden.</p>
          ) : bots && bots.length === 0 ? (
            <p className="text-xs text-titanium-400">Noch kein Bot angelegt.</p>
          ) : bots ? (
            <label className="block text-xs text-titanium-300">
              Bot
              <select
                className="mt-1 block w-full bg-obsidian-900 border border-titanium-800 p-1.5 text-sm"
                value={bot?.id ?? ''}
                onChange={(e) => setBotId(e.target.value)}
              >
                {bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {state.status === 'rejected' && (
            <p role="alert" className="text-xs text-titanium-200">Diese Aktion liegt außerhalb des Auftrags und wurde nicht vorbereitet.</p>
          )}

          <button
            type="button"
            disabled={!source || !bot || selected.size === 0}
            onClick={propose}
            className={`border border-[var(--brand-champ,#F2C98A)] px-3 py-1.5 text-xs text-titanium-50 disabled:opacity-40 ${OS_FOCUS_RING}`}
          >
            Vorschlag erstellen
          </button>
        </>
      )}

      {(state.status === 'proposed' || state.status === 'approved' || state.status === 'executing') && (
        <ApprovalCard
          title="Begrüßung des Bots ändern"
          target={`Bot „${state.request.target.label}“ – Begrüßung`}
          previous={state.request.previous}
          dataClasses={state.request.dataClasses}
          state={state.status}
          notice={state.status === 'proposed' ? state.notice : null}
          content={
            <textarea
              aria-label="Neue Begrüßung"
              value={state.request.payload.greeting}
              maxLength={GREETING_MAX_CHARS}
              readOnly={state.status === 'executing'}
              onChange={(e) => dispatch({ type: 'edit_payload', greeting: e.target.value })}
              rows={4}
              className="w-full bg-obsidian-900 border border-titanium-800 p-1.5 text-xs text-titanium-100"
            />
          }
          onApprove={() => dispatch({ type: 'approve' })}
          onExecute={() => void execute()}
          onCancel={() => dispatch({ type: 'cancel' })}
        />
      )}

      {state.status === 'done' && (
        <ResultLine text={`Gespeichert: neue Begrüßung für Bot „${state.request.target.label}“.`} onReset={() => dispatch({ type: 'reset' })} />
      )}
      {state.status === 'failed' && <ResultLine text={state.message} onReset={() => dispatch({ type: 'reset' })} />}
      {state.status === 'cancelled' && (
        <ResultLine text="Abgebrochen. Es wurde nichts gespeichert." onReset={() => dispatch({ type: 'reset' })} />
      )}
    </div>
  );
}

function ResultLine({ text, onReset }: { text: string; onReset: () => void }) {
  return (
    <div className="space-y-2">
      <p role="status" className="text-xs text-titanium-200" data-testid="sync-action-result">
        {text}
      </p>
      <button type="button" onClick={onReset} className={`text-xs text-titanium-400 underline underline-offset-2 ${OS_FOCUS_RING}`}>
        Neue Aktion
      </button>
    </div>
  );
}
