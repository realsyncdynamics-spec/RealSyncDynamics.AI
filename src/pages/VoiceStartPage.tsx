import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { SEOHead } from '../components/SEOHead';
import { getSupabase } from '../lib/supabase';
import { standaloneVoiceOfferById, formatPriceEur } from '@/shared/pricing';
import { voiceOnboardingHandoffEnabled } from '../config/voice-onboarding';
import {
  botPatchFromHandoff,
  checkoutOfferFor,
  clearPendingHandoff,
  loadPendingHandoff,
  parseHandoffFragment,
  savePendingHandoff,
  type Day,
  type VoiceOnboardingHandoff,
} from '../features/voice/onboardingHandoff';

/**
 * /voice/start — Übergabe aus dem Selbst-Onboarding (voice.realsyncdynamicsai.de).
 *
 * 1. Angaben aus dem Link-Anker prüfen und im Browser merken (Anker danach entfernen).
 * 2. Anmelden oder Konto anlegen (/welcome?next=/voice/start).
 * 3. Ohne Voice-Bot: weiter zum Abo (/voice/checkout/:offerId). Der Bot entsteht erst
 *    nach Zahlung serverseitig (stripe-webhook → provision-voice-agent).
 * 4. Mit Voice-Bot: Begrüßung und `config.onboarding` übernehmen (RLS: nur eigener Mandant).
 * Freischaltung, Kontingent und Telefonie setzt diese Seite nie.
 */

const ONBOARDING_URL = 'https://voice.realsyncdynamicsai.de/onboarding.html';
const START_PATH = '/voice/start';

const BRANCH_LABEL: Record<string, string> = {
  trades: 'Handwerk',
  butcher: 'Metzgerei',
  auto_repair: 'KFZ-Werkstatt',
  gastronomy: 'Gastronomie & Bäckerei',
  property_management: 'Hausverwaltung',
  law_office: 'Kanzlei',
  medical_practice: 'Arzt- & Zahnarztpraxis',
  tax_advisory: 'Steuerberatung',
};
const DAY_LABEL: Record<Day, string> = { mon: 'Mo', tue: 'Di', wed: 'Mi', thu: 'Do', fri: 'Fr', sat: 'Sa', sun: 'So' };

const PARSE_ERROR_TEXT: Record<string, string> = {
  UNSUPPORTED_VERSION: 'Der Link stammt aus einer anderen Version des Onboardings.',
};

function hoursText(h: VoiceOnboardingHandoff): string {
  return (Object.keys(DAY_LABEL) as Day[])
    .map((d) => `${DAY_LABEL[d]} ${h.business_hours[d].length ? h.business_hours[d].map((s) => s.join('–')).join(', ') : 'geschlossen'}`)
    .join(' · ');
}

type AuthState =
  | { status: 'loading' }
  | { status: 'no_user' }
  | { status: 'no_tenant' }
  | { status: 'ready'; tenantId: string };

type BotState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'found'; id: string; name: string; config: unknown }
  | { status: 'error' };

function storage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function VoiceStartPage() {
  const enabled = voiceOnboardingHandoffEnabled();
  const [handoff, setHandoff] = useState<VoiceOnboardingHandoff | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });
  const [bot, setBot] = useState<BotState>({ status: 'loading' });
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  // 1. Anker lesen, prüfen, merken, entfernen.
  useEffect(() => {
    if (!enabled) return;
    const store = storage();
    const hash = window.location.hash;
    if (hash) {
      const r = parseHandoffFragment(hash);
      if (r.ok) {
        if (store) savePendingHandoff(store, r.handoff);
        setHandoff(r.handoff);
      } else if (r.error !== 'NO_HANDOFF') {
        setParseError(PARSE_ERROR_TEXT[r.error] ?? 'Die Angaben aus dem Onboarding konnten nicht gelesen werden.');
      }
      // Anker sofort aus Adresse und Verlauf entfernen (keine Betriebsdaten in geteilten Links).
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      if (r.ok) { setLoaded(true); return; }
    }
    if (store) setHandoff(loadPendingHandoff(store));
    setLoaded(true);
  }, [enabled]);

  // 2. Anmeldung und Mandant (Inhaber/Admin).
  useEffect(() => {
    if (!enabled || !handoff) return;
    let cancelled = false;
    (async () => {
      const sb = getSupabase();
      const { data: sessionData } = await sb.auth.getSession();
      if (cancelled) return;
      if (!sessionData?.session?.user) { setAuth({ status: 'no_user' }); return; }
      const { data: memberships } = await sb
        .from('memberships')
        .select('tenant_id, role')
        .in('role', ['owner', 'admin'])
        .limit(1);
      if (cancelled) return;
      const tenantId = memberships?.[0]?.tenant_id as string | undefined;
      setAuth(tenantId ? { status: 'ready', tenantId } : { status: 'no_tenant' });
    })();
    return () => { cancelled = true; };
  }, [enabled, handoff]);

  // 3. Gibt es schon einen Voice-Bot (nach dem Kauf bereitgestellt)?
  useEffect(() => {
    if (auth.status !== 'ready') return;
    let cancelled = false;
    (async () => {
      const { data, error } = await getSupabase()
        .from('bots')
        .select('id, name, config')
        .eq('tenant_id', auth.tenantId)
        .eq('channel', 'voice')
        .order('created_at', { ascending: false })
        .limit(1);
      if (cancelled) return;
      if (error) { setBot({ status: 'error' }); return; }
      const row = data?.[0] as { id: string; name: string; config: unknown } | undefined;
      setBot(row ? { status: 'found', id: row.id, name: row.name, config: row.config } : { status: 'none' });
    })();
    return () => { cancelled = true; };
  }, [auth]);

  const offerId = useMemo(() => (handoff ? checkoutOfferFor(handoff) : null), [handoff]);
  const offer = standaloneVoiceOfferById(offerId);

  async function applyToBot() {
    if (!handoff || auth.status !== 'ready' || bot.status !== 'found' || applying) return;
    setApplying(true);
    setApplyError(null);
    const patch = botPatchFromHandoff(handoff, bot.config);
    const { error } = await getSupabase()
      .from('bots')
      .update({ greeting: patch.greeting, config: patch.config })
      .eq('id', bot.id)
      .eq('tenant_id', auth.tenantId);
    setApplying(false);
    if (error) { setApplyError('Die Angaben konnten nicht übernommen werden. Bitte später erneut versuchen.'); return; }
    const store = storage();
    if (store) clearPendingHandoff(store);
    setApplied(true);
  }

  function discard() {
    const store = storage();
    if (store) clearPendingHandoff(store);
    setHandoff(null);
  }

  const next = encodeURIComponent(START_PATH);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <SEOHead title="Voice-Assistent übernehmen" noIndex />
      <main className="mx-auto max-w-2xl px-5 py-16 sm:px-8" data-testid="voice-start">
        <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">SYNC Voice · Einrichtung</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Ihren Assistenten übernehmen</h1>

        {!enabled ? (
          <div className="mt-8 border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900" role="note" data-testid="voice-start-disabled">
            Die Übernahme aus dem Onboarding ist noch nicht freigeschaltet. Es wurde nichts gespeichert.
          </div>
        ) : !loaded ? (
          <p className="mt-8 inline-flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Angaben werden geprüft …
          </p>
        ) : applied ? (
          <div className="mt-8 border border-teal-200 bg-teal-50 p-5 text-sm text-teal-900" role="status" data-testid="voice-start-applied">
            Übernommen: Begrüßung und Betriebsangaben stehen jetzt in Ihrem Assistenten. Freischaltung und
            Telefonnummer verwalten Sie unter <Link to="/app/voice" className="font-semibold underline">Voice im Dashboard</Link>.
          </div>
        ) : !handoff ? (
          <div className="mt-8 space-y-3 text-sm text-slate-700" data-testid="voice-start-empty">
            {parseError ? <p className="text-red-700" role="alert">{parseError}</p> : null}
            <p>Es liegen keine Angaben aus dem Onboarding vor.</p>
            <a href={ONBOARDING_URL} className="font-semibold text-teal-800 underline">Zum Onboarding</a>
          </div>
        ) : (
          <>
            <section className="mt-8 border border-slate-200 p-5 text-sm" aria-label="Angaben aus dem Onboarding" data-testid="voice-start-summary">
              <dl className="grid grid-cols-[9rem_1fr] gap-x-4 gap-y-2">
                <dt className="text-slate-500">Betrieb</dt><dd>{handoff.business_name}</dd>
                <dt className="text-slate-500">Branche</dt><dd>{BRANCH_LABEL[handoff.branch]}</dd>
                <dt className="text-slate-500">Stimme</dt><dd className="font-mono">{handoff.voice_id}</dd>
                <dt className="text-slate-500">Übergabe an</dt><dd>{handoff.handoff_target ?? 'Rückruf durch das Team'}</dd>
                <dt className="text-slate-500">Öffnungszeiten</dt><dd>{hoursText(handoff)}</dd>
                <dt className="text-slate-500">Häufige Fragen</dt><dd>{handoff.faq.length}</dd>
                <dt className="text-slate-500">Begrüßung</dt><dd>{handoff.greeting}</dd>
              </dl>
              <button type="button" onClick={discard} className="mt-4 text-xs text-slate-500 underline">
                Angaben verwerfen
              </button>
            </section>

            {auth.status === 'loading' ? (
              <p className="mt-8 inline-flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Anmeldung wird geprüft …
              </p>
            ) : auth.status === 'no_user' ? (
              <p className="mt-8 text-sm text-slate-700" data-testid="voice-start-login">
                Melden Sie sich an oder legen Sie ein Konto an. Ihre Angaben bleiben bis zu 7 Tage in diesem Browser gemerkt.{' '}
                <Link to={`/welcome?next=${next}`} className="font-semibold text-teal-800 underline">Anmelden oder Konto anlegen</Link>
              </p>
            ) : auth.status === 'no_tenant' ? (
              <p className="mt-8 text-sm text-slate-700" data-testid="voice-start-no-tenant">
                Für Ihren Assistenten brauchen Sie ein Unternehmenskonto, in dem Sie Inhaber oder Administrator sind.{' '}
                <Link to={`/welcome?next=${next}`} className="font-semibold text-teal-800 underline">Unternehmenskonto einrichten</Link>
              </p>
            ) : bot.status === 'loading' ? (
              <p className="mt-8 inline-flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Assistent wird gesucht …
              </p>
            ) : bot.status === 'error' ? (
              <p className="mt-8 text-sm text-red-700" role="alert">Ihr Assistent konnte nicht geladen werden. Bitte später erneut versuchen.</p>
            ) : bot.status === 'none' ? (
              <div className="mt-8 space-y-3 text-sm text-slate-700" data-testid="voice-start-checkout">
                <p>
                  Ihr Assistent wird nach Abschluss des Abos eingerichtet. Kommen Sie danach hierher zurück,
                  um die Angaben zu übernehmen.
                </p>
                {offer ? (
                  <Link
                    to={`/voice/checkout/${offer.id}`}
                    className="inline-flex min-h-12 items-center justify-center bg-teal-800 px-6 py-3 font-semibold text-white hover:bg-teal-900"
                  >
                    Weiter zum Paket {offer.name} ({formatPriceEur(offer.monthlyEur)} / Monat)
                  </Link>
                ) : null}
              </div>
            ) : (
              <div className="mt-8 space-y-3 text-sm text-slate-700" data-testid="voice-start-apply">
                <p>
                  Gefunden: <strong>{bot.name}</strong>. Übernommen werden Begrüßung und Betriebsangaben.
                  Freischaltung, Kontingent und Telefonie ändern sich dadurch nicht.
                </p>
                {applyError ? <p className="text-red-700" role="alert">{applyError}</p> : null}
                <button
                  type="button"
                  onClick={applyToBot}
                  disabled={applying}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 bg-teal-800 px-6 py-3 font-semibold text-white hover:bg-teal-900 disabled:cursor-not-allowed disabled:opacity-50"
                  data-testid="voice-start-apply-button"
                >
                  {applying ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  Angaben in den Assistenten übernehmen
                </button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
