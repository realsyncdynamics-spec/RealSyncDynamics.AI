import { useLang } from '../../i18n/useLang';
import { Link, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { WorkspaceSidePanel } from './WorkspaceSidePanel';
import { GovernanceAddressBar } from './GovernanceAddressBar';
import { LangToggle } from '../handoff/LangToggle';
import { TAB_MODULES } from './governanceModules';
import { navLockTitle, useNavLock } from './useNavLock';

export function SiteOsTools({ open, onClose, onLoadUrl, onAssistant, onBrowserAgent }: {
  open: boolean; onClose: () => void; onLoadUrl: (url: string) => void;
  onAssistant: () => void; onBrowserAgent: () => void;
}) {
  const lockFor = useNavLock();
  const { t } = useLang();
  const { pathname } = useLocation();
  const [tab, setTab] = useState<'tools' | 'options'>('tools');
  return <WorkspaceSidePanel dock open={open} onClose={onClose} title="Tools & Optionen">
    <nav className="sync-os-tabs" aria-label="Seiten-OS-Bereiche">
      <button type="button" aria-pressed={tab === 'tools'} onClick={() => setTab('tools')}>Tools</button>
      <button type="button" aria-pressed={tab === 'options'} onClick={() => setTab('options')}>Optionen</button>
    </nav>
    <div hidden={tab !== 'tools'}>
    {pathname.startsWith('/app/bots') && <div className="sync-tool-list">
      <Link to="/app/bots/inbox?tab=appointments" onClick={onClose}>Kalender & Terminanfragen</Link>
      <Link to="/app/bots" onClick={onClose}>Bots konfigurieren</Link>
      <Link to="/app/bots/whatsapp" onClick={onClose}>Kanäle & Anbindungen</Link>
      <Link to="/app/scheduler" onClick={onClose}>Social-Planung</Link>
    </div>}
    <div className="sync-tool-list">
      <button type="button" onClick={onAssistant}>Assistent öffnen</button>
      <button type="button" onClick={onBrowserAgent}>Browser-Agent öffnen</button>
    </div>
    <details open><summary>Browser, Prüfungen & Berichte</summary>
      <div className="sync-tool-list">
        <GovernanceAddressBar onLoadUrl={(url) => { onLoadUrl(url); onClose(); }} />
        <Link to="/audit" onClick={onClose}>Website prüfen</Link>
        <Link to="/app/evidence" onClick={onClose}>Nachweise</Link>
        <Link to="/app/reports" onClick={onClose}>Berichte</Link>
      </div>
    </details>
    <details><summary>Alle Tools & Module ({TAB_MODULES.length})</summary>
      <div className="sync-tool-list">{TAB_MODULES.map((module) => {
        const lock = lockFor({ route: module.route, module });
        return <Link key={module.id} to={module.route} onClick={onClose}
          title={lock.locked ? navLockTitle(module.label, lock) : module.description}>
          {module.label}{lock.locked ? ' · Gesperrt' : ''}<small>{module.description}</small>
        </Link>;
      })}</div>
    </details>
    </div>
    <div hidden={tab !== 'options'}>
    <details open><summary>Sprache, Konto & Navigation</summary>
      <div className="sync-tool-list"><LangToggle /><p>{t('shellRegion')}</p>
        <Link to="/app/billing" onClick={onClose}>Plan & Abrechnung</Link>
        <Link to="/" onClick={onClose}>Startseite</Link>
        <Link to="/pricing" onClick={onClose}>Preise</Link>
      </div>
    </details>
    </div>
    <p className="sync-os-hint">Seiten-OS einklappen, um mehr Arbeitsfläche zu erhalten.</p>
  </WorkspaceSidePanel>;
}
