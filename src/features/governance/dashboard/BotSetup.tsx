import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createBot, listBots } from '../../bots/api';
import { useOptionalTenant } from '../../../core/access/TenantProvider';
export function BotSetup({
  scope,
  voice,
  projects,
  initialProject,
}: {
  scope: string;
  voice: boolean;
  projects: string[];
  initialProject: string;
}) {
  const [step, S] = useState(0),
    [name, N] = useState(initialProject),
    [goal, G] = useState(''),
    [handoff, H] = useState(''),
    [hello, A] = useState(
      'Hallo, ich bin der KI-Assistent. Wie kann ich helfen?',
    ),
    [id, I] = useState(''),
    [msg, M] = useState(''),
    [busy, B] = useState(false);
  const pending = useRef(false),
    tenant = useOptionalTenant();
  const can =
    tenant?.activeTenantId === scope &&
    tenant.hasFeature('bots.enabled') &&
    tenant.hasFeature(voice ? 'bots.voice' : 'bots.chat');
  const channel = voice ? 'voice' : 'chat';
  async function prepare() {
    if (
      !can ||
      pending.current ||
      !name.trim() ||
      !hello.trim() ||
      !goal.trim() ||
      !handoff.trim() ||
      step !== 2
    )
      return;
    pending.current = true;
    B(true);
    M('');
    try {
      const bots = await listBots(scope);
      const found = bots.find(
        (b) =>
          b.channel === channel &&
          b.name.trim().toLowerCase() === name.trim().toLowerCase(),
      );
      if (found) {
        M(
          'Gleichnamiger Bot vorhanden. Bitte die Zuordnung vor der Bearbeitung prüfen.',
        );
        I(found.id);
        return;
      }
      const b = await createBot({
        tenant_id: scope,
        name: name.trim(),
        channel,
        greeting: hello.trim(),
        persona: goal.trim() + '\nÜbergabe: ' + handoff.trim(),
        enabled: false,
      });
      I(b.id);
      M(
        b.enabled
          ? 'Aktivstatus unerwartet. Bitte sofort prüfen.'
          : 'Entwurf gespeichert. Der Bot ist deaktiviert.',
      );
    } catch {
      M('Anlegen nicht bestätigt. Bitte zuerst die Bot-Liste prüfen.');
    } finally {
      pending.current = false;
      B(false);
    }
  }
  return (
    <div>
      <h3>
        {voice ? 'Telefonbot' : 'Chatbot'} einrichten · Schritt {step + 1}/3
      </h3>
      <p>
        {voice
          ? 'Rufnummer und Telefonie müssen separat eingerichtet und getestet werden.'
          : 'Nach dem Anlegen im Bot-Editor testen und den Einbettungscode prüfen.'}
      </p>
      {step === 0 ? (
        <>
          <label>
            Projekt oder Bot-Name
            <input
              list="agentur-projekte"
              value={name}
              onChange={(e) => N(e.target.value)}
              maxLength={80}
            />
          </label>
          <datalist id="agentur-projekte">
            {projects.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
          <label>
            Aufgabe und Grenzen
            <textarea
              value={goal}
              onChange={(e) => G(e.target.value)}
              placeholder="Beispiel: Rückrufwunsch aufnehmen, keine Preise zusagen"
            />
          </label>
        </>
      ) : step === 1 ? (
        <>
          <label>
            Begrüßung
            <textarea value={hello} onChange={(e) => A(e.target.value)} />
          </label>
          <label>
            Wann an einen Menschen übergeben?
            <textarea value={handoff} onChange={(e) => H(e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <p>
            {name} · {goal}
          </p>
          <p>{hello}</p>
          <p>Übergabe · {handoff}</p>
          <p>
            Beim Anlegen werden diese vier Angaben in deinem bestehenden
            Bot-Workspace gespeichert. Keine Zugangsdaten oder privaten
            Kontaktdaten eintragen.
          </p>
          {!id && (
            <button disabled={!can || busy} onClick={prepare}>
              Deaktivierten Entwurf anlegen
            </button>
          )}
          {!can && <p>Bot-Berechtigung fehlt.</p>}
          {id && (
            <Link to={'/app/bots/' + encodeURIComponent(id)}>
              Bot prüfen und konfigurieren ↗
            </Link>
          )}
        </>
      )}
      <p role="status">{msg}</p>
      {step > 0 && !id && (
        <button disabled={busy} onClick={() => S(step - 1)}>
          Zurück
        </button>
      )}
      {step < 2 && (
        <button
          className="primary"
          disabled={
            step === 0
              ? !name.trim() || !goal.trim()
              : !hello.trim() || !handoff.trim()
          }
          onClick={() => S(step + 1)}
        >
          Weiter
        </button>
      )}
      <Link to="/app/bots">Meine Bots</Link>
      <Link to="/app/bots/inbox?tab=appointments">Termine</Link>
    </div>
  );
}
