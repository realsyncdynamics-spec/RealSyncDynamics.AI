import { useRef, useState, type KeyboardEvent } from 'react';
import { PUBLIC_PRICING_VISIBLE } from '../../../config/public-pricing';

const TENANT_QUICK = [
  { label: 'Risiko-Übersicht', text: 'Gib mir die aktuelle Risiko-Übersicht über alle meine Assets.' },
  { label: 'Offene Incidents', text: 'Welche Incidents sind aktuell offen und wie weit bin ich noch von der 72h-Frist entfernt?' },
  { label: 'DPIAs Status', text: 'Welche DPIAs sind im Draft und brauchen Aufmerksamkeit?' },
  { label: 'Vendoren ohne DPA', text: 'Welche Vendoren haben noch keinen signed DPA?' },
];

// Öffentlicher KI-Mitarbeiter: Einstiege nach Anliegen, nicht nach Paragraphen.
// Jede Aktion führt auf eine Funktion aus dem FUNKTIONSKATALOG des Anon-Prompts.
export const ANON_QUICK = [
  { label: 'Kundenanfragen', text: 'Ich möchte Kundenanfragen per Chat oder Telefon mit KI beantworten. Was davon kann ich heute schon nutzen?' },
  { label: 'Website-Check', text: 'Wie prüfe ich meine Website auf Tracking, Cookies und Datenschutz-Risiken?' },
  { label: 'Website bauen', text: 'Ich brauche eine neue Website oder Landingpage. Welche Möglichkeiten habt ihr?' },
  // Preispakete sind seit 03.12.2026 nicht öffentlich (src/config/public-pricing.ts).
  PUBLIC_PRICING_VISIBLE
    ? { label: 'Pakete', text: 'Welche Pakete gibt es und wo finde ich die Preise?' }
    : { label: 'Kontakt', text: 'Wie kann ich euch erreichen, wenn ich eine Frage habe?' },
];

export function ChatInput(props: {
  onSend: (text: string) => void;
  isLoading: boolean;
  showQuickActions: boolean;
  disabled?: boolean;
  quickActions?: { label: string; text: string }[];
  placeholder?: string;
}) {
  const [value, setValue] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  const submit = () => {
    if (!value.trim() || props.isLoading || props.disabled) return;
    props.onSend(value.trim());
    setValue('');
    if (ref.current) ref.current.style.height = 'auto';
  };

  const handleKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const grow = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  };

  const quickActions = props.quickActions ?? TENANT_QUICK;

  return (
    <div
      className="space-y-2 border-t p-3"
      style={{ borderColor: 'rgba(228, 207, 162, 0.25)' }}
    >
      {props.showQuickActions && (
        <div className="flex flex-wrap gap-1.5">
          {quickActions.map((q) => (
            <button
              key={q.label}
              type="button"
              onClick={() => props.onSend(q.text)}
              disabled={props.disabled || props.isLoading}
              className="rounded-lg px-2.5 py-1 text-[11px] transition-colors disabled:opacity-40"
              style={{
                border: '1px solid rgba(228, 207, 162, 0.45)',
                color: '#e8ddc8',
                backgroundColor: 'rgba(228, 207, 162, 0.06)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#e4cfa2';
                e.currentTarget.style.color = '#f3ead8';
                e.currentTarget.style.backgroundColor = 'rgba(228, 207, 162, 0.14)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = 'rgba(228, 207, 162, 0.45)';
                e.currentTarget.style.color = '#e8ddc8';
                e.currentTarget.style.backgroundColor = 'rgba(228, 207, 162, 0.06)';
              }}
            >
              {q.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKey}
          onInput={grow}
          rows={1}
          placeholder={props.placeholder ?? (props.disabled ? 'Tenant auswählen…' : 'Nachricht schreiben…')}
          disabled={props.isLoading || props.disabled}
          className="min-h-[44px] flex-1 resize-none rounded-xl px-3 py-2.5 text-[14px] leading-relaxed transition-colors focus:outline-none disabled:opacity-50 placeholder:text-[#9a917f]"
          style={{
            backgroundColor: '#1a1d24',
            border: '1px solid rgba(228, 207, 162, 0.35)',
            color: '#f3ead8',
          }}
          onFocus={(e) => {
            e.currentTarget.style.borderColor = '#e4cfa2';
          }}
          onBlur={(e) => {
            e.currentTarget.style.borderColor = 'rgba(228, 207, 162, 0.35)';
          }}
        />
        <button
          type="button"
          onClick={submit}
          disabled={!value.trim() || props.isLoading || props.disabled}
          className="inline-flex h-11 min-w-[44px] flex-shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold transition-all disabled:cursor-not-allowed"
          style={
            !value.trim() || props.isLoading || props.disabled
              ? { backgroundColor: '#2a2e38', color: '#6b6570' }
              : { backgroundColor: '#e4cfa2', color: '#0a0a0a' }
          }
          aria-label="Nachricht senden"
        >
          {props.isLoading ? (
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
              <path d="M4 12a8 8 0 018-8v8H4z" fill="currentColor" className="opacity-75" />
            </svg>
          ) : (
            <>
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
              <span className="hidden sm:inline">Senden</span>
            </>
          )}
        </button>
      </div>
      <p className="text-center text-[10px]" style={{ color: '#9a917f' }}>
        KI-Assistent · keine Rechtsberatung · auditierbar
      </p>
    </div>
  );
}
