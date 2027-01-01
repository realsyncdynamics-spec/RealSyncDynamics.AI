import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, FileCheck, KeyRound, ScrollText, Download } from 'lucide-react';
import { ProductFooter } from '../../components/landing/products/ProductChrome';
import { registryStatus, STATUS_TEXT } from '../../components/landing/v3/landingV3Data';
import { ANSWER_LABELS, PROFESSIONS, QUESTIONS, buildChecklist, summarize, type Answer, type Answers } from './kanzleiGovernanceCheck';
import '../../styles/product-landing.css';
import '../../styles/kanzlei-governance.css';

const START = '/welcome?next=%2Fapp%2Fdashboard&source=governance-berufsgeheimnis';
const MODULES = [
  { Icon: ShieldCheck, title: 'Richtlinien & Kontrollen', text: 'KI-Systeme erfassen, Richtlinien hinterlegen und Entscheidungen nachvollziehen. Erzwingung pro Anwendungsfall vorab prüfen.', to: '/app/policies/templates', registryId: 'policy-engine' },
  { Icon: ScrollText, title: 'Prüfpfad & Fallbezug', text: 'Protokolle und Nachweise mit minimalen Metadaten organisieren. Ein belastbarer fachlicher Mandats- oder Aktenbezug ist ein Ausbauziel.', to: '/app/evidence', registryId: 'evidence-surfaces' },
  { Icon: KeyRound, title: 'Rechte & Freigaben', text: 'Zuständigkeiten, Agenten und Freigaben zentral verwalten. Fallbezogene Zugriffssperren und Fehlerpfade müssen separat abgenommen werden.', to: '/app/approvals', registryId: 'governance-runtime-core' },
  { Icon: FileCheck, title: 'Nachweise & Export', text: 'Nachweise in der vorhandenen Evidence-Oberfläche sammeln. Exportumfang und Eignung für berufsspezifische Prüfungen vorab verifizieren.', to: '/app/evidence', registryId: 'evidence-surfaces' },
];

export function KanzleienLanding() {
  const [profession, setProfession] = useState<(typeof PROFESSIONS)[number]['id']>('law');
  const [answers, setAnswers] = useState<Answers>({});
  const selected = PROFESSIONS.find((item) => item.id === profession)!;
  const result = summarize(answers);
  function download() {
    const blob = new Blob([buildChecklist(answers, selected.label)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'realsync-203-orientierungscheck.txt';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="pl kc" data-testid="kanzlei-governance">
      <a className="pl-skip" href="#kc-main">Zum Inhalt springen</a>
      <header id="top">
        <nav className="pl-nav kc-nav" aria-label="Hauptnavigation">
          <Link className="pl-brand" to="/">Sync &amp; AI</Link>
          <Link to="/governance-os">Governance OS</Link>
          <a href="#funktionen">Funktionen</a>
          <a href="#203-check">§ 203-Check</a>
          <a href="#einstieg">Einstieg</a>
          <Link to="/welcome">Anmelden</Link>
        </nav>
        <div className="kc-hero">
          <div className="kc-intro">
            <p className="pl-eyebrow">Governance OS / Berufsgeheimnisträger</p>
            <h1>KI einsetzen.<br /><span>Vertraulichkeit im Blick behalten.</span></h1>
            <p className="pl-lead">Ein zentraler Kontroll- und Nachweisrahmen für KI in Kanzleien, Praxen und Notariaten. Organisieren Sie Richtlinien, Freigaben und Nachweise anbieterübergreifend.</p>
            <div className="pl-actions">
              <a className="pl-btn pl-btn--solid pl-btn--lg" href="#203-check">§ 203-Check starten <ArrowRight size={17} aria-hidden="true" /></a>
              <Link className="pl-btn pl-btn--lg" to={START}>Governance OS öffnen</Link>
            </div>
            <p className="kc-note">Branchenausbau in Vorbereitung. Bestehende Governance-Module sind nutzbar; kein Freigabeversprechen für Berufsgeheimnisse.</p>
          </div>
          <aside className="kc-process" aria-label="Zielbild der Kontrollschicht">
            <div className="kc-panel-head"><span>Kontrollfluss</span><span>Zielbild</span></div>
            <div className="kc-flow-node"><span className="kc-node-main">01 <strong>KI-Werkzeuge</strong></span><span>Inventar · Anbieter · Zweck</span></div>
            <div className="kc-flow-line" aria-hidden="true" />
            <div className="kc-flow-node kc-flow-primary"><span className="kc-node-main">02 <strong>Governance OS</strong></span><span>Richtlinien · Rechte · Freigaben</span></div>
            <div className="kc-flow-line" aria-hidden="true" />
            <div className="kc-flow-split">
              <div className="kc-flow-node"><span className="kc-node-main">03 <strong>Fachliche Prüfung</strong></span><span>Menschliche Verantwortung</span></div>
              <div className="kc-flow-node"><span className="kc-node-main">04 <strong>Prüfpfad</strong></span><span>Nachweis · Export</span></div>
            </div>
            <p className="kc-note">Schematische Zielarchitektur, keine Live-Überwachung oder echte Mandatsdaten.</p>
          </aside>
        </div>
      </header>

      <main id="kc-main">
        <section className="pl-section kc-section" aria-labelledby="kc-risk">
          <div className="kc-section-heading"><p className="pl-eyebrow">Das Risiko</p><h2 className="pl-h2" id="kc-risk">Schatten-KI ist kein kontrollierter Prozess.</h2><p>Ungeprüfte Chats, unklare Datenflüsse und fehlende Freigaben können berufliche Geheimnisse gefährden. § 203 StGB erlaubt nicht pauschal jede Weitergabe: Erforderlichkeit und Verschwiegenheit müssen berücksichtigt werden.</p></div>
          <div className="kc-grid kc-three">
            <article><h3>Unbekannte Tools</h3><p>Wer nutzt welches Modell, zu welchem Zweck und mit welchen Daten?</p></article>
            <article><h3>Unklare Verantwortung</h3><p>Wer entscheidet über den Einsatz, die Freigabe und das fachliche Ergebnis?</p></article>
            <article><h3>Fehlende Nachweise</h3><p>Welche Verträge, Einstellungen und Kontrollen gelten tatsächlich für das eingesetzte Tool?</p></article>
          </div>
        </section>

        <section className="pl-section kc-section" id="funktionen" aria-labelledby="kc-features">
          <div className="kc-section-heading"><p className="pl-eyebrow">Die Kontrollschicht</p><h2 className="pl-h2" id="kc-features">Vier Bausteine für verantwortliche KI-Nutzung.</h2><p>Aufbauend auf bestehenden Governance-OS-Modulen. Berufsspezifische Erweiterungen sind erst nach gesonderter technischer und rechtlicher Prüfung freizugeben.</p></div>
          <div className="kc-grid kc-two">{MODULES.map(({ Icon, title, text, to, registryId }) => {
            const status = registryStatus(registryId);
            return <article key={title}><Icon className="kc-icon" size={27} aria-hidden="true" /><h3>{title}</h3><p>{text}</p>{status && <span className="pl-meta">Basismodul: {STATUS_TEXT[status]}</span>}<Link className="kc-module-link" to={'/welcome?next=' + encodeURIComponent(to) + '&source=governance-berufsgeheimnis'}>Modul öffnen <ArrowRight size={15} aria-hidden="true" /></Link></article>;
          })}</div>
        </section>

        <section className="pl-section kc-section" aria-labelledby="kc-professions">
          <div className="kc-section-heading"><p className="pl-eyebrow">Berufsgruppen</p><h2 className="pl-h2" id="kc-professions">Ein Rahmen, unterschiedliche Pflichten.</h2></div>
          <fieldset className="kc-professions"><legend>Berufsgruppe wählen</legend>
            <div className="kc-options">{PROFESSIONS.map((item) => <label key={item.id} className="kc-choice"><input type="radio" name="profession" value={item.id} checked={profession === item.id} onChange={() => {setProfession(item.id); setAnswers({});}} /><span>{item.label}</span></label>)}</div>
          </fieldset>
          <p className="kc-focus" aria-live="polite">{selected.focus}</p>
        </section>

        <section className="pl-section kc-section" id="203-check" aria-labelledby="kc-check">
          <div className="kc-section-heading"><p className="pl-eyebrow">Kostenlose Selbsteinschätzung</p><h2 className="pl-h2" id="kc-check">§ 203-Orientierungscheck</h2><p>Sieben Fragen für Ihre interne Bestandsaufnahme ({selected.label}). Keine Mandanten-, Akten- oder Patientendaten eingeben. Antworten bleiben im aktuellen Browser-Tab und werden nicht an RealSync übertragen.</p></div>
          <div className="kc-check-layout">
            <div className="kc-questions">{QUESTIONS.map((q) => <fieldset className="kc-question" key={q.id}>
              <legend>{q.title}</legend><p>{q.question}</p>
              <div className="kc-options">{(Object.keys(ANSWER_LABELS) as Answer[]).map((value) => <label className="kc-choice" key={value}><input type="radio" name={q.id} value={value} checked={answers[q.id] === value} onChange={() => setAnswers((previous) => ({...previous, [q.id]: value}))} /><span>{ANSWER_LABELS[value]}</span></label>)}</div>
            </fieldset>)}</div>
            <aside className="kc-results" aria-labelledby="kc-result"><h3 id="kc-result">Ihre Bestandsaufnahme</h3>
              <progress max={QUESTIONS.length} value={result.answered} aria-label="Beantwortete Fragen" />
              <p aria-live="polite"><strong>{result.answered} / {QUESTIONS.length}</strong> beantwortet · {result.documented} als dokumentiert angegeben</p>
              <h4>Offene oder noch unbeantwortete Punkte</h4>
              {result.open.length ? <ul>{result.open.map((q) => <li key={q.id}>{q.action}</li>)}</ul> : <p>Alle Punkte wurden als dokumentiert angegeben. Das ersetzt keine fachliche oder technische Prüfung.</p>}
              <button type="button" className="pl-btn pl-btn--solid" disabled={!result.complete} onClick={download}><Download size={16} aria-hidden="true" /> Checkliste herunterladen</button>
              {!result.complete && <p className="kc-note">Beantworten Sie alle Fragen, um die Checkliste zu exportieren.</p>}
              <button type="button" className="pl-btn" disabled={!result.answered} onClick={() => setAnswers({})}>Antworten zurücksetzen</button>
              <p className="kc-note">Selbstauskunft, keine Rechtsberatung, kein Audit und keine Bestätigung der Rechtskonformität.</p>
            </aside>
          </div>
        </section>

        <section className="pl-section kc-section" id="nachweise" aria-labelledby="kc-proof">
          <div className="kc-section-heading"><p className="pl-eyebrow">Compliance-Nachweise</p><h2 className="pl-h2" id="kc-proof">Verträge, Technik und Organisation zusammen betrachten.</h2></div>
          <div className="kc-grid kc-two">
            <article><h3>§ 203 StGB &amp; Berufsrecht</h3><p>Die Offenlegung an mitwirkende Personen kommt nur im erforderlichen Umfang in Betracht. Verpflichtungen zur Geheimhaltung und zusätzlich geltendes Berufsrecht sind zu prüfen, etwa § 43e BRAO.</p><a href="https://www.gesetze-im-internet.de/stgb/__203.html">§ 203 StGB</a> · <a href="https://www.gesetze-im-internet.de/brao/__43e.html">§ 43e BRAO</a></article>
            <article><h3>AVV &amp; Anbieterbedingungen</h3><p>Auftragsverarbeitung, Unterauftragnehmer, Trainingsausschluss, tatsächliche Verarbeitungsorte und Speicherfristen müssen für das konkrete Angebot geklärt sein. Ein AVV allein ersetzt keine Verschwiegenheitsverpflichtung.</p><Link to="/legal/avv">Bestehenden AVV ansehen</Link> · <Link to="/legal/sub-processors">Unterauftragnehmer</Link></article>
            <article><h3>EU-Datenverarbeitung</h3><p>EU-Hosting allein genügt nicht. Je Anbindung sind Datenzugriffe, Aufbewahrung, Drittlandbezug, Fallbacks sowie technisch getestete Sperren erforderlich. Zero Data Retention ist anbieter- und vertragsabhängig.</p><Link to="/security">Sicherheitsinformationen</Link></article>
            <article><h3>EU AI Act · Art. 4</h3><p>Unterstützung der KI-Kompetenz und deren Dokumentation sind sinnvoll. Seit dem Digital-Omnibus gelten die Hochrisiko-Pflichten gestaffelt: Anhang III ab 2. Dezember 2027, Anhang I ab 2. August 2028, jeweils soweit einschlägig.</p><a href="https://eur-lex.europa.eu/eli/reg/2026/1744/oj?locale=de">Digital-Omnibus zur KI</a> · <a href="https://eur-lex.europa.eu/eli/reg/2024/1689/oj?locale=de">EU AI Act</a></article>
          </div>
        </section>

        <section className="pl-section kc-section" aria-labelledby="kc-connect">
          <div className="kc-section-heading"><p className="pl-eyebrow">Anbieterübergreifende Anbindung</p><h2 className="pl-h2" id="kc-connect">Ihre Werkzeuge, ein Governance-Rahmen.</h2><p>Die Plattform enthält einen Governance-Router für kompatible API-Aufrufe und eine Microsoft-365-Oberfläche. Harvey und Legora sind mögliche Integrationsziele; eine direkte Integration ist nicht bestätigt. Nur tatsächlich angebundene und geprüfte Abläufe lassen sich technisch kontrollieren.</p></div>
          <div className="pl-actions"><Link className="pl-btn" to="/welcome?next=%2Fapp%2Fgovernance%2Frouter">Governance-Router öffnen</Link><Link className="pl-btn" to="/welcome?next=%2Fapp%2Fgovernance%2Fmicrosoft365">Microsoft-365-Bereich öffnen</Link></div>
        </section>

        <section className="pl-section kc-section kc-start" id="einstieg" aria-labelledby="kc-start">
          <div><p className="pl-eyebrow">Direkter Einstieg</p><h2 className="pl-h2" id="kc-start">Jetzt mit Governance beginnen.</h2><p>Nutzen Sie zunächst anonymisierte oder synthetische Beispiele. Der berufsspezifische Einsatz mit vertraulichen Daten setzt eine gesonderte Abnahme voraus. Für das bestehende Governance OS gelten die veröffentlichten Angebote; ein Sondertarif je Berufsträger ist noch nicht verfügbar.</p></div>
          <div className="pl-actions"><Link className="pl-btn pl-btn--solid pl-btn--lg" to={START}>Konto erstellen / anmelden <ArrowRight size={17} aria-hidden="true" /></Link><Link className="pl-btn pl-btn--lg" to="/governance-os">Governance-Angebot ansehen</Link><Link className="pl-btn" to="/audit?source=kanzleien">Kanzlei-Website separat prüfen</Link></div>
        </section>

        <section className="pl-section kc-section" aria-labelledby="kc-faq">
          <h2 className="pl-h2" id="kc-faq">Häufige Fragen</h2>
          <div className="pl-faq">
            <details><summary>Ist Governance OS bereits für Mandats- und Patientengeheimnisse freigegeben?</summary><p>Nein. Bestehende Module unterstützen die Organisation und Dokumentation. Anbieterprüfung, berufsspezifische Verträge, Falltrennung, sichere Laufzeitkontrollen und rechtliche Bewertung bleiben vor einem produktiven Einsatz erforderlich.</p></details>
            <details><summary>Ersetzt der § 203-Check eine juristische Prüfung?</summary><p>Nein. Er erfasst nur Ihre Selbsteinschätzung und liefert eine lokale Maßnahmenliste. Er verarbeitet keine Fallinhalte und prüft keine tatsächlichen Systeme.</p></details>
            <details><summary>Ersetzt die Kontrollschicht Harvey, Legora oder andere KI-Tools?</summary><p>Nein. Ziel ist eine ergänzende Kontrollschicht, nicht ein Ersatz für juristische Fachanwendungen. Technisch erfasst werden nur unterstützte und tatsächlich eingebundene Schnittstellen.</p></details>
            <details><summary>Was ist mit meinem bisherigen Website-Check?</summary><p>Der <Link to="/audit?source=kanzleien">Website-Check</Link> bleibt unabhängig nutzbar und prüft die öffentlich erreichbare Website, nicht Mandatsdaten oder interne KI-Prozesse.</p></details>
          </div>
        </section>
      </main>
      <ProductFooter />
    </div>
  );
}
