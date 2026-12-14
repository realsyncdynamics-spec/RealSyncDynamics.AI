-- Voice-Schicht Phase 1: Grok als Laufzeit-Provider in tenant_voice_agents.
--
-- EINZEL-FREIGABE NÖTIG (Profil Database): enthält DROP CONSTRAINT.
-- Es wird nichts gelöscht und nichts verengt — beide Prüfungen werden durch
-- eine WEITERE Fassung ersetzt; jede heute gültige Zeile bleibt gültig.
--
-- Warum:
--   * provider: bisher nur 'elevenlabs'. Grok-Mandanten laufen über das
--     gemeinsame Voice-Gateway; ihre Laufzeitkonfiguration steht in
--     public.voice_bot_configs (Migration 20260928130000, provider 'grok'
--     dort bereits erlaubt).
--   * active_has_agent: Grok hat keinen Agenten beim Provider. Für 'grok'
--     genügt die Bot-Zeile; für 'elevenlabs' bleibt die Agent-ID Pflicht.
--
-- Default bleibt 'elevenlabs'. Welche Zeile Grok bekommt, entscheidet
-- provision-voice-agent hinter VOICE_GROK_PROVISIONING_ENABLED (Default aus).
-- Ohne den Schalter ändert diese Migration am Verhalten nichts.

ALTER TABLE public.tenant_voice_agents
    DROP CONSTRAINT IF EXISTS tenant_voice_agents_provider_check;
ALTER TABLE public.tenant_voice_agents
    ADD CONSTRAINT tenant_voice_agents_provider_check
    CHECK (provider IN ('elevenlabs', 'grok'));

ALTER TABLE public.tenant_voice_agents
    DROP CONSTRAINT IF EXISTS tenant_voice_agents_active_has_agent;
ALTER TABLE public.tenant_voice_agents
    ADD CONSTRAINT tenant_voice_agents_active_has_agent CHECK (
        status <> 'active'
        OR (bot_id IS NOT NULL AND (provider = 'grok' OR provider_agent_id IS NOT NULL))
    );

COMMENT ON COLUMN public.tenant_voice_agents.provider IS
    'Laufzeit: elevenlabs (Agent beim Provider, provider_agent_id) oder grok (Voice-Gateway, Konfiguration in voice_bot_configs). Wird beim ersten Bereitstellen festgelegt.';
