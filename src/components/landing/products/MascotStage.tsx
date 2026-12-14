import { useEffect, useRef, useState } from 'react';
import type { SyncMascotHandle } from '../../visual/sync-mascot/syncMascotScene';
import { STAGE_SCENES, StageProp, type StageVariant } from './stageScenes';

/**
 * 3D-Bühne der Produkt-Landingpages: SYNC, das Maskottchen aus `/sync`.
 *
 * Die three-Szene wird per `import()` nachgeladen und beim Verlassen
 * aufgeräumt (`syncMascotScene.ts`). Ohne WebGL bleibt eine ruhige Fläche
 * mit Hinweis stehen. Jede Erhöhung von `waveSignal` lässt SYNC einmal winken.
 * Mit `variant` bekommt jede Produktseite ihre eigene Szene (stageScenes.tsx).
 */

const MODEL_SRC = '/models/sync-mascot.glb';

type Phase = 'still' | 'loading' | 'ready' | 'waving' | 'error';

const STATUS_TEXT: Record<Phase, string> = {
  loading: '3D-Modell lädt …',
  still: '',
  ready: '',
  waving: 'SYNC winkt.',
  error: '3D-Modell konnte nicht geladen werden.',
};

export interface MascotStageProps {
  /** Kurzer Text oben rechts, z. B. Produktname. Monospace. */
  tag: string;
  /** Bildunterschrift unten links. */
  caption: string;
  /** Jede Änderung (> 0) startet einmal die Winken-Animation. */
  waveSignal?: number;
  /** Eigene Szene je Produktseite: Kamera, Pose, Seite und Produktkarte. */
  variant?: StageVariant;
  /** Schweres WebGL erst auf ausdrücklichen Wunsch laden. */
  activation?: 'automatic' | 'on-demand';
}

export function MascotStage({ tag, caption, waveSignal = 0, variant, activation = 'automatic' }: MascotStageProps) {
  const sceneConfig = variant ? STAGE_SCENES[variant] : null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<SyncMascotHandle | null>(null);
  const [requested, setRequested] = useState(activation === 'automatic');
  const [phase, setPhase] = useState<Phase>(activation === 'automatic' ? 'loading' : 'still');

  useEffect(() => {
    if (!requested) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (activation === 'automatic' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPhase('still');
      return;
    }
    let cancelled = false;
    const scene = variant ? STAGE_SCENES[variant] : null;
    import('../../visual/sync-mascot/syncMascotScene')
      .then(({ mountSyncMascot }) => {
        if (cancelled) return;
        handleRef.current = mountSyncMascot(canvas, {
          src: MODEL_SRC,
          onLoad: () => { if (!cancelled) setPhase('ready'); },
          onError: () => { if (!cancelled) { setPhase('error'); setRequested(false); } },
          onWaveFinished: () => { if (!cancelled) setPhase('ready'); },
          orbit: scene?.orbit,
          poseAt: scene?.poseAt,
        });
      })
      .catch(() => {
        if (!cancelled) { setPhase('error'); setRequested(false); }
      });
    return () => {
      cancelled = true;
      handleRef.current?.dispose();
      handleRef.current = null;
    };
  }, [variant, requested, activation]);

  useEffect(() => {
    if (waveSignal > 0 && handleRef.current?.wave()) setPhase('waving');
  }, [waveSignal]);

  return (
    <figure
      className="pl-stage"
      aria-label="3D-Ansicht: SYNC"
      data-testid="pl-stage"
      data-variant={variant}
      data-side={sceneConfig?.side}
    >
      <span className="pl-stage-tag">{tag}</span>
      {variant ? <StageProp variant={variant} /> : null}
      <div className={sceneConfig ? `pl-stage-view pl-stage-view--${sceneConfig.side}` : 'pl-stage-view'}>
        {phase !== 'ready' && phase !== 'waving' ? (
          <img className="pl-stage-still" src="/landing-v3/sync-still.jpg" width={1116} height={1100} decoding="async" alt="SYNC, der RealSync-Roboter" />
        ) : null}
        <canvas
          ref={canvasRef}
          className="pl-stage-canvas"
          tabIndex={0}
          role="img"
          aria-label="SYNC: petrolfarbener Roboter mit Würfelkopf und leuchtendem Visier"
          hidden={phase !== 'ready' && phase !== 'waving'}
        />
      </div>
      {activation === 'on-demand' && phase !== 'ready' && phase !== 'waving' ? (
        <button type="button" className="pl-btn pl-stage-start" disabled={phase === 'loading'} onClick={() => {
          setPhase('loading');
          setRequested(true);
        }}>
          {phase === 'loading' ? '3D-Ansicht lädt …' : phase === 'error' ? '3D-Ansicht erneut starten' : '3D-Ansicht starten'}
        </button>
      ) : null}
      <figcaption className="pl-stage-caption">{caption}</figcaption>
      <span role="status" className="pl-stage-status">{STATUS_TEXT[phase]}</span>
    </figure>
  );
}
