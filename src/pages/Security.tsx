import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Shield, Lock, Server, FileCheck, AlertOctagon, Mail, CheckCircle2, Clock } from 'lucide-react';
import { ArchitectureDiagram } from '../components/ArchitectureDiagram';

export function Security() {
  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100">
      <header className="h-14 border-b border-titanium-900 bg-obsidian-900 flex items-center px-4">
        <Link to="/" className="p-1.5 rounded-none hover:bg-obsidian-800 text-titanium-400 hover:text-titanium-200 mr-3">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-none bg-gradient-to-br from-security-500 to-security-700 flex items-center justify-center">
            <Shield className="h-4 w-4 text-white" />
          </div>
          <div className="font-display font-bold text-sm tracking-tight text-titanium-50">Security</div>
        </div>
      </header>

      <main className="px-4 sm:px-6 py-12 sm:py-16">
        <div className="max-w-3xl mx-auto space-y-10">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 border border-security-900 bg-security-950/30 text-security-300 text-xs font-bold uppercase tracking-wider rounded-none mb-5">
              <Shield className="h-3 w-3" /> Security-Posture · Vulnerability-Disclosure · Roadmap
            </div>
            <h1 className="text-3xl sm:text-5xl font-display font-bold text-titanium-50 tracking-tight leading-tight mb-4">
              Security — <span className="text-security-400">Posture, Roadmap, Disclosure</span>
            </h1>
            <p className="text-lg text-titanium-300 leading-relaxed">
              Was wir heute tun, wo wir Lücken offen kommunizieren, wie du eine Schwachstelle meldest.
              Keine Marketing-Buzzwords — operative Realität.
            </p>
          </div>

          <Section title="Heutige Security-Maßnahmen" icon={<Lock className="h-5 w-5 text-security-400" />}>
            <ul className="space-y-2 text-sm">
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">TLS 1.3</strong> erzwungen für alle Endpunkte (HSTS preload-ready geplant).</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Row-Level-Security (RLS)</strong> auf allen Mandanten-Tabellen — Default-Deny, explizite Policies.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Vault-basierte Secret-Storage</strong> — keine Secrets im Quellcode oder im Deployment-Env-Cleartext.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">SECURITY DEFINER Functions</strong> mit explizitem `search_path=public,pg_catalog` — verhindert Schema-Injection.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Audit-Trail über jeden KI-Call</strong> — Modell, Tenant, Bytes, Zeitstempel.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">DSGVO Art. 15/17 Selfservice</strong> — Datenexport + Account-Löschung im Dashboard.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">IP-Hash-Anonymisierung</strong> für Lead-Capture und Audit-Logs (kein IP-Cleartext-Storage).</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Rate-Limits</strong> auf öffentlichen Endpunkten (`audit`, `sales-lead`, `newsletter-subscribe`).</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">EU-Datenhaltung</strong> in Frankfurt — Datenbank und Nachweise in eu-central-1. KI-Cloud-Anbieter (Standard: Anthropic, USA) nur mit DPA + SCCs; EU-lokaler Modus ohne Drittland-Übermittlung per Opt-in.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Sentry-Stub DSGVO-konform</strong> — `sendDefaultPii=false`, keine User-Kontext-Felder, EU-Region falls aktiviert.</span></li>
            </ul>
          </Section>

          <Section title="Offene Lücken (ehrlich)" icon={<AlertOctagon className="h-5 w-5 text-amber-400" />}>
            <ul className="space-y-2 text-sm">
              <li className="flex items-start gap-2"><Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Kein Penetration-Test bisher.</strong> Erster externer Pentest geplant nach Erreichen 50 zahlende Kunden — Berichtsausschnitt wird auf dieser Seite veröffentlicht.</span></li>
              <li className="flex items-start gap-2"><Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Keine SOC 2 / ISO 27001 Zertifizierung.</strong> Controls sind an den SOC 2 Trust Services Criteria ausgerichtet; ein Termin für das SOC 2 Type 1 Audit steht noch nicht fest. ISO 27001 Audit-Vorbereitung läuft, Termin abhängig von Vorlauf-Audit.</span></li>
              <li className="flex items-start gap-2"><Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Keine HSTS-Preload-Submission.</strong> HSTS aktiv, Preload-List-Submission geplant nach Apex-Domain-Stabilisierung.</span></li>
              <li className="flex items-start gap-2"><Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Keine 2FA-Pflicht für User.</strong> Optional verfügbar (Supabase-MFA). Pflicht-Toggle pro Tenant geplant.</span></li>
              <li className="flex items-start gap-2"><Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">WAF-Konfiguration nicht öffentlich verifiziert.</strong> Hardening und belastbarer Nachweis zum produktiven Schutzstatus stehen noch aus.</span></li>
            </ul>
            <p className="text-xs text-titanium-500 mt-3">
              Wir publizieren Lücken offen, weil Compliance-Käufer unangenehme Wahrheit erkennen.
              Wer „100% sicher" verspricht, lügt oder weiß es nicht besser.
            </p>
          </Section>

          <Section title="Roadmap" icon={<FileCheck className="h-5 w-5 text-security-400" />}>
            <ul className="space-y-1.5 text-sm">
              <li className="flex items-start gap-2"><span className="text-emerald-400 font-mono text-xs mt-0.5">✓ 2026 Q2</span><span className="text-titanium-300">RLS-Hardening · SECURITY DEFINER search_path · Vault-Storage · Audit-Trail</span></li>
              <li className="flex items-start gap-2"><span className="text-amber-400 font-mono text-xs mt-0.5">Status offen</span><span className="text-titanium-300">Cloudflare WAF · HSTS Preload · 2FA-Pflicht-Toggle pro Tenant — keine Fertigstellung bestätigt</span></li>
              <li className="flex items-start gap-2"><span className="text-titanium-500 font-mono text-xs mt-0.5">Termin offen</span><span className="text-titanium-400">ISO 27001 Audit-Vorbereitung · mögliches Bug-Bounty-Programm — nicht als umgesetzt bestätigt</span></li>
              {/* TODO(Dominik): Termine für Pentest und SOC 2 Type 1 freigeben — bis dahin bewusst ohne Quartal (Stand 2026-10-23: kein Pentest, kein Audit-Termin). */}
              <li className="flex items-start gap-2"><span className="text-titanium-500 font-mono text-xs mt-0.5">  Termin offen</span><span className="text-titanium-400">Erster externer Pentest (nach 50 zahlenden Kunden) · SOC 2 Type 1 Audit</span></li>
              <li className="flex items-start gap-2"><span className="text-titanium-500 font-mono text-xs mt-0.5">Zielbild</span><span className="text-titanium-400">SOC 2 Type 2 · ISO 27001 Zertifizierung · externer Auditpfad — keine feste Zusage oder Zertifizierung</span></li>
            </ul>
          </Section>

          <Section title="Hosting-Standorte · Sub-Processors" icon={<Server className="h-5 w-5 text-security-400" />}>
            <p>
              Datenbank, Auth und Evidence liegen in der EU (Supabase Postgres, Frankfurt eu-central-1). Die Website wird über Cloudflare Pages
              (globales Edge-Netz) ausgeliefert, Edge Functions laufen global verteilt auf Supabase-Infrastruktur; der optionale EU-lokale
              KI-Stack läuft auf einem Hostinger-VPS in Deutschland.
              Eine vollständige Liste der Sub-Processors mit Standort, Funktion und AVV-Status findest du unter
              {' '}<Link to="/legal/sub-processors" className="text-security-400 hover:text-security-300">/legal/sub-processors</Link>.
            </p>
            <p>
              KI-Modelle: Standard ist Anthropic Claude über die Anthropic-API; OpenAI und Google Gemini API sind optional angebunden.
              Diese Anbieter verarbeiten in den USA, abgesichert über EU-DPA und Standardvertragsklauseln (Art. 46 DSGVO).
              Für höchste Souveränität ist der EU-lokale Modus per Opt-in verfügbar (Ollama mit Open-Weight-Modellen wie gemma3 und qwen2.5) —
              dann leitet das AI-Gateway keinen Aufruf an die Cloud-Anbieter weiter; Werkzeuge ohne lokales Modell sind in diesem Modus nicht verfügbar.
            </p>
          </Section>

          <Section title="SOC 2-ready Architektur (statt Marketing-Zertifikat)" icon={<FileCheck className="h-5 w-5 text-security-400" />}>
            <p>
              Statt eines „SOC 2 certified"-Logos, das wir formal noch nicht haben dürfen, sind unsere
              Controls bereits an den SOC 2 Trust Services Criteria ausgerichtet — auditierbar bei
              Bedarf des Enterprise-Kunden:
            </p>
            <ul className="space-y-1.5 text-sm">
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Access Management (CC6.1–6.3):</strong> Tenant-Isolation per Postgres RLS, Default-Deny, explizite Policies. Least-Privilege auf SECURITY-DEFINER-Funktionen.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Logging &amp; Monitoring (CC7.1–7.2):</strong> Append-only Audit-Trail über alle KI-Aufrufe und kritischen DB-Mutations. Sentry-Stub für Errors (DSGVO-konform, keine PII).</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Encryption (CC6.7):</strong> TLS 1.3 in Transit, AES-256 At-Rest (Supabase-Standard). Vault für Secret-Storage statt Env-Variables im Klartext.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Incident Response (CC7.3–7.5):</strong> 72h-Meldepflicht-Timer, Sub-Processor-Notification-Webhook, Disclosure-Prozess (siehe oben).</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Change Management (CC8.1):</strong> Versionierte Methodology (siehe <Link to="/legal/methodology" className="text-security-400 hover:text-security-300">/legal/methodology</Link>) und öffentliches <Link to="/changelog" className="text-security-400 hover:text-security-300">Changelog</Link>.</span></li>
              <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" /><span><strong className="text-titanium-50">Data Retention (P3.1):</strong> Klare Aufbewahrungsfristen pro Datenkategorie in <Link to="/legal/privacy" className="text-security-400 hover:text-security-300">Datenschutzerklärung</Link>; DSGVO Art. 17 Selfservice.</span></li>
            </ul>
            <p className="text-xs text-titanium-500 mt-3">
              Für das SOC 2 Type 1 Audit steht noch kein Termin fest. Bis dahin: detaillierte Controls-Mapping-Tabelle
              (TSC ↔ Implementierung) auf Anfrage für Enterprise-Procurement.
            </p>
          </Section>

          <Section title="Architektur-Diagramm (interaktiv)" icon={<Server className="h-5 w-5 text-security-400" />}>
            <p>
              Datenfluss von Browser bis Datenbank. Klicke jede Schicht für Controls und Sub-Processor-Details.
            </p>
            <ArchitectureDiagram />
            <p className="text-xs text-titanium-500 mt-3">
              Tenant-ID wird auf jeder Schicht erneut validiert (Browser-Token → Edge-Function-Auth → Postgres-RLS).
              Kein Single-Point-of-Failure für Mandanten-Trennung.
            </p>
          </Section>

          <div className="mt-12 p-6 sm:p-8 bg-obsidian-900 border border-security-700 rounded-none">
            <div className="flex items-center gap-2 mb-2">
              <Mail className="h-5 w-5 text-security-400" />
              <h2 className="font-display font-bold text-titanium-50 text-xl">Schwachstelle gefunden</h2>
            </div>
            <p className="text-titanium-300 text-sm mb-4">
              Vielen Dank für deine verantwortungsvolle Meldung. Wir bestätigen den Eingang und melden uns mit einer ersten Einschätzung.
              Bitte verzichte auf öffentliche Disclosure, bis wir gemeinsam ein Patch- und Veröffentlichungs-Datum vereinbart haben.
              Ein Bug-Bounty-Programm gibt es derzeit nicht.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <a href="mailto:security@realsyncdynamicsai.de?subject=Security%20Disclosure" className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-security-500 hover:bg-security-600 text-white text-sm font-bold rounded-none">
                Schwachstelle melden <ArrowRight className="h-4 w-4" />
              </a>
              <Link to="/legal/sub-processors" className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-obsidian-950 border border-titanium-700 hover:border-security-500 text-titanium-200 text-sm font-bold rounded-none">
                Sub-Processors ansehen
              </Link>
              <Link to="/legal/compliance-matrix" className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-titanium-400 hover:text-titanium-200 text-sm rounded-none">
                Compliance-Matrix
              </Link>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-titanium-900 mt-12 py-6 px-4">
        <div className="max-w-3xl mx-auto flex flex-col sm:flex-row gap-3 sm:justify-between text-xs text-titanium-500">
          <div>© 2026 RealSync Dynamics · Made in Germany · EU-Hosted</div>
          <div className="flex flex-wrap gap-3">
            <Link to="/legal/privacy" className="hover:text-titanium-300">Datenschutz</Link>
            <Link to="/legal/avv" className="hover:text-titanium-300">AVV</Link>
            <Link to="/legal/sub-processors" className="hover:text-titanium-300">Sub-Processors</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-center gap-2 mb-3">
        {icon}
        <h2 className="text-xl sm:text-2xl font-display font-bold text-titanium-50">{title}</h2>
      </div>
      <div className="prose prose-invert max-w-none text-titanium-300 text-sm sm:text-base leading-relaxed space-y-3">
        {children}
      </div>
    </section>
  );
}
