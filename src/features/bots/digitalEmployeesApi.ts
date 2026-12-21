// Datenschicht für /app/mitarbeiter (Phase P3 — Einheitliche Mitarbeiterverwaltung).
//
// Baut strikt auf public.bots (Single Source of Truth für alle Bots) sowie den
// additiven P0-Tabellen public.digital_employee_profiles und public.media_voice_consents
// auf. Solange Migration 20261220031500 (#2705) auf einer Umgebung noch nicht
// ausgerollt ist (PostgREST PGRST205 / 42P01), fällt der Lese- und Schreibpfad
// kontrolliert und transparent auf bots.config.digital_employee zurück — ohne
// Datenverlust und ohne vorgetäuschte Tabellen-Verfügbarkeit.

import { getSupabase } from '../../lib/supabase';
import {
  createBot,
  listAppointments,
  listBots,
  listConversations,
  listWhatsAppChannels,
  updateBot,
} from './api';
import type {
  Bot,
  BotAppointment,
  BotChannel,
  BotConversation,
  WhatsAppChannel,
} from './types';

export type DigitalEmployeeOperatingMode = 'cloud' | 'local' | 'hybrid';

export type DigitalEmployeeChannelKey =
  | 'phone'
  | 'live_avatar'
  | 'webchat'
  | 'whatsapp'
  | 'email'
  | 'internal';

export type P0PersistenceState = 'active' | 'migration_pending' | 'error';

export interface DigitalEmployeeProfileRecord {
  id?: string;
  tenant_id: string;
  bot_id: string;
  role_title: string;
  operating_mode: DigitalEmployeeOperatingMode;
  voice_provider: string;
  voice_id: string;
  avatar_id: string | null;
  channels: Record<DigitalEmployeeChannelKey, boolean>;
  disclosure_text: string;
  knowledge_summary: string;
  kill_switch: boolean;
}

export interface VoiceBotConfigSummary {
  id: string;
  bot_id: string;
  provider: string;
  model: string;
  voice: string | null;
  language: string;
  disclosure_text: string;
  status: string;
}

export interface MediaVoiceConsentSummary {
  id: string;
  purpose: string;
  subject_label: string | null;
  granted_at: string;
  withdrawn_at: string | null;
}

export interface DigitalEmployeesWorkspaceSnapshot {
  tenantId: string;
  loadedAt: string;
  bots: Bot[];
  profilesByBotId: Record<string, DigitalEmployeeProfileRecord>;
  voiceConfigsByBotId: Record<string, VoiceBotConfigSummary>;
  whatsappChannels: WhatsAppChannel[];
  conversations: BotConversation[] | null;
  appointments: BotAppointment[] | null;
  consents: MediaVoiceConsentSummary[] | null;
  p0PersistenceState: P0PersistenceState;
  partialErrors: string[];
}

export const DEFAULT_DISCLOSURE_TEXT =
  'Hinweis gemäß Art. 50 EU AI Act: Sie kommunizieren mit einem digitalen KI-Mitarbeiter.';

export const DEFAULT_EMPLOYEE_CHANNELS: Record<DigitalEmployeeChannelKey, boolean> = {
  phone: false,
  live_avatar: true,
  webchat: true,
  whatsapp: false,
  email: false,
  internal: false,
};

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? '').toUpperCase();
  const msg = String(error.message ?? '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

function normalizeChannels(
  raw: unknown,
  fallbackBotChannel: BotChannel,
): Record<DigitalEmployeeChannelKey, boolean> {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    phone: typeof obj.phone === 'boolean' ? obj.phone : fallbackBotChannel === 'voice',
    live_avatar: typeof obj.live_avatar === 'boolean' ? obj.live_avatar : true,
    webchat: typeof obj.webchat === 'boolean' ? obj.webchat : fallbackBotChannel === 'chat',
    whatsapp: typeof obj.whatsapp === 'boolean' ? obj.whatsapp : fallbackBotChannel === 'whatsapp',
    // E-Mail-Adapter ist noch nicht produktiv angebunden -> bleibt ehrlich false
    email: false,
    internal: typeof obj.internal === 'boolean' ? obj.internal : false,
  };
}

export function deriveProfileFromBot(
  bot: Bot,
  dbRow?: Record<string, unknown> | null,
  voiceCfg?: VoiceBotConfigSummary | null,
): DigitalEmployeeProfileRecord {
  const cfgObj =
    typeof bot.config?.digital_employee === 'object' && bot.config.digital_employee !== null
      ? (bot.config.digital_employee as Record<string, unknown>)
      : {};

  const rawMode = String(dbRow?.deployment_mode ?? dbRow?.operating_mode ?? cfgObj.operating_mode ?? '');
  const operatingMode: DigitalEmployeeOperatingMode =
    rawMode === 'local' || rawMode === 'hybrid' || rawMode === 'cloud'
      ? rawMode
      : voiceCfg?.provider === 'custom'
        ? 'local'
        : 'cloud';

  const voiceProvider = String(
    dbRow?.voice_provider ??
      cfgObj.voice_provider ??
      (operatingMode === 'local' ? 'composite_local' : voiceCfg?.provider ?? 'grok'),
  );

  const voiceId = String(
    dbRow?.voice_preset ??
      cfgObj.voice_id ??
      voiceCfg?.voice ??
      (operatingMode === 'local' ? 'dominik-studio-hd' : 'eve'),
  );

  const avatarIdRaw = dbRow?.avatar_id ?? cfgObj.avatar_id ?? null;
  const avatarId = typeof avatarIdRaw === 'string' && avatarIdRaw.trim() ? avatarIdRaw.trim() : null;

  const roleTitle = String(
    dbRow?.role_title ?? cfgObj.role_title ?? bot.description ?? 'Kundenempfang & Beratung',
  );

  const disclosureText = String(
    cfgObj.disclosure_text ?? voiceCfg?.disclosure_text ?? bot.greeting ?? DEFAULT_DISCLOSURE_TEXT,
  );

  const knowledgeSummary = String(cfgObj.knowledge_summary ?? bot.persona ?? '');

  const killSwitch =
    !bot.enabled ||
    Boolean(dbRow?.kill_switch) ||
    String(dbRow?.status ?? '') === 'disabled' ||
    Boolean(cfgObj.kill_switch);

  return {
    id: typeof dbRow?.id === 'string' ? dbRow.id : undefined,
    tenant_id: bot.tenant_id,
    bot_id: bot.id,
    role_title: roleTitle,
    operating_mode: operatingMode,
    voice_provider: voiceProvider,
    voice_id: voiceId,
    avatar_id: avatarId,
    channels: normalizeChannels(dbRow?.channels ?? cfgObj.channels, bot.channel),
    disclosure_text: disclosureText,
    knowledge_summary: knowledgeSummary,
    kill_switch: killSwitch,
  };
}

export async function loadDigitalEmployeesWorkspace(
  tenantId: string,
): Promise<DigitalEmployeesWorkspaceSnapshot> {
  const sb = getSupabase();
  const partialErrors: string[] = [];

  const bots = await listBots(tenantId);

  const [profilesRes, voiceRes, waRes, convRes, apptRes, consentsRes] = await Promise.allSettled([
    sb.from('digital_employee_profiles').select('*').eq('tenant_id', tenantId),
    sb
      .from('voice_bot_configs')
      .select('id, bot_id, provider, model, voice, language, disclosure_text, status')
      .eq('tenant_id', tenantId),
    listWhatsAppChannels(tenantId),
    listConversations(tenantId, 100),
    listAppointments(tenantId, 100),
    sb
      .from('media_voice_consents')
      .select('id, purpose, subject_label, granted_at, withdrawn_at')
      .eq('tenant_id', tenantId),
  ]);

  let p0PersistenceState: P0PersistenceState = 'active';
  const dbProfilesByBot = new Map<string, Record<string, unknown>>();

  if (profilesRes.status === 'fulfilled') {
    const { data, error } = profilesRes.value;
    if (error) {
      if (isMissingTableError(error)) {
        p0PersistenceState = 'migration_pending';
      } else {
        p0PersistenceState = 'error';
        partialErrors.push('Mitarbeiterprofile');
      }
    } else {
      for (const row of (data ?? []) as Array<Record<string, unknown>>) {
        if (typeof row.bot_id === 'string') {
          dbProfilesByBot.set(row.bot_id, row);
        }
      }
    }
  } else {
    p0PersistenceState = 'error';
    partialErrors.push('Mitarbeiterprofile');
  }

  const voiceConfigsByBotId: Record<string, VoiceBotConfigSummary> = {};
  if (voiceRes.status === 'fulfilled' && !voiceRes.value.error) {
    for (const row of (voiceRes.value.data ?? []) as VoiceBotConfigSummary[]) {
      if (row.bot_id) voiceConfigsByBotId[row.bot_id] = row;
    }
  } else if (voiceRes.status === 'fulfilled' && voiceRes.value.error && !isMissingTableError(voiceRes.value.error)) {
    partialErrors.push('Voice-Konfiguration');
  }

  const whatsappChannels = waRes.status === 'fulfilled' ? waRes.value : [];
  if (waRes.status === 'rejected') partialErrors.push('WhatsApp-Kanäle');

  const conversations = convRes.status === 'fulfilled' ? convRes.value : null;
  if (convRes.status === 'rejected') partialErrors.push('Gespräche');

  const appointments = apptRes.status === 'fulfilled' ? apptRes.value : null;
  if (apptRes.status === 'rejected') partialErrors.push('Termine');

  let consents: MediaVoiceConsentSummary[] | null = null;
  if (consentsRes.status === 'fulfilled') {
    if (!consentsRes.value.error) {
      consents = (consentsRes.value.data ?? []) as MediaVoiceConsentSummary[];
    } else if (!isMissingTableError(consentsRes.value.error)) {
      partialErrors.push('Einwilligungen');
    }
  }

  const profilesByBotId: Record<string, DigitalEmployeeProfileRecord> = {};
  for (const bot of bots) {
    profilesByBotId[bot.id] = deriveProfileFromBot(
      bot,
      dbProfilesByBot.get(bot.id) ?? null,
      voiceConfigsByBotId[bot.id] ?? null,
    );
  }

  return {
    tenantId,
    loadedAt: new Date().toISOString(),
    bots,
    profilesByBotId,
    voiceConfigsByBotId,
    whatsappChannels,
    conversations,
    appointments,
    consents,
    p0PersistenceState,
    partialErrors,
  };
}

export interface CreateDigitalEmployeeInput {
  tenantId: string;
  name: string;
  roleTitle: string;
  operatingMode: DigitalEmployeeOperatingMode;
  voiceId: string;
  disclosureText?: string;
  knowledgeSummary?: string;
}

export async function createDigitalEmployee(input: CreateDigitalEmployeeInput): Promise<Bot> {
  const primaryChannel: BotChannel = 'chat';
  const voiceProvider = input.operatingMode === 'local' ? 'composite_local' : 'grok';
  const disclosure = input.disclosureText?.trim() || DEFAULT_DISCLOSURE_TEXT;
  const channels = { ...DEFAULT_EMPLOYEE_CHANNELS };

  const bot = await createBot({
    tenant_id: input.tenantId,
    name: input.name.trim(),
    description: input.roleTitle.trim() || 'Kundenempfang & Beratung',
    channel: primaryChannel,
    persona: input.knowledgeSummary?.trim() || null,
    greeting: disclosure,
    capabilities: { appointments: true, orders: false },
    enabled: true,
    config: {
      digital_employee: {
        role_title: input.roleTitle.trim() || 'Kundenempfang & Beratung',
        operating_mode: input.operatingMode,
        voice_provider: voiceProvider,
        voice_id: input.voiceId,
        avatar_id: null,
        channels,
        disclosure_text: disclosure,
        knowledge_summary: input.knowledgeSummary?.trim() || '',
        kill_switch: false,
      },
    },
  });

  await tryUpsertProfileRow(input.tenantId, bot.id, {
    role_title: input.roleTitle.trim() || 'Kundenempfang & Beratung',
    operating_mode: input.operatingMode,
    voice_provider: voiceProvider,
    voice_id: input.voiceId,
    avatar_id: null,
    channels,
    disclosure_text: disclosure,
    knowledge_summary: input.knowledgeSummary?.trim() || '',
    kill_switch: false,
  });

  return bot;
}

export interface SaveDigitalEmployeeInput {
  tenantId: string;
  bot: Bot;
  name: string;
  enabled: boolean;
  appointmentsEnabled: boolean;
  profile: Omit<DigitalEmployeeProfileRecord, 'id' | 'tenant_id' | 'bot_id'>;
}

export async function saveDigitalEmployee(input: SaveDigitalEmployeeInput): Promise<Bot> {
  const primaryChannel: BotChannel = input.profile.channels.phone
    ? 'voice'
    : input.profile.channels.whatsapp
      ? 'whatsapp'
      : 'chat';

  const updatedBot = await updateBot(input.tenantId, input.bot.id, {
    name: input.name.trim() || input.bot.name,
    description: input.profile.role_title.trim() || null,
    channel: primaryChannel,
    persona: input.profile.knowledge_summary.trim() || null,
    greeting: input.profile.disclosure_text.trim() || DEFAULT_DISCLOSURE_TEXT,
    enabled: input.enabled && !input.profile.kill_switch,
    capabilities: {
      ...input.bot.capabilities,
      appointments: input.appointmentsEnabled,
    },
    config: {
      ...input.bot.config,
      digital_employee: {
        role_title: input.profile.role_title.trim(),
        operating_mode: input.profile.operating_mode,
        voice_provider: input.profile.voice_provider,
        voice_id: input.profile.voice_id,
        avatar_id: input.profile.avatar_id,
        channels: { ...input.profile.channels, email: false },
        disclosure_text: input.profile.disclosure_text.trim() || DEFAULT_DISCLOSURE_TEXT,
        knowledge_summary: input.profile.knowledge_summary.trim(),
        kill_switch: input.profile.kill_switch,
      },
    },
  });

  await tryUpsertProfileRow(input.tenantId, input.bot.id, input.profile);
  return updatedBot;
}

export async function setDigitalEmployeeKillSwitch(
  tenantId: string,
  bot: Bot,
  currentProfile: DigitalEmployeeProfileRecord,
  deactivate: boolean,
): Promise<Bot> {
  return saveDigitalEmployee({
    tenantId,
    bot,
    name: bot.name,
    enabled: !deactivate,
    appointmentsEnabled: Boolean(bot.capabilities?.appointments),
    profile: {
      ...currentProfile,
      kill_switch: deactivate,
    },
  });
}

async function tryUpsertProfileRow(
  tenantId: string,
  botId: string,
  profile: Omit<DigitalEmployeeProfileRecord, 'id' | 'tenant_id' | 'bot_id'>,
): Promise<void> {
  const sb = getSupabase();
  const { error } = await sb.from('digital_employee_profiles').upsert(
    {
      tenant_id: tenantId,
      bot_id: botId,
      role_title: profile.role_title,
      deployment_mode: profile.operating_mode,
      voice_provider: profile.voice_provider,
      voice_preset: profile.voice_id,
      avatar_id: profile.avatar_id,
      channels: { ...profile.channels, email: false },
      status: profile.kill_switch ? 'disabled' : 'active',
    },
    { onConflict: 'bot_id' },
  );
  if (error && !isMissingTableError(error)) {
    // Wenn die Tabelle vorhanden ist, aber z. B. RLS/FK anschlägt (viewer_auditor / ungültige avatar_id), Fehler weiterreichen
    throw new Error(`digital_employee_profiles: ${error.message}`);
  }
}
