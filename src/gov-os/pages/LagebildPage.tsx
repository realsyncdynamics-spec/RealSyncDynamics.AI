import { Link } from 'react-router-dom';
import { CASES, CRISIS, FRAMEWORKS, METRICS, RUN_STATUS_LABEL, TENANT } from '../catalog';
import { useGovOs } from '../GovOsContext';
import { HardButton, Metric, PageIntro, Panel, PanelHead, SeverityChip } from '../components/ui';

export function LagebildPage() {
  const { automations, events, approveGate } = useGovOs();
  const waiting = automations.filter((a) => a.status === 'waiting');
  const running = automations.filter((a) => a.status === 'running');

  return (
    <div>
      <PageIntro
        kicker={`${TENANT.code} · Lagezentrum`}
        title="Lagebild der Landesverwaltung"
        body="Offene Vorgänge, laufende Automationen, Fristen und Gates — ein Bild, keine Folien. Demo-Mandant Thüringen, keine echten Bürgerdaten."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Metric label="Offene Vorgänge" value={METRICS.openCases} hint="eAkte + OZG" />
        <Metric label="Automationen" value={running.length} hint="laufen jetzt" />
        <Metric label="Human Gates" value={waiting.length} hint="warten auf Zeichnung" />
        <Metric label="NIS2-Restfrist" value={`${METRICS.nis2HoursLeft} h`} hint="Vorfall #4" />
        <Metric label="Bürgeranträge" value={METRICS.citizenOpen} hint="OZG offen" />
        <Metric label="Haushalt" value="1 Titel" hint="Bindung kritisch" />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <PanelHead kicker="Live" title="Ereignisstrom" action={<Link to="/gov/os/automatisierung" className="font-mono text-[10px] tracking-wider text-security-400 uppercase">Automation</Link>} />
          <ul className="divide-y divide-titanium-800">
            {events.slice(0, 7).map((ev) => (
              <li key={ev.id}>
                <Link to={ev.href} className="flex items-start gap-3 px-4 py-3 hover:bg-obsidian-800/60">
                  <span className="w-12 shrink-0 font-mono text-[11px] text-titanium-500">{ev.at}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-titanium-100">{ev.title}</span>
                    <span className="block text-xs text-titanium-500">{ev.detail}</span>
                  </span>
                  <SeverityChip level={ev.severity} />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel>
          <PanelHead kicker="Zeichnung" title="Human Gates" />
          <div className="space-y-3 p-4">
            {waiting.length === 0 && (
              <p className="text-sm text-titanium-500">Keine offenen Gates.</p>
            )}
            {waiting.map((item) => (
              <div key={item.id} className="border border-titanium-800 p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm text-titanium-100">{item.name}</p>
                  <SeverityChip level={item.status} label={RUN_STATUS_LABEL[item.status]} />
                </div>
                <p className="mt-1 font-mono text-[10px] text-titanium-500">{item.law} · {item.steps[item.currentStep]}</p>
                <div className="mt-3">
                  <HardButton variant="warn" onClick={() => approveGate(item.id)}>
                    Freigeben
                  </HardButton>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHead kicker="Vorgänge" title="Fristen heute" action={<Link to="/gov/os/vorgaenge" className="font-mono text-[10px] tracking-wider text-security-400 uppercase">Alle</Link>} />
          <ul className="divide-y divide-titanium-800">
            {CASES.slice(0, 5).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm text-titanium-100">{c.title}</p>
                  <p className="font-mono text-[10px] text-titanium-500">{c.id} · {c.owner}</p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-titanium-400">{c.due}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel>
          <PanelHead kicker="Pflicht" title="Regelwerke" action={<Link to="/gov/os/compliance" className="font-mono text-[10px] tracking-wider text-security-400 uppercase">Matrix</Link>} />
          <ul className="divide-y divide-titanium-800">
            {FRAMEWORKS.map((f) => (
              <li key={f.id} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm text-titanium-100">{f.name}</p>
                  <span className="font-mono text-sm tabular-nums text-titanium-200">{f.coverage}%</span>
                </div>
                <div className="mt-2 h-1 bg-obsidian-700">
                  <div className="h-1 bg-security-500" style={{ width: `${f.coverage}%` }} />
                </div>
                <p className="mt-1 font-mono text-[10px] text-titanium-500">{f.open} offen · {f.next}</p>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel className="mt-4">
        <PanelHead kicker="Krise" title="Alarmstufen" action={<Link to="/gov/os/krisenstab" className="font-mono text-[10px] tracking-wider text-security-400 uppercase">Stab</Link>} />
        <div className="grid gap-px bg-titanium-800 sm:grid-cols-2 lg:grid-cols-4">
          {CRISIS.map((c) => (
            <div key={c.id} className="bg-obsidian-900 p-4">
              <SeverityChip level={c.level} label={c.level} />
              <p className="mt-2 text-sm text-titanium-100">{c.title}</p>
              <p className="mt-1 font-mono text-[10px] text-titanium-500">{c.eta} · {c.owner}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}
