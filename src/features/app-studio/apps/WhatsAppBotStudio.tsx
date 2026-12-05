/**
 * WhatsApp Bot im App Studio (ADR 0012, Phase 3).
 *
 * Links: den Bot einstellen (Persona, Begrüßung) und sehen, an welchen
 * WhatsApp-Nummern er hängt. Gespeichert wird über die vorhandene
 * Bot-Datenschicht (`features/bots/api`, RLS auf `tenant_id`).
 *
 * Rechts: Testchat gegen die echte Bot-Laufzeit `bot-chat`. Der
 * WhatsApp-Webhook nutzt dieselbe Regelprüfung (`enforceBotMessage`) und
 * denselben Prompt-Aufbau (`buildBotPrompt`) — die Antworten entsprechen
 * also dem, was über WhatsApp käme. Testnachrichten sind echte Nachrichten:
 * Sie zählen zum Monatskontingent, kosten KI-Budget und erscheinen in der
 * Bot-Inbox. Die Oberfläche sagt das, statt es zu verschweigen.
 *
 * Mandant: `tenantId` aus der Sitzung (AppStudioPage → useTenant()).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, MessageSquare, Save } from 'lucide-react';
import { getSupabase } from '../../../lib/supabase';
import { listBots, listWhatsAppChannels, updateBot } from '../../bots/api';
import type { Bot, WhatsAppChannel } from '../../bots/types';
import { AppStudioLayout } from '../AppStudioLayout';

interface ChatLine {
  role: 'user' | 'assistant' | 'notice';
  text: string;
}

export interface BotChatReply {
  ok: boolean;
  reply?: string;
  policyBlocked?: boolean;
  error?: string;
}

/** Ein Aufruf der Bot-Laufzeit. Exportiert, damit Tests ihn ersetzen können. */
export async function sendBotTestMessage(args: {
  tenantId: string;
  botId: string;
  message: string;
  conversationRef: string;
}): Promise<BotChatReply> {
  const { data, error } = await getSupabase().functions.invoke('bot-chat', {
    body: {
      tenant_id: args.tenantId,
      bot_id: args.botId,
      message: args.message,
      conversation_ref: args.conversationRef,
      contact_label: 'Studio-Test',
    },
  });
  if (error) {
    let message = error.message;
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (body?.message) message = String(body.message);
    } catch {
      /* Antwort ohne JSON — Grundmeldung behalten */
    }
    return { ok: false, error: message };
  }
  const reply = data as { reply?: string; policy_blocked?: boolean } | null;
  return { ok: true, reply: reply?.reply ?? '', policyBlocked: Boolean(reply?.policy_blocked) };
}

function newConversationRef(): string {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`;
  return `studio-test-${id}`;
}

export interface WhatsAppBotStudioProps {
  header: ReactNode;
  tenantId: string;
  compact?: boolean;
  /** Für Tests ersetzbar; Standard ist die echte Bot-Laufzeit. */
  send?: typeof sendBotTestMessage;
}

export function WhatsAppBotStudio({ header, tenantId, compact = false, send = sendBotTestMessage }: WhatsAppBotStudioProps) {
  const [bots, setBots] = useState<Bot[] | null>(null);
  const [channels, setChannels] = useState<WhatsAppChannel[]>([]);
  const [loadError, setLoadError] = useState('');
  const [botId, setBotId] = useState('');
  const [persona, setPersona] = useState('');
  const [greeting, setGreeting] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveNote, setSaveNote] = useState('');
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const conversationRef = useRef(newConversationRef());

  useEffect(() => {
    let alive = true;
    Promise.all([listBots(tenantId), listWhatsAppChannels(tenantId)])
      .then(([loadedBots, loadedChannels]) => {
        if (!alive) return;
        setBots(loadedBots);
        setChannels(loadedChannels);
        const linked = loadedBots.find((b) => loadedChannels.some((c) => c.bot_id === b.id));
        setBotId((linked ?? loadedBots[0])?.id ?? '');
      })
      .catch((cause) => {
        if (!alive) return;
        setBots([]);
        setLoadError(cause instanceof Error ? cause.message : 'Bots konnten nicht geladen werden.');
      });
    return () => {
      alive = false;
    };
  }, [tenantId]);

  const bot = useMemo(() => bots?.find((b) => b.id === botId) ?? null, [bots, botId]);
  const botChannels = useMemo(() => channels.filter((c) => c.bot_id === botId), [channels, botId]);

  // Beim Bot-Wechsel: Formular aus dem gespeicherten Stand, neuer Testverlauf.
  useEffect(() => {
    setPersona(bot?.persona ?? '');
    setGreeting(bot?.greeting ?? '');
    setSaveNote('');
    setLines(bot?.greeting ? [{ role: 'assistant', text: bot.greeting }] : []);
    conversationRef.current = newConversationRef();
  }, [bot?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = bot !== null && (persona !== (bot.persona ?? '') || greeting !== (bot.greeting ?? ''));

  const save = async () => {
    if (!bot) return;
    setSaving(true);
    setSaveNote('');
    try {
      const updated = await updateBot(tenantId, bot.id, { persona: persona.trim() || null, greeting: greeting.trim() || null });
      setBots((all) => (all ?? []).map((b) => (b.id === updated.id ? updated : b)));
      setSaveNote('Gespeichert. Der nächste Testlauf nutzt den neuen Stand.');
    } catch (cause) {
      setSaveNote(cause instanceof Error ? cause.message : 'Speichern fehlgeschlagen.');
    } finally {
      setSaving(false);
    }
  };

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = draft.trim();
      if (!bot || !text || sending) return;
      setDraft('');
      setLines((all) => [...all, { role: 'user', text }]);
      setSending(true);
      const result = await send({ tenantId, botId: bot.id, message: text, conversationRef: conversationRef.current });
      setSending(false);
      if (!result.ok) {
        setLines((all) => [...all, { role: 'notice', text: `Keine Antwort: ${result.error ?? 'unbekannter Fehler'}` }]);
        return;
      }
      setLines((all) => [
        ...all,
        ...(result.policyBlocked ? [{ role: 'notice' as const, text: 'Von der Regelprüfung abgefangen — Standardantwort:' }] : []),
        { role: 'assistant', text: result.reply ?? '' },
      ]);
    },
    [bot, draft, send, sending, tenantId],
  );

  const assistant = (
    <div className="flex min-h-0 flex-1 flex-col gap-4 p-4 sm:p-5">
      <div className="flex items-center gap-2 text-sm font-bold">
        <MessageSquare size={16} className="text-carbon" /> Bot einstellen
      </div>

      {bots === null ? (
        <p className="inline-flex items-center gap-2 text-xs text-titanium-400">
          <Loader2 size={13} className="animate-spin" /> Bots werden geladen …
        </p>
      ) : bots.length === 0 ? (
        <p className="text-xs leading-5 text-titanium-400" data-testid="studio-whatsapp-no-bot">
          {loadError || 'In diesem Workspace gibt es noch keinen Bot.'}{' '}
          <Link to="/app/bots" className="underline underline-offset-4 hover:text-titanium-100">
            Bot anlegen
          </Link>
        </p>
      ) : (
        <>
          <label className="text-[11px] text-titanium-500">
            Bot
            <select
              value={botId}
              onChange={(event) => setBotId(event.target.value)}
              className="mt-1 block w-full border border-titanium-700 bg-obsidian-800 p-2 text-xs text-titanium-50"
            >
              {bots.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {channels.some((c) => c.bot_id === b.id) ? ' · WhatsApp' : ''}
                </option>
              ))}
            </select>
          </label>

          <div className="text-[11px] text-titanium-500" data-testid="studio-whatsapp-channels">
            WhatsApp-Nummern:{' '}
            {botChannels.length === 0 ? (
              <>
                keine verbunden.{' '}
                <Link to="/app/bots/whatsapp" className="underline underline-offset-4 hover:text-titanium-100">
                  Nummer verbinden
                </Link>
              </>
            ) : (
              botChannels
                .map((c) => `${c.display_phone_number ?? c.phone_number_id}${c.is_active ? '' : ' (pausiert)'}`)
                .join(', ')
            )}
          </div>

          <label className="text-[11px] text-titanium-500">
            Persona
            <textarea
              value={persona}
              onChange={(event) => setPersona(event.target.value)}
              rows={5}
              placeholder="z. B. Freundlicher Ansprechpartner eines Malerbetriebs. Nimmt Terminwünsche auf."
              className="mt-1 block w-full resize-none border border-titanium-700 bg-obsidian-800 p-2 text-xs text-titanium-50 placeholder-titanium-600 focus:border-carbon focus:outline-none"
            />
          </label>
          <label className="text-[11px] text-titanium-500">
            Begrüßung
            <input
              value={greeting}
              onChange={(event) => setGreeting(event.target.value)}
              className="mt-1 block w-full border border-titanium-700 bg-obsidian-800 p-2 text-xs text-titanium-50 focus:border-carbon focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!dirty || saving}
            className="inline-flex items-center justify-center gap-2 border border-titanium-700 bg-titanium-800 px-3 py-2.5 text-xs font-bold text-titanium-50 disabled:opacity-40"
          >
            <Save size={13} /> {saving ? 'Speichert …' : 'Änderungen speichern'}
          </button>
          {saveNote && (
            <p className="text-[11px] text-titanium-400" role="status">
              {saveNote}
            </p>
          )}
        </>
      )}
    </div>
  );

  const preview = (
    <>
      <div className="mb-3 font-mono text-[10px] uppercase tracking-widest text-titanium-500">
        Testchat · echte Bot-Laufzeit
      </div>
      <ol
        className="flex min-h-[50vh] flex-1 flex-col gap-2 overflow-auto border border-titanium-800 bg-obsidian-900 p-3"
        data-testid="studio-whatsapp-chat"
        aria-live="polite"
      >
        {lines.length === 0 && (
          <li className="m-auto text-xs text-titanium-500">
            {bot ? 'Schreiben Sie unten eine Nachricht, wie ein Kunde es über WhatsApp täte.' : 'Kein Bot gewählt.'}
          </li>
        )}
        {lines.map((line, index) => (
          <li
            key={index}
            className={
              line.role === 'user'
                ? 'max-w-[80%] self-end border border-titanium-700 bg-obsidian-800 px-3 py-2 text-xs text-titanium-50'
                : line.role === 'assistant'
                  ? 'max-w-[80%] self-start border border-titanium-800 px-3 py-2 text-xs text-titanium-100'
                  : 'self-center font-mono text-[10px] text-amber-600'
            }
          >
            {line.text}
          </li>
        ))}
        {sending && (
          <li className="inline-flex items-center gap-2 self-start text-[11px] text-titanium-500">
            <Loader2 size={12} className="animate-spin" /> Bot antwortet …
          </li>
        )}
      </ol>
      <form onSubmit={(event) => void submit(event)} className="mt-3 flex gap-2">
        <label htmlFor="studio-whatsapp-input" className="sr-only">
          Testnachricht
        </label>
        <input
          id="studio-whatsapp-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={!bot}
          placeholder="z. B. Haben Sie nächste Woche einen Termin frei?"
          className="flex-1 border border-titanium-700 bg-obsidian-800 p-2 text-xs text-titanium-50 placeholder-titanium-600 focus:border-carbon focus:outline-none"
        />
        <button
          type="submit"
          disabled={!bot || !draft.trim() || sending}
          className="border border-titanium-700 bg-titanium-800 px-3 text-xs font-bold text-titanium-50 disabled:opacity-40"
        >
          Senden
        </button>
      </form>
      <p className="mt-3 text-[11px] leading-5 text-titanium-400" data-testid="studio-whatsapp-cost-note">
        Testnachrichten laufen über die echte Bot-Laufzeit: Sie zählen zum Monatskontingent, verbrauchen KI-Budget und
        erscheinen in der{' '}
        <Link to="/app/bots/inbox" className="underline underline-offset-4 hover:text-titanium-100">
          Bot-Inbox
        </Link>{' '}
        als „Studio-Test“. Über WhatsApp selbst wird nichts gesendet.
      </p>
    </>
  );

  return (
    <AppStudioLayout
      header={header}
      assistant={assistant}
      preview={preview}
      compact={compact}
      testId="studio-app-whatsapp-bot"
    />
  );
}
