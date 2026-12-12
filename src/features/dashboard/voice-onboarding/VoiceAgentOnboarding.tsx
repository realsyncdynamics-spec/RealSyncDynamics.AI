import { useState } from 'react';
import { Mic, Building2, Clock, ShieldCheck, CheckCircle2, ChevronRight, ChevronLeft, Volume2 } from 'lucide-react';

type Industry = 'trades' | 'butcher' | 'auto_repair' | 'gastronomy' | 'property' | 'law' | 'medical' | 'tax';
type VoiceProvider = 'grok' | 'elevenlabs';

interface OnboardingState {
  industry: Industry | null;
  businessName: string;
  handoverContact: string;
  package: 'standard' | 'elevated';
  calendar: 'google' | 'outlook' | 'none';
  openingHours: string;
  holidays: boolean;
  voiceProvider: VoiceProvider;
  cloneVoice: boolean;
  cloneSampleNote: string;
  elevenLabsVoiceId: string;
  elevenLabsAgentName: string;
  consentAi: boolean;
  consentTelephony: boolean;
  consentPrivacy: boolean;
}

const INDUSTRIES: { id: Industry; label: string; level: string }[] = [
  { id: 'trades', label: 'Handwerk', level: 'Standard' },
  { id: 'butcher', label: 'Metzgerei', level: 'Standard' },
  { id: 'auto_repair', label: 'KFZ-Werkstatt', level: 'Standard' },
  { id: 'gastronomy', label: 'Gastronomie & Bäckerei', level: 'Standard' },
  { id: 'property', label: 'Hausverwaltung', level: 'Standard' },
  { id: 'law', label: 'Rechtsanwaltskanzlei', level: 'Elevated' },
  { id: 'medical', label: 'Arzt- & Zahnarztpraxis', level: 'Elevated' },
  { id: 'tax', label: 'Steuerberatung', level: 'Elevated' },
];

const STEPS = [
  { id: 1, title: 'Branche', icon: Building2 },
  { id: 2, title: 'Betriebsdaten', icon: Mic },
  { id: 3, title: 'Stimme', icon: Volume2 },
  { id: 4, title: 'Öffnungszeiten', icon: Clock },
  { id: 5, title: 'Freigaben', icon: ShieldCheck },
  { id: 6, title: 'Prüfung', icon: CheckCircle2 },
];

export function VoiceAgentOnboarding() {
  const [step, setStep] = useState(1);
  const [state, setState] = useState<OnboardingState>({
    industry: null,
    businessName: '',
    handoverContact: '',
    package: 'standard',
    calendar: 'google',
    openingHours: 'Mo–Fr 08:00–18:00',
    holidays: true,
    voiceProvider: 'grok',
    cloneVoice: false,
    cloneSampleNote: '',
    elevenLabsVoiceId: '',
    elevenLabsAgentName: '',
    consentAi: false,
    consentTelephony: false,
    consentPrivacy: false,
  });

  const update = (patch: Partial<OnboardingState>) => setState((s) => ({ ...s, ...patch }));

  const canNext = () => {
    if (step === 1) return !!state.industry;
    if (step === 2) return state.businessName.trim() && state.handoverContact.trim();
    if (step === 5) return state.consentAi;
    return true;
  };

  return (
    <div className="mt-6 border border-[#333] bg-[#1a1a1a] p-5 text-[#e5e5e5]">
      <div className="mb-5 flex items-center gap-3">
        <Mic className="text-[#d4a574]" size={20} />
        <div>
          <h2 className="text-lg font-semibold text-white">Voice Agent einrichten</h2>
          <p className="text-xs text-[#a3a3a3]">Fragenkatalog – der Kunde entscheidet über die Stimme</p>
        </div>
      </div>

      <div className="mb-6 flex gap-2 overflow-x-auto pb-1 text-xs">
        {STEPS.map((s) => (
          <button
            type="button"
            key={s.id}
            onClick={() => setStep(s.id)}
            className={`flex shrink-0 items-center gap-1 rounded px-2 py-1 ${
              step === s.id ? 'bg-[#d4a574] text-black' : 'bg-[#222] text-[#a3a3a3]'
            }`}
          >
            <s.icon size={12} />
            {s.title}
          </button>
        ))}
      </div>

      <div className="min-h-[220px]">
        {step === 1 && (
          <div>
            <p className="mb-3 text-sm text-[#a3a3a3]">Welche Branche passt zu Ihrem Betrieb?</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {INDUSTRIES.map((ind) => (
                <button
                  type="button"
                  key={ind.id}
                  onClick={() => update({ industry: ind.id, package: ind.level === 'Elevated' ? 'elevated' : 'standard' })}
                  className={`border p-3 text-left text-sm ${
                    state.industry === ind.id
                      ? 'border-[#d4a574] bg-[#d4a574]/10 text-white'
                      : 'border-[#333] bg-[#222] text-[#e5e5e5] hover:border-[#555]'
                  }`}
                >
                  <div className="font-medium">{ind.label}</div>
                  <div className="text-xs text-[#a3a3a3]">{ind.level}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <label className="block text-sm">
              Betriebsname
              <input
                className="mt-1 w-full border border-[#444] bg-[#1a1a1a] px-3 py-2 text-white focus:border-[#d4a574] focus:outline-none"
                value={state.businessName}
                onChange={(e) => update({ businessName: e.target.value })}
                placeholder="z. B. Malerbetrieb Müller"
              />
            </label>
            <label className="block text-sm">
              Übergabe-Kontakt (Telefon oder E-Mail)
              <input
                className="mt-1 w-full border border-[#444] bg-[#1a1a1a] px-3 py-2 text-white focus:border-[#d4a574] focus:outline-none"
                value={state.handoverContact}
                onChange={(e) => update({ handoverContact: e.target.value })}
                placeholder="für Notfälle oder Weiterleitung"
              />
            </label>
            <label className="block text-sm">
              Kalender
              <select
                className="mt-1 w-full border border-[#444] bg-[#1a1a1a] px-3 py-2 text-white focus:border-[#d4a574] focus:outline-none"
                value={state.calendar}
                onChange={(e) => update({ calendar: e.target.value as OnboardingState['calendar'] })}
              >
                <option value="google">Google Kalender (empfohlen)</option>
                <option value="outlook">Outlook / Microsoft 365</option>
                <option value="none">Kein Kalender (nur Notizen)</option>
              </select>
            </label>
          </div>
        )}

        {step === 3 && (
          <div>
            <p className="mb-3 text-sm text-[#a3a3a3]">Welche Stimme soll Ihr Assistent nutzen? (Sie zahlen – Sie entscheiden)</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => update({ voiceProvider: 'grok' })}
                className={`border p-4 text-left ${
                  state.voiceProvider === 'grok'
                    ? 'border-[#d4a574] bg-[#d4a574]/10'
                    : 'border-[#333] bg-[#222] hover:border-[#555]'
                }`}
              >
                <div className="font-medium text-white">Grok Voice (xAI)</div>
                <div className="mt-1 text-xs text-[#a3a3a3]">
                  Speech-to-Speech, niedrige Latenz, 28 Stimmen, günstiger Preis. Ideal für Telefonassistenten.
                </div>
              </button>
              <button
                type="button"
                onClick={() => update({ voiceProvider: 'elevenlabs' })}
                className={`border p-4 text-left ${
                  state.voiceProvider === 'elevenlabs'
                    ? 'border-[#d4a574] bg-[#d4a574]/10'
                    : 'border-[#333] bg-[#222] hover:border-[#555]'
                }`}
              >
                <div className="font-medium text-white">ElevenLabs</div>
                <div className="mt-1 text-xs text-[#a3a3a3]">
                  Höchste Stimmqualität, starkes Voice Cloning, 70+ Sprachen. Ideal für maximale Natürlichkeit.
                  <br />
                  <span className="text-[#d4a574]">API-Integration vorhanden (Edge Function).</span>
                </div>
              </button>
            </div>
            <div className="mt-4 border-t border-[#333] pt-4">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={state.cloneVoice}
                  onChange={(e) => update({ cloneVoice: e.target.checked })}
                  className="mt-1 accent-[#d4a574]"
                />
                <span>Eigene Stimme klonen (ca. 30–60 Sekunden Sample nötig)</span>
              </label>
              {state.cloneVoice && (
                <label className="mt-3 block text-sm">
                  Hinweis zum Sample (optional)
                  <textarea
                    className="mt-1 w-full border border-[#444] bg-[#1a1a1a] px-3 py-2 text-white focus:border-[#d4a574] focus:outline-none"
                    rows={2}
                    value={state.cloneSampleNote}
                    onChange={(e) => update({ cloneSampleNote: e.target.value })}
                    placeholder="z. B. Aufnahme erfolgt später / Datei wird separat hochgeladen"
                  />
                </label>
              )}
              <p className="mt-3 text-xs text-[#a3a3a3]">
                Bei aktivem Cloning wird die gewählte Anbieter-API für die Stimm-Kopie genutzt. Das Sample selbst wird nicht hier hochgeladen – nur die Absicht und ein Hinweis gespeichert.
              </p>
              {state.voiceProvider === 'elevenlabs' && (
                <div className="mt-4 space-y-3 border-t border-[#333] pt-4">
                  <p className="text-xs font-medium text-[#d4a574]">ElevenLabs API – optionale Angaben</p>
                  <label className="block text-sm">
                    Voice-ID (falls bereits vorhanden)
                    <input
                      className="mt-1 w-full border border-[#444] bg-[#1a1a1a] px-3 py-2 text-white focus:border-[#d4a574] focus:outline-none"
                      value={state.elevenLabsVoiceId}
                      onChange={(e) => update({ elevenLabsVoiceId: e.target.value })}
                      placeholder="z. B. aus dem ElevenLabs Voice Library"
                    />
                  </label>
                  <label className="block text-sm">
                    Agenten-Name (für die Bereitstellung)
                    <input
                      className="mt-1 w-full border border-[#444] bg-[#1a1a1a] px-3 py-2 text-white focus:border-[#d4a574] focus:outline-none"
                      value={state.elevenLabsAgentName}
                      onChange={(e) => update({ elevenLabsAgentName: e.target.value })}
                      placeholder="Standard: Betriebsname + Voice Agent"
                    />
                  </label>
                  <p className="text-xs text-[#a3a3a3]">
                    Die eigentliche API-Anbindung läuft serverseitig über die bestehende Edge Function
                    <code className="text-[#d4a574]"> provision-voice-agent</code> (EU-Residenz, API-Key als Secret).
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <label className="block text-sm">
              Öffnungszeiten (Termine nur innerhalb dieser Zeiten)
              <input
                className="mt-1 w-full border border-[#444] bg-[#1a1a1a] px-3 py-2 text-white focus:border-[#d4a574] focus:outline-none"
                value={state.openingHours}
                onChange={(e) => update({ openingHours: e.target.value })}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={state.holidays}
                onChange={(e) => update({ holidays: e.target.checked })}
                className="accent-[#d4a574]"
              />
              Feiertage und Betriebsferien berücksichtigen
            </label>
            <p className="text-xs text-[#a3a3a3]">Ohne Eintrag gilt Mo–Fr 08:00–18:00, Wochenende geschlossen. Zeitzone Europe/Berlin.</p>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-3">
            <p className="text-sm text-[#a3a3a3]">Pflichtfreigaben (Fail-Closed – ohne Häkchen kein Start)</p>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={state.consentAi}
                onChange={(e) => update({ consentAi: e.target.checked })}
                className="mt-1 accent-[#d4a574]"
              />
              <span>KI-Offenlegung: Anrufer werden darüber informiert, dass ein KI-Assistent spricht (Pflicht).</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={state.consentTelephony}
                onChange={(e) => update({ consentTelephony: e.target.checked })}
                className="mt-1 accent-[#d4a574]"
              />
              <span>Telefonie: Aufnahme und Weiterleitung an den Übergabe-Kontakt erlauben.</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={state.consentPrivacy}
                onChange={(e) => update({ consentPrivacy: e.target.checked })}
                className="mt-1 accent-[#d4a574]"
              />
              <span>Datenschutz: Verarbeitung gemäß DSGVO und EU AI Act akzeptieren.</span>
            </label>
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4">
            <div className="border border-[#333] bg-[#222] p-4">
              <p className="text-sm font-medium text-white">Zusammenfassung</p>
              <ul className="mt-2 space-y-1 text-xs text-[#a3a3a3]">
                <li>Branche: {INDUSTRIES.find((i) => i.id === state.industry)?.label ?? '—'}</li>
                <li>Betrieb: {state.businessName || '—'}</li>
                <li>Übergabe: {state.handoverContact || '—'}</li>
                <li>Stimme: {state.voiceProvider === 'grok' ? 'Grok Voice (xAI)' : 'ElevenLabs'}{state.cloneVoice ? ' (eigene Stimme klonen)' : ''}</li>
                {state.voiceProvider === 'elevenlabs' && state.elevenLabsVoiceId && <li>ElevenLabs Voice-ID: {state.elevenLabsVoiceId}</li>}
                <li>Kalender: {state.calendar}</li>
                <li>Zeiten: {state.openingHours}</li>
                <li>Freigaben: {state.consentAi ? 'KI-Offenlegung ✓' : 'KI-Offenlegung fehlt'}</li>
              </ul>
            </div>
            <div className={`border p-3 text-sm ${state.consentAi ? 'border-[#d4a574]/40 bg-[#d4a574]/10 text-[#d4a574]' : 'border-red-900 bg-red-950/40 text-red-200'}`}>
              {state.consentAi
                ? 'ACTIVE · VALIDATED – Konfiguration ist bereit.'
                : 'Nicht bereit – KI-Offenlegung fehlt noch.'}
            </div>
            <button
              type="button"
              disabled={!state.consentAi}
              className="bg-[#d4a574] px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
              onClick={() => {
                const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'voice-agent-config.json';
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              Konfiguration speichern (.json)
            </button>
          </div>
        )}
      </div>

      <div className="mt-6 flex justify-between">
        <button
          type="button"
          onClick={() => setStep((s) => Math.max(1, s - 1))}
          disabled={step === 1}
          className="flex items-center gap-1 text-sm text-[#a3a3a3] disabled:opacity-40"
        >
          <ChevronLeft size={16} /> Zurück
        </button>
        {step < 6 && (
          <button
            type="button"
            onClick={() => setStep((s) => s + 1)}
            disabled={!canNext()}
            className="flex items-center gap-1 bg-[#d4a574] px-4 py-2 text-sm font-medium text-black disabled:opacity-40"
          >
            Weiter <ChevronRight size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
