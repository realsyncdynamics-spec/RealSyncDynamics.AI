import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { dashboardProductHref } from '../../../product/dashboardProductEntry';
import {
  hasOwnProductPage, NO_PAGE_NOTE, PRODUCTS, productCtaLabel, productNote, productStatus, type V3Product,
} from './landingV3Data';

/**
 * Produktrad der Startseite (Owner 07.12.2026): die neun SYNC-Produkte als
 * 3D-Kacheln auf einem Ring um SYNC. Die gewählte Kachel dreht nach oben,
 * rechts daneben stehen die ausführlichen Produktinformationen.
 * Bedienung: Klick, Pfeiltasten, Pos1/Ende. Unter 720 px wird der Ring zum
 * 3×3-Raster. Status nur aus der Registry (productStatus); die Werkzeugliste
 * ist der vorgesehene Umfang, nicht der verfügbare.
 */

const STEP = 360 / PRODUCTS.length;

/**
 * Fotorealistische Kachelbilder (Canva-KI 07./08.12.2026; Workflow und Agent OS API mit Figma-KI) unter
 * public/landing-v3/products/<key>.png. Sie werden nur genutzt, wenn für
 * alle neun Produkte ein Bild vorliegt; sonst bleibt der CSS-Edelstein mit
 * SVG-Symbol, damit das Rad einheitlich aussieht.
 */
const TILE_ART: Partial<Record<string, string>> = {
  pages: '/landing-v3/products/pages.png',
  'app-builder': '/landing-v3/products/app-builder.png',
  bots: '/landing-v3/products/bots.png',
  ads: '/landing-v3/products/ads.png',
  insights: '/landing-v3/products/insights.png',
  creatorseal: '/landing-v3/products/creatorseal.png',
  governance: '/landing-v3/products/governance.png',
  workflow: '/landing-v3/products/workflow.png',
  'agent-api': '/landing-v3/products/agent-api.png',
};
const TILE_ART_COMPLETE = PRODUCTS.every((p) => Boolean(TILE_ART[p.key]));

function ProductIcon({ productKey }: { productKey: string }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (productKey) {
    case 'pages':
      return <g {...common}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M7 13h6M7 16h4" /></g>;
    case 'app-builder':
      return <g {...common}><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12" /></g>;
    case 'bots':
      return <g {...common}><path d="M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" /></g>;
    case 'ads':
      return <g {...common}><path d="M4 10v4l11 5V5L4 10zM15 9a3 3 0 0 1 0 6M6 14l1.5 5h3L9 15" /></g>;
    case 'insights':
      return <g {...common}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></g>;
    case 'creatorseal':
      return <g {...common}><circle cx="12" cy="9" r="6" /><path d="M9 9l2 2 4-4M8.5 14l-1.5 7 5-3 5 3-1.5-7" /></g>;
    case 'governance':
      return <g {...common}><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></g>;
    case 'workflow':
      return <g {...common}><circle cx="5" cy="6" r="2" /><circle cx="19" cy="6" r="2" /><circle cx="12" cy="18" r="2" /><path d="M7 6h10M6 8l5 8M18 8l-5 8" /></g>;
    default:
      return <g {...common}><path d="M9 4H6a2 2 0 0 0-2 2v3M15 4h3a2 2 0 0 1 2 2v3M9 20H6a2 2 0 0 1-2-2v-3M15 20h3a2 2 0 0 0 2-2v-3M9 12h6M12 9v6" /></g>;
  }
}

function Tile({ p, i, selected, onSelect, onKey, tileRef }: {
  p: V3Product;
  i: number;
  selected: boolean;
  onSelect: (i: number) => void;
  onKey: (e: KeyboardEvent<HTMLButtonElement>) => void;
  tileRef: (el: HTMLButtonElement | null) => void;
}) {
  return (
    <li className="lv3-wheel-slot" role="presentation" style={{ '--a': `${i * STEP}deg` } as CSSProperties}>
      <button
        ref={tileRef}
        type="button"
        role="tab"
        id={`lv3-tile-${p.key}`}
        aria-selected={selected}
        aria-controls="lv3-wheel-detail"
        tabIndex={selected ? 0 : -1}
        className="lv3-tile"
        data-testid={`v3-product-${p.key}`}
        style={{ '--acc': p.accent } as CSSProperties}
        onClick={() => onSelect(i)}
        onKeyDown={onKey}
      >
        {TILE_ART_COMPLETE ? (
          <img className="lv3-tile-art" src={TILE_ART[p.key]} alt="" width={200} height={200} loading="lazy" decoding="async" />
        ) : (
          <span className="lv3-tile-gem" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="30" height="30"><ProductIcon productKey={p.key} /></svg>
          </span>
        )}
        <span className="lv3-tile-name">{p.name.replace(/^SYNC /, '')}</span>
      </button>
    </li>
  );
}

export function ProductWheel({ active, onSelect, renderDetail }: {
  active: number;
  onSelect: (i: number) => void;
  /** The authenticated workspace supplies tools; the public view keeps its product copy. */
  renderDetail?: (product: V3Product) => ReactNode;
}) {
  const tiles = useRef<Array<HTMLButtonElement | null>>([]);
  const current = PRODUCTS[active]!;
  const st = productStatus(current);
  const note = productNote(current);
  const workspaceHref = dashboardProductHref(current.key);

  const select = (i: number, focus = false) => {
    const n = (i + PRODUCTS.length) % PRODUCTS.length;
    onSelect(n);
    if (focus) tiles.current[n]?.focus();
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const map: Record<string, number> = { ArrowRight: active + 1, ArrowDown: active + 1, ArrowLeft: active - 1, ArrowUp: active - 1, Home: 0, End: PRODUCTS.length - 1 };
    if (!(e.key in map)) return;
    e.preventDefault();
    select(map[e.key]!, true);
  };

  return (
    <div className="lv3-wheel-wrap">
      <div className="lv3-wheel" style={{ '--ring': `${-active * STEP}deg` } as CSSProperties}>
        <div className="lv3-wheel-hub" aria-hidden="true">
          <span className="lv3-wheel-hub-kicker">SYNC</span>
          <span className="lv3-wheel-hub-name" style={{ color: current.accent }}>{current.name.replace(/^SYNC /, '')}</span>
          <span className="lv3-wheel-hub-count">{String(active + 1).padStart(2, '0')} / {String(PRODUCTS.length).padStart(2, '0')}</span>
        </div>
        <ul className="lv3-wheel-ring" role="tablist" aria-label="Produkte" aria-orientation="horizontal" id="katalog-tabs">
          {PRODUCTS.map((p, i) => (
            <Tile
              key={p.key}
              p={p}
              i={i}
              selected={i === active}
              onSelect={(n) => select(n)}
              onKey={onKey}
              tileRef={(el) => { tiles.current[i] = el; }}
            />
          ))}
        </ul>
      </div>

      <article
        id="lv3-wheel-detail"
        className="lv3-wheel-detail"
        role="tabpanel"
        aria-labelledby={`lv3-tile-${current.key}`}
        aria-live="polite"
        data-testid="v3-product-detail"
        style={{ '--acc': current.accent } as CSSProperties}
      >
        {renderDetail ? renderDetail(current) : <>
        <span className="lv3-meta">
          {current.section}
          {st ? <span className="lv3-pill">{st.label}</span> : null}
        </span>
        <h3 className="lv3-wheel-title">{current.name}</h3>
        <p className="lv3-wheel-short">{current.short}</p>
        <p className="lv3-text">{current.canDo}{note ? ` ${note}.` : ''}</p>
        <h4 className="lv3-wheel-sub">Vorgesehene Werkzeuge</h4>
        <ul className="lv3-wheel-tools">
          {current.tools.map((t) => <li key={t}>{t}</li>)}
        </ul>
        <p className="lv3-card-flow">{current.flow}</p>
        {hasOwnProductPage(current) ? null : (
          <p className="lv3-card-flow" data-testid={`v3-product-${current.key}-planning`}>{NO_PAGE_NOTE}</p>
        )}
        <p className="lv3-fine">Verfügbar ist, was der Status zeigt. Alles läuft über ein Konto und ein Dashboard.</p>
        <Link to={current.href} className="lv3-btn" data-testid="v3-product-cta">
          {productCtaLabel(current)} <span aria-hidden="true">&nbsp;→</span>
        </Link>
        {workspaceHref && <p className="lv3-fine"><Link to={workspaceHref} data-testid="v3-product-workspace-cta">Produkt im Dashboard ansehen</Link> · Anmeldung erforderlich; die angezeigte Verfügbarkeit bleibt maßgeblich.</p>}
        </>}
      </article>
    </div>
  );
}
