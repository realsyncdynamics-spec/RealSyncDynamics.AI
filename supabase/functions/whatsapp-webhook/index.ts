// whatsapp-webhook — WhatsApp-Business-Kanal für Konversations-Bots.
//
// Meta WhatsApp Business Cloud API:
//
//  GET  /functions/v1/whatsapp-webhook
//       Verifizierungs-Handshake beim Einrichten des Webhooks in der Meta App:
//       hub.mode=subscribe + hub.verify_token (WHATSAPP_VERIFY_TOKEN) →
//       hub.challenge wird zurückgegeben.
//
//  POST /functions/v1/whatsapp-webhook
//       Eingehende Nachrichten. Signaturprüfung über X-Hub-Signature-256
//       (HMAC-SHA256 mit WHATSAPP_APP_SECRET über den Roh-Body), fail-closed:
//       fehlt das Secret → 503, ungültige/fehlende Signatur → 401, jeweils
//       ohne jede Verarbeitung (kein DB-Zugriff, kein KI-Aufruf). Ablauf je
//       Textnachricht:
//         1. whatsapp_channels: phone_number_id → (tenant_id, bot_id)
//         2. resolveBot (Tenant-Zugehörigkeit + enabled)
//         3. Feature-Gate bots.whatsapp
//         4. Quota limit.bot_messages_monthly (gleiches Kontingent wie Chat)
//         5. Konversation (external_ref = Absender-WA-ID) + Nachricht persistieren;
//            neue Konversation → limit.whatsapp_conversations_monthly buchen
//         6. Antwort via runAiTool('bot_reply'), Versand über die Graph API
//
// WICHTIG: Signierte POSTs bekommen immer 200 OK — sonst wiederholt Meta die
// Zustellung. Unsignierte/falsch signierte POSTs stammen nicht von Meta und
// werden abgewiesen. Secrets dürfen NICHT in Logs erscheinen. verify_jwt = false
// (config.toml): Meta ruft ohne Supabase-JWT auf; die Zugriffskontrolle
// läuft über Signatur + phone_number_id-Mapping.
//
// EU-AI-Act-Bezug (Art. 50 Transparenz): Antworten laufen über dieselbe
// bot_reply-Pipeline wie der Website-Chat — jede Antwort landet mit Run-ID
// im Prüfpfad (bot_messages + ai_tool_runs). DSGVO: Es wird nur gespeichert,
// was für den Gesprächsverlauf nötig ist (WA-ID, Anzeigename, Text).

import { contactIntent, personalReply, syncAnswer } from './contact.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { gateFeature, EntitlementError } from '../_shared/entitlements.ts';
import { consumeUsage, recordUsage, UsageError } from '../_shared/usage.ts';
import { runAiTool, AiInvokeError } from '../_shared/ai.ts';
import { audit } from '../_shared/auditLog.ts';
import { enforceBotMessage } from '../_shared/pdp/botmessage.ts';
import { runRestaurantConversationTurn } from '../_shared/restaurant-conversation.ts';
import {
  resolveBot, upsertConversation, insertMessage, loadRecentHistory,
  buildBotPrompt, type BotRow,
} from '../_shared/bots.ts';
import { extractInboundTextMessages, buildGraphTextMessage } from '../_shared/whatsapp.ts';
import { verifyMetaSignature } from '../_shared/meta-signature.ts';
import { createBotAiBudgetGuard, type RpcAdmin } from '../_shared/bot-budget.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const VERIFY_TOKEN = Deno.env.get('WHATSAPP_VERIFY_TOKEN');
const APP_SECRET = Deno.env.get('WHATSAPP_APP_SECRET');
const ACCESS_TOKEN = Deno.env.get('WHATSAPP_ACCESS_TOKEN');
const GRAPH_BASE = Deno.env.get('WHATSAPP_GRAPH_BASE') ?? 'https://graph.facebook.com/v20.0';

if (!APP_SECRET) {
  // Fail-closed: Ohne App-Secret wird jeder POST abgewiesen (503).
  console.error(JSON.stringify({
    level: 'error',
    scope: 'whatsapp_webhook_startup',
    msg: 'WHATSAPP_APP_SECRET not set — all webhook POSTs are rejected (fail-closed). Configure the Meta app secret.',
  }));
}

// --- Graph API ------------------------------------------------------------

async function sendWhatsAppText(phoneNumberId: string, to: string, text: string): Promise<void> {
  if (!ACCESS_TOKEN) {
    console.error(JSON.stringify({ level: 'error', scope: 'whatsapp_send', msg: 'WHATSAPP_ACCESS_TOKEN not set' }));
    return;
  }
  try {
    const res = await fetch(`${GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ACCESS_TOKEN}`,
      },
      body: JSON.stringify(buildGraphTextMessage(to, text)),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      // Nur Statuscode + Meta-Fehlertext loggen — niemals Tokens.
      console.error(JSON.stringify({
        level: 'warn', scope: 'whatsapp_send_failed', status: res.status,
        error: (err as { error?: { message?: string } })?.error?.message,
      }));
    }
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', scope: 'whatsapp_send_exception', msg: (e as Error)?.message }));
  }
}

// --- Kanal-Auflösung ------------------------------------------------------

interface WhatsAppChannelRow {
  id: string;
  tenant_id: string;
  bot_id: string;
  phone_number_id: string;
  greeting: string | null;
  is_active: boolean;
}

async function resolveChannel(
  admin: ReturnType<typeof createClient>,
  phoneNumberId: string,
): Promise<WhatsAppChannelRow | null> {
  const { data, error } = await admin
    .from('whatsapp_channels')
    .select('id, tenant_id, bot_id, phone_number_id, greeting, is_active')
    .eq('phone_number_id', phoneNumberId)
    .eq('is_active', true)
    .maybeSingle();
  if (error) {
    console.error(JSON.stringify({ level: 'error', scope: 'whatsapp_channel_lookup', error: error.message }));
    return null;
  }
  return (data as WhatsAppChannelRow | null) ?? null;
}

// --- Nachrichtenverarbeitung ----------------------------------------------

const BUDGET_REPLY =
  'Dieser Assistent ist gerade nicht verfügbar. Ihre Nachricht ist angekommen; bitte versuchen Sie es später erneut.';

async function handleInbound(
  admin: ReturnType<typeof createClient>,
  channel: WhatsAppChannelRow,
  bot: BotRow,
  msg: { from: string; waMessageId: string; text: string; contactName: string | null },
): Promise<void> {
  // Dedupe: Meta stellt bei langsamen Antworten erneut zu. Eine bereits
  // persistierte wa_message_id wird nicht noch einmal beantwortet.
  const { data: dupe, error: dedupeError } = await admin
    .from('bot_messages')
    .select('id')
    .eq('tenant_id', bot.tenant_id)
    .contains('metadata', { wa_message_id: msg.waMessageId })
    .limit(1)
    .maybeSingle();
  if (dedupeError) throw dedupeError;
  if (dupe) return;

  const syncChannel = channel.id === Deno.env.get('SYNC_SHARED_INBOX_CHANNEL_ID');
  const hasQuota = async () => {
    // Monats-Quota (gemeinsames Kontingent mit dem Website-Chat) — vor dem AI-Aufruf.
    try {
      await consumeUsage(admin, bot.tenant_id, 'limit.bot_messages_monthly', 1, {
        bot_id: bot.id, channel: 'whatsapp',
      });
    } catch (e) {
      if (e instanceof UsageError && e.code === 'QUOTA_EXCEEDED') {
        await sendWhatsAppText(
          channel.phone_number_id,
          msg.from,
          syncChannel ? syncAnswer('Mein Nachrichtenlimit ist erreicht.') : 'Dieser Assistent hat sein monatliches Kontingent erreicht. Bitte versuchen Sie es später erneut.',
        );
        return false;
      }
      throw e;
    }
    return true;
  };
  if (!syncChannel && !(await hasQuota())) return;

  // Konversation je Absender; neue Konversation zählt auf das
  // WhatsApp-Konversationskontingent (Metas Abrechnungseinheit).
  const { data: existing } = await admin
    .from('bot_conversations')
    .select('id')
    .eq('bot_id', bot.id)
    .eq('tenant_id', bot.tenant_id)
    .eq('external_ref', msg.from)
    .maybeSingle();

  const conversationId = await upsertConversation(admin, bot, {
    channel: 'whatsapp', externalRef: msg.from, contactLabel: msg.contactName ?? msg.from,
  });
  if (!existing) {
    // recordUsage ist non-throwing-by-Konvention: die Konversation läuft bereits.
    await recordUsage(admin, bot.tenant_id, 'limit.whatsapp_conversations_monthly', 1, {
      bot_id: bot.id, conversation_id: conversationId,
    });
  }

  const readState = async (id: string) => {
    const { data, error } = await admin.from('bot_conversations').select('metadata')
      .eq('tenant_id', bot.tenant_id).eq('bot_id', bot.id).eq('channel', 'whatsapp')
      .eq('id', id).single();
    if (error || !data) throw new Error('Missing WhatsApp conversation');
    return data.metadata ?? {};
  };
  if (syncChannel) {
    const id = conversationId;
    const state = await readState(id);
    const intent = contactIntent(msg.text);
    // Private follow-ups stay in the shared WhatsApp inbox, outside AI history.
    if (state.sync_paused && intent === 'info') return;
    if (intent !== 'info') {
      const { error } = await admin.from('bot_conversations')
        .update({ metadata: { ...state, sync_paused: intent !== 'resume', sync_contact: intent } })
        .eq('tenant_id', bot.tenant_id).eq('bot_id', bot.id).eq('channel', 'whatsapp')
        .eq('id', id).select('id').single();
      if (error) throw error;
      await insertMessage(admin, bot, id, 'system', 'WhatsApp: ' + intent, {
        metadata: { channel: 'whatsapp', wa_message_id: msg.waMessageId },
      });
      await sendWhatsAppText(channel.phone_number_id, msg.from, personalReply[intent]);
      return;
    }
  }

  if (syncChannel && !(await hasQuota())) return;

  await insertMessage(admin, bot, conversationId, 'user', msg.text, {
    metadata: { channel: 'whatsapp', wa_message_id: msg.waMessageId },
  });

  const history = await loadRecentHistory(admin, conversationId, 12);
  const prior = history.slice(0, -1);

  // ── Richtlinien des Mandanten (P2-5, PEP) ──────────────────────────
  //
  // Derselbe Aufruf wie in bot-chat und bot-voice-webhook — das ist der
  // Punkt von P2-5. Vor dem Modellaufruf und vor `sendWhatsAppText`: Eine
  // einmal versendete WhatsApp-Nachricht ist nicht zurueckholbar.
  const verdict = await enforceBotMessage(admin, {
    tenant_id: bot.tenant_id,
    bot_id: bot.id,
    channel: 'bot-whatsapp',
    message: msg.text,
    history_length: prior.length,
    capability_keys: Object.keys(bot.capabilities ?? {}),
  });

  if (!verdict.allowed) {
    // Der Absender bekommt eine neutrale Antwort, der Pruefpfad die
    // Begruendung. Antwortlos zu bleiben waere hier schlechter: Der Kunde
    // haelt den Kanal dann fuer defekt.
    await insertMessage(admin, bot, conversationId, 'assistant', verdict.safe_reply!, {
      metadata: {
        channel: 'whatsapp', policy_blocked: true,
        policy_decision: verdict.decision, policy_reasons: verdict.reasons,
        policy_signals: verdict.signals,
      },
    });
    await sendWhatsAppText(channel.phone_number_id, msg.from, verdict.safe_reply!);
    await audit(admin, {
      tenant_id: bot.tenant_id,
      actor_user_id: '00000000-0000-0000-0000-000000000000',
      actor_email: null,
      action: 'whatsapp.message_blocked_by_policy',
      target_type: 'bot_conversation',
      target_id: conversationId,
      payload: {
        bot_id: bot.id, decision: verdict.decision,
        reasons: verdict.reasons, signals: verdict.signals,
      },
    });
    return;
  }

  // Der lokale Client-Typ ist generisch verengt; strukturell ein RpcAdmin.
  const aiBudget = createBotAiBudgetGuard(admin as unknown as RpcAdmin, {
    tenantId: bot.tenant_id, botId: bot.id, channel: 'whatsapp',
  });

  let restaurantTurn;
  try {
    restaurantTurn = await runRestaurantConversationTurn(
      admin,
      bot,
      conversationId,
      msg.text,
      prior,
      { channel: 'whatsapp', contact: msg.from, aiBudget },
    );
  } catch (e) {
    if (e instanceof AiInvokeError && e.code === 'BOT_BUDGET_EXCEEDED') {
      await sendWhatsAppText(channel.phone_number_id, msg.from, syncChannel ? syncAnswer(BUDGET_REPLY) : BUDGET_REPLY);
      return;
    }
    throw e;
  }
  if (restaurantTurn) {
    await insertMessage(admin, bot, conversationId, 'assistant', restaurantTurn.reply, {
      runId: restaurantTurn.runId,
      inputTokens: restaurantTurn.inputTokens,
      outputTokens: restaurantTurn.outputTokens,
      costUsd: restaurantTurn.costUsd,
      metadata: restaurantTurn.metadata,
    });

    await sendWhatsAppText(channel.phone_number_id, msg.from, restaurantTurn.reply);

    await audit(admin, {
      tenant_id: bot.tenant_id,
      actor_user_id: '00000000-0000-0000-0000-000000000000',
      actor_email: null,
      action: restaurantTurn.orderId ? 'whatsapp.restaurant_order_created' : 'whatsapp.message_answered',
      target_type: 'bot_conversation',
      target_id: conversationId,
      payload: {
        source: 'whatsapp',
        bot_id: bot.id,
        wa_message_id: msg.waMessageId,
        run_id: restaurantTurn.runId,
        ...(restaurantTurn.orderId ? { order_id: restaurantTurn.orderId } : {}),
      },
    });
    return;
  }

  const prompt = buildBotPrompt({ persona: bot.persona, config: bot.config, history: prior, userMessage: msg.text });

  let ai;
  try {
    ai = await runAiTool(admin, bot.tenant_id, null, 'bot_reply', prompt, {
      metadata: { bot_id: bot.id, conversation_id: conversationId, channel: 'whatsapp' },
      budget: aiBudget,
    });
  } catch (e) {
    if (e instanceof AiInvokeError && e.code === 'BOT_BUDGET_EXCEEDED') {
      await sendWhatsAppText(channel.phone_number_id, msg.from, syncChannel ? syncAnswer(BUDGET_REPLY) : BUDGET_REPLY);
      return;
    }
    throw e;
  }

  if (syncChannel && (await readState(conversationId)).sync_paused) return;
  const answer = syncChannel ? syncAnswer(ai.output) : ai.output;
  await insertMessage(admin, bot, conversationId, 'assistant', answer, {
    runId: ai.runId, inputTokens: ai.inputTokens, outputTokens: ai.outputTokens, costUsd: ai.costUsd,
    metadata: { channel: 'whatsapp', duration_ms: ai.durationMs },
  });

  await sendWhatsAppText(channel.phone_number_id, msg.from, answer);

  await audit(admin, {
    tenant_id: bot.tenant_id,
    actor_user_id: '00000000-0000-0000-0000-000000000000',
    actor_email: null,
    action: 'whatsapp.message_answered',
    target_type: 'bot_conversation',
    target_id: conversationId,
    payload: { source: 'whatsapp', bot_id: bot.id, wa_message_id: msg.waMessageId, run_id: ai.runId },
  });
}

// --- Main Handler ---------------------------------------------------------

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // Verifizierungs-Handshake beim Einrichten des Webhooks.
  if (req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge') ?? '';
    if (mode === 'subscribe' && VERIFY_TOKEN && token === VERIFY_TOKEN) {
      return new Response(challenge, { status: 200 });
    }
    return new Response('Forbidden', { status: 403 });
  }

  if (req.method !== 'POST') return new Response('OK', { status: 200 });

  // Fail-closed vor jeder Verarbeitung.
  if (!APP_SECRET) {
    return new Response('Service Unavailable', { status: 503 });
  }

  // Signierte POSTs bekommen immer 200 — Meta darf nicht retrien.
  try {
    const rawBody = await req.text();

    const validSignature = await verifyMetaSignature(APP_SECRET, rawBody, req.headers.get('x-hub-signature-256'));
    if (!validSignature) {
      // Kein Detail nach außen. Meta signiert immer; ein unsignierter oder
      // falsch signierter POST kommt nicht von Meta.
      console.error(JSON.stringify({ level: 'warn', scope: 'whatsapp_webhook', msg: 'invalid signature' }));
      return new Response('Unauthorized', { status: 401 });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return new Response('OK', { status: 200 });
    }

    const inbound = extractInboundTextMessages(payload);
    if (inbound.length === 0) return new Response('OK', { status: 200 });

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    for (const msg of inbound) {
      const channel = await resolveChannel(admin, msg.phoneNumberId);
      if (!channel) {
        console.error(JSON.stringify({
          level: 'warn', scope: 'whatsapp_webhook',
          msg: 'no active channel for phone_number_id', phone_number_id: msg.phoneNumberId,
        }));
        continue;
      }

      let bot: BotRow;
      try {
        bot = await resolveBot(admin, channel.tenant_id, channel.bot_id);
      } catch {
        continue; // Bot deaktiviert oder gelöscht — still überspringen, Meta nicht retrien lassen.
      }

      // Feature-Gate: WhatsApp-Kanal muss im Plan enthalten sein.
      try {
        await gateFeature(admin, channel.tenant_id, 'bots.whatsapp');
      } catch (e) {
        if (e instanceof EntitlementError) {
          console.error(JSON.stringify({
            level: 'warn', scope: 'whatsapp_webhook', msg: 'entitlement missing',
            tenant_id: channel.tenant_id, code: e.code,
          }));
          continue;
        }
        throw e;
      }

      await handleInbound(admin, channel, bot, msg);
    }

    return new Response('OK', { status: 200 });
  } catch (e) {
    console.error(JSON.stringify({ level: 'error', scope: 'whatsapp_webhook_unhandled', error: (e as Error)?.message }));
    return new Response('OK', { status: 200 });
  }
});
