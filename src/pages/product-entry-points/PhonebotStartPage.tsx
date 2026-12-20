import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { governanceHandoffHref } from '../../features/siteos/scanHandoff';
import { ArrowRight, AudioLines, Bot, CheckCircle2, ShieldCheck } from 'lucide-react';
import { SEOHead } from '../../components/SEOHead';
import { CapabilityAvailabilityNotice } from '../../components/landing/CapabilityAvailabilityNotice';
import { formatPriceEur, PRICING_TAX_MODE, pricingTaxNote, VOICE_STANDALONE_OFFERS, VOICE_STANDALONE_TOPUP, VOICE_STANDALONE_AVATAR } from '@/shared/pricing';
import { getImplementation, STATUS_LABEL } from '../../product/implementation-status';
import { canOfferVoiceCheckout } from '../../config/voice-checkout';

/**
 * Eigenständiger Voice-Agent-Einstieg auf der BESTEHENDEN Route /phonebot/start.
 *
 * Der neue Katalog ist eine Vorschau. Die neuen Price-IDs, Entitlements,
 * Agent-Provisioning und produktive Telefonie sind noch nicht E2E freigegeben.
 * Deshalb gibt es hier nur dann einen Kauf-Knopf (→ /voice/checkout/:offerId),
 * wenn `canOfferVoiceCheckout` es erlaubt: Anzeige-Schalter
 * VITE_VOICE_CHECKOUT_ENABLED, deployte Function und freigegebenes Angebot.
 * Default: kein Kauf-Knopf.
 *
 * Das Governance-Voice-Add-on (150 EUR) ist NICHT Teil dieses Katalogs.
 * Preise stammen ausschließlich aus shared/pricing.ts.
 */
const WAITLIST_URL = '/warteliste?interest=bots&utm_source=voice-product&utm_medium=product-page&utm_campaign=voice-agent-preview';

const STEPS = [
  {
    title: 'Betrieb auswählen',
    text: 'Branche und Einsatzbereich im bestehenden Voice-Konfigurator festlegen.',
  },
  {
    title: 'Assistent gestalten',
    text: 'Stimme, Anwendungsfall und erlaubte Aufgaben im Vorschau-Onboarding auswählen.',
  },
  {
    title: 'Freigabe und Aktivierung',
    text: 'Vor dem ersten produktiven Anruf werden Vertrag, Telefonanbindung und Berechtigungen geprüft.',
  },
] as const;

export function PhonebotStartPage() {
  const [searchParams] = useSearchParams();
  const fromWebsiteFlow = searchParams.get('source') === 'website_transformation';
  const auditId = searchParams.get('audit_id');
  const implementation = getImplementation('voice-telephony');
  const statusLabel = implementation ? STATUS_LABEL[implementation.status] : 'IN VORBEREITUNG';
  const anyCheckout = VOICE_STANDALONE_OFFERS.some((offer) => canOfferVoiceCheckout(offer));
  const [selectedOfferId, setSelectedOfferId] = useState(VOICE_STANDALONE_OFFERS[0].id);
  const [avatarSelected, setAvatarSelected] = useState(false);
  const [topupSelected, setTopupSelected] = useState(false);
  const selectedOffer = VOICE_STANDALONE_OFFERS.find((offer) => offer.id === selectedOfferId)!;

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <SEOHead />
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
          <Link to="/" className="text-lg font-bold tracking-tight text-slate-950">
            RealSync Dynamics <span className="text-teal-700">& AI</span>
          </Link>
          <Link to="/" className="text-sm font-medium text-slate-600 hover:text-teal-700">
            Zur Plattform
          </Link>
        </div>
      </header>

      <main>
        <section className="border-b border-slate-200 bg-gradient-to-b from-slate-50 to-white px-5 py-20 sm:px-8">
          <div className="mx-auto max-w-6xl">
            <CapabilityAvailabilityNotice capabilityId="bots" className="mb-8 text-left sm:mb-10" />
            <p className="mb-5 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-teal-700">
              <AudioLines className="h-4 w-4" aria-hidden="true" /> RealSync AI Voice Agent
            </p>
            <h1 className="max-w-4xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
              Ihr KI-Empfang für Kundenanfragen und Telefonie.
            </h1>
            <p className="mt-7 max-w-3xl text-lg leading-relaxed text-slate-600">
              Gestalten Sie Ihren eigenen Sprachassistenten für Handwerk, Dienstleistung,
              Praxis oder Kanzlei. Wählen Sie Branche und Stimme im vorhandenen
              Voice-Konfigurator. Die produktive Telefonanbindung ist noch in Vorbereitung.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                href="#voice-packages"
                className="inline-flex min-h-12 items-center gap-2 rounded-md bg-teal-800 px-6 py-3 font-semibold text-white hover:bg-teal-900"
              >
                Minutenpakete ansehen <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
              <Link
                to={WAITLIST_URL}
                className="inline-flex min-h-12 items-center rounded-md border border-slate-300 px-6 py-3 font-semibold text-slate-800 hover:border-teal-700"
              >
                Verfügbarkeit vormerken
              </Link>
            </div>
            {fromWebsiteFlow && (
              <div className="mt-5 rounded-lg border border-teal-200 bg-teal-50 px-5 py-4">
                <p className="text-sm text-slate-700">
                  Voice ist optional. Nach der Konfiguration oder auch ohne Voice können Sie
                  unmittelbar zum Governance-Workspace wechseln. Es wird kein Sprachkanal automatisch aktiviert.
                </p>
                <Link to={governanceHandoffHref(auditId)} className="mt-3 inline-flex items-center gap-2 font-semibold text-teal-900 hover:underline">
                  Weiter zur Governance-Aktivierung <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            )}
            <p className="mt-4 max-w-3xl text-sm text-slate-500" role="note">
              Produktstatus: {statusLabel}. Der Konfigurator dient derzeit der Vorbereitung.
              {anyCheckout
                ? ' Ein Abo schließen Sie über die Paketkarten ab; die Telefonnummer wird erst nach Prüfung aktiviert.'
                : ' Es wird hier weder ein Abonnement abgeschlossen noch eine Telefonnummer aktiviert.'}
            </p>
          </div>
        </section>

        <section className="px-5 py-16 sm:px-8" aria-labelledby="voice-packages">
          <div className="mx-auto max-w-6xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">Eigenständige Pakete</p>
            <h2 id="voice-packages" className="mt-3 text-3xl font-semibold tracking-tight">
              Wählen Sie Ihr Minutenpaket
            </h2>
            <p className="mt-4 max-w-3xl text-slate-600">
              Sechs Self-Service-Pakete mit gleichem geplantem Funktionsumfang und unterschiedlichen Gesprächsminuten. Die neuen Pakete sind noch nicht buchbar.
            </p>
            <p className="mt-2 max-w-3xl text-sm text-slate-500" data-testid="voice-tax-note">
              {pricingTaxNote(PRICING_TAX_MODE)}
            </p>
            <div className="mt-8 grid gap-5 md:grid-cols-3">
              {VOICE_STANDALONE_OFFERS.map((offer) => (
                <article key={offer.id} className="flex flex-col rounded-lg border border-slate-200 bg-white p-7 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <Bot className="h-6 w-6 text-teal-700" aria-hidden="true" />
                    <span className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900">
                      Vorschau
                    </span>
                  </div>
                  <h3 className="mt-6 text-xl font-semibold">{offer.name}</h3>
                  <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name="voice-package"
                      value={offer.id}
                      checked={selectedOfferId === offer.id}
                      onChange={() => setSelectedOfferId(offer.id)}
                    />
                    {offer.name} für die Vorschau auswählen
                  </label>
                  <p className="mt-4 text-3xl font-bold tracking-tight">{formatPriceEur(offer.monthlyEur)}
                    <span className="text-sm font-normal text-slate-500"> / Monat</span>
                  </p>
                  {offer.monthlyMinutes !== null && (
                    <p className="mt-2 text-sm text-slate-600" data-testid={`voice-offer-minutes-${offer.id}`}>
                      {offer.monthlyMinutes.toLocaleString('de-DE')} Inklusivminuten / Monat
                      {', keine automatische Zusatzabrechnung'}
                    </p>
                  )}
                  {offer.bullets.length > 0 ? (
                    <ul className="mt-3 flex-1 space-y-1 text-sm leading-relaxed text-slate-600">
                      {offer.bullets.map((b) => <li key={b}>· {b}</li>)}
                    </ul>
                  ) : (
                    <p className="mt-3 flex-1 text-sm leading-relaxed text-slate-600">
                      Dieses Paket ist noch nicht freigeschaltet.
                    </p>
                  )}
                  {canOfferVoiceCheckout(offer) ? (
                    <Link
                      to={`/voice/checkout/${offer.id}`}
                      data-testid={`voice-offer-subscribe-${offer.id}`}
                      className="mt-7 inline-flex items-center justify-center gap-2 rounded-md bg-teal-800 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-900"
                    >
                      Paket abonnieren <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  ) : (
                    <Link
                      to={WAITLIST_URL}
                      className="mt-7 inline-flex items-center justify-center gap-2 rounded-md border border-teal-800 px-4 py-3 text-sm font-semibold text-teal-900 hover:bg-teal-50"
                    >
                      Verfügbarkeit vormerken <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                </article>
              ))}
            </div>
            <article className="mt-6 border border-slate-200 bg-white p-7" data-testid="voice-topup-preview">
              <h3 className="text-xl font-semibold">{VOICE_STANDALONE_TOPUP.minutes} Zusatzminuten</h3>
              <p className="mt-3 text-2xl font-bold">{formatPriceEur(VOICE_STANDALONE_TOPUP.priceEur)} <span className="text-sm font-normal text-slate-500">einmalig</span></p>
              <p className="mt-2 text-sm text-slate-600">Freiwillig nachbuchbar, sobald freigeschaltet. Keine automatische Verlängerung oder Zusatzabrechnung. Das Paket ist derzeit eine Vorschau.</p>
              <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm">
                <input type="checkbox" checked={topupSelected} onChange={(event) => setTopupSelected(event.target.checked)} />
                {VOICE_STANDALONE_TOPUP.minutes} Zusatzminuten für die Vorschau auswählen
              </label>
            </article>
            <article className="mt-6 border border-slate-200 bg-white p-7" data-testid="voice-avatar-preview">
              <h3 className="text-xl font-semibold">{VOICE_STANDALONE_AVATAR.name} – optional</h3>
              <p className="mt-2 text-sm text-slate-600">
                Ergänzung zum Minutenpaket. Preis und Freischaltung stehen noch aus.
              </p>
              <label className="mt-4 flex cursor-pointer items-center gap-3 text-sm">
                <input type="checkbox" checked={avatarSelected} onChange={(event) => setAvatarSelected(event.target.checked)} />
                Avatar für die Vorschau auswählen
              </label>
            </article>
            <div className="mt-6 border border-slate-300 p-7" aria-live="polite" aria-atomic="true" data-testid="voice-selection-summary">
              <h3 className="text-xl font-semibold">Ihre Vorschau-Auswahl</h3>
              <p className="mt-2">{selectedOffer.name}: {formatPriceEur(selectedOffer.monthlyEur)} / Monat für das Minutenpaket.</p>
              {topupSelected && (
                <p className="mt-2 text-sm text-slate-600">
                  Zusätzlich {VOICE_STANDALONE_TOPUP.minutes} Minuten: {formatPriceEur(VOICE_STANDALONE_TOPUP.priceEur)} einmalig, sobald freigeschaltet.
                </p>
              )}
              <p className="mt-2 text-sm text-slate-600">
                {avatarSelected
                  ? 'Avatar zusätzlich ausgewählt. Der Zusatzpreis ist noch offen; ein Gesamtpreis kann noch nicht angegeben werden.'
                  : 'Avatar nicht ausgewählt und nicht im Minutenpaket enthalten.'}
              </p>
              <p className="mt-2 text-sm text-slate-600">
                Diese Auswahl bleibt nur auf dieser Seite. Sie löst keine Buchung, Zahlung oder Aktivierung aus.
                Kanäle wie Telefon, Webchat, WhatsApp und E-Mail werden jeweils nach Verfügbarkeit eingerichtet;
                daraus folgt keine gemeinsame Minutenabrechnung für Textnachrichten.
              </p>
            </div>
          </div>
        </section>

        <section className="border-t border-slate-200 bg-slate-50 px-5 py-16 sm:px-8" aria-labelledby="voice-steps">
          <div className="mx-auto max-w-6xl">
            <h2 id="voice-steps" className="text-3xl font-semibold tracking-tight">Vom Entwurf zum eigenen Voice Agent</h2>
            <ol className="mt-8 grid gap-6 md:grid-cols-3">
              {STEPS.map((step, index) => (
                <li key={step.title} className="rounded-lg border border-slate-200 bg-white p-6">
                  <span className="text-xs font-semibold tracking-widest text-teal-700">SCHRITT {String(index + 1).padStart(2, '0')}</span>
                  <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">{step.text}</p>
                </li>
              ))}
            </ol>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              <div className="flex gap-3 rounded-lg border border-slate-200 bg-white p-5">
                <ShieldCheck className="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                <p className="text-sm text-slate-600">Mandantenrechte, Einwilligung und kritische Aktionen werden über die vorhandene Governance-Architektur kontrolliert.</p>
              </div>
              <div className="flex gap-3 rounded-lg border border-slate-200 bg-white p-5">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
                <p className="text-sm text-slate-600">Stripe, Supabase und die ElevenLabs-Bereitstellungsfunktion sind bereits angelegt. Die vollständige Aktivierungskette wird separat geprüft.</p>
              </div>
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t border-slate-200 bg-white px-5 py-8 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-4 text-sm text-slate-500">
          <span>RealSync Dynamics & AI · Voice Agent</span>
          <div className="flex gap-5">
            <Link to="/impressum" className="hover:text-slate-900">Impressum</Link>
            <Link to="/datenschutz" className="hover:text-slate-900">Datenschutz</Link>
            <Link to="/kontakt" className="hover:text-slate-900">Kontakt</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
