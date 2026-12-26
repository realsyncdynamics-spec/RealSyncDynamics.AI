import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Bot,
  Brain,
  Briefcase,
  CalendarCheck,
  Check,
  Copy,
  Database,
  Globe,
  Home,
  MessageSquare,
  Search,
  ShieldCheck,
  Sparkles,
  Volume2,
  Watch,
  Zap,
} from 'lucide-react';
import { usePageMeta } from '../lib/usePageMeta';
import {
  LANDING_ACCENT,
  LANDING_BG,
  LANDING_BUTTON,
  LANDING_BUTTON_TEXT,
  LANDING_MONO,
  LANDING_MUTED,
  LANDING_SERIF,
  LANDING_TEXT,
} from '../components/landing/landing-theme';
import { PublicDarkHeader } from '../components/landing/PublicDarkHeader';

const STUDIO_SUBDOMAIN_URL = 'https://avatar.realsyncdynamicsai.de';
const LIVE_AVATAR_EMBED_SNIPPET =
  '<script src="https://realsyncdynamicsai.de/live-avatar.js" data-project="prj_11e5d69be48e" data-tenant="realsync_main" async></script>';

const CORE_CAPABILITIES = [
  {
    icon: CalendarCheck,
    title: 'Planen und organisieren',
    body: 'Termine koordinieren, Projekte verwalten, Aufgaben priorisieren und Arbeitsabläufe strukturiert organisieren.',
  },
  {
    icon: MessageSquare,
    title: 'Kommunizieren und interagieren',
    body: 'Natürliche Gespräche führen, Kunden betreuen und in Echtzeit auf Fragen reagieren.',
  },
  {
    icon: Sparkles,
    title: 'Kreative Inhalte erstellen',
    body: 'Texte, Bilder, Videos, Marketingkampagnen und Social-Media-Inhalte generieren.',
  },
  {
    icon: Database,
    title: 'Daten analysieren',
    body: 'Informationen auswerten, Zusammenhänge erkennen und fundierte Entscheidungen vorbereiten.',
  },
  {
    icon: Search,
    title: 'Recherchieren und Wissen aufbauen',
    body: 'Informationen aus freigegebenen Datenquellen recherchieren und kontextbezogen bereitstellen.',
  },
  {
    icon: Zap,
    title: 'Automatisieren und handeln',
    body: 'Wiederkehrende Aufgaben übernehmen und autorisierte Geschäftsprozesse kontrolliert ausführen.',
  },
] as const;

const FUTURE_MODULES = [
  {
    icon: Globe,
    title: 'Digitale Präsenz',
    badge: 'STUDIO & EMBED AKTIV',
    isVision: false,
    body: 'Als persönlicher 3D- und Foto-Avatar auf Webseiten, Smartphones und Computern auftreten.',
  },
  {
    icon: Bot,
    title: 'KI-Agenten',
    badge: 'MULTI-AGENT ARCHITEKTUR',
    isVision: false,
    body: 'Spezialisierte Agenten koordinieren und komplexe Aufgaben arbeitsteilig bearbeiten.',
  },
  {
    icon: ShieldCheck,
    title: 'Governance OS',
    badge: 'KONTROLLSCHICHT',
    isVision: false,
    body: 'Datenschutz, Berechtigungen, KI-Risiken, Kostenlimits und ausgeführte Aktionen kontrollieren.',
  },
  {
    icon: Briefcase,
    title: 'Business-Assistent',
    badge: 'COMING SOON · 2027',
    isVision: true,
    body: 'Kundenkommunikation, CRM, Kalender, E-Mails und Marketing unter klaren Freigaben verbinden.',
  },
  {
    icon: Brain,
    title: 'Persönliches Gedächtnis',
    badge: 'COMING SOON · 2027',
    isVision: true,
    body: 'Explizit freigegebene Informationen, Gewohnheiten und Präferenzen mandantengetrennt berücksichtigen.',
  },
  {
    icon: Watch,
    title: 'Smartwatch & Wearables',
    badge: 'COMING SOON · 2027',
    isVision: true,
    body: 'Aktivität, Schlaf, Stressindikatoren und Vitaldaten auswerten — streng Opt-in und datensparsam.',
  },
  {
    icon: Home,
    title: 'Smart Home',
    badge: 'COMING SOON · 2027',
    isVision: true,
    body: 'Vernetzte Geräte per natürlicher Sprache und autorisierten Routinen steuern.',
  },
] as const;

export function DigitalTwin2027Page() {
  usePageMeta({
    title: 'Dein digitaler Zwilling 2027 & Avatar Studio | RealSync Dynamics AI',
    description:
      'RealSync AI – Dein digitaler Zwilling 2027: Mehr als nur sprechen. Jetzt handeln. Digital Avatar Builder V2.0, Live-Avatar Embed und Zukunftsvision 2027.',
    url: 'https://realsyncdynamicsai.de/digitaler-zwilling',
  });

  const [copied, setCopied] = useState(false);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const handleCopyEmbed = async () => {
    try {
      await navigator.clipboard.writeText(LIVE_AVATAR_EMBED_SNIPPET);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setCopied(false);
    }
  };

  const handlePlayGreeting = () => {
    if (!audioRef.current) {
      audioRef.current = new Audio('/live-avatar/greeting.wav');
      audioRef.current.onended = () => setPlaying(false);
    }
    if (playing) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setPlaying(false);
      return;
    }
    setPlaying(true);
    audioRef.current.play().catch(() => setPlaying(false));
  };

  return (
    <div className="min-h-screen" style={{ backgroundColor: LANDING_BG, color: LANDING_TEXT }}>
      <PublicDarkHeader />

      <main className="mx-auto max-w-[1140px] px-[4vw] py-14">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-[12px] transition hover:opacity-90"
          style={{ color: LANDING_MUTED }}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Zurück zur Startseite
        </Link>

        {/* HERO */}
        <section className="mt-8 grid items-center gap-10 lg:grid-cols-[1.25fr_0.75fr]">
          <div>
            <p
              className="inline-flex items-center gap-2 rounded-full border px-[12px] py-[7px] text-[10px] tracking-[.22em]"
              style={{
                fontFamily: LANDING_MONO,
                color: LANDING_ACCENT,
                borderColor: `${LANDING_ACCENT}47`,
              }}
            >
              <Sparkles className="h-3 w-3" /> REALSYNC DYNAMICS AI · NEXT LEVEL 2027
            </p>

            <h1
              className="mt-5 text-[clamp(34px,4.8vw,56px)] leading-[1.06] tracking-tight"
              style={{ fontFamily: LANDING_SERIF, fontWeight: 500 }}
            >
              Dein digitaler Zwilling.
              <span className="mt-1 block" style={{ color: LANDING_ACCENT }}>
                Mehr als nur sprechen. Jetzt handeln.
              </span>
            </h1>

            <p className="mt-5 max-w-2xl text-[15px] leading-relaxed" style={{ color: LANDING_MUTED }}>
              Aus einem klassischen digitalen Avatar entsteht schrittweise ein interaktiver,
              handlungsfähiger KI-Assistent mit eigener visueller Identität, natürlicher Stimme,
              freigegebenem Wissen und kontrollierter Steuerung unter dem RealSync Governance OS.
            </p>

            <p
              className="mt-4 text-[11px] tracking-[.18em]"
              style={{ fontFamily: LANDING_MONO, color: LANDING_ACCENT }}
            >
              ER SPRICHT · ER VERSTEHT · ER PLANT · ER HANDELT · EIN AVATAR. UNENDLICHE MÖGLICHKEITEN.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href={STUDIO_SUBDOMAIN_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-[13px] font-medium transition hover:opacity-90"
                style={{
                  backgroundColor: LANDING_BUTTON,
                  color: LANDING_BUTTON_TEXT,
                }}
              >
                Avatar Studio V2.0 öffnen <ArrowUpRight className="h-4 w-4" />
              </a>

              <button
                type="button"
                onClick={handlePlayGreeting}
                className="inline-flex items-center gap-2 rounded-full border px-4 py-3 text-[13px] transition hover:opacity-90"
                style={{
                  borderColor: `${LANDING_ACCENT}55`,
                  color: LANDING_TEXT,
                }}
              >
                <Volume2 className="h-4 w-4" style={{ color: LANDING_ACCENT }} />
                {playing ? 'Stimme stoppen' : 'Menschliche Studio-Stimme testen'}
              </button>
            </div>
          </div>

          {/* REFINED FORMAL FOUNDER AVATAR CARD */}
          <div
            className="overflow-hidden rounded-2xl border p-4"
            style={{
              borderColor: `${LANDING_ACCENT}40`,
              background: 'rgba(255,255,255,0.02)',
            }}
          >
            <div className="relative overflow-hidden rounded-xl">
              <img
                src="/live-avatar/founder-avatar.jpg"
                alt="RealSync Digitaler Avatar — Förmliches Studio-Porträt"
                className="aspect-square w-full object-cover"
                loading="eager"
              />
              <span
                className="absolute bottom-3 left-3 rounded-full px-3 py-1 text-[10px] tracking-[.16em]"
                style={{
                  fontFamily: LANDING_MONO,
                  backgroundColor: 'rgba(9, 12, 20, 0.84)',
                  color: LANDING_ACCENT,
                  border: `1px solid ${LANDING_ACCENT}55`,
                }}
              >
                KI-AVATAR · ART. 50 EU AI ACT
              </span>
            </div>

            <div className="mt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium">Live-Avatar Einbettung (CDN)</span>
                <button
                  type="button"
                  onClick={handleCopyEmbed}
                  className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] transition hover:opacity-90"
                  style={{ borderColor: `${LANDING_ACCENT}45`, color: LANDING_ACCENT }}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Kopiert' : 'Code kopieren'}
                </button>
              </div>
              <pre
                className="mt-2 overflow-x-auto rounded-lg border p-2.5 text-[11px]"
                style={{
                  fontFamily: LANDING_MONO,
                  borderColor: 'rgba(255,255,255,0.1)',
                  backgroundColor: 'rgba(0,0,0,0.35)',
                  color: LANDING_MUTED,
                }}
              >
                {LIVE_AVATAR_EMBED_SNIPPET}
              </pre>
            </div>
          </div>
        </section>

        {/* 6 PILLARS */}
        <section className="mt-16" aria-labelledby="twin-capabilities-heading">
          <p
            className="text-[10px] tracking-[.22em]"
            style={{ fontFamily: LANDING_MONO, color: LANDING_ACCENT }}
          >
            FUNKTIONSFELDER · DIGITALER ZWILLING
          </p>
          <h2
            id="twin-capabilities-heading"
            className="mt-2 text-[clamp(24px,3.2vw,36px)] tracking-tight"
            style={{ fontFamily: LANDING_SERIF, fontWeight: 500 }}
          >
            Was dein digitaler Zwilling können soll
          </h2>

          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CORE_CAPABILITIES.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="rounded-xl border p-5"
                  style={{
                    borderColor: 'rgba(255,255,255,0.1)',
                    backgroundColor: 'rgba(255,255,255,0.02)',
                  }}
                >
                  <Icon className="h-5 w-5" style={{ color: LANDING_ACCENT }} aria-hidden />
                  <h3 className="mt-3 text-[16px] font-medium">{item.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: LANDING_MUTED }}>
                    {item.body}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 7 ECOSYSTEM & 2027 VISION MODULES */}
        <section className="mt-16" aria-labelledby="twin-future-heading">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p
                className="text-[10px] tracking-[.22em]"
                style={{ fontFamily: LANDING_MONO, color: LANDING_ACCENT }}
              >
                COMING SOON · 2027 ROADMAP
              </p>
              <h2
                id="twin-future-heading"
                className="mt-2 text-[clamp(24px,3.2vw,36px)] tracking-tight"
                style={{ fontFamily: LANDING_SERIF, fontWeight: 500 }}
              >
                Die Zukunft geht noch weiter
              </h2>
            </div>
            <Link
              to="/roadmap"
              className="text-[12px] underline underline-offset-4 transition hover:opacity-80"
              style={{ color: LANDING_ACCENT }}
            >
              Offiziellen Implementierungsstatus (/roadmap) ansehen →
            </Link>
          </div>

          <p className="mt-3 max-w-3xl text-[14px] leading-relaxed" style={{ color: LANDING_MUTED }}>
            Der digitale 3D-Zwilling soll künftig unterschiedliche Technologien in einer persönlichen,
            kontrollierten KI-Umgebung vereinen.
          </p>

          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FUTURE_MODULES.map((mod) => {
              const Icon = mod.icon;
              return (
                <div
                  key={mod.title}
                  className="flex flex-col justify-between rounded-xl border p-5"
                  style={{
                    borderColor: mod.isVision ? 'rgba(154,154,161,0.3)' : `${LANDING_ACCENT}55`,
                    backgroundColor: 'rgba(255,255,255,0.02)',
                  }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <Icon className="h-5 w-5" style={{ color: LANDING_ACCENT }} aria-hidden />
                      <span
                        className="rounded-full border px-2.5 py-0.5 text-[9px] tracking-[.16em]"
                        style={{
                          fontFamily: LANDING_MONO,
                          color: mod.isVision ? LANDING_MUTED : LANDING_ACCENT,
                          borderColor: mod.isVision ? 'rgba(154,154,161,0.35)' : `${LANDING_ACCENT}55`,
                        }}
                      >
                        {mod.badge}
                      </span>
                    </div>
                    <h3 className="mt-3 text-[16px] font-medium">{mod.title}</h3>
                    <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: LANDING_MUTED }}>
                      {mod.body}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* VISION & TRANSPARENCY NOTICE */}
        <section
          className="mt-14 rounded-2xl border p-6"
          style={{
            borderColor: `${LANDING_ACCENT}40`,
            backgroundColor: 'rgba(255,255,255,0.02)',
          }}
        >
          <h2
            className="text-[20px] tracking-tight"
            style={{ fontFamily: LANDING_SERIF, fontWeight: 500 }}
          >
            Die Vision von RealSync Dynamics AI
          </h2>
          <p className="mt-2 text-[14px] leading-relaxed" style={{ color: LANDING_TEXT }}>
            Nicht einfach einen Avatar erschaffen, sondern eine digitale Erweiterung des Menschen.
            Einen persönlichen KI-Assistenten mit eigener visueller Identität, Stimme, Wissen und
            kontrollierter Handlungsfähigkeit.
          </p>
          <p className="mt-3 text-[13px] leading-relaxed" style={{ color: LANDING_MUTED }}>
            Gerade bei persönlichen Gesundheitsdaten sind ausdrückliche Einwilligung,
            Datensparsamkeit und sichere Verarbeitung entscheidend.
          </p>
          <p
            className="mt-3 border-t pt-3 text-[12px] leading-relaxed"
            style={{ borderColor: 'rgba(255,255,255,0.1)', color: LANDING_MUTED }}
          >
            Hinweis zur Produkttransparenz: Die dargestellten Zukunftsfunktionen und zusätzlichen
            Erweiterungen (insbesondere „COMING SOON · 2027“) sind als Zukunftsvision zu verstehen,
            nicht als Bestätigung bereits verfügbarer Produktfunktionen.
          </p>
        </section>
      </main>
    </div>
  );
}

export default DigitalTwin2027Page;
