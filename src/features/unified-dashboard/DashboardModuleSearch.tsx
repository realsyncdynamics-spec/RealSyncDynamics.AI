import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildModuleDirectory, directoryRouteLabel, searchModuleDirectory } from './dashboardModuleDirectory';
import type { UnifiedCapabilityId } from './unifiedCatalog';

export function DashboardModuleSearch({ onSelectTool, onNavigate, toolSelectionBlocked = false }: {
  onSelectTool: (id: UnifiedCapabilityId) => void;
  onNavigate: () => void;
  toolSelectionBlocked?: boolean;
}) {
  const [query, setQuery] = useState('');
  const entries = useMemo(buildModuleDirectory, []);
  const results = useMemo(() => searchModuleDirectory(entries, query), [entries, query]);
  return <section aria-label="Werkzeug-Finder" data-testid="dashboard-module-search">
    <label htmlFor="rsu-module-search">Werkzeuge und Arbeitsbereiche finden</label>
    <input id="rsu-module-search" className="sync-input" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="z. B. Kalender, Video, Kosten, Voice" />
    <p role="status">{query.trim() ? results.length + ' passende Einträge' : 'Direktzugriff für den Betriebsalltag'}</p>
    {toolSelectionBlocked && <p>Aktuellen Entwurf zuerst sichern oder über „Neu“ schließen, bevor ein anderes Werkzeug gewählt wird.</p>}
    <div className="sync-tool-list">
      {results.map(entry => entry.kind === 'route'
        ? <Link key={entry.id} to={entry.to} onClick={onNavigate}><strong>{entry.label}</strong><small>{entry.detail} · {directoryRouteLabel(entry.to)}</small></Link>
        : <button key={entry.id} type="button" data-testid={'module-tool-' + entry.capability} disabled={toolSelectionBlocked} onClick={() => onSelectTool(entry.capability)}><strong>{entry.label}</strong><small>{entry.detail} · Werkzeug auswählen, noch nicht ausführen</small></button>)}
    </div>
    {!results.length && <p>Keine passenden Werkzeuge. Andere Suchbegriffe verwenden.</p>}
    <p>Die Navigation erteilt keine Berechtigung und löst keine Buchung aus. CRM und kaufbare KI-Kontingente sind noch nicht vollständig implementiert.</p>
  </section>;
}
