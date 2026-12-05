import { useMemo, useState } from 'react';
import { RUN_STATUS_LABEL } from '../catalog';
import { useGovOs } from '../GovOsContext';
import { HardButton, Metric, PageIntro, Panel, PanelHead, SeverityChip } from '../components/ui';

export function AutomatisierungPage() {
  const { automations, startAutomation, pauseAutomation, approveGate } = useGovOs();
  const [activeId, setActiveId] = useState(automations[0]?.id ?? '');
  const active = useMemo(
    () => automations.find((a) => a.id === activeId) ?? automations[0],
    [automations, activeId],
  );

  const running = automations.filter((a) => a.status === 'running').length;
  const waiting = automations.filter((a) => a.status === 'waiting').length;
  const today = automations.reduce((sum, a) => sum + a.runsToday, 0);

  if (!active) return null;

  return (
    <div>
      <PageIntro
        kicker="Prozessfabrik"
        title="Automatisierung"
        body="Zwölf Behördenprozesse, die vorbereiten, prüfen und dokumentieren. Human Gates vor Meldung, Bescheid, Zuschlag und Haushaltsanordnung. Jeder Lauf schreibt in den Prüfpfad."
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Katalog" value={automations.length} hint="Pflichtprozesse" />
        <Metric label="Läuft" value={running} />
        <Metric label="Gates" value={waiting} hint="Zeichnung offen" />
        <Metric label="Läufe heute" value={today} />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel>
          <PanelHead kicker="Katalog" title="Behördenprozesse" />
          <ul className="divide-y divide-titanium-800">
            {automations.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setActiveId(item.id)}
                  className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left ${
                    item.id === active.id ? 'bg-security-500/10' : 'hover:bg-obsidian-800/50'
                  }`}
                >
                  <span>
                    <span className="block text-sm text-titanium-100">{item.name}</span>
                    <span className="block font-mono text-[10px] text-titanium-500">
                      {item.law} · {item.domain} · {item.runsToday} heute
                    </span>
                  </span>
                  <SeverityChip level={item.status} label={RUN_STATUS_LABEL[item.status]} />
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel>
          <PanelHead kicker={active.domain} title={active.name} />
          <div className="space-y-5 p-4">
            <p className="text-sm leading-6 text-titanium-300">{active.description}</p>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="font-mono text-[10px] tracking-wider text-titanium-500 uppercase">Rechtsgrund</dt>
                <dd className="mt-1 text-titanium-100">{active.law}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] tracking-wider text-titanium-500 uppercase">SLA</dt>
                <dd className="mt-1 font-mono text-titanium-100">{active.sla}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] tracking-wider text-titanium-500 uppercase">Verantwortlich</dt>
                <dd className="mt-1 text-titanium-100">{active.owner}</dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] tracking-wider text-titanium-500 uppercase">Human Gate</dt>
                <dd className="mt-1 text-titanium-100">{active.humanGate ? 'Pflicht' : 'nicht erforderlich'}</dd>
              </div>
            </dl>

            <ol className="space-y-2">
              {active.steps.map((step, index) => {
                const done = index < active.currentStep;
                const current = index === active.currentStep && active.status !== 'idle';
                return (
                  <li key={step} className="flex items-center gap-3 border border-titanium-800 px-3 py-2">
                    <span
                      className={`flex h-6 w-6 items-center justify-center font-mono text-[10px] ${
                        done
                          ? 'bg-security-500 text-white'
                          : current
                            ? 'border border-brass-400 text-brass-300'
                            : 'border border-titanium-700 text-titanium-500'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span className={`text-sm ${current ? 'text-titanium-50' : 'text-titanium-400'}`}>{step}</span>
                    {current && (
                      <span className="ml-auto font-mono text-[10px] tracking-wider text-brass-400 uppercase">
                        {active.status === 'waiting' ? 'Gate' : 'aktiv'}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>

            <div className="flex flex-wrap gap-2">
              <HardButton onClick={() => startAutomation(active.id)} disabled={active.status === 'running'}>
                Lauf starten
              </HardButton>
              <HardButton variant="ghost" onClick={() => pauseAutomation(active.id)} disabled={active.status === 'idle'}>
                Pausieren
              </HardButton>
              <HardButton variant="warn" onClick={() => approveGate(active.id)} disabled={active.status !== 'waiting'}>
                Gate zeichnen
              </HardButton>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
