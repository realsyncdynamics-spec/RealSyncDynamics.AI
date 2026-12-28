import { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BotSetup } from './BotSetup';
import { anchors, sections as tabs, ToolLinks } from './AgencyNav';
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
const dates = ['date', 'paid', 'due', 'expenseDate'];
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
  const rev = useRef<string | null>(null),
    session = useRef(0);
  const rows = vault?.rows ?? [];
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
      Q('');
      M('');
      ref.current?.scrollIntoView?.({ block: 'start' });
    }
    if (hash === '#studio')
      document.getElementById('agentur-studio')?.scrollIntoView?.();
  }, [hash, routeKey]);

  useEffect(() => {
    let alive = true;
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
  }, [scope]);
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
    T(0);
  }
  useEffect(() => {
    if (!vault) return;
    let timer: number;
    function reset() {
      clearTimeout(timer);
      timer = window.setTimeout(lock, 900000);
    }
    function changed(e: StorageEvent) {
      if (e.key === key || !e.key) lock();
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
  }, [vault, key]);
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
      const prev = localStorage.getItem(key);
      if (file?.size && (prev || file.size > 5000000)) throw Error();
      if (!prev && !file?.size && pass !== f.get('confirm')) {
        M('Zum Anlegen Passwort wiederholen.');
        return;
      }
      const data = prev || (file?.size ? await file.text() : null);
      const v = await unlock(pass, scope, data);
      const saved = data || (await v.seal([]));
      if (localStorage.getItem(key) !== prev) throw Error();
      if (!prev) localStorage.setItem(key, saved);
      rev.current = saved;
      setVault(v);
      form.reset();
    } catch {
      M(
        'Öffnen fehlgeschlagen. Passwort und Speicher prüfen. Import nur in ein leeres Profil.',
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
      if (localStorage.getItem(key) !== rev.current) throw Error();
      localStorage.setItem(key, data);
      rev.current = data;
      setVault({ ...vault, rows: next });
      D(null);
      M('Verschlüsselt gespeichert.');
    } catch {
      M('Speichern fehlgeschlagen. Speicherplatz oder zweiten Tab prüfen.');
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
    navigate('#kunden');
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
  const filtered = (
    tab === 3
      ? bills
      : tab === 5
        ? rows.filter((j) => j.stage === 'Lead')
        : tab === 6
          ? rows.filter((j) => j.stage === 'Kampagne')
          : rows
  ).filter((j) =>
    [j.customer, j.project, j.number, j.contact, j.stage, j.url]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <section ref={ref} className="sales-desk" aria-label="Agenturbüro">
      <header>
        <div>
          <small>SYNC & AI　 /　 WEBDESIGN</small>
          <h2>Agenturbüro</h2>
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
            <button onClick={lock}>Sperren</button>
          </>
        )}
      </header>
      <nav>
        {tabs.map((name, i) => (
          <button
            key={name}
            aria-pressed={tab === i}
            onClick={() => {
              navigate('#' + anchors[i]);
              T(i);
              Q('');
              M('');
            }}
          >
            {name}
          </button>
        ))}
        <Link to="#studio">Zur KI ↑</Link>
      </nav>
      {tab === 5 && (
        <>
          <h3>Leadsmaker · Interessenten</h3>
          <p>
            Firma, Webseite und nächsten Kontakt erfassen. Nach dem Erstgespräch
            die Phase auf Anfrage oder Angebot setzen.
          </p>
          <Link to="/app/scans">Scans</Link>
          <Link to="/app/seo-marketing-dashboard">SEO & Marketing</Link>
        </>
      )}
      {tab === 6 && (
        <>
          <h3>Werbeaktionen</h3>
          <p>
            Projektname als Kampagnentitel, Briefing für Zielgruppe, Kanal und
            Veröffentlichungstermin. Beiträge separat freigeben.
          </p>
          <a
            href="https://app.metricool.com/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Social-Planung in Metricool ↗
          </a>
          <Link to="/app/workflows">Workflows</Link>
          <ToolLinks />
        </>
      )}
      {tab === 9 ? (
        <>
          <ToolLinks />
          <Link to="/app/automations">Automatisierungen</Link>
          <Link to="/app/scheduler">Scan-Zeitpläne</Link>
          <Link to="/app/workflows">Workflows</Link>
          <Link to="/app/bots/inbox">Posteingang</Link>
          <Link to="/finance">Buchhaltung</Link>
          <Link to="/app/evidence">Nachweise</Link>
        </>
      ) : tab === 7 || tab === 8 ? (
        <BotSetup
          key={tab}
          initialProject={botProject}
          scope={scope}
          voice={tab === 8}
          projects={Array.from(
            new Set(rows.map((j) => j.project).filter(Boolean)),
          )}
        />
      ) : tab === 1 ? (
        <>
          <h3>Kundenwebseiten · {sites.length}</h3>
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
          <Link to="/app/websites">Webseiten prüfen ↗</Link>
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
          <p>
            Nur in diesem Browserprofil. Nach 15 Minuten Inaktivität wird
            gesperrt. Sichere die Datei regelmäßig. Ohne Passwort ist keine
            Wiederherstellung möglich.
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
          <details>
            <summary>Verschlüsselte Sicherung wiederherstellen</summary>
            <p>
              Nur bei leerem Speicher. Vorhandene Daten werden nicht
              überschrieben.
            </p>
            <input type="file" name="backup" accept=".enc" />
          </details>
          <button className="primary" disabled={busy}>
            Kartei öffnen
          </button>
        </form>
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
            {money(paid.reduce((n, j) => n + amounts(j).tax, 0))}. Nur lokal
            erfasste Zahlungen und Projektkosten. Keine Steuererklärung.
          </p>
          {paid.map((j) => (
            <p key={j.id}>
              {j.paid} · {j.customer} · {j.number} · {money(amounts(j).total)}
            </p>
          ))}
          <Link to="/finance">Steuerordner ↗</Link>
          <Link to="/finance/documents">Belege ↗</Link>
          <Link to="/finance/exports">Steuerexporte ↗</Link>
          <p>
            Die lokalen Einträge werden nicht automatisch in die Steuerordner
            übertragen.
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
                {stages.map((s) => (
                  <option key={s}>{s}</option>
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
            {(Object.keys(fields) as (keyof Job)[]).map((k) => {
              if (
                (isAd || isLead) &&
                ![
                  'customer',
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
                <label key={k}>
                  {k === 'due' && isAd
                    ? 'Veröffentlichung am'
                    : k === 'due' && isLead
                      ? 'Nachfassen am'
                      : k === 'project' && isAd
                        ? 'Kampagnentitel'
                        : k === 'notes' && isAd
                          ? 'Zielgruppe, Kanal und Beitrag'
                          : fields[k]}
                  {['address', 'seller', 'notes', 'service', 'terms'].includes(
                    k,
                  ) ? (
                    <textarea {...props} />
                  ) : (
                    <input
                      {...props}
                      required={k === 'customer'}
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
              {rows.length} Aufträge ·{' '}
              {money(sum(bills.filter((j) => !j.paid)))} offen
            </h3>
            <button className="primary" onClick={() => create()}>
              {tab === 5
                ? '+ Neuer Lead'
                : tab === 6
                  ? '+ Neue Kampagne'
                  : '+ Neuer Auftrag'}
            </button>
          </div>
          <input
            aria-label="Suche"
            placeholder="Kunde, Status, Projekt oder Rechnungsnummer"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          {!filtered.length && <p>Keine passenden Einträge.</p>}
          {filtered.map((j) => (
            <div className="sa-row" key={j.id}>
              <div>
                <strong>
                  {j.customer} · {j.project}
                </strong>
                <p>
                  {j.stage} {j.number} · {money(amounts(j).total)}{' '}
                  {j.due &&
                    (j.stage === 'Lead'
                      ? ' · nachfassen '
                      : j.stage === 'Kampagne'
                        ? ' · geplant '
                        : ' · fällig ') + j.due}
                </p>
              </div>
              {j.url && (
                <a href={j.url} target="_blank" rel="noopener noreferrer">
                  Live ↗
                </a>
              )}
              {j.site && (
                <Link to={'/builder/' + encodeURIComponent(j.site)}>
                  Builder
                </Link>
              )}
              <button onClick={() => edit(j)}>Öffnen</button>
              <button onClick={() => startBot(j, false)}>
                Chatbot einrichten
              </button>
              <button onClick={() => startBot(j, true)}>
                Telefonbot einrichten
              </button>
              <button
                onClick={() =>
                  edit({
                    ...blank,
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
                  {j.stage === 'Angebot' ? 'Angebot' : 'Rechnung'} drucken / PDF
                </button>
              )}
              <button
                onClick={() => {
                  if (window.confirm('Diesen lokalen Auftrag löschen?'))
                    void save(rows.filter((r) => r.id !== j.id));
                }}
              >
                Löschen
              </button>
            </div>
          ))}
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
