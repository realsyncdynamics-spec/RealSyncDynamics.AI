export interface VoiceSetupConfig {
  tenant_id: string;
  bot_id: string;
  provider: string;
  model: string;
  voice: string | null;
  language: string;
  disclosure_text: string;
  policy_ref: string;
  status: string;
}
export interface VoiceSetupNumber {
  id: string;
  tenant_id: string;
  bot_id: string;
  phone_number_e164: string;
  telephony_provider: string;
  status: string;
}
export interface VoiceSetupSnapshot {
  tenantId: string;
  botId: string;
  config: VoiceSetupConfig | null;
  numbers: VoiceSetupNumber[];
  configError: boolean;
  numbersError: boolean;
  truncated: boolean;
}

export function voiceSetupState(snapshot: VoiceSetupSnapshot, tenantId: string, botId: string) {
  if (!tenantId || !botId || snapshot.tenantId !== tenantId || snapshot.botId !== botId) return null;
  const config = snapshot.config?.tenant_id === tenantId && snapshot.config.bot_id === botId ? snapshot.config : null;
  const numbers = snapshot.numbers.filter(row => row.tenant_id === tenantId && row.bot_id === botId);
  return {
    config: snapshot.configError ? null : config,
    numbers: snapshot.numbersError ? [] : numbers,
    configError: snapshot.configError,
    numbersError: snapshot.numbersError,
    truncated: snapshot.truncated,
    activeBinding: !snapshot.numbersError && numbers.some(row => row.status === 'active' && row.telephony_provider !== 'test'),
  };
}

/** Editable conversation context only. Never an executable policy, calendar or authorization. */
export const BUSINESS_CONTEXT_SECTIONS = [
  { title: 'Unternehmen und Leistungen', text: 'Beschreiben Sie das Unternehmen, die angebotenen Leistungen und bestätigte Preise.' },
  { title: 'Öffnungszeiten', text: 'Tragen Sie bestätigte Öffnungszeiten und Ausnahmen ein. Bei Unsicherheit keine Verfügbarkeit zusagen.' },
  { title: 'Kundenfragen und Antworten', text: 'Hinterlegen Sie bestätigte Informationen. Fehlende Angaben nicht erfinden.' },
  { title: 'Menschliche Übernahme', text: 'Beschreiben Sie, wann ein Mensch benötigt wird. Keine Weiterleitung oder Nachricht als erfolgreich behaupten, ohne Bestätigung.' },
] as const;

export function appendContextSection(persona: string | null, title: string): string {
  const section = BUSINESS_CONTEXT_SECTIONS.find(item => item.title === title);
  const existing = persona ?? '';
  if (!section || existing.split('\n').some(line => line.trim() === section.title + ':')) return existing;
  return [existing.trimEnd(), section.title + ':'].filter(Boolean).join('\n\n') + '\n';
}
