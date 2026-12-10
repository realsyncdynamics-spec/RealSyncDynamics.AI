import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, Printer, Download, Mail } from 'lucide-react';

/**
 * AVV/DPA-Template gemäß Art. 28 DSGVO. Wird auf /legal/avv ausgeliefert.
 * Inhalt ist eine ausgefüllte Vorlage, die Kunden als Print/PDF nutzen können —
 * "RealSync Dynamics" ist als Auftragsverarbeiter eingetragen, der Kunde
 * trägt sich als Verantwortlicher ein.
 */
export function AVVTemplate() {
  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100">
      <header className="h-14 border-b border-titanium-900 bg-obsidian-900 flex items-center px-4 print:hidden">
        <Link to="/" className="p-1.5 rounded-none hover:bg-obsidian-800 text-titanium-400 hover:text-titanium-200 mr-3">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-none bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center">
            <FileText className="h-4 w-4 text-white" />
          </div>
          <div className="leading-tight">
            <div className="font-display font-bold text-sm tracking-tight text-titanium-50">AVV-Template</div>
            <div className="text-[11px] text-titanium-400 font-medium">DSGVO Art. 28 · Auftragsverarbeitung</div>
          </div>
        </div>
        <div className="ml-auto flex gap-2">
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold border border-titanium-800 hover:border-security-500 text-titanium-300 hover:text-titanium-50 rounded-none"
          >
            <Printer className="h-3.5 w-3.5" /> Drucken / als PDF speichern
          </button>
          <a
            href="mailto:hi@realsyncdynamicsai.de?subject=AVV%20unterzeichnen"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-security-500 hover:bg-security-600 text-white rounded-none"
          >
            <Mail className="h-3.5 w-3.5" /> AVV anfragen
          </a>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 sm:px-8 py-10 print:py-0 print:px-0 print:max-w-none">
        <div className="bg-obsidian-900 border border-titanium-900 print:bg-white print:border-0 print:text-[#1a1f2b] p-8 sm:p-12 print:p-12 leading-relaxed">

          <div className="border-b border-titanium-800 print:border-titanium-300 pb-6 mb-8">
            <p className="text-xs uppercase tracking-[0.2em] text-titanium-500 mb-2">Vorlage · Stand 2026</p>
            <h1 className="font-display text-3xl font-bold text-titanium-50 print:text-[#0d1117] mb-3">
              Auftragsverarbeitungs-Vereinbarung (AVV)
            </h1>
            <p className="text-sm text-titanium-400 print:text-[#5a6470]">
              gemäß Art. 28 Abs. 3 DSGVO zwischen Verantwortlichem und Auftragsverarbeiter
            </p>
          </div>

          {/* Parteien */}
          <Section title="§ 1 — Parteien">
            <p className="mb-3"><strong>Verantwortlicher:</strong></p>
            <div className="border border-titanium-800 print:border-titanium-300 p-3 mb-4 text-sm font-mono">
              <div>Firma: ______________________________________</div>
              <div>Adresse: _____________________________________</div>
              <div>vertreten durch: _____________________________</div>
              <div>(„<em>Kunde</em>")</div>
            </div>
            <p className="mb-3"><strong>Auftragsverarbeiter:</strong></p>
            <div className="border border-titanium-800 print:border-titanium-300 p-3 text-sm">
              RealSync Dynamics<br />
              Inhaber: Dominik Steiner<br />
              Schwarzburger Str. 31, 98724 Neuhaus am Rennweg, Thüringen, Deutschland<br />
              E-Mail: <a href="mailto:privacy@realsyncdynamicsai.de" className="text-security-400 print:text-[#1f6feb]">privacy@realsyncdynamicsai.de</a><br />
              („<em>RealSync</em>")
            </div>
          </Section>

          {/* Gegenstand */}
          <Section title="§ 2 — Gegenstand, Dauer und Zweck">
            <Para>
              <strong>(1)</strong> Gegenstand der Vereinbarung ist die Verarbeitung personenbezogener Daten durch RealSync im Rahmen der vom Kunden beauftragten SaaS-Leistungen (KI-Workflows, Audit-Log, DSGVO-Selfservice) gemäß Hauptvertrag.
            </Para>
            <Para>
              <strong>(2)</strong> Die Vereinbarung gilt für die Dauer des Hauptvertrags. Sie endet automatisch mit dessen Beendigung.
            </Para>
            <Para>
              <strong>(3)</strong> Zweck der Datenverarbeitung ist die Erbringung der vertraglich vereinbarten Leistungen. RealSync verarbeitet Daten ausschließlich auf dokumentierte Weisung des Kunden.
            </Para>
          </Section>

          {/* Art der Daten */}
          <Section title="§ 3 — Art der personenbezogenen Daten und Kategorien betroffener Personen">
            <Para>
              <strong>(1) Datenkategorien:</strong> Stammdaten (Name, E-Mail), Nutzungsdaten (Login-Zeitpunkte, Aktionsprotokolle), Inhaltsdaten der vom Kunden hochgeladenen oder über die API verarbeiteten Texte/Dokumente, Abrechnungsdaten.
            </Para>
            <Para>
              <strong>(2) Betroffene Personen:</strong> Mitarbeiter und Kunden des Kunden, die die Plattform nutzen oder deren Daten über die Plattform verarbeitet werden.
            </Para>
            <Para>
              <strong>(3)</strong> Die Verarbeitung besonderer Kategorien personenbezogener Daten (Art. 9 DSGVO) bedarf der vorherigen schriftlichen Einzelgenehmigung durch RealSync.
            </Para>
          </Section>

          {/* Pflichten Verarbeiter */}
          <Section title="§ 4 — Pflichten von RealSync">
            <Para>RealSync verpflichtet sich:</Para>
            <ol className="list-decimal pl-6 space-y-2 my-3">
              <li>Daten nur auf dokumentierte Weisung des Kunden zu verarbeiten;</li>
              <li>alle eingesetzten Personen zur Vertraulichkeit zu verpflichten;</li>
              <li>geeignete technische und organisatorische Maßnahmen (TOM, Anhang 1) umzusetzen;</li>
              <li>den Kunden bei Erfüllung der Rechte betroffener Personen (Art. 15-22 DSGVO) zu unterstützen;</li>
              <li>Datenschutzverletzungen unverzüglich, spätestens binnen 24 Stunden, an den Kunden zu melden (Art. 33 DSGVO);</li>
              <li>nach Vertragsende sämtliche personenbezogenen Daten zu löschen oder zurückzugeben (Wahl des Kunden), spätestens nach 30 Tagen, sofern keine gesetzliche Aufbewahrungspflicht entgegensteht.</li>
            </ol>
          </Section>

          {/* Subunternehmer */}
          <Section title="§ 5 — Sub-Auftragsverarbeiter">
            <Para>
              <strong>(1)</strong> Der Kunde stimmt zu, dass RealSync die in der öffentlichen Sub-Prozessoren-Liste (
              <Link to="/legal/sub-processors" reloadDocument className="text-security-400 print:text-[#1f6feb]">/legal/sub-processors</Link>
              ) genannten Unterauftragsverarbeiter einsetzen darf.
            </Para>
            <Para>
              <strong>(2)</strong> Vor Beauftragung neuer oder Wechsel bestehender Sub-Prozessoren wird der Kunde mindestens 30 Tage im Voraus informiert. Der Kunde kann bei begründeten Bedenken widersprechen und in diesem Fall den Hauptvertrag außerordentlich kündigen.
            </Para>
            <Para>
              <strong>(3)</strong> RealSync schließt mit jedem Sub-Prozessor einen DSGVO-konformen Vertrag mit gleichwertigen Schutzpflichten.
            </Para>
          </Section>

          {/* Drittlandtransfer */}
          <Section title="§ 6 — Drittlandtransfer / EU-Datenresidenz">
            <Para>
              <strong>(1)</strong> RealSync betreibt Server primär innerhalb der Europäischen Union. Ein Modus zur ausschließlichen Verarbeitung von KI-Aufrufen auf eigenen EU-Servern („eu_local") wird derzeit nicht angeboten. Ist er für einen Tenant aktiviert, werden KI-Aufrufe blockiert und nicht an externe KI-Anbieter weitergeleitet.
            </Para>
            <Para>
              <strong>(2)</strong> Bei Nutzung externer KI-Anbieter (Anthropic, Google, OpenAI) erfolgt der Transfer in die USA auf Basis der EU-Standardvertragsklauseln 2021/914 sowie unter Berücksichtigung der EuGH-Schrems-II-Anforderungen (zusätzliche Maßnahmen gemäß EDSA Recommendations 01/2020).
            </Para>
          </Section>

          {/* KI-gestützte Verarbeitung / EU AI Act */}
          <Section title="§ 6a — KI-gestützte Datenverarbeitung und EU AI Act Compliance">
            <Para>
              <strong>(1)</strong> RealSync stellt dem Kunden KI-gestützte Software-Tools zur
              Governance- und Risikoanalyse bereit. Im Rahmen der Auftragserfüllung verarbeitet
              RealSync Daten des Kunden ausschließlich im Einklang mit den Weisungen des Kunden,
              den Bestimmungen der DSGVO sowie den geltenden Vorgaben der EU-KI-Verordnung
              (Verordnung (EU) 2024/1689, „EU AI Act“).
            </Para>
            <Para>
              <strong>(2)</strong> RealSync garantiert, dass eingegebene personenbezogene Daten
              sowie geschäftskritische Daten des Kunden nicht zur Weiterentwicklung oder zum
              Training allgemeiner, grundlegender KI-Modelle (GPAI) oder für Dritte verwendet
              werden, es sei denn, dies wurde zwischen den Parteien ausdrücklich und schriftlich
              vereinbart.
            </Para>
            <Para>
              <strong>(3)</strong> RealSync stellt sicher, dass die bereitgestellte Plattform die
              technischen Voraussetzungen erfüllt, um synthetisch generierte Inhalte und
              Ausgaben gemäß den Anforderungen von Art. 50 EU AI Act (u. a. C2PA-Spezifikationen)
              maschinenlesbar zu kennzeichnen.
            </Para>
            <Para>
              <strong>(4)</strong> Zur Datensouveränität und zum Serverstandort der
              KI-Verarbeitung gilt § 6 dieser Vereinbarung entsprechend.
            </Para>
            <Para>
              <strong>(5)</strong> Der Kunde wird darauf hingewiesen, dass die eingesetzten
              KI-Anbieter Eingaben und Ausgaben unabhängig vom Modelltraining für einen
              begrenzten Zeitraum protokollieren, um Verstöße gegen ihre Nutzungsbedingungen
              zu erkennen und zu verhindern („Abuse Monitoring“) sowie um gesetzliche
              Offenlegungspflichten zu erfüllen. Diese Protokolle können Prompt- und
              Antwortinhalte enthalten. Die Aufbewahrung ist auf den jeweils vom Anbieter
              festgelegten Zeitraum begrenzt — bei OpenAI regulär bis zu 30 Tage. Eine
              Verwendung dieser Protokolle zum Modelltraining findet nach Zusicherung der
              Anbieter nicht statt. Details je Anbieter sind der Sub-Prozessoren-Liste zu
              entnehmen.
            </Para>
          </Section>

          {/* Auskunft / Löschung */}
          <Section title="§ 7 — Rechte betroffener Personen">
            <Para>
              <strong>(1)</strong> Wendet sich eine betroffene Person mit einem Anliegen nach Art. 15-22 DSGVO unmittelbar an RealSync, leitet RealSync die Anfrage unverzüglich an den Kunden weiter.
            </Para>
            <Para>
              <strong>(2)</strong> RealSync stellt dem Kunden eine API zur Verfügung, mit der Auskunfts- (Art. 15) und Löschanfragen (Art. 17) automatisiert beantwortet werden können (
              <code className="bg-obsidian-950 print:bg-titanium-100 px-1.5 py-0.5 text-xs">/functions/v1/gdpr-export</code> · <code className="bg-obsidian-950 print:bg-titanium-100 px-1.5 py-0.5 text-xs">/functions/v1/gdpr-delete</code>
              ).
            </Para>
          </Section>

          {/* Kontroll- und Auditrechte */}
          <Section title="§ 8 — Kontroll- und Auditrechte">
            <Para>
              <strong>(1)</strong> Der Kunde hat das Recht, die Einhaltung dieser Vereinbarung beim Auftragsverarbeiter zu überprüfen oder durch beauftragte Dritte überprüfen zu lassen, jeweils nach mindestens 14 Tagen Vorankündigung.
            </Para>
            <Para>
              <strong>(2)</strong> RealSync legt auf Anfrage Audit-Berichte (z.B. Pen-Tests, ISO-Zertifikate sofern vorhanden, Sub-Prozessoren-Liste) vor.
            </Para>
          </Section>

          {/* Haftung */}
          <Section title="§ 9 — Haftung">
            <Para>
              Die Haftung richtet sich nach Art. 82 DSGVO sowie den Bestimmungen des Hauptvertrags. RealSync haftet nicht für Schäden, die durch nicht dokumentierte Weisungen des Kunden entstehen.
            </Para>
          </Section>

          {/* Schluss */}
          <Section title="§ 10 — Schlussbestimmungen">
            <Para>
              <strong>(1)</strong> Es gilt deutsches Recht. Gerichtsstand ist der Sitz von RealSync.
            </Para>
            <Para>
              <strong>(2)</strong> Änderungen und Ergänzungen bedürfen der Schriftform. Sollte eine Bestimmung unwirksam sein, bleibt die Wirksamkeit der übrigen unberührt.
            </Para>
          </Section>

          {/* Anhang TOM */}
          <Section title="Anhang 1 — Technische und organisatorische Maßnahmen (TOM)">
            <h3 className="font-display font-bold text-titanium-50 print:text-[#0d1117] text-base mt-4 mb-2">Vertraulichkeit (Art. 32 Abs. 1 lit. b DSGVO)</h3>
            <ul className="list-disc pl-6 space-y-1.5 text-sm">
              <li>Zutritt: Hosting in zertifizierten Rechenzentren in der EU (Frankfurt am Main).</li>
              <li>Zugang: Magic-Link-Authentifizierung, Multi-Factor-Authentication für Admin-Accounts.</li>
              <li>Zugriff: Row-Level Security (RLS) auf Datenbankebene, granulare Rollen (Owner / Admin / Operator / Viewer).</li>
              <li>Verschlüsselung: TLS 1.3 für alle Verbindungen, AES-256 für Daten at rest.</li>
              <li>Pseudonymisierung: IP-Hashing in Lead-Capture und Audit-Logs.</li>
            </ul>

            <h3 className="font-display font-bold text-titanium-50 print:text-[#0d1117] text-base mt-4 mb-2">Integrität (Art. 32 Abs. 1 lit. b DSGVO)</h3>
            <ul className="list-disc pl-6 space-y-1.5 text-sm">
              <li>Append-only Audit-Log für alle Datenmutationen.</li>
              <li>Prüfsummen für gespeicherte Dateien.</li>
              <li>Versionierung in der Datenbank.</li>
            </ul>

            <h3 className="font-display font-bold text-titanium-50 print:text-[#0d1117] text-base mt-4 mb-2">Verfügbarkeit (Art. 32 Abs. 1 lit. b DSGVO)</h3>
            <ul className="list-disc pl-6 space-y-1.5 text-sm">
              <li>Tägliche Backups, Point-in-Time-Recovery.</li>
              <li>Geo-redundante Backup-Speicherung innerhalb der EU.</li>
              <li>Monitoring + Alerting für kritische Komponenten.</li>
            </ul>

            <h3 className="font-display font-bold text-titanium-50 print:text-[#0d1117] text-base mt-4 mb-2">Belastbarkeit + Wiederherstellbarkeit (Art. 32 Abs. 1 lit. c DSGVO)</h3>
            <ul className="list-disc pl-6 space-y-1.5 text-sm">
              <li>Recovery Time Objective (RTO): 24 Stunden.</li>
              <li>Recovery Point Objective (RPO): 1 Stunde.</li>
              <li>Disaster-Recovery-Plan jährlich getestet.</li>
            </ul>

            <h3 className="font-display font-bold text-titanium-50 print:text-[#0d1117] text-base mt-4 mb-2">Verfahren zur regelmäßigen Überprüfung (Art. 32 Abs. 1 lit. d DSGVO)</h3>
            <ul className="list-disc pl-6 space-y-1.5 text-sm">
              <li>Quartalsweise interne Sicherheits-Reviews.</li>
              <li>Vulnerability-Scanning auf allen Produktivsystemen.</li>
              <li>Mitarbeiter-Schulungen zum Datenschutz mindestens jährlich.</li>
            </ul>
          </Section>

          {/* Anhang Branchenspezifisch */}
          <Section title="Anhang 2 — Branchenspezifische Zusatzvereinbarungen">
            <Para>
              Die folgenden Klauseln gelten <strong>nur</strong>, soweit die jeweilige
              Branche für den Kunden zutrifft und im Hauptvertrag bzw. durch
              Ankreuzen unten ausdrücklich vereinbart wurde. Sie ergänzen die
              §§ 1–10 und gehen diesen im Konfliktfall für den betreffenden
              Sektor vor.
            </Para>

            <h3 className="font-display font-bold text-titanium-50 print:text-[#0d1117] text-base mt-5 mb-2">
              A) Rechtsanwälte, Steuerberater &amp; Berufsgeheimnisträger (§ 203 StGB, § 43e BRAO)
            </h3>
            <div className="border border-titanium-800 print:border-titanium-300 p-2 mb-3 text-sm font-mono">
              ☐ Diese Zusatzvereinbarung wird verbindlich vereinbart.
            </div>
            <ul className="list-disc pl-6 space-y-1.5 text-sm">
              <li>RealSync und alle bei der Verarbeitung mitwirkenden Personen werden vor Tätigkeitsbeginn nach § 203 Abs. 4 StGB schriftlich zur strafbewehrten Verschwiegenheit verpflichtet (sonstige mitwirkende Personen i. S. d. § 203 Abs. 3 StGB). Der Nachweis wird dem Kunden auf Verlangen vorgelegt.</li>
              <li>Sub-Prozessoren werden nur eingesetzt, wenn sie ihrerseits nach § 203 Abs. 4 StGB verpflichtet sind; der Kunde ist über die Hinzuziehung vorab zu unterrichten (§ 43e Abs. 2 BRAO entsprechend).</li>
              <li>Mandats- bzw. mandantenbezogene Daten werden auf Weisung unverzüglich gelöscht oder herausgegeben; eine Verarbeitung zu eigenen Zwecken von RealSync ist ausgeschlossen.</li>
              <li>Zugriffe auf Berufsgeheimnisse erfolgen ausschließlich nach dem Need-to-know-Prinzip und werden gesondert protokolliert.</li>
            </ul>

            <h3 className="font-display font-bold text-titanium-50 print:text-[#0d1117] text-base mt-5 mb-2">
              B) Banken &amp; Finanzdienstleister (§ 25b KWG, MaRisk AT 9, BAIT)
            </h3>
            <div className="border border-titanium-800 print:border-titanium-300 p-2 mb-3 text-sm font-mono">
              ☐ Diese Zusatzvereinbarung wird verbindlich vereinbart.
            </div>
            <ul className="list-disc pl-6 space-y-1.5 text-sm">
              <li>Die Verarbeitung gilt als Auslagerung i. S. d. § 25b KWG bzw. MaRisk AT 9. RealSync unterstützt das Auslagerungsmanagement des Kunden (Risikoanalyse, Dokumentation, Notfallkonzept).</li>
              <li>Uneingeschränkte Informations-, Prüfungs- und Kontrollrechte des Kunden, seiner Internen Revision und Abschlussprüfer sowie der BaFin und der Deutschen Bundesbank — einschließlich Vor-Ort-Prüfungen und vollständiger Auskunfts- und Einsichtsrechte (§ 25b Abs. 3 KWG).</li>
              <li>Weisungs- und uneingeschränkte Kündigungsrechte des Kunden bleiben jederzeit gewahrt; RealSync gewährleistet ein geordnetes Exit-Management und die Datenrückführung ohne Beeinträchtigung des laufenden Betriebs.</li>
              <li>Schwerwiegende Vorfälle und Betriebsstörungen werden unverzüglich gemeldet, kompatibel mit den aufsichtlichen Melde- und Anzeigepflichten des Kunden.</li>
              <li>Eine Weiterverlagerung (Sub-Outsourcing) wesentlicher Leistungen erfolgt nur mit vorheriger Zustimmung des Kunden und unter Durchstellung gleichwertiger Prüf- und Kündigungsrechte.</li>
            </ul>

            <h3 className="font-display font-bold text-titanium-50 print:text-[#0d1117] text-base mt-5 mb-2">
              C) Gesundheit, Pflege &amp; Sozialdaten (Art. 9 DSGVO, § 22 BDSG, § 113c SGB XI, § 80 SGB X)
            </h3>
            <div className="border border-titanium-800 print:border-titanium-300 p-2 mb-3 text-sm font-mono">
              ☐ Diese Zusatzvereinbarung wird verbindlich vereinbart.
            </div>
            <ul className="list-disc pl-6 space-y-1.5 text-sm">
              <li>Besondere Kategorien personenbezogener Daten (insb. Gesundheitsdaten, Art. 9 DSGVO) werden nur auf ausdrückliche, dokumentierte Weisung verarbeitet. RealSync trifft die zusätzlichen Maßnahmen nach § 22 Abs. 2 BDSG (u. a. verschärfte Zugriffsbeschränkung, erweiterte Protokollierung, Pseudonymisierung/Verschlüsselung).</li>
              <li>Bei Verarbeitung von Sozialdaten gelten ergänzend § 80 SGB X und — im Pflegekontext — § 113c SGB XI; die Prüf- und Kontrollrechte der zuständigen Aufsichts- und Sozialleistungsträger werden gewährleistet.</li>
              <li>Der Zugriff erfolgt strikt rollenbasiert nach dem Need-to-know-Prinzip; jeder Zugriff auf besondere Kategorien wird mandantenbezogen protokolliert und ist revisionssicher.</li>
              <li>Eine Übermittlung in Drittländer ist für besondere Kategorien ausgeschlossen, sofern der Kunde nicht ausdrücklich und gesondert zustimmt.</li>
            </ul>

            <p className="text-xs text-titanium-500 print:text-[#7a838e] mt-4">
              Für stark regulierte Mandate stellt RealSync auf Anfrage ein
              vollständig ausformuliertes, sektorspezifisches Dokument zur
              Einzelunterzeichnung bereit (siehe „AVV anfragen").
            </p>
          </Section>

          {/* Unterschriften */}
          <Section title="Unterschriften">
            <div className="grid sm:grid-cols-2 gap-8 mt-6">
              <div>
                <p className="text-sm mb-12">Verantwortlicher (Kunde)</p>
                <div className="border-t border-titanium-700 print:border-[#1a1f2b] pt-2 text-xs text-titanium-500 print:text-[#5a6470]">
                  Ort, Datum, Unterschrift
                </div>
              </div>
              <div>
                <p className="text-sm mb-12">Auftragsverarbeiter (RealSync)</p>
                <div className="border-t border-titanium-700 print:border-[#1a1f2b] pt-2 text-xs text-titanium-500 print:text-[#5a6470]">
                  Ort, Datum, Unterschrift
                </div>
              </div>
            </div>
          </Section>

          <div className="mt-10 pt-6 border-t border-titanium-900 print:border-titanium-300 text-xs text-titanium-500 print:text-[#7a838e]">
            Diese Vorlage ist eine grundlegende Version, kein Ersatz für individuelle Rechtsberatung. Anpassungen an branchenspezifische Anforderungen (z.B. § 203 StGB für Anwaltskanzleien, BAIT/MaRisk für Banken, § 113c SGB XI für Pflege) erforderlich. RealSync stellt auf Wunsch ein angepasstes Dokument zur Unterzeichnung bereit.
          </div>
        </div>

        <div className="mt-6 print:hidden text-center">
          <Link
            to="/contact-sales?source=avv"
            className="inline-flex items-center gap-2 px-5 py-3 bg-security-500 hover:bg-security-600 text-white font-bold rounded-none"
          >
            Branchen-spezifische AVV anfragen <Download className="h-4 w-4" />
          </Link>
        </div>
      </main>

      <footer className="border-t border-titanium-900 bg-obsidian-950 px-4 sm:px-6 py-8 print:hidden">
        <div className="max-w-3xl mx-auto flex flex-col sm:flex-row justify-between gap-3 text-xs text-titanium-500">
          <div>© 2026 RealSync Dynamics</div>
          <div className="flex flex-wrap gap-4">
            <Link to="/legal/privacy" className="hover:text-titanium-300">Datenschutz</Link>
            <Link to="/legal/sub-processors" reloadDocument className="hover:text-titanium-300">Sub-Prozessoren</Link>
            <Link to="/legal/compliance-matrix" className="hover:text-titanium-300">Compliance-Matrix</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8 first:mt-0">
      <h2 className="font-display text-lg font-bold text-titanium-50 print:text-[#0d1117] mb-3">{title}</h2>
      <div className="text-sm text-titanium-300 print:text-[#2c3340]">{children}</div>
    </section>
  );
}

function Para({ children }: { children: React.ReactNode }) {
  return <p className="mb-3">{children}</p>;
}
