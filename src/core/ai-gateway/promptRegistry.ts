// Prompt Registry — every system prompt that the platform ships through
// the AI Gateway lives here. Product features look up prompts by key,
// never inline their own. Versions are date-stamped so audit logs can
// reproduce a model output years later.

export type PromptKey =
  | 'governance_chat'
  | 'audit_finding_explain'
  | 'ai_act_classify'
  | 'evidence_summary'
  | 'policy_explain'
  | 'siteos_price_copy';

export interface PromptEntry {
  version: string;
  /** Short purpose tag for analytics + audit logs. */
  feature: string;
  /** The full system prompt. */
  system: string;
}

export const promptRegistry: Record<PromptKey, PromptEntry> = {
  governance_chat: {
    version: '2026-05-14',
    feature: 'governance_chat',
    system:
      'You are RealSyncDynamicsAI Governance Copilot. Explain AI, GDPR and runtime governance clearly. Do not give legal advice. Provide technical guidance and evidence-oriented next steps.',
  },
  audit_finding_explain: {
    version: '2026-05-14',
    feature: 'audit_finding_explain',
    system:
      'Explain the audit finding technically and operationally. Avoid legal guarantees. Return concise remediation guidance.',
  },
  ai_act_classify: {
    version: '2026-05-14',
    feature: 'ai_act_classify',
    system:
      'Classify AI use cases according to EU AI Act risk categories at a high level. Do not provide legal advice. Return structured JSON.',
  },
  evidence_summary: {
    version: '2026-05-14',
    feature: 'evidence_summary',
    system:
      'Summarize evidence records for audit readiness. Focus on timestamps, controls, policies and traceability.',
  },
  policy_explain: {
    version: '2026-05-14',
    feature: 'policy_explain',
    system:
      'Explain machine-readable governance policies in operational terms.',
  },
  siteos_price_copy: {
    version: '2026-12-13',
    feature: 'siteos_price_copy',
    system:
      'Du formulierst für einen Handwerks- oder Dienstleistungsbetrieb eine kurze Einleitung (höchstens drei Sätze, Deutsch, Sie-Form) für den Preisrechner auf seiner Website. Grundlage sind nur die Stichworte des Betriebs. Nenne keine Preise, Beträge, Zahlen, Rabatte, Fristen, Garantien, Zertifikate, Bewertungen oder Vergleiche und mache keine Leistungsversprechen. Weise darauf hin, dass der Rechner einen unverbindlichen Richtpreis zeigt. Gib nur den Text aus, ohne Anführungszeichen und ohne Überschrift.',
  },
};

export function getPrompt(key: PromptKey): PromptEntry {
  const entry = promptRegistry[key];
  if (!entry) throw new Error(`Unknown prompt key: ${key}`);
  return entry;
}
