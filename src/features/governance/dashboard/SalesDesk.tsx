import { readCloud, writeCloud } from './salesCloud';
import { SalesReceipts } from './SalesReceipts';
import { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BotSetup } from './BotSetup';
import {
  useAgencyAccess,
  groups,
  anchors,
  sections as tabs,
  ToolLinks,
} from './AgencyNav';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { listSites, type SiteOverviewRow } from '../../siteos/siteOsApi';
import {
  unlock,
  blank,
  amounts,
  stages,
  cents,
  validate,
  type Job,
} from './salesVault';
import { SalesMedia, download } from './SalesMedia';
import './SalesDesk.css';
const money = (n: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(
    n / 100,
  );

const fields: Partial<Record<keyof Job, string>> = {
  customer: 'Kunde / Firma',
  contact: 'E-Mail oder Telefon',
  address: 'Rechnungsanschrift',
  project: 'Projektname',
  url: 'Live-URL mit https://',
  domain: 'Domain',
  registrar: 'Registrar / Hosting',
  renewal: 'Verlängerung am',
  followUp: 'Wiedervorlage',
  channel: 'Kanal',
  notes: 'Briefing und nächste Schritte',
  service: 'Leistung und Umfang',
  net: 'Netto in €',
  vat: 'USt. in %',
  seller: 'Absender, Anschrift und Steuerangaben',
  number: 'Rechnungsnummer',
  date: 'Rechnungsdatum',
  period: 'Leistungszeitraum',
  due: 'Fällig am',
  terms: 'Zahlungsdaten und Steuerhinweis',
  paid: 'Bezahlt am',
  cost: 'Projektausgaben in €',
  expenseDate: 'Ausgabedatum',
};
const fieldGroups: Partial<Record<keyof Job, string>> = {
  customer: 'Kontakt und Projekt',
  url: 'Webseite und Domain',
  followUp: 'Vertrieb und Briefing',
  service: 'Angebot und Rechnung',
  cost: 'Ausgaben',
};
const dates = ['renewal', 'followUp', 'date', 'paid', 'due', 'expenseDate'];
function Paper({ j, offer }: { j: Job; offer: boolean }) {
  const a = amounts(j);
  return createPortal(
    <article className="sales-paper">
      <p>{j.seller}</p>
      <hr />
      <h2>
        {offer ? 'Angebot' : 'Rechnung'} {j.number}
      </h2>
      <p>
        {j.date} · Leistungszeitraum {j.period}
      </p>
      <h3>{j.customer}</h3>
      <p>{j.address}</p>
      <h3>{j.project}</h3>
      <p>{j.service}</p>
      <hr />
      <p>
        Netto {money(a.net)}
        <br />
        Umsatzsteuer {j.vat} % · {money(a.tax)}
      </p>
      <h2>Gesamt {money(a.total)}</h2>
      {j.due && <p>Fällig am {j.due}</p>}
      <p>{j.terms}</p>
    </article>,
    document.body,
  );
}
type Vault = Awaited<ReturnType<typeof unlock>>;
export function SalesDesk({ scope }: { scope: string }) {
  const { hash, key: routeKey } = useLocation();
  const navigate = useNavigate();
  const access = useAgencyAccess();
  const ref = useRef<HTMLElement>(null);
  const key = 'sync.agency.v1.' + scope;
  const [vault, setVault] = useState<Vault | null>(null),
    [tab, T] = useState(0),
    [msg, M] = useState(''),
    [busy, B] = useState(false),
    [query, Q] = useState(''),
    [draft, D] = useState<Job | null>(null),
    [sites, S] = useState<SiteOverviewRow[]>([]),
    [siteStatus, SS] = useState('Webseiten werden geladen …'),
    [year, Y] = useState(String(new Date().getFullYear())),
    [paper, P] = useState<Job | null>(null);
  const [cloud, setCloud] = useState(false);
  const version = useRef<string | null>(null);
  const rev = useRef<string | null>(null),
    session = useRef(0);
  const rows = vault?.rows ?? [];
  const [phase, filterPhase] = useState('');
  const [account, filterAccount] = useState('');
  const editing = Boolean(draft);
  const [botProject, setBotProject] = useState('');
  const isLead = draft?.stage === 'Lead',
    isAd = draft?.stage === 'Kampagne';
  function startBot(j: Job, voice: boolean) {
    setBotProject(j.project);
    navigate(voice ? '#telefonbot' : '#chatbot');
  }

  useEffect(() => {
    const next = anchors.indexOf(hash.slice(1));
    if (next >= 0) {
      if (next !== 7 && next !== 8) setBotProject('');
      T(next);
      filterPhase('');
      filterAccount('');
      Q('');
      M('');
      ref.current?.scrollIntoView?.({ block: 'start' });
    }
    if (hash === '#studio')
      document.getElementById('agentur-studio')?.scrollIntoView?.();
  }, [hash, routeKey]);

  useEffect(() => {
    let alive = true;
    if (tab !== 1 && !(tab === 0 && editing)) return;
    listSites(scope)
      .then((s) => {
        if (alive) {
          S(s);
          SS(s.length ? '' : 'Noch keine Webseiten im Workspace.');
        }
      })
      .catch(() => {
        if (alive) SS('Webseiten konnten nicht geladen werden.');
      });
    return () => {
      alive = false;
    };
  }, [scope, tab, editing]);
  function lock() {
    session.current++;
    setBotProject('');
    setVault(null);
    D(null);
    P(null);
    Q('');
    M('');
    B(false);
    rev.current = null;
    version.current = null;
    filterPhase('');
    filterAccount('');
  }
  useEffect(() => {
    if (!vault) return;
    let timer: number;
    function reset() {
      clearTimeout(timer);
      timer = window.setTimeout(lock, 900000);
    }
    function changed(e: StorageEvent) {
      if (!cloud && (e.key === key || !e.key)) lock();
    }
    reset();
    window.addEventListener('storage', changed);
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('storage', changed);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [vault, key, cloud]);
  useEffect(() => {
    if (paper) {
      const t = setTimeout(() => {
        window.print();
        P(null);
      }, 100);
      return () => clearTimeout(t);
    }
  }, [paper]);
  async function open(form: HTMLFormElement) {
    const f = new FormData(form),
      pass = String(f.get('pass')),
      file = f.get('backup') as File;
    B(true);
    M('');
    try {
      const remote = cloud ? await readCloud(scope) : null;
      const prev = cloud
        ? (remote?.ciphertext ?? null)
        : localStorage.getItem(key);
      if (cloud && file?.size) throw Error();
      if (file?.size && (prev || file.size > 5000000)) throw Error();
      if (!prev && !file?.size && pass !== f.get('confirm')) {
        M('Zum Anlegen Passwort wiederholen.');
        return;
      }
      const data = prev || (file?.size ? await file.text() : null);
      const v = await unlock(pass, scope, data);
      const saved = data || (await v.seal([]));
      if (cloud) {
        version.current =
          remote?.revision ?? (await writeCloud(scope, saved, null));
      } else {
        if (localStorage.getItem(key) !== prev) throw Error();
        if (!prev) localStorage.setItem(key, saved);
      }
      rev.current = saved;
      setVault(v);
      form.reset();
    } catch {
      M(
        cloud
          ? 'Supabase-Kartei nicht geöffnet. Passwort, Verbindung und Zugriffsrechte prüfen.'
          : 'Öffnen fehlgeschlagen. Passwort und Speicher prüfen. Import nur in ein leeres Profil.',
      );
    } finally {
      B(false);
    }
  }
  async function save(next: Job[]) {
    if (!vault || busy) return;
    const token = session.current;
    B(true);
    M('');
    try {
      try {
        validate(next);
      } catch (e) {
        M(e instanceof Error ? e.message : 'Eingaben prüfen');
        return;
      }
      const data = await vault.seal(next);
      if (token !== session.current) return;
      if (cloud) {
        if (!version.current) throw Error();
        const updated = await writeCloud(scope, data, version.current);
        if (token !== session.current) return;
        version.current = updated;
      } else {
        if (localStorage.getItem(key) !== rev.current) throw Error();
        localStorage.setItem(key, data);
      }
      rev.current = data;
      setVault({ ...vault, rows: next });
      if (draft) {
        filterPhase('');
        filterAccount('');
        Q('');
      }
      D(null);
      const target = next[0]?.stage;
      if (draft && (target === 'Lead' || target === 'Kampagne'))
        navigate(target === 'Lead' ? '#leads' : '#werbung');
      M('Verschlüsselt gespeichert.');
    } catch {
      M(
        cloud
          ? 'Speichern fehlgeschlagen. Verbindung oder neuere Version prüfen. Vor erneutem Öffnen Änderungen separat sichern.'
          : 'Speichern fehlgeschlagen. Speicherplatz oder zweiten Tab prüfen.',
      );
    } finally {
      B(false);
    }
  }
  const bills = rows.filter((j) => ['Rechnung', 'Bezahlt'].includes(j.stage));
  const paid = bills.filter((j) => j.paid.startsWith(year + '-'));
  const expenses = rows
    .filter((j) => j.expenseDate.startsWith(year + '-'))
    .reduce((n, j) => n + cents(j.cost || '0'), 0);
  const sum = (js: Job[]) => js.reduce((n, j) => n + amounts(j).total, 0);
  const edit = (j: Job) => {
    if (draft && !window.confirm('Offenen Entwurf verwerfen?')) return;
    D(j);
    if (tab !== 0) navigate('#kunden');
    else ref.current?.scrollIntoView?.({ block: 'start' });
    T(0);
    M('');
  };
  const create = (site = '') =>
    edit({
      ...blank,
      id: crypto.randomUUID(),
      site,
      stage: tab === 5 ? 'Lead' : tab === 6 ? 'Kampagne' : 'Anfrage',
      project: sites.find((s) => s.slug === site)?.name ?? '',
      seller: rows[0]?.seller ?? '',
      terms: rows[0]?.terms ?? '',
    });
  const campaigns = rows.filter((j) => j.stage === 'Kampagne');
  const orders = rows.filter((j) => !['Kampagne', 'Lead'].includes(j.stage));
  const accounts = new Set(orders.map((j) => j.account || j.id));
  const now = new Date();
  const localDay = (d: Date) =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
  const today = localDay(now);
  now.setDate(now.getDate() + 30);
  const soon = localDay(now);
  const sequence = [
    'Lead',
    'Anfrage',
    'Angebot',
    'Umsetzung',
    'Abnahme',
    'Rechnung',
    'Bezahlt',
  ];
  const conversions = new Map<string, { count: number; paid: number }>();
  for (const row of rows) {
    if (!row.campaign) continue;
    const stats = conversions.get(row.campaign) ?? { count: 0, paid: 0 };
    stats.count++;
    if (row.stage === 'Bezahlt') stats.paid++;
    conversions.set(row.campaign, stats);
  }
  const filtered = (
    tab === 10
      ? orders
          .filter((j) => j.domain || j.url)
          .sort((a, b) =>
            (a.renewal || '9999').localeCompare(b.renewal || '9999'),
          )
      : tab === 3
        ? bills
        : tab === 5
          ? rows.filter((j) => j.stage === 'Lead')
          : tab === 6
            ? rows.filter((j) => j.stage === 'Kampagne')
            : orders
  ).filter(
    (j) =>
      (!account || account === (j.account || j.id)) &&
      (!phase || phase === j.stage) &&
      [
        j.domain,
        j.registrar,
        j.product,
        j.channel,
        campaigns.find((c) => c.id === j.campaign)?.project,
        j.customer,
        j.project,
        j.number,
        j.contact,
        j.stage,
        j.url,
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <section ref={ref} className="sales-desk" aria-label="Agenturbüro">
      <header>
        <div>
          <small>Sync &amp; AI eine Marke von RealSync Dynamics AI</small>
          <h2>{tabs[tab]}</h2>
        </div>
        {vault && (
          <>
            <button
              onClick={() =>
                download(
                  new Blob([rev.current!]),
                  'Agentur-' + new Date().toISOString().slice(0, 10) + '.enc',
                )
              }
            >
              Sicherung
            </button>
            <small>{cloud ? 'Supabase' : 'Lokal'}</small>
            <button onClick={lock}>Sperren</button>
          </>
        )}
      </header>
      <nav aria-label="Arbeitsbereiche">
        {groups
          .find(([, ids]) => ids.includes(tab))?.[1]
          .filter(access.canOpen)
          .map((i) => (
            <button
              key={i}
              aria-pressed={tab === i}
              onClick={() => navigate('#' + anchors[i])}
            >
              {tabs[i]}
            </button>
          ))}
        <Link to="#studio">Zur KI ↑</Link>
      </nav>
      {draft && tab !== 0 && (
        <button onClick={() => navigate('#kunden')}>
          Zurück zum offenen Entwurf
        </button>
      )}
      {tab === 5 && (
        <>
          <h3>Leadsmaker · Interessenten</h3>
          <p>
            Firma, Webseite und nächsten Kontakt erfassen. Nach dem Erstgespräch
            die Phase auf Anfrage oder Angebot setzen.
          </p>
        </>
      )}
      {tab === 6 && (
        <>
          <h3>Social Media und Anzeigen</h3>
          <p>
            Kampagne erfassen, Beitrag im Kalender planen und Rückmeldungen über
            „Lead erfassen“ zuordnen.
          </p>
          <ToolLinks social />
        </>
      )}
      {!access.canOpen(tab) ? (
        <Link to="#seiten">Zur Produktion</Link>
      ) : tab === 9 ? (
        <>
          <ToolLinks />
          {access.automations && (
            <Link to="/app/automations">Automatisierungen</Link>
          )}
        </>
      ) : tab === 7 || tab === 8 ? (
        <BotSetup
          key={tab + String(Boolean(vault))}
          initialProject={botProject}
          scope={scope}
          voice={tab === 8}
          projects={Array.from(
            new Set(orders.map((j) => j.project).filter(Boolean)),
          )}
        />
      ) : tab === 1 ? (
        <>
          <h3>Kundenwebseiten · {sites.length}</h3>
          <Link to="/build">Webseite erstellen</Link>

          <p>{siteStatus}</p>
          {sites.map((s) => (
            <div className="sa-row" key={s.slug}>
              <div>
                <strong>{s.name}</strong>
                <p>
                  v{s.version} · {s.status} ·{' '}
                  {rows
                    .filter((j) => j.site === s.slug)
                    .map((j) => j.customer)
                    .join(', ') || 'Ohne sichtbare Zuordnung'}
                </p>
              </div>
              <Link to={'/builder/' + encodeURIComponent(s.slug)}>
                Bearbeiten ↗
              </Link>
              {vault && (
                <button onClick={() => create(s.slug)}>Auftrag anlegen</button>
              )}
            </div>
          ))}
        </>
      ) : tab === 2 ? (
        <SalesMedia />
      ) : !vault ? (
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void open(e.currentTarget);
          }}
        >
          <h3>Kundenkartei öffnen oder anlegen</h3>
          <label>
            Speicherort
            <select
              disabled={busy}
              value={cloud ? 'cloud' : 'local'}
              onChange={(e) => {
                const selected = e.target.value;
                e.currentTarget.form?.reset();
                setCloud(selected === 'cloud');
                M('');
              }}
            >
              <option value="local">Dieser Browser</option>
              <option value="cloud">Supabase · geräteübergreifend</option>
            </select>
          </label>
          <p>
            {cloud
              ? 'Eigene verschlüsselte Kartei in Supabase. Lokale Daten bleiben getrennt.'
              : 'Nur in diesem Browserprofil.'}{' '}
            Nach 15 Minuten Inaktivität wird gesperrt. Sichere die Datei
            regelmäßig. Ohne Passwort ist keine Wiederherstellung möglich.
          </p>
          <div className="sa-grid">
            <label>
              Passwort
              <input
                type="password"
                name="pass"
                minLength={12}
                required
                autoComplete="off"
                placeholder="Mindestens 12 Zeichen"
              />
            </label>
            <label>
              Nur bei Neuanlage wiederholen
              <input type="password" name="confirm" autoComplete="off" />
            </label>
          </div>
          {!cloud && (
            <details>
              <summary>Verschlüsselte Sicherung wiederherstellen</summary>
              <p>
                Nur bei leerem Speicher. Vorhandene Daten werden nicht
                überschrieben.
              </p>
              <input type="file" name="backup" accept=".enc" />
            </details>
          )}
          <button className="primary" disabled={busy}>
            Kartei öffnen
          </button>
        </form>
      ) : tab === 11 ? (
        <SalesReceipts scope={scope} />
      ) : tab === 4 ? (
        <>
          <h3>Zahlungsübersicht</h3>
          <label>
            Jahr
            <input
              type="number"
              value={year}
              min="2000"
              max="2100"
              onChange={(e) => Y(e.target.value)}
            />
          </label>
          <h3>
            {money(sum(paid))} eingegangen · {money(expenses)} Ausgaben
          </h3>
          <p>
            Davon ausgewiesene Umsatzsteuer{' '}
            {money(paid.reduce((n, j) => n + amounts(j).tax, 0))}. Nur in dieser
            Kartei erfasste Zahlungen und Projektkosten. Keine Steuererklärung.
          </p>
          {paid.map((j) => (
            <p key={j.id}>
              {j.paid} · {j.customer} · {j.number} · {money(amounts(j).total)}
            </p>
          ))}
          <button
            disabled={!paid.length && !expenses}
            onClick={() => {
              const csv = [
                [
                  'Datum',
                  'Art',
                  'Rechnung / Projekt',
                  'Kunde',
                  'Betrag EUR',
                  'USt. enthalten EUR',
                ],
                ...paid.map((j) => [
                  j.paid,
                  'Eingang',
                  j.number,
                  j.customer,
                  (amounts(j).total / 100).toFixed(2).replace('.', ','),
                  (amounts(j).tax / 100).toFixed(2).replace('.', ','),
                ]),
                ...rows
                  .filter((j) => j.cost && j.expenseDate.startsWith(year + '-'))
                  .map((j) => [
                    j.expenseDate,
                    'Ausgabe',
                    j.project,
                    j.customer,
                    j.cost.replace('.', ','),
                    '',
                  ]),
              ]
                .map((line) =>
                  line
                    .map(
                      (v) =>
                        '"' +
                        (/^[\s]*[=+@-]/.test(v) ? "'" : '') +
                        v.replaceAll('"', '""') +
                        '"',
                    )
                    .join(';'),
                )
                .join('\r\n');
              download(
                new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }),
                'Zahlungen-' + year + '.csv',
              );
            }}
          >
            Zahlungen als CSV (unverschlüsselt)
          </button>

          <p>
            Die CSV enthält lokale Zahlungen und Ausgaben für das gewählte Jahr.
          </p>
        </>
      ) : draft && tab === 0 ? (
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void save([draft, ...rows.filter((j) => j.id !== draft.id)]);
          }}
        >
          <h3>{isLead ? 'Interessent' : isAd ? 'Kampagne' : 'Auftragsakte'}</h3>
          {isAd ? (
            <p>Beiträge werden separat in der Social-Planung freigegeben.</p>
          ) : isLead ? (
            <p>Für die Übernahme als Auftrag die Phase ändern.</p>
          ) : (
            <p>
              Ein Projekt pro Auftrag. Für Rechnungen Absender, Anschrift,
              Steuerangaben, Leistung, Zeitraum, Betrag, Steuersatz, Nummer,
              Datum und Zahlungsdaten ausfüllen.
            </p>
          )}
          <div className="sa-grid">
            {!isAd && (
              <>
                <label>
                  Phase
                  <select
                    value={draft.stage}
                    onChange={(e) =>
                      D({
                        ...draft,
                        stage: e.target.value,
                        due:
                          isLead ||
                          isAd ||
                          ['Lead', 'Kampagne'].includes(e.target.value)
                            ? ''
                            : draft.due,
                      })
                    }
                  >
                    {stages
                      .filter((s) => s !== 'Kampagne')
                      .map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                  </select>
                </label>
                <label>
                  Leistungsbereich
                  <select
                    value={draft.product}
                    onChange={(e) => D({ ...draft, product: e.target.value })}
                  >
                    <option value="">Auswählen</option>
                    {[
                      'Webseite',
                      'Chatbot',
                      'Telefonbot',
                      'Kombipaket',
                      'Betreuung',
                    ].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Werbeaktion
                  <select
                    value={draft.campaign}
                    onChange={(e) => D({ ...draft, campaign: e.target.value })}
                  >
                    <option value="">Direktanfrage</option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.project || c.customer} · {c.channel}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Webseite
                  <select
                    value={draft.site}
                    onChange={(e) => D({ ...draft, site: e.target.value })}
                  >
                    <option value="">Keine Zuordnung</option>
                    {sites.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {(Object.keys(fields) as (keyof Job)[]).map((k) => {
              if (
                (isAd || isLead) &&
                ![
                  'customer',
                  'channel',
                  'contact',
                  'project',
                  'url',
                  'notes',
                  'due',
                ].includes(k)
              )
                return null;
              const props = {
                value: draft[k],
                onChange: (e: { target: { value: string } }) =>
                  D({ ...draft, [k]: e.target.value }),
              };
              return (
                <div key={k} className="sa-field">
                  {!isAd && !isLead && fieldGroups[k] && (
                    <h4>{fieldGroups[k]}</h4>
                  )}
                  <label>
                    {k === 'customer' && isAd
                      ? 'Auftraggeber / eigene Marke'
                      : k === 'due' && isAd
                        ? 'Veröffentlichung am'
                        : k === 'due' && isLead
                          ? 'Nachfassen am'
                          : k === 'project' && isAd
                            ? 'Kampagnentitel'
                            : k === 'notes' && isAd
                              ? 'Zielgruppe, Kanal und Beitrag'
                              : fields[k]}
                    {[
                      'address',
                      'seller',
                      'notes',
                      'service',
                      'terms',
                    ].includes(k) ? (
                      <textarea {...props} />
                    ) : (
                      <input
                        {...props}
                        required={k === 'customer' || (isAd && k === 'project')}
                        type={
                          dates.includes(k)
                            ? 'date'
                            : k === 'url'
                              ? 'url'
                              : 'text'
                        }
                      />
                    )}
                  </label>
                </div>
              );
            })}
          </div>
          <button disabled={busy} className="primary">
            Speichern
          </button>
          <button type="button" onClick={() => D(null)}>
            Abbrechen
          </button>
        </form>
      ) : (
        <>
          <div className="sa-row">
            <h3>
              {tab === 0
                ? accounts.size + ' Kunden · ' + orders.length + ' Aufträge'
                : filtered.length + ' Treffer'}{' '}
              · {money(sum(bills.filter((j) => !j.paid)))} offen
            </h3>
            {tab === 10 && (
              <p>
                Verlängerungen in den nächsten 30 Tagen sind markiert. Fristen
                manuell pflegen.
              </p>
            )}
            <button className="primary" onClick={() => create()}>
              {tab === 5
                ? '+ Neuer Lead'
                : tab === 6
                  ? '+ Neue Kampagne'
                  : '+ Neuer Auftrag'}
            </button>
          </div>
          {tab === 0 && (
            <div>
              <button
                aria-pressed={!phase && !account}
                onClick={() => {
                  filterPhase('');
                  filterAccount('');
                  Q('');
                }}
              >
                Alle Kunden
              </button>
              {sequence.slice(1).map((stage) => (
                <button
                  key={stage}
                  aria-pressed={phase === stage}
                  onClick={() => filterPhase(phase === stage ? '' : stage)}
                >
                  {stage} ·{' '}
                  {
                    orders.filter(
                      (j) =>
                        j.stage === stage &&
                        (!account || (j.account || j.id) === account),
                    ).length
                  }
                </button>
              ))}
            </div>
          )}
          <input
            aria-label="Suche"
            placeholder="Kunde, Domain, Kampagne, Projekt oder Rechnung"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          {!filtered.length && <p>Keine passenden Einträge.</p>}
          {filtered.map((j) => {
            const ad = j.stage === 'Kampagne',
              lead = j.stage === 'Lead',
              linked = conversions.get(j.id);
            const source = campaigns.find((c) => c.id === j.campaign);
            const next = sequence[sequence.indexOf(j.stage) + 1];
            const due =
              lead || ad ? j.due : j.stage === 'Rechnung' ? j.due : j.followUp;
            const client = j.account || j.id;
            return (
              <article className="sa-row" key={j.id}>
                <div>
                  <small>
                    {j.stage} {j.number} {j.product}
                  </small>
                  <strong style={{ display: 'block' }}>
                    {j.customer} · {j.project}
                  </strong>
                  <p>
                    {j.contact} {j.channel}{' '}
                    {source && ' · ' + (source.project || source.customer)}
                    {ad
                      ? ' · ' +
                        (linked?.count ?? 0) +
                        ' Kontakte · ' +
                        (linked?.paid ?? 0) +
                        ' bezahlt'
                      : !lead && ' · ' + money(amounts(j).total)}
                  </p>
                  {due && (
                    <span className={due <= today ? 'sa-alert' : ''}>
                      {lead
                        ? 'Nachfassen'
                        : ad
                          ? 'Geplant'
                          : j.stage === 'Rechnung'
                            ? 'Fällig'
                            : 'Wiedervorlage'}{' '}
                      · {due}
                    </span>
                  )}
                  {j.domain && (
                    <p>
                      {j.domain} · {j.registrar}{' '}
                      {j.renewal && (
                        <span className={j.renewal <= soon ? 'sa-alert' : ''}>
                          Verlängerung · {j.renewal}
                        </span>
                      )}
                    </p>
                  )}
                </div>
                {j.url && (
                  <a href={j.url} target="_blank" rel="noopener noreferrer">
                    Live ↗
                  </a>
                )}
                <button onClick={() => edit(j)}>Öffnen</button>
                {ad ? (
                  <button
                    className="primary"
                    onClick={() =>
                      edit({
                        ...blank,
                        id: crypto.randomUUID(),
                        stage: 'Lead',
                        campaign: j.id,
                        channel: j.channel,
                      })
                    }
                  >
                    Lead erfassen
                  </button>
                ) : (
                  <>
                    {next && (
                      <button
                        className="primary"
                        onClick={() =>
                          edit({
                            ...j,
                            stage: next,
                            due: lead ? '' : j.due,
                            followUp: lead ? j.due : j.followUp,
                            paid: next === 'Bezahlt' ? today : '',
                            date:
                              next === 'Rechnung' ? j.date || today : j.date,
                          })
                        }
                      >
                        {next === 'Bezahlt' ? 'Zahlung erfassen' : '→ ' + next}
                      </button>
                    )}
                    {!lead && (
                      <>
                        {j.site ? (
                          <Link to={'/builder/' + encodeURIComponent(j.site)}>
                            Builder
                          </Link>
                        ) : (
                          <Link to="/build">Webseite erstellen</Link>
                        )}
                        {access.chat && (
                          <button onClick={() => startBot(j, false)}>
                            Chatbot einrichten
                          </button>
                        )}
                        {access.voice && (
                          <button onClick={() => startBot(j, true)}>
                            Telefonbot einrichten
                          </button>
                        )}
                        {tab === 0 && (
                          <button
                            onClick={() => {
                              filterAccount(client);
                              filterPhase('');
                              Q('');
                            }}
                          >
                            Kundenakte (
                            {
                              orders.filter(
                                (r) => (r.account || r.id) === client,
                              ).length
                            }
                            )
                          </button>
                        )}
                        <button
                          onClick={() =>
                            edit({
                              ...blank,
                              account: client,
                              customer: j.customer,
                              address: j.address,
                              contact: j.contact,
                              seller: j.seller,
                              terms: j.terms,
                              id: crypto.randomUUID(),
                            })
                          }
                        >
                          Folgeauftrag
                        </button>
                        {(j.stage === 'Angebot' || bills.includes(j)) && (
                          <button onClick={() => P(j)}>
                            {j.stage === 'Angebot' ? 'Angebot' : 'Rechnung'}{' '}
                            drucken / PDF
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}
                {!bills.includes(j) && !linked && (
                  <details>
                    <summary>Weitere Aktionen</summary>
                    <button
                      onClick={() => {
                        if (
                          window.confirm(
                            'Diesen Eintrag aus der aktuellen Kartei löschen?',
                          )
                        )
                          void save(rows.filter((r) => r.id !== j.id));
                      }}
                    >
                      Löschen
                    </button>
                  </details>
                )}
              </article>
            );
          })}
          <p>
            Dokumente vor dem Versand prüfen. Der Druck erzeugt keine
            strukturierte E-Rechnung. Ausgestellte Fassungen separat
            archivieren.
          </p>
        </>
      )}
      <p role="status">{msg}</p>
      {paper && <Paper j={paper} offer={paper.stage === 'Angebot'} />}
    </section>
  );
}
