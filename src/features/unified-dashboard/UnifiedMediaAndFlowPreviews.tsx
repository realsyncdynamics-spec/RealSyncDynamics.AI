import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Heart,
  Lock,
  MessageCircle,
  Pause,
  Play,
  PlusCircle,
  Printer,
  RotateCw,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import { sha256Hex } from '../../lib/provenance';
import {
  CANONICAL_PLATFORM_PROGRAMS,
  resolveRegistryStatus,
  type UnifiedCapabilityId,
} from './unifiedCatalog';
import type { LiveWorkspaceInventory } from './useLiveWorkspaceBridge';
import type { HeroImageResult } from '../siteos/siteOsApi';
import {
  AI_IMAGE_LABEL,
  type GeneratedHeroMedia,
  type HeroMediaRatio,
} from '../../../packages/siteos-core/src/index';
import { dataUriBytes, studioImageAlt, studioImagePrompt, studioImageRatio } from './studioImage';

export interface PlaneThemeState {
  accent: 'monochrome' | 'gold' | 'cream';
  aspectRatio: '16:9' | '1:1' | '4:5';
  requireApproval: boolean;
  scheduleNote: string;
  customNote?: string;
}

interface UnifiedMediaAndFlowPreviewsProps {
  capabilityId: UnifiedCapabilityId;
  projectName: string;
  prompt: string;
  progress: number;
  themeState: PlaneThemeState;
  onHandOffToCapability: (capId: UnifiedCapabilityId, prompt: string) => void;
  inventory?: LiveWorkspaceInventory;
  onCreateBot?: (
    name: string,
    description: string,
  ) => Promise<{ ok: true; botId: string } | { ok: false; message: string }>;
  onCreateWorkflow?: (
    title: string,
    description: string,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  onHashAndRegister?: (
    assetRef: string,
    bytes: Uint8Array,
  ) => Promise<{ digest: string; registered: boolean; note: string }>;
  /** Echte Bildgenerierung über ai-gateway (AP-GS-02); fehlt ohne Schalter `VITE_SITEOS_AI_IMAGE`. */
  onGenerateImage?: (args: { prompt: string; ratio: HeroMediaRatio; alt: string }) => Promise<HeroImageResult>;
}

const ACCENT_HEX: Record<PlaneThemeState['accent'], string> = {
  monochrome: '#FFFFFF',
  gold: '#E4CFA2',
  cream: '#E8DDC8',
};

export function UnifiedMediaAndFlowPreviews({
  capabilityId,
  projectName,
  prompt,
  progress,
  themeState,
  onHandOffToCapability,
  inventory,
  onCreateBot,
  onCreateWorkflow,
  onHashAndRegister,
  onGenerateImage,
}: UnifiedMediaAndFlowPreviewsProps) {
  const accent = ACCENT_HEX[themeState.accent];

  // Pitchdeck state
  const [slideIdx, setSlideIdx] = useState(0);

  // Image variant & copy state
  const [imgVariant, setImgVariant] = useState(0);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  // Echtes KI-Bild (AP-GS-02), nur mit onGenerateImage
  const [genImage, setGenImage] = useState<GeneratedHeroMedia | null>(null);
  const [genBusy, setGenBusy] = useState(false);
  const [genError, setGenError] = useState('');
  const [genSealNote, setGenSealNote] = useState('');

  // Video state
  const [isPlaying, setIsPlaying] = useState(true);
  const [videoTime, setVideoTime] = useState(0);
  const videoCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Flyer duplex state
  const [flyerSide, setFlyerSide] = useState<'front' | 'back'>('front');

  // Instagram state
  const [igSlide, setIgSlide] = useState(0);

  // Automation workflow simulation state
  const [simNode, setSimNode] = useState(0);
  const [simDone, setSimDone] = useState(false);
  const [approvalGateOn, setApprovalGateOn] = useState(themeState.requireApproval);

  // Live CreatorSeal Web-Crypto SHA-256 state
  const [sealRef, setSealRef] = useState(() =>
    projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'realsync-asset',
  );
  const [sealDigest, setSealDigest] = useState('');
  const [sealNote, setSealNote] = useState('');
  const [sealBusy, setSealBusy] = useState(false);
  const [copiedDigest, setCopiedDigest] = useState(false);

  // Live workspace persistence state (Bots / Workflows)
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [createdBotId, setCreatedBotId] = useState<string | null>(null);

  useEffect(() => {
    setSaveFeedback(null);
    setCreatedBotId(null);
  }, [capabilityId, projectName]);

  useEffect(() => {
    setApprovalGateOn(themeState.requireApproval);
  }, [themeState.requireApproval]);

  // Video animation loop
  useEffect(() => {
    if (capabilityId !== 'video') return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      if (isPlaying && progress >= 35) {
        setVideoTime((prev) => (prev + dt) % 20);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [capabilityId, isPlaying, progress]);

  useEffect(() => {
    if (capabilityId !== 'video') return;
    const canvas = videoCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bg = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.65);
    bg.addColorStop(0, '#141519');
    bg.addColorStop(1, '#050506');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h * 0.43;
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.28 + i * 0.36 + videoTime * 0.19 * (i % 2 === 0 ? 1 : -1));
      ctx.beginPath();
      ctx.ellipse(0, 0, 112 + i * 28, 27 + i * 7, 0, 0, Math.PI * 2);
      ctx.strokeStyle = i === 0 ? accent : 'rgba(255,255,255,0.28)';
      ctx.globalAlpha = i === 0 ? 0.8 : 0.35;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, 11 + Math.sin(videoTime * 4) * 2.2, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();

    const scene = videoTime < 5 ? 0 : videoTime < 11 ? 1 : videoTime < 16 ? 2 : 3;
    const headlines = [
      `01 · ${projectName}`,
      '02 · Ein System. Alles im Einklang.',
      '03 · Web, Medien & Workflows verbunden',
      '04 · realsyncdynamicsai.de · Kontrollierte KI',
    ];
    const captions = [
      'Schluss mit getrennten Einzelwerkzeugen im Tagesgeschäft.',
      'Erstellen, automatisieren und prüfen auf einer einzigen Ebene.',
      'Freigaben und Prüfpfad laufen im Governance OS automatisch mit.',
      'Jetzt direkt im eigenen Workspace umsetzen.',
    ];

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 19px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(headlines[scene]!, cx, h * 0.77);

    ctx.fillStyle = 'rgba(255,255,255,0.66)';
    ctx.font = '400 12.5px Inter, system-ui, sans-serif';
    ctx.fillText(captions[scene]!, cx, h * 0.86);
  }, [capabilityId, videoTime, accent, projectName]);

  // Workflow simulation ticker
  useEffect(() => {
    if (simNode === 0) return;
    if (simNode > 5) {
      setSimNode(0);
      setSimDone(true);
      return;
    }
    const id = window.setTimeout(() => setSimNode((n) => n + 1), 480);
    return () => window.clearTimeout(id);
  }, [simNode]);

  // ── 1. PITCHDECK ──────────────────────────────────────────────────────────
  if (capabilityId === 'pitchdeck') {
    const slides = [
      {
        tag: 'FOLIE 01 · AUSGANGSLAGE',
        title: `${projectName} — Klarheit statt Werkzeug-Chaos`,
        body: prompt,
        focusLabel: 'Kernbotschaft',
        focusValue: 'Ein zentraler Einstieg',
        note: 'Problem aus Sicht der Geschäftsführung ruhig und konkret benennen.',
      },
      {
        tag: 'FOLIE 02 · LÖSUNG AUF EINER EBENE',
        title: 'Bauen, Automatisieren & Steuern im selben Arbeitsbereich',
        body: 'Websites, Anwendungen, Werbemittel, Empfangs-Assistenten und E-Mail-Abläufe entstehen direkt vor Ihren Augen auf einer gemeinsamen KI-Ebene.',
        focusLabel: 'Arbeitsweise',
        focusValue: 'Live-Beobachtung & Dialog',
        note: 'Live-Vorschau zeigen: Änderungen werden sofort sichtbar.',
      },
      {
        tag: 'FOLIE 03 · MEHRSCHICHTIGES SYSTEM',
        title: 'Drei verzahnte Schichten mit eingebauter Kontrolle',
        body: 'Schicht 1: SYNC Pages, App Builder & Creative Studio · Schicht 2: Workflows, Bots & Zeitpläne · Schicht 3: Governance OS & Prüfpfad.',
        focusLabel: 'Kontrollschicht',
        focusValue: 'Freigaben & Prüfpfad',
        note: 'Vertrauensanker: Keine Blackbox, jede Freigabe bleibt beim Menschen.',
      },
      {
        tag: 'FOLIE 04 · TÄGLICHE ENTLASTUNG',
        title: 'Wiederkehrende Routine wird strukturiert vorbereitet',
        body: 'E-Mail-Vorsortierung, Antwortentwürfe, Belegsammlung, Social-Planung und Kundenanfragen laufen geordnet zusammen.',
        focusLabel: 'Prinzip',
        focusValue: 'KI bereitet vor · Sie geben frei',
        note: 'Praxisbeispiele aus Gmail, Belegen und Kundenempfang zeigen.',
      },
      {
        tag: 'FOLIE 05 · REGIONALE VERANKERUNG',
        title: 'Made in Thüringen. Gebaut für den Mittelstand.',
        body: 'Klare deutsche Oberfläche, Mandantentrennung (RLS) und transparente Dokumentation für DSGVO und EU AI Act.',
        focusLabel: 'Datenhaltung',
        focusValue: 'Mandantengetrennt (EU)',
        note: 'Sachliche Nachvollziehbarkeit ohne unbelegte Heilsversprechen.',
      },
      {
        tag: 'FOLIE 06 · NÄCHSTER SCHRITT',
        title: 'Direkt mit dem ersten konkreten Baustein starten',
        body: themeState.customNote
          ? `Ergänzter Schwerpunkt: ${themeState.customNote}`
          : 'Erste Landingpage oder ersten Workflow auswählen, Entwurf prüfen und kontrolliert aktivieren.',
        focusLabel: 'Einstieg',
        focusValue: 'Schrittweise erweiterbar',
        note: 'Konkreten ersten Anwendungsfall gemeinsam festlegen.',
      },
    ];

    const unlocked = Math.max(1, Math.min(6, Math.ceil((progress / 100) * 6)));
    const cur = slides[Math.min(slideIdx, unlocked - 1)]!;

    return (
      <div className="rsu-media-box">
        <div className="rsu-pitch-card" style={{ borderColor: 'rgba(255,255,255,0.16)' }}>
          <div className="rsu-row-between">
            <span className="rsu-mono" style={{ color: accent }}>{cur.tag}</span>
            <span className="rsu-mono">FOLIE {Math.min(slideIdx + 1, unlocked)} / 6</span>
          </div>
          <h3>{cur.title}</h3>
          <p>{cur.body}</p>

          <div className="rsu-pitch-grid">
            <div className="rsu-focus-tile" style={{ borderColor: accent }}>
              <small>{cur.focusLabel}</small>
              <strong style={{ color: accent }}>{cur.focusValue}</strong>
            </div>
            <div className="rsu-bars-box">
              <div className="rsu-bar-line">
                <span>Verstreute Einzeltools</span>
                <div className="rsu-bar-bg"><div className="rsu-bar-fg muted" style={{ width: '32%' }} /></div>
              </div>
              <div className="rsu-bar-line">
                <span>Gebündelt auf einer Ebene</span>
                <div className="rsu-bar-bg">
                  <div className="rsu-bar-fg" style={{ width: `${Math.max(36, progress * 0.92)}%`, background: accent }} />
                </div>
              </div>
            </div>
          </div>

          <div className="rsu-pitch-foot">
            <span className="rsu-note-text">Sprechernotiz: {cur.note}</span>
            <div className="rsu-nav-btns">
              <button type="button" disabled={slideIdx === 0} onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}>
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                disabled={slideIdx >= unlocked - 1}
                onClick={() => setSlideIdx((i) => Math.min(unlocked - 1, i + 1))}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>

        <div className="rsu-strip-grid">
          {slides.map((s, idx) => {
            const ok = idx < unlocked;
            return (
              <button
                key={s.tag}
                type="button"
                disabled={!ok}
                onClick={() => setSlideIdx(idx)}
                className={`rsu-strip-item ${idx === slideIdx ? 'active' : ''}`}
                style={idx === slideIdx ? { borderColor: accent } : undefined}
              >
                <span className="rsu-mono">0{idx + 1}</span>
                <small>{ok ? `${s.title.slice(0, 26)}…` : 'Wird aufgebaut …'}</small>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // ── 2. IMAGE & GRAPHIC STUDIO ─────────────────────────────────────────────
  if (capabilityId === 'image') {
    const blur = progress < 100 ? Math.max(0, Math.round((100 - progress) / 7)) : 0;
    const masterPrompt = `${prompt} — Stil: dunkler Obsidian-Hintergrund (#050506), präzise Lichtführung, ${
      themeState.accent === 'gold' ? 'warmer Champagner-Gold-Akzent (#e4cfa2)' : 'klarer monochromer Weiß-Kontrast'
    }, Seitenverhältnis ${themeState.aspectRatio}, ohne Blau/Cyan.`;
    const imageRatio = studioImageRatio(themeState.aspectRatio);
    const imagePrompt = studioImagePrompt(prompt, masterPrompt);

    return (
      <div className="rsu-media-box">
        <div
          className={`rsu-image-frame rsu-ratio-${themeState.aspectRatio.replace(':', 'x')}`}
          style={{ filter: `blur(${blur}px)` }}
        >
          <svg viewBox="0 0 800 450" className="rsu-art-svg" role="img" aria-label="Marken-Visual Vorschau">
            <defs>
              <radialGradient id="rsuArtGlow" cx="50%" cy="48%" r="52%">
                <stop offset="0%" stopColor={accent} stopOpacity="0.86" />
                <stop offset="30%" stopColor={accent} stopOpacity="0.16" />
                <stop offset="100%" stopColor="#050506" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="rsuBeam" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
                <stop offset="50%" stopColor={accent} stopOpacity="0.88" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <rect width="800" height="450" fill="#050506" />
            <circle cx="400" cy="212" r="205" fill="url(#rsuArtGlow)" />
            <ellipse
              cx="400"
              cy="212"
              rx={245 - imgVariant * 22}
              ry={50 + imgVariant * 14}
              transform={`rotate(${-19 + imgVariant * 14} 400 212)`}
              fill="none"
              stroke={accent}
              strokeOpacity="0.68"
              strokeWidth="1.5"
            />
            <ellipse
              cx="400"
              cy="212"
              rx="172"
              ry="32"
              transform={`rotate(${23 - imgVariant * 11} 400 212)`}
              fill="none"
              stroke="#ffffff"
              strokeOpacity="0.38"
              strokeWidth="1.1"
            />
            <rect x="120" y="211" width="560" height="2" fill="url(#rsuBeam)" />
            <circle cx="400" cy="212" r="20" fill="#ffffff" />
            <text
              x="400"
              y="366"
              textAnchor="middle"
              fill="#ffffff"
              fontFamily="Inter, sans-serif"
              fontSize="21"
              fontWeight="600"
              letterSpacing="3"
            >
              {projectName.toUpperCase()}
            </text>
            <text
              x="400"
              y="392"
              textAnchor="middle"
              fill="rgba(255,255,255,0.56)"
              fontFamily="Inter, sans-serif"
              fontSize="11.5"
              letterSpacing="4"
            >
              REALSYNC VISUAL STUDIO · MOTIV 0{imgVariant + 1}
            </text>
          </svg>
          <div className="rsu-img-badges">
            <span className="rsu-float-pill">Format {themeState.aspectRatio} · KI-Entwurf</span>
            <Link to="/app/provenance" className="rsu-float-pill">
              <ShieldCheck size={12} /> In CreatorSeal registrieren →
            </Link>
          </div>
        </div>

        {onGenerateImage && (
          <div className="rsu-prompt-export" data-testid="studio-image-generate">
            <div>
              <span className="rsu-mono">KI-BILD ERZEUGEN</span>
              {genImage ? (
                <figure className="m-0">
                  <img
                    src={genImage.src}
                    alt={genImage.alt}
                    width={genImage.width}
                    height={genImage.height}
                    style={{ display: 'block', width: '100%', height: 'auto' }}
                    data-testid="studio-image-result"
                  />
                  <figcaption className="rsu-mono">
                    {AI_IMAGE_LABEL} · SHA-256 {genImage.sha256.slice(0, 16)}…
                  </figcaption>
                </figure>
              ) : (
                <p>
                  {imageRatio
                    ? 'Erzeugt ein Bild aus dem Prompt oben. Es wird als KI-generiert gekennzeichnet und im Prüfpfad erfasst.'
                    : 'Das Format 4:5 wird noch nicht erzeugt. Wähle 16:9 oder 1:1.'}
                </p>
              )}
              {genError && <p role="alert">{genError}</p>}
              {genSealNote && <p>{genSealNote}</p>}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                type="button"
                className="rsu-ghost-btn"
                disabled={!imageRatio || !imagePrompt || genBusy}
                data-testid="studio-image-generate-btn"
                onClick={async () => {
                  if (!imageRatio || !imagePrompt) return;
                  setGenBusy(true);
                  setGenError('');
                  setGenSealNote('');
                  try {
                    const res = await onGenerateImage({ prompt: imagePrompt, ratio: imageRatio, alt: studioImageAlt(projectName) });
                    if (res.kind === 'ok') setGenImage(res.media);
                    else setGenError(res.message);
                  } catch (e) {
                    setGenError(e instanceof Error ? e.message : 'Die Bildgenerierung ist fehlgeschlagen.');
                  } finally {
                    setGenBusy(false);
                  }
                }}
              >
                <Sparkles size={13} />
                <span>{genBusy ? 'Wird erzeugt …' : genImage ? 'Neu erzeugen' : 'Bild erzeugen'}</span>
              </button>
              {genImage && onHashAndRegister && (
                <button
                  type="button"
                  className="rsu-ghost-btn"
                  data-testid="studio-image-seal-btn"
                  onClick={async () => {
                    const bytes = dataUriBytes(genImage.src);
                    if (!bytes) {
                      setGenSealNote('Bilddaten nicht lesbar, keine Registrierung.');
                      return;
                    }
                    const res = await onHashAndRegister(sealRef || 'realsync-asset', bytes);
                    setGenSealNote(
                      res.digest === genImage.sha256 ? res.note : `${res.note} Achtung: Prüfsumme weicht vom Server ab.`,
                    );
                  }}
                >
                  <ShieldCheck size={13} />
                  <span>In CreatorSeal registrieren</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="rsu-prompt-export">
          <div>
            <span className="rsu-mono">STRUKTURIERTER BILD-PROMPT</span>
            <p>{masterPrompt}</p>
          </div>
          <button
            type="button"
            className="rsu-ghost-btn"
            onClick={() => {
              void navigator.clipboard?.writeText(masterPrompt);
              setCopiedPrompt(true);
              window.setTimeout(() => setCopiedPrompt(false), 1800);
            }}
          >
            {copiedPrompt ? <Check size={13} /> : <Copy size={13} />}
            <span>{copiedPrompt ? 'Kopiert' : 'Prompt kopieren'}</span>
          </button>
        </div>

        <div className="rsu-strip-grid">
          {['Orbital Key-Visual', 'Editorial Monolith', 'Kampagnen-Fokus'].map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setImgVariant(idx)}
              className={`rsu-strip-item ${imgVariant === idx ? 'active' : ''}`}
              style={imgVariant === idx ? { borderColor: accent } : undefined}
            >
              <span className="rsu-mono">VAR 0{idx + 1}</span>
              <small>{label}</small>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ── 3. VIDEO & REEL STUDIO ────────────────────────────────────────────────
  if (capabilityId === 'video') {
    return (
      <div className="rsu-media-box">
        <div className="rsu-video-card">
          <canvas ref={videoCanvasRef} width={680} height={336} className="rsu-video-canvas" />
          <div className="rsu-video-bar">
            <button
              type="button"
              className="rsu-round-play"
              style={{ background: accent, color: '#050506' }}
              onClick={() => setIsPlaying((p) => !p)}
              aria-label={isPlaying ? 'Pause' : 'Abspielen'}
            >
              {isPlaying ? <Pause size={13} /> : <Play size={13} />}
            </button>
            <span className="rsu-mono">00:{String(Math.floor(videoTime)).padStart(2, '0')} / 00:20</span>
            <div
              className="rsu-scrub-track"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                setVideoTime(ratio * 20);
              }}
            >
              <div className="rsu-scrub-fill" style={{ width: `${(videoTime / 20) * 100}%`, background: accent }} />
            </div>
            <span className="rsu-mono"><Volume2 size={12} /> Storyboard</span>
          </div>
        </div>

        <div className="rsu-timeline-card">
          <div className="rsu-track-line">
            <span className="rsu-mono">SZENEN</span>
            <div className="rsu-scene-btns">
              <button type="button" className={videoTime < 5 ? 'active' : ''} onClick={() => setVideoTime(1)}>01 Einstieg</button>
              <button type="button" className={videoTime >= 5 && videoTime < 11 ? 'active' : ''} onClick={() => setVideoTime(6)}>02 KI-Ebene</button>
              <button type="button" className={videoTime >= 11 && videoTime < 16 ? 'active' : ''} onClick={() => setVideoTime(12)}>03 Ablauf</button>
              <button type="button" className={videoTime >= 16 ? 'active' : ''} onClick={() => setVideoTime(17)}>04 CTA</button>
            </div>
          </div>
          <div className="rsu-track-line">
            <span className="rsu-mono">TAKT</span>
            <div className="rsu-wave-bars">
              {Array.from({ length: 28 }, (_, i) => (
                <i
                  key={i}
                  style={{
                    height: `${24 + Math.round(Math.abs(Math.sin(i * 0.85)) * 70)}%`,
                    opacity: (i / 28) * 20 <= videoTime ? 0.95 : 0.25,
                    background: (i / 28) * 20 <= videoTime ? accent : '#ffffff',
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── 4. FLYER & PRINT (WITH REAL QRCodeSVG) ────────────────────────────────
  if (capabilityId === 'flyer') {
    const qrUrl = `https://realsyncdynamicsai.de/?ref=${encodeURIComponent(
      projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    )}`;
    return (
      <div className="rsu-media-box">
        <div className="rsu-row-between">
          <div className="rsu-seg-btns">
            <button type="button" className={flyerSide === 'front' ? 'active' : ''} onClick={() => setFlyerSide('front')}>
              Vorderseite (DIN A5)
            </button>
            <button type="button" className={flyerSide === 'back' ? 'active' : ''} onClick={() => setFlyerSide('back')}>
              Rückseite & QR-Code
            </button>
          </div>
          <button
            type="button"
            className="rsu-ghost-btn"
            onClick={() => setFlyerSide((s) => (s === 'front' ? 'back' : 'front'))}
          >
            <RotateCw size={13} /> Flyer wenden
          </button>
        </div>

        <div className="rsu-flyer-card" style={{ borderColor: accent }}>
          <span className="rsu-crop tl" />
          <span className="rsu-crop tr" />
          <span className="rsu-crop bl" />
          <span className="rsu-crop br" />

          {flyerSide === 'front' ? (
            <div className="rsu-flyer-inner">
              <div className="rsu-row-between">
                <span className="rsu-mono" style={{ color: accent }}>DIN A5 · DRUCKVORLAGE</span>
                <strong>{projectName}</strong>
              </div>
              <div className="rsu-flyer-headline">
                <h3>Klarer Auftritt. Verlässlicher Service.</h3>
                <p>{prompt}</p>
              </div>
              <ul className="rsu-flyer-list">
                <li>✓ Direkte Online-Anfrage ohne Warteschleife</li>
                <li>✓ Strukturierte Bearbeitung & persönliche Rückmeldung</li>
                <li>✓ Transparente Abläufe — direkt für Ihren Bedarf</li>
              </ul>
              <div className="rsu-flyer-foot">
                <span>Rückseite: 3 Schritte & Direkt-Scan →</span>
                <span className="rsu-mono"><Printer size={12} /> 3 mm Beschnitt</span>
              </div>
            </div>
          ) : (
            <div className="rsu-flyer-inner">
              <div className="rsu-row-between">
                <span className="rsu-mono" style={{ color: accent }}>RÜCKSEITE · DIREKTANFRAGE</span>
                <strong>In 3 Schritten starten</strong>
              </div>
              <ul className="rsu-flyer-list">
                <li><strong>01. QR-Code scannen</strong> — Direkt auf unsere digitale Übersichtsseite.</li>
                <li><strong>02. Anliegen kurz wählen</strong> — Rückruf oder Wunschtermin eintragen.</li>
                <li><strong>03. Persönliche Rückmeldung</strong> — Ihr Anliegen landet sofort im Team-Postfach.</li>
              </ul>
              <div className="rsu-qr-row" style={{ borderColor: accent }}>
                <div className="rsu-qr-white">
                  <QRCodeSVG value={qrUrl} size={68} level="M" />
                </div>
                <div>
                  <strong>Jetzt per Smartphone scannen</strong>
                  <small>{qrUrl}</small>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── 5. INSTAGRAM & SOCIAL CAROUSEL ────────────────────────────────────────
  if (capabilityId === 'instagram') {
    const cards = [
      {
        step: 'SLIDE 1 / 4 · HOOK',
        title: 'Warum erledigen Sie das jeden Tag noch von Hand?',
        sub: `${projectName}: Wiederkehrende Abläufe auf einer klaren KI-Ebene bündeln.`,
      },
      {
        step: 'SLIDE 2 / 4 · ALLTAG BISHER',
        title: 'Postfach, Rückrufe, Belege und Beiträge kosten täglich Fokus.',
        sub: 'Zwischen zehn offenen Tabs bleibt zu wenig Zeit für das eigentliche Kerngeschäft.',
      },
      {
        step: 'SLIDE 3 / 4 · IM EINKLANG',
        title: 'KI bereitet vor — Sie behalten die Freigabe.',
        sub: 'Antwortentwürfe, Seiten und Workflows entstehen nachvollziehbar an einem Ort.',
      },
      {
        step: 'SLIDE 4 / 4 · NÄCHSTER SCHRITT',
        title: 'Schreiben Sie uns „INFO“ für einen Einblick.',
        sub: 'Oder starten Sie direkt über unseren Link im Profil.',
      },
    ];
    const card = cards[igSlide]!;

    return (
      <div className="rsu-ig-grid">
        <div className="rsu-phone-shell">
          <div className="rsu-row-between">
            <strong className="rsu-ig-handle">{projectName.toLowerCase().replace(/\s+/g, '.')}</strong>
            <span className="rsu-mono">{igSlide + 1} / 4</span>
          </div>
          <div className="rsu-ig-slide" style={{ borderColor: accent }}>
            <span className="rsu-mono" style={{ color: accent }}>{card.step}</span>
            <h4>{card.title}</h4>
            <p>{card.sub}</p>
            <div className="rsu-row-between">
              <button type="button" disabled={igSlide === 0} onClick={() => setIgSlide((s) => Math.max(0, s - 1))}>
                <ChevronLeft size={14} />
              </button>
              <div className="rsu-dots">
                {cards.map((_, idx) => (
                  <i key={idx} style={idx === igSlide ? { background: accent } : undefined} />
                ))}
              </div>
              <button
                type="button"
                disabled={igSlide === cards.length - 1}
                onClick={() => setIgSlide((s) => Math.min(cards.length - 1, s + 1))}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
          <div className="rsu-row-between rsu-ig-meta-icons">
            <div className="rsu-ig-left-icons">
              <Heart size={15} />
              <MessageCircle size={15} />
              <Send size={15} />
            </div>
            <Bookmark size={15} />
          </div>
        </div>

        <div className="rsu-ig-side">
          <span className="rsu-mono" style={{ color: accent }}>BEITRAGSTEXT & ÜBERGABE</span>
          <p>
            <strong>{projectName}</strong> — Bevor man wiederkehrende Aufgaben jeden Tag selbst abarbeitet, bereitet eine kontrollierte KI-Ebene alles strukturiert vor. Veröffentlicht wird erst nach Ihrer Freigabe.
          </p>
          <div className="rsu-tags-wrap">
            <span>#Mittelstand</span>
            <span>#Automatisierung</span>
            <span>#RealSync</span>
            <span>#Thüringen</span>
          </div>
          <button
            type="button"
            className="rsu-primary-btn"
            style={{ background: accent, color: '#050506' }}
            onClick={() =>
              onHandOffToCapability(
                'auto-social',
                `Social-Media-Workflow für ${projectName}: Diesen 4-Slide-Carousel-Beitrag zur Freigabe einplanen und wöchentlich fortführen.`,
              )
            }
          >
            <CalendarClock size={14} />
            <span>Als wöchentliche Social-Automatisierung fortsetzen</span>
          </button>
        </div>
      </div>
    );
  }

  // ── 6. CREATORSEAL (REAL WEB-CRYPTO SHA-256 + PROVENANCE REGISTER) ────────
  if (capabilityId === 'creatorseal') {
    const runHash = async (labelRef: string, bytes: Uint8Array) => {
      setSealBusy(true);
      try {
        if (onHashAndRegister) {
          const res = await onHashAndRegister(labelRef || 'realsync-asset', bytes);
          setSealDigest(res.digest);
          setSealNote(res.note);
        } else {
          const digest = await sha256Hex(bytes);
          setSealDigest(digest);
          setSealNote('SHA-256 lokal im Browser per Web Crypto berechnet.');
        }
      } finally {
        setSealBusy(false);
      }
    };

    return (
      <div className="rsu-creatorseal-box">
        <div className="rsu-row-between">
          <span className="rsu-mono" style={{ color: accent }}>
            <ShieldCheck size={13} /> SYNC CREATORSEAL · LOKALER WEB-CRYPTO SHA-256 NACHWEIS
          </span>
          <span className="rsu-mono">DATEI VERLÄSST DAS GERÄT NICHT</span>
        </div>

        <p className="rsu-seal-desc">
          Berechnen Sie direkt hier auf Ihrer Ebene die kryptografische SHA-256 Prüfsumme einer beliebigen Datei oder Ihres aktuellen KI-Entwurfs und erfassen Sie den Nachweis in Ihrer Mandanten-Beweiskette.
        </p>

        <div className="rsu-seal-controls">
          <label className="rsu-seal-field">
            <span className="rsu-mono">ASSET-KENNUNG</span>
            <input
              type="text"
              value={sealRef}
              onChange={(e) => setSealRef(e.target.value)}
              placeholder="z.B. angebot-2026-q4.pdf"
            />
          </label>

          <label className="rsu-ghost-btn rsu-file-label">
            <Upload size={13} />
            <span>Datei lokal per SHA-256 hashen</span>
            <input
              type="file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const nextRef = f.name || sealRef;
                setSealRef(nextRef);
                const buf = new Uint8Array(await f.arrayBuffer());
                await runHash(nextRef, buf);
              }}
            />
          </label>

          <button
            type="button"
            className="rsu-primary-btn"
            style={{ background: accent, color: '#050506' }}
            disabled={sealBusy}
            onClick={() => {
              const payload = new TextEncoder().encode(`${projectName}\n${prompt}`);
              void runHash(sealRef || 'entwurf-spezifikation', payload);
            }}
          >
            <ShieldCheck size={13} />
            <span>{sealBusy ? 'Berechne SHA-256 …' : 'Aktuellen Entwurf versiegeln'}</span>
          </button>
        </div>

        {sealDigest && (
          <div className="rsu-seal-result" style={{ borderColor: accent }}>
            <div className="rsu-row-between">
              <span className="rsu-mono" style={{ color: accent }}>SHA-256 PRÜFSUMME (64 HEX)</span>
              <button
                type="button"
                className="rsu-ghost-btn"
                onClick={() => {
                  void navigator.clipboard?.writeText(sealDigest);
                  setCopiedDigest(true);
                  window.setTimeout(() => setCopiedDigest(false), 1800);
                }}
              >
                {copiedDigest ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedDigest ? 'Kopiert' : 'Hash kopieren'}</span>
              </button>
            </div>
            <code className="rsu-seal-hash">{sealDigest}</code>
            <div className="rsu-row-between">
              <small>{sealNote}</small>
              <Link to="/app/provenance" className="rsu-route-primary">
                Herkunftsnachweis (/app/provenance) <ArrowUpRight size={12} />
              </Link>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── 7. PLATFORM HUB (ALL CANONICAL REPO PROGRAMS) ─────────────────────────
  if (capabilityId === 'platform-hub') {
    return (
      <div className="rsu-hub-grid">
        {CANONICAL_PLATFORM_PROGRAMS.map((prog) => {
          const st = resolveRegistryStatus(prog.registryId);
          return (
            <div key={prog.id} className="rsu-hub-card">
              <div className="rsu-row-between">
                <span className="rsu-mono">{prog.group}</span>
                {st && <span className={`rsu-st-badge st-${st.status}`}>{st.label}</span>}
              </div>
              <strong>{prog.name}</strong>
              <p>{prog.summary}</p>
              <div className="rsu-subroutes">
                <Link to={prog.primaryRoute} className="rsu-route-primary">
                  Öffnen <ArrowUpRight size={12} />
                </Link>
                {prog.subRoutes.map((sr) => (
                  <Link key={sr.to + sr.label} to={sr.to} className="rsu-route-chip">
                    {sr.label}
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // ── 7. ENTERPRISE & EVERYDAY AUTOMATION PIPELINES ─────────────────────────
  const workflowConfigs: Record<
    string,
    {
      n1: string;
      n1Sub: string;
      n2: string;
      n2Sub: string;
      n4: string;
      n4Sub: string;
      sampleIn: string;
      sampleOut: string;
      openTo: string;
      openLabel: string;
    }
  > = {
    'auto-gmail': {
      n1: 'Gmail Posteingang',
      n1Sub: 'Google OAuth 2.0 · 5-Min-Takt',
      n2: 'KI-Klassifizierung',
      n2Sub: 'Anfrage · Rechnung · Termin · Info',
      n4: 'Labels & Antwort-Entwurf',
      n4Sub: 'Entwurf in Gmail + Beleg-Verweis',
      sampleIn: 'Eingehende E-Mail: „Guten Tag, können Sie uns für nächste Woche ein Angebot über 6 Einheiten zusenden?“',
      sampleOut: 'Label [Kundenanfrage] gesetzt · Antwortentwurf in Gmail vorbereitet · Wartet im Freigabe-Gate auf Ihren Klick.',
      openTo: '/app/workflows',
      openLabel: 'In Workflows (/app/workflows) öffnen',
    },
    'auto-social': {
      n1: 'Scheduler-Takt',
      n1Sub: themeState.scheduleNote,
      n2: 'Themen & Visual-Entwurf',
      n2Sub: '4:5 Carousel + Hook + Beitragstext',
      n4: 'Kanal-Vorbereitung',
      n4Sub: 'Instagram & LinkedIn Einplanung',
      sampleIn: 'Wochenstart-Auslöser: Leistungen & abgeschlossenes Kundenprojekt von ' + projectName,
      sampleOut: '3 Beitragsentwürfe inkl. Visual-Konzept vorbereitet · Zur 1-Klick-Freigabe in die Warteschlange gelegt.',
      openTo: '/app/scheduler',
      openLabel: 'Im Scheduler (/app/scheduler) öffnen',
    },
    'auto-voice': {
      n1: 'Kundenanfrage-Kanal',
      n1Sub: 'Website-Chat · WhatsApp · Empfang',
      n2: 'Bestätigte Wissensbasis',
      n2Sub: 'Klare KI-Kennzeichnung aktiv',
      n4: 'Terminwunsch & Übergabe',
      n4Sub: 'Strukturierter Eintrag in Bot-Inbox',
      sampleIn: 'Kundenanfrage außerhalb der Bürozeit: „Bitte um Rückruf morgen Vormittag wegen eines Wartungstermins.“',
      sampleOut: 'Kontakt & Wunschzeitfenster strukturiert erfasst · Im Bot-Posteingang (/app/bots/inbox) für das Team hinterlegt.',
      openTo: '/app/bots',
      openLabel: 'KI-Bots (/app/bots) öffnen',
    },
    'auto-finance': {
      n1: 'Beleg- & Lager-Eingang',
      n1Sub: 'Dokumente · Bestandsbuchung',
      n2: 'Struktur & Zuordnung',
      n2Sub: 'Steuerjahr · Lieferant · Artikel',
      n4: 'Fristen & Export-Paket',
      n4Sub: 'Steuerbeleg-Vorbereitung & Berichte',
      sampleIn: 'Neuer Eingangsbeleg & Monatsabgleich für ' + projectName,
      sampleOut: 'Beleg dem Steuerjahr zugeordnet · Fristen-Erinnerung aktiv · Export-Übersicht unter /finance bereit.',
      openTo: '/finance',
      openLabel: 'Finanzen (/finance) öffnen',
    },
    'auto-scheduler': {
      n1: 'Tages- & Skill-Trigger',
      n1Sub: themeState.scheduleNote,
      n2: 'Befunde & Signale bündeln',
      n2Sub: 'DSGVO-Scan · Freigaben · Aufgaben',
      n4: 'Kompaktes Briefing & Docs',
      n4Sub: 'Prioritätenliste + VVT/AVV/TOM Pfad',
      sampleIn: 'Morgen-Abgleich über offene Freigaben, Website-Prüfung und heutige Aufgaben',
      sampleOut: 'Übersicht erstellt: Offene Entscheidungen priorisiert · Direktlinks zu Freigaben und Automatisierungs-Skills bereit.',
      openTo: '/app/automations',
      openLabel: 'Automatisierungs-Skills (/app/automations) öffnen',
    },
  };

  const wf = workflowConfigs[capabilityId] ?? workflowConfigs['auto-gmail']!;
  const nodes = [
    { id: 1, step: '01 · AUSLÖSER', title: wf.n1, sub: wf.n1Sub, at: 15 },
    { id: 2, step: '02 · ANALYSE', title: wf.n2, sub: wf.n2Sub, at: 35 },
    { id: 3, step: '03 · GOVERNANCE', title: 'Richtlinien & Prüfpfad', sub: 'Mandantengetrennt (RLS)', at: 55 },
    { id: 4, step: '04 · AKTION', title: wf.n4, sub: wf.n4Sub, at: 75 },
    {
      id: 5,
      step: '05 · KONTROLLE',
      title: approvalGateOn ? 'Freigabe durch Mensch' : 'Direkte Ausführung',
      sub: themeState.scheduleNote,
      at: 92,
    },
  ];

  return (
    <div className="rsu-flow-box">
      <div className="rsu-row-between rsu-flow-top">
        <span className="rsu-mono">TAKTUNG: {themeState.scheduleNote}</span>
        <div className="rsu-flow-btns">
          <button
            type="button"
            className="rsu-ghost-btn"
            onClick={() => setApprovalGateOn((v) => !v)}
          >
            <Lock size={12} />
            <span>{approvalGateOn ? 'Mit Freigabeschritt' : 'Direkt-Durchlauf'}</span>
          </button>
          {capabilityId === 'auto-voice' ? (
            inventory?.hasTenant && onCreateBot ? (
              <button
                type="button"
                className="rsu-ghost-btn"
                disabled={saveBusy}
                onClick={async () => {
                  setSaveBusy(true);
                  const res = await onCreateBot(`Empfang · ${projectName}`, prompt);
                  setSaveBusy(false);
                  if (res.ok) {
                    setCreatedBotId(res.botId);
                    setSaveFeedback('Empfangs-Bot wurde in Ihrem Mandanten angelegt.');
                  } else {
                    setSaveFeedback(res.message);
                  }
                }}
              >
                <PlusCircle size={12} />
                <span>{saveBusy ? 'Lege Bot an …' : 'Bot im Workspace anlegen'}</span>
              </button>
            ) : (
              <Link to="/welcome?next=%2Fapp%2Fbots" className="rsu-ghost-btn">
                <PlusCircle size={12} />
                <span>Im Workspace speichern</span>
              </Link>
            )
          ) : inventory?.hasTenant && onCreateWorkflow ? (
            <button
              type="button"
              className="rsu-ghost-btn"
              disabled={saveBusy}
              onClick={async () => {
                setSaveBusy(true);
                const res = await onCreateWorkflow(projectName, prompt);
                setSaveBusy(false);
                setSaveFeedback(
                  res.ok
                    ? 'Workflow-Entwurf wurde in public.workflows gespeichert.'
                    : res.message,
                );
              }}
            >
              <PlusCircle size={12} />
              <span>{saveBusy ? 'Speichere …' : 'Workflow im Workspace speichern'}</span>
            </button>
          ) : (
            <Link to="/welcome?next=%2Fapp%2Fworkflows" className="rsu-ghost-btn">
              <PlusCircle size={12} />
              <span>Im Workspace speichern</span>
            </Link>
          )}
          <button
            type="button"
            className="rsu-primary-btn"
            style={{ background: accent, color: '#050506' }}
            disabled={progress < 60 || simNode > 0}
            onClick={() => {
              setSimDone(false);
              setSimNode(1);
            }}
          >
            <Play size={12} />
            <span>{simNode > 0 ? `Station ${simNode}/5 läuft …` : 'Probelauf auf Ebene starten'}</span>
          </button>
        </div>
      </div>

      {saveFeedback && (
        <div className="rsu-live-feedback">
          <span>{saveFeedback}</span>
          {createdBotId ? (
            <Link to={`/app/bots/${createdBotId}`} className="rsu-route-primary">
              Bot konfigurieren (/app/bots/{createdBotId.slice(0, 8)}…) <ArrowUpRight size={12} />
            </Link>
          ) : (
            <Link to={wf.openTo} className="rsu-route-primary">
              Jetzt öffnen <ArrowUpRight size={12} />
            </Link>
          )}
        </div>
      )}

      <div className="rsu-nodes-row">
        {nodes.map((n, idx) => {
          const built = progress >= n.at;
          const active = simNode === n.id;
          const passed = simDone || (simNode > n.id && simNode > 0);
          return (
            <div key={n.id} className="rsu-node-wrap">
              <div
                className={`rsu-node-card ${built ? 'built' : 'pending'} ${active ? 'active' : ''}`}
                style={
                  active
                    ? { borderColor: accent, boxShadow: '0 0 22px rgba(255,255,255,0.18)' }
                    : passed
                    ? { borderColor: 'rgba(255,255,255,0.34)' }
                    : undefined
                }
              >
                <div className="rsu-row-between">
                  <span className="rsu-mono" style={active ? { color: accent } : undefined}>{n.step}</span>
                  {built ? <CheckCircle2 size={13} style={{ color: passed || active ? accent : 'rgba(255,255,255,0.45)' }} /> : null}
                </div>
                <strong>{built ? n.title : 'Verbinde …'}</strong>
                <small>{built ? n.sub : 'Wird eingerichtet'}</small>
              </div>
              {idx < nodes.length - 1 && (
                <ArrowRight size={14} className={`rsu-node-arrow ${progress >= nodes[idx + 1]!.at ? 'on' : ''}`} />
              )}
            </div>
          );
        })}
      </div>

      <div className="rsu-io-grid">
        <div className="rsu-io-tile">
          <span className="rsu-mono"><Zap size={12} /> EINGANGS-EREIGNIS (BEISPIEL)</span>
          <p>{wf.sampleIn}</p>
        </div>
        <div className="rsu-io-tile rsu-io-tile--out" style={simDone ? { borderColor: accent } : undefined}>
          <span className="rsu-mono" style={{ color: accent }}>
            <Sparkles size={12} /> VORBEREITETES KI-ERGEBNIS (VORSCHAU)
          </span>
          <p>{wf.sampleOut}</p>
          <div className="rsu-row-between rsu-io-foot">
            <Link to="/app/approvals" className="rsu-link-inline">
              <ShieldCheck size={12} /> Zu den Freigaben
            </Link>
            <Link to={wf.openTo} className="rsu-route-primary">
              {wf.openLabel} <ArrowUpRight size={12} />
            </Link>
          </div>
        </div>
      </div>

      {inventory?.hasTenant && capabilityId === 'auto-voice' && inventory.bots.length > 0 && (
        <div className="rsu-saved-strip">
          <span className="rsu-mono">
             AKTIVE BOTS IM MANDANTEN ({inventory.bots.length})
            {inventory.inboxConversationCount !== null
              ? ` · POSTEINGANG: ${inventory.inboxConversationCount}`
              : ''}
          </span>
          <div className="rsu-saved-pills">
            {inventory.bots.slice(0, 4).map((b) => (
              <Link key={b.id} to={`/app/bots/${b.id}`} className="rsu-route-chip">
                <span>{b.name}</span>
                <ArrowUpRight size={11} />
              </Link>
            ))}
          </div>
        </div>
      )}

      {inventory?.hasTenant && capabilityId !== 'auto-voice' && inventory.workflows.length > 0 && (
        <div className="rsu-saved-strip">
          <span className="rsu-mono">GESPEICHERTE WORKFLOWS IM MANDANTEN ({inventory.workflows.length})</span>
          <div className="rsu-saved-pills">
            {inventory.workflows.slice(0, 4).map((w) => (
              <Link key={w.id} to="/app/workflows" className="rsu-route-chip">
                <span>{w.title}</span>
                <ArrowUpRight size={11} />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
