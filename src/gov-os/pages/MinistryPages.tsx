import { Link } from 'react-router-dom';
import {
  AGENTS,
  AI_SYSTEMS,
  BUDGET,
  CASE_STATUS_LABEL,
  CASES,
  CITIZEN_SERVICES,
  CRISIS,
  DOCUMENTS,
  EVIDENCE,
  FRAMEWORKS,
  IDENTITIES,
  INTEROP,
  PROCUREMENTS,
  TENANT,
} from '../catalog';
import { DataTable, HardButton, Metric, PageIntro, Panel, PanelHead, SeverityChip } from '../components/ui';

export function VorgaengePage() {
  return (
    <div>
      <PageIntro
        kicker="eAkte"
        title="Vorgänge"
        body="Elektronische Akte mit Zuständigkeit, Mitzeichnung und Frist. Automationen dürfen vorbereiten, nicht zeichnen."
      />
      <Panel>
        <DataTable
          headers={['Aktenzeichen', 'Gegenstand', 'Leistung', 'Status', 'Frist', 'Federführung']}
          rows={CASES.map((c) => [
            <span key="id" className="font-mono text-xs text-titanium-300">{c.id}</span>,
            c.title,
            c.service,
            CASE_STATUS_LABEL[c.status],
            <span key="due" className="font-mono text-xs">{c.due}</span>,
            c.owner,
          ])}
        />
      </Panel>
    </div>
  );
}

export function BuergerdienstePage() {
  const open = CITIZEN_SERVICES.reduce((s, x) => s + x.open, 0);
  return (
    <div>
      <PageIntro
        kicker="OZG"
        title="Bürgerdienste"
        body="Onlinezugangsgesetz-Leistungen mit BundID. Vorprüfung automatisch, Bescheid durch Sachbearbeitung."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Metric label="Leistungen" value={CITIZEN_SERVICES.length} />
        <Metric label="Offene Anträge" value={open} />
        <Metric label="BITV-Lücken" value={CITIZEN_SERVICES.filter((s) => s.bitv === 'gap').length} />
      </div>
      <Panel>
        <DataTable
          headers={['Leistung', 'OZG', 'Kanal', 'SLA', 'Offen', '30 Tage', 'BITV']}
          rows={CITIZEN_SERVICES.map((s) => [
            s.name,
            <span key="ozg" className="font-mono text-xs">{s.ozg}</span>,
            s.channel,
            s.sla,
            String(s.open),
            String(s.done30d),
            s.bitv === 'ok' ? 'erfüllt' : 'Lücke',
          ])}
        />
      </Panel>
    </div>
  );
}

export function CompliancePage() {
  return (
    <div>
      <PageIntro
        kicker="Pflichtenkatalog"
        title="Compliance"
        body="Ein Mandant, sechs Regelwerke. Lücken werden Vorgänge — nicht Tabellenfriedhöfe."
      />
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {FRAMEWORKS.map((f) => (
          <Panel key={f.id}>
            <div className="p-4">
              <p className="font-mono text-[10px] tracking-wider text-titanium-500 uppercase">{f.id}</p>
              <h2 className="mt-1 text-lg font-semibold text-titanium-50">{f.name}</h2>
              <p className="mt-3 font-mono text-3xl tabular-nums text-titanium-50">{f.coverage}%</p>
              <div className="mt-2 h-1 bg-obsidian-700">
                <div className="h-1 bg-security-500" style={{ width: `${f.coverage}%` }} />
              </div>
              <p className="mt-3 text-sm text-titanium-400">{f.open} offene Controls</p>
              <p className="mt-1 font-mono text-[10px] text-titanium-500">{f.next}</p>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

export function PruefpfadPage() {
  return (
    <div>
      <PageIntro
        kicker="Evidence"
        title="Prüfpfad"
        body="Append-only. Jede Automation, jede Zeichnung, jeder Export trägt einen Hash. Für TLfDI und BSI."
      />
      <Panel>
        <DataTable
          headers={['ID', 'Nachweis', 'Hash', 'Zeit', 'Quelle', 'Regelwerke']}
          rows={EVIDENCE.map((e) => [
            <span key="id" className="font-mono text-xs">{e.id}</span>,
            e.title,
            <span key="hash" className="font-mono text-xs text-titanium-400">{e.hash}</span>,
            e.at,
            e.source,
            e.frameworks.join(' · '),
          ])}
        />
      </Panel>
    </div>
  );
}

export function KiRegisterPage() {
  return (
    <div>
      <PageIntro
        kicker="EU AI Act · Annex III"
        title="KI-Register"
        body="Behörden-KI, die über Personen entscheidet, ist Hochrisiko, bis das Gegenteil belegt ist. Human Oversight ist Pflicht, nicht Option."
      />
      <Panel>
        <DataTable
          headers={['ID', 'System', 'Zweck', 'Risiko', 'Aufsicht', 'Residenz', 'Status']}
          rows={AI_SYSTEMS.map((s) => [
            <span key="id" className="font-mono text-xs">{s.id}</span>,
            s.name,
            s.purpose,
            s.risk,
            s.oversight,
            s.residency,
            s.status,
          ])}
        />
      </Panel>
    </div>
  );
}

export function KrisenstabPage() {
  return (
    <div>
      <PageIntro
        kicker="Lagezentrum"
        title="Krisenstab"
        body="NIS2-Meldeketten, Katastrophenschutz und IT-Lage. Die Alarmkette läuft nur nach Freigabe."
      />
      <div className="grid gap-3 md:grid-cols-2">
        {CRISIS.map((c) => (
          <Panel key={c.id}>
            <div className="p-5">
              <SeverityChip level={c.level} label={c.level} />
              <h2 className="mt-3 text-lg font-semibold text-titanium-50">{c.title}</h2>
              <p className="mt-2 font-mono text-xs text-titanium-400">{c.eta}</p>
              <p className="mt-1 text-sm text-titanium-500">{c.owner}</p>
              {c.level !== 'grün' && (
                <div className="mt-4">
                  <Link to="/gov/os/automatisierung">
                    <HardButton variant="warn">Alarmkette öffnen</HardButton>
                  </Link>
                </div>
              )}
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

export function BeschaffungPage() {
  return (
    <div>
      <PageIntro
        kicker="UVgO · VgV · EVB-IT"
        title="Beschaffung"
        body="Schwellenprüfung, Wertung und Vergabevermerk automatisch vorbereitet. Zuschlag nur durch die Vergabestelle."
      />
      <Panel>
        <DataTable
          headers={['Verfahren', 'Gegenstand', 'Art', 'Wert', 'Status', 'Frist']}
          rows={PROCUREMENTS.map((p) => [
            <span key="id" className="font-mono text-xs">{p.id}</span>,
            p.title,
            p.procedure,
            p.value,
            p.status,
            p.due,
          ])}
        />
      </Panel>
    </div>
  );
}

export function HaushaltPage() {
  return (
    <div>
      <PageIntro
        kicker="LHO"
        title="Haushalt"
        body="Keine Anordnung ohne Mittelbindung. Titel mit Rest unter 10 % gehen ins Lagebild."
      />
      <Panel>
        <DataTable
          headers={['Titel', 'Bezeichnung', 'Soll', 'Bindung', 'Ist', 'Rest', 'Lage']}
          rows={BUDGET.map((b) => [
            <span key="id" className="font-mono text-xs">{b.id}</span>,
            b.title,
            b.planned,
            b.bound,
            b.spent,
            b.rest,
            <SeverityChip key="st" level={b.status} />,
          ])}
        />
      </Panel>
    </div>
  );
}

export function IdentitaetPage() {
  return (
    <div>
      <PageIntro
        kicker="eIDAS · BundID"
        title="Identität"
        body="Bürger über BundID, Bedienstete über Dienstausweis. MFA für den Public-Sector-Mandanten ist erzwungen."
      />
      <Panel>
        <DataTable
          headers={['Konto', 'Subjekt', 'LoA', 'Rolle', 'MFA', 'Zuletzt']}
          rows={IDENTITIES.map((i) => [
            <span key="id" className="font-mono text-xs">{i.id}</span>,
            i.subject,
            i.loa,
            i.role,
            i.mfa ? 'Pflicht' : 'fehlt',
            i.last,
          ])}
        />
      </Panel>
    </div>
  );
}

export function InteropPage() {
  return (
    <div>
      <PageIntro
        kicker="FITKO · DVDV · XÖV"
        title="Interoperabilität"
        body="Fachnachrichten nach Schema, Adressen aus dem DVDV, Quittung in die eAkte."
      />
      <Panel>
        <DataTable
          headers={['Kanal', 'Gegenstelle', 'Schema', 'Letzter Lauf', 'Heute', 'Lage']}
          rows={INTEROP.map((x) => [
            <span key="id" className="font-mono text-xs">{x.id}</span>,
            x.peer,
            <span key="s" className="font-mono text-xs">{x.schema}</span>,
            x.last,
            String(x.messages),
            <SeverityChip key="st" level={x.status} />,
          ])}
        />
      </Panel>
    </div>
  );
}

export function AgentenPage() {
  return (
    <div>
      <PageIntro
        kicker="Kontrollierte Agenten"
        title="Agenten"
        body="Agenten dürfen vorschlagen, fristen und hashen. Sie dürfen nicht bescheiden, zuschlagen oder an das BSI senden."
      />
      <div className="grid gap-3 md:grid-cols-2">
        {AGENTS.map((a) => (
          <Panel key={a.id}>
            <div className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[10px] text-titanium-500">{a.id}</p>
                  <h2 className="text-base font-semibold text-titanium-50">{a.name}</h2>
                </div>
                <SeverityChip
                  level={a.status === 'aktiv' ? 'running' : a.status === 'gate' ? 'waiting' : 'idle'}
                  label={a.status}
                />
              </div>
              <p className="mt-3 text-sm leading-6 text-titanium-400">{a.mandate}</p>
              <p className="mt-3 font-mono text-[10px] text-titanium-500">letzter Lauf {a.last}</p>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

export function DokumentePage() {
  return (
    <div>
      <PageIntro
        kicker="Vorlagen"
        title="Dokumente"
        body="VVT, TOM, AVV, Bescheide, Annex-IV. Erzeugt aus dem Lauf, nicht aus einer leeren Vorlage."
      />
      <Panel>
        <DataTable
          headers={['ID', 'Dokument', 'Art', 'Stand', 'Status']}
          rows={DOCUMENTS.map((d) => [
            <span key="id" className="font-mono text-xs">{d.id}</span>,
            d.title,
            d.kind,
            d.updated,
            d.status,
          ])}
        />
      </Panel>
    </div>
  );
}

export function EinstellungenPage() {
  const rows = [
    ['Mandant', TENANT.name],
    ['Organisationseinheit', TENANT.unit],
    ['Kennung', TENANT.code],
    ['Einstufung', TENANT.classificationFull],
    ['Datenresidenz', TENANT.residency],
    ['MFA', 'erzwungen · Public-Sector-Baseline'],
    ['SSO / BundID', 'aktiv (Demo)'],
    ['US-Provider', 'gesperrt für Bürgerdaten'],
    ['Human Gate', 'Pflicht für Bescheid, Zuschlag, NIS2, Export'],
    ['Version', `${TENANT.operator} ${TENANT.version}`],
  ];
  return (
    <div>
      <PageIntro
        kicker="Baseline"
        title="Einstellungen"
        body="Public-Sector-Mandanten können Sicherheitsvorgaben nicht selbst absenken. Umschaltung nur durch Super-Admin, auditpflichtig."
      />
      <Panel>
        <PanelHead title="Nicht verhandelbar" kicker={TENANT.code} />
        <dl className="divide-y divide-titanium-800">
          {rows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-3">
              <dt className="font-mono text-[11px] tracking-wider text-titanium-500 uppercase">{k}</dt>
              <dd className="text-sm text-titanium-100 sm:col-span-2">{v}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
